export interface RateLimitRule {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
  limit: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  checkAndConsume(
    key: string,
    rule: RateLimitRule,
    nowMs = Date.now(),
  ): RateLimitDecision {
    const cutoff = nowMs - rule.windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= rule.maxRequests) {
      this.buckets.set(key, active);
      const oldestTs = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldestTs + rule.windowMs - nowMs);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        limit: rule.maxRequests,
      };
    }

    active.push(nowMs);
    this.buckets.set(key, active);

    // Opportunistic prune so memory stays bounded under high traffic
    if (this.buckets.size > 4000) {
      for (const [k, list] of this.buckets.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, rule.maxRequests - active.length),
      retryAfterSec: 0,
      limit: rule.maxRequests,
    };
  }
}
