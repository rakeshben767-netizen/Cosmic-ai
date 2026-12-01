package com.cosmicai.security

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Debug
import com.cosmicai.app.BuildConfig
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

data class SecurityReport(
    val secure: Boolean,
    val reasonCode: String? = null,
    val userMessage: String? = null,
    val blockedPackage: String? = null
) {
    fun toJson(): String {
        return JSONObject().apply {
            put("secure", secure)
            put("reasonCode", reasonCode ?: JSONObject.NULL)
            put("userMessage", userMessage ?: JSONObject.NULL)
            put("blockedPackage", blockedPackage ?: JSONObject.NULL)
        }.toString()
    }
}

/**
 * COSMIC AI — Runtime Anti-Tamper, APK Signature Verification & Hacker-Tool Shield.
 * Blocks Lucky Patcher, GameGuardian, Xposed/LSPosed/Frida hooking, debuggers,
 * repackaged APK signatures (MT Manager edits), and tampered asset containers.
 */
object CosmicSecurityGuard {

    private val BLOCKED_HACKING_PACKAGES = listOf(
        // Lucky Patcher & in-app purchase / license emulators
        "com.chelpus.lackypatch",
        "com.dimonvideo.luckypatcher",
        "com.forpda.lp",
        "com.chelpus.luckypatcher",
        "ru.aaaaacax.installer",
        "com.android.vending.billing.InAppBillingService.LOCK",
        "com.android.vending.billing.InAppBillingService.LACK",
        "com.android.vending.billing.InAppBillingService.COIN",
        "com.android.vending.billing.InAppBillingService.CRAC",
        // GameGuardian & runtime memory editors
        "catch_.me_.if_.you_.can_",
        "com.gg.gg",
        "org.sbtools.gamehack",
        "com.cih.game_cih",
        "com.cheatengine.ce",
        "org.cheatengine.cegui",
        // Xposed / LSPosed / Virtual hooking
        "de.robv.android.xposed.installer",
        "org.lsposed.manager",
        "org.meowcat.edxposed.manager",
        "io.va.exposed",
        "com.saurik.substrate"
    )

    private val SUSPICIOUS_PACKAGE_MARKERS = listOf(
        "luckypatcher",
        "lackypatch",
        "gameguardian",
        "catch_.me_.if_",
        "inappbillingservice.l",
        "inappbillingservice.c",
        "lsposed",
        "edxposed"
    )

    private val SUSPICIOUS_MEMORY_MAPS = listOf(
        "frida",
        "gum-js-loop",
        "xposed",
        "edxposed",
        "lsposed",
        "libsubstrate",
        "libgg"
    )

    @Volatile
    private var cachedReport: SecurityReport? = null

    fun isCompromised(context: Context): Boolean {
        return !verify(context).secure
    }

