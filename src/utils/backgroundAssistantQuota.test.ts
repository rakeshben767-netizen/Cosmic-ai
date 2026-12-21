import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BG_ASSISTANT_DAILY_CYCLE_MS,
  BG_ASSISTANT_MODE_LIMIT_MS,
  BG_ASSISTANT_REQUIRED_ADS,
  BG_ASSISTANT_UNLOCK_DURATION_MS,
  BG_LIMIT_MESSAGE_BADMASH,
  BG_LIMIT_MESSAGE_NORMAL,
  createInitialBackgroundAssistantState,
  detectCosmicWakeWord,
  enterBackgroundActivePhase,
  exitBackgroundActivePhase,
  flushActiveBackgroundUsage,
  getBackgroundAssistantStatusView,
  recordBackgroundUnlockAdOutcome,
  setBackgroundAppForeground,
  setBackgroundAssistantEnabled,
} from './backgroundAssistantQuota.ts';

describe('COSMIC Background Assistant quota & wake-word rules', () => {
  it('defaults to OFF and locked requiring 4 completed rewarded ads', () => {
    const now = 1_000_000;
    const initial = createInitialBackgroundAssistantState(now);
    const view = getBackgroundAssistantStatusView(initial, now);
    assert.equal(view.enabled, false);
    assert.equal(view.isUnlocked, false);
    assert.equal(view.adsRemaining, BG_ASSISTANT_REQUIRED_ADS);
    assert.equal(view.normalRemainingMs, BG_ASSISTANT_MODE_LIMIT_MS);
    assert.equal(view.badmashRemainingMs, BG_ASSISTANT_MODE_LIMIT_MS);

    const tryEnable = setBackgroundAssistantEnabled(initial, true, now);
    assert.equal(tryEnable.ok, false);
    assert.equal(tryEnable.state.enabled, false);
  });

  it('ignores skipped/failed/unloaded ads and unlocks for 24h only after 4 completed ads', () => {
    let t = 1_000_000;
    let state = createInitialBackgroundAssistantState(t);

    assert.equal(recordBackgroundUnlockAdOutcome(state, 'skipped', t).counted, false);
    assert.equal(recordBackgroundUnlockAdOutcome(state, 'failed', t).counted, false);
    assert.equal(recordBackgroundUnlockAdOutcome(state, 'not_loaded', t).counted, false);

    for (let i = 1; i <= 3; i++) {
      const r = recordBackgroundUnlockAdOutcome(state, 'completed', t + i * 1000);
      assert.equal(r.counted, true);
      assert.equal(r.unlockedNow, false);
      assert.equal(r.adsRemaining, 4 - i);
      state = r.state;
    }

    const r4 = recordBackgroundUnlockAdOutcome(state, 'completed', t + 4000);
    assert.equal(r4.counted, true);
    assert.equal(r4.unlockedNow, true);
    assert.equal(r4.adsRemaining, 0);
    assert.equal(r4.state.unlockExpiresAtMs, t + 4000 + BG_ASSISTANT_UNLOCK_DURATION_MS);
    assert.equal(r4.state.enabled, true);

    // Unlock expires after 24h and requires 4 new ads
    const after24h = t + 4000 + BG_ASSISTANT_UNLOCK_DURATION_MS + 1;
    const expiredView = getBackgroundAssistantStatusView(r4.state, after24h);
    assert.equal(expiredView.isUnlocked, false);
    assert.equal(expiredView.enabled, false);
    assert.equal(expiredView.adsRemaining, 4);
    assert.equal(expiredView.status, 'EXPIRED');
  });

  it('never counts idle time or foreground time, and never double counts overlapping phases', () => {
    let t = 2_000_000;
    let state = createInitialBackgroundAssistantState(t);
    for (let i = 0; i < 4; i++) {
      state = recordBackgroundUnlockAdOutcome(state, 'completed', t).state;
    }

    // Move to background
    state = setBackgroundAppForeground(state, false, t);

    // 10 minutes of IDLE waiting in background -> 0 ms counted
    const idleFlushed = flushActiveBackgroundUsage(state, t + 10 * 60_000);
    state = idleFlushed.state;
    assert.equal(state.normalUsedMs, 0);
    assert.equal(state.badmashUsedMs, 0);

    // Start LISTENING + overlapping PROCESSING + SPEAKING for 2 minutes
    const tStart = t + 10 * 60_000;
    state = enterBackgroundActivePhase(state, 'normal', 'LISTENING', tStart).state;
    state = enterBackgroundActivePhase(state, 'normal', 'PROCESSING', tStart + 20_000).state;
    state = enterBackgroundActivePhase(state, 'normal', 'SPEAKING', tStart + 40_000).state;

    // Exit phases at +2m total (must be 2m, NOT 2m + 1m40s + 1m20s!)
    state = exitBackgroundActivePhase(state, 'LISTENING', tStart + 60_000).state;
    state = exitBackgroundActivePhase(state, 'PROCESSING', tStart + 90_000).state;
    state = exitBackgroundActivePhase(state, 'SPEAKING', tStart + 120_000).state;
    assert.equal(state.normalUsedMs, 120_000);
    assert.equal(state.badmashUsedMs, 0);

    // Move to FOREGROUND during active interaction -> must NOT count
    const tFg = tStart + 180_000;
    state = setBackgroundAppForeground(state, true, tFg);
    state = enterBackgroundActivePhase(state, 'normal', 'SPEAKING', tFg).state;
    state = exitBackgroundActivePhase(state, 'SPEAKING', tFg + 5 * 60_000).state;
    assert.equal(state.normalUsedMs, 120_000);
  });

  it('tracks Normal and Badmash 30m daily limits independently and resets after 24h cycle', () => {
    let t = 5_000_000;
    let state = createInitialBackgroundAssistantState(t);
    for (let i = 0; i < 4; i++) {
      state = recordBackgroundUnlockAdOutcome(state, 'completed', t).state;
    }
    state = setBackgroundAppForeground(state, false, t);

    // Exhaust Normal Mode's 30 minutes
    state = enterBackgroundActivePhase(state, 'normal', 'SPEAKING', t).state;
    const exhaustedNormal = flushActiveBackgroundUsage(state, t + BG_ASSISTANT_MODE_LIMIT_MS + 10_000);
    state = exhaustedNormal.state;
    assert.equal(exhaustedNormal.limitReachedMode, 'normal');
    assert.equal(exhaustedNormal.limitMessage, BG_LIMIT_MESSAGE_NORMAL);
    assert.equal(state.normalUsedMs, BG_ASSISTANT_MODE_LIMIT_MS);

    // Normal blocked, Badmash STILL available with full 30m!
    const retryNormal = enterBackgroundActivePhase(state, 'normal', 'LISTENING', t + BG_ASSISTANT_MODE_LIMIT_MS + 15_000);
    assert.equal(retryNormal.ok, false);
    assert.equal(retryNormal.limitMessage, BG_LIMIT_MESSAGE_NORMAL);

    const startBadmash = enterBackgroundActivePhase(state, 'badmash', 'LISTENING', t + BG_ASSISTANT_MODE_LIMIT_MS + 15_000);
    assert.equal(startBadmash.ok, true);
    const after5mBadmash = exitBackgroundActivePhase(startBadmash.state, 'LISTENING', t + BG_ASSISTANT_MODE_LIMIT_MS + 15_000 + 5 * 60_000);
    assert.equal(after5mBadmash.state.badmashUsedMs, 5 * 60_000);
    assert.equal(after5mBadmash.state.normalUsedMs, BG_ASSISTANT_MODE_LIMIT_MS);

    // Exhaust Badmash
    const b2 = enterBackgroundActivePhase(after5mBadmash.state, 'badmash', 'SPEAKING', t + 40 * 60_000).state;
    const exhaustedBadmash = flushActiveBackgroundUsage(b2, t + 70 * 60_000);
    assert.equal(exhaustedBadmash.limitReachedMode, 'badmash');
    assert.equal(exhaustedBadmash.limitMessage, BG_LIMIT_MESSAGE_BADMASH);

    // Next 24h cycle resets both counters without changing unlock expiry rule
    const nextDay = t + BG_ASSISTANT_DAILY_CYCLE_MS + 5000;
    const viewNextDay = getBackgroundAssistantStatusView(exhaustedBadmash.state, nextDay);
    assert.equal(viewNextDay.normalRemainingMs, BG_ASSISTANT_MODE_LIMIT_MS);
    assert.equal(viewNextDay.badmashRemainingMs, BG_ASSISTANT_MODE_LIMIT_MS);
  });

  it('matches COSMIC for Normal, COSMIC BADMASH for Badmash, and rejects Ultron', () => {
    const n1 = detectCosmicWakeWord("COSMIC, what's the weather?", 'normal');
    assert.equal(n1.matched, true);
    assert.equal(n1.mode, 'normal');
    assert.equal(n1.command, "what's the weather?");

    const b1 = detectCosmicWakeWord('COSMIC BADMASH, YouTube khol.', 'badmash');
    assert.equal(b1.matched, true);
    assert.equal(b1.mode, 'badmash');
    assert.equal(b1.command, 'YouTube khol.');

    const wrongNormal = detectCosmicWakeWord('COSMIC, kya scene hai?', 'badmash');
    assert.equal(wrongNormal.matched, false);

    const wrongBadmash = detectCosmicWakeWord('COSMIC BADMASH, hello', 'normal');
    assert.equal(wrongBadmash.matched, false);

    const ultron = detectCosmicWakeWord('Ultron, open YouTube', 'normal');
    assert.equal(ultron.matched, false);
    assert.equal(ultron.rejectedUltron, true);
  });
});
