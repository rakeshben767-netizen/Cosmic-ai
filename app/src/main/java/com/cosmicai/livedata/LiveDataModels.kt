package com.cosmicai.livedata

import org.json.JSONArray
import org.json.JSONObject

data class LiveSourceItem(
    val headline: String,
    val source: String,
    val url: String,
    val publishedAt: String?,
    val dateLabel: String,
    val snippet: String,
    val relevanceScore: Double = 0.9,
    val corroboratedBy: Int = 1
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("headline", headline)
        put("source", source)
        put("url", url)
        put("publishedAt", publishedAt ?: JSONObject.NULL)
        put("dateLabel", dateLabel)
        put("snippet", snippet)
        put("relevanceScore", relevanceScore)
        put("corroboratedBy", corroboratedBy)
    }

    companion object {
        fun fromJson(obj: JSONObject): LiveSourceItem {
            val rawPub = obj.opt("publishedAt")
            val pub = if (rawPub == null || rawPub == JSONObject.NULL) null else rawPub.toString()
            return LiveSourceItem(
                headline = obj.optString("headline", obj.optString("title", "")),
                source = obj.optString("source", "Web Source"),
                url = obj.optString("url", ""),
                publishedAt = pub,
                dateLabel = obj.optString("dateLabel", "Live"),
                snippet = obj.optString("snippet", ""),
                relevanceScore = obj.optDouble("relevanceScore", 0.9),
                corroboratedBy = obj.optInt("corroboratedBy", 1)
            )
        }
    }
}

data class YouTubeResultItem(
    val videoId: String,
    val title: String,
    val channelTitle: String,
    val description: String,
    val publishedAt: String?,
    val url: String,
    val thumbnailUrl: String,
    val isShort: Boolean = false,
    val summary: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("videoId", videoId)
        put("title", title)
        put("channelTitle", channelTitle)
        put("description", description)
        put("publishedAt", publishedAt ?: JSONObject.NULL)
        put("url", url)
        put("thumbnailUrl", thumbnailUrl)
        put("isShort", isShort)
        if (!summary.isNullOrBlank()) put("summary", summary)
    }

    companion object {
        fun fromJson(obj: JSONObject): YouTubeResultItem {
            val rawPub = obj.opt("publishedAt")
            val pub = if (rawPub == null || rawPub == JSONObject.NULL) null else rawPub.toString()
            val rawSum = obj.optString("summary", "").takeIf { it.isNotBlank() }
            return YouTubeResultItem(
                videoId = obj.optString("videoId", ""),
                title = obj.optString("title", "YouTube Video"),
                channelTitle = obj.optString("channelTitle", "YouTube"),
                description = obj.optString("description", ""),
                publishedAt = pub,
                url = obj.optString("url", ""),
                thumbnailUrl = obj.optString("thumbnailUrl", ""),
                isShort = obj.optBoolean("isShort", false),
                summary = rawSum
            )
        }
    }
}

data class LiveWeatherReport(
    val city: String,
    val region: String?,
    val country: String,
    val temperatureC: Double,
    val feelsLikeC: Double,
    val humidityPercent: Int,
    val windKmh: Double,
    val condition: String,
    val rainChanceTodayPercent: Int,
    val rainChanceTomorrowPercent: Int,
    val tomorrowCondition: String,
    val tomorrowMaxC: Double,
    val tomorrowMinC: Double,
    val fetchedAt: String,
    val sourceUrl: String
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("city", city)
        if (!region.isNullOrBlank()) put("region", region)
        put("country", country)
        put("temperatureC", temperatureC)
        put("feelsLikeC", feelsLikeC)
        put("humidityPercent", humidityPercent)
        put("windKmh", windKmh)
        put("condition", condition)
        put("rainChanceTodayPercent", rainChanceTodayPercent)
        put("rainChanceTomorrowPercent", rainChanceTomorrowPercent)
        put("tomorrowCondition", tomorrowCondition)
        put("tomorrowMaxC", tomorrowMaxC)
        put("tomorrowMinC", tomorrowMinC)
        put("fetchedAt", fetchedAt)
        put("sourceUrl", sourceUrl)
    }

    companion object {
        fun fromJson(obj: JSONObject?): LiveWeatherReport? {
            if (obj == null) return null
            return LiveWeatherReport(
                city = obj.optString("city", ""),
                region = obj.optString("region", "").takeIf { it.isNotBlank() },
                country = obj.optString("country", ""),
                temperatureC = obj.optDouble("temperatureC", 0.0),
                feelsLikeC = obj.optDouble("feelsLikeC", 0.0),
                humidityPercent = obj.optInt("humidityPercent", 0),
                windKmh = obj.optDouble("windKmh", 0.0),
                condition = obj.optString("condition", ""),
                rainChanceTodayPercent = obj.optInt("rainChanceTodayPercent", 0),
                rainChanceTomorrowPercent = obj.optInt("rainChanceTomorrowPercent", 0),
                tomorrowCondition = obj.optString("tomorrowCondition", ""),
                tomorrowMaxC = obj.optDouble("tomorrowMaxC", 0.0),
                tomorrowMinC = obj.optDouble("tomorrowMinC", 0.0),
                fetchedAt = obj.optString("fetchedAt", ""),
                sourceUrl = obj.optString("sourceUrl", "https://open-meteo.com")
            )
        }
    }
}

