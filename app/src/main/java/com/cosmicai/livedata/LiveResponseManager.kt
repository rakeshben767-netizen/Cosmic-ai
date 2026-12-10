package com.cosmicai.livedata

import com.cosmicai.automation.ActionResult

/**
 * COSMIC AI — Live Response Formatter.
 * Formats verified real-time results + timestamps + source URLs into bridge-ready ActionResult
 * and honest status messages without fabricating missing or stale data.
 */
object LiveResponseManager {

    fun toActionResult(
        result: LiveEngineResult,
        verification: VerificationReport,
        mode: String = "normal"
    ): ActionResult {
        val payload = result.toJson().apply {
            put("verified", verification.verified)
            put("verificationReason", verification.reason)
        }

        if (!result.ok || result.offline) {
            val msg = if (mode == "badmash") {
                "Sun bhidu, abhi live data verify nahi ho paaya: ${result.summary}"
            } else {
                result.summary
            }
            return ActionResult(
                ok = false,
                message = msg,
                status = if (result.offline) "offline" else "unverified",
                target = result.category,
                data = payload
            )
        }

        val freshnessPrefix = if (verification.verified) {
            "[${result.lastUpdatedLabel}] "
        } else {
            "[Unverified freshness] "
        }
        val firstUrl = result.youtubeItems.firstOrNull()?.url ?: result.items.firstOrNull()?.url

        return ActionResult(
            ok = true,
            message = "$freshnessPrefix${result.summary}",
            status = result.decisionMode,
            url = firstUrl,
            target = result.category,
            data = payload
        )
    }
}
