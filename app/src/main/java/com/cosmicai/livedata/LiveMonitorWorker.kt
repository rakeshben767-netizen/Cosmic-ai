package com.cosmicai.livedata

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import org.json.JSONObject

/**
 * COSMIC AI — WorkManager Periodic Live Monitoring Worker.
 * Checks due user-configured Weather, News, Sports & Custom alerts while respecting
 * Android battery and network constraints.
 */
class LiveMonitorWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        if (!WebDataManager.isNetworkAvailable(applicationContext)) {
            return Result.retry()
        }

        val rules = NotificationAlertManager.getAlerts(applicationContext)
        val enabledRules = rules.filter { it.enabled }
        if (enabledRules.isEmpty()) {
            return Result.success()
        }

        val nowMs = System.currentTimeMillis()
        var hadTransientFailure = false

        for (rule in enabledRules) {
            val intervalMs = rule.intervalMinutes.coerceAtLeast(15) * 60_000L
            val lastCheckedMs = NotificationAlertManager.parseIsoMillis(rule.lastCheckedAt)
            if (lastCheckedMs != null && (nowMs - lastCheckedMs) < intervalMs - 60_000L) {
                continue
            }

            val body = JSONObject()
                .put("category", rule.category)
                .put("query", rule.query)
            if (!rule.city.isNullOrBlank()) {
                body.put("city", rule.city)
            }

            val res = WebDataManager.postJson(
                context = applicationContext,
                path = "/api/live/alert-check",
                body = body
            )

            res.fold(
                onSuccess = { json ->
                    val ok = json.optBoolean("ok", false)
                    val triggered = json.optBoolean("triggered", false)
                    val summary = json.optString("summary", "").take(240)
                    val url = json.optString("url", "").takeIf { SourceVerificationManager.isSafeHttpsLink(it) }
                    val nowIso = WebDataManager.nowIsoTimestamp()

                    NotificationAlertManager.recordRuleCheck(
                        context = applicationContext,
                        alertId = rule.id,
                        checkedAtIso = nowIso,
                        summary = summary.ifBlank { null },
                        alertTriggered = ok && triggered
                    )

                    if (ok && triggered && summary.isNotBlank()) {
                        NotificationAlertManager.postAlertNotification(
                            context = applicationContext,
                            rule = rule,
                            summary = summary,
                            sourceUrl = url
                        )
                    }
                },
                onFailure = {
                    hadTransientFailure = true
                }
            )
        }

        return if (hadTransientFailure && runAttemptCount < 2) Result.retry() else Result.success()
    }
}
