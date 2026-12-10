package com.cosmicai.livedata

import android.content.Context

/**
 * COSMIC AI — Central Live Knowledge & Search Router.
 * Decides whether a query requires live Weather, Sports, YouTube, Currency FX,
 * World Time, News, or general web verification, then verifies freshness before returning.
 */
object LiveSearchManager {

    suspend fun search(
        context: Context,
        query: String,
        explicitCategory: String? = null
    ): Pair<LiveEngineResult, VerificationReport> {
        val cat = explicitCategory?.trim()?.lowercase()?.takeIf { it.isNotBlank() && it != "auto" }
            ?: detectRoute(query)

        val result = when (cat) {
            "weather" -> WeatherDataManager.fetchWeather(context, query)
            "sports" -> SportsDataManager.fetchLiveSports(context, query)
            "youtube" -> YouTubeSearchManager.searchVideos(context, query, mode = detectYoutubeMode(query))
            "currency", "world-time", "time" -> RealTimeAPIManager.queryRealtime(context, cat, query)
            else -> NewsDataManager.fetchLatestNews(context, query, category = cat)
        }

        val verification = SourceVerificationManager.verify(result)
        return result to verification
    }

    fun detectRoute(query: String): String {
        val lower = query.lowercase()
        return when {
            Regex("\\b(weather|mausam|baarish|barish|rain|temperature|temp|forecast|humidity|aqi)\\b").containsMatchIn(lower) -> "weather"
            Regex("\\b(exchange rate|currency|usd to inr|dollar to rupee|euro to inr|gbp to inr|aed to inr|forex)\\b").containsMatchIn(lower) -> "currency"
            Regex("\\b(time in|current time|kya time|kitne baje|time across|timezone|world clock)\\b").containsMatchIn(lower) -> "world-time"
            Regex("\\b(youtube|yt videos?|youtube shorts?|creator videos?|latest videos?|video dikhao|summarize video)\\b").containsMatchIn(lower) -> "youtube"
            Regex("\\b(cricket|ipl|score|scorecard|wicket|football|premier league|champions league|fifa|standings|match result|points table)\\b").containsMatchIn(lower) -> "sports"
            Regex("\\b(gold|silver|nifty|sensex|stock|share price|bitcoin|crypto|price today|iphone price|rate)\\b").containsMatchIn(lower) -> "finance-prices"
            Regex("\\b(traffic|route|highway|jam)\\b").containsMatchIn(lower) -> "traffic"
            Regex("\\b(news|khabar|breaking|trending|headline|aaj|latest)\\b").containsMatchIn(lower) -> "breaking"
            else -> "general"
        }
    }

    private fun detectYoutubeMode(query: String): String {
        val lower = query.lowercase()
        return when {
            lower.contains("short") -> "shorts"
            lower.contains("playlist") -> "playlists"
            lower.contains("latest") -> "latest"
            else -> "search"
        }
    }
}
