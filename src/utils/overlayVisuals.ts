import type { OverlayConfig, TitleFontId } from '../types/index.ts';
import { type MapCreditConfig, resolveMapCreditConfig } from '../constants/mapCredit.ts';

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;

/**
 * Measures rendered text width using an offscreen Canvas 2D context in browsers,
 * with a deterministic fallback for headless Node.js test environments.
 */
export function measureTextWidthPx(text: string, font: string, fallbackFontSize: number): number {
  if (!text) return 0;
  if (typeof document !== 'undefined') {
    try {
      if (!sharedMeasureCtx) {
        const canvas = document.createElement('canvas');
        sharedMeasureCtx = canvas.getContext('2d');
      }
      if (sharedMeasureCtx) {
        sharedMeasureCtx.font = font;
        const w = sharedMeasureCtx.measureText(text).width;
        if (Number.isFinite(w) && w > 0) return w;
      }
    } catch {
      // Fallback below
    }
  }
  return text.length * fallbackFontSize * 0.58;
}

export interface TitleFontOption {
  id: TitleFontId;
  label: string;
  sample: string;
  fontFamily: string;
  weight: string;
  license: string;
}

export const TITLE_FONT_OPTIONS: readonly TitleFontOption[] = [
  {
    id: 'jakarta',
    label: 'Plus Jakarta Sans',
    sample: 'Modern Travel',
    fontFamily: '"Plus Jakarta Sans", sans-serif',
    weight: '800',
    license: 'SIL OFL',
  },
  {
    id: 'inter',
    label: 'Inter',
    sample: 'Clean Editorial',
    fontFamily: '"Inter", sans-serif',
    weight: '700',
    license: 'SIL OFL',
  },
  {
    id: 'bebas',
    label: 'Bebas Neue',
    sample: 'CINEMATIC TITLE',
    fontFamily: '"Bebas Neue", sans-serif',
    weight: '400',
    license: 'SIL OFL',
  },
  {
    id: 'playfair',
    label: 'Playfair Display',
    sample: 'Classic Journey',
    fontFamily: '"Playfair Display", serif',
    weight: '700',
    license: 'SIL OFL',
  },
  {
    id: 'caveat',
    label: 'Caveat',
    sample: 'Handwritten Note',
    fontFamily: '"Caveat", cursive',
    weight: '700',
    license: 'SIL OFL',
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    sample: 'EXPEDITION 01',
    fontFamily: '"JetBrains Mono", monospace',
    weight: '700',
    license: 'SIL OFL',
  },
] as const;

export const TITLE_COLOR_PALETTE: readonly { hex: string; label: string }[] = [
  { hex: '#FFFFFF', label: 'Pure White' },
  { hex: '#FEF3C7', label: 'Warm Cream' },
  { hex: '#14B8A6', label: 'Teal Accent' },
  { hex: '#F97316', label: 'Coral Route' },
  { hex: '#38BDF8', label: 'Sky Blue' },
  { hex: '#34D399', label: 'Emerald' },
  { hex: '#F43F5E', label: 'Crimson' },
  { hex: '#94A3B8', label: 'Cool Slate' },
] as const;

export const TITLE_MIN_SCALE = 0.6;
export const TITLE_MAX_SCALE = 20.0; // 10x previous 2.0 max
export const INFO_CARD_MIN_SCALE = 0.6;
export const INFO_CARD_MAX_SCALE = 16.0; // 10x previous 1.6 max

/**
 * Piecewise-linear slider mapping so normal sizes [min..pivot] occupy the first 50%
 * of the slider track with fine precision, and [pivot..max] occupy the upper 50%.
 */
export function scaleToSliderPos(
  scale: number,
  min: number,
  pivot: number,
  max: number
): number {
  const clamped = Math.max(min, Math.min(max, Number.isFinite(scale) ? scale : 1.0));
  if (clamped <= pivot) {
    return 0.5 * ((clamped - min) / Math.max(0.01, pivot - min));
  }
  return 0.5 + 0.5 * ((clamped - pivot) / Math.max(0.01, max - pivot));
}

