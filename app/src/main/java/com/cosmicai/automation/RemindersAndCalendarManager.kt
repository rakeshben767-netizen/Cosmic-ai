package com.cosmicai.automation

import android.Manifest
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.CalendarContract
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID

/**
 * Manages real Android AlarmManager reminders (persisted across reboots)
 * and reads upcoming connected calendar events via Android CalendarContract (with READ_CALENDAR permission).
 */
object RemindersAndCalendarManager {

    private const val PREFS_NAME = "cosmic_reminders_v1"
    private const val KEY_REMINDERS = "reminders_json"

    fun scheduleReminder(
        context: Context,
        title: String,
        triggerAtMs: Long,
        mode: String = "normal"
    ): ActionResult {
        val cleanTitle = title.trim()
        if (cleanTitle.isEmpty()) {
            return ActionResult(
                ok = false,
                message = "What should I remind you about?",
                status = "clarification_needed"
            )
        }
        val now = System.currentTimeMillis()
        if (triggerAtMs <= now + 5_000L) {
            return ActionResult(
                ok = false,
                message = "Please specify a clear future date and time for the reminder '$cleanTitle'.",
                status = "clarification_needed"
            )
        }

        val id = "rem_${now}_${UUID.randomUUID().toString().take(6)}"
        val record = JSONObject().apply {
            put("id", id)
            put("title", cleanTitle.take(200))
            put("triggerAtMs", triggerAtMs)
            put("mode", if (mode.equals("badmash", ignoreCase = true)) "badmash" else "normal")
            put("fired", false)
            put("createdAtMs", now)
        }

        val all = loadAllInternal(context)
        all.add(record)
        saveAllInternal(context, all)
        val exact = scheduleAlarmForRecord(context, id, cleanTitle, triggerAtMs, record.optString("mode"))

        val fmt = SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault()).format(Date(triggerAtMs))
        val modeNote = if (exact) "" else " (scheduled with battery-aware window)"
        return ActionResult(
            ok = true,
            message = "Reminder set for $fmt: '$cleanTitle'$modeNote.",
            status = "scheduled",
            target = "AlarmManager",
            data = record
        )
    }

    /**
     * Parses natural Hindi/English/Hinglish reminder time hints like "call Mom at 7", "7 pm", "7:30 am", "in 10 minutes".
     * Returns null if date/time is genuinely ambiguous so COSMIC can ask the user to clarify.
     */
    fun parseReminderTimeMs(rawText: String, nowMs: Long = System.currentTimeMillis()): Long? {
        val lower = rawText.lowercase(Locale.ROOT)

        // Relative minutes/hours: "in 10 minutes", "10 minute baad", "in 2 hours"
        val relMin = Regex("(?:in\\s+)?(\\d{1,3})\\s*(?:min|mins|minute|minutes|मिनट)(?:\\s*baad|\\s*mein)?").find(lower)
        if (relMin != null) {
            val mins = relMin.groupValues[1].toLongOrNull() ?: return null
            if (mins in 1..1440) return nowMs + mins * 60_000L
        }
        val relHr = Regex("(?:in\\s+)?(\\d{1,2})\\s*(?:hr|hrs|hour|hours|ghante|घंटे)(?:\\s*baad|\\s*mein)?").find(lower)
        if (relHr != null) {
            val hrs = relHr.groupValues[1].toLongOrNull() ?: return null
            if (hrs in 1..72) return nowMs + hrs * 3_600_000L
        }

        // Explicit clock time: "at 7", "7:30 pm", "7 baje", "19:00"
        val timeMatch = Regex("(?:at\\s+|@\\s*)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.|baje|बजे|subah|shaam|raat|morning|evening|night)?").find(lower)
            ?: return null
        var hour = timeMatch.groupValues[1].toIntOrNull() ?: return null
        val minute = timeMatch.groupValues[2].toIntOrNull() ?: 0
        val suffix = timeMatch.groupValues[3]
        if (hour !in 0..23 || minute !in 0..59) return null

        val isAm = suffix in listOf("am", "a.m.", "subah", "morning")
        val isPm = suffix in listOf("pm", "p.m.", "shaam", "raat", "evening", "night")
        val isTomorrow = lower.contains("tomorrow") || lower.contains("kal") || lower.contains("कल")

        if (isPm && hour in 1..11) hour += 12
        if (isAm && hour == 12) hour = 0

        val cal = Calendar.getInstance().apply {
            timeInMillis = nowMs
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            if (isTomorrow) {
                add(Calendar.DAY_OF_YEAR, 1)
            } else if (timeInMillis <= nowMs + 10_000L) {
                // If user said "at 7" with no am/pm and 7 AM already passed today, move to 7 PM if valid, else tomorrow
                if (!isAm && !isPm && hour in 1..11 && hour + 12 > Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
                    set(Calendar.HOUR_OF_DAY, hour + 12)
                } else {
                    add(Calendar.DAY_OF_YEAR, 1)
                }
            }
        }

        // Reject completely ambiguous standalone bare numbers without time context
        if (suffix.isEmpty() && !lower.contains("at ") && !timeMatch.value.contains(":")) {
            return null
        }
        return cal.timeInMillis
    }

    fun listReminders(context: Context): ActionResult {
        val all = loadAllInternal(context).filterNot { it.optBoolean("fired", false) }
            .sortedBy { it.optLong("triggerAtMs", Long.MAX_VALUE) }
        val arr = JSONArray()
        all.forEach { arr.put(it) }
        val fmt = SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault())
        val summary = if (all.isEmpty()) {
            "You have no upcoming COSMIC reminders."
        } else {
            val preview = all.take(5).joinToString("; ") {
                val ts = it.optLong("triggerAtMs", 0L)
                "${it.optString("title")} (${fmt.format(Date(ts))})"
            }
            "You have ${all.size} upcoming reminder(s): $preview"
        }
        return ActionResult(
            ok = true,
            message = summary,
            data = JSONObject().put("reminders", arr)
        )
    }

    fun cancelReminder(context: Context, idOrTitle: String): ActionResult {
        val clean = idOrTitle.trim()
        val all = loadAllInternal(context)
        val matched = all.firstOrNull {
            it.optString("id") == clean || it.optString("title").equals(clean, ignoreCase = true)
        } ?: return ActionResult(ok = false, message = "No reminder found matching '$clean'.")

        val id = matched.optString("id")
        cancelAlarm(context, id)
        val remaining = all.filterNot { it.optString("id") == id }
        saveAllInternal(context, remaining)
        return ActionResult(ok = true, message = "Cancelled reminder '${matched.optString("title")}'.")
    }

    fun markReminderFired(context: Context, id: String) {
        if (id.isBlank()) return
        val all = loadAllInternal(context)
        var changed = false
        all.forEach {
            if (it.optString("id") == id) {
                it.put("fired", true)
                changed = true
            }
        }
        if (changed) saveAllInternal(context, all)
    }

    fun restoreAllPendingAlarms(context: Context) {
        val now = System.currentTimeMillis()
        val all = loadAllInternal(context)
        all.forEach { rec ->
            val fired = rec.optBoolean("fired", false)
            val ts = rec.optLong("triggerAtMs", 0L)
            if (!fired && ts > now + 5_000L) {
                scheduleAlarmForRecord(
                    context,
                    rec.optString("id"),
                    rec.optString("title"),
                    ts,
                    rec.optString("mode", "normal")
                )
            }
        }
    }

    /**
     * Reads upcoming calendar events from connected Google / Android device calendars
     * using CalendarContract (requires READ_CALENDAR runtime permission).
     */
    fun getUpcomingCalendarEvents(context: Context, hoursAhead: Int = 24): ActionResult {
        if (!PermissionManager.hasPermission(context, Manifest.permission.READ_CALENDAR)) {
            return ActionResult(
                ok = false,
                message = "Calendar permission is required to read your upcoming meetings. Please grant Calendar access in COSMIC Permissions.",
                status = "permission_required"
            )
        }

        val now = System.currentTimeMillis()
        val endMs = now + hoursAhead.coerceIn(1, 168) * 3_600_000L
        val events = JSONArray()
        val summaryParts = mutableListOf<String>()
        val fmt = SimpleDateFormat("EEE, hh:mm a", Locale.getDefault())

        try {
            val builder = CalendarContract.Instances.CONTENT_URI.buildUpon()
            ContentUris.appendId(builder, now)
            ContentUris.appendId(builder, endMs)
            val projection = arrayOf(
                CalendarContract.Instances.TITLE,
                CalendarContract.Instances.BEGIN,
                CalendarContract.Instances.END,
                CalendarContract.Instances.EVENT_LOCATION
            )
            context.contentResolver.query(
                builder.build(),
                projection,
                null,
                null,
                "${CalendarContract.Instances.BEGIN} ASC"
            )?.use { cursor ->
                val titleIdx = cursor.getColumnIndex(CalendarContract.Instances.TITLE)
                val beginIdx = cursor.getColumnIndex(CalendarContract.Instances.BEGIN)
                val endIdx = cursor.getColumnIndex(CalendarContract.Instances.END)
                val locIdx = cursor.getColumnIndex(CalendarContract.Instances.EVENT_LOCATION)
                var count = 0
                while (cursor.moveToNext() && count < 10) {
                    val title = cursor.getString(titleIdx)?.trim().orEmpty().ifBlank { "Untitled event" }
                    val begin = cursor.getLong(beginIdx)
                    val end = cursor.getLong(endIdx)
                    val loc = if (locIdx >= 0) cursor.getString(locIdx).orEmpty() else ""
                    events.put(
                        JSONObject()
                            .put("title", title)
                            .put("startMs", begin)
                            .put("endMs", end)
                            .put("timeLabel", fmt.format(Date(begin)))
                            .put("location", loc)
                    )
                    summaryParts.add("$title at ${fmt.format(Date(begin))}")
                    count++
                }
            }
        } catch (e: Exception) {
            return ActionResult(ok = false, message = "Unable to read calendar: ${e.message}")
        }

        val message = if (summaryParts.isEmpty()) {
            "You have no upcoming calendar events in the next $hoursAhead hours."
        } else {
            "Your upcoming events: ${summaryParts.take(5).joinToString("; ")}."
        }
        return ActionResult(
            ok = true,
            message = message,
            target = "Google Calendar / Device Calendar",
            data = JSONObject().put("events", events)
        )
    }

    private fun scheduleAlarmForRecord(
        context: Context,
        id: String,
        title: String,
        triggerAtMs: Long,
        mode: String
    ): Boolean {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        val intent = Intent(context, CosmicReminderReceiver::class.java).apply {
            action = CosmicReminderReceiver.ACTION_FIRE_REMINDER
            putExtra(CosmicReminderReceiver.EXTRA_REMINDER_ID, id)
            putExtra(CosmicReminderReceiver.EXTRA_TITLE, title)
            putExtra(CosmicReminderReceiver.EXTRA_MODE, mode)
        }
        val pi = PendingIntent.getBroadcast(
            context,
            id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return try {
            val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.canScheduleExactAlarms()
            } else {
                true
            }
            if (canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                true
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                false
            }
        } catch (_: SecurityException) {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            false
        }
    }

    private fun cancelAlarm(context: Context, id: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, CosmicReminderReceiver::class.java).apply {
            action = CosmicReminderReceiver.ACTION_FIRE_REMINDER
        }
        val pi = PendingIntent.getBroadcast(
            context,
            id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        am.cancel(pi)
    }

    private fun loadAllInternal(context: Context): MutableList<JSONObject> {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_REMINDERS, null) ?: return mutableListOf()
        return try {
            val arr = JSONArray(raw)
            mutableListOf<JSONObject>().apply {
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { add(it) }
                }
            }
        } catch (_: Exception) {
            mutableListOf()
        }
    }

    private fun saveAllInternal(context: Context, list: List<JSONObject>) {
        val arr = JSONArray()
        list.takeLast(80).forEach { arr.put(it) }
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_REMINDERS, arr.toString()).apply()
    }
}
