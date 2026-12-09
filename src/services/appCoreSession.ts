import { useEffect, useState } from 'react';
import { projectStorage } from '../utils/indexedDbStorage.ts';
import {
  APPCORE_PRODUCT_ID,
  APPCORE_VIDEO_METRIC_KEY,
  AppCoreApiError,
  AppCoreClient,
  resolveAppCoreApiUrl,
  verifyEntitlementJwt,
  type AppCoreCustomer,
  type AuthTokenResponse,
  type EntitlementTokenClaims,
  type PublicKeyRegistryEntry,
  type UsageStatusResponse,
} from './appCoreClient.ts';

export const APPCORE_TERMS_VERSION = '2026-12-01';
export const APPCORE_PRIVACY_POLICY_VERSION = '2026-12-01';

const KEY_INSTALLATION_ID = 'appcore_installation_id';
const KEY_INSTALLATION_TOKEN = 'appcore_installation_token';
const KEY_REFRESH_TOKEN = 'appcore_refresh_token';
const KEY_ENTITLEMENT_TOKEN = 'appcore_entitlement_token';
const KEY_ENTITLEMENT_KEYS = 'appcore_entitlement_keys';
const KEY_PENDING_USAGE = 'appcore_pending_usage_events';
const KEY_USAGE_CONFLICTS = 'appcore_usage_conflicts';

export interface PendingUsageEvent {
  customer_id: string;
  product_id: string;
  metric_key: string;
  quantity: number;
  idempotency_key: string;
  metadata?: Record<string, unknown>;
  created_at: number;
}

export interface UsageConflictDiagnostic {
  customer_id: string;
  idempotency_key: string;
  metric_key: string;
  message: string;
  occurred_at: number;
}

export interface AppCoreState {
  configured: boolean;
  initialized: boolean;
  installationId: string | null;
  customer: AppCoreCustomer | null;
  entitlement: EntitlementTokenClaims | null;
  usageStatus: UsageStatusResponse | null;
  usageConflictWarning: string | null;
  offline: boolean;
  error: string | null;
}

let accessTokenMemory: string | null = null;
let clientInstance: AppCoreClient | null = null;
let initInFlight: Promise<AppCoreState> | null = null;
let ensureInstallInFlight: Promise<{ installationId: string; installationToken: string }> | null = null;
let flushInFlight: Promise<void> | null = null;
let flushPendingAgain = false;
let onlineListenerRegistered = false;

