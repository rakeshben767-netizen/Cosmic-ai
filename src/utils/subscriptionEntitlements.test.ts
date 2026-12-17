import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addQuotaUsage,
  applyExtraTimeAdReward,
  canUseLiveKnowledge,
  canUseTextMessage,
  canUseVoiceSession,
  createDefaultUsageQuota,
  DAILY_LIMIT_REACHED_MESSAGE,
  EXTRA_TIME_PER_AD_MS,
  FREE_BADMASH_TEXT_LIMIT_COUNT,
  FREE_BADMASH_VOICE_LIMIT_MS,
  FREE_LIVE_DATA_DAILY_LIMIT,
  FREE_NORMAL_TEXT_LIMIT_MS,
  FREE_NORMAL_VOICE_LIMIT_MS,
  getExtraTimeAdStatus,
  getTrustedNowMs,
  isOwnerAdminEmail,
  loadCachedAuthProfile,
  loadStoredEntitlement,
  MAX_EXTRA_TIME_ADS_BADMASH,
  MAX_EXTRA_TIME_ADS_NORMAL,
  mergeUsageQuotas,
  OWNER_ADMIN_EMAIL,
  saveCachedAuthProfile,
  saveStoredEntitlement,
  setTrustedClockOffset,
  SUBSCRIPTION_PERKS,
  SUBSCRIPTION_PLANS,
} from './subscriptionEntitlements.ts';
import type { StorageLike } from './conversationHistory.ts';

function createMemStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

