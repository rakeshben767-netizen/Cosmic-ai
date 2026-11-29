import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Crown,
  Gauge,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CosmicFeaturesConfig,
  RapBattleStyle,
  SubscriptionEntitlementState,
  SubscriptionPlanId,
  UsageQuotaSnapshot,
} from '../types/cosmic.ts';
import {
  clampSpeechRate,
  DEFAULT_SPEECH_RATE,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
} from '../utils/pcmAudio.ts';
import {
  FREE_BADMASH_TEXT_LIMIT_COUNT,
  FREE_BADMASH_VOICE_LIMIT_MS,
  FREE_LIVE_DATA_DAILY_LIMIT,
  FREE_NORMAL_TEXT_LIMIT_MS,
  FREE_NORMAL_VOICE_LIMIT_MS,
  getSubscriptionPlanById,
  SUBSCRIPTION_PERKS,
  SUBSCRIPTION_PLANS,
} from '../utils/subscriptionEntitlements.ts';

interface SubscriptionModalProps {
  open: boolean;
  entitlement: SubscriptionEntitlementState;
  isPremium: boolean;
  usageQuota: UsageQuotaSnapshot;
  features: CosmicFeaturesConfig;
  upgradeReason: string | null;
  billingBusy: boolean;
  billingStatusMessage: string | null;
  billingErrorMessage: string | null;
  hasNativePlayBilling: boolean;
  onClose: () => void;
  onPurchasePlan: (planId: SubscriptionPlanId) => Promise<void>;
  onRestorePurchases: () => Promise<void>;
  onUpdateFeatures: (patch: Partial<CosmicFeaturesConfig>) => void;
}

function formatDurationUsed(usedMs: number, limitMs: number): string {
  const usedMin = Math.floor(usedMs / 60_000);
  const limitMin = Math.round(limitMs / 60_000);
  return `${usedMin}m / ${limitMin}m`;
}

const RAP_STYLES: Array<{ value: RapBattleStyle; label: string }> = [
  { value: 'tapori', label: 'Mumbai Tapori' },
  { value: 'comedy', label: 'Comedy' },
  { value: 'attitude', label: 'Swag Attitude' },
  { value: 'freestyle', label: 'Freestyle' },
  { value: 'friendly', label: 'Friendly' },
];

const PRO_CUSTOM_TOGGLES: Array<{
  key: Exclude<keyof CosmicFeaturesConfig, 'rapBattleStyle' | 'speechRate'>;
  label: string;
}> = [
  { key: 'roastBattle', label: 'Extreme Badmash Roaster' },
  { key: 'rapBattle', label: 'Custom Rap Battles' },
  { key: 'customShayari', label: 'Personalized Shayari' },
  { key: 'memeCommentary', label: 'Meme Commentary' },
  { key: 'motivationalTapori', label: 'Tapori Motivation' },
  { key: 'newsCommentary', label: 'Witty News Takes' },
  { key: 'customSlang', label: 'Hinglish Slang Vibe' },
];

