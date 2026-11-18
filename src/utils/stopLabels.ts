import type { RouteStop } from '../types/index.ts';

export interface StopLabelDescriptor {
  id: string;
  lng: number;
  lat: number;
  pinColor: string;
  label: string;
  lines: string[];
  pillWidth: number;
  pillHeight: number;
  pillOffsetY: number;
}

export interface FrameBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isValidStopCoord(stop: Pick<RouteStop, 'lng' | 'lat'>): boolean {
  return (
    typeof stop.lng === 'number' &&
    typeof stop.lat === 'number' &&
    !Number.isNaN(stop.lng) &&
    !Number.isNaN(stop.lat) &&
    (stop.lng !== 0 || stop.lat !== 0)
  );
}

/**
 * Wraps long stop labels into at most two balanced lines when exceeding `maxCharsPerLine`.
 * Short labels remain on a single line.
 */
export function wrapStopLabelLines(text: string, maxCharsPerLine: number = 22): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxCharsPerLine) return [trimmed];

  const mid = Math.floor(trimmed.length / 2);
  let bestSpaceIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === ' ') {
      const dist = Math.abs(i - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestSpaceIdx = i;
      }
    }
  }

  if (bestSpaceIdx > 0 && bestSpaceIdx < trimmed.length - 1) {
    const line1 = trimmed.slice(0, bestSpaceIdx).trim();
    const line2 = trimmed.slice(bestSpaceIdx + 1).trim();
    if (line1 && line2) {
      return [line1, line2];
    }
  }

  // Fallback for unbroken strings with no spaces
  return [trimmed.slice(0, mid), trimmed.slice(mid)];
}

/**
 * Builds visual descriptors (pin color, label text, wrapped lines, pill dimensions)
 * for all valid canonical stops, matching the editor's existing Start / Intermediate Stop / Destination styling.
 */
export function buildStopLabelDescriptors(stops: RouteStop[] = []): StopLabelDescriptor[] {
  const validStops = stops.filter(isValidStopCoord);
  return validStops.map((stop, idx) => {
    const isStart = idx === 0;
    const isDest = idx === validStops.length - 1;
    const pinColor = isStart ? '#10b981' : isDest ? '#f97316' : '#0284c7';
    const rawLabel =
      stop.showLabel === false
        ? ''
        : stop.customLabel ||
          stop.placeName ||
          (isStart ? 'Start' : isDest ? 'Destination' : `Stop ${idx + 1}`);
    const lines = wrapStopLabelLines(rawLabel);
    const maxLineLen = lines.length > 0 ? Math.max(...lines.map((l) => l.length)) : 0;
    const pillWidth = maxLineLen > 0 ? maxLineLen * 6.5 + 16 : 0;
    const isTwoLines = lines.length >= 2;
    const pillHeight = isTwoLines ? 34 : 20;
    const pillOffsetY = isTwoLines ? -55 : -48;
    return {
      id: stop.id,
      lng: stop.lng,
      lat: stop.lat,
      pinColor,
      label: rawLabel,
      lines,
      pillWidth,
      pillHeight,
      pillOffsetY,
    };
  });
}

/**
 * Clamps a stop label pill's horizontal offset `dx` so it stays inside `frame`
 * with an 8px margin, preventing clipping at video frame edges.
 */
export function computeClampedLabelOffsetX(
  anchorX: number,
  pillWidth: number,
  frame: FrameBounds,
  margin: number = 8
): number {
  if (pillWidth <= 0 || frame.width <= 0) return 0;
  const halfW = pillWidth / 2;
  const minCenterX = frame.x + margin + halfW;
  const maxCenterX = frame.x + frame.width - margin - halfW;
  if (minCenterX > maxCenterX) {
    return frame.x + frame.width / 2 - anchorX;
  }
  const clampedCenterX = Math.max(minCenterX, Math.min(maxCenterX, anchorX));
  return clampedCenterX - anchorX;
}

export const STOP_PIN_BASE_SCALE = 1.65;

/**
 * Draws a canonical stop pin + pill label on a 2D Canvas (used during video export)
 * matching the editor's SVG appearance at every output resolution.
 */
export function drawStopPinAndLabelOnCanvas(
  ctx: CanvasRenderingContext2D,
  desc: StopLabelDescriptor,
  anchorX: number,
  anchorY: number,
  scale: number,
  frame: FrameBounds,
  labelScale: number = 1.0,
  labelOpacity: number = 1.0
): void {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const pinScale = safeScale * STOP_PIN_BASE_SCALE;

  ctx.save();
  ctx.translate(anchorX, anchorY);
  ctx.scale(pinScale, pinScale);

  // Ground drop shadow
  ctx.beginPath();
  ctx.ellipse(0, 0, 10, 4, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fill();

  // Pin shape (exact match to SVG path)
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-3, -8, -14, -16, -14, -26);
  ctx.bezierCurveTo(-14, -35, -8, -41, 0, -41);
  ctx.bezierCurveTo(8, -41, 14, -35, 14, -26);
  ctx.bezierCurveTo(14, -16, 3, -8, 0, 0);
  ctx.closePath();
  ctx.fillStyle = desc.pinColor;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // Inner white dot
  ctx.beginPath();
  ctx.arc(0, -26, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Stop name pill badge
  if (desc.lines.length > 0) {
    const safeLabelScale = Math.max(0.6, Math.min(1.6, Number.isFinite(labelScale) ? labelScale : 1));
    const safeLabelOpacity = Math.max(0.1, Math.min(1.0, Number.isFinite(labelOpacity) ? labelOpacity : 1));
    const scaledW = desc.pillWidth * safeLabelScale * pinScale;
    const dx = computeClampedLabelOffsetX(anchorX, scaledW, frame, 8 * safeScale) / pinScale;
    const pillY = desc.pillOffsetY - ((safeLabelScale - 1) * desc.pillHeight * 0.5);

    ctx.save();
    ctx.globalAlpha *= safeLabelOpacity;
    ctx.translate(dx, pillY);
    ctx.scale(safeLabelScale, safeLabelScale);

    const x = -desc.pillWidth / 2;
    const y = -desc.pillHeight / 2 - 1;
    const w = desc.pillWidth;
    const h = desc.pillHeight;
    const r = 10;

    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = '#0f172ae6';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = desc.pinColor;
    ctx.stroke();

    ctx.font = '700 10.5px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    if (desc.lines.length === 1) {
      ctx.fillText(desc.lines[0], 0, 3);
    } else {
      ctx.fillText(desc.lines[0], 0, -3);
      ctx.fillText(desc.lines[1], 0, 10);
    }
    ctx.restore();
  }

  ctx.restore();
}
