import type {
  ActionLogEntry,
  PendingActionConfirmation,
  PendingWhatsAppDraft,
  SafeActionName,
} from '../types/cosmic.ts';
import type { CosmicNativeBridge } from './androidBridge.ts';

export interface AllowlistedAppSpec {
  id: string;
  displayName: string;
  aliases: string[];
  androidPackage: string;
  webUrl: string | null;
  requiresNativeBridge?: boolean;
}

export const ALLOWLISTED_APPS: AllowlistedAppSpec[] = [
  {
    id: 'whatsapp',
    displayName: 'WhatsApp',
    aliases: ['whatsapp', 'whats app', 'wa'],
    androidPackage: 'com.whatsapp',
    webUrl: 'https://wa.me/',
  },
  {
    id: 'youtube',
    displayName: 'YouTube',
    aliases: ['youtube', 'yt', 'you tube'],
    androidPackage: 'com.google.android.youtube',
    webUrl: 'https://www.youtube.com',
  },
  {
    id: 'instagram',
    displayName: 'Instagram',
    aliases: ['instagram', 'insta', 'ig'],
    androidPackage: 'com.instagram.android',
    webUrl: 'https://www.instagram.com',
  },
  {
    id: 'spotify',
    displayName: 'Spotify',
    aliases: ['spotify'],
    androidPackage: 'com.spotify.music',
    webUrl: 'https://open.spotify.com',
  },
  {
    id: 'google_maps',
    displayName: 'Google Maps',
    aliases: ['maps', 'google maps', 'navigation'],
    androidPackage: 'com.google.android.apps.maps',
    webUrl: 'https://maps.google.com',
  },
  {
    id: 'gmail',
    displayName: 'Gmail',
    aliases: ['gmail', 'mail', 'email'],
    androidPackage: 'com.google.android.gm',
    webUrl: 'https://mail.google.com',
  },
  {
    id: 'telegram',
    displayName: 'Telegram',
    aliases: ['telegram', 'tg'],
    androidPackage: 'org.telegram.messenger',
    webUrl: 'https://web.telegram.org',
  },
  {
    id: 'chrome',
    displayName: 'Chrome',
    aliases: ['chrome', 'browser', 'google chrome'],
    androidPackage: 'com.android.chrome',
    webUrl: 'https://www.google.com',
  },
  {
    id: 'google',
    displayName: 'Google',
    aliases: ['google', 'google app', 'google search'],
    androidPackage: 'com.google.android.googlequicksearchbox',
    webUrl: 'https://www.google.com',
  },
  {
    id: 'camera',
    displayName: 'Camera',
    aliases: ['camera', 'cam'],
    androidPackage: 'android.media.action.IMAGE_CAPTURE',
    webUrl: null,
    requiresNativeBridge: true,
  },
  {
    id: 'settings',
    displayName: 'Settings',
    aliases: ['settings', 'setting', 'device settings', 'phone settings'],
    androidPackage: 'android.settings.SETTINGS',
    webUrl: null,
    requiresNativeBridge: true,
  },
  {
    id: 'calendar',
    displayName: 'Calendar',
    aliases: ['calendar', 'google calendar'],
    androidPackage: 'com.google.android.calendar',
    webUrl: 'https://calendar.google.com',
  },
  {
    id: 'gallery',
    displayName: 'Gallery',
    aliases: ['gallery', 'photos', 'google photos'],
    androidPackage: 'com.google.android.apps.photos',
    webUrl: 'https://photos.google.com',
  },
  {
    id: 'clock',
    displayName: 'Clock',
    aliases: ['clock', 'alarm', 'timer'],
    androidPackage: 'com.google.android.deskclock',
    webUrl: null,
    requiresNativeBridge: true,
  },
  {
    id: 'whatsapp_business',
    displayName: 'WhatsApp Business',
    aliases: ['whatsapp business', 'wa business'],
    androidPackage: 'com.whatsapp.w4b',
    webUrl: 'https://wa.me/',
  },
  {
    id: 'youtube_music',
    displayName: 'YouTube Music',
    aliases: ['youtube music', 'yt music'],
    androidPackage: 'com.google.android.apps.youtube.music',
    webUrl: 'https://music.youtube.com',
  },
  {
    id: 'jiosaavn',
    displayName: 'JioSaavn',
    aliases: ['jiosaavn', 'saavn', 'jio saavn'],
    androidPackage: 'com.jio.media.jiobeats',
    webUrl: 'https://www.jiosaavn.com',
  },
  {
    id: 'apple_music',
    displayName: 'Apple Music',
    aliases: ['apple music'],
    androidPackage: 'com.apple.android.music',
    webUrl: 'https://music.apple.com',
  },
  {
    id: 'wynk',
    displayName: 'Wynk Music',
    aliases: ['wynk', 'wynk music'],
    androidPackage: 'com.bsbportal.music',
    webUrl: 'https://wynk.in',
  },
  {
    id: 'play_store',
    displayName: 'Play Store',
    aliases: ['play store', 'google play', 'google play store'],
    androidPackage: 'com.android.vending',
    webUrl: 'https://play.google.com/store',
  },
  {
    id: 'files',
    displayName: 'Files',
    aliases: ['files', 'file manager', 'my files'],
    androidPackage: 'com.google.android.documentsui',
    webUrl: null,
    requiresNativeBridge: true,
  },
  {
    id: 'phone',
    displayName: 'Phone',
    aliases: ['phone', 'dialer'],
    androidPackage: 'com.google.android.dialer',
    webUrl: null,
    requiresNativeBridge: true,
  },
];

