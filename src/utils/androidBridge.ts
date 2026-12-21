import type {
  AdTriggerType,
  AutomationHistoryEntry,
  AutomationRuntimeStatus,
  ContactLookupMatch,
  LiveAlertRule,
  UnityAdsSnapshot,
  WhatsAppMessageState,
} from '../types/cosmic.ts';

export interface NativeActionResponse {
  ok: boolean;
  message: string;
  matches?: ContactLookupMatch[];
  status?: string;
  state?: WhatsAppMessageState;
  url?: string;
  target?: string;
  trigger?: AdTriggerType;
  dispatched?: boolean;
  fallbackToWebPopup?: boolean;
  data?: Record<string, unknown>;
}

export interface NativeSecurityStatus {
  secure: boolean;
  reasonCode: string | null;
  userMessage: string | null;
  blockedPackage: string | null;
}

export interface CosmicNativeBridge {
  openWhatsApp(): Promise<NativeActionResponse>;
  openApp(appName: string): Promise<NativeActionResponse>;
  openYouTubeSearch(query: string): Promise<NativeActionResponse>;
  openUrl(url: string): Promise<NativeActionResponse>;
  makeCall(phoneNumber: string, confirmed?: boolean): Promise<NativeActionResponse>;
  callContact(contactName: string, confirmed?: boolean): Promise<NativeActionResponse>;
  findContact(contactName: string): Promise<NativeActionResponse>;
  openWhatsAppChat(
    phoneNumber: string,
    message: string,
    useBusiness?: boolean,
  ): Promise<NativeActionResponse>;
  playMusic?: (query: string, appName?: string) => Promise<NativeActionResponse>;
  controlMediaPlayback?: (command: string) => Promise<NativeActionResponse>;
  playYouTubeVideo?: (query: string, autoSelectFirst?: boolean) => Promise<NativeActionResponse>;
  controlDeviceSetting?: (
    setting: string,
    action?: string,
    value?: number,
  ) => Promise<NativeActionResponse>;
  inspectScreen?: (
    question?: string,
    includeScreenshot?: boolean,
  ) => Promise<NativeActionResponse>;
  performScreenAction?: (
    action: string,
    targetText?: string,
    inputText?: string,
  ) => Promise<NativeActionResponse>;
  searchWhatsAppChat?: (
    query: string,
    useBusiness?: boolean,
  ) => Promise<NativeActionResponse>;
  readVisibleWhatsAppChat?: (maxMessages?: number) => Promise<NativeActionResponse>;
  openWhatsAppGroupOrChat?: (
    chatName: string,
    useBusiness?: boolean,
  ) => Promise<NativeActionResponse>;
  setAlarmOrTimer?: (
    kind: string,
    hour?: number,
    minute?: number,
    seconds?: number,
    label?: string,
  ) => Promise<NativeActionResponse>;
  manageFilesAndNotes?: (
    operation: string,
    query?: string,
    noteTitle?: string,
    content?: string,
  ) => Promise<NativeActionResponse>;
  openPlayStoreApp?: (appNameOrQuery: string) => Promise<NativeActionResponse>;
  runMultiStepAutomation?: (
    command: string,
    mode?: string,
  ) => Promise<NativeActionResponse>;
  stopAllAutomation?: () => Promise<NativeActionResponse>;
  openAutomationControlCenter?: () => Promise<NativeActionResponse>;
  startBackgroundAssistant?: (mode?: string, showOverlay?: boolean) => Promise<NativeActionResponse>;
  stopBackgroundAssistant?: () => Promise<NativeActionResponse>;
  getBackgroundAssistantState?: () => Promise<Record<string, unknown> | null>;
  setBackgroundAssistantEnabled?: (enabled: boolean) => Promise<NativeActionResponse>;
  setBackgroundAssistantMode?: (mode: string) => Promise<NativeActionResponse>;
  requestBgAssistantUnlockAd?: () => Promise<NativeActionResponse>;
  setGmailAccessToken?: (token: string) => Promise<NativeActionResponse>;
  createReminder?: (title: string, timeText: string, mode?: string) => Promise<NativeActionResponse>;
  listReminders?: () => Promise<NativeActionResponse>;
  getUpcomingCalendarEvents?: (hoursAhead?: number) => Promise<NativeActionResponse>;
  checkEmails?: (query?: string) => Promise<NativeActionResponse>;
  draftEmailReply?: (to: string, subject: string, body: string) => Promise<NativeActionResponse>;
  pilotFindFlights?: (from: string, to: string, dateLabel?: string) => Promise<NativeActionResponse>;
  pilotDraftSocialPost?: (platform: string, content: string) => Promise<NativeActionResponse>;
  getAutomationStatus?: () => Promise<AutomationRuntimeStatus | null>;
  getAutomationHistory?: () => Promise<AutomationHistoryEntry[]>;
  clearAutomationHistory?: () => Promise<NativeActionResponse>;
  setBlockedApps?: (packages: string[]) => Promise<NativeActionResponse>;
  getUnityAdsState?: () => Promise<UnityAdsSnapshot | null>;
  triggerRewardedAd?: (trigger: AdTriggerType) => Promise<NativeActionResponse>;
  reloadRewardedAd?: () => Promise<NativeActionResponse>;
  launchSubscriptionPurchase?: (productId: string) => Promise<NativeActionResponse>;
  queryActiveSubscriptions?: () => Promise<NativeActionResponse>;
  copyToClipboard?: (text: string) => Promise<NativeActionResponse>;
  signInWithGoogleNative?: (webClientId: string) => Promise<NativeActionResponse>;
  notifyAuthComplete?: () => Promise<NativeActionResponse>;
  getSecurityStatus?: () => Promise<NativeSecurityStatus | null>;
  searchLiveWeb?: (query: string, category?: string) => Promise<NativeActionResponse>;
  getLiveWeather?: (city: string) => Promise<NativeActionResponse>;
  getLiveSports?: (query: string) => Promise<NativeActionResponse>;
  searchYouTubeLive?: (query: string, mode?: string) => Promise<NativeActionResponse>;
  getRealtimeApiData?: (type: string, query: string) => Promise<NativeActionResponse>;
  scheduleLiveAlert?: (
    category: string,
    title: string,
    query: string,
    city?: string,
    intervalMinutes?: number,
  ) => Promise<NativeActionResponse>;
  getLiveAlerts?: () => Promise<LiveAlertRule[]>;
  toggleLiveAlert?: (alertId: string, enabled: boolean) => Promise<NativeActionResponse>;
  deleteLiveAlert?: (alertId: string) => Promise<NativeActionResponse>;
  runLiveAlertNow?: (alertId: string) => Promise<NativeActionResponse>;
  setBackendUrl?: (url: string) => Promise<NativeActionResponse>;
}

