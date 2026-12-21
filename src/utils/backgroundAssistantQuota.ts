import type { CosmicMode } from '../types/cosmic.ts';

export const BG_ASSISTANT_REQUIRED_ADS = 4;
export const BG_ASSISTANT_UNLOCK_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const BG_ASSISTANT_DAILY_CYCLE_MS = 24 * 60 * 60 * 1000; // 24 hours
export const BG_ASSISTANT_MODE_LIMIT_MS = 30 * 60 * 1000; // 30 minutes per mode

export const BG_WAKE_WORD_NORMAL = 'COSMIC';
export const BG_WAKE_WORD_BADMASH = 'COSMIC BADMASH';

export const BG_LIMIT_MESSAGE_NORMAL =
  'Normal Mode background daily limit reached. Try again after the next reset.';
export const BG_LIMIT_MESSAGE_BADMASH =
  'Badmash Mode background daily limit reached. Try again after the next reset.';

export type BackgroundActivePhase = 'LISTENING' | 'PROCESSING' | 'SPEAKING';

export type BackgroundAccessStatus =
  | 'OFF'
  | 'LOCKED_NEEDS_ADS'
  | 'UNLOCKED_PAUSED'
  | 'UNLOCKED_IDLE_WAITING'
  | 'UNLOCKED_ACTIVE'
  | 'EXPIRED';

export interface BackgroundAssistantState {
  enabled: boolean; // Default: false (OFF)
  adsCompletedCount: number; // 0..4 (strictly confirmed completions only)
  unlockExpiresAtMs: number; // 0 if locked/expired
  cycleStartMs: number; // start of current 24h daily usage cycle
  normalUsedMs: number; // independent 0..30m
  badmashUsedMs: number; // independent 0..30m
  activePhases: BackgroundActivePhase[]; // overlapping phases deduplicated
  activeSessionMode: CosmicMode | null;
  activeSessionStartedAtMs: number; // 0 if paused/idle/foreground
  isAppInForeground: boolean;
  lastUpdatedAtMs: number;
}

export interface BackgroundAssistantStatusView {
  enabled: boolean;
  isUnlocked: boolean;
  status: BackgroundAccessStatus;
  statusLabel: string;
  adsCompletedCount: number;
  adsRemaining: number;
  requiredAds: number;
  unlockExpiresAtMs: number;
  unlockRemainingMs: number;
  normalUsedMs: number;
  normalRemainingMs: number;
  normalLimitReached: boolean;
  badmashUsedMs: number;
  badmashRemainingMs: number;
  badmashLimitReached: boolean;
  nextResetAtMs: number;
  nextResetInMs: number;
  activeMode: CosmicMode | null;
  isTimerRunning: boolean;
  normalWakeWord: string;
  badmashWakeWord: string;
  limitMessageNormal: string;
  limitMessageBadmash: string;
}

export interface WakeWordMatchResult {
  matched: boolean;
  mode: CosmicMode | null;
  wakePhrase: string | null;
  command: string;
  rejectedUltron: boolean;
}

export function createInitialBackgroundAssistantState(
  nowMs = Date.now(),
): BackgroundAssistantState {
  return {
    enabled: false,
    adsCompletedCount: 0,
    unlockExpiresAtMs: 0,
    cycleStartMs: nowMs,
    normalUsedMs: 0,
    badmashUsedMs: 0,
    activePhases: [],
    activeSessionMode: null,
    activeSessionStartedAtMs: 0,
    isAppInForeground: true,
    lastUpdatedAtMs: nowMs,
  };
}

export function getLimitMessageForMode(mode: CosmicMode): string {
  return mode === 'badmash' ? BG_LIMIT_MESSAGE_BADMASH : BG_LIMIT_MESSAGE_NORMAL;
}

export function getWakeWordForMode(mode: CosmicMode): string {
  return mode === 'badmash' ? BG_WAKE_WORD_BADMASH : BG_WAKE_WORD_NORMAL;
}

/**
 * Reconciles 24-hour unlock expiry and independent 24-hour daily usage cycle resets
 * without resetting the ad unlock timer on interactions.
 */
