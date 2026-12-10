export const APPCORE_PRODUCT_ID = 'map-animator';
export const APPCORE_VIDEO_METRIC_KEY = 'monthly_video_creations';
export const ENTITLEMENT_CLOCK_SKEW_SECONDS = 300;
export const FREE_ENTITLEMENT_MAX_TTL_SECONDS = 24 * 3600;
export const PAID_ENTITLEMENT_MAX_TTL_SECONDS = 7 * 86400;

export interface EntitlementFeatureClaim {
  value_type: 'boolean' | 'integer' | 'unlimited';
  value: boolean | number | null;
  reset_period?: string;
}

export interface EntitlementTokenClaims {
  jti: string;
  kid: string;
  product_id: string;
  customer_id: string | null;
  installation_id: string;
  device_id: string | null;
  license_id: string;
  plan_id: string;
  entitlement_version: number;
  features: Record<string, EntitlementFeatureClaim>;
  iat: number;
  exp: number;
}

export interface PublicKeyRegistryEntry {
  kid: string;
  alg: 'EdDSA';
  kty: 'OKP';
  crv: 'Ed25519';
  x: string;
  status: 'active' | 'verify_only';
}

export interface AppCoreCustomer {
  id: string;
  product_id: string;
  email: string | null;
  email_verified: boolean;
  status: string;
}

export interface AuthTokenResponse {
  customer: AppCoreCustomer;
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface RefreshTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  customer?: AppCoreCustomer;
}

export interface RegisterInstallationResponse {
  installation_id: string;
  installation_token: string;
  device_id: string | null;
}

export interface EntitlementRefreshResponse {
  entitlement_token: string;
  token_id: string;
  kid: string;
  entitlement_version: number;
  issued_at: number;
  expires_at: number;
  offline_grace_seconds: number;
  server_time_utc: number;
}

export interface UsageStatusResponse {
  product_id: string;
  metric_key: string;
  period_key: string;
  unlimited: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  server_time_utc: number;
}

export interface UsageEventResponse extends UsageStatusResponse {
  recorded: boolean;
  idempotent_replay: boolean;
  event_id: string;
}

export class AppCoreApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppCoreApiError';
    this.status = status;
    this.code = code;
  }
}

export interface AppCoreUrlOptions {
  rawUrl?: string;
  isProd?: boolean;
}

