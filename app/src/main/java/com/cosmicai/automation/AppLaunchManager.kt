package com.cosmicai.automation

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject

/**
 * Resolves installed applications dynamically by friendly name, launches apps safely,
 * and opens Google Play Store app pages without ever silently installing APKs.
 */
object AppLaunchManager {

    private val friendlyAliases: Map<String, List<String>> = mapOf(
        "whatsapp" to listOf("com.whatsapp"),
        "whatsapp business" to listOf("com.whatsapp.w4b"),
        "wa business" to listOf("com.whatsapp.w4b"),
        "youtube" to listOf("com.google.android.youtube"),
        "yt" to listOf("com.google.android.youtube"),
        "youtube music" to listOf("com.google.android.apps.youtube.music"),
        "yt music" to listOf("com.google.android.apps.youtube.music"),
        "spotify" to listOf("com.spotify.music"),
        "jiosaavn" to listOf("com.jio.media.jiobeats"),
        "saavn" to listOf("com.jio.media.jiobeats"),
        "apple music" to listOf("com.apple.android.music"),
        "wynk" to listOf("com.bsbportal.music"),
        "wynk music" to listOf("com.bsbportal.music"),
        "instagram" to listOf("com.instagram.android"),
        "telegram" to listOf("org.telegram.messenger", "org.telegram.plus"),
        "chrome" to listOf("com.android.chrome"),
        "google" to listOf("com.google.android.googlequicksearchbox"),
        "maps" to listOf("com.google.android.apps.maps"),
        "google maps" to listOf("com.google.android.apps.maps"),
        "gmail" to listOf("com.google.android.gm"),
        "calendar" to listOf("com.google.android.calendar"),
        "gallery" to listOf("com.google.android.apps.photos", "com.sec.android.gallery3d", "com.miui.gallery"),
        "photos" to listOf("com.google.android.apps.photos"),
        "google photos" to listOf("com.google.android.apps.photos"),
        "clock" to listOf("com.google.android.deskclock", "com.sec.android.app.clockpackage"),
        "alarm" to listOf("com.google.android.deskclock", "com.sec.android.app.clockpackage"),
        "timer" to listOf("com.google.android.deskclock", "com.sec.android.app.clockpackage"),
        "play store" to listOf("com.android.vending"),
        "google play" to listOf("com.android.vending"),
        "files" to listOf("com.google.android.apps.nbu.files", "com.android.documentsui"),
        "file manager" to listOf("com.google.android.apps.nbu.files", "com.android.documentsui"),
        "phone" to listOf("com.google.android.dialer", "com.android.dialer", "com.samsung.android.dialer"),
        "dialer" to listOf("com.google.android.dialer", "com.android.dialer", "com.samsung.android.dialer"),
        "messages" to listOf("com.google.android.apps.messaging", "com.android.mms"),
        "calculator" to listOf("com.google.android.calculator", "com.android.calculator2"),
        "notes" to listOf("com.google.android.keep", "com.samsung.android.app.notes"),
        "x" to listOf("com.twitter.android"),
        "twitter" to listOf("com.twitter.android"),
        "makemytrip" to listOf("com.makemytrip"),
        "goibibo" to listOf("com.goibibo"),
        "cleartrip" to listOf("com.cleartrip.android"),
        "uber" to listOf("com.ubercab"),
        "swiggy" to listOf("in.swiggy.android"),
        "zomato" to listOf("com.application.zomato"),
        "amazon" to listOf("in.amazon.mShop.android.shopping"),
        "flipkart" to listOf("com.flipkart.android")
    )

    private fun isReverseDomainPackage(value: String): Boolean {
        return value.contains('.') &&
            value.matches(Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*){1,}$"))
    }

    fun queryLaunchableApps(context: Context): List<Pair<String, String>> {
        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val infos: List<ResolveInfo> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(
                mainIntent,
                PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(mainIntent, 0)
        }
        return infos.mapNotNull { info ->
            val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
            val label = info.loadLabel(pm)?.toString()?.trim()?.takeIf { it.isNotEmpty() } ?: pkg
            label to pkg
        }.distinctBy { it.second }.sortedBy { it.first.lowercase() }
    }

