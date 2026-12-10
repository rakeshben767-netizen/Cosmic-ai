package com.cosmicai.livedata

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.cosmicai.automation.ActionResult
import org.json.JSONObject

/**
 * COSMIC AI — Live YouTube Intelligence Manager.
 * Searches live videos, creators, Shorts, playlists, or summarizes video transcripts,
 * and launches selected videos directly in the YouTube Android app.
 */
object YouTubeSearchManager {

    suspend fun searchVideos(
        context: Context,
        query: String,
        mode: String = "search",
        videoUrlOrId: String? = null
    ): LiveEngineResult {
        val cleanQuery = query.trim()
        val body = JSONObject()
            .put("query", cleanQuery)
            .put("mode", mode.ifBlank { "search" })
        if (!videoUrlOrId.isNullOrBlank()) {
            body.put("videoUrlOrId", videoUrlOrId.trim())
        }

        val res = WebDataManager.postJson(
            context = context,
            path = "/api/live/youtube",
            body = body
        )

        return res.fold(
            onSuccess = { json ->
                val ok = json.optBoolean("ok", false)
                val ytArr = json.optJSONArray("videos")
                val ytItems = buildList {
                    if (ytArr != null) {
                        for (i in 0 until ytArr.length()) {
                            val obj = ytArr.optJSONObject(i) ?: continue
                            add(YouTubeResultItem.fromJson(obj))
                        }
                    }
                }
                val items = WebDataManager.parseSourceItems(json)
                val fetchedAt = json.optString("fetchedAt", WebDataManager.nowIsoTimestamp())
                val summary = json.optString("summary", "").ifBlank {
                    json.optString("error", "No matching YouTube videos found.")
                }
                LiveEngineResult(
                    ok = ok,
                    query = cleanQuery.ifBlank { videoUrlOrId.orEmpty() },
                    category = "youtube",
                    fetchedAt = fetchedAt,
                    lastUpdatedLabel = WebDataManager.formatLocalTimeLabel(),
                    offline = false,
                    decisionMode = if (ok) "live_api" else "unverified",
                    summary = summary,
                    items = items,
                    youtubeItems = ytItems,
                    error = if (ok) null else json.optString("error", "YouTube search failed.")
                )
            },
            onFailure = { err ->
                val offline = !WebDataManager.isNetworkAvailable(context)
                LiveEngineResult(
                    ok = false,
                    query = cleanQuery,
                    category = "youtube",
                    fetchedAt = WebDataManager.nowIsoTimestamp(),
                    lastUpdatedLabel = "Unavailable",
                    offline = offline,
                    decisionMode = "unverified",
                    summary = err.message ?: "YouTube live search unavailable.",
                    items = emptyList(),
                    error = err.message
                )
            }
        )
    }

    fun openInYouTube(context: Context, rawUrl: String?): ActionResult {
        val trimmed = rawUrl?.trim().orEmpty()
        if (!SourceVerificationManager.isSafeHttpsLink(trimmed)) {
            return ActionResult(ok = false, message = "Only valid HTTPS YouTube URLs can be opened.")
        }
        return try {
            val uri = Uri.parse(trimmed)
            val ytIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.google.android.youtube")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (ytIntent.resolveActivity(context.packageManager) != null) {
                context.startActivity(ytIntent)
            } else {
                val browserIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(browserIntent)
            }
            ActionResult(ok = true, message = "Opened video in YouTube.", url = trimmed, target = "YouTube")
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Failed to open YouTube: ${e.message}")
        }
    }
}
