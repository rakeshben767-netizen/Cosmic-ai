import type {
  CosmicMode,
  CosmicUserProfile,
  SubscriptionEntitlementState,
  SubscriptionPlanId,
  UsageQuotaSnapshot,
} from '../types/cosmic.ts';
import type { StorageLike } from './conversationHistory.ts';

export const FREE_NORMAL_TEXT_LIMIT_MS = 30 * 60 * 1000;
export const FREE_NORMAL_VOICE_LIMIT_MS = 30 * 60 * 1000;
export const FREE_BADMASH_TEXT_LIMIT_COUNT = 15;
export const FREE_BADMASH_VOICE_LIMIT_MS = 15 * 60 * 1000;
export const FREE_LIVE_DATA_DAILY_LIMIT = 5;

export const EXTRA_TIME_PER_AD_MS = 2 * 60 * 1000;
export const MAX_EXTRA_TIME_ADS_NORMAL = 20;
export const MAX_EXTRA_TIME_ADS_BADMASH = 10;

export const USAGE_QUOTA_STORAGE_PREFIX = 'cosmic_daily_usage_quota_v1_';
export const ENTITLEMENT_STORAGE_PREFIX = 'cosmic_verified_entitlement_v1_';
export const CACHED_AUTH_PROFILE_KEY = 'cosmic_cached_auth_profile_v1';

export const OWNER_ADMIN_EMAIL = 'rakeshben35@gmail.com';
export const DAILY_LIMIT_REACHED_MESSAGE =
  'Your limit is over. Upgrade to Cosmic Pro to remove ads and get unlimited access.';

export function isOwnerAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === OWNER_ADMIN_EMAIL;
}

let trustedClockOffsetMs = 0;

export function setTrustedClockOffset(serverNowMs: number, clientNowMs = Date.now()): void {
  if (!Number.isFinite(serverNowMs) || serverNowMs <= 0) return;
  const delta = serverNowMs - clientNowMs;
  // Ignore tiny network jitter under 15s; adopt offset if device clock differs noticeably
  trustedClockOffsetMs = Math.abs(delta) > 15_000 ? delta : 0;
}

export function getTrustedNowMs(): number {
  return Date.now() + trustedClockOffsetMs;
}

export interface SubscriptionPlanSpec {
  id: SubscriptionPlanId;
  title: string;
  badge?: string;
  durationDays: number;
  priceInr: number;
  priceUsd: string;
  inrLabel: string;
  perMonthNote: string;
  description: string;
}

export const SUBSCRIPTION_PLANS: SubscriptionPlanSpec[] = [
  {
    id: 'cosmic_pro_weekly_49',
    title: '7-Day Starter Pass',
    durationDays: 7,
    priceInr: 49,
    priceUsd: '$0.99',
    inrLabel: '₹49 / 7 days',
    perMonthNote: 'Low-risk trial pass',
    description: 'Try full ad-free Cosmic Pro with unlimited voice & Badmash mode for 7 days.',
  },
  {
    id: 'cosmic_pro_monthly_149',
    title: 'Monthly Pro Plan',
    badge: 'Recommended',
    durationDays: 30,
    priceInr: 149,
    priceUsd: '$2.99',
    inrLabel: '₹149 / month',
    perMonthNote: '$2.99/mo Global',
    description: 'Ad-free instant Cosmic Ball voice, unlimited chat, and all Pro customization.',
  },
  {
    id: 'cosmic_pro_quarterly_299',
    title: 'Quarterly Plan (3 Months)',
    badge: 'Save 33%',
    durationDays: 90,
    priceInr: 299,
    priceUsd: '$5.99',
    inrLabel: '₹299 / 3 months',
    perMonthNote: '~₹100/month effective',
    description: 'Three months of uninterrupted Pro speed, unlimited queries, and cloud memory.',
  },
  {
    id: 'cosmic_pro_yearly_999',
    title: 'Yearly Pro Plan',
    badge: 'Best Value',
    durationDays: 365,
    priceInr: 999,
    priceUsd: '$19.99',
    inrLabel: '₹999 / year',
    perMonthNote: '~₹83/month · $19.99/yr',
    description: 'Maximum savings for daily users with year-round Priority Engine & full exports.',
  },
];