export function sliderPosToScale(
  pos: number,
  min: number,
  pivot: number,
  max: number
): number {
  const p = Math.max(0, Math.min(1, Number.isFinite(pos) ? pos : 0.5));
  if (p <= 0.5) {
    const raw = min + (p / 0.5) * (pivot - min);
    return Math.round(raw * 20) / 20; // 0.05 (5%) steps in normal range
  }
  const raw = pivot + ((p - 0.5) / 0.5) * (max - pivot);
  return Math.round(raw * 10) / 10; // 0.1 (10%) steps in large range
}

export function clampOverlayOpacity(value: unknown, fallback = 1.0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0.1, Math.min(1.0, Math.round(value * 100) / 100));
}

export function clampOverlayScale(
  value: unknown,
  min = 0.6,
  max = 1.6,
  fallback = 1.0
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value * 100) / 100));
}

export function resolveTitleFontSpec(fontId?: TitleFontId | string): TitleFontOption {
  const found = TITLE_FONT_OPTIONS.find((f) => f.id === fontId);
  return found ?? TITLE_FONT_OPTIONS[0];
}

export function resolveTitleColor(color?: string): string {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
    return color.trim();
  }
  return '#FFFFFF';
}

/**
 * Ensures the selected Google Font is loaded in `document.fonts` before Canvas 2D export begins.
 */
export async function ensureTitleFontLoaded(fontId?: TitleFontId | string): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  const spec = resolveTitleFontSpec(fontId);
  try {
    await document.fonts.load(`${spec.weight} 24px ${spec.fontFamily}`);
    await document.fonts.ready;
  } catch {
    // Non-fatal fallback if font loading is blocked offline
  }
}

export interface InfoCardLayout {
  width: number;
  height: number;
  padX: number;
  padY: number;
  fontSize: number;
  cornerRadius: number;
  borderWidth: number;
  textX: number;
  textY: number;
}

/**
 * Deterministic shared layout calculation for Info Card used identically by both
 * SVG preview (`MapViewer.tsx`) and Canvas 2D export (`EditorPage.tsx`).
 */
export function computeInfoCardLayout(
  text: string,
  viewportScale: number,
  infoCardScale = 1.0
): InfoCardLayout {
  const vScale = Number.isFinite(viewportScale) && viewportScale > 0 ? viewportScale : 1;
  const cScale = clampOverlayScale(infoCardScale, INFO_CARD_MIN_SCALE, INFO_CARD_MAX_SCALE, 1.0);
  const effectiveScale = vScale * cScale;

  const fontSize = Math.max(6, 16 * effectiveScale);
  const padX = 16 * effectiveScale;
  const padY = 11 * effectiveScale;
  const charAdvance = fontSize * 0.61;
  const safeText = text.trim();
  const measuredTextWidth = safeText.length > 0 ? safeText.length * charAdvance : 0;

  const width = Math.max(60 * effectiveScale, Math.round(measuredTextWidth + padX * 2));
  const height = Math.max(26 * effectiveScale, Math.round(fontSize + padY * 2));
  const cornerRadius = Math.max(3, 6 * effectiveScale);
  const borderWidth = Math.max(0.75, 1.2 * effectiveScale);

  return {
    width,
    height,
    padX,
    padY,
    fontSize,
    cornerRadius,
    borderWidth,
    textX: width / 2,
    textY: height / 2,
  };
}

export function getHudThemeColors(theme?: OverlayConfig['theme']): {
  bgFill: string;
  textFill: string;
  borderStroke: string;
} {
  switch (theme) {
    case 'light':
      return {
        bgFill: 'rgba(255, 255, 255, 0.9)',
        textFill: '#1b1f24',
        borderStroke: 'rgba(15, 23, 42, 0.15)',
      };
    case 'vintage':
      return {
        bgFill: 'rgba(244, 232, 206, 0.92)',
        textFill: '#1b1f24',
        borderStroke: 'rgba(120, 90, 50, 0.25)',
      };
    case 'bold':
      return {
        bgFill: 'rgba(255, 77, 46, 0.92)',
        textFill: '#ffffff',
        borderStroke: 'rgba(255, 255, 255, 0.25)',
      };
    case 'outdoor':
      return {
        bgFill: 'rgba(24, 48, 36, 0.88)',
        textFill: '#ffffff',
        borderStroke: 'rgba(255, 255, 255, 0.18)',
      };
    case 'minimal':
      return {
        bgFill: 'rgba(0, 0, 0, 0.5)',
        textFill: '#ffffff',
        borderStroke: 'rgba(255, 255, 255, 0.12)',
      };
    case 'dark':
    default:
      return {
        bgFill: 'rgba(15, 20, 25, 0.84)',
        textFill: '#ffffff',
        borderStroke: 'rgba(255, 255, 255, 0.16)',
      };
  }
}