export function reconcileBackgroundAssistantState(
  state: BackgroundAssistantState,
  nowMs: number,
): BackgroundAssistantState {
  const safeNow = Math.max(nowMs, state.lastUpdatedAtMs);
  let next: BackgroundAssistantState = { ...state, lastUpdatedAtMs: safeNow };

  // 1. Check 24-hour daily usage cycle reset (independent of ad unlock timer)
  if (next.cycleStartMs <= 0 || safeNow - next.cycleStartMs >= BG_ASSISTANT_DAILY_CYCLE_MS) {
    next = {
      ...next,
      cycleStartMs: safeNow,
      normalUsedMs: 0,
      badmashUsedMs: 0,
    };
  }

  // 2. Check 24-hour advertisement unlock expiry
  if (next.unlockExpiresAtMs > 0 && safeNow >= next.unlockExpiresAtMs) {
    next = {
      ...next,
      enabled: false,
      adsCompletedCount: 0,
      unlockExpiresAtMs: 0,
      activePhases: [],
      activeSessionMode: null,
      activeSessionStartedAtMs: 0,
    };
  }

  return next;
}

/**
 * Commits active interaction elapsed milliseconds ONLY when:
 * - Background Assistant is enabled & unlocked
 * - App is in background (never counts foreground usage)
 * - At least one active phase (LISTENING / PROCESSING / SPEAKING) is active (never counts idle)
 * Never double counts overlapping phases.
 */
export function flushActiveBackgroundUsage(
  state: BackgroundAssistantState,
  nowMs: number,
): {
  state: BackgroundAssistantState;
  limitReachedMode: CosmicMode | null;
  limitMessage: string | null;
} {
  let next = reconcileBackgroundAssistantState(state, nowMs);
  const safeNow = next.lastUpdatedAtMs;

  if (
    !next.enabled ||
    next.unlockExpiresAtMs <= safeNow ||
    next.isAppInForeground ||
    next.activePhases.length === 0 ||
    !next.activeSessionMode ||
    next.activeSessionStartedAtMs <= 0
  ) {
    return {
      state:
        next.activeSessionStartedAtMs !== 0 &&
        (next.isAppInForeground || next.activePhases.length === 0 || !next.enabled)
          ? { ...next, activeSessionStartedAtMs: 0 }
          : next,
      limitReachedMode: null,
      limitMessage: null,
    };
  }

  const elapsed = Math.max(0, safeNow - next.activeSessionStartedAtMs);
  if (elapsed === 0) {
    return { state: next, limitReachedMode: null, limitMessage: null };
  }

  const mode = next.activeSessionMode;
  if (mode === 'badmash') {
    const updatedUsed = Math.min(BG_ASSISTANT_MODE_LIMIT_MS, next.badmashUsedMs + elapsed);
    const exhausted = updatedUsed >= BG_ASSISTANT_MODE_LIMIT_MS;
    next = {
      ...next,
      badmashUsedMs: updatedUsed,
      activeSessionStartedAtMs: exhausted ? 0 : safeNow,
      activePhases: exhausted ? [] : next.activePhases,
      activeSessionMode: exhausted ? null : mode,
    };
    return {
      state: next,
      limitReachedMode: exhausted ? 'badmash' : null,
      limitMessage: exhausted ? BG_LIMIT_MESSAGE_BADMASH : null,
    };
  }

  const updatedUsed = Math.min(BG_ASSISTANT_MODE_LIMIT_MS, next.normalUsedMs + elapsed);
  const exhausted = updatedUsed >= BG_ASSISTANT_MODE_LIMIT_MS;
  next = {
    ...next,
    normalUsedMs: updatedUsed,
    activeSessionStartedAtMs: exhausted ? 0 : safeNow,
    activePhases: exhausted ? [] : next.activePhases,
    activeSessionMode: exhausted ? null : mode,
  };
  return {
    state: next,
    limitReachedMode: exhausted ? 'normal' : null,
    limitMessage: exhausted ? BG_LIMIT_MESSAGE_NORMAL : null,
  };
}

/**
 * Records a rewarded ad resolution strictly.
 * ONLY outcome === 'completed' increments adsCompletedCount.
 * Skipped, failed, or unloaded ads NEVER count.
 */
