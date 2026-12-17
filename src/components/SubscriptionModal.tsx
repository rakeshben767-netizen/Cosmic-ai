import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Tv,
  X,
} from 'lucide-react';
import type {
  CosmicFeaturesConfig,
  CosmicMode,
  SubscriptionEntitlementState,
  SubscriptionPlanId,
  UsageQuotaSnapshot,
} from '../types/cosmic.ts';
import {
  formatResetCountdown,
  getExtraTimeAdStatus,
  getSubscriptionPlanById,
  SUBSCRIPTION_PERKS,
  SUBSCRIPTION_PLANS,
} from '../utils/subscriptionEntitlements.ts';

interface SubscriptionModalProps {
  open: boolean;
  mode: CosmicMode;
  usageQuota: UsageQuotaSnapshot;
  entitlement: SubscriptionEntitlementState;
  isPremium: boolean;
  features: CosmicFeaturesConfig;
  upgradeReason: string | null;
  billingBusy: boolean;
  billingStatusMessage: string | null;
  billingErrorMessage: string | null;
  extraTimeAdBusy: boolean;
  extraTimeStatusMessage: string | null;
  extraTimeErrorMessage: string | null;
  hasNativePlayBilling: boolean;
  onClose: () => void;
  onPurchasePlan: (planId: SubscriptionPlanId) => Promise<void>;
  onRestorePurchases: () => Promise<void>;
  onWatchAdForExtraTime: (targetMode: CosmicMode) => void;
  onUpdateFeatures: (patch: Partial<CosmicFeaturesConfig>) => void;
}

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
  mode,
  usageQuota,
  entitlement,
  isPremium,
  features,
  upgradeReason,
  billingBusy,
  billingStatusMessage,
  billingErrorMessage,
  extraTimeAdBusy,
  extraTimeStatusMessage,
  extraTimeErrorMessage,
  hasNativePlayBilling,
  onClose,
  onPurchasePlan,
  onRestorePurchases,
  onWatchAdForExtraTime,
  onUpdateFeatures,
}: SubscriptionModalProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlanId>(
    'cosmic_pro_monthly_149',
  );

  if (!open) return null;

  const selectedPlan = getSubscriptionPlanById(selectedPlanId);
  const normalExtraStatus = getExtraTimeAdStatus(usageQuota, 'normal', isPremium);
  const badmashExtraStatus = getExtraTimeAdStatus(usageQuota, 'badmash', isPremium);
  const activeExtraStatus = mode === 'badmash' ? badmashExtraStatus : normalExtraStatus;
  const resetInLabel = formatResetCountdown();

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

              {/* Google Play Billing Actions + Watch Ads for +2 Min Option Below */}
              {!isPremium && (
                <div className="space-y-3 pt-1">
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

                  {/* Watch Ads Option Below Upgrade */}
                  <div
                    data-testid="watch-ads-extra-time-card"
                    className="rounded-xl border border-cyan-400/30 bg-[#0b1528] p-3.5 shadow-inner"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Tv className="h-4 w-4 text-cyan-300" />
                        <span className="text-xs font-extrabold tracking-wide text-white uppercase">
                          You want more time? So watch ads
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-cyan-200/90">
                        <Clock className="h-3 w-3" />
                        24h reset in {resetInLabel}
                      </span>
                    </div>

                    <p className="mt-1.5 text-[11px] leading-snug text-slate-300">
                      Watch 1 ad to unlock <strong className="text-cyan-200">+2 minutes</strong>.
                      Separate daily limits: <strong className="text-sky-200">Normal {normalExtraStatus.remainingCount}/20 left</strong> ·{' '}
                      <strong className="text-rose-200">Badmash {badmashExtraStatus.remainingCount}/10 left</strong>. Fresh access resets after 24h.
                    </p>

                    {extraTimeStatusMessage && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-100">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                        <span>{extraTimeStatusMessage}</span>
                      </div>
                    )}

                    {extraTimeErrorMessage && (
                      <div className="mt-2 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 text-[11px] text-red-200">
                        {extraTimeErrorMessage}
                      </div>
                    )}

                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={extraTimeAdBusy || !normalExtraStatus.allowed}
                        onClick={() => onWatchAdForExtraTime('normal')}
                        data-testid="watch-ad-normal-button"
                        className={`flex min-h-[42px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
                          mode === 'normal'
                            ? 'border-sky-400/70 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30'
                            : 'border-white/15 bg-white/5 text-slate-200 hover:border-sky-400/40'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          {extraTimeAdBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
                          ) : (
                            <Tv className="h-3.5 w-3.5 text-sky-300" />
                          )}
                          <span>Normal +2 min</span>
                        </span>
                        <span className="font-mono text-[10px] text-sky-200">
                          {normalExtraStatus.allowed
                            ? `${normalExtraStatus.remainingCount}/20 left`
                            : 'Wait 24h'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={extraTimeAdBusy || !badmashExtraStatus.allowed}
                        onClick={() => onWatchAdForExtraTime('badmash')}
                        data-testid="watch-ad-badmash-button"
                        className={`flex min-h-[42px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
                          mode === 'badmash'
                            ? 'border-rose-400/70 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                            : 'border-white/15 bg-white/5 text-slate-200 hover:border-rose-400/40'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          {extraTimeAdBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-300" />
                          ) : (
                            <Tv className="h-3.5 w-3.5 text-rose-300" />
                          )}
                          <span>Badmash +2 min</span>
                        </span>
                        <span className="font-mono text-[10px] text-rose-200">
                          {badmashExtraStatus.allowed
                            ? `${badmashExtraStatus.remainingCount}/10 left`
                            : 'Wait 24h'}
                        </span>
                      </button>
                    </div>

                    {!activeExtraStatus.allowed && (
                      <p className="mt-2 font-mono text-[10px] text-amber-200/90">
                        {mode === 'badmash' ? 'Badmash' : 'Normal'} mode watch-ad chances finished
                        for today. Fresh access resets after 24h ({resetInLabel}), or upgrade above.
                      </p>
                    )}
                  </div>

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
                  Pro Modes &amp; Customization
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
          </section>
        </div>
      </div>
    </div>
  );
}
