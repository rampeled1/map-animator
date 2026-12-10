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
  flushPendingUsageEvents,
  getAppCoreAccessToken,
  getAppCoreState,
  initializeAppCoreSession,
  recordCompletedVideoExport,
  registerWithAppCore,
  resetAppCoreSessionForTesting,
  signInToAppCore,
  signOutOfAppCore,
  type PendingUsageEvent,
  type StoredInstallation,
  type UsageConflictDiagnostic,
} from './appCoreSession.ts';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createEd25519Fixtures(installationId = 'inst-1') {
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
  const signForInstallation = async (instId: string) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const claims: EntitlementTokenClaims = {
      jti: `jti-${instId}`,
      kid: keyEntry.kid,
      product_id: 'map-animator',
      customer_id: 'cust-1',
      installation_id: instId,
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
    return `${h}.${p}.${toBase64Url(s)}`;
  };
  return { keyEntry, jwt: await signForInstallation(installationId), signForInstallation };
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
    if (url.includes('/api/v1/usage/status')) {
      return new Response(
        JSON.stringify({
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: 1,
          remaining: 3,
          server_time_utc: Date.now(),
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/v1/usage/events')) {
      return new Response(
        JSON.stringify({
          recorded: true,
          idempotent_replay: false,
          event_id: 'evt-1',
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: 1,
          remaining: 3,
          server_time_utc: Date.now(),
        }),
        { status: 201 },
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

test('usage reporting lifecycle: queue, retry, replay, 403, 409, 5xx, concurrent flush, and customer isolation', async () => {
  const mem = installInMemoryDeviceStore();
  const { keyEntry, jwt } = await createEd25519Fixtures();
  const origFetch = globalThis.fetch;

  let activeCustomerId = 'cust-1';
  let usageMode: 'ok' | 'replay' | 'quota' | 'conflict' | '500' | 'offline' = 'ok';
  let usedCount = 0;
  const submittedEvents: Array<{ customerId: string; idempotencyKey: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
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
    if (url.endsWith('/api/v1/auth/login')) {
      const email = String(body.email);
      activeCustomerId = email.startsWith('user2') ? 'cust-2' : 'cust-1';
      return new Response(
        JSON.stringify({
          customer: { id: activeCustomerId, product_id: 'map-animator', email, email_verified: true, status: 'active' },
          access_token: `acc-${activeCustomerId}`,
          refresh_token: `ref-${activeCustomerId}`,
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
    if (url.includes('/api/v1/usage/status')) {
      return new Response(
        JSON.stringify({
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: usedCount,
          remaining: Math.max(0, 4 - usedCount),
          server_time_utc: Date.now(),
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/v1/usage/events')) {
      if (usageMode === 'offline') throw new TypeError('Failed to fetch');
      if (usageMode === '500') {
        return new Response(JSON.stringify({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'Server error' } }), { status: 500 });
      }
      if (usageMode === 'quota') {
        usedCount = 4;
        return new Response(JSON.stringify({ error: { code: 'QUOTA_EXCEEDED', message: 'Quota exceeded' } }), { status: 403 });
      }
      if (usageMode === 'conflict') {
        return new Response(JSON.stringify({ error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Mismatch' } }), { status: 409 });
      }
      const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
      const cid = authHeader.includes('cust-2') ? 'cust-2' : 'cust-1';
      submittedEvents.push({ customerId: cid, idempotencyKey: String(body.idempotency_key) });
      if (usageMode === 'ok') usedCount += 1;
      return new Response(
        JSON.stringify({
          recorded: true,
          idempotent_replay: usageMode === 'replay',
          event_id: 'evt-1',
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: usedCount,
          remaining: Math.max(0, 4 - usedCount),
          server_time_utc: Date.now(),
        }),
        { status: usageMode === 'replay' ? 200 : 201 },
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));

    // 1. Unauthenticated export creates no usage event
    await recordCompletedVideoExport({ idempotencyKey: 'export:p1:s0' });
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[] | undefined)?.length ?? 0, 0);
    assert.equal(submittedEvents.length, 0);

    // 2. Sign in as user1 & verify usageStatus retrieval + successful export reporting
    await signInToAppCore('user1@example.com', 'password123');
    assert.equal(getAppCoreState().usageStatus?.used, 0);
    await recordCompletedVideoExport({ idempotencyKey: 'export:p1:s1', metadata: { aspect: '16:9' } });
    assert.equal(submittedEvents.length, 1);
    assert.equal(getAppCoreState().usageStatus?.used, 1);
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 0);

    // 3. Offline / 5xx retains event in queue; concurrent flush sends only once on recovery
    usageMode = 'offline';
    await recordCompletedVideoExport({ idempotencyKey: 'export:p1:s2' });
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 1);

    usageMode = '500';
    await flushPendingUsageEvents();
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 1);

    usageMode = 'replay';
    await Promise.all([flushPendingUsageEvents(), flushPendingUsageEvents()]);
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 0);
    assert.equal(submittedEvents.filter((e) => e.idempotencyKey === 'export:p1:s2').length, 1);

    // 4. Account switching preserves cust-1's pending events and isolates from cust-2
    usageMode = 'offline';
    await recordCompletedVideoExport({ idempotencyKey: 'export:p1:s3' });
    await signOutOfAppCore();
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 1);

    usageMode = 'ok';
    await signInToAppCore('user2@example.com', 'password123');
    assert.equal(submittedEvents.some((e) => e.idempotencyKey === 'export:p1:s3'), false);
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 1);

    // cust-1 signs back in and flushes their own queued event
    await signOutOfAppCore();
    await signInToAppCore('user1@example.com', 'password123');
    assert.equal(submittedEvents.some((e) => e.customerId === 'cust-1' && e.idempotencyKey === 'export:p1:s3'), true);
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 0);

    // 5. 403 QUOTA_EXCEEDED removes from queue and refreshes usageStatus
    usageMode = 'quota';
    await recordCompletedVideoExport({ idempotencyKey: 'export:p1:s4' });
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 0);
    assert.equal(getAppCoreState().usageStatus?.used, 4);

    // 6. 409 IDEMPOTENCY_CONFLICT removes from retry queue and stores diagnostic
    usageMode = 'conflict';
    await recordCompletedVideoExport({ idempotencyKey: 'export:p1:s5' });
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 0);
    const conflicts = mem.store.get('appcore_usage_conflicts') as UsageConflictDiagnostic[];
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0]?.idempotency_key, 'export:p1:s5');
    assert.equal(getAppCoreState().usageConflictWarning, 'Mismatch');

    // 7. Queue retains >100 offline events without silent truncation
    usageMode = 'offline';
    for (let i = 0; i < 105; i++) {
      await recordCompletedVideoExport({ idempotencyKey: `export:p1:bulk-${i}` });
    }
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 105);
  } finally {
    globalThis.fetch = origFetch;
    mem.restore();
    resetAppCoreSessionForTesting(null);
  }
});

test('customer-scoped installations: account switching, reuse, and legacy 409 recovery', async () => {
  const mem = installInMemoryDeviceStore();
  const { keyEntry, signForInstallation } = await createEd25519Fixtures();
  const origFetch = globalThis.fetch;

  let instCounter = 0;
  const instOwners = new Map<string, string | null>();
  const registerCalls: Array<{ customerId: string | null }> = [];
  const submittedEvents: Array<{ customerId: string; idempotencyKey: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const authHeader = headers.Authorization ?? '';
    const instTokenHeader = headers['X-Installation-Token'] ?? null;
    const authCust = authHeader.startsWith('Bearer acc-') ? authHeader.slice('Bearer acc-'.length) : null;

    if (url.endsWith('/api/v1/installations/register')) {
      instCounter += 1;
      const id = `inst-${instCounter}`;
      const tok = `tok-${id}`;
      instOwners.set(tok, authCust);
      registerCalls.push({ customerId: authCust });
      return new Response(
        JSON.stringify({ installation_id: id, installation_token: tok, device_id: 'dev-1' }),
        { status: 201 },
      );
    }
    if (url.endsWith('/api/v1/installations/bind')) {
      if (!instTokenHeader || !instOwners.has(instTokenHeader)) {
        return new Response(JSON.stringify({ error: { code: 'INVALID_INSTALLATION_TOKEN', message: 'Invalid' } }), { status: 401 });
      }
      const owner = instOwners.get(instTokenHeader);
      if (owner && owner !== authCust) {
        return new Response(
          JSON.stringify({ error: { code: 'INSTALLATION_ALREADY_BOUND', message: 'Installation is already bound to another customer.' } }),
          { status: 409 },
        );
      }
      instOwners.set(instTokenHeader, authCust);
      return new Response(
        JSON.stringify({ bound: true, installation_id: instTokenHeader.replace('tok-', '') }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/v1/auth/register')) {
      if (instTokenHeader && instOwners.get(instTokenHeader) && instOwners.get(instTokenHeader) !== 'cust-2') {
        return new Response(
          JSON.stringify({ error: { code: 'INSTALLATION_ALREADY_BOUND', message: 'Installation is already bound to another customer.' } }),
          { status: 409 },
        );
      }
      const email = String(body.email);
      const cid = email.startsWith('user2') ? 'cust-2' : 'cust-1';
      if (instTokenHeader) instOwners.set(instTokenHeader, cid);
      return new Response(
        JSON.stringify({
          customer: { id: cid, product_id: 'map-animator', email, email_verified: false, status: 'active' },
          access_token: `acc-${cid}`,
          refresh_token: `ref-${cid}`,
          expires_in: 900,
        }),
        { status: 201 },
      );
    }
    if (url.endsWith('/api/v1/auth/login')) {
      const email = String(body.email);
      const cid = email.startsWith('user2') ? 'cust-2' : 'cust-1';
      return new Response(
        JSON.stringify({
          customer: { id: cid, product_id: 'map-animator', email, email_verified: true, status: 'active' },
          access_token: `acc-${cid}`,
          refresh_token: `ref-${cid}`,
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
      const instId = (instTokenHeader ?? 'tok-inst-1').replace('tok-', '');
      const signed = await signForInstallation(instId);
      return new Response(
        JSON.stringify({
          entitlement_token: signed,
          token_id: `jti-${instId}`,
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
    if (url.includes('/api/v1/usage/status')) {
      return new Response(
        JSON.stringify({
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: 0,
          remaining: 4,
          server_time_utc: Date.now(),
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/v1/usage/events')) {
      submittedEvents.push({ customerId: authCust!, idempotencyKey: String(body.idempotency_key) });
      return new Response(
        JSON.stringify({
          recorded: true,
          idempotent_replay: false,
          event_id: 'evt-1',
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: 1,
          remaining: 3,
          server_time_utc: Date.now(),
        }),
        { status: 201 },
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));

    // 1. User A signs in -> gets inst-1, queues an offline-style pending event, signs out
    const stateA1 = await signInToAppCore('user1@example.com', 'password123');
    assert.equal(stateA1.installationId, 'inst-1');
    mem.store.set('appcore_pending_usage_events', [
      {
        customer_id: 'cust-1',
        product_id: 'map-animator',
        metric_key: 'monthly_video_creations',
        quantity: 1,
        idempotency_key: 'export:p1:a1',
        created_at: Date.now(),
      },
    ]);
    await signOutOfAppCore();
    assert.equal(getAppCoreState().installationId, null);

    // 2. User B registers on the same browser -> receives separate inst-2 (no 409!) and does NOT flush User A's event
    const stateB = await registerWithAppCore({ email: 'user2@example.com', password: 'password123' });
    assert.equal(stateB.installationId, 'inst-2');
    assert.equal(submittedEvents.length, 0);
    assert.equal((mem.store.get('appcore_pending_usage_events') as PendingUsageEvent[]).length, 1);
    await signOutOfAppCore();

    // 3. User A signs back in -> reuses inst-1 (no new register call!) and flushes User A's queued event
    const regCountBefore = registerCalls.length;
    const stateA2 = await signInToAppCore('user1@example.com', 'password123');
    assert.equal(stateA2.installationId, 'inst-1');
    assert.equal(registerCalls.length, regCountBefore);
    assert.equal(submittedEvents.length, 1);
    assert.equal(submittedEvents[0]?.customerId, 'cust-1');
    assert.equal(submittedEvents[0]?.idempotencyKey, 'export:p1:a1');
    await signOutOfAppCore();

    // 4. Repeated sign-in/sign-out for User B reuses inst-2 without creating extra installations
    const regCountBeforeB = registerCalls.length;
    const stateB2 = await signInToAppCore('user2@example.com', 'password123');
    assert.equal(stateB2.installationId, 'inst-2');
    assert.equal(registerCalls.length, regCountBeforeB);
    await signOutOfAppCore();

    // 5. Legacy global installation belonging to User A returns 409 for a new User C -> recovers with inst-3
    instOwners.set('tok-legacy-a', 'cust-1');
    mem.store.set('appcore_installation_id', 'legacy-a');
    mem.store.set('appcore_installation_token', 'tok-legacy-a');
    const byCust = mem.store.get('appcore_installations_by_customer') as Record<string, StoredInstallation>;
    delete byCust['cust-2'];
    mem.store.set('appcore_installations_by_customer', byCust);

    const stateBRecovered = await signInToAppCore('user2@example.com', 'password123');
    assert.equal(stateBRecovered.installationId, 'inst-3');
    assert.equal(mem.store.has('appcore_installation_token'), false);
    assert.equal(byCust['cust-1']?.installationId, 'inst-1');
  } finally {
    globalThis.fetch = origFetch;
    mem.restore();
    resetAppCoreSessionForTesting(null);
  }
});

test('token refresh & reload session restoration when /auth/refresh omits customer', async () => {
  const mem = installInMemoryDeviceStore();
  const { keyEntry, signForInstallation } = await createEd25519Fixtures();
  const origFetch = globalThis.fetch;

  const makeAccessJwt = (sub: string) => {
    const h = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
    const p = toBase64Url(new TextEncoder().encode(JSON.stringify({ sub, product_id: 'map-animator' })));
    return `${h}.${p}.sig`;
  };

  let refreshMode: 'valid' | 'invalid401' | 'mismatch_sub' = 'valid';
  let refreshCount = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const instToken = headers['X-Installation-Token'] ?? 'tok-inst-1';

    if (url.endsWith('/api/v1/installations/register')) {
      return new Response(
        JSON.stringify({ installation_id: 'inst-1', installation_token: 'tok-inst-1', device_id: 'dev-1' }),
        { status: 201 },
      );
    }
    if (url.endsWith('/api/v1/installations/bind')) {
      return new Response(JSON.stringify({ bound: true, installation_id: 'inst-1' }), { status: 200 });
    }
    if (url.endsWith('/api/v1/auth/login')) {
      const email = String(body.email);
      const cid = email.startsWith('user2') ? 'cust-2' : 'cust-1';
      return new Response(
        JSON.stringify({
          customer: { id: cid, product_id: 'map-animator', email, email_verified: true, status: 'active' },
          access_token: makeAccessJwt(cid),
          refresh_token: `ref-${cid}-0`,
          expires_in: 900,
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/v1/auth/refresh')) {
      if (refreshMode === 'invalid401') {
        return new Response(JSON.stringify({ error: { code: 'INVALID_CREDENTIALS', message: 'Revoked' } }), { status: 401 });
      }
      refreshCount += 1;
      const sub = refreshMode === 'mismatch_sub' ? 'cust-2' : 'cust-1';
      // Matches actual AppCore /api/v1/auth/refresh contract (no customer object)
      return new Response(
        JSON.stringify({
          access_token: makeAccessJwt(sub),
          refresh_token: `ref-${sub}-${refreshCount}`,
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
      const instId = instToken.replace('tok-', '');
      return new Response(
        JSON.stringify({
          entitlement_token: await signForInstallation(instId),
          token_id: `jti-${instId}`,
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
    if (url.includes('/api/v1/usage/status')) {
      return new Response(
        JSON.stringify({
          product_id: 'map-animator',
          metric_key: 'monthly_video_creations',
          period_key: '2026-12',
          unlimited: false,
          limit: 4,
          used: 2,
          remaining: 2,
          server_time_utc: Date.now(),
        }),
        { status: 200 },
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));

    // 1. Sign in as User A -> persists appcore_customer_profile
    await signInToAppCore('user1@example.com', 'password123');
    assert.equal((mem.store.get('appcore_customer_profile') as { id: string }).id, 'cust-1');

    // 2. Simulate page reload (in-memory state cleared, refresh_token + profile in IDB)
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));
    const reloaded1 = await initializeAppCoreSession();
    assert.equal(reloaded1.customer?.id, 'cust-1');
    assert.equal(reloaded1.customer?.email, 'user1@example.com');
    assert.equal(reloaded1.installationId, 'inst-1');
    assert.equal(reloaded1.entitlement?.plan_id, 'map-animator-free');
    assert.equal(reloaded1.usageStatus?.used, 2);
    assert.equal(mem.store.get('appcore_refresh_token'), 'ref-cust-1-1');

    // 3. Second consecutive reload with rotated refresh token
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));
    const reloaded2 = await initializeAppCoreSession();
    assert.equal(reloaded2.customer?.id, 'cust-1');
    assert.equal(mem.store.get('appcore_refresh_token'), 'ref-cust-1-2');

    // 4. Subject mismatch (User A profile vs User B token sub) fails safely without mixing profiles
    refreshMode = 'mismatch_sub';
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));
    const mismatched = await initializeAppCoreSession();
    assert.equal(mismatched.customer, null);
    assert.equal(mem.store.has('appcore_customer_profile'), false);
    assert.equal(mem.store.has('appcore_refresh_token'), false);

    // 5. Invalid refresh token (401) clears persisted customer profile
    refreshMode = 'valid';
    await signInToAppCore('user1@example.com', 'password123');
    refreshMode = 'invalid401';
    resetAppCoreSessionForTesting(new AppCoreClient('https://api.example.com'));
    const revoked = await initializeAppCoreSession();
    assert.equal(revoked.customer, null);
    assert.equal(mem.store.has('appcore_customer_profile'), false);

    // 6. Sign-out clears persisted customer profile
    refreshMode = 'valid';
    await signInToAppCore('user1@example.com', 'password123');
    assert.equal(mem.store.has('appcore_customer_profile'), true);
    await signOutOfAppCore();
    assert.equal(mem.store.has('appcore_customer_profile'), false);
  } finally {
    globalThis.fetch = origFetch;
    mem.restore();
    resetAppCoreSessionForTesting(null);
  }
});
