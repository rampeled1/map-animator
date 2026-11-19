import { useEffect, useState } from 'react';
import type {
  AspectShowcaseItem,
  FeatureCard,
  HowItWorksStep,
  NavItem,
  WebsiteConfig,
  WhyReason,
} from '../config/config.types.ts';
import { DEFAULT_WEBSITE_CONFIG } from '../config/config.defaults.ts';
import { validateWebsiteConfig } from '../config/config.schema.ts';
import { createConfigStore, resolveRuntimeConfigUrl } from '../config/configLoader.ts';
import type { RuntimeConfigDescriptor } from '../config/config.types.ts';

export type {
  AspectShowcaseItem,
  FeatureCard,
  HowItWorksStep,
  NavItem,
  WebsiteConfig,
  WhyReason,
};

export const DEFAULT_WEBSITE_CONFIG_URL = '/config/website.json';
const WEBSITE_CACHE_STORAGE_KEY = 'map_animator_website_config_v1';

const WEBSITE_CONFIG_DESCRIPTOR: RuntimeConfigDescriptor<WebsiteConfig> = {
  domain: 'website',
  schemaVersion: 1,
  defaultPath: DEFAULT_WEBSITE_CONFIG_URL,
  storageKey: WEBSITE_CACHE_STORAGE_KEY,
  defaultData: DEFAULT_WEBSITE_CONFIG,
  validate: validateWebsiteConfig,
  globalUrlKey: '__MAP_ANIMATOR_WEBSITE_CONFIG_URL__',
  envUrlKey: 'VITE_WEBSITE_CONFIG_URL',
};

export const websiteConfigStore = createConfigStore<WebsiteConfig>(WEBSITE_CONFIG_DESCRIPTOR);

export const MARKETING_CONTENT: WebsiteConfig = DEFAULT_WEBSITE_CONFIG;

const successfulWebsiteUrls = new Set<string>();
const inFlightWebsiteLoads = new Map<string, Promise<WebsiteConfig>>();

export function getWebsiteConfig(): WebsiteConfig {
  return websiteConfigStore.get();
}

export function loadWebsiteConfig(options?: {
  url?: string;
  forceRefresh?: boolean;
}): Promise<WebsiteConfig> {
  return websiteConfigStore.load(options);
}

/**
 * Ensures website configuration for the currently resolved runtime URL is loaded
 * once per successful URL per session, deduplicating concurrent calls and
 * React Strict Mode double-mounts while allowing retries after failures and
 * independent loads when the resolved URL changes.
 */
export function ensureWebsiteConfigLoaded(options?: {
  url?: string;
  forceRefresh?: boolean;
}): Promise<WebsiteConfig> {
  const resolvedUrl = resolveRuntimeConfigUrl(WEBSITE_CONFIG_DESCRIPTOR, options?.url);
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!forceRefresh && successfulWebsiteUrls.has(resolvedUrl)) {
    return Promise.resolve(websiteConfigStore.get());
  }

  if (!forceRefresh) {
    const existing = inFlightWebsiteLoads.get(resolvedUrl);
    if (existing) {
      return existing;
    }
  }

  const beforeMeta = websiteConfigStore.getCacheMetadata();
  const hasOtherInFlightUrl =
    inFlightWebsiteLoads.size > 0 && !inFlightWebsiteLoads.has(resolvedUrl);

  const run = websiteConfigStore
    .load({
      url: resolvedUrl,
      forceRefresh: forceRefresh || hasOtherInFlightUrl,
    })
    .then((config) => {
      const afterMeta = websiteConfigStore.getCacheMetadata();
      const didSucceed =
        afterMeta !== null &&
        (beforeMeta === null ||
          afterMeta.fetchedAt > beforeMeta.fetchedAt ||
          afterMeta.etag !== beforeMeta.etag ||
          afterMeta.lastModified !== beforeMeta.lastModified);

      if (didSucceed) {
        successfulWebsiteUrls.add(resolvedUrl);
      }
      return config;
    })
    .finally(() => {
      if (inFlightWebsiteLoads.get(resolvedUrl) === run) {
        inFlightWebsiteLoads.delete(resolvedUrl);
      }
    });

  inFlightWebsiteLoads.set(resolvedUrl, run);
  return run;
}

export function resetWebsiteConfigStateForTesting(): void {
  successfulWebsiteUrls.clear();
  inFlightWebsiteLoads.clear();
  websiteConfigStore.resetForTesting();
}

/**
 * Non-blocking React hook that returns the cached/default WebsiteConfig immediately
 * and updates seamlessly when remote configuration is loaded.
 */
export function useWebsiteConfig(): WebsiteConfig {
  const [config, setConfig] = useState<WebsiteConfig>(() => websiteConfigStore.get());

  useEffect(() => {
    setConfig(websiteConfigStore.get());
    return websiteConfigStore.subscribe(setConfig);
  }, []);

  return config;
}