export const SUBSCRIPTION_PERKS: Array<{ title: string; detail: string }> = [
  {
    title: '100% Ad-Free & Instant Power On',
    detail: 'All app-open, Power On, and periodic ads removed — Cosmic starts in 1 second.',
  },
  {
    title: 'Unlimited Voice & Text Sessions',
    detail: 'Removes daily Normal and Badmash free limits for non-stop unlimited chat and voice.',
  },
  {
    title: 'Priority Fast & Smart Engine',
    detail: 'Dedicated low-latency live voice channel with faster, sharper bilingual responses.',
  },
  {
    title: 'Unlimited Live Data Queries',
    detail: 'Gold/silver rates, IPL live updates, weather, stocks, and breaking news without daily caps.',
  },
  {
    title: 'All Pro Modes & Customization Unlocked',
    detail: 'Extreme Badmash Roaster, Custom Rap Battles, Personalized Shayari, and Badmash Mode controls.',
  },
  {
    title: 'Cloud Memory & .TXT Chat Export',
    detail: 'Cross-device synced conversation memory plus unlimited .txt transcript exports.',
  },
];

export function isValidSubscriptionPlanId(value: unknown): value is SubscriptionPlanId {
  return SUBSCRIPTION_PLANS.some((p) => p.id === value);
}

export function getSubscriptionPlanById(planId: SubscriptionPlanId): SubscriptionPlanSpec {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId) ?? SUBSCRIPTION_PLANS[1];
}

export function createFreeEntitlementState(): SubscriptionEntitlementState {
  return {
    isPremium: false,
    planId: null,
    status: 'free',
    expiresAt: null,
    source: 'none',
    verifiedAt: null,
    entitlementToken: null,
  };
}

export function isEntitlementCurrentlyActive(
  entitlement: SubscriptionEntitlementState | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!entitlement || !entitlement.isPremium || entitlement.status !== 'active') {
    return false;
  }
  if (typeof entitlement.expiresAt === 'number' && entitlement.expiresAt <= nowMs) {
    return false;
  }
  return Boolean(entitlement.entitlementToken);
}

