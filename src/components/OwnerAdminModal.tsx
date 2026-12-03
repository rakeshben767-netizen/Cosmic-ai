import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Crown,
  Loader2,
  MailCheck,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tv,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminDashboardStats,
  AdminUserRecord,
  SubscriptionPlanId,
} from '../types/cosmic.ts';
import {
  getSubscriptionPlanById,
  isOwnerAdminEmail,
  SUBSCRIPTION_PLANS,
} from '../utils/subscriptionEntitlements.ts';

type AdminFilterTab = 'all' | 'active' | 'premium' | 'flagged' | 'banned';

interface OwnerAdminModalProps {
  open: boolean;
  ownerEmail: string | null | undefined;
  ownerEmailVerified: boolean;
  stats: AdminDashboardStats;
  users: AdminUserRecord[];
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onLaunchUnlimitedApp: () => void;
  onRefresh: () => Promise<void>;
  onToggleBan: (uid: string, banned: boolean, reason?: string) => Promise<void>;
  onUpdatePlan: (
    uid: string,
    tier: 'free' | 'pro',
    planId?: SubscriptionPlanId | 'owner_unlimited' | null,
  ) => Promise<void>;
  onSendVerificationEmail: () => Promise<void>;
}

function formatLastSeen(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function formatPlanLabel(user: AdminUserRecord): string {
  if (user.activePlanId === 'owner_unlimited' || isOwnerAdminEmail(user.email)) {
    return 'Owner Unlimited (No Ads)';
  }
  if (user.activePlanId) {
    return getSubscriptionPlanById(user.activePlanId).title;
  }
  return user.subscriptionTier === 'pro' ? 'Cosmic Pro' : 'Free Plan';
}

export function OwnerAdminModal({
  open,
  ownerEmail,
  ownerEmailVerified,
  stats,
  users,
  loading,
  error,
  onClose,
  onLaunchUnlimitedApp,
  onRefresh,
  onToggleBan,
  onUpdatePlan,
  onSendVerificationEmail,
}: OwnerAdminModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<AdminFilterTab>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [banDraftUid, setBanDraftUid] = useState<string | null>(null);
  const [banReasonText, setBanReasonText] = useState<string>(
    'Suspended by admin for app tampering or policy violation.',
  );
  const [verificationSending, setVerificationSending] = useState(false);

  useEffect(() => {
    if (open) {
      setActionError(null);
      void onRefresh();
    }
  }, [open, onRefresh]);

  const nowMs = Date.now();
  const onlineNowUsers = useMemo(
    () => users.filter((u) => nowMs - u.lastActiveAtMs <= 10 * 60 * 1000).length,
    [nowMs, users],
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (filterTab === 'active' && nowMs - u.lastActiveAtMs > 24 * 60 * 60 * 1000) {
        return false;
      }
      if (filterTab === 'premium' && u.subscriptionTier !== 'pro' && !u.activePlanId) {
        return false;
      }
      if (filterTab === 'flagged' && !u.deviceTampered) {
        return false;
      }
      if (filterTab === 'banned' && !u.isBanned) {
        return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phoneNumber || '').toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        (u.securityFlag || '').toLowerCase().includes(q) ||
        formatPlanLabel(u).toLowerCase().includes(q)
      );
    });
  }, [filterTab, nowMs, searchQuery, users]);

  if (!open) return null;

  const handleConfirmBan = async (target: AdminUserRecord) => {
    setBusyUid(target.uid);
    setActionError(null);
    setActionFeedback(null);
    try {
      await onToggleBan(target.uid, true, banReasonText);
      setBanDraftUid(null);
      setActionFeedback(`Banned ID ${target.email || target.displayName}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to ban user.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleUnban = async (target: AdminUserRecord) => {
    setBusyUid(target.uid);
    setActionError(null);
    setActionFeedback(null);
    try {
      await onToggleBan(target.uid, false);
      setActionFeedback(`Restored access for ${target.email || target.displayName}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to unban user.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleTogglePlan = async (target: AdminUserRecord) => {
    const nextPro = target.subscriptionTier !== 'pro';
    setBusyUid(target.uid);
    setActionError(null);
    setActionFeedback(null);
    try {
      await onUpdatePlan(
        target.uid,
        nextPro ? 'pro' : 'free',
        nextPro ? SUBSCRIPTION_PLANS[1].id : null,
      );
      setActionFeedback(
        nextPro
          ? `Granted Cosmic Pro to ${target.email || target.displayName}.`
          : `Reverted ${target.email || target.displayName} to Free Plan.`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update user plan.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleSendVerifyEmail = async () => {
    setVerificationSending(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      await onSendVerificationEmail();
      setActionFeedback('Verification email sent to rakeshben35@gmail.com. Check inbox & tap Re-check.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setVerificationSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Owner Admin Panel"
      data-testid="owner-admin-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 px-2.5 py-3 backdrop-blur-sm sm:px-5 sm:py-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#080d1a] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-[#0b1222] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold tracking-wide text-white uppercase sm:text-base">
                Owner Admin Panel
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                {ownerEmail || 'rakeshben35@gmail.com'} ·{' '}
                {ownerEmailVerified ? 'Verified Owner' : 'Email Unverified'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void onRefresh()}
              data-testid="admin-refresh-button"
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-200 transition-colors hover:border-sky-400/50 hover:text-white disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Owner Admin Panel"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 transition-colors hover:border-white/30 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="cosmic-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* Owner Private Ad-Free Unlimited App Card */}
          <section className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-400/30 bg-[#0b1818] p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-emerald-300 uppercase">
                <Sparkles className="h-4 w-4" />
                <span>My Private Cosmic AI Workspace</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-200 sm:text-sm">
                Owner Exclusive Mode active: <strong className="text-white">Zero Ads</strong> and{' '}
                <strong className="text-white">Unlimited AI Text &amp; Live Voice Access</strong>{' '}
                unlocked exclusively for your account.
              </p>
            </div>
            <button
              type="button"
              onClick={onLaunchUnlimitedApp}
              data-testid="owner-launch-unlimited-app"
              className="flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition-colors hover:bg-emerald-400 sm:text-sm"
            >
              <Sparkles className="h-4 w-4" />
              <span>Open My Ad-Free Unlimited AI</span>
            </button>
          </section>

          {/* Email verification notice if owner signed in with unverified email/password */}
          {!ownerEmailVerified && (
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-100 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5">
                <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div>
                  <div className="font-bold">Verify Owner Email to Load Cloud User Records</div>
                  <p className="text-amber-200/85">
                    Sign in via Continue with Google using rakeshben35@gmail.com, or send a
                    verification link below and then tap Refresh.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={verificationSending}
                onClick={() => void handleSendVerifyEmail()}
                className="flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-300/50 bg-amber-400/20 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-400/30 disabled:opacity-60"
              >
                {verificationSending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MailCheck className="h-3.5 w-3.5" />
                )}
                <span>Send Verification Link</span>
              </button>
            </div>
          )}

          {(error || actionError) && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
              {actionError || error}
            </div>
          )}

          {actionFeedback && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-100">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
              <span>{actionFeedback}</span>
            </div>
          )}

          {/* Top KPI Grid */}
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Total Users</span>
                <Users className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {stats.totalUsers}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Active Users</span>
                <Activity className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
                {stats.activeUsers}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {onlineNowUsers} live now (10m)
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Premium Users</span>
                <Crown className="h-4 w-4 text-amber-300" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-amber-200 tabular-nums">
                {stats.premiumUsers}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Total Ads Watched</span>
                <Tv className="h-4 w-4 text-cyan-300" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-cyan-200 tabular-nums">
                {stats.totalAdsWatched}
              </div>
            </div>

            <div className="col-span-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5 sm:col-span-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Hack Flags / Bans</span>
                <ShieldAlert className="h-4 w-4 text-rose-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-rose-300 tabular-nums">
                {stats.flaggedUsers} / {stats.bannedUsers}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                Tamper flagged / Banned
              </div>
            </div>
          </section>

          {/* Search + Filter Controls */}
          <section className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, plan, UID, or tamper flag..."
                className="min-h-[40px] w-full rounded-xl border border-white/12 bg-[#0c1220] pr-3 pl-9 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#0c1220] p-1">
              {(
                [
                  { id: 'all', label: `All (${users.length})` },
                  { id: 'flagged', label: `Hackers (${stats.flaggedUsers})` },
                  { id: 'active', label: `Active (${stats.activeUsers})` },
                  { id: 'premium', label: `Premium (${stats.premiumUsers})` },
                  { id: 'banned', label: `Banned (${stats.bannedUsers})` },
                ] as Array<{ id: AdminFilterTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    filterTab === tab.id
                      ? tab.id === 'flagged'
                        ? 'bg-red-600 text-white'
                        : 'bg-sky-500/25 text-sky-100'
                      : tab.id === 'flagged' && stats.flaggedUsers > 0
                        ? 'text-red-300 hover:bg-red-500/15'
                        : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </section>

          {/* User Accounts Directory */}
          <section className="space-y-2">
            {loading && users.length === 0 ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0b111e] py-12 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                <span>Loading user accounts...</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#0b111e] py-10 text-center text-xs text-slate-400">
                No matching user accounts found.
              </div>
            ) : (
              filteredUsers.map((u) => {
                const isRowOwner = isOwnerAdminEmail(u.email);
                const isLiveOnline = nowMs - u.lastActiveAtMs <= 10 * 60 * 1000;
                const isActive24h = nowMs - u.lastActiveAtMs <= 24 * 60 * 60 * 1000;
                const isRowBusy = busyUid === u.uid;
                const showingBanForm = banDraftUid === u.uid;

                return (
                  <div
                    key={u.uid}
                    data-testid={`admin-user-row-${u.uid}`}
                    className={`rounded-xl p-3.5 transition-colors ${
                      u.deviceTampered || u.isBanned
                        ? 'border-2 border-red-500 bg-[#2a0910] shadow-[0_0_24px_rgba(239,68,68,0.22)]'
                        : 'border border-white/10 bg-[#0c1322]'
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                      {/* Identity + Status */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              u.deviceTampered || u.isBanned
                                ? 'animate-pulse bg-red-500'
                                : isLiveOnline
                                  ? 'bg-emerald-400'
                                  : isActive24h
                                    ? 'bg-sky-400'
                                    : 'bg-slate-600'
                            }`}
                          />
                          <span className="truncate text-sm font-bold text-white">
                            {u.displayName}
                          </span>
                          {isRowOwner && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300 uppercase">
                              Owner
                            </span>
                          )}
                          {u.deviceTampered && (
                            <span className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-0.5 font-mono text-[10px] font-extrabold text-white uppercase">
                              <AlertTriangle className="h-3 w-3" />
                              HACKER DETECTED
                            </span>
                          )}
                          {u.isBanned && (
                            <span className="rounded bg-red-600 px-2 py-0.5 font-mono text-[10px] font-extrabold text-white uppercase">
                              BANNED ID
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-300">
                          <span className="truncate">{u.email || u.phoneNumber || u.uid}</span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {u.provider.toUpperCase()} · Last active {formatLastSeen(u.lastActiveAtMs)}
                          </span>
                        </div>

                        {u.deviceTampered && u.securityFlag && (
                          <p className="font-mono text-[11px] text-rose-300">
                            Security Detail: {u.securityFlag}
                          </p>
                        )}
                        {u.isBanned && u.bannedReason && (
                          <p className="text-[11px] text-red-300">Ban Reason: {u.bannedReason}</p>
                        )}
                      </div>

                      {/* Plan + Ads Watched + Moderation Actions */}
                      <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                        <div className="min-w-[130px] rounded-lg border border-white/10 bg-[#080d18] px-3 py-1.5">
                          <div className="text-[10px] font-medium text-slate-400 uppercase">
                            Plan
                          </div>
                          <div
                            className={`text-xs font-bold ${
                              u.subscriptionTier === 'pro' ? 'text-amber-300' : 'text-slate-200'
                            }`}
                          >
                            {formatPlanLabel(u)}
                          </div>
                        </div>

                        <div className="min-w-[92px] rounded-lg border border-white/10 bg-[#080d18] px-3 py-1.5">
                          <div className="text-[10px] font-medium text-slate-400 uppercase">
                            Ads Watched
                          </div>
                          <div className="font-mono text-sm font-bold text-cyan-200 tabular-nums">
                            {u.adsWatchedCount}
                          </div>
                        </div>

                        {!isRowOwner && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleTogglePlan(u)}
                              className="flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-60"
                            >
                              <Crown className="h-3.5 w-3.5" />
                              <span>{u.subscriptionTier === 'pro' ? 'Set Free' : 'Grant Pro'}</span>
                            </button>

                            {u.isBanned ? (
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => void handleUnban(u)}
                                data-testid={`unban-user-${u.uid}`}
                                className="flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-3 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                              >
                                {isRowBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5" />
                                )}
                                <span>Unban ID</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => {
                                  setBanDraftUid((prev) => (prev === u.uid ? null : u.uid));
                                  setBanReasonText(
                                    u.deviceTampered
                                      ? `Suspended: ${u.securityFlag || 'Hack / tamper app detected.'}`
                                      : 'Suspended by administrator.',
                                  );
                                }}
                                data-testid={`ban-user-${u.uid}`}
                                className="flex min-h-[36px] items-center gap-1 rounded-lg border border-red-500/45 bg-red-500/15 px-3 text-[11px] font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-60"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Ban ID</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Inline Ban Reason Confirmation Bar */}
                    {showingBanForm && (
                      <div className="mt-3 flex flex-col gap-2 border-t border-red-500/25 pt-3 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          value={banReasonText}
                          onChange={(e) => setBanReasonText(e.target.value)}
                          placeholder="Reason for banning this user ID..."
                          className="min-h-[36px] flex-1 rounded-lg border border-red-400/35 bg-black/40 px-3 text-xs text-white placeholder:text-slate-500 focus:border-red-400 focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setBanDraftUid(null)}
                            className="min-h-[36px] rounded-lg border border-white/15 px-3 text-xs font-medium text-slate-300 hover:bg-white/10"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isRowBusy}
                            onClick={() => void handleConfirmBan(u)}
                            className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-60"
                          >
                            {isRowBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Ban className="h-3.5 w-3.5" />
                            )}
                            <span>Confirm Ban ID</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
