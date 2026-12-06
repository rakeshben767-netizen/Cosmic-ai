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
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.File

/**
 * Persistent foreground assistant service with immediate STOP notification control,
 * optional user-granted FloatingAssistantOverlay, user-initiated voice capture indicator,
 * and MediaProjection screen recording lifecycle management.
 */
class BackgroundAssistantService : Service() {

    companion object {
        const val CHANNEL_ID = "cosmic_background_assistant"
        const val NOTIFICATION_ID = 7071

        const val ACTION_START = "com.cosmicai.action.START_ASSISTANT"
        const val ACTION_STOP_ALL = "com.cosmicai.action.STOP_ALL_ASSISTANT"
        const val ACTION_TRIGGER_VOICE = "com.cosmicai.action.TRIGGER_VOICE"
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

        @Volatile
        var lastRecordedFilePath: String? = null
            private set

        fun start(context: Context, mode: String = "normal", showOverlay: Boolean = true) {
            val intent = Intent(context, BackgroundAssistantService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_MODE, mode)
                putExtra(EXTRA_SHOW_OVERLAY, showOverlay)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stopAll(context: Context) {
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

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        overlay = FloatingAssistantOverlay(
            context = this,
            onSpeakClick = { triggerVoiceFromOverlay() },
            onOpenHubClick = { openAutomationHub() },
            onStopAllClick = { PhoneControlManager.stopAllAutomation(applicationContext) }
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP_ALL -> {
                handleStopEverything()
                return START_NOT_STICKY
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
                promoteToForeground(includeMediaProjection = false, includeMic = PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO))
                _isRunning.value = true
                triggerVoiceFromOverlay()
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
                activeMode = intent?.getStringExtra(EXTRA_MODE) ?: "normal"
                val wantOverlay = intent?.getBooleanExtra(EXTRA_SHOW_OVERLAY, true) ?: true
                promoteToForeground(includeMediaProjection = false, includeMic = false)
                _isRunning.value = true
                if (wantOverlay && PermissionManager.isOverlayPermissionGranted(this)) {
                    overlay?.show()
                    _overlayVisible.value = true
                    overlay?.updateState("COSMIC Ready (${activeMode})", micActive = false, isAutomating = false)
                } else {
                    _overlayVisible.value = false
                }
                PhoneControlManager.refreshStatusSnapshot(this)
                return START_STICKY
            }
        }
    }

    private fun promoteToForeground(includeMediaProjection: Boolean, includeMic: Boolean) {
        val statusText = when {
            includeMediaProjection -> "Screen recording active (tap STOP to end)"
            _micActive.value -> "Microphone listening for command..."
            else -> "Background Assistant ready • Tap STOP anytime"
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

    private fun triggerVoiceFromOverlay() {
        if (!PermissionManager.hasPermission(this, Manifest.permission.RECORD_AUDIO)) {
            updateNotification("Mic permission needed in COSMIC app")
            overlay?.updateState("Mic permission needed", micActive = false, isAutomating = false)
            openAutomationHub()
            return
        }
        promoteToForeground(includeMediaProjection = _isRecordingScreen.value, includeMic = true)
        VoiceCommandProcessor.startSingleVoiceUtterance(
            context = this,
            onStateChange = { listening ->
                _micActive.value = listening
                overlay?.updateState(
                    if (listening) "Listening..." else "COSMIC Ready",
                    micActive = listening,
                    isAutomating = false
                )
                updateNotification(if (listening) "Microphone active — Listening..." else "Background Assistant ready")
                PhoneControlManager.refreshStatusSnapshot(this)
            },
            onTranscript = { spokenCommand ->
                overlay?.updateState("Running task...", micActive = false, isAutomating = true)
                serviceScope.launch {
                    val result = PhoneControlManager.runMultiStepAutomation(this@BackgroundAssistantService, spokenCommand, activeMode)
                    overlay?.updateState(
                        if (result.ok) "Done" else "Stopped/Notice",
                        micActive = false,
                        isAutomating = false
                    )
                    updateNotification(result.message.take(90))
                }
            },
            onError = { err ->
                _micActive.value = false
                overlay?.updateState("Tap Speak", micActive = false, isAutomating = false)
                updateNotification(err.take(90))
                PhoneControlManager.refreshStatusSnapshot(this)
            }
        )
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
        try {
            mediaRecorder?.stop()
        } catch (_: Exception) {
            // ignore if not started
        }
        try {
            mediaRecorder?.reset()
            mediaRecorder?.release()
        } catch (_: Exception) {
            // ignore
        }
        mediaRecorder = null
        try {
            virtualDisplay?.release()
        } catch (_: Exception) {
            // ignore
        }
        virtualDisplay = null
        try {
            mediaProjection?.stop()
        } catch (_: Exception) {
            // ignore
        }
        mediaProjection = null
    }

    private fun handleStopEverything() {
        VoiceCommandProcessor.stopListening()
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
            this,
            101,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val hubIntent = Intent(this, AutomationControlActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val hubPending = PendingIntent.getActivity(
            this,
            102,
            hubIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val voiceIntent = Intent(this, BackgroundAssistantService::class.java).apply {
            action = ACTION_TRIGGER_VOICE
        }
        val voicePending = PendingIntent.getService(
            this,
            103,
            voiceIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_app)
            .setContentTitle("COSMIC AI Assistant")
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
        VoiceCommandProcessor.stopListening()
        releaseScreenRecording()
        overlay?.hide()
        _overlayVisible.value = false
        _micActive.value = false
        _isRunning.value = false
        serviceScope.cancel()
        super.onDestroy()
    }
}
