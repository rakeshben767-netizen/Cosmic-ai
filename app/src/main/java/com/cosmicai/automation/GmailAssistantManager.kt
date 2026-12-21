package com.cosmicai.automation

import android.content.Context
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Gmail integration manager for COSMIC AI.
 * - Searches/reads Gmail messages when an authorized Google OAuth access token is supplied.
 * - Drafts email replies and displays them clearly for review.
 * - NEVER sends an email automatically without explicit user confirmation.
 */
object GmailAssistantManager {

    private const val PREFS_NAME = "cosmic_gmail_auth_v1"
    private const val KEY_ACCESS_TOKEN = "gmail_oauth_token"

    fun storeAuthorizedToken(context: Context, accessToken: String?) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (accessToken.isNullOrBlank()) {
            prefs.edit().remove(KEY_ACCESS_TOKEN).apply()
        } else {
            prefs.edit().putString(KEY_ACCESS_TOKEN, accessToken.trim()).apply()
        }
    }

    private fun getStoredToken(context: Context): String? {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_ACCESS_TOKEN, null)?.takeIf { it.isNotBlank() }
    }

    suspend fun searchEmails(
        context: Context,
        query: String,
        maxResults: Int = 5
    ): ActionResult = withContext(Dispatchers.IO) {
        val cleanQuery = query.trim().ifBlank { "is:unread" }
        val token = getStoredToken(context)

        if (token.isNullOrBlank()) {
            // Safe fallback: open Gmail app so user stays in control without bypassing OAuth
            val gmailRes = AppLaunchManager.openApp(context, "Gmail")
            return@withContext ActionResult(
                ok = false,
                status = "auth_required",
                message = "Authorize your Google account (Gmail access) to let COSMIC read emails aloud. ${if (gmailRes.ok) "Opened Gmail app so you can check '$cleanQuery' manually." else ""}".trim(),
                target = "Gmail"
            )
        }

        return@withContext try {
            val encoded = URLEncoder.encode(cleanQuery, "UTF-8")
            val listUrl = URL("https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults.coerceIn(1, 10)}&q=$encoded")
            val listJson = httpGetJson(listUrl, token)
            val msgs = listJson.optJSONArray("messages") ?: JSONArray()
            if (msgs.length() == 0) {
                return@withContext ActionResult(
                    ok = true,
                    message = "No matching emails found for '$cleanQuery'.",
                    target = "Gmail"
                )
            }

            val items = JSONArray()
            val speechLines = mutableListOf<String>()
            for (i in 0 until msgs.length()) {
                val id = msgs.optJSONObject(i)?.optString("id").orEmpty()
                if (id.isEmpty()) continue
                val detailUrl = URL("https://gmail.googleapis.com/gmail/v1/users/me/messages/$id?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date")
                val detail = httpGetJson(detailUrl, token)
                val headers = detail.optJSONObject("payload")?.optJSONArray("headers") ?: JSONArray()
                var from = ""
                var subject = "(No subject)"
                var date = ""
                for (h in 0 until headers.length()) {
                    val hdr = headers.optJSONObject(h) ?: continue
                    when (hdr.optString("name").lowercase()) {
                        "from" -> from = hdr.optString("value")
                        "subject" -> subject = hdr.optString("value").ifBlank { "(No subject)" }
                        "date" -> date = hdr.optString("value")
                    }
                }
                val snippet = detail.optString("snippet", "").take(220)
                items.put(
                    JSONObject()
                        .put("id", id)
                        .put("from", from)
                        .put("subject", subject)
                        .put("date", date)
                        .put("snippet", snippet)
                )
                speechLines.add("From ${from.substringBefore("<").trim()}: $subject. ${snippet.take(100)}")
            }

            ActionResult(
                ok = true,
                message = "Found ${items.length()} email(s): ${speechLines.take(3).joinToString(" | ")}",
                target = "Gmail",
                data = JSONObject().put("emails", items)
            )
        } catch (e: Exception) {
            ActionResult(
                ok = false,
                status = "gmail_error",
                message = "Could not fetch emails right now (${e.message}). Please re-authorize Gmail access if your session expired.",
                target = "Gmail"
            )
        }
    }

    /**
     * Always creates a draft and returns status = "confirmation_required".
     * NEVER sends the email without explicit user confirmation.
     */
    fun draftEmailReply(
        context: Context,
        recipient: String,
        subject: String,
        body: String,
        openComposer: Boolean = true
    ): ActionResult {
        val cleanTo = recipient.trim()
        val cleanSubject = subject.trim().ifBlank { "Reply from COSMIC AI" }
        val cleanBody = body.trim()
        if (cleanBody.isEmpty()) {
            return ActionResult(ok = false, message = "Email draft body cannot be empty.")
        }

        if (openComposer) {
            try {
                val uri = Uri.parse(
                    "mailto:${Uri.encode(cleanTo)}?subject=${Uri.encode(cleanSubject)}&body=${Uri.encode(cleanBody)}"
                )
                val compose = Intent(Intent.ACTION_SENDTO, uri).apply {
                    setPackage("com.google.android.gm")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (compose.resolveActivity(context.packageManager) != null) {
                    context.startActivity(compose)
                } else {
                    context.startActivity(Intent(Intent.ACTION_SENDTO, uri).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                }
            } catch (_: Exception) {
                // Keep draft returned safely even if composer cannot be launched
            }
        }

        val draftData = JSONObject()
            .put("to", cleanTo)
            .put("subject", cleanSubject)
            .put("body", cleanBody)
            .put("requiresConfirmation", true)

        return ActionResult(
            ok = true,
            status = "confirmation_required",
            message = "Prepared email draft${if (cleanTo.isNotBlank()) " to $cleanTo" else ""} — Subject: '$cleanSubject'. Draft: \"$cleanBody\". Please review and confirm manually before sending.",
            target = "Gmail Draft",
            data = draftData
        )
    }

    private fun httpGetJson(url: URL, bearerToken: String): JSONObject {
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 9000
            readTimeout = 12000
            setRequestProperty("Authorization", "Bearer $bearerToken")
            setRequestProperty("Accept", "application/json")
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = BufferedReader(InputStreamReader(stream)).use { it.readText() }
        conn.disconnect()
        if (code !in 200..299) {
            throw RuntimeException("HTTP $code")
        }
        return JSONObject(text)
    }
}
