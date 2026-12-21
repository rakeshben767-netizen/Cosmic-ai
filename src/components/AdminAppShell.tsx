import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AudioLines,
  Ban,
  BarChart3,
  Check,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Flame,
  History,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MailCheck,
  MessageSquare,
  Mic,
  MicOff,
  MoreVertical,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Tv,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { useCosmicLive } from '../hooks/useCosmicLive.ts';
import type { AdminUserRecord, RapBattleStyle, TranscriptEntry } from '../types/cosmic.ts';
import { classifyLatency } from '../utils/latency.ts';
import { detectResponseMood, MOOD_VISUAL_PROFILES } from '../utils/responseMood.ts';
import {
  getSubscriptionPlanById,
  isOwnerAdminEmail,
  SUBSCRIPTION_PLANS,
} from '../utils/subscriptionEntitlements.ts';
import { BadmashDisclaimerModal } from './BadmashDisclaimerModal.tsx';
import { ChatThread } from './ChatThread.tsx';
import { CosmicEmblemImage } from './CosmicEmblemImage.tsx';
import { HistoryModal } from './HistoryModal.tsx';
import { PermissionDisclosureModal } from './PermissionDisclosureModal.tsx';
import { PrivacyPolicyModal } from './PrivacyPolicyModal.tsx';
import { ReportResponseModal } from './ReportResponseModal.tsx';
import { VoiceChamber } from './VoiceChamber.tsx';

type AdminMainTab = 'report' | 'ai';
type AdminFilterTab = 'all' | 'hackers' | 'active' | 'premium' | 'banned';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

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

function formatAdminAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/invalid-email') return 'Please enter a valid owner email address.';
  if (
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential'
  ) {
    return 'Incorrect email or password.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in window was closed before finishing.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to sign-in. Check your internet and try again.';
  }
  return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
}

interface AdminAppShellProps {
  live: ReturnType<typeof useCosmicLive>;
}