export function recordBackgroundUnlockAdOutcome(
  state: BackgroundAssistantState,
  outcome: 'completed' | 'skipped' | 'failed' | 'not_loaded',
  nowMs: number,
): {
  state: BackgroundAssistantState;
  counted: boolean;
  unlockedNow: boolean;
  adsRemaining: number;
} {
  let next = reconcileBackgroundAssistantState(state, nowMs);
  const safeNow = next.lastUpdatedAtMs;

  if (next.unlockExpiresAtMs > safeNow) {
    return {
      state: next,
      counted: false,
      unlockedNow: false,
      adsRemaining: 0,
    };
  }

  if (outcome !== 'completed') {
    return {
      state: next,
      counted: false,
      unlockedNow: false,
      adsRemaining: Math.max(0, BG_ASSISTANT_REQUIRED_ADS - next.adsCompletedCount),
    };
  }

  const count = Math.min(BG_ASSISTANT_REQUIRED_ADS, next.adsCompletedCount + 1);
  if (count >= BG_ASSISTANT_REQUIRED_ADS) {
    next = {
      ...next,
      adsCompletedCount: BG_ASSISTANT_REQUIRED_ADS,
      unlockExpiresAtMs: safeNow + BG_ASSISTANT_UNLOCK_DURATION_MS,
      enabled: true,
    };
    return {
      state: next,
      counted: true,
      unlockedNow: true,
      adsRemaining: 0,
    };
  }

  next = { ...next, adsCompletedCount: count };
  return {
    state: next,
    counted: true,
    unlockedNow: false,
    adsRemaining: BG_ASSISTANT_REQUIRED_ADS - count,
  };
}

export function setBackgroundAssistantEnabled(
  state: BackgroundAssistantState,
  enabled: boolean,
  nowMs: number,
): {
  ok: boolean;
  state: BackgroundAssistantState;
  reason?: string;
} {
  const flushed = flushActiveBackgroundUsage(state, nowMs);
  let next = flushed.state;
  const safeNow = next.lastUpdatedAtMs;

  if (!enabled) {
    next = {
      ...next,
      enabled: false,
      activePhases: [],
      activeSessionMode: null,
      activeSessionStartedAtMs: 0,
    };
    return { ok: true, state: next };
  }

  if (next.unlockExpiresAtMs <= safeNow) {
    const remaining = Math.max(0, BG_ASSISTANT_REQUIRED_ADS - next.adsCompletedCount);
    return {
      ok: false,
      state: { ...next, enabled: false },
      reason: `Watch ${remaining} more rewarded ad${remaining === 1 ? '' : 's'} to unlock Background Assistant for 24 hours.`,
    };
  }

  return {
    ok: true,
    state: {
      ...next,
      enabled: true,
    },
  };
}

export function setBackgroundAppForeground(
  state: BackgroundAssistantState,
  inForeground: boolean,
  nowMs: number,
): BackgroundAssistantState {
  const flushed = flushActiveBackgroundUsage(state, nowMs);
  let next = flushed.state;
  const safeNow = next.lastUpdatedAtMs;

  if (inForeground) {
    return {
      ...next,
      isAppInForeground: true,
      activeSessionStartedAtMs: 0,
    };
  }

  const canResume =
    next.enabled &&
    next.unlockExpiresAtMs > safeNow &&
    next.activePhases.length > 0 &&
    next.activeSessionMode !== null &&
    !isModeDailyLimitReached(next, next.activeSessionMode, safeNow);

  return {
    ...next,
    isAppInForeground: false,
    activeSessionStartedAtMs: canResume ? safeNow : 0,
  };
}

