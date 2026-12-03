package wang.yosora.firefly.admin

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class AdminCredentials(context: Context) {
    private val preferences = context.getSharedPreferences("remembered_admin_login", Context.MODE_PRIVATE)

    fun contains(origin: URI): Boolean = preferences.contains(origin.toASCIIString())

    fun forget(origin: URI) {
        preferences.edit().remove(origin.toASCIIString()).apply()
    }

    fun read(origin: URI): String? {
        val address = origin.toASCIIString()
        val record = preferences.getString(address, null) ?: return null
        val (iv, ciphertext) = record.split('.', limit = 2)
        val key = keyStore().getKey(KEY_ALIAS, null) as SecretKey
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        cipher.updateAAD(address.toByteArray(Charsets.UTF_8))
        return cipher.doFinal(Base64.decode(ciphertext, Base64.NO_WRAP)).toString(Charsets.UTF_8)
    }

    fun save(origin: URI, password: String) {
        val address = origin.toASCIIString()
        val key = (keyStore().getKey(KEY_ALIAS, null) as? SecretKey) ?: generateKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(address.toByteArray(Charsets.UTF_8))
        val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
        val encrypted = Base64.encodeToString(
            cipher.doFinal(password.toByteArray(Charsets.UTF_8)),
            Base64.NO_WRAP,
        )
        preferences.edit().putString(address, "$iv.$encrypted").apply()
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun generateKey(): SecretKey =
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(
                    KEY_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            )
            generateKey()
        }

    companion object {
        private const val KEY_ALIAS = "blog-manager-admin-password"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