export function buildInfoCardTelemetryText(params: {
  overlays?: OverlayConfig;
  distanceKm?: number;
  avgSpeedKmh?: number;
  progressRatio: number;
  currentEleM?: number;
  currentGainM?: number;
  currentLossM?: number;
}): string {
  const { overlays, distanceKm, avgSpeedKmh, progressRatio, currentEleM, currentGainM = 0, currentLossM = 0 } = params;
  if (!overlays) return '';

  const unit = overlays.unit || 'metric';
  const distMult = unit === 'imperial' ? 0.621371 : unit === 'nautical' ? 0.539957 : 1;
  const distUnit = unit === 'imperial' ? 'mi' : unit === 'nautical' ? 'nm' : 'km';
  const eleMult = unit === 'imperial' || unit === 'nautical' ? 3.28084 : 1;
  const eleUnit = unit === 'imperial' || unit === 'nautical' ? 'ft' : 'm';
  const speedUnit = unit === 'imperial' ? 'mph' : unit === 'nautical' ? 'kn' : 'km/h';

  const parts: string[] = [];
  if (overlays.showDistance) {
    const distVal = distanceKm ? (distanceKm * progressRatio * distMult).toFixed(1) : '0.0';
    parts.push(`${distVal} ${distUnit}`);
  }
  if (overlays.showAltitude) {
    const eleVal =
      currentEleM !== undefined ? `${Math.round(currentEleM * eleMult)}${eleUnit}` : `-- ${eleUnit}`;
    parts.push(eleVal);
  }
  if (overlays.showClimbDescent) {
    const gainVal = Math.round(currentGainM * eleMult);
    const lossVal = Math.round(currentLossM * eleMult);
    parts.push(`▲+${gainVal}${eleUnit} ▼-${lossVal}${eleUnit}`);
  }
  if (overlays.showSpeed) {
    const speedVal = avgSpeedKmh
      ? `${(avgSpeedKmh * distMult).toFixed(1)} ${speedUnit}`
      : `-- ${speedUnit}`;
    parts.push(speedVal);
  }

  return parts.join(' · ');
}

export interface CanvasFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TitleLayout {
  originX: number;
  originY: number;
  titleScale: number;
  titleFontSize: number;
  subtitleFontSize: number;
  titleStrokeWidth: number;
  subtitleStrokeWidth: number;
  titleBaselineY: number;
  subtitleBaselineY: number;
  gap: number;
  titleWidth: number;
  subtitleWidth: number;
  blockWidth: number;
  centerX: number;
  boxWidth: number;
  boxHeight: number;
}

/**
 * Deterministic shared layout calculation for Title & Subtitle used identically by both
 * SVG preview (`MapViewer.tsx`) and Canvas 2D export (`EditorPage.tsx`).
 * Guarantees the subtitle always sits cleanly below the title with consistent spacing.
 */