describe('subscriptionEntitlements plans, free quotas & Pro unlock', () => {
  it('defines the 4 requested pricing tiers and 6 Play-compliant Pro perks without exposing numeric limits', () => {
    assert.equal(SUBSCRIPTION_PLANS.length, 4);
    assert.deepEqual(
      SUBSCRIPTION_PLANS.map((p) => p.priceInr),
      [49, 149, 299, 999],
    );
    assert.equal(SUBSCRIPTION_PERKS.length, 6);

    const allCopy = JSON.stringify({ SUBSCRIPTION_PLANS, SUBSCRIPTION_PERKS });
    assert.equal(/18\+|dark comedy|double-meaning/i.test(allCopy), false);
    assert.equal(/30-min|15-min|15-msg|5\/day/i.test(allCopy), false);
    assert.equal(isOwnerAdminEmail(OWNER_ADMIN_EMAIL.toUpperCase()), true);
    assert.equal(isOwnerAdminEmail('someone@example.com'), false);
  });

  it('silently enforces daily free limits without revealing 15m/30m numbers and returns unified upgrade message', () => {
    const now = new Date('2026-11-29T10:00:00Z').getTime();
    let quota = createDefaultUsageQuota(now);

    const badmashActive = canUseTextMessage(quota, 'badmash', false);
    assert.equal(badmashActive.allowed, true);
    assert.equal(/15|30/.test(badmashActive.remainingLabel), false);

    quota = addQuotaUsage(quota, { badmashTextDelta: FREE_BADMASH_TEXT_LIMIT_COUNT }, now);
    const badmashBlocked = canUseTextMessage(quota, 'badmash', false);
    assert.equal(badmashBlocked.allowed, false);
    assert.equal(badmashBlocked.reason, DAILY_LIMIT_REACHED_MESSAGE);
    assert.equal(/15|30/.test(badmashBlocked.reason ?? ''), false);
    assert.equal(canUseTextMessage(quota, 'badmash', true).allowed, true);

    const normalActive = canUseTextMessage(quota, 'normal', false);
    assert.equal(normalActive.allowed, true);
    assert.equal(/15|30/.test(normalActive.remainingLabel), false);

    quota = addQuotaUsage(quota, { normalTextDeltaMs: FREE_NORMAL_TEXT_LIMIT_MS }, now);
    const normalBlocked = canUseTextMessage(quota, 'normal', false);
    assert.equal(normalBlocked.allowed, false);
    assert.equal(normalBlocked.reason, DAILY_LIMIT_REACHED_MESSAGE);
    assert.equal(canUseTextMessage(quota, 'normal', true).allowed, true);

    quota = addQuotaUsage(quota, { badmashVoiceDeltaMs: FREE_BADMASH_VOICE_LIMIT_MS }, now);
    const badmashVoiceBlocked = canUseVoiceSession(quota, 'badmash', false);
    assert.equal(badmashVoiceBlocked.allowed, false);
    assert.equal(badmashVoiceBlocked.reason, DAILY_LIMIT_REACHED_MESSAGE);
    assert.equal(canUseVoiceSession(quota, 'badmash', true).allowed, true);

    quota = addQuotaUsage(quota, { normalVoiceDeltaMs: FREE_NORMAL_VOICE_LIMIT_MS }, now);
    const normalVoiceBlocked = canUseVoiceSession(quota, 'normal', false);
    assert.equal(normalVoiceBlocked.allowed, false);
    assert.equal(normalVoiceBlocked.reason, DAILY_LIMIT_REACHED_MESSAGE);
    assert.equal(canUseVoiceSession(quota, 'normal', true).allowed, true);

    quota = addQuotaUsage(quota, { liveSearchDelta: FREE_LIVE_DATA_DAILY_LIMIT }, now);
    const liveBlocked = canUseLiveKnowledge(quota, false);
    assert.equal(liveBlocked.allowed, false);
    assert.equal(liveBlocked.reason, DAILY_LIMIT_REACHED_MESSAGE);
    assert.equal(canUseLiveKnowledge(quota, true).allowed, true);
  });

  it('resets daily usage automatically when calendar date rolls over', () => {
    const day1 = new Date('2026-11-29T23:55:00').getTime();
    const day2 = new Date('2026-11-30T00:05:00').getTime();
    const q1 = addQuotaUsage(createDefaultUsageQuota(day1), { badmashTextDelta: 15 }, day1);
    const q2 = addQuotaUsage(q1, { badmashTextDelta: 1 }, day2);
    assert.equal(q2.badmashTextCount, 1);
  });

  it('merges local wiped quota with cloud quota monotonically without losing used time', () => {
    const now = new Date('2026-12-01T14:00:00').getTime();
    const wipedLocal = createDefaultUsageQuota(now);
    const cloudSaved = addQuotaUsage(
      createDefaultUsageQuota(now),
      {
        normalTextDeltaMs: 18 * 60_000,
        normalVoiceDeltaMs: 12 * 60_000,
        badmashTextDelta: 11,
        badmashVoiceDeltaMs: 7 * 60_000,
        liveSearchDelta: 4,
      },
      now,
    );

    const merged = mergeUsageQuotas(wipedLocal, cloudSaved, now);
    assert.equal(merged.normalTextMs, 18 * 60_000);
    assert.equal(merged.normalVoiceMs, 12 * 60_000);
    assert.equal(merged.badmashTextCount, 11);
    assert.equal(merged.badmashVoiceMs, 7 * 60_000);
    assert.equal(merged.liveSearchCount, 4);

    // Yesterday's cloud snapshot resets cleanly on today's date
    const tomorrow = now + 24 * 60 * 60 * 1000;
    const nextDay = mergeUsageQuotas(null, cloudSaved, tomorrow);
    assert.equal(nextDay.normalTextMs, 0);
    assert.equal(nextDay.badmashTextCount, 0);
  });

  it('hydrates cached auth profile synchronously and clears cleanly on sign-out', () => {
    const store = createMemStorage();
    assert.equal(loadCachedAuthProfile(store), null);

    saveCachedAuthProfile(
      {
        uid: 'user_123',
        displayName: 'Ramesh',
        email: 'ramesh@example.com',
        phoneNumber: null,
        photoURL: null,
        provider: 'google',
        subscriptionTier: 'free',
        ageAcknowledged15Plus: true,
      },
      store,
    );

    const hydrated = loadCachedAuthProfile(store);
    assert.equal(hydrated?.uid, 'user_123');
    assert.equal(hydrated?.displayName, 'Ramesh');
    assert.equal(hydrated?.provider, 'google');

    saveCachedAuthProfile(null, store);
    assert.equal(loadCachedAuthProfile(store), null);
  });

  it('adjusts trusted clock offset when client time diverges by more than 15 seconds', () => {
    const fakeClientNow = 1_700_000_000_000;
    const realServerNow = fakeClientNow + 86_400_000; // +24h ahead of tampered client clock
    setTrustedClockOffset(realServerNow, fakeClientNow);
    const trusted = getTrustedNowMs();
    assert.ok(trusted > Date.now() + 80_000_000);

    // Reset clock offset cleanly
    setTrustedClockOffset(Date.now(), Date.now());
  });

  it('ignores expired or tokenless entitlements on load', () => {
    const store = createMemStorage();
    const now = 1_800_000_000_000;
    saveStoredEntitlement(
      'u1',
      {
        isPremium: true,
        planId: 'cosmic_pro_monthly_149',
        status: 'active',
        expiresAt: now + 60_000,
        source: 'google_play',
        verifiedAt: now,
        entitlementToken: 'tok_abc',
      },
      store,
    );

    assert.equal(loadStoredEntitlement('u1', now + 10_000, store).isPremium, true);
    assert.equal(loadStoredEntitlement('u1', now + 120_000, store).isPremium, false);
  });

  it('grants +2 min per ad up to 20 times in Normal and 10 times separately in Badmash, resetting after 24h', () => {
    const day1 = new Date('2026-12-10T12:00:00').getTime();
    let quota = addQuotaUsage(
      createDefaultUsageQuota(day1),
      {
        normalTextMs: undefined,
        normalTextDeltaMs: FREE_NORMAL_TEXT_LIMIT_MS,
        normalVoiceDeltaMs: FREE_NORMAL_VOICE_LIMIT_MS,
        badmashTextDelta: FREE_BADMASH_TEXT_LIMIT_COUNT,
        badmashVoiceDeltaMs: FREE_BADMASH_VOICE_LIMIT_MS,
      } as never,
      day1,
    );

    assert.equal(canUseTextMessage(quota, 'normal', false, day1).allowed, false);
    assert.equal(canUseVoiceSession(quota, 'normal', false).allowed, false);
    assert.equal(canUseTextMessage(quota, 'badmash', false, day1).allowed, false);
    assert.equal(canUseVoiceSession(quota, 'badmash', false).allowed, false);

    // Watch 1 Badmash ad -> +2m Badmash voice & +2m Badmash text window; Normal remains blocked
    const badmashGrant = applyExtraTimeAdReward(quota, 'badmash', day1);
    assert.equal(badmashGrant.granted, true);
    quota = badmashGrant.quota;
    assert.equal(quota.badmashBonusAdsCount, 1);
    assert.equal(quota.normalBonusAdsCount, 0);
    assert.equal(canUseTextMessage(quota, 'badmash', false, day1 + 60_000).allowed, true);
    assert.equal(canUseTextMessage(quota, 'badmash', false, day1 + EXTRA_TIME_PER_AD_MS + 1).allowed, false);
    assert.equal(canUseVoiceSession(quota, 'badmash', false).remainingMs, EXTRA_TIME_PER_AD_MS);
    assert.equal(canUseTextMessage(quota, 'normal', false, day1).allowed, false);

    // Exhaust remaining 9 Badmash ads (10 total)
    for (let i = 1; i < MAX_EXTRA_TIME_ADS_BADMASH; i++) {
      const next = applyExtraTimeAdReward(quota, 'badmash', day1 + i * 1000);
      assert.equal(next.granted, true);
      quota = next.quota;
    }
    assert.equal(getExtraTimeAdStatus(quota, 'badmash', false).remainingCount, 0);
    assert.equal(applyExtraTimeAdReward(quota, 'badmash', day1 + 50_000).granted, false);

    // Normal mode still has all 20 separate ad chances intact
    assert.equal(getExtraTimeAdStatus(quota, 'normal', false).remainingCount, MAX_EXTRA_TIME_ADS_NORMAL);
    for (let i = 0; i < MAX_EXTRA_TIME_ADS_NORMAL; i++) {
      const next = applyExtraTimeAdReward(quota, 'normal', day1);
      assert.equal(next.granted, true);
      quota = next.quota;
    }
    assert.equal(getExtraTimeAdStatus(quota, 'normal', false).remainingCount, 0);
    assert.equal(applyExtraTimeAdReward(quota, 'normal', day1).granted, false);

    // Next day (after 24h rollover) -> fresh access and ad limits reset
    const day2 = day1 + 24 * 60 * 60 * 1000;
    const resetQuota = mergeUsageQuotas(null, quota, day2);
    assert.equal(resetQuota.normalBonusAdsCount, 0);
    assert.equal(resetQuota.badmashBonusAdsCount, 0);
    assert.equal(canUseTextMessage(resetQuota, 'normal', false, day2).allowed, true);
    assert.equal(canUseTextMessage(resetQuota, 'badmash', false, day2).allowed, true);
    assert.equal(getExtraTimeAdStatus(resetQuota, 'badmash', false).remainingCount, MAX_EXTRA_TIME_ADS_BADMASH);
    assert.equal(getExtraTimeAdStatus(resetQuota, 'normal', false).remainingCount, MAX_EXTRA_TIME_ADS_NORMAL);
  });
});
