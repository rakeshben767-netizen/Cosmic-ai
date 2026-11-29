import crypto from 'node:crypto';
import type {
  SubscriptionEntitlementState,
  SubscriptionPlanId,
} from '../types/cosmic.ts';
import {
  createFreeEntitlementState,
  isValidSubscriptionPlanId,
} from './subscriptionEntitlements.ts';

export interface SignedEntitlementPayload {
  uid: string;
  planId: SubscriptionPlanId;
  expiresAt: number;
  verifiedAt: number;
  purchaseTokenHash: string;
}

export interface GooglePlayServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface VerifyPlayPurchaseResult {
  ok: boolean;
  entitlement?: SubscriptionEntitlementState;
  error?: string;
  statusCode?: number;
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export function resolveBillingSecret(): string {
  const explicit = process.env.COSMIC_BILLING_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const fallbackSeed =
    process.env.COSMIC_ADMIN_PASSCODE?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    'cosmic-ai-dev-billing-ephemeral-secret';
  return crypto.createHash('sha256').update(`cosmic-billing:${fallbackSeed}`).digest('hex');
}

export function signEntitlementToken(
  payload: SignedEntitlementPayload,
  secret = resolveBillingSecret(),
): string {
  const body = toBase64Url(JSON.stringify(payload));
  const sig = toBase64Url(crypto.createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyEntitlementToken(
  token: string | null | undefined,
  expectedUid?: string | null,
  secret = resolveBillingSecret(),
  nowMs = Date.now(),
): SignedEntitlementPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = toBase64Url(crypto.createHmac('sha256', secret).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(body).toString('utf8')) as Partial<SignedEntitlementPayload>;
    if (
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      !isValidSubscriptionPlanId(parsed.planId) ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.verifiedAt !== 'number' ||
      typeof parsed.purchaseTokenHash !== 'string'
    ) {
      return null;
    }
    if (expectedUid && parsed.uid !== expectedUid) {
      return null;
    }
    if (parsed.expiresAt <= nowMs) {
      return null;
    }
    return parsed as SignedEntitlementPayload;
  } catch {
    return null;
  }
}

export function parseServiceAccountJson(
  rawJson: string | undefined,
): GooglePlayServiceAccount | null {
  if (!rawJson || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<GooglePlayServiceAccount>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('BEGIN')
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri:
          typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
            ? parsed.token_uri
            : 'https://oauth2.googleapis.com/token',
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function mintGoogleOAuthAccessToken(
  serviceAccount: GooglePlayServiceAccount,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = toBase64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: serviceAccount.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = toBase64Url(signer.sign(serviceAccount.private_key));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetchFn(
    serviceAccount.token_uri || 'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    },
  );
  const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || 'Google OAuth service account token exchange failed.');
  }
  return tokenJson.access_token;
}

export async function verifyGooglePlaySubscriptionPurchase(params: {
  uid: string;
  productId: string;
  purchaseToken: string;
  packageName?: string;
  serviceAccountJson?: string;
  billingSecret?: string;
  fetchFn?: typeof fetch;
}): Promise<VerifyPlayPurchaseResult> {
  const { uid, productId, purchaseToken } = params;
  if (!uid) {
    return { ok: false, statusCode: 401, error: 'Sign in required before verifying purchase.' };
  }
  if (!isValidSubscriptionPlanId(productId)) {
    return { ok: false, statusCode: 400, error: 'Unsupported subscription productId.' };
  }
  const cleanToken = purchaseToken.trim();
  if (cleanToken.length < 12) {
    return { ok: false, statusCode: 400, error: 'Invalid Google Play purchaseToken.' };
  }

  const serviceAccount = parseServiceAccountJson(
    params.serviceAccountJson ?? process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON,
  );
  if (!serviceAccount) {
    return {
      ok: false,
      statusCode: 503,
      error:
        'Google Play Developer API service account (GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) is not configured on the backend server yet.',
    };
  }

  const packageName = (
    params.packageName ??
    process.env.GOOGLE_PLAY_PACKAGE_NAME ??
    'com.cosmicai.app'
  ).trim();
  const fetchImpl = params.fetchFn ?? fetch;

  try {
    const accessToken = await mintGoogleOAuthAccessToken(serviceAccount, fetchImpl);
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(
      packageName,
    )}/purchases/subscriptionsv2/tokens/${encodeURIComponent(cleanToken)}`;

    const playRes = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!playRes.ok) {
      const errBody = await playRes.text().catch(() => '');
      return {
        ok: false,
        statusCode: playRes.status === 404 ? 400 : 502,
        error: `Google Play Developer API rejected purchaseToken (HTTP ${playRes.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
      };
    }

    const playData = (await playRes.json()) as {
      subscriptionState?: string;
      lineItems?: Array<{
        productId?: string;
        expiryTime?: string;
      }>;
    };

    const state = playData.subscriptionState || '';
    const isActiveState =
      state === 'SUBSCRIPTION_STATE_ACTIVE' || state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';

    const matchedLine = (playData.lineItems || []).find(
      (item) => !item.productId || item.productId === productId,
    );
    const expiryMs = matchedLine?.expiryTime ? Date.parse(matchedLine.expiryTime) : 0;
    const nowMs = Date.now();

    if (!isActiveState || !Number.isFinite(expiryMs) || expiryMs <= nowMs) {
      return {
        ok: true,
        statusCode: 200,
        entitlement: createFreeEntitlementState(),
        error: `Subscription is not active (state=${state || 'UNKNOWN'}).`,
      };
    }

    const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex').slice(0, 24);
    const signedToken = signEntitlementToken(
      {
        uid,
        planId: productId,
        expiresAt: expiryMs,
        verifiedAt: nowMs,
        purchaseTokenHash: tokenHash,
      },
      params.billingSecret,
    );

    return {
      ok: true,
      statusCode: 200,
      entitlement: {
        isPremium: true,
        planId: productId,
        status: 'active',
        expiresAt: expiryMs,
        source: 'google_play',
        verifiedAt: nowMs,
        entitlementToken: signedToken,
      },
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: err instanceof Error ? err.message : 'Play Billing verification error.',
    };
  }
}
