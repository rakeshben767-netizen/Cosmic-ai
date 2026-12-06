package com.cosmicai.automation

import android.content.Context
import android.media.AudioManager
import kotlinx.coroutines.delay

/**
 * Verifies observable post-action state so COSMIC never guesses or fabricates delivery/playback success.
 */
object ActionVerificationManager {

    suspend fun verifyMediaPlaybackStarted(
        context: Context,
        expectedAppName: String,
        timeoutMs: Long = 2200L
    ): Pair<Boolean, String> {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return false to "Audio service unavailable to verify playback."

        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (audioManager.isMusicActive) {
                return true to "Verified audio playback is active ($expectedAppName)."
            }
            delay(350L)
        }
        val activePkg = AccessibilityAutomationService.instance.get()?.currentForegroundPackage().orEmpty()
        return if (activePkg.isNotBlank()) {
            false to "Opened $expectedAppName (foreground: $activePkg), but Android audio stream has not reported active playback yet."
        } else {
            false to "Dispatched request to $expectedAppName, but Android audio playback could not be verified."
        }
    }

    suspend fun verifyForegroundPackage(
        expectedPackages: List<String>,
        timeoutMs: Long = 2000L
    ): Pair<Boolean, String?> {
        val service = AccessibilityAutomationService.instance.get() ?: return false to null
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            val current = service.currentForegroundPackage()
            if (current != null && expectedPackages.any { current.equals(it, ignoreCase = true) }) {
                return true to current
            }
            delay(250L)
        }
        return false to service.currentForegroundPackage()
    }

    fun verifyScreenChanged(previousSummary: String): Boolean {
        val service = AccessibilityAutomationService.instance.get() ?: return false
        val snapshot = service.captureUiTree(redactPasswords = true) ?: return false
        return snapshot.visibleTextSummary != previousSummary
    }
}
