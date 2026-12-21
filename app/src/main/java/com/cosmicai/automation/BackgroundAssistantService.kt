package com.cosmicai.automation

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Environment
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.cosmicai.app.R
import com.cosmicai.ui.AutomationControlActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

/**
 * Persistent foreground assistant service with:
 * - Strict 4-ad / 24h unlock check via BackgroundAssistantQuotaManager (default OFF).
 * - Mode-aware wake-word activation ("COSMIC" for Normal, "COSMIC BADMASH" for Badmash — never Ultron).
 * - Independent 30m/30m active-phase usage accounting (idle & foreground never counted).
 * - Online AI follow-up conversation window using existing COSMIC /api/chat and /api/tts voices.
 * - Immediate STOP notification control, FloatingAssistantOverlay, and MediaProjection screen recording.
 */
class BackgroundAssistantService : Service() {

    companion object {
        const val CHANNEL_ID = "cosmic_background_assistant"
        const val NOTIFICATION_ID = 7071

        const val ACTION_START = "com.cosmicai.action.START_ASSISTANT"
        const val ACTION_STOP_ALL = "com.cosmicai.action.STOP_ALL_ASSISTANT"
        const val ACTION_TRIGGER_VOICE = "com.cosmicai.action.TRIGGER_VOICE"
        const val ACTION_SET_MODE = "com.cosmicai.action.SET_ASSISTANT_MODE"
        const val ACTION_TOGGLE_OVERLAY = "com.cosmicai.action.TOGGLE_OVERLAY"
        const val ACTION_START_SCREEN_RECORD = "com.cosmicai.action.START_SCREEN_RECORD"
        const val ACTION_STOP_SCREEN_RECORD = "com.cosmicai.action.STOP_SCREEN_RECORD"

        const val EXTRA_MODE = "mode"
        const val EXTRA_SHOW_OVERLAY = "show_overlay"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"

        private val _isRunning = MutableStateFlow(false)
        val isRunning: StateFlow<Boolean> = _isRunning.asStateFlow()

        private val _overlayVisible = MutableStateFlow(false)
        val overlayVisible: StateFlow<Boolean> = _overlayVisible.asStateFlow()

        private val _micActive = MutableStateFlow(false)
        val micActive: StateFlow<Boolean> = _micActive.asStateFlow()

        private val _isRecordingScreen = MutableStateFlow(false)
        val isRecordingScreen: StateFlow<Boolean> = _isRecordingScreen.asStateFlow()

        private val _lastNotice = MutableStateFlow<String?>(null)
        val lastNotice: StateFlow<String?> = _lastNotice.asStateFlow()

        @Volatile
        var lastRecordedFilePath: String? = null
            private set

        fun start(context: Context, mode: String = "normal", showOverlay: Boolean = true): ActionResult {
            val enableRes = BackgroundAssistantQuotaManager.setEnabled(context, true)
            if (!enableRes.ok) {
                _lastNotice.value = enableRes.message
                return enableRes
            }
            val intent = Intent(context, BackgroundAssistantService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_MODE, if (mode.equals("badmash", ignoreCase = true)) "badmash" else "normal")
                putExtra(EXTRA_SHOW_OVERLAY, showOverlay)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            return ActionResult(
                ok = true,
                message = "COSMIC Background Assistant started (${if (mode == "badmash") "Wake: COSMIC BADMASH" else "Wake: COSMIC"}).",
                data = enableRes.data
            )
        }

        fun updateMode(context: Context, mode: String) {
            val norm = if (mode.equals("badmash", ignoreCase = true)) "badmash" else "normal"
            val intent = Intent(context, BackgroundAssistantService::class.java).apply {
                action = ACTION_SET_MODE
                putExtra(EXTRA_MODE, norm)
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                // ignore if service not running
            }
        }

        fun stopAll(context: Context) {
            BackgroundAssistantQuotaManager.setEnabled(context, false)
            val intent = Intent(context, BackgroundAssistantService::class.java).apply {
                action = ACTION_STOP_ALL
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                context.stopService(Intent(context, BackgroundAssistantService::class.java))
            }
        }

        fun startScreenRecordingWithConsent(context: Context, resultCode: Int, data: Intent) {
            PermissionManager.screenCaptureConsentActive = true
            val intent = Intent(context, BackgroundAssistantService::class.java).apply {
                action = ACTION_START_SCREEN_RECORD
                putExtra(EXTRA_RESULT_CODE, resultCode)
                putExtra(EXTRA_RESULT_DATA, data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stopScreenRecording(context: Context) {
            PermissionManager.screenCaptureConsentActive = false
            val intent = Intent(context, BackgroundAssistantService::class.java).apply {
                action = ACTION_STOP_SCREEN_RECORD
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                // ignore if service not running
            }
        }
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var activeMode: String = "normal"
    private var overlay: FloatingAssistantOverlay? = null
    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var mediaRecorder: MediaRecorder? = null

    private var quotaTickerJob: Job? = null
    private var wakeLoopActive = false
    private var inFollowUpWindowUntilMs = 0L
    private var interactionJob: Job? = null
    private val rollingContext = mutableListOf<Pair<String, String>>() // speaker to text

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        overlay = FloatingAssistantOverlay(
            context = this,
            onSpeakClick = { triggerManualVoiceCommand() },
            onOpenHubClick = { openAutomationHub() },
            onStopAllClick = { PhoneControlManager.stopAllAutomation(applicationContext) }
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        BackgroundAssistantQuotaManager.ensureLoaded(this)
        when (intent?.action) {
            ACTION_STOP_ALL -> {
                handleStopEverything()
                return START_NOT_STICKY
            }
            ACTION_SET_MODE -> {
                val newMode = intent.getStringExtra(EXTRA_MODE) ?: "normal"
                activeMode = if (newMode.equals("badmash", ignoreCase = true)) "badmash" else "normal"
                BackgroundAssistantQuotaManager.clearAllActivePhases(this)
                inFollowUpWindowUntilMs = 0L
                val wakeLabel = if (activeMode == "badmash") "COSMIC BADMASH" else "COSMIC"
                updateNotification("Ready • Say \"$wakeLabel\" or tap Speak")
                overlay?.updateState("Wake: $wakeLabel", micActive = false, isAutomating = false)
                return START_STICKY
            }
            ACTION_STOP_SCREEN_RECORD -> {
                releaseScreenRecording()
                updateNotification("COSMIC Background Assistant active")
                return START_STICKY
            }
            ACTION_START_SCREEN_RECORD -> {
                val resCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
                val resData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(EXTRA_RESULT_DATA)
                }
                promoteToForeground(includeMediaProjection = true, includeMic = false)
                _isRunning.value = true
                if (resCode == Activity.RESULT_OK && resData != null) {
                    beginScreenRecording(resCode, resData)
                }
                return START_STICKY
            }
            ACTION_TRIGGER_VOICE -> {
                if (!BackgroundAssistantQuotaManager.isEnabledAndUnlocked(this)) {
                    _lastNotice.value = "Watch 4 rewarded ads to unlock Background Assistant."
                    openAutomationHub()
                    stopSelf()
                    return START_NOT_STICKY
                }
                promoteToForeground(
                    includeMediaProjection = _isRecordingScreen.value,
                    includeMic = PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO)
                )
                _isRunning.value = true
                triggerManualVoiceCommand()
                return START_STICKY
            }
            ACTION_TOGGLE_OVERLAY -> {
                if (overlay?.isVisible == true) {
                    overlay?.hide()
                    _overlayVisible.value = false
                } else if (PermissionManager.isOverlayPermissionGranted(this)) {
                    overlay?.show()
                    _overlayVisible.value = true
                }
                return START_STICKY
            }
            else -> {
                if (!BackgroundAssistantQuotaManager.isEnabledAndUnlocked(this)) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                activeMode = intent?.getStringExtra(EXTRA_MODE) ?: "normal"
                val wantOverlay = intent?.getBooleanExtra(EXTRA_SHOW_OVERLAY, true) ?: true
                val hasMic = PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO)
                promoteToForeground(includeMediaProjection = false, includeMic = hasMic)
                _isRunning.value = true
                if (wantOverlay && PermissionManager.isOverlayPermissionGranted(this)) {
                    overlay?.show()
                    _overlayVisible.value = true
                    val wakeLabel = if (activeMode == "badmash") "COSMIC BADMASH" else "COSMIC"
                    overlay?.updateState("Say \"$wakeLabel\"", micActive = false, isAutomating = false)
                } else {
                    _overlayVisible.value = false
                }
                startQuotaTicker()
                startWakeWordLoopIfEligible()
                PhoneControlManager.refreshStatusSnapshot(this)
                return START_STICKY
            }
        }
    }

    private fun startQuotaTicker() {
        quotaTickerJob?.cancel()
        quotaTickerJob = serviceScope.launch {
            while (isActive) {
                delay(1_000L)
                if (!BackgroundAssistantQuotaManager.isEnabledAndUnlocked(this@BackgroundAssistantService)) {
                    _lastNotice.value = "Background Assistant 24-hour unlock expired. Watch 4 rewarded ads to reactivate."
                    updateNotification("Unlock expired — watch 4 ads to reactivate")
                    handleStopEverything()
                    break
                }
                val (exhaustedMode, limitMsg) = BackgroundAssistantQuotaManager.tickAndCheckLimit(this@BackgroundAssistantService)
                if (exhaustedMode != null && limitMsg != null) {
                    VoiceCommandProcessor.stopSpeaking()
                    VoiceCommandProcessor.stopListening()
                    interactionJob?.cancel()
                    inFollowUpWindowUntilMs = 0L
                    _micActive.value = false
                    _lastNotice.value = limitMsg
                    updateNotification(limitMsg)
                    overlay?.updateState("Daily limit reached", micActive = false, isAutomating = false)
                }
            }
        }
    }

    /**
     * Android-supported wake-word listening loop while Background Assistant is enabled & unlocked.
     * IDLE waiting is NEVER counted toward the 30-minute daily limits — timer starts ONLY after
     * the mode's wake phrase ("COSMIC" / "COSMIC BADMASH") or manual Speak trigger starts an interaction!
     */
    private fun startWakeWordLoopIfEligible() {
        if (wakeLoopActive) return
        if (!PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO)) {
            updateNotification("Grant Mic permission to enable wake word")
            return
        }
        wakeLoopActive = true
        scheduleNextWakeListen(delayMs = 300L)
    }

