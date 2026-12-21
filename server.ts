import 'dotenv/config';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { getApps as getAdminApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionResponse,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Part,
} from '@google/genai';
import {
  buildCosmicSystemInstruction,
  COSMIC_BADMASH_ENTRANCE_CUE,
  COSMIC_TOOL_DECLARATIONS,
  getVoiceNameForMode,
  resolveCosmicFeatures,
  type CosmicPromptOptions,
} from './src/utils/cosmicPrompts.ts';
import {
  checkKnowledgeRateLimit,
  searchLiveKnowledge,
} from './src/services/liveKnowledgeService.ts';
import {
  detectRealTimeIntent,
  fetchLiveExchangeRate,
  fetchLiveWeather,
  resolveWorldTime,
  searchYouTubeLive,
  type YouTubeSearchMode,
} from './src/services/realtimeDataEngine.ts';
import {
  DEFAULT_COSMIC_FEATURES,
  type ConversationMemoryItem,
  type CosmicFeaturesConfig,
  type CosmicMode,
} from './src/types/cosmic.ts';
import {
  MAX_MEMORY_ITEMS,
  MAX_MEMORY_TEXT_CHARS,
  sanitizeConversationMemoryPayload,
} from './src/utils/conversationHistory.ts';
import { SlidingWindowRateLimiter } from './src/utils/rateLimiter.ts';
import { isRapResponseText } from './src/utils/pcmAudio.ts';
import { normalizeTaporiTextForSpeech } from './src/utils/taporiPhonetics.ts';
import {
  detectUnintendedSpanishDrift,
  LIVE_HINDI_LANGUAGE_LOCK_STEER,
} from './src/utils/languageGuard.ts';
import {
  verifyEntitlementToken,
  verifyGooglePlaySubscriptionPurchase,
} from './src/utils/playBillingVerifier.ts';
import {
  createFreeEntitlementState,
  isOwnerAdminEmail,
} from './src/utils/subscriptionEntitlements.ts';
import {
  buildFallbackApkReleaseInfo,
  parseGitHubReleasePayload,
  resolveGitHubRepoSlug,
  type GitHubApkReleaseInfo,
} from './src/utils/apkDownload.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function cleanEnvSecret(raw?: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^["'](.*)["']$/, '$1')
    .trim();
  if (!cleaned || /^MY_[A-Z0-9_]+$/i.test(cleaned)) return '';
  return cleaned;
}

// If host injected literal "" placeholders from .env.example, allow gitignored .env to fill missing keys
try {
  const localEnvPath = path.resolve(__dirname, '.env');
  if (fs.existsSync(localEnvPath)) {
    const parsedLocalEnv = dotenv.parse(fs.readFileSync(localEnvPath, 'utf8'));
    for (const [k, v] of Object.entries(parsedLocalEnv)) {
      if (!cleanEnvSecret(process.env[k]) && cleanEnvSecret(v)) {
        process.env[k] = cleanEnvSecret(v);
      }
    }
  }
} catch {
  // ignore optional local .env fallback errors
}

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;

const LIVE_MODEL_CANDIDATES = Array.from(
  new Set(
    [
      process.env.COSMIC_LIVE_MODEL?.trim(),
      'gemini-3.8-live',
      'gemini-3.1-flash-live-preview',
    ].filter((m): m is string => Boolean(m && m.length > 0)),
  ),
);

type LiveSession = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;

interface ClientControlMessage {
  type:
    | 'connect'
    | 'set_mode'
    | 'update_features'
    | 'verify_dev_code'
    | 'audio'
    | 'text'
    | 'tool_response'
    | 'ping'
    | 'disconnect';
  badmashMode?: boolean;
  appFlavor?: string;
  idToken?: string;
  developerRespectMode?: boolean;
  awaitingDevVerification?: boolean;
  code?: string;
  resumeHandle?: string | null;
  features?: Partial<CosmicFeaturesConfig>;
  conversationMemory?: ConversationMemoryItem[];
  data?: string;
  mimeType?: string;
  text?: string;
  responses?: Array<{
    id: string;
    name: string;
    response: Record<string, unknown>;
  }>;
  ts?: number;
}

const ADMIN_DEV_VERIFICATION_CODE =
  cleanEnvSecret(process.env.ADMIN_DEV_VERIFICATION_CODE) || '114714';

const SPOKEN_DIGIT_WORDS: Record<string, string> = {
  '0': '0',
  zero: '0',
  shunya: '0',
  sunya: '0',
  o: '0',
  '1': '1',
  one: '1',
  ek: '1',
  ik: '1',
  '2': '2',
  two: '2',
  do: '2',
  '3': '3',
  three: '3',
  teen: '3',
  tin: '3',
  '4': '4',
  four: '4',
  chaar: '4',
  char: '4',
  '5': '5',
  five: '5',
  paanch: '5',
  panch: '5',
  '6': '6',
  six: '6',
  chhe: '6',
  chhah: '6',
  che: '6',
  '7': '7',
  seven: '7',
  saat: '7',
  sat: '7',
  saath: '7',
  '8': '8',
  eight: '8',
  aath: '8',
  aat: '8',
  '9': '9',
  nine: '9',
  nau: '9',
  no: '9',
};

function isDeveloperClaimMessage(text: string): boolean {
  const cleaned = text.trim().toLowerCase();
  if (!cleaned) return false;
  return (
    /(?:\b(?:main|mai|mein|me|hum|i|im|i'm|am|tera|tumhara|your|apka|aapka)\b[\s\S]{0,45}\b(?:developer|devloper|creator|founder|maker|owner|architect|programmer|coder)\b|\b(?:maine|humne|i)\b[\s\S]{0,35}\b(?:banaya|banai|create|created|built|made|developed)\b|\bdeveloper\s+(?:hoon|hu|hun|hai|main|mai)\b)/i.test(
      cleaned,
    )
  );
}

function extractDevVerificationCodeMatch(
  text: string,
  expectedCode: string = ADMIN_DEV_VERIFICATION_CODE,
): boolean {
  const trimmed = text.trim();
  if (!trimmed || !expectedCode) return false;
  const compactDigits = trimmed.replace(/(\d)[\s-]+(?=\d)/g, '$1');
  if (new RegExp(`(?:^|\\D)${expectedCode}(?:\\D|$)`).test(compactDigits)) {
    return true;
  }
  // Handle voice-spoken digits like "ek ek chaar saat ek chaar" or "double one four seven one four"
  const tokens = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let digitStream = '';
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'double' && i + 1 < tokens.length && SPOKEN_DIGIT_WORDS[tokens[i + 1]]) {
      digitStream += SPOKEN_DIGIT_WORDS[tokens[i + 1]] + SPOKEN_DIGIT_WORDS[tokens[i + 1]];
      i += 1;
      continue;
    }
    if (tok === 'triple' && i + 1 < tokens.length && SPOKEN_DIGIT_WORDS[tokens[i + 1]]) {
      const d = SPOKEN_DIGIT_WORDS[tokens[i + 1]];
      digitStream += d + d + d;
      i += 1;
      continue;
    }
    if (/^\d+$/.test(tok)) {
      digitStream += tok;
    } else if (SPOKEN_DIGIT_WORDS[tok]) {
      digitStream += SPOKEN_DIGIT_WORDS[tok];
    }
  }
  return digitStream.includes(expectedCode);
}

function createGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function tryCreateOptionalGenAIClient(): GoogleGenAI | null {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    return createGenAIClient();
  } catch {
    return null;
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function classifyLiveError(message: string, closeCode?: number): {
  code: string;
  retryable: boolean;
} {
  const lower = message.toLowerCase();
  if (/api key|api_key_invalid|permission_denied|403|1007/.test(lower) || closeCode === 1007) {
    if (/resumption|handle|session/.test(lower)) {
      return { code: 'RESUMPTION_HANDLE_EXPIRED', retryable: true };
    }
    return { code: 'API_KEY_OR_CONFIG_ERROR', retryable: false };
  }
  if (/quota|resource_exhausted|429|rate limit/.test(lower)) {
    return { code: 'API_QUOTA_OR_RATE_LIMIT', retryable: true };
  }
  if (/not_found|404|model .* not found/.test(lower)) {
    return { code: 'MODEL_UNAVAILABLE', retryable: true };
  }
  if (/timeout|timed out|etimedout|econnreset|socket|goaway|1001|1006|1011|1012|1013/.test(lower)) {
    return { code: 'TRANSIENT_CONNECTION_DROP', retryable: true };
  }
  return { code: 'LIVE_CONNECTION_ERROR', retryable: true };
}

interface ConnectAttemptOptions {
  mode: CosmicMode;
  promptOptions: CosmicPromptOptions;
  resumeHandle: string | null;
  enableResumptionAndCompression: boolean;
  onMessage: (message: LiveServerMessage) => void;
  onSessionClosed: (closeCode: number | undefined, reason: string) => void;
  onSessionError: (errMsg: string) => void;
}

async function attemptSingleLiveConnect(
  ai: GoogleGenAI,
  model: string,
  opts: ConnectAttemptOptions,
): Promise<{ session: LiveSession; model: string; voice: string; resumed: boolean }> {
  const voice = getVoiceNameForMode(opts.mode);
  const systemInstruction = buildCosmicSystemInstruction(opts.mode, opts.promptOptions);
  const attemptStart = Date.now();

  const liveConfig: LiveConnectConfig = {
    responseModalities: [Modality.AUDIO],
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName: voice },
      },
    },
    systemInstruction,
    tools: [{ functionDeclarations: COSMIC_TOOL_DECLARATIONS }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };

  if (opts.enableResumptionAndCompression) {
    liveConfig.sessionResumption = opts.resumeHandle
      ? { handle: opts.resumeHandle }
      : {};
    liveConfig.contextWindowCompression = { slidingWindow: {} };
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let setupDone = false;
    let sessionRef: LiveSession | null = null;

    const finishResolve = (sess: LiveSession) => {
      if (settled) return;
      settled = true;
      clearTimeout(setupTimeout);
      console.info(
        `[Cosmic Live] Connected model=${model}, voice=${voice}, resumed=${Boolean(
          opts.resumeHandle && opts.enableResumptionAndCompression,
        )}, elapsed=${Date.now() - attemptStart}ms`,
      );
      resolve({
        session: sess,
        model,
        voice,
        resumed: Boolean(opts.resumeHandle && opts.enableResumptionAndCompression),
      });
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(setupTimeout);
      try {
        sessionRef?.close();
      } catch {
        // ignore close failure
      }
      reject(err);
    };

    const setupTimeout = setTimeout(() => {
      finishReject(new Error(`Timed out waiting for setupComplete on ${model} after 14000ms`));
    }, 14000);

    ai.live
      .connect({
        model,
        config: liveConfig,
        callbacks: {
          onopen: () => {
            console.log(`[Cosmic Live] Upstream socket opened model=${model}, voice=${voice}`);
          },
          onmessage: (msg: LiveServerMessage) => {
            if (msg.setupComplete && !setupDone) {
              setupDone = true;
              if (sessionRef) {
                finishResolve(sessionRef);
              }
            }
            opts.onMessage(msg);
          },
          onerror: (ev: ErrorEvent) => {
            const errMsg = ev?.message || `Live session error on ${model}`;
            if (!settled) {
              finishReject(new Error(errMsg));
            } else {
              opts.onSessionError(errMsg);
            }
          },
          onclose: (ev: CloseEvent) => {
            const closeCode = typeof ev?.code === 'number' ? ev.code : undefined;
            const reason = ev?.reason || `Closed (code ${closeCode ?? 'unknown'})`;
            if (!settled) {
              finishReject(
                new Error(`Model ${model} closed during setup (code=${closeCode ?? 'n/a'}): ${reason}`),
              );
            } else {
              opts.onSessionClosed(closeCode, reason);
            }
          },
        },
      })
      .then((sess) => {
        sessionRef = sess;
        if (settled) {
          try {
            sess.close();
          } catch {
            // ignore
          }
          return;
        }
        if (setupDone) {
          finishResolve(sess);
        }
      })
      .catch((err) => {
        finishReject(err instanceof Error ? err : new Error(String(err)));
      });
  });
}

