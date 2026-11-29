import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  signEntitlementToken,
  verifyEntitlementToken,
  verifyGooglePlaySubscriptionPurchase,
} from './playBillingVerifier.ts';

describe('playBillingVerifier', () => {
  it('signs and verifies HMAC entitlement tokens with UID binding and expiry', () => {
    const secret = 'test-secret-0123456789abcdef';
    const now = 1_800_000_000_000;
    const token = signEntitlementToken(
      {
        uid: 'user_123',
        planId: 'cosmic_pro_monthly_149',
        expiresAt: now + 60_000,
        verifiedAt: now,
        purchaseTokenHash: 'abc123',
      },
      secret,
    );

    const ok = verifyEntitlementToken(token, 'user_123', secret, now + 10_000);
    assert.equal(ok?.planId, 'cosmic_pro_monthly_149');

    // Wrong UID or tampered token or expired timestamp must fail
    assert.equal(verifyEntitlementToken(token, 'other_user', secret, now + 10_000), null);
    assert.equal(verifyEntitlementToken(`${token}tamper`, 'user_123', secret, now + 10_000), null);
    assert.equal(verifyEntitlementToken(token, 'user_123', secret, now + 120_000), null);
  });

  it('requires valid service account and verifies active subscription against Play Developer API', async () => {
    const missingSa = await verifyGooglePlaySubscriptionPurchase({
      uid: 'u1',
      productId: 'cosmic_pro_monthly_149',
      purchaseToken: 'play_token_long_enough_12345',
      serviceAccountJson: '',
    });
    assert.equal(missingSa.ok, false);
    assert.equal(missingSa.statusCode, 503);

    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const serviceAccountJson = JSON.stringify({
      client_email: 'play-verifier@cosmic-test.iam.gserviceaccount.com',
      private_key: privateKey,
    });

    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    const mockFetch: typeof fetch = async (url) => {
      const target = String(url);
      if (target.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock_google_access_tok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
          lineItems: [
            {
              productId: 'cosmic_pro_monthly_149',
              expiryTime: futureIso,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const verified = await verifyGooglePlaySubscriptionPurchase({
      uid: 'u1',
      productId: 'cosmic_pro_monthly_149',
      purchaseToken: 'play_token_long_enough_12345',
      serviceAccountJson,
      billingSecret: 'test-secret-0123456789abcdef',
      fetchFn: mockFetch,
    });

    assert.equal(verified.ok, true);
    assert.equal(verified.entitlement?.isPremium, true);
    assert.equal(verified.entitlement?.planId, 'cosmic_pro_monthly_149');
    assert.ok(verified.entitlement?.entitlementToken);
  });
});