export function computeTitleLayout(
  overlays: OverlayConfig | undefined,
  frame: CanvasFrame,
  viewportScale: number
): TitleLayout {
  const vScale = Number.isFinite(viewportScale) && viewportScale > 0 ? viewportScale : 1;
  const titleScale = clampOverlayScale(overlays?.titleScale, TITLE_MIN_SCALE, TITLE_MAX_SCALE, 1.0);
  const titleFontSize = Math.max(14, 24 * vScale * titleScale);
  const subtitleFontSize = Math.max(10, 14 * vScale * titleScale);
  const gap = Math.max(10, Math.round(titleFontSize * 0.3));
  const titleBaselineY = titleFontSize * 0.9;
  const subtitleBaselineY = titleFontSize * 1.15 + gap + subtitleFontSize * 0.9;

  const fontSpec = resolveTitleFontSpec(overlays?.titleFont);
  const titleWidth = overlays?.title
    ? measureTextWidthPx(
        overlays.title,
        `${fontSpec.weight} ${titleFontSize}px ${fontSpec.fontFamily}`,
        titleFontSize
      )
    : 0;
  const subtitleWidth = overlays?.subtitle
    ? measureTextWidthPx(
        overlays.subtitle,
        `600 ${subtitleFontSize}px ${fontSpec.fontFamily}`,
        subtitleFontSize
      )
    : 0;
  const blockWidth = Math.max(titleWidth, subtitleWidth);
  const centerX = blockWidth / 2;
  const boxWidth = Math.max(120 * Math.min(titleScale, 3), blockWidth + 24);
  const boxHeight = overlays?.subtitle
    ? subtitleBaselineY + subtitleFontSize * 0.28
    : titleFontSize * 1.15;

  const hasTitleX = typeof overlays?.titleX === 'number' && Number.isFinite(overlays.titleX);
  const hasTitleY = typeof overlays?.titleY === 'number' && Number.isFinite(overlays.titleY);

  const rawOriginX = hasTitleX
    ? overlays!.titleX! >= 0 && overlays!.titleX! <= 100
      ? frame.x + (overlays!.titleX! / 100) * frame.width - blockWidth / 2
      : frame.x + (Math.min(1920, Math.max(0, overlays!.titleX!)) / 1920) * frame.width - blockWidth / 2
    : frame.x + 24 * vScale;

  const rawOriginY = hasTitleY
    ? overlays!.titleY! >= 0 && overlays!.titleY! <= 100
      ? frame.y + (overlays!.titleY! / 100) * frame.height - boxHeight / 2
      : frame.y + (Math.min(1080, Math.max(0, overlays!.titleY!)) / 1080) * frame.height - boxHeight / 2
    : frame.y + 24 * vScale;

  const pad = 8 * vScale;
  const minOriginX = frame.x + pad;
  const maxOriginX = Math.max(minOriginX, frame.x + frame.width - blockWidth - pad);
  const minOriginY = frame.y + pad;
  const maxOriginY = Math.max(minOriginY, frame.y + frame.height - boxHeight - pad);

  const originX = Math.max(minOriginX, Math.min(maxOriginX, rawOriginX));
  const originY = Math.max(minOriginY, Math.min(maxOriginY, rawOriginY));

  return {
    originX,
    originY,
    titleScale,
    titleFontSize,
    subtitleFontSize,
    titleStrokeWidth: Math.max(2, 4 * vScale * Math.min(titleScale, 4)),
    subtitleStrokeWidth: Math.max(1.5, 3 * vScale * Math.min(titleScale, 4)),
    titleBaselineY,
    subtitleBaselineY,
    gap,
    titleWidth,
    subtitleWidth,
    blockWidth,
    centerX,
    boxWidth,
    boxHeight,
  };
}

/**
 * Draws the Title & Subtitle overlay on Canvas 2D during video export, matching the SVG preview.
 */
export function drawTitleOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  overlays: OverlayConfig | undefined,
  frame: CanvasFrame,
  viewportScale: number
): void {
  if (!overlays?.title) return;
  const layout = computeTitleLayout(overlays, frame, viewportScale);
  const fontSpec = resolveTitleFontSpec(overlays.titleFont);
  const textColor = resolveTitleColor(overlays.titleColor);

  ctx.save();
  ctx.translate(layout.originX, layout.originY);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';

  ctx.font = `${fontSpec.weight} ${layout.titleFontSize}px ${fontSpec.fontFamily}`;
  ctx.lineWidth = layout.titleStrokeWidth;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.strokeText(overlays.title, layout.centerX, layout.titleBaselineY);
  ctx.fillStyle = textColor;
  ctx.fillText(overlays.title, layout.centerX, layout.titleBaselineY);

  if (overlays.subtitle) {
    ctx.globalAlpha = 0.88;
    ctx.font = `600 ${layout.subtitleFontSize}px ${fontSpec.fontFamily}`;
    ctx.lineWidth = layout.subtitleStrokeWidth;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.strokeText(overlays.subtitle, layout.centerX, layout.subtitleBaselineY);
    ctx.fillStyle = textColor;
    ctx.fillText(overlays.subtitle, layout.centerX, layout.subtitleBaselineY);
  }

  ctx.restore();
}

