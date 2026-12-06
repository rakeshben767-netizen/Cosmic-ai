package com.cosmicai.automation

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import android.provider.Settings
import com.cosmicai.app.MainActivity
import com.cosmicai.ui.AutomationControlActivity
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Controls Android hardware/system toggles, telemetry queries, and System Settings launchers
 * while strictly respecting Android API permissions and user consent.
 */
object DeviceSettingsManager {

    @Volatile
    private var lastTorchState: Boolean = false

    fun handleSetting(
        context: Context,
        rawSetting: String?,
        rawAction: String? = "get",
        value: Int = -1
    ): ActionResult {
        val setting = rawSetting?.trim()?.lowercase() ?: ""
        val action = rawAction?.trim()?.lowercase() ?: "get"

        return when (setting) {
            "flashlight", "torch" -> handleFlashlight(context, action)
            "brightness" -> handleBrightness(context, action, value)
            "display_settings", "display" -> openSettingsScreen(context, Settings.ACTION_DISPLAY_SETTINGS, "Display Settings")
            "screen_timeout", "timeout" -> handleScreenTimeout(context, action, value)
            "dark_mode", "night_mode" -> handleDarkMode(context, action)
            "media_volume", "volume" -> handleVolume(context, AudioManager.STREAM_MUSIC, "Media", action, value)
            "ringtone_volume", "ring_volume" -> handleVolume(context, AudioManager.STREAM_RING, "Ringtone", action, value)
            "battery" -> getBatteryInfo(context)
            "storage" -> getStorageInfo()
            "ram", "memory" -> getRamInfo(context)
            "device_info", "device" -> getDeviceInfo(context)
            "network", "internet" -> getNetworkInfo(context)
            "wifi", "wifi_settings" -> openWifiPanelOrSettings(context)
            "bluetooth", "bluetooth_settings" -> openSettingsScreen(context, Settings.ACTION_BLUETOOTH_SETTINGS, "Bluetooth Settings")
            "system_settings", "settings" -> openSettingsScreen(context, Settings.ACTION_SETTINGS, "Android Settings")
            "camera" -> AppLaunchManager.openApp(context, "camera")
            "gallery", "photos" -> AppLaunchManager.openApp(context, "gallery")
            "maps" -> openMaps(context)
            "screen_recording", "screen_record" -> requestScreenRecordingConsent(context, action)
            else -> ActionResult(ok = false, message = "Unsupported device setting '$rawSetting'.")
        }
    }

    private fun handleFlashlight(context: Context, action: String): ActionResult {
        val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            ?: return ActionResult(ok = false, message = "Camera hardware service unavailable.")
        val targetOn = when (action) {
            "on", "enable", "true" -> true
            "off", "disable", "false" -> false
            "toggle" -> !lastTorchState
            "get", "status" -> return ActionResult(
                ok = true,
                message = "Flashlight is currently ${if (lastTorchState) "ON" else "OFF"}.",
                data = JSONObject().put("flashlightOn", lastTorchState)
            )
            else -> !lastTorchState
        }
        return try {
            val torchCameraId = cameraManager.cameraIdList.firstOrNull { id ->
                val chars = cameraManager.getCameraCharacteristics(id)
                chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: return ActionResult(ok = false, message = "No camera flash unit found on this device.")

            cameraManager.setTorchMode(torchCameraId, targetOn)
            lastTorchState = targetOn
            ActionResult(
                ok = true,
                message = "Flashlight turned ${if (targetOn) "ON" else "OFF"}.",
                data = JSONObject().put("flashlightOn", targetOn)
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to control flashlight: ${e.message}")
        }
    }

    private fun handleBrightness(context: Context, action: String, value: Int): ActionResult {
        val currentRaw = try {
            Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
        } catch (_: Exception) {
            128
        }
        val currentPct = ((currentRaw / 255f) * 100f).roundToInt().coerceIn(0, 100)

        if (action == "get") {
            return ActionResult(
                ok = true,
                message = "Current screen brightness is $currentPct%.",
                data = JSONObject().put("brightnessPercent", currentPct)
            )
        }

        if (!PermissionManager.isWriteSettingsGranted(context)) {
            PermissionManager.openWriteSettings(context)
            return ActionResult(
                ok = false,
                message = "Android requires 'Modify system settings' permission to adjust brightness. Opened the permission screen — please enable it or adjust brightness in Display Settings.",
                status = "permission_required"
            )
        }

        val targetPct = when (action) {
            "increase", "up" -> (currentPct + 20).coerceIn(5, 100)
            "decrease", "down" -> (currentPct - 20).coerceIn(5, 100)
            "set" -> if (value in 0..100) value else currentPct
            else -> currentPct
        }
        val target255 = ((targetPct / 100f) * 255f).roundToInt().coerceIn(5, 255)
        return try {
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            )
            Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, target255)
            ActionResult(
                ok = true,
                message = "Screen brightness set to $targetPct%.",
                data = JSONObject().put("brightnessPercent", targetPct)
            )
        } catch (e: Exception) {
            openSettingsScreen(context, Settings.ACTION_DISPLAY_SETTINGS, "Display Settings")
            ActionResult(ok = false, message = "Unable to set brightness directly (${e.message}); opened Display Settings.")
        }
    }

