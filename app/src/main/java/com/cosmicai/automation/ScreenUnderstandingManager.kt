package com.cosmicai.automation

import android.content.Context
import com.cosmicai.app.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

/**
 * Inspects the authorized current phone screen via Accessibility UI tree and optional user-approved screenshot,
 * summarizes content via COSMIC's Gemini backend, and translates intelligent tap/scroll decisions safely.
 */
object ScreenUnderstandingManager {

    suspend fun inspectScreen(
        context: Context,
        question: String? = null,
        includeScreenshot: Boolean = false,
        mode: String = "normal"
    ): ActionResult = withContext(Dispatchers.IO) {
        val service = AccessibilityAutomationService.instance.get()
            ?: return@withContext ActionResult(
                ok = false,
                message = "COSMIC Accessibility Service is not enabled yet. Enable it in COSMIC Automation Center -> Permissions to inspect screen content.",
                status = "permission_required"
            )

        val snapshot = service.captureUiTree(redactPasswords = true)
            ?: return@withContext ActionResult(
                ok = false,
                message = "Unable to capture screen content right now."
            )

        if (!snapshot.blockedReason.isNullOrBlank()) {
            return@withContext ActionResult(
                ok = false,
                message = snapshot.blockedReason,
                status = "blocked_screen",
                data = snapshot.toJson()
            )
        }

        var screenshotB64: String? = null
        var screenshotNote: String? = null
        if (includeScreenshot) {
            val (b64, err) = service.takeSafeScreenshotBase64()
            screenshotB64 = b64
            screenshotNote = err
        }

        val serverUrl = context.getString(R.string.cosmic_server_url).trimEnd('/')
        val cleanQuestion = question?.trim()?.takeIf { it.isNotEmpty() }
            ?: "Explain what is visible on this screen and key clickable options."

        val treeSummary = buildString {
            appendLine("App: ${snapshot.appLabel} (${snapshot.packageName})")
            snapshot.nodes.take(45).forEachIndexed { idx, node ->
                val lbl = node.label.ifBlank { node.viewId.ifBlank { node.className } }
                val flags = buildList {
                    if (node.clickable) add("clickable")
                    if (node.editable) add("editable")
                    if (node.scrollable) add("scrollable")
                }.joinToString(",")
                appendLine("[$idx] $lbl ($flags)")
            }
        }

        val aiAnalysis = callScreenAnalyzeEndpoint(
            serverUrl = serverUrl,
            question = cleanQuestion,
            mode = mode,
            currentPackage = snapshot.packageName,
            uiTreeSummary = treeSummary,
            screenshotBase64 = screenshotB64
        )

        val finalMessage = if (aiAnalysis != null && aiAnalysis.optBoolean("ok", false)) {
            val summary = aiAnalysis.optString("summary", snapshot.visibleTextSummary)
            val recTarget = aiAnalysis.optString("recommendedTargetText", "")
            val extraNote = if (!screenshotNote.isNullOrBlank()) " (Note: $screenshotNote)" else ""
            if (recTarget.isNotBlank()) {
                "$summary Suggested button: '$recTarget'.$extraNote"
            } else {
                "$summary$extraNote"
            }
        } else {
            val fallback = "Current app: ${snapshot.appLabel} (${snapshot.packageName}). Visible elements: ${snapshot.visibleTextSummary}"
            if (!screenshotNote.isNullOrBlank()) "$fallback (Screenshot note: $screenshotNote)" else fallback
        }

        val payload = snapshot.toJson().apply {
            if (aiAnalysis != null) {
                put("recommendedTargetText", aiAnalysis.optString("recommendedTargetText", ""))
                put("recommendedAction", aiAnalysis.optString("recommendedAction", ""))
            }
        }

        ActionResult(
            ok = true,
            message = finalMessage,
            target = snapshot.packageName,
            data = payload
        )
    }

    suspend fun performScreenAction(
        context: Context,
        action: String,
        targetText: String = "",
        inputText: String = "",
        mode: String = "normal"
    ): ActionResult {
        val service = AccessibilityAutomationService.instance.get()
            ?: return ActionResult(
                ok = false,
                message = "COSMIC Accessibility Service must be enabled before performing screen gestures or taps.",
                status = "permission_required"
            )

        return when (action.lowercase().trim()) {
            "back", "home", "recents", "recent_apps", "notifications" -> service.performNavAction(action)
            "scroll_down", "down", "scroll_up", "up" -> service.scrollScreen(action)
            "tap", "click" -> {
                val direct = service.tapByText(targetText, longPress = false)
                if (direct.ok || targetText.isBlank()) return direct
                // Intelligent fallback: ask Gemini which visible element best matches the intent
                val analysis = inspectScreen(
                    context = context,
                    question = "Which exact visible button text matches '$targetText'?",
                    includeScreenshot = false,
                    mode = mode
                )
                val recommended = analysis.data?.optString("recommendedTargetText", "").orEmpty()
                if (recommended.isNotBlank() && !recommended.equals(targetText, ignoreCase = true)) {
                    service.tapByText(recommended, longPress = false)
                } else {
                    direct
                }
            }
            "long_press" -> service.tapByText(targetText, longPress = true)
            "type_text", "type" -> service.typeTextIntoFocusedOrSearch(inputText, preferredHint = targetText)
            else -> ActionResult(ok = false, message = "Unsupported screen action '$action'.")
        }
    }

    private fun callScreenAnalyzeEndpoint(
        serverUrl: String,
        question: String,
        mode: String,
        currentPackage: String,
        uiTreeSummary: String,
        screenshotBase64: String?
    ): JSONObject? {
        return try {
            val url = URL("$serverUrl/api/automation/screen-analyze")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 9000
                readTimeout = 15000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val body = JSONObject().apply {
                put("question", question)
                put("mode", mode)
                put("currentPackage", currentPackage)
                put("uiTreeSummary", uiTreeSummary)
                if (!screenshotBase64.isNullOrBlank()) {
                    put("screenshotBase64", screenshotBase64)
                }
            }
            OutputStreamWriter(conn.outputStream).use { it.write(body.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = BufferedReader(InputStreamReader(stream)).use { it.readText() }
            conn.disconnect()
            JSONObject(text)
        } catch (_: Exception) {
            null
        }
    }
}
