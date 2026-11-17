import type { RouteStop } from '../types/index.ts';

export interface StopLabelDescriptor {
  id: string;
  lng: number;
  lat: number;
  pinColor: string;
  label: string;
  pillWidth: number;
  pillHeight: number;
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
 * Builds visual descriptors (pin color, label text, pill dimensions) for all valid canonical stops,
 * matching the editor's existing Start / Intermediate Stop / Destination styling.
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
    const pillWidth = rawLabel ? rawLabel.length * 6.5 + 16 : 0;
    return {
      id: stop.id,
      lng: stop.lng,
      lat: stop.lat,
      pinColor,
      label: rawLabel,
      pillWidth,
      pillHeight: 20,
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

/**
 * Draws a canonical stop pin + pill label on a 2D Canvas (used during video export)
 * matching the editor's SVG appearance.
 */
export function drawStopPinAndLabelOnCanvas(
  ctx: CanvasRenderingContext2D,
  desc: StopLabelDescriptor,
  anchorX: number,
  anchorY: number,
  scale: number,
  frame: FrameBounds
): void {
  ctx.save();
  ctx.translate(anchorX, anchorY);

  // Ground drop shadow
  ctx.beginPath();
  ctx.ellipse(0, 0, 10 * scale, 4 * scale, 0, 0, Math.PI * 2);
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
  ctx.arc(0, -26 * scale, 4.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Stop name pill badge
  if (desc.label) {
    const dx = computeClampedLabelOffsetX(anchorX, desc.pillWidth, frame);
    const pillY = -48 * scale;
    const x = dx - desc.pillWidth / 2;
    const y = pillY - 11;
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
    ctx.fillText(desc.label, dx, pillY + 3);
  }

  ctx.restore();
}