export function enterBackgroundActivePhase(
  state: BackgroundAssistantState,
  mode: CosmicMode,
  phase: BackgroundActivePhase,
  nowMs: number,
): {
  ok: boolean;
  state: BackgroundAssistantState;
  limitMessage?: string;
} {
  const flushed = flushActiveBackgroundUsage(state, nowMs);
  let next = flushed.state;
  const safeNow = next.lastUpdatedAtMs;

  if (!next.enabled || next.unlockExpiresAtMs <= safeNow) {
    return {
      ok: false,
      state: next,
      limitMessage: 'Background Assistant is locked or turned OFF.',
    };
  }

  if (isModeDailyLimitReached(next, mode, safeNow)) {
    return {
      ok: false,
      state: next,
      limitMessage: getLimitMessageForMode(mode),
    };
  }

  // Switching mode inside an active session safely commits previous mode first (done above)
  const phases =
    next.activeSessionMode === mode
      ? Array.from(new Set([...next.activePhases, phase]))
      : [phase];

  const shouldRunTimer = !next.isAppInForeground;
  const startedAt =
    shouldRunTimer && next.activeSessionMode === mode && next.activeSessionStartedAtMs > 0
      ? next.activeSessionStartedAtMs
      : shouldRunTimer
        ? safeNow
        : 0;

  next = {
    ...next,
    activeSessionMode: mode,
    activePhases: phases,
    activeSessionStartedAtMs: startedAt,
  };

  return { ok: true, state: next };
}

export function exitBackgroundActivePhase(
  state: BackgroundAssistantState,
  phase: BackgroundActivePhase,
  nowMs: number,
): {
  state: BackgroundAssistantState;
  limitReachedMode: CosmicMode | null;
  limitMessage: string | null;
} {
  const flushed = flushActiveBackgroundUsage(state, nowMs);
  let next = flushed.state;
  const remainingPhases = next.activePhases.filter((p) => p !== phase);
  if (remainingPhases.length === 0) {
    next = {
      ...next,
      activePhases: [],
      activeSessionMode: null,
      activeSessionStartedAtMs: 0,
    };
  } else {
    next = {
      ...next,
      activePhases: remainingPhases,
    };
  }
  return {
    state: next,
    limitReachedMode: flushed.limitReachedMode,
    limitMessage: flushed.limitMessage,
  };
}

export function isModeDailyLimitReached(
  state: BackgroundAssistantState,
  mode: CosmicMode,
  nowMs: number,
): boolean {
  const reconciled = reconcileBackgroundAssistantState(state, nowMs);
  const used = mode === 'badmash' ? reconciled.badmashUsedMs : reconciled.normalUsedMs;
  return used >= BG_ASSISTANT_MODE_LIMIT_MS;
}

export function getBackgroundAssistantStatusView(
  state: BackgroundAssistantState,
  nowMs = Date.now(),
): BackgroundAssistantStatusView {
  const flushed = flushActiveBackgroundUsage(state, nowMs);
  const s = flushed.state;
  const safeNow = s.lastUpdatedAtMs;
  const isUnlocked = s.unlockExpiresAtMs > safeNow;
  const adsRemaining = isUnlocked
    ? 0
    : Math.max(0, BG_ASSISTANT_REQUIRED_ADS - s.adsCompletedCount);
  const unlockRemainingMs = isUnlocked ? Math.max(0, s.unlockExpiresAtMs - safeNow) : 0;
  const normalRemainingMs = Math.max(0, BG_ASSISTANT_MODE_LIMIT_MS - s.normalUsedMs);
  const badmashRemainingMs = Math.max(0, BG_ASSISTANT_MODE_LIMIT_MS - s.badmashUsedMs);
  const nextResetAtMs = s.cycleStartMs + BG_ASSISTANT_DAILY_CYCLE_MS;
  const nextResetInMs = Math.max(0, nextResetAtMs - safeNow);
  const isTimerRunning =
    s.enabled &&
    isUnlocked &&
    !s.isAppInForeground &&
    s.activePhases.length > 0 &&
    s.activeSessionStartedAtMs > 0;

  let status: BackgroundAccessStatus;
  let statusLabel: string;
  if (!isUnlocked) {
    if (state.unlockExpiresAtMs > 0 && safeNow >= state.unlockExpiresAtMs) {
      status = 'EXPIRED';
      statusLabel = '24h unlock expired — watch 4 ads to reactivate';
    } else {
      status = 'LOCKED_NEEDS_ADS';
      statusLabel = `Locked · ${adsRemaining} ad${adsRemaining === 1 ? '' : 's'} remaining`;
    }
  } else if (!s.enabled) {
    status = 'UNLOCKED_PAUSED';
    statusLabel = 'Unlocked · Turned OFF';
  } else if (isTimerRunning) {
    status = 'UNLOCKED_ACTIVE';
    statusLabel = `Active (${s.activeSessionMode === 'badmash' ? 'Badmash' : 'Normal'} session)`;
  } else {
    status = 'UNLOCKED_IDLE_WAITING';
    statusLabel = 'Ready · Idle (timer paused)';
  }

  return {
    enabled: s.enabled,
    isUnlocked,
    status,
    statusLabel,
    adsCompletedCount: isUnlocked ? BG_ASSISTANT_REQUIRED_ADS : s.adsCompletedCount,
    adsRemaining,
    requiredAds: BG_ASSISTANT_REQUIRED_ADS,
    unlockExpiresAtMs: s.unlockExpiresAtMs,
    unlockRemainingMs,
    normalUsedMs: s.normalUsedMs,
    normalRemainingMs,
    normalLimitReached: normalRemainingMs <= 0,
    badmashUsedMs: s.badmashUsedMs,
    badmashRemainingMs,
    badmashLimitReached: badmashRemainingMs <= 0,
    nextResetAtMs,
    nextResetInMs,
    activeMode: s.activeSessionMode,
    isTimerRunning,
    normalWakeWord: BG_WAKE_WORD_NORMAL,
    badmashWakeWord: BG_WAKE_WORD_BADMASH,
    limitMessageNormal: BG_LIMIT_MESSAGE_NORMAL,
    limitMessageBadmash: BG_LIMIT_MESSAGE_BADMASH,
  };
}

