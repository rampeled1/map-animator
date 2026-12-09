import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ENTITLEMENT_CLOCK_SKEW_SECONDS,
  FREE_ENTITLEMENT_MAX_TTL_SECONDS,
  PAID_ENTITLEMENT_MAX_TTL_SECONDS,
  resolveAppCoreApiUrl,
  verifyEntitlementJwt,
  type EntitlementTokenClaims,
  type PublicKeyRegistryEntry,
} from './appCoreClient.ts';
import { evaluateAppAccess } from './appAccessService.ts';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createTestKeys(): Promise<{
  privateKey: CryptoKey;
  publicEntry: PublicKeyRegistryEntry;
}> {
  const kp = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', kp.publicKey)) as { x: string };
  return {
    privateKey: kp.privateKey,
    publicEntry: {
      kid: 'ed25519-test-1',
      alg: 'EdDSA',
      kty: 'OKP',
      crv: 'Ed25519',
      x: jwk.x,
      status: 'active',
    },
  };
}

async function signJwt(
  privateKey: CryptoKey,
  kid: string,
  claims: EntitlementTokenClaims,
): Promise<string> {
  const enc = new TextEncoder();
  const headerB64 = toBase64Url(enc.encode(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid })));
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(
    await crypto.subtle.sign('Ed25519', privateKey, enc.encode(`${headerB64}.${payloadB64}`)),
  );
  return `${headerB64}.${payloadB64}.${toBase64Url(sig)}`;
}

function makeClaims(iat: number, exp: number, planId = 'map-animator-pro-monthly'): EntitlementTokenClaims {
  return {
    jti: 'jti-1',
    kid: 'ed25519-test-1',
    product_id: 'map-animator',
    customer_id: 'cust-1',
    installation_id: 'inst-1',
    device_id: 'dev-1',
    license_id: 'lic-1',
    plan_id: planId,
    entitlement_version: 1,
    features: {
      pro_features: { value_type: 'boolean', value: true, reset_period: 'none' },
      monthly_video_creations_unlimited: { value_type: 'unlimited', value: null, reset_period: 'utc_month' },
    },
    iat,
    exp,
  };
}

test('resolveAppCoreApiUrl handles dev vs prod configuration explicitly', () => {
  assert.equal(resolveAppCoreApiUrl({ rawUrl: '', isProd: false }), null);
  assert.throws(() => resolveAppCoreApiUrl({ rawUrl: '', isProd: true }), /VITE_APPCORE_API_URL/);
  assert.throws(
    () => resolveAppCoreApiUrl({ rawUrl: 'http://localhost:8787', isProd: true }),
    /HTTPS/,
  );
  assert.equal(
    resolveAppCoreApiUrl({ rawUrl: 'https://api.example.com/', isProd: true }),
    'https://api.example.com',
  );
});

test('verifyEntitlementJwt verifies valid Ed25519 token within 7-day offline grace', async () => {
  const { privateKey, publicEntry } = await createTestKeys();
  const iat = 1_700_000_000;
  const exp = iat + PAID_ENTITLEMENT_MAX_TTL_SECONDS;
  const token = await signJwt(privateKey, publicEntry.kid, makeClaims(iat, exp));

  const verified = await verifyEntitlementJwt(token, [publicEntry], {
    nowSec: iat + PAID_ENTITLEMENT_MAX_TTL_SECONDS - 10,
    expectedInstallationId: 'inst-1',
    expectedDeviceId: 'dev-1',
  });
  assert.equal(verified.plan_id, 'map-animator-pro-monthly');
  assert.equal(verified.features.pro_features.value, true);

  await assert.rejects(
    () =>
      verifyEntitlementJwt(token, [publicEntry], {
        nowSec: iat + 10,
        expectedInstallationId: 'other-inst',
      }),
    /installation_id mismatch/,
  );

  await assert.rejects(
    () =>
      verifyEntitlementJwt(token, [publicEntry], {
        nowSec: iat + 10,
        expectedDeviceId: 'other-dev',
      }),
    /device_id mismatch/,
  );
});

test('verifyEntitlementJwt rejects tampered payload, wrong kid, and expired token', async () => {
  const { privateKey, publicEntry } = await createTestKeys();
  const iat = 1_700_000_000;
  const exp = iat + PAID_ENTITLEMENT_MAX_TTL_SECONDS;
  const token = await signJwt(privateKey, publicEntry.kid, makeClaims(iat, exp));

  // Tampered payload
  const parts = token.split('.');
  const tamperedPayload = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ ...makeClaims(iat, exp), customer_id: 'cust-evil' })),
  );
  await assert.rejects(
    () => verifyEntitlementJwt(`${parts[0]}.${tamperedPayload}.${parts[2]}`, [publicEntry], { nowSec: iat + 10 }),
    /signature/,
  );

  // Unknown kid
  await assert.rejects(
    () => verifyEntitlementJwt(token, [{ ...publicEntry, kid: 'other-kid' }], { nowSec: iat + 10 }),
    /Unknown entitlement signing key/,
  );

  // Expired past 300s clock skew
  await assert.rejects(
    () =>
      verifyEntitlementJwt(token, [publicEntry], {
        nowSec: exp + ENTITLEMENT_CLOCK_SKEW_SECONDS,
      }),
    /expired/,
  );

  // Free plan exceeding 24h max TTL is rejected
  const overTtlToken = await signJwt(
    privateKey,
    publicEntry.kid,
    makeClaims(iat, iat + FREE_ENTITLEMENT_MAX_TTL_SECONDS + 100, 'map-animator-free'),
  );
  await assert.rejects(
    () => verifyEntitlementJwt(overTtlToken, [publicEntry], { nowSec: iat + 10 }),
    /maximum allowed TTL/,
  );
});

test('evaluateAppAccess preserves existing free-tier and expiration behavior', () => {
  const active = evaluateAppAccess(Date.parse('2026-12-09T00:00:00.000Z'));
  assert.equal(active.isExpired, false);
  assert.equal(active.canCreateProject, true);
  assert.equal(active.canExportVideo, true);
  assert.equal(active.canCreateRoute, true);

  const expired = evaluateAppAccess(Date.parse('2027-03-28T00:00:00.000Z'));
  assert.equal(expired.isExpired, true);
  assert.equal(expired.canCreateProject, false);
});
