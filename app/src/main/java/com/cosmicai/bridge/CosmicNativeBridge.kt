package com.cosmicai.bridge

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import com.cosmicai.ads.UnityAdsManager
import com.cosmicai.app.BuildConfig
import com.cosmicai.app.MainActivity
import com.cosmicai.automation.ActionResult
import com.cosmicai.automation.AppLaunchManager
import com.cosmicai.automation.AutomationHistoryManager
import com.cosmicai.automation.BackgroundAssistantQuotaManager
import com.cosmicai.automation.BackgroundAssistantService
import com.cosmicai.automation.ContactManager
import com.cosmicai.automation.DeviceSettingsManager
import com.cosmicai.automation.GmailAssistantManager
import com.cosmicai.automation.MusicControlManager
import com.cosmicai.automation.PhoneControlManager
import com.cosmicai.automation.PilotModeManager
import com.cosmicai.automation.RemindersAndCalendarManager
import com.cosmicai.automation.ScreenUnderstandingManager
import com.cosmicai.automation.WhatsAppAutomationManager
import com.cosmicai.billing.PlayBillingManager
import com.cosmicai.livedata.LiveResponseManager
import com.cosmicai.livedata.LiveSearchManager
import com.cosmicai.livedata.NotificationAlertManager
import com.cosmicai.livedata.RealTimeAPIManager
import com.cosmicai.livedata.SourceVerificationManager
import com.cosmicai.livedata.SportsDataManager
import com.cosmicai.livedata.WeatherDataManager
import com.cosmicai.livedata.WebDataManager
import com.cosmicai.livedata.YouTubeSearchManager
import com.cosmicai.security.CosmicSecurityGuard
import com.cosmicai.ui.AutomationControlActivity
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/**
 * COSMIC AI — Complete Native Android Phone Control & Safety Bridge
 */
class CosmicNativeBridge(private val context: Context) {

    private fun recordAndSerialize(
        userCommand: String,
        actionPerformed: String,
        appUsed: String,
        res: ActionResult
    ): String {
        val status = when {
            res.status == "confirmation_required" -> "PENDING_CONFIRMATION"
            res.ok -> "SUCCESS"
            else -> "FAILED"
        }
        AutomationHistoryManager.record(
            context = context,
            userCommand = userCommand,
            actionPerformed = actionPerformed,
            applicationUsed = res.target ?: appUsed,
            status = status,
            errorDetails = if (res.ok) null else res.message
        )
        return res.toJsonString()
    }

    @JavascriptInterface
    fun openWhatsApp(): String {
        val res = WhatsAppAutomationManager.openWhatsApp(context, preferBusiness = false)
        return recordAndSerialize("Open WhatsApp", "Launch WhatsApp", "WhatsApp", res)
    }

    @JavascriptInterface
    fun openApp(appName: String?): String {
        val name = appName?.trim().orEmpty()
        val res = AppLaunchManager.openApp(context, name)
        return recordAndSerialize("Open $name", "Launch application", name.ifBlank { "App Launcher" }, res)
    }

    @JavascriptInterface
    fun openYouTubeSearch(rawQuery: String?): String {
        val query = rawQuery?.trim().orEmpty()
        val res = runBlocking {
            MusicControlManager.playYouTubeVideo(context, query, autoSelectFirst = false)
        }
        return recordAndSerialize("Search YouTube: $query", "Open YouTube search", "YouTube", res)
    }

    @JavascriptInterface
    fun playYouTubeVideo(rawQuery: String?, autoSelectFirst: Boolean): String {
        val query = rawQuery?.trim().orEmpty()
        val res = runBlocking {
            MusicControlManager.playYouTubeVideo(context, query, autoSelectFirst)
        }
        return recordAndSerialize("Play YouTube: $query", "Search & play on YouTube", "YouTube", res)
    }

