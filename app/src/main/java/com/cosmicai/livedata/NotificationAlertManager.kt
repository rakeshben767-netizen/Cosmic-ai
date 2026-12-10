package com.cosmicai.livedata

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.cosmicai.app.R
import com.cosmicai.automation.ActionResult
import com.cosmicai.ui.AutomationControlActivity
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * COSMIC AI — WorkManager Background Live Alerts & Notification Manager.
 */
object NotificationAlertManager {

    private const val PREFS_NAME = "cosmic_live_alerts_prefs"
    private const val KEY_ALERTS_JSON = "live_alerts_json"
    private const val WORK_UNIQUE_NAME = "cosmic_live_monitor_periodic"
    const val ALERT_CHANNEL_ID = "cosmic_live_alerts"

    fun getAlerts(context: Context): List<LiveAlertRuleConfig> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_ALERTS_JSON, "[]") ?: "[]"
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(LiveAlertRuleConfig.fromJson(obj))
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun getAlertsJsonString(context: Context): String {
        val arr = JSONArray()
        getAlerts(context).forEach { arr.put(it.toJson()) }
        return arr.toString()
    }

    private fun saveAlerts(context: Context, list: List<LiveAlertRuleConfig>) {
        val arr = JSONArray()
        list.take(25).forEach { arr.put(it.toJson()) }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_ALERTS_JSON, arr.toString())
            .apply()
    }

    fun scheduleAlert(
        context: Context,
        category: String,
        title: String,
        query: String,
        city: String? = null,
        intervalMinutes: Int = 60
    ): ActionResult {
        val cleanCategory = when (category.trim().lowercase()) {
            "weather", "sports", "news", "custom" -> category.trim().lowercase()
            else -> "news"
        }
        val cleanQuery = query.trim().ifBlank {
            when (cleanCategory) {
                "weather" -> "${city?.trim().orEmpty().ifBlank { "Mumbai" }} weather forecast"
                "sports" -> "IPL live cricket match score"
                else -> "India breaking news"
            }
        }
        val cleanTitle = title.trim().ifBlank { cleanQuery.take(48) }
        val safeInterval = intervalMinutes.coerceIn(15, 720)

        val rule = LiveAlertRuleConfig(
            id = "alert_${UUID.randomUUID().toString().take(8)}",
            category = cleanCategory,
            title = cleanTitle,
            query = cleanQuery,
            city = city?.trim()?.takeIf { it.isNotBlank() },
            intervalMinutes = safeInterval,
            enabled = true
        )

        val current = getAlerts(context).toMutableList()
        current.add(0, rule)
        saveAlerts(context, current)
        syncWorkManagerSchedule(context, current)

        return ActionResult(
            ok = true,
            message = "Scheduled '${rule.title}' every ${rule.intervalMinutes} min via WorkManager.",
            target = "NotificationAlertManager",
            data = JSONObject()
                .put("alert", rule.toJson())
                .put("alerts", JSONArray(current.map { it.toJson() }))
        )
    }

    fun toggleAlert(context: Context, alertId: String, enabled: Boolean): ActionResult {
        val current = getAlerts(context)
        if (current.none { it.id == alertId }) {
            return ActionResult(ok = false, message = "Alert not found.")
        }
        val updated = current.map { if (it.id == alertId) it.copy(enabled = enabled) else it }
        saveAlerts(context, updated)
        syncWorkManagerSchedule(context, updated)
        return ActionResult(
            ok = true,
            message = if (enabled) "Live alert enabled." else "Live alert paused.",
            data = JSONObject().put("alerts", JSONArray(updated.map { it.toJson() }))
        )
    }

    fun deleteAlert(context: Context, alertId: String): ActionResult {
        val updated = getAlerts(context).filterNot { it.id == alertId }
        saveAlerts(context, updated)
        syncWorkManagerSchedule(context, updated)
        return ActionResult(
            ok = true,
            message = "Deleted live alert.",
            data = JSONObject().put("alerts", JSONArray(updated.map { it.toJson() }))
        )
    }

    suspend fun runAlertNow(context: Context, alertId: String): ActionResult {
        val rule = getAlerts(context).firstOrNull { it.id == alertId }
            ?: return ActionResult(ok = false, message = "Alert rule not found.")

        val body = JSONObject()
            .put("category", rule.category)
            .put("query", rule.query)
        if (!rule.city.isNullOrBlank()) {
            body.put("city", rule.city)
        }

        val res = WebDataManager.postJson(
            context = context,
            path = "/api/live/alert-check",
            body = body
        )

        return res.fold(
            onSuccess = { json ->
                val ok = json.optBoolean("ok", false)
                val summary = json.optString("summary", "").ifBlank {
                    json.optString("error", "Alert check returned no live summary.")
                }
                val url = json.optString("url", "").takeIf { SourceVerificationManager.isSafeHttpsLink(it) }
                val nowIso = WebDataManager.nowIsoTimestamp()
                recordRuleCheck(context, rule.id, nowIso, summary.take(240), ok)
                if (ok) {
                    postAlertNotification(context, rule, summary, url)
                }
                ActionResult(
                    ok = ok,
                    message = summary,
                    url = url,
                    target = rule.category,
                    data = JSONObject().put("alertId", rule.id).put("checkedAt", nowIso)
                )
            },
            onFailure = { err ->
                ActionResult(
                    ok = false,
                    message = err.message ?: "Alert check failed."
                )
            }
        )
    }

    internal fun recordRuleCheck(
        context: Context,
        alertId: String,
        checkedAtIso: String,
        summary: String?,
        alertTriggered: Boolean
    ) {
        val updated = getAlerts(context).map { rule ->
            if (rule.id == alertId) {
                rule.copy(
                    lastCheckedAt = checkedAtIso,
                    lastAlertAt = if (alertTriggered) checkedAtIso else rule.lastAlertAt,
                    lastSummary = summary ?: rule.lastSummary
                )
            } else {
                rule
            }
        }
        saveAlerts(context, updated)
    }

    private fun syncWorkManagerSchedule(context: Context, rules: List<LiveAlertRuleConfig>) {
        val wm = WorkManager.getInstance(context.applicationContext)
        val enabled = rules.filter { it.enabled }
        if (enabled.isEmpty()) {
            wm.cancelUniqueWork(WORK_UNIQUE_NAME)
            return
        }

        val minIntervalMinutes = enabled.minOf { it.intervalMinutes }.coerceIn(15, 720).toLong()
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build()

        val request = PeriodicWorkRequestBuilder<LiveMonitorWorker>(
            minIntervalMinutes,
            TimeUnit.MINUTES
        )
            .setConstraints(constraints)
            .build()

        wm.enqueueUniquePeriodicWork(
            WORK_UNIQUE_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request
        )
    }

    fun postAlertNotification(
        context: Context,
        rule: LiveAlertRuleConfig,
        summary: String,
        sourceUrl: String?
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        createAlertChannel(context)
        val clickIntent = if (!sourceUrl.isNullOrBlank() && SourceVerificationManager.isSafeHttpsLink(sourceUrl)) {
            Intent(Intent.ACTION_VIEW, Uri.parse(sourceUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        } else {
            Intent(context, AutomationControlActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
        }

        val pendingIntent = PendingIntent.getActivity(
            context,
            rule.id.hashCode(),
            clickIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, ALERT_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_app)
            .setContentTitle("COSMIC Alert: ${rule.title}")
            .setContentText(summary)
            .setStyle(NotificationCompat.BigTextStyle().bigText(summary))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(pendingIntent)
            .build()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        nm?.notify(8000 + (rule.id.hashCode() and 0x0FFF), notification)
    }

    private fun createAlertChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                ALERT_CHANNEL_ID,
                "COSMIC Live Alerts",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Scheduled real-time weather, news, and match score updates from COSMIC AI."
            }
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.createNotificationChannel(channel)
        }
    }

    internal fun parseIsoMillis(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
        )
        for (p in patterns) {
            try {
                val sdf = SimpleDateFormat(p, Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("UTC")
                return sdf.parse(iso)?.time
            } catch (_: Exception) {
                // try next
            }
        }
        return null
    }
}