/**
 * Draws the auto-fitted, centered Info Card HUD on Canvas 2D during video export,
 * applying `infoCardOpacity` uniformly to the entire card.
 */
export function drawInfoCardOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  overlays: OverlayConfig | undefined,
  frame: CanvasFrame,
  viewportScale: number
): void {
  if (!overlays || !text.trim()) return;

  const layout = computeInfoCardLayout(text, viewportScale, overlays.infoCardScale);
  const opacity = clampOverlayOpacity(overlays.infoCardOpacity, 1.0);
  const colors = getHudThemeColors(overlays.theme);

  const cardX = frame.x + 24 * viewportScale;
  const cardY = frame.y + frame.height - 24 * viewportScale - layout.height;

  ctx.save();
  ctx.globalAlpha = opacity;

  ctx.beginPath();
  ctx.roundRect(cardX, cardY, layout.width, layout.height, layout.cornerRadius);
  ctx.fillStyle = colors.bgFill;
  ctx.fill();
  ctx.lineWidth = layout.borderWidth;
  ctx.strokeStyle = colors.borderStroke;
  ctx.stroke();

  ctx.font = `700 ${layout.fontSize}px "JetBrains Mono", monospace`;
  ctx.fillStyle = colors.textFill;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cardX + layout.textX, cardY + layout.textY + 0.5);

  ctx.restore();
}

/**
 * Draws the concise cumulative route distance badge (e.g. "125 km") and optional photo label
 * on a Canvas 2D photo card during video export, matching the SVG preview.
 */
export function drawPhotoBadgesOnCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    cardX: number;
    cardY: number;
    cardWidth: number;
    cardHeight: number;
    pad: number;
    scale: number;
    distanceLabel: string;
    photoLabel?: string;
    showPhotoLabels?: boolean;
  }
): void {
  const {
    cardX,
    cardY,
    cardWidth,
    cardHeight,
    pad,
    scale,
    distanceLabel,
    photoLabel,
    showPhotoLabels = true,
  } = params;

  // 1. Distance Badge (top-left inside photo frame)
  if (distanceLabel) {
    const badgeFontSize = Math.max(9, 11 * scale);
    ctx.save();
    ctx.font = `700 ${badgeFontSize}px "JetBrains Mono", monospace`;
    const textW = ctx.measureText(distanceLabel).width;
    const bx = cardX + pad + 6 * scale;
    const by = cardY + pad + 6 * scale;
    const bw = textW + 12 * scale;
    const bh = badgeFontSize + 8 * scale;

    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 5 * scale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.7)';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(distanceLabel, bx + bw / 2, by + bh / 2 + 0.5);
    ctx.restore();
  }

  // 2. Photo Label (bottom center inside photo frame, controlled by global Show Photo Labels)
  const trimmedLabel = photoLabel?.trim() || '';
  if (showPhotoLabels !== false && trimmedLabel.length > 0) {
    const labelFontSize = Math.max(10, 12 * scale);
    ctx.save();
    ctx.font = `700 ${labelFontSize}px "Inter", sans-serif`;
    const maxW = Math.max(40, cardWidth - pad * 2 - 12 * scale);
    const measuredW = Math.min(maxW, ctx.measureText(trimmedLabel).width + 16 * scale);
    const lh = labelFontSize + 10 * scale;
    const lx = cardX + cardWidth / 2 - measuredW / 2;
    const ly = cardY + cardHeight - pad - lh - 6 * scale;

    ctx.beginPath();
    ctx.roundRect(lx, ly, measuredW, lh, 6 * scale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trimmedLabel, cardX + cardWidth / 2, ly + lh / 2 + 0.5, maxW - 8 * scale);
    ctx.restore();
  }
}

