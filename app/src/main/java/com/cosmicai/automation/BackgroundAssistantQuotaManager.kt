package com.cosmicai.automation

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject

enum class BackgroundActivePhase {
    LISTENING,
    PROCESSING,
    SPEAKING
}

/**
 * Persists COSMIC Background Assistant unlock & independent daily usage limits safely across app/phone restarts.
 *
 * Rules:
 * - Default state: OFF (enabled = false)
 * - Requires 4 strictly completed rewarded ads (never skipped/failed) to unlock for 24 hours.
 * - Independent 30-minute daily limits per 24-hour cycle: Normal Mode (30m) + Badmash Mode (30m) = 60m max.
 * - Counts ONLY active background interaction time (LISTENING, PROCESSING, SPEAKING); never idle or foreground time.
 * - Overlapping phases never double-count.
 * - Ad unlock timer (24h) is separate from daily usage cycle and never resets on user questions.
 */
object BackgroundAssistantQuotaManager {

    const val REQUIRED_ADS = 4
    const val UNLOCK_DURATION_MS = 24L * 60L * 60L * 1000L
    const val DAILY_CYCLE_MS = 24L * 60L * 60L * 1000L
    const val MODE_DAILY_LIMIT_MS = 30L * 60L * 1000L

    const val WAKE_WORD_NORMAL = "COSMIC"
    const val WAKE_WORD_BADMASH = "COSMIC BADMASH"

    const val LIMIT_MSG_NORMAL =
        "Normal Mode background daily limit reached. Try again after the next reset."
    const val LIMIT_MSG_BADMASH =
        "Badmash Mode background daily limit reached. Try again after the next reset."

    private const val PREFS_NAME = "cosmic_bg_assistant_quota_v1"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_ADS_COMPLETED = "ads_completed_count"
    private const val KEY_UNLOCK_EXPIRES_AT = "unlock_expires_at_ms"
    private const val KEY_CYCLE_START = "cycle_start_ms"
    private const val KEY_NORMAL_USED_MS = "normal_used_ms"
    private const val KEY_BADMASH_USED_MS = "badmash_used_ms"
    private const val KEY_LAST_WALL_MS = "last_wall_ms"

    private val lock = Any()

    @Volatile
    private var initialized = false

    private var enabled = false
    private var adsCompletedCount = 0
    private var unlockExpiresAtMs = 0L
    private var cycleStartMs = 0L
    private var normalUsedMs = 0L
    private var badmashUsedMs = 0L
    private var lastWallMs = 0L

    private var isAppInForeground = true
    private var activeMode: String? = null
    private val activePhases = mutableSetOf<BackgroundActivePhase>()
    private var activeSessionStartedAtMs = 0L

    private val _snapshotFlow = MutableStateFlow(JSONObject())
    val snapshotFlow: StateFlow<JSONObject> = _snapshotFlow.asStateFlow()

    private var onStateChangedListener: ((JSONObject) -> Unit)? = null

    fun setOnStateChangedListener(listener: ((JSONObject) -> Unit)?) {
        onStateChangedListener = listener
    }

    fun ensureLoaded(context: Context) {
        if (initialized) return
        synchronized(lock) {
            if (initialized) return
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val now = System.currentTimeMillis()
            enabled = prefs.getBoolean(KEY_ENABLED, false)
            adsCompletedCount = prefs.getInt(KEY_ADS_COMPLETED, 0).coerceIn(0, REQUIRED_ADS)
            unlockExpiresAtMs = prefs.getLong(KEY_UNLOCK_EXPIRES_AT, 0L)
            cycleStartMs = prefs.getLong(KEY_CYCLE_START, now)
            normalUsedMs = prefs.getLong(KEY_NORMAL_USED_MS, 0L).coerceIn(0L, MODE_DAILY_LIMIT_MS)
            badmashUsedMs = prefs.getLong(KEY_BADMASH_USED_MS, 0L).coerceIn(0L, MODE_DAILY_LIMIT_MS)
            lastWallMs = prefs.getLong(KEY_LAST_WALL_MS, now)
            initialized = true
            reconcileLocked(now)
            persistAndEmitLocked(context)
        }
    }

    private fun safeNowLocked(nowMs: Long = System.currentTimeMillis()): Long {
        val safe = maxOf(nowMs, lastWallMs)
        lastWallMs = safe
        return safe
    }

