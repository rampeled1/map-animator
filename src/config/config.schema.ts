import type {
  AppConfig,
  AspectShowcaseItem,
  FeatureCard,
  FeatureIconName,
  FontSource,
  HowItWorksStep,
  NavItem,
  ResponsiveDeviceItem,
  TitleFontConfigEntry,
  TitleFontsConfig,
  WebsiteConfig,
  WhyReason,
} from './config.types.ts';

export function isSafeHttpsUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeHttpOrRelativeUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeHref(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return trimmed.length > 1;
  return isSafeHttpOrRelativeUrl(trimmed);
}

function asNonEmptyString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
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
  const id = asNonEmptyString(obj.id);
  const name = asNonEmptyString(obj.name);
  const family = asNonEmptyString(obj.family);
  if (!id || !name || !family || typeof obj.enabled !== 'boolean') return null;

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

  const category = asNonEmptyString(obj.category) ?? 'sans-serif';
  const rawDefaultWeight =
    typeof obj.defaultWeight === 'number' && Number.isFinite(obj.defaultWeight)
      ? Math.round(obj.defaultWeight)
      : undefined;
  const defaultWeight =
    rawDefaultWeight && weights.includes(rawDefaultWeight)
      ? rawDefaultWeight
      : weights[weights.length - 1];

  return {
    id,
    name,
    family,
    category,
    sample: asNonEmptyString(obj.sample) ?? name,
    weights,
    defaultWeight,
    license: asNonEmptyString(obj.license) ?? 'Custom',
    source,
    enabled: obj.enabled,
  };
}

export function validateTitleFontsConfig(raw: unknown): TitleFontsConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.fonts)) return null;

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

const VALID_FEATURE_ICONS = new Set<FeatureIconName>([
  'route',
  'transport',
  'layers',
  'mountain',
  'camera',
  'tag',
  'play',
  'aspect',
]);

const VALID_ASPECT_RATIOS = new Set<AspectShowcaseItem['ratio']>(['16:9', '9:16', '1:1']);