export function getSignStyleMeta(style: string): { icon: string; badgeBg: string; accent: string } {
  switch (style) {
    case 'camp':
      return { icon: '⛺', badgeBg: '#064e3b', accent: '#34d399' };
    case 'start':
      return { icon: '🚩', badgeBg: '#1e3a8a', accent: '#60a5fa' };
    case 'finish':
      return { icon: '🏁', badgeBg: '#78350f', accent: '#fbbf24' };
    case 'hotel':
      return { icon: '🏨', badgeBg: '#4c1d95', accent: '#c084fc' };
    case 'roadSign':
      return { icon: '🪧', badgeBg: '#7c2d12', accent: '#fb923c' };
    case 'text':
      return { icon: '💬', badgeBg: '#1e293b', accent: '#94a3b8' };
    case 'pin':
    default:
      return { icon: '📍', badgeBg: '#134e4a', accent: '#14b8a6' };
  }
}

export interface SignCardLayout {
  width: number;
  height: number;
  padX: number;
  padY: number;
  iconSize: number;
  cornerRadius: number;
  fontSize: number;
  distFontSize: number;
}

export function computeSignCardLayout(
  scale: number,
  distanceLabel: string,
  signLabel?: string,
  showPhotoLabels: boolean = true
): SignCardLayout {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const trimmedLabel = showPhotoLabels !== false ? signLabel?.trim() || '' : '';
  const fontSize = Math.max(11, 14 * s);
  const distFontSize = Math.max(9, 11 * s);
  const iconSize = 28 * s;
  const padX = 12 * s;
  const padY = 10 * s;
  const labelW = trimmedLabel.length * fontSize * 0.56;
  const distW = distanceLabel.length * distFontSize * 0.62;
  const contentW = Math.max(distW + 10 * s, labelW);
  const width = Math.min(340 * s, Math.max(120 * s, Math.round(padX * 2 + iconSize + 10 * s + contentW)));
  const height = Math.round(trimmedLabel ? 56 * s : 44 * s);

  return {
    width,
    height,
    padX,
    padY,
    iconSize,
    cornerRadius: 10 * s,
    fontSize,
    distFontSize,
  };
}

export interface NormalAlwaysSignLayout {
  cardSize: number;
  cardOffsetY: number;
  cornerRadius: number;
  pad: number;
  innerSize: number;
  distBadge: { width: number; height: number; fontSize: number; rx: number };
  labelPill: { width: number; height: number; fontSize: number; rx: number; text: string } | null;
}

/**
 * Computes shared layout metrics for normal-size Always-visible Signs so SVG preview
 * and Canvas 2D export match the Photo 56x56 white card frame, leader offset, and badge styling.
 */
export function computeNormalAlwaysSignLayout(
  scale: number,
  distanceLabel: string,
  signLabel?: string,
  showPhotoLabels: boolean = true
): NormalAlwaysSignLayout {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const cardSize = 56 * s;
  const cardOffsetY = -65 * s;
  const cornerRadius = 8 * s;
  const pad = 3 * s;
  const innerSize = cardSize - pad * 2;

  const distFontSize = Math.max(8, 9.5 * s);
  const distW = Math.max(cardSize * 0.72, distanceLabel.length * distFontSize * 0.62 + 10 * s);
  const distH = distFontSize + 6 * s;

  const trimmed = showPhotoLabels !== false ? signLabel?.trim() || '' : '';
  const labelFontSize = Math.max(9, 10.5 * s);
  const labelPill =
    trimmed.length > 0
      ? {
          width: Math.min(140 * s, Math.max(cardSize, trimmed.length * labelFontSize * 0.58 + 12 * s)),
          height: labelFontSize + 6 * s,
          fontSize: labelFontSize,
          rx: 5 * s,
          text: trimmed,
        }
      : null;

  return {
    cardSize,
    cardOffsetY,
    cornerRadius,
    pad,
    innerSize,
    distBadge: {
      width: distW,
      height: distH,
      fontSize: distFontSize,
      rx: 4 * s,
    },
    labelPill,
  };
}