export function formatLocalDateKey(nowMs = getTrustedNowMs()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDefaultUsageQuota(nowMs = getTrustedNowMs()): UsageQuotaSnapshot {
  return {
    dateKey: formatLocalDateKey(nowMs),
    normalTextMs: 0,
    normalVoiceMs: 0,
    badmashTextCount: 0,
    badmashVoiceMs: 0,
    liveSearchCount: 0,
    normalBonusAdsCount: 0,
    badmashBonusAdsCount: 0,
    badmashTextBonusUntilMs: 0,
    updatedAt: nowMs,
  };
}

export function sanitizeUsageQuota(
  raw: unknown,
  nowMs = getTrustedNowMs(),
): UsageQuotaSnapshot {
  const todayKey = formatLocalDateKey(nowMs);
  if (!raw || typeof raw !== 'object') {
    return createDefaultUsageQuota(nowMs);
  }
  const c = raw as Partial<UsageQuotaSnapshot>;
  if (c.dateKey !== todayKey) {
    return createDefaultUsageQuota(nowMs);
  }
  const clampNum = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return {
    dateKey: todayKey,
    normalTextMs: clampNum(c.normalTextMs),
    normalVoiceMs: clampNum(c.normalVoiceMs),
    badmashTextCount: clampNum(c.badmashTextCount),
    badmashVoiceMs: clampNum(c.badmashVoiceMs),
    liveSearchCount: clampNum(c.liveSearchCount),
    normalBonusAdsCount: Math.min(MAX_EXTRA_TIME_ADS_NORMAL, clampNum(c.normalBonusAdsCount)),
    badmashBonusAdsCount: Math.min(MAX_EXTRA_TIME_ADS_BADMASH, clampNum(c.badmashBonusAdsCount)),
    badmashTextBonusUntilMs: Math.min(9_999_999_999_999, clampNum(c.badmashTextBonusUntilMs)),
    updatedAt: typeof c.updatedAt === 'number' && Number.isFinite(c.updatedAt) ? c.updatedAt : nowMs,
  };
}

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadUserUsageQuota(
  uid: string,
  nowMs = getTrustedNowMs(),
  storage?: StorageLike | null,
): UsageQuotaSnapshot {
  const store = resolveStorage(storage);
  if (!store || !uid) return createDefaultUsageQuota(nowMs);
  try {
    const raw = store.getItem(`${USAGE_QUOTA_STORAGE_PREFIX}${uid}`);
    if (!raw) return createDefaultUsageQuota(nowMs);
    return sanitizeUsageQuota(JSON.parse(raw), nowMs);
  } catch {
    return createDefaultUsageQuota(nowMs);
  }
}

export function saveUserUsageQuota(
  uid: string,
  quota: UsageQuotaSnapshot,
  storage?: StorageLike | null,
): UsageQuotaSnapshot {
  const sanitized = sanitizeUsageQuota(quota, Math.max(quota.updatedAt, getTrustedNowMs()));
  const store = resolveStorage(storage);
  if (store && uid) {
    try {
      store.setItem(`${USAGE_QUOTA_STORAGE_PREFIX}${uid}`, JSON.stringify(sanitized));
    } catch {
      // ignore storage quota errors
    }
  }
  return sanitized;
}

export function mergeUsageQuotas(
  a: UsageQuotaSnapshot | null | undefined,
  b: UsageQuotaSnapshot | null | undefined,
  nowMs = getTrustedNowMs(),
): UsageQuotaSnapshot {
  const sa = sanitizeUsageQuota(a, nowMs);
  const sb = sanitizeUsageQuota(b, nowMs);
  return {
    dateKey: sa.dateKey,
    normalTextMs: Math.max(sa.normalTextMs, sb.normalTextMs),
    normalVoiceMs: Math.max(sa.normalVoiceMs, sb.normalVoiceMs),
    badmashTextCount: Math.max(sa.badmashTextCount, sb.badmashTextCount),
    badmashVoiceMs: Math.max(sa.badmashVoiceMs, sb.badmashVoiceMs),
    liveSearchCount: Math.max(sa.liveSearchCount, sb.liveSearchCount),
    normalBonusAdsCount: Math.min(
      MAX_EXTRA_TIME_ADS_NORMAL,
      Math.max(sa.normalBonusAdsCount, sb.normalBonusAdsCount),
    ),
    badmashBonusAdsCount: Math.min(
      MAX_EXTRA_TIME_ADS_BADMASH,
      Math.max(sa.badmashBonusAdsCount, sb.badmashBonusAdsCount),
    ),
    badmashTextBonusUntilMs: Math.max(sa.badmashTextBonusUntilMs, sb.badmashTextBonusUntilMs),
    updatedAt: Math.max(sa.updatedAt, sb.updatedAt, nowMs),
  };
}

export function loadCachedAuthProfile(
  storage?: StorageLike | null,
): CosmicUserProfile | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(CACHED_AUTH_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CosmicUserProfile>;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid.trim()) {
      return null;
    }
    return {
      uid: parsed.uid,
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName.trim()
          : 'Cosmic User',
      email: typeof parsed.email === 'string' ? parsed.email : null,
      phoneNumber: typeof parsed.phoneNumber === 'string' ? parsed.phoneNumber : null,
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : null,
      provider:
        parsed.provider === 'google' ||
        parsed.provider === 'email' ||
        parsed.provider === 'phone'
          ? parsed.provider
          : 'unknown',
      subscriptionTier: parsed.subscriptionTier === 'pro' ? 'pro' : 'free',
      ageAcknowledged15Plus: Boolean(parsed.ageAcknowledged15Plus),
    };
  } catch {
    return null;
  }
}

export function saveCachedAuthProfile(
  profile: CosmicUserProfile | null,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    if (!profile) {
      store.removeItem(CACHED_AUTH_PROFILE_KEY);
    } else {
      store.setItem(CACHED_AUTH_PROFILE_KEY, JSON.stringify(profile));
    }
  } catch {
    // ignore storage errors
  }
}

export function loadStoredEntitlement(
  uid: string,
  nowMs = Date.now(),
  storage?: StorageLike | null,
): SubscriptionEntitlementState {
  const store = resolveStorage(storage);
  if (!store || !uid) return createFreeEntitlementState();
  try {
    const raw = store.getItem(`${ENTITLEMENT_STORAGE_PREFIX}${uid}`);
    if (!raw) return createFreeEntitlementState();
    const parsed = JSON.parse(raw) as Partial<SubscriptionEntitlementState>;
    const normalized: SubscriptionEntitlementState = {
      isPremium: Boolean(parsed.isPremium),
      planId: isValidSubscriptionPlanId(parsed.planId) ? parsed.planId : null,
      status: parsed.status === 'active' ? 'active' : 'free',
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : null,
      source:
        parsed.source === 'google_play' || parsed.source === 'server' ? parsed.source : 'none',
      verifiedAt: typeof parsed.verifiedAt === 'number' ? parsed.verifiedAt : null,
      entitlementToken:
        typeof parsed.entitlementToken === 'string' && parsed.entitlementToken.length > 0
          ? parsed.entitlementToken
          : null,
    };
    return isEntitlementCurrentlyActive(normalized, nowMs)
      ? normalized
      : createFreeEntitlementState();
  } catch {
    return createFreeEntitlementState();
  }
}

