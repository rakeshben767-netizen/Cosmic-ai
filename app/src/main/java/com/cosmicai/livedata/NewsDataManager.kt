package com.cosmicai.livedata

import android.content.Context
import org.json.JSONObject

/**
 * COSMIC AI — Live News & Current Events Manager.
 */
object NewsDataManager {

    suspend fun fetchLatestNews(
        context: Context,
        query: String,
        category: String = "breaking"
    ): LiveEngineResult {
        val cleanQuery = query.trim().ifBlank { "India latest news today" }
        val res = WebDataManager.postJson(
            context = context,
            path = "/api/knowledge/search",
            body = JSONObject()
                .put("query", cleanQuery)
                .put("category", category)
        )

        return res.fold(
            onSuccess = { json ->
                val ok = json.optBoolean("ok", false)
                val items = WebDataManager.parseSourceItems(json)
                val fetchedAt = json.optString("fetchedAt", WebDataManager.nowIsoTimestamp())
                val updatedLabel = json.optString("lastUpdatedLabel", WebDataManager.formatLocalTimeLabel())
                val summary = json.optString("summary", "").ifBlank {
                    json.optString("error", "Unable to fetch verified news right now.")
                }
                LiveEngineResult(
                    ok = ok,
                    query = cleanQuery,
                    category = json.optString("category", category),
                    fetchedAt = fetchedAt,
                    lastUpdatedLabel = updatedLabel,
                    offline = json.optBoolean("offline", false),
                    decisionMode = json.optString("decisionMode", if (ok) "web_search" else "unverified"),
                    summary = summary,
                    items = items,
                    error = if (ok) null else json.optString("error", "Live news unavailable.")
                )
            },
            onFailure = { err ->
                val offline = !WebDataManager.isNetworkAvailable(context)
                LiveEngineResult(
                    ok = false,
                    query = cleanQuery,
                    category = category,
                    fetchedAt = WebDataManager.nowIsoTimestamp(),
                    lastUpdatedLabel = "Unavailable",
                    offline = offline,
                    decisionMode = "unverified",
                    summary = err.message ?: "Live news lookup failed.",
                    items = emptyList(),
                    error = err.message
                )
            }
        )
    }
}