    fun verify(context: Context): SecurityReport {
        val appCtx = context.applicationContext

        // 1. Live debugger / ptrace check (always re-evaluated dynamically)
        if (!BuildConfig.DEBUG && (appCtx.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            return SecurityReport(
                secure = false,
                reasonCode = "DEBUGGABLE_APK_TAMPER",
                userMessage = "App integrity verification failed (tampered build flags)."
            ).also { cachedReport = it }
        }

        if (Debug.isDebuggerConnected() || Debug.waitingForDebugger() || isTracerAttached()) {
            return SecurityReport(
                secure = false,
                reasonCode = "DEBUGGER_OR_TRACER_ATTACHED",
                userMessage = "Security shield blocked an active debugger or memory tracer."
            ).also { cachedReport = it }
        }

        // 2. Runtime native injection check (/proc/self/maps)
        findSuspiciousMappedLibrary()?.let { marker ->
            return SecurityReport(
                secure = false,
                reasonCode = "RUNTIME_HOOK_DETECTED",
                userMessage = "Runtime memory hooking/patching framework detected ($marker)."
            ).also { cachedReport = it }
        }

        // 3. APK signature verification (blocks MT Manager / Lucky Patcher APK repackaging)
        if (!verifyApkSignature(appCtx)) {
            return SecurityReport(
                secure = false,
                reasonCode = "TAMPERED_SIGNATURE",
                userMessage = "Modified or re-signed APK detected. Install official COSMIC AI build."
            ).also { cachedReport = it }
        }

        // 4. Encrypted asset vault HMAC-SHA256 verification
        if (!CosmicAssetVault.verifyIntegrity(appCtx)) {
            return SecurityReport(
                secure = false,
                reasonCode = "VAULT_TAMPERED",
                userMessage = "App bundle integrity check failed. Reinstall official COSMIC AI."
            ).also { cachedReport = it }
        }

        // 5. Known hacking / patching apps installed on device
        findInstalledHackingTool(appCtx)?.let { pkg ->
            return SecurityReport(
                secure = false,
                reasonCode = "BLOCKED_TAMPER_TOOL",
                userMessage = "Unsupported patching/memory-hacking app detected on this device. Remove it to run COSMIC AI safely.",
                blockedPackage = pkg
            ).also { cachedReport = it }
        }

        return SecurityReport(secure = true).also { cachedReport = it }
    }

    fun getLastOrVerify(context: Context): SecurityReport {
        return cachedReport?.takeIf { !it.secure } ?: verify(context)
    }

    private fun verifyApkSignature(context: Context): Boolean {
        val expected = BuildConfig.EXPECTED_CERT_SHA256.trim().uppercase()
        if (expected.isEmpty()) {
            // If build did not embed a keystore SHA-256, fall back gracefully
            return true
        }

        // Official Play Store release builds re-signed by Play App Signing
        if (!BuildConfig.DEBUG && getInstallerPackage(context) == "com.android.vending") {
            return true
        }

        val activeCertHashes = getApkSignerSha256List(context)
        if (activeCertHashes.isEmpty()) {
            return false
        }
        return activeCertHashes.any { it.equals(expected, ignoreCase = true) }
    }

    private fun getInstallerPackage(context: Context): String? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getInstallerPackageName(context.packageName)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun getApkSignerSha256List(context: Context): List<String> {
        return try {
            val pm = context.packageManager
            val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val info = pm.getPackageInfo(
                    context.packageName,
                    PackageManager.GET_SIGNING_CERTIFICATES
                )
                val signingInfo = info.signingInfo
                if (signingInfo == null) {
                    emptyArray()
                } else if (signingInfo.hasMultipleSigners()) {
                    signingInfo.apkContentsSigners
                } else {
                    signingInfo.signingCertificateHistory
                }
            } else {
                @Suppress("DEPRECATION")
                val info = pm.getPackageInfo(
                    context.packageName,
                    PackageManager.GET_SIGNATURES
                )
                @Suppress("DEPRECATION")
                info.signatures ?: emptyArray()
            }

            val digest = MessageDigest.getInstance("SHA-256")
            signatures.map { sig ->
                digest.reset()
                digest.digest(sig.toByteArray()).joinToString("") { "%02X".format(it) }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun findInstalledHackingTool(context: Context): String? {
        val pm = context.packageManager
        for (pkg in BLOCKED_HACKING_PACKAGES) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0))
                } else {
                    @Suppress("DEPRECATION")
                    pm.getPackageInfo(pkg, 0)
                }
                return pkg
            } catch (_: PackageManager.NameNotFoundException) {
                // Not installed
            } catch (_: Exception) {
                // Ignore query restrictions
            }
        }

        // Secondary sweep across visible installed packages for renamed/cloned tamper tools
        return try {
            val installed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getInstalledApplications(PackageManager.ApplicationInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getInstalledApplications(0)
            }
            installed.firstOrNull { app ->
                val lower = app.packageName.lowercase()
                SUSPICIOUS_PACKAGE_MARKERS.any { marker -> lower.contains(marker) }
            }?.packageName
        } catch (_: Exception) {
            null
        }
    }

    private fun isTracerAttached(): Boolean {
        return try {
            val statusFile = File("/proc/self/status")
            if (!statusFile.canRead()) return false
            statusFile.useLines { lines ->
                lines.firstOrNull { it.startsWith("TracerPid:") }
                    ?.substringAfter(':')
                    ?.trim()
                    ?.toIntOrNull()
                    ?.let { it > 0 } ?: false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun findSuspiciousMappedLibrary(): String? {
        return try {
            val mapsFile = File("/proc/self/maps")
            if (!mapsFile.canRead()) return null
            mapsFile.useLines { lines ->
                for (line in lines) {
                    val lower = line.lowercase()
                    val hit = SUSPICIOUS_MEMORY_MAPS.firstOrNull { lower.contains(it) }
                    if (hit != null) return@useLines hit
                }
                null
            }
        } catch (_: Exception) {
            null
        }
    }
}
