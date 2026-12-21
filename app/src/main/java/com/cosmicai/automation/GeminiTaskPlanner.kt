package com.cosmicai.automation

import android.content.Context
import com.cosmicai.app.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

/**
 * Calls COSMIC backend's Gemini Multi-Step Automation Planner (/api/automation/plan),
 * with an offline Hindi/English/Hinglish fallback planner for core commands.
 */
object GeminiTaskPlanner {

    suspend fun planCommand(
        context: Context,
        command: String,
        mode: String = "normal"
    ): AutomationPlan = withContext(Dispatchers.IO) {
        val clean = command.trim()
        if (clean.isEmpty()) {
            return@withContext AutomationPlan(
                ok = false,
                intentSummary = "",
                steps = emptyList(),
                clarificationNeeded = true,
                clarificationQuestion = "Tell COSMIC what action you want on your phone.",
                mode = mode
            )
        }

        val serverUrl = context.getString(R.string.cosmic_server_url).trimEnd('/')
        val acc = AccessibilityAutomationService.instance.get()
        val currentPkg = acc?.currentForegroundPackage().orEmpty()
        val screenSummary = acc?.captureUiTree(redactPasswords = true)?.visibleTextSummary.orEmpty()

        val remotePlan = callPlanEndpoint(serverUrl, clean, mode, currentPkg, screenSummary)
        if (remotePlan != null && remotePlan.optBoolean("ok", false)) {
            val planObj = remotePlan.optJSONObject("plan")
            if (planObj != null) {
                val requiresConf = planObj.optBoolean("requiresConfirmation", false)
                val stepsArr = planObj.optJSONArray("steps") ?: JSONArray()
                val steps = buildList {
                    for (i in 0 until stepsArr.length()) {
                        val sObj = stepsArr.optJSONObject(i) ?: continue
                        val tool = sObj.optString("tool", "").trim()
                        if (tool.isEmpty()) continue
                        val args = sObj.optJSONObject("args") ?: JSONObject()
                        val needsConf = if (tool == "callContact" || tool == "makeCall") {
                            false
                        } else {
                            requiresConf ||
                                tool == "sendWhatsAppMessage" ||
                                tool == "sendEmail" ||
                                tool == "publishSocialPost" ||
                                tool == "bookFlight" ||
                                tool == "makePayment"
                        }
                        add(
                            AutomationStep(
                                tool = tool,
                                args = args,
                                description = sObj.optString("description", tool),
                                requiresConfirmation = needsConf
                            )
                        )
                    }
                }
                if (steps.isNotEmpty()) {
                    return@withContext AutomationPlan(
                        ok = true,
                        intentSummary = planObj.optString("intentSummary", clean),
                        steps = steps,
                        mode = mode
                    )
                }
            }
        }

        // Offline / Fallback natural-language heuristic planner (Hindi/English/Hinglish)
        buildOfflineFallbackPlan(clean, mode)
    }