export function SubscriptionModal({
  open,
  entitlement,
  isPremium,
  usageQuota,
  features,
  upgradeReason,
  billingBusy,
  billingStatusMessage,
  billingErrorMessage,
  hasNativePlayBilling,
  onClose,
  onPurchasePlan,
  onRestorePurchases,
  onUpdateFeatures,
}: SubscriptionModalProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(
    'cosmic_pro_monthly_149',
  );

  if (!open) return null;

  const selectedPlan = getSubscriptionPlanById(selectedPlanId);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cosmic Pro Subscription and Limits"
      data-testid="subscription-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-3 py-4 backdrop-blur-sm sm:px-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-400/25 bg-[#0b101d] text-slate-100 shadow-[0_0_50px_rgba(245,158,11,0.16)]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0e1526] px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold tracking-wide text-white uppercase sm:text-base">
                {isPremium ? 'Cosmic Pro Active' : 'Upgrade to Cosmic Pro'}
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                {isPremium && entitlement.planId
                  ? `Active Plan: ${getSubscriptionPlanById(entitlement.planId).title}`
                  : '100% Ad-Free · Instant Power On · Unlimited Voice & Chat'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close subscription modal"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 transition-colors hover:border-white/30 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="cosmic-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {upgradeReason && (
            <div
              role="alert"
              data-testid="subscription-upgrade-reason"
              className="rounded-xl border border-amber-400/45 bg-amber-500/15 px-3.5 py-2.5 text-xs font-medium text-amber-100"
            >
              {upgradeReason}
            </div>
          )}

          {billingStatusMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-100">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              <span>{billingStatusMessage}</span>
            </div>
          )}

          {billingErrorMessage && (
            <div className="rounded-xl border border-red-500/45 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
              {billingErrorMessage}
            </div>
          )}

          {/* Daily Quota Overview */}
          <section className="rounded-xl border border-white/10 bg-[#090d18] p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold tracking-wider text-slate-200 uppercase">
                {isPremium ? 'Your Unlimited Pro Access' : "Today's Free Usage Limits"}
              </h3>
              <span className="font-mono text-[11px] text-slate-400">
                {isPremium ? 'All caps removed' : 'Ads: 4m Normal / 3m Badmash'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <div className="text-[11px] text-slate-400">Normal Text</div>
                <div className="mt-0.5 font-mono font-semibold text-sky-200">
                  {isPremium ? 'Unlimited' : formatDurationUsed(usageQuota.normalTextMs, FREE_NORMAL_TEXT_LIMIT_MS)}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <div className="text-[11px] text-slate-400">Normal Voice</div>
                <div className="mt-0.5 font-mono font-semibold text-sky-200">
                  {isPremium ? 'Unlimited' : formatDurationUsed(usageQuota.normalVoiceMs, FREE_NORMAL_VOICE_LIMIT_MS)}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <div className="text-[11px] text-slate-400">Badmash Text</div>
                <div className="mt-0.5 font-mono font-semibold text-rose-200">
                  {isPremium
                    ? 'Unlimited'
                    : `${usageQuota.badmashTextCount} / ${FREE_BADMASH_TEXT_LIMIT_COUNT} msgs`}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <div className="text-[11px] text-slate-400">Badmash Voice</div>
                <div className="mt-0.5 font-mono font-semibold text-rose-200">
                  {isPremium ? 'Unlimited' : formatDurationUsed(usageQuota.badmashVoiceMs, FREE_BADMASH_VOICE_LIMIT_MS)}
                </div>
              </div>
              <div className="col-span-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 sm:col-span-1">
                <div className="text-[11px] text-slate-400">Live Data</div>
                <div className="mt-0.5 font-mono font-semibold text-emerald-200">
                  {isPremium
                    ? 'Unlimited'
                    : `${usageQuota.liveSearchCount} / ${FREE_LIVE_DATA_DAILY_LIMIT}`}
                </div>
              </div>
            </div>
          </section>

          {/* Plans + Benefits Two-Column Grid on Desktop */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Plans Selector */}
            <section className="space-y-2.5 lg:col-span-7">
              <h3 className="text-xs font-bold tracking-wider text-slate-200 uppercase">
                Choose Your Cosmic Pro Plan
              </h3>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {SUBSCRIPTION_PLANS.map((plan) => {
                  const selected = selectedPlanId === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      data-testid={`plan-card-${plan.id}`}
                      className={`flex min-h-[116px] flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                        selected
                          ? 'border-amber-400 bg-gradient-to-br from-amber-500/20 to-orange-500/10 shadow-[0_0_24px_rgba(245,158,11,0.18)]'
                          : 'border-white/12 bg-[#0e1526] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-white">{plan.title}</span>
                        {plan.badge && (
                          <span className="shrink-0 rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                            {plan.badge}
                          </span>
                        )}
                      </div>

                      <div className="my-2">
                        <div className="text-lg font-extrabold text-amber-200">{plan.inrLabel}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {plan.perMonthNote} · {plan.priceUsd}
                        </div>
                      </div>

                      <p className="text-[11px] leading-snug text-slate-300">{plan.description}</p>
                    </button>
                  );
                })}
              </div>

              {/* Google Play Billing Actions */}
              {!isPremium && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={billingBusy}
                    onClick={() => void onPurchasePlan(selectedPlan.id)}
                    data-testid="subscribe-play-button"
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-lg transition-transform hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
                  >
                    {billingBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Crown className="h-4 w-4" />
                    )}
                    <span>
                      Continue with Google Play — {selectedPlan.inrLabel}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <button
                      type="button"
                      disabled={billingBusy}
                      onClick={() => void onRestorePurchases()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 text-sky-300 hover:text-sky-200 disabled:opacity-60"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Restore Google Play Purchase</span>
                    </button>

                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      {hasNativePlayBilling
                        ? 'Google Play Billing Ready'
                        : 'Verified via Google Play Android App'}
                    </span>
                  </div>
                </div>
              )}
            </section>

            {/* 6 Cosmic Pro Perks */}
            <section className="space-y-2.5 lg:col-span-5">
              <h3 className="text-xs font-bold tracking-wider text-slate-200 uppercase">
                What Cosmic Pro Unlocks
              </h3>
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#090d18] p-3.5">
                {SUBSCRIPTION_PERKS.map((perk) => (
                  <div key={perk.title} className="flex items-start gap-2.5 text-xs">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                      <Check className="h-3 w-3" />
                    </span>
                    <div>
                      <div className="font-semibold text-white">{perk.title}</div>
                      <div className="text-[11px] leading-snug text-slate-400">{perk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Pro Modes & Speech Customization Studio */}
          <section className="rounded-xl border border-white/10 bg-[#090d18] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-sky-400" />
                <h3 className="text-xs font-bold tracking-wider text-white uppercase">
                  Pro Modes &amp; Voice Controls
                </h3>
              </div>
              {!isPremium && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                  <Lock className="h-3 w-3" />
                  Unlocked with Cosmic Pro
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PRO_CUSTOM_TOGGLES.map((item) => {
                const enabled = features[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={!isPremium}
                    onClick={() => onUpdateFeatures({ [item.key]: !enabled })}
                    className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-colors disabled:opacity-65 ${
                      enabled && isPremium
                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                        : 'border-white/10 bg-white/[0.03] text-slate-300'
                    }`}
                  >
                    <span className="font-medium">{item.label}</span>
                    <span className="font-mono text-[10px] uppercase">
                      {isPremium ? (enabled ? 'ON' : 'OFF') : 'PRO'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Rap Battle Style + Speech Speed */}
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/10 pt-3.5 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Sparkles className="h-3.5 w-3.5 text-rose-400" />
                  <span>Rap Battle Style</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RAP_STYLES.map((style) => {
                    const active = features.rapBattleStyle === style.value;
                    return (
                      <button
                        key={style.value}
                        type="button"
                        disabled={!isPremium}
                        onClick={() => onUpdateFeatures({ rapBattleStyle: style.value })}
                        className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                          active
                            ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                            : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {style.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <Gauge className="h-3.5 w-3.5 text-sky-400" />
                    <span>Speech Speed</span>
                  </span>
                  <span className="font-mono text-sky-300">
                    {features.speechRate.toFixed(2)}x
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    disabled={!isPremium}
                    min={MIN_SPEECH_RATE}
                    max={MAX_SPEECH_RATE}
                    step={0.05}
                    value={features.speechRate}
                    onChange={(e) =>
                      onUpdateFeatures({ speechRate: clampSpeechRate(Number(e.target.value)) })
                    }
                    className="h-2 flex-1 cursor-pointer accent-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                  {isPremium && features.speechRate !== DEFAULT_SPEECH_RATE && (
                    <button
                      type="button"
                      onClick={() => onUpdateFeatures({ speechRate: DEFAULT_SPEECH_RATE })}
                      className="min-h-[32px] rounded-lg border border-white/15 px-2 text-[11px] text-slate-300 hover:text-white"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