let currentState: AppCoreState = {
  configured: false,
  initialized: false,
  installationId: null,
  customer: null,
  entitlement: null,
  usageStatus: null,
  usageConflictWarning: null,
  offline: false,
  error: null,
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setState(patch: Partial<AppCoreState>): void {
  currentState = { ...currentState, ...patch };
  notifyListeners();
}

export function getAppCoreState(): AppCoreState {
  return currentState;
}

export function getAppCoreAccessToken(): string | null {
  return accessTokenMemory;
}

export function getAppCoreClient(): AppCoreClient | null {
  if (clientInstance) return clientInstance;
  const url = resolveAppCoreApiUrl();
  if (!url) return null;
  clientInstance = new AppCoreClient(url);
  return clientInstance;
}

export function resetAppCoreSessionForTesting(clientOverride: AppCoreClient | null = null): void {
  accessTokenMemory = null;
  clientInstance = clientOverride;
  initInFlight = null;
  ensureInstallInFlight = null;
  flushInFlight = null;
  flushPendingAgain = false;
  currentState = {
    configured: Boolean(clientOverride),
    initialized: false,
    installationId: null,
    customer: null,
    entitlement: null,
    usageStatus: null,
    usageConflictWarning: null,
    offline: false,
    error: null,
  };
  notifyListeners();
}

function registerOnlineListener(): void {
  if (onlineListenerRegistered || typeof window === 'undefined') return;
  onlineListenerRegistered = true;
  window.addEventListener('online', () => {
    void flushPendingUsageEvents();
  });
}

async function readPendingQueue(): Promise<PendingUsageEvent[]> {
  const raw = await projectStorage.getDeviceValue<PendingUsageEvent[]>(KEY_PENDING_USAGE);
  return Array.isArray(raw) ? raw : [];
}

async function writePendingQueue(queue: PendingUsageEvent[]): Promise<void> {
  await projectStorage.setDeviceValue(KEY_PENDING_USAGE, queue);
}

async function recordConflictDiagnostic(entry: UsageConflictDiagnostic): Promise<void> {
  const existing = (await projectStorage.getDeviceValue<UsageConflictDiagnostic[]>(KEY_USAGE_CONFLICTS)) ?? [];
  const next = [...existing.slice(-19), entry];
  await projectStorage.setDeviceValue(KEY_USAGE_CONFLICTS, next);
  console.error('AppCore usage idempotency conflict:', entry);
  setState({ usageConflictWarning: entry.message });
}

function ensureInstallation(client: AppCoreClient): Promise<{
  installationId: string;
  installationToken: string;
}> {
  if (ensureInstallInFlight) return ensureInstallInFlight;

  ensureInstallInFlight = (async () => {
    const existingId = await projectStorage.getDeviceValue<string>(KEY_INSTALLATION_ID);
    const existingToken = await projectStorage.getDeviceValue<string>(KEY_INSTALLATION_TOKEN);
    if (existingId && existingToken) {
      return { installationId: existingId, installationToken: existingToken };
    }

    const deviceId = await projectStorage.getDeviceId();
    const reg = await client.registerInstallation({
      client_type: 'web',
      platform: 'web',
      platform_device_id: deviceId,
      accessToken: accessTokenMemory,
    });

    await projectStorage.setDeviceValue(KEY_INSTALLATION_ID, reg.installation_id);
    await projectStorage.setDeviceValue(KEY_INSTALLATION_TOKEN, reg.installation_token);
    return { installationId: reg.installation_id, installationToken: reg.installation_token };
  })().finally(() => {
    ensureInstallInFlight = null;
  });

  return ensureInstallInFlight;
}

async function rotateAccessToken(client: AppCoreClient): Promise<string | null> {
  const refreshToken = await projectStorage.getDeviceValue<string>(KEY_REFRESH_TOKEN);
  if (!refreshToken) return null;

  try {
    const refreshedAuth = await client.refresh(refreshToken);
    accessTokenMemory = refreshedAuth.access_token;
    await projectStorage.setDeviceValue(KEY_REFRESH_TOKEN, refreshedAuth.refresh_token);
    setState({ customer: refreshedAuth.customer });
    return accessTokenMemory;
  } catch (err) {
    if (err instanceof AppCoreApiError && (err.status === 401 || err.status === 403)) {
      accessTokenMemory = null;
      await projectStorage.setDeviceValue(KEY_REFRESH_TOKEN, null);
      setState({ customer: null, usageStatus: null });
      return null;
    }
    throw err;
  }
}

async function withAccessTokenRefresh<T>(
  client: AppCoreClient,
  fn: (accessToken: string) => Promise<T>,
): Promise<T | null> {
  const token = accessTokenMemory ?? (await rotateAccessToken(client));
  if (!token) return null;

  try {
    return await fn(token);
  } catch (err) {
    if (err instanceof AppCoreApiError && err.status === 401) {
      const rotated = await rotateAccessToken(client);
      if (!rotated) return null;
      return fn(rotated);
    }
    throw err;
  }
}

export async function refreshUsageStatus(): Promise<UsageStatusResponse | null> {
  const client = getAppCoreClient();
  if (!client || !currentState.customer) return null;

  const installationToken = await projectStorage.getDeviceValue<string>(KEY_INSTALLATION_TOKEN);
  try {
    const status = await withAccessTokenRefresh(client, (token) =>
      client.getUsageStatus(token, APPCORE_VIDEO_METRIC_KEY, installationToken),
    );
    if (status) {
      setState({ usageStatus: status });
    }
    return status;
  } catch {
    return null;
  }
}

export async function flushPendingUsageEvents(): Promise<void> {
  if (flushInFlight) {
    flushPendingAgain = true;
    return flushInFlight;
  }

  flushInFlight = (async () => {
    do {
      flushPendingAgain = false;
      const client = getAppCoreClient();
      const customerId = currentState.customer?.id;
      if (!client || !customerId) return;

      const queue = await readPendingQueue();
      const mine = queue.filter((ev) => ev.customer_id === customerId);
      if (mine.length === 0) return;

      const installationToken = await projectStorage.getDeviceValue<string>(KEY_INSTALLATION_TOKEN);

      for (const ev of mine) {
        if (currentState.customer?.id !== customerId) break;

        try {
          const res = await withAccessTokenRefresh(client, (token) =>
            client.reportUsageEvent(
              token,
              {
                metric_key: ev.metric_key,
                idempotency_key: ev.idempotency_key,
                quantity: ev.quantity,
                metadata: ev.metadata,
              },
              installationToken,
            ),
          );

          if (!res) break; // Unauthenticated / token cleared

          const latestQueue = await readPendingQueue();
          await writePendingQueue(
            latestQueue.filter(
              (item) =>
                !(item.customer_id === ev.customer_id && item.idempotency_key === ev.idempotency_key),
            ),
          );
          setState({ usageStatus: res, offline: false });
        } catch (err) {
          if (err instanceof AppCoreApiError) {
            if (err.status === 403 && err.code === 'QUOTA_EXCEEDED') {
              const latestQueue = await readPendingQueue();
              await writePendingQueue(
                latestQueue.filter(
                  (item) =>
                    !(
                      item.customer_id === ev.customer_id &&
                      item.idempotency_key === ev.idempotency_key
                    ),
                ),
              );
              await refreshUsageStatus();
              continue;
            }
            if (err.status === 409 && err.code === 'IDEMPOTENCY_CONFLICT') {
              const latestQueue = await readPendingQueue();
              await writePendingQueue(
                latestQueue.filter(
                  (item) =>
                    !(
                      item.customer_id === ev.customer_id &&
                      item.idempotency_key === ev.idempotency_key
                    ),
                ),
              );
              await recordConflictDiagnostic({
                customer_id: ev.customer_id,
                idempotency_key: ev.idempotency_key,
                metric_key: ev.metric_key,
                message: err.message,
                occurred_at: Date.now(),
              });
              continue;
            }
            if (err.status >= 500) {
              setState({ offline: true });
              break; // Retain for retry
            }
            // Other 4xx errors: stop pass without discarding unexpectedly
            break;
          }
          // Network error: retain event for retry
          setState({ offline: true });
          break;
        }
      }
    } while (flushPendingAgain);
  })().finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}

export async function recordCompletedVideoExport(input: {
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const client = getAppCoreClient();
  const customerId = currentState.customer?.id;
  if (!client || !currentState.configured || !customerId) {
    return;
  }

  const queue = await readPendingQueue();
  const alreadyQueued = queue.some(
    (item) => item.customer_id === customerId && item.idempotency_key === input.idempotencyKey,
  );
  if (!alreadyQueued) {
    const entry: PendingUsageEvent = {
      customer_id: customerId,
      product_id: APPCORE_PRODUCT_ID,
      metric_key: APPCORE_VIDEO_METRIC_KEY,
      quantity: 1,
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata,
      created_at: Date.now(),
    };
    const nextQueue = [...queue, entry];
    await writePendingQueue(nextQueue);
  }

  await flushPendingUsageEvents();
}

async function completeAuthSession(
  client: AppCoreClient,
  auth: AuthTokenResponse,
): Promise<AppCoreState> {
  const deviceId = await projectStorage.getDeviceId();
  const { installationId, installationToken } = await ensureInstallation(client);
  await client.bindInstallation(auth.access_token, installationToken);

  const [keysRes, entRes] = await Promise.all([
    client.getEntitlementKeys(),
    client.refreshEntitlement(auth.access_token, installationToken),
  ]);
  await projectStorage.setDeviceValue(KEY_ENTITLEMENT_KEYS, keysRes.keys);

  const claims = await verifyEntitlementJwt(entRes.entitlement_token, keysRes.keys, {
    expectedInstallationId: installationId,
    expectedDeviceId: deviceId,
  });

  accessTokenMemory = auth.access_token;
  await projectStorage.setDeviceValue(KEY_REFRESH_TOKEN, auth.refresh_token);
  await projectStorage.setDeviceValue(KEY_ENTITLEMENT_TOKEN, entRes.entitlement_token);

  setState({
    configured: true,
    initialized: true,
    installationId,
    customer: auth.customer,
    entitlement: claims,
    offline: false,
    error: null,
  });

  await flushPendingUsageEvents();
  await refreshUsageStatus();
  return currentState;
}

export function initializeAppCoreSession(): Promise<AppCoreState> {
  if (initInFlight) return initInFlight;

  initInFlight = (async () => {
    registerOnlineListener();

    let client: AppCoreClient | null = null;
    try {
      client = getAppCoreClient();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AppCore configuration error.';
      setState({ configured: false, initialized: true, error: msg });
      return currentState;
    }

    if (!client) {
      setState({ configured: false, initialized: true, error: null });
      return currentState;
    }

    setState({ configured: true, error: null });

    const deviceId = await projectStorage.getDeviceId();
    const cachedId = await projectStorage.getDeviceValue<string>(KEY_INSTALLATION_ID);
    const cachedToken = await projectStorage.getDeviceValue<string>(KEY_ENTITLEMENT_TOKEN);
    const cachedKeys = await projectStorage.getDeviceValue<PublicKeyRegistryEntry[]>(KEY_ENTITLEMENT_KEYS);

    let verifiedEntitlement: EntitlementTokenClaims | null = null;
    if (cachedId && cachedToken && cachedKeys && cachedKeys.length > 0) {
      try {
        verifiedEntitlement = await verifyEntitlementJwt(cachedToken, cachedKeys, {
          expectedInstallationId: cachedId,
          expectedDeviceId: deviceId,
        });
      } catch {
        verifiedEntitlement = null;
      }
    }

    setState({
      installationId: cachedId,
      entitlement: verifiedEntitlement,
    });

    try {
      const { installationId, installationToken } = await ensureInstallation(client);
      setState({ installationId, offline: false });

      const keysRes = await client.getEntitlementKeys();
      await projectStorage.setDeviceValue(KEY_ENTITLEMENT_KEYS, keysRes.keys);

      const entRes = await withAccessTokenRefresh(client, async (token) => {
        await client.bindInstallation(token, installationToken);
        return client.refreshEntitlement(token, installationToken);
      });

      if (entRes) {
        const claims = await verifyEntitlementJwt(entRes.entitlement_token, keysRes.keys, {
          expectedInstallationId: installationId,
          expectedDeviceId: deviceId,
        });
        await projectStorage.setDeviceValue(KEY_ENTITLEMENT_TOKEN, entRes.entitlement_token);
        setState({ entitlement: claims, initialized: true, offline: false });
        await flushPendingUsageEvents();
        await refreshUsageStatus();
        return currentState;
      }

      setState({ initialized: true, offline: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AppCore offline.';
      setState({ initialized: true, offline: true, error: msg });
    }

    return currentState;
  })().finally(() => {
    initInFlight = null;
  });

  return initInFlight;
}

export async function signInToAppCore(email: string, password: string): Promise<AppCoreState> {
  const client = getAppCoreClient();
  if (!client) {
    throw new Error('AppCore API URL is not configured.');
  }

  const auth = await client.login({ email, password });
  return completeAuthSession(client, auth);
}

export async function registerWithAppCore(input: {
  email: string;
  password: string;
  terms_version?: string;
  privacy_policy_version?: string;
  marketing_consent?: boolean;
}): Promise<AppCoreState> {
  const client = getAppCoreClient();
  if (!client) {
    throw new Error('AppCore API URL is not configured.');
  }

  const { installationToken } = await ensureInstallation(client);
  const auth = await client.register({
    email: input.email,
    password: input.password,
    terms_version: input.terms_version ?? APPCORE_TERMS_VERSION,
    privacy_policy_version: input.privacy_policy_version ?? APPCORE_PRIVACY_POLICY_VERSION,
    marketing_consent: input.marketing_consent,
    installationToken,
  });
  return completeAuthSession(client, auth);
}

export async function signOutOfAppCore(): Promise<void> {
  const client = getAppCoreClient();
  const refreshToken = await projectStorage.getDeviceValue<string>(KEY_REFRESH_TOKEN);
  const accessToken = accessTokenMemory;

  accessTokenMemory = null;
  await projectStorage.setDeviceValue(KEY_REFRESH_TOKEN, null);
  await projectStorage.setDeviceValue(KEY_ENTITLEMENT_TOKEN, null);
  // Preserve pending usage queue across sign-out so queued events stay scoped to their customer_id.
  setState({ customer: null, entitlement: null, usageStatus: null, usageConflictWarning: null });

  if (client && refreshToken) {
    await client.logout(refreshToken, accessToken).catch(() => {});
  }
}

export function useAppCoreState(): AppCoreState {
  const [state, setLocalState] = useState<AppCoreState>(currentState);
  useEffect(() => {
    const onChange = () => setLocalState(currentState);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);
  return state;
}
