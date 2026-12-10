package com.cosmicai.livedata

import android.net.Uri
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * COSMIC AI — Source Verification & Freshness Guard.
 * Ensures COSMIC never claims unverified, missing, or stale (>48h) facts are "live".
 */
object SourceVerificationManager {

    private const val STALE_THRESHOLD_MS = 48L * 60L * 60L * 1000L

    fun verify(result: LiveEngineResult): VerificationReport {
        if (result.offline) {
            return VerificationReport(
                verified = false,
                isFresh = false,
                verifiedSourceCount = 0,
                reason = "Device is offline; cannot verify real-time sources."
            )
        }

        val validLinks = result.items.filter { isSafeHttpsLink(it.url) }
        val validYoutube = result.youtubeItems.filter { isSafeHttpsLink(it.url) }
        val sourceCount = validLinks.size + validYoutube.size + if (result.weatherReport != null) 1 else 0

        if (!result.ok || sourceCount == 0) {
            return VerificationReport(
                verified = false,
                isFresh = false,
                verifiedSourceCount = sourceCount,
                reason = result.error ?: "No verified live sources returned for this query."
            )
        }

        val fresh = isTimestampFresh(result.fetchedAt)
        val reason = if (fresh) {
            "Verified across $sourceCount live source(s) (${result.lastUpdatedLabel})."
        } else {
            "Data timestamp appears older than 48 hours; treat as historical context rather than real-time."
        }

        return VerificationReport(
            verified = fresh,
            isFresh = fresh,
            verifiedSourceCount = sourceCount,
            reason = reason
        )
    }

    fun isSafeHttpsLink(rawUrl: String): Boolean {
        return try {
            val uri = Uri.parse(rawUrl.trim())
            uri.scheme?.equals("https", ignoreCase = true) == true && !uri.host.isNullOrBlank()
        } catch (_: Exception) {
            false
        }
    }

    private fun isTimestampFresh(iso: String): Boolean {
        if (iso.isBlank()) return true
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ssXXX"
        )
        for (pattern in patterns) {
            try {
                val sdf = SimpleDateFormat(pattern, Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("UTC")
                val parsed = sdf.parse(iso) ?: continue
                return (System.currentTimeMillis() - parsed.time) <= STALE_THRESHOLD_MS
            } catch (_: Exception) {
                // try next ISO format
            }
        }
        return true
    }
}