/**
 * Mode-aware COSMIC wake-word matcher:
 * - Normal mode requires "COSMIC" (never "COSMIC BADMASH" unless switching, never "ULTRON")
 * - Badmash mode requires "COSMIC BADMASH"
 * - Strictly rejects "ultron"
 */
export function detectCosmicWakeWord(
  rawTranscript: string,
  selectedMode: CosmicMode,
): WakeWordMatchResult {
  const cleaned = rawTranscript.trim();
  if (!cleaned) {
    return { matched: false, mode: null, wakePhrase: null, command: '', rejectedUltron: false };
  }
  const lower = cleaned.toLowerCase();
  if (/\bultron\b/i.test(lower) || lower.includes('अल्ट्रॉन') || lower.includes('अल्ट्रोन')) {
    return { matched: false, mode: null, wakePhrase: null, command: '', rejectedUltron: true };
  }

  const badmashRegex = /^(?:hey\s+|ok\s+|okay\s+|oye\s+|sun\s+)?(?:cosmic\s+badmash|कॉस्मिक\s+बदमाश|cosmik\s+badmash)\b[\s,.:!?-]*(.*)$/i;
  const normalRegex = /^(?:hey\s+|ok\s+|okay\s+|sun\s+)?(?:cosmic|कॉस्मिक|cosmik)\b[\s,.:!?-]*(.*)$/i;

  const badmashMatch = cleaned.match(badmashRegex);
  if (selectedMode === 'badmash') {
    if (badmashMatch) {
      return {
        matched: true,
        mode: 'badmash',
        wakePhrase: BG_WAKE_WORD_BADMASH,
        command: (badmashMatch[1] || '').trim(),
        rejectedUltron: false,
      };
    }
    return { matched: false, mode: null, wakePhrase: null, command: '', rejectedUltron: false };
  }

  // Normal mode wake word: "COSMIC" (if user explicitly says "COSMIC BADMASH", route to badmash only if desired; here enforce mode-exact wake word)
  if (badmashMatch) {
    return {
      matched: false,
      mode: null,
      wakePhrase: null,
      command: '',
      rejectedUltron: false,
    };
  }
  const normalMatch = cleaned.match(normalRegex);
  if (normalMatch) {
    return {
      matched: true,
      mode: 'normal',
      wakePhrase: BG_WAKE_WORD_NORMAL,
      command: (normalMatch[1] || '').trim(),
      rejectedUltron: false,
    };
  }

  return { matched: false, mode: null, wakePhrase: null, command: '', rejectedUltron: false };
}

export function formatMinutesSeconds(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatHoursMinutes(ms: number): string {
  const totalMin = Math.max(0, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours <= 0) return `${mins}m`;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}
