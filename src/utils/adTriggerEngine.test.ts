import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AD_INTERVAL_MS,
  AD_INTERVAL_SEC,
  advanceActiveTime,
  BADMASH_AD_INTERVAL_MS,
  BADMASH_AD_INTERVAL_SEC,
  createInitialAdTriggerState,
  evaluateAppLoadTrigger,
  evaluatePowerOnRequest,
  resolveRewardedAdOutcome,
} from './adTriggerEngine.ts';

describe('adTriggerEngine Rewarded-only state rules', () => {
  it('triggers a rewarded ad once on app load and resets 4m timer on resolution', () => {
    const initial = createInitialAdTriggerState();
    const first = evaluateAppLoadTrigger(initial, false);
    assert.equal(first.shouldTriggerAd, true);
    assert.equal(first.trigger, 'app_load');
    assert.equal(first.state.isAdActive, true);

    const second = evaluateAppLoadTrigger(first.state, false);
    assert.equal(second.shouldTriggerAd, false);

    const resolved = resolveRewardedAdOutcome(first.state, 'app_load', 'completed', true, 'normal');
    assert.deepEqual(resolved.event, {
      ad_type: 'rewarded',
      trigger: 'app_load',
      grant_power_on: false,
      grant_badmash_mode: false,
      next_interval_sec: AD_INTERVAL_SEC,
    });
    assert.equal(resolved.state.elapsedActiveMs, 0);
    assert.equal(resolved.state.isAdActive, false);
  });

  it('fires interval_4m at 240,000 ms in Normal mode and interval_3m at 180,000 ms in Badmash mode', () => {
    let state = createInitialAdTriggerState();

    // Hidden/background time does not advance the active timer
    const bgStep = advanceActiveTime(state, 120_000, false, 'normal', false);
    assert.equal(bgStep.shouldTriggerAd, false);
    assert.equal(bgStep.state.elapsedActiveMs, 0);

    // 3 minutes visible in Normal mode -> does not fire yet (waits for 4m)
    const normalStep1 = advanceActiveTime(bgStep.state, 180_000, true, 'normal', false);
    assert.equal(normalStep1.shouldTriggerAd, false);
    assert.equal(normalStep1.state.elapsedActiveMs, 180_000);

    // Crosses 4-minute (240,000 ms) threshold in Normal mode
    const normalStep2 = advanceActiveTime(normalStep1.state, 60_000, true, 'normal', false);
    assert.equal(normalStep2.shouldTriggerAd, true);
    assert.equal(normalStep2.trigger, 'interval_4m');
    assert.equal(normalStep2.state.elapsedActiveMs, AD_INTERVAL_MS);

    // Reset after normal interval ad
    const resetNormal = resolveRewardedAdOutcome(
      normalStep2.state,
      'interval_4m',
      'skipped',
      true,
      'normal',
    );
    assert.equal(resetNormal.event.next_interval_sec, 240);
    assert.equal(resetNormal.state.elapsedActiveMs, 0);

    // Badmash mode fires at 3 minutes (180,000 ms)
    const badmashStep = advanceActiveTime(
      resetNormal.state,
      BADMASH_AD_INTERVAL_MS,
      true,
      'badmash',
      false,
    );
    assert.equal(badmashStep.shouldTriggerAd, true);
    assert.equal(badmashStep.trigger, 'interval_3m');
    const resetBadmash = resolveRewardedAdOutcome(
      badmashStep.state,
      'interval_3m',
      'completed',
      true,
      'badmash',
    );
    assert.equal(resetBadmash.event.next_interval_sec, BADMASH_AD_INTERVAL_SEC);
  });

  it('bypasses all ads and grants instant Power On when isPremium is true', () => {
    const initial = createInitialAdTriggerState();

    const loadRes = evaluateAppLoadTrigger(initial, true);
    assert.equal(loadRes.shouldTriggerAd, false);

    const intervalRes = advanceActiveTime(loadRes.state, 300_000, true, 'badmash', true);
    assert.equal(intervalRes.shouldTriggerAd, false);
    assert.equal(intervalRes.state.elapsedActiveMs, 0);

    const powerRes = evaluatePowerOnRequest(intervalRes.state, true);
    assert.equal(powerRes.action, 'grant_instant_power_on');
    assert.equal(powerRes.state.pendingPowerOn, false);
  });

  it('strictly gates Power On on Android APK behind completed rewarded ad for free users', () => {
    const initial = createInitialAdTriggerState();

    const powerReq = evaluatePowerOnRequest(initial, false);
    assert.equal(powerReq.action, 'trigger_rewarded_ad');
    assert.equal(powerReq.trigger, 'power_on');
    assert.equal(powerReq.state.pendingPowerOn, true);

    // Duplicate tap while pending is ignored
    const duplicate = evaluatePowerOnRequest(powerReq.state, false);
    assert.equal(duplicate.action, 'ignore_already_pending');

    // Ad not loaded -> MUST NOT power on
    const notLoaded = resolveRewardedAdOutcome(powerReq.state, 'power_on', 'ad_not_loaded', true);
    assert.equal(notLoaded.event.grant_power_on, false);
    assert.equal(notLoaded.state.pendingPowerOn, false);

    // Skipped ad -> MUST NOT power on
    const req2 = evaluatePowerOnRequest(notLoaded.state, false);
    const skipped = resolveRewardedAdOutcome(req2.state, 'power_on', 'skipped', true);
    assert.equal(skipped.event.grant_power_on, false);

    // Show failure -> MUST NOT power on
    const req3 = evaluatePowerOnRequest(skipped.state, false);
    const showFailed = resolveRewardedAdOutcome(req3.state, 'power_on', 'show_failed', true);
    assert.equal(showFailed.event.grant_power_on, false);

    // Fallback no fill on native Android -> MUST NOT power on
    const req4 = evaluatePowerOnRequest(showFailed.state, false);
    const nativeFallback = resolveRewardedAdOutcome(
      req4.state,
      'power_on',
      'fallback_no_fill_or_error',
      true,
    );
    assert.equal(nativeFallback.event.grant_power_on, false);

    // Completed rewarded ad -> grants Power On and resets timer
    const req5 = evaluatePowerOnRequest(nativeFallback.state, false);
    const completed = resolveRewardedAdOutcome(req5.state, 'power_on', 'completed', true, 'normal');
    assert.deepEqual(completed.event, {
      ad_type: 'rewarded',
      trigger: 'power_on',
      grant_power_on: true,
      grant_badmash_mode: false,
      next_interval_sec: 240,
    });
  });

  it('allows web browser testing fallback when no native Android SDK bridge is present', () => {
    const initial = createInitialAdTriggerState();
    const req = evaluatePowerOnRequest(initial, false);
    const webFallback = resolveRewardedAdOutcome(
      req.state,
      'power_on',
      'fallback_no_fill_or_error',
      false,
    );
    assert.equal(webFallback.event.grant_power_on, true);
  });
});
