package com.cosmicai.automation

import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.provider.MediaStore
import android.view.KeyEvent
import kotlinx.coroutines.delay

/**
 * Controls installed music players (Spotify, YouTube, YouTube Music, JioSaavn, Apple Music, Wynk)
 * via Android media intents, media-key events, and Accessibility search-and-play automation fallback.
 */
object MusicControlManager {

    private val musicPackages: Map<String, Pair<String, String>> = mapOf(
        "spotify" to ("com.spotify.music" to "Spotify"),
        "youtube" to ("com.google.android.youtube" to "YouTube"),
        "youtube_music" to ("com.google.android.apps.youtube.music" to "YouTube Music"),
        "youtube music" to ("com.google.android.apps.youtube.music" to "YouTube Music"),
        "yt music" to ("com.google.android.apps.youtube.music" to "YouTube Music"),
        "jiosaavn" to ("com.jio.media.jiobeats" to "JioSaavn"),
        "saavn" to ("com.jio.media.jiobeats" to "JioSaavn"),
        "apple_music" to ("com.apple.android.music" to "Apple Music"),
        "apple music" to ("com.apple.android.music" to "Apple Music"),
        "wynk" to ("com.bsbportal.music" to "Wynk Music"),
        "wynk music" to ("com.bsbportal.music" to "Wynk Music")
    )

