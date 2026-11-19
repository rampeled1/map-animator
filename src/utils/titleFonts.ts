import type {
  FontCategory,
  FontSource,
  TitleFontConfigEntry,
  TitleFontOption,
  TitleFontsConfig,
} from '../config/config.types.ts';
import { DEFAULT_TITLE_FONTS_CONFIG } from '../config/config.defaults.ts';
import { validateFontEntry, validateTitleFontsConfig } from '../config/config.schema.ts';
import { createConfigStore, resolveRuntimeConfigUrl } from '../config/configLoader.ts';

export type {
  FontCategory,
  FontSource,
  TitleFontConfigEntry,
  TitleFontOption,
  TitleFontsConfig,
};
export { DEFAULT_TITLE_FONTS_CONFIG, validateFontEntry, validateTitleFontsConfig };

export const DEFAULT_FONTS_CONFIG_URL = '/config/fonts.json';
const FONTS_CACHE_STORAGE_KEY = 'map_animator_title_fonts_config_v1';

const FONTS_DESCRIPTOR = {
  domain: 'fonts',
  schemaVersion: 1,
  defaultPath: DEFAULT_FONTS_CONFIG_URL,
  storageKey: FONTS_CACHE_STORAGE_KEY,
  defaultData: DEFAULT_TITLE_FONTS_CONFIG,
  validate: validateTitleFontsConfig,
  globalUrlKey: '__MAP_ANIMATOR_FONTS_CONFIG_URL__',
  envUrlKey: 'VITE_FONTS_CONFIG_URL',
};

export const titleFontsConfigStore = createConfigStore<TitleFontsConfig>(FONTS_DESCRIPTOR);

function getGenericFallback(category: FontCategory): string {
  switch (category) {
    case 'serif':
      return 'serif';
    case 'monospace':
      return 'monospace';
    case 'handwriting':
      return 'cursive';
    case 'display':
    case 'sans-serif':
    default:
      return 'sans-serif';
  }
}

export function formatFontFamilyCss(family: string, category: FontCategory): string {
  const safeFamily = family.replace(/["\\]/g, '').trim() || 'Plus Jakarta Sans';
  const generic = getGenericFallback(category);
  return `"${safeFamily}", ${generic}`;
}

export function toTitleFontOption(entry: TitleFontConfigEntry): TitleFontOption {
  const weightNum = entry.defaultWeight ?? entry.weights[entry.weights.length - 1] ?? 700;
  return {
    id: entry.id,
    label: entry.name,
    sample: entry.sample || entry.name,
    fontFamily: formatFontFamilyCss(entry.family, entry.category),
    weight: String(weightNum),
    license: entry.license || 'Custom',
    category: entry.category,
    weights: entry.weights,
    source: entry.source,
    enabled: entry.enabled,
  };
}

export function resolveFontsConfigUrl(overrideUrl?: string): string {
  return resolveRuntimeConfigUrl(FONTS_DESCRIPTOR, overrideUrl);
}

export function getTitleFontsConfig(): TitleFontsConfig {
  return titleFontsConfigStore.get();
}

export function setTitleFontsConfigForTesting(cfg: TitleFontsConfig): void {
  titleFontsConfigStore.setForTesting(cfg);
}

export function resetTitleFontsStateForTesting(): void {
  titleFontsConfigStore.resetForTesting();
  loadedFontKeys.clear();
  inFlightFontLoads.clear();
}

export function subscribeTitleFontsConfig(
  listener: (cfg: TitleFontsConfig) => void
): () => void {
  return titleFontsConfigStore.subscribe(listener);
}

export function getEnabledTitleFontOptions(
  cfg: TitleFontsConfig = titleFontsConfigStore.get()
): TitleFontOption[] {
  return cfg.fonts.filter((f) => f.enabled).map(toTitleFontOption);
}

export function getAllConfiguredTitleFontOptions(
  cfg: TitleFontsConfig = titleFontsConfigStore.get()
): TitleFontOption[] {
  return cfg.fonts.map(toTitleFontOption);
}

/**
 * Resolves a saved `titleFont` ID against the active configuration (including disabled entries
 * so existing projects keep their saved typography), then `DEFAULT_TITLE_FONTS_CONFIG`,
 * and finally falls back safely to the first enabled font without mutating project data.
 */
export function resolveTitleFontOption(
  fontId?: string,
  cfg: TitleFontsConfig = titleFontsConfigStore.get()
): TitleFontOption {
  if (fontId) {
    const inActive = cfg.fonts.find((f) => f.id === fontId);
    if (inActive) return toTitleFontOption(inActive);

    const inDefault = DEFAULT_TITLE_FONTS_CONFIG.fonts.find((f) => f.id === fontId);
    if (inDefault) return toTitleFontOption(inDefault);
  }

  const firstEnabled = cfg.fonts.find((f) => f.enabled);
  if (firstEnabled) return toTitleFontOption(firstEnabled);

  return toTitleFontOption(DEFAULT_TITLE_FONTS_CONFIG.fonts[0]);
}

// --- Font-Loading Service ---

const loadedFontKeys = new Set<string>();
const inFlightFontLoads = new Map<string, Promise<void>>();
const injectedStylesheetUrls = new Set<string>();

function getRequiredWeightsForEntry(entry: TitleFontConfigEntry): number[] {
  const defaultW = entry.defaultWeight ?? entry.weights[entry.weights.length - 1] ?? 700;
  const weights = new Set<number>([defaultW]);
  if (entry.weights.includes(600)) {
    weights.add(600);
  }
  return Array.from(weights).sort((a, b) => a - b);
}

function buildGoogleFontsUrl(entry: TitleFontConfigEntry, weights: number[]): string {
  const familyQuery =
    entry.source.type === 'google-fonts' && entry.source.familyQuery
      ? entry.source.familyQuery
      : entry.family.trim().replace(/\s+/g, '+');
  const wghtPart = weights.length > 0 ? `:wght@${weights.join(';')}` : '';
  return `https://fonts.googleapis.com/css2?family=${familyQuery}${wghtPart}&display=swap`;
}

function injectStylesheetOnce(url: string): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (injectedStylesheetUrls.has(url)) return Promise.resolve();

  const existing = document.querySelector(`link[rel="stylesheet"][href="${url}"]`);
  if (existing) {
    injectedStylesheetUrls.add(url);
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    const done = () => {
      injectedStylesheetUrls.add(url);
      resolve();
    };
    const timer = setTimeout(done, 4000);
    link.onload = () => {
      clearTimeout(timer);
      done();
    };
    link.onerror = () => {
      clearTimeout(timer);
      resolve();
    };
    document.head?.appendChild(link);
  });
}

