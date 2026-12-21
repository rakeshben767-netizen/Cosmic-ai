import { useCallback, useEffect, useRef, useState } from 'react';
import type { PermissionDisclosureKind } from '../components/PermissionDisclosureModal.tsx';
import {
  DEFAULT_COSMIC_FEATURES,
  type ActionLogEntry,
  type AdResolutionOutcome,
  type AdTriggerType,
  type AdminDashboardStats,
  type AdminUserRecord,
  type AudioDiagnosticsSnapshot,
  type ConversationBucketKey,
  type ConversationChannel,
  type ConversationEntity,
  type ConversationSessionRecord,
  type CosmicFeaturesConfig,
  type CosmicMode,
  type CosmicState,
  type CosmicUserProfile,
  type DiagnosticLogEntry,
  type LiveAlertRule,
  type LiveKnowledgeSearchResult,
  type LiveSearchStatus,
  type MessageType,
  type PendingWhatsAppDraft,
  type RewardedAdRuleEvent,
  type SafeActionName,
  type SafetyReportReason,
  type SafetyReportRecord,
  type SubscriptionEntitlementState,
  type SubscriptionPlanId,
  type ToolCallPayload,
  type ToolResponsePayload,
  type TranscriptEntry,
  type UnityAdsSnapshot,
  type UsageQuotaSnapshot,
} from '../types/cosmic.ts';
import {
  advanceActiveTime,
  createInitialAdTriggerState,
  evaluateAppLoadTrigger,
  evaluatePowerOnRequest,
  getAdIntervalForMode,
  resolveRewardedAdOutcome,
  shouldGrantExtraTimeForOutcome,
  type AdTriggerState,
} from '../utils/adTriggerEngine.ts';
import {
  BG_ASSISTANT_MODE_LIMIT_MS,
  BG_ASSISTANT_REQUIRED_ADS,
  BG_LIMIT_MESSAGE_BADMASH,
  BG_LIMIT_MESSAGE_NORMAL,
  BG_WAKE_WORD_BADMASH,
  BG_WAKE_WORD_NORMAL,
  createInitialBackgroundAssistantState,
  getBackgroundAssistantStatusView,
  setBackgroundAssistantEnabled as setWebBgAssistantEnabled,
  type BackgroundAssistantState,
  type BackgroundAssistantStatusView,
} from '../utils/backgroundAssistantQuota.ts';
import {
  appendUnifiedMessage,
  buildUnifiedMemoryContextEntries,
  clearAllUnifiedConversations,
  conversationToSessionRecord,
  conversationToTranscripts,
  deleteUnifiedConversation,
  doesConversationMatchBucket,
  getConversationBucketKey,
  loadUnifiedConversations,
  loadUnifiedConversationsSync,
  loadVoiceOutputPreference,
  persistUnifiedConversation,
  saveUnifiedConversationsSync,
  saveVoiceOutputPreference,
  sortConversationsNewestFirst,
} from '../utils/chatHistoryDb.ts';
import {
  addQuotaUsage,
  applyExtraTimeAdReward,
  canUseLiveKnowledge,
  canUseTextMessage,
  canUseVoiceSession,
  createDefaultUsageQuota,
  createFreeEntitlementState,
  DAILY_LIMIT_REACHED_MESSAGE,
  formatLocalDateKey,
  formatResetCountdown,
  getExtraTimeAdStatus,
  getTrustedNowMs,
  isEntitlementCurrentlyActive,
  isOwnerAdminEmail,
  loadCachedAuthProfile,
  loadStoredEntitlement,
  loadUserUsageQuota,
  mergeUsageQuotas,
  saveCachedAuthProfile,
  saveStoredEntitlement,
  saveUserUsageQuota,
  setTrustedClockOffset,
} from '../utils/subscriptionEntitlements.ts';
import {
  base64ToUint8,
  clampSpeechRate,
  computePlaybackDuration,
  computeRmsLevel,
  float32ToInt16Pcm,
  int16BytesToFloat32,
  isRapRequestText,
  isRapResponseText,
  parsePcmMimeType,
  resampleFloat32,
  resolveSpeechRateForPlayback,
  uint8ToBase64,
} from '../utils/pcmAudio.ts';
import { normalizeTaporiTextForSpeech } from '../utils/taporiPhonetics.ts';
import { executeSafeToolCall, sanitizeActionArgsForLog } from '../utils/safeActions.ts';
import {
  detectBridgeEnvironment,
  getCosmicNativeBridge,
  type NativeSecurityStatus,
} from '../utils/androidBridge.ts';
import { getAppFlavor, type CosmicAppFlavor } from '../utils/appFlavor.ts';
import {
  computeReconnectDelayMs,
  fetchWithTimeout,
  formatConnectionFailureReason,
  isTransientNetworkFailure,
  MAX_AUTO_RECONNECT_ATTEMPTS,
  MAX_WS_BUFFERED_BYTES,
  probeVoiceBackendHealth,
  shouldAutoReconnect,
  WS_HANDSHAKE_TIMEOUT_MS,
} from '../utils/connectionManager.ts';
import {
  evaluateSessionElapsed,
  loadPersistedSessionDurationState,
  MAX_SESSION_DURATION_MS,
  savePersistedSessionDurationState,
  upsertSessionDurationProgress,
  type PersistedSessionDurationState,
  type SessionEndReason,
} from '../utils/sessionDuration.ts';
import {
  deleteAllUserDataAndAccount,
  deleteConversationFromCloud,
  ensureUserProfile,
  fetchAllUsersForAdmin,
  fetchConversationsFromCloud,
  firebaseAuth,
  getCurrentUserIdToken,
  loadDailyQuotaFromCloud,
  recordAdWatchInCloud,
  saveSafetyReportToCloud,
  saveVerifiedSubscriptionReceiptToCloud,
  sendAccountPasswordReset,
  sendOwnerVerificationEmail,
  setUserBanStatusInCloud,
  setUserPlanByAdminInCloud,
  signInWithEmailAccount,
  signInWithGoogleAccount,
  signOutFirebaseUser,
  signUpWithEmailAccount,
  subscribeAllUsersForAdmin,
  subscribeAuthState,
  subscribeToUserProfileStatus,
  syncConversationToCloud,
  syncDailyQuotaToCloud,
  touchUserActivityInCloud,
} from '../services/firebaseClient.ts';
import { reportCosmicError, trackCosmicEvent } from '../services/telemetryService.ts';

const WORKLET_PROCESSOR_CODE = `
class CosmicMicProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      this.port.postMessage(new Float32Array(input[0]));
    }
    return true;
  }
}
registerProcessor('cosmic-mic-processor', CosmicMicProcessor);
`;

interface ServerWsMessage {
  type:
    | 'connected'
    | 'mode_updated'
    | 'session_resumption'
    | 'go_away'
    | 'disconnected'
    | 'session_closed'
    | 'audio'
    | 'interrupted'
    | 'turn_complete'
    | 'input_transcript'
    | 'output_transcript'
    | 'tool_call'
    | 'knowledge_sources'
    | 'dev_respect_status'
    | 'pong'
    | 'error';
  mode?: CosmicMode;
  model?: string;
  voice?: string;
  resumed?: boolean;
  autoResumed?: boolean;
  elapsedMs?: number;
  resumeHandle?: string | null;
  handle?: string | null;
  resumable?: boolean;
  timeLeft?: string;
  verified?: boolean;
  developerRespectMode?: boolean;
  awaitingDevVerification?: boolean;
  data?: string;
  mimeType?: string;
  text?: string;
  closeCode?: number | null;
  reason?: string;
  code?: string;
  retryable?: boolean;
  message?: string;
  error?: string;
  calls?: ToolCallPayload[];
  result?: LiveKnowledgeSearchResult;
  ts?: number;
}

const DEFAULT_ANDROID_BACKEND_URL =
  import.meta.env.VITE_BACKEND_URL?.trim() ||
  'https://cosmic-ai-production.up.railway.app';
const BACKEND_STORAGE_KEY = 'cosmic_backend_url';
const FEATURES_STORAGE_KEY = 'cosmic_features_config';
const BADMASH_15PLUS_ACK_KEY = 'cosmic_badmash_15plus_ack';
const BLOCKED_MESSAGES_KEY = 'cosmic_blocked_messages_v1';
const SAFETY_REPORTS_KEY = 'cosmic_safety_reports_v1';
const MIC_DISCLOSURE_KEY = 'cosmic_perm_disclosure_mic_v1';
const CONTACTS_DISCLOSURE_KEY = 'cosmic_perm_disclosure_contacts_v1';
const LIVE_ALERTS_STORAGE_KEY = 'cosmic_live_alerts_v1';

function loadLiveAlertsFromStorage(): LiveAlertRule[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LIVE_ALERTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LiveAlertRule[]) : [];
  } catch {
    return [];
  }
}

function saveLiveAlertsToStorage(rules: LiveAlertRule[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LIVE_ALERTS_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore storage errors
  }
}