    fun openApp(context: Context, rawName: String?): ActionResult {
        val query = rawName?.trim() ?: ""
        if (query.isEmpty()) {
            return ActionResult(ok = false, message = "App name is required.")
        }
        val key = query.lowercase().replace(Regex("\\s+"), " ")

        if (isReverseDomainPackage(key)) {
            return ActionResult(
                ok = false,
                message = "Please specify a friendly app name rather than a raw package ID."
            )
        }

        when (key) {
            "settings", "android settings" -> return launchIntent(
                context,
                Intent(Settings.ACTION_SETTINGS),
                "Android Settings"
            )
            "camera" -> return launchIntent(
                context,
                Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA),
                "Camera"
            )
            "gallery", "photos" -> {
                val galleryIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_APP_GALLERY)
                }
                if (galleryIntent.resolveActivity(context.packageManager) != null) {
                    val res = launchIntent(context, galleryIntent, "Gallery")
                    if (res.ok) return res
                }
            }
            "file manager", "files" -> {
                val docsIntent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }
                if (docsIntent.resolveActivity(context.packageManager) != null) {
                    val res = launchIntent(context, docsIntent, "Files")
                    if (res.ok) return res
                }
            }
        }

        // 1. Check friendly aliases first
        val candidatePackages = friendlyAliases[key]
        if (candidatePackages != null) {
            for (pkg in candidatePackages) {
                if (AutomationHistoryManager.isPackageBlocked(context, pkg)) {
                    return ActionResult(
                        ok = false,
                        message = "COSMIC safety policy blocks automation inside sensitive app '$query'."
                    )
                }
                val launch = context.packageManager.getLaunchIntentForPackage(pkg)
                if (launch != null) {
                    return launchIntent(context, launch, query, pkg)
                }
            }
        }

        // 2. Search installed launcher apps dynamically by label
        val installed = queryLaunchableApps(context)
        val exactMatch = installed.firstOrNull { it.first.equals(key, ignoreCase = true) }
        val prefixMatch = installed.firstOrNull { it.first.lowercase().startsWith(key) }
        val containsMatch = installed.firstOrNull { it.first.lowercase().contains(key) }
        val chosen = exactMatch ?: prefixMatch ?: containsMatch

        if (chosen != null) {
            val (label, pkg) = chosen
            if (AutomationHistoryManager.isPackageBlocked(context, pkg)) {
                return ActionResult(
                    ok = false,
                    message = "Blocked app safeguard prevented launching/automating '$label'."
                )
            }
            val launch = context.packageManager.getLaunchIntentForPackage(pkg)
            if (launch != null) {
                return launchIntent(context, launch, label, pkg)
            }
        }

        return ActionResult(
            ok = false,
            message = "App '$query' is not installed on this device. You can ask COSMIC to open its Play Store page instead.",
            data = JSONObject().put("installedAppCount", installed.size)
        )
    }

    fun searchInstalledApps(context: Context, query: String?): ActionResult {
        val clean = query?.trim()?.lowercase() ?: ""
        val installed = queryLaunchableApps(context)
        val filtered = if (clean.isEmpty()) {
            installed.take(25)
        } else {
            installed.filter {
                it.first.lowercase().contains(clean) || it.second.lowercase().contains(clean)
            }.take(20)
        }
        val arr = JSONArray()
        filtered.forEach { (label, pkg) ->
            arr.put(JSONObject().put("name", label).put("packageName", pkg))
        }
        return ActionResult(
            ok = true,
            message = if (filtered.isEmpty()) {
                "No installed apps matched '$query'."
            } else {
                "Found ${filtered.size} installed app(s): ${filtered.joinToString(", ") { it.first }}."
            },
            data = JSONObject().put("apps", arr)
        )
    }

    fun openPlayStoreApp(context: Context, rawQuery: String?): ActionResult {
        val query = rawQuery?.trim() ?: ""
        if (query.isEmpty()) {
            return ActionResult(ok = false, message = "Specify an app name to view on Google Play Store.")
        }
        val key = query.lowercase()
        val knownPkg = friendlyAliases[key]?.firstOrNull()
        val marketUri = if (knownPkg != null) {
            Uri.parse("market://details?id=$knownPkg")
        } else {
            Uri.parse("market://search?q=${Uri.encode(query)}&c=apps")
        }
        val webUri = if (knownPkg != null) {
            Uri.parse("https://play.google.com/store/apps/details?id=$knownPkg")
        } else {
            Uri.parse("https://play.google.com/store/search?q=${Uri.encode(query)}&c=apps")
        }

        val storeIntent = Intent(Intent.ACTION_VIEW, marketUri).apply {
            setPackage("com.android.vending")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            context.startActivity(storeIntent)
            ActionResult(
                ok = true,
                message = "Opened Google Play Store for '$query'. Please review and tap Install/Update directly.",
                url = webUri.toString(),
                target = "play_store"
            )
        } catch (_: Exception) {
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, webUri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                })
                ActionResult(
                    ok = true,
                    message = "Opened Google Play Store page in browser for '$query'.",
                    url = webUri.toString(),
                    target = "browser_fallback"
                )
            } catch (e: Exception) {
                ActionResult(ok = false, message = "Unable to open Google Play Store: ${e.message}")
            }
        }
    }

    private fun launchIntent(
        context: Context,
        intent: Intent,
        appLabel: String,
        packageName: String = ""
    ): ActionResult {
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            ActionResult(
                ok = true,
                message = "Launched $appLabel.",
                target = packageName.ifBlank { appLabel },
                data = JSONObject().put("packageName", packageName).put("appName", appLabel)
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Failed to launch $appLabel: ${e.message}")
        }
    }
}