async function loadFontFaceWoff2(
  entry: TitleFontConfigEntry,
  weights: number[]
): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !('fonts' in document)) {
    return;
  }
  if (entry.source.type !== 'woff2') return;

  for (const weight of weights) {
    const url = entry.source.urls?.[String(weight)] ?? entry.source.url;
    if (!url) continue;
    try {
      const face = new FontFace(entry.family, `url(${url})`, {
        weight: String(weight),
        style: 'normal',
      });
      const loaded = await face.load();
      document.fonts.add(loaded);
    } catch {
      // Non-fatal fallback on WOFF2 load failure
    }
  }
}

export async function ensureFontEntryLoaded(entry: TitleFontConfigEntry): Promise<void> {
  const weights = getRequiredWeightsForEntry(entry);
  const cacheKey = `${entry.id}:${entry.family}:${weights.join(',')}:${entry.source.type}`;
  if (loadedFontKeys.has(cacheKey)) return;

  const existingPromise = inFlightFontLoads.get(cacheKey);
  if (existingPromise) {
    await existingPromise;
    return;
  }

  const loadPromise = (async () => {
    try {
      if (entry.source.type === 'google-fonts') {
        await injectStylesheetOnce(buildGoogleFontsUrl(entry, weights));
      } else if (entry.source.type === 'css') {
        await injectStylesheetOnce(entry.source.url);
      } else if (entry.source.type === 'woff2') {
        await loadFontFaceWoff2(entry, weights);
      }

      if (typeof document !== 'undefined' && 'fonts' in document) {
        const familyCss = formatFontFamilyCss(entry.family, entry.category);
        await Promise.all(
          weights.map((w) =>
            document.fonts.load(`${w} 24px ${familyCss}`).catch(() => undefined)
          )
        );
        await document.fonts.ready.catch(() => undefined);
      }
      loadedFontKeys.add(cacheKey);
    } catch {
      // Non-fatal fallback
    } finally {
      inFlightFontLoads.delete(cacheKey);
    }
  })();

  inFlightFontLoads.set(cacheKey, loadPromise);
  await loadPromise;
}

export async function ensureTitleFontOptionLoaded(fontId?: string): Promise<void> {
  const cfg = titleFontsConfigStore.get();
  const entry =
    (fontId &&
      (cfg.fonts.find((f) => f.id === fontId) ||
        DEFAULT_TITLE_FONTS_CONFIG.fonts.find((f) => f.id === fontId))) ||
    cfg.fonts.find((f) => f.enabled) ||
    DEFAULT_TITLE_FONTS_CONFIG.fonts[0];

  if (!entry) return;
  await ensureFontEntryLoaded(entry);
}

/**
 * Loads the runtime font configuration via the shared `titleFontsConfigStore`,
 * caches the last valid configuration, and preloads enabled fonts only.
 */
export async function loadTitleFontsConfig(options?: {
  url?: string;
  forceReload?: boolean;
  preloadEnabled?: boolean;
}): Promise<TitleFontsConfig> {
  const loaded = await titleFontsConfigStore.load({
    url: options?.url,
    forceRefresh: options?.forceReload,
  });

  if (options?.preloadEnabled !== false && typeof document !== 'undefined') {
    for (const font of loaded.fonts) {
      if (font.enabled) {
        void ensureFontEntryLoaded(font);
      }
    }
  }

  return loaded;
}
