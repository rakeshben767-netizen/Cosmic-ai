import test from 'node:test';
import assert from 'node:assert/strict';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';

test('SlidingWindowRateLimiter enforces per-key request quota and recovers after window expires', () => {
  const limiter = new SlidingWindowRateLimiter();
  const rule = { windowMs: 60_000, maxRequests: 3 };
  const t0 = 1_700_000_000_000;

  assert.equal(limiter.checkAndConsume('uid:user1', rule, t0).allowed, true);
  assert.equal(limiter.checkAndConsume('uid:user1', rule, t0 + 100).allowed, true);
  const third = limiter.checkAndConsume('uid:user1', rule, t0 + 200);
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);

  const blocked = limiter.checkAndConsume('uid:user1', rule, t0 + 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 59);

  // Separate user bucket stays unaffected
  assert.equal(limiter.checkAndConsume('uid:user2', rule, t0 + 300).allowed, true);

  // Window expires -> allowed again
  assert.equal(limiter.checkAndConsume('uid:user1', rule, t0 + 60_001).allowed, true);
});