interface RawAndroidWebViewBridge {
  openWhatsApp?: () => string;
  openApp?: (appName: string) => string;
  openYouTubeSearch?: (query: string) => string;
  openUrl?: (url: string) => string;
  makeCall?: (phoneNumber: string, confirmed: boolean) => string;
  callContact?: (contactName: string, confirmed: boolean) => string;
  findContact?: (contactName: string) => string;
  openWhatsAppChat?: (phoneNumber: string, message: string, useBusiness: boolean) => string;
  playMusic?: (query: string, appName: string) => string;
  controlMediaPlayback?: (command: string) => string;
  playYouTubeVideo?: (query: string, autoSelectFirst: boolean) => string;
  controlDeviceSetting?: (setting: string, action: string, value: number) => string;
  inspectScreen?: (question: string, includeScreenshot: boolean) => string;
  performScreenAction?: (action: string, targetText: string, inputText: string) => string;
  searchWhatsAppChat?: (query: string, useBusiness: boolean) => string;
  readVisibleWhatsAppChat?: (maxMessages: number) => string;
  openWhatsAppGroupOrChat?: (chatName: string, useBusiness: boolean) => string;
  setAlarmOrTimer?: (
    kind: string,
    hour: number,
    minute: number,
    seconds: number,
    label: string,
  ) => string;
  manageFilesAndNotes?: (
    operation: string,
    query: string,
    noteTitle: string,
    content: string,
  ) => string;
  openPlayStoreApp?: (appNameOrQuery: string) => string;
  runMultiStepAutomation?: (command: string, mode: string) => string;
  stopAllAutomation?: () => string;
  openAutomationControlCenter?: () => string;
  startBackgroundAssistant?: (mode: string, showOverlay: boolean) => string;
  stopBackgroundAssistant?: () => string;
  getBackgroundAssistantState?: () => string;
  setBackgroundAssistantEnabled?: (enabled: boolean) => string;
  setBackgroundAssistantMode?: (mode: string) => string;
  requestBgAssistantUnlockAd?: () => string;
  setGmailAccessToken?: (token: string) => string;
  createReminder?: (title: string, timeText: string, mode: string) => string;
  listReminders?: () => string;
  getUpcomingCalendarEvents?: (hoursAhead: number) => string;
  checkEmails?: (query: string) => string;
  draftEmailReply?: (to: string, subject: string, body: string) => string;
  pilotFindFlights?: (from: string, to: string, dateLabel: string) => string;
  pilotDraftSocialPost?: (platform: string, content: string) => string;
  getAutomationStatus?: () => string;
  getAutomationHistory?: () => string;
  clearAutomationHistory?: () => string;
  setBlockedApps?: (packagesJson: string) => string;
  getUnityAdsState?: () => string;
  triggerRewardedAd?: (trigger: string) => string;
  reloadRewardedAd?: () => string;
  launchSubscriptionPurchase?: (productId: string) => string;
  queryActiveSubscriptions?: () => string;
  copyToClipboard?: (text: string) => string;
  signInWithGoogleNative?: (webClientId: string) => string;
  notifyAuthComplete?: () => string;
  getSecurityStatus?: () => string;
  searchLiveWeb?: (query: string, category: string) => string;
  getLiveWeather?: (city: string) => string;
  getLiveSports?: (query: string) => string;
  searchYouTubeLive?: (query: string, mode: string) => string;
  getRealtimeApiData?: (type: string, query: string) => string;
  scheduleLiveAlert?: (
    category: string,
    title: string,
    query: string,
    city: string,
    intervalMinutes: number,
  ) => string;
  getLiveAlerts?: () => string;
  toggleLiveAlert?: (alertId: string, enabled: boolean) => string;
  deleteLiveAlert?: (alertId: string) => string;
  runLiveAlertNow?: (alertId: string) => string;
  setBackendUrl?: (url: string) => string;
}

