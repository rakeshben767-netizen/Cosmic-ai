package com.cosmicai.automation

import android.Manifest
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import com.cosmicai.app.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class WakeWordDetection(
    val matched: Boolean,
    val mode: String? = null,
    val command: String = "",
    val rejectedUltron: Boolean = false
)

/**
 * Handles user-authorized Android online voice capture, mode-aware COSMIC wake-word matching
 * ("COSMIC" for Normal Mode, "COSMIC BADMASH" for Badmash Mode — never Ultron),
 * stop/cancel detection, and spoken replies using COSMIC's existing backend /api/tts voices
 * (Zephyr for Normal, Charon for Badmash) unchanged.
 */
object VoiceCommandProcessor {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeRecognizer: SpeechRecognizer? = null
    private var activeMediaPlayer: MediaPlayer? = null

    fun formatPersonalityReply(mode: String, rawMessage: String, ok: Boolean): String {
        val clean = rawMessage.trim()
        if (clean.isEmpty()) return ""
        return if (mode.equals("badmash", ignoreCase = true)) {
            if (ok) {
                "Bantai scene sorted! $clean"
            } else {
                "Arre boss, ek chhota locha hai — $clean"
            }
        } else {
            clean
        }
    }

    /**
     * Matches wake phrases strictly by selected mode:
     * - Normal mode: "COSMIC"
     * - Badmash mode: "COSMIC BADMASH"
     * Rejects "Ultron".
     */
    fun detectWakeWord(rawTranscript: String, selectedMode: String): WakeWordDetection {
        val cleaned = rawTranscript.trim()
        if (cleaned.isEmpty()) return WakeWordDetection(false)
        val lower = cleaned.lowercase()
        if (Regex("\\bultron\\b", RegexOption.IGNORE_CASE).containsMatchIn(lower) ||
            lower.contains("अल्ट्रॉन") || lower.contains("अल्ट्रोन")
        ) {
            return WakeWordDetection(matched = false, rejectedUltron = true)
        }

        val badmashRegex = Regex(
            "^(?:hey\\s+|ok\\s+|okay\\s+|oye\\s+|sun\\s+)?(?:cosmic\\s+badmash|कॉस्मिक\\s+बदमाश|cosmik\\s+badmash)\\b[\\s,.:!?-]*(.*)$",
            RegexOption.IGNORE_CASE
        )
        val normalRegex = Regex(
            "^(?:hey\\s+|ok\\s+|okay\\s+|sun\\s+)?(?:cosmic|कॉस्मिक|cosmik)\\b[\\s,.:!?-]*(.*)$",
            RegexOption.IGNORE_CASE
        )

        val badmashMatch = badmashRegex.find(cleaned)
        if (selectedMode.equals("badmash", ignoreCase = true)) {
            if (badmashMatch != null) {
                return WakeWordDetection(
                    matched = true,
                    mode = "badmash",
                    command = badmashMatch.groupValues[1].trim()
                )
            }
            return WakeWordDetection(false)
        }

        if (badmashMatch != null) {
            return WakeWordDetection(false)
        }
        val normalMatch = normalRegex.find(cleaned)
        if (normalMatch != null) {
            return WakeWordDetection(
                matched = true,
                mode = "normal",
                command = normalMatch.groupValues[1].trim()
            )
        }
        return WakeWordDetection(false)
    }

    fun isStopCommand(rawTranscript: String): Boolean {
        val lower = rawTranscript.trim().lowercase()
        return lower == "stop" ||
            lower == "cancel" ||
            lower == "ruko" ||
            lower == "band karo" ||
            lower == "chup" ||
            lower == "shut up" ||
            lower.startsWith("stop cosmic") ||
            lower.startsWith("cancel cosmic") ||
            lower.contains("stop listening") ||
            lower.contains("band kar do")
    }

    fun startSingleVoiceUtterance(
        context: Context,
        onStateChange: (Boolean) -> Unit,
        onTranscript: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        if (!PermissionManager.hasPermission(context, Manifest.permission.RECORD_AUDIO)) {
            onError("Microphone permission is required for voice commands. Open COSMIC AI and tap Allow.")
            return
        }
        mainHandler.post {
            try {
                stopListening()
                if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                    onError("Speech recognition service unavailable on this device.")
                    return@post
                }
                val recognizer = SpeechRecognizer.createSpeechRecognizer(context.applicationContext)
                activeRecognizer = recognizer
                recognizer.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        onStateChange(true)
                    }

                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        onStateChange(false)
                    }