function loadBooleanStorageFlag(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function saveBooleanStorageFlag(key: string, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (value) {
      window.localStorage.setItem(key, 'true');
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function loadBlockedMessageIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(BLOCKED_MESSAGES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function isPackagedApkOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'appassets.androidplatform.net';
}

function isStaleOrExternalWebOverride(url: string): boolean {
  const normalized = url.trim().replace(/\/+$/, '');
  if (!normalized) return false;
  if (
    /cosmic-ai-2\.ai\.studio/i.test(normalized) ||
    /ais-(pre|dev)-.*\.run\.app/i.test(normalized) ||
    /cosmic-ai-2\.onrender\.com/i.test(normalized)
  ) {
    return true;
  }
  if (typeof window !== 'undefined' && !isPackagedApkOrigin()) {
    try {
      const parsed = new URL(normalized);
      const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (!isLoopback && parsed.origin !== window.location.origin) {
        return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

function getInitialBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(BACKEND_STORAGE_KEY)?.trim() || '';
    if (saved && /^https?:\/\//i.test(saved)) {
      if (isPackagedApkOrigin() || !isStaleOrExternalWebOverride(saved)) {
        return saved;
      }
      window.localStorage.removeItem(BACKEND_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return isPackagedApkOrigin() ? DEFAULT_ANDROID_BACKEND_URL : '';
}

function getInitialFeatures(): CosmicFeaturesConfig {
  return { ...DEFAULT_COSMIC_FEATURES };
}

function describeResponseTarget(res: Response): string {
  if (!res.url) return '';
  try {
    const u = new URL(res.url);
    return ` [${u.host}${u.pathname}]`;
  } catch {
    return '';
  }
}

async function safeParseJsonResponse<T>(
  res: Response,
  endpointLabel: string,
): Promise<{ parsed: T | null; errorMessage?: string }> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  const target = describeResponseTarget(res);
  if (!trimmed) {
    return {
      parsed: null,
      errorMessage: `${endpointLabel}${target} returned an empty response (HTTP ${res.status}).`,
    };
  }
  if (trimmed.startsWith('<')) {
    return {
      parsed: null,
      errorMessage: `${endpointLabel}${target} returned HTML instead of JSON (HTTP ${res.status}). Refresh the app or ensure the backend server is running.`,
    };
  }
  try {
    return { parsed: JSON.parse(trimmed) as T };
  } catch {
    return {
      parsed: null,
      errorMessage: `${endpointLabel}${target} returned invalid JSON (HTTP ${res.status}).`,
    };
  }
}

export function resolveHttpBaseUrl(customBackendUrl: string): string {
  const trimmed = customBackendUrl.trim().replace(/\/+$/, '');
  if (trimmed && /^https?:\/\//i.test(trimmed)) {
    if (isPackagedApkOrigin() || !isStaleOrExternalWebOverride(trimmed)) {
      return trimmed;
    }
  }
  if (isPackagedApkOrigin()) {
    return DEFAULT_ANDROID_BACKEND_URL.replace(/\/+$/, '');
  }
  return '';
}

export function resolveLiveWsUrl(customBackendUrl: string): string {
  const trimmed = customBackendUrl.trim().replace(/\/+$/, '');
  if (trimmed && /^https?:\/\//i.test(trimmed)) {
    if (isPackagedApkOrigin() || !isStaleOrExternalWebOverride(trimmed)) {
      const wsBase = trimmed.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
      return `${wsBase}/live`;
    }
  }
  if (isPackagedApkOrigin()) {
    const wsBase = DEFAULT_ANDROID_BACKEND_URL.replace(/^https:\/\//i, 'wss://');
    return `${wsBase}/live`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/live`;
}

export function useCosmicLive() {
  const [mode, setMode] = useState<CosmicMode>('normal');
  const [cosmicState, setCosmicState] = useState<CosmicState>('IDLE');
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [features, setFeatures] = useState<CosmicFeaturesConfig>(() => getInitialFeatures());
  const [pendingWhatsAppDraft, setPendingWhatsAppDraft] =
    useState<PendingWhatsAppDraft | null>(null);
  const [pendingActionConfirmation, setPendingActionConfirmation] =
    useState<import('../types/cosmic.ts').PendingActionConfirmation | null>(null);
  const [automationHistory, setAutomationHistory] =
    useState<import('../types/cosmic.ts').AutomationHistoryEntry[]>([]);
  const [automationStatus, setAutomationStatus] =
    useState<import('../types/cosmic.ts').AutomationRuntimeStatus | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [backendUrl, setBackendUrlState] = useState<string>(() => getInitialBackendUrl());
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [unifiedConversations, setUnifiedConversations] = useState<ConversationEntity[]>(() =>
    loadUnifiedConversationsSync(),
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState<boolean>(() =>
    loadVoiceOutputPreference(),
  );
  const [liveVoiceOutputEnabled, setLiveVoiceOutputEnabled] = useState<boolean>(true);
  const [isChatResponding, setIsChatResponding] = useState<boolean>(false);
  const [streamingReply, setStreamingReply] = useState<string | null>(null);
  const [liveSearchStatus, setLiveSearchStatus] = useState<LiveSearchStatus | null>(null);
  const recentSessions: ConversationSessionRecord[] = unifiedConversations.map(
    conversationToSessionRecord,
  );
  const [actionLogs, setActionLogs] = useState<ActionLogEntry[]>([]);
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticLogEntry[]>([]);
  const [speakerTestResult, setSpeakerTestResult] = useState<string | null>(null);
  const [liveKnowledge, setLiveKnowledge] = useState<LiveKnowledgeSearchResult | null>(null);
  const [liveAlerts, setLiveAlerts] = useState<LiveAlertRule[]>(() => loadLiveAlertsFromStorage());
  const [unityAdsSnapshot, setUnityAdsSnapshot] = useState<UnityAdsSnapshot | null>(null);
  const [adSnackbarMessage, setAdSnackbarMessage] = useState<string | null>(null);
  const [pendingPowerOnUnlock, setPendingPowerOnUnlock] = useState<boolean>(false);
  const [powerOnAdNotice, setPowerOnAdNotice] = useState<string | null>(null);
  const [lastAdRuleEvent, setLastAdRuleEvent] = useState<RewardedAdRuleEvent | null>(null);
  const [adElapsedActiveMs, setAdElapsedActiveMs] = useState<number>(0);
  const initialCachedProfile = loadCachedAuthProfile();
  const [userProfile, setUserProfile] = useState<CosmicUserProfile | null>(
    () => initialCachedProfile,
  );
  const [authLoading, setAuthLoading] = useState<boolean>(() => !initialCachedProfile);
  const [syncingCloud, setSyncingCloud] = useState<boolean>(false);
  const [activeChannel, setActiveChannelState] = useState<ConversationChannel>('text');
  const [entitlement, setEntitlement] = useState<SubscriptionEntitlementState>(() =>
    initialCachedProfile
      ? loadStoredEntitlement(initialCachedProfile.uid)
      : createFreeEntitlementState(),
  );
  const [usageQuota, setUsageQuota] = useState<UsageQuotaSnapshot>(() =>
    initialCachedProfile
      ? loadUserUsageQuota(initialCachedProfile.uid)
      : createDefaultUsageQuota(),
  );
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState<boolean>(false);
  const [upgradePromptReason, setUpgradePromptReason] = useState<string | null>(null);
  const [billingBusy, setBillingBusy] = useState<boolean>(false);
  const [billingStatusMessage, setBillingStatusMessage] = useState<string | null>(null);
  const [billingErrorMessage, setBillingErrorMessage] = useState<string | null>(null);
  const [extraTimeAdBusy, setExtraTimeAdBusy] = useState<boolean>(false);
  const [extraTimeStatusMessage, setExtraTimeStatusMessage] = useState<string | null>(null);
  const [extraTimeErrorMessage, setExtraTimeErrorMessage] = useState<string | null>(null);
  const extraTimeTargetModeRef = useRef<CosmicMode>('normal');
  const [badmash15PlusAcknowledged, setBadmash15PlusAcknowledged] = useState<boolean>(() =>
    loadBooleanStorageFlag(BADMASH_15PLUS_ACK_KEY),
  );
  const [pendingBadmashDisclaimerOpen, setPendingBadmashDisclaimerOpen] = useState<boolean>(false);
  const [blockedMessageIds, setBlockedMessageIds] = useState<Set<string>>(() =>
    loadBlockedMessageIds(),
  );
  const [pendingPermissionDisclosure, setPendingPermissionDisclosure] =
    useState<PermissionDisclosureKind | null>(null);
  const [sessionDurationState, setSessionDurationState] = useState<PersistedSessionDurationState>(
    () => loadPersistedSessionDurationState(),
  );
  const [sessionDurationMs, setSessionDurationMs] = useState<number>(
    () => loadPersistedSessionDurationState().activeElapsedMs,
  );
  const [diagnostics, setDiagnostics] = useState<AudioDiagnosticsSnapshot>(() => ({
    contextState: 'uninitialized',
    sampleRate: 0,
    micPermission: 'unknown',
    micActive: false,
    chunksSent: 0,
    chunksPlayed: 0,
    queuedChunks: 0,
    lastMimeType: 'none',
    activeModel: 'standby',
    activeVoice: 'Zephyr',
    networkStatus:
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online',
    retryCount: 0,
    sessionResumptionStatus: 'none',
    lastCloseCode: null,
    lastCloseReason: null,
    backendLatencyMs: null,
  }));

  const appFlavor: CosmicAppFlavor = getAppFlavor();
  const isAdminApp = appFlavor === 'admin';

  const [securityStatus, setSecurityStatus] = useState<NativeSecurityStatus | null>(null);
  const [adminLiveStreamEnabled, setAdminLiveStreamEnabled] = useState<boolean>(
    () => appFlavor === 'admin',
  );
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [adminStats, setAdminStats] = useState<AdminDashboardStats>({
    totalUsers: 0,
    activeUsers: 0,
    premiumUsers: 0,
    totalAdsWatched: 0,
    bannedUsers: 0,
    flaggedUsers: 0,
  });
  const [adminLoading, setAdminLoading] = useState<boolean>(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminOwnerEmailVerified, setAdminOwnerEmailVerified] = useState<boolean>(() =>
    Boolean(firebaseAuth.currentUser?.emailVerified),
  );

  const isOwner = isOwnerAdminEmail(userProfile?.email);

  const ADMIN_RESPECT_STORAGE_KEY = 'cosmic_admin_respect_mode_v1';
  const [developerRespectMode, setDeveloperRespectMode] = useState<boolean>(() => {
    if (!isAdminApp || typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(ADMIN_RESPECT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [awaitingDevVerification, setAwaitingDevVerification] = useState<boolean>(false);
  const [devVerifyBusy, setDevVerifyBusy] = useState<boolean>(false);
  const [devVerifyError, setDevVerifyError] = useState<string | null>(null);
  const developerRespectModeRef = useRef<boolean>(developerRespectMode);
  const awaitingDevVerificationRef = useRef<boolean>(false);

  const syncDeveloperRespectState = useCallback(
    (respectOn: boolean, awaitingOn: boolean) => {
      const safeRespect = Boolean(isAdminApp && respectOn);
      const safeAwaiting = Boolean(isAdminApp && !safeRespect && awaitingOn);
      developerRespectModeRef.current = safeRespect;
      awaitingDevVerificationRef.current = safeAwaiting;
      setDeveloperRespectMode(safeRespect);
      setAwaitingDevVerification(safeAwaiting);
      if (typeof window !== 'undefined') {
        try {
          if (safeRespect) {
            window.sessionStorage.setItem(ADMIN_RESPECT_STORAGE_KEY, 'true');
          } else {
            window.sessionStorage.removeItem(ADMIN_RESPECT_STORAGE_KEY);
          }
        } catch {
          // ignore storage errors
        }
      }
    },
    [isAdminApp],
  );
  const isPremium = isEntitlementCurrentlyActive(entitlement) || isOwner || isAdminApp;
  const isAdFreeUnlimited = isPremium;
  const isBanned = Boolean(userProfile?.isBanned && !isOwner);
  const bannedReason = isBanned ? userProfile?.bannedReason ?? null : null;
  const isSecurityBlocked = Boolean(
    !isAdminApp && securityStatus && !securityStatus.secure,
  );

  const modeRef = useRef<CosmicMode>(mode);
  const activeChannelRef = useRef<ConversationChannel>(activeChannel);
  const stateRef = useRef<CosmicState>(cosmicState);
  const isMicMutedRef = useRef<boolean>(isMicMuted);
  const voiceOutputEnabledRef = useRef<boolean>(voiceOutputEnabled);
  const liveVoiceOutputEnabledRef = useRef<boolean>(liveVoiceOutputEnabled);
  const featuresRef = useRef<CosmicFeaturesConfig>(features);
  const backendUrlRef = useRef<string>(backendUrl);
  const transcriptsRef = useRef<TranscriptEntry[]>(transcripts);
  const unifiedConversationsRef = useRef<ConversationEntity[]>(unifiedConversations);
  const bucketConvIdsRef = useRef<Record<ConversationBucketKey, string | null>>({
    normal_text: null,
    normal_voice: null,
    badmash_text: null,
    badmash_voice: null,
  });
  const entitlementRef = useRef<SubscriptionEntitlementState>(entitlement);
  const isPremiumRef = useRef<boolean>(isPremium);
  const isOwnerRef = useRef<boolean>(isOwner);
  const isBannedRef = useRef<boolean>(isBanned);
  const bannedReasonRef = useRef<string | null>(bannedReason);
  const isSecurityBlockedRef = useRef<boolean>(isSecurityBlocked);
  const securityMessageRef = useRef<string | null>(securityStatus?.userMessage ?? null);
  const usageQuotaRef = useRef<UsageQuotaSnapshot>(usageQuota);
  const lastQuotaCloudSyncAtRef = useRef<number>(0);
  const sessionDurationStateRef = useRef<PersistedSessionDurationState>(sessionDurationState);
  const activeSessionIdRef = useRef<string | null>(null);
  const activeSessionStartedAtRef = useRef<number>(Date.now());
  const activeVoiceSessionStartedAtRef = useRef<number | null>(null);
  const durationSegmentIdRef = useRef<string | null>(null);
  const durationSegmentStartedAtRef = useRef<number | null>(null);
  const audioLevelRef = useRef<number>(0);
  const userUidRef = useRef<string | null>(initialCachedProfile?.uid ?? null);
  const badmash15PlusAcknowledgedRef = useRef<boolean>(badmash15PlusAcknowledged);
  const pendingDisclosureActionRef = useRef<(() => void) | null>(null);

  // Persistent single AudioContext + Badmash Husky/Bass EQ -> Compressor -> GainNode -> Analyser -> destination
  const audioCtxRef = useRef<AudioContext | null>(null);
  const badmashBassFilterRef = useRef<BiquadFilterNode | null>(null);
  const badmashPresenceFilterRef = useRef<BiquadFilterNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);

  // Mic nodes
  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micProcessorRef = useRef<AudioWorkletNode | ScriptProcessorNode | null>(null);
  const micSilenceGainRef = useRef<GainNode | null>(null);

  // Connection lifecycle, idempotency & Gemini Live resumption refs
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const wsRef = useRef<WebSocket | null>(null);
  const isSessionReadyRef = useRef<boolean>(false);
  const userWantsLiveRef = useRef<boolean>(false);
  const droppedByNetworkRef = useRef<boolean>(false);
  const resumeHandleRef = useRef<string | null>(null);
  const retryCountRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const handshakeTimerRef = useRef<number | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const lastPingSentAtRef = useRef<number | null>(null);
  const connectAttemptFnRef = useRef<((isRetry: boolean) => Promise<void>) | null>(null);
  const lastHealthErrorRef = useRef<string | null>(null);
  const recentToolFingerprintsRef = useRef<Map<string, number>>(new Map());
  const seenToolCallIdsRef = useRef<Set<string>>(new Set());

  const meterTimerRef = useRef<number | null>(null);
  const bridgeEnv = useRef(detectBridgeEnvironment());
  const adTriggerStateRef = useRef<AdTriggerState>(createInitialAdTriggerState());
  const unityAdsSnapshotRef = useRef<UnityAdsSnapshot | null>(null);
  const adWatchdogTimerRef = useRef<number | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);
  const isLiveRapTurnRef = useRef<boolean>(false);
  const liveOutputBufferRef = useRef<string>('');
  const lastTextPromptWasRapRef = useRef<boolean>(false);

  useEffect(() => {
    modeRef.current = mode;
    void getCosmicNativeBridge()?.setBackgroundAssistantMode?.(mode);
    const bassFilter = badmashBassFilterRef.current;
    const presenceFilter = badmashPresenceFilterRef.current;
    const gainNode = masterGainRef.current;
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state !== 'closed') {
      if (bassFilter) {
        bassFilter.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      }
      if (presenceFilter) {
        presenceFilter.gain.setTargetAtTime(mode === 'badmash' ? 2.8 : 0, ctx.currentTime, 0.06);
      }
      if (gainNode) {
        gainNode.gain.setTargetAtTime(1.0, ctx.currentTime, 0.06);
      }
    }
  }, [mode]);

  useEffect(() => {
    stateRef.current = cosmicState;
  }, [cosmicState]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    featuresRef.current = features;
  }, [features]);

  useEffect(() => {
    backendUrlRef.current = backendUrl;
  }, [backendUrl]);

  useEffect(() => {
    transcriptsRef.current = transcripts;
  }, [transcripts]);

  useEffect(() => {
    unifiedConversationsRef.current = unifiedConversations;
  }, [unifiedConversations]);

  useEffect(() => {
    voiceOutputEnabledRef.current = voiceOutputEnabled;
  }, [voiceOutputEnabled]);

  useEffect(() => {
    liveVoiceOutputEnabledRef.current = liveVoiceOutputEnabled;
  }, [liveVoiceOutputEnabled]);

  useEffect(() => {
    sessionDurationStateRef.current = sessionDurationState;
  }, [sessionDurationState]);

  useEffect(() => {
    entitlementRef.current = entitlement;
    const ownerActive = isOwnerAdminEmail(userProfile?.email);
    const active = isEntitlementCurrentlyActive(entitlement) || ownerActive || isAdminApp;
    isOwnerRef.current = ownerActive;
    isPremiumRef.current = active;
    if (active) {
      setPendingPowerOnUnlock(false);
      setPowerOnAdNotice(null);
      setAdSnackbarMessage(null);
      setAdElapsedActiveMs(0);
    }
  }, [entitlement, isAdminApp, userProfile?.email]);

  useEffect(() => {
    isBannedRef.current = isBanned;
    bannedReasonRef.current = bannedReason;
  }, [bannedReason, isBanned]);

  useEffect(() => {
    isSecurityBlockedRef.current = isSecurityBlocked;
    securityMessageRef.current = securityStatus?.userMessage ?? null;
  }, [isSecurityBlocked, securityStatus?.userMessage]);

  // Check native security status immediately on mount in User/Web flavor
  useEffect(() => {
    if (isAdminApp) return;
    const bridge = getCosmicNativeBridge();
    if (!bridge?.getSecurityStatus) return;
    void bridge
      .getSecurityStatus()
      .then((sec) => {
        if (sec) setSecurityStatus(sec);
      })
      .catch(() => {});
  }, [isAdminApp]);

  useEffect(() => {
    usageQuotaRef.current = usageQuota;
  }, [usageQuota]);

  useEffect(() => {
    badmash15PlusAcknowledgedRef.current = badmash15PlusAcknowledged;
  }, [badmash15PlusAcknowledged]);

  const flushQuotaToCloud = useCallback(() => {
    const uid = userUidRef.current;
    if (!uid) return;
    lastQuotaCloudSyncAtRef.current = Date.now();
    void syncDailyQuotaToCloud(uid, usageQuotaRef.current).catch(() => {});
  }, []);

  const recordQuotaDelta = useCallback(
    (delta: {
      normalTextDeltaMs?: number;
      normalVoiceDeltaMs?: number;
      badmashTextDelta?: number;
      badmashVoiceDeltaMs?: number;
      liveSearchDelta?: number;
    }): UsageQuotaSnapshot => {
      const trustedNow = getTrustedNowMs();
      const next = addQuotaUsage(usageQuotaRef.current, delta, trustedNow);
      usageQuotaRef.current = next;
      setUsageQuota(next);
      if (userUidRef.current) {
        saveUserUsageQuota(userUidRef.current, next);
        const now = Date.now();
        const isDiscreteAction =
          (delta.badmashTextDelta ?? 0) > 0 || (delta.liveSearchDelta ?? 0) > 0;
        if (isDiscreteAction || now - lastQuotaCloudSyncAtRef.current >= 10_000) {
          lastQuotaCloudSyncAtRef.current = now;
          void syncDailyQuotaToCloud(userUidRef.current, next).catch(() => {});
        }
      }
      return next;
    },
    [],
  );

  // Flush daily quota to Firestore whenever app backgrounds or closes
  useEffect(() => {
    const onHideOrUnload = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'hidden') {
        flushQuotaToCloud();
      }
    };
    window.addEventListener('pagehide', flushQuotaToCloud);
    window.addEventListener('beforeunload', flushQuotaToCloud);
    document.addEventListener('visibilitychange', onHideOrUnload);
    return () => {
      window.removeEventListener('pagehide', flushQuotaToCloud);
      window.removeEventListener('beforeunload', flushQuotaToCloud);
      document.removeEventListener('visibilitychange', onHideOrUnload);
    };
  }, [flushQuotaToCloud]);

  // Hydrate full persistent unified conversation history from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    void loadUnifiedConversations().then((loaded) => {
      if (cancelled || loaded.length === 0) return;
      unifiedConversationsRef.current = loaded;
      setUnifiedConversations(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to Firebase Authentication & sync cloud conversations, quota, status & Play Billing entitlements
  useEffect(() => {
    let cancelled = false;
    let statusUnsubscribe: (() => void) | null = null;

    const unsubscribe = subscribeAuthState((user) => {
      if (cancelled) return;
      if (statusUnsubscribe) {
        statusUnsubscribe();
        statusUnsubscribe = null;
      }

      if (!user) {
        userUidRef.current = null;
        isOwnerRef.current = false;
        isBannedRef.current = false;
        bannedReasonRef.current = null;
        saveCachedAuthProfile(null);
        setUserProfile(null);
        setAdminUsers([]);
        setAdminError(null);
        setAdminOwnerEmailVerified(false);
        const free = createFreeEntitlementState();
        entitlementRef.current = free;
        isPremiumRef.current = false;
        setEntitlement(free);
        const freshQuota = createDefaultUsageQuota(getTrustedNowMs());
        usageQuotaRef.current = freshQuota;
        setUsageQuota(freshQuota);
        setAuthLoading(false);
        setSyncingCloud(false);
        return;
      }

      const ownerUser = isOwnerAdminEmail(user.email);
      isOwnerRef.current = ownerUser;
      setAdminOwnerEmailVerified(Boolean(user.emailVerified));

      userUidRef.current = user.uid;
      const existingCached = loadCachedAuthProfile();
      const provisionalProfile: CosmicUserProfile =
        existingCached && existingCached.uid === user.uid
          ? {
              ...existingCached,
              subscriptionTier: ownerUser ? 'pro' : existingCached.subscriptionTier,
              activePlanId: ownerUser ? 'owner_unlimited' : existingCached.activePlanId ?? null,
              isBanned: ownerUser ? false : existingCached.isBanned ?? false,
            }
          : {
              uid: user.uid,
              displayName:
                user.displayName?.trim() ||
                user.email?.split('@')[0]?.trim() ||
                'Cosmic User',
              email: user.email,
              phoneNumber: user.phoneNumber,
              photoURL: user.photoURL,
              provider: user.providerData.some((p) => p.providerId === 'google.com')
                ? 'google'
                : 'email',
              subscriptionTier: ownerUser ? 'pro' : 'free',
              activePlanId: ownerUser ? 'owner_unlimited' : null,
              ageAcknowledged15Plus: badmash15PlusAcknowledgedRef.current,
              isBanned: false,
            };
      saveCachedAuthProfile(provisionalProfile);
      setUserProfile(provisionalProfile);
      setAuthLoading(false);
      setSyncingCloud(true);

      const loadedQuota = loadUserUsageQuota(user.uid, getTrustedNowMs());
      usageQuotaRef.current = loadedQuota;
      setUsageQuota(loadedQuota);

      const cachedEntitlement = loadStoredEntitlement(user.uid);
      entitlementRef.current = cachedEntitlement;
      isPremiumRef.current = isEntitlementCurrentlyActive(cachedEntitlement) || ownerUser;
      setEntitlement(cachedEntitlement);

      // Live listener for admin bans, plan grants, or tamper flags
      statusUnsubscribe = subscribeToUserProfileStatus(user.uid, (patch) => {
        if (cancelled) return;
        const enforcedBan = Boolean(patch.isBanned && !ownerUser);
        setUserProfile((prev) => {
          if (!prev || prev.uid !== user.uid) return prev;
          const updated: CosmicUserProfile = {
            ...prev,
            ...patch,
            subscriptionTier: ownerUser ? 'pro' : patch.subscriptionTier ?? prev.subscriptionTier,
            activePlanId: ownerUser
              ? 'owner_unlimited'
              : patch.activePlanId !== undefined
                ? patch.activePlanId
                : prev.activePlanId,
            isBanned: enforcedBan,
          };
          saveCachedAuthProfile(updated);
          return updated;
        });
        if (enforcedBan) {
          isBannedRef.current = true;
          bannedReasonRef.current = patch.bannedReason ?? null;
          setErrorMessage(
            patch.bannedReason ||
              'Your account has been suspended by the administrator.',
          );
        } else {
          isBannedRef.current = false;
          bannedReasonRef.current = null;
        }
      });

      void (async () => {
        try {
          const base = resolveHttpBaseUrl(backendUrlRef.current);

          // Calibrate clock offset from serverTime so device clock changes cannot reset 24h limits
          try {
            const healthRes = await fetch(`${base}/api/health`, { method: 'GET' });
            const healthJson = (await healthRes.json()) as { serverTime?: string };
            if (healthJson?.serverTime) {
              const serverMs = Date.parse(healthJson.serverTime);
              if (Number.isFinite(serverMs)) {
                setTrustedClockOffset(serverMs, Date.now());
              }
            }
          } catch {
            // Keep existing clock if offline
          }

          const trustedNow = getTrustedNowMs();
          const todayKey = formatLocalDateKey(trustedNow);

          // Restore & merge persistent 24-hour quota from Firestore (survives Clear Data & Reinstall)
          try {
            const cloudQuota = await loadDailyQuotaFromCloud(user.uid, todayKey);
            if (!cancelled) {
              const localNow = loadUserUsageQuota(user.uid, trustedNow);
              const mergedQuota = cloudQuota
                ? mergeUsageQuotas(localNow, cloudQuota, trustedNow)
                : localNow;
              usageQuotaRef.current = mergedQuota;
              setUsageQuota(mergedQuota);
              saveUserUsageQuota(user.uid, mergedQuota);
              if (
                !cloudQuota ||
                mergedQuota.normalTextMs > cloudQuota.normalTextMs ||
                mergedQuota.normalVoiceMs > cloudQuota.normalVoiceMs ||
                mergedQuota.badmashTextCount > cloudQuota.badmashTextCount ||
                mergedQuota.badmashVoiceMs > cloudQuota.badmashVoiceMs ||
                mergedQuota.liveSearchCount > cloudQuota.liveSearchCount ||
                mergedQuota.normalBonusAdsCount > cloudQuota.normalBonusAdsCount ||
                mergedQuota.badmashBonusAdsCount > cloudQuota.badmashBonusAdsCount ||
                mergedQuota.badmashTextBonusUntilMs > cloudQuota.badmashTextBonusUntilMs
              ) {
                void syncDailyQuotaToCloud(user.uid, mergedQuota).catch(() => {});
              }
            }
          } catch {
            // Keep local quota if offline
          }

          const profile = await ensureUserProfile(user, badmash15PlusAcknowledgedRef.current);
          if (cancelled) return;
          saveCachedAuthProfile(profile);
          setUserProfile(profile);
          isBannedRef.current = Boolean(profile.isBanned && !ownerUser);
          bannedReasonRef.current = profile.bannedReason ?? null;
          if (profile.ageAcknowledged15Plus && !badmash15PlusAcknowledgedRef.current) {
            badmash15PlusAcknowledgedRef.current = true;
            setBadmash15PlusAcknowledged(true);
            saveBooleanStorageFlag(BADMASH_15PLUS_ACK_KEY, true);
          }

          // Report native security/tamper status (Lucky Patcher, GameGuardian, hooks) to cloud profile
          const bridge = getCosmicNativeBridge();
          if (bridge?.getSecurityStatus) {
            void bridge
              .getSecurityStatus()
              .then((sec) => {
                if (sec && !cancelled) {
                  setSecurityStatus(sec);
                }
                if (sec && !sec.secure) {
                  const flag =
                    [sec.reasonCode, sec.blockedPackage, sec.userMessage]
                      .filter(Boolean)
                      .join(': ') || 'Tamper/hack environment detected';
                  if (!cancelled) {
                    setUserProfile((prev) =>
                      prev && prev.uid === user.uid
                        ? { ...prev, deviceTampered: true, securityFlag: flag }
                        : prev,
                    );
                  }
                  return touchUserActivityInCloud(user.uid, { compromised: true, flag });
                }
                return touchUserActivityInCloud(user.uid);
              })
              .catch(() => {});
          } else {
            void touchUserActivityInCloud(user.uid).catch(() => {});
          }

          // Verify stored entitlement token with backend server
          const idToken = await user.getIdToken();
          if (cachedEntitlement.entitlementToken) {
            try {
              const entRes = await fetch(`${base}/api/billing/entitlement`, {
                method: 'GET',
                headers: {
                  Authorization: `Bearer ${idToken}`,
                  'X-Cosmic-Entitlement': cachedEntitlement.entitlementToken,
                },
              });
              const { parsed } = await safeParseJsonResponse<{
                ok?: boolean;
                entitlement?: SubscriptionEntitlementState;
              }>(entRes, 'Entitlement Check');
              if (!cancelled && parsed?.entitlement) {
                entitlementRef.current = parsed.entitlement;
                isPremiumRef.current =
                  isEntitlementCurrentlyActive(parsed.entitlement) || ownerUser;
                setEntitlement(parsed.entitlement);
                saveStoredEntitlement(user.uid, parsed.entitlement);
              }
            } catch {
              // Keep cached signed token briefly if offline
            }
          }

          if (bridge?.queryActiveSubscriptions) {
            void bridge.queryActiveSubscriptions().catch(() => {});
          }

          const cloudConversations = await fetchConversationsFromCloud(user.uid);
          if (cancelled) return;

          const mergedMap = new Map<string, ConversationEntity>();
          for (const localConv of unifiedConversationsRef.current) {
            mergedMap.set(localConv.conversationId, localConv);
          }
          for (const cloudConv of cloudConversations) {
            const existing = mergedMap.get(cloudConv.conversationId);
            if (
              !existing ||
              cloudConv.updatedAt > existing.updatedAt ||
              (cloudConv.updatedAt === existing.updatedAt &&
                cloudConv.messages.length > existing.messages.length)
            ) {
              mergedMap.set(cloudConv.conversationId, cloudConv);
            }
          }

          const merged = sortConversationsNewestFirst(Array.from(mergedMap.values()));
          unifiedConversationsRef.current = merged;
          setUnifiedConversations(merged);
          saveUnifiedConversationsSync(merged);
          for (const conv of merged.slice(0, 10)) {
            void persistUnifiedConversation(conv);
          }

          const cloudIds = new Set(cloudConversations.map((c) => c.conversationId));
          const toUpload = merged.filter((c) => !cloudIds.has(c.conversationId)).slice(0, 8);
          for (const conv of toUpload) {
            await syncConversationToCloud(user.uid, conv);
          }
        } catch (err) {
          reportCosmicError(err, 'firebase_auth_sync');
        } finally {
          if (!cancelled) {
            setSyncingCloud(false);
          }
        }
      })();
    });

    return () => {
      cancelled = true;
      if (statusUnsubscribe) {
        statusUnsubscribe();
      }
      unsubscribe();
    };
  }, []);

  const persistDurationCheckpoint = useCallback((reason: SessionEndReason) => {
    const cycleAnchor = activeVoiceSessionStartedAtRef.current;
    const segId = durationSegmentIdRef.current;
    const segStart = durationSegmentStartedAtRef.current;
    if (cycleAnchor === null || !segId || segStart === null) return;

    const nowMs = Date.now();
    const segmentDurationMs = Math.max(0, nowMs - segStart);
    const cycleElapsedMs =
      reason === 'limit_40m' ? MAX_SESSION_DURATION_MS : Math.max(0, nowMs - cycleAnchor);

    const next = savePersistedSessionDurationState(
      upsertSessionDurationProgress(sessionDurationStateRef.current, {
        sessionId: segId,
        startedAt: segStart,
        nowMs,
        cycleElapsedMs,
        segmentDurationMs,
        reason,
      }),
    );
    sessionDurationStateRef.current = next;
    setSessionDurationState(next);
    setSessionDurationMs(next.activeElapsedMs);
  }, []);

  const addLog = useCallback(
    (
      level: DiagnosticLogEntry['level'],
      category: DiagnosticLogEntry['category'],
      message: string,
    ) => {
      const entry: DiagnosticLogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        level,
        category,
        message,
        timestamp: Date.now(),
      };
      if (level === 'error') {
        console.error(`[COSMIC:${category}]`, message);
      } else if (level === 'warn') {
        console.warn(`[COSMIC:${category}]`, message);
      } else {
        console.info(`[COSMIC:${category}]`, message);
      }
      setDiagnosticLogs((prev) => [entry, ...prev].slice(0, 80));
    },
    [],
  );

  const syncViewForBucket = useCallback(
    (targetMode: CosmicMode, targetChannel: ConversationChannel, explicitConvId?: string | null) => {
      const bucket = getConversationBucketKey(targetMode, targetChannel);
      const candidateId = explicitConvId ?? bucketConvIdsRef.current[bucket];
      if (candidateId) {
        const existing = unifiedConversationsRef.current.find(
          (c) => c.conversationId === candidateId,
        );
        if (existing && doesConversationMatchBucket(existing, targetMode, targetChannel)) {
          bucketConvIdsRef.current[bucket] = existing.conversationId;
          activeSessionIdRef.current = existing.conversationId;
          activeSessionStartedAtRef.current = existing.createdAt;
          setActiveConversationId(existing.conversationId);
          const restored = conversationToTranscripts(existing);
          transcriptsRef.current = restored;
          setTranscripts(restored);
          return;
        }
        if (candidateId === bucketConvIdsRef.current[bucket] && !existing) {
          // Newly allocated empty conversation for this bucket
          activeSessionIdRef.current = candidateId;
          setActiveConversationId(candidateId);
          transcriptsRef.current = [];
          setTranscripts([]);
          return;
        }
      }

      activeSessionIdRef.current = null;
      setActiveConversationId(null);
      transcriptsRef.current = [];
      setTranscripts([]);
    },
    [],
  );

  const appendTranscript = useCallback(
    (
      speaker: TranscriptEntry['speaker'],
      text: string,
      messageTypeOverride?: MessageType,
    ) => {
      const cleaned = text.replace(/\r\n/g, '\n').trim();
      if (!cleaned) return;
      const now = Date.now();
      const targetMode = modeRef.current;
      const messageType: MessageType =
        messageTypeOverride ?? (speaker === 'cosmic' ? 'AI_RESPONSE' : 'VOICE');
      const targetChannel: ConversationChannel =
        messageType === 'TEXT'
          ? 'text'
          : messageType === 'VOICE'
            ? 'voice'
            : activeChannelRef.current;
      const targetBucket = getConversationBucketKey(targetMode, targetChannel);

      let conversationId = bucketConvIdsRef.current[targetBucket];
      if (conversationId) {
        const existing = unifiedConversationsRef.current.find(
          (c) => c.conversationId === conversationId,
        );
        if (existing && !doesConversationMatchBucket(existing, targetMode, targetChannel)) {
          conversationId = null;
        }
      }
      if (!conversationId) {
        conversationId = `conv_${now}_${Math.random().toString(36).slice(2, 7)}`;
        bucketConvIdsRef.current[targetBucket] = conversationId;
        activeSessionStartedAtRef.current = now;
      }

      activeSessionIdRef.current = conversationId;
      setActiveConversationId(conversationId);

      const result = appendUnifiedMessage(unifiedConversationsRef.current, {
        conversationId,
        sender: speaker,
        messageText: cleaned,
        messageType,
        activeMode: targetMode,
        timestamp: now,
      });

      unifiedConversationsRef.current = result.conversations;
      setUnifiedConversations(result.conversations);

      // Update visible transcript only if user is currently viewing this exact bucket
      if (modeRef.current === targetMode && activeChannelRef.current === targetChannel) {
        const nextTranscripts = conversationToTranscripts(result.updatedConversation);
        transcriptsRef.current = nextTranscripts;
        setTranscripts(nextTranscripts);
      }

      void persistUnifiedConversation(result.updatedConversation, result.conversations);
      if (userUidRef.current) {
        void syncConversationToCloud(userUidRef.current, result.updatedConversation).catch((err) => {
          reportCosmicError(err, 'cloud_sync_append');
        });
      }
    },
    [],
  );

  const clearRecentSessions = useCallback(() => {
    const existingIds = unifiedConversationsRef.current.map((c) => c.conversationId);
    void clearAllUnifiedConversations();
    unifiedConversationsRef.current = [];
    setUnifiedConversations([]);
    bucketConvIdsRef.current = {
      normal_text: null,
      normal_voice: null,
      badmash_text: null,
      badmash_voice: null,
    };
    activeSessionIdRef.current = null;
    setActiveConversationId(null);
    transcriptsRef.current = [];
    setTranscripts([]);
    if (userUidRef.current) {
      const uid = userUidRef.current;
      for (const id of existingIds.slice(0, 25)) {
        void deleteConversationFromCloud(uid, id).catch(() => {});
      }
    }
    addLog('info', 'gemini', 'Cleared all saved unified conversation history.');
  }, [addLog]);

  const deleteHistoryConversation = useCallback(
    (conversationId: string) => {
      const next = unifiedConversationsRef.current.filter(
        (c) => c.conversationId !== conversationId,
      );
      unifiedConversationsRef.current = next;
      setUnifiedConversations(next);
      (Object.keys(bucketConvIdsRef.current) as ConversationBucketKey[]).forEach((bucketKey) => {
        if (bucketConvIdsRef.current[bucketKey] === conversationId) {
          bucketConvIdsRef.current[bucketKey] = null;
        }
      });
      if (activeSessionIdRef.current === conversationId) {
        activeSessionIdRef.current = null;
        setActiveConversationId(null);
        transcriptsRef.current = [];
        setTranscripts([]);
      }
      void deleteUnifiedConversation(conversationId, next);
      if (userUidRef.current) {
        void deleteConversationFromCloud(userUidRef.current, conversationId).catch((err) => {
          reportCosmicError(err, 'cloud_delete_conversation');
        });
      }
      addLog('info', 'gemini', `Deleted conversation ${conversationId} from history.`);
    },
    [addLog],
  );

  const startNewConversation = useCallback(() => {
    const now = Date.now();
    const freshId = `conv_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const bucket = getConversationBucketKey(modeRef.current, activeChannelRef.current);
    bucketConvIdsRef.current[bucket] = freshId;
    activeSessionIdRef.current = freshId;
    activeSessionStartedAtRef.current = now;
    setActiveConversationId(freshId);
    transcriptsRef.current = [];
    setTranscripts([]);
    setLiveKnowledge(null);
    setErrorMessage(null);
    addLog('info', 'gemini', `Started a fresh Cosmic ${bucket.replace('_', ' ')} conversation.`);
  }, [addLog]);

  const clearReconnectTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (handshakeTimerRef.current !== null) {
      clearTimeout(handshakeTimerRef.current);
      handshakeTimerRef.current = null;
    }
    if (pingIntervalRef.current !== null) {
      clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
  }, []);

  const ensureAudioContext = useCallback(async (): Promise<AudioContext> => {
    let ctx = audioCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AudioCtx({ latencyHint: 'interactive' });
      const bassFilter = ctx.createBiquadFilter();
      bassFilter.type = 'lowshelf';
      bassFilter.frequency.value = 140;
      bassFilter.gain.value = 0;

      const presenceFilter = ctx.createBiquadFilter();
      presenceFilter.type = 'peaking';
      presenceFilter.frequency.value = 2800;
      presenceFilter.Q.value = 0.9;
      presenceFilter.gain.value = modeRef.current === 'badmash' ? 2.8 : 0;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 15;
      compressor.ratio.value = 2.0;
      compressor.attack.value = 0.015;
      compressor.release.value = 0.2;

      const gain = ctx.createGain();
      gain.gain.value = 1.0;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      bassFilter.connect(presenceFilter);
      presenceFilter.connect(compressor);
      compressor.connect(gain);
      gain.connect(analyser);
      analyser.connect(ctx.destination);

      audioCtxRef.current = ctx;
      badmashBassFilterRef.current = bassFilter;
      badmashPresenceFilterRef.current = presenceFilter;
      masterGainRef.current = gain;
      outputAnalyserRef.current = analyser;

      addLog('info', 'audio', `AudioContext initialized at ${ctx.sampleRate}Hz`);
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
      addLog('info', 'audio', `AudioContext resumed -> state=${ctx.state}`);
    }

    setDiagnostics((prev) => ({
      ...prev,
      contextState: ctx.state,
      sampleRate: ctx.sampleRate,
    }));

    return ctx;
  }, [addLog]);

  const clearAudioQueue = useCallback(
    (reason: string) => {
      const count = activeSourcesRef.current.size;
      if (count > 0) {
        for (const src of activeSourcesRef.current) {
          try {
            src.onended = null;
            src.stop();
            src.disconnect();
          } catch {
            // already stopped
          }
        }
        activeSourcesRef.current.clear();
        addLog('info', 'playback', `Cleared ${count} queued/playing audio chunks (${reason})`);
      }
      nextStartTimeRef.current = 0;
      setDiagnostics((prev) => ({ ...prev, queuedChunks: 0 }));
    },
    [addLog],
  );

  const playPcmChunk = useCallback(
    async (base64Data: string, mimeType: string) => {
      if (!liveVoiceOutputEnabledRef.current) {
        return;
      }
      try {
        const ctx = await ensureAudioContext();
        if (ctx.state !== 'running') {
          await ctx.resume();
        }
        const gainNode = masterGainRef.current;
        if (!gainNode) return;

        const format = parsePcmMimeType(mimeType);
        const bytes = base64ToUint8(base64Data);
        const floatSamples = int16BytesToFloat32(bytes);
        if (floatSamples.length === 0) return;

        const frameCount = Math.floor(floatSamples.length / format.channels);
        if (frameCount <= 0) return;

        const audioBuffer = ctx.createBuffer(format.channels, frameCount, format.sampleRate);
        if (format.channels === 1) {
          audioBuffer.getChannelData(0).set(floatSamples.subarray(0, frameCount));
        } else {
          for (let ch = 0; ch < format.channels; ch++) {
            const channelData = audioBuffer.getChannelData(ch);
            for (let i = 0; i < frameCount; i++) {
              channelData[i] = floatSamples[i * format.channels + ch];
            }
          }
        }

        const playbackRate = resolveSpeechRateForPlayback(
          modeRef.current,
          isLiveRapTurnRef.current,
        );
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.playbackRate.value = playbackRate;
        source.connect(badmashBassFilterRef.current ?? gainNode);

        const now = ctx.currentTime;
        const isStartingOrRecovering = nextStartTimeRef.current <= now + 0.002;
        const startAt = isStartingOrRecovering ? now + 0.06 : nextStartTimeRef.current;
        nextStartTimeRef.current =
          startAt + computePlaybackDuration(audioBuffer.duration, playbackRate);

        activeSourcesRef.current.add(source);
        setCosmicState('SPEAKING');
        setDiagnostics((prev) => ({
          ...prev,
          chunksPlayed: prev.chunksPlayed + 1,
          queuedChunks: activeSourcesRef.current.size,
          lastMimeType: mimeType,
          contextState: ctx.state,
        }));

        source.onended = () => {
          activeSourcesRef.current.delete(source);
          try {
            source.disconnect();
          } catch {
            // ignore
          }
          setDiagnostics((prev) => ({
            ...prev,
            queuedChunks: activeSourcesRef.current.size,
          }));
          if (activeSourcesRef.current.size === 0 && stateRef.current === 'SPEAKING') {
            setCosmicState(
              wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current
                ? 'LISTENING'
                : userWantsLiveRef.current
                  ? 'RECONNECTING'
                  : 'IDLE',
            );
          }
        };

        source.start(startAt);
      } catch (err) {
        addLog(
          'error',
          'playback',
          `PCM decode/playback error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    [addLog, ensureAudioContext],
  );

  const stopMicrophone = useCallback(() => {
    if (micProcessorRef.current) {
      try {
        micProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      micProcessorRef.current = null;
    }
    if (micSilenceGainRef.current) {
      try {
        micSilenceGainRef.current.disconnect();
      } catch {
        // ignore
      }
      micSilenceGainRef.current = null;
    }
    if (micSourceRef.current) {
      try {
        micSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      micSourceRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
      addLog('info', 'mic', 'Microphone tracks stopped.');
    }
    setDiagnostics((prev) => ({ ...prev, micActive: false }));
  }, [addLog]);

  const startMicrophone = useCallback(
    async (ctx: AudioContext) => {
      // Reuse existing live mic stream + nodes if already running cleanly
      if (
        micStreamRef.current &&
        micStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live') &&
        micProcessorRef.current
      ) {
        setDiagnostics((prev) => ({ ...prev, micPermission: 'granted', micActive: true }));
        return;
      }

      stopMicrophone();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setDiagnostics((prev) => ({ ...prev, micPermission: 'unavailable', micActive: false }));
        throw new Error(
          'Microphone capture is unavailable in this browser context (requires HTTPS or localhost).',
        );
      }

      let stream: MediaStream;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              channelCount: 1,
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch (constraintErr) {
          const errName =
            constraintErr instanceof DOMException ? constraintErr.name : '';
          if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else {
            throw constraintErr;
          }
        }
        setDiagnostics((prev) => ({ ...prev, micPermission: 'granted', micActive: true }));
        setMicNotice(null);
        addLog('info', 'mic', `Microphone permission granted (${ctx.sampleRate}Hz capture).`);
      } catch (err) {
        const errName = err instanceof DOMException ? err.name : '';
        const rawMsg = err instanceof Error ? err.message : String(err);
        const isNotFound =
          errName === 'NotFoundError' ||
          errName === 'DevicesNotFoundError' ||
          /device not found/i.test(rawMsg);
        const permissionState = isNotFound ? 'unavailable' : 'denied';
        const friendlyMsg = isNotFound
          ? 'No microphone hardware was detected on this device. You can still type below to talk with Cosmic AI.'
          : 'Microphone permission was denied. Allow mic access in your browser site settings and tap Retry Mic, or type below to talk with Cosmic AI.';

        setDiagnostics((prev) => ({ ...prev, micPermission: permissionState, micActive: false }));
        addLog('warn', 'mic', `Microphone unavailable (${rawMsg}).`);
        throw new Error(friendlyMsg);
      }

      micStreamRef.current = stream;
      const source = ctx.createMediaStreamSource(stream);
      micSourceRef.current = source;

      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      silentGain.connect(ctx.destination);
      micSilenceGainRef.current = silentGain;

      const handlePcmSamples = (rawSamples: Float32Array) => {
        if (isMicMutedRef.current) return;
        const level = computeRmsLevel(rawSamples);
        if (stateRef.current !== 'SPEAKING') {
          audioLevelRef.current = level;
        }

        // Strict guard: never send audio to a closed, uninitialized, or congested Live session
        const ws = wsRef.current;
        if (
          !ws ||
          ws.readyState !== WebSocket.OPEN ||
          !isSessionReadyRef.current ||
          ws.bufferedAmount > MAX_WS_BUFFERED_BYTES
        ) {
          return;
        }

        const downsampled = resampleFloat32(rawSamples, ctx.sampleRate, 16000);
        const pcm16 = float32ToInt16Pcm(downsampled);
        const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
        const base64 = uint8ToBase64(bytes);

        ws.send(
          JSON.stringify({
            type: 'audio',
            data: base64,
            mimeType: 'audio/pcm;rate=16000',
          }),
        );
        setDiagnostics((prev) => ({ ...prev, chunksSent: prev.chunksSent + 1 }));
      };

      const [audioTrack] = stream.getAudioTracks();
      if (audioTrack) {
        audioTrack.onended = () => {
          addLog('warn', 'mic', 'Microphone device disconnected.');
          setDiagnostics((prev) => ({ ...prev, micActive: false }));
        };
      }

      let workletAttached = false;
      if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet) {
        try {
          const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(blobUrl);
          URL.revokeObjectURL(blobUrl);

          const workletNode = new AudioWorkletNode(ctx, 'cosmic-mic-processor');
          workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
            handlePcmSamples(ev.data);
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          micProcessorRef.current = workletNode;
          workletAttached = true;
          addLog('info', 'mic', 'AudioWorklet mic pipeline started.');
        } catch (err) {
          addLog(
            'warn',
            'mic',
            `AudioWorklet unavailable, using ScriptProcessor fallback: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
      }

      if (!workletAttached) {
        const scriptNode = ctx.createScriptProcessor(4096, 1, 1);
        scriptNode.onaudioprocess = (ev) => {
          handlePcmSamples(ev.inputBuffer.getChannelData(0));
        };
        source.connect(scriptNode);
        scriptNode.connect(silentGain);
        micProcessorRef.current = scriptNode;
        addLog('info', 'mic', 'ScriptProcessor mic pipeline started.');
      }
    },
    [addLog, stopMicrophone],
  );

  // Poll output AnalyserNode smoothly while speaking so 3D Cosmic Ball glow reacts to real audio
  useEffect(() => {
    const dataArray = new Uint8Array(64);
    const updateMeter = () => {
      if (stateRef.current === 'SPEAKING' && outputAnalyserRef.current) {
        outputAnalyserRef.current.getByteTimeDomainData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const norm = (dataArray[i] - 128) / 128;
          sum += norm * norm;
        }
        audioLevelRef.current = Math.min(1, Math.sqrt(sum / dataArray.length) * 3.8);
      } else if (stateRef.current === 'IDLE' || stateRef.current === 'ERROR') {
        audioLevelRef.current = 0;
      }
      meterTimerRef.current = window.setTimeout(updateMeter, 45);
    };
    meterTimerRef.current = window.setTimeout(updateMeter, 45);
    return () => {
      if (meterTimerRef.current !== null) clearTimeout(meterTimerRef.current);
    };
  }, []);

  const scheduleAutoReconnect = useCallback(
    (context: {
      code?: string | null;
      message?: string | null;
      closeCode?: number | null;
      closeReason?: string | null;
      retryable?: boolean;
    }) => {
      const canRetry = shouldAutoReconnect({
        userWantsLive: userWantsLiveRef.current,
        retryCount: retryCountRef.current,
        maxRetries: MAX_AUTO_RECONNECT_ATTEMPTS,
        errorCode: context.code,
        retryable: context.retryable,
      });

      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      if (!canRetry) {
        const shouldAutoRecoverOnNetwork = context.retryable !== false && userWantsLiveRef.current;
        droppedByNetworkRef.current = shouldAutoRecoverOnNetwork;
        userWantsLiveRef.current = false;
        isSessionReadyRef.current = false;
        persistDurationCheckpoint('user_disconnect');
        activeVoiceSessionStartedAtRef.current = null;
        durationSegmentIdRef.current = null;
        durationSegmentStartedAtRef.current = null;
        clearReconnectTimers();
        stopMicrophone();
        const reasonText = formatConnectionFailureReason({
          isOnline,
          code: context.code,
          serverMessage: context.message,
          closeCode: context.closeCode,
          closeReason: context.closeReason,
          healthError: lastHealthErrorRef.current,
        });
        setErrorMessage(reasonText);
        setCosmicState('ERROR');
        addLog('error', 'network', `Reconnection halted: ${reasonText}`);
        return;
      }

      if (reconnectTimerRef.current !== null) return;

      const attemptIdx = retryCountRef.current;
      const delayMs = computeReconnectDelayMs(attemptIdx);
      retryCountRef.current += 1;
      isSessionReadyRef.current = false;

      setErrorMessage(null);
      setCosmicState('RECONNECTING');
      setDiagnostics((prev) => ({
        ...prev,
        retryCount: retryCountRef.current,
        sessionResumptionStatus: resumeHandleRef.current ? 'reconnecting' : prev.sessionResumptionStatus,
        lastCloseCode: context.closeCode ?? prev.lastCloseCode,
        lastCloseReason: context.closeReason ?? prev.lastCloseReason,
      }));

      addLog(
        'warn',
        'network',
        `Scheduled automatic reconnect attempt ${retryCountRef.current}/${MAX_AUTO_RECONNECT_ATTEMPTS} in ${delayMs}ms (online=${isOnline}, resumeHandle=${
          resumeHandleRef.current ? 'present' : 'none'
        })`,
      );

      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!userWantsLiveRef.current) return;
        void connectAttemptFnRef.current?.(true);
      }, delayMs);
    },
    [addLog, clearReconnectTimers, persistDurationCheckpoint, stopMicrophone],
  );

  const handleServerMessage = useCallback(
    async (raw: string) => {
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(raw) as ServerWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        const sentAt =
          typeof msg.ts === 'number' && Number.isFinite(msg.ts)
            ? msg.ts
            : lastPingSentAtRef.current;
        if (typeof sentAt === 'number') {
          const rttMs = Math.max(1, Math.round(Date.now() - sentAt));
          lastPingSentAtRef.current = null;
          setDiagnostics((prev) => ({
            ...prev,
            backendLatencyMs: rttMs,
          }));
        }
        return;
      }

      if (msg.type === 'connected' || msg.type === 'mode_updated') {
        isSessionReadyRef.current = true;
        droppedByNetworkRef.current = false;
        retryCountRef.current = 0;
        lastHealthErrorRef.current = null;
        if (activeVoiceSessionStartedAtRef.current === null) {
          const now = Date.now();
          const resumedElapsedMs = sessionDurationStateRef.current.activeElapsedMs;
          activeVoiceSessionStartedAtRef.current = now - resumedElapsedMs;
          durationSegmentIdRef.current = `dur_${now}_${Math.random().toString(36).slice(2, 6)}`;
          durationSegmentStartedAtRef.current = now;
          setSessionDurationMs(resumedElapsedMs);
        }
        if (handshakeTimerRef.current !== null) {
          clearTimeout(handshakeTimerRef.current);
          handshakeTimerRef.current = null;
        }
        if (msg.resumeHandle) {
          resumeHandleRef.current = msg.resumeHandle;
        }
        setErrorMessage(null);
        setCosmicState('LISTENING');
        setDiagnostics((prev) => ({
          ...prev,
          activeModel: msg.model || prev.activeModel,
          activeVoice: msg.voice || prev.activeVoice,
          retryCount: 0,
          backendLatencyMs: msg.elapsedMs ?? prev.backendLatencyMs,
          sessionResumptionStatus: msg.resumed
            ? 'resumed'
            : msg.resumeHandle
              ? 'ready'
              : prev.sessionResumptionStatus,
        }));
        addLog(
          'info',
          'gemini',
          `${msg.type === 'mode_updated' ? 'Switched mode' : msg.resumed ? 'Resumed session' : 'Connected'} -> model=${msg.model}, voice=${msg.voice}, mode=${msg.mode}, elapsed=${msg.elapsedMs ?? 0}ms`,
        );
        return;
      }

      if (msg.type === 'session_resumption') {
        if (msg.handle) {
          resumeHandleRef.current = msg.handle;
        }
        setDiagnostics((prev) => ({
          ...prev,
          sessionResumptionStatus: msg.resumable ? 'ready' : prev.sessionResumptionStatus,
        }));
        addLog(
          'info',
          'gemini',
          `Session resumption token updated (resumable=${Boolean(msg.resumable)})`,
        );
        return;
      }

      if (msg.type === 'go_away') {
        addLog(
          'warn',
          'gemini',
          `Gemini Live GoAway received (timeLeft=${msg.timeLeft ?? 'unknown'}, resumable=${Boolean(
            msg.resumable,
          )})`,
        );
        if (!msg.resumable && userWantsLiveRef.current) {
          setCosmicState('RECONNECTING');
        }
        return;
      }

      if (msg.type === 'knowledge_sources' && msg.result) {
        setLiveKnowledge(msg.result);
        addLog(
          msg.result.ok ? 'info' : 'warn',
          'knowledge',
          `Live search (${msg.result.category}): "${msg.result.query}" -> ${msg.result.items.length} results (offline=${msg.result.offline})`,
        );
        return;
      }

      if (msg.type === 'dev_respect_status') {
        if (isAdminApp) {
          syncDeveloperRespectState(
            Boolean(msg.developerRespectMode),
            Boolean(msg.awaitingDevVerification),
          );
          if (msg.error) {
            setDevVerifyError(msg.error);
          } else {
            setDevVerifyError(null);
          }
        }
        return;
      }
      if (msg.type === 'audio' && msg.data) {
        await playPcmChunk(msg.data, msg.mimeType || 'audio/pcm;rate=24000');
        return;
      }

      if (msg.type === 'interrupted') {
        isLiveRapTurnRef.current = false;
        liveOutputBufferRef.current = '';
        clearAudioQueue('user-interrupted');
        setIsChatResponding(false);
        setCosmicState('LISTENING');
        addLog('info', 'playback', 'Gemini Live turn interrupted by user speech.');
        return;
      }

      if (msg.type === 'turn_complete') {
        isLiveRapTurnRef.current = false;
        liveOutputBufferRef.current = '';
        setIsChatResponding(false);
        if (activeSourcesRef.current.size === 0 && stateRef.current === 'SPEAKING') {
          setCosmicState('LISTENING');
        }
        return;
      }

      if (msg.type === 'input_transcript' && msg.text) {
        if (modeRef.current === 'badmash' && isRapRequestText(msg.text)) {
          isLiveRapTurnRef.current = true;
        }
        appendTranscript('user', msg.text, 'VOICE');
        return;
      }

      if (msg.type === 'output_transcript' && msg.text) {
        setIsChatResponding(false);
        liveOutputBufferRef.current = `${liveOutputBufferRef.current} ${msg.text}`.trim();
        if (modeRef.current === 'badmash' && isRapResponseText(liveOutputBufferRef.current)) {
          isLiveRapTurnRef.current = true;
        }
        appendTranscript('cosmic', msg.text, 'AI_RESPONSE');
        return;
      }

      if (msg.type === 'tool_call' && Array.isArray(msg.calls)) {
        const bridge = getCosmicNativeBridge();
        const responses: ToolResponsePayload[] = [];
        const now = Date.now();

        for (const call of msg.calls) {
          const callName = call.name as SafeActionName;
          const safeArgs = call.args || {};
          const sanitizedArgsStr = JSON.stringify(sanitizeActionArgsForLog(callName, safeArgs));

          // Idempotency / duplicate-action prevention within 8 seconds
          if (seenToolCallIdsRef.current.has(call.id)) {
            addLog('warn', 'tool', `Duplicate tool call ignored id=${call.id} (${call.name})`);
            continue;
          }
          seenToolCallIdsRef.current.add(call.id);
          if (seenToolCallIdsRef.current.size > 100) {
            const firstId = seenToolCallIdsRef.current.values().next().value;
            if (firstId) seenToolCallIdsRef.current.delete(firstId);
          }

          const dedupFingerprint = `${call.name}:${JSON.stringify(safeArgs)}`;
          const prevExecAt = recentToolFingerprintsRef.current.get(dedupFingerprint);
          const dedupWindowMs =
            call.name === 'sendWhatsAppMessage' ||
            call.name === 'openApp' ||
            call.name === 'openYouTubeSearch'
              ? 6000
              : 0;
          if (dedupWindowMs > 0 && prevExecAt && now - prevExecAt < dedupWindowMs) {
            addLog('warn', 'tool', `Prevented duplicate execution for ${call.name}`);
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: true,
                deduplicated: true,
                message: `Action ${call.name} was already executed a moment ago.`,
              },
            });
            continue;
          }

          addLog('info', 'tool', `Tool call received: ${call.name}(${sanitizedArgsStr})`);
          const startedAt = Date.now();

          if ((call.name === 'callContact' || call.name === 'makeCall') && safeArgs.confirmed !== true) {
            const label =
              typeof safeArgs.contactName === 'string' && safeArgs.contactName.trim()
                ? safeArgs.contactName.trim()
                : typeof safeArgs.phoneNumber === 'string'
                  ? safeArgs.phoneNumber.trim()
                  : 'Contact';
            const pendingConf: import('../types/cosmic.ts').PendingActionConfirmation = {
              id: `conf_${Date.now()}`,
              toolName: call.name as SafeActionName,
              title: `Confirm Call to ${label}`,
              description: `Cosmic prepared a phone call request for ${label}. Tap Confirm to open the dialer / place the call.`,
              args: safeArgs,
              sensitiveCategory: 'call',
              createdAt: Date.now(),
            };
            setPendingActionConfirmation(pendingConf);
            responses.push({
              id: call.id,
              name: call.name,
              response: {
                ok: false,
                requiresUserConfirmation: true,
                message: `Asking the user for confirmation before calling ${label}. Wait for user confirmation.`,
              },
            });
            continue;
          }

          let result: Awaited<ReturnType<typeof executeSafeToolCall>>;
          try {
            result = await Promise.race([
              executeSafeToolCall(call.name, safeArgs, bridge, modeRef.current),
              new Promise<never>((_, reject) => {
                window.setTimeout(() => reject(new Error(`Tool ${call.name} timed out.`)), 8000);
              }),
            ]);
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            addLog('error', 'tool', `Tool execution failed (${call.name}): ${errMsg}`);
            responses.push({
              id: call.id,
              name: call.name,
              response: { ok: false, message: errMsg, error: errMsg },
            });
            continue;
          }

          const durationMs = Date.now() - startedAt;
          if (result.logEntry.ok && dedupWindowMs > 0) {
            recentToolFingerprintsRef.current.set(dedupFingerprint, Date.now());
          }
          if (result.pendingDraft) {
            setPendingWhatsAppDraft(result.pendingDraft);
          } else if (result.clearDraft) {
            setPendingWhatsAppDraft(null);
          }
          if (result.pendingConfirmation) {
            setPendingActionConfirmation(result.pendingConfirmation);
          }

          setActionLogs((prev) => [result.logEntry, ...prev].slice(0, 30));
          addLog(
            result.logEntry.ok ? 'info' : 'warn',
            'tool',
            `Tool ${call.name} ${result.logEntry.ok ? 'completed' : 'failed'} (${durationMs}ms): ${result.logEntry.message}`,
          );
          responses.push({
            id: call.id,
            name: call.name,
            response: result.response,
          });
        }

        if (responses.length > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'tool_response',
              responses,
            }),
          );
        }
        return;
      }

      if (msg.type === 'session_closed') {
        isSessionReadyRef.current = false;
        clearAudioQueue('session-closed');
        if (msg.resumeHandle) {
          resumeHandleRef.current = msg.resumeHandle;
        }
        setDiagnostics((prev) => ({
          ...prev,
          lastCloseCode: msg.closeCode ?? prev.lastCloseCode,
          lastCloseReason: msg.reason ?? prev.lastCloseReason,
        }));
        addLog(
          'warn',
          'gemini',
          `Gemini session closed (code=${msg.closeCode ?? 'n/a'}, reason=${msg.reason ?? 'unknown'}, retryable=${msg.retryable !== false})`,
        );

        if (userWantsLiveRef.current) {
          if (msg.code === 'RESUMPTION_HANDLE_EXPIRED') {
            resumeHandleRef.current = null;
          }
          scheduleAutoReconnect({
            code: msg.code,
            message: msg.reason,
            closeCode: msg.closeCode,
            closeReason: msg.reason,
            retryable: msg.retryable,
          });
        } else if (stateRef.current !== 'IDLE') {
          setCosmicState('IDLE');
        }
        return;
      }

      if (msg.type === 'disconnected') {
        isSessionReadyRef.current = false;
        setIsChatResponding(false);
        clearAudioQueue('server-disconnected');
        if (!userWantsLiveRef.current) {
          setCosmicState('IDLE');
        }
        return;
      }

      if (msg.type === 'error') {
        const errText = msg.message || 'Unknown Gemini Live error.';
        addLog('error', 'gemini', `API Error [${msg.code ?? 'UNKNOWN'}]: ${errText}`);
        if (userWantsLiveRef.current && msg.retryable !== false) {
          scheduleAutoReconnect({
            code: msg.code,
            message: errText,
            retryable: msg.retryable,
          });
        } else {
          userWantsLiveRef.current = false;
          isSessionReadyRef.current = false;
          clearReconnectTimers();
          stopMicrophone();
          setErrorMessage(
            formatConnectionFailureReason({
              isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
              code: msg.code,
              serverMessage: errText,
            }),
          );
          setCosmicState('ERROR');
        }
      }
    },
    [
      addLog,
      appendTranscript,
      clearAudioQueue,
      clearReconnectTimers,
      playPcmChunk,
      scheduleAutoReconnect,
      stopMicrophone,
    ],
  );

  const disconnect = useCallback(() => {
    userWantsLiveRef.current = false;
    droppedByNetworkRef.current = false;
    isSessionReadyRef.current = false;
    retryCountRef.current = 0;
    resumeHandleRef.current = null;
    activeSessionIdRef.current = null;
    persistDurationCheckpoint('user_disconnect');
    activeVoiceSessionStartedAtRef.current = null;
    durationSegmentIdRef.current = null;
    durationSegmentStartedAtRef.current = null;
    clearReconnectTimers();
    clearAudioQueue('user-disconnect');
    stopMicrophone();
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'disconnect' }));
        }
        ws.close(1000, 'User powered off Cosmic AI');
      } catch {
        // ignore
      }
    }
    setCosmicState('IDLE');
    setErrorMessage(null);
    setMicNotice(null);
    lastPingSentAtRef.current = null;
    setDiagnostics((prev) => ({
      ...prev,
      retryCount: 0,
      sessionResumptionStatus: 'none',
      backendLatencyMs: null,
    }));
    addLog('info', 'gemini', 'Cosmic AI session powered off cleanly.');
  }, [addLog, clearAudioQueue, clearReconnectTimers, persistDurationCheckpoint, stopMicrophone]);

  const executeConnectAttempt = useCallback(
    async (isRetry: boolean) => {
      if (!userWantsLiveRef.current && isRetry) return;

      const startedIso = new Date().toISOString();
      if (!isRetry) {
        retryCountRef.current = 0;
        lastHealthErrorRef.current = null;
        setErrorMessage(null);
        setMicNotice(null);
        setCosmicState('CONNECTING');
      } else {
        setCosmicState('RECONNECTING');
      }

      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      setDiagnostics((prev) => ({
        ...prev,
        networkStatus: isOnline ? 'online' : 'offline',
      }));

      addLog(
        'info',
        'network',
        `Connection start=${startedIso} retry=${retryCountRef.current} online=${isOnline}`,
      );

      if (!isOnline) {
        scheduleAutoReconnect({
          code: 'OFFLINE',
          message: 'Device network is offline.',
          retryable: true,
        });
        return;
      }

      try {
        // 1. Ensure AudioContext + Microphone on initial power-on (and keep alive across retries)
        const ctx = await ensureAudioContext();
        try {
          await startMicrophone(ctx);
          if (!isRetry) setIsMicMuted(false);
        } catch (micErr) {
          const micMsg = micErr instanceof Error ? micErr.message : String(micErr);
          setIsMicMuted(true);
          setMicNotice(micMsg);
        }

        if (!userWantsLiveRef.current) return;

        // 2. Probe backend health concurrently so cold wakeups never block WebSocket handshake
        const httpBase = resolveHttpBaseUrl(backendUrlRef.current);
        const healthUrl = `${httpBase}/api/health`;
        void probeVoiceBackendHealth(healthUrl, 3500).then((health) => {
          setDiagnostics((prev) => ({ ...prev, backendLatencyMs: health.latencyMs }));
          if (health.reachable) {
            lastHealthErrorRef.current = null;
            addLog(
              'info',
              'network',
              `Backend health OK (${health.latencyMs}ms, hasApiKey=${String(health.hasApiKey)})`,
            );
            if (health.hasApiKey === false) {
              userWantsLiveRef.current = false;
              droppedByNetworkRef.current = false;
              stopMicrophone();
              if (wsRef.current) {
                try {
                  wsRef.current.close(4003, 'Missing GEMINI_API_KEY');
                } catch {
                  // ignore
                }
              }
              setErrorMessage(
                'GEMINI_API_KEY is missing on the voice backend. Configure it in Settings > Secrets.',
              );
              setCosmicState('ERROR');
            }
          } else {
            lastHealthErrorRef.current = health.error || 'Health check timed out';
            addLog(
              'warn',
              'network',
              `Backend health probe warning (${health.latencyMs}ms): ${lastHealthErrorRef.current}`,
            );
          }
        });

        if (!userWantsLiveRef.current) return;

        // 3. Close any previous socket strictly before creating a fresh one (zero duplicate sessions)
        if (wsRef.current) {
          const stale = wsRef.current;
          wsRef.current = null;
          isSessionReadyRef.current = false;
          try {
            stale.close();
          } catch {
            // ignore
          }
        }

        const wsUrl = resolveLiveWsUrl(backendUrlRef.current);
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        if (handshakeTimerRef.current !== null) clearTimeout(handshakeTimerRef.current);
        handshakeTimerRef.current = window.setTimeout(() => {
          if (wsRef.current === ws && !isSessionReadyRef.current && userWantsLiveRef.current) {
            addLog(
              'warn',
              'network',
              `WebSocket handshake timed out (${WS_HANDSHAKE_TIMEOUT_MS}ms) -> ${wsUrl}`,
            );
            try {
              ws.close(4000, 'Handshake timeout');
            } catch {
              // ignore
            }
          }
        }, WS_HANDSHAKE_TIMEOUT_MS);

        let socketErrored = false;

        ws.onopen = () => {
          if (wsRef.current !== ws) {
            ws.close();
            return;
          }
          addLog(
            'info',
            'gemini',
            `WebSocket open -> ${wsUrl} (resumeHandle=${resumeHandleRef.current ? 'present' : 'none'})`,
          );
          void (async () => {
            const idToken = isAdminApp ? await getCurrentUserIdToken() : null;
            if (wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
            ws.send(
              JSON.stringify({
                type: 'connect',
                badmashMode: modeRef.current === 'badmash',
                appFlavor,
                ...(idToken ? { idToken } : {}),
                ...(isAdminApp && isOwnerRef.current
                  ? {
                      developerRespectMode: developerRespectModeRef.current,
                      awaitingDevVerification: awaitingDevVerificationRef.current,
                    }
                  : {}),
                resumeHandle: resumeHandleRef.current,
                features: featuresRef.current,
                conversationMemory: buildUnifiedMemoryContextEntries(
                  unifiedConversationsRef.current,
                  activeSessionIdRef.current,
                  transcriptsRef.current,
                ),
              }),
            );
          })();

          if (pingIntervalRef.current !== null) clearInterval(pingIntervalRef.current);
          const sendTimestampedPing = () => {
            if (ws.readyState === WebSocket.OPEN) {
              const now = Date.now();
              lastPingSentAtRef.current = now;
              ws.send(JSON.stringify({ type: 'ping', ts: now }));
            }
          };
          sendTimestampedPing();
          pingIntervalRef.current = window.setInterval(sendTimestampedPing, 10000);
        };

        ws.onmessage = (event) => {
          if (wsRef.current !== ws) return;
          void handleServerMessage(String(event.data));
        };

        ws.onerror = () => {
          socketErrored = true;
          addLog('warn', 'network', `WebSocket transport error on ${wsUrl}.`);
        };

        ws.onclose = (ev) => {
          if (wsRef.current !== ws) return;
          wsRef.current = null;
          isSessionReadyRef.current = false;
          if (handshakeTimerRef.current !== null) {
            clearTimeout(handshakeTimerRef.current);
            handshakeTimerRef.current = null;
          }
          if (pingIntervalRef.current !== null) {
            clearInterval(pingIntervalRef.current);
            pingIntervalRef.current = null;
          }
          clearAudioQueue('ws-closed');
          setDiagnostics((prev) => ({
            ...prev,
            lastCloseCode: ev.code,
            lastCloseReason: ev.reason || (socketErrored ? 'Transport error' : 'Closed'),
          }));
          addLog(
            'warn',
            'network',
            `WebSocket closed code=${ev.code} reason="${ev.reason || 'none'}" wantedLive=${userWantsLiveRef.current}`,
          );

          if (userWantsLiveRef.current) {
            scheduleAutoReconnect({
              code: socketErrored ? 'WS_TRANSPORT_ERROR' : 'WS_CLOSED',
              closeCode: ev.code,
              closeReason: ev.reason || (socketErrored ? 'Connection interrupted' : 'Closed'),
              retryable: true,
            });
          } else {
            stopMicrophone();
            if (stateRef.current !== 'ERROR' && stateRef.current !== 'IDLE') {
              setCosmicState('IDLE');
            }
          }
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        addLog('error', 'gemini', `Connect setup exception: ${msg}`);
        if (userWantsLiveRef.current) {
          scheduleAutoReconnect({
            code: 'CLIENT_CONNECT_EXCEPTION',
            message: msg,
            retryable: true,
          });
        } else {
          setErrorMessage(msg);
          setCosmicState('ERROR');
          stopMicrophone();
        }
      }
    },
    [
      addLog,
      clearAudioQueue,
      ensureAudioContext,
      handleServerMessage,
      scheduleAutoReconnect,
      startMicrophone,
      stopMicrophone,
    ],
  );

  useEffect(() => {
    connectAttemptFnRef.current = executeConnectAttempt;
  }, [executeConnectAttempt]);

  const connect = useCallback(async () => {
    if (stateRef.current === 'CONNECTING') return;

    if (isSecurityBlockedRef.current) {
      setErrorMessage(
        securityMessageRef.current ||
          'App integrity check failed. Uninstall tampering tools to continue.',
      );
      return;
    }

    if (isBannedRef.current && !isOwnerRef.current) {
      setErrorMessage(
        bannedReasonRef.current || 'Your account has been suspended by the administrator.',
      );
      return;
    }

    const voiceCheck = canUseVoiceSession(
      usageQuotaRef.current,
      modeRef.current,
      isPremiumRef.current,
    );
    if (!voiceCheck.allowed) {
      const reason = voiceCheck.reason || DAILY_LIMIT_REACHED_MESSAGE;
      setUpgradePromptReason(reason);
      setSubscriptionModalOpen(true);
      setErrorMessage(reason);
      return;
    }

    // Strict mutual exclusion: cancel text speech output before starting Live Voice
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    activeChannelRef.current = 'voice';
    setActiveChannelState('voice');

    const voiceBucket = getConversationBucketKey(modeRef.current, 'voice');
    const currentBucketId = bucketConvIdsRef.current[voiceBucket];
    if (currentBucketId) {
      syncViewForBucket(modeRef.current, 'voice', currentBucketId);
    } else {
      const now = Date.now();
      const freshId = `conv_${now}_${Math.random().toString(36).slice(2, 7)}`;
      bucketConvIdsRef.current[voiceBucket] = freshId;
      activeSessionIdRef.current = freshId;
      activeSessionStartedAtRef.current = now;
      setActiveConversationId(freshId);
      setTranscripts([]);
      transcriptsRef.current = [];
    }

    clearReconnectTimers();
    userWantsLiveRef.current = true;
    await executeConnectAttempt(false);
  }, [clearReconnectTimers, executeConnectAttempt, syncViewForBucket]);

  const retryMicrophone = useCallback(async () => {
    try {
      const ctx = await ensureAudioContext();
      await startMicrophone(ctx);
      setIsMicMuted(false);
      setMicNotice(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setIsMicMuted(true);
      setMicNotice(msg);
    }
  }, [ensureAudioContext, startMicrophone]);

  const speakTextReplyViaTts = useCallback(
    async (text: string, speakMode: CosmicMode, force = false) => {
      if ((!force && !voiceOutputEnabledRef.current) || !text.trim()) return;
      // Avoid overlapping if Live WebSocket audio is already queued
      if (!force && activeSourcesRef.current.size > 0) return;
      if (force) {
        clearAudioQueue('manual-speak-button');
      }

      const isRapTurn =
        speakMode === 'badmash' &&
        (lastTextPromptWasRapRef.current || isRapResponseText(text));
      const playbackRate = resolveSpeechRateForPlayback(speakMode, isRapTurn);

      const base = resolveHttpBaseUrl(backendUrlRef.current);
      try {
        const idToken = await getCurrentUserIdToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;

        const res = await fetchWithTimeout(
          `${base}/api/tts`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              text: text.slice(0, 2200),
              mode: speakMode,
              isRap: isRapTurn,
            }),
          },
          10000,
        );
        if (!force && !voiceOutputEnabledRef.current) return;
        const { parsed: data } = await safeParseJsonResponse<{
          ok?: boolean;
          audioBase64?: string;
        }>(res, 'TTS');
        if (res.ok && data?.ok && data.audioBase64) {
          const ctx = await ensureAudioContext();
          if (ctx.state !== 'running') {
            await ctx.resume();
          }
          const gainNode = masterGainRef.current;
          if (!gainNode || (!force && !voiceOutputEnabledRef.current)) return;

          const bytes = base64ToUint8(data.audioBase64);
          const arrayBuf = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(arrayBuf).set(bytes);
          const audioBuffer = await ctx.decodeAudioData(arrayBuf);
          if (!force && !voiceOutputEnabledRef.current) return;

          clearAudioQueue('tts-reply');
          const source = ctx.createBufferSource();
          source.buffer = audioBuffer;
          source.playbackRate.value = playbackRate;
          source.connect(badmashBassFilterRef.current ?? gainNode);

          activeSourcesRef.current.add(source);
          setCosmicState('SPEAKING');
          source.onended = () => {
            activeSourcesRef.current.delete(source);
            try {
              source.disconnect();
            } catch {
              // ignore
            }
            if (activeSourcesRef.current.size === 0 && stateRef.current === 'SPEAKING') {
              setCosmicState(
                wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current
                  ? 'LISTENING'
                  : 'IDLE',
              );
            }
          };
          source.start();
          return;
        }
      } catch (err) {
        addLog(
          'warn',
          'playback',
          `Gemini TTS fallback to browser speech: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      // Clean browser speechSynthesis fallback when backend TTS is unreachable
      if (
        (force || voiceOutputEnabledRef.current) &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window
      ) {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(
            normalizeTaporiTextForSpeech(text, speakMode) || text,
          );
          utterance.lang = 'hi-IN';
          utterance.rate = playbackRate;
          utterance.onstart = () => {
            if (stateRef.current === 'IDLE') setCosmicState('SPEAKING');
          };
          utterance.onend = () => {
            if (stateRef.current === 'SPEAKING' && activeSourcesRef.current.size === 0) {
              setCosmicState(
                wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current
                  ? 'LISTENING'
                  : 'IDLE',
              );
            }
          };
          window.speechSynthesis.speak(utterance);
        } catch {
          // ignore speechSynthesis failure
        }
      }
    },
    [addLog, clearAudioQueue, ensureAudioContext],
  );

  const sendTextMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      if (isSecurityBlockedRef.current) {
        setErrorMessage(
          securityMessageRef.current ||
            'App integrity check failed. Uninstall tampering tools to continue.',
        );
        return;
      }

      if (isBannedRef.current && !isOwnerRef.current) {
        setErrorMessage(
          bannedReasonRef.current || 'Your account has been suspended by the administrator.',
        );
        return;
      }

      const textCheck = canUseTextMessage(
        usageQuotaRef.current,
        modeRef.current,
        isPremiumRef.current,
      );
      if (!textCheck.allowed) {
        const reason = textCheck.reason || DAILY_LIMIT_REACHED_MESSAGE;
        setUpgradePromptReason(reason);
        setSubscriptionModalOpen(true);
        setErrorMessage(reason);
        return;
      }

      // Enforce Text vs Voice mutual exclusion: voice session cannot stay active while texting
      if (wsRef.current || stateRef.current !== 'IDLE') {
        disconnect();
      }
      if (activeChannelRef.current !== 'text') {
        activeChannelRef.current = 'text';
        setActiveChannelState('text');
        syncViewForBucket(modeRef.current, 'text');
      }

      setErrorMessage(null);
      setLiveKnowledge(null);
      setStreamingReply(null);
      setLiveSearchStatus(null);

      // Add typed message immediately into active mode's TEXT bucket
      appendTranscript('user', trimmed, 'TEXT');

      const activeModeAtSend = modeRef.current;
      lastTextPromptWasRapRef.current =
        activeModeAtSend === 'badmash' && isRapRequestText(trimmed);
      if (activeModeAtSend === 'badmash' && !isPremiumRef.current) {
        recordQuotaDelta({ badmashTextDelta: 1 });
      }

      setIsChatResponding(true);
      const base = resolveHttpBaseUrl(backendUrlRef.current);
      const recentCosmicOpeners = transcriptsRef.current
        .filter((t) => t.speaker === 'cosmic')
        .map((t) => t.text.split(/(?<=[.!?])\s+/)[0] || t.text)
        .slice(-6);

      try {
        const startedAt = Date.now();
        const requestBody = JSON.stringify({
          message: trimmed,
          mode: activeModeAtSend,
          appFlavor,
          ...(isAdminApp && isOwnerRef.current
            ? {
                developerRespectMode: developerRespectModeRef.current,
                awaitingDevVerification: awaitingDevVerificationRef.current,
              }
            : {}),
          features: featuresRef.current,
          recentResponses: recentCosmicOpeners,
          conversationMemory: buildUnifiedMemoryContextEntries(
            unifiedConversationsRef.current,
            activeSessionIdRef.current,
            transcriptsRef.current,
          ),
        });

        let res: Response | null = null;
        let parsedResult: {
          parsed: {
            ok?: boolean;
            reply?: string;
            mode?: CosmicMode;
            liveKnowledge?: LiveKnowledgeSearchResult | null;
            clientToolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
            developerRespectMode?: boolean;
            awaitingDevVerification?: boolean;
            error?: string;
          } | null;
          errorMessage?: string;
        } = { parsed: null };

        const idToken = await getCurrentUserIdToken();
        const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) reqHeaders.Authorization = `Bearer ${idToken}`;
        if (entitlementRef.current.entitlementToken) {
          reqHeaders['X-Cosmic-Entitlement'] = entitlementRef.current.entitlementToken;
        }

        const candidateBases =
          base && !isPackagedApkOrigin() ? [base, ''] : [base, base];

        const handleClientToolsAndSpeech = async (
          replyText: string,
          replyMode: CosmicMode,
          knowledgeData?: LiveKnowledgeSearchResult | null,
          toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>,
        ) => {
          if (knowledgeData) {
            setLiveKnowledge(knowledgeData);
          }

          appendTranscript('cosmic', replyText, 'AI_RESPONSE');

          if (Array.isArray(toolCalls) && toolCalls.length > 0) {
            const bridge = getCosmicNativeBridge();
            for (const call of toolCalls) {
              const callArgs = call.args || {};
              if (
                (call.name === 'callContact' || call.name === 'makeCall') &&
                callArgs.confirmed !== true
              ) {
                const label =
                  typeof callArgs.contactName === 'string' && callArgs.contactName.trim()
                    ? callArgs.contactName.trim()
                    : typeof callArgs.phoneNumber === 'string'
                      ? callArgs.phoneNumber.trim()
                      : 'Contact';
                setPendingActionConfirmation({
                  id: `conf_${Date.now()}`,
                  toolName: call.name as SafeActionName,
                  title: `Confirm Call to ${label}`,
                  description: `Cosmic prepared a phone call request for ${label}. Tap Confirm to open the dialer / place the call.`,
                  args: callArgs,
                  sensitiveCategory: 'call',
                  createdAt: Date.now(),
                });
                continue;
              }
              const toolRes = await executeSafeToolCall(
                call.name,
                callArgs,
                bridge,
                activeModeAtSend,
              );
              if (toolRes.pendingDraft) setPendingWhatsAppDraft(toolRes.pendingDraft);
              else if (toolRes.clearDraft) setPendingWhatsAppDraft(null);
              if (toolRes.pendingConfirmation) {
                setPendingActionConfirmation(toolRes.pendingConfirmation);
              }
              setActionLogs((prev) => [toolRes.logEntry, ...prev].slice(0, 30));
            }
          }

          if (voiceOutputEnabledRef.current) {
            void speakTextReplyViaTts(replyText, replyMode);
          }
        };

        // 1. Try real-time SSE streaming endpoint (/api/chat/stream) first with abort watchdog
        let streamHandled = false;
        const streamController = new AbortController();
        let streamIdleTimer: number | null = window.setTimeout(
          () => streamController.abort(),
          16000,
        );
        const resetStreamIdleTimer = () => {
          if (streamIdleTimer !== null) clearTimeout(streamIdleTimer);
          streamIdleTimer = window.setTimeout(() => streamController.abort(), 20000);
        };
        try {
          const streamBase = candidateBases[0];
          const streamRes = await fetch(`${streamBase}/api/chat/stream`, {
            method: 'POST',
            headers: reqHeaders,
            body: requestBody,
            signal: streamController.signal,
          });
          const contentType = streamRes.headers.get('content-type') || '';
          if (streamRes.ok && contentType.includes('text/event-stream') && streamRes.body) {
            const reader = streamRes.body.getReader();
            const decoder = new TextDecoder();
            let sseBuffer = '';
            let streamedAccum = '';
            let latestStreamKnowledge: LiveKnowledgeSearchResult | null = null;
            let donePayload: {
              reply?: string;
              mode?: CosmicMode;
              liveKnowledge?: LiveKnowledgeSearchResult | null;
              clientToolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
              developerRespectMode?: boolean;
              awaitingDevVerification?: boolean;
            } | null = null;
            let sseError: string | null = null;

            while (true) {
              resetStreamIdleTimer();
              const { value, done } = await reader.read();
              if (done) break;
              sseBuffer += decoder.decode(value, { stream: true });
              const frames = sseBuffer.split('\n\n');
              sseBuffer = frames.pop() ?? '';
              for (const frame of frames) {
                const line = frame
                  .split('\n')
                  .find((l) => l.startsWith('data: '));
                if (!line) continue;
                try {
                  const ev = JSON.parse(line.slice(6)) as {
                    type?: string;
                    phase?: LiveSearchStatus['phase'];
                    category?: string;
                    query?: string;
                    message?: string;
                    timestamp?: string;
                    liveKnowledge?: LiveKnowledgeSearchResult | null;
                    text?: string;
                    reply?: string;
                    mode?: CosmicMode;
                    clientToolCalls?: Array<{
                      id: string;
                      name: string;
                      args: Record<string, unknown>;
                    }>;
                    developerRespectMode?: boolean;
                    awaitingDevVerification?: boolean;
                    error?: string;
                  };
                  if (ev.type === 'status' && ev.message) {
                    setLiveSearchStatus({
                      phase: ev.phase || 'searching',
                      category: ev.category || 'general',
                      query: ev.query || trimmed,
                      message: ev.message,
                      timestamp: ev.timestamp || new Date().toISOString(),
                    });
                  } else if (ev.type === 'sources' && ev.liveKnowledge) {
                    latestStreamKnowledge = ev.liveKnowledge;
                    setLiveKnowledge(ev.liveKnowledge);
                  } else if (ev.type === 'chunk' && typeof ev.text === 'string') {
                    streamedAccum += ev.text;
                    setStreamingReply(streamedAccum);
                  } else if (ev.type === 'done') {
                    donePayload = ev;
                  } else if (ev.type === 'error' && ev.error) {
                    sseError = ev.error;
                  }
                } catch {
                  // Ignore malformed SSE frame
                }
              }
            }

            if (donePayload?.reply) {
              const rttMs = Math.max(1, Date.now() - startedAt);
              setDiagnostics((prev) => ({ ...prev, backendLatencyMs: rttMs }));
              setStreamingReply(null);
              setLiveSearchStatus(null);
              if (
                isAdminApp &&
                (typeof donePayload.developerRespectMode === 'boolean' ||
                  typeof donePayload.awaitingDevVerification === 'boolean')
              ) {
                syncDeveloperRespectState(
                  Boolean(donePayload.developerRespectMode),
                  Boolean(donePayload.awaitingDevVerification),
                );
              }
              await handleClientToolsAndSpeech(
                donePayload.reply,
                donePayload.mode || activeModeAtSend,
                donePayload.liveKnowledge ?? latestStreamKnowledge,
                donePayload.clientToolCalls,
              );
              streamHandled = true;
            } else if (streamedAccum.trim()) {
              const rttMs = Math.max(1, Date.now() - startedAt);
              setDiagnostics((prev) => ({ ...prev, backendLatencyMs: rttMs }));
              setStreamingReply(null);
              setLiveSearchStatus(null);
              await handleClientToolsAndSpeech(
                streamedAccum.trim(),
                activeModeAtSend,
                latestStreamKnowledge,
              );
              streamHandled = true;
            } else if (sseError) {
              addLog('warn', 'network', `Stream ended early, falling back to /api/chat: ${sseError}`);
            }
          }
        } catch (streamErr) {
          addLog(
            'warn',
            'network',
            `SSE stream unavailable (${streamErr instanceof Error ? streamErr.message : String(streamErr)}), using /api/chat.`,
          );
        } finally {
          if (streamIdleTimer !== null) {
            clearTimeout(streamIdleTimer);
            streamIdleTimer = null;
          }
        }

        if (streamHandled) {
          return;
        }
        setStreamingReply(null);
        setLiveSearchStatus(null);

        // 2. Standard JSON fallback (/api/chat) with timeout & automatic transient network retries
        const maxFallbackAttempts = Math.max(2, candidateBases.length);
        for (let attempt = 0; attempt < maxFallbackAttempts; attempt++) {
          const targetBase = candidateBases[Math.min(attempt, candidateBases.length - 1)];
          try {
            res = await fetchWithTimeout(
              `${targetBase}/api/chat`,
              {
                method: 'POST',
                headers: reqHeaders,
                body: requestBody,
              },
              16000,
            );
            parsedResult = await safeParseJsonResponse(res, 'Cosmic Chat API');
            const looksLikeWarmupHtml =
              !parsedResult.parsed &&
              parsedResult.errorMessage?.includes('HTML instead of JSON');

            if (res.ok && parsedResult.parsed?.ok) {
              if (targetBase === '' && base !== '') {
                try {
                  window.localStorage.removeItem(BACKEND_STORAGE_KEY);
                } catch {
                  // ignore
                }
                setBackendUrlState('');
              }
              break;
            }

            if (
              attempt < maxFallbackAttempts - 1 &&
              (looksLikeWarmupHtml || isTransientNetworkFailure(null, res.status))
            ) {
              await new Promise((resolve) => window.setTimeout(resolve, 450 * (attempt + 1)));
              continue;
            }
            break;
          } catch (fallbackErr) {
            if (attempt < maxFallbackAttempts - 1 && isTransientNetworkFailure(fallbackErr)) {
              addLog(
                'warn',
                'network',
                `Chat request blip (attempt ${attempt + 1}/${maxFallbackAttempts}), retrying...`,
              );
              await new Promise((resolve) => window.setTimeout(resolve, 450 * (attempt + 1)));
              continue;
            }
            throw fallbackErr;
          }
        }

        const rttMs = Math.max(1, Date.now() - startedAt);
        setDiagnostics((prev) => ({ ...prev, backendLatencyMs: rttMs }));

        const data = parsedResult.parsed;
        const parseErr = parsedResult.errorMessage;

        if (!res?.ok || !data?.ok || !data.reply) {
          const errMsg =
            data?.error ||
            parseErr ||
            'Unable to get response from Cosmic AI right now. Check your network and try again.';
          setErrorMessage(errMsg);
          addLog('error', 'gemini', `Text chat failed: ${errMsg}`);
          return;
        }

        if (
          isAdminApp &&
          (typeof data.developerRespectMode === 'boolean' ||
            typeof data.awaitingDevVerification === 'boolean')
        ) {
          syncDeveloperRespectState(
            Boolean(data.developerRespectMode),
            Boolean(data.awaitingDevVerification),
          );
        }

        await handleClientToolsAndSpeech(
          data.reply,
          data.mode || activeModeAtSend,
          data.liveKnowledge,
          data.clientToolCalls,
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? `Network error while messaging Cosmic AI: ${err.message}`
            : 'Network error while messaging Cosmic AI.';
        setErrorMessage(msg);
        addLog('error', 'network', msg);
      } finally {
        setIsChatResponding(false);
        setStreamingReply(null);
        setLiveSearchStatus(null);
      }
    },
    [
      addLog,
      appendTranscript,
      disconnect,
      recordQuotaDelta,
      speakTextReplyViaTts,
      syncViewForBucket,
    ],
  );

  const toggleVoiceOutput = useCallback(() => {
    setVoiceOutputEnabled((prev) => {
      const next = !prev;
      voiceOutputEnabledRef.current = next;
      saveVoiceOutputPreference(next);
      if (!next) {
        clearAudioQueue('voice-output-toggled-off');
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
        }
        if (stateRef.current === 'SPEAKING') {
          setCosmicState(
            wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current
              ? 'LISTENING'
              : 'IDLE',
          );
        }
      }
      addLog('info', 'playback', next ? 'Voice output enabled (Voice ON).' : 'Voice output muted (Voice OFF, text only).');
      return next;
    });
  }, [addLog, clearAudioQueue]);

  const toggleLiveVoiceOutput = useCallback(() => {
    setLiveVoiceOutputEnabled((prev) => {
      const next = !prev;
      liveVoiceOutputEnabledRef.current = next;
      if (!next) {
        clearAudioQueue('live-voice-muted');
        if (stateRef.current === 'SPEAKING') {
          setCosmicState(
            wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current
              ? 'LISTENING'
              : 'IDLE',
          );
        }
      }
      addLog('info', 'playback', next ? 'Live voice speaker enabled.' : 'Live voice speaker muted.');
      return next;
    });
  }, [addLog, clearAudioQueue]);

  const setModeDirect = useCallback(
    (next: CosmicMode) => {
      if (modeRef.current === next) return;
      modeRef.current = next;
      setMode(next);
      resumeHandleRef.current = null;
      syncViewForBucket(next, activeChannelRef.current);
      addLog(
        'info',
        'gemini',
        next === 'badmash'
          ? 'BADMASH MODE ON -> Switching Cosmic Ball to Purple + Don Voice (Charon).'
          : 'NORMAL MODE ON -> Switching Cosmic Ball to Blue + Voice (Zephyr).',
      );
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        const targetBucketId =
          bucketConvIdsRef.current[getConversationBucketKey(next, 'voice')];
        const voiceConv = targetBucketId
          ? unifiedConversationsRef.current.find((c) => c.conversationId === targetBucketId)
          : null;
        clearAudioQueue('mode-switch');
        wsRef.current.send(
          JSON.stringify({
            type: 'set_mode',
            badmashMode: next === 'badmash',
            appFlavor,
            ...(isAdminApp && isOwnerRef.current
              ? {
                  developerRespectMode: developerRespectModeRef.current,
                  awaitingDevVerification: awaitingDevVerificationRef.current,
                }
              : {}),
            features: featuresRef.current,
            conversationMemory: buildUnifiedMemoryContextEntries(
              unifiedConversationsRef.current,
              targetBucketId ?? null,
              voiceConv ? conversationToTranscripts(voiceConv) : [],
            ),
          }),
        );
      }
    },
    [addLog, appFlavor, clearAudioQueue, isAdminApp, syncViewForBucket],
  );

  const setActiveChannel = useCallback(
    (nextChannel: ConversationChannel) => {
      if (activeChannelRef.current === nextChannel) return;
      activeChannelRef.current = nextChannel;
      setActiveChannelState(nextChannel);
      if (nextChannel === 'text') {
        if (wsRef.current || stateRef.current !== 'IDLE') {
          disconnect();
        }
      } else {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
        }
        clearAudioQueue('switch-to-voice-channel');
      }
      syncViewForBucket(modeRef.current, nextChannel);
    },
    [clearAudioQueue, disconnect, syncViewForBucket],
  );

  const openHistoryConversation = useCallback(
    (conversationId: string): { channel: ConversationChannel; mode: CosmicMode } | null => {
      const target = unifiedConversationsRef.current.find(
        (c) => c.conversationId === conversationId,
      );
      if (!target) return null;
      const targetChannel: ConversationChannel =
        target.conversationType === 'VOICE' ? 'voice' : 'text';
      const bucket = getConversationBucketKey(target.activeMode, targetChannel);
      bucketConvIdsRef.current[bucket] = target.conversationId;
      activeChannelRef.current = targetChannel;
      setActiveChannelState(targetChannel);
      if (targetChannel === 'text' && (wsRef.current || stateRef.current !== 'IDLE')) {
        disconnect();
      }
      modeRef.current = target.activeMode;
      setMode(target.activeMode);
      activeSessionIdRef.current = target.conversationId;
      activeSessionStartedAtRef.current = target.createdAt;
      setActiveConversationId(target.conversationId);
      const restored = conversationToTranscripts(target);
      transcriptsRef.current = restored;
      setTranscripts(restored);
      setLiveKnowledge(null);
      setErrorMessage(null);
      addLog(
        'info',
        'gemini',
        `Opened saved conversation "${target.title}" (${restored.length} messages).`,
      );
      return { channel: targetChannel, mode: target.activeMode };
    },
    [addLog, disconnect],
  );

  const handleAdResolution = useCallback(
    (trigger: AdTriggerType, outcome: AdResolutionOutcome) => {
      if (adWatchdogTimerRef.current !== null) {
        clearTimeout(adWatchdogTimerRef.current);
        adWatchdogTimerRef.current = null;
      }
      const hasNativeBridge = Boolean(getCosmicNativeBridge()?.triggerRewardedAd);
      const { state: nextState, event } = resolveRewardedAdOutcome(
        adTriggerStateRef.current,
        trigger,
        outcome,
        hasNativeBridge,
        modeRef.current,
      );
      adTriggerStateRef.current = nextState;
      setPendingPowerOnUnlock(false);
      setAdElapsedActiveMs(0);
      setLastAdRuleEvent(event);

      addLog('info', 'bridge', `Rewarded Ad rule event: ${JSON.stringify(event)}`);

      if (
        (outcome === 'completed' || outcome === 'skipped') &&
        userUidRef.current &&
        !isOwnerRef.current
      ) {
        void recordAdWatchInCloud(userUidRef.current);
        setUserProfile((prev) =>
          prev ? { ...prev, adsWatchedCount: (prev.adsWatchedCount ?? 0) + 1 } : prev,
        );
      }

      if (trigger === 'power_on') {
        if (event.grant_power_on) {
          setPowerOnAdNotice(null);
          void connect();
        } else {
          setPowerOnAdNotice('Please try again.');
        }
      } else if (trigger === 'extra_time') {
        setExtraTimeAdBusy(false);
        const targetMode = extraTimeTargetModeRef.current;
        const granted = shouldGrantExtraTimeForOutcome(trigger, outcome, hasNativeBridge);
        if (!granted) {
          setExtraTimeStatusMessage(null);
          setExtraTimeErrorMessage('Watch full ad to get +2 minutes. Please try again.');
          return;
        }
        const trustedNow = getTrustedNowMs();
        const reward = applyExtraTimeAdReward(usageQuotaRef.current, targetMode, trustedNow);
        if (!reward.granted) {
          setExtraTimeStatusMessage(null);
          setExtraTimeErrorMessage(
            `${targetMode === 'badmash' ? 'Badmash' : 'Normal'} mode watch-ad limit over. Fresh access resets after 24h (${formatResetCountdown(trustedNow)}).`,
          );
          return;
        }
        usageQuotaRef.current = reward.quota;
        setUsageQuota(reward.quota);
        if (userUidRef.current) {
          saveUserUsageQuota(userUidRef.current, reward.quota);
          void syncDailyQuotaToCloud(userUidRef.current, reward.quota).catch(() => {});
        }
        setExtraTimeErrorMessage(null);
        setExtraTimeStatusMessage(
          `+2 minutes unlocked for ${targetMode === 'badmash' ? 'Badmash' : 'Normal'} mode (${reward.status.remainingCount}/${reward.status.maxCount} left today).`,
        );
        setUpgradePromptReason(null);
        setErrorMessage(null);
      }
    },
    [addLog, connect],
  );

  const dispatchRewardedAdTrigger = useCallback(
    (trigger: AdTriggerType) => {
      if (isAdminApp || isPremiumRef.current) {
        if (trigger === 'power_on') {
          void connect();
        }
        if (trigger === 'extra_time') {
          setExtraTimeAdBusy(false);
        }
        return;
      }
      const bridge = getCosmicNativeBridge();
      if (bridge?.triggerRewardedAd) {
        if (adWatchdogTimerRef.current !== null) {
          clearTimeout(adWatchdogTimerRef.current);
        }
        // Watchdog ensures ad state NEVER deadlocks; NEVER grants Power On or Extra Time without ad completion
        const watchdogMs = trigger === 'power_on' || trigger === 'extra_time' ? 15_000 : 20_000;
        adWatchdogTimerRef.current = window.setTimeout(() => {
          if (trigger === 'power_on') {
            if (adTriggerStateRef.current.pendingPowerOn) {
              handleAdResolution('power_on', 'ad_not_loaded');
            }
          } else if (trigger === 'extra_time') {
            handleAdResolution('extra_time', 'ad_not_loaded');
          } else if (adTriggerStateRef.current.isAdActive) {
            handleAdResolution(trigger, 'not_ready');
          }
        }, watchdogMs);
        void bridge
          .triggerRewardedAd(trigger)
          .then((res) => {
            if (!res.ok) {
              handleAdResolution(
                trigger,
                trigger === 'power_on' || trigger === 'extra_time' ? 'ad_not_loaded' : 'not_ready',
              );
            }
          })
          .catch(() => {
            handleAdResolution(
              trigger,
              trigger === 'power_on' || trigger === 'extra_time' ? 'ad_not_loaded' : 'not_ready',
            );
          });
      } else {
        handleAdResolution(trigger, 'fallback_no_fill_or_error');
      }
    },
    [connect, handleAdResolution, isAdminApp],
  );

  const watchAdForExtraTime = useCallback(
    (targetMode: CosmicMode) => {
      if (extraTimeAdBusy || isPremiumRef.current || isAdminApp) return;
      const trustedNow = getTrustedNowMs();
      const status = getExtraTimeAdStatus(usageQuotaRef.current, targetMode, false);
      if (!status.allowed) {
        setExtraTimeStatusMessage(null);
        setExtraTimeErrorMessage(
          `${targetMode === 'badmash' ? 'Badmash' : 'Normal'} mode watch-ad limit (${status.maxCount}/day) is over. Fresh access resets after 24h (${formatResetCountdown(trustedNow)}).`,
        );
        return;
      }
      extraTimeTargetModeRef.current = targetMode;
      setExtraTimeErrorMessage(null);
      setExtraTimeStatusMessage(null);
      setExtraTimeAdBusy(true);
      dispatchRewardedAdTrigger('extra_time');
    },
    [dispatchRewardedAdTrigger, extraTimeAdBusy, isAdminApp],
  );

  const requestPowerOnWithAd = useCallback(() => {
    if (stateRef.current === 'CONNECTING') return;

    if (isSecurityBlockedRef.current) {
      setErrorMessage(
        securityMessageRef.current ||
          'App integrity check failed. Uninstall tampering tools to continue.',
      );
      return;
    }

    if (isBannedRef.current && !isOwnerRef.current) {
      setErrorMessage(
        bannedReasonRef.current || 'Your account has been suspended by the administrator.',
      );
      return;
    }

    const voiceCheck = canUseVoiceSession(
      usageQuotaRef.current,
      modeRef.current,
      isPremiumRef.current,
    );
    if (!voiceCheck.allowed) {
      const reason = voiceCheck.reason || DAILY_LIMIT_REACHED_MESSAGE;
      setUpgradePromptReason(reason);
      setSubscriptionModalOpen(true);
      setErrorMessage(reason);
      return;
    }

    const evaluation = evaluatePowerOnRequest(
      adTriggerStateRef.current,
      isPremiumRef.current,
    );
    adTriggerStateRef.current = evaluation.state;
    if (evaluation.action === 'grant_instant_power_on') {
      setPendingPowerOnUnlock(false);
      setPowerOnAdNotice(null);
      void connect();
      return;
    }
    if (evaluation.action === 'trigger_rewarded_ad' && evaluation.trigger) {
      setPendingPowerOnUnlock(true);
      setPowerOnAdNotice(null);
      dispatchRewardedAdTrigger(evaluation.trigger);
    }
  }, [connect, dispatchRewardedAdTrigger]);

  const requestPermissionWithDisclosure = useCallback(
    (kind: PermissionDisclosureKind, onProceed: () => void) => {
      const storageKey = kind === 'microphone' ? MIC_DISCLOSURE_KEY : CONTACTS_DISCLOSURE_KEY;
      const alreadyAck = loadBooleanStorageFlag(storageKey);
      const micAlreadyGranted =
        kind === 'microphone' && diagnostics.micPermission === 'granted';

      if (alreadyAck || micAlreadyGranted) {
        onProceed();
        return;
      }

      pendingDisclosureActionRef.current = onProceed;
      setPendingPermissionDisclosure(kind);
    },
    [diagnostics.micPermission],
  );

  const confirmPermissionDisclosure = useCallback(() => {
    const kind = pendingPermissionDisclosure;
    if (!kind) return;
    const storageKey = kind === 'microphone' ? MIC_DISCLOSURE_KEY : CONTACTS_DISCLOSURE_KEY;
    saveBooleanStorageFlag(storageKey, true);
    setPendingPermissionDisclosure(null);
    const nextAction = pendingDisclosureActionRef.current;
    pendingDisclosureActionRef.current = null;
    nextAction?.();
  }, [pendingPermissionDisclosure]);

  const dismissPermissionDisclosure = useCallback(() => {
    setPendingPermissionDisclosure(null);
    pendingDisclosureActionRef.current = null;
    addLog('info', 'mic', 'Permission disclosure declined; continuing smoothly with text chat.');
  }, [addLog]);

  const togglePower = useCallback(async () => {
    if (stateRef.current === 'IDLE' || stateRef.current === 'ERROR') {
      requestPermissionWithDisclosure('microphone', requestPowerOnWithAd);
    } else {
      disconnect();
    }
  }, [disconnect, requestPermissionWithDisclosure, requestPowerOnWithAd]);

  const toggleMicMute = useCallback(async () => {
    if (stateRef.current === 'IDLE' || stateRef.current === 'ERROR') {
      requestPermissionWithDisclosure('microphone', requestPowerOnWithAd);
      return;
    }
    if (!micStreamRef.current) {
      requestPermissionWithDisclosure('microphone', () => {
        void retryMicrophone();
      });
      return;
    }
    setIsMicMuted((prev) => {
      const next = !prev;
      addLog('info', 'mic', next ? 'Microphone muted.' : 'Microphone unmuted.');
      return next;
    });
  }, [addLog, requestPermissionWithDisclosure, requestPowerOnWithAd, retryMicrophone]);

  const toggleBadmashMode = useCallback(() => {
    if (modeRef.current === 'badmash') {
      setModeDirect('normal');
      trackCosmicEvent('cosmic_mode_switch', { mode: 'normal' });
      return;
    }
    if (badmash15PlusAcknowledgedRef.current) {
      setModeDirect('badmash');
      trackCosmicEvent('cosmic_mode_switch', { mode: 'badmash' });
    } else {
      setPendingBadmashDisclaimerOpen(true);
    }
  }, [setModeDirect]);

  const confirmBadmash15Plus = useCallback(() => {
    badmash15PlusAcknowledgedRef.current = true;
    setBadmash15PlusAcknowledged(true);
    saveBooleanStorageFlag(BADMASH_15PLUS_ACK_KEY, true);
    setPendingBadmashDisclaimerOpen(false);
    setModeDirect('badmash');
    trackCosmicEvent('badmash_15plus_accepted', { mode: 'badmash' });
    if (firebaseAuth.currentUser) {
      void ensureUserProfile(firebaseAuth.currentUser, true)
        .then((p) => setUserProfile(p))
        .catch(() => {});
    }
  }, [setModeDirect]);

  const cancelBadmash15Plus = useCallback(() => {
    setPendingBadmashDisclaimerOpen(false);
  }, []);

  const reportOrBlockMessage = useCallback(
    async (payload: {
      entry: TranscriptEntry;
      reason: SafetyReportReason;
      actionTaken: 'report' | 'block';
    }) => {
      const { entry, reason, actionTaken } = payload;
      const reportRecord: SafetyReportRecord = {
        reportId: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        messageId: entry.id,
        conversationId: activeSessionIdRef.current || 'active',
        messageExcerpt: entry.text.slice(0, 400),
        mode: entry.mode,
        reason,
        actionTaken,
        timestamp: Date.now(),
      };

      if (typeof window !== 'undefined') {
        try {
          const prevRaw = window.localStorage.getItem(SAFETY_REPORTS_KEY);
          const prevList = prevRaw ? (JSON.parse(prevRaw) as SafetyReportRecord[]) : [];
          const nextList = [reportRecord, ...(Array.isArray(prevList) ? prevList : [])].slice(0, 50);
          window.localStorage.setItem(SAFETY_REPORTS_KEY, JSON.stringify(nextList));
        } catch {
          // ignore storage errors
        }
      }

      if (actionTaken === 'block') {
        setBlockedMessageIds((prev) => {
          const next = new Set(prev);
          next.add(entry.id);
          if (typeof window !== 'undefined') {
            try {
              window.localStorage.setItem(
                BLOCKED_MESSAGES_KEY,
                JSON.stringify(Array.from(next)),
              );
            } catch {
              // ignore storage errors
            }
          }
          return next;
        });
      }

      if (userUidRef.current) {
        void saveSafetyReportToCloud(userUidRef.current, reportRecord).catch((err) => {
          reportCosmicError(err, 'save_safety_report');
        });
      }

      const base = resolveHttpBaseUrl(backendUrlRef.current);
      try {
        const idToken = await getCurrentUserIdToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        await fetch(`${base}/api/safety/report`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messageId: reportRecord.messageId,
            reason: reportRecord.reason,
            actionTaken: reportRecord.actionTaken,
            mode: reportRecord.mode,
          }),
        });
      } catch {
        // local record already saved safely
      }

      trackCosmicEvent('cosmic_safety_report', {
        actionTaken,
        mode: entry.mode,
      });
      addLog(
        'info',
        'gemini',
        `Safety feedback recorded (${actionTaken}): ${reason}`,
      );
    },
    [addLog],
  );

  const updateFeatures = useCallback(
    (patch: Partial<CosmicFeaturesConfig>) => {
      setFeatures((prev) => {
        const sanitizedPatch: Partial<CosmicFeaturesConfig> = { ...patch };
        if (typeof sanitizedPatch.speechRate === 'number') {
          sanitizedPatch.speechRate = clampSpeechRate(sanitizedPatch.speechRate);
        }
        const next: CosmicFeaturesConfig = { ...prev, ...sanitizedPatch };
        try {
          window.localStorage.setItem(FEATURES_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        const promptAffectingChange = Object.keys(sanitizedPatch).some(
          (key) => key !== 'speechRate',
        );
        featuresRef.current = next;
        addLog(
          'info',
          'gemini',
          promptAffectingChange
            ? `Updated entertainment features: ${JSON.stringify(sanitizedPatch)}`
            : `Updated AI speech rate (Normal & Badmash): ${next.speechRate.toFixed(2)}x`,
        );
        if (promptAffectingChange && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          resumeHandleRef.current = null;
          wsRef.current.send(
            JSON.stringify({
              type: 'update_features',
              features: next,
              conversationMemory: buildUnifiedMemoryContextEntries(
                unifiedConversationsRef.current,
                activeSessionIdRef.current,
                transcriptsRef.current,
              ),
            }),
          );
        }
        return next;
      });
    },
    [addLog],
  );

  const runLiveKnowledgeSearch = useCallback(
    async (query: string, category = 'general'): Promise<LiveKnowledgeSearchResult> => {
      if (isSecurityBlockedRef.current) {
        const reason =
          securityMessageRef.current || 'App integrity check failed.';
        return {
          ok: false,
          query,
          category,
          fetchedAt: new Date().toISOString(),
          offline: false,
          summary: reason,
          items: [],
          sources: [],
          error: reason,
        };
      }

      if (isBannedRef.current && !isOwnerRef.current) {
        const reason =
          bannedReasonRef.current || 'Your account has been suspended by the administrator.';
        return {
          ok: false,
          query,
          category,
          fetchedAt: new Date().toISOString(),
          offline: false,
          summary: reason,
          items: [],
          sources: [],
          error: reason,
        };
      }

      const liveCheck = canUseLiveKnowledge(usageQuotaRef.current, isPremiumRef.current);
      if (!liveCheck.allowed) {
        const reason = liveCheck.reason || DAILY_LIMIT_REACHED_MESSAGE;
        setUpgradePromptReason(reason);
        setSubscriptionModalOpen(true);
        return {
          ok: false,
          query,
          category,
          fetchedAt: new Date().toISOString(),
          offline: false,
          summary: reason,
          items: [],
          sources: [],
          error: reason,
        };
      }

      if (!isPremiumRef.current) {
        recordQuotaDelta({ liveSearchDelta: 1 });
      }

      const base = resolveHttpBaseUrl(backendUrlRef.current);
      try {
        const idToken = await getCurrentUserIdToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        if (entitlementRef.current.entitlementToken) {
          headers['X-Cosmic-Entitlement'] = entitlementRef.current.entitlementToken;
        }
        const res = await fetch(`${base}/api/knowledge/search`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ query, category }),
        });
        const { parsed, errorMessage: parseErr } =
          await safeParseJsonResponse<LiveKnowledgeSearchResult>(res, 'Live Knowledge API');
        if (!parsed) {
          throw new Error(parseErr || `Live knowledge request failed (HTTP ${res.status}).`);
        }
        const data = parsed;
        setLiveKnowledge(data);
        addLog(
          data.ok ? 'info' : 'warn',
          'knowledge',
          `Live search "${query}" -> ${data.items?.length ?? 0} results (ok=${data.ok})`,
        );
        return data;
      } catch (err) {
        const offlineResult: LiveKnowledgeSearchResult = {
          ok: false,
          query,
          category,
          fetchedAt: new Date().toISOString(),
          offline: true,
          summary:
            'Live information is temporarily unavailable right now. Check your internet connection and retry.',
          items: [],
          sources: [],
          error: err instanceof Error ? err.message : String(err),
        };
        setLiveKnowledge(offlineResult);
        addLog('warn', 'knowledge', `Live search offline/failed: ${offlineResult.error}`);
        return offlineResult;
      } finally {
        setLiveSearchStatus(null);
      }
    },
    [addLog, recordQuotaDelta],
  );

  const runLiveEngineSearch = useCallback(
    async (
      route: 'search' | 'weather' | 'sports' | 'youtube' | 'currency' | 'world-time',
      query: string,
    ): Promise<LiveKnowledgeSearchResult> => {
      const trimmed = query.trim();
      if (!trimmed) {
        return {
          ok: false,
          query: '',
          category: route,
          fetchedAt: new Date().toISOString(),
          offline: false,
          summary: 'Please enter a query first.',
          items: [],
          sources: [],
        };
      }
      if (route === 'search') {
        return runLiveKnowledgeSearch(trimmed, 'breaking');
      }
      const categoryMap: Record<string, string> = {
        weather: 'weather',
        sports: 'sports',
        youtube: 'youtube',
        currency: 'currency',
        'world-time': 'world-time',
      };
      return runLiveKnowledgeSearch(trimmed, categoryMap[route] || 'general');
    },
    [runLiveKnowledgeSearch],
  );

  const refreshLiveAlerts = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (bridge?.getLiveAlerts) {
      const nativeRules = await bridge.getLiveAlerts();
      if (Array.isArray(nativeRules)) {
        setLiveAlerts(nativeRules);
        saveLiveAlertsToStorage(nativeRules);
        return nativeRules;
      }
    }
    return loadLiveAlertsFromStorage();
  }, []);

  const addLiveAlert = useCallback(
    async (payload: {
      category: LiveAlertRule['category'];
      title: string;
      query: string;
      city?: string;
      intervalMinutes: number;
    }) => {
      const bridge = getCosmicNativeBridge();
      if (bridge?.scheduleLiveAlert) {
        const res = await bridge.scheduleLiveAlert(
          payload.category,
          payload.title,
          payload.query,
          payload.city || '',
          payload.intervalMinutes,
        );
        if (res.ok) {
          await refreshLiveAlerts();
        }
        return res;
      }

      const rule: LiveAlertRule = {
        id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        category: payload.category,
        title: payload.title.trim() || payload.query.trim(),
        query: payload.query.trim(),
        city: payload.city?.trim() || undefined,
        intervalMinutes: Math.max(15, payload.intervalMinutes || 60),
        enabled: true,
        createdAt: Date.now(),
        lastCheckedAt: null,
        lastAlertAt: null,
        lastSummary: null,
      };
      setLiveAlerts((prev) => {
        const next = [rule, ...prev].slice(0, 20);
        saveLiveAlertsToStorage(next);
        return next;
      });
      return { ok: true, message: `Saved alert "${rule.title}" (every ${rule.intervalMinutes}m).` };
    },
    [refreshLiveAlerts],
  );

  const toggleLiveAlert = useCallback(
    async (alertId: string, enabled: boolean) => {
      const bridge = getCosmicNativeBridge();
      if (bridge?.toggleLiveAlert) {
        await bridge.toggleLiveAlert(alertId, enabled);
        await refreshLiveAlerts();
        return;
      }
      setLiveAlerts((prev) => {
        const next = prev.map((a) => (a.id === alertId ? { ...a, enabled } : a));
        saveLiveAlertsToStorage(next);
        return next;
      });
    },
    [refreshLiveAlerts],
  );

  const deleteLiveAlert = useCallback(
    async (alertId: string) => {
      const bridge = getCosmicNativeBridge();
      if (bridge?.deleteLiveAlert) {
        await bridge.deleteLiveAlert(alertId);
        await refreshLiveAlerts();
        return;
      }
      setLiveAlerts((prev) => {
        const next = prev.filter((a) => a.id !== alertId);
        saveLiveAlertsToStorage(next);
        return next;
      });
    },
    [refreshLiveAlerts],
  );

  const runLiveAlertNow = useCallback(
    async (alertId: string) => {
      const bridge = getCosmicNativeBridge();
      if (bridge?.runLiveAlertNow) {
        const res = await bridge.runLiveAlertNow(alertId);
        await refreshLiveAlerts();
        return res;
      }
      const rule = liveAlerts.find((a) => a.id === alertId);
      if (!rule) return { ok: false, message: 'Alert rule not found.' };
      const base = resolveHttpBaseUrl(backendUrlRef.current);
      try {
        const idToken = await getCurrentUserIdToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        const res = await fetch(`${base}/api/live/alert-check`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            category: rule.category,
            query: rule.query,
            city: rule.city,
          }),
        });
        const { parsed } = await safeParseJsonResponse<{
          ok?: boolean;
          headline?: string;
          summary?: string;
          fetchedAt?: string;
          error?: string;
        }>(res, 'Live Alert Check');
        const nowIso = parsed?.fetchedAt || new Date().toISOString();
        const summary = parsed?.summary || parsed?.error || 'Check failed';
        setLiveAlerts((prev) => {
          const next = prev.map((a) =>
            a.id === alertId
              ? { ...a, lastCheckedAt: nowIso, lastAlertAt: parsed?.ok ? nowIso : a.lastAlertAt, lastSummary: summary }
              : a,
          );
          saveLiveAlertsToStorage(next);
          return next;
        });
        return { ok: Boolean(parsed?.ok), message: summary };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Alert check failed.',
        };
      }
    },
    [liveAlerts, refreshLiveAlerts],
  );

  const testSpeaker = useCallback(async () => {
    try {
      const ctx = await ensureAudioContext();
      if (ctx.state !== 'running') {
        await ctx.resume();
      }
      const gain = masterGainRef.current;
      if (!gain) throw new Error('Master GainNode missing.');

      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, ctx.currentTime);

      env.gain.setValueAtTime(0.0001, ctx.currentTime);
      env.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.03);
      env.gain.setValueAtTime(0.22, ctx.currentTime + 0.42);
      env.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.58);

      osc.connect(env);
      env.connect(gain);

      osc.start();
      osc.stop(ctx.currentTime + 0.6);

      const summary = `440Hz tone played via AudioContext (${ctx.state}, ${ctx.sampleRate}Hz) -> GainNode -> destination.`;
      setSpeakerTestResult(summary);
      addLog('info', 'playback', summary);
    } catch (err) {
      const msg = `Speaker test failed: ${err instanceof Error ? err.message : String(err)}`;
      setSpeakerTestResult(msg);
      addLog('error', 'playback', msg);
    }
  }, [addLog, ensureAudioContext]);

  const runManualSafeAction = useCallback(
    async (name: string, args: Record<string, unknown>) => {
      const bridge = getCosmicNativeBridge();
      const { logEntry } = await executeSafeToolCall(name, args, bridge, modeRef.current);
      setActionLogs((prev) => [logEntry, ...prev].slice(0, 30));
      addLog(
        logEntry.ok ? 'info' : 'warn',
        'tool',
        `Manual action ${name} -> ${logEntry.message}`,
      );
      return logEntry;
    },
    [addLog],
  );

  // Monitor browser online/offline transitions & foreground resume to auto-recover dropped sessions
  useEffect(() => {
    const attemptNetworkRecovery = (source: string) => {
      if (
        (userWantsLiveRef.current || droppedByNetworkRef.current) &&
        (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) &&
        (stateRef.current === 'RECONNECTING' ||
          stateRef.current === 'ERROR' ||
          droppedByNetworkRef.current)
      ) {
        addLog('info', 'network', `Auto-recovering live voice session (${source}).`);
        userWantsLiveRef.current = true;
        droppedByNetworkRef.current = false;
        retryCountRef.current = 0;
        clearReconnectTimers();
        void executeConnectAttempt(true);
      }
    };

    const handleOnline = () => {
      setDiagnostics((prev) => ({ ...prev, networkStatus: 'online' }));
      addLog('info', 'network', 'Network connection restored (online).');
      attemptNetworkRecovery('online-event');
    };

    const handleOffline = () => {
      setDiagnostics((prev) => ({ ...prev, networkStatus: 'offline' }));
      addLog('warn', 'network', 'Network connection lost (offline).');
    };

    const handleVisibilityRecovery = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        attemptNetworkRecovery('app-foreground');
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityRecovery);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityRecovery);
    };
  }, [addLog, clearReconnectTimers, executeConnectAttempt]);

  // Monitor microphone permission & device changes cleanly
  useEffect(() => {
    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          setDiagnostics((prev) => ({ ...prev, micPermission: status.state }));
          status.onchange = () => {
            setDiagnostics((prev) => ({ ...prev, micPermission: status.state }));
            if (status.state === 'granted') {
              setMicNotice(null);
            }
          };
        })
        .catch(() => {
          // Permissions API for microphone unsupported in some browsers
        });
    }

    const onDeviceChange = () => {
      addLog('info', 'mic', 'Audio media devices changed.');
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    return () => {
      cancelled = true;
      if (permStatus) {
        permStatus.onchange = null;
      }
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, [addLog]);

  // Pre-warm backend when packaged APK launches
  useEffect(() => {
    if (!isPackagedApkOrigin()) return;
    const base = resolveHttpBaseUrl(backendUrl);
    fetch(`${base}/api/health`).catch(() => {
      // silent background wake-up only
    });
  }, [backendUrl]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      userWantsLiveRef.current = false;
      isSessionReadyRef.current = false;
      clearReconnectTimers();
      clearAudioQueue('unmount');
      stopMicrophone();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
    };
  }, [clearAudioQueue, clearReconnectTimers, stopMicrophone]);

  const updateBackendUrl = useCallback(
    (nextUrl: string) => {
      const cleaned = nextUrl.trim().replace(/\/+$/, '');
      if (
        cleaned &&
        !/^https:\/\//i.test(cleaned) &&
        !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(cleaned)
      ) {
        addLog('warn', 'bridge', 'Backend server URL must use HTTPS.');
        return false;
      }
      try {
        if (cleaned) {
          window.localStorage.setItem(BACKEND_STORAGE_KEY, cleaned);
        } else {
          window.localStorage.removeItem(BACKEND_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
      const resolved = cleaned || (isPackagedApkOrigin() ? DEFAULT_ANDROID_BACKEND_URL : '');
      setBackendUrlState(resolved);
      if (resolved) {
        void getCosmicNativeBridge()?.setBackendUrl?.(resolved);
      }
      addLog(
        'info',
        'bridge',
        cleaned ? `Updated voice backend URL -> ${cleaned}` : 'Reset voice backend URL to default.',
      );
      return true;
    },
    [addLog],
  );

  const confirmWhatsAppDraft = useCallback(async () => {
    const draft = pendingWhatsAppDraft;
    if (!draft) return;
    const bridge = getCosmicNativeBridge();
    const res = await executeSafeToolCall(
      'sendWhatsAppMessage',
      {
        contactName: draft.contactName,
        message: draft.message,
        confirmed: true,
      },
      bridge,
    );
    setActionLogs((prev) => [res.logEntry, ...prev].slice(0, 30));
    addLog(
      res.logEntry.ok ? 'info' : 'warn',
      'tool',
      `WhatsApp draft confirmed -> ${res.logEntry.message}`,
    );
    if (res.logEntry.ok) {
      setPendingWhatsAppDraft(null);
    }
    if (wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current) {
      wsRef.current.send(
        JSON.stringify({
          type: 'text',
          text: res.logEntry.ok
            ? `[System Action Result: User confirmed WhatsApp draft for ${draft.contactName}. ${res.logEntry.message}]`
            : `[System Action Result: WhatsApp draft could not be opened: ${res.logEntry.message}]`,
        }),
      );
    }
  }, [addLog, pendingWhatsAppDraft]);

  const dismissWhatsAppDraft = useCallback(() => {
    setPendingWhatsAppDraft(null);
    addLog('info', 'tool', 'User cancelled pending WhatsApp draft.');
  }, [addLog]);

  const confirmPendingAction = useCallback(async () => {
    const pending = pendingActionConfirmation;
    if (!pending) return;
    setPendingActionConfirmation(null);
    const bridge = getCosmicNativeBridge();
    const res = await executeSafeToolCall(
      pending.toolName,
      { ...pending.args, confirmed: true },
      bridge,
      modeRef.current,
    );
    setActionLogs((prev) => [res.logEntry, ...prev].slice(0, 30));
    addLog(
      res.logEntry.ok ? 'info' : 'warn',
      'tool',
      `Confirmed action ${pending.toolName} -> ${res.logEntry.message}`,
    );
    if (wsRef.current?.readyState === WebSocket.OPEN && isSessionReadyRef.current) {
      wsRef.current.send(
        JSON.stringify({
          type: 'text',
          text: `[System Action Result: User confirmed ${pending.toolName}. ${res.logEntry.message}]`,
        }),
      );
    }
  }, [addLog, pendingActionConfirmation]);

  const dismissPendingAction = useCallback(() => {
    setPendingActionConfirmation(null);
    addLog('info', 'tool', 'User cancelled sensitive action confirmation.');
  }, [addLog]);

  const refreshAutomationData = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (!bridge) {
      await refreshLiveAlerts();
      return;
    }
    const [status, history] = await Promise.all([
      bridge.getAutomationStatus ? bridge.getAutomationStatus() : Promise.resolve(null),
      bridge.getAutomationHistory ? bridge.getAutomationHistory() : Promise.resolve([]),
      refreshLiveAlerts(),
    ]);
    if (status) setAutomationStatus(status);
    if (Array.isArray(history)) setAutomationHistory(history);
  }, [refreshLiveAlerts]);

  const stopAllAutomation = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (!bridge?.stopAllAutomation) {
      addLog('info', 'tool', 'Stopped active automation requests.');
      return;
    }
    const res = await bridge.stopAllAutomation();
    addLog(res.ok ? 'info' : 'warn', 'tool', res.message);
    await refreshAutomationData();
  }, [addLog, refreshAutomationData]);

  const bgAssistantWebStateRef = useRef<BackgroundAssistantState>(
    (() => {
      if (typeof window !== 'undefined') {
        try {
          const raw = window.localStorage.getItem('cosmic_bg_assistant_web_v1');
          if (raw) {
            const parsed = JSON.parse(raw) as BackgroundAssistantState;
            if (parsed && typeof parsed === 'object') return parsed;
          }
        } catch {
          // ignore
        }
      }
      return createInitialBackgroundAssistantState();
    })(),
  );
  const [bgAssistantStatus, setBgAssistantStatus] = useState<BackgroundAssistantStatusView>(() =>
    getBackgroundAssistantStatusView(bgAssistantWebStateRef.current),
  );
  const [bgAssistantNotice, setBgAssistantNotice] = useState<string | null>(null);
  const [bgAssistantAdBusy, setBgAssistantAdBusy] = useState<boolean>(false);

  const applyNativeBgSnapshot = useCallback((raw: Record<string, unknown>) => {
    const unlocked = Boolean(raw.isUnlocked);
    const enabled = Boolean(raw.enabled);
    const adsCompletedCount = Number(raw.adsCompletedCount ?? 0) || 0;
    const adsRemaining = Number(raw.adsRemaining ?? BG_ASSISTANT_REQUIRED_ADS);
    const unlockRemainingMs = Number(raw.unlockRemainingMs ?? 0) || 0;
    const normalRemainingMs =
      raw.normalRemainingMs != null
        ? Number(raw.normalRemainingMs)
        : BG_ASSISTANT_MODE_LIMIT_MS;
    const badmashRemainingMs =
      raw.badmashRemainingMs != null
        ? Number(raw.badmashRemainingMs)
        : BG_ASSISTANT_MODE_LIMIT_MS;
    const statusRaw = String(raw.status ?? 'LOCKED_NEEDS_ADS');
    const mappedStatus: BackgroundAssistantStatusView['status'] =
      statusRaw === 'UNLOCKED_ACTIVE' ||
      statusRaw === 'UNLOCKED_IDLE_WAITING' ||
      statusRaw === 'UNLOCKED_PAUSED' ||
      statusRaw === 'EXPIRED'
        ? statusRaw
        : 'LOCKED_NEEDS_ADS';
    const statusLabel = !unlocked
      ? `Locked · ${adsRemaining} ad${adsRemaining === 1 ? '' : 's'} remaining`
      : !enabled
        ? 'Unlocked · Turned OFF'
        : mappedStatus === 'UNLOCKED_ACTIVE'
          ? `Active (${raw.activeMode === 'badmash' ? 'Badmash' : 'Normal'} session)`
          : 'Ready · Idle (timer paused)';

    setBgAssistantStatus({
      enabled,
      isUnlocked: unlocked,
      status: mappedStatus,
      statusLabel,
      adsCompletedCount,
      adsRemaining,
      requiredAds: Number(raw.requiredAds ?? BG_ASSISTANT_REQUIRED_ADS),
      unlockExpiresAtMs: Number(raw.unlockExpiresAtMs ?? 0) || 0,
      unlockRemainingMs,
      normalUsedMs: Number(raw.normalUsedMs ?? 0) || 0,
      normalRemainingMs,
      normalLimitReached: Boolean(raw.normalLimitReached),
      badmashUsedMs: Number(raw.badmashUsedMs ?? 0) || 0,
      badmashRemainingMs,
      badmashLimitReached: Boolean(raw.badmashLimitReached),
      nextResetAtMs: Number(raw.nextResetAtMs ?? 0) || 0,
      nextResetInMs: Number(raw.nextResetInMs ?? 0) || 0,
      activeMode:
        raw.activeMode === 'badmash' || raw.activeMode === 'normal' ? raw.activeMode : null,
      isTimerRunning: Boolean(raw.isTimerRunning),
      normalWakeWord: String(raw.normalWakeWord ?? BG_WAKE_WORD_NORMAL),
      badmashWakeWord: String(raw.badmashWakeWord ?? BG_WAKE_WORD_BADMASH),
      limitMessageNormal: String(raw.limitMessageNormal ?? BG_LIMIT_MESSAGE_NORMAL),
      limitMessageBadmash: String(raw.limitMessageBadmash ?? BG_LIMIT_MESSAGE_BADMASH),
    });
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      __onCosmicBackgroundAssistantState?: (snapshot: Record<string, unknown>) => void;
    };
    win.__onCosmicBackgroundAssistantState = (snapshot) => {
      if (snapshot && typeof snapshot === 'object') {
        applyNativeBgSnapshot(snapshot);
      }
    };
    const bridge = getCosmicNativeBridge();
    if (bridge?.getBackgroundAssistantState) {
      void bridge.getBackgroundAssistantState().then((snapshot) => {
        if (snapshot) applyNativeBgSnapshot(snapshot);
      });
    }
    return () => {
      delete win.__onCosmicBackgroundAssistantState;
    };
  }, [applyNativeBgSnapshot]);

  const refreshBgAssistantState = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (bridge?.getBackgroundAssistantState) {
      const snap = await bridge.getBackgroundAssistantState();
      if (snap) applyNativeBgSnapshot(snap);
      return;
    }
    setBgAssistantStatus(getBackgroundAssistantStatusView(bgAssistantWebStateRef.current));
  }, [applyNativeBgSnapshot]);

  const watchBgAssistantUnlockAd = useCallback(async () => {
    if (bgAssistantAdBusy) return;
    const bridge = getCosmicNativeBridge();
    if (!bridge?.requestBgAssistantUnlockAd) {
      setBgAssistantNotice(
        'Rewarded ads unlock Background Assistant inside the COSMIC Android APK.',
      );
      return;
    }
    setBgAssistantAdBusy(true);
    setBgAssistantNotice('Loading rewarded ad to unlock Background Assistant...');
    try {
      const res = await bridge.requestBgAssistantUnlockAd();
      if (!res.ok) {
        setBgAssistantAdBusy(false);
        setBgAssistantNotice(res.message || 'Rewarded ad unavailable. Please try again.');
      }
    } catch {
      setBgAssistantAdBusy(false);
      setBgAssistantNotice('Rewarded ad failed to load. It was not counted.');
    }
  }, [bgAssistantAdBusy]);

  const toggleBackgroundAssistant = useCallback(
    async (wantEnabled: boolean) => {
      const bridge = getCosmicNativeBridge();
      if (bridge?.setBackgroundAssistantEnabled) {
        const res = wantEnabled
          ? await (bridge.startBackgroundAssistant?.(modeRef.current, true) ??
              bridge.setBackgroundAssistantEnabled(true))
          : await bridge.setBackgroundAssistantEnabled(false);
        setBgAssistantNotice(res.message);
        if (res.data) applyNativeBgSnapshot(res.data);
        await refreshAutomationData();
        return res;
      }
      const next = setWebBgAssistantEnabled(bgAssistantWebStateRef.current, wantEnabled, Date.now());
      bgAssistantWebStateRef.current = next.state;
      try {
        window.localStorage.setItem('cosmic_bg_assistant_web_v1', JSON.stringify(next.state));
      } catch {
        // ignore
      }
      setBgAssistantStatus(getBackgroundAssistantStatusView(next.state));
      const message = next.ok
        ? wantEnabled
          ? 'Background Assistant turned ON.'
          : 'Background Assistant turned OFF.'
        : next.reason || 'Watch 4 rewarded ads to unlock Background Assistant.';
      setBgAssistantNotice(message);
      return { ok: next.ok, message };
    },
    [applyNativeBgSnapshot, refreshAutomationData],
  );

  const startBackgroundAssistant = useCallback(
    async (showOverlay = true) => {
      const bridge = getCosmicNativeBridge();
      if (!bridge?.startBackgroundAssistant) {
        const msg = 'Background Assistant service requires the Android APK.';
        setBgAssistantNotice(msg);
        return { ok: false, message: msg };
      }
      const res = await bridge.startBackgroundAssistant(modeRef.current, showOverlay);
      setBgAssistantNotice(res.message);
      if (res.data) applyNativeBgSnapshot(res.data);
      await refreshAutomationData();
      return res;
    },
    [applyNativeBgSnapshot, refreshAutomationData],
  );

  const stopBackgroundAssistant = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (!bridge?.stopBackgroundAssistant) {
      const msg = 'Background Assistant service requires the Android APK.';
      setBgAssistantNotice(msg);
      return { ok: false, message: msg };
    }
    const res = await bridge.stopBackgroundAssistant();
    setBgAssistantNotice(res.message);
    if (res.data) applyNativeBgSnapshot(res.data);
    await refreshAutomationData();
    return res;
  }, [applyNativeBgSnapshot, refreshAutomationData]);

  const openAutomationControlCenter = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (!bridge?.openAutomationControlCenter) {
      return { ok: false, message: 'Native Compose Control Center requires the Android APK.' };
    }
    return bridge.openAutomationControlCenter();
  }, []);

  const clearNativeAutomationHistory = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (bridge?.clearAutomationHistory) {
      await bridge.clearAutomationHistory();
      setAutomationHistory([]);
    }
  }, []);

  const updateBlockedApps = useCallback(
    async (packages: string[]) => {
      const bridge = getCosmicNativeBridge();
      if (bridge?.setBlockedApps) {
        await bridge.setBlockedApps(packages);
        await refreshAutomationData();
      }
    },
    [refreshAutomationData],
  );

  const verifyPlayPurchaseWithServer = useCallback(
    async (productId: string, purchaseToken: string) => {
      const base = resolveHttpBaseUrl(backendUrlRef.current);
      setBillingBusy(true);
      setBillingErrorMessage(null);
      try {
        const idToken = await getCurrentUserIdToken();
        if (!idToken) {
          throw new Error('Please sign in first to link your Google Play subscription.');
        }
        const res = await fetch(`${base}/api/billing/verify-play-purchase`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ productId, purchaseToken }),
        });
        const { parsed, errorMessage: parseErr } = await safeParseJsonResponse<{
          ok?: boolean;
          entitlement?: SubscriptionEntitlementState;
          notice?: string;
          error?: string;
        }>(res, 'Play Billing Verification');

        if (!res.ok || !parsed?.ok || !parsed.entitlement?.isPremium) {
          throw new Error(
            parsed?.error || parseErr || 'Unable to verify Google Play purchase.',
          );
        }

        entitlementRef.current = parsed.entitlement;
        isPremiumRef.current =
          isEntitlementCurrentlyActive(parsed.entitlement) ||
          isOwnerAdminEmail(firebaseAuth.currentUser?.email);
        setEntitlement(parsed.entitlement);
        if (userUidRef.current) {
          saveStoredEntitlement(userUidRef.current, parsed.entitlement);
          void saveVerifiedSubscriptionReceiptToCloud(userUidRef.current, parsed.entitlement);
          setUserProfile((prev) =>
            prev
              ? {
                  ...prev,
                  subscriptionTier: 'pro',
                  activePlanId: parsed.entitlement?.planId ?? prev.activePlanId ?? null,
                }
              : prev,
          );
        }
        setUpgradePromptReason(null);
        setBillingStatusMessage(
          parsed.notice || 'Cosmic Pro activated! Ads removed and unlimited access unlocked.',
        );
        trackCosmicEvent('cosmic_pro_activated', { productId });
      } catch (err) {
        setBillingErrorMessage(
          err instanceof Error ? err.message : 'Google Play verification failed.',
        );
      } finally {
        setBillingBusy(false);
      }
    },
    [],
  );

  // Listen for native Google Play Billing events from PlayBillingManager.kt
  useEffect(() => {
    const win = window as unknown as {
      __onCosmicPlayBillingEvent?: (event: {
        type?: string;
        productId?: string;
        purchaseToken?: string;
        message?: string;
        purchases?: Array<{ productId?: string; purchaseToken?: string }>;
      }) => void;
    };

    win.__onCosmicPlayBillingEvent = (ev) => {
      if (ev.type === 'purchase_success' && ev.productId && ev.purchaseToken) {
        void verifyPlayPurchaseWithServer(ev.productId, ev.purchaseToken);
        return;
      }
      if (ev.type === 'active_purchases' && Array.isArray(ev.purchases)) {
        const firstActive = ev.purchases.find((p) => p.productId && p.purchaseToken);
        if (firstActive?.productId && firstActive.purchaseToken && !isPremiumRef.current) {
          void verifyPlayPurchaseWithServer(firstActive.productId, firstActive.purchaseToken);
        } else if (ev.purchases.length === 0) {
          setBillingBusy(false);
        }
        return;
      }
      setBillingBusy(false);
      if (ev.type === 'purchase_cancelled') {
        setBillingStatusMessage(ev.message || 'Purchase cancelled.');
      } else if (ev.type === 'purchase_pending') {
        setBillingStatusMessage(
          ev.message || 'Payment pending in Google Play. Pro unlocks automatically once cleared.',
        );
      } else if (ev.type === 'purchase_error') {
        setBillingErrorMessage(ev.message || 'Google Play Billing failed.');
      }
    };

    return () => {
      delete win.__onCosmicPlayBillingEvent;
    };
  }, [verifyPlayPurchaseWithServer]);

  const purchaseSubscriptionPlan = useCallback(async (planId: SubscriptionPlanId) => {
    setBillingErrorMessage(null);
    setBillingStatusMessage(null);
    const bridge = getCosmicNativeBridge();
    if (!bridge?.launchSubscriptionPurchase) {
      setBillingErrorMessage(
        'Google Play Billing opens inside the COSMIC AI Android app installed from Google Play. Direct browser checkout is disabled for Play Store policy compliance.',
      );
      return;
    }
    setBillingBusy(true);
    try {
      const res = await bridge.launchSubscriptionPurchase(planId);
      if (!res.ok) {
        setBillingBusy(false);
        setBillingErrorMessage(res.message || 'Could not start Google Play checkout.');
      } else {
        setBillingStatusMessage(res.message);
      }
    } catch (err) {
      setBillingBusy(false);
      setBillingErrorMessage(
        err instanceof Error ? err.message : 'Unable to launch Google Play Billing.',
      );
    }
  }, []);

  const restorePlayPurchases = useCallback(async () => {
    setBillingErrorMessage(null);
    setBillingStatusMessage(null);
    const bridge = getCosmicNativeBridge();
    if (!bridge?.queryActiveSubscriptions) {
      setBillingErrorMessage(
        'Restore Purchases is available in the COSMIC AI Android Play Store app.',
      );
      return;
    }
    setBillingBusy(true);
    try {
      const res = await bridge.queryActiveSubscriptions();
      if (!res.ok) {
        setBillingBusy(false);
        setBillingErrorMessage(res.message);
      } else {
        setBillingStatusMessage(res.message);
        window.setTimeout(() => setBillingBusy(false), 3500);
      }
    } catch (err) {
      setBillingBusy(false);
      setBillingErrorMessage(
        err instanceof Error ? err.message : 'Failed checking Google Play subscriptions.',
      );
    }
  }, []);

  // Subscribe to native Unity Ads updates & run aggressive 4m (Normal) / 3m (Badmash) loop for Free users (strictly disabled in Admin APK)
  useEffect(() => {
    if (isAdminApp) {
      return;
    }

    const win = window as unknown as {
      __onCosmicUnityAdsState?: (snapshot: UnityAdsSnapshot) => void;
      __onCosmicUnityAdsMessage?: (message: string) => void;
      __onCosmicUnityAdsRuleEvent?: (event: {
        trigger?: AdTriggerType;
        outcome?: AdResolutionOutcome;
        grant_power_on?: boolean;
      }) => void;
    };

    win.__onCosmicUnityAdsState = (snapshot) => {
      unityAdsSnapshotRef.current = snapshot;
      setUnityAdsSnapshot(snapshot);
    };

    win.__onCosmicUnityAdsMessage = (message) => {
      if (isPremiumRef.current) return;
      setAdSnackbarMessage(message);
      if (snackbarTimerRef.current !== null) {
        clearTimeout(snackbarTimerRef.current);
      }
      snackbarTimerRef.current = window.setTimeout(() => {
        setAdSnackbarMessage(null);
      }, 4500);
    };

    win.__onCosmicUnityAdsRuleEvent = (raw) => {
      if (raw.trigger === 'bg_assistant_unlock') {
        setBgAssistantAdBusy(false);
        const completed = raw.outcome === 'completed';
        setBgAssistantNotice(
          completed
            ? 'Rewarded ad confirmed! Progress updated for Background Assistant 24h unlock.'
            : 'Ad was skipped or did not finish — it was NOT counted. Watch the full ad to unlock.',
        );
        void refreshBgAssistantState();
        return;
      }
      const trigger: AdTriggerType =
        raw.trigger === 'app_load' ||
        raw.trigger === 'power_on' ||
        raw.trigger === 'interval_4m' ||
        raw.trigger === 'interval_3m' ||
        raw.trigger === 'extra_time'
          ? raw.trigger
          : 'interval_4m';
      const outcome: AdResolutionOutcome =
        raw.outcome === 'completed' ||
        raw.outcome === 'skipped' ||
        raw.outcome === 'ad_not_loaded' ||
        raw.outcome === 'show_failed' ||
        raw.outcome === 'fallback_no_fill_or_error' ||
        raw.outcome === 'not_ready'
          ? raw.outcome
          : raw.grant_power_on
            ? 'completed'
            : 'skipped';
      handleAdResolution(trigger, outcome);
    };

    const bridge = getCosmicNativeBridge();
    if (bridge?.getUnityAdsState) {
      void bridge.getUnityAdsState().then((snapshot) => {
        if (snapshot) {
          unityAdsSnapshotRef.current = snapshot;
          setUnityAdsSnapshot(snapshot);
        }
      });
    }

    const activeUserUid = userProfile?.uid ?? null;

    // Rule 1: Immediate App Open / Sign-In Ad Trigger for Free users
    if (activeUserUid) {
      const appLoadEval = evaluateAppLoadTrigger(
        adTriggerStateRef.current,
        isPremiumRef.current,
      );
      adTriggerStateRef.current = appLoadEval.state;
      if (appLoadEval.shouldTriggerAd && appLoadEval.trigger) {
        dispatchRewardedAdTrigger(appLoadEval.trigger);
      }
    }

    // Rule 2: 4-Minute (Normal) / 3-Minute (Badmash) Active Loop for Free users (even when idle); 0 ads for Pro
    let lastTickAt = Date.now();
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const rawDelta = now - lastTickAt;
      lastTickAt = now;
      if (!userUidRef.current) return;
      const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
      const stepDelta = Math.min(5000, Math.max(0, rawDelta));
      const step = advanceActiveTime(
        adTriggerStateRef.current,
        stepDelta > 0 ? stepDelta : 1000,
        isVisible,
        modeRef.current,
        isPremiumRef.current,
      );
      adTriggerStateRef.current = step.state;
      setAdElapsedActiveMs(step.state.elapsedActiveMs);
      if (step.shouldTriggerAd && step.trigger) {
        dispatchRewardedAdTrigger(step.trigger);
      }
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
      if (adWatchdogTimerRef.current !== null) {
        clearTimeout(adWatchdogTimerRef.current);
      }
      if (snackbarTimerRef.current !== null) {
        clearTimeout(snackbarTimerRef.current);
      }
      delete win.__onCosmicUnityAdsState;
      delete win.__onCosmicUnityAdsMessage;
      delete win.__onCosmicUnityAdsRuleEvent;
    };
  }, [dispatchRewardedAdTrigger, handleAdResolution, isAdminApp, refreshBgAssistantState, userProfile?.uid]);

  // Track active Normal text duration silently and lock once daily free limit is reached
  useEffect(() => {
    if (!userProfile || isPremium || activeChannel !== 'text' || mode !== 'normal') {
      return;
    }

    const timerId = window.setInterval(() => {
      const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (!isVisible) return;
      if (transcriptsRef.current.length === 0 && !isChatResponding) return;
      const nextQuota = recordQuotaDelta({ normalTextDeltaMs: 1000 });
      const check = canUseTextMessage(nextQuota, 'normal', false);
      if (!check.allowed) {
        const reason = check.reason || DAILY_LIMIT_REACHED_MESSAGE;
        setUpgradePromptReason(reason);
        setErrorMessage(reason);
        setSubscriptionModalOpen(true);
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [activeChannel, isChatResponding, isPremium, mode, recordQuotaDelta, userProfile]);

  // Immediately disconnect voice if account is banned or device is compromised
  useEffect(() => {
    if (isBanned || isSecurityBlocked) {
      disconnect();
    }
  }, [disconnect, isBanned, isSecurityBlocked]);

  // Periodic 60s activity + native tamper heartbeat so Active Users & Hack flags stay accurate in Admin Panel
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid) return;
    const heartbeat = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const bridge = getCosmicNativeBridge();
      if (bridge?.getSecurityStatus) {
        void bridge
          .getSecurityStatus()
          .then((sec) => {
            if (sec) setSecurityStatus(sec);
            if (sec && !sec.secure) {
              const flag =
                [sec.reasonCode, sec.blockedPackage, sec.userMessage]
                  .filter(Boolean)
                  .join(': ') || 'Tamper/hack environment detected';
              setUserProfile((prev) =>
                prev && prev.uid === uid
                  ? { ...prev, deviceTampered: true, securityFlag: flag }
                  : prev,
              );
              return touchUserActivityInCloud(uid, { compromised: true, flag });
            }
            return touchUserActivityInCloud(uid);
          })
          .catch(() => {});
      } else {
        void touchUserActivityInCloud(uid).catch(() => {});
      }
    };
    const timerId = window.setInterval(heartbeat, 60_000);
    return () => window.clearInterval(timerId);
  }, [userProfile?.uid]);

  // Real-time Firestore onSnapshot listener for Admin Dashboard live report
  useEffect(() => {
    if (!(adminLiveStreamEnabled || isAdminApp)) return;
    const current = firebaseAuth.currentUser;
    if (!isOwner || !adminOwnerEmailVerified || !current) return;

    setAdminLoading(true);
    setAdminError(null);
    const unsubscribe = subscribeAllUsersForAdmin(
      (rows) => {
        const now = Date.now();
        setAdminUsers(rows);
        setAdminStats({
          totalUsers: rows.length,
          activeUsers: rows.filter((u) => now - u.lastActiveAtMs <= 24 * 60 * 60 * 1000).length,
          premiumUsers: rows.filter((u) => u.subscriptionTier === 'pro' || Boolean(u.activePlanId))
            .length,
          totalAdsWatched: rows.reduce((sum, u) => sum + (u.adsWatchedCount || 0), 0),
          bannedUsers: rows.filter((u) => u.isBanned).length,
          flaggedUsers: rows.filter((u) => u.deviceTampered).length,
        });
        setAdminLoading(false);
      },
      (errMsg) => {
        setAdminError(errMsg || 'Unable to stream live user data.');
        setAdminLoading(false);
      },
      resolveHttpBaseUrl(backendUrlRef.current),
    );

    return () => {
      unsubscribe();
    };
  }, [adminLiveStreamEnabled, adminOwnerEmailVerified, isAdminApp, isOwner]);

  // Track active voice session duration silently and lock once daily free limit is reached (Unlimited for Pro & Owner)
  useEffect(() => {
    if (cosmicState === 'IDLE' || cosmicState === 'ERROR') {
      return;
    }

    let tickCount = 0;
    const tickDuration = () => {
      const { elapsedMs, shouldTerminate } = evaluateSessionElapsed(
        activeVoiceSessionStartedAtRef.current,
        Date.now(),
      );
      if (shouldTerminate && !isPremiumRef.current) {
        addLog(
          'info',
          'gemini',
          'Active voice session reached maximum window; closing cleanly.',
        );
        persistDurationCheckpoint('limit_40m');
        activeVoiceSessionStartedAtRef.current = null;
        durationSegmentIdRef.current = null;
        durationSegmentStartedAtRef.current = null;
        disconnect();
        return;
      }

      if (!isPremiumRef.current) {
        const quotaDelta =
          modeRef.current === 'badmash'
            ? { badmashVoiceDeltaMs: 1000 }
            : { normalVoiceDeltaMs: 1000 };
        const nextQuota = recordQuotaDelta(quotaDelta);
        const voiceCheck = canUseVoiceSession(nextQuota, modeRef.current, false);
        if (!voiceCheck.allowed) {
          const reason = voiceCheck.reason || DAILY_LIMIT_REACHED_MESSAGE;
          addLog('info', 'gemini', reason);
          setUpgradePromptReason(reason);
          setSubscriptionModalOpen(true);
          setErrorMessage(reason);
          persistDurationCheckpoint('user_disconnect');
          activeVoiceSessionStartedAtRef.current = null;
          durationSegmentIdRef.current = null;
          durationSegmentStartedAtRef.current = null;
          disconnect();
          return;
        }
      }

      setSessionDurationMs(elapsedMs);
      tickCount += 1;
      if (tickCount % 2 === 0) {
        persistDurationCheckpoint('active');
      }
    };

    const flushOnAppCut = () => {
      persistDurationCheckpoint('active');
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistDurationCheckpoint('active');
      }
    };

    tickDuration();
    const timerId = window.setInterval(tickDuration, 1000);
    window.addEventListener('pagehide', flushOnAppCut);
    window.addEventListener('beforeunload', flushOnAppCut);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(timerId);
      window.removeEventListener('pagehide', flushOnAppCut);
      window.removeEventListener('beforeunload', flushOnAppCut);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [addLog, cosmicState, disconnect, persistDurationCheckpoint, recordQuotaDelta]);

  const reloadRewardedAd = useCallback(async () => {
    const bridge = getCosmicNativeBridge();
    if (bridge?.reloadRewardedAd) {
      await bridge.reloadRewardedAd();
    }
    if (bridge?.getUnityAdsState) {
      const snapshot = await bridge.getUnityAdsState();
      if (snapshot) setUnityAdsSnapshot(snapshot);
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const { profile } = await signInWithGoogleAccount(badmash15PlusAcknowledgedRef.current);
    saveCachedAuthProfile(profile);
    setUserProfile(profile);
    trackCosmicEvent('cosmic_login', { provider: 'google' });
  }, []);

  const signUpWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      const { profile } = await signUpWithEmailAccount(
        displayName,
        email,
        password,
        badmash15PlusAcknowledgedRef.current,
      );
      saveCachedAuthProfile(profile);
      setUserProfile(profile);
      trackCosmicEvent('cosmic_signup', { provider: 'email' });
    },
    [],
  );

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const { profile } = await signInWithEmailAccount(
      email,
      password,
      badmash15PlusAcknowledgedRef.current,
    );
    saveCachedAuthProfile(profile);
    setUserProfile(profile);
    trackCosmicEvent('cosmic_login', { provider: 'email' });
  }, []);

  const resetEmailPassword = useCallback(async (email: string) => {
    await sendAccountPasswordReset(email);
  }, []);

  const signOutAccount = useCallback(async () => {
    flushQuotaToCloud();
    disconnect();
    await signOutFirebaseUser();
    userUidRef.current = null;
    saveCachedAuthProfile(null);
    setUserProfile(null);
    bucketConvIdsRef.current = {
      normal_text: null,
      normal_voice: null,
      badmash_text: null,
      badmash_voice: null,
    };
    activeSessionIdRef.current = null;
    setActiveConversationId(null);
    transcriptsRef.current = [];
    setTranscripts([]);
    syncDeveloperRespectState(false, false);
    setDevVerifyError(null);
  }, [disconnect, flushQuotaToCloud, syncDeveloperRespectState]);

  const deleteAccountAndData = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    disconnect();
    const uidBeforeDelete = userUidRef.current;
    const result = await deleteAllUserDataAndAccount();
    unifiedConversationsRef.current = [];
    setUnifiedConversations([]);
    bucketConvIdsRef.current = {
      normal_text: null,
      normal_voice: null,
      badmash_text: null,
      badmash_voice: null,
    };
    activeSessionIdRef.current = null;
    setActiveConversationId(null);
    transcriptsRef.current = [];
    setTranscripts([]);
    setBlockedMessageIds(new Set());
    badmash15PlusAcknowledgedRef.current = false;
    setBadmash15PlusAcknowledged(false);
    setMode('normal');
    if (uidBeforeDelete) {
      saveStoredEntitlement(uidBeforeDelete, createFreeEntitlementState());
    }
    if (result.ok) {
      userUidRef.current = null;
      saveCachedAuthProfile(null);
      setUserProfile(null);
    }
    trackCosmicEvent('cosmic_account_data_deleted', { ok: result.ok });
    return { ok: result.ok, message: result.message };
  }, [disconnect]);

  const refreshAdminDashboard = useCallback(async () => {
    const current = firebaseAuth.currentUser;
    if (current) {
      await current.reload().catch(() => {});
    }
    const refreshed = firebaseAuth.currentUser ?? current;
    setAdminOwnerEmailVerified(Boolean(refreshed?.emailVerified));

    if (!isOwnerAdminEmail(refreshed?.email)) {
      setAdminError('Owner account required.');
      return;
    }
    if (!refreshed?.emailVerified) {
      setAdminError(
        'Owner email verification required. Verify your email or sign in with Google (rakeshben35@gmail.com).',
      );
      return;
    }

    setAdminLoading(true);
    setAdminError(null);
    try {
      const rows = await fetchAllUsersForAdmin(resolveHttpBaseUrl(backendUrlRef.current));
      const now = Date.now();
      setAdminUsers(rows);
      setAdminStats({
        totalUsers: rows.length,
        activeUsers: rows.filter((u) => now - u.lastActiveAtMs <= 24 * 60 * 60 * 1000).length,
        premiumUsers: rows.filter((u) => u.subscriptionTier === 'pro' || Boolean(u.activePlanId))
          .length,
        totalAdsWatched: rows.reduce((sum, u) => sum + (u.adsWatchedCount || 0), 0),
        bannedUsers: rows.filter((u) => u.isBanned).length,
        flaggedUsers: rows.filter((u) => u.deviceTampered).length,
      });
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to load Admin Dashboard.');
    } finally {
      setAdminLoading(false);
    }
  }, []);

  const toggleUserBan = useCallback(
    async (targetUid: string, banned: boolean, reason?: string) => {
      await setUserBanStatusInCloud(targetUid, banned, reason);
      setAdminUsers((prev) => {
        const next = prev.map((u) =>
          u.uid === targetUid
            ? {
                ...u,
                isBanned: banned,
                bannedReason: banned ? reason || 'Suspended by administrator.' : null,
              }
            : u,
        );
        const now = Date.now();
        setAdminStats({
          totalUsers: next.length,
          activeUsers: next.filter((u) => now - u.lastActiveAtMs <= 24 * 60 * 60 * 1000).length,
          premiumUsers: next.filter((u) => u.subscriptionTier === 'pro' || Boolean(u.activePlanId))
            .length,
          totalAdsWatched: next.reduce((sum, u) => sum + (u.adsWatchedCount || 0), 0),
          bannedUsers: next.filter((u) => u.isBanned).length,
          flaggedUsers: next.filter((u) => u.deviceTampered).length,
        });
        return next;
      });
    },
    [],
  );

  const updateUserPlanByAdmin = useCallback(
    async (
      targetUid: string,
      tier: 'free' | 'pro',
      planId?: SubscriptionPlanId | 'owner_unlimited' | null,
    ) => {
      await setUserPlanByAdminInCloud(targetUid, tier, planId);
      setAdminUsers((prev) => {
        const next = prev.map((u) =>
          u.uid === targetUid
            ? {
                ...u,
                subscriptionTier: tier,
                activePlanId: tier === 'pro' ? planId ?? null : null,
              }
            : u,
        );
        const now = Date.now();
        setAdminStats({
          totalUsers: next.length,
          activeUsers: next.filter((u) => now - u.lastActiveAtMs <= 24 * 60 * 60 * 1000).length,
          premiumUsers: next.filter((u) => u.subscriptionTier === 'pro' || Boolean(u.activePlanId))
            .length,
          totalAdsWatched: next.reduce((sum, u) => sum + (u.adsWatchedCount || 0), 0),
          bannedUsers: next.filter((u) => u.isBanned).length,
          flaggedUsers: next.filter((u) => u.deviceTampered).length,
        });
        return next;
      });
    },
    [],
  );

  const resendOwnerVerification = useCallback(async () => {
    await sendOwnerVerificationEmail();
  }, []);

  const verifyAdminDevCode = useCallback(
    async (rawCode: string): Promise<boolean> => {
      if (!isAdminApp || !isOwnerRef.current) return false;
      const trimmed = rawCode.trim();
      if (!trimmed) {
        setDevVerifyError('Enter the 6-digit Developer Verification Code.');
        return false;
      }
      setDevVerifyBusy(true);
      setDevVerifyError(null);
      try {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'verify_dev_code', code: trimmed }));
        }
        const idToken = await getCurrentUserIdToken();
        const base = resolveHttpBaseUrl(backendUrlRef.current);
        const res = await fetchWithTimeout(
          `${base}/api/admin/verify-dev-code`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({ appFlavor, code: trimmed }),
          },
          10000,
        );
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          verified?: boolean;
          error?: string;
        };
        if (res.ok && json.ok && json.verified) {
          syncDeveloperRespectState(true, false);
          return true;
        }
        setDevVerifyError(json.error || 'Invalid developer verification code.');
        return false;
      } catch (err) {
        setDevVerifyError(
          err instanceof Error ? err.message : 'Unable to verify developer code right now.',
        );
        return false;
      } finally {
        setDevVerifyBusy(false);
      }
    },
    [appFlavor, isAdminApp, syncDeveloperRespectState],
  );

  const resetDeveloperRespectMode = useCallback(() => {
    syncDeveloperRespectState(false, false);
    setDevVerifyError(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && isAdminApp) {
      wsRef.current.send(
        JSON.stringify({
          type: 'set_mode',
          badmashMode: modeRef.current === 'badmash',
          appFlavor,
          developerRespectMode: false,
          awaitingDevVerification: false,
          features: featuresRef.current,
        }),
      );
    }
  }, [appFlavor, isAdminApp, syncDeveloperRespectState]);

  const activeAdInterval = getAdIntervalForMode(mode);

  return {
    appFlavor,
    securityStatus,
    isSecurityBlocked,
    mode,
    activeChannel,
    cosmicState,
    isMicMuted,
    voiceOutputEnabled,
    liveVoiceOutputEnabled,
    isChatResponding,
    streamingReply,
    liveSearchStatus,
    features,
    pendingWhatsAppDraft,
    pendingActionConfirmation,
    automationHistory,
    automationStatus,
    errorMessage,
    micNotice,
    backendUrl,
    transcripts,
    unifiedConversations,
    activeConversationId,
    recentSessions,
    actionLogs,
    diagnosticLogs,
    diagnostics,
    speakerTestResult,
    liveKnowledge,
    liveAlerts,
    unityAdsSnapshot,
    adSnackbarMessage,
    pendingPowerOnUnlock,
    powerOnAdNotice,
    lastAdRuleEvent,
    adElapsedActiveMs,
    activeAdIntervalSec: activeAdInterval.intervalSec,
    sessionDurationMs,
    sessionDurationState,
    bridgeRuntime: bridgeEnv.current,
    audioLevelRef,
    userProfile,
    authLoading,
    syncingCloud,
    entitlement,
    isPremium,
    isOwner,
    isAdFreeUnlimited,
    developerRespectMode,
    awaitingDevVerification,
    devVerifyBusy,
    devVerifyError,
    verifyAdminDevCode,
    resetDeveloperRespectMode,
    isBanned,
    bannedReason,
    adminUsers,
    adminStats,
    adminLoading,
    adminError,
    adminOwnerEmailVerified,
    setAdminLiveStreamEnabled,
    usageQuota,
    subscriptionModalOpen,
    upgradePromptReason,
    billingBusy,
    billingStatusMessage,
    billingErrorMessage,
    extraTimeAdBusy,
    extraTimeStatusMessage,
    extraTimeErrorMessage,
    badmash15PlusAcknowledged,
    pendingBadmashDisclaimerOpen,
    blockedMessageIds,
    pendingPermissionDisclosure,
    setActiveChannel,
    openSubscriptionModal: (reason?: string) => {
      setUpgradePromptReason(reason || null);
      setBillingErrorMessage(null);
      setExtraTimeErrorMessage(null);
      setExtraTimeStatusMessage(null);
      setSubscriptionModalOpen(true);
    },
    closeSubscriptionModal: () => {
      setSubscriptionModalOpen(false);
      setUpgradePromptReason(null);
    },
    purchaseSubscriptionPlan,
    restorePlayPurchases,
    watchAdForExtraTime,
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
    signUpWithEmail,
    signInWithEmail,
    resetEmailPassword,
    signOutAccount,
    deleteAccountAndData,
    updateFeatures,
    runLiveKnowledgeSearch,
    runLiveEngineSearch,
    refreshLiveAlerts,
    addLiveAlert,
    toggleLiveAlert,
    deleteLiveAlert,
    runLiveAlertNow,
    clearLiveKnowledge: () => setLiveKnowledge(null),
    confirmWhatsAppDraft,
    dismissWhatsAppDraft,
    confirmPendingAction,
    dismissPendingAction,
    refreshAutomationData,
    stopAllAutomation,
    bgAssistantStatus,
    bgAssistantNotice,
    bgAssistantAdBusy,
    toggleBackgroundAssistant,
    watchBgAssistantUnlockAd,
    refreshBgAssistantState,
    startBackgroundAssistant,
    stopBackgroundAssistant,
    openAutomationControlCenter,
    clearNativeAutomationHistory,
    updateBlockedApps,
    refreshAdminDashboard,
    toggleUserBan,
    updateUserPlanByAdmin,
    resendOwnerVerification,
    retryMicrophone,
    sendTextMessage,
    speakMessageAloud: (text: string, speakMode?: CosmicMode) =>
      speakTextReplyViaTts(text, speakMode ?? modeRef.current, true),
    testSpeaker,
    runManualSafeAction,
    updateBackendUrl,
    clearRecentSessions,
    openHistoryConversation,
    startNewConversation,
    deleteHistoryConversation,
    reloadRewardedAd,
    triggerRewardedAdManually: dispatchRewardedAdTrigger,
    clearAdSnackbar: () => setAdSnackbarMessage(null),
    clearPowerOnAdNotice: () => setPowerOnAdNotice(null),
    clearError: () => setErrorMessage(null),
    clearMicNotice: () => setMicNotice(null),
  };
}
