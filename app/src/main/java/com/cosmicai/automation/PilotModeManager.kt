package com.cosmicai.automation

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.cosmicai.livedata.LiveSearchManager
import com.cosmicai.livedata.WeatherDataManager
import kotlinx.coroutines.delay
import org.json.JSONObject

/**
 * COSMIC AI — Pilot Mode Android Automation.
 * Executes supported real Android actions via intents and optional user-enabled AccessibilityService.
 * Strictly enforces explicit user confirmation before any sensitive action (posting, emailing, booking, paying).
 */
object PilotModeManager {

    suspend fun findFlights(
        context: Context,
        fromCity: String,
        toCity: String,
        dateLabel: String = ""
    ): ActionResult {
        val from = fromCity.trim()
        val to = toCity.trim()
        if (from.isEmpty() || to.isEmpty()) {
            return ActionResult(
                ok = false,
                status = "clarification_needed",
                message = "Tell me both departure and destination cities to search flights."
            )
        }
        val q = buildString {
            append("flights from $from to $to")
            if (dateLabel.isNotBlank()) append(" $dateLabel")
        }
        val flightsUrl = "https://www.google.com/travel/flights?q=${Uri.encode(q)}"
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(flightsUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            delay(500L)
            ActionResult(
                ok = true,
                status = "awaiting_user_review",
                message = "Pilot Mode opened Google Flights for '$q'. Review the live results — COSMIC will never book or pay without your confirmation.",
                url = flightsUrl,
                target = "Google Flights",
                data = JSONObject()
                    .put("from", from)
                    .put("to", to)
                    .put("dateLabel", dateLabel)
                    .put("requiresConfirmationToBook", true)
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Could not open flight search: ${e.message}")
        }
    }

    /**
     * Prepares a social media post (e.g. X / Twitter) WITHOUT publishing automatically.
     * Shows the prepared content and waits for explicit user confirmation.
     */
    fun draftSocialPost(
        context: Context,
        platform: String,
        postContent: String,
        openComposer: Boolean = true
    ): ActionResult {
        val cleanPlatform = platform.trim().lowercase().ifBlank { "x" }
        val cleanText = postContent.trim()
        if (cleanText.isEmpty()) {
            return ActionResult(ok = false, message = "Post content cannot be empty.")
        }

        var url: String? = null
        if (openComposer && (cleanPlatform == "x" || cleanPlatform == "twitter")) {
            val composeUrl = "https://x.com/intent/tweet?text=${Uri.encode(cleanText)}"
            url = composeUrl
            try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(composeUrl)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
            } catch (_: Exception) {
                // Keep confirmation draft intact even if browser/app unavailable
            }
        }

        return ActionResult(
            ok = true,
            status = "confirmation_required",
            message = "Pilot Mode prepared your post for ${cleanPlatform.uppercase()}: \"$cleanText\". Please confirm manually before publishing — COSMIC never posts automatically.",
            url = url,
            target = cleanPlatform.uppercase(),
            data = JSONObject()
                .put("platform", cleanPlatform)
                .put("draftText", cleanText)
                .put("requiresConfirmation", true)
        )
    }

    suspend fun searchWebAndOpen(
        context: Context,
        query: String,
        openInBrowser: Boolean = false
    ): ActionResult {
        val clean = query.trim()
        if (clean.isEmpty()) {
            return ActionResult(ok = false, message = "Search query cannot be empty.")
        }
        val (liveResult, _) = LiveSearchManager.search(context, clean, null)
        val firstUrl = liveResult.items.firstOrNull()?.url
        if (openInBrowser) {
            val targetUrl = firstUrl?.takeIf { it.startsWith("https://") }
                ?: "https://www.google.com/search?q=${Uri.encode(clean)}"
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                })
            } catch (_: Exception) {
                // ignore
            }
        }
        return ActionResult(
            ok = liveResult.ok,
            message = liveResult.summary,
            url = firstUrl,
            target = "Live Web Search"
        )
    }

    suspend fun weatherAndCalendarBrief(
        context: Context,
        city: String = "Mumbai"
    ): ActionResult {
        val weather = WeatherDataManager.fetchWeather(context, city)
        val cal = RemindersAndCalendarManager.getUpcomingCalendarEvents(context, hoursAhead = 24)
        val combined = buildString {
            append(weather.summary)
            append(" ")
            append(cal.message)
        }.trim()
        return ActionResult(
            ok = weather.ok || cal.ok,
            message = combined,
            target = "Weather & Calendar",
            data = JSONObject()
                .put("weatherOk", weather.ok)
                .put("calendarOk", cal.ok)
        )
    }
}
