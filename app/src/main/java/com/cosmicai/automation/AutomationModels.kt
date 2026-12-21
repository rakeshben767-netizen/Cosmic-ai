package com.cosmicai.automation

import org.json.JSONArray
import org.json.JSONObject

data class ContactMatch(
    val name: String,
    val phoneNumber: String
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("name", name)
        put("phoneNumber", phoneNumber)
    }
}

data class ActionResult(
    val ok: Boolean,
    val message: String,
    val status: String? = null,
    val state: String? = null,
    val url: String? = null,
    val target: String? = null,
    val matches: List<ContactMatch>? = null,
    val data: JSONObject? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("ok", ok)
        put("message", message)
        if (!status.isNullOrBlank()) put("status", status)
        if (!state.isNullOrBlank()) put("state", state)
        if (!url.isNullOrBlank()) put("url", url)
        if (!target.isNullOrBlank()) put("target", target)
        if (matches != null) {
            val arr = JSONArray()
            matches.forEach { arr.put(it.toJson()) }
            put("matches", arr)
        }
        if (data != null) {
            put("data", data)
        }
    }

    fun toJsonString(): String = toJson().toString()
}

data class UiNodeInfo(
    val text: String,
    val contentDescription: String,
    val className: String,
    val viewId: String,
    val clickable: Boolean,
    val scrollable: Boolean,
    val editable: Boolean,
    val isPasswordRedacted: Boolean,
    val boundsSummary: String
) {
    val label: String
        get() = when {
            isPasswordRedacted -> "[PROTECTED_FIELD]"
            text.isNotBlank() -> text
            contentDescription.isNotBlank() -> contentDescription
            else -> ""
        }

    fun toJson(): JSONObject = JSONObject().apply {
        put("text", if (isPasswordRedacted) "[PROTECTED]" else text)
        put("contentDescription", if (isPasswordRedacted) "" else contentDescription)
        put("className", className)
        put("viewId", viewId)
        put("clickable", clickable)
        put("scrollable", scrollable)
        put("editable", editable)
        put("isPasswordRedacted", isPasswordRedacted)
        put("bounds", boundsSummary)
    }
}

data class ScreenSnapshot(
    val packageName: String,
    val appLabel: String,
    val blockedReason: String?,
    val isKeyguardLocked: Boolean,
    val nodes: List<UiNodeInfo>,
    val visibleTextSummary: String,
    val screenshotBase64: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("packageName", packageName)
        put("appLabel", appLabel)
        put("blockedReason", blockedReason ?: JSONObject.NULL)
        put("isKeyguardLocked", isKeyguardLocked)
        put("visibleTextSummary", visibleTextSummary)
        put("hasScreenshot", !screenshotBase64.isNullOrBlank())
        val nodeArr = JSONArray()
        nodes.take(60).forEach { nodeArr.put(it.toJson()) }
        put("nodes", nodeArr)
    }
}

data class AutomationStep(
    val tool: String,
    val args: JSONObject,
    val description: String,
    val requiresConfirmation: Boolean = false
) {
    companion object {
        fun fromJson(obj: JSONObject): AutomationStep {
            return AutomationStep(
                tool = obj.optString("tool", "").trim(),
                args = obj.optJSONObject("args") ?: JSONObject(),
                description = obj.optString("description", "").trim(),
                requiresConfirmation = obj.optBoolean("requiresConfirmation", false)
            )
        }
    }
}

data class AutomationPlan(
    val ok: Boolean,
    val intentSummary: String,
    val steps: List<AutomationStep>,
    val clarificationNeeded: Boolean = false,
    val clarificationQuestion: String = "",
    val mode: String = "normal"
)

data class AutomationHistoryEntry(
    val id: String,
    val userCommand: String,
    val actionPerformed: String,
    val applicationUsed: String,
    val status: String, // SUCCESS, FAILED, CANCELLED, PENDING_CONFIRMATION
    val timestamp: Long,
    val errorDetails: String? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("userCommand", userCommand)
        put("actionPerformed", actionPerformed)
        put("applicationUsed", applicationUsed)
        put("status", status)
        put("timestamp", timestamp)
        put("errorDetails", errorDetails ?: JSONObject.NULL)
    }

    companion object {
        fun fromJson(obj: JSONObject): AutomationHistoryEntry {
            val rawErr = obj.opt("errorDetails")
            val err = if (rawErr == null || rawErr == JSONObject.NULL) null else rawErr.toString()
            return AutomationHistoryEntry(
                id = obj.optString("id", ""),
                userCommand = obj.optString("userCommand", ""),
                actionPerformed = obj.optString("actionPerformed", ""),
                applicationUsed = obj.optString("applicationUsed", ""),
                status = obj.optString("status", "SUCCESS"),
                timestamp = obj.optLong("timestamp", System.currentTimeMillis()),
                errorDetails = err
            )
        }
    }
}

data class PermissionSnapshot(
    val accessibilityEnabled: Boolean,
    val microphoneGranted: Boolean,
    val contactsGranted: Boolean,
    val notificationsGranted: Boolean,
    val overlayGranted: Boolean,
    val writeSettingsGranted: Boolean,
    val batteryOptimizationIgnored: Boolean,
    val mediaImagesGranted: Boolean,
    val screenCaptureConsentActive: Boolean,
    val callPhoneGranted: Boolean,
    val calendarGranted: Boolean = false
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("accessibilityEnabled", accessibilityEnabled)
        put("microphoneGranted", microphoneGranted)
        put("contactsGranted", contactsGranted)
        put("notificationsGranted", notificationsGranted)
        put("overlayGranted", overlayGranted)
        put("writeSettingsGranted", writeSettingsGranted)
        put("batteryOptimizationIgnored", batteryOptimizationIgnored)
        put("mediaImagesGranted", mediaImagesGranted)
        put("screenCaptureConsentActive", screenCaptureConsentActive)
        put("callPhoneGranted", callPhoneGranted)
        put("calendarGranted", calendarGranted)
    }
}

data class AutomationRuntimeStatus(
    val isAutomating: Boolean,
    val backgroundServiceRunning: Boolean,
    val overlayVisible: Boolean,
    val micActive: Boolean,
    val currentStepLabel: String?,
    val currentAppPackage: String?,
    val permissions: PermissionSnapshot,
    val blockedApps: List<String>
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("isAutomating", isAutomating)
        put("backgroundServiceRunning", backgroundServiceRunning)
        put("overlayVisible", overlayVisible)
        put("micActive", micActive)
        put("currentStepLabel", currentStepLabel ?: JSONObject.NULL)
        put("currentAppPackage", currentAppPackage ?: JSONObject.NULL)
        put("permissions", permissions.toJson())
        put("blockedApps", JSONArray(blockedApps))
    }
}

data class CosmicNote(
    val id: String,
    val title: String,
    val content: String,
    val createdAt: Long
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("title", title)
        put("content", content)
        put("createdAt", createdAt)
    }

    companion object {
        fun fromJson(obj: JSONObject): CosmicNote = CosmicNote(
            id = obj.optString("id", ""),
            title = obj.optString("title", "COSMIC Note"),
            content = obj.optString("content", ""),
            createdAt = obj.optLong("createdAt", System.currentTimeMillis())
        )
    }
}