    private fun reconcileLocked(nowMs: Long): Long {
        val safeNow = safeNowLocked(nowMs)
        // Independent 24h daily usage cycle reset (does not modify unlockExpiresAtMs)
        if (cycleStartMs <= 0L || safeNow - cycleStartMs >= DAILY_CYCLE_MS) {
            cycleStartMs = safeNow
            normalUsedMs = 0L
            badmashUsedMs = 0L
        }
        // 24h advertisement unlock expiry
        if (unlockExpiresAtMs > 0L && safeNow >= unlockExpiresAtMs) {
            enabled = false
            adsCompletedCount = 0
            unlockExpiresAtMs = 0L
            activePhases.clear()
            activeMode = null
            activeSessionStartedAtMs = 0L
        }
        return safeNow
    }

    private fun flushLocked(nowMs: Long): Pair<String?, String?> {
        val safeNow = reconcileLocked(nowMs)
        val mode = activeMode
        if (!enabled ||
            unlockExpiresAtMs <= safeNow ||
            isAppInForeground ||
            activePhases.isEmpty() ||
            mode == null ||
            activeSessionStartedAtMs <= 0L
        ) {
            if (isAppInForeground || activePhases.isEmpty() || !enabled || unlockExpiresAtMs <= safeNow) {
                activeSessionStartedAtMs = 0L
            }
            return null to null
        }

        val elapsed = (safeNow - activeSessionStartedAtMs).coerceAtLeast(0L)
        if (elapsed == 0L) return null to null

        return if (mode == "badmash") {
            badmashUsedMs = (badmashUsedMs + elapsed).coerceAtMost(MODE_DAILY_LIMIT_MS)
            if (badmashUsedMs >= MODE_DAILY_LIMIT_MS) {
                activePhases.clear()
                activeMode = null
                activeSessionStartedAtMs = 0L
                "badmash" to LIMIT_MSG_BADMASH
            } else {
                activeSessionStartedAtMs = safeNow
                null to null
            }
        } else {
            normalUsedMs = (normalUsedMs + elapsed).coerceAtMost(MODE_DAILY_LIMIT_MS)
            if (normalUsedMs >= MODE_DAILY_LIMIT_MS) {
                activePhases.clear()
                activeMode = null
                activeSessionStartedAtMs = 0L
                "normal" to LIMIT_MSG_NORMAL
            } else {
                activeSessionStartedAtMs = safeNow
                null to null
            }
        }
    }

    fun limitMessageForMode(mode: String): String =
        if (mode.equals("badmash", ignoreCase = true)) LIMIT_MSG_BADMASH else LIMIT_MSG_NORMAL

