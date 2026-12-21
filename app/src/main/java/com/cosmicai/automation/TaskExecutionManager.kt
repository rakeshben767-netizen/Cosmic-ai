package com.cosmicai.automation

import android.content.Context
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

/**
 * Executes planned multi-step automation sequences step-by-step,
 * checks emergency cancellation before every step, verifies outcomes,
 * enforces safety confirmations, and logs to AutomationHistoryManager.
 */
object TaskExecutionManager {

    suspend fun executeCommand(
        context: Context,
        command: String,
        mode: String = "normal",
        onStepUpdate: ((String?) -> Unit)? = null
    ): ActionResult {
        if (AutomationHistoryManager.isEmergencyStopped(context) || AccessibilityAutomationService.emergencyCancelFlag.get()) {
            AccessibilityAutomationService.clearStopFlag()
            AutomationHistoryManager.setEmergencyStopped(context, false)
        }

        onStepUpdate?.invoke("Planning: ${command.take(40)}")
        val plan = GeminiTaskPlanner.planCommand(context, command, mode)
        if (!plan.ok || plan.steps.isEmpty()) {
            val msg = plan.clarificationQuestion.ifBlank {
                "Could not build an automation plan for '$command'."
            }
            AutomationHistoryManager.record(
                context = context,
                userCommand = command,
                actionPerformed = "Plan task",
                applicationUsed = "GeminiTaskPlanner",
                status = "FAILED",
                errorDetails = msg
            )
            onStepUpdate?.invoke(null)
            return ActionResult(ok = false, message = msg)
        }

        val stepLogs = JSONArray()
        var lastResult = ActionResult(ok = true, message = "Completed.")

        for ((index, step) in plan.steps.withIndex()) {
            if (AutomationHistoryManager.isEmergencyStopped(context) || AccessibilityAutomationService.emergencyCancelFlag.get()) {
                val cancelMsg = "Automation cancelled mid-task by user STOP request at step ${index + 1}/${plan.steps.size}."
                AutomationHistoryManager.record(
                    context = context,
                    userCommand = command,
                    actionPerformed = step.description.ifBlank { step.tool },
                    applicationUsed = step.tool,
                    status = "CANCELLED",
                    errorDetails = cancelMsg
                )
                onStepUpdate?.invoke(null)
                return ActionResult(ok = false, message = cancelMsg, status = "cancelled")
            }

            if (step.requiresConfirmation) {
                val confirmMsg = "Confirmation required before executing: ${step.description.ifBlank { step.tool }}. Ask the user to confirm before proceeding."
                AutomationHistoryManager.record(
                    context = context,
                    userCommand = command,
                    actionPerformed = step.description.ifBlank { step.tool },
                    applicationUsed = step.tool,
                    status = "PENDING_CONFIRMATION",
                    errorDetails = confirmMsg
                )
                onStepUpdate?.invoke(null)
                return ActionResult(
                    ok = false,
                    message = confirmMsg,
                    status = "confirmation_required",
                    data = JSONObject()
                        .put("pendingTool", step.tool)
                        .put("pendingArgs", step.args)
                        .put("completedSteps", stepLogs)
                )
            }

            onStepUpdate?.invoke("Step ${index + 1}/${plan.steps.size}: ${step.description.ifBlank { step.tool }}")
            lastResult = executeSingleStep(context, step, mode)

            stepLogs.put(
                JSONObject()
                    .put("step", index + 1)
                    .put("tool", step.tool)
                    .put("ok", lastResult.ok)
                    .put("message", lastResult.message)
            )

            AutomationHistoryManager.record(
                context = context,
                userCommand = command,
                actionPerformed = step.description.ifBlank { step.tool },
                applicationUsed = lastResult.target ?: step.tool,
                status = if (lastResult.ok) "SUCCESS" else "FAILED",
                errorDetails = if (lastResult.ok) null else lastResult.message
            )

            if (!lastResult.ok) {
                onStepUpdate?.invoke(null)
                return ActionResult(
                    ok = false,
                    message = "Stopped at step ${index + 1} (${step.description.ifBlank { step.tool }}): ${lastResult.message}",
                    data = JSONObject().put("steps", stepLogs)
                )
            }

            if (index < plan.steps.lastIndex) {
                delay(450L)
            }
        }

        onStepUpdate?.invoke(null)
        return ActionResult(
            ok = true,
            message = lastResult.message,
            target = lastResult.target,
            data = JSONObject().put("steps", stepLogs)
        )
    }