export function saveStoredEntitlement(
  uid: string,
  entitlement: SubscriptionEntitlementState,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store || !uid) return;
  try {
    if (!entitlement.isPremium) {
      store.removeItem(`${ENTITLEMENT_STORAGE_PREFIX}${uid}`);
    } else {
      store.setItem(`${ENTITLEMENT_STORAGE_PREFIX}${uid}`, JSON.stringify(entitlement));
    }
  } catch {
    // ignore storage errors
  }
}

export function getMaxExtraTimeAdsForMode(mode: CosmicMode): number {
  return mode === 'badmash' ? MAX_EXTRA_TIME_ADS_BADMASH : MAX_EXTRA_TIME_ADS_NORMAL;
}

export function getExtraTimeAdStatus(
  quota: UsageQuotaSnapshot,
  mode: CosmicMode,
  isPremium: boolean,
): {
  allowed: boolean;
  usedCount: number;
  maxCount: number;
  remainingCount: number;
  bonusMinutesGranted: number;
} {
  const maxCount = getMaxExtraTimeAdsForMode(mode);
  if (isPremium) {
    return {
      allowed: false,
      usedCount: 0,
      maxCount,
      remainingCount: 0,
      bonusMinutesGranted: 0,
    };
  }
  const rawUsed = mode === 'badmash' ? quota.badmashBonusAdsCount : quota.normalBonusAdsCount;
  const usedCount = Math.min(maxCount, Math.max(0, Math.floor(rawUsed || 0)));
  const remainingCount = Math.max(0, maxCount - usedCount);
  return {
    allowed: remainingCount > 0,
    usedCount,
    maxCount,
    remainingCount,
    bonusMinutesGranted: usedCount * 2,
  };
}

export function applyExtraTimeAdReward(
  quota: UsageQuotaSnapshot,
  mode: CosmicMode,
  nowMs = getTrustedNowMs(),
): {
  granted: boolean;
  quota: UsageQuotaSnapshot;
  status: ReturnType<typeof getExtraTimeAdStatus>;
} {
  const base = sanitizeUsageQuota(quota, nowMs);
  const currentStatus = getExtraTimeAdStatus(base, mode, false);
  if (!currentStatus.allowed) {
    return {
      granted: false,
      quota: base,
      status: currentStatus,
    };
  }

  const nextQuota: UsageQuotaSnapshot =
    mode === 'badmash'
      ? {
          ...base,
          badmashBonusAdsCount: Math.min(
            MAX_EXTRA_TIME_ADS_BADMASH,
            base.badmashBonusAdsCount + 1,
          ),
          badmashTextBonusUntilMs:
            Math.max(nowMs, base.badmashTextBonusUntilMs) + EXTRA_TIME_PER_AD_MS,
          updatedAt: nowMs,
        }
      : {
          ...base,
          normalBonusAdsCount: Math.min(
            MAX_EXTRA_TIME_ADS_NORMAL,
            base.normalBonusAdsCount + 1,
          ),
          updatedAt: nowMs,
        };

  return {
    granted: true,
    quota: nextQuota,
    status: getExtraTimeAdStatus(nextQuota, mode, false),
  };
}

export function getMsUntilDailyReset(nowMs = getTrustedNowMs()): number {
  const d = new Date(nowMs);
  const nextMidnight = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + 1,
    0,
    0,
    0,
    0,
  ).getTime();
  return Math.max(0, nextMidnight - nowMs);
}

