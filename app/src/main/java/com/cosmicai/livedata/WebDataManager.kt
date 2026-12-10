package com.cosmicai.livedata

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

/**
 * COSMIC AI — Secure HTTPS Backend Client & Network Connectivity Guard.
 * Zero API keys are ever stored in Android code; all live searches route
 * through verified COSMIC backend endpoints over HTTPS.
 */
object WebDataManager {

    private const val PREFS_NAME = "cosmic_live_data_prefs"
    private const val KEY_BACKEND_URL = "backend_base_url"
    private const val DEFAULT_BACKEND_URL = "https://cosmic-ai-production.up.railway.app"
    private const val CONNECT_TIMEOUT_MS = 9_000
    private const val READ_TIMEOUT_MS = 12_000

    fun getBackendBaseUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val saved = prefs.getString(KEY_BACKEND_URL, null)?.trim()
        if (!saved.isNullOrBlank() && isValidHttpsBackendUrl(saved)) {
            return saved.trimEnd('/')
        }
        return DEFAULT_BACKEND_URL
    }

    fun setBackendBaseUrl(context: Context, rawUrl: String?): Pair<Boolean, String> {
        val trimmed = rawUrl?.trim()?.trimEnd('/').orEmpty()
        if (trimmed.isBlank()) {
            return false to "Backend URL cannot be empty."
        }
        if (!isValidHttpsBackendUrl(trimmed)) {
            return false to "Only HTTPS backend URLs are permitted on Android."
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_BACKEND_URL, trimmed)
            .apply()
        return true to "Updated live backend endpoint to $trimmed."
    }

    fun isValidHttpsBackendUrl(rawUrl: String): Boolean {
        return try {
            val uri = Uri.parse(rawUrl)
            uri.scheme?.equals("https", ignoreCase = true) == true &&
                !uri.host.isNullOrBlank()
        } catch (_: Exception) {
            false
        }
    }

    fun isNetworkAvailable(context: Context): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Exception) {
            false
        }
    }

    suspend fun postJson(
        context: Context,
        path: String,
        body: JSONObject
    ): Result<JSONObject> = withContext(Dispatchers.IO) {
        if (!isNetworkAvailable(context)) {
            return@withContext Result.failure(IllegalStateException("Device appears offline. Check internet connection."))
        }

        val cleanPath = if (path.startsWith("/")) path else "/$path"
        val fullUrl = "${getBackendBaseUrl(context)}$cleanPath"
        if (!isValidHttpsBackendUrl(fullUrl)) {
            return@withContext Result.failure(IllegalArgumentException("Refused non-HTTPS live request."))
        }

        var conn: HttpURLConnection? = null
        try {
            val url = URL(fullUrl)
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                doInput = true
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "CosmicAI-Android/1.0")
            }

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(body.toString())
                writer.flush()
            }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val rawText = stream?.let { s ->
                BufferedReader(InputStreamReader(s, Charsets.UTF_8)).use { it.readText() }
            }.orEmpty()

            val parsed = try {
                JSONObject(rawText)
            } catch (_: Exception) {
                JSONObject().put("ok", false).put("error", "Invalid server JSON response (HTTP $code)")
            }

            if (code !in 200..299 && !parsed.has("ok")) {
                parsed.put("ok", false)
                if (!parsed.has("error")) {
                    parsed.put("error", "Live API returned HTTP $code")
                }
            }
            Result.success(parsed)
        } catch (e: Exception) {
            Result.failure(e)
        } finally {
            conn?.disconnect()
        }
    }

    fun parseSourceItems(json: JSONObject): List<LiveSourceItem> {
        val arr = json.optJSONArray("items") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                add(LiveSourceItem.fromJson(obj))
            }
        }
    }

    fun nowIsoTimestamp(): String {
        val sdf = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US)
        sdf.timeZone = java.util.TimeZone.getTimeZone("UTC")
        return sdf.format(java.util.Date())
    }

    fun formatLocalTimeLabel(): String {
        val sdf = java.text.SimpleDateFormat("dd MMM, hh:mm a", java.util.Locale.getDefault())
        return "Updated ${sdf.format(java.util.Date())}"
    }
}
