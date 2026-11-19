export type FontCategory =
  | 'sans-serif'
  | 'serif'
  | 'display'
  | 'handwriting'
  | 'monospace'
  | (string & {});

export type FontSource =
  | { type: 'google-fonts'; familyQuery?: string }
  | { type: 'woff2'; url?: string; urls?: Record<string, string> }
  | { type: 'css'; url: string }
  | { type: 'system' };

export interface TitleFontConfigEntry {
  id: string;
  name: string;
  family: string;
  category: FontCategory;
  sample?: string;
  weights: number[];
  defaultWeight?: number;
  license?: string;
  source: FontSource;
  enabled: boolean;
}

export interface TitleFontsConfig {
  schemaVersion: 1;
  fonts: TitleFontConfigEntry[];
}

export interface TitleFontOption {
  id: string;
  label: string;
  sample: string;
  fontFamily: string;
  weight: string;
  license: string;
  category: FontCategory;
  weights: number[];
  source: FontSource;
  enabled: boolean;
}

export const DEFAULT_FONTS_CONFIG_URL = '/config/fonts.json';
const FONTS_CACHE_STORAGE_KEY = 'map_animator_title_fonts_config_v1';

export const DEFAULT_TITLE_FONTS_CONFIG: TitleFontsConfig = {
  schemaVersion: 1,
  fonts: [
    {
      id: 'jakarta',
      name: 'Plus Jakarta Sans',
      family: 'Plus Jakarta Sans',
      category: 'sans-serif',
      sample: 'Modern Travel',
      weights: [600, 700, 800],
      defaultWeight: 800,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'inter',
      name: 'Inter',
      family: 'Inter',
      category: 'sans-serif',
      sample: 'Clean Editorial',
      weights: [400, 500, 600, 700],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'bebas',
      name: 'Bebas Neue',
      family: 'Bebas Neue',
      category: 'display',
      sample: 'CINEMATIC TITLE',
      weights: [400],
      defaultWeight: 400,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'playfair',
      name: 'Playfair Display',
      family: 'Playfair Display',
      category: 'serif',
      sample: 'Classic Journey',
      weights: [600, 700, 800],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'caveat',
      name: 'Caveat',
      family: 'Caveat',
      category: 'handwriting',
      sample: 'Handwritten Note',
      weights: [600, 700],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'jetbrains',
      name: 'JetBrains Mono',
      family: 'JetBrains Mono',
      category: 'monospace',
      sample: 'EXPEDITION 01',
      weights: [500, 700],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
  ],
};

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

function isSafeHttpOrRelativeUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function validateFontSource(rawSource: unknown): FontSource | null {
  if (!rawSource || typeof rawSource !== 'object') return null;
  const src = rawSource as Record<string, unknown>;
  switch (src.type) {
    case 'google-fonts':
      return {
        type: 'google-fonts',
        ...(typeof src.familyQuery === 'string' && src.familyQuery.trim()
          ? { familyQuery: src.familyQuery.trim() }
          : {}),
      };
    case 'system':
      return { type: 'system' };
    case 'css':
      if (!isSafeHttpOrRelativeUrl(src.url)) return null;
      return { type: 'css', url: src.url.trim() };
    case 'woff2': {
      const hasSingleUrl = isSafeHttpOrRelativeUrl(src.url);
      let validUrls: Record<string, string> | undefined;
      if (src.urls && typeof src.urls === 'object' && !Array.isArray(src.urls)) {
        const entries = Object.entries(src.urls as Record<string, unknown>).filter(([, u]) =>
          isSafeHttpOrRelativeUrl(u)
        );
        if (entries.length > 0) {
          validUrls = Object.fromEntries(
            entries.map(([w, u]) => [w, (u as string).trim()])
          );
        }
      }
      if (!hasSingleUrl && !validUrls) return null;
      return {
        type: 'woff2',
        ...(hasSingleUrl ? { url: (src.url as string).trim() } : {}),
        ...(validUrls ? { urls: validUrls } : {}),
      };
    }
    default:
      return null;
  }
}

export function validateFontEntry(raw: unknown): TitleFontConfigEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (typeof obj.family !== 'string' || !obj.family.trim()) return null;
  if (typeof obj.enabled !== 'boolean') return null;

  const source = validateFontSource(obj.source);
  if (!source) return null;

  const rawWeights = Array.isArray(obj.weights) ? obj.weights : [400];
  const weights = Array.from(
    new Set(
      rawWeights
        .map((w) => (typeof w === 'number' ? Math.round(w) : Number(w)))
        .filter((w) => Number.isFinite(w) && w >= 100 && w <= 900)
    )
  ).sort((a, b) => a - b);

  if (weights.length === 0) return null;

  const category =
    typeof obj.category === 'string' && obj.category.trim()
      ? obj.category.trim()
      : 'sans-serif';

  const rawDefaultWeight =
    typeof obj.defaultWeight === 'number' && Number.isFinite(obj.defaultWeight)
      ? Math.round(obj.defaultWeight)
      : undefined;
  const defaultWeight =
    rawDefaultWeight && weights.includes(rawDefaultWeight)
      ? rawDefaultWeight
      : weights[weights.length - 1];

  return {
    id: obj.id.trim(),
    name: obj.name.trim(),
    family: obj.family.trim(),
    category,
    sample:
      typeof obj.sample === 'string' && obj.sample.trim()
        ? obj.sample.trim()
        : obj.name.trim(),
    weights,
    defaultWeight,
    license:
      typeof obj.license === 'string' && obj.license.trim()
        ? obj.license.trim()
        : 'Custom',
    source,
    enabled: obj.enabled,
  };
}