    private fun scheduleNextWakeListen(delayMs: Long) {
        if (!wakeLoopActive || !_isRunning.value) return
        serviceScope.launch {
            delay(delayMs)
            if (!wakeLoopActive || !_isRunning.value) return@launch
            if (!BackgroundAssistantQuotaManager.isEnabledAndUnlocked(this@BackgroundAssistantService)) {
                return@launch
            }
            if (BackgroundAssistantQuotaManager.isModeLimitReached(this@BackgroundAssistantService, activeMode)) {
                val msg = BackgroundAssistantQuotaManager.limitMessageForMode(activeMode)
                _lastNotice.value = msg
                updateNotification(msg)
                scheduleNextWakeListen(4_000L)
                return@launch
            }
            VoiceCommandProcessor.startSingleVoiceUtterance(
                context = this@BackgroundAssistantService,
                onStateChange = { listening ->
                    _micActive.value = listening
                },
                onTranscript = { transcript ->
                    handleRecognizedUtterance(transcript, requireWakeWord = System.currentTimeMillis() > inFollowUpWindowUntilMs)
                },
                onError = {
                    // Restart wake listening quietly without charging idle quota time
                    _micActive.value = false
                    scheduleNextWakeListen(1_100L)
                }
            )
        }
    }

    private fun triggerManualVoiceCommand() {
        if (!BackgroundAssistantQuotaManager.isEnabledAndUnlocked(this)) {
            val msg = "Watch 4 rewarded ads to unlock Background Assistant."
            _lastNotice.value = msg
            updateNotification(msg)
            openAutomationHub()
            return
        }
        if (BackgroundAssistantQuotaManager.isModeLimitReached(this, activeMode)) {
            val msg = BackgroundAssistantQuotaManager.limitMessageForMode(activeMode)
            _lastNotice.value = msg
            updateNotification(msg)
            overlay?.updateState("Daily limit reached", micActive = false, isAutomating = false)
            return
        }
        if (!PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO)) {
            updateNotification("Mic permission needed in COSMIC app")
            overlay?.updateState("Mic permission needed", micActive = false, isAutomating = false)
            openAutomationHub()
            return
        }
        val phaseCheck = BackgroundAssistantQuotaManager.enterActivePhase(this, activeMode, BackgroundActivePhase.LISTENING)
        if (!phaseCheck.ok) {
            _lastNotice.value = phaseCheck.message
            updateNotification(phaseCheck.message)
            return
        }
        promoteToForeground(includeMediaProjection = _isRecordingScreen.value, includeMic = true)
        VoiceCommandProcessor.startSingleVoiceUtterance(
            context = this,
            onStateChange = { listening ->
                _micActive.value = listening
                overlay?.updateState(
                    if (listening) "Listening..." else "Processing...",
                    micActive = listening,
                    isAutomating = false
                )
            },
            onTranscript = { spokenCommand ->
                BackgroundAssistantQuotaManager.exitActivePhase(this, BackgroundActivePhase.LISTENING)
                handleRecognizedUtterance(spokenCommand, requireWakeWord = false)
            },
            onError = { err ->
                BackgroundAssistantQuotaManager.exitActivePhase(this, BackgroundActivePhase.LISTENING)
                _micActive.value = false
                overlay?.updateState("Tap Speak", micActive = false, isAutomating = false)
                updateNotification(err.take(90))
                PhoneControlManager.refreshStatusSnapshot(this)
                scheduleNextWakeListen(900L)
            }
        )
    }

    private fun handleRecognizedUtterance(rawTranscript: String, requireWakeWord: Boolean) {
        val clean = rawTranscript.trim()
        if (clean.isEmpty()) {
            scheduleNextWakeListen(700L)
            return
        }
        if (VoiceCommandProcessor.isStopCommand(clean)) {
            VoiceCommandProcessor.stopSpeaking()
            interactionJob?.cancel()
            inFollowUpWindowUntilMs = 0L
            BackgroundAssistantQuotaManager.clearAllActivePhases(this)
            val wakeLabel = if (activeMode == "badmash") "COSMIC BADMASH" else "COSMIC"
            updateNotification("Cancelled • Say \"$wakeLabel\" anytime")
            overlay?.updateState("Say \"$wakeLabel\"", micActive = false, isAutomating = false)
            scheduleNextWakeListen(900L)
            return
        }

        val commandText: String
        val targetMode = activeMode
        if (requireWakeWord) {
            val wake = VoiceCommandProcessor.detectWakeWord(clean, targetMode)
            if (!wake.matched) {
                // Idle utterance without matching COSMIC wake word — NEVER deduct quota!
                scheduleNextWakeListen(600L)
                return
            }
            commandText = wake.command
        } else {
            // Strip wake phrase cleanly if user repeated it inside follow-up window
            val wake = VoiceCommandProcessor.detectWakeWord(clean, targetMode)
            commandText = if (wake.matched && wake.command.isNotEmpty()) wake.command else clean
        }

        if (commandText.isEmpty()) {
            inFollowUpWindowUntilMs = System.currentTimeMillis() + 12_000L
            val greeting = if (targetMode == "badmash") "Haan bol bantai, kya scene hai?" else "Haan, boliye! Main sun rahi hoon."
            speakAndContinue(greeting, targetMode)
            return
        }

        executeActiveBackgroundCommand(commandText, targetMode)
    }

    private fun executeActiveBackgroundCommand(command: String, mode: String) {
        val procCheck = BackgroundAssistantQuotaManager.enterActivePhase(this, mode, BackgroundActivePhase.PROCESSING)
        if (!procCheck.ok) {
            _lastNotice.value = procCheck.message
            updateNotification(procCheck.message)
            overlay?.updateState("Daily limit reached", micActive = false, isAutomating = false)
            return
        }

        overlay?.updateState("Thinking...", micActive = false, isAutomating = true)
        updateNotification("Processing: ${command.take(60)}")

        interactionJob?.cancel()
        interactionJob = serviceScope.launch {
            val replyText = try {
                if (looksLikeDeviceOrPilotCommand(command)) {
                    val res = PhoneControlManager.runMultiStepAutomation(this@BackgroundAssistantService, command, mode)
                    res.message
                } else {
                    queryOnlineCosmicChat(command, mode)
                }
            } catch (e: Exception) {
                "Sorry, network error occurred: ${e.message}"
            } finally {
                BackgroundAssistantQuotaManager.exitActivePhase(this@BackgroundAssistantService, BackgroundActivePhase.PROCESSING)
            }

            synchronized(rollingContext) {
                rollingContext.add("user" to command)
                rollingContext.add("cosmic" to replyText)
                while (rollingContext.size > 12) rollingContext.removeAt(0)
            }
            AutomationHistoryManager.record(
                context = this@BackgroundAssistantService,
                userCommand = command,
                actionPerformed = replyText.take(180),
                applicationUsed = "COSMIC Background ($mode)",
                status = "SUCCESS"
            )
            inFollowUpWindowUntilMs = System.currentTimeMillis() + 14_000L
            speakAndContinue(replyText, mode)
        }
    }

    private fun speakAndContinue(text: String, mode: String) {
        val speakCheck = BackgroundAssistantQuotaManager.enterActivePhase(this, mode, BackgroundActivePhase.SPEAKING)
        if (!speakCheck.ok) {
            _lastNotice.value = speakCheck.message
            updateNotification(speakCheck.message)
            return
        }
        updateNotification(text.take(90))
        overlay?.updateState("Speaking...", micActive = false, isAutomating = true)
        serviceScope.launch {
            val spoken = VoiceCommandProcessor.speakWithCosmicVoice(
                context = this@BackgroundAssistantService,
                text = text,
                mode = mode,
                onStarted = {},
                onCompleted = {
                    BackgroundAssistantQuotaManager.exitActivePhase(this@BackgroundAssistantService, BackgroundActivePhase.SPEAKING)
                    val wakeLabel = if (activeMode == "badmash") "COSMIC BADMASH" else "COSMIC"
                    overlay?.updateState("Say \"$wakeLabel\"", micActive = false, isAutomating = false)
                    scheduleNextWakeListen(500L)
                }
            )
            if (!spoken) {
                BackgroundAssistantQuotaManager.exitActivePhase(this@BackgroundAssistantService, BackgroundActivePhase.SPEAKING)
                val wakeLabel = if (activeMode == "badmash") "COSMIC BADMASH" else "COSMIC"
                overlay?.updateState("Say \"$wakeLabel\"", micActive = false, isAutomating = false)
                scheduleNextWakeListen(700L)
            }
        }
    }

    private fun looksLikeDeviceOrPilotCommand(command: String): Boolean {
        val lower = command.lowercase()
        val keywords = listOf(
            "pilot mode", "remind me", "yaad dilana", "reminder", "calendar", "meeting",
            "email", "gmail", "mail", "flight", "post on x", "tweet", "youtube",
            "open ", "khol", "flashlight", "torch", "volume", "battery", "what's on my screen",
            "on my screen", "screen", "call ", "whatsapp", "spotify", "alarm", "timer",
            "notification", "weather", "mausam"
        )
        return keywords.any { lower.contains(it) }
    }

    private suspend fun queryOnlineCosmicChat(message: String, mode: String): String {
        val serverUrl = getString(R.string.cosmic_server_url).trimEnd('/')
        return kotlinx.coroutines.withContext(Dispatchers.IO) {
            try {
                val url = URL("$serverUrl/api/chat")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 9000
                    readTimeout = 16000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
                val historyArr = JSONArray()
                synchronized(rollingContext) {
                    rollingContext.takeLast(8).forEach { (speaker, text) ->
                        historyArr.put(JSONObject().put("speaker", speaker).put("text", text).put("mode", mode))
                    }
                }
                val body = JSONObject().apply {
                    put("message", message)
                    put("mode", if (mode == "badmash") "badmash" else "normal")
                    put("history", historyArr)
                }
                OutputStreamWriter(conn.outputStream).use { it.write(body.toString()) }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = BufferedReader(InputStreamReader(stream)).use { it.readText() }
                conn.disconnect()
                val json = JSONObject(text)
                if (json.optBoolean("ok", false)) {
                    json.optString("reply", "Done.").trim()
                } else {
                    json.optString("error", "Could not get reply from COSMIC.")
                }
            } catch (e: Exception) {
                "Network issue while reaching COSMIC online server: ${e.message}"
            }
        }
    }

    private fun promoteToForeground(includeMediaProjection: Boolean, includeMic: Boolean) {
        val wakeLabel = if (activeMode == "badmash") "COSMIC BADMASH" else "COSMIC"
        val statusText = when {
            includeMediaProjection -> "Screen capture active (tap STOP to end)"
            _micActive.value -> "Listening for \"$wakeLabel\"..."
            else -> "Ready • Say \"$wakeLabel\" • Tap STOP anytime"
        }
        val notification = buildNotification(statusText)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            if (includeMic && PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO)) {
                type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            }
            if (includeMediaProjection) {
                type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            }
            startForeground(NOTIFICATION_ID, notification, type)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun openAutomationHub() {
        val hubIntent = Intent(this, AutomationControlActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(hubIntent)
    }

    private fun beginScreenRecording(resultCode: Int, data: Intent) {
        try {
            releaseScreenRecording()
            val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val projection = mpm.getMediaProjection(resultCode, data) ?: return
            mediaProjection = projection

            val moviesDir = getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: filesDir
            if (!moviesDir.exists()) moviesDir.mkdirs()
            val outFile = File(moviesDir, "cosmic_screen_${System.currentTimeMillis()}.mp4")
            lastRecordedFilePath = outFile.absolutePath

            val dm = resources.displayMetrics
            val width = (dm.widthPixels / 2 * 2).coerceIn(480, 1080)
            val height = (dm.heightPixels / 2 * 2).coerceIn(800, 2280)

            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(this)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }

            recorder.apply {
                setVideoSource(MediaRecorder.VideoSource.SURFACE)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setOutputFile(outFile.absolutePath)
                setVideoSize(width, height)
                setVideoEncoder(MediaRecorder.VideoEncoder.H264)
                setVideoEncodingBitRate(3_500_000)
                setVideoFrameRate(24)
                prepare()
            }
            mediaRecorder = recorder

            virtualDisplay = projection.createVirtualDisplay(
                "CosmicScreenRecord",
                width,
                height,
                dm.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                recorder.surface,
                null,
                null
            )
            recorder.start()
            _isRecordingScreen.value = true
            updateNotification("Screen recording active • Saved to ${outFile.name}")
            overlay?.updateState("Recording Screen", micActive = false, isAutomating = true)
            AutomationHistoryManager.record(
                context = this,
                userCommand = "Start screen recording",
                actionPerformed = "MediaProjection screen recording started",
                applicationUsed = "Android MediaProjection",
                status = "SUCCESS"
            )
        } catch (e: Exception) {
            releaseScreenRecording()
            updateNotification("Screen recording failed: ${e.message}")
            AutomationHistoryManager.record(
                context = this,
                userCommand = "Start screen recording",
                actionPerformed = "MediaProjection screen recording",
                applicationUsed = "Android MediaProjection",
                status = "FAILED",
                errorDetails = e.message
            )
        }
    }

    private fun releaseScreenRecording() {
        _isRecordingScreen.value = false
        PermissionManager.screenCaptureConsentActive = false
        try { mediaRecorder?.stop() } catch (_: Exception) {}
        try {
            mediaRecorder?.reset()
            mediaRecorder?.release()
        } catch (_: Exception) {}
        mediaRecorder = null
        try { virtualDisplay?.release() } catch (_: Exception) {}
        virtualDisplay = null
        try { mediaProjection?.stop() } catch (_: Exception) {}
        mediaProjection = null
    }

    private fun handleStopEverything() {
        wakeLoopActive = false
        quotaTickerJob?.cancel()
        interactionJob?.cancel()
        inFollowUpWindowUntilMs = 0L
        VoiceCommandProcessor.stopSpeaking()
        VoiceCommandProcessor.stopListening()
        BackgroundAssistantQuotaManager.setEnabled(this, false)
        BackgroundAssistantQuotaManager.clearAllActivePhases(this)
        _micActive.value = false
        releaseScreenRecording()
        overlay?.hide()
        _overlayVisible.value = false
        _isRunning.value = false
        PhoneControlManager.refreshStatusSnapshot(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun updateNotification(contentText: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        nm.notify(NOTIFICATION_ID, buildNotification(contentText))
    }

    private fun buildNotification(contentText: String): Notification {
        val stopIntent = Intent(this, BackgroundAssistantService::class.java).apply {
            action = ACTION_STOP_ALL
        }
        val stopPending = PendingIntent.getService(
            this, 101, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val hubIntent = Intent(this, AutomationControlActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val hubPending = PendingIntent.getActivity(
            this, 102, hubIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val voiceIntent = Intent(this, BackgroundAssistantService::class.java).apply {
            action = ACTION_TRIGGER_VOICE
        }
        val voicePending = PendingIntent.getService(
            this, 103, voiceIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val title = if (activeMode == "badmash") "COSMIC BADMASH Assistant" else "COSMIC AI Assistant"
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_app)
            .setContentTitle(title)
            .setContentText(contentText)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(hubPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "STOP", stopPending)
            .addAction(android.R.drawable.ic_btn_speak_now, "Speak", voicePending)
            .addAction(android.R.drawable.ic_menu_manage, "Hub", hubPending)
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "COSMIC Background Assistant",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Persistent controls and immediate STOP action while COSMIC assistant is active."
            }
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        wakeLoopActive = false
        quotaTickerJob?.cancel()
        interactionJob?.cancel()
        VoiceCommandProcessor.stopSpeaking()
        VoiceCommandProcessor.stopListening()
        BackgroundAssistantQuotaManager.clearAllActivePhases(this)
        releaseScreenRecording()
        overlay?.hide()
        _overlayVisible.value = false
        _micActive.value = false
        _isRunning.value = false
        serviceScope.cancel()
        super.onDestroy()
    }
}
