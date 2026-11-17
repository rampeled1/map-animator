import type { RoutePoint } from '../types/index.ts';

/**
 * Chaikin's algorithm for curve smoothing (Make it smooth in Route menu)
 */
export function chaikinSmooth(points: RoutePoint[], iterations: number = 2): RoutePoint[] {
  if (points.length <= 2) return points;

  let current = [...points];

  for (let it = 0; it < iterations; it++) {
    const smoothed: RoutePoint[] = [];
    smoothed.push(current[0]);

    for (let i = 0; i < current.length - 1; i++) {
      const p0 = current[i];
      const p1 = current[i + 1];

      // If either point is marked as a sharp corner, don't round across it
      if (p0.sharpCorner || p1.sharpCorner) {
        smoothed.push(p0);
        smoothed.push(p1);
        continue;
      }

      const q: RoutePoint = {
        lng: 0.75 * p0.lng + 0.25 * p1.lng,
        lat: 0.75 * p0.lat + 0.25 * p1.lat,
        ele: p0.ele !== undefined && p1.ele !== undefined ? 0.75 * p0.ele + 0.25 * p1.ele : p0.ele,
        time: p0.time !== undefined && p1.time !== undefined ? Math.round(0.75 * p0.time + 0.25 * p1.time) : p0.time,
      };

      const r: RoutePoint = {
        lng: 0.25 * p0.lng + 0.75 * p1.lng,
        lat: 0.25 * p0.lat + 0.75 * p1.lat,
        ele: p0.ele !== undefined && p1.ele !== undefined ? 0.25 * p0.ele + 0.75 * p1.ele : p1.ele,
        time: p0.time !== undefined && p1.time !== undefined ? Math.round(0.25 * p0.time + 0.75 * p1.time) : p1.time,
      };

      smoothed.push(q);
      smoothed.push(r);
    }

    smoothed.push(current[current.length - 1]);
    current = smoothed;
  }

  return current;
}

const EARTH_RADIUS_M = 6371000;

/**
 * Computes perpendicular distance (in meters) from point `p` to segment `[a, b]`
 * using a local equirectangular projection centered on `a`.
 */
function perpendicularDistanceMeters(
  p: { lng: number; lat: number },
  a: { lng: number; lat: number },
  b: { lng: number; lat: number }
): number {
  const cosLat = Math.cos(((a.lat + b.lat) * 0.5 * Math.PI) / 180);
  const radPerDeg = Math.PI / 180;
  const ax = 0;
  const ay = 0;
  const bx = (b.lng - a.lng) * radPerDeg * EARTH_RADIUS_M * cosLat;
  const by = (b.lat - a.lat) * radPerDeg * EARTH_RADIUS_M;
  const px = (p.lng - a.lng) * radPerDeg * EARTH_RADIUS_M * cosLat;
  const py = (p.lat - a.lat) * radPerDeg * EARTH_RADIUS_M;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Ramer-Douglas-Peucker (RDP) polyline simplification in meters.
 * Always preserves the exact first and last points (`points[0]` and `points[points.length - 1]`).
 */
export function simplifyPolyline<T extends { lng: number; lat: number }>(
  points: T[],
  toleranceMeters: number = 15
): T[] {
  if (points.length <= 2 || toleranceMeters <= 0) return [...points];

  const first = points[0];
  const last = points[points.length - 1];

  let maxDist = 0;
  let maxIdx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistanceMeters(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }

  if (maxDist > toleranceMeters && maxIdx > 0) {
    const left = simplifyPolyline(points.slice(0, maxIdx + 1), toleranceMeters);
    const right = simplifyPolyline(points.slice(maxIdx), toleranceMeters);
    return [...left.slice(0, -1), ...right];
  }

  return [first, last];
}
