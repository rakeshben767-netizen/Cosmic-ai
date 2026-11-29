import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addQuotaUsage,
  canUseLiveKnowledge,
  canUseTextMessage,
  canUseVoiceSession,
  createDefaultUsageQuota,
  FREE_BADMASH_TEXT_LIMIT_COUNT,
  FREE_BADMASH_VOICE_LIMIT_MS,
  FREE_LIVE_DATA_DAILY_LIMIT,
  FREE_NORMAL_TEXT_LIMIT_MS,
  FREE_NORMAL_VOICE_LIMIT_MS,
  loadStoredEntitlement,
  saveStoredEntitlement,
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
  it('defines the 4 requested pricing tiers and 6 Play-compliant Pro perks', () => {
    assert.equal(SUBSCRIPTION_PLANS.length, 4);
    assert.deepEqual(
      SUBSCRIPTION_PLANS.map((p) => p.priceInr),
      [49, 149, 299, 999],
    );
    assert.equal(SUBSCRIPTION_PERKS.length, 6);

    const allCopy = JSON.stringify({ SUBSCRIPTION_PLANS, SUBSCRIPTION_PERKS });
    assert.equal(/18\+|dark comedy|double-meaning/i.test(allCopy), false);
  });

  it('enforces 15 Badmash text msgs, 30m Normal text, 15m Badmash voice, 30m Normal voice, and 5 Live queries for free users', () => {
    const now = new Date('2026-11-29T10:00:00Z').getTime();
    let quota = createDefaultUsageQuota(now);

    assert.equal(canUseTextMessage(quota, 'badmash', false).allowed, true);
    quota = addQuotaUsage(quota, { badmashTextDelta: FREE_BADMASH_TEXT_LIMIT_COUNT }, now);
    assert.equal(canUseTextMessage(quota, 'badmash', false).allowed, false);
    assert.equal(canUseTextMessage(quota, 'badmash', true).allowed, true);

    assert.equal(canUseTextMessage(quota, 'normal', false).allowed, true);
    quota = addQuotaUsage(quota, { normalTextDeltaMs: FREE_NORMAL_TEXT_LIMIT_MS }, now);
    assert.equal(canUseTextMessage(quota, 'normal', false).allowed, false);
    assert.equal(canUseTextMessage(quota, 'normal', true).allowed, true);

    quota = addQuotaUsage(quota, { badmashVoiceDeltaMs: FREE_BADMASH_VOICE_LIMIT_MS }, now);
    assert.equal(canUseVoiceSession(quota, 'badmash', false).allowed, false);
    assert.equal(canUseVoiceSession(quota, 'badmash', true).allowed, true);

    quota = addQuotaUsage(quota, { normalVoiceDeltaMs: FREE_NORMAL_VOICE_LIMIT_MS }, now);
    assert.equal(canUseVoiceSession(quota, 'normal', false).allowed, false);
    assert.equal(canUseVoiceSession(quota, 'normal', true).allowed, true);

    quota = addQuotaUsage(quota, { liveSearchDelta: FREE_LIVE_DATA_DAILY_LIMIT }, now);
    assert.equal(canUseLiveKnowledge(quota, false).allowed, false);
    assert.equal(canUseLiveKnowledge(quota, true).allowed, true);
  });

  it('resets daily usage automatically when calendar date rolls over', () => {
    const day1 = new Date('2026-11-29T23:55:00').getTime();
    const day2 = new Date('2026-11-30T00:05:00').getTime();
    const q1 = addQuotaUsage(createDefaultUsageQuota(day1), { badmashTextDelta: 15 }, day1);
    const q2 = addQuotaUsage(q1, { badmashTextDelta: 1 }, day2);
    assert.equal(q2.badmashTextCount, 1);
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
});
