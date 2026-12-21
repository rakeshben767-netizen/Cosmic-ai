package com.cosmicai.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.cosmicai.ads.UnityAdsManager
import com.cosmicai.billing.PlayBillingManager
import com.cosmicai.bridge.CosmicNativeBridge
import com.cosmicai.security.CosmicAssetVault
import com.cosmicai.security.CosmicSecurityGuard
import com.cosmicai.security.SecurityReport
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import com.google.android.material.snackbar.Snackbar
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private var webView: WebView? = null
    private lateinit var rootContainer: FrameLayout
    private var isSecurityBlocked: Boolean = false
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var authPopupDialog: Dialog? = null
    private var authPopupWebView: WebView? = null
    private var pendingPopupDismissRunnable: Runnable? = null
    private var isActivityResumed: Boolean = false
    private val pendingSnackbarMessages = ArrayDeque<String>()

    private val requestPermissionsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val pending = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (pending != null) {
                val needsAudio = pending.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                val audioOk = !needsAudio || results[Manifest.permission.RECORD_AUDIO] == true || hasPermission(Manifest.permission.RECORD_AUDIO)
                if (audioOk) {
                    pending.grant(pending.resources)
                } else {
                    pending.deny()
                }
            }
            com.cosmicai.automation.PhoneControlManager.refreshStatusSnapshot(this)
        }

    private val safDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) {
                try {
                    contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: Exception) {
                    // optional
                }
                try {
                    val mime = contentResolver.getType(uri) ?: "*/*"
                    val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, mime)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(viewIntent, "Open file via COSMIC AI"))
                } catch (_: Exception) {
                    // ignore if no viewer installed
                }
            }
        }

    private val screenRecordConsentLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val data = result.data
            if (result.resultCode == RESULT_OK && data != null) {
                com.cosmicai.automation.BackgroundAssistantService.startScreenRecordingWithConsent(
                    this,
                    result.resultCode,
                    data
                )
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        com.cosmicai.automation.AutomationHistoryManager.ensureLoaded(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        applyFullScreenMode()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        WebView.setWebContentsDebuggingEnabled(false)

        val initialSecurity = CosmicSecurityGuard.verify(this)
        if (!initialSecurity.secure && initialSecurity.reasonCode != "BLOCKED_TAMPER_TOOL") {
            showSecurityShieldScreen(initialSecurity)
            return
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/") { path ->
                val cleanPath = if (path.isEmpty() || path == "/") "index.html" else path.trimStart('/')
                try {
                    val stream = CosmicAssetVault.openStream(this@MainActivity, cleanPath) ?: return@addPathHandler null
                    val mimeType = when {
                        cleanPath.endsWith(".html") -> "text/html"
                        cleanPath.endsWith(".js") || cleanPath.endsWith(".mjs") -> "application/javascript"
                        cleanPath.endsWith(".css") -> "text/css"
                        cleanPath.endsWith(".json") -> "application/json"
                        cleanPath.endsWith(".svg") -> "image/svg+xml"
                        cleanPath.endsWith(".png") -> "image/png"
                        cleanPath.endsWith(".jpg") || cleanPath.endsWith(".jpeg") -> "image/jpeg"
                        cleanPath.endsWith(".woff2") -> "font/woff2"
                        else -> "application/octet-stream"
                    }
                    val headers = mapOf(
                        "Access-Control-Allow-Origin" to "*",
                        "Cache-Control" to "no-cache"
                    )
                    WebResourceResponse(mimeType, "UTF-8", 200, "OK", headers, stream)
                } catch (_: Exception) {
                    null
                }
            }
            .build()

        val activeWebView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0c1220"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                javaScriptCanOpenWindowsAutomatically = true
                setSupportMultipleWindows(true)
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(
                CosmicNativeBridge(this@MainActivity),
                "CosmicAndroidBridge"
            )
        }
        webView = activeWebView

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#060913"))
            addView(
                activeWebView,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(
                cutout.left,
                cutout.top,
                cutout.right,
                maxOf(cutout.bottom, ime.bottom)
            )
            windowInsets
        }
        setContentView(rootContainer)

        if (!BuildConfig.IS_ADMIN_APP) {
            UnityAdsManager.attachActivity(this)
            UnityAdsManager.initialize(applicationContext)
            observeUnityAds()
        }
        PlayBillingManager.attachActivity(this)
        PlayBillingManager.initialize(applicationContext)
        observePlayBilling()
        com.cosmicai.automation.BackgroundAssistantQuotaManager.ensureLoaded(applicationContext)
        com.cosmicai.automation.BackgroundAssistantQuotaManager.setOnStateChangedListener { json ->
            val payload = json.toString()
            runOnUiThread {
                webView?.evaluateJavascript(
                    "window.__onCosmicBackgroundAssistantState && window.__onCosmicBackgroundAssistantState($payload);",
                    null
                )
            }
        }

        activeWebView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (!BuildConfig.IS_ADMIN_APP) {
                    pushUnityStateToWebView()
                }
                pushBackgroundAssistantStateToWebView()
            }
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                return assetLoader.shouldInterceptRequest(url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase() ?: ""
                if (scheme == "tel" || scheme == "mailto") {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    return true
                }
                if (url.host == "appassets.androidplatform.net") {
                    return false
                }
                if (scheme == "https") {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    return true
                }
                return false
            }
        }

        activeWebView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                dismissAuthPopup()

                val popup = WebView(this@MainActivity).apply {
                    setBackgroundColor(Color.parseColor("#060913"))
                    settings.apply {
                        javaScriptEnabled = true
                        domStorageEnabled = true
                        databaseEnabled = true
                        javaScriptCanOpenWindowsAutomatically = true
                        setSupportMultipleWindows(false)
                        useWideViewPort = true
                        loadWithOverviewMode = true
                        setSupportZoom(true)
                        builtInZoomControls = true
                        displayZoomControls = false
                        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                        userAgentString = userAgentString
                            .replace("; wv", "")
                            .replace(Regex("""Version/\d+(?:\.\d+)?\s*"""), "")
                    }
                    CookieManager.getInstance().setAcceptCookie(true)
                    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                    webViewClient = object : WebViewClient() {
                        override fun onPageFinished(popupView: WebView?, url: String?) {
                            super.onPageFinished(popupView, url)
                            CookieManager.getInstance().flush()
                        }

                        override fun shouldOverrideUrlLoading(
                            popupView: WebView?,
                            request: WebResourceRequest?
                        ): Boolean {
                            val uri = request?.url ?: return false
                            val scheme = uri.scheme?.lowercase() ?: ""
                            if (scheme == "https" || scheme == "http") {
                                return false
                            }
                            return true
                        }
                    }
                    webChromeClient = object : WebChromeClient() {
                        override fun onCloseWindow(window: WebView?) {
                            CookieManager.getInstance().flush()
                            scheduleAuthPopupDismiss()
                        }
                    }
                }

                val popupTopBar = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setBackgroundColor(Color.parseColor("#0b1120"))
                    val padH = (16 * resources.displayMetrics.density).toInt()
                    val padV = (10 * resources.displayMetrics.density).toInt()
                    setPadding(padH, padV, padH, padV)

                    val titleView = TextView(this@MainActivity).apply {
                        text = "Sign in with Google"
                        setTextColor(Color.WHITE)
                        textSize = 14f
                        layoutParams = LinearLayout.LayoutParams(
                            0,
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            1f
                        )
                    }
                    val closeBtn = Button(this@MainActivity).apply {
                        text = "Close"
                        isAllCaps = false
                        setTextColor(Color.parseColor("#38bdf8"))
                        setBackgroundColor(Color.TRANSPARENT)
                        setOnClickListener { dismissAuthPopup() }
                    }
                    addView(titleView)
                    addView(closeBtn)
                }

                val popupRoot = LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    setBackgroundColor(Color.parseColor("#060913"))
                    addView(
                        popupTopBar,
                        LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        )
                    )
                    addView(
                        popup,
                        LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            0,
                            1f
                        )
                    )
                }
                ViewCompat.setOnApplyWindowInsetsListener(popupRoot) { v, insets ->
                    val sys = insets.getInsets(
                        WindowInsetsCompat.Type.systemBars() or
                            WindowInsetsCompat.Type.displayCutout() or
                            WindowInsetsCompat.Type.ime()
                    )
                    v.setPadding(sys.left, sys.top, sys.right, sys.bottom)
                    WindowInsetsCompat.CONSUMED
                }

                val dialog = Dialog(
                    this@MainActivity,
                    android.R.style.Theme_Material_NoActionBar_Fullscreen
                ).apply {
                    setContentView(
                        popupRoot,
                        ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    )
                    setOnDismissListener {
                        CookieManager.getInstance().flush()
                        authPopupWebView?.destroy()
                        authPopupWebView = null
                        authPopupDialog = null
                    }
                    show()
                }

                authPopupWebView = popup
                authPopupDialog = dialog
                transport.webView = popup
                resultMsg.sendToTarget()
                return true
            }

            override fun onCloseWindow(window: WebView?) {
                scheduleAuthPopupDismiss()
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val missing = mutableListOf<String>()
                    if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                        !hasPermission(Manifest.permission.RECORD_AUDIO)
                    ) {
                        missing.add(Manifest.permission.RECORD_AUDIO)
                    }
                    if (missing.isNotEmpty()) {
                        pendingWebPermissionRequest?.deny()
                        pendingWebPermissionRequest = request
                        AlertDialog.Builder(this@MainActivity)
                            .setTitle("Why COSMIC AI needs Microphone")
                            .setMessage("Microphone access is used only while live voice mode or voice dictation is active so you can talk with Cosmic AI. If you decline, text chat continues to work smoothly.")
                            .setPositiveButton("Continue") { _, _ ->
                                requestPermissionsLauncher.launch(missing.toTypedArray())
                            }
                            .setNegativeButton("Not Now") { _, _ ->
                                val pending = pendingWebPermissionRequest
                                pendingWebPermissionRequest = null
                                pending?.deny()
                            }
                            .setCancelable(false)
                            .show()
                    } else {
                        request.grant(request.resources)
                    }
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val active = webView
                if (active != null && active.canGoBack()) {
                    active.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        activeWebView.loadUrl("https://appassets.androidplatform.net/index.html")
    }

    fun hasPermission(perm: String): Boolean {
        return ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
    }

    fun requestContactsPermissionOnDemand() {
        runOnUiThread {
            if (!hasPermission(Manifest.permission.READ_CONTACTS)) {
                AlertDialog.Builder(this)
                    .setTitle("Why COSMIC AI needs Contacts")
                    .setMessage("Contacts permission is only used on-device when you ask Cosmic AI to find a contact for WhatsApp or the Phone dialer. Contacts are never uploaded in bulk, and the app continues normally if you decline.")
                    .setPositiveButton("Allow Access") { _, _ ->
                        requestPermissionsLauncher.launch(arrayOf(Manifest.permission.READ_CONTACTS))
                    }
                    .setNegativeButton("Decline", null)
                    .show()
            }
        }
    }

    fun requestMediaPermissionOnDemand() {
        runOnUiThread {
            val perms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
            } else {
                arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
            }
            if (perms.any { !hasPermission(it) }) {
                AlertDialog.Builder(this)
                    .setTitle("Why COSMIC AI needs Photos & Media")
                    .setMessage("Media access is used only when you ask COSMIC AI to search visible photos or videos on your device.")
                    .setPositiveButton("Allow Access") { _, _ ->
                        requestPermissionsLauncher.launch(perms)
                    }
                    .setNegativeButton("Decline", null)
                    .show()
            }
        }
    }

    fun requestScreenRecordingConsent() {
        runOnUiThread {
            val mpm = getSystemService(MEDIA_PROJECTION_SERVICE) as? android.media.projection.MediaProjectionManager
                ?: return@runOnUiThread
            screenRecordConsentLauncher.launch(mpm.createScreenCaptureIntent())
        }
    }

    fun launchSafDocumentPicker(mimeType: String = "*/*") {
        runOnUiThread {
            safDocumentLauncher.launch(arrayOf(mimeType))
        }
    }

    private fun observeUnityAds() {
        lifecycleScope.launch {
            UnityAdsManager.userMessages.collect { message ->
                if (isActivityResumed) {
                    Snackbar.make(rootContainer, message, Snackbar.LENGTH_LONG).show()
                } else {
                    pendingSnackbarMessages.addLast(message)
                }
                val quoted = JSONObject.quote(message)
                webView?.evaluateJavascript(
                    "window.__onCosmicUnityAdsMessage && window.__onCosmicUnityAdsMessage($quoted);",
                    null
                )
            }
        }
        lifecycleScope.launch {
            UnityAdsManager.ruleEvents.collect { event ->
                val payload = event.toJson().toString()
                webView?.evaluateJavascript(
                    "window.__onCosmicUnityAdsRuleEvent && window.__onCosmicUnityAdsRuleEvent($payload);",
                    null
                )
            }
        }
        lifecycleScope.launch {
            combine(
                UnityAdsManager.sdkStatus,
                UnityAdsManager.rewardedState,
                UnityAdsManager.interstitialState,
                UnityAdsManager.counters
            ) { _, _, _, _ ->
                UnityAdsManager.getSnapshotJson().toString()
            }.collect { snapshotJson ->
                webView?.evaluateJavascript(
                    "window.__onCosmicUnityAdsState && window.__onCosmicUnityAdsState($snapshotJson);",
                    null
                )
            }
        }
    }

    private fun observePlayBilling() {
        lifecycleScope.launch {
            PlayBillingManager.billingEvents.collect { event ->
                val payload = event.toString()
                webView?.evaluateJavascript(
                    "window.__onCosmicPlayBillingEvent && window.__onCosmicPlayBillingEvent($payload);",
                    null
                )
            }
        }
    }

    private fun pushUnityStateToWebView() {
        val snapshotJson = UnityAdsManager.getSnapshotJson().toString()
        webView?.evaluateJavascript(
            "window.__onCosmicUnityAdsState && window.__onCosmicUnityAdsState($snapshotJson);",
            null
        )
    }

    private fun pushBackgroundAssistantStateToWebView() {
        val json = com.cosmicai.automation.BackgroundAssistantQuotaManager.getSnapshotJson(this).toString()
        runOnUiThread {
            webView?.evaluateJavascript(
                "window.__onCosmicBackgroundAssistantState && window.__onCosmicBackgroundAssistantState($json);",
                null
            )
        }
    }

    private fun applyFullScreenMode() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
            systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyFullScreenMode()
        }
    }

    fun startNativeGoogleSignIn(webClientId: String?) {
        val resolvedClientId = webClientId?.trim()?.takeIf { it.isNotEmpty() }
            ?: getString(R.string.default_web_client_id)
        if (resolvedClientId.isEmpty()) {
            dispatchNativeGoogleResult(
                JSONObject().apply {
                    put("ok", false)
                    put("fallbackToWebPopup", true)
                    put("message", "Missing Google Web Client ID.")
                }
            )
            return
        }

        runOnUiThread {
            lifecycleScope.launch {
                try {
                    val credentialManager = CredentialManager.create(this@MainActivity)
                    val googleOption = GetSignInWithGoogleOption.Builder(resolvedClientId)
                        .build()
                    val request = GetCredentialRequest.Builder()
                        .addCredentialOption(googleOption)
                        .build()
                    val result = credentialManager.getCredential(
                        context = this@MainActivity,
                        request = request
                    )
                    val credential = result.credential
                    if (credential is CustomCredential &&
                        credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                    ) {
                        val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                        dispatchNativeGoogleResult(
                            JSONObject().apply {
                                put("ok", true)
                                put("idToken", googleCred.idToken)
                                put("email", googleCred.id)
                                put("displayName", googleCred.displayName ?: "")
                            }
                        )
                    } else {
                        dispatchNativeGoogleResult(
                            JSONObject().apply {
                                put("ok", false)
                                put("fallbackToWebPopup", true)
                                put("message", "Unsupported credential type returned.")
                            }
                        )
                    }
                } catch (e: GetCredentialCancellationException) {
                    dispatchNativeGoogleResult(
                        JSONObject().apply {
                            put("ok", false)
                            put("fallbackToWebPopup", true)
                            put("message", e.message ?: "Google Sign-In fallback to in-app window.")
                        }
                    )
                } catch (e: GoogleIdTokenParsingException) {
                    dispatchNativeGoogleResult(
                        JSONObject().apply {
                            put("ok", false)
                            put("fallbackToWebPopup", true)
                            put("message", e.message ?: "Could not parse Google ID token.")
                        }
                    )
                } catch (e: GetCredentialException) {
                    dispatchNativeGoogleResult(
                        JSONObject().apply {
                            put("ok", false)
                            put("fallbackToWebPopup", true)
                            put("message", e.message ?: "Google account picker unavailable.")
                        }
                    )
                } catch (e: Exception) {
                    dispatchNativeGoogleResult(
                        JSONObject().apply {
                            put("ok", false)
                            put("fallbackToWebPopup", true)
                            put("message", e.message ?: "Native Google Sign-In failed.")
                        }
                    )
                }
            }
        }
    }

    private fun dispatchNativeGoogleResult(payload: JSONObject) {
        val json = payload.toString()
        runOnUiThread {
            webView?.evaluateJavascript(
                "window.__onCosmicNativeGoogleSignIn && window.__onCosmicNativeGoogleSignIn($json);",
                null
            )
        }
    }

    private fun showSecurityShieldScreen(report: SecurityReport) {
        isSecurityBlocked = true
        dismissAuthPopup()
        webView?.stopLoading()
        webView?.destroy()
        webView = null

        val dp = resources.displayMetrics.density
        val padH = (24 * dp).toInt()
        val padV = (32 * dp).toInt()

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#060913"))
            setPadding(padH, padV, padH, padV)

            val badge = TextView(this@MainActivity).apply {
                text = "COSMIC SECURITY SHIELD"
                setTextColor(Color.parseColor("#F87171"))
                textSize = 12f
                letterSpacing = 0.14f
                gravity = Gravity.CENTER
            }
            val title = TextView(this@MainActivity).apply {
                text = "App Integrity Check Failed"
                setTextColor(Color.WHITE)
                textSize = 20f
                gravity = Gravity.CENTER
                setPadding(0, (12 * dp).toInt(), 0, (10 * dp).toInt())
            }
            val detail = TextView(this@MainActivity).apply {
                text = report.userMessage
                    ?: "Unsupported tampering, debugger, or modified bundle detected."
                setTextColor(Color.parseColor("#94A3B8"))
                textSize = 14f
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, (24 * dp).toInt())
            }
            val closeBtn = Button(this@MainActivity).apply {
                text = "Close App"
                isAllCaps = false
                setTextColor(Color.WHITE)
                setBackgroundColor(Color.parseColor("#EF4444"))
                setOnClickListener { finishAffinity() }
            }

            addView(badge)
            addView(title)
            addView(detail)
            addView(closeBtn)
        }

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#060913"))
            addView(
                card,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
        }
        setContentView(rootContainer)
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        applyFullScreenMode()

        val security = CosmicSecurityGuard.verify(this)
        if (!security.secure && security.reasonCode != "BLOCKED_TAMPER_TOOL") {
            showSecurityShieldScreen(security)
            return
        }
        if (isSecurityBlocked || webView == null) {
            return
        }

        if (!BuildConfig.IS_ADMIN_APP) {
            UnityAdsManager.attachActivity(this)
        }
        PlayBillingManager.attachActivity(this)
        while (true) {
            val msg = pendingSnackbarMessages.removeFirstOrNull() ?: break
            Snackbar.make(rootContainer, msg, Snackbar.LENGTH_LONG).show()
        }
        if (!BuildConfig.IS_ADMIN_APP) {
            pushUnityStateToWebView()
        }
        com.cosmicai.automation.BackgroundAssistantQuotaManager.setAppForeground(this, true)
        pushBackgroundAssistantStateToWebView()
    }

    override fun onPause() {
        isActivityResumed = false
        com.cosmicai.automation.BackgroundAssistantQuotaManager.setAppForeground(this, false)
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
            // ignore
        }
        super.onPause()
    }

    override fun onStop() {
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
            // ignore
        }
        super.onStop()
    }

    private fun scheduleAuthPopupDismiss() {
        runOnUiThread {
            if (!::rootContainer.isInitialized) return@runOnUiThread
            pendingPopupDismissRunnable?.let { rootContainer.removeCallbacks(it) }
            try {
                authPopupDialog?.hide()
            } catch (_: Exception) {
                // ignore
            }
            val runnable = Runnable { dismissAuthPopup() }
            pendingPopupDismissRunnable = runnable
            rootContainer.postDelayed(runnable, 1500L)
        }
    }

    fun dismissAuthPopup() {
        runOnUiThread {
            if (::rootContainer.isInitialized) {
                pendingPopupDismissRunnable?.let { rootContainer.removeCallbacks(it) }
            }
            pendingPopupDismissRunnable = null
            try {
                CookieManager.getInstance().flush()
            } catch (_: Exception) {
                // ignore
            }
            try {
                authPopupDialog?.dismiss()
            } catch (_: Exception) {
                // ignore
            }
            authPopupWebView?.destroy()
            authPopupWebView = null
            authPopupDialog = null
        }
    }

    override fun onDestroy() {
        dismissAuthPopup()
        com.cosmicai.automation.BackgroundAssistantQuotaManager.setOnStateChangedListener(null)
        if (!BuildConfig.IS_ADMIN_APP) {
            UnityAdsManager.detachActivity(this)
        }
        PlayBillingManager.detachActivity(this)
        webView?.destroy()
        webView = null
        super.onDestroy()
    }
}