export function resolveAppCoreApiUrl(options: AppCoreUrlOptions = {}): string | null {
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
  const raw =
    options.rawUrl ??
    (typeof metaEnv?.VITE_APPCORE_API_URL === 'string' ? metaEnv.VITE_APPCORE_API_URL : undefined);
  const isProd = options.isProd ?? Boolean(metaEnv?.PROD);
  const trimmed = raw?.trim();

  if (!trimmed) {
    if (isProd) {
      throw new Error('VITE_APPCORE_API_URL must be configured in production builds.');
    }
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('VITE_APPCORE_API_URL must be a valid URL.');
  }

  if (isProd && parsed.protocol !== 'https:') {
    throw new Error('VITE_APPCORE_API_URL must use HTTPS in production builds.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('VITE_APPCORE_API_URL must use HTTP or HTTPS.');
  }

  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64UrlDecode(str: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(str) || str.length % 4 === 1) {
    throw new Error('Invalid base64url encoding.');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function inferMaxLifetimeSeconds(planId: string): number {
  return planId === 'free' || planId.endsWith('-free')
    ? FREE_ENTITLEMENT_MAX_TTL_SECONDS
    : PAID_ENTITLEMENT_MAX_TTL_SECONDS;
}

export async function verifyEntitlementJwt(
  token: string,
  keys: PublicKeyRegistryEntry[],
  options: {
    nowSec?: number;
    productId?: string;
    expectedInstallationId?: string;
    expectedDeviceId?: string;
  } = {},
): Promise<EntitlementTokenClaims> {
  if (!isNonEmptyString(token)) {
    throw new Error('Entitlement token is empty.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Entitlement token must be a compact JWT.');
  }
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];

  const header = JSON.parse(textDecoder.decode(base64UrlDecode(headerB64))) as unknown;
  if (!isPlainObject(header) || header.alg !== 'EdDSA' || header.typ !== 'JWT' || !isNonEmptyString(header.kid)) {
    throw new Error('Invalid entitlement token header.');
  }

  const keyEntry = keys.find((k) => k.kid === header.kid && k.alg === 'EdDSA' && k.crv === 'Ed25519');
  if (!keyEntry) {
    throw new Error(`Unknown entitlement signing key id: ${header.kid}`);
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'OKP', crv: 'Ed25519', x: keyEntry.x },
    { name: 'Ed25519' },
    false,
    ['verify'],
  );

  const signingInput = textEncoder.encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlDecode(sigB64);
  const validSig = await crypto.subtle.verify('Ed25519', cryptoKey, signature, signingInput);
  if (!validSig) {
    throw new Error('Invalid entitlement token signature.');
  }

  const claims = JSON.parse(textDecoder.decode(base64UrlDecode(payloadB64))) as unknown;
  if (!isPlainObject(claims)) {
    throw new Error('Entitlement token payload must be a JSON object.');
  }

  const expectedProductId = options.productId ?? APPCORE_PRODUCT_ID;
  if (
    !isNonEmptyString(claims.jti) ||
    !isNonEmptyString(claims.kid) ||
    claims.kid !== header.kid ||
    claims.product_id !== expectedProductId ||
    !isNonEmptyString(claims.installation_id) ||
    !isNonEmptyString(claims.license_id) ||
    !isNonEmptyString(claims.plan_id)
  ) {
    throw new Error('Entitlement token missing required claims or product_id mismatch.');
  }

  if (claims.customer_id !== null && !isNonEmptyString(claims.customer_id)) {
    throw new Error('Invalid customer_id claim.');
  }
  if (claims.device_id !== null && !isNonEmptyString(claims.device_id)) {
    throw new Error('Invalid device_id claim.');
  }
  if (options.expectedInstallationId && claims.installation_id !== options.expectedInstallationId) {
    throw new Error('Entitlement token installation_id mismatch.');
  }
  if (
    options.expectedDeviceId &&
    claims.device_id !== null &&
    claims.device_id !== options.expectedDeviceId
  ) {
    throw new Error('Entitlement token device_id mismatch.');
  }
  if (typeof claims.entitlement_version !== 'number' || !Number.isInteger(claims.entitlement_version) || claims.entitlement_version < 0) {
    throw new Error('Invalid entitlement_version claim.');
  }
  if (!isPlainObject(claims.features)) {
    throw new Error('Invalid features claim.');
  }

  if (typeof claims.iat !== 'number' || !Number.isInteger(claims.iat) || claims.iat <= 0 ||
      typeof claims.exp !== 'number' || !Number.isInteger(claims.exp) || claims.exp <= 0) {
    throw new Error('Entitlement token iat and exp must be valid Unix epoch seconds.');
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const maxLifetime = inferMaxLifetimeSeconds(claims.plan_id);

  if (claims.iat > nowSec + ENTITLEMENT_CLOCK_SKEW_SECONDS) {
    throw new Error('Entitlement token iat is in the future.');
  }
  if (claims.exp <= claims.iat) {
    throw new Error('Entitlement token exp must be greater than iat.');
  }
  if (claims.exp - claims.iat > maxLifetime) {
    throw new Error('Entitlement token lifetime exceeds maximum allowed TTL.');
  }
  if (claims.exp <= nowSec - ENTITLEMENT_CLOCK_SKEW_SECONDS) {
    throw new Error('Entitlement token has expired.');
  }

  return claims as unknown as EntitlementTokenClaims;
}

export class AppCoreClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(
    method: string,
    path: string,
    options: {
      body?: unknown;
      accessToken?: string | null;
      installationToken?: string | null;
    } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.accessToken) {
      headers['Authorization'] = `Bearer ${options.accessToken}`;
    }
    if (options.installationToken) {
      headers['X-Installation-Token'] = options.installationToken;
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = {};
      }
    }

    if (!res.ok) {
      const errObj = (parsed.error ?? parsed) as { code?: string; message?: string };
      throw new AppCoreApiError(
        res.status,
        typeof errObj.code === 'string' ? errObj.code : `HTTP_${res.status}`,
        typeof errObj.message === 'string' ? errObj.message : `AppCore request failed (${res.status}).`,
      );
    }

    return parsed as T;
  }

  registerInstallation(input: {
    client_type: 'web' | 'desktop' | 'mobile';
    platform: 'web' | 'macos' | 'windows' | 'linux' | 'ios' | 'android';
    app_version?: string;
    platform_device_id?: string;
    accessToken?: string | null;
  }): Promise<RegisterInstallationResponse> {
    const { accessToken, ...rest } = input;
    return this.request('POST', '/api/v1/installations/register', {
      body: { product_id: APPCORE_PRODUCT_ID, ...rest },
      accessToken,
    });
  }

  bindInstallation(accessToken: string, installationToken: string): Promise<{ bound: boolean; installation_id: string }> {
    return this.request('POST', '/api/v1/installations/bind', {
      body: { product_id: APPCORE_PRODUCT_ID },
      accessToken,
      installationToken,
    });
  }

  register(input: {
    email: string;
    password: string;
    terms_version: string;
    privacy_policy_version: string;
    marketing_consent?: boolean;
    installationToken?: string | null;
  }): Promise<AuthTokenResponse> {
    const { installationToken, ...rest } = input;
    return this.request('POST', '/api/v1/auth/register', {
      body: {
        product_id: APPCORE_PRODUCT_ID,
        terms_accepted: true,
        privacy_policy_acknowledged: true,
        ...rest,
      },
      installationToken,
    });
  }

  login(input: { email: string; password: string }): Promise<AuthTokenResponse> {
    return this.request('POST', '/api/v1/auth/login', {
      body: { product_id: APPCORE_PRODUCT_ID, ...input },
    });
  }

  refresh(refreshToken: string): Promise<RefreshTokenResponse> {
    return this.request('POST', '/api/v1/auth/refresh', {
      body: { product_id: APPCORE_PRODUCT_ID, refresh_token: refreshToken },
    });
  }

  logout(refreshToken: string, accessToken?: string | null): Promise<{ ok: boolean }> {
    return this.request('POST', '/api/v1/auth/logout', {
      body: { product_id: APPCORE_PRODUCT_ID, refresh_token: refreshToken },
      accessToken,
    });
  }

  getEntitlementKeys(): Promise<{ keys: PublicKeyRegistryEntry[]; server_time_utc: number }> {
    return this.request('GET', '/api/v1/entitlements/keys');
  }

  refreshEntitlement(accessToken: string, installationToken: string): Promise<EntitlementRefreshResponse> {
    return this.request('POST', '/api/v1/entitlements/refresh', {
      body: { product_id: APPCORE_PRODUCT_ID },
      accessToken,
      installationToken,
    });
  }

  getUsageStatus(
    accessToken: string,
    metricKey: string = APPCORE_VIDEO_METRIC_KEY,
    installationToken?: string | null,
  ): Promise<UsageStatusResponse> {
    const params = new URLSearchParams({
      product_id: APPCORE_PRODUCT_ID,
      metric_key: metricKey,
    });
    return this.request('GET', `/api/v1/usage/status?${params.toString()}`, {
      accessToken,
      installationToken,
    });
  }

  reportUsageEvent(
    accessToken: string,
    input: {
      metric_key: string;
      idempotency_key: string;
      quantity: number;
      metadata?: Record<string, unknown>;
    },
    installationToken?: string | null,
  ): Promise<UsageEventResponse> {
    return this.request('POST', '/api/v1/usage/events', {
      body: {
        product_id: APPCORE_PRODUCT_ID,
        ...input,
      },
      accessToken,
      installationToken,
    });
  }
}
