import type {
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
