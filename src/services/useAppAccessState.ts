import { useAppConfig } from '../config/appConfig.ts';
import { getAppAccessState, type AppAccessState } from './appAccessService.ts';

/**
 * React hook returning the centralized application access state
 * paired with the runtime-configured HTTPS updateUrl from app.json.
 */
export function useAppAccessState(): AppAccessState {
  const appConfig = useAppConfig();
  return getAppAccessState(appConfig?.updateUrl);
}
