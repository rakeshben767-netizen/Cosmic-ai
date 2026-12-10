package com.cosmicai.livedata

import android.content.Context
import org.json.JSONObject

/**
 * COSMIC AI — Live Weather Manager backed by Open-Meteo via COSMIC backend.
 */
object WeatherDataManager {

    suspend fun fetchWeather(context: Context, cityOrQuery: String): LiveEngineResult {
        val cleanQuery = cityOrQuery.trim().ifBlank { "Mumbai" }
        val res = WebDataManager.postJson(
            context = context,
            path = "/api/live/weather",
            body = JSONObject().put("city", cleanQuery)
        )

        return res.fold(
            onSuccess = { json ->
                val ok = json.optBoolean("ok", false)
                val report = LiveWeatherReport.fromJson(json.optJSONObject("data"))
                val items = WebDataManager.parseSourceItems(json)
                val fetchedAt = json.optString("fetchedAt", WebDataManager.nowIsoTimestamp())
                val summary = json.optString("summary", "").ifBlank {
                    json.optString("error", "Live weather data unavailable.")
                }
                LiveEngineResult(
                    ok = ok,
                    query = cleanQuery,
                    category = "weather",
                    fetchedAt = fetchedAt,
                    lastUpdatedLabel = WebDataManager.formatLocalTimeLabel(),
                    offline = false,
                    decisionMode = if (ok) "live_api" else "unverified",
                    summary = summary,
                    items = items,
                    weatherReport = report,
                    error = if (ok) null else json.optString("error", "Weather lookup failed.")
                )
            },
            onFailure = { err ->
                val offline = !WebDataManager.isNetworkAvailable(context)
                LiveEngineResult(
                    ok = false,
                    query = cleanQuery,
                    category = "weather",
                    fetchedAt = WebDataManager.nowIsoTimestamp(),
                    lastUpdatedLabel = "Unavailable",
                    offline = offline,
                    decisionMode = "unverified",
                    summary = err.message ?: "Live weather service unavailable.",
                    items = emptyList(),
                    error = err.message
                )
            }
        )
    }
}
