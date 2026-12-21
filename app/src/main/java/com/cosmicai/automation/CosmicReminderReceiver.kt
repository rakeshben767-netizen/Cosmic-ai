package com.cosmicai.automation

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.cosmicai.app.MainActivity
import com.cosmicai.app.R

/**
 * Fires scheduled COSMIC AI reminders at their exact trigger time
 * and restores persisted reminders automatically after device reboot.
 */
class CosmicReminderReceiver : BroadcastReceiver() {

    companion object {
        const val CHANNEL_ID = "cosmic_reminders_channel"
        const val ACTION_FIRE_REMINDER = "com.cosmicai.action.FIRE_REMINDER"
        const val EXTRA_REMINDER_ID = "reminder_id"
        const val EXTRA_TITLE = "reminder_title"
        const val EXTRA_MODE = "reminder_mode"
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED) {
            RemindersAndCalendarManager.restoreAllPendingAlarms(context)
            return
        }
        if (action == ACTION_FIRE_REMINDER) {
            val id = intent.getStringExtra(EXTRA_REMINDER_ID).orEmpty()
            val title = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "COSMIC Reminder" }
            val mode = intent.getStringExtra(EXTRA_MODE).orEmpty().ifBlank { "normal" }

            ensureChannel(context)
            val openIntent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            val pending = PendingIntent.getActivity(
                context,
                id.hashCode(),
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val heading = if (mode.equals("badmash", ignoreCase = true)) {
                "COSMIC BADMASH Reminder"
            } else {
                "COSMIC AI Reminder"
            }
            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_launcher_app)
                .setContentTitle(heading)
                .setContentText(title)
                .setStyle(NotificationCompat.BigTextStyle().bigText(title))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(pending)
                .build()

            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.notify(id.hashCode().takeIf { it != 0 } ?: 8801, notification)
            RemindersAndCalendarManager.markReminderFired(context, id)
        }
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "COSMIC Reminders",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Scheduled reminders created through COSMIC AI voice and chat commands."
            }
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.createNotificationChannel(channel)
        }
    }
}
