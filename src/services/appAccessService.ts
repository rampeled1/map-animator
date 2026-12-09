import type { EntitlementTokenClaims } from './appCoreClient.ts';

export const APP_EXPIRATION_DATE_ISO = '2027-03-28T00:00:00.000Z';
export const APP_EXPIRATION_TIMESTAMP_MS = Date.parse(APP_EXPIRATION_DATE_ISO);

export const APP_EXPIRED_TITLE = 'Your version of Map Animator has expired.';
export const APP_EXPIRED_MESSAGE = 'Please update the application to continue.';

export interface AppAccessState {
  isExpired: boolean;
  canCreateProject: boolean;
  canExportVideo: boolean;
  canCreateRoute: boolean;
  updateUrl?: string;
  entitlement?: EntitlementTokenClaims | null;
}

/**
 * Pure evaluation of application access state at a given UTC timestamp.
 * Preserves existing expiration logic; entitlement is attached read-only
 * until licensing enforcement is explicitly activated.
 */
export function evaluateAppAccess(
  nowMs: number,
  updateUrl?: string,
  entitlement?: EntitlementTokenClaims | null
): AppAccessState {
  const isExpired =
    Number.isFinite(nowMs) && nowMs >= APP_EXPIRATION_TIMESTAMP_MS;

  return {
    isExpired,
    canCreateProject: !isExpired,
    canExportVideo: !isExpired,
    canCreateRoute: !isExpired,
    ...(updateUrl ? { updateUrl } : {}),
    ...(entitlement !== undefined ? { entitlement } : {}),
  };
}

/**
 * Production access-state accessor using Date.now() exclusively.
 */
export function getAppAccessState(
  updateUrl?: string,
  entitlement?: EntitlementTokenClaims | null
): AppAccessState {
  return evaluateAppAccess(Date.now(), updateUrl, entitlement);
}
