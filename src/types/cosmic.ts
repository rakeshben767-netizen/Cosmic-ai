export type CosmicState =
  | 'IDLE'
  | 'CONNECTING'
  | 'RECONNECTING'
  | 'LISTENING'
  | 'SPEAKING'
  | 'ERROR';

export type CosmicMode = 'normal' | 'badmash';

export type RapBattleStyle =
  | 'friendly'
  | 'comedy'
  | 'tapori'
  | 'attitude'
  | 'freestyle';

export interface CosmicFeaturesConfig {
  customShayari: boolean;
  rapBattle: boolean;
  rapBattleStyle: RapBattleStyle;
  roastBattle: boolean;
  memeCommentary: boolean;
  motivationalTapori: boolean;
  newsCommentary: boolean;
  customSlang: boolean;
  speechRate: number;
}

export const DEFAULT_COSMIC_FEATURES: CosmicFeaturesConfig = {
  customShayari: true,
  rapBattle: true,
  rapBattleStyle: 'tapori',
  roastBattle: true,
  memeCommentary: true,
  motivationalTapori: true,
  newsCommentary: true,
  customSlang: true,
  speechRate: 1.0,
};

export type SafetyReportReason =
  | 'Offensive or inappropriate'
  | 'Inaccurate information'
  | 'Spam or repetitive'
  | 'Other safety concern';

export interface SafetyReportRecord {
  reportId: string;
  messageId: string;
  conversationId: string;
  messageExcerpt: string;
  mode: CosmicMode;
  reason: string;
  actionTaken: 'report' | 'block';
  timestamp: number;
}

export interface CosmicUserProfile {
  uid: string;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  photoURL: string | null;
  provider: 'google' | 'email' | 'phone' | 'unknown';
  subscriptionTier: 'free' | 'pro';
  ageAcknowledged15Plus: boolean;
  activePlanId?: SubscriptionPlanId | 'owner_unlimited' | null;
  adsWatchedCount?: number;
  lastActiveAtMs?: number;
  isBanned?: boolean;
  bannedReason?: string | null;
  securityFlag?: string | null;
  deviceTampered?: boolean;
}

export interface AdminUserRecord {
  uid: string;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  photoURL: string | null;
  provider: 'google' | 'email' | 'phone' | 'unknown';
  subscriptionTier: 'free' | 'pro';
  activePlanId: SubscriptionPlanId | 'owner_unlimited' | null;
  adsWatchedCount: number;
  lastActiveAtMs: number;
  createdAtMs: number;
  isBanned: boolean;
  bannedReason: string | null;
  securityFlag: string | null;
  deviceTampered: boolean;
}

export interface AdminDashboardStats {
  totalUsers: number;
  activeUsers: number;
  premiumUsers: number;
  bannedUsers: number;
  flaggedUsers: number;
  totalAdsWatched: number;
}

export type SafeActionName =
  | 'openWhatsApp'
  | 'openApp'
  | 'openYouTubeSearch'
  | 'openUrl'
  | 'makeCall'
  | 'callContact'
  | 'findContact'
  | 'draftWhatsAppMessage'
  | 'sendWhatsAppMessage'
  | 'playMusic'
  | 'controlMediaPlayback'
  | 'playYouTubeVideo'
  | 'controlDeviceSetting'
  | 'inspectScreen'
  | 'performScreenAction'
  | 'searchWhatsAppChat'
  | 'readVisibleWhatsAppChat'
  | 'openWhatsAppGroupOrChat'
  | 'setAlarmOrTimer'
  | 'manageFilesAndNotes'
  | 'openPlayStoreApp'
  | 'runMultiStepAutomation'
  | 'stopAllAutomation';

export type WhatsAppMessageState =
  | 'message_prepared'
  | 'whatsapp_opened'
  | 'message_sent'
  | 'message_delivered';

export interface ContactLookupMatch {
  name: string;
  phoneNumber: string;
}

export interface PendingWhatsAppDraft {
  id: string;
  contactName: string;
  phoneNumber: string;
  message: string;
  state: 'message_prepared';
  createdAt: number;
}