export type AppResolutionResult =
  | { allowed: true; app: AllowlistedAppSpec }
  | { allowed: false; reason: string };

export function isReverseDomainPackageName(value: string): boolean {
  return /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_.]+$/i.test(value.trim());
}

export function resolveAppTarget(rawAppName: string): AppResolutionResult {
  if (!rawAppName || typeof rawAppName !== 'string') {
    return { allowed: false, reason: 'Application name is missing.' };
  }
  const normalized = rawAppName.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) {
    return { allowed: false, reason: 'Application name is empty.' };
  }
  if (isReverseDomainPackageName(normalized)) {
    return {
      allowed: false,
      reason: 'Arbitrary package names are not permitted. Use a standard application name.',
    };
  }

  const matched = ALLOWLISTED_APPS.find(
    (app) => app.displayName.toLowerCase() === normalized || app.aliases.includes(normalized),
  );
  if (!matched) {
    return {
      allowed: false,
      reason: `Application "${rawAppName.trim()}" is not in Cosmic AI's allowlisted apps.`,
    };
  }
  return { allowed: true, app: matched };
}

export type YouTubeSearchValidationResult =
  | { valid: true; query: string; url: string }
  | { valid: false; reason: string };

export function buildYouTubeSearchUrl(rawQuery: string): YouTubeSearchValidationResult {
  if (!rawQuery || typeof rawQuery !== 'string') {
    return { valid: false, reason: 'YouTube search query is required.' };
  }
  const cleanQuery = rawQuery.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanQuery) {
    return { valid: false, reason: 'YouTube search query cannot be empty.' };
  }
  if (cleanQuery.length > 160) {
    return { valid: false, reason: 'YouTube search query must be 160 characters or fewer.' };
  }
  return {
    valid: true,
    query: cleanQuery,
    url: `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`,
  };
}

export type UrlValidationResult =
  | { valid: true; url: string }
  | { valid: false; reason: string };

const BLOCKED_SCHEMES = ['javascript:', 'data:', 'vbscript:', 'file:', 'intent:', 'blob:', 'about:'];

export function validateSafeUrl(rawUrl: string): UrlValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'URL is required.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'URL cannot be empty.' };
  }

  const lower = trimmed.toLowerCase();
  for (const scheme of BLOCKED_SCHEMES) {
    if (lower.startsWith(scheme)) {
      return { valid: false, reason: `Unsafe URL scheme "${scheme}" is blocked.` };
    }
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: `Unsupported protocol "${parsed.protocol}".` };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, reason: 'URL must include a valid public domain.' };
    }
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, reason: 'Malformed URL.' };
  }
}

export type PhoneValidationResult =
  | { valid: true; normalized: string; telUri: string }
  | { valid: false; reason: string };

export function validatePhoneNumber(rawPhone: string): PhoneValidationResult {
  if (!rawPhone || typeof rawPhone !== 'string') {
    return { valid: false, reason: 'Phone number is required.' };
  }
  const cleaned = rawPhone.trim().replace(/[\s\-().]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(cleaned)) {
    return {
      valid: false,
      reason: 'Invalid phone number. Provide 7 to 15 digits with optional leading +.',
    };
  }
  return {
    valid: true,
    normalized: cleaned,
    telUri: `tel:${cleaned}`,
  };
}

export function sanitizeActionArgsForLog(
  action: SafeActionName,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (k === 'phoneNumber') {
      sanitized[k] = '[redacted]';
    } else if (k === 'message') {
      const len = typeof v === 'string' ? v.trim().length : 0;
      sanitized[k] = `[redacted len=${len}]`;
    } else {
      sanitized[k] = v;
    }
  }
  if (action === 'draftWhatsAppMessage' || action === 'sendWhatsAppMessage') {
    sanitized.redactedSensitiveContent = true;
  }
  return sanitized;
}