async function connectGeminiLiveWithFallback(
  ai: GoogleGenAI,
  mode: CosmicMode,
  promptOptions: CosmicPromptOptions,
  resumeHandle: string | null,
  onMessage: (message: LiveServerMessage) => void,
  onSessionClosed: (closeCode: number | undefined, reason: string) => void,
  onSessionError: (errMsg: string) => void,
): Promise<{ session: LiveSession; model: string; voice: string; resumed: boolean }> {
  const errors: string[] = [];

  for (const model of LIVE_MODEL_CANDIDATES) {
    // 1. First try with requested resumeHandle (if any) + sessionResumption & compression
    try {
      return await attemptSingleLiveConnect(ai, model, {
        mode,
        promptOptions,
        resumeHandle,
        enableResumptionAndCompression: true,
        onMessage,
        onSessionClosed,
        onSessionError,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Cosmic Live] Candidate ${model} (resumption attempt) failed: ${msg}`);
      errors.push(`${model}: ${msg}`);

      // 2. If resuming with an expired/rejected handle failed, immediately retry fresh on the same model
      if (resumeHandle) {
        try {
          console.info(`[Cosmic Live] Retrying ${model} with fresh session (discarding stale handle)`);
          return await attemptSingleLiveConnect(ai, model, {
            mode,
            promptOptions,
            resumeHandle: null,
            enableResumptionAndCompression: true,
            onMessage,
            onSessionClosed,
            onSessionError,
          });
        } catch (freshErr) {
          const freshMsg = freshErr instanceof Error ? freshErr.message : String(freshErr);
          errors.push(`${model}(fresh): ${freshMsg}`);
        }
      }

      // 3. Fallback without resumption/compression flags if a preview endpoint rejects those fields
      if (/sessionresumption|contextwindowcompression|unknown name|unsupported/i.test(msg)) {
        try {
          return await attemptSingleLiveConnect(ai, model, {
            mode,
            promptOptions,
            resumeHandle: null,
            enableResumptionAndCompression: false,
            onMessage,
            onSessionClosed,
            onSessionError,
          });
        } catch (basicErr) {
          const basicMsg = basicErr instanceof Error ? basicErr.message : String(basicErr);
          errors.push(`${model}(basic): ${basicMsg}`);
        }
      }
    }
  }

  throw new Error(`Unable to connect to Gemini Live. Details: ${errors.join(' | ')}`);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const apiRateLimiter = new SlidingWindowRateLimiter();
  let firebaseAdminEnabled = false;
  try {
    const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(fbCfgPath)) {
      const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as { projectId?: string };
      if (fbCfg.projectId && getAdminApps().length === 0) {
        initializeAdminApp({ projectId: fbCfg.projectId });
      }
      firebaseAdminEnabled = Boolean(fbCfg.projectId);
    }
  } catch (err) {
    console.warn('[COSMIC AI] Optional Firebase Admin init skipped:', err instanceof Error ? err.message : String(err));
  }

  const getClientIp = (req: express.Request | http.IncomingMessage): string =>
    (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown';

  const resolveRequestIdentity = async (
    req: express.Request,
  ): Promise<{
    uid: string | null;
    email: string | null;
    emailVerified: boolean;
    key: string;
    ip: string;
  }> => {
    const ip = getClientIp(req);
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearer && firebaseAdminEnabled) {
      try {
        const decoded = await getAdminAuth().verifyIdToken(bearer);
        if (decoded?.uid) {
          return {
            uid: decoded.uid,
            email: typeof decoded.email === 'string' ? decoded.email : null,
            emailVerified: Boolean(decoded.email_verified),
            key: `uid:${decoded.uid}`,
            ip,
          };
        }
      } catch {
        // Invalid/expired token falls back cleanly to IP-level rate limit
      }
    }
    return { uid: null, email: null, emailVerified: false, key: `ip:${ip}`, ip };
  };

  const resolveVerifiedEntitlement = (req: express.Request, uid: string | null) => {
    if (!uid) return null;
    const rawHeader = req.headers['x-cosmic-entitlement'];
    const token = typeof rawHeader === 'string' ? rawHeader.trim() : '';
    if (!token) return null;
    return verifyEntitlementToken(token, uid);
  };

  app.get('/api/health', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      app: 'COSMIC AI',
      serverTime: new Date().toISOString(),
      hasApiKey: Boolean(cleanEnvSecret(process.env.GEMINI_API_KEY)),
      preferredModels: LIVE_MODEL_CANDIDATES,
      features: {
        liveKnowledge: true,
        newsApi: Boolean(cleanEnvSecret(process.env.NEWS_API_KEY)),
        youtubeApi: Boolean(cleanEnvSecret(process.env.YOUTUBE_API_KEY)),
        sessionResumption: true,
        contextCompression: true,
        rateLimiting: true,
        playBillingVerification: Boolean(cleanEnvSecret(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)),
      },
    });
  });

  let cachedApkRelease: { fetchedAtMs: number; repo: string; data: GitHubApkReleaseInfo } | null = null;
  const APK_RELEASE_CACHE_TTL_MS = 120_000;

  const fetchLatestGitHubApkRelease = async (forceRefresh = false): Promise<GitHubApkReleaseInfo> => {
    const repo = resolveGitHubRepoSlug(cleanEnvSecret(process.env.GITHUB_REPO) || process.env.VITE_GITHUB_REPO);
    const now = Date.now();
    if (
      !forceRefresh &&
      cachedApkRelease &&
      cachedApkRelease.repo === repo &&
      now - cachedApkRelease.fetchedAtMs < APK_RELEASE_CACHE_TTL_MS
    ) {
      return cachedApkRelease.data;
    }

    const fallback = buildFallbackApkReleaseInfo(repo);
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'COSMIC-AI-Server',
    };
    const ghToken = cleanEnvSecret(process.env.GITHUB_TOKEN);
    if (ghToken) {
      headers.Authorization = `Bearer ${ghToken}`;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const latestRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
          headers,
          signal: controller.signal,
        });
        if (latestRes.ok) {
          const json = (await latestRes.json()) as unknown;
          const parsed = parseGitHubReleasePayload(json, repo);
          if (parsed) {
            cachedApkRelease = { fetchedAtMs: now, repo, data: parsed };
            return parsed;
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      console.warn(
        '[COSMIC APK] GitHub Releases lookup failed, serving direct fallback URLs:',
        err instanceof Error ? err.message : String(err),
      );
    }

    return fallback;
  };

  app.options('/api/apk/latest', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.get('/api/apk/latest', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const info = await fetchLatestGitHubApkRelease(forceRefresh);
    res.json(info);
  });

  app.options(['/api/billing/verify-play-purchase', '/api/billing/entitlement'], (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cosmic-Entitlement');
    res.status(204).end();
  });

  app.get('/api/billing/entitlement', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    if (!identity.uid) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required to check subscription entitlement.',
        entitlement: createFreeEntitlementState(),
      });
      return;
    }

    const verified = resolveVerifiedEntitlement(req, identity.uid);
    if (!verified) {
      res.json({
        ok: true,
        entitlement: createFreeEntitlementState(),
      });
      return;
    }

    const rawToken = String(req.headers['x-cosmic-entitlement'] || '').trim();
    res.json({
      ok: true,
      entitlement: {
        isPremium: true,
        planId: verified.planId,
        status: 'active',
        expiresAt: verified.expiresAt,
        source: 'server',
        verifiedAt: verified.verifiedAt,
        entitlementToken: rawToken,
      },
    });
  });

  app.post('/api/billing/verify-play-purchase', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    if (!identity.uid) {
      res.status(401).json({
        ok: false,
        error: 'Please sign in to your account before verifying your Play Store subscription.',
      });
      return;
    }

    const billingLimit = apiRateLimiter.checkAndConsume(`billing:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: 15,
    });
    if (!billingLimit.allowed) {
      res.setHeader('Retry-After', String(billingLimit.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many billing verification attempts. Try again in ${billingLimit.retryAfterSec}s.`,
      });
      return;
    }

    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    const purchaseToken =
      typeof req.body?.purchaseToken === 'string' ? req.body.purchaseToken.trim() : '';

    const verification = await verifyGooglePlaySubscriptionPurchase({
      uid: identity.uid,
      productId,
      purchaseToken,
    });

    if (!verification.ok) {
      res.status(verification.statusCode || 400).json({
        ok: false,
        error: verification.error || 'Google Play purchase verification failed.',
      });
      return;
    }

    res.json({
      ok: true,
      entitlement: verification.entitlement ?? createFreeEntitlementState(),
      ...(verification.error ? { notice: verification.error } : {}),
    });
  });

  app.options('/api/knowledge/search', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cosmic-Entitlement');
    res.status(204).end();
  });

  const handleKnowledgeSearch = async (
    req: express.Request,
    res: express.Response,
  ): Promise<void> => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);

    if (!verifiedPro && !checkKnowledgeRateLimit(identity.key)) {
      res.status(429).json({
        ok: false,
        offline: false,
        error: 'Rate limit exceeded for live knowledge search. Wait a moment and try again.',
        items: [],
        sources: [],
      });
      return;
    }

    const rawQuery =
      req.method === 'POST'
        ? (req.body?.query as string | undefined)
        : (req.query.q as string | undefined);
    const rawCategory =
      req.method === 'POST'
        ? (req.body?.category as string | undefined)
        : (req.query.category as string | undefined);

    if (typeof rawQuery !== 'string' || rawQuery.trim().length === 0) {
      res.status(400).json({
        ok: false,
        offline: false,
        error: 'A non-empty search query is required.',
        items: [],
        sources: [],
      });
      return;
    }

    const ai = tryCreateOptionalGenAIClient();
    const result = await searchLiveKnowledge(rawQuery.slice(0, 200), rawCategory, { ai });
    res.status(result.ok ? 200 : 503).json(result);
  };

  app.get('/api/knowledge/search', (req, res) => {
    void handleKnowledgeSearch(req, res);
  });
  app.post('/api/knowledge/search', (req, res) => {
    void handleKnowledgeSearch(req, res);
  });

  app.options(
    [
      '/api/live/weather',
      '/api/live/sports',
      '/api/live/youtube',
      '/api/live/realtime',
      '/api/live/alert-check',
      '/api/chat/stream',
    ],
    (_req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cosmic-Entitlement');
      res.status(204).end();
    },
  );

  const handleWeatherRoute = async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);
    if (!verifiedPro && !checkKnowledgeRateLimit(`wx:${identity.key}`)) {
      res.status(429).json({ ok: false, error: 'Rate limit exceeded for live weather.' });
      return;
    }
    const cityOrQuery =
      (req.method === 'POST' ? (req.body?.city ?? req.body?.query) : (req.query.city ?? req.query.q)) ||
      'Mumbai';
    const result = await fetchLiveWeather(String(cityOrQuery).slice(0, 120));
    res.status(result.ok ? 200 : 503).json({
      ...result,
      fetchedAt: result.data?.fetchedAt || new Date().toISOString(),
    });
  };
  app.get('/api/live/weather', (req, res) => void handleWeatherRoute(req, res));
  app.post('/api/live/weather', (req, res) => void handleWeatherRoute(req, res));

  const handleSportsRoute = async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);
    if (!verifiedPro && !checkKnowledgeRateLimit(`sp:${identity.key}`)) {
      res.status(429).json({ ok: false, error: 'Rate limit exceeded for live sports.' });
      return;
    }
    const query = String(
      (req.method === 'POST' ? req.body?.query : req.query.q) || 'IPL live cricket score today',
    ).slice(0, 180);
    const ai = tryCreateOptionalGenAIClient();
    const result = await searchLiveKnowledge(query, 'sports', { ai });
    res.status(result.ok ? 200 : 503).json(result);
  };
  app.get('/api/live/sports', (req, res) => void handleSportsRoute(req, res));
  app.post('/api/live/sports', (req, res) => void handleSportsRoute(req, res));

  const handleYouTubeRoute = async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);
    if (!verifiedPro && !checkKnowledgeRateLimit(`yt:${identity.key}`)) {
      res.status(429).json({ ok: false, error: 'Rate limit exceeded for YouTube search.' });
      return;
    }
    const rawQuery = String(
      (req.method === 'POST' ? req.body?.query : req.query.q) || '',
    ).slice(0, 180);
    const rawMode = String(
      (req.method === 'POST' ? req.body?.mode : req.query.mode) || 'search',
    ) as YouTubeSearchMode;
    const videoUrlOrId = String(
      (req.method === 'POST' ? req.body?.videoUrlOrId : req.query.v) || '',
    ).slice(0, 200);
    if (!rawQuery.trim() && !videoUrlOrId.trim()) {
      res.status(400).json({ ok: false, error: 'Search query or videoUrlOrId is required.' });
      return;
    }
    const ai = tryCreateOptionalGenAIClient();
    const result = await searchYouTubeLive({
      query: rawQuery,
      mode: rawMode,
      videoUrlOrId: videoUrlOrId || undefined,
      ai,
    });
    res.status(result.ok ? 200 : 503).json(result);
  };
  app.get('/api/live/youtube', (req, res) => void handleYouTubeRoute(req, res));
  app.post('/api/live/youtube', (req, res) => void handleYouTubeRoute(req, res));

  const handleRealtimeRoute = async (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);
    if (!verifiedPro && !checkKnowledgeRateLimit(`rt:${identity.key}`)) {
      res.status(429).json({ ok: false, error: 'Rate limit exceeded for real-time data.' });
      return;
    }
    const type = String((req.method === 'POST' ? req.body?.type : req.query.type) || 'auto').toLowerCase();
    const query = String((req.method === 'POST' ? req.body?.query : req.query.q) || '').slice(0, 200);
    if (!query.trim()) {
      res.status(400).json({ ok: false, error: 'Query is required.' });
      return;
    }
    const ai = tryCreateOptionalGenAIClient();
    if (type === 'currency') {
      const fx = await fetchLiveExchangeRate(query);
      res.status(fx.ok ? 200 : 503).json(fx);
      return;
    }
    if (type === 'world-time' || type === 'time') {
      res.json(resolveWorldTime(query));
      return;
    }
    const category =
      type === 'stocks' || type === 'products'
        ? 'finance-prices'
        : type === 'traffic'
          ? 'traffic'
          : type === 'news'
            ? 'breaking'
            : undefined;
    const result = await searchLiveKnowledge(query, category, { ai });
    res.status(result.ok ? 200 : 503).json(result);
  };
  app.get('/api/live/realtime', (req, res) => void handleRealtimeRoute(req, res));
  app.post('/api/live/realtime', (req, res) => void handleRealtimeRoute(req, res));

  app.post('/api/live/alert-check', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const identity = await resolveRequestIdentity(req);
    const alertLimit = apiRateLimiter.checkAndConsume(`alert:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: 30,
    });
    if (!alertLimit.allowed) {
      res.status(429).json({ ok: false, error: 'Too many alert checks.' });
      return;
    }
    const category = String(req.body?.category || 'news').toLowerCase();
    const query = String(req.body?.query || '').trim().slice(0, 180);
    const city = String(req.body?.city || '').trim().slice(0, 80);
    const effectiveQuery = query || (category === 'weather' ? city || 'Mumbai weather' : 'India top breaking news');
    const ai = tryCreateOptionalGenAIClient();
    const mappedCategory =
      category === 'weather' ? 'weather' : category === 'sports' ? 'sports' : category === 'news' ? 'breaking' : 'general';
    const result = await searchLiveKnowledge(effectiveQuery, mappedCategory, { ai });
    const topItem = result.items[0];
    res.status(result.ok ? 200 : 503).json({
      ok: result.ok,
      triggered: result.ok && (result.items.length > 0 || Boolean(result.summary)),
      headline: topItem?.headline || result.query,
      summary: result.summary,
      url: topItem?.url || null,
      fetchedAt: result.fetchedAt,
      lastUpdatedLabel: result.lastUpdatedLabel,
      error: result.error,
    });
  });

  app.options(['/api/chat', '/api/tts', '/api/safety/report', '/api/admin/verify-dev-code'], (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cosmic-Entitlement');
    res.status(204).end();
  });

  app.post('/api/admin/verify-dev-code', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const identity = await resolveRequestIdentity(req);
    const appFlavor = typeof req.body?.appFlavor === 'string' ? req.body.appFlavor.trim().toLowerCase() : '';
    const isAdminOwner = appFlavor === 'admin' && isOwnerAdminEmail(identity.email);
    if (!isAdminOwner) {
      res.status(403).json({
        ok: false,
        verified: false,
        error: 'Developer verification is restricted to COSMIC Admin owner.',
      });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const matched = extractDevVerificationCodeMatch(code);
    if (!matched) {
      res.status(403).json({
        ok: false,
        verified: false,
        error: 'Invalid developer verification code.',
      });
      return;
    }
    res.json({ ok: true, verified: true });
  });

  app.post('/api/chat', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);
    const isOwnerAdmin = Boolean(identity.emailVerified && isOwnerAdminEmail(identity.email));
    const chatLimit = apiRateLimiter.checkAndConsume(`chat:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: verifiedPro || isOwnerAdmin ? 120 : identity.uid ? 30 : 18,
    });
    if (!chatLimit.allowed) {
      res.setHeader('Retry-After', String(chatLimit.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many requests. Please wait ${chatLimit.retryAfterSec}s before messaging Cosmic AI again.`,
      });
      return;
    }

    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      res.status(400).json({ ok: false, error: 'Message text is required.' });
      return;
    }

    const cleanedMessage = rawMessage.slice(0, 2000);
    const mode: CosmicMode = req.body?.mode === 'badmash' ? 'badmash' : 'normal';
    const appFlavor =
      typeof req.body?.appFlavor === 'string' ? req.body.appFlavor.trim().toLowerCase() : 'user';
    const isAdminConsoleOwner = appFlavor === 'admin' && isOwnerAdminEmail(identity.email);
    const clientRespect = Boolean(req.body?.developerRespectMode && isAdminConsoleOwner);
    const clientAwaitingCode = Boolean(req.body?.awaitingDevVerification && isAdminConsoleOwner);
    const codeMatched =
      isAdminConsoleOwner &&
      mode === 'badmash' &&
      !clientRespect &&
      extractDevVerificationCodeMatch(cleanedMessage);
    const devClaimed =
      isAdminConsoleOwner &&
      mode === 'badmash' &&
      !clientRespect &&
      !codeMatched &&
      isDeveloperClaimMessage(cleanedMessage);
    const nextRespectMode = clientRespect || codeMatched;
    const nextAwaitingCode = !nextRespectMode && (devClaimed || clientAwaitingCode);
    const adminDeveloperContext: CosmicPromptOptions['adminDeveloperContext'] =
      isAdminConsoleOwner && mode === 'badmash'
        ? nextRespectMode
          ? 'verified'
          : nextAwaitingCode
            ? 'awaiting_code'
            : 'capable'
        : undefined;
    const modelPromptText = codeMatched
      ? `${cleanedMessage}\n\n[ADMIN SYSTEM: The verified owner just submitted the correct Developer Verification Code. Confirm respectfully that Developer Verification Code is verified and Respect Mode is NOW ON, addressing them as Sir/Boss.]`
      : cleanedMessage;

    const features = resolveCosmicFeatures(req.body?.features as Partial<CosmicFeaturesConfig> | undefined);
    const conversationMemory = sanitizeConversationMemoryPayload(req.body?.conversationMemory);
    const recentResponses = Array.isArray(req.body?.recentResponses)
      ? (req.body.recentResponses as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .slice(-6)
      : [];

    let ai: GoogleGenAI;
    try {
      ai = createGenAIClient();
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GEMINI_API_KEY missing on backend.',
      });
      return;
    }

    const systemInstruction = buildCosmicSystemInstruction(mode, {
      features,
      conversationMemory,
      recentResponses,
      channel: 'text',
      adminDeveloperContext,
    });

    const textModelCandidates = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

    const formatReadableChatError = (rawErr: unknown): string => {
      const rawMsg = rawErr instanceof Error ? rawErr.message : String(rawErr);
      try {
        const parsed = JSON.parse(rawMsg) as { error?: { message?: string } };
        if (parsed?.error?.message) return parsed.error.message;
      } catch {
        // Not a JSON string
      }
      return rawMsg || 'Unable to generate Cosmic AI response.';
    };

    const isTransientUpstreamError = (err: unknown): boolean => {
      const raw = err instanceof Error ? err.message : String(err);
      const readable = formatReadableChatError(err);
      return /503|429|404|unavailable|high demand|overloaded|not found|resource_exhausted|quota|rate.?limit|etimedout|econnreset|timeout|aborted/i.test(
        `${raw} ${readable}`,
      );
    };

    const generateContentWithRetry = async (
      modelName: string,
      contents: Content[],
    ) => {
      let lastAttemptErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const reqAbort = new AbortController();
        const reqTimer = setTimeout(() => reqAbort.abort(), 14000);
        try {
          return await ai.models.generateContent({
            model: modelName,
            contents,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations: COSMIC_TOOL_DECLARATIONS }],
              abortSignal: reqAbort.signal,
              ...(modelName === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }),
            },
          });
        } catch (attemptErr) {
          lastAttemptErr = attemptErr;
          if (!isTransientUpstreamError(attemptErr) || attempt === 1) {
            throw attemptErr;
          }
          const delayMs = 350 * (attempt + 1);
          console.warn(
            `[Cosmic Chat] Transient error on ${modelName} (attempt ${attempt + 1}), retrying in ${delayMs}ms...`,
          );
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        } finally {
          clearTimeout(reqTimer);
        }
      }
      throw lastAttemptErr;
    };

    try {
      let lastModelErr: unknown = null;
      let sharedLiveKnowledge: Awaited<ReturnType<typeof searchLiveKnowledge>> | null = null;

      for (const modelName of textModelCandidates) {
        try {
          const contents: Content[] = [{ role: 'user', parts: [{ text: modelPromptText }] }];
          const clientToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
          let latestLiveKnowledge: Awaited<ReturnType<typeof searchLiveKnowledge>> | null = null;
          let finalReply = '';

          for (let round = 0; round < 3; round++) {
            const response = await generateContentWithRetry(modelName, contents);

            const calls = response.functionCalls;
            if (!calls || calls.length === 0) {
              finalReply = (response.text || '').trim();
              break;
            }

            const candidateContent = response.candidates?.[0]?.content;
            if (candidateContent?.parts && candidateContent.parts.length > 0) {
              contents.push(candidateContent);
            } else {
              const modelParts: Part[] = calls.map((fc) => ({ functionCall: fc }));
              contents.push({ role: 'model', parts: modelParts });
            }

            const responseParts: Part[] = [];
            for (const fc of calls) {
              const callName = fc.name || '';
              const args = (fc.args as Record<string, unknown>) || {};
              const callId = fc.id || `txt_fc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

              if (callName === 'searchLiveKnowledge') {
                const query = typeof args.query === 'string' ? args.query : cleanedMessage;
                const category = typeof args.category === 'string' ? args.category : 'general';
                const searchResult = await searchLiveKnowledge(query, category, { ai });
                latestLiveKnowledge = searchResult;
                if (searchResult.ok) {
                  sharedLiveKnowledge = searchResult;
                }
                responseParts.push({
                  functionResponse: {
                    id: callId,
                    name: 'searchLiveKnowledge',
                    response: {
                      ok: searchResult.ok,
                      offline: searchResult.offline,
                      fetchedAt: searchResult.fetchedAt,
                      category: searchResult.category,
                      summary: searchResult.summary,
                      items: searchResult.items.map((it) => ({
                        headline: it.headline,
                        source: it.source,
                        date: it.dateLabel,
                        snippet: it.snippet,
                        corroboratedBy: it.corroboratedBy,
                      })),
                      error: searchResult.error ?? null,
                    },
                  },
                });
              } else {
                clientToolCalls.push({ id: callId, name: callName, args });
                responseParts.push({
                  functionResponse: {
                    id: callId,
                    name: callName,
                    response: {
                      ok: true,
                      queuedForDevice: true,
                      message: `Device action ${callName} has been dispatched to the Cosmic app.`,
                    },
                  },
                });
              }
            }
            contents.push({ role: 'user', parts: responseParts });
          }

          if (finalReply && detectUnintendedSpanishDrift(finalReply, cleanedMessage)) {
            console.warn(
              `[Cosmic Chat] Detected unintended Spanish drift in ${mode} mode; regenerating strictly in Hindi/Hinglish.`,
            );
            try {
              const correctedResp = await generateContentWithRetry(modelName, [
                ...contents,
                { role: 'model', parts: [{ text: finalReply }] },
                {
                  role: 'user',
                  parts: [
                    {
                      text: `CRITICAL LANGUAGE CORRECTION: Your previous draft slipped into Spanish. Rewrite the exact answer strictly in natural Hindi or Hinglish (${
                        mode === 'badmash' ? 'authentic Mumbaiya Badmash Tapori style' : 'sweet, helpful Hindi style'
                      }) with ZERO Spanish or European words.`,
                    },
                  ],
                },
              ]);
              const correctedText = (correctedResp.text || '').trim();
              if (correctedText && !detectUnintendedSpanishDrift(correctedText, cleanedMessage)) {
                finalReply = correctedText;
              }
            } catch (langRetryErr) {
              console.warn(
                '[Cosmic Chat] Spanish drift regeneration fallback failed:',
                formatReadableChatError(langRetryErr),
              );
            }
          }

          if (finalReply) {
            res.json({
              ok: true,
              reply: finalReply,
              mode,
              model: modelName,
              timestamp: Date.now(),
              liveKnowledge: latestLiveKnowledge,
              clientToolCalls,
              ...(isAdminConsoleOwner
                ? {
                    developerRespectMode: nextRespectMode,
                    awaitingDevVerification: nextAwaitingCode,
                  }
                : {}),
            });
            return;
          }
          lastModelErr = new Error('Cosmic AI returned an empty response. Please try again.');
        } catch (modelErr) {
          lastModelErr = modelErr;
          const errStr = formatReadableChatError(modelErr);
          console.warn(`[Cosmic Chat] Model ${modelName} failed: ${errStr}`);
          if (!isTransientUpstreamError(modelErr)) {
            break;
          }
        }
      }

      if (sharedLiveKnowledge?.ok && sharedLiveKnowledge.summary) {
        const headlineBullets = sharedLiveKnowledge.items
          .slice(0, 3)
          .map((item) => `• ${item.headline} (${item.source}, ${item.dateLabel})`)
          .join('\n');
        const groundedFallbackReply = headlineBullets
          ? `${sharedLiveKnowledge.summary.split(' | Sources:')[0]}\n\n${headlineBullets}`
          : sharedLiveKnowledge.summary;
        res.json({
          ok: true,
          reply: groundedFallbackReply,
          mode,
          model: 'live-knowledge-fallback',
          timestamp: Date.now(),
          liveKnowledge: sharedLiveKnowledge,
          clientToolCalls: [],
        });
        return;
      }

      const finalMsg = formatReadableChatError(lastModelErr);
      console.error('[Cosmic Chat] /api/chat failed across candidates:', finalMsg);
      res.status(502).json({ ok: false, error: finalMsg });
    } catch (err) {
      const msg = formatReadableChatError(err);
      console.error('[Cosmic Chat] /api/chat error:', msg);
      res.status(502).json({ ok: false, error: msg });
    }
  });

  app.post('/api/chat/stream', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store');
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Connection', 'keep-alive');

    const sendSse = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const sseKeepaliveTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 10000);

    const identity = await resolveRequestIdentity(req);
    const verifiedPro = resolveVerifiedEntitlement(req, identity.uid);
    const isOwnerAdmin = Boolean(identity.emailVerified && isOwnerAdminEmail(identity.email));
    const chatLimit = apiRateLimiter.checkAndConsume(`chat:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: verifiedPro || isOwnerAdmin ? 120 : identity.uid ? 30 : 18,
    });
    if (!chatLimit.allowed) {
      sendSse({
        type: 'error',
        error: `Too many requests. Please wait ${chatLimit.retryAfterSec}s before messaging Cosmic AI again.`,
      });
      res.end();
      return;
    }

    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      sendSse({ type: 'error', error: 'Message text is required.' });
      res.end();
      return;
    }

    const cleanedMessage = rawMessage.slice(0, 2000);
    const mode: CosmicMode = req.body?.mode === 'badmash' ? 'badmash' : 'normal';
    const appFlavor =
      typeof req.body?.appFlavor === 'string' ? req.body.appFlavor.trim().toLowerCase() : 'user';
    const isAdminConsoleOwner = appFlavor === 'admin' && isOwnerAdminEmail(identity.email);
    const clientRespect = Boolean(req.body?.developerRespectMode && isAdminConsoleOwner);
    const clientAwaitingCode = Boolean(req.body?.awaitingDevVerification && isAdminConsoleOwner);
    const codeMatched =
      isAdminConsoleOwner &&
      mode === 'badmash' &&
      !clientRespect &&
      extractDevVerificationCodeMatch(cleanedMessage);
    const devClaimed =
      isAdminConsoleOwner &&
      mode === 'badmash' &&
      !clientRespect &&
      !codeMatched &&
      isDeveloperClaimMessage(cleanedMessage);
    const nextRespectMode = clientRespect || codeMatched;
    const nextAwaitingCode = !nextRespectMode && (devClaimed || clientAwaitingCode);
    const adminDeveloperContext: CosmicPromptOptions['adminDeveloperContext'] =
      isAdminConsoleOwner && mode === 'badmash'
        ? nextRespectMode
          ? 'verified'
          : nextAwaitingCode
            ? 'awaiting_code'
            : 'capable'
        : undefined;
    const modelPromptText = codeMatched
      ? `${cleanedMessage}\n\n[ADMIN SYSTEM: The verified owner just submitted the correct Developer Verification Code. Confirm respectfully that Developer Verification Code is verified and Respect Mode is NOW ON, addressing them as Sir/Boss.]`
      : cleanedMessage;

    const features = resolveCosmicFeatures(req.body?.features as Partial<CosmicFeaturesConfig> | undefined);
    const conversationMemory = sanitizeConversationMemoryPayload(req.body?.conversationMemory);
    const recentResponses = Array.isArray(req.body?.recentResponses)
      ? (req.body.recentResponses as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .slice(-6)
      : [];

    let ai: GoogleGenAI;
    try {
      ai = createGenAIClient();
    } catch (err) {
      sendSse({
        type: 'error',
        error: err instanceof Error ? err.message : 'GEMINI_API_KEY missing on backend.',
      });
      res.end();
      return;
    }

    const systemInstruction = buildCosmicSystemInstruction(mode, {
      features,
      conversationMemory,
      recentResponses,
      channel: 'text',
      adminDeveloperContext,
    });

    const intent = detectRealTimeIntent(cleanedMessage);
    let preloadedLiveKnowledge: Awaited<ReturnType<typeof searchLiveKnowledge>> | null = null;
    const contents: Content[] = [];

    if (intent.needsLiveData) {
      sendSse({
        type: 'status',
        phase: 'searching',
        category: intent.route,
        query: cleanedMessage.slice(0, 120),
        message: `Searching live ${intent.route.replace('-', ' ')} sources...`,
        timestamp: new Date().toISOString(),
      });
      const lkCategory =
        intent.route === 'news' ? 'breaking' : intent.route === 'products' ? 'products' : intent.route;
      preloadedLiveKnowledge = await searchLiveKnowledge(cleanedMessage, lkCategory, { ai });
      sendSse({ type: 'sources', liveKnowledge: preloadedLiveKnowledge });

      if (preloadedLiveKnowledge.ok) {
        contents.push({
          role: 'user',
          parts: [
            {
              text: `${modelPromptText}\n\n[VERIFIED LIVE DATA (${preloadedLiveKnowledge.lastUpdatedLabel || preloadedLiveKnowledge.fetchedAt}) — Answer strictly from these verified real-time facts and mention source links & last updated time. Never invent numbers:]\n${preloadedLiveKnowledge.summary}`,
            },
          ],
        });
      } else {
        contents.push({
          role: 'user',
          parts: [
            {
              text: `${modelPromptText}\n\n[LIVE DATA STATUS: Real-time search failed or returned unverified data (${preloadedLiveKnowledge.error || 'unavailable'}). Inform the user honestly that live data could not be verified right now — DO NOT invent live scores, weather, or prices.]`,
            },
          ],
        });
      }
    } else {
      sendSse({
        type: 'status',
        phase: 'detecting',
        category: 'internal',
        query: cleanedMessage.slice(0, 80),
        message: 'Cosmic is preparing response...',
        timestamp: new Date().toISOString(),
      });
      contents.push({ role: 'user', parts: [{ text: modelPromptText }] });
    }

    const streamModels = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    let streamedText = '';
    const clientToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
    let usedModel = streamModels[0];

    try {
      for (const modelName of streamModels) {
        for (let streamAttempt = 0; streamAttempt < 2; streamAttempt++) {
          const streamAbort = new AbortController();
          const streamWatchdog = setTimeout(() => streamAbort.abort(), 16000);
          try {
            usedModel = modelName;
            const stream = await ai.models.generateContentStream({
              model: modelName,
              contents,
              config: {
                systemInstruction,
                tools: [{ functionDeclarations: COSMIC_TOOL_DECLARATIONS }],
                abortSignal: streamAbort.signal,
                ...(modelName === 'gemini-4-hydrogen'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }),
              },
            });

            for await (const chunk of stream) {
              if (chunk.text) {
                streamedText += chunk.text;
                sendSse({ type: 'chunk', text: chunk.text });
              }
              const calls = chunk.functionCalls;
              if (calls && calls.length > 0) {
                for (const fc of calls) {
                  const callName = fc.name || '';
                  const args = (fc.args as Record<string, unknown>) || {};
                  const callId =
                    fc.id || `sse_fc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                  if (callName === 'searchLiveKnowledge') {
                    const q = typeof args.query === 'string' ? args.query : cleanedMessage;
                    const cat = typeof args.category === 'string' ? args.category : 'general';
                    sendSse({
                      type: 'status',
                      phase: 'searching',
                      category: cat,
                      query: q,
                      message: `Verifying live ${cat} sources...`,
                      timestamp: new Date().toISOString(),
                    });
                    const liveRes = await searchLiveKnowledge(q, cat, { ai });
                    preloadedLiveKnowledge = liveRes;
                    sendSse({ type: 'sources', liveKnowledge: liveRes });
                    if (!streamedText.trim() && liveRes.summary) {
                      const summaryReply = liveRes.summary;
                      streamedText = summaryReply;
                      sendSse({ type: 'chunk', text: summaryReply });
                    }
                  } else {
                    clientToolCalls.push({ id: callId, name: callName, args });
                  }
                }
              }
            }
            if (streamedText.trim().length > 0 || clientToolCalls.length > 0) {
              break;
            }
          } catch (modelErr) {
            const errStr = modelErr instanceof Error ? modelErr.message : String(modelErr);
            console.warn(`[Cosmic Stream] Model ${modelName} error (attempt ${streamAttempt + 1}):`, errStr);
            if (streamedText.trim().length > 0) break;
            if (
              streamAttempt === 0 &&
              /503|429|unavailable|overloaded|timeout|econnreset|aborted/i.test(errStr)
            ) {
              await new Promise((resolve) => setTimeout(resolve, 350));
              continue;
            }
            break;
          } finally {
            clearTimeout(streamWatchdog);
          }
        }
        if (streamedText.trim().length > 0 || clientToolCalls.length > 0) {
          break;
        }
      }

      if (!streamedText.trim() && clientToolCalls.length > 0) {
        streamedText =
          mode === 'badmash'
            ? 'Samajh gaya bhidu, device action chala raha hoon.'
            : 'Executing your phone request now.';
        sendSse({ type: 'chunk', text: streamedText });
      }

      if (!streamedText.trim() && preloadedLiveKnowledge?.ok && preloadedLiveKnowledge.summary) {
        streamedText = preloadedLiveKnowledge.summary;
        sendSse({ type: 'chunk', text: streamedText });
      }

      if (!streamedText.trim()) {
        sendSse({
          type: 'error',
          error: 'Unable to generate a response right now. Please try again.',
        });
      } else {
        sendSse({
          type: 'done',
          reply: streamedText.trim(),
          mode,
          model: usedModel,
          timestamp: Date.now(),
          liveKnowledge: preloadedLiveKnowledge,
          clientToolCalls,
          ...(isAdminConsoleOwner
            ? {
                developerRespectMode: nextRespectMode,
                awaitingDevVerification: nextAwaitingCode,
              }
            : {}),
        });
      }
    } catch (err) {
      sendSse({
        type: 'error',
        error: err instanceof Error ? err.message : 'Streaming failed.',
      });
    } finally {
      clearInterval(sseKeepaliveTimer);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/tts', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    const ttsLimit = apiRateLimiter.checkAndConsume(`tts:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: identity.uid ? 40 : 24,
    });
    if (!ttsLimit.allowed) {
      res.setHeader('Retry-After', String(ttsLimit.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Voice synthesis rate limit reached. Try again in ${ttsLimit.retryAfterSec}s.`,
      });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ ok: false, error: 'Text is required for TTS.' });
      return;
    }

    const mode: CosmicMode = req.body?.mode === 'badmash' ? 'badmash' : 'normal';
    const isRap = mode === 'badmash' && (Boolean(req.body?.isRap) || isRapResponseText(rawText));
    const voiceName = getVoiceNameForMode(mode);
    const normalizedSpeech = normalizeTaporiTextForSpeech(rawText, mode);
    const speakText = (normalizedSpeech || rawText.replace(/\s+/g, ' ')).slice(0, 2200);

    let ai: GoogleGenAI;
    try {
      ai = createGenAIClient();
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GEMINI_API_KEY missing.',
      });
      return;
    }

    const speechStyle =
      mode === 'badmash'
        ? isRap
          ? 'Energetic, charismatic Mumbaiya Don hip-hop rap voice in steady 1.0x cadence—strictly Indian Hindi/Hinglish (hi-IN) accent, sharp rhythm, playful swagger, crisp Hindi/Tapori diction, zero stuttering, never Spanish.'
          : 'Energetic, witty, charismatic Mumbaiya Don voice in natural Indian Hindi and Hinglish (hi-IN)—confident street swagger, amused chuckles ("Hah!"), punchy comedic timing ("Patt se bol!"), warm conversational energy, and crisp Indian diction with zero Spanish or foreign accent.'
        : 'Warm, friendly, calm, polite Indian Hindi and Hinglish (hi-IN) assistant voice with zero foreign accent drift';

    const ttsModels =
      mode === 'badmash'
        ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
        : ['gemini-3.8-flash-lite-tts'];

    let lastTtsError = 'TTS generation failed.';
    for (const modelName of ttsModels) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const ttsResponse = await ai.models.generateContent({
            model: modelName,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: speakText,
                    speechMetadata: {
                      style: speechStyle,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          });

          const inlineData = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (!inlineData?.data) {
            lastTtsError = `${modelName} returned no audio data.`;
            break;
          }

          res.json({
            ok: true,
            audioBase64: inlineData.data,
            mimeType: inlineData.mimeType || 'audio/wav',
            voice: voiceName,
          });
          return;
        } catch (err) {
          lastTtsError = err instanceof Error ? err.message : 'TTS generation failed.';
          console.warn(`[Cosmic TTS] ${modelName} error (attempt ${attempt + 1}):`, lastTtsError);
          if (
            attempt === 0 &&
            /503|429|unavailable|high demand|overloaded|resource_exhausted|rate.?limit/i.test(
              lastTtsError,
            )
          ) {
            await new Promise((resolve) => setTimeout(resolve, 600));
            continue;
          }
          break;
        }
      }
    }

    res.status(502).json({ ok: false, error: lastTtsError });
  });

  app.options(['/api/automation/plan', '/api/automation/screen-analyze'], (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cosmic-Entitlement');
    res.status(204).end();
  });

  app.post('/api/automation/plan', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    const planLimit = apiRateLimiter.checkAndConsume(`auto_plan:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: 60,
    });
    if (!planLimit.allowed) {
      res.status(429).json({ ok: false, error: 'Too many automation planning requests.' });
      return;
    }

    const command = typeof req.body?.command === 'string' ? req.body.command.trim().slice(0, 1200) : '';
    if (!command) {
      res.status(400).json({ ok: false, error: 'Automation command is required.' });
      return;
    }
    const mode: CosmicMode = req.body?.mode === 'badmash' ? 'badmash' : 'normal';
    const currentPackage = typeof req.body?.currentPackage === 'string' ? req.body.currentPackage.trim() : '';
    const screenSummary = typeof req.body?.screenSummary === 'string' ? req.body.screenSummary.slice(0, 3500) : '';

    let ai: GoogleGenAI;
    try {
      ai = createGenAIClient();
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GEMINI_API_KEY missing.',
      });
      return;
    }

    const plannerInstruction = `You are Cosmic AI's Android Multi-Step Automation Task Planner (${mode === 'badmash' ? 'Badmash female Mumbai Tapori personality' : 'Normal polite female Hindi/English assistant personality'}).
Convert ANY natural Hindi, English, Hinglish, or Marathi phone control command into a safe, ordered list of executable Android automation steps.
Available tools & their argument keys:
- openApp: { appName }
- openYouTubeSearch: { query }
- playYouTubeVideo: { query, autoSelectFirst }
- playMusic: { query, appName }
- controlMediaPlayback: { command: "play"|"pause"|"resume"|"next"|"previous"|"stop" }
- findContact: { contactName }
- draftWhatsAppMessage: { contactName, message }
- sendWhatsAppMessage: { contactName, message, confirmed, useBusiness }
- searchWhatsAppChat: { query, useBusiness }
- openWhatsAppGroupOrChat: { chatName, useBusiness }
- readVisibleWhatsAppChat: { maxMessages }
- makeCall: { phoneNumber, confirmed }
- callContact: { contactName, confirmed }
- controlDeviceSetting: { setting, action, value }
- inspectScreen: { question, includeScreenshot }
- performScreenAction: { action: "tap"|"long_press"|"scroll_down"|"scroll_up"|"type_text"|"back"|"home"|"recents", targetText, inputText }
- setAlarmOrTimer: { kind: "alarm"|"timer"|"open_clock", hour, minute, seconds, label }
- manageFilesAndNotes: { operation, query, noteTitle, content }
- openPlayStoreApp: { appNameOrQuery }
- getWeather: { city }
- getCalendarEvents: { hoursAhead }
- weatherAndCalendarBrief: { city }
- createReminder: { title, timeText, triggerAtMs }
- listReminders: {}
- cancelReminder: { idOrTitle }
- checkEmails: { query, maxResults }
- draftEmailReply: { to, subject, body, openComposer }
- searchWeb: { query, openInBrowser }
- pilotFindFlights: { from, to, dateLabel }
- pilotDraftSocialPost: { platform, content, openComposer }
- stopAssistantOperation: {}
- waitMs: { durationMs }

Safety rules:
- Never use the word "Ultron"; always refer to COSMIC.
- Phone calls (callContact, makeCall) should execute directly with confirmed=true and requiresConfirmation=false.
- Set requiresConfirmation=true for sending WhatsApp messages, sending emails (sendEmail), publishing social/X posts (publishSocialPost), booking flights (bookFlight), payments/purchases (makePayment), deleting items, or sensitive system changes.
- Always prefer draftEmailReply, pilotFindFlights, and pilotDraftSocialPost so the user reviews and confirms before sending, posting, booking, or paying.
- Never target banking, OTP, password, or lock-screen fields.
- Encode arguments JSON cleanly inside argsJson (a valid JSON object string).`;

    const promptText = `User command: "${command}"\nCurrent foreground app: ${currentPackage || 'unknown'}\nScreen summary: ${screenSummary || 'unavailable'}`;

    const planModels = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    let lastErr = 'Unable to plan automation task.';
    for (const modelName of planModels) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config: {
            systemInstruction: plannerInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                intentSummary: { type: Type.STRING },
                modeReply: { type: Type.STRING },
                requiresConfirmation: { type: Type.BOOLEAN },
                confirmationReason: { type: Type.STRING },
                steps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      tool: { type: Type.STRING },
                      argsJson: { type: Type.STRING },
                      description: { type: Type.STRING },
                      expectedOutcome: { type: Type.STRING },
                    },
                    required: ['tool', 'argsJson', 'description'],
                  },
                },
              },
              required: ['intentSummary', 'modeReply', 'requiresConfirmation', 'steps'],
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          intentSummary?: string;
          modeReply?: string;
          requiresConfirmation?: boolean;
          confirmationReason?: string;
          steps?: Array<{
            tool?: string;
            argsJson?: string;
            description?: string;
            expectedOutcome?: string;
          }>;
        };
        res.json({
          ok: true,
          model: modelName,
          plan: {
            intentSummary: parsed.intentSummary || command,
            modeReply: parsed.modeReply || 'Executing your phone command now.',
            requiresConfirmation: Boolean(parsed.requiresConfirmation),
            confirmationReason: parsed.confirmationReason || '',
            steps: Array.isArray(parsed.steps)
              ? parsed.steps.slice(0, 8).map((s) => {
                  let argsObj: Record<string, unknown> = {};
                  try {
                    if (s.argsJson) argsObj = JSON.parse(s.argsJson) as Record<string, unknown>;
                  } catch {
                    argsObj = {};
                  }
                  return {
                    tool: s.tool || 'inspectScreen',
                    args: argsObj,
                    description: s.description || '',
                    expectedOutcome: s.expectedOutcome || '',
                  };
                })
              : [],
          },
        });
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }
    res.status(502).json({ ok: false, error: lastErr });
  });

  app.post('/api/automation/screen-analyze', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    const screenLimit = apiRateLimiter.checkAndConsume(`screen_ai:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: 45,
    });
    if (!screenLimit.allowed) {
      res.status(429).json({ ok: false, error: 'Too many screen analysis requests.' });
      return;
    }

    const question =
      typeof req.body?.question === 'string' && req.body.question.trim()
        ? req.body.question.trim().slice(0, 500)
        : 'Explain what is visible on this screen and what actions are available.';
    const mode: CosmicMode = req.body?.mode === 'badmash' ? 'badmash' : 'normal';
    const currentPackage = typeof req.body?.currentPackage === 'string' ? req.body.currentPackage.trim() : '';
    const uiTreeSummary = typeof req.body?.uiTreeSummary === 'string' ? req.body.uiTreeSummary.slice(0, 8000) : '';
    const screenshotBase64 =
      typeof req.body?.screenshotBase64 === 'string' ? req.body.screenshotBase64.trim() : '';

    if (!uiTreeSummary && !screenshotBase64) {
      res.status(400).json({ ok: false, error: 'UI tree summary or screenshot image is required.' });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = createGenAIClient();
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GEMINI_API_KEY missing.',
      });
      return;
    }

    const parts: Part[] = [];
    if (screenshotBase64) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: screenshotBase64.replace(/^data:image\/[^;]+;base64,/, ''),
        },
      });
    }
    parts.push({
      text: `Foreground app package: ${currentPackage || 'unknown'}\nUser request: ${question}\nAccessibility UI Tree:\n${uiTreeSummary || '(none)'}`,
    });

    const models = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    let lastErr = 'Screen analysis failed.';
    for (const modelName of models) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: { parts },
          config: {
            systemInstruction: `You are Cosmic AI's Screen Understanding Engine (${mode === 'badmash' ? 'Badmash female Tapori tone' : 'Normal polite Hindi/English female tone'}). Summarize visible screen content clearly and suggest the best visible clickable target label if the user asked to press something. Never read or echo passwords/OTPs.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                recommendedTargetText: { type: Type.STRING },
                recommendedAction: { type: Type.STRING },
              },
              required: ['summary'],
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          summary?: string;
          recommendedTargetText?: string;
          recommendedAction?: string;
        };
        res.json({
          ok: true,
          summary: parsed.summary || 'Screen inspected.',
          recommendedTargetText: parsed.recommendedTargetText || '',
          recommendedAction: parsed.recommendedAction || '',
        });
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }
    res.status(502).json({ ok: false, error: lastErr });
  });

  // Protected Owner-Only Receipt Verification (never uses wildcard CORS)
  const resolveAdminCorsOrigin = (req: express.Request): string | null => {
    const origin = req.headers.origin;
    if (!origin) return null;
    if (origin === 'https://appassets.androidplatform.net') return origin;
    const host = req.headers.host;
    if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
      return origin;
    }
    return null;
  };

  app.options('/api/admin/verify-receipts', (req, res) => {
    const allowedOrigin = resolveAdminCorsOrigin(req);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
  });

  app.post('/api/admin/verify-receipts', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    if (!identity.uid || !identity.emailVerified || !isOwnerAdminEmail(identity.email)) {
      res.status(403).json({
        ok: false,
        error: 'Verified owner account required to inspect receipts.',
      });
      return;
    }

    const rawReceipts = Array.isArray(req.body?.receipts) ? req.body.receipts : [];
    const verifiedByUid: Record<
      string,
      { planId: string; expiresAt: number; verifiedAt: number }
    > = {};

    for (const item of rawReceipts.slice(0, 250)) {
      if (!item || typeof item !== 'object') continue;
      const uid = typeof (item as { uid?: unknown }).uid === 'string' ? (item as { uid: string }).uid.trim() : '';
      const token =
        typeof (item as { entitlementToken?: unknown }).entitlementToken === 'string'
          ? (item as { entitlementToken: string }).entitlementToken.trim()
          : '';
      if (!uid || !token) continue;
      const decoded = verifyEntitlementToken(token, uid);
      if (decoded) {
        verifiedByUid[uid] = {
          planId: decoded.planId,
          expiresAt: decoded.expiresAt,
          verifiedAt: decoded.verifiedAt,
        };
      }
    }

    res.json({ ok: true, verifiedByUid });
  });

  app.post('/api/safety/report', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    const identity = await resolveRequestIdentity(req);
    const repLimit = apiRateLimiter.checkAndConsume(`safety:${identity.key}`, {
      windowMs: 60_000,
      maxRequests: 20,
    });
    if (!repLimit.allowed) {
      res.status(429).json({ ok: false, error: 'Too many safety reports submitted. Please wait.' });
      return;
    }

    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim().slice(0, 128) : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 120) : '';
    const actionTaken = req.body?.actionTaken === 'block' ? 'block' : 'report';
    if (!messageId || !reason) {
      res.status(400).json({ ok: false, error: 'Report messageId and reason are required.' });
      return;
    }
    console.info(
      `[COSMIC Safety] action=${actionTaken} mode=${req.body?.mode === 'badmash' ? 'badmash' : 'normal'} reason="${reason}" user=${identity.uid ? 'signed_in' : 'anon'}`,
    );
    res.json({ ok: true, receivedAt: new Date().toISOString() });
  });

  app.get(['/privacy-policy', '/privacy-policy.html'], (_req, res) => {
    const prodFile = path.resolve(__dirname, 'dist', 'privacy-policy.html');
    const publicFile = path.resolve(__dirname, 'public', 'privacy-policy.html');
    res.sendFile(process.env.NODE_ENV === 'production' ? prodFile : publicFile);
  });

  app.get('/app-ads.txt', (_req, res) => {
    const prodFile = path.resolve(__dirname, 'dist', 'app-ads.txt');
    const publicFile = path.resolve(__dirname, 'public', 'app-ads.txt');
    res.type('text/plain').sendFile(process.env.NODE_ENV === 'production' ? prodFile : publicFile);
  });

  app.get('/download/apk', async (_req, res) => {
    const info = await fetchLatestGitHubApkRelease();
    res.redirect(302, info.userApk.downloadUrl);
  });

  app.get('/download/admin-apk', async (_req, res) => {
    const info = await fetchLatestGitHubApkRelease();
    res.redirect(302, info.adminApk.downloadUrl);
  });

  app.use('/api', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ ok: false, error: 'Requested API endpoint was not found.' });
  });

  app.use(
    '/api',
    (
      err: Error & { status?: number; statusCode?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      const status =
        typeof err.statusCode === 'number'
          ? err.statusCode
          : typeof err.status === 'number'
            ? err.status
            : 400;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        ok: false,
        error: err.message || 'Malformed API request.',
      });
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2 * 1024 * 1024,
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url ?? '/', `http://${request.headers.host || 'localhost'}`);
      if (reqUrl.pathname === '/live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs, req) => {
    const clientIp = getClientIp(req);
    const wsConnectLimit = apiRateLimiter.checkAndConsume(`ws_conn:ip:${clientIp}`, {
      windowMs: 60_000,
      maxRequests: 20,
    });
    if (!wsConnectLimit.allowed) {
      sendJson(clientWs, {
        type: 'error',
        code: 'API_QUOTA_OR_RATE_LIMIT',
        retryable: true,
        message: 'Too many live voice connection attempts. Please wait a moment.',
      });
      clientWs.close(4029, 'Rate limit exceeded');
      return;
    }

    let activeSession: LiveSession | null = null;
    let activeMode: CosmicMode = 'normal';
    let activeFeatures: CosmicFeaturesConfig = { ...DEFAULT_COSMIC_FEATURES };
    let latestResumeHandle: string | null = null;
    const recentAssistantOpeners: string[] = [];
    let activeConversationMemory: ConversationMemoryItem[] = [];
    let currentInputTranscriptBuffer = '';
    let currentOutputTranscriptBuffer = '';
    let spanishSteerSentThisTurn = false;
    let isAdminOwnerWs = false;
    let devRespectVerifiedWs = false;
    let awaitingDevCodeWs = false;
    let devClaimNotifiedThisTurn = false;
    let isEstablishing = false;
    let clientClosed = false;
    let connectNonce = 0;
    let isAlive = true;
    let missedPongs = 0;

    const recordMemoryTurn = (
      speaker: 'user' | 'cosmic',
      rawText: string,
      mode: CosmicMode,
    ) => {
      const cleaned = rawText.replace(/\s+/g, ' ').trim().slice(0, MAX_MEMORY_TEXT_CHARS);
      if (!cleaned) return;
      const last = activeConversationMemory[activeConversationMemory.length - 1];
      if (last && last.speaker === speaker && last.text === cleaned) return;
      activeConversationMemory = [
        ...activeConversationMemory,
        { speaker, text: cleaned, mode, timestamp: Date.now() },
      ].slice(-MAX_MEMORY_ITEMS);
    };

    const heartbeatTimer = setInterval(() => {
      if (clientWs.readyState !== WebSocket.OPEN) return;
      if (!isAlive) {
        missedPongs += 1;
        if (missedPongs >= 2) {
          console.warn('[Cosmic Live] Terminating unresponsive client WebSocket (missed 2 heartbeats).');
          clientWs.terminate();
          return;
        }
      } else {
        missedPongs = 0;
      }
      isAlive = false;
      try {
        clientWs.ping();
      } catch {
        // ignore
      }
    }, 25000);

    clientWs.on('pong', () => {
      isAlive = true;
      missedPongs = 0;
    });

    const recordAssistantOpener = (fullText: string) => {
      const cleaned = fullText.replace(/\s+/g, ' ').trim();
      if (!cleaned) return;
      const firstSentence =
        cleaned.split(/(?<=[.!?])\s+/)[0]?.slice(0, 120) || cleaned.slice(0, 120);
      if (firstSentence.length < 8) return;
      if (recentAssistantOpeners[recentAssistantOpeners.length - 1] !== firstSentence) {
        recentAssistantOpeners.push(firstSentence);
        if (recentAssistantOpeners.length > 6) {
          recentAssistantOpeners.shift();
        }
      }
    };

    const closeActiveSession = () => {
      if (activeSession) {
        const s = activeSession;
        activeSession = null;
        try {
          s.close();
        } catch (err) {
          console.warn('[Cosmic Live] Error closing Gemini session:', err);
        }
      }
    };

    const establishLiveSession = async (
      targetMode: CosmicMode,
      opts: {
        isModeSwitch: boolean;
        isAutoResume?: boolean;
        resumeHandleOverride?: string | null;
      },
    ) => {
      const myNonce = ++connectNonce;
      isEstablishing = true;
      closeActiveSession();

      let ai: GoogleGenAI;
      try {
        ai = createGenAIClient();
      } catch (err) {
        isEstablishing = false;
        sendJson(clientWs, {
          type: 'error',
          code: 'MISSING_API_KEY',
          retryable: false,
          message: err instanceof Error ? err.message : 'GEMINI_API_KEY missing.',
        });
        return;
      }

      const handleToUse =
        opts.isModeSwitch
          ? null
          : opts.resumeHandleOverride !== undefined
            ? opts.resumeHandleOverride
            : latestResumeHandle;

      const connectStartedAt = Date.now();

      try {
        const { session, model, voice, resumed } = await connectGeminiLiveWithFallback(
          ai,
          targetMode,
          {
            recentResponses: recentAssistantOpeners,
            conversationMemory: activeConversationMemory,
            features: activeFeatures,
            adminDeveloperContext:
              isAdminOwnerWs && targetMode === 'badmash'
                ? devRespectVerifiedWs
                  ? 'verified'
                  : awaitingDevCodeWs
                    ? 'awaiting_code'
                    : 'capable'
                : undefined,
          },
          handleToUse,
          (message: LiveServerMessage) => {
            if (clientClosed || myNonce !== connectNonce) return;

            if (message.sessionResumptionUpdate) {
              const update = message.sessionResumptionUpdate;
              if (update.resumable && update.newHandle) {
                latestResumeHandle = update.newHandle;
                sendJson(clientWs, {
                  type: 'session_resumption',
                  handle: update.newHandle,
                  resumable: true,
                });
              } else if (update.resumable === false && !update.newHandle) {
                sendJson(clientWs, {
                  type: 'session_resumption',
                  handle: latestResumeHandle,
                  resumable: false,
                });
              }
            }

            if (message.goAway) {
              const timeLeft = message.goAway.timeLeft || 'unknown';
              console.warn(`[Cosmic Live] Received GoAway from Gemini (timeLeft=${timeLeft}).`);
              sendJson(clientWs, {
                type: 'go_away',
                timeLeft,
                resumable: Boolean(latestResumeHandle),
              });
              // Proactively hand off before server terminates socket when we hold a valid resumption handle
              if (latestResumeHandle && !isEstablishing) {
                void establishLiveSession(activeMode, {
                  isModeSwitch: false,
                  isAutoResume: true,
                  resumeHandleOverride: latestResumeHandle,
                });
              }
              return;
            }

            const serverContent = message.serverContent;
            if (serverContent?.modelTurn?.parts) {
              for (const part of serverContent.modelTurn.parts) {
                if (part.inlineData?.data) {
                  sendJson(clientWs, {
                    type: 'audio',
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                  });
                }
              }
            }

            if (serverContent?.interrupted) {
              currentOutputTranscriptBuffer = '';
              spanishSteerSentThisTurn = false;
              sendJson(clientWs, { type: 'interrupted' });
            }

            if (serverContent?.turnComplete) {
              if (currentInputTranscriptBuffer.trim()) {
                recordMemoryTurn('user', currentInputTranscriptBuffer, activeMode);
              }
              if (currentOutputTranscriptBuffer.trim()) {
                recordAssistantOpener(currentOutputTranscriptBuffer);
                recordMemoryTurn('cosmic', currentOutputTranscriptBuffer, activeMode);
              }
              currentInputTranscriptBuffer = '';
              currentOutputTranscriptBuffer = '';
              spanishSteerSentThisTurn = false;
              devClaimNotifiedThisTurn = false;
              sendJson(clientWs, { type: 'turn_complete' });
            }

            if (serverContent?.inputTranscription?.text) {
              const incomingChunk = serverContent.inputTranscription.text;
              currentInputTranscriptBuffer =
                `${currentInputTranscriptBuffer} ${incomingChunk}`.trim();
              if (isAdminOwnerWs && activeMode === 'badmash' && !devRespectVerifiedWs) {
                if (extractDevVerificationCodeMatch(currentInputTranscriptBuffer)) {
                  devRespectVerifiedWs = true;
                  awaitingDevCodeWs = false;
                  sendJson(clientWs, {
                    type: 'dev_respect_status',
                    developerRespectMode: true,
                    awaitingDevVerification: false,
                  });
                  try {
                    activeSession?.sendRealtimeInput({
                      text: '[ADMIN SYSTEM: Developer Verification Code CONFIRMED! Developer Respect Mode is NOW ON. Immediately honour your verified Developer/Creator respectfully as Sir/Boss and drop all roasting toward them!]',
                    });
                  } catch {
                    // ignore
                  }
                } else if (
                  !devClaimNotifiedThisTurn &&
                  isDeveloperClaimMessage(currentInputTranscriptBuffer)
                ) {
                  devClaimNotifiedThisTurn = true;
                  awaitingDevCodeWs = true;
                  sendJson(clientWs, {
                    type: 'dev_respect_status',
                    developerRespectMode: false,
                    awaitingDevVerification: true,
                  });
                }
              }
              sendJson(clientWs, {
                type: 'input_transcript',
                text: incomingChunk,
              });
            }

            if (serverContent?.outputTranscription?.text) {
              const outChunk = serverContent.outputTranscription.text;
              currentOutputTranscriptBuffer =
                `${currentOutputTranscriptBuffer} ${outChunk}`.trim();
              if (
                !spanishSteerSentThisTurn &&
                detectUnintendedSpanishDrift(
                  currentOutputTranscriptBuffer,
                  currentInputTranscriptBuffer,
                )
              ) {
                spanishSteerSentThisTurn = true;
                console.warn(
                  `[Cosmic Live] Detected unintended Spanish drift during ${activeMode} turn; injecting strict Hindi language lock steer.`,
                );
                try {
                  activeSession?.sendRealtimeInput({ text: LIVE_HINDI_LANGUAGE_LOCK_STEER });
                } catch (steerErr) {
                  console.warn('[Cosmic Live] Failed sending Spanish-drift corrective steer:', steerErr);
                }
              }
              sendJson(clientWs, {
                type: 'output_transcript',
                text: outChunk,
              });
            }

            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              const serverToolCalls = message.toolCall.functionCalls.filter(
                (fc) => fc.name === 'searchLiveKnowledge',
              );
              const clientToolCalls = message.toolCall.functionCalls.filter(
                (fc) => fc.name !== 'searchLiveKnowledge',
              );

              for (const fc of serverToolCalls) {
                const args = (fc.args as Record<string, unknown>) || {};
                const query = typeof args.query === 'string' ? args.query : '';
                const category = typeof args.category === 'string' ? args.category : 'general';
                const callId = fc.id || `lk_${Date.now()}`;

                void (async () => {
                  const startedAt = Date.now();
                  console.info(`[Cosmic Live Tool] searchLiveKnowledge started category=${category}`);
                  const allowed = checkKnowledgeRateLimit(`ws:${clientIp}`);
                  const searchResult = allowed
                    ? await searchLiveKnowledge(query, category, { ai })
                    : {
                        ok: false,
                        query,
                        category,
                        fetchedAt: new Date().toISOString(),
                        offline: false,
                        summary: 'Rate limit exceeded for live search. Try again in a few seconds.',
                        items: [],
                        sources: [],
                        error: 'Rate limit exceeded',
                      };

                  if (clientClosed || myNonce !== connectNonce || !activeSession) return;

                  console.info(
                    `[Cosmic Live Tool] searchLiveKnowledge completed ok=${searchResult.ok} items=${searchResult.items.length} elapsed=${Date.now() - startedAt}ms`,
                  );

                  sendJson(clientWs, {
                    type: 'knowledge_sources',
                    result: searchResult,
                  });

                  try {
                    activeSession.sendToolResponse({
                      functionResponses: [
                        {
                          id: callId,
                          name: 'searchLiveKnowledge',
                          response: {
                            ok: searchResult.ok,
                            offline: searchResult.offline,
                            fetchedAt: searchResult.fetchedAt,
                            category: searchResult.category,
                            summary: searchResult.summary,
                            items: searchResult.items.map((it) => ({
                              headline: it.headline,
                              source: it.source,
                              date: it.dateLabel,
                              snippet: it.snippet,
                              corroboratedBy: it.corroboratedBy,
                            })),
                            error: searchResult.error ?? null,
                          },
                        },
                      ],
                    });
                  } catch (toolErr) {
                    console.error('[Cosmic Live Tool] Failed sending searchLiveKnowledge response:', toolErr);
                  }
                })();
              }

              if (clientToolCalls.length > 0) {
                console.info(
                  `[Cosmic Live Tool] Forwarding client tool calls: ${clientToolCalls
                    .map((fc) => fc.name || 'unknown')
                    .join(', ')}`,
                );
                sendJson(clientWs, {
                  type: 'tool_call',
                  calls: clientToolCalls.map((fc) => ({
                    id: fc.id || `fc_${Date.now()}`,
                    name: fc.name || '',
                    args: (fc.args as Record<string, unknown>) || {},
                  })),
                });
              }
            }
          },
          (closeCode: number | undefined, reason: string) => {
            if (clientClosed || myNonce !== connectNonce || isEstablishing) return;
            activeSession = null;
            const classification = classifyLiveError(reason, closeCode);
            console.warn(
              `[Cosmic Live] Upstream session closed code=${closeCode ?? 'unknown'} reason="${reason}" resumable=${Boolean(latestResumeHandle)}`,
            );
            sendJson(clientWs, {
              type: 'session_closed',
              closeCode: closeCode ?? null,
              reason,
              code: classification.code,
              retryable: classification.retryable,
              resumeHandle: latestResumeHandle,
            });
          },
          (errMsg: string) => {
            if (clientClosed || myNonce !== connectNonce) return;
            const classification = classifyLiveError(errMsg);
            console.error(`[Cosmic Live] Upstream session error: ${errMsg}`);
            sendJson(clientWs, {
              type: 'error',
              code: classification.code,
              retryable: classification.retryable,
              message: errMsg,
            });
          },
        );

        if (clientClosed || myNonce !== connectNonce) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return;
        }

        activeSession = session;
        activeMode = targetMode;
        isEstablishing = false;

        sendJson(clientWs, {
          type: opts.isModeSwitch ? 'mode_updated' : 'connected',
          mode: activeMode,
          model,
          voice,
          resumed,
          autoResumed: Boolean(opts.isAutoResume),
          elapsedMs: Date.now() - connectStartedAt,
          resumeHandle: latestResumeHandle,
        });

        if (opts.isModeSwitch && activeMode === 'badmash') {
          try {
            session.sendRealtimeInput({ text: COSMIC_BADMASH_ENTRANCE_CUE });
          } catch (cueErr) {
            console.warn('[Cosmic Live] Failed sending Badmash entrance cue:', cueErr);
          }
        }
      } catch (err) {
        if (clientClosed || myNonce !== connectNonce) return;
        isEstablishing = false;
        const message = err instanceof Error ? err.message : 'Failed to connect to Gemini Live.';
        const classification = classifyLiveError(message);
        console.error(`[Cosmic Live] Connect attempt failed (${classification.code}): ${message}`);
        sendJson(clientWs, {
          type: 'error',
          code: classification.code,
          retryable: classification.retryable,
          message,
          elapsedMs: Date.now() - connectStartedAt,
        });
      }
    };

    clientWs.on('message', (rawData) => {
      isAlive = true;
      missedPongs = 0;
      let msg: ClientControlMessage;
      try {
        msg = JSON.parse(rawData.toString()) as ClientControlMessage;
      } catch {
        sendJson(clientWs, {
          type: 'error',
          code: 'BAD_MESSAGE',
          retryable: false,
          message: 'Invalid JSON payload received by /live WebSocket.',
        });
        return;
      }

      if (msg.type === 'ping') {
        sendJson(clientWs, {
          type: 'pong',
          ts: typeof msg.ts === 'number' && Number.isFinite(msg.ts) ? msg.ts : undefined,
          serverTime: Date.now(),
        });
        return;
      }

      if (msg.features) {
        activeFeatures = resolveCosmicFeatures(msg.features);
      }

      if (Array.isArray(msg.conversationMemory)) {
        const sanitized = sanitizeConversationMemoryPayload(msg.conversationMemory);
        if (sanitized.length > 0) {
          activeConversationMemory = sanitized;
        }
      }

      if (msg.type === 'connect') {
        const mode: CosmicMode = msg.badmashMode ? 'badmash' : 'normal';
        const handleOverride =
          typeof msg.resumeHandle === 'string' && msg.resumeHandle.trim().length > 0
            ? msg.resumeHandle.trim()
            : null;
        void (async () => {
          if (msg.appFlavor === 'admin' && msg.idToken && firebaseAdminEnabled) {
            try {
              const decoded = await getAdminAuth().verifyIdToken(msg.idToken);
              isAdminOwnerWs = Boolean(decoded?.email && isOwnerAdminEmail(decoded.email));
            } catch {
              isAdminOwnerWs = false;
            }
          } else {
            isAdminOwnerWs = false;
          }
          devRespectVerifiedWs = Boolean(isAdminOwnerWs && msg.developerRespectMode);
          awaitingDevCodeWs = Boolean(isAdminOwnerWs && !devRespectVerifiedWs && msg.awaitingDevVerification);
          await establishLiveSession(mode, {
            isModeSwitch: false,
            resumeHandleOverride: handleOverride,
          });
        })();
        return;
      }

      if (msg.type === 'set_mode') {
        const nextMode: CosmicMode = msg.badmashMode ? 'badmash' : 'normal';
        if (typeof msg.developerRespectMode === 'boolean' && isAdminOwnerWs) {
          devRespectVerifiedWs = msg.developerRespectMode;
        }
        if (typeof msg.awaitingDevVerification === 'boolean' && isAdminOwnerWs) {
          awaitingDevCodeWs = !devRespectVerifiedWs && msg.awaitingDevVerification;
        }
        if (nextMode !== activeMode || !activeSession) {
          latestResumeHandle = null;
          void establishLiveSession(nextMode, { isModeSwitch: true });
        }
        return;
      }

      if (msg.type === 'verify_dev_code') {
        if (isAdminOwnerWs && extractDevVerificationCodeMatch(String(msg.code || ''))) {
          devRespectVerifiedWs = true;
          awaitingDevCodeWs = false;
          sendJson(clientWs, {
            type: 'dev_respect_status',
            developerRespectMode: true,
            awaitingDevVerification: false,
          });
          if (activeSession && !isEstablishing && activeMode === 'badmash') {
            try {
              activeSession.sendRealtimeInput({
                text: '[ADMIN SYSTEM: Developer Verification Code CONFIRMED! Developer Respect Mode is NOW ON. Greet your verified Creator/Sir respectfully and stop all roasting toward them!]',
              });
            } catch {
              // ignore
            }
          }
        } else {
          sendJson(clientWs, {
            type: 'dev_respect_status',
            developerRespectMode: devRespectVerifiedWs,
            awaitingDevVerification: awaitingDevCodeWs,
            error: 'Invalid developer verification code.',
          });
        }
        return;
      }

      if (msg.type === 'update_features') {
        if (activeSession && !isEstablishing) {
          latestResumeHandle = null;
          void establishLiveSession(activeMode, {
            isModeSwitch: false,
            isAutoResume: false,
            resumeHandleOverride: null,
          });
        }
        return;
      }

      if (msg.type === 'disconnect') {
        connectNonce++;
        isEstablishing = false;
        latestResumeHandle = null;
        closeActiveSession();
        sendJson(clientWs, { type: 'disconnected' });
        return;
      }

      if (!activeSession || isEstablishing) {
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          activeSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: msg.mimeType || 'audio/pcm;rate=16000',
            },
          });
        } catch (err) {
          console.error('[Cosmic Live] Failed forwarding audio chunk:', err);
        }
        return;
      }

      if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim().length > 0) {
        const cleanedText = msg.text.trim();
        recordMemoryTurn('user', cleanedText, activeMode);
        try {
          activeSession.sendRealtimeInput({ text: cleanedText });
        } catch (err) {
          console.error('[Cosmic Live] Failed forwarding text input:', err);
        }
        return;
      }

      if (msg.type === 'tool_response' && Array.isArray(msg.responses)) {
        try {
          const functionResponses: FunctionResponse[] = msg.responses.map((r) => ({
            id: r.id,
            name: r.name,
            response: r.response,
          }));
          activeSession.sendToolResponse({ functionResponses });
        } catch (err) {
          console.error('[Cosmic Live] Failed sending tool response:', err);
        }
      }
    });

    clientWs.on('close', () => {
      clearInterval(heartbeatTimer);
      clientClosed = true;
      connectNonce++;
      closeActiveSession();
    });

    clientWs.on('error', (err) => {
      clearInterval(heartbeatTimer);
      console.warn('[Cosmic Live] Client WebSocket error:', err.message);
      clientClosed = true;
      connectNonce++;
      closeActiveSession();
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[COSMIC AI] Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