export interface AutomationHistoryEntry {
  id: string;
  userCommand: string;
  actionPerformed: string;
  applicationUsed: string;
  status: 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING_CONFIRMATION';
  timestamp: number;
  errorDetails?: string | null;
}

export interface PendingActionConfirmation {
  id: string;
  toolName: SafeActionName;
  title: string;
  description: string;
  args: Record<string, unknown>;
  sensitiveCategory: 'call' | 'whatsapp' | 'system' | 'file' | 'automation';
  createdAt: number;
}

export interface PermissionStatusSnapshot {
  accessibilityEnabled: boolean;
  microphoneGranted: boolean;
  contactsGranted: boolean;
  notificationsGranted: boolean;
  overlayGranted: boolean;
  writeSettingsGranted: boolean;
  batteryOptimizationIgnored: boolean;
  mediaImagesGranted: boolean;
  screenCaptureConsentActive: boolean;
  callPhoneGranted: boolean;
  calendarGranted?: boolean;
}

export interface AutomationRuntimeStatus {
  isAutomating: boolean;
  backgroundServiceRunning: boolean;
  overlayVisible: boolean;
  micActive: boolean;
  currentStepLabel: string | null;
  currentAppPackage: string | null;
  permissions: PermissionStatusSnapshot;
  blockedApps: string[];
}

export type MessageType = 'TEXT' | 'VOICE' | 'AI_RESPONSE';

export type ConversationType = 'TEXT' | 'VOICE' | 'MIXED';

export interface MessageEntity {
  messageId: string;
  conversationId: string;
  messageText: string;
  sender: 'user' | 'cosmic';
  messageType: MessageType;
  activeMode: CosmicMode;
  timestamp: number;
  messageOrder: number;
}

export interface ConversationEntity {
  conversationId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  activeMode: CosmicMode;
  conversationType: ConversationType;
  messages: MessageEntity[];
}

export interface TranscriptEntry {
  id: string;
  speaker: 'user' | 'cosmic';
  text: string;
  timestamp: number;
  mode: CosmicMode;
  messageType?: MessageType;
  messageOrder?: number;
}

export interface ConversationSessionRecord {
  id: string;
  startedAt: number;
  updatedAt: number;
  mode: CosmicMode;
  entries: TranscriptEntry[];
}

export interface ConversationMemoryItem {
  speaker: 'user' | 'cosmic';
  text: string;
  mode?: CosmicMode;
  timestamp?: number;
}

export interface ActionLogEntry {
  id: string;
  action: SafeActionName;
  args: Record<string, unknown>;
  ok: boolean;
  message: string;
  fallbackUrl?: string;
  timestamp: number;
  via: 'android-bridge' | 'browser' | 'validation';
}

export interface DiagnosticLogEntry {
  id: string;
  level: 'info' | 'warn' | 'error';
  category:
    | 'gemini'
    | 'mic'
    | 'audio'
    | 'playback'
    | 'tool'
    | 'bridge'
    | 'knowledge'
    | 'network';
  message: string;
  timestamp: number;
}