/**
 * Draws a normal-size Always-visible Sign on Canvas 2D using the same 56x56 white card
 * treatment as normal-size Always Photos while preserving Sign icon, distance, and label.
 */
export function drawNormalAlwaysSignOnCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    anchorX: number;
    anchorY: number;
    centerX: number;
    centerY: number;
    scale: number;
    signStyle: string;
    distanceLabel: string;
    signLabel?: string;
    showPhotoLabels?: boolean;
  }
): void {
  const {
    anchorX,
    anchorY,
    centerX,
    centerY,
    scale,
    signStyle,
    distanceLabel,
    signLabel,
    showPhotoLabels = true,
  } = params;

  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const meta = getSignStyleMeta(signStyle);
  const layout = computeNormalAlwaysSignLayout(s, distanceLabel, signLabel, showPhotoLabels);
  const half = layout.cardSize / 2;
  const cardX = centerX - half;
  const cardY = centerY - half;

  ctx.save();
  // Leader line + anchor dot (identical to normal-size Always Photos)
  ctx.beginPath();
  ctx.moveTo(anchorX, anchorY);
  ctx.lineTo(centerX, centerY);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([3, 3]);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(anchorX, anchorY, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // 56x56 white rounded card frame (identical to Photo card)
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, layout.cardSize, layout.cardSize, layout.cornerRadius);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Inner colored icon container
  const innerX = cardX + layout.pad;
  const innerY = cardY + layout.pad;
  ctx.beginPath();
  ctx.roundRect(innerX, innerY, layout.innerSize, layout.innerSize, Math.max(2, layout.cornerRadius - 2));
  ctx.fillStyle = meta.badgeBg;
  ctx.fill();

  ctx.font = `${Math.round(22 * s)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(meta.icon, centerX, centerY + 1);

  // Route-distance pill badge above card (matching Photo distance pill styling)
  if (distanceLabel) {
    const bx = centerX - layout.distBadge.width / 2;
    const by = cardY - layout.distBadge.height - 4 * s;
    ctx.beginPath();
    ctx.roundRect(bx, by, layout.distBadge.width, layout.distBadge.height, layout.distBadge.rx);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.7)';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${layout.distBadge.fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(distanceLabel, centerX, by + layout.distBadge.height / 2 + 0.5);
  }

  // Sign text pill below card (matching Photo label pill styling)
  if (layout.labelPill) {
    const lx = centerX - layout.labelPill.width / 2;
    const ly = cardY + layout.cardSize + 4 * s;
    ctx.beginPath();
    ctx.roundRect(lx, ly, layout.labelPill.width, layout.labelPill.height, layout.labelPill.rx);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${layout.labelPill.fontSize}px "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      layout.labelPill.text,
      centerX,
      ly + layout.labelPill.height / 2 + 0.5,
      layout.labelPill.width - 8 * s
    );
  }

  ctx.restore();
}

/**
 * Draws a non-photo Sign card on Canvas 2D during video export, matching the SVG sign card.
 */
export function drawSignCardOnCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    centerX: number;
    centerY: number;
    scale: number;
    opacity: number;
    signStyle: string;
    distanceLabel: string;
    signLabel?: string;
    showPhotoLabels?: boolean;
  }
): void {
  const {
    centerX,
    centerY,
    scale,
    opacity,
    signStyle,
    distanceLabel,
    signLabel,
    showPhotoLabels = true,
  } = params;

  const meta = getSignStyleMeta(signStyle);
  const trimmedLabel = showPhotoLabels !== false ? signLabel?.trim() || '' : '';
  const layout = computeSignCardLayout(scale, distanceLabel, signLabel, showPhotoLabels);
  const cardX = centerX - layout.width / 2;
  const cardY = centerY - layout.height / 2;

  ctx.save();
  ctx.globalAlpha = opacity;

  ctx.beginPath();
  ctx.roundRect(cardX, cardY, layout.width, layout.height, layout.cornerRadius);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.strokeStyle = meta.accent;
  ctx.stroke();

  // Icon badge
  const ix = cardX + layout.padX;
  const iy = centerY - layout.iconSize / 2;
  ctx.beginPath();
  ctx.roundRect(ix, iy, layout.iconSize, layout.iconSize, 7 * scale);
  ctx.fillStyle = meta.badgeBg;
  ctx.fill();

  ctx.font = `${Math.round(16 * scale)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(meta.icon, ix + layout.iconSize / 2, centerY + 1);

  // Distance + Label text
  const textX = ix + layout.iconSize + 10 * scale;
  const maxTextW = Math.max(24, layout.width - (layout.padX * 2 + layout.iconSize + 10 * scale));
  ctx.textAlign = 'left';
  if (trimmedLabel) {
    ctx.font = `700 ${layout.fontSize}px "Inter", sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(trimmedLabel, textX, cardY + layout.padY + layout.fontSize * 0.55, maxTextW);

    ctx.font = `700 ${layout.distFontSize}px "JetBrains Mono", monospace`;
    ctx.fillStyle = meta.accent;
    ctx.fillText(distanceLabel, textX, cardY + layout.height - layout.padY - layout.distFontSize * 0.4, maxTextW);
  } else {
    ctx.font = `700 ${layout.distFontSize}px "JetBrains Mono", monospace`;
    ctx.fillStyle = meta.accent;
    ctx.fillText(distanceLabel, textX, centerY + 0.5, maxTextW);
  }

  ctx.restore();
}

export interface MapCreditLayout {
  text: string;
  textColor: string;
  backgroundColor: string;
  fontSize: number;
  fontFamily: string;
  rectX: number;
  rectY: number;
  rectWidth: number;
  rectHeight: number;
  borderRadius: number;
  textX: number;
  textY: number;
}

/**
 * Shared layout calculation for Map Attribution Credit across SVG preview and Canvas 2D export.
 */
export function computeMapCreditLayout(
  config: Partial<MapCreditConfig> | undefined,
  frame: CanvasFrame,
  viewportScale: number
): MapCreditLayout {
  const s = Number.isFinite(viewportScale) && viewportScale > 0 ? viewportScale : 1;
  const resolved = resolveMapCreditConfig(config);
  const fontSize = Math.max(6, 14 * s);
  const fontFamily = '"Inter", sans-serif';
  const font = `500 ${fontSize}px ${fontFamily}`;
  const textWidth = measureTextWidthPx(resolved.text, font, fontSize);
  const padX = 7 * s;
  const padY = 4 * s;
  const marginRight = 10 * s;
  const marginBottom = 8 * s;

  const rectWidth = textWidth + padX * 2;
  const rectHeight = fontSize + padY * 2;
  const rectX = frame.x + frame.width - marginRight - rectWidth;
  const rectY = frame.y + frame.height - marginBottom - rectHeight;
  const borderRadius = 4 * s;
  const textX = rectX + rectWidth / 2;
  const textY = rectY + rectHeight / 2 + fontSize * 0.34;

  return {
    text: resolved.text,
    textColor: resolved.textColor,
    backgroundColor: resolved.backgroundColor,
    fontSize,
    fontFamily,
    rectX,
    rectY,
    rectWidth,
    rectHeight,
    borderRadius,
    textX,
    textY,
  };
}

/**
 * Draws the Map Attribution Credit badge (background rectangle + text) at bottom-right
 * during Canvas 2D export.
 */
export function drawMapCreditOnCanvas(
  ctx: CanvasRenderingContext2D,
  frame: CanvasFrame,
  viewportScale: number,
  config?: Partial<MapCreditConfig>
): void {
  const layout = computeMapCreditLayout(config, frame, viewportScale);
  ctx.save();

  ctx.fillStyle = layout.backgroundColor;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(layout.rectX, layout.rectY, layout.rectWidth, layout.rectHeight, layout.borderRadius);
  } else {
    ctx.rect(layout.rectX, layout.rectY, layout.rectWidth, layout.rectHeight);
  }
  ctx.fill();

  ctx.font = `500 ${layout.fontSize}px ${layout.fontFamily}`;
  ctx.fillStyle = layout.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(layout.text, layout.textX, layout.textY);

  ctx.restore();
}
