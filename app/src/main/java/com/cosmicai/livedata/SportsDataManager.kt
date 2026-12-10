package com.cosmicai.livedata

import android.content.Context
import org.json.JSONObject

/**
 * COSMIC AI — Live Cricket, IPL & Football Sports Data Manager.
 * Never fabricates live scores if upstream verification fails.
 */
object SportsDataManager {

    suspend fun fetchLiveSports(context: Context, query: String): LiveEngineResult {
        val cleanQuery = query.trim().ifBlank { "IPL live cricket score today" }
        val res = WebDataManager.postJson(
            context = context,
            path = "/api/live/sports",
            body = JSONObject().put("query", cleanQuery)
        )

        return res.fold(
            onSuccess = { json ->
                val ok = json.optBoolean("ok", false)
                val items = WebDataManager.parseSourceItems(json)
                val fetchedAt = json.optString("fetchedAt", WebDataManager.nowIsoTimestamp())
                val updatedLabel = json.optString("lastUpdatedLabel", WebDataManager.formatLocalTimeLabel())
                val summary = json.optString("summary", "").ifBlank {
                    json.optString("error", "Live match score could not be verified right now.")
                }
                LiveEngineResult(
                    ok = ok,
                    query = cleanQuery,
                    category = "sports",
                    fetchedAt = fetchedAt,
                    lastUpdatedLabel = updatedLabel,
                    offline = json.optBoolean("offline", false),
                    decisionMode = json.optString("decisionMode", if (ok) "web_search" else "unverified"),
                    summary = summary,
                    items = items,
                    error = if (ok) null else json.optString("error", "Sports score unavailable.")
                )
            },
            onFailure = { err ->
                val offline = !WebDataManager.isNetworkAvailable(context)
                LiveEngineResult(
                    ok = false,
                    query = cleanQuery,
                    category = "sports",
                    fetchedAt = WebDataManager.nowIsoTimestamp(),
                    lastUpdatedLabel = "Unavailable",
                    offline = offline,
                    decisionMode = "unverified",
                    summary = err.message ?: "Unable to retrieve live sports update right now.",
                    items = emptyList(),
                    error = err.message
                )
            }
        )
    }
}