export function validateWebsiteConfig(raw: unknown): WebsiteConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return null;

  const brandObj = obj.brand as Record<string, unknown> | undefined;
  const navObj = obj.navigation as Record<string, unknown> | undefined;
  const heroObj = obj.hero as Record<string, unknown> | undefined;
  const hiwObj = obj.howItWorks as Record<string, unknown> | undefined;
  const featObj = obj.features as Record<string, unknown> | undefined;
  const showObj = obj.showcase as Record<string, unknown> | undefined;
  const whyObj = obj.whyUs as Record<string, unknown> | undefined;
  const respObj = obj.responsive as Record<string, unknown> | undefined;
  const ctaObj = obj.finalCta as Record<string, unknown> | undefined;
  const footObj = obj.footer as Record<string, unknown> | undefined;

  if (
    !brandObj ||
    !navObj ||
    !heroObj ||
    !hiwObj ||
    !featObj ||
    !showObj ||
    !whyObj ||
    !respObj ||
    !ctaObj ||
    !footObj
  ) {
    return null;
  }

  const brandName = asNonEmptyString(brandObj.name);
  const brandTagline = asNonEmptyString(brandObj.tagline);
  const navCta = asNonEmptyString(navObj.primaryCta);
  if (!brandName || !brandTagline || !navCta || !Array.isArray(navObj.links)) return null;

  const navLinks: NavItem[] = [];
  for (const item of navObj.links) {
    if (!item || typeof item !== 'object') continue;
    const l = item as Record<string, unknown>;
    const label = asNonEmptyString(l.label);
    if (!label || !isSafeHref(l.href)) continue;
    navLinks.push({ label, href: l.href.trim() });
  }
  if (navLinks.length === 0) return null;

  const headlinePrefix = asNonEmptyString(heroObj.headlinePrefix);
  const headlineHighlight = asNonEmptyString(heroObj.headlineHighlight);
  const heroSubtitle = asNonEmptyString(heroObj.subtitle);
  const primaryCta = asNonEmptyString(heroObj.primaryCta);
  const secondaryCta = asNonEmptyString(heroObj.secondaryCta);
  if (
    !headlinePrefix ||
    !headlineHighlight ||
    !heroSubtitle ||
    !primaryCta ||
    !secondaryCta ||
    !isSafeHttpOrRelativeUrl(heroObj.demoVideoSrc) ||
    !isSafeHttpOrRelativeUrl(heroObj.demoVideoPoster)
  ) {
    return null;
  }

  const hiwTitle = asNonEmptyString(hiwObj.sectionTitle);
  const hiwSub = asNonEmptyString(hiwObj.subtitle);
  if (!hiwTitle || !hiwSub || !Array.isArray(hiwObj.steps)) return null;
  const steps: HowItWorksStep[] = [];
  for (const s of hiwObj.steps) {
    if (!s || typeof s !== 'object') continue;
    const st = s as Record<string, unknown>;
    const number = asNonEmptyString(st.number);
    const title = asNonEmptyString(st.title);
    const description = asNonEmptyString(st.description);
    const badgeText = asNonEmptyString(st.badgeText);
    if (!number || !title || !description || !badgeText) continue;
    steps.push({ number, title, description, badgeText });
  }
  if (steps.length === 0) return null;

  const featTitle = asNonEmptyString(featObj.sectionTitle);
  const featSub = asNonEmptyString(featObj.subtitle);
  if (!featTitle || !featSub || !Array.isArray(featObj.items)) return null;
  const featureItems: FeatureCard[] = [];
  for (const f of featObj.items) {
    if (!f || typeof f !== 'object') continue;
    const ft = f as Record<string, unknown>;
    const id = asNonEmptyString(ft.id);
    const title = asNonEmptyString(ft.title);
    const description = asNonEmptyString(ft.description);
    if (!id || !title || !description || !VALID_FEATURE_ICONS.has(ft.iconName as FeatureIconName)) {
      continue;
    }
    featureItems.push({
      id,
      title,
      description,
      iconName: ft.iconName as FeatureIconName,
    });
  }
  if (featureItems.length === 0) return null;

  const showTitle = asNonEmptyString(showObj.sectionTitle);
  const showSub = asNonEmptyString(showObj.subtitle);
  if (!showTitle || !showSub || !Array.isArray(showObj.aspects)) return null;
  const aspects: AspectShowcaseItem[] = [];
  for (const a of showObj.aspects) {
    if (!a || typeof a !== 'object') continue;
    const asp = a as Record<string, unknown>;
    const name = asNonEmptyString(asp.name);
    const resolution = asNonEmptyString(asp.resolution);
    const intendedFor = asNonEmptyString(asp.intendedFor);
    if (
      !name ||
      !resolution ||
      !intendedFor ||
      !VALID_ASPECT_RATIOS.has(asp.ratio as AspectShowcaseItem['ratio'])
    ) {
      continue;
    }
    aspects.push({
      ratio: asp.ratio as AspectShowcaseItem['ratio'],
      name,
      resolution,
      intendedFor,
    });
  }
  if (aspects.length === 0) return null;

  const whyTitle = asNonEmptyString(whyObj.sectionTitle);
  const whySub = asNonEmptyString(whyObj.subtitle);
  if (!whyTitle || !whySub || !Array.isArray(whyObj.reasons)) return null;
  const reasons: WhyReason[] = [];
  for (const r of whyObj.reasons) {
    if (!r || typeof r !== 'object') continue;
    const rs = r as Record<string, unknown>;
    const title = asNonEmptyString(rs.title);
    const description = asNonEmptyString(rs.description);
    if (!title || !description) continue;
    reasons.push({ title, description });
  }
  if (reasons.length === 0) return null;

  const respTitle = asNonEmptyString(respObj.sectionTitle);
  const respSub = asNonEmptyString(respObj.subtitle);
  if (!respTitle || !respSub || !Array.isArray(respObj.devices)) return null;
  const devices: ResponsiveDeviceItem[] = [];
  for (const d of respObj.devices) {
    if (!d || typeof d !== 'object') continue;
    const dv = d as Record<string, unknown>;
    const name = asNonEmptyString(dv.name);
    const highlight = asNonEmptyString(dv.highlight);
    if (!name || !highlight) continue;
    devices.push({ name, highlight });
  }
  if (devices.length === 0) return null;

  const ctaHeadline = asNonEmptyString(ctaObj.headline);
  const ctaSub = asNonEmptyString(ctaObj.subtitle);
  const ctaBtn = asNonEmptyString(ctaObj.buttonText);
  const copyright = asNonEmptyString(footObj.copyright);
  const attribution = asNonEmptyString(footObj.attribution);
  if (!ctaHeadline || !ctaSub || !ctaBtn || !copyright || !attribution) return null;

  return {
    schemaVersion: 1,
    brand: { name: brandName, tagline: brandTagline },
    navigation: { links: navLinks, primaryCta: navCta },
    hero: {
      headlinePrefix,
      headlineHighlight,
      subtitle: heroSubtitle,
      primaryCta,
      secondaryCta,
      demoVideoSrc: heroObj.demoVideoSrc.trim(),
      demoVideoPoster: heroObj.demoVideoPoster.trim(),
    },
    howItWorks: { sectionTitle: hiwTitle, subtitle: hiwSub, steps },
    features: { sectionTitle: featTitle, subtitle: featSub, items: featureItems },
    showcase: { sectionTitle: showTitle, subtitle: showSub, aspects },
    whyUs: { sectionTitle: whyTitle, subtitle: whySub, reasons },
    responsive: { sectionTitle: respTitle, subtitle: respSub, devices },
    finalCta: { headline: ctaHeadline, subtitle: ctaSub, buttonText: ctaBtn },
    footer: { copyright, attribution },
  };
}

