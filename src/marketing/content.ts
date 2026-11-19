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
import { createConfigStore } from '../config/configLoader.ts';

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

export const websiteConfigStore = createConfigStore<WebsiteConfig>({
  domain: 'website',
  schemaVersion: 1,
  defaultPath: DEFAULT_WEBSITE_CONFIG_URL,
  storageKey: WEBSITE_CACHE_STORAGE_KEY,
  defaultData: DEFAULT_WEBSITE_CONFIG,
  validate: validateWebsiteConfig,
  globalUrlKey: '__MAP_ANIMATOR_WEBSITE_CONFIG_URL__',
  envUrlKey: 'VITE_WEBSITE_CONFIG_URL',
});

export const MARKETING_CONTENT: WebsiteConfig = DEFAULT_WEBSITE_CONFIG;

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
 * Non-blocking React hook that returns the cached/default WebsiteConfig immediately
 * and updates seamlessly when remote configuration is loaded.
 */
export function useWebsiteConfig(): WebsiteConfig {
  const [config, setConfig] = useState<WebsiteConfig>(() => websiteConfigStore.get());

  useEffect(() => {
    const unsubscribe = websiteConfigStore.subscribe(setConfig);
    void websiteConfigStore.load();
    return unsubscribe;
  }, []);

  return config;
}
