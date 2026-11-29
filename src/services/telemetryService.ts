import { getAnalytics, isSupported, logEvent, type Analytics } from 'firebase/analytics';
import firebaseConfig from '../../firebase-applet-config.json';
import { firebaseAppInstance } from './firebaseClient.ts';

let analyticsInstance: Analytics | null = null;
let initialized = false;

async function ensureAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined') return null;
  if (initialized) return analyticsInstance;
  initialized = true;
  if (!firebaseConfig.measurementId) {
    return null;
  }
  try {
    if (await isSupported()) {
      analyticsInstance = getAnalytics(firebaseAppInstance);
    }
  } catch {
    analyticsInstance = null;
  }
  return analyticsInstance;
}

export function trackCosmicEvent(
  eventName: string,
  params: Record<string, string | number | boolean> = {},
): void {
  void ensureAnalytics().then((analytics) => {
    if (!analytics) return;
    try {
      logEvent(analytics, eventName, params);
    } catch {
      // ignore telemetry failure
    }
  });
}

export function reportCosmicError(
  error: unknown,
  context: string,
): void {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`.slice(0, 180)
      : String(error).slice(0, 180);
  trackCosmicEvent('cosmic_app_error', {
    context: context.slice(0, 60),
    message,
  });
}

let globalHooksAttached = false;

export function installCrashAndAnalyticsHandlers(): void {
  if (typeof window === 'undefined' || globalHooksAttached) return;
  globalHooksAttached = true;

  void ensureAnalytics();
  trackCosmicEvent('cosmic_session_start', {
    platform: window.location.hostname === 'appassets.androidplatform.net' ? 'android_apk' : 'web',
  });

  window.addEventListener('error', (event) => {
    reportCosmicError(event.error ?? event.message, 'window_error');
  });

  window.addEventListener('unhandledrejection', (event) => {
    reportCosmicError(event.reason, 'unhandled_rejection');
  });
}