/**
 * Validates raw JSON into a `TitleFontsConfig`, ignoring individual invalid entries
 * and returning `null` only if the root structure is invalid or yields zero valid fonts.
 */
export function validateTitleFontsConfig(raw: unknown): TitleFontsConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return null;
  if (!Array.isArray(obj.fonts)) return null;

  const seenIds = new Set<string>();
  const validFonts: TitleFontConfigEntry[] = [];
  for (const item of obj.fonts) {
    const entry = validateFontEntry(item);
    if (!entry || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    validFonts.push(entry);
  }

  if (validFonts.length === 0) return null;
  return {
    schemaVersion: 1,
    fonts: validFonts,
  };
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

function readCachedStorageConfig(): TitleFontsConfig | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(FONTS_CACHE_STORAGE_KEY);
    if (!raw) return null;
    return validateTitleFontsConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCachedStorageConfig(cfg: TitleFontsConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FONTS_CACHE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

let activeFontsConfig: TitleFontsConfig =
  readCachedStorageConfig() || DEFAULT_TITLE_FONTS_CONFIG;
let activeLoadPromise: Promise<TitleFontsConfig> | null = null;
const configListeners = new Set<(cfg: TitleFontsConfig) => void>();

export function resolveFontsConfigUrl(overrideUrl?: string): string {
  if (overrideUrl && overrideUrl.trim()) return overrideUrl.trim();
  if (typeof globalThis !== 'undefined') {
    const winOverride = (globalThis as Record<string, unknown>).__MAP_ANIMATOR_FONTS_CONFIG_URL__;
    if (typeof winOverride === 'string' && winOverride.trim()) {
      return winOverride.trim();
    }
  }
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_FONTS_CONFIG_URL;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  return DEFAULT_FONTS_CONFIG_URL;
}

export function getTitleFontsConfig(): TitleFontsConfig {
  return activeFontsConfig;
}

export function setTitleFontsConfigForTesting(cfg: TitleFontsConfig): void {
  activeFontsConfig = cfg;
  for (const listener of configListeners) listener(activeFontsConfig);
}

export function resetTitleFontsStateForTesting(): void {
  activeFontsConfig = DEFAULT_TITLE_FONTS_CONFIG;
  activeLoadPromise = null;
  loadedFontKeys.clear();
  inFlightFontLoads.clear();
}

export function subscribeTitleFontsConfig(
  listener: (cfg: TitleFontsConfig) => void
): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

export function getEnabledTitleFontOptions(
  cfg: TitleFontsConfig = activeFontsConfig
): TitleFontOption[] {
  return cfg.fonts.filter((f) => f.enabled).map(toTitleFontOption);
}

export function getAllConfiguredTitleFontOptions(
  cfg: TitleFontsConfig = activeFontsConfig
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
  cfg: TitleFontsConfig = activeFontsConfig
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
  // Subtitle uses weight 600 when available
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
      resolve(); // Graceful non-fatal fallback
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
  const cfg = getTitleFontsConfig();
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
 * Loads the runtime font configuration from `url` without blocking UI rendering,
 * caches the last valid configuration, and preloads enabled fonts only.
 */
export async function loadTitleFontsConfig(options?: {
  url?: string;
  forceReload?: boolean;
  preloadEnabled?: boolean;
}): Promise<TitleFontsConfig> {
  if (activeLoadPromise && !options?.forceReload) {
    return activeLoadPromise;
  }

  const url = resolveFontsConfigUrl(options?.url);
  const run = (async () => {
    try {
      if (typeof fetch !== 'function') {
        return activeFontsConfig;
      }
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) {
        return activeFontsConfig;
      }
      const rawJson: unknown = await res.json();
      const validated = validateTitleFontsConfig(rawJson);
      if (!validated) {
        return activeFontsConfig;
      }
      activeFontsConfig = validated;
      writeCachedStorageConfig(validated);
      for (const listener of configListeners) {
        listener(activeFontsConfig);
      }
      if (options?.preloadEnabled !== false && typeof document !== 'undefined') {
        for (const font of validated.fonts) {
          if (font.enabled) {
            void ensureFontEntryLoaded(font);
          }
        }
      }
      return activeFontsConfig;
    } catch {
      // Network or parse failure: retain cached/default configuration gracefully
      return activeFontsConfig;
    } finally {
      activeLoadPromise = null;
    }
  })();

  activeLoadPromise = run;
  return run;
}