    suspend fun playMusic(
        context: Context,
        rawQuery: String?,
        rawApp: String? = "auto"
    ): ActionResult {
        val query = rawQuery?.trim()?.replace(Regex("\\s+"), " ") ?: ""
        if (query.isEmpty()) {
            return ActionResult(ok = false, message = "Tell COSMIC which song, artist, or mood to play.")
        }

        val normalizedApp = rawApp?.trim()?.lowercase()?.replace('_', ' ') ?: "auto"
        val resolvedPkgPair = resolveTargetMusicApp(context, normalizedApp)

        if (resolvedPkgPair == null && normalizedApp != "auto" && normalizedApp.isNotEmpty()) {
            return ActionResult(
                ok = false,
                message = "Requested music app '$rawApp' is not installed. Ask COSMIC to open it on Play Store or choose another player."
            )
        }

        val targetPkg = resolvedPkgPair?.first
        val targetLabel = resolvedPkgPair?.second ?: "Music Player"

        // Special handling if target is YouTube
        if (targetPkg == "com.google.android.youtube") {
            return playYouTubeVideo(context, query, autoSelectFirst = true)
        }

        // 1. Try MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH targeted at selected player
        val playIntent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
            putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
            putExtra(SearchManager.QUERY, query)
            if (targetPkg != null) setPackage(targetPkg)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val dispatchedViaMediaSearch = try {
            if (playIntent.resolveActivity(context.packageManager) != null) {
                context.startActivity(playIntent)
                true
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }

        if (!dispatchedViaMediaSearch && targetPkg != null) {
            // App-specific fallback URI or launch + Accessibility search
            val launched = launchSearchUriOrApp(context, targetPkg, query)
            if (!launched) {
                return ActionResult(ok = false, message = "Could not open $targetLabel for '$query'.")
            }
        } else if (!dispatchedViaMediaSearch) {
            return playYouTubeVideo(context, query, autoSelectFirst = true)
        }

        // Verify whether audio started; if Accessibility is enabled and playback hasn't started yet, automate search + tap play
        val (alreadyPlaying, _) = ActionVerificationManager.verifyMediaPlaybackStarted(
            context,
            targetLabel,
            timeoutMs = 1800L
        )
        if (alreadyPlaying) {
            return ActionResult(
                ok = true,
                message = "Playing '$query' on $targetLabel (playback verified active).",
                target = targetPkg ?: targetLabel
            )
        }

        val acc = AccessibilityAutomationService.instance.get()
        if (acc != null && !AccessibilityAutomationService.emergencyCancelFlag.get()) {
            delay(900L)
            acc.tapFirstMatchingAny(listOf("Search", "Find", "Explore"))
            delay(450L)
            acc.submitSearchQuery(query)
            delay(1300L)
            acc.tapFirstMatchingAny(listOf("Play", "Shuffle play", "Play all"))
            delay(500L)
            acc.tapFirstPlayableOrResultItem()
            val (playingAfterAcc, verMsg) = ActionVerificationManager.verifyMediaPlaybackStarted(
                context,
                targetLabel,
                timeoutMs = 2000L
            )
            return ActionResult(
                ok = true,
                message = if (playingAfterAcc) {
                    "Playing '$query' on $targetLabel."
                } else {
                    "Opened '$query' in $targetLabel ($verMsg)"
                },
                target = targetPkg ?: targetLabel
            )
        }

        return ActionResult(
            ok = true,
            message = "Opened '$query' in $targetLabel. Grant Accessibility access if you want hands-free auto-selection inside apps that don't autoplay.",
            target = targetPkg ?: targetLabel
        )
    }

    suspend fun playYouTubeVideo(
        context: Context,
        rawQuery: String?,
        autoSelectFirst: Boolean = true
    ): ActionResult {
        val query = rawQuery?.trim()?.replace(Regex("\\s+"), " ") ?: ""
        if (query.isEmpty()) {
            return ActionResult(ok = false, message = "YouTube search query cannot be empty.")
        }

        val searchUrl = "https://www.youtube.com/results?search_query=${Uri.encode(query)}"
        val ytAppIntent = Intent(Intent.ACTION_SEARCH).apply {
            setPackage("com.google.android.youtube")
            putExtra("query", query)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val ytViewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(searchUrl)).apply {
            setPackage("com.google.android.youtube")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val startedApp = try {
            when {
                ytAppIntent.resolveActivity(context.packageManager) != null -> {
                    context.startActivity(ytAppIntent)
                    true
                }
                ytViewIntent.resolveActivity(context.packageManager) != null -> {
                    context.startActivity(ytViewIntent)
                    true
                }
                else -> false
            }
        } catch (_: Exception) {
            false
        }

        if (!startedApp) {
            val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(searchUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return try {
                context.startActivity(browserIntent)
                ActionResult(
                    ok = true,
                    message = "YouTube app unavailable; opened search in browser for '$query'.",
                    url = searchUrl,
                    target = "browser_fallback"
                )
            } catch (e: Exception) {
                ActionResult(ok = false, message = "Unable to open YouTube search: ${e.message}")
            }
        }

        if (autoSelectFirst) {
            val acc = AccessibilityAutomationService.instance.get()
            if (acc != null && !AccessibilityAutomationService.emergencyCancelFlag.get()) {
                delay(1600L)
                val tapped = acc.tapFirstPlayableOrResultItem()
                if (tapped.ok) {
                    val (playing, _) = ActionVerificationManager.verifyMediaPlaybackStarted(
                        context,
                        "YouTube",
                        timeoutMs = 2200L
                    )
                    return ActionResult(
                        ok = true,
                        message = if (playing) {
                            "Opened YouTube, searched '$query', and started playback."
                        } else {
                            "Opened YouTube search for '$query' and selected the first video."
                        },
                        url = searchUrl,
                        target = "youtube_app"
                    )
                }
            }
        }

        return ActionResult(
            ok = true,
            message = "Opened YouTube search for '$query'.",
            url = searchUrl,
            target = "youtube_app"
        )
    }

    fun controlPlayback(context: Context, rawCommand: String?): ActionResult {
        val cmd = rawCommand?.trim()?.lowercase() ?: ""
        val keyCode = when (cmd) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "resume", "play_pause", "toggle" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            "next", "skip" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous", "prev", "back" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
            else -> return ActionResult(ok = false, message = "Unknown media command '$rawCommand'.")
        }

        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return ActionResult(ok = false, message = "AudioManager unavailable.")

        return try {
            val downEvent = KeyEvent(KeyEvent.ACTION_DOWN, keyCode)
            val upEvent = KeyEvent(KeyEvent.ACTION_UP, keyCode)
            audio.dispatchMediaKeyEvent(downEvent)
            audio.dispatchMediaKeyEvent(upEvent)
            ActionResult(
                ok = true,
                message = "Sent media control '$cmd' (${if (audio.isMusicActive) "audio stream active" else "player notified"})."
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Failed media control '$cmd': ${e.message}")
        }
    }

    private fun resolveTargetMusicApp(context: Context, normalizedApp: String): Pair<String, String>? {
        if (normalizedApp != "auto" && normalizedApp.isNotEmpty()) {
            val mapped = musicPackages[normalizedApp] ?: return null
            val installed = context.packageManager.getLaunchIntentForPackage(mapped.first) != null
            return if (installed) mapped else null
        }
        val preferenceOrder = listOf(
            "com.spotify.music" to "Spotify",
            "com.google.android.apps.youtube.music" to "YouTube Music",
            "com.jio.media.jiobeats" to "JioSaavn",
            "com.bsbportal.music" to "Wynk Music",
            "com.apple.android.music" to "Apple Music",
            "com.google.android.youtube" to "YouTube"
        )
        return preferenceOrder.firstOrNull { (pkg, _) ->
            context.packageManager.getLaunchIntentForPackage(pkg) != null
        }
    }

    private fun launchSearchUriOrApp(context: Context, pkg: String, query: String): Boolean {
        return try {
            if (pkg == "com.spotify.music") {
                val spotifyUri = Intent(Intent.ACTION_VIEW, Uri.parse("spotify:search:${Uri.encode(query)}")).apply {
                    setPackage(pkg)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (spotifyUri.resolveActivity(context.packageManager) != null) {
                    context.startActivity(spotifyUri)
                    return true
                }
            }
            val launch = context.packageManager.getLaunchIntentForPackage(pkg)?.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            } ?: return false
            context.startActivity(launch)
            true
        } catch (_: Exception) {
            false
        }
    }
}
