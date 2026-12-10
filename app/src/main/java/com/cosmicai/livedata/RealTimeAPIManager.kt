package com.cosmicai.livedata

import android.content.Context
import org.json.JSONObject

/**
 * COSMIC AI — Real-Time API Manager for currency exchange rates,
 * world country timezones, stocks/prices, and traffic updates.
 */
object RealTimeAPIManager {

    suspend fun queryRealtime(
        context: Context,
        type: String,
        query: String
    ): LiveEngineResult {
        val cleanType = type.trim().ifBlank { "auto" }.lowercase()
        val cleanQuery = query.trim()
        val res = WebDataManager.postJson(
            context = context,
            path = "/api/live/realtime",
            body = JSONObject()
                .put("type", cleanType)
                .put("query", cleanQuery)
        )

        return res.fold(
            onSuccess = { json ->
                val ok = json.optBoolean("ok", false)
                val items = WebDataManager.parseSourceItems(json)
                val fetchedAt = json.optString("fetchedAt", WebDataManager.nowIsoTimestamp())
                val updatedLabel = json.optString("lastUpdatedLabel", WebDataManager.formatLocalTimeLabel())
                val summary = json.optString("summary", "").ifBlank {
                    json.optString("error", "Real-time API returned no data.")
                }
                LiveEngineResult(
                    ok = ok,
                    query = cleanQuery,
                    category = cleanType,
                    fetchedAt = fetchedAt,
                    lastUpdatedLabel = updatedLabel,
                    offline = json.optBoolean("offline", false),
                    decisionMode = if (ok) "live_api" else "unverified",
                    summary = summary,
                    items = items,
                    error = if (ok) null else json.optString("error", "Real-time data lookup failed.")
                )
            },
            onFailure = { err ->
                val offline = !WebDataManager.isNetworkAvailable(context)
                LiveEngineResult(
                    ok = false,
                    query = cleanQuery,
                    category = cleanType,
                    fetchedAt = WebDataManager.nowIsoTimestamp(),
                    lastUpdatedLabel = "Unavailable",
                    offline = offline,
                    decisionMode = "unverified",
                    summary = err.message ?: "Real-time API unavailable.",
                    items = emptyList(),
                    error = err.message
                )
            }
        )
    }
}