    private fun handleScreenTimeout(context: Context, action: String, valueSeconds: Int): ActionResult {
        val currentMs = try {
            Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT)
        } catch (_: Exception) {
            30_000
        }
        if (action == "get") {
            return ActionResult(
                ok = true,
                message = "Current screen timeout is ${currentMs / 1000} seconds.",
                data = JSONObject().put("screenTimeoutSeconds", currentMs / 1000)
            )
        }
        if (!PermissionManager.isWriteSettingsGranted(context)) {
            openSettingsScreen(context, Settings.ACTION_DISPLAY_SETTINGS, "Display Settings")
            return ActionResult(
                ok = false,
                message = "Modify system settings permission is needed to change screen timeout directly; opened Display Settings.",
                status = "permission_required"
            )
        }
        val seconds = if (valueSeconds > 0) valueSeconds.coerceIn(15, 1800) else 60
        return try {
            Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, seconds * 1000)
            ActionResult(
                ok = true,
                message = "Screen timeout updated to $seconds seconds.",
                data = JSONObject().put("screenTimeoutSeconds", seconds)
            )
        } catch (e: Exception) {
            openSettingsScreen(context, Settings.ACTION_DISPLAY_SETTINGS, "Display Settings")
            ActionResult(ok = false, message = "Unable to set timeout (${e.message}); opened Display Settings.")
        }
    }

    private fun handleDarkMode(context: Context, action: String): ActionResult {
        val nightMask = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        val isDark = nightMask == Configuration.UI_MODE_NIGHT_YES
        if (action == "get") {
            return ActionResult(
                ok = true,
                message = "System Dark Mode is currently ${if (isDark) "ON" else "OFF"}.",
                data = JSONObject().put("darkMode", isDark)
            )
        }
        openSettingsScreen(context, Settings.ACTION_DISPLAY_SETTINGS, "Display Settings")
        return ActionResult(
            ok = true,
            message = "Android restricts system-wide Dark Mode changes to the OS Display screen. Opened Display Settings so you can toggle Dark Theme."
        )
    }

    private fun handleVolume(
        context: Context,
        streamType: Int,
        label: String,
        action: String,
        valuePercent: Int
    ): ActionResult {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return ActionResult(ok = false, message = "Audio service unavailable.")
        val max = audio.getStreamMaxVolume(streamType).coerceAtLeast(1)
        val current = audio.getStreamVolume(streamType)
        val currentPct = ((current.toFloat() / max.toFloat()) * 100f).roundToInt()

        if (streamType == AudioManager.STREAM_RING && (action == "mute" || action == "unmute")) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            if (nm != null && !nm.isNotificationPolicyAccessGranted) {
                PermissionManager.openNotificationPolicySettings(context)
                return ActionResult(
                    ok = false,
                    message = "Android requires Do Not Disturb access to mute/unmute Ringtone. Opened policy settings.",
                    status = "permission_required"
                )
            }
        }

        return try {
            when (action) {
                "get" -> ActionResult(
                    ok = true,
                    message = "$label volume is currently $currentPct% ($current/$max).",
                    data = JSONObject().put("volumePercent", currentPct)
                )
                "mute" -> {
                    audio.adjustStreamVolume(streamType, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                    ActionResult(ok = true, message = "$label audio muted.")
                }
                "unmute" -> {
                    audio.adjustStreamVolume(streamType, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI)
                    ActionResult(ok = true, message = "$label audio unmuted.")
                }
                "increase", "up" -> {
                    audio.adjustStreamVolume(streamType, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                    val updated = ((audio.getStreamVolume(streamType).toFloat() / max) * 100f).roundToInt()
                    ActionResult(ok = true, message = "$label volume increased to $updated%.")
                }
                "decrease", "down" -> {
                    audio.adjustStreamVolume(streamType, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                    val updated = ((audio.getStreamVolume(streamType).toFloat() / max) * 100f).roundToInt()
                    ActionResult(ok = true, message = "$label volume decreased to $updated%.")
                }
                "set" -> {
                    val pct = valuePercent.coerceIn(0, 100)
                    val targetIdx = ((pct / 100f) * max).roundToInt().coerceIn(0, max)
                    audio.setStreamVolume(streamType, targetIdx, AudioManager.FLAG_SHOW_UI)
                    ActionResult(
                        ok = true,
                        message = "$label volume set to $pct%.",
                        data = JSONObject().put("volumePercent", pct)
                    )
                }
                else -> ActionResult(ok = true, message = "$label volume is $currentPct%.")
            }
        } catch (e: SecurityException) {
            openSettingsScreen(context, Settings.ACTION_SOUND_SETTINGS, "Sound Settings")
            ActionResult(ok = false, message = "System sound policy blocked direct $label change (${e.message}). Opened Sound Settings.")
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to adjust $label volume: ${e.message}")
        }
    }

    fun getBatteryInfo(context: Context): ActionResult {
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val pct = if (level >= 0 && scale > 0) ((level * 100f) / scale).roundToInt() else -1
        val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val plugged = batteryIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        val source = when (plugged) {
            BatteryManager.BATTERY_PLUGGED_AC -> "AC charger"
            BatteryManager.BATTERY_PLUGGED_USB -> "USB"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Wireless"
            else -> "Battery"
        }
        return ActionResult(
            ok = true,
            message = "Battery is at $pct% (${if (isCharging) "Charging via $source" else "Discharging"}).",
            data = JSONObject()
                .put("batteryPercent", pct)
                .put("isCharging", isCharging)
                .put("powerSource", source)
        )
    }

    fun getStorageInfo(): ActionResult {
        val stat = StatFs(Environment.getDataDirectory().path)
        val totalGb = (stat.totalBytes / (1024.0 * 1024.0 * 1024.0))
        val freeGb = (stat.availableBytes / (1024.0 * 1024.0 * 1024.0))
        val usedGb = (totalGb - freeGb).coerceAtLeast(0.0)
        return ActionResult(
            ok = true,
            message = String.format(
                "Internal storage: %.1f GB available out of %.1f GB total (%.1f GB used).",
                freeGb,
                totalGb,
                usedGb
            ),
            data = JSONObject()
                .put("availableGb", (freeGb * 10).roundToInt() / 10.0)
                .put("totalGb", (totalGb * 10).roundToInt() / 10.0)
        )
    }

    fun getRamInfo(context: Context): ActionResult {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            ?: return ActionResult(ok = false, message = "ActivityManager unavailable.")
        val memInfo = ActivityManager.MemoryInfo()
        am.getMemoryInfo(memInfo)
        val totalGb = memInfo.totalMem / (1024.0 * 1024.0 * 1024.0)
        val availGb = memInfo.availMem / (1024.0 * 1024.0 * 1024.0)
        return ActionResult(
            ok = true,
            message = String.format(
                "RAM: %.2f GB available out of %.2f GB total (Low memory: %s).",
                availGb,
                totalGb,
                if (memInfo.lowMemory) "Yes" else "No"
            ),
            data = JSONObject()
                .put("availableRamGb", (availGb * 100).roundToInt() / 100.0)
                .put("totalRamGb", (totalGb * 100).roundToInt() / 100.0)
                .put("lowMemory", memInfo.lowMemory)
        )
    }

    fun getDeviceInfo(context: Context): ActionResult {
        val battery = getBatteryInfo(context).data ?: JSONObject()
        val storage = getStorageInfo().data ?: JSONObject()
        val ram = getRamInfo(context).data ?: JSONObject()
        val msg = "${Build.MANUFACTURER} ${Build.MODEL} running Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}). " +
            "Battery: ${battery.optInt("batteryPercent", -1)}%, " +
            "Free storage: ${storage.optDouble("availableGb", 0.0)} GB, " +
            "Free RAM: ${ram.optDouble("availableRamGb", 0.0)} GB."
        return ActionResult(
            ok = true,
            message = msg,
            data = JSONObject()
                .put("manufacturer", Build.MANUFACTURER)
                .put("model", Build.MODEL)
                .put("androidVersion", Build.VERSION.RELEASE)
                .put("sdkInt", Build.VERSION.SDK_INT)
                .put("battery", battery)
                .put("storage", storage)
                .put("ram", ram)
        )
    }

    fun getNetworkInfo(context: Context): ActionResult {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return ActionResult(ok = false, message = "Connectivity service unavailable.")
        val network = cm.activeNetwork
        val caps = if (network != null) cm.getNetworkCapabilities(network) else null
        val connected = caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        val transport = when {
            caps == null -> "Offline"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile Data"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            else -> "Other"
        }
        return ActionResult(
            ok = true,
            message = if (connected) "Connected via $transport." else "Device appears offline.",
            data = JSONObject().put("connected", connected).put("transport", transport)
        )
    }

    private fun openWifiPanelOrSettings(context: Context): ActionResult {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val panel = Intent(Settings.Panel.ACTION_WIFI).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (panel.resolveActivity(context.packageManager) != null) {
                return openSettingsScreen(context, Settings.Panel.ACTION_WIFI, "Wi-Fi Quick Panel")
            }
        }
        return openSettingsScreen(context, Settings.ACTION_WIFI_SETTINGS, "Wi-Fi Settings")
    }

    private fun openMaps(context: Context): ActionResult {
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ActionResult(ok = true, message = "Opened Maps.")
        } catch (_: Exception) {
            AppLaunchManager.openApp(context, "maps")
        }
    }

    private fun requestScreenRecordingConsent(context: Context, action: String): ActionResult {
        if (action == "off" || action == "stop") {
            BackgroundAssistantService.stopScreenRecording(context)
            return ActionResult(ok = true, message = "Stopped active screen recording if running.")
        }
        return when (context) {
            is MainActivity -> {
                context.requestScreenRecordingConsent()
                ActionResult(
                    ok = true,
                    message = "Requested Android screen recording consent dialog. Tap 'Start now' to begin recording.",
                    status = "consent_requested"
                )
            }
            is AutomationControlActivity -> {
                context.requestScreenRecordingConsent()
                ActionResult(
                    ok = true,
                    message = "Requested Android screen recording consent dialog.",
                    status = "consent_requested"
                )
            }
            else -> {
                val launchHub = Intent(context, AutomationControlActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    putExtra(AutomationControlActivity.EXTRA_TRIGGER_SCREEN_RECORD, true)
                }
                context.startActivity(launchHub)
                ActionResult(
                    ok = true,
                    message = "Opened COSMIC Control Hub to prompt Android screen recording consent."
                )
            }
        }
    }

    private fun openSettingsScreen(context: Context, action: String, label: String): ActionResult {
        return try {
            val intent = Intent(action).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ActionResult(ok = true, message = "Opened $label.")
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to open $label: ${e.message}")
        }
    }
}