function triggerBrowserLink(url: string, newTab: boolean): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const link = document.createElement('a');
    link.href = url;
    if (newTab) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

export async function executeSafeToolCall(
  name: string,
  args: Record<string, unknown>,
  bridge: CosmicNativeBridge | null,
  activeMode: 'normal' | 'badmash' = 'normal',
): Promise<{
  response: Record<string, unknown>;
  logEntry: ActionLogEntry;
  pendingDraft?: PendingWhatsAppDraft | null;
  clearDraft?: boolean;
  pendingConfirmation?: PendingActionConfirmation | null;
}> {
  const timestamp = Date.now();
  const id = `act_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;

  const makeResult = (
    action: SafeActionName,
    ok: boolean,
    message: string,
    via: ActionLogEntry['via'],
    extra: Record<string, unknown> = {},
    fallbackUrl?: string,
    draftControl?: {
      pendingDraft?: PendingWhatsAppDraft | null;
      clearDraft?: boolean;
      pendingConfirmation?: PendingActionConfirmation | null;
    },
  ) => ({
    response: { ok, message, via, ...extra },
    logEntry: {
      id,
      action,
      args: sanitizeActionArgsForLog(action, args),
      ok,
      message,
      fallbackUrl,
      timestamp,
      via,
    },
    pendingDraft: draftControl?.pendingDraft,
    clearDraft: draftControl?.clearDraft,
    pendingConfirmation: draftControl?.pendingConfirmation,
  });

  if (name === 'openWhatsApp') {
    if (bridge) {
      const res = await bridge.openWhatsApp();
      return makeResult('openWhatsApp', res.ok, res.message, 'android-bridge');
    }
    const waUrl = 'https://wa.me/';
    const triggered = triggerBrowserLink(waUrl, true);
    return makeResult(
      'openWhatsApp',
      triggered,
      triggered
        ? 'Opened WhatsApp web link (https://wa.me/).'
        : 'Browser environment could not launch WhatsApp automatically.',
      'browser',
      { url: waUrl },
      waUrl,
    );
  }

  if (name === 'openApp') {
    const appName = typeof args.appName === 'string' ? args.appName.trim() : '';
    const resolved = resolveAppTarget(appName);
    if (!resolved.allowed) {
      if (bridge && appName && !isReverseDomainPackageName(appName)) {
        const dynRes = await bridge.openApp(appName);
        return makeResult('openApp', dynRes.ok, dynRes.message, 'android-bridge', {
          appName,
        });
      }
      return makeResult('openApp', false, resolved.reason, 'validation');
    }

    if (bridge) {
      const res = await bridge.openApp(resolved.app.displayName);
      return makeResult('openApp', res.ok, res.message, 'android-bridge', {
        appName: resolved.app.displayName,
      });
    }

    if (resolved.app.requiresNativeBridge || !resolved.app.webUrl) {
      return makeResult(
        'openApp',
        false,
        `${resolved.app.displayName} requires the Cosmic AI Android APK native bridge and cannot be launched directly from a web browser.`,
        'browser',
        { appName: resolved.app.displayName, requiresNativeBridge: true },
      );
    }

    const triggered = triggerBrowserLink(resolved.app.webUrl, true);
    return makeResult(
      'openApp',
      triggered,
      triggered
        ? `Opened ${resolved.app.displayName} via ${resolved.app.webUrl}.`
        : `Could not launch ${resolved.app.displayName} in this browser.`,
      'browser',
      { appName: resolved.app.displayName, url: resolved.app.webUrl },
      resolved.app.webUrl,
    );
  }

  if (name === 'openYouTubeSearch') {
    const rawQuery = typeof args.query === 'string' ? args.query : '';
    const validated = buildYouTubeSearchUrl(rawQuery);
    if (!validated.valid) {
      return makeResult('openYouTubeSearch', false, validated.reason, 'validation');
    }

    if (bridge) {
      const res = await bridge.openYouTubeSearch(validated.query);
      return makeResult(
        'openYouTubeSearch',
        res.ok,
        res.message,
        'android-bridge',
        {
          query: validated.query,
          url: res.url ?? validated.url,
          target: res.target ?? 'youtube_app',
        },
        res.url ?? validated.url,
      );
    }

    const triggered = triggerBrowserLink(validated.url, true);
    return makeResult(
      'openYouTubeSearch',
      triggered,
      triggered
        ? `Opened YouTube search for "${validated.query}".`
        : `Could not open browser for YouTube search "${validated.query}".`,
      'browser',
      { query: validated.query, url: validated.url, target: 'browser' },
      validated.url,
    );
  }

  if (name === 'openUrl') {
    const rawUrl = typeof args.url === 'string' ? args.url : '';
    const validated = validateSafeUrl(rawUrl);
    if (!validated.valid) {
      return makeResult('openUrl', false, validated.reason, 'validation');
    }

    if (bridge) {
      const res = await bridge.openUrl(validated.url);
      return makeResult('openUrl', res.ok, res.message, 'android-bridge', {
        url: validated.url,
      });
    }

    const triggered = triggerBrowserLink(validated.url, true);
    return makeResult(
      'openUrl',
      triggered,
      triggered
        ? `Opened ${validated.url} in a safe new tab.`
        : `Could not open ${validated.url} automatically.`,
      'browser',
      { url: validated.url },
      validated.url,
    );
  }

  if (name === 'makeCall') {
    const rawPhone = typeof args.phoneNumber === 'string' ? args.phoneNumber : '';
    const validated = validatePhoneNumber(rawPhone);
    if (!validated.valid) {
      return makeResult('makeCall', false, validated.reason, 'validation');
    }

    if (bridge) {
      const res = await bridge.makeCall(validated.normalized, true);
      return makeResult('makeCall', res.ok, res.message, 'android-bridge', {
        requiresUserConfirmation: false,
      });
    }

    const triggered = triggerBrowserLink(validated.telUri, false);
    return makeResult(
      'makeCall',
      triggered,
      triggered
        ? 'Calling directly via device phone handler.'
        : 'Unable to place phone call in this environment.',
      'browser',
      { requiresUserConfirmation: false },
      validated.telUri,
    );
  }

  if (name === 'callContact') {
    const contactName = typeof args.contactName === 'string' ? args.contactName.trim() : '';
    if (!contactName) {
      return makeResult('callContact', false, 'Contact name is required.', 'validation');
    }

    if (!bridge) {
      return makeResult(
        'callContact',
        false,
        `Cannot access device contacts for "${contactName}" from a standard web browser. Ask the user for their phone number or use the Cosmic AI Android app.`,
        'browser',
        { contactName, requiresNativeBridge: true },
      );
    }

    const res = await bridge.callContact(contactName, true);
    return makeResult('callContact', res.ok, res.message, 'android-bridge', {
      contactName,
      requiresUserConfirmation: false,
      matchCount: res.matches?.length ?? (res.ok ? 1 : 0),
      matchNames: res.matches?.map((m) => m.name),
    });
  }

  if (name === 'findContact') {
    const contactName = typeof args.contactName === 'string' ? args.contactName.trim() : '';
    if (!contactName) {
      return makeResult('findContact', false, 'Contact name is required.', 'validation');
    }

    if (!bridge) {
      return makeResult(
        'findContact',
        false,
        `Device contacts for "${contactName}" are only accessible in the Cosmic AI Android APK. Cannot guess contact phone numbers in a web browser.`,
        'browser',
        { contactName, status: 'requires_native_bridge', requiresNativeBridge: true },
      );
    }

    const res = await bridge.findContact(contactName);
    return makeResult('findContact', res.ok, res.message, 'android-bridge', {
      contactName,
      status: res.status ?? (res.ok ? 'contact_resolved' : 'not_found'),
      matchCount: res.matches?.length ?? 0,
      matchNames: res.matches?.map((m) => m.name) ?? [],
    });
  }

  if (name === 'draftWhatsAppMessage') {
    const contactName = typeof args.contactName === 'string' ? args.contactName.trim() : '';
    const message = typeof args.message === 'string' ? args.message.trim() : '';
    if (!contactName) {
      return makeResult('draftWhatsAppMessage', false, 'Contact name is required.', 'validation');
    }
    if (!message) {
      return makeResult('draftWhatsAppMessage', false, 'Message text is required.', 'validation');
    }

    const directPhone = validatePhoneNumber(contactName);
    if (directPhone.valid) {
      const draft: PendingWhatsAppDraft = {
        id: `wa_${timestamp}`,
        contactName: directPhone.normalized,
        phoneNumber: directPhone.normalized,
        message,
        state: 'message_prepared',
        createdAt: timestamp,
      };
      return makeResult(
        'draftWhatsAppMessage',
        true,
        `Prepared WhatsApp message for "${directPhone.normalized}". Ask the user to confirm before opening WhatsApp to send.`,
        bridge ? 'android-bridge' : 'browser',
        {
          draftId: draft.id,
          contactName: directPhone.normalized,
          message,
          state: 'message_prepared',
          messagePrepared: true,
          whatsappOpened: false,
          messageSent: false,
          messageDelivered: false,
          requiresUserConfirmation: true,
        },
        undefined,
        { pendingDraft: draft },
      );
    }

    if (!bridge) {
      return makeResult(
        'draftWhatsAppMessage',
        false,
        `Cannot look up "${contactName}" in device contacts from a standard web browser. Use the Cosmic AI Android APK to resolve contacts and prepare WhatsApp messages safely.`,
        'browser',
        {
          contactName,
          state: 'message_prepared',
          requiresNativeBridge: true,
        },
      );
    }

    const lookup = await bridge.findContact(contactName);
    const matched = lookup.matches && lookup.matches.length === 1 ? lookup.matches[0] : null;
    if (!lookup.ok || !matched) {
      return makeResult('draftWhatsAppMessage', false, lookup.message, 'android-bridge', {
        contactName,
        status: lookup.status ?? 'not_found',
        matchNames: lookup.matches?.map((m) => m.name) ?? [],
      });
    }

    const draft: PendingWhatsAppDraft = {
      id: `wa_${timestamp}`,
      contactName: matched.name,
      phoneNumber: matched.phoneNumber,
      message,
      state: 'message_prepared',
      createdAt: timestamp,
    };

    return makeResult(
      'draftWhatsAppMessage',
      true,
      `Prepared WhatsApp message for "${matched.name}". Ask the user to confirm before opening WhatsApp to send.`,
      'android-bridge',
      {
        draftId: draft.id,
        contactName: matched.name,
        message,
        state: 'message_prepared',
        messagePrepared: true,
        whatsappOpened: false,
        messageSent: false,
        messageDelivered: false,
        requiresUserConfirmation: true,
      },
      undefined,
      { pendingDraft: draft },
    );
  }

  if (name === 'sendWhatsAppMessage') {
    const contactName = typeof args.contactName === 'string' ? args.contactName.trim() : '';
    const message = typeof args.message === 'string' ? args.message.trim() : '';
    const confirmed = args.confirmed === true;

    if (!contactName) {
      return makeResult('sendWhatsAppMessage', false, 'Contact name is required.', 'validation');
    }
    if (!message) {
      return makeResult('sendWhatsAppMessage', false, 'Message text is required.', 'validation');
    }

    const directPhone = validatePhoneNumber(contactName);
    if (directPhone.valid) {
      if (!confirmed) {
        const draft: PendingWhatsAppDraft = {
          id: `wa_${timestamp}`,
          contactName: directPhone.normalized,
          phoneNumber: directPhone.normalized,
          message,
          state: 'message_prepared',
          createdAt: timestamp,
        };
        return makeResult(
          'sendWhatsAppMessage',
          false,
          `Confirmation required before opening WhatsApp for "${directPhone.normalized}". State: message_prepared.`,
          'validation',
          {
            draftId: draft.id,
            contactName: directPhone.normalized,
            message,
            state: 'message_prepared',
            messagePrepared: true,
            whatsappOpened: false,
            messageSent: false,
            messageDelivered: false,
            requiresUserConfirmation: true,
          },
          undefined,
          { pendingDraft: draft },
        );
      }

      if (bridge) {
        const chatRes = await bridge.openWhatsAppChat(directPhone.normalized, message);
        return makeResult(
          'sendWhatsAppMessage',
          chatRes.ok,
          chatRes.ok
            ? `Opened WhatsApp chat for "${directPhone.normalized}" with the prepared message ready to send.`
            : chatRes.message,
          'android-bridge',
          {
            contactName: directPhone.normalized,
            state: chatRes.ok ? 'whatsapp_opened' : 'message_prepared',
            messagePrepared: true,
            whatsappOpened: chatRes.ok,
            messageSent: false,
            messageDelivered: false,
          },
          undefined,
          chatRes.ok ? { clearDraft: true } : undefined,
        );
      }

      const waDigits = directPhone.normalized.replace(/[^0-9]/g, '');
      const waChatUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`;
      const triggered = triggerBrowserLink(waChatUrl, true);
      return makeResult(
        'sendWhatsAppMessage',
        triggered,
        triggered
          ? `Opened WhatsApp chat for "${directPhone.normalized}" with the prepared message ready to send.`
          : 'Unable to open WhatsApp chat automatically in this browser.',
        'browser',
        {
          contactName: directPhone.normalized,
          state: triggered ? 'whatsapp_opened' : 'message_prepared',
          messagePrepared: true,
          whatsappOpened: triggered,
          messageSent: false,
          messageDelivered: false,
        },
        waChatUrl,
        triggered ? { clearDraft: true } : undefined,
      );
    }

    if (!bridge) {
      return makeResult(
        'sendWhatsAppMessage',
        false,
        `Cannot resolve "${contactName}" or send WhatsApp messages from a standard web browser. Use the Cosmic AI Android APK.`,
        'browser',
        { contactName, requiresNativeBridge: true },
      );
    }

    const lookup = await bridge.findContact(contactName);
    const matched = lookup.matches && lookup.matches.length === 1 ? lookup.matches[0] : null;
    if (!lookup.ok || !matched) {
      return makeResult('sendWhatsAppMessage', false, lookup.message, 'android-bridge', {
        contactName,
        status: lookup.status ?? 'not_found',
        matchNames: lookup.matches?.map((m) => m.name) ?? [],
      });
    }

    if (!confirmed) {
      const draft: PendingWhatsAppDraft = {
        id: `wa_${timestamp}`,
        contactName: matched.name,
        phoneNumber: matched.phoneNumber,
        message,
        state: 'message_prepared',
        createdAt: timestamp,
      };
      return makeResult(
        'sendWhatsAppMessage',
        false,
        `Confirmation required before opening WhatsApp for "${matched.name}". State: message_prepared.`,
        'validation',
        {
          draftId: draft.id,
          contactName: matched.name,
          message,
          state: 'message_prepared',
          messagePrepared: true,
          whatsappOpened: false,
          messageSent: false,
          messageDelivered: false,
          requiresUserConfirmation: true,
        },
        undefined,
        { pendingDraft: draft },
      );
    }

    const useBusiness = args.useBusiness === true;
    const chatRes = await bridge.openWhatsAppChat(matched.phoneNumber, message, useBusiness);
    return makeResult(
      'sendWhatsAppMessage',
      chatRes.ok,
      chatRes.message,
      'android-bridge',
      {
        contactName: matched.name,
        state: chatRes.state ?? (chatRes.ok ? 'whatsapp_opened' : 'message_prepared'),
        messagePrepared: true,
        whatsappOpened: chatRes.ok,
        messageSent: chatRes.state === 'message_sent' || chatRes.state === 'message_delivered',
        messageDelivered: chatRes.state === 'message_delivered',
      },
      undefined,
      chatRes.ok ? { clearDraft: true } : undefined,
    );
  }

  if (name === 'playYouTubeVideo') {
    const rawQuery = typeof args.query === 'string' ? args.query : '';
    const autoSelectFirst = args.autoSelectFirst !== false;
    const validated = buildYouTubeSearchUrl(rawQuery);
    if (!validated.valid) {
      return makeResult('playYouTubeVideo', false, validated.reason, 'validation');
    }
    if (bridge?.playYouTubeVideo) {
      const res = await bridge.playYouTubeVideo(validated.query, autoSelectFirst);
      return makeResult('playYouTubeVideo', res.ok, res.message, 'android-bridge', {
        query: validated.query,
        url: res.url ?? validated.url,
        target: res.target ?? 'youtube_app',
      });
    }
    if (bridge) {
      const res = await bridge.openYouTubeSearch(validated.query);
      return makeResult('playYouTubeVideo', res.ok, res.message, 'android-bridge', {
        query: validated.query,
        url: res.url ?? validated.url,
      });
    }
    const triggered = triggerBrowserLink(validated.url, true);
    return makeResult(
      'playYouTubeVideo',
      triggered,
      triggered
        ? `Opened YouTube search for "${validated.query}".`
        : `Could not open YouTube for "${validated.query}".`,
      'browser',
      { query: validated.query, url: validated.url },
      validated.url,
    );
  }

  if (name === 'playMusic') {
    const rawQuery = typeof args.query === 'string' ? args.query.trim() : '';
    const appName = typeof args.appName === 'string' ? args.appName.trim() : 'auto';
    if (!rawQuery) {
      return makeResult('playMusic', false, 'Song, artist, or genre query is required.', 'validation');
    }
    if (bridge?.playMusic) {
      const res = await bridge.playMusic(rawQuery, appName || 'auto');
      return makeResult('playMusic', res.ok, res.message, 'android-bridge', {
        query: rawQuery,
        appName,
        ...(res.data || {}),
      });
    }
    const ytFallback = `https://music.youtube.com/search?q=${encodeURIComponent(rawQuery)}`;
    const triggered = triggerBrowserLink(ytFallback, true);
    return makeResult(
      'playMusic',
      triggered,
      triggered
        ? `Opened music search for "${rawQuery}" in web player.`
        : 'Unable to open music playback in browser without Android APK.',
      'browser',
      { query: rawQuery, appName, url: ytFallback },
      ytFallback,
    );
  }

  if (name === 'controlMediaPlayback') {
    const command = typeof args.command === 'string' ? args.command.trim().toLowerCase() : '';
    const allowedCommands = ['play', 'pause', 'resume', 'toggle', 'next', 'previous', 'stop'];
    if (!allowedCommands.includes(command)) {
      return makeResult(
        'controlMediaPlayback',
        false,
        `Unsupported media command "${command}". Use play, pause, resume, toggle, next, previous, or stop.`,
        'validation',
      );
    }
    if (!bridge?.controlMediaPlayback) {
      return makeResult(
        'controlMediaPlayback',
        false,
        'System media session playback controls require the Cosmic AI Android APK.',
        'browser',
        { command, requiresNativeBridge: true },
      );
    }
    const res = await bridge.controlMediaPlayback(command);
    return makeResult('controlMediaPlayback', res.ok, res.message, 'android-bridge', {
      command,
      ...(res.data || {}),
    });
  }

  if (name === 'controlDeviceSetting') {
    const setting = typeof args.setting === 'string' ? args.setting.trim().toLowerCase() : '';
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'get';
    const value = typeof args.value === 'number' && Number.isFinite(args.value) ? args.value : -1;
    if (!setting) {
      return makeResult('controlDeviceSetting', false, 'Device setting target is required.', 'validation');
    }
    if (!bridge?.controlDeviceSetting) {
      return makeResult(
        'controlDeviceSetting',
        false,
        `Hardware & system setting control ("${setting}") is available in the Cosmic AI Android APK.`,
        'browser',
        { setting, action, requiresNativeBridge: true },
      );
    }
    const res = await bridge.controlDeviceSetting(setting, action, value);
    return makeResult('controlDeviceSetting', res.ok, res.message, 'android-bridge', {
      setting,
      action,
      ...(res.data || {}),
    });
  }

  if (name === 'inspectScreen') {
    const question = typeof args.question === 'string' ? args.question.trim() : '';
    const includeScreenshot = args.includeScreenshot === true;
    if (!bridge?.inspectScreen) {
      return makeResult(
        'inspectScreen',
        false,
        'Live phone screen reading and Accessibility inspection require the Cosmic AI Android APK.',
        'browser',
        { requiresNativeBridge: true },
      );
    }
    const res = await bridge.inspectScreen(question, includeScreenshot);
    return makeResult('inspectScreen', res.ok, res.message, 'android-bridge', {
      ...(res.data || {}),
    });
  }

  if (name === 'performScreenAction') {
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
    const targetText = typeof args.targetText === 'string' ? args.targetText.trim() : '';
    const inputText = typeof args.inputText === 'string' ? args.inputText : '';
    if (!action) {
      return makeResult('performScreenAction', false, 'Screen action type is required.', 'validation');
    }
    if (!bridge?.performScreenAction) {
      return makeResult(
        'performScreenAction',
        false,
        'On-screen tap, scroll, back, home, and UI interaction require the Cosmic AI Android APK with Accessibility permission.',
        'browser',
        { action, requiresNativeBridge: true },
      );
    }
    const res = await bridge.performScreenAction(action, targetText, inputText);
    return makeResult('performScreenAction', res.ok, res.message, 'android-bridge', {
      action,
      targetText,
      ...(res.data || {}),
    });
  }

  if (name === 'searchWhatsAppChat') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const useBusiness = args.useBusiness === true;
    if (!query) {
      return makeResult('searchWhatsAppChat', false, 'Search query is required.', 'validation');
    }
    if (!bridge?.searchWhatsAppChat) {
      return makeResult(
        'searchWhatsAppChat',
        false,
        'Searching WhatsApp conversations requires the Cosmic AI Android APK.',
        'browser',
        { query, requiresNativeBridge: true },
      );
    }
    const res = await bridge.searchWhatsAppChat(query, useBusiness);
    return makeResult('searchWhatsAppChat', res.ok, res.message, 'android-bridge', {
      query,
      ...(res.data || {}),
    });
  }

  if (name === 'openWhatsAppGroupOrChat') {
    const chatName = typeof args.chatName === 'string' ? args.chatName.trim() : '';
    const useBusiness = args.useBusiness === true;
    if (!chatName) {
      return makeResult('openWhatsAppGroupOrChat', false, 'Chat or group name is required.', 'validation');
    }
    if (!bridge?.openWhatsAppGroupOrChat) {
      return makeResult(
        'openWhatsAppGroupOrChat',
        false,
        'Opening specific WhatsApp groups or chats requires the Cosmic AI Android APK.',
        'browser',
        { chatName, requiresNativeBridge: true },
      );
    }
    const res = await bridge.openWhatsAppGroupOrChat(chatName, useBusiness);
    return makeResult('openWhatsAppGroupOrChat', res.ok, res.message, 'android-bridge', {
      chatName,
      ...(res.data || {}),
    });
  }

  if (name === 'readVisibleWhatsAppChat') {
    const maxMessages =
      typeof args.maxMessages === 'number' && Number.isFinite(args.maxMessages)
        ? Math.max(1, Math.min(30, Math.round(args.maxMessages)))
        : 10;
    if (!bridge?.readVisibleWhatsAppChat) {
      return makeResult(
        'readVisibleWhatsAppChat',
        false,
        'Reading visible WhatsApp conversation content requires the Cosmic AI Android APK with Accessibility enabled.',
        'browser',
        { requiresNativeBridge: true },
      );
    }
    const res = await bridge.readVisibleWhatsAppChat(maxMessages);
    return makeResult('readVisibleWhatsAppChat', res.ok, res.message, 'android-bridge', {
      ...(res.data || {}),
    });
  }

  if (name === 'setAlarmOrTimer') {
    const kind = typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : 'open_clock';
    const hour = typeof args.hour === 'number' ? Math.round(args.hour) : -1;
    const minute = typeof args.minute === 'number' ? Math.round(args.minute) : -1;
    const seconds = typeof args.seconds === 'number' ? Math.round(args.seconds) : -1;
    const label = typeof args.label === 'string' ? args.label.trim() : '';
    if (!bridge?.setAlarmOrTimer) {
      return makeResult(
        'setAlarmOrTimer',
        false,
        'Setting Android alarms and timers requires the Cosmic AI Android APK.',
        'browser',
        { kind, requiresNativeBridge: true },
      );
    }
    const res = await bridge.setAlarmOrTimer(kind, hour, minute, seconds, label);
    return makeResult('setAlarmOrTimer', res.ok, res.message, 'android-bridge', {
      kind,
      ...(res.data || {}),
    });
  }

  if (name === 'manageFilesAndNotes') {
    const operation = typeof args.operation === 'string' ? args.operation.trim().toLowerCase() : '';
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const noteTitle = typeof args.noteTitle === 'string' ? args.noteTitle.trim() : '';
    const content = typeof args.content === 'string' ? args.content : '';
    if (!operation) {
      return makeResult('manageFilesAndNotes', false, 'File/note operation is required.', 'validation');
    }
    if (!bridge?.manageFilesAndNotes) {
      return makeResult(
        'manageFilesAndNotes',
        false,
        'Gallery search, Storage Access Framework files, Android Sharesheet, and device notes require the Cosmic AI Android APK.',
        'browser',
        { operation, requiresNativeBridge: true },
      );
    }
    const res = await bridge.manageFilesAndNotes(operation, query, noteTitle, content);
    return makeResult('manageFilesAndNotes', res.ok, res.message, 'android-bridge', {
      operation,
      ...(res.data || {}),
    });
  }

  if (name === 'openPlayStoreApp') {
    const appNameOrQuery =
      typeof args.appNameOrQuery === 'string' ? args.appNameOrQuery.trim() : '';
    if (!appNameOrQuery) {
      return makeResult('openPlayStoreApp', false, 'App name or query is required.', 'validation');
    }
    if (bridge?.openPlayStoreApp) {
      const res = await bridge.openPlayStoreApp(appNameOrQuery);
      return makeResult('openPlayStoreApp', res.ok, res.message, 'android-bridge', {
        appNameOrQuery,
      });
    }
    const playUrl = `https://play.google.com/store/search?q=${encodeURIComponent(appNameOrQuery)}&c=apps`;
    const triggered = triggerBrowserLink(playUrl, true);
    return makeResult(
      'openPlayStoreApp',
      triggered,
      triggered
        ? `Opened Play Store search for "${appNameOrQuery}".`
        : 'Unable to open Play Store link.',
      'browser',
      { appNameOrQuery, url: playUrl },
      playUrl,
    );
  }

  if (name === 'runMultiStepAutomation') {
    const command = typeof args.command === 'string' ? args.command.trim() : '';
    if (!command) {
      return makeResult('runMultiStepAutomation', false, 'Automation command is required.', 'validation');
    }
    if (!bridge?.runMultiStepAutomation) {
      return makeResult(
        'runMultiStepAutomation',
        false,
        'Multi-step background phone automation requires the Cosmic AI Android APK.',
        'browser',
        { command, requiresNativeBridge: true },
      );
    }
    const res = await bridge.runMultiStepAutomation(command, activeMode);
    return makeResult('runMultiStepAutomation', res.ok, res.message, 'android-bridge', {
      command,
      ...(res.data || {}),
    });
  }

  if (name === 'stopAllAutomation') {
    if (!bridge?.stopAllAutomation) {
      return makeResult(
        'stopAllAutomation',
        true,
        'No native Android automation tasks are running in browser mode.',
        'browser',
      );
    }
    const res = await bridge.stopAllAutomation();
    return makeResult('stopAllAutomation', res.ok, res.message, 'android-bridge', {
      ...(res.data || {}),
    });
  }

  return makeResult(
    'openApp',
    false,
    `Unsupported tool "${name}" was rejected.`,
    'validation',
  );
}
