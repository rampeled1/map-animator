import type { RoutePoint } from '../types/index.ts';

export const PLANE_TRANSPORT_MODES: readonly string[] = [
  'plane',
  'sportsplane',
  'floatplane',
  'fighter',
  'bomber',
  'helicopter',
  'drone',
  'balloon',
  'sailplane',
  'paramotor',
  'hangglider',
  'paraglider',
];

/**
 * Independent check for Plane / Air transport modes.
 * Kept strictly separate from Boat mode.
 */
export function isPlaneTransportMode(transport?: string | null): boolean {
  if (!transport) return false;
  return PLANE_TRANSPORT_MODES.includes(transport);
}

/**
 * Independent Plane mode route geometry generator (80-step flight arc).
 * Does not call or depend on Boat mode geometry functions.
 */
export function buildPlaneSegmentPoints(
  start: { lng: number; lat: number },
  end: { lng: number; lat: number }
): RoutePoint[] {
  const legPoints: RoutePoint[] = [];
  const steps = 80;
  const dLng = end.lng - start.lng;
  const dLat = end.lat - start.lat;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const arc = Math.sin(t * Math.PI);
    legPoints.push({
      lng: start.lng + dLng * t,
      lat: start.lat + dLat * t,
      ele: Math.round(arc * 8500),
    });
  }
  return legPoints;
}

/**
 * Independent Plane mode SVG route visibility rule:
 * keeps the complete 2D SVG route and vehicle visible during editing,
 * Quick Route Preview, Timeline Playback, and Export unless explicitly hidden.
 */
export function shouldHidePlaneSvgRoute(hideLine?: boolean): boolean {
  return Boolean(hideLine);
}
