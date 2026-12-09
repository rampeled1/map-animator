import assert from 'node:assert/strict';
import test from 'node:test';
import { projectStorage } from '../utils/indexedDbStorage.ts';
import {
  AppCoreClient,
  FREE_ENTITLEMENT_MAX_TTL_SECONDS,
  type EntitlementTokenClaims,
  type PublicKeyRegistryEntry,
} from './appCoreClient.ts';
import {
  APPCORE_PRIVACY_POLICY_VERSION,
  APPCORE_TERMS_VERSION,
  getAppCoreAccessToken,
  getAppCoreState,
  initializeAppCoreSession,
  registerWithAppCore,
  resetAppCoreSessionForTesting,
  signInToAppCore,
  signOutOfAppCore,
} from './appCoreSession.ts';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createEd25519Fixtures() {
  const kp = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', kp.publicKey)) as { x: string };
  const keyEntry: PublicKeyRegistryEntry = {
    kid: 'ed25519-test-1',
    alg: 'EdDSA',
    kty: 'OKP',
    crv: 'Ed25519',
    x: jwk.x,
    status: 'active',
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const claims: EntitlementTokenClaims = {
    jti: 'jti-1',
    kid: keyEntry.kid,
    product_id: 'map-animator',
    customer_id: 'cust-1',
    installation_id: 'inst-1',
    device_id: 'dev-1',
    license_id: 'lic-1',
    plan_id: 'map-animator-free',
    entitlement_version: 1,
    features: { monthly_video_creations: { value_type: 'integer', value: 4, reset_period: 'utc_month' } },
    iat: nowSec - 5,
    exp: nowSec - 5 + FREE_ENTITLEMENT_MAX_TTL_SECONDS,
  };
  const enc = new TextEncoder();
  const h = toBase64Url(enc.encode(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid: keyEntry.kid })));
  const p = toBase64Url(enc.encode(JSON.stringify(claims)));
  const s = new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, enc.encode(`${h}.${p}`)));
  return { keyEntry, jwt: `${h}.${p}.${toBase64Url(s)}` };
}

function installInMemoryDeviceStore() {
  const store = new Map<string, unknown>();
  const origGetId = projectStorage.getDeviceId.bind(projectStorage);
  const origGetVal = projectStorage.getDeviceValue.bind(projectStorage);
  const origSetVal = projectStorage.setDeviceValue.bind(projectStorage);

  projectStorage.getDeviceId = async () => 'dev-1';
  projectStorage.getDeviceValue = async <T>(key: string) =>
    (store.has(key) ? (store.get(key) as T) : null);
  projectStorage.setDeviceValue = async <T>(key: string, value: T | null) => {
    if (value === null) store.delete(key);
    else store.set(key, value);
  };

  return {
    store,
    restore() {
      projectStorage.getDeviceId = origGetId;
      projectStorage.getDeviceValue = origGetVal;
      projectStorage.setDeviceValue = origSetVal;
    },
  };
}

test('initializeAppCoreSession handles unconfigured environment gracefully', async () => {
  const mem = installInMemoryDeviceStore();
  resetAppCoreSessionForTesting(null);
  try {
    const state = await initializeAppCoreSession();
    assert.equal(state.configured, false);
    assert.equal(state.initialized, true);
    assert.equal(state.error, null);
  } finally {
    mem.restore();
  }
});