export function formatResetCountdown(nowMs = getTrustedNowMs()): string {
  const ms = getMsUntilDailyReset(nowMs);
  const totalMin = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours <= 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function canUseTextMessage(
  quota: UsageQuotaSnapshot,
  mode: CosmicMode,
  isPremium: boolean,
  nowMs = getTrustedNowMs(),
): {
  allowed: boolean;
  reason?: string;
  remainingLabel: string;
} {
  if (isPremium) {
    return { allowed: true, remainingLabel: 'Unlimited (Pro)' };
  }

  if (mode === 'badmash') {
    const remaining = Math.max(0, FREE_BADMASH_TEXT_LIMIT_COUNT - quota.badmashTextCount);
    const hasBonusWindow = (quota.badmashTextBonusUntilMs || 0) > nowMs;
    if (remaining <= 0 && !hasBonusWindow) {
      return {
        allowed: false,
        reason: DAILY_LIMIT_REACHED_MESSAGE,
        remainingLabel: 'Limit over',
      };
    }
    return {
      allowed: true,
      remainingLabel: 'Active',
    };
  }

  const normalBonusMs =
    Math.min(MAX_EXTRA_TIME_ADS_NORMAL, Math.max(0, quota.normalBonusAdsCount || 0)) *
    EXTRA_TIME_PER_AD_MS;
  const remainingMs = Math.max(0, FREE_NORMAL_TEXT_LIMIT_MS + normalBonusMs - quota.normalTextMs);
  if (remainingMs <= 0) {
    return {
      allowed: false,
      reason: DAILY_LIMIT_REACHED_MESSAGE,
      remainingLabel: 'Limit over',
    };
  }
  return {
    allowed: true,
    remainingLabel: 'Active',
  };
}

export function canUseVoiceSession(
  quota: UsageQuotaSnapshot,
  mode: CosmicMode,
  isPremium: boolean,
): {
  allowed: boolean;
  reason?: string;
  remainingMs: number;
  limitMs: number;
} {
  if (isPremium) {
    return {
      allowed: true,
      remainingMs: Number.MAX_SAFE_INTEGER,
      limitMs: Number.MAX_SAFE_INTEGER,
    };
  }

  const baseLimitMs =
    mode === 'badmash' ? FREE_BADMASH_VOICE_LIMIT_MS : FREE_NORMAL_VOICE_LIMIT_MS;
  const bonusAds =
    mode === 'badmash'
      ? Math.min(MAX_EXTRA_TIME_ADS_BADMASH, Math.max(0, quota.badmashBonusAdsCount || 0))
      : Math.min(MAX_EXTRA_TIME_ADS_NORMAL, Math.max(0, quota.normalBonusAdsCount || 0));
  const limitMs = baseLimitMs + bonusAds * EXTRA_TIME_PER_AD_MS;
  const usedMs = mode === 'badmash' ? quota.badmashVoiceMs : quota.normalVoiceMs;
  const remainingMs = Math.max(0, limitMs - usedMs);

  if (remainingMs <= 0) {
    return {
      allowed: false,
      reason: DAILY_LIMIT_REACHED_MESSAGE,
      remainingMs: 0,
      limitMs,
    };
  }

  return {
    allowed: true,
    remainingMs,
    limitMs,
  };
}

export function canUseLiveKnowledge(
  quota: UsageQuotaSnapshot,
  isPremium: boolean,
): {
  allowed: boolean;
  remainingCount: number;
  reason?: string;
} {
  if (isPremium) {
    return { allowed: true, remainingCount: Number.MAX_SAFE_INTEGER };
  }
  const remaining = Math.max(0, FREE_LIVE_DATA_DAILY_LIMIT - quota.liveSearchCount);
  if (remaining <= 0) {
    return {
      allowed: false,
      remainingCount: 0,
      reason: DAILY_LIMIT_REACHED_MESSAGE,
    };
  }
  return { allowed: true, remainingCount: remaining };
}

export function addQuotaUsage(
  quota: UsageQuotaSnapshot,
  update: {
    normalTextDeltaMs?: number;
    normalVoiceDeltaMs?: number;
    badmashTextDelta?: number;
    badmashVoiceDeltaMs?: number;
    liveSearchDelta?: number;
  },
  nowMs = Date.now(),
): UsageQuotaSnapshot {
  const base = sanitizeUsageQuota(quota, nowMs);
  return {
    dateKey: base.dateKey,
    normalTextMs: base.normalTextMs + Math.max(0, Math.floor(update.normalTextDeltaMs ?? 0)),
    normalVoiceMs: base.normalVoiceMs + Math.max(0, Math.floor(update.normalVoiceDeltaMs ?? 0)),
    badmashTextCount: base.badmashTextCount + Math.max(0, Math.floor(update.badmashTextDelta ?? 0)),
    badmashVoiceMs: base.badmashVoiceMs + Math.max(0, Math.floor(update.badmashVoiceDeltaMs ?? 0)),
    liveSearchCount: base.liveSearchCount + Math.max(0, Math.floor(update.liveSearchDelta ?? 0)),
    normalBonusAdsCount: base.normalBonusAdsCount,
    badmashBonusAdsCount: base.badmashBonusAdsCount,
    badmashTextBonusUntilMs: base.badmashTextBonusUntilMs,
    updatedAt: nowMs,
  };
}
