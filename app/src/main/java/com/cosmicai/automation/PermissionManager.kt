package com.cosmicai.automation

import android.Manifest
import android.accessibilityservice.AccessibilityServiceInfo
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.core.content.ContextCompat

/**
 * Centralized Android permission inspector and user-guided settings launcher.
 */
object PermissionManager {

    @Volatile
    var screenCaptureConsentActive: Boolean = false

    fun hasPermission(context: Context, permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }

    fun isAccessibilityServiceEnabled(context: Context): Boolean {
        if (AccessibilityAutomationService.instance.get() != null) return true
        return try {
            val am = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
            val enabledServices = am?.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
            val expectedName = ComponentName(context, AccessibilityAutomationService::class.java)
            if (enabledServices?.any {
                    val si = it.resolveInfo?.serviceInfo
                    si != null && si.packageName == expectedName.packageName && si.name == expectedName.className
                } == true
            ) {
                return true
            }
            val settingValue = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: return false
            val flattened = expectedName.flattenToString()
            val shortFlattened = expectedName.flattenToShortString()
            settingValue.split(':').any {
                it.equals(flattened, ignoreCase = true) || it.equals(shortFlattened, ignoreCase = true)
            }
        } catch (_: Exception) {
            false
        }
    }

    fun isOverlayPermissionGranted(context: Context): Boolean {
        return Settings.canDrawOverlays(context)
    }

    fun isWriteSettingsGranted(context: Context): Boolean {
        return Settings.System.canWrite(context)
    }

    fun isIgnoringBatteryOptimizations(context: Context): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    fun isNotificationPermissionGranted(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPermission(context, Manifest.permission.POST_NOTIFICATIONS)
        } else {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.areNotificationsEnabled() ?: true
        }
    }

    fun isMediaPermissionGranted(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPermission(context, Manifest.permission.READ_MEDIA_IMAGES) ||
                hasPermission(context, Manifest.permission.READ_MEDIA_VIDEO)
        } else {
            hasPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    fun snapshot(context: Context): PermissionSnapshot {
        return PermissionSnapshot(
            accessibilityEnabled = isAccessibilityServiceEnabled(context),
            microphoneGranted = hasPermission(context, Manifest.permission.RECORD_AUDIO),
            contactsGranted = hasPermission(context, Manifest.permission.READ_CONTACTS),
            notificationsGranted = isNotificationPermissionGranted(context),
            overlayGranted = isOverlayPermissionGranted(context),
            writeSettingsGranted = isWriteSettingsGranted(context),
            batteryOptimizationIgnored = isIgnoringBatteryOptimizations(context),
            mediaImagesGranted = isMediaPermissionGranted(context),
            screenCaptureConsentActive = screenCaptureConsentActive,
            callPhoneGranted = hasPermission(context, Manifest.permission.CALL_PHONE),
            calendarGranted = hasPermission(context, Manifest.permission.READ_CALENDAR)
        )
    }

    fun openAccessibilitySettings(context: Context): Boolean {
        return launchSettingsIntent(context, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
    }

    fun openOverlaySettings(context: Context): Boolean {
        val specific = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}")
        )
        return launchSettingsIntent(context, specific) ||
            launchSettingsIntent(context, Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
    }

    fun openWriteSettings(context: Context): Boolean {
        val specific = Intent(
            Settings.ACTION_MANAGE_WRITE_SETTINGS,
            Uri.parse("package:${context.packageName}")
        )
        return launchSettingsIntent(context, specific)
    }

    fun openBatteryOptimizationSettings(context: Context): Boolean {
        val direct = Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${context.packageName}")
        )
        return launchSettingsIntent(context, direct) ||
            launchSettingsIntent(context, Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
    }

    fun openNotificationPolicySettings(context: Context): Boolean {
        return launchSettingsIntent(context, Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
    }

    fun openAppDetailsSettings(context: Context): Boolean {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        )
        return launchSettingsIntent(context, intent)
    }

    private fun launchSettingsIntent(context: Context, intent: Intent): Boolean {
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }
}
