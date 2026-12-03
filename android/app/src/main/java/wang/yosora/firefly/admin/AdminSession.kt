package wang.yosora.firefly.admin

import org.json.JSONObject
import java.net.URI
import javax.net.ssl.HttpsURLConnection

internal data class SignInResult(val status: Int, val cookie: String? = null)

internal class AdminSession(private val origin: URI, private val cookies: String?) {
    fun isActive(): Boolean? {
        val connection = connect()
        return try {
            if (connection.responseCode != 200) null
            else readState(connection)
        } finally {
            connection.disconnect()
        }
    }

    fun signIn(password: String): SignInResult {
        val connection = connect()
        return try {
            val payload = JSONObject().put("password", password).toString().toByteArray(Charsets.UTF_8)
            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.setRequestProperty("Origin", origin.toASCIIString())
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setFixedLengthStreamingMode(payload.size)
            connection.outputStream.use { it.write(payload) }
            val status = connection.responseCode
            if (status != 200 || readState(connection) != true) return SignInResult(status)
            val cookie = connection.headerFields.entries
                .firstOrNull { it.key.equals("Set-Cookie", ignoreCase = true) }
                ?.value?.firstOrNull { it.startsWith("__Host-firefly_admin=") }
            SignInResult(status, cookie)
        } finally {
            connection.disconnect()
        }
    }

    private fun connect(): HttpsURLConnection =
        (origin.resolve("/api/session").toURL().openConnection() as HttpsURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 8_000
            readTimeout = 8_000
            useCaches = false
            setRequestProperty("Accept", "application/json")
            if (!cookies.isNullOrEmpty()) setRequestProperty("Cookie", cookies)
        }

    private fun readState(connection: HttpsURLConnection): Boolean =
        connection.inputStream.bufferedReader(Charsets.UTF_8).use {
            JSONObject(it.readText()).getBoolean("active")
        }
}
