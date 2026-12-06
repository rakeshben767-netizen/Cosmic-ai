package com.cosmicai.automation

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Persists automation execution logs and user-configured blocked apps safely on-device.
 */
object AutomationHistoryManager {

    private const val PREFS_NAME = "cosmic_automation_store"
    private const val KEY_HISTORY = "automation_history_json"
    private const val KEY_BLOCKED_APPS = "blocked_apps_json"
    private const val KEY_USER_STOPPED = "user_emergency_stopped"
    private const val MAX_HISTORY = 120

    val defaultSensitiveBlockedApps: List<String> = listOf(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app", // PhonePe
        "net.one97.paytm", // Paytm
        "in.org.npci.upiapp", // BHIM
        "com.sbi.lotusintouch", // SBI YONO
        "com.snapwork.hdfc", // HDFC Bank
        "com.csam.icici.bank.imobile", // iMobile Pay
        "com.axis.mobile", // Axis Mobile
        "com.msf.kbank.mobile", // Kotak Bank
        "com.paypal.android.p2pmobile", // PayPal
        "com.google.android.apps.walletnfcrel", // Google Wallet
        "com.google.android.packageinstaller",
        "com.android.packageinstaller",
        "com.samsung.android.packageinstaller",
        "com.android.systemui"
    )

    private val lock = Any()
    private val _historyFlow = MutableStateFlow<List<AutomationHistoryEntry>>(emptyList())
    val historyFlow: StateFlow<List<AutomationHistoryEntry>> = _historyFlow.asStateFlow()

    private val _blockedAppsFlow = MutableStateFlow<List<String>>(defaultSensitiveBlockedApps)
    val blockedAppsFlow: StateFlow<List<String>> = _blockedAppsFlow.asStateFlow()

    @Volatile
    private var initialized = false

    fun ensureLoaded(context: Context) {
        if (initialized) return
        synchronized(lock) {
            if (initialized) return
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            _historyFlow.value = parseHistoryJson(prefs.getString(KEY_HISTORY, null))
            val savedBlocked = parseStringList(prefs.getString(KEY_BLOCKED_APPS, null))
            _blockedAppsFlow.value = if (savedBlocked.isEmpty()) {
                defaultSensitiveBlockedApps
            } else {
                (defaultSensitiveBlockedApps + savedBlocked).distinct()
            }
            initialized = true
        }
    }

    fun record(
        context: Context,
        userCommand: String,
        actionPerformed: String,
        applicationUsed: String,
        status: String,
        errorDetails: String? = null
    ): AutomationHistoryEntry {
        ensureLoaded(context)
        val entry = AutomationHistoryEntry(
            id = "auto_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(6)}",
            userCommand = userCommand.take(220),
            actionPerformed = actionPerformed.take(180),
            applicationUsed = applicationUsed.ifBlank { "Android System" }.take(80),
            status = when (status.uppercase()) {
                "SUCCESS", "FAILED", "CANCELLED", "PENDING_CONFIRMATION" -> status.uppercase()
                else -> "SUCCESS"
            },
            timestamp = System.currentTimeMillis(),
            errorDetails = errorDetails?.take(280)
        )
        synchronized(lock) {
            val updated = (listOf(entry) + _historyFlow.value).take(MAX_HISTORY)
            _historyFlow.value = updated
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val arr = JSONArray()
            updated.forEach { arr.put(it.toJson()) }
            prefs.edit().putString(KEY_HISTORY, arr.toString()).apply()
        }
        return entry
    }

    fun getHistory(context: Context): List<AutomationHistoryEntry> {
        ensureLoaded(context)
        return _historyFlow.value
    }

    fun getHistoryJsonString(context: Context): String {
        ensureLoaded(context)
        val arr = JSONArray()
        _historyFlow.value.forEach { arr.put(it.toJson()) }
        return arr.toString()
    }

    fun clearHistory(context: Context): ActionResult {
        ensureLoaded(context)
        synchronized(lock) {
            _historyFlow.value = emptyList()
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().remove(KEY_HISTORY).apply()
        }
        return ActionResult(ok = true, message = "Automation history cleared.")
    }

    fun getBlockedApps(context: Context): List<String> {
        ensureLoaded(context)
        return _blockedAppsFlow.value
    }

    fun setBlockedApps(context: Context, userPackages: List<String>): List<String> {
        ensureLoaded(context)
        val cleaned = userPackages
            .map { it.trim().lowercase() }
            .filter { it.matches(Regex("^[a-z0-9_]+(\\.[a-z0-9_]+)+$")) }
        val merged = (defaultSensitiveBlockedApps + cleaned).distinct()
        synchronized(lock) {
            _blockedAppsFlow.value = merged
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_BLOCKED_APPS, JSONArray(merged).toString()).apply()
        }
        return merged
    }

    fun addBlockedApp(context: Context, packageName: String): ActionResult {
        val clean = packageName.trim().lowercase()
        if (!clean.matches(Regex("^[a-z0-9_]+(\\.[a-z0-9_]+)+$"))) {
            return ActionResult(ok = false, message = "Enter a valid Android package name (e.g. com.example.app).")
        }
        val current = getBlockedApps(context)
        val updated = setBlockedApps(context, current + clean)
        return ActionResult(
            ok = true,
            message = "Added $clean to blocked automation list.",
            data = JSONObject().put("blockedApps", JSONArray(updated))
        )
    }

    fun removeUserBlockedApp(context: Context, packageName: String): ActionResult {
        val clean = packageName.trim().lowercase()
        if (defaultSensitiveBlockedApps.contains(clean)) {
            return ActionResult(
                ok = false,
                message = "$clean is permanently protected by COSMIC security policy (banking/payment/installer)."
            )
        }
        val updated = getBlockedApps(context).filterNot { it == clean }
        synchronized(lock) {
            _blockedAppsFlow.value = (defaultSensitiveBlockedApps + updated).distinct()
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_BLOCKED_APPS, JSONArray(_blockedAppsFlow.value).toString()).apply()
        }
        return ActionResult(ok = true, message = "Removed $clean from blocked list.")
    }

    fun isPackageBlocked(context: Context, packageName: String?): Boolean {
        if (packageName.isNullOrBlank()) return false
        val lower = packageName.trim().lowercase()
        if (getBlockedApps(context).contains(lower)) return true
        // Heuristic safeguard for unlisted banking, UPI, password manager, or keyguard apps
        val sensitiveKeywords = listOf(
            "bank", "upi", "wallet", "paytm", "phonepe", "paisa", "bhim",
            "authenticator", "1password", "bitwarden", "lastpass", "keepass", "keyguard"
        )
        return sensitiveKeywords.any { lower.contains(it) }
    }

    fun isEmergencyStopped(context: Context): Boolean {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getBoolean(KEY_USER_STOPPED, false)
    }

    fun setEmergencyStopped(context: Context, stopped: Boolean) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putBoolean(KEY_USER_STOPPED, stopped).apply()
    }

    private fun parseHistoryJson(raw: String?): List<AutomationHistoryEntry> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    add(AutomationHistoryEntry.fromJson(obj))
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun parseStringList(raw: String?): List<String> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val value = arr.optString(i, "").trim().lowercase()
                    if (value.isNotEmpty()) add(value)
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }
}
