package wang.yosora.firefly.admin

import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.MediaStore
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONTokener
import java.net.URI
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private class Page(val addressLabel: Int, val setup: Int, val connectionError: Int) {
        var address: URI? = null
        var browser: WebView? = null
        var failed = false
        var refreshCacheMode: Int? = null
        var refreshStarted = false
    }

    private val preferences by lazy { getSharedPreferences("server", MODE_PRIVATE) }
    private val credentials by lazy { AdminCredentials(this) }
    private val loginExecutor = Executors.newSingleThreadExecutor()
    private var loginRevision = 0
    private var signingIn = false
    private var retryLoginAfter = 0L
    private val admin = Page(R.string.server_settings, R.string.server_description, R.string.connection_error)
    private val blog = Page(R.string.blog_settings, R.string.blog_description, R.string.blog_connection_error)
    private var selectedPage = admin
    private lateinit var content: FrameLayout
    private lateinit var adminTab: Button
    private lateinit var blogTab: Button
    private lateinit var refresh: Button
    private lateinit var settings: Button
    private lateinit var message: LinearLayout
    private lateinit var messageTitle: TextView
    private lateinit var messageBody: TextView
    private lateinit var retry: Button
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val filePicker = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileCallback
        fileCallback = null
        if (callback != null) {
            val intent = result.data
            val files: List<Uri?> = if (result.resultCode != RESULT_OK || intent == null) {
                emptyList()
            } else {
                val clips = intent.clipData
                if (clips != null) List(clips.itemCount) { clips.getItemAt(it).uri }
                else listOfNotNull(intent.data)
            }
            val valid = files.isNotEmpty() && files.all { it != null && isUserFile(it) }
            if (files.isNotEmpty() && !valid) toast(R.string.picker_invalid)
            callback.onReceiveValue(if (valid) files.filterNotNull().toTypedArray() else null)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        admin.address = parseSiteAddress(preferences.getString("origin", "").orEmpty())
        blog.address = savedBlogAddress()
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        createLayout()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (selectedPage === blog) {
                    val browser = blog.browser
                    if (!blog.failed && browser?.canGoBack() == true) browser.goBack()
                    else selectPage(admin)
                    return
                }
                val browser = admin.browser
                if (browser == null || admin.failed || !belongsToSite(browser.url, admin.address)) {
                    finish()
                    return
                }
                browser.evaluateJavascript(
                    "typeof window.fireflyAdminBack === 'function' && window.fireflyAdminBack()"
                ) { handled ->
                    if (handled != "true" && selectedPage === admin && !isFinishing) confirmExit()
                }
            }
        })
        displaySelectedPage()
    }

    private fun createLayout() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(240, 247, 243))
        }
        val toolbar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            isBaselineAligned = false
            setPadding(dp(12), dp(4), dp(12), dp(4))
        }
        adminTab = toolbarButton(R.string.admin_tab) { selectPage(admin) }
        blogTab = toolbarButton(R.string.blog_tab, ::showBlog)
        refresh = toolbarButton(R.string.refresh, ::refreshCurrentPage)
        settings = toolbarButton(R.string.server_settings, ::showSettings)
        listOf(adminTab, blogTab, refresh, settings).forEachIndexed { index, button ->
            toolbar.addView(button, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply {
                if (index > 0) marginStart = dp(8)
            })
        }
        root.addView(toolbar, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        content = FrameLayout(this)
        root.addView(content, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        message = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(16), dp(28), dp(16))
            visibility = View.GONE
        }
        messageTitle = TextView(this).apply {
            textSize = 23f
            setTextColor(Color.rgb(19, 59, 46))
            gravity = Gravity.CENTER
            if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
        }
        messageBody = TextView(this).apply {
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(16))
        }
        retry = action(R.string.retry) { loadPage(selectedPage) }
        message.addView(messageTitle)
        message.addView(messageBody)
        message.addView(retry)
        message.addView(action(R.string.configure_address) { editAddress(selectedPage) })
        content.addView(message, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
            insets
        }
        setContentView(root)
    }

    @Suppress("SetJavaScriptEnabled")
    private fun createWebView(page: Page): WebView =
        WebView(this).also { browser ->
            val origin = page.address
            browser.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                if (page === admin) userAgentString += " FireflyAdminAndroid/1"
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(browser, false)
            browser.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView, request: WebResourceRequest
                ): Boolean {
                    if (!request.isForMainFrame) return page === admin
                    if (page === admin && request.url.toString() == REMEMBER_LOGIN_LINK) {
                        if (selectedPage === admin && request.hasGesture() &&
                            belongsToSite(view.url, origin)) showLoginSettings()
                        return true
                    }
                    if (belongsToSite(request.url.toString(), page.address)) return false
                    if (request.hasGesture() && request.url.scheme == "https") {
                        if (selectedPage === page) followExternalLink(page, request.url)
                    } else if (request.isRedirect) {
                        markFailed(page)
                    }
                    return true
                }

                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    if (view === page.browser && page.refreshCacheMode != null) page.refreshStarted = true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (view !== page.browser) return
                    if (page.refreshStarted) finishRefresh(page)
                    if (page !== admin || !belongsToSite(url, origin)) return
                    view.evaluateJavascript(REMEMBER_LOGIN_BUTTON, null)
                    if (selectedPage === admin) maybeAutoLogin()
                }

                override fun shouldInterceptRequest(
                    view: WebView, request: WebResourceRequest
                ): WebResourceResponse? {
                    if (page === admin && origin != null && request.method == "DELETE" &&
                        request.url.encodedPath == "/api/session" &&
                        belongsToSite(request.url.toString(), origin)) {
                        runOnUiThread {
                            if (view === admin.browser) forgetLogin(origin)
                        }
                    }
                    return null
                }

                override fun onReceivedError(
                    view: WebView, request: WebResourceRequest, error: WebResourceError
                ) {
                    if (request.isForMainFrame) markFailed(page)
                }

                override fun onReceivedHttpError(
                    view: WebView, request: WebResourceRequest, response: WebResourceResponse
                ) {
                    if (request.isForMainFrame && (page === admin || response.statusCode >= 500)) {
                        markFailed(page)
                    }
                    if (page === admin && view === admin.browser && selectedPage === admin &&
                        !request.isForMainFrame && response.statusCode == 401 &&
                        request.url.encodedPath?.startsWith("/api/") == true &&
                        request.url.encodedPath != "/api/session" &&
                        belongsToSite(request.url.toString(), origin)) maybeAutoLogin()
                }

                override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                    handler.cancel()
                    if (belongsToSite(error.url, page.address)) markFailed(page)
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    destroyWebView(page)
                    markFailed(page)
                    return true
                }
            }
            browser.webChromeClient = object : WebChromeClient() {
                override fun onJsBeforeUnload(
                    view: WebView, url: String, message: String, result: JsResult
                ): Boolean {
                    if (view !== page.browser || page.refreshCacheMode == null) {
                        return super.onJsBeforeUnload(view, url, message, result)
                    }
                    val cancelRefresh = {
                        finishRefresh(page)
                        result.cancel()
                    }
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle(R.string.refresh_title)
                        .setMessage(R.string.refresh_message)
                        .setNegativeButton(android.R.string.cancel) { _, _ -> cancelRefresh() }
                        .setPositiveButton(R.string.refresh) { _, _ -> result.confirm() }
                        .setOnCancelListener { cancelRefresh() }
                        .show()
                    return true
                }

                override fun onShowFileChooser(
                    view: WebView, callback: ValueCallback<Array<Uri>>, parameters: FileChooserParams
                ): Boolean {
                    if (page !== admin || selectedPage !== admin ||
                        !belongsToSite(view.url, admin.address) || fileCallback != null ||
                        (parameters.mode != FileChooserParams.MODE_OPEN &&
                            parameters.mode != FileChooserParams.MODE_OPEN_MULTIPLE)) {
                        callback.onReceiveValue(null)
                        return true
                    }
                    fileCallback = callback
                    chooseFile(parameters)
                    return true
                }
            }
            content.addView(browser, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            page.browser = browser
        }

    private fun chooseFile(parameters: WebChromeClient.FileChooserParams) {
        val formats = parameters.acceptTypes.flatMap { it.split(",") }
            .map { it.trim().lowercase(Locale.ROOT) }.filter { it.isNotEmpty() }
        val motionOriginal = "application/octet-stream" in formats &&
            formats.any { it == ".heic" || it == "image/heic" }
        val images = formats.isNotEmpty() && formats.all {
            it.startsWith("image/") || it in imageExtensions
        }
        val multiple = parameters.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
        if (images && Build.VERSION.SDK_INT >= 33) {
            val photos = Intent(MediaStore.ACTION_PICK_IMAGES).apply {
                type = "image/*"
                if (multiple) putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit())
            }
            try {
                filePicker.launch(photos)
                return
            } catch (_: ActivityNotFoundException) {
                // Some devices only expose the document picker.
            }
        }
        val document = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (images) "image/*" else "*/*"
            if (motionOriginal) putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(
                "image/jpeg", "image/heic", "image/heif", "image/avif", "application/octet-stream"
            ))
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        }
        try {
            filePicker.launch(document)
        } catch (_: ActivityNotFoundException) {
            fileCallback?.onReceiveValue(null)
            fileCallback = null
            toast(R.string.picker_unavailable)
        }
    }

    private fun isUserFile(uri: Uri): Boolean {
        val authority = uri.authority ?: return false
        if (uri.scheme != "content" || '@' in authority) return false
        val provider = packageManager.resolveContentProvider(authority, 0)
        return provider?.packageName != packageName &&
            checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(),
                Intent.FLAG_GRANT_READ_URI_PERMISSION) == android.content.pm.PackageManager.PERMISSION_GRANTED
    }

    private fun showSettings() {
        if (selectedPage !== admin || admin.address == null) {
            editAddress(selectedPage)
            return
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.admin_settings)
            .setItems(arrayOf(getText(R.string.server_settings), getText(R.string.login_settings))) { _, option ->
                if (option == 0) editAddress(admin) else showLoginSettings()
            }
            .show()
    }

    private fun showLoginSettings() {
        val origin = admin.address ?: return
        val password = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine()
            setHint(R.string.admin_password)
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        val content = FrameLayout(this).apply {
            setPadding(dp(20), 0, dp(20), 0)
            addView(password, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        }
        val builder = AlertDialog.Builder(this)
            .setTitle(R.string.login_settings)
            .setMessage(R.string.login_description)
            .setView(content)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.save_and_login, null)
        if (credentials.contains(origin)) {
            builder.setNeutralButton(R.string.forget_password) { _, _ ->
                forgetLogin(origin)
                toast(R.string.password_forgotten)
            }
        }
        val dialog = builder.create()
        dialog.setOnShowListener {
            val submit = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            fun setPending(pending: Boolean) {
                submit.isEnabled = !pending
                submit.setText(if (pending) R.string.saving_login else R.string.save_and_login)
                password.isEnabled = !pending
                dialog.setCancelable(!pending)
                dialog.getButton(AlertDialog.BUTTON_NEGATIVE).isEnabled = !pending
                dialog.getButton(AlertDialog.BUTTON_NEUTRAL)?.isEnabled = !pending
            }
            submit.setOnClickListener {
                if (password.text.isEmpty()) {
                    password.error = getString(R.string.password_required)
                    return@setOnClickListener
                }
                setPending(true)
                signIn(origin, password.text.toString()) { error ->
                    if (!dialog.isShowing) return@signIn
                    if (error == null) {
                        dialog.dismiss()
                        toast(R.string.password_saved)
                    } else if (error == R.string.password_storage_failed) {
                        dialog.dismiss()
                        toast(error)
                    } else {
                        setPending(false)
                        password.error = getString(error)
                    }
                }
            }
        }
        dialog.show()
    }

    private fun maybeAutoLogin() {
        val origin = admin.address ?: return
        val browser = admin.browser ?: return
        if (signingIn || admin.failed || SystemClock.elapsedRealtime() < retryLoginAfter ||
            !belongsToSite(browser.url, origin) || !credentials.contains(origin)) return
        signIn(origin)
    }

    private fun signIn(origin: URI, password: String? = null, complete: (Int?) -> Unit = {}) {
        if (signingIn) {
            complete(R.string.login_in_progress)
            return
        }
        val revision = ++loginRevision
        signingIn = true
        val automatic = password == null
        val address = origin.toASCIIString()
        val cookies = CookieManager.getInstance()
        val session = AdminSession(origin, cookies.getCookie(address))
        loginExecutor.execute {
            val result = runCatching {
                if (!automatic) {
                    session.signIn(requireNotNull(password))
                } else {
                    when (session.isActive()) {
                        true -> null
                        false -> {
                            val stored = runCatching { credentials.read(origin) }.getOrNull()
                            if (stored == null) SignInResult(401) else session.signIn(stored)
                        }
                        null -> SignInResult(0)
                    }
                }
            }.getOrElse { SignInResult(0) }
            runOnUiThread {
                if (!isCurrentLogin(origin, revision)) return@runOnUiThread
                val cookie = result?.cookie
                if (cookie == null) {
                    signingIn = false
                    if (result != null) reportLoginFailure(origin, automatic, result.status, complete)
                    return@runOnUiThread
                }
                cookies.setCookie(address, cookie) { accepted ->
                    if (!isCurrentLogin(origin, revision)) return@setCookie
                    signingIn = false
                    if (!accepted) {
                        reportLoginFailure(origin, automatic, 0, complete)
                        return@setCookie
                    }
                    val error = if (password != null && runCatching {
                            credentials.save(origin, password)
                        }.isFailure) R.string.password_storage_failed else null
                    restoreAdminSession()
                    complete(error)
                }
            }
        }
    }

    private fun isCurrentLogin(origin: URI, revision: Int): Boolean =
        !isFinishing && !isDestroyed && admin.address == origin && loginRevision == revision

    private fun reportLoginFailure(origin: URI, automatic: Boolean, status: Int, complete: (Int?) -> Unit) {
        if (automatic) {
            retryLoginAfter = SystemClock.elapsedRealtime() + 60_000
            if (status == 401) {
                credentials.forget(origin)
                if (selectedPage === admin) toast(R.string.saved_password_invalid)
            }
        } else {
            complete(when (status) {
                401 -> R.string.password_invalid
                429 -> R.string.login_rate_limited
                else -> R.string.login_failed
            })
        }
    }

    private fun restoreAdminSession() {
        val browser = admin.browser
        if (browser == null || admin.failed || !belongsToSite(browser.url, admin.address)) {
            loadPage(admin)
            return
        }
        browser.evaluateJavascript("document.getElementById('shell')?.hidden === false") { signedIn ->
            if (browser === admin.browser && signedIn != "true") browser.reload()
        }
    }

    private fun forgetLogin(origin: URI) {
        loginRevision++
        signingIn = false
        retryLoginAfter = 0
        credentials.forget(origin)
    }

    private fun editAddress(page: Page) {
        val isAdmin = page === admin
        val suggestion = getString(if (isAdmin) R.string.server_hint else R.string.blog_hint)
        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            hint = suggestion
            setText(page.address?.toString() ?: if (isAdmin) suggestion else "")
            selectAll()
            minHeight = dp(48)
        }
        val fields = FrameLayout(this).apply {
            setPadding(dp(20), 0, dp(20), 0)
            addView(input, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle(page.addressLabel)
            .setMessage(page.setup)
            .setView(fields)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.connect, null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val next = if (isAdmin) parseSiteAddress(input.text.toString())
                    else parseBlogAddress(input.text.toString())
                if (next == null) {
                    input.error = getString(if (isAdmin) R.string.server_invalid else R.string.blog_invalid)
                } else if (next == page.address && !page.failed) {
                    dialog.dismiss()
                } else {
                    val connect = {
                        dialog.dismiss()
                        val changed = next != page.address
                        if (changed) destroyWebView(page)
                        page.address = next
                        if (isAdmin) {
                            preferences.edit().putString("origin", next.toString()).apply()
                            if (changed) {
                                destroyWebView(blog)
                                blog.address = savedBlogAddress()
                                blog.failed = false
                            }
                        } else {
                            preferences.edit().putString(blogPreferenceKey(), next.toString()).apply()
                        }
                        loadPage(page)
                    }
                    if (isAdmin && next != page.address && page.browser != null) {
                        AlertDialog.Builder(this)
                            .setTitle(R.string.server_change_title)
                            .setMessage(R.string.server_change_message)
                            .setNegativeButton(android.R.string.cancel, null)
                            .setPositiveButton(R.string.connect) { _, _ -> connect() }
                            .show()
                    } else {
                        connect()
                    }
                }
            }
        }
        dialog.show()
    }

    private fun showBlog() {
        selectPage(blog)
        if (blog.address != null) return
        val owner = admin.address
        detectBlogAddress { detected ->
            if (owner != admin.address || blog.address != null || isFinishing || isDestroyed) return@detectBlogAddress
            blog.address = detected ?: defaultBlogAddress()
            if (selectedPage === blog) displaySelectedPage()
        }
    }

    private fun blogPreferenceKey() = "blog:${admin.address ?: ""}"

    private fun savedBlogAddress() =
        parseBlogAddress(preferences.getString(blogPreferenceKey(), "").orEmpty())

    private fun defaultBlogAddress(): URI? =
        if (admin.address?.toString() == getString(R.string.server_hint)) {
            parseBlogAddress(getString(R.string.blog_hint))
        } else null

    private fun parseBlogAddress(value: String): URI? =
        parseSiteAddress(value, allowPath = true)?.takeUnless {
            belongsToSite(it.toString(), admin.address)
        }

    private fun detectBlogAddress(complete: (URI?) -> Unit) {
        val browser = admin.browser
        if (browser == null || !belongsToSite(browser.url, admin.address)) {
            complete(null)
            return
        }
        browser.evaluateJavascript(
            "(() => { const link = document.getElementById('site-link'); " +
                "return link && !link.hidden ? link.href : null; })()"
        ) { result ->
            if (browser !== admin.browser || !belongsToSite(browser.url, admin.address)) {
                complete(null)
            } else {
                val value = runCatching { JSONTokener(result).nextValue() as? String }.getOrNull()
                complete(value?.let(::parseBlogAddress))
            }
        }
    }

    private fun followExternalLink(page: Page, link: Uri) {
        if (page !== admin) {
            openInBrowser(link)
            return
        }
        val browser = admin.browser
        detectBlogAddress { detected ->
            if (selectedPage !== admin || browser !== admin.browser || isFinishing || isDestroyed) {
                return@detectBlogAddress
            }
            val address = listOfNotNull(blog.address, detected, defaultBlogAddress())
                .firstOrNull { belongsToSite(link.toString(), it) }
            if (address == null) {
                openInBrowser(link)
                return@detectBlogAddress
            }
            if (blog.address != address) {
                destroyWebView(blog)
                blog.address = address
            }
            selectPage(blog, link.toString())
        }
    }

    private fun openInBrowser(link: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, link))
        } catch (_: ActivityNotFoundException) {
            toast(R.string.browser_unavailable)
        }
    }

    private fun selectPage(page: Page, destination: String? = null) {
        if (selectedPage !== page) {
            currentFocus?.let { focused ->
                getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(focused.windowToken, 0)
                focused.clearFocus()
            }
            if (selectedPage === admin) notifyAdmin("pause")
            selectedPage.browser?.onPause()
            selectedPage = page
            page.browser?.onResume()
            if (page === admin) {
                notifyAdmin("resume")
                maybeAutoLogin()
            }
        }
        displaySelectedPage(destination)
    }

    private fun displaySelectedPage(destination: String? = null) {
        val page = selectedPage
        if (destination != null || (page.address != null && page.browser == null && !page.failed)) {
            loadPage(page, destination)
        } else renderPage()
    }

    private fun refreshCurrentPage() {
        val page = selectedPage
        val current = page.browser?.url?.takeIf { belongsToSite(it, page.address) }
        loadPage(page, current, forceRefresh = true)
    }

    private fun loadPage(page: Page, destination: String? = null, forceRefresh: Boolean = false) {
        val address = destination ?: page.address?.toString() ?: return
        if (!belongsToSite(address, page.address)) return
        val browser = page.browser ?: createWebView(page)
        if (forceRefresh) {
            if (page.refreshCacheMode != null) return
            page.refreshCacheMode = browser.settings.cacheMode
            browser.settings.cacheMode = WebSettings.LOAD_NO_CACHE
        }
        page.failed = false
        renderPage()
        if (browser.url == address) browser.reload() else browser.loadUrl(address)
    }

    private fun finishRefresh(page: Page) {
        val previousMode = page.refreshCacheMode ?: return
        page.browser?.settings?.cacheMode = previousMode
        page.refreshCacheMode = null
        page.refreshStarted = false
        if (page === selectedPage) refresh.isEnabled = page.address != null
    }

    private fun markFailed(page: Page) {
        finishRefresh(page)
        page.failed = true
        if (page === selectedPage) renderPage()
    }

    private fun renderPage() {
        val page = selectedPage
        styleToolbarButton(adminTab, page === admin)
        styleToolbarButton(blogTab, page === blog)
        refresh.isEnabled = page.address != null && page.refreshCacheMode == null
        settings.setText(if (page === admin && page.address != null) R.string.admin_settings else page.addressLabel)
        val available = !page.failed && page.browser != null
        admin.browser?.visibility = if (page === admin && available) View.VISIBLE else View.GONE
        blog.browser?.visibility = if (page === blog && available) View.VISIBLE else View.GONE
        message.visibility = if (available) View.GONE else View.VISIBLE
        if (available) return
        val title = when {
            page.failed -> page.connectionError
            page === admin -> R.string.app_name
            else -> R.string.blog_tab
        }
        messageTitle.setText(title)
        messageBody.setText(if (page.failed) R.string.connection_description else page.setup)
        retry.visibility = if (page.failed) View.VISIBLE else View.GONE
    }

    private fun confirmExit() {
        AlertDialog.Builder(this)
            .setTitle(R.string.close_title)
            .setMessage(R.string.close_message)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.close) { _, _ -> finish() }
            .show()
    }

    private fun action(label: Int, invoke: () -> Unit): Button = Button(this).apply {
        setText(label)
        minHeight = dp(48)
        setOnClickListener { invoke() }
    }

    private fun toolbarButton(label: Int, invoke: () -> Unit) = action(label, invoke).apply {
        isAllCaps = false
        setSingleLine(false)
        gravity = Gravity.CENTER
        textSize = 15f
        letterSpacing = 0f
        background = null
        minWidth = 0
        setPadding(dp(4), 0, dp(4), 0)
        styleToolbarButton(this, selected = false)
    }

    private fun styleToolbarButton(button: Button, selected: Boolean) {
        if (button.background is RippleDrawable && button.isSelected == selected) return
        button.isSelected = selected
        button.setTextColor(ColorStateList(
            arrayOf(intArrayOf(-android.R.attr.state_enabled), intArrayOf()),
            intArrayOf(0x66314B42, if (selected) Color.rgb(13, 73, 55) else Color.rgb(49, 75, 66))
        ))
        val pill = GradientDrawable().apply {
            cornerRadius = dp(12).toFloat()
            setColor(if (selected) Color.rgb(209, 232, 220) else Color.TRANSPARENT)
        }
        val mask = GradientDrawable().apply {
            cornerRadius = pill.cornerRadius
            setColor(Color.WHITE)
        }
        button.background = RippleDrawable(ColorStateList.valueOf(0x220D4937), pill, mask)
    }

    private fun toast(message: Int) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density + .5f).toInt()

    override fun onResume() {
        super.onResume()
        selectedPage.browser?.onResume()
        if (selectedPage === admin) {
            notifyAdmin("resume")
            maybeAutoLogin()
        }
    }

    override fun onPause() {
        if (selectedPage === admin) notifyAdmin("pause")
        selectedPage.browser?.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    private fun notifyAdmin(event: String) {
        val browser = admin.browser ?: return
        if (belongsToSite(browser.url, admin.address)) browser.evaluateJavascript(
            "window.dispatchEvent(new Event('firefly-admin-$event'))", null
        )
    }

    private fun destroyWebView(page: Page) {
        finishRefresh(page)
        if (page === admin) {
            loginRevision++
            signingIn = false
            retryLoginAfter = 0
            fileCallback?.onReceiveValue(null)
            fileCallback = null
        }
        page.browser?.let { browser ->
            content.removeView(browser)
            browser.destroy()
        }
        page.browser = null
    }

    override fun onDestroy() {
        loginExecutor.shutdownNow()
        destroyWebView(blog)
        destroyWebView(admin)
        super.onDestroy()
    }

    companion object {
        private const val REMEMBER_LOGIN_LINK = "firefly-admin://remember-login"
        private const val REMEMBER_LOGIN_BUTTON = """
            (() => {
                const form = document.getElementById('login-form');
                const submit = form?.querySelector('button[type="submit"]');
                if (!submit || document.getElementById('firefly-admin-remember-login')) return;
                const action = document.createElement('a');
                action.id = 'firefly-admin-remember-login';
                action.className = 'button';
                action.href = '$REMEMBER_LOGIN_LINK';
                action.textContent = '保存密码并自动登录';
                submit.after(action);
            })()
        """
        private val imageExtensions = setOf(".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp", ".heic", ".heif")
    }
}
