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
}

/**
 * Pure evaluation of application access state at a given UTC timestamp.
 * Designed so a future licensing mechanism can replace this decision
 * without modifying feature modules.
 */
export function evaluateAppAccess(
  nowMs: number,
  updateUrl?: string
): AppAccessState {
  const isExpired =
    Number.isFinite(nowMs) && nowMs >= APP_EXPIRATION_TIMESTAMP_MS;

  return {
    isExpired,
    canCreateProject: !isExpired,
    canExportVideo: !isExpired,
    canCreateRoute: !isExpired,
    ...(updateUrl ? { updateUrl } : {}),
  };
}

/**
 * Production access-state accessor using Date.now() exclusively.
 */
export function getAppAccessState(updateUrl?: string): AppAccessState {
  return evaluateAppAccess(Date.now(), updateUrl);
}
