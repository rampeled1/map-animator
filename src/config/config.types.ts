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

export interface NavItem {
  label: string;
  href: string;
}

export interface HowItWorksStep {
  number: string;
  title: string;
  description: string;
  badgeText: string;
}

export type FeatureIconName =
  | 'route'
  | 'transport'
  | 'layers'
  | 'mountain'
  | 'camera'
  | 'tag'
  | 'play'
  | 'aspect';

export interface FeatureCard {
  id: string;
  title: string;
  description: string;
  iconName: FeatureIconName;
}

export interface AspectShowcaseItem {
  ratio: '16:9' | '9:16' | '1:1';
  name: string;
  resolution: string;
  intendedFor: string;
}

export interface WhyReason {
  title: string;
  description: string;
}

export interface ResponsiveDeviceItem {
  name: string;
  highlight: string;
}

export interface WebsiteConfig {
  schemaVersion: 1;
  brand: {
    name: string;
    tagline: string;
  };
  navigation: {
    links: NavItem[];
    primaryCta: string;
  };
  hero: {
    headlinePrefix: string;
    headlineHighlight: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    demoVideoSrc: string;
    demoVideoPoster: string;
  };
  howItWorks: {
    sectionTitle: string;
    subtitle: string;
    steps: HowItWorksStep[];
  };
  features: {
    sectionTitle: string;
    subtitle: string;
    items: FeatureCard[];
  };
  showcase: {
    sectionTitle: string;
    subtitle: string;
    aspects: AspectShowcaseItem[];
  };
  whyUs: {
    sectionTitle: string;
    subtitle: string;
    reasons: WhyReason[];
  };
  responsive: {
    sectionTitle: string;
    subtitle: string;
    devices: ResponsiveDeviceItem[];
  };
  finalCta: {
    headline: string;
    subtitle: string;
    buttonText: string;
  };
  footer: {
    copyright: string;
    attribution: string;
  };
}

export interface ProjectDefaultsConfig {
  durationSec: number;
  durationPreset: number | 'custom';
  aspectRatio: '16:9' | '9:16' | '1:1';
  size: 480 | 720 | 1080 | 1440 | 2160;
  fps: 24 | 25 | 30 | 50 | 60;
  includeMapCredit: boolean;
  camera: {
    preset: 'whole_tour' | 'fly_along';
    smoothness: number;
    pitch: number;
  };
  route: {
    color: string;
    width: number;
    style: 'solid' | 'dashed' | 'dotted';
    gap?: number;
  };
  scene: {
    holdStartSec: number;
    holdEndSec: number;
    mapThemeId: string;
  };
  overlays: {
    showDistance: boolean;
    showAltitude: boolean;
    showSpeed: boolean;
    showElevationProfile: boolean;
    showCompass: boolean;
    unit: 'metric' | 'imperial';
    theme: 'dark' | 'light';
  };
}

export interface EditorOptionsConfig {
  aspectRatios: ('16:9' | '9:16' | '1:1')[];
  resolutions: (480 | 720 | 1080 | 1440 | 2160)[];
  frameRates: (24 | 25 | 30 | 50 | 60)[];
  durationPresetsSec: number[];
}

export interface AppLimitsConfig {
  duration: {
    minSec: number;
    maxSec: number;
  };
  maxPhotosPerScene: number;
}

export interface AppConfig {
  schemaVersion: 1;
  updateUrl?: string;
  projectDefaults: ProjectDefaultsConfig;
  editorOptions: EditorOptionsConfig;
  limits: AppLimitsConfig;
}

export interface ConfigStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface CachedConfigRecord<T> {
  schemaVersion: number;
  data: T;
  etag?: string;
  lastModified?: string;
  fetchedAt: number;
}

export interface RuntimeConfigDescriptor<T extends { schemaVersion: number }> {
  domain: string;
  schemaVersion: number;
  defaultPath: string;
  storageKey: string;
  defaultData: T;
  validate: (raw: unknown) => T | null;
  globalUrlKey?: string;
  envUrlKey?: string;
}