    fun isUnlocked(context: Context): Boolean {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            val unlocked = unlockExpiresAtMs > safeNow
            persistAndEmitLocked(context)
            return unlocked
        }
    }

    fun isEnabledAndUnlocked(context: Context): Boolean {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            val ok = enabled && unlockExpiresAtMs > safeNow
            persistAndEmitLocked(context)
            return ok
        }
    }

    fun isModeLimitReached(context: Context, mode: String): Boolean {
        ensureLoaded(context)
        synchronized(lock) {
            flushLocked(System.currentTimeMillis())
            persistAndEmitLocked(context)
            return if (mode.equals("badmash", ignoreCase = true)) {
                badmashUsedMs >= MODE_DAILY_LIMIT_MS
            } else {
                normalUsedMs >= MODE_DAILY_LIMIT_MS
            }
        }
    }

    /**
     * MUST be called ONLY when Unity Ads confirms UnityAdsShowCompletionState.COMPLETED.
     * Skipped / failed / unloaded ads must NEVER call this method.
     */
    fun recordCompletedUnlockAd(context: Context): ActionResult {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            if (unlockExpiresAtMs > safeNow) {
                persistAndEmitLocked(context)
                return ActionResult(
                    ok = true,
                    message = "Background Assistant is already unlocked for 24 hours.",
                    data = buildJsonLocked(safeNow)
                )
            }
            adsCompletedCount = (adsCompletedCount + 1).coerceAtMost(REQUIRED_ADS)
            val unlockedNow = adsCompletedCount >= REQUIRED_ADS
            if (unlockedNow) {
                unlockExpiresAtMs = safeNow + UNLOCK_DURATION_MS
                enabled = true
            }
            persistAndEmitLocked(context)
            val remaining = (REQUIRED_ADS - adsCompletedCount).coerceAtLeast(0)
            val msg = if (unlockedNow) {
                "4/4 rewarded ads completed! Background Assistant unlocked for 24 hours."
            } else {
                "Ad $adsCompletedCount/$REQUIRED_ADS completed. Watch $remaining more ad${if (remaining == 1) "" else "s"} to unlock Background Assistant."
            }
            return ActionResult(
                ok = true,
                message = msg,
                status = if (unlockedNow) "unlocked" else "progress",
                data = buildJsonLocked(safeNow)
            )
        }
    }

    fun setEnabled(context: Context, wantEnabled: Boolean): ActionResult {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            flushLocked(safeNow)
            if (!wantEnabled) {
                enabled = false
                activePhases.clear()
                activeMode = null
                activeSessionStartedAtMs = 0L
                persistAndEmitLocked(context)
                return ActionResult(
                    ok = true,
                    message = "Background Assistant turned OFF.",
                    data = buildJsonLocked(safeNow)
                )
            }
            if (unlockExpiresAtMs <= safeNow) {
                enabled = false
                persistAndEmitLocked(context)
                val remaining = (REQUIRED_ADS - adsCompletedCount).coerceAtLeast(0)
                return ActionResult(
                    ok = false,
                    message = "Watch $remaining more rewarded ad${if (remaining == 1) "" else "s"} to unlock Background Assistant for 24 hours.",
                    status = "ads_required",
                    data = buildJsonLocked(safeNow)
                )
            }
            enabled = true
            persistAndEmitLocked(context)
            return ActionResult(
                ok = true,
                message = "Background Assistant turned ON.",
                status = "enabled",
                data = buildJsonLocked(safeNow)
            )
        }
    }

    fun setAppForeground(context: Context, inForeground: Boolean) {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            flushLocked(safeNow)
            isAppInForeground = inForeground
            if (inForeground) {
                activeSessionStartedAtMs = 0L
            } else if (enabled && unlockExpiresAtMs > safeNow && activePhases.isNotEmpty() && activeMode != null) {
                val exhausted = if (activeMode == "badmash") {
                    badmashUsedMs >= MODE_DAILY_LIMIT_MS
                } else {
                    normalUsedMs >= MODE_DAILY_LIMIT_MS
                }
                activeSessionStartedAtMs = if (exhausted) 0L else safeNow
            }
            persistAndEmitLocked(context)
        }
    }

    /**
     * Marks the start of an active background phase (LISTENING, PROCESSING, or SPEAKING).
     * Returns ActionResult(ok = false, status = "limit_reached") if that mode exhausted its 30m limit.
     */
    fun enterActivePhase(
        context: Context,
        mode: String,
        phase: BackgroundActivePhase
    ): ActionResult {
        ensureLoaded(context)
        val normMode = if (mode.equals("badmash", ignoreCase = true)) "badmash" else "normal"
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            flushLocked(safeNow)
            if (!enabled || unlockExpiresAtMs <= safeNow) {
                persistAndEmitLocked(context)
                return ActionResult(
                    ok = false,
                    message = "Background Assistant is locked or turned OFF.",
                    status = "locked"
                )
            }
            val exhausted = if (normMode == "badmash") {
                badmashUsedMs >= MODE_DAILY_LIMIT_MS
            } else {
                normalUsedMs >= MODE_DAILY_LIMIT_MS
            }
            if (exhausted) {
                persistAndEmitLocked(context)
                return ActionResult(
                    ok = false,
                    message = limitMessageForMode(normMode),
                    status = "limit_reached",
                    data = buildJsonLocked(safeNow)
                )
            }
            if (activeMode != normMode) {
                activePhases.clear()
                activeMode = normMode
                activeSessionStartedAtMs = if (!isAppInForeground) safeNow else 0L
            } else if (!isAppInForeground && activeSessionStartedAtMs <= 0L) {
                activeSessionStartedAtMs = safeNow
            }
            activePhases.add(phase)
            persistAndEmitLocked(context)
            return ActionResult(ok = true, message = "Active phase $phase ($normMode)", data = buildJsonLocked(safeNow))
        }
    }

    /**
     * Exits an active phase and commits elapsed time. Returns limitMessage if mode hit 30m.
     */
    fun exitActivePhase(context: Context, phase: BackgroundActivePhase): String? {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            val (_, limitMsg) = flushLocked(safeNow)
            activePhases.remove(phase)
            if (activePhases.isEmpty()) {
                activeMode = null
                activeSessionStartedAtMs = 0L
            }
            persistAndEmitLocked(context)
            return limitMsg
        }
    }

    fun clearAllActivePhases(context: Context): String? {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            val (_, limitMsg) = flushLocked(safeNow)
            activePhases.clear()
            activeMode = null
            activeSessionStartedAtMs = 0L
            persistAndEmitLocked(context)
            return limitMsg
        }
    }

    fun tickAndCheckLimit(context: Context): Pair<String?, String?> {
        ensureLoaded(context)
        synchronized(lock) {
            val result = flushLocked(System.currentTimeMillis())
            persistAndEmitLocked(context)
            return result
        }
    }

    fun getSnapshotJson(context: Context): JSONObject {
        ensureLoaded(context)
        synchronized(lock) {
            val safeNow = reconcileLocked(System.currentTimeMillis())
            flushLocked(safeNow)
            val json = buildJsonLocked(safeNow)
            _snapshotFlow.value = json
            return json
        }
    }

    private fun buildJsonLocked(safeNow: Long): JSONObject {
        val isUnlocked = unlockExpiresAtMs > safeNow
        val adsRemaining = if (isUnlocked) 0 else (REQUIRED_ADS - adsCompletedCount).coerceAtLeast(0)
        val unlockRemainingMs = if (isUnlocked) (unlockExpiresAtMs - safeNow).coerceAtLeast(0L) else 0L
        val normalRemainingMs = (MODE_DAILY_LIMIT_MS - normalUsedMs).coerceAtLeast(0L)
        val badmashRemainingMs = (MODE_DAILY_LIMIT_MS - badmashUsedMs).coerceAtLeast(0L)
        val nextResetAtMs = cycleStartMs + DAILY_CYCLE_MS
        val nextResetInMs = (nextResetAtMs - safeNow).coerceAtLeast(0L)
        val isTimerRunning = enabled && isUnlocked && !isAppInForeground &&
            activePhases.isNotEmpty() && activeSessionStartedAtMs > 0L

        val status = when {
            !isUnlocked -> "LOCKED_NEEDS_ADS"
            !enabled -> "UNLOCKED_PAUSED"
            isTimerRunning -> "UNLOCKED_ACTIVE"
            else -> "UNLOCKED_IDLE_WAITING"
        }

        return JSONObject().apply {
            put("enabled", enabled)
            put("isUnlocked", isUnlocked)
            put("status", status)
            put("adsCompletedCount", if (isUnlocked) REQUIRED_ADS else adsCompletedCount)
            put("adsRemaining", adsRemaining)
            put("requiredAds", REQUIRED_ADS)
            put("unlockExpiresAtMs", unlockExpiresAtMs)
            put("unlockRemainingMs", unlockRemainingMs)
            put("normalUsedMs", normalUsedMs)
            put("normalRemainingMs", normalRemainingMs)
            put("normalLimitReached", normalRemainingMs <= 0L)
            put("badmashUsedMs", badmashUsedMs)
            put("badmashRemainingMs", badmashRemainingMs)
            put("badmashLimitReached", badmashRemainingMs <= 0L)
            put("cycleStartMs", cycleStartMs)
            put("nextResetAtMs", nextResetAtMs)
            put("nextResetInMs", nextResetInMs)
            put("isAppInForeground", isAppInForeground)
            put("isTimerRunning", isTimerRunning)
            put("activeMode", activeMode ?: JSONObject.NULL)
            put("normalWakeWord", WAKE_WORD_NORMAL)
            put("badmashWakeWord", WAKE_WORD_BADMASH)
            put("limitMessageNormal", LIMIT_MSG_NORMAL)
            put("limitMessageBadmash", LIMIT_MSG_BADMASH)
        }
    }

    private fun persistAndEmitLocked(context: Context) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putInt(KEY_ADS_COMPLETED, adsCompletedCount)
            .putLong(KEY_UNLOCK_EXPIRES_AT, unlockExpiresAtMs)
            .putLong(KEY_CYCLE_START, cycleStartMs)
            .putLong(KEY_NORMAL_USED_MS, normalUsedMs)
            .putLong(KEY_BADMASH_USED_MS, badmashUsedMs)
            .putLong(KEY_LAST_WALL_MS, lastWallMs)
            .apply()
        val json = buildJsonLocked(lastWallMs)
        _snapshotFlow.value = json
        onStateChangedListener?.invoke(json)
    }
}
