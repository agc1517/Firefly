package wang.yosora.firefly.admin

import java.net.URI
import java.util.Locale

internal fun parseSiteAddress(value: String, allowPath: Boolean = false): URI? {
    val uri = runCatching { URI(value.trim()) }.getOrNull() ?: return null
    val host = uri.host ?: return null
    val path = uri.rawPath ?: return null
    if (!uri.scheme.equals("https", true) || uri.rawUserInfo != null ||
        uri.rawQuery != null || uri.rawFragment != null || effectivePort(uri) !in 1..65535 ||
        (!allowPath && path !in listOf("", "/"))) return null

    val origin = URI("https", null, host.lowercase(Locale.ROOT),
        if (uri.port == 443) -1 else uri.port, null, null, null)
    return if (allowPath) URI(origin.toASCIIString() + path.ifEmpty { "/" }).normalize() else origin
}

internal fun belongsToSite(value: String?, site: URI?): Boolean {
    if (value == null || site == null) return false
    val target = runCatching { URI(value) }.getOrNull() ?: return false
    return target.scheme.equals("https", true) && target.rawUserInfo == null &&
        target.host.equals(site.host, true) && effectivePort(target) == effectivePort(site)
}

private fun effectivePort(uri: URI): Int = if (uri.port == -1) 443 else uri.port
