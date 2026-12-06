package com.cosmicai.automation

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * Handles user-authorized native voice dictation when operating from background/overlay
 * and shapes personality responses identically across Normal Mode and Badmash Mode.
 */
object VoiceCommandProcessor {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeRecognizer: SpeechRecognizer? = null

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
                    onError("On-device speech recognizer unavailable; type your command or use COSMIC Live inside the app.")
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
                        onError("Voice capture ended (code $error). Tap Speak again or open COSMIC app.")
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
                            onError("Didn't catch that command. Try again.")
                        }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN")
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