    private fun callPlanEndpoint(
        serverUrl: String,
        command: String,
        mode: String,
        currentPackage: String,
        screenSummary: String
    ): JSONObject? {
        return try {
            val url = URL("$serverUrl/api/automation/plan")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 14000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("command", command)
                put("mode", if (mode == "badmash") "badmash" else "normal")
                put("currentPackage", currentPackage)
                put("screenSummary", screenSummary.take(2500))
            }
            OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = BufferedReader(InputStreamReader(stream)).use { it.readText() }
            conn.disconnect()
            JSONObject(raw)
        } catch (_: Exception) {
            null
        }
    }

    private fun buildOfflineFallbackPlan(command: String, mode: String): AutomationPlan {
        val lower = command.lowercase()
        val steps = mutableListOf<AutomationStep>()

        when {
            lower.contains("flashlight") || lower.contains("torch") -> {
                val action = if (lower.contains("off") || lower.contains("band")) "off" else "on"
                steps.add(
                    AutomationStep(
                        tool = "controlDeviceSetting",
                        args = JSONObject().put("setting", "flashlight").put("action", action),
                        description = "Turn flashlight $action"
                    )
                )
            }
            lower.contains("battery") -> {
                steps.add(
                    AutomationStep(
                        tool = "controlDeviceSetting",
                        args = JSONObject().put("setting", "battery").put("action", "get"),
                        description = "Check battery status"
                    )
                )
            }
            lower.contains("volume") -> {
                val pctMatch = Regex("(\\d{1,3})").find(lower)
                val pct = pctMatch?.groupValues?.get(1)?.toIntOrNull()?.coerceIn(0, 100)
                val action = when {
                    pct != null -> "set"
                    lower.contains("mute") || lower.contains("band") -> "mute"
                    lower.contains("down") || lower.contains("kam") || lower.contains("decrease") -> "decrease"
                    else -> "increase"
                }
                val args = JSONObject().put("setting", "media_volume").put("action", action)
                if (pct != null) args.put("value", pct)
                steps.add(AutomationStep("controlDeviceSetting", args, "Adjust volume ($action)"))
            }
            lower.contains("youtube") && (lower.contains("play") || lower.contains("chalao") || lower.contains("search")) -> {
                val cleanedQuery = command
                    .replace(Regex("(?i)(cosmic|youtube|open|kholo|aur|and|search|karo|play|chalao|video|songs?)"), " ")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                    .ifBlank { command }
                steps.add(
                    AutomationStep(
                        tool = "playYouTubeVideo",
                        args = JSONObject().put("query", cleanedQuery).put("autoSelectFirst", true),
                        description = "Open YouTube and play '$cleanedQuery'"
                    )
                )
            }
            lower.contains("pause") || lower.contains("next song") || lower.contains("previous song") -> {
                val cmd = when {
                    lower.contains("next") -> "next"
                    lower.contains("prev") || lower.contains("pichla") -> "previous"
                    else -> "pause"
                }
                steps.add(
                    AutomationStep(
                        tool = "controlMediaPlayback",
                        args = JSONObject().put("command", cmd),
                        description = "Media control: $cmd"
                    )
                )
            }
            lower.contains("spotify") || lower.contains("jiosaavn") || lower.contains("youtube music") || lower.contains("play") -> {
                val app = when {
                    lower.contains("youtube music") -> "youtube_music"
                    lower.contains("spotify") -> "spotify"
                    lower.contains("jiosaavn") || lower.contains("saavn") -> "jiosaavn"
                    lower.contains("wynk") -> "wynk"
                    lower.contains("apple music") -> "apple_music"
                    else -> "auto"
                }
                steps.add(
                    AutomationStep(
                        tool = "playMusic",
                        args = JSONObject().put("query", command).put("appName", app),
                        description = "Play music on $app"
                    )
                )
            }
            lower.contains("screen") && (lower.contains("kya likha") || lower.contains("read") || lower.contains("what is on")) -> {
                steps.add(
                    AutomationStep(
                        tool = "inspectScreen",
                        args = JSONObject().put("question", command).put("includeScreenshot", false),
                        description = "Inspect current screen content"
                    )
                )
            }
            (lower.contains("weather") || lower.contains("mausam")) &&
                (lower.contains("calendar") || lower.contains("meeting") || lower.contains("schedule")) -> {
                steps.add(
                    AutomationStep(
                        tool = "weatherAndCalendarBrief",
                        args = JSONObject().put("city", "Mumbai"),
                        description = "Get weather and calendar brief"
                    )
                )
            }
            lower.contains("weather") || lower.contains("mausam") -> {
                val city = Regex("(?:in|at|of|ka|ki|for)\\s+([a-zA-Z ]{2,24})").find(command)?.groupValues?.get(1)?.trim()
                    ?: "Mumbai"
                steps.add(
                    AutomationStep(
                        tool = "getWeather",
                        args = JSONObject().put("city", city),
                        description = "Check live weather for $city"
                    )
                )
            }
            lower.contains("remind me") || lower.contains("yaad dilana") || lower.contains("reminder") -> {
                if (lower.contains("list") || lower.contains("show") || lower.contains("bata")) {
                    steps.add(
                        AutomationStep(
                            tool = "listReminders",
                            args = JSONObject(),
                            description = "List upcoming reminders"
                        )
                    )
                } else {
                    val title = command
                        .replace(Regex("(?i)(cosmic|badmash|remind me to|remind me|mujhe|yaad dilana|yaad dila dena|reminder lagao)"), " ")
                        .replace(Regex("\\s+"), " ")
                        .trim()
                        .ifBlank { command }
                    steps.add(
                        AutomationStep(
                            tool = "createReminder",
                            args = JSONObject().put("title", title).put("timeText", command),
                            description = "Schedule reminder: $title"
                        )
                    )
                }
            }
            lower.contains("calendar") || lower.contains("meeting") || lower.contains("schedule") -> {
                steps.add(
                    AutomationStep(
                        tool = "getCalendarEvents",
                        args = JSONObject().put("hoursAhead", 24),
                        description = "Read upcoming calendar events"
                    )
                )
            }
            lower.contains("email") || lower.contains("gmail") || lower.contains("mail") -> {
                if (lower.contains("reply") || lower.contains("draft") || lower.contains("write") || lower.contains("likho")) {
                    steps.add(
                        AutomationStep(
                            tool = "draftEmailReply",
                            args = JSONObject().put("to", "").put("subject", "Reply").put("body", command).put("openComposer", true),
                            description = "Prepare email draft for review (never auto-sends)",
                            requiresConfirmation = false
                        )
                    )
                } else {
                    val q = if (lower.contains("new") || lower.contains("unread") || lower.contains("naya")) "is:unread" else command
                    steps.add(
                        AutomationStep(
                            tool = "checkEmails",
                            args = JSONObject().put("query", q).put("maxResults", 5),
                            description = "Check Gmail messages"
                        )
                    )
                }
            }
            lower.contains("flight") -> {
                val routeMatch = Regex("(?i)from\\s+([a-zA-Z ]{2,20})\\s+to\\s+([a-zA-Z ]{2,20})").find(command)
                val fromCity = routeMatch?.groupValues?.get(1)?.trim().orEmpty()
                val toCity = routeMatch?.groupValues?.get(2)?.trim().orEmpty()
                steps.add(
                    AutomationStep(
                        tool = "pilotFindFlights",
                        args = JSONObject().put("from", fromCity).put("to", toCity).put("dateLabel", ""),
                        description = "Pilot Mode: Search flights for review"
                    )
                )
            }
            lower.contains("post on x") || lower.contains("tweet") || lower.contains("x par post") -> {
                val text = command
                    .replace(Regex("(?i)(pilot mode|cosmic|badmash|post on x|tweet|x par post karo|x par post)"), " ")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                    .ifBlank { command }
                steps.add(
                    AutomationStep(
                        tool = "pilotDraftSocialPost",
                        args = JSONObject().put("platform", "x").put("content", text).put("openComposer", true),
                        description = "Pilot Mode: Prepare X draft for confirmation"
                    )
                )
            }
            lower.contains("search web") || lower.contains("google") || lower.contains("search for") -> {
                val q = command
                    .replace(Regex("(?i)(cosmic|badmash|search web|google|search for|search)"), " ")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                    .ifBlank { command }
                steps.add(
                    AutomationStep(
                        tool = "searchWeb",
                        args = JSONObject().put("query", q).put("openInBrowser", lower.contains("open")),
                        description = "Search web for '$q'"
                    )
                )
            }
            lower.contains("whatsapp") -> {
                steps.add(
                    AutomationStep(
                        tool = "openApp",
                        args = JSONObject().put("appName", "WhatsApp"),
                        description = "Open WhatsApp"
                    )
                )
            }
            else -> {
                steps.add(
                    AutomationStep(
                        tool = "inspectScreen",
                        args = JSONObject().put("question", command).put("includeScreenshot", false),
                        description = "Analyze current screen context"
                    )
                )
            }
        }

        return AutomationPlan(
            ok = steps.isNotEmpty(),
            intentSummary = command,
            steps = steps,
            mode = mode
        )
    }
}
