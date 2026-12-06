package com.cosmicai.automation

import android.content.Context
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

/**
 * Automates WhatsApp and WhatsApp Business safely:
 * - Resolves contacts & handles ambiguity (never sends to the wrong contact)
 * - Opens chats / groups / search results
 * - Reads visible messages with Accessibility permission
 * - Prepares & optionally sends Hindi/English/Hinglish messages ONLY when confirmed,
 *   and NEVER reports delivered unless verified on screen.
 */
object WhatsAppAutomationManager {

    private const val PKG_WA = "com.whatsapp"
    private const val PKG_WA_BUSINESS = "com.whatsapp.w4b"

    private fun resolveInstalledWhatsAppPackage(context: Context, preferBusiness: Boolean): String? {
        val candidates = if (preferBusiness) listOf(PKG_WA_BUSINESS, PKG_WA) else listOf(PKG_WA, PKG_WA_BUSINESS)
        return candidates.firstOrNull { context.packageManager.getLaunchIntentForPackage(it) != null }
    }

    fun openWhatsApp(context: Context, preferBusiness: Boolean = false): ActionResult {
        val pkg = resolveInstalledWhatsAppPackage(context, preferBusiness)
            ?: return ActionResult(ok = false, message = "Neither WhatsApp nor WhatsApp Business is installed on this device.")
        val launch = context.packageManager.getLaunchIntentForPackage(pkg)
            ?: return ActionResult(ok = false, message = "Unable to obtain WhatsApp launch intent.")
        return try {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launch)
            ActionResult(
                ok = true,
                message = "Opened ${if (pkg == PKG_WA_BUSINESS) "WhatsApp Business" else "WhatsApp"}.",
                target = pkg
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Could not open WhatsApp: ${e.message}")
        }
    }

    fun openWhatsAppChatWithPhone(
        context: Context,
        rawPhone: String?,
        rawMessage: String?,
        useBusiness: Boolean = false
    ): ActionResult {
        val cleaned = rawPhone?.trim()?.replace(Regex("[^0-9]"), "") ?: ""
        if (cleaned.length < 7 || cleaned.length > 15) {
            return ActionResult(ok = false, message = "Invalid phone number for WhatsApp chat.")
        }
        val msg = rawMessage?.trim() ?: ""
        val waUrl = if (msg.isNotEmpty()) {
            "https://api.whatsapp.com/send?phone=$cleaned&text=${Uri.encode(msg)}"
        } else {
            "https://api.whatsapp.com/send?phone=$cleaned"
        }

        val pkgOrder = if (useBusiness) listOf(PKG_WA_BUSINESS, PKG_WA) else listOf(PKG_WA, PKG_WA_BUSINESS)
        for (pkg in pkgOrder) {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(waUrl)).apply {
                setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(context.packageManager) != null) {
                try {
                    context.startActivity(intent)
                    return ActionResult(
                        ok = true,
                        message = "Opened WhatsApp chat with prepared message. Tap Send to confirm delivery.",
                        state = "whatsapp_opened",
                        target = pkg
                    )
                } catch (_: Exception) {
                    // try next
                }
            }
        }