export interface ToolCallPayload {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResponsePayload {
  id: string;
  name: string;
  response: Record<string, unknown>;
}

export interface YouTubeLiveItem {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  publishedAt: string | null;
  url: string;
  thumbnailUrl: string;
  isShort?: boolean;
  summary?: string;
}

export interface WeatherForecastData {
  city: string;
  region?: string;
  country: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  feelsLikeC: number;
  humidityPercent: number;
  windKmh: number;
  condition: string;
  rainChanceTodayPercent: number;
  rainChanceTomorrowPercent: number;
  tomorrowCondition: string;
  tomorrowMaxC: number;
  tomorrowMinC: number;
  fetchedAt: string;
  sourceUrl: string;
}

export interface LiveAlertRule {
  id: string;
  category: 'weather' | 'news' | 'sports' | 'custom';
  title: string;
  query: string;
  city?: string;
  intervalMinutes: number;
  enabled: boolean;
  createdAt: number;
  lastCheckedAt?: string | null;
  lastAlertAt?: string | null;
  lastSummary?: string | null;
}

export interface LiveSearchStatus {
  phase: 'idle' | 'detecting' | 'searching' | 'verifying' | 'done' | 'error';
  category: string;
  query: string;
  message: string;
  timestamp: string;
}

export interface LiveKnowledgeItem {
  headline: string;
  source: string;
  url: string;
  publishedAt: string | null;
  dateLabel: string;
  snippet: string;
  relevanceScore: number;
  corroboratedBy: number;
}

export interface LiveKnowledgeSearchResult {
  ok: boolean;
  query: string;
  category: string;
  fetchedAt: string;
  lastUpdatedLabel?: string;
  offline: boolean;
  cached?: boolean;
  decisionMode?: 'live_api' | 'web_search' | 'internal_ai' | 'unverified';
  summary: string;
  items: LiveKnowledgeItem[];
  sources: Array<{ title: string; url: string; source: string; dateLabel: string }>;
  youtubeItems?: YouTubeLiveItem[];
  weatherData?: WeatherForecastData | null;
  error?: string;
}

export interface AudioDiagnosticsSnapshot {
  contextState: AudioContextState | 'uninitialized';
  sampleRate: number;
  micPermission: 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';
  micActive: boolean;
  chunksSent: number;
  chunksPlayed: number;
  queuedChunks: number;
  lastMimeType: string;
  activeModel: string;
  activeVoice: string;
  networkStatus: 'online' | 'offline';
  retryCount: number;
  sessionResumptionStatus: 'none' | 'ready' | 'resumed' | 'reconnecting' | 'expired';
  lastCloseCode: number | null;
  lastCloseReason: string | null;
  backendLatencyMs: number | null;
}

export type AdTriggerType =
  | 'app_load'
  | 'power_on'
  | 'interval_4m'
  | 'interval_3m'
  | 'extra_time'
  | 'bg_assistant_unlock';

export type AdResolutionOutcome =
  | 'completed'
  | 'skipped'
  | 'ad_not_loaded'
  | 'show_failed'
  | 'fallback_no_fill_or_error'
  | 'not_ready';

export interface RewardedAdRuleEvent {
  ad_type: 'rewarded';
  trigger: AdTriggerType;
  grant_power_on: boolean;
  grant_badmash_mode: boolean;
  next_interval_sec: 180 | 240;
}

export type SubscriptionPlanId =
  | 'cosmic_pro_weekly_49'
  | 'cosmic_pro_monthly_149'
  | 'cosmic_pro_quarterly_299'
  | 'cosmic_pro_yearly_999';

export interface SubscriptionEntitlementState {
  isPremium: boolean;
  planId: SubscriptionPlanId | null;
  status: 'free' | 'active';
  expiresAt: number | null;
  source: 'none' | 'google_play' | 'server';
  verifiedAt: number | null;
  entitlementToken: string | null;
}

export interface UsageQuotaSnapshot {
  dateKey: string;
  normalTextMs: number;
  normalVoiceMs: number;
  badmashTextCount: number;
  badmashVoiceMs: number;
  liveSearchCount: number;
  normalBonusAdsCount: number;
  badmashBonusAdsCount: number;
  badmashTextBonusUntilMs: number;
  updatedAt: number;
}

export type ConversationChannel = 'text' | 'voice';

export type ConversationBucketKey =
  | 'normal_text'
  | 'normal_voice'
  | 'badmash_text'
  | 'badmash_voice';

export interface UnityPlacementSnapshot {
  placementId: string;
  phase: 'IDLE' | 'LOADING' | 'LOADED' | 'SHOWING' | 'FAILED';
  rawErrorCode: string | null;
  rawErrorMessage: string | null;
}

export interface UnityAdsSnapshot {
  appName: string;
  unityGameId: string;
  testMode: boolean;
  sdkStatus: {
    phase: 'UNINITIALIZED' | 'INITIALIZING' | 'INITIALIZED' | 'FAILED';
    rawErrorCode: string | null;
    rawErrorMessage: string | null;
  };
  rewardedState: UnityPlacementSnapshot;
  interstitialState: UnityPlacementSnapshot;
  counters: {
    loadSuccess: number;
    loadFailed: number;
    impressions: number;
    clicks: number;
    skips: number;
  };
  lastRuleEvent: (RewardedAdRuleEvent & { outcome?: string }) | null;
}