    @JavascriptInterface
    fun openUrl(rawUrl: String?): String {
        val trimmed = rawUrl?.trim() ?: ""
        val uri = try {
            Uri.parse(trimmed)
        } catch (_: Exception) {
            return ActionResult(ok = false, message = "Malformed URL.").toJsonString()
        }
        if (uri.scheme?.lowercase() != "https") {
            return ActionResult(ok = false, message = "Only HTTPS URLs are allowed.").toJsonString()
        }
        return try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ActionResult(ok = true, message = "Opened $trimmed.").toJsonString()
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Could not open URL: ${e.message}").toJsonString()
        }
    }

    @JavascriptInterface
    fun makeCall(rawPhone: String?, confirmed: Boolean): String {
        val res = ContactManager.makeCall(context, rawPhone, confirmed)
        return recordAndSerialize("Call ${rawPhone ?: ""}", "Initiate phone call", "Phone Dialer", res)
    }

    @JavascriptInterface
    fun callContact(contactName: String?, confirmed: Boolean): String {
        val name = contactName?.trim().orEmpty()
        val res = ContactManager.callContact(context, name, confirmed)
        return recordAndSerialize("Call $name", "Lookup & call contact", "Contacts / Phone", res)
    }

    @JavascriptInterface
    fun findContact(contactName: String?): String {
        return ContactManager.findContact(context, contactName).toJsonString()
    }

    @JavascriptInterface
    fun openWhatsAppChat(rawPhone: String?, rawMessage: String?, useBusiness: Boolean): String {
        val res = WhatsAppAutomationManager.openWhatsAppChatWithPhone(context, rawPhone, rawMessage, useBusiness)
        return recordAndSerialize(
            "WhatsApp message",
            "Open prepared WhatsApp chat",
            if (useBusiness) "WhatsApp Business" else "WhatsApp",
            res
        )
    }

    @JavascriptInterface
    fun searchWhatsAppChat(query: String?, useBusiness: Boolean): String {
        val q = query?.trim().orEmpty()
        val res = runBlocking { WhatsAppAutomationManager.searchWhatsAppChat(context, q, useBusiness) }
        return recordAndSerialize("Search WhatsApp: $q", "Search WhatsApp chat", "WhatsApp", res)
    }

    @JavascriptInterface
    fun readVisibleWhatsAppChat(maxMessages: Int): String {
        val res = WhatsAppAutomationManager.readVisibleChat(context, maxMessages)
        return recordAndSerialize("Read WhatsApp chat", "Read visible conversation", "WhatsApp", res)
    }

    @JavascriptInterface
    fun openWhatsAppGroupOrChat(chatName: String?, useBusiness: Boolean): String {
        val name = chatName?.trim().orEmpty()
        val res = runBlocking { WhatsAppAutomationManager.openGroupOrChat(context, name, useBusiness) }
        return recordAndSerialize("Open WhatsApp chat: $name", "Open WhatsApp group/chat", "WhatsApp", res)
    }

    @JavascriptInterface
    fun playMusic(query: String?, appName: String?): String {
        val q = query?.trim().orEmpty()
        val app = appName?.trim().orEmpty().ifBlank { "auto" }
        val res = runBlocking { MusicControlManager.playMusic(context, q, app) }
        return recordAndSerialize("Play music: $q ($app)", "Music search & playback", app, res)
    }

    @JavascriptInterface
    fun controlMediaPlayback(command: String?): String {
        val cmd = command?.trim().orEmpty()
        val res = MusicControlManager.controlPlayback(context, cmd)
        return recordAndSerialize("Media $cmd", "Media session control", "AudioManager", res)
    }

    @JavascriptInterface
    fun controlDeviceSetting(setting: String?, action: String?, value: Int): String {
        val s = setting?.trim().orEmpty()
        val a = action?.trim().orEmpty().ifBlank { "get" }
        val res = DeviceSettingsManager.handleSetting(context, s, a, value)
        return recordAndSerialize("Setting $s ($a)", "Device control: $s $a", "Android System", res)
    }

    @JavascriptInterface
    fun inspectScreen(question: String?, includeScreenshot: Boolean): String {
        val q = question?.trim().orEmpty()
        val res = runBlocking { ScreenUnderstandingManager.inspectScreen(context, q, includeScreenshot) }
        return recordAndSerialize("Inspect screen: $q", "AI screen inspection", "Accessibility", res)
    }

    @JavascriptInterface
    fun performScreenAction(action: String?, targetText: String?, inputText: String?): String {
        val a = action?.trim().orEmpty()
        val t = targetText?.trim().orEmpty()
        val i = inputText ?: ""
        val res = runBlocking { ScreenUnderstandingManager.performScreenAction(context, a, t, i) }
        return recordAndSerialize("Screen $a $t", "UI interaction: $a", "Accessibility", res)
    }

    @JavascriptInterface
    fun setAlarmOrTimer(kind: String?, hour: Int, minute: Int, seconds: Int, label: String?): String {
        val res = PhoneControlManager.setAlarmOrTimer(
            context,
            kind ?: "alarm",
            hour,
            minute,
            seconds,
            label ?: "COSMIC AI"
        )
        return recordAndSerialize("Set ${kind ?: "alarm"}", "Alarm/Timer setup", "Clock", res)
    }

    @JavascriptInterface
    fun manageFilesAndNotes(operation: String?, query: String?, noteTitle: String?, content: String?): String {
        val op = operation?.trim().orEmpty()
        val res = PhoneControlManager.manageFilesAndNotes(
            context,
            op,
            query.orEmpty(),
            noteTitle.orEmpty(),
            content.orEmpty()
        )
        return recordAndSerialize("Files/Notes: $op", "Manage files & notes", "Storage / Notes", res)
    }

    @JavascriptInterface
    fun openPlayStoreApp(appNameOrQuery: String?): String {
        val q = appNameOrQuery?.trim().orEmpty()
        val res = AppLaunchManager.openPlayStoreApp(context, q)
        return recordAndSerialize("Open Play Store: $q", "Open Play Store listing", "Google Play Store", res)
    }

    @JavascriptInterface
    fun runMultiStepAutomation(command: String?, mode: String?): String {
        val cmd = command?.trim().orEmpty()
        val m = if (mode == "badmash") "badmash" else "normal"
        val res = runBlocking { PhoneControlManager.runMultiStepAutomation(context, cmd, m) }
        return res.toJsonString()
    }

    @JavascriptInterface
    fun stopAllAutomation(): String {
        return PhoneControlManager.stopAllAutomation(context).toJsonString()
    }

    @JavascriptInterface
    fun openAutomationControlCenter(): String {
        return try {
            val intent = Intent(context, AutomationControlActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ActionResult(ok = true, message = "Opened COSMIC Native Control Center.").toJsonString()
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to open Control Center: ${e.message}").toJsonString()
        }
    }

    @JavascriptInterface
    fun startBackgroundAssistant(mode: String?, showOverlay: Boolean): String {
        return try {
            val res = BackgroundAssistantService.start(
                context,
                mode = if (mode == "badmash") "badmash" else "normal",
                showOverlay = showOverlay
            )
            res.toJsonString()
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Could not start background assistant: ${e.message}").toJsonString()
        }
    }

    @JavascriptInterface
    fun stopBackgroundAssistant(): String {
        BackgroundAssistantService.stopAll(context)
        return ActionResult(
            ok = true,
            message = "Stopped COSMIC Background Assistant.",
            data = BackgroundAssistantQuotaManager.getSnapshotJson(context)
        ).toJsonString()
    }

    @JavascriptInterface
    fun getBackgroundAssistantState(): String {
        return BackgroundAssistantQuotaManager.getSnapshotJson(context).toString()
    }

    @JavascriptInterface
    fun setBackgroundAssistantEnabled(enabled: Boolean): String {
        return if (enabled) {
            BackgroundAssistantService.start(context, mode = "normal", showOverlay = true).toJsonString()
        } else {
            BackgroundAssistantService.stopAll(context)
            ActionResult(
                ok = true,
                message = "Background Assistant turned OFF.",
                data = BackgroundAssistantQuotaManager.getSnapshotJson(context)
            ).toJsonString()
        }
    }

    @JavascriptInterface
    fun setBackgroundAssistantMode(mode: String?): String {
        val norm = if (mode?.equals("badmash", ignoreCase = true) == true) "badmash" else "normal"
        BackgroundAssistantService.updateMode(context, norm)
        return ActionResult(
            ok = true,
            message = "Background wake phrase set to ${if (norm == "badmash") "\"COSMIC BADMASH\"" else "\"COSMIC\""}.",
            data = BackgroundAssistantQuotaManager.getSnapshotJson(context)
        ).toJsonString()
    }

    @JavascriptInterface
    fun requestBgAssistantUnlockAd(): String {
        if (BuildConfig.IS_ADMIN_APP) {
            return ActionResult(ok = false, message = "Ads disabled in Admin edition.").toJsonString()
        }
        if (CosmicSecurityGuard.isCompromised(context)) {
            return ActionResult(ok = false, message = "Security integrity check failed.").toJsonString()
        }
        UnityAdsManager.requestOrShowRewarded("bg_assistant_unlock")
        return JSONObject()
            .put("ok", true)
            .put("trigger", "bg_assistant_unlock")
            .put("message", "Rewarded ad requested for Background Assistant unlock.")
            .toString()
    }

    @JavascriptInterface
    fun setGmailAccessToken(token: String?): String {
        GmailAssistantManager.storeAuthorizedToken(context, token)
        return ActionResult(
            ok = true,
            message = if (token.isNullOrBlank()) "Gmail token cleared." else "Gmail authorization updated."
        ).toJsonString()
    }

    @JavascriptInterface
    fun createReminder(title: String?, timeText: String?, mode: String?): String {
        val cleanTitle = title?.trim().orEmpty()
        val parsedMs = RemindersAndCalendarManager.parseReminderTimeMs(timeText?.trim().orEmpty())
            ?: return ActionResult(
                ok = false,
                status = "clarification_needed",
                message = "Please specify a clear future date and time for '$cleanTitle'."
            ).toJsonString()
        val res = RemindersAndCalendarManager.scheduleReminder(
            context,
            cleanTitle,
            parsedMs,
            if (mode == "badmash") "badmash" else "normal"
        )
        return recordAndSerialize("Reminder: $cleanTitle", "Schedule reminder", "AlarmManager", res)
    }

    @JavascriptInterface
    fun listReminders(): String {
        return RemindersAndCalendarManager.listReminders(context).toJsonString()
    }

    @JavascriptInterface
    fun getUpcomingCalendarEvents(hoursAhead: Int): String {
        val res = RemindersAndCalendarManager.getUpcomingCalendarEvents(context, hoursAhead)
        return recordAndSerialize("Calendar events", "Read calendar", "CalendarContract", res)
    }

    @JavascriptInterface
    fun checkEmails(query: String?): String {
        val res = runBlocking { GmailAssistantManager.searchEmails(context, query.orEmpty(), 5) }
        return recordAndSerialize("Check emails: ${query.orEmpty()}", "Search Gmail", "Gmail", res)
    }

    @JavascriptInterface
    fun draftEmailReply(to: String?, subject: String?, body: String?): String {
        val res = GmailAssistantManager.draftEmailReply(
            context,
            to.orEmpty(),
            subject.orEmpty(),
            body.orEmpty(),
            openComposer = true
        )
        return recordAndSerialize("Draft email reply", "Prepare email draft", "Gmail Draft", res)
    }

    @JavascriptInterface
    fun pilotFindFlights(from: String?, to: String?, dateLabel: String?): String {
        val res = runBlocking {
            PilotModeManager.findFlights(context, from.orEmpty(), to.orEmpty(), dateLabel.orEmpty())
        }
        return recordAndSerialize("Pilot flights: $from -> $to", "Open Google Flights", "Google Flights", res)
    }

    @JavascriptInterface
    fun pilotDraftSocialPost(platform: String?, content: String?): String {
        val res = PilotModeManager.draftSocialPost(
            context,
            platform ?: "x",
            content.orEmpty(),
            openComposer = true
        )
        return recordAndSerialize("Pilot draft post", "Prepare social post draft", platform ?: "X", res)
    }

    @JavascriptInterface
    fun getAutomationStatus(): String {
        return PhoneControlManager.refreshStatusSnapshot(context).toJson().toString()
    }

    @JavascriptInterface
    fun getAutomationHistory(): String {
        return AutomationHistoryManager.getHistoryJsonString(context)
    }

    @JavascriptInterface
    fun clearAutomationHistory(): String {
        return AutomationHistoryManager.clearHistory(context).toJsonString()
    }

    @JavascriptInterface
    fun setBlockedApps(packagesJson: String?): String {
        val list = try {
            val arr = JSONArray(packagesJson ?: "[]")
            buildList {
                for (i in 0 until arr.length()) {
                    arr.optString(i, "").trim().takeIf { it.isNotEmpty() }?.let { add(it) }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
        val merged = AutomationHistoryManager.setBlockedApps(context, list)
        return ActionResult(
            ok = true,
            message = "Updated blocked sensitive apps (${merged.size} total protected).",
            data = JSONObject().put("blockedApps", JSONArray(merged))
        ).toJsonString()
    }

    @JavascriptInterface
    fun getSecurityStatus(): String {
        return CosmicSecurityGuard.getLastOrVerify(context).toJson()
    }

    @JavascriptInterface
    fun getUnityAdsState(): String {
        return UnityAdsManager.getSnapshotJson().toString()
    }

    @JavascriptInterface
    fun triggerRewardedAd(trigger: String?): String {
        if (BuildConfig.IS_ADMIN_APP) {
            return ActionResult(ok = false, message = "Ads disabled in Admin edition.").toJsonString()
        }
        if (CosmicSecurityGuard.isCompromised(context)) {
            return ActionResult(ok = false, message = "Security integrity check failed.").toJsonString()
        }
        val cleanTrigger = when (trigger?.trim()) {
            "app_load", "power_on", "interval_4m", "interval_3m", "extra_time", "bg_assistant_unlock" -> trigger.trim()
            else -> "interval_4m"
        }
        UnityAdsManager.requestOrShowRewarded(cleanTrigger)
        return JSONObject()
            .put("ok", true)
            .put("message", "Rewarded ad trigger '$cleanTrigger' dispatched.")
            .put("trigger", cleanTrigger)
            .toString()
    }

    @JavascriptInterface
    fun reloadRewardedAd(): String {
        if (BuildConfig.IS_ADMIN_APP) {
            return ActionResult(ok = false, message = "Ads disabled in Admin edition.").toJsonString()
        }
        UnityAdsManager.loadRewarded()
        return ActionResult(ok = true, message = "Rewarded ad reload requested.").toJsonString()
    }

    @JavascriptInterface
    fun launchSubscriptionPurchase(productId: String?): String {
        if (CosmicSecurityGuard.isCompromised(context)) {
            return ActionResult(ok = false, message = "Security integrity check failed. Billing is unavailable.").toJsonString()
        }
        val id = productId?.trim() ?: ""
        return PlayBillingManager.launchSubscriptionPurchase(id).toString()
    }

    @JavascriptInterface
    fun queryActiveSubscriptions(): String {
        if (CosmicSecurityGuard.isCompromised(context)) {
            return ActionResult(ok = false, message = "Security integrity check failed.").toJsonString()
        }
        return PlayBillingManager.requestActiveSubscriptionsCheck().toString()
    }

    @JavascriptInterface
    fun copyToClipboard(rawText: String?): String {
        val text = rawText ?: ""
        return try {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                ?: return ActionResult(ok = false, message = "Clipboard service unavailable.").toJsonString()
            clipboard.setPrimaryClip(ClipData.newPlainText("COSMIC AI", text))
            ActionResult(ok = true, message = "Copied to clipboard.").toJsonString()
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Failed to copy text: ${e.message}").toJsonString()
        }
    }

    @JavascriptInterface
    fun signInWithGoogleNative(webClientId: String?): String {
        val activity = context as? MainActivity
            ?: return JSONObject()
                .put("ok", false)
                .put("message", "Native activity context unavailable.")
                .put("fallbackToWebPopup", true)
                .toString()
        activity.startNativeGoogleSignIn(webClientId)
        return JSONObject()
            .put("ok", true)
            .put("message", "Native Google account picker launched.")
            .put("dispatched", true)
            .toString()
    }

    @JavascriptInterface
    fun notifyAuthComplete(): String {
        (context as? MainActivity)?.dismissAuthPopup()
        return ActionResult(ok = true, message = "Auth popup closed cleanly.").toJsonString()
    }

    @JavascriptInterface
    fun searchLiveWeb(query: String?, category: String?): String {
        val q = query?.trim().orEmpty()
        val cat = category?.trim()
        val res = runBlocking {
            val (liveResult, verification) = LiveSearchManager.search(context, q, cat)
            LiveResponseManager.toActionResult(liveResult, verification)
        }
        return recordAndSerialize("Live Search: $q", "Search real-time web sources", "Live Knowledge Engine", res)
    }

    @JavascriptInterface
    fun getLiveWeather(city: String?): String {
        val c = city?.trim().orEmpty().ifBlank { "Mumbai" }
        val res = runBlocking {
            val liveResult = WeatherDataManager.fetchWeather(context, c)
            val verification = SourceVerificationManager.verify(liveResult)
            LiveResponseManager.toActionResult(liveResult, verification)
        }
        return recordAndSerialize("Weather: $c", "Fetch live weather forecast", "Open-Meteo", res)
    }

    @JavascriptInterface
    fun getLiveSports(query: String?): String {
        val q = query?.trim().orEmpty().ifBlank { "IPL live cricket score today" }
        val res = runBlocking {
            val liveResult = SportsDataManager.fetchLiveSports(context, q)
            val verification = SourceVerificationManager.verify(liveResult)
            LiveResponseManager.toActionResult(liveResult, verification)
        }
        return recordAndSerialize("Sports: $q", "Fetch live sports update", "Live Sports Engine", res)
    }

    @JavascriptInterface
    fun searchYouTubeLive(query: String?, mode: String?): String {
        val q = query?.trim().orEmpty()
        val m = mode?.trim().orEmpty().ifBlank { "search" }
        val res = runBlocking {
            val liveResult = YouTubeSearchManager.searchVideos(context, q, m)
            val verification = SourceVerificationManager.verify(liveResult)
            LiveResponseManager.toActionResult(liveResult, verification)
        }
        return recordAndSerialize("YouTube Live: $q", "Search live YouTube videos", "YouTube Intelligence", res)
    }

    @JavascriptInterface
    fun getRealtimeApiData(type: String?, query: String?): String {
        val t = type?.trim().orEmpty().ifBlank { "auto" }
        val q = query?.trim().orEmpty()
        val res = runBlocking {
            val liveResult = RealTimeAPIManager.queryRealtime(context, t, q)
            val verification = SourceVerificationManager.verify(liveResult)
            LiveResponseManager.toActionResult(liveResult, verification)
        }
        return recordAndSerialize("Realtime ($t): $q", "Query real-time API", "RealTimeAPIManager", res)
    }

    @JavascriptInterface
    fun scheduleLiveAlert(
        category: String?,
        title: String?,
        query: String?,
        city: String?,
        intervalMinutes: Int
    ): String {
        val res = NotificationAlertManager.scheduleAlert(
            context = context,
            category = category ?: "news",
            title = title ?: "",
            query = query ?: "",
            city = city,
            intervalMinutes = intervalMinutes
        )
        return recordAndSerialize("Schedule alert: ${title ?: query}", "Create WorkManager alert", "WorkManager", res)
    }

    @JavascriptInterface
    fun getLiveAlerts(): String {
        return NotificationAlertManager.getAlertsJsonString(context)
    }

    @JavascriptInterface
    fun toggleLiveAlert(alertId: String?, enabled: Boolean): String {
        return NotificationAlertManager.toggleAlert(context, alertId.orEmpty(), enabled).toJsonString()
    }

    @JavascriptInterface
    fun deleteLiveAlert(alertId: String?): String {
        return NotificationAlertManager.deleteAlert(context, alertId.orEmpty()).toJsonString()
    }

    @JavascriptInterface
    fun runLiveAlertNow(alertId: String?): String {
        val res = runBlocking {
            NotificationAlertManager.runAlertNow(context, alertId.orEmpty())
        }
        return res.toJsonString()
    }

    @JavascriptInterface
    fun setBackendUrl(url: String?): String {
        val (ok, msg) = WebDataManager.setBackendBaseUrl(context, url)
        return ActionResult(ok = ok, message = msg).toJsonString()
    }
}