export function validateAppConfig(raw: unknown): AppConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (obj.schemaVersion !== 1) return null;

  const pd = obj.projectDefaults;
  const eo = obj.editorOptions;
  const lim = obj.limits;

  if (!pd || typeof pd !== 'object' || !eo || typeof eo !== 'object' || !lim || typeof lim !== 'object') {
    return null;
  }

  const pObj = pd as Record<string, unknown>;
  const eObj = eo as Record<string, unknown>;
  const lObj = lim as Record<string, unknown>;

  // 1. Limits validation first (so we know minSec and maxSec for duration bounds)
  const durLim = lObj.duration as Record<string, unknown> | undefined;
  if (!durLim || typeof durLim !== 'object') return null;
  const minSec = typeof durLim.minSec === 'number' && Number.isFinite(durLim.minSec) && durLim.minSec >= 1 ? durLim.minSec : null;
  const maxSec = typeof durLim.maxSec === 'number' && Number.isFinite(durLim.maxSec) && minSec !== null && durLim.maxSec >= minSec ? durLim.maxSec : null;
  const maxPhotos = typeof lObj.maxPhotosPerScene === 'number' && Number.isFinite(lObj.maxPhotosPerScene) && lObj.maxPhotosPerScene >= 1 ? lObj.maxPhotosPerScene : null;

  if (minSec === null || maxSec === null || maxPhotos === null) return null;

  // 2. Editor options validation
  if (!Array.isArray(eObj.aspectRatios) || !Array.isArray(eObj.resolutions) || !Array.isArray(eObj.frameRates) || !Array.isArray(eObj.durationPresetsSec)) {
    return null;
  }

  if (eObj.aspectRatios.length === 0 || eObj.aspectRatios.some((a) => a !== '16:9' && a !== '9:16' && a !== '1:1')) {
    return null;
  }
  const validAspects = eObj.aspectRatios as ('16:9' | '9:16' | '1:1')[];

  if (eObj.resolutions.length === 0 || eObj.resolutions.some((r) => r !== 480 && r !== 720 && r !== 1080 && r !== 1440 && r !== 2160)) {
    return null;
  }
  const validRes = eObj.resolutions as (480 | 720 | 1080 | 1440 | 2160)[];

  if (eObj.frameRates.length === 0 || eObj.frameRates.some((f) => f !== 24 && f !== 25 && f !== 30 && f !== 50 && f !== 60)) {
    return null;
  }
  const validFps = eObj.frameRates as (24 | 25 | 30 | 50 | 60)[];

  if (eObj.durationPresetsSec.length === 0) {
    return null;
  }
  for (const p of eObj.durationPresetsSec) {
    if (typeof p !== 'number' || !Number.isFinite(p) || p < minSec || p > maxSec) {
      return null;
    }
  }
  const presetSet = new Set(eObj.durationPresetsSec);
  if (presetSet.size !== eObj.durationPresetsSec.length) {
    return null; // Reject duplicate presets
  }
  const validPresets = eObj.durationPresetsSec as number[];

  // 3. Project defaults validation
  const durationSec =
    typeof pObj.durationSec === 'number' &&
    Number.isFinite(pObj.durationSec) &&
    pObj.durationSec >= minSec &&
    pObj.durationSec <= maxSec
      ? pObj.durationSec
      : null;

  let durationPreset: number | 'custom' | null = null;
  if (pObj.durationPreset === 'custom') {
    durationPreset = 'custom';
  } else if (
    typeof pObj.durationPreset === 'number' &&
    Number.isFinite(pObj.durationPreset) &&
    presetSet.has(pObj.durationPreset)
  ) {
    durationPreset = pObj.durationPreset;
  }

  const aspectRatio = pObj.aspectRatio === '16:9' || pObj.aspectRatio === '9:16' || pObj.aspectRatio === '1:1' ? pObj.aspectRatio : null;
  const size = pObj.size === 480 || pObj.size === 720 || pObj.size === 1080 || pObj.size === 1440 || pObj.size === 2160 ? pObj.size : null;
  const fps = pObj.fps === 24 || pObj.fps === 25 || pObj.fps === 30 || pObj.fps === 50 || pObj.fps === 60 ? pObj.fps : null;
  const includeMapCredit = typeof pObj.includeMapCredit === 'boolean' ? pObj.includeMapCredit : true;

  if (durationSec === null || durationPreset === null || aspectRatio === null || size === null || fps === null) {
    return null;
  }

  const cam = pObj.camera as Record<string, unknown> | undefined;
  if (!cam || typeof cam !== 'object') return null;
  const camPreset = cam.preset === 'whole_tour' || cam.preset === 'fly_along' ? cam.preset : null;
  const smoothness = typeof cam.smoothness === 'number' && Number.isFinite(cam.smoothness) && cam.smoothness >= 0 && cam.smoothness <= 1 ? cam.smoothness : null;
  const pitch = typeof cam.pitch === 'number' && Number.isFinite(cam.pitch) && cam.pitch >= 0 && cam.pitch <= 85 ? cam.pitch : null;
  if (camPreset === null || smoothness === null || pitch === null) return null;

  const route = pObj.route as Record<string, unknown> | undefined;
  if (!route || typeof route !== 'object') return null;
  const routeColor = typeof route.color === 'string' && route.color.trim().length > 0 ? route.color.trim() : null;
  const routeWidth = typeof route.width === 'number' && Number.isFinite(route.width) && route.width >= 1 && route.width <= 32 ? route.width : null;
  const routeStyle = route.style === 'solid' || route.style === 'dashed' || route.style === 'dotted' ? route.style : null;
  if (!routeColor || routeWidth === null || !routeStyle) return null;
  const routeGap = typeof route.gap === 'number' && Number.isFinite(route.gap) && route.gap >= 2 && route.gap <= 30 ? Math.round(route.gap) : 6;

  const scene = pObj.scene as Record<string, unknown> | undefined;
  if (!scene || typeof scene !== 'object') return null;
  const holdStartSec = typeof scene.holdStartSec === 'number' && Number.isFinite(scene.holdStartSec) && scene.holdStartSec >= 0 ? scene.holdStartSec : null;
  const holdEndSec = typeof scene.holdEndSec === 'number' && Number.isFinite(scene.holdEndSec) && scene.holdEndSec >= 0 ? scene.holdEndSec : null;
  const mapThemeId = typeof scene.mapThemeId === 'string' && scene.mapThemeId.trim().length > 0 ? scene.mapThemeId.trim() : null;
  if (holdStartSec === null || holdEndSec === null || !mapThemeId) return null;

  const overlays = pObj.overlays as Record<string, unknown> | undefined;
  if (!overlays || typeof overlays !== 'object') return null;
  const showDist = typeof overlays.showDistance === 'boolean' ? overlays.showDistance : true;
  const showAlt = typeof overlays.showAltitude === 'boolean' ? overlays.showAltitude : false;
  const showSpd = typeof overlays.showSpeed === 'boolean' ? overlays.showSpeed : false;
  const showElev = typeof overlays.showElevationProfile === 'boolean' ? overlays.showElevationProfile : false;
  const showComp = typeof overlays.showCompass === 'boolean' ? overlays.showCompass : true;
  const unit = overlays.unit === 'metric' || overlays.unit === 'imperial' ? overlays.unit : 'metric';
  const overlayTheme = overlays.theme === 'dark' || overlays.theme === 'light' ? overlays.theme : 'dark';

  const updateUrl = isSafeHttpsUrl(obj.updateUrl) ? obj.updateUrl.trim() : undefined;

  return {
    schemaVersion: 1,
    ...(updateUrl ? { updateUrl } : {}),
    projectDefaults: {
      durationSec,
      durationPreset,
      aspectRatio,
      size,
      fps,
      includeMapCredit,
      camera: {
        preset: camPreset,
        smoothness,
        pitch,
      },
      route: {
        color: routeColor,
        width: routeWidth,
        style: routeStyle,
        gap: routeGap,
      },
      scene: {
        holdStartSec,
        holdEndSec,
        mapThemeId,
      },
      overlays: {
        showDistance: showDist,
        showAltitude: showAlt,
        showSpeed: showSpd,
        showElevationProfile: showElev,
        showCompass: showComp,
        unit,
        theme: overlayTheme,
      },
    },
    editorOptions: {
      aspectRatios: validAspects,
      resolutions: validRes,
      frameRates: validFps,
      durationPresetsSec: validPresets,
    },
    limits: {
      duration: {
        minSec,
        maxSec,
      },
      maxPhotosPerScene: maxPhotos,
    },
  };
}
