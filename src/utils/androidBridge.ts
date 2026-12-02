import type {
  AdTriggerType,
  ContactLookupMatch,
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
  makeCall(phoneNumber: string): Promise<NativeActionResponse>;
  callContact(contactName: string): Promise<NativeActionResponse>;
  findContact(contactName: string): Promise<NativeActionResponse>;
  openWhatsAppChat(phoneNumber: string, message: string): Promise<NativeActionResponse>;
  getUnityAdsState?: () => Promise<UnityAdsSnapshot | null>;
  triggerRewardedAd?: (trigger: AdTriggerType) => Promise<NativeActionResponse>;
  reloadRewardedAd?: () => Promise<NativeActionResponse>;
  launchSubscriptionPurchase?: (productId: string) => Promise<NativeActionResponse>;
  queryActiveSubscriptions?: () => Promise<NativeActionResponse>;
  copyToClipboard?: (text: string) => Promise<NativeActionResponse>;
  signInWithGoogleNative?: (webClientId: string) => Promise<NativeActionResponse>;
  notifyAuthComplete?: () => Promise<NativeActionResponse>;
  getSecurityStatus?: () => Promise<NativeSecurityStatus | null>;
}

interface RawAndroidWebViewBridge {
  openWhatsApp?: () => string;
  openApp?: (appName: string) => string;
  openYouTubeSearch?: (query: string) => string;
  openUrl?: (url: string) => string;
  makeCall?: (phoneNumber: string) => string;
  callContact?: (contactName: string) => string;
  findContact?: (contactName: string) => string;
  openWhatsAppChat?: (phoneNumber: string, message: string) => string;
  getUnityAdsState?: () => string;
  triggerRewardedAd?: (trigger: string) => string;
  reloadRewardedAd?: () => string;
  launchSubscriptionPurchase?: (productId: string) => string;
  queryActiveSubscriptions?: () => string;
  copyToClipboard?: (text: string) => string;
  signInWithGoogleNative?: (webClientId: string) => string;
  notifyAuthComplete?: () => string;
  getSecurityStatus?: () => string;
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
    const parsed = JSON.parse(raw) as Partial<NativeActionResponse>;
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
      async makeCall(phoneNumber: string) {
        if (!webViewBridge.makeCall) {
          return { ok: false, message: 'makeCall is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.makeCall(phoneNumber), 'makeCall');
      },
      async callContact(contactName: string) {
        if (!webViewBridge.callContact) {
          return { ok: false, message: 'callContact is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.callContact(contactName), 'callContact');
      },
      async findContact(contactName: string) {
        if (!webViewBridge.findContact) {
          return { ok: false, message: 'findContact is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(webViewBridge.findContact(contactName), 'findContact');
      },
      async openWhatsAppChat(phoneNumber: string, message: string) {
        if (!webViewBridge.openWhatsAppChat) {
          return { ok: false, message: 'openWhatsAppChat is not exposed by Android bridge.' };
        }
        return safeParseBridgeJson(
          webViewBridge.openWhatsAppChat(phoneNumber, message),
          'openWhatsAppChat',
        );
      },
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
        ? async (trigger: AdTriggerType) => {
            return safeParseBridgeJson(
              webViewBridge.triggerRewardedAd!(trigger),
              'triggerRewardedAd',
            );
          }
        : undefined,
      reloadRewardedAd: webViewBridge.reloadRewardedAd
        ? async () => {
            return safeParseBridgeJson(webViewBridge.reloadRewardedAd!(), 'reloadRewardedAd');
          }
        : undefined,
      launchSubscriptionPurchase: webViewBridge.launchSubscriptionPurchase
        ? async (productId: string) => {
            return safeParseBridgeJson(
              webViewBridge.launchSubscriptionPurchase!(productId),
              'launchSubscriptionPurchase',
            );
          }
        : undefined,
      queryActiveSubscriptions: webViewBridge.queryActiveSubscriptions
        ? async () => {
            return safeParseBridgeJson(
              webViewBridge.queryActiveSubscriptions!(),
              'queryActiveSubscriptions',
            );
          }
        : undefined,
      copyToClipboard: webViewBridge.copyToClipboard
        ? async (text: string) => {
            return safeParseBridgeJson(
              webViewBridge.copyToClipboard!(text),
              'copyToClipboard',
            );
          }
        : undefined,
      signInWithGoogleNative: webViewBridge.signInWithGoogleNative
        ? async (webClientId: string) => {
            return safeParseBridgeJson(
              webViewBridge.signInWithGoogleNative!(webClientId),
              'signInWithGoogleNative',
            );
          }
        : undefined,
      notifyAuthComplete: webViewBridge.notifyAuthComplete
        ? async () => {
            return safeParseBridgeJson(
              webViewBridge.notifyAuthComplete!(),
              'notifyAuthComplete',
            );
          }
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