data class VerificationReport(
    val verified: Boolean,
    val isFresh: Boolean,
    val verifiedSourceCount: Int,
    val reason: String
)

data class LiveEngineResult(
    val ok: Boolean,
    val query: String,
    val category: String,
    val fetchedAt: String,
    val lastUpdatedLabel: String,
    val offline: Boolean,
    val decisionMode: String,
    val summary: String,
    val items: List<LiveSourceItem>,
    val youtubeItems: List<YouTubeResultItem> = emptyList(),
    val weatherReport: LiveWeatherReport? = null,
    val error: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("ok", ok)
        put("query", query)
        put("category", category)
        put("fetchedAt", fetchedAt)
        put("lastUpdatedLabel", lastUpdatedLabel)
        put("offline", offline)
        put("decisionMode", decisionMode)
        put("summary", summary)
        val itemArr = JSONArray()
        items.forEach { itemArr.put(it.toJson()) }
        put("items", itemArr)

        val srcArr = JSONArray()
        items.forEach {
            srcArr.put(
                JSONObject()
                    .put("title", it.headline)
                    .put("url", it.url)
                    .put("source", it.source)
                    .put("dateLabel", it.dateLabel)
            )
        }
        put("sources", srcArr)

        if (youtubeItems.isNotEmpty()) {
            val ytArr = JSONArray()
            youtubeItems.forEach { ytArr.put(it.toJson()) }
            put("youtubeItems", ytArr)
        }
        if (weatherReport != null) {
            put("weatherData", weatherReport.toJson())
        }
        if (!error.isNullOrBlank()) {
            put("error", error)
        }
    }
}

data class LiveAlertRuleConfig(
    val id: String,
    val category: String, // weather, news, sports, custom
    val title: String,
    val query: String,
    val city: String? = null,
    val intervalMinutes: Int = 60,
    val enabled: Boolean = true,
    val createdAt: Long = System.currentTimeMillis(),
    val lastCheckedAt: String? = null,
    val lastAlertAt: String? = null,
    val lastSummary: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("category", category)
        put("title", title)
        put("query", query)
        if (!city.isNullOrBlank()) put("city", city)
        put("intervalMinutes", intervalMinutes)
        put("enabled", enabled)
        put("createdAt", createdAt)
        put("lastCheckedAt", lastCheckedAt ?: JSONObject.NULL)
        put("lastAlertAt", lastAlertAt ?: JSONObject.NULL)
        put("lastSummary", lastSummary ?: JSONObject.NULL)
    }

    companion object {
        fun fromJson(obj: JSONObject): LiveAlertRuleConfig {
            fun optNullable(key: String): String? {
                val raw = obj.opt(key)
                return if (raw == null || raw == JSONObject.NULL) null else raw.toString().takeIf { it.isNotBlank() }
            }
            return LiveAlertRuleConfig(
                id = obj.optString("id", ""),
                category = obj.optString("category", "news"),
                title = obj.optString("title", "COSMIC Live Alert"),
                query = obj.optString("query", ""),
                city = optNullable("city"),
                intervalMinutes = obj.optInt("intervalMinutes", 60).coerceAtLeast(15),
                enabled = obj.optBoolean("enabled", true),
                createdAt = obj.optLong("createdAt", System.currentTimeMillis()),
                lastCheckedAt = optNullable("lastCheckedAt"),
                lastAlertAt = optNullable("lastAlertAt"),
                lastSummary = optNullable("lastSummary")
            )
        }
    }
}