                    override fun onError(error: Int) {
                        onStateChange(false)
                        activeRecognizer?.destroy()
                        activeRecognizer = null
                        onError("Voice capture ended (code $error).")
                    }

                    override fun onResults(results: Bundle?) {
                        onStateChange(false)
                        val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull()?.trim().orEmpty()
                        activeRecognizer?.destroy()
                        activeRecognizer = null
                        if (text.isNotEmpty()) {
                            onTranscript(text)
                        } else {
                            onError("Didn't catch that command.")
                        }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                // Online speech recognition using existing Android online recognizer
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN")
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                }
                recognizer.startListening(intent)
            } catch (e: Exception) {
                onStateChange(false)
                onError("Unable to start voice command: ${e.message}")
            }
        }
    }

    /**
     * Synthesizes speech using COSMIC's EXACT existing backend /api/tts endpoint
     * so Normal Mode keeps Zephyr and Badmash Mode keeps Charon unchanged.
     */
    suspend fun speakWithCosmicVoice(
        context: Context,
        text: String,
        mode: String,
        onStarted: () -> Unit = {},
        onCompleted: () -> Unit = {}
    ): Boolean = withContext(Dispatchers.IO) {
        val cleanText = text.trim().take(1200)
        if (cleanText.isEmpty()) {
            onCompleted()
            return@withContext false
        }
        val normMode = if (mode.equals("badmash", ignoreCase = true)) "badmash" else "normal"
        val serverUrl = context.getString(R.string.cosmic_server_url).trimEnd('/')

        val audioPair: Pair<ByteArray, String>? = try {
            val url = URL("$serverUrl/api/tts")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 9000
                readTimeout = 18000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("text", cleanText)
                put("mode", normMode)
            }
            OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = BufferedReader(InputStreamReader(stream)).use { it.readText() }
            conn.disconnect()
            val json = JSONObject(raw)
            if (json.optBoolean("ok", false)) {
                val b64 = json.optString("audioBase64", "")
                val mime = json.optString("mimeType", "audio/wav")
                if (b64.isNotBlank()) {
                    Base64.decode(b64, Base64.DEFAULT) to mime
                } else {
                    null
                }
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }

        if (audioPair == null) {
            onCompleted()
            return@withContext false
        }

        return@withContext try {
            val (bytes, mime) = audioPair
            val ext = if (mime.contains("mp3", ignoreCase = true)) "mp3" else "wav"
            val tempFile = File.createTempFile("cosmic_tts_", ".$ext", context.cacheDir)
            FileOutputStream(tempFile).use { it.write(bytes) }

            mainHandler.post {
                try {
                    stopSpeaking()
                    val mp = MediaPlayer().apply {
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build()
                        )
                        setDataSource(tempFile.absolutePath)
                        setOnPreparedListener {
                            onStarted()
                            start()
                        }
                        setOnCompletionListener {
                            releasePlayer(tempFile)
                            onCompleted()
                        }
                        setOnErrorListener { _, _, _ ->
                            releasePlayer(tempFile)
                            onCompleted()
                            true
                        }
                        prepareAsync()
                    }
                    activeMediaPlayer = mp
                } catch (_: Exception) {
                    tempFile.delete()
                    onCompleted()
                }
            }
            true
        } catch (_: Exception) {
            onCompleted()
            false
        }
    }

    private fun releasePlayer(tempFile: File?) {
        try {
            activeMediaPlayer?.release()
        } catch (_: Exception) {
            // ignore
        }
        activeMediaPlayer = null
        try {
            tempFile?.delete()
        } catch (_: Exception) {
            // ignore
        }
    }

    fun stopSpeaking() {
        mainHandler.post {
            try {
                activeMediaPlayer?.stop()
            } catch (_: Exception) {
                // ignore
            }
            try {
                activeMediaPlayer?.release()
            } catch (_: Exception) {
                // ignore
            }
            activeMediaPlayer = null
        }
    }

    fun stopListening() {
        mainHandler.post {
            try {
                activeRecognizer?.stopListening()
                activeRecognizer?.destroy()
            } catch (_: Exception) {
                // ignore
            }
            activeRecognizer = null
        }
    }
}