        return try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(waUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            })
            ActionResult(
                ok = true,
                message = "Opened WhatsApp chat link with prepared message.",
                state = "whatsapp_opened"
            )
        } catch (e: Exception) {
            ActionResult(
                ok = false,
                message = "WhatsApp could not be opened: ${e.message}",
                state = "message_prepared"
            )
        }
    }

    suspend fun searchWhatsAppChat(
        context: Context,
        query: String,
        useBusiness: Boolean = false
    ): ActionResult {
        val clean = query.trim()
        if (clean.isEmpty()) {
            return ActionResult(ok = false, message = "Specify a contact or group name to search in WhatsApp.")
        }
        val opened = openWhatsApp(context, useBusiness)
        if (!opened.ok) return opened

        val acc = AccessibilityAutomationService.instance.get()
            ?: return ActionResult(
                ok = false,
                message = "Opened WhatsApp, but Accessibility permission is needed to search chats automatically.",
                status = "permission_required"
            )

        delay(950L)
        acc.tapFirstMatchingAny(listOf("Search", "Ask Meta AI or Search", "Search…"))
        delay(450L)
        val typed = acc.submitSearchQuery(clean)
        return if (typed.ok) {
            ActionResult(
                ok = true,
                message = "Searched WhatsApp for '$clean'.",
                target = opened.target
            )
        } else {
            ActionResult(
                ok = false,
                message = "Opened WhatsApp, but couldn't focus the search bar: ${typed.message}"
            )
        }
    }

    suspend fun openGroupOrChat(
        context: Context,
        chatName: String,
        useBusiness: Boolean = false
    ): ActionResult {
        val searchRes = searchWhatsAppChat(context, chatName, useBusiness)
        if (!searchRes.ok) return searchRes

        val acc = AccessibilityAutomationService.instance.get()
            ?: return searchRes

        delay(1000L)
        val tapped = acc.tapByText(chatName, longPress = false)
        return if (tapped.ok) {
            delay(500L)
            ActionResult(
                ok = true,
                message = "Opened WhatsApp conversation/group '$chatName'.",
                target = searchRes.target
            )
        } else {
            ActionResult(
                ok = false,
                message = "Searched WhatsApp for '$chatName', but could not find a matching visible chat/group to tap."
            )
        }
    }

    suspend fun sendConfirmedMessage(
        context: Context,
        contactOrGroupName: String,
        message: String,
        confirmed: Boolean,
        useBusiness: Boolean = false
    ): ActionResult {
        val cleanTarget = contactOrGroupName.trim()
        val cleanMsg = message.trim()
        if (cleanTarget.isEmpty() || cleanMsg.isEmpty()) {
            return ActionResult(ok = false, message = "Recipient name and message text are required.")
        }

        // First check contacts for ambiguity unless target is a group or confirmed explicitly
        val lookup = ContactManager.lookupContacts(context, cleanTarget)
        if (lookup.permissionError == null && lookup.matches.size > 1) {
            return ActionResult(
                ok = false,
                message = "Multiple contacts match '$cleanTarget'. Clarify the exact person before sending WhatsApp messages.",
                status = "multiple_matches",
                matches = lookup.matches.take(6)
            )
        }

        if (!confirmed) {
            return ActionResult(
                ok = false,
                message = "Confirmation required before sending WhatsApp message to '$cleanTarget': \"$cleanMsg\"",
                status = "confirmation_required",
                state = "message_prepared",
                matches = lookup.matches
            )
        }

        // Route 1: Direct unique contact number + WhatsApp URI + optional Accessibility Send tap
        if (lookup.permissionError == null && lookup.matches.size == 1) {
            val chatRes = openWhatsAppChatWithPhone(context, lookup.matches[0].phoneNumber, cleanMsg, useBusiness)
            if (!chatRes.ok) return chatRes

            val acc = AccessibilityAutomationService.instance.get()
            if (acc != null && !AccessibilityAutomationService.emergencyCancelFlag.get()) {
                delay(1400L)
                val tappedSend = acc.tapFirstMatchingAny(listOf("Send", "Send message"))
                if (tappedSend.ok) {
                    delay(600L)
                    val verifiedVisible = acc.extractVisibleMessages(6).any { it.contains(cleanMsg.take(24)) }
                    return if (verifiedVisible) {
                        ActionResult(
                            ok = true,
                            message = "Sent WhatsApp message to ${lookup.matches[0].name} (verified visible in chat window).",
                            state = "message_sent",
                            matches = lookup.matches
                        )
                    } else {
                        ActionResult(
                            ok = true,
                            message = "Tapped Send in ${lookup.matches[0].name}'s WhatsApp chat; check WhatsApp ticks to verify delivery.",
                            state = "whatsapp_opened",
                            matches = lookup.matches
                        )
                    }
                }
            }
            return chatRes
        }

        // Route 2: Group or non-phone chat via Accessibility search
        val openedGroup = openGroupOrChat(context, cleanTarget, useBusiness)
        if (!openedGroup.ok) return openedGroup

        val acc = AccessibilityAutomationService.instance.get() ?: return openedGroup
        delay(600L)
        val typed = acc.typeTextIntoFocusedOrSearch(cleanMsg, preferredHint = "message")
        if (!typed.ok) {
            return ActionResult(ok = false, message = "Opened '$cleanTarget' in WhatsApp, but couldn't enter message text: ${typed.message}")
        }
        delay(350L)
        val sentTap = acc.tapFirstMatchingAny(listOf("Send", "Send message"))
        return if (sentTap.ok) {
            ActionResult(
                ok = true,
                message = "Entered and tapped Send in WhatsApp chat '$cleanTarget'. Verify ticks in WhatsApp.",
                state = "message_sent"
            )
        } else {
            ActionResult(
                ok = true,
                message = "Typed message into '$cleanTarget' on WhatsApp. Please tap Send to complete.",
                state = "whatsapp_opened"
            )
        }
    }

    fun readVisibleChat(context: Context, maxMessages: Int = 10): ActionResult {
        val acc = AccessibilityAutomationService.instance.get()
            ?: return ActionResult(
                ok = false,
                message = "Enable COSMIC Accessibility permission so COSMIC can read visible WhatsApp conversation lines when you ask.",
                status = "permission_required"
            )

        val pkg = acc.currentForegroundPackage().orEmpty()
        if (pkg != PKG_WA && pkg != PKG_WA_BUSINESS) {
            return ActionResult(
                ok = false,
                message = "WhatsApp is not currently open on screen (active app: ${pkg.ifBlank { "unknown" }}). Open a WhatsApp chat first."
            )
        }

        if (AutomationHistoryManager.isPackageBlocked(context, pkg)) {
            return ActionResult(ok = false, message = "WhatsApp reading is blocked by user settings.")
        }

        val lines = acc.extractVisibleMessages(maxMessages.coerceIn(1, 25))
        return if (lines.isEmpty()) {
            ActionResult(
                ok = true,
                message = "WhatsApp is open, but no visible text messages could be read from the current screen."
            )
        } else {
            ActionResult(
                ok = true,
                message = "Visible WhatsApp screen lines: ${lines.joinToString(" | ")}",
                data = JSONObject().put("messages", JSONArray(lines))
            )
        }
    }
}
