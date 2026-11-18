import type {
  CameraBlock,
  CameraModePreset,
  CameraSettings,
  RoutePoint,
} from '../types/index.ts';

export interface RouteBounds {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes MapLibre fitBounds padding so that the route fits inside `frame`
 * within a `viewW x viewH` canvas with a consistent proportional margin (48/1080).
 * Shared by both Whole Tour Preview and Create Video export so compositions match.
 */
export function computeWholeTourFitPadding(
  viewW: number,
  viewH: number,
  frame: FrameRect
): { top: number; bottom: number; left: number; right: number } {
  const minDim = Math.max(1, Math.min(frame.width, frame.height));
  const margin = Math.max(12, Math.round(minDim * (48 / 1080)));
  return {
    top: Math.max(0, Math.round(frame.y + margin)),
    bottom: Math.max(0, Math.round(viewH - (frame.y + frame.height) + margin)),
    left: Math.max(0, Math.round(frame.x + margin)),
    right: Math.max(0, Math.round(viewW - (frame.x + frame.width) + margin)),
  };
}

export const FLY_ALONG_MIN_ZOOM = 10.0;
export const FLY_ALONG_MAX_ZOOM = 16.0;
export const FLY_ALONG_DEFAULT_ZOOM = 12.0;

/**
 * Clamps Fly Along zoom to the safe range [10.0, 16.0] (default 12.0) so the
 * camera neither gets excessively close to the route nor zooms out too far.
 */
export function clampFlyAlongZoom(zoom?: number): number {
  if (typeof zoom !== 'number' || !Number.isFinite(zoom)) return FLY_ALONG_DEFAULT_ZOOM;
  return Math.max(
    FLY_ALONG_MIN_ZOOM,
    Math.min(FLY_ALONG_MAX_ZOOM, Math.round(zoom * 10) / 10)
  );
}

export function clampWholeTourZoomOffset(offset?: number): number {
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return 0;
  return Math.max(-4.0, Math.min(0.0, Math.round(offset * 10) / 10));
}

/**
 * Computes the safe Whole Route zoom level from the fitted bounds zoom `fitZoom`
 * and user `zoomOffset` (<= 0). Never exceeds `fitZoom`, ensuring the route is never cropped.
 */
export function computeSafeWholeTourZoom(fitZoom: number, zoomOffset?: number): number {
  const safeFit = Number.isFinite(fitZoom) ? fitZoom : 8;
  const safeOffset = clampWholeTourZoomOffset(zoomOffset);
  return Math.max(1.0, Math.min(safeFit, safeFit + safeOffset));
}

/**
 * Builds a cache key for Whole Tour fitBounds that invalidates whenever the
 * route endpoints, aspect ratio, frame dimensions, or zoom offset change.
 */
export function buildWholeTourFramingKey(
  points: RoutePoint[],
  aspect: string,
  frame: FrameRect,
  zoomOffset: number = 0
): string {
  if (!points || points.length === 0) return '';
  const first = points[0];
  const last = points[points.length - 1];
  const safeOffset = clampWholeTourZoomOffset(zoomOffset);
  return `${points.length}-${first.lat.toFixed(4)},${first.lng.toFixed(4)}-${last.lat.toFixed(4)},${last.lng.toFixed(4)}-${aspect}-${Math.round(frame.width)}x${Math.round(frame.height)}-z${safeOffset.toFixed(1)}`;
}

/**
 * Computes shortest signed angular difference along circular arc [-180, +180].
 */
export function shortestAngularDiff(targetDeg: number, currentDeg: number): number {
  return ((((targetDeg - currentDeg + 540) % 360) + 360) % 360) - 180;
}

/**
 * Computes bounding box from route points
 */
export function computeRouteBounds(points: RoutePoint[]): RouteBounds | null {
  if (!points || points.length === 0) return null;
  let minLng = points[0].lng;
  let maxLng = points[0].lng;
  let minLat = points[0].lat;
  let maxLat = points[0].lat;

  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
  }

  return { minLng, minLat, maxLng, maxLat };
}

/**
 * Maps a CameraModePreset into a primary CameraBlock covering [0, duration].
 * Tripod and Orbit blocks remain preserved separately in the project timeline.
 */
export function mapPresetToCameraBlocks(
  preset: CameraModePreset,
  points: RoutePoint[],
  settings?: Partial<CameraSettings>
): CameraBlock[] {
  const centerPoint: [number, number] =
    points && points.length > 0
      ? [points[0].lng, points[0].lat]
      : [0, 0];

  const bounds = computeRouteBounds(points);
  const midPoint: [number, number] = bounds
    ? [(bounds.minLng + bounds.maxLng) / 2, (bounds.minLat + bounds.maxLat) / 2]
    : centerPoint;

  switch (preset) {
    case 'fly_along':
      return [
        {
          id: `cam-${Date.now()}-fly-along`,
          tRatio: 0,
          kind: 'follow',
          followOrient: 'heading', // direction_of_travel
          center: centerPoint,
          pitch: settings?.pitch ?? 50,
          zoom: clampFlyAlongZoom(settings?.zoom),
          bearing: settings?.bearing ?? 0,
          easing: 'smooth',
        },
      ];

    case 'follow_north_up':
      return [
        {
          id: `cam-${Date.now()}-north-up`,
          tRatio: 0,
          kind: 'follow',
          followOrient: 'north', // same_direction_up
          center: centerPoint,
          pitch: settings?.pitch ?? 35,
          zoom: settings?.zoom ?? 14,
          bearing: 0,
          easing: 'smooth',
        },
      ];

    case 'whole_tour':
      return [
        {
          id: `cam-${Date.now()}-whole-tour`,
          tRatio: 0,
          kind: 'still',
          center: midPoint,
          pitch: settings?.pitch ?? 10,
          zoom: settings?.zoom ?? 10, // Dynamic fitBounds applied by MapViewer
          bearing: 0,
          easing: 'smooth',
        },
      ];

    default:
      return [
        {
          id: `cam-${Date.now()}-default`,
          tRatio: 0,
          kind: 'follow',
          followOrient: 'heading',
          center: centerPoint,
          pitch: 55,
          zoom: 15,
          bearing: 0,
        },
      ];
  }
}