interface RawCapacitorWindow {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      CosmicActions?: CosmicNativeBridge;
    };
  };
  CosmicAndroidBridge?: RawAndroidWebViewBridge;
}

function safeParseBridgeJson(raw: string, fallbackAction: string): NativeActionResponse {
  try {
    const parsed = JSON.parse(raw) as Partial<NativeActionResponse> & {
      data?: Record<string, unknown>;
    };
    return {
      ok: Boolean(parsed.ok),
      message:
        typeof parsed.message === 'string' && parsed.message.length > 0
          ? parsed.message
          : `${fallbackAction} returned an empty status.`,
      matches: Array.isArray(parsed.matches) ? parsed.matches : undefined,
      status: typeof parsed.status === 'string' ? parsed.status : undefined,
      state: parsed.state,
      url: typeof parsed.url === 'string' ? parsed.url : undefined,
      target: typeof parsed.target === 'string' ? parsed.target : undefined,
      dispatched: typeof parsed.dispatched === 'boolean' ? parsed.dispatched : undefined,
      fallbackToWebPopup:
        typeof parsed.fallbackToWebPopup === 'boolean' ? parsed.fallbackToWebPopup : undefined,
      data: parsed.data && typeof parsed.data === 'object' ? parsed.data : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Native bridge parse failure for ${fallbackAction}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

export function getCosmicNativeBridge(): CosmicNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as RawCapacitorWindow;

  const capPlugin = win.Capacitor?.Plugins?.CosmicActions;
  if (capPlugin && typeof capPlugin.openWhatsApp === 'function') {
    return capPlugin;
  }

  const webViewBridge = win.CosmicAndroidBridge;
  if (webViewBridge && typeof webViewBridge.openWhatsApp === 'function') {
    return {
      async openWhatsApp() {
        return safeParseBridgeJson(webViewBridge.openWhatsApp!(), 'openWhatsApp');
      },
      async openApp(appName: string) {
        if (!webViewBridge.openApp) {
          return { ok: false, message: 'openApp is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.openApp(appName), 'openApp');
      },
      async openYouTubeSearch(query: string) {
        if (!webViewBridge.openYouTubeSearch) {
          return { ok: false, message: 'openYouTubeSearch is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.openYouTubeSearch(query), 'openYouTubeSearch');
      },
      async openUrl(url: string) {
        if (!webViewBridge.openUrl) {
          return { ok: false, message: 'openUrl is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.openUrl(url), 'openUrl');
      },
      async makeCall(phoneNumber: string, confirmed = false) {
        if (!webViewBridge.makeCall) {
          return { ok: false, message: 'makeCall is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.makeCall(phoneNumber, Boolean(confirmed)), 'makeCall');
      },
      async callContact(contactName: string, confirmed = false) {
        if (!webViewBridge.callContact) {
          return { ok: false, message: 'callContact is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(
          webViewBridge.callContact(contactName, Boolean(confirmed)),
          'callContact',
        );
      },
      async findContact(contactName: string) {
        if (!webViewBridge.findContact) {
          return { ok: false, message: 'findContact is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.findContact(contactName), 'findContact');
      },
      async openWhatsAppChat(phoneNumber: string, message: string, useBusiness = false) {
        if (!webViewBridge.openWhatsAppChat) {
          return { ok: false, message: 'openWhatsAppChat is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(
          webViewBridge.openWhatsAppChat(phoneNumber, message, Boolean(useBusiness)),
          'openWhatsAppChat',
        );
      },
      playMusic: webViewBridge.playMusic
        ? async (query: string, appName = 'auto') =>
            safeParseBridgeJson(webViewBridge.playMusic!(query, appName), 'playMusic')
        : undefined,
      controlMediaPlayback: webViewBridge.controlMediaPlayback
        ? async (command: string) =>
            safeParseBridgeJson(
              webViewBridge.controlMediaPlayback!(command),
              'controlMediaPlayback',
            )
        : undefined,
      playYouTubeVideo: webViewBridge.playYouTubeVideo
        ? async (query: string, autoSelectFirst = true) =>
            safeParseBridgeJson(
              webViewBridge.playYouTubeVideo!(query, Boolean(autoSelectFirst)),
              'playYouTubeVideo',
            )
        : undefined,
      controlDeviceSetting: webViewBridge.controlDeviceSetting
        ? async (setting: string, action = 'get', value = -1) =>
            safeParseBridgeJson(
              webViewBridge.controlDeviceSetting!(
                setting,
                action,
                typeof value === 'number' && Number.isFinite(value) ? value : -1,
              ),
              'controlDeviceSetting',
            )
        : undefined,
      inspectScreen: webViewBridge.inspectScreen
        ? async (question = '', includeScreenshot = false) =>
            safeParseBridgeJson(
              webViewBridge.inspectScreen!(question, Boolean(includeScreenshot)),
              'inspectScreen',
            )
        : undefined,
      performScreenAction: webViewBridge.performScreenAction
        ? async (action: string, targetText = '', inputText = '') =>
            safeParseBridgeJson(
              webViewBridge.performScreenAction!(action, targetText, inputText),
              'performScreenAction',
            )
        : undefined,
      searchWhatsAppChat: webViewBridge.searchWhatsAppChat
        ? async (query: string, useBusiness = false) =>
            safeParseBridgeJson(
              webViewBridge.searchWhatsAppChat!(query, Boolean(useBusiness)),
              'searchWhatsAppChat',
            )
        : undefined,
      readVisibleWhatsAppChat: webViewBridge.readVisibleWhatsAppChat
        ? async (maxMessages = 10) =>
            safeParseBridgeJson(
              webViewBridge.readVisibleWhatsAppChat!(maxMessages),
              'readVisibleWhatsAppChat',
            )
        : undefined,
      openWhatsAppGroupOrChat: webViewBridge.openWhatsAppGroupOrChat
        ? async (chatName: string, useBusiness = false) =>
            safeParseBridgeJson(
              webViewBridge.openWhatsAppGroupOrChat!(chatName, Boolean(useBusiness)),
              'openWhatsAppGroupOrChat',
            )
        : undefined,
      setAlarmOrTimer: webViewBridge.setAlarmOrTimer
        ? async (kind: string, hour = -1, minute = -1, seconds = -1, label = '') =>
            safeParseBridgeJson(
              webViewBridge.setAlarmOrTimer!(kind, hour, minute, seconds, label),
              'setAlarmOrTimer',
            )
        : undefined,
      manageFilesAndNotes: webViewBridge.manageFilesAndNotes
        ? async (operation: string, query = '', noteTitle = '', content = '') =>
            safeParseBridgeJson(
              webViewBridge.manageFilesAndNotes!(operation, query, noteTitle, content),
              'manageFilesAndNotes',
            )
        : undefined,
      openPlayStoreApp: webViewBridge.openPlayStoreApp
        ? async (appNameOrQuery: string) =>
            safeParseBridgeJson(webViewBridge.openPlayStoreApp!(appNameOrQuery), 'openPlayStoreApp')
        : undefined,
      runMultiStepAutomation: webViewBridge.runMultiStepAutomation
        ? async (command: string, mode = 'normal') =>
            safeParseBridgeJson(
              webViewBridge.runMultiStepAutomation!(command, mode),
              'runMultiStepAutomation',
            )
        : undefined,
      stopAllAutomation: webViewBridge.stopAllAutomation
        ? async () => safeParseBridgeJson(webViewBridge.stopAllAutomation!(), 'stopAllAutomation')
        : undefined,
      openAutomationControlCenter: webViewBridge.openAutomationControlCenter
        ? async () =>
            safeParseBridgeJson(
              webViewBridge.openAutomationControlCenter!(),
              'openAutomationControlCenter',
            )
        : undefined,
      startBackgroundAssistant: webViewBridge.startBackgroundAssistant
        ? async (mode = 'normal', showOverlay = true) =>
            safeParseBridgeJson(
              webViewBridge.startBackgroundAssistant!(mode, Boolean(showOverlay)),
              'startBackgroundAssistant',
            )
        : undefined,
      stopBackgroundAssistant: webViewBridge.stopBackgroundAssistant
        ? async () =>
            safeParseBridgeJson(webViewBridge.stopBackgroundAssistant!(), 'stopBackgroundAssistant')
        : undefined,
      getBackgroundAssistantState: webViewBridge.getBackgroundAssistantState
        ? async () => {
            try {
              const parsed = JSON.parse(webViewBridge.getBackgroundAssistantState!());
              return parsed && typeof parsed === 'object'
                ? (parsed as Record<string, unknown>)
                : null;
            } catch {
              return null;
            }
          }
        : undefined,
      setBackgroundAssistantEnabled: webViewBridge.setBackgroundAssistantEnabled
        ? async (enabled: boolean) =>
            safeParseBridgeJson(
              webViewBridge.setBackgroundAssistantEnabled!(Boolean(enabled)),
              'setBackgroundAssistantEnabled',
            )
        : undefined,
      setBackgroundAssistantMode: webViewBridge.setBackgroundAssistantMode
        ? async (mode: string) =>
            safeParseBridgeJson(
              webViewBridge.setBackgroundAssistantMode!(mode),
              'setBackgroundAssistantMode',
            )
        : undefined,
      requestBgAssistantUnlockAd: webViewBridge.requestBgAssistantUnlockAd
        ? async () =>
            safeParseBridgeJson(
              webViewBridge.requestBgAssistantUnlockAd!(),
              'requestBgAssistantUnlockAd',
            )
        : undefined,
      setGmailAccessToken: webViewBridge.setGmailAccessToken
        ? async (token: string) =>
            safeParseBridgeJson(webViewBridge.setGmailAccessToken!(token), 'setGmailAccessToken')
        : undefined,
      createReminder: webViewBridge.createReminder
        ? async (title: string, timeText: string, mode = 'normal') =>
            safeParseBridgeJson(
              webViewBridge.createReminder!(title, timeText, mode),
              'createReminder',
            )
        : undefined,
      listReminders: webViewBridge.listReminders
        ? async () => safeParseBridgeJson(webViewBridge.listReminders!(), 'listReminders')
        : undefined,
      getUpcomingCalendarEvents: webViewBridge.getUpcomingCalendarEvents
        ? async (hoursAhead = 24) =>
            safeParseBridgeJson(
              webViewBridge.getUpcomingCalendarEvents!(hoursAhead),
              'getUpcomingCalendarEvents',
            )
        : undefined,
      checkEmails: webViewBridge.checkEmails
        ? async (query = 'is:unread') =>
            safeParseBridgeJson(webViewBridge.checkEmails!(query), 'checkEmails')
        : undefined,
      draftEmailReply: webViewBridge.draftEmailReply
        ? async (to: string, subject: string, body: string) =>
            safeParseBridgeJson(
              webViewBridge.draftEmailReply!(to, subject, body),
              'draftEmailReply',
            )
        : undefined,
      pilotFindFlights: webViewBridge.pilotFindFlights
        ? async (from: string, to: string, dateLabel = '') =>
            safeParseBridgeJson(
              webViewBridge.pilotFindFlights!(from, to, dateLabel),
              'pilotFindFlights',
            )
        : undefined,
      pilotDraftSocialPost: webViewBridge.pilotDraftSocialPost
        ? async (platform: string, content: string) =>
            safeParseBridgeJson(
              webViewBridge.pilotDraftSocialPost!(platform, content),
              'pilotDraftSocialPost',
            )
        : undefined,
      getAutomationStatus: webViewBridge.getAutomationStatus
        ? async () => {
            try {
              return JSON.parse(webViewBridge.getAutomationStatus!()) as AutomationRuntimeStatus;
            } catch {
              return null;
            }
          }
        : undefined,
      getAutomationHistory: webViewBridge.getAutomationHistory
        ? async () => {
            try {
              const parsed = JSON.parse(webViewBridge.getAutomationHistory!());
              return Array.isArray(parsed) ? (parsed as AutomationHistoryEntry[]) : [];
            } catch {
              return [];
            }
          }
        : undefined,
      clearAutomationHistory: webViewBridge.clearAutomationHistory
        ? async () =>
            safeParseBridgeJson(webViewBridge.clearAutomationHistory!(), 'clearAutomationHistory')
        : undefined,
      setBlockedApps: webViewBridge.setBlockedApps
        ? async (packages: string[]) =>
            safeParseBridgeJson(
              webViewBridge.setBlockedApps!(JSON.stringify(packages)),
              'setBlockedApps',
            )
        : undefined,
      getUnityAdsState: webViewBridge.getUnityAdsState
        ? async () => {
            try {
              return JSON.parse(webViewBridge.getUnityAdsState!()) as UnityAdsSnapshot;
            } catch {
              return null;
            }
          }
        : undefined,
      triggerRewardedAd: webViewBridge.triggerRewardedAd
        ? async (trigger: AdTriggerType) =>
            safeParseBridgeJson(webViewBridge.triggerRewardedAd!(trigger), 'triggerRewardedAd')
        : undefined,
      reloadRewardedAd: webViewBridge.reloadRewardedAd
        ? async () =>
            safeParseBridgeJson(webViewBridge.reloadRewardedAd!(), 'reloadRewardedAd')
        : undefined,
      launchSubscriptionPurchase: webViewBridge.launchSubscriptionPurchase
        ? async (productId: string) =>
            safeParseBridgeJson(
              webViewBridge.launchSubscriptionPurchase!(productId),
              'launchSubscriptionPurchase',
            )
        : undefined,
      queryActiveSubscriptions: webViewBridge.queryActiveSubscriptions
        ? async () =>
            safeParseBridgeJson(
              webViewBridge.queryActiveSubscriptions!(),
              'queryActiveSubscriptions',
            )
        : undefined,
      copyToClipboard: webViewBridge.copyToClipboard
        ? async (text: string) =>
            safeParseBridgeJson(webViewBridge.copyToClipboard!(text), 'copyToClipboard')
        : undefined,
      signInWithGoogleNative: webViewBridge.signInWithGoogleNative
        ? async (webClientId: string) =>
            safeParseBridgeJson(
              webViewBridge.signInWithGoogleNative!(webClientId),
              'signInWithGoogleNative',
            )
        : undefined,
      notifyAuthComplete: webViewBridge.notifyAuthComplete
        ? async () =>
            safeParseBridgeJson(webViewBridge.notifyAuthComplete!(), 'notifyAuthComplete')
        : undefined,
      getSecurityStatus: webViewBridge.getSecurityStatus
        ? async () => {
            try {
              return JSON.parse(webViewBridge.getSecurityStatus!()) as NativeSecurityStatus;
            } catch {
              return null;
            }
          }
        : undefined,
      searchLiveWeb: webViewBridge.searchLiveWeb
        ? async (query: string, category = 'general') =>
            safeParseBridgeJson(webViewBridge.searchLiveWeb!(query, category), 'searchLiveWeb')
        : undefined,
      getLiveWeather: webViewBridge.getLiveWeather
        ? async (city: string) =>
            safeParseBridgeJson(webViewBridge.getLiveWeather!(city), 'getLiveWeather')
        : undefined,
      getLiveSports: webViewBridge.getLiveSports
        ? async (query: string) =>
            safeParseBridgeJson(webViewBridge.getLiveSports!(query), 'getLiveSports')
        : undefined,
      searchYouTubeLive: webViewBridge.searchYouTubeLive
        ? async (query: string, mode = 'search') =>
            safeParseBridgeJson(
              webViewBridge.searchYouTubeLive!(query, mode),
              'searchYouTubeLive',
            )
        : undefined,
      getRealtimeApiData: webViewBridge.getRealtimeApiData
        ? async (type: string, query: string) =>
            safeParseBridgeJson(
              webViewBridge.getRealtimeApiData!(type, query),
              'getRealtimeApiData',
            )
        : undefined,
      scheduleLiveAlert: webViewBridge.scheduleLiveAlert
        ? async (
            category: string,
            title: string,
            query: string,
            city = '',
            intervalMinutes = 60,
          ) =>
            safeParseBridgeJson(
              webViewBridge.scheduleLiveAlert!(category, title, query, city, intervalMinutes),
              'scheduleLiveAlert',
            )
        : undefined,
      getLiveAlerts: webViewBridge.getLiveAlerts
        ? async () => {
            try {
              const parsed = JSON.parse(webViewBridge.getLiveAlerts!());
              return Array.isArray(parsed) ? (parsed as LiveAlertRule[]) : [];
            } catch {
              return [];
            }
          }
        : undefined,
      toggleLiveAlert: webViewBridge.toggleLiveAlert
        ? async (alertId: string, enabled: boolean) =>
            safeParseBridgeJson(
              webViewBridge.toggleLiveAlert!(alertId, Boolean(enabled)),
              'toggleLiveAlert',
            )
        : undefined,
      deleteLiveAlert: webViewBridge.deleteLiveAlert
        ? async (alertId: string) =>
            safeParseBridgeJson(webViewBridge.deleteLiveAlert!(alertId), 'deleteLiveAlert')
        : undefined,
      runLiveAlertNow: webViewBridge.runLiveAlertNow
        ? async (alertId: string) =>
            safeParseBridgeJson(webViewBridge.runLiveAlertNow!(alertId), 'runLiveAlertNow')
        : undefined,
      setBackendUrl: webViewBridge.setBackendUrl
        ? async (url: string) =>
            safeParseBridgeJson(webViewBridge.setBackendUrl!(url), 'setBackendUrl')
        : undefined,
    };
  }

  return null;
}

export function detectBridgeEnvironment(): {
  hasNativeBridge: boolean;
  runtimeLabel: string;
} {
  if (typeof window === 'undefined') {
    return { hasNativeBridge: false, runtimeLabel: 'Server' };
  }
  const win = window as unknown as RawCapacitorWindow;
  if (win.Capacitor?.Plugins?.CosmicActions) {
    return { hasNativeBridge: true, runtimeLabel: 'Capacitor Android Bridge' };
  }
  if (win.CosmicAndroidBridge) {
    return { hasNativeBridge: true, runtimeLabel: 'Android WebView Bridge' };
  }
  const isAndroidBrowser = /Android/i.test(navigator.userAgent);
  return {
    hasNativeBridge: false,
    runtimeLabel: isAndroidBrowser ? 'Android Browser (Web Fallback)' : 'Desktop Web Browser',
  };
}