test('registerWithAppCore, signInToAppCore, failed auth, signOutOfAppCore, and offline fallback', async () => {
  const mem = installInMemoryDeviceStore();
  const { keyEntry, jwt } = await createEd25519Fixtures();
  const origFetch = globalThis.fetch;

  let failAuth = false;
  let simulateOffline = false;
  let lastRegisterBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (simulateOffline) {
      throw new TypeError('Failed to fetch');
    }
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (url.endsWith('/api/v1/installations/register')) {
      return new Response(
        JSON.stringify({ installation_id: 'inst-1', installation_token: 'inst-tok-1', device_id: 'dev-1' }),
        { status: 201 },
      );
    }
    if (url.endsWith('/api/v1/installations/bind')) {
      return new Response(JSON.stringify({ bound: true, installation_id: 'inst-1' }), { status: 200 });
    }
    if (url.endsWith('/api/v1/auth/register')) {
      lastRegisterBody = body;
      return new Response(
        JSON.stringify({
          customer: { id: 'cust-1', product_id: 'map-animator', email: 'new@example.com', email_verified: false, status: 'active' },
          access_token: 'acc-reg-1',
          refresh_token: 'ref-reg-1',
          expires_in: 900,
        }),
        { status: 201 },
      );
    }
    if (url.endsWith('/api/v1/auth/login')) {
      if (failAuth) {
        return new Response(
          JSON.stringify({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } }),
          { status: 401 },
        );
      }
      return new Response(
        JSON.stringify({
          customer: { id: 'cust-1', product_id: 'map-animator', email: 'user@example.com', email_verified: true, status: 'active' },
          access_token: 'acc-login-1',
          refresh_token: 'ref-login-1',
          expires_in: 900,
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/v1/auth/logout')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.endsWith('/api/v1/entitlements/keys')) {
      return new Response(JSON.stringify({ keys: [keyEntry], server_time_utc: Date.now() }), { status: 200 });
    }
    if (url.endsWith('/api/v1/entitlements/refresh')) {
      return new Response(
        JSON.stringify({
          entitlement_token: jwt,
          token_id: 'jti-1',
          kid: keyEntry.kid,
          entitlement_version: 1,
          issued_at: Date.now(),
          expires_at: Date.now() + 86400_000,
          offline_grace_seconds: 604800,
          server_time_utc: Date.now(),
        }),
        { status: 200 },
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));

    // 1. Successful registration
    const regState = await registerWithAppCore({ email: 'new@example.com', password: 'password123' });
    assert.equal(regState.customer?.email, 'new@example.com');
    assert.equal(regState.entitlement?.plan_id, 'map-animator-free');
    assert.equal(getAppCoreAccessToken(), 'acc-reg-1');
    const capturedReg = lastRegisterBody as Record<string, unknown> | null;
    assert.equal(capturedReg?.terms_version, APPCORE_TERMS_VERSION);
    assert.equal(capturedReg?.privacy_policy_version, APPCORE_PRIVACY_POLICY_VERSION);

    // 2. Sign out clears tokens & state
    await signOutOfAppCore();
    assert.equal(getAppCoreState().customer, null);
    assert.equal(getAppCoreState().entitlement, null);
    assert.equal(getAppCoreAccessToken(), null);
    assert.equal(mem.store.has('appcore_refresh_token'), false);

    // 3. Failed auth throws and leaves state unauthenticated
    failAuth = true;
    await assert.rejects(() => signInToAppCore('user@example.com', 'wrong'), /Invalid email or password/);
    assert.equal(getAppCoreState().customer, null);

    // 4. Successful sign-in
    failAuth = false;
    const loginState = await signInToAppCore('user@example.com', 'password123');
    assert.equal(loginState.customer?.email, 'user@example.com');
    assert.equal(loginState.customer?.email_verified, true);
    assert.equal(getAppCoreAccessToken(), 'acc-login-1');

    // 5. Offline initialization preserves cached entitlement
    simulateOffline = true;
    const offlineState = await initializeAppCoreSession();
    assert.equal(offlineState.offline, true);
    assert.equal(offlineState.entitlement?.plan_id, 'map-animator-free');

    // 6. Partial failure (bindInstallation failure after login) does not persist tokens
    simulateOffline = false;
    await signOutOfAppCore();
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/api/v1/installations/bind')) {
        return new Response(
          JSON.stringify({ error: { code: 'INSTALLATION_LIMIT_REACHED', message: 'Limit reached.' } }),
          { status: 403 },
        );
      }
      return prevFetch(input, init);
    }) as typeof fetch;
    await assert.rejects(() => signInToAppCore('user@example.com', 'password123'), /Limit reached/);
    assert.equal(getAppCoreAccessToken(), null);
    assert.equal(mem.store.has('appcore_refresh_token'), false);
    assert.equal(getAppCoreState().customer, null);
  } finally {
    globalThis.fetch = origFetch;
    mem.restore();
    resetAppCoreSessionForTesting(null);
  }
});