export function AdminAppShell({ live }: AdminAppShellProps) {
  const {
    mode,
    cosmicState,
    isMicMuted,
    voiceOutputEnabled,
    liveVoiceOutputEnabled,
    isChatResponding,
    streamingReply,
    liveSearchStatus,
    features,
    pendingWhatsAppDraft,
    errorMessage,
    micNotice,
    transcripts,
    unifiedConversations,
    activeConversationId,
    diagnostics,
    liveKnowledge,
    audioLevelRef,
    userProfile,
    authLoading,
    isOwner,
    developerRespectMode,
    awaitingDevVerification,
    devVerifyBusy,
    devVerifyError,
    verifyAdminDevCode,
    resetDeveloperRespectMode,
    adminUsers,
    adminStats,
    adminLoading,
    adminError,
    adminOwnerEmailVerified,
    pendingBadmashDisclaimerOpen,
    blockedMessageIds,
    pendingPermissionDisclosure,
    setActiveChannel,
    togglePower,
    toggleMicMute,
    toggleVoiceOutput,
    toggleLiveVoiceOutput,
    toggleBadmashMode,
    confirmBadmash15Plus,
    cancelBadmash15Plus,
    reportOrBlockMessage,
    requestPermissionWithDisclosure,
    confirmPermissionDisclosure,
    dismissPermissionDisclosure,
    signInWithGoogle,
    signInWithEmail,
    resetEmailPassword,
    signOutAccount,
    updateFeatures,
    confirmWhatsAppDraft,
    dismissWhatsAppDraft,
    refreshAdminDashboard,
    toggleUserBan,
    updateUserPlanByAdmin,
    resendOwnerVerification,
    retryMicrophone,
    sendTextMessage,
    speakMessageAloud,
    clearLiveKnowledge,
    clearError,
    clearMicNotice,
    openHistoryConversation,
    startNewConversation,
    deleteHistoryConversation,
    clearRecentSessions,
  } = live;

  const [mainTab, setMainTab] = useState<AdminMainTab>('report');
  const [surfaceView, setSurfaceView] = useState<'chat' | 'voice'>('chat');
  const [resetViewSignal, setResetViewSignal] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<AdminFilterTab>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [banDraftUid, setBanDraftUid] = useState<string | null>(null);
  const [banReasonText, setBanReasonText] = useState(
    'Suspended by admin for app tampering or policy violation.',
  );
  const [verificationSending, setVerificationSending] = useState(false);

  // Inline Developer Verification input (only shown in Badmash mode when triggered)
  const [quickDevCode, setQuickDevCode] = useState('');

  // Admin Login local state
  const [emailInput, setEmailInput] = useState('rakeshben35@gmail.com');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState<'google' | 'email' | 'reset' | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginStatus, setLoginStatus] = useState<string | null>(null);

  // Admin AI workspace overlays
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [featuresDrawerOpen, setFeaturesDrawerOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<TranscriptEntry | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [isDictating, setIsDictating] = useState(false);
  const [dictationNotice, setDictationNotice] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const isBadmash = mode === 'badmash';
  const isLive =
    cosmicState === 'CONNECTING' ||
    cosmicState === 'RECONNECTING' ||
    cosmicState === 'LISTENING' ||
    cosmicState === 'SPEAKING';

  const latestCosmicTranscript =
    [...transcripts].reverse().find((entry) => entry.speaker === 'cosmic') || null;
  const latestUserTranscript =
    [...transcripts].reverse().find((entry) => entry.speaker === 'user') || null;
  const moodProfile = detectResponseMood({
    mode,
    cosmicState,
    latestCosmicText: latestCosmicTranscript?.text,
    latestUserText: latestUserTranscript?.text,
  });

  useEffect(() => {
    document.body.dataset.cosmicState = cosmicState;
    document.body.dataset.cosmicMode = mode;
    document.body.dataset.cosmicMood = moodProfile.mood;
    document.body.dataset.cosmicSurface = surfaceView;
  }, [cosmicState, mode, moodProfile.mood, surfaceView]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [textDraft]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const nowMs = Date.now();
  const onlineNowUsers = useMemo(
    () => adminUsers.filter((u) => nowMs - u.lastActiveAtMs <= 10 * 60 * 1000).length,
    [adminUsers, nowMs],
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return adminUsers.filter((u) => {
      if (filterTab === 'hackers' && !u.deviceTampered) return false;
      if (filterTab === 'active' && nowMs - u.lastActiveAtMs > 24 * 60 * 60 * 1000) return false;
      if (filterTab === 'premium' && u.subscriptionTier !== 'pro' && !u.activePlanId) return false;
      if (filterTab === 'banned' && !u.isBanned) return false;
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
  }, [adminUsers, filterTab, nowMs, searchQuery]);

  // 1. Auth Loading Splash
  if (authLoading) {
    return (
      <div
        data-testid="admin-auth-loading"
        className="flex h-[100dvh] w-screen flex-col items-center justify-center bg-[#050811] px-4 text-slate-100"
      >
        <CosmicEmblemImage
          alt="COSMIC Admin"
          className="mb-4 h-20 w-20 rounded-full object-cover shadow-[0_0_32px_rgba(16,185,129,0.35)]"
        />
        <Loader2 className="mb-2 h-6 w-6 animate-spin text-emerald-400" />
        <p className="font-mono text-xs tracking-wider text-emerald-300 uppercase">
          Initializing COSMIC Admin...
        </p>
      </div>
    );
  }

  // 2. Owner Sign-In Gate
  if (!userProfile) {
    const handleGoogle = async () => {
      setLoginError(null);
      setLoginStatus(null);
      setLoginBusy('google');
      try {
        await signInWithGoogle();
      } catch (err) {
        setLoginError(formatAdminAuthError(err));
      } finally {
        setLoginBusy(null);
      }
    };

    const handleEmailLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoginError(null);
      setLoginStatus(null);
      setLoginBusy('email');
      try {
        await signInWithEmail(emailInput, passwordInput);
      } catch (err) {
        setLoginError(formatAdminAuthError(err));
      } finally {
        setLoginBusy(null);
      }
    };

    const handleReset = async () => {
      setLoginError(null);
      setLoginStatus(null);
      setLoginBusy('reset');
      try {
        await resetEmailPassword(emailInput);
        setLoginStatus('Password reset link sent to your owner email.');
      } catch (err) {
        setLoginError(formatAdminAuthError(err));
      } finally {
        setLoginBusy(null);
      }
    };

    return (
      <div
        data-testid="admin-login-screen"
        className="flex h-[100dvh] w-screen items-center justify-center overflow-y-auto bg-[#050811] px-4 py-6 text-slate-100"
      >
        <div className="w-full max-w-md rounded-2xl border border-emerald-400/25 bg-[#0a1020] p-6 shadow-2xl">
          <div className="mb-5 flex items-center gap-3.5">
            <CosmicEmblemImage
              alt="COSMIC Admin"
              className="h-14 w-14 rounded-full border border-emerald-400/45 object-cover shadow-[0_0_24px_rgba(16,185,129,0.3)]"
            />
            <div>
              <div className="inline-flex items-center gap-1.5 rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300 uppercase">
                <ShieldCheck className="h-3 w-3" />
                Owner Console
              </div>
              <h1 className="font-display mt-1 text-xl font-bold tracking-wider text-white uppercase">
                COSMIC Admin
              </h1>
              <p className="text-[11px] text-slate-400">
                Live User Monitor · Hacker Shield · Ads-Free Both AI
              </p>
            </div>
          </div>

          {loginStatus && (
            <div className="mb-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100">
              {loginStatus}
            </div>
          )}

          {loginError && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-red-500/45 bg-red-500/15 px-3 py-2 text-xs text-red-200"
            >
              {loginError}
            </div>
          )}

          <button
            type="button"
            disabled={loginBusy !== null}
            onClick={() => void handleGoogle()}
            data-testid="admin-google-signin"
            className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 text-sm font-bold text-slate-900 shadow-lg transition-colors hover:bg-slate-100 disabled:opacity-60"
          >
            {loginBusy === 'google' ? (
              <Loader2 className="h-4 w-4 animate-spin text-slate-700" />
            ) : (
              <LogIn className="h-4 w-4 text-emerald-600" />
            )}
            <span>Continue with Google (Owner)</span>
          </button>

          <div className="my-4 flex items-center gap-3 text-[11px] text-slate-500">
            <div className="h-px flex-1 bg-white/10" />
            <span>OR OWNER EMAIL</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={(e) => void handleEmailLogin(e)} className="space-y-2.5">
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="rakeshben35@gmail.com"
              aria-label="Owner Email"
              autoComplete="email"
              className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
            />

            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Owner password"
                aria-label="Owner Password"
                autoComplete="current-password"
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 pr-10 pl-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={loginBusy !== null}
              data-testid="admin-email-signin"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-4 text-xs font-bold text-emerald-100 transition-colors hover:bg-emerald-500/30 disabled:opacity-60"
            >
              {loginBusy === 'email' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-300" />
              )}
              <span>Sign In to Owner Admin</span>
            </button>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={loginBusy !== null}
                onClick={() => void handleReset()}
                className="text-[11px] text-emerald-300 hover:text-emerald-200 disabled:opacity-60"
              >
                {loginBusy === 'reset' ? 'Sending reset link...' : 'Forgot password?'}
              </button>
            </div>
          </form>

          <p className="mt-4 border-t border-white/10 pt-3 text-center font-mono text-[10px] text-slate-400">
            Strictly locked to Owner ID: rakeshben35@gmail.com
          </p>
        </div>
      </div>
    );
  }

  // 3. Strict Non-Owner Blocker inside Admin APK
  if (!isOwner) {
    return (
      <div
        data-testid="admin-owner-only-blocked"
        className="flex h-[100dvh] w-screen items-center justify-center bg-[#050811] px-5 text-center text-slate-100"
      >
        <div className="w-full max-w-md rounded-2xl border border-red-500/45 bg-[#180a10] p-6 shadow-2xl">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-red-500/45 bg-red-500/15 text-red-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="font-display text-lg font-bold text-white uppercase">
            Owner Access Only
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            This Admin APK is locked exclusively to <strong className="text-white">rakeshben35@gmail.com</strong>.
            Signed in account ({userProfile.email || userProfile.uid}) does not have admin permission.
          </p>
          <button
            type="button"
            onClick={() => void signOutAccount()}
            className="mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-500"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out &amp; Switch Account</span>
          </button>
        </div>
      </div>
    );
  }

  // Handlers for Live Report Actions
  const handleConfirmBan = async (target: AdminUserRecord) => {
    setBusyUid(target.uid);
    setActionError(null);
    setActionFeedback(null);
    try {
      await toggleUserBan(target.uid, true, banReasonText);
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
      await toggleUserBan(target.uid, false);
      setActionFeedback(`Unbanned ${target.email || target.displayName}.`);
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
      await updateUserPlanByAdmin(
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
      await resendOwnerVerification();
      setActionFeedback(
        'Verification email sent to rakeshben35@gmail.com. Check inbox & tap Refresh.',
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setVerificationSending(false);
    }
  };

  // Handlers for Ad-Free Unlimited AI Tab
  const submitTextDraft = () => {
    const msg = textDraft.trim();
    if (!msg || isChatResponding) return;
    setTextDraft('');
    setDictationNotice(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    void sendTextMessage(msg);
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    submitTextDraft();
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitTextDraft();
    }
  };

  const startVoiceDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) {
      setDictationNotice('Voice typing unsupported here — tap the Voice Wave button for live voice!');
      return;
    }
    try {
      const rec = new Recognition();
      rec.lang = 'hi-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript?.trim();
        if (spoken) {
          setTextDraft((prev) => (prev ? `${prev.trim()} ${spoken}` : spoken));
          textareaRef.current?.focus();
        }
      };
      rec.onerror = () => {
        setIsDictating(false);
        setDictationNotice('Could not hear speech clearly. Try again or use Cosmic Ball Voice.');
      };
      rec.onend = () => setIsDictating(false);
      recognitionRef.current = rec;
      setIsDictating(true);
      rec.start();
    } catch {
      setIsDictating(false);
      setDictationNotice('Could not start voice typing. Tap the Voice Wave button instead.');
    }
  };

  const handleToggleDictation = () => {
    setDictationNotice(null);
    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsDictating(false);
      return;
    }
    requestPermissionWithDisclosure('microphone', startVoiceDictation);
  };

  const handleOpenVoiceMode = () => {
    setMoreMenuOpen(false);
    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsDictating(false);
    }
    setActiveChannel('voice');
    setSurfaceView('voice');
  };

  const handleBackToChat = () => {
    setActiveChannel('text');
    setSurfaceView('chat');
  };

  const latencyStatus = classifyLatency(diagnostics.backendLatencyMs, isLive);

  return (
    <div
      data-testid="cosmic-admin-app-shell"
      className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#050811] text-slate-100 select-none"
    >
      {/* Top Global Owner Admin Navigation */}
      <header className="relative z-40 shrink-0 border-b border-emerald-400/20 bg-[#080e1c] px-2.5 py-2 sm:px-5 sm:py-2.5">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-400/45 bg-emerald-500/20 text-emerald-300">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display truncate text-xs font-bold tracking-wider text-white uppercase sm:text-sm">
                  COSMIC ADMIN
                </span>
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300 uppercase">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  LIVE
                </span>
                <span className="hidden rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200 uppercase sm:inline-block">
                  NO ADS · UNLIMITED
                </span>
              </div>
              <p className="truncate font-mono text-[10px] text-slate-400">
                {userProfile.email}
              </p>
            </div>
          </div>

          {/* Desktop Center Tab Switcher */}
          <div className="hidden items-center gap-1 rounded-xl border border-white/10 bg-[#0c1324] p-1 sm:flex">
            <button
              type="button"
              onClick={() => setMainTab('report')}
              data-testid="admin-tab-report"
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                mainTab === 'report'
                  ? 'bg-emerald-500/25 text-emerald-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Live Report</span>
              {adminStats.flaggedUsers > 0 && (
                <span className="rounded bg-red-600 px-1.5 py-0.5 font-mono text-[9px] text-white">
                  {adminStats.flaggedUsers}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMainTab('ai')}
              data-testid="admin-tab-ai"
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                mainTab === 'ai'
                  ? 'bg-sky-500/25 text-sky-100'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Both AI (No Ads)</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {mainTab === 'report' && (
              <button
                type="button"
                disabled={adminLoading}
                onClick={() => void refreshAdminDashboard()}
                aria-label="Refresh Live Report"
                className="flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:border-emerald-400/50 hover:text-white disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void signOutAccount();
              }}
              aria-label="Sign Out"
              title="Sign Out"
              className="flex h-9 items-center gap-1 rounded-xl border border-red-500/35 bg-red-500/10 px-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      {mainTab === 'report' ? (
        <main className="cosmic-scroll flex-1 overflow-y-auto px-3 py-3.5 sm:px-6 sm:py-5">
          <div className="mx-auto w-full max-w-6xl space-y-4">
            {!adminOwnerEmailVerified && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-400/45 bg-amber-500/10 p-3.5 text-xs text-amber-100 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <div>
                    <div className="font-bold">Verify Owner Email to Unlock Live Stream</div>
                    <p className="text-amber-200/85">
                      Sign in via Continue with Google using rakeshben35@gmail.com, or send a
                      verification link below and tap Refresh.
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

            {(adminError || actionError) && (
              <div className="rounded-xl border border-red-500/50 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-200">
                {actionError || adminError}
              </div>
            )}

            {actionFeedback && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-100">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>{actionFeedback}</span>
              </div>
            )}

            {/* Live KPI Grid */}
            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-xl border border-white/10 bg-[#0b1222] p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Total Users</span>
                  <Users className="h-4 w-4 text-sky-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                  {adminStats.totalUsers}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0b1222] p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Active Users</span>
                  <Activity className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
                  {adminStats.activeUsers}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-emerald-400/80 tabular-nums">
                  {onlineNowUsers} live now (10m)
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0b1222] p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Premium Users</span>
                  <Crown className="h-4 w-4 text-amber-300" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-amber-200 tabular-nums">
                  {adminStats.premiumUsers}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0b1222] p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Total Ads Watched</span>
                  <Tv className="h-4 w-4 text-cyan-300" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-cyan-200 tabular-nums">
                  {adminStats.totalAdsWatched}
                </div>
              </div>

              <div
                className={`col-span-2 rounded-xl border p-3.5 sm:col-span-1 ${
                  adminStats.flaggedUsers > 0
                    ? 'border-red-500 bg-[#2a0910]'
                    : 'border-white/10 bg-[#0b1222]'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-red-200">
                  <span>Hackers / Banned</span>
                  <ShieldAlert className="h-4 w-4 text-red-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold text-red-300 tabular-nums">
                  {adminStats.flaggedUsers} / {adminStats.bannedUsers}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-red-200/80">
                  Red Hacker Alerts / Banned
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
                  placeholder="Search user name, email, plan, UID, or hacker tool..."
                  className="min-h-[42px] w-full rounded-xl border border-white/12 bg-[#0b1222] pr-3 pl-9 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#0b1222] p-1">
                {(
                  [
                    { id: 'all', label: `All (${adminUsers.length})`, danger: false },
                    { id: 'hackers', label: `Hackers (${adminStats.flaggedUsers})`, danger: true },
                    { id: 'active', label: `Active (${adminStats.activeUsers})`, danger: false },
                    { id: 'premium', label: `Premium (${adminStats.premiumUsers})`, danger: false },
                    { id: 'banned', label: `Banned (${adminStats.bannedUsers})`, danger: false },
                  ] as Array<{ id: AdminFilterTab; label: string; danger: boolean }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                      filterTab === tab.id
                        ? tab.danger
                          ? 'bg-red-600 text-white'
                          : 'bg-emerald-500/25 text-emerald-100'
                        : tab.danger && adminStats.flaggedUsers > 0
                          ? 'text-red-300 hover:bg-red-500/15'
                          : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Real-time User Directory */}
            <section className="space-y-2.5 pb-4">
              {adminLoading && adminUsers.length === 0 ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0b111e] py-12 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  <span>Streaming live user accounts...</span>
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
                  const isRedAlert = u.deviceTampered || u.isBanned;

                  return (
                    <div
                      key={u.uid}
                      data-testid={`admin-user-row-${u.uid}`}
                      className={`rounded-xl p-3.5 transition-colors ${
                        isRedAlert
                          ? 'border-2 border-red-500 bg-[#2a0910] shadow-[0_0_24px_rgba(239,68,68,0.22)]'
                          : 'border border-white/10 bg-[#0b1222]'
                      }`}
                    >
                      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                        {/* Identity + Hacker / Ban Alert */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                isRedAlert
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
                              <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-200 uppercase">
                                Owner
                              </span>
                            )}
                            {u.deviceTampered && (
                              <span className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-0.5 font-mono text-[10px] font-extrabold text-white uppercase shadow">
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

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-200">
                            <span className="truncate">{u.email || u.phoneNumber || u.uid}</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {u.provider.toUpperCase()} ·{' '}
                              {isLiveOnline
                                ? 'Live Now'
                                : `Last active ${formatLastSeen(u.lastActiveAtMs)}`}
                            </span>
                          </div>

                          {u.deviceTampered && (
                            <p className="rounded-lg border border-red-500/45 bg-red-950/60 px-2.5 py-1 font-mono text-[11px] font-semibold text-red-200">
                              Security Flag: {u.securityFlag || 'Tamper / hacking app detected'}
                            </p>
                          )}
                          {u.isBanned && u.bannedReason && (
                            <p className="text-[11px] font-medium text-red-200">
                              Ban Reason: {u.bannedReason}
                            </p>
                          )}
                        </div>

                        {/* Plan + Ads Watched + Actions */}
                        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3.5">
                          <div className="min-w-[132px] rounded-lg border border-white/10 bg-black/35 px-3 py-1.5">
                            <div className="text-[10px] font-medium text-slate-400 uppercase">
                              Plan Bought
                            </div>
                            <div
                              className={`text-xs font-bold ${
                                u.subscriptionTier === 'pro' ? 'text-amber-300' : 'text-slate-200'
                              }`}
                            >
                              {formatPlanLabel(u)}
                            </div>
                          </div>

                          <div className="min-w-[96px] rounded-lg border border-white/10 bg-black/35 px-3 py-1.5">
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
                                className="flex min-h-[38px] items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60"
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
                                  className="flex min-h-[38px] items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-3 text-[11px] font-bold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-60"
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
                                  className="flex min-h-[38px] items-center gap-1 rounded-lg bg-red-600 px-3 text-[11px] font-bold text-white shadow hover:bg-red-500 disabled:opacity-60"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  <span>Ban ID</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {showingBanForm && (
                        <div className="mt-3 flex flex-col gap-2 border-t border-red-500/35 pt-3 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={banReasonText}
                            onChange={(e) => setBanReasonText(e.target.value)}
                            placeholder="Reason for banning this user ID..."
                            className="min-h-[38px] flex-1 rounded-lg border border-red-400/45 bg-black/50 px-3 text-xs text-white placeholder:text-slate-500 focus:border-red-400 focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setBanDraftUid(null)}
                              className="min-h-[38px] rounded-lg border border-white/15 px-3 text-xs font-medium text-slate-300 hover:bg-white/10"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleConfirmBan(u)}
                              className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-60"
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
        </main>
      ) : (
        /* Tab 2: Built-In Both AI Modes (Normal & Badmash) — Zero Ads & Unlimited Access */
        <main className="relative flex-1 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
          >
            {Object.values(MOOD_VISUAL_PROFILES).map((profile) => {
              const isActive = profile.mood === moodProfile.mood;
              return (
                <div
                  key={profile.mood}
                  className={`absolute inset-0 transition-opacity duration-1000 ease-out motion-reduce:transition-none ${
                    profile.baseGradientClass
                  } ${isActive ? 'opacity-100' : 'opacity-0'}`}
                >
                  <div className={`absolute inset-0 ${profile.radialGlowClass}`} />
                </div>
              );
            })}
          </div>

          {surfaceView === 'voice' ? (
            <div className="relative h-full w-full">
              <VoiceChamber
                mode={mode}
                cosmicState={cosmicState}
                moodProfile={moodProfile}
                isMicMuted={isMicMuted}
                voiceOutputEnabled={liveVoiceOutputEnabled}
                isPremium={true}
                voiceQuotaLabel="OWNER"
                pendingPowerOnUnlock={false}
                isLive={isLive}
                diagnostics={diagnostics}
                latencyStatus={latencyStatus}
                audioLevelRef={audioLevelRef}
                resetViewSignal={resetViewSignal}
                isToolActive={Boolean(liveSearchStatus)}
                latestCosmicTranscript={latestCosmicTranscript}
                adSnackbarMessage={null}
                powerOnAdNotice={null}
                errorMessage={errorMessage}
                micNotice={micNotice}
                pendingWhatsAppDraft={pendingWhatsAppDraft}
                liveKnowledge={liveKnowledge}
                onBackToChat={handleBackToChat}
                onHiddenBrandTap={() => {}}
                onOpenHistory={() => setHistoryModalOpen(true)}
                onOpenSubscription={() => setFeaturesDrawerOpen(true)}
                onResetCamera={() => setResetViewSignal((n) => n + 1)}
                onTogglePower={() => void togglePower()}
                onToggleMicMute={() => void toggleMicMute()}
                onToggleVoiceOutput={toggleLiveVoiceOutput}
                onToggleBadmashMode={toggleBadmashMode}
                onRetryMicrophone={() => void retryMicrophone()}
                onConfirmWhatsAppDraft={() => void confirmWhatsAppDraft()}
                onDismissWhatsAppDraft={dismissWhatsAppDraft}
                onClearLiveKnowledge={clearLiveKnowledge}
                onClearAdSnackbar={() => {}}
                onClearPowerOnAdNotice={() => {}}
                onClearError={clearError}
                onClearMicNotice={clearMicNotice}
              />
              {isBadmash && (developerRespectMode || awaitingDevVerification) && (
                <div className="pointer-events-auto absolute right-4 bottom-24 left-4 z-40 mx-auto max-w-md">
                  {developerRespectMode ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-[#1a1307]/95 px-3 py-2 text-xs text-amber-100 shadow-xl">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <Crown className="h-3.5 w-3.5 text-amber-300" />
                        Developer Respect Mode ON
                      </span>
                      <button
                        type="button"
                        onClick={resetDeveloperRespectMode}
                        className="rounded-md border border-amber-400/35 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/20"
                      >
                        Reset
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = quickDevCode.trim();
                        if (!code) return;
                        void verifyAdminDevCode(code).then((ok) => {
                          if (ok) setQuickDevCode('');
                        });
                      }}
                      className="flex flex-col gap-2 rounded-xl border border-amber-400/45 bg-[#140e07]/95 p-3 text-xs shadow-2xl"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                        <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                        <span>Badmash asked for Developer Code (speak or enter):</span>
                      </div>
                      {devVerifyError && (
                        <p className="text-[11px] text-red-300">{devVerifyError}</p>
                      )}
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          value={quickDevCode}
                          onChange={(e) => setQuickDevCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="6-digit code"
                          className="min-h-[38px] flex-1 rounded-lg border border-white/15 bg-black/50 px-3 font-mono text-sm tracking-widest text-white focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={devVerifyBusy || quickDevCode.length < 6}
                          className="min-h-[38px] rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950 disabled:opacity-50"
                        >
                          {devVerifyBusy ? 'Checking...' : 'Verify'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="relative z-10 flex h-full w-full flex-col overflow-hidden">
              {/* Both AI Sub-header: History + Normal/Badmash Switcher + New Chat + Options */}
              <div className="relative z-30 shrink-0 border-b border-white/10 bg-[#070c18]/80 px-2.5 py-2 backdrop-blur-md sm:px-5">
                <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-1.5">
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHistoryModalOpen(true)}
                      aria-label="Open Chat History"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-slate-100 hover:border-sky-400/50"
                    >
                      <History className="h-4 w-4" />
                    </button>
                    {isBadmash && developerRespectMode ? (
                      <button
                        type="button"
                        onClick={resetDeveloperRespectMode}
                        title="Developer Respect Mode Active (tap to reset)"
                        data-testid="admin-respect-mode-badge"
                        className="inline-flex items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/20 px-2 py-1 font-mono text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                      >
                        <Crown className="h-3 w-3 text-amber-300" />
                        <span>RESPECT ON</span>
                      </button>
                    ) : (
                      <span className="hidden rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 py-1 font-mono text-[10px] font-bold text-emerald-200 sm:inline-block">
                        ADS FREE · UNLIMITED
                      </span>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label="AI Mode Switcher"
                    className="flex shrink-0 items-center rounded-xl border border-white/10 bg-[#0c111f]/90 p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isBadmash) toggleBadmashMode();
                      }}
                      className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-all ${
                        !isBadmash
                          ? 'bg-sky-500/25 text-sky-100 shadow-[0_0_12px_rgba(56,189,248,0.28)]'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                      <span>Normal</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isBadmash) toggleBadmashMode();
                      }}
                      className={`flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-all ${
                        isBadmash
                          ? 'bg-gradient-to-r from-rose-600/40 to-violet-600/40 text-rose-100 shadow-[0_0_14px_rgba(244,63,94,0.3)]'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Flame className="h-3.5 w-3.5 text-rose-400" />
                      <span>Badmash</span>
                    </button>
                  </div>

                  <div className="relative flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        startNewConversation();
                        setMoreMenuOpen(false);
                      }}
                      aria-label="New Chat"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-slate-100 hover:border-sky-400/50"
                    >
                      <SquarePen className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setMoreMenuOpen((p) => !p)}
                      aria-label="More Options"
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-slate-200 hover:text-white"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {moreMenuOpen && (
                      <>
                        <div
                          aria-hidden="true"
                          className="fixed inset-0 z-30"
                          onClick={() => setMoreMenuOpen(false)}
                        />
                        <div className="absolute top-11 right-0 z-40 w-56 rounded-2xl border border-white/15 bg-[#0b101e]/98 p-1.5 shadow-2xl">
                          <button
                            type="button"
                            onClick={() => {
                              toggleVoiceOutput();
                              setMoreMenuOpen(false);
                            }}
                            className="flex min-h-[40px] w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
                          >
                            <span className="flex items-center gap-2">
                              {voiceOutputEnabled ? (
                                <Volume2 className="h-4 w-4 text-cyan-400" />
                              ) : (
                                <VolumeX className="h-4 w-4 text-slate-400" />
                              )}
                              <span>{voiceOutputEnabled ? 'Auto Voice: ON' : 'Auto Voice: OFF'}</span>
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={handleOpenVoiceMode}
                            className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
                          >
                            <AudioLines className="h-4 w-4 text-sky-400" />
                            <span>Cosmic Ball Voice Mode</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setFeaturesDrawerOpen((p) => !p);
                              setMoreMenuOpen(false);
                            }}
                            className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
                          >
                            <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
                            <span>AI Style &amp; Voice Speed</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setPrivacyModalOpen(true);
                              setMoreMenuOpen(false);
                            }}
                            className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
                          >
                            <ShieldCheck className="h-4 w-4 text-sky-400" />
                            <span>Privacy &amp; Safety</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {featuresDrawerOpen && (
                  <div className="mx-auto mt-2 w-full max-w-4xl rounded-xl border border-emerald-400/25 bg-[#09111f] p-3 text-xs">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-bold text-emerald-300">
                        Owner AI Customization (Unlimited)
                      </span>
                      <button
                        type="button"
                        onClick={() => setFeaturesDrawerOpen(false)}
                        className="text-slate-400 hover:text-white"
                      >
                        Close
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { key: 'customShayari', label: 'Shayari' },
                          { key: 'rapBattle', label: 'Rap Battle' },
                          { key: 'roastBattle', label: 'Roast' },
                          { key: 'memeCommentary', label: 'Memes' },
                          { key: 'motivationalTapori', label: 'Tapori Boost' },
                        ] as Array<{ key: keyof typeof features; label: string }>
                      ).map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() =>
                            updateFeatures({
                              [item.key]: !features[item.key],
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                            features[item.key]
                              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                              : 'border-white/10 bg-white/5 text-slate-400'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                      <select
                        value={features.rapBattleStyle}
                        onChange={(e) =>
                          updateFeatures({ rapBattleStyle: e.target.value as RapBattleStyle })
                        }
                        aria-label="Rap Style"
                        className="rounded-lg border border-white/15 bg-black/45 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="tapori">Tapori Rap</option>
                        <option value="attitude">Attitude Rap</option>
                        <option value="comedy">Comedy Rap</option>
                        <option value="freestyle">Freestyle</option>
                        <option value="friendly">Friendly</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <ChatThread
                messages={transcripts}
                mode={mode}
                isResponding={isChatResponding}
                streamingReply={streamingReply}
                liveSearchStatus={liveSearchStatus}
                liveKnowledge={liveKnowledge}
                blockedMessageIds={blockedMessageIds}
                onClearLiveKnowledge={clearLiveKnowledge}
                onQuickPrompt={(prompt) => void sendTextMessage(prompt)}
                onSpeakMessage={(text, msgMode) => void speakMessageAloud(text, msgMode)}
                onRetryPrompt={(prompt) => void sendTextMessage(prompt)}
                onReportMessage={(entry) => setReportTarget(entry)}
              />

              <div className="shrink-0 bg-gradient-to-t from-[#050811] via-[#060a15]/95 to-transparent px-3 pt-1 pb-2.5 sm:px-6 sm:pb-3.5">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
                  {errorMessage && (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-[#1a0d12]/95 px-3 py-2 text-xs text-red-200"
                    >
                      <span className="min-w-0 break-words">{errorMessage}</span>
                      <button
                        type="button"
                        onClick={clearError}
                        className="shrink-0 font-semibold text-red-300 hover:text-white"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {dictationNotice && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/35 bg-[#0b1426]/95 px-3 py-2 text-xs text-sky-100">
                      <span>{dictationNotice}</span>
                      <button
                        type="button"
                        onClick={() => setDictationNotice(null)}
                        className="shrink-0 font-semibold text-sky-300 hover:text-white"
                      >
                        OK
                      </button>
                    </div>
                  )}

                  {pendingWhatsAppDraft && (
                    <div className="w-full rounded-xl border border-emerald-400/40 bg-[#0b1813]/95 px-3 py-2 text-xs shadow-xl">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
                          <MessageSquare className="h-3.5 w-3.5" />
                          Message Prepared · {pendingWhatsAppDraft.contactName}
                        </span>
                      </div>
                      <p className="mb-2 rounded-md border border-white/10 bg-black/30 px-2.5 py-1.5 text-slate-100">
                        {pendingWhatsAppDraft.message}
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={dismissWhatsAppDraft}
                          className="rounded-md border border-white/15 px-2.5 py-1 text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void confirmWhatsAppDraft()}
                          className="flex items-center gap-1 rounded-md border border-emerald-400/60 bg-emerald-500/25 px-3 py-1 font-semibold text-emerald-100"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Open WhatsApp
                        </button>
                      </div>
                    </div>
                  )}

                  {isBadmash && awaitingDevVerification && !developerRespectMode && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = quickDevCode.trim();
                        if (!code || isChatResponding) return;
                        setQuickDevCode('');
                        void sendTextMessage(code);
                      }}
                      data-testid="admin-inline-dev-verify"
                      className="flex flex-col gap-2 rounded-xl border border-amber-400/40 bg-[#171107]/95 px-3 py-2 text-xs shadow-xl sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-1.5 text-amber-200">
                        <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                        <span className="font-semibold">
                          Badmash asked for Developer Verification Code (type in chat or here):
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          value={quickDevCode}
                          onChange={(e) => setQuickDevCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="6-digit code"
                          aria-label="Developer Verification Code"
                          className="min-h-[34px] w-32 rounded-lg border border-white/15 bg-black/50 px-2.5 font-mono text-xs tracking-widest text-white placeholder:tracking-normal focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={quickDevCode.length < 6 || isChatResponding}
                          className="min-h-[34px] rounded-lg bg-amber-400 px-3 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                        >
                          Unlock Respect
                        </button>
                      </div>
                    </form>
                  )}

                  {isBadmash && awaitingDevVerification && !developerRespectMode && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = quickDevCode.trim();
                        if (!code || isChatResponding) return;
                        setQuickDevCode('');
                        void sendTextMessage(code);
                      }}
                      data-testid="admin-inline-dev-verify"
                      className="flex flex-col gap-2 rounded-xl border border-amber-400/40 bg-[#171107]/95 px-3 py-2 text-xs shadow-xl sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-1.5 text-amber-200">
                        <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                        <span className="font-semibold">
                          Badmash asked for Developer Verification Code (type in chat or here):
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          value={quickDevCode}
                          onChange={(e) => setQuickDevCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="6-digit code"
                          aria-label="Developer Verification Code"
                          className="min-h-[34px] w-32 rounded-lg border border-white/15 bg-black/50 px-2.5 font-mono text-xs tracking-widest text-white placeholder:tracking-normal focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={quickDevCode.length < 6 || isChatResponding}
                          className="min-h-[34px] rounded-lg bg-amber-400 px-3 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                        >
                          Unlock Respect
                        </button>
                      </div>
                    </form>
                  )}

                  <form
                    onSubmit={handleSendText}
                    className={`flex w-full items-end gap-1.5 rounded-3xl border px-3.5 py-1.5 backdrop-blur-xl sm:gap-2 sm:px-4 sm:py-2 ${
                      isBadmash
                        ? 'border-rose-500/40 bg-[#140919]/92'
                        : 'border-sky-400/35 bg-[#0b1222]/92'
                    }`}
                  >
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      enterKeyHint="send"
                      value={textDraft}
                      onChange={(e) => setTextDraft(e.target.value)}
                      onKeyDown={handleTextareaKeyDown}
                      placeholder={
                        isBadmash ? 'Badmash AI (Owner Unlimited)...' : 'Normal AI (Owner Unlimited)...'
                      }
                      aria-label="Message Cosmic"
                      className="max-h-24 min-h-[26px] min-w-0 flex-1 resize-none bg-transparent py-2 text-[13.5px] leading-snug text-white placeholder:text-slate-400 focus:outline-none sm:text-sm"
                    />

                    <button
                      type="button"
                      onClick={handleToggleDictation}
                      aria-label={isDictating ? 'Stop voice typing' : 'Voice dictate message'}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                        isDictating
                          ? 'animate-pulse bg-rose-500/25 text-rose-300'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {isDictating ? <MicOff className="h-4.5 w-4.5" /> : <Mic className="h-4.5 w-4.5" />}
                    </button>

                    {textDraft.trim().length > 0 || isChatResponding ? (
                      <button
                        type="submit"
                        disabled={!textDraft.trim() || isChatResponding}
                        aria-label="Send message"
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-white shadow-lg disabled:opacity-60 ${
                          isBadmash
                            ? 'border-rose-300/70 bg-gradient-to-br from-rose-500 via-fuchsia-600 to-violet-700'
                            : 'border-cyan-200/70 bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700'
                        }`}
                      >
                        {isChatResponding ? (
                          <Loader2 className="h-4.5 w-4.5 animate-spin" />
                        ) : (
                          <Send className="h-4.5 w-4.5" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleOpenVoiceMode}
                        aria-label="Open Cosmic Ball Live Voice"
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-white shadow-lg ${
                          isBadmash
                            ? 'border-rose-300/70 bg-gradient-to-br from-rose-500 via-fuchsia-600 to-violet-700'
                            : 'border-cyan-200/70 bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700'
                        }`}
                      >
                        <AudioLines className="h-5 w-5" />
                      </button>
                    )}
                  </form>
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {/* Mobile Sticky Bottom Navigation */}
      <nav className="grid shrink-0 grid-cols-2 gap-1.5 border-t border-white/10 bg-[#080e1c] px-2.5 py-2 sm:hidden">
        <button
          type="button"
          onClick={() => setMainTab('report')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${
            mainTab === 'report'
              ? 'bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/40'
              : 'bg-white/5 text-slate-400'
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          <span>Live Report</span>
          {adminStats.flaggedUsers > 0 && (
            <span className="rounded bg-red-600 px-1.5 py-0.5 font-mono text-[9px] text-white">
              {adminStats.flaggedUsers}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMainTab('ai')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${
            mainTab === 'ai'
              ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/40'
              : 'bg-white/5 text-slate-400'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span>Both AI · No Ads</span>
        </button>
      </nav>

      {/* Modals for Owner Admin AI Workspace */}
      <HistoryModal
        open={historyModalOpen}
        conversations={unifiedConversations}
        activeConversationId={activeConversationId}
        userProfile={userProfile}
        isPremium={true}
        onOpenSubscription={() => {}}
        onOpenAccount={() => setHistoryModalOpen(false)}
        onClose={() => setHistoryModalOpen(false)}
        onSelectConversation={(convId) => {
          openHistoryConversation(convId);
          setSurfaceView('chat');
        }}
        onStartNewConversation={() => {
          startNewConversation();
          setSurfaceView('chat');
        }}
        onDeleteConversation={deleteHistoryConversation}
        onClearAllHistory={clearRecentSessions}
      />

      <PrivacyPolicyModal
        open={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        onOpenDeleteAccount={() => setPrivacyModalOpen(false)}
      />

      <BadmashDisclaimerModal
        open={pendingBadmashDisclaimerOpen}
        onConfirm={confirmBadmash15Plus}
        onCancel={cancelBadmash15Plus}
      />

      <ReportResponseModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmit={(payload) => {
          void reportOrBlockMessage(payload);
          setReportTarget(null);
        }}
      />

      <PermissionDisclosureModal
        kind={pendingPermissionDisclosure}
        onAllow={confirmPermissionDisclosure}
        onDecline={dismissPermissionDisclosure}
      />
    </div>
  );
}