    suspend fun executeSingleStep(
        context: Context,
        step: AutomationStep,
        mode: String
    ): ActionResult {
        val args = step.args
        return when (step.tool) {
            "openWhatsApp" -> WhatsAppAutomationManager.openWhatsApp(context, useBusiness(args))
            "openApp" -> AppLaunchManager.openApp(context, args.optString("appName", ""))
            "openYouTubeSearch" -> MusicControlManager.playYouTubeVideo(
                context,
                args.optString("query", ""),
                autoSelectFirst = false
            )
            "playYouTubeVideo" -> MusicControlManager.playYouTubeVideo(
                context,
                args.optString("query", ""),
                autoSelectFirst = args.optBoolean("autoSelectFirst", true)
            )
            "playMusic" -> MusicControlManager.playMusic(
                context,
                args.optString("query", ""),
                args.optString("appName", "auto")
            )
            "controlMediaPlayback" -> MusicControlManager.controlPlayback(
                context,
                args.optString("command", "pause")
            )
            "findContact" -> ContactManager.findContact(context, args.optString("contactName", ""))
            "makeCall" -> ContactManager.makeCall(
                context,
                args.optString("phoneNumber", ""),
                args.optBoolean("confirmed", false)
            )
            "callContact" -> ContactManager.callContact(
                context,
                args.optString("contactName", ""),
                args.optBoolean("confirmed", false)
            )
            "draftWhatsAppMessage" -> {
                val contactName = args.optString("contactName", "")
                val message = args.optString("message", "")
                val lookup = ContactManager.findContact(context, contactName)
                if (!lookup.ok || lookup.matches.isNullOrEmpty()) {
                    lookup
                } else {
                    ActionResult(
                        ok = true,
                        message = "Prepared WhatsApp draft for ${lookup.matches[0].name}: \"$message\".",
                        state = "message_prepared",
                        matches = lookup.matches
                    )
                }
            }
            "sendWhatsAppMessage" -> WhatsAppAutomationManager.sendConfirmedMessage(
                context = context,
                contactOrGroupName = args.optString("contactName", ""),
                message = args.optString("message", ""),
                confirmed = args.optBoolean("confirmed", false),
                useBusiness = useBusiness(args)
            )
            "searchWhatsAppChat" -> WhatsAppAutomationManager.searchWhatsAppChat(
                context,
                args.optString("query", ""),
                useBusiness(args)
            )
            "readVisibleWhatsAppChat" -> WhatsAppAutomationManager.readVisibleChat(
                context,
                args.optInt("maxMessages", 10)
            )
            "openWhatsAppGroupOrChat" -> WhatsAppAutomationManager.openGroupOrChat(
                context,
                args.optString("chatName", ""),
                useBusiness(args)
            )
            "controlDeviceSetting" -> DeviceSettingsManager.handleSetting(
                context,
                args.optString("setting", ""),
                args.optString("action", "get"),
                args.optInt("value", -1)
            )
            "inspectScreen" -> ScreenUnderstandingManager.inspectScreen(
                context,
                args.optString("question", ""),
                args.optBoolean("includeScreenshot", false),
                mode
            )
            "performScreenAction" -> ScreenUnderstandingManager.performScreenAction(
                context,
                args.optString("action", ""),
                args.optString("targetText", ""),
                args.optString("inputText", ""),
                mode
            )
            "setAlarmOrTimer" -> PhoneControlManager.setAlarmOrTimer(
                context,
                args.optString("kind", "alarm"),
                args.optInt("hour", -1),
                args.optInt("minute", -1),
                args.optInt("seconds", -1),
                args.optString("label", "COSMIC AI")
            )
            "manageFilesAndNotes" -> PhoneControlManager.manageFilesAndNotes(
                context,
                args.optString("operation", "list_notes"),
                args.optString("query", ""),
                args.optString("noteTitle", ""),
                args.optString("content", "")
            )
            "openPlayStoreApp" -> AppLaunchManager.openPlayStoreApp(
                context,
                args.optString("appNameOrQuery", "")
            )
            "getWeather" -> {
                val city = args.optString("city", "Mumbai").ifBlank { "Mumbai" }
                val res = com.cosmicai.livedata.WeatherDataManager.fetchWeather(context, city)
                ActionResult(ok = res.ok, message = res.summary, target = "Open-Meteo")
            }
            "getCalendarEvents" -> RemindersAndCalendarManager.getUpcomingCalendarEvents(
                context,
                args.optInt("hoursAhead", 24)
            )
            "weatherAndCalendarBrief" -> PilotModeManager.weatherAndCalendarBrief(
                context,
                args.optString("city", "Mumbai").ifBlank { "Mumbai" }
            )
            "createReminder" -> {
                val title = args.optString("title", args.optString("message", ""))
                val timeText = args.optString("timeText", args.optString("when", ""))
                val triggerAtMs = args.optLong("triggerAtMs", 0L).takeIf { it > 0L }
                    ?: RemindersAndCalendarManager.parseReminderTimeMs(timeText)
                if (triggerAtMs == null) {
                    ActionResult(
                        ok = false,
                        status = "clarification_needed",
                        message = "When should I remind you about '${title.ifBlank { "this" }}'? Please tell me the exact date or time."
                    )
                } else {
                    RemindersAndCalendarManager.scheduleReminder(context, title, triggerAtMs, mode)
                }
            }
            "listReminders" -> RemindersAndCalendarManager.listReminders(context)
            "cancelReminder" -> RemindersAndCalendarManager.cancelReminder(
                context,
                args.optString("idOrTitle", args.optString("title", ""))
            )
            "checkEmails" -> GmailAssistantManager.searchEmails(
                context,
                args.optString("query", "is:unread"),
                args.optInt("maxResults", 5)
            )
            "draftEmailReply" -> GmailAssistantManager.draftEmailReply(
                context,
                args.optString("to", args.optString("recipient", "")),
                args.optString("subject", ""),
                args.optString("body", ""),
                args.optBoolean("openComposer", true)
            )
            "searchWeb" -> PilotModeManager.searchWebAndOpen(
                context,
                args.optString("query", ""),
                args.optBoolean("openInBrowser", false)
            )
            "pilotFindFlights" -> PilotModeManager.findFlights(
                context,
                args.optString("from", args.optString("fromCity", "")),
                args.optString("to", args.optString("toCity", "")),
                args.optString("dateLabel", args.optString("date", ""))
            )
            "pilotDraftSocialPost" -> PilotModeManager.draftSocialPost(
                context,
                args.optString("platform", "x"),
                args.optString("content", args.optString("text", "")),
                args.optBoolean("openComposer", true)
            )
            "stopAssistantOperation" -> {
                VoiceCommandProcessor.stopSpeaking()
                VoiceCommandProcessor.stopListening()
                BackgroundAssistantQuotaManager.clearAllActivePhases(context)
                ActionResult(ok = true, message = "Cancelled current operation.")
            }
            "waitMs" -> {
                val ms = args.optLong("durationMs", 700L).coerceIn(100L, 4000L)
                delay(ms)
                ActionResult(ok = true, message = "Waited ${ms}ms.")
            }
            else -> ActionResult(ok = false, message = "Unsupported automation tool '${step.tool}'.")
        }
    }

    private fun useBusiness(args: JSONObject): Boolean = args.optBoolean("useBusiness", false)
}
