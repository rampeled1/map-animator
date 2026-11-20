import { useEffect, useState } from 'react';
import type { AppConfig, RuntimeConfigDescriptor } from './config.types.ts';
import { DEFAULT_APP_CONFIG } from './config.defaults.ts';
import { validateAppConfig } from './config.schema.ts';
import { createConfigStore, resolveRuntimeConfigUrl } from './configLoader.ts';

export const DEFAULT_APP_CONFIG_URL = '/config/app.json';
const APP_CACHE_STORAGE_KEY = 'map_animator_app_config_v1';

export const APP_CONFIG_DESCRIPTOR: RuntimeConfigDescriptor<AppConfig> = {
  domain: 'app',
  schemaVersion: 1,
  defaultPath: DEFAULT_APP_CONFIG_URL,
  storageKey: APP_CACHE_STORAGE_KEY,
  defaultData: DEFAULT_APP_CONFIG,
  validate: validateAppConfig,
  globalUrlKey: '__MAP_ANIMATOR_APP_CONFIG_URL__',
  envUrlKey: 'VITE_APP_CONFIG_URL',
};

export const appConfigStore = createConfigStore<AppConfig>(APP_CONFIG_DESCRIPTOR);

const successfulAppUrls = new Set<string>();
const inFlightAppLoads = new Map<string, Promise<AppConfig>>();

export function getAppConfig(): AppConfig {
  return appConfigStore.get();
}

export function loadAppConfig(options?: {
  url?: string;
  forceRefresh?: boolean;
}): Promise<AppConfig> {
  const resolvedUrl = resolveRuntimeConfigUrl(APP_CONFIG_DESCRIPTOR, options?.url);
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!forceRefresh && successfulAppUrls.has(resolvedUrl)) {
    return Promise.resolve(appConfigStore.get());
  }

  if (!forceRefresh) {
    const existing = inFlightAppLoads.get(resolvedUrl);
    if (existing) {
      return existing;
    }
  }

  const beforeMeta = appConfigStore.getCacheMetadata();
  const hasOtherInFlightUrl =
    inFlightAppLoads.size > 0 && !inFlightAppLoads.has(resolvedUrl);

  const run = appConfigStore
    .load({
      url: resolvedUrl,
      forceRefresh: forceRefresh || hasOtherInFlightUrl,
    })
    .then((config) => {
      const afterMeta = appConfigStore.getCacheMetadata();
      const didSucceed =
        afterMeta !== null &&
        (beforeMeta === null ||
          afterMeta.fetchedAt > beforeMeta.fetchedAt ||
          afterMeta.etag !== beforeMeta.etag ||
          afterMeta.lastModified !== beforeMeta.lastModified);

      if (didSucceed) {
        successfulAppUrls.add(resolvedUrl);
      }
      return config;
    })
    .finally(() => {
      if (inFlightAppLoads.get(resolvedUrl) === run) {
        inFlightAppLoads.delete(resolvedUrl);
      }
    });

  inFlightAppLoads.set(resolvedUrl, run);
  return run;
}

export function resetAppConfigStateForTesting(): void {
  successfulAppUrls.clear();
  inFlightAppLoads.clear();
  appConfigStore.resetForTesting();
}

/**
 * Clamps a duration value to the configured minimum and maximum limits.
 * Handles non-finite values, rounding, and bound enforcement.
 */
export function clampCustomDuration(
  value: number,
  minSec: number = 5,
  maxSec: number = 300
): number {
  if (!Number.isFinite(value)) {
    return minSec;
  }
  return Math.max(minSec, Math.min(maxSec, Math.round(value)));
}

/**
 * Non-blocking React hook that returns the cached/default AppConfig immediately
 * and updates seamlessly when remote configuration is loaded.
 */
export function useAppConfig(): AppConfig {
  const [config, setConfig] = useState<AppConfig>(() => appConfigStore.get());

  useEffect(() => {
    setConfig(appConfigStore.get());
    return appConfigStore.subscribe(setConfig);
  }, []);

  return config;
}
