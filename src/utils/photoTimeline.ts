import type { CameraModePreset, MapSign, OverlayConfig, RoutePoint } from '../types/index.ts';
import { getAppConfig } from '../config/appConfig.ts';
import {
  haversineDistanceKm,
  type PrecomputedProjectTimeline,
} from './routeTiming.ts';

export function getMaxPhotosPerScene(): number {
  try {
    return getAppConfig()?.limits?.maxPhotosPerScene ?? 10;
  } catch {
    return 10;
  }
}

export const MAX_PHOTOS_PER_SCENE = 10;
export const PHOTO_EXIT_DURATION_SEC = 0.5;
export const DEFAULT_PHOTO_DISPLAY_SEC = 2.0;
export const METRIC_TRIGGER_LEAD_KM = 0.1;
export const IMPERIAL_TRIGGER_LEAD_KM = 0.1 * 1.609344; // 0.1 mile in km
export const NAUTICAL_TRIGGER_LEAD_KM = 0.1 * 1.852; // 0.1 nautical mile in km

export interface ScheduledPhotoItem {
  sign: MapSign;
  originalIndex: number;
  routeDistanceKm: number;
  triggerDistanceKm: number;
  tTriggerSec: number;
  tStartSec: number;
  displayDurationSec: number;
  tShowEndSec: number;
  tExitEndSec: number;
  enlargeDurationSec: number;
}

export interface ScenePhotoSchedule {
  sceneIndex: number;
  sceneDurationSec: number;
  totalRouteDistanceKm: number;
  items: ScheduledPhotoItem[];
}

export type PhotoAnimationPhase = 'entering' | 'holding' | 'exiting';

export interface ActivePhotoPresentation {
  item: ScheduledPhotoItem;
  phase: PhotoAnimationPhase;
  enlargeProgress: number; // 0..1 (0 = anchored, 1 = fixed top-right slot)
  exitProgress: number; // 0..1 (0 = full, 1 = exited)
  opacity: number; // 0..1
  leaderOpacity: number; // 0..1
  scaleFactor: number; // 1 -> 0.72 during exit
}

export interface PhotoLayoutRect {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  targetWidth: number;
  targetHeight: number;
  anchorX: number | null;
  anchorY: number | null;
  leaderOpacity: number;
  opacity: number;
  cornerRadius: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Counts photo signs in a scene.
 */
export function getPhotoCount(signs: MapSign[]): number {
  if (!Array.isArray(signs)) return 0;
  let count = 0;
  for (const s of signs) {
    if (s.style === 'photo') count++;
  }
  return count;
}

/**
 * Checks whether `countToAdd` photos can be added to a scene under the 10-photo limit.
 * Existing scenes with >10 photos are preserved; additions remain disabled until count < 10.
 */
export function getPhotoLimitStatus(
  signs: MapSign[],
  countToAdd = 1,
  configuredMax = getMaxPhotosPerScene()
): {
  currentCount: number;
  maxCount: number;
  remaining: number;
  allowedToAdd: number;
  atLimit: boolean;
} {
  const currentCount = getPhotoCount(signs);
  const maxCount = Math.max(1, configuredMax);
  const remaining = Math.max(0, maxCount - currentCount);
  const safeAdd = Math.max(0, Math.floor(countToAdd));
  return {
    currentCount,
    maxCount,
    remaining,
    allowedToAdd: Math.min(remaining, safeAdd),
    atLimit: currentCount >= maxCount,
  };
}

/**
 * Returns the distance before a photo's route position at which it begins appearing.
 * Preserves the 0.1 km (metric) / 0.1 mile (imperial) trigger threshold.
 */
export function getPhotoTriggerLeadKm(unit?: OverlayConfig['unit']): number {
  if (unit === 'imperial') return IMPERIAL_TRIGGER_LEAD_KM;
  if (unit === 'nautical') return NAUTICAL_TRIGGER_LEAD_KM;
  return METRIC_TRIGGER_LEAD_KM;
}

/**
 * Computes cumulative geodesic distances along `routePoints` in km.
 */
export function computeRouteCumulativeDistancesKm(routePoints: RoutePoint[]): number[] {
  if (!Array.isArray(routePoints) || routePoints.length === 0) return [];
  const cum: number[] = [0];
  let acc = 0;
  for (let i = 1; i < routePoints.length; i++) {
    acc += haversineDistanceKm(routePoints[i - 1], routePoints[i]);
    cum.push(acc);
  }
  return cum;
}

/**
 * Deterministically projects a geographic point [lng, lat] onto `routePoints`
 * in local meters (equirectangular with cos(lat) scaling) and returns the
 * accumulated route distance in km at the closest polyline projection.
 */
export function projectPointOntoRouteDistanceKm(
  lng: number,
  lat: number,
  routePoints: RoutePoint[],
  cumulativeDistancesKm?: number[]
): number {
  if (!Array.isArray(routePoints) || routePoints.length === 0) return 0;
  if (routePoints.length === 1) return 0;

  const cum =
    cumulativeDistancesKm && cumulativeDistancesKm.length === routePoints.length
      ? cumulativeDistancesKm
      : computeRouteCumulativeDistancesKm(routePoints);

  const cosLat = Math.cos((lat * Math.PI) / 180);
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * Math.max(0.01, Math.abs(cosLat));

  let bestDistSqM = Infinity;
  let bestRouteDistKm = 0;

  for (let i = 0; i < routePoints.length - 1; i++) {
    const a = routePoints[i];
    const b = routePoints[i + 1];

    const ax = (a.lng - lng) * metersPerDegLng;
    const ay = (a.lat - lat) * metersPerDegLat;
    const bx = (b.lng - lng) * metersPerDegLng;
    const by = (b.lat - lat) * metersPerDegLat;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;

    let t = 0;
    if (abLenSq > 1e-9) {
      // Closest point to origin (0, 0) on segment A -> B
      t = Math.max(0, Math.min(1, -(ax * abx + ay * aby) / abLenSq));
    }

    const px = ax + t * abx;
    const py = ay + t * aby;
    const distSqM = px * px + py * py;

    if (distSqM < bestDistSqM) {
      bestDistSqM = distSqM;
      const segStartKm = cum[i];
      const segEndKm = cum[i + 1];
      bestRouteDistKm = segStartKm + t * (segEndKm - segStartKm);
    }
  }

  return bestRouteDistKm;
}

export function formatPhotoDistanceKm(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return '0 km';
  return `${Math.round(distanceKm)} km`;
}

export interface SegmentProjectionResult {
  distanceKm: number;
  nearestMeters: number;
  isAmbiguous: boolean;
}

/**
 * Projects a photo coordinate onto multiple route segments without introducing artificial
 * connecting distances between disconnected segments.
 * Preserves an explicit `routeDistanceKm` if provided (e.g. to disambiguate loops/out-and-back).
 */
export function projectPointOntoSegmentsDistanceKm(
  lng: number,
  lat: number,
  segments: Array<{ geometry: RoutePoint[] }>,
  explicitRouteDistanceKm?: number
): SegmentProjectionResult {
  if (explicitRouteDistanceKm !== undefined && Number.isFinite(explicitRouteDistanceKm)) {
    return {
      distanceKm: Math.max(0, explicitRouteDistanceKm),
      nearestMeters: 0,
      isAmbiguous: false,
    };
  }

  let accKm = 0;
  let bestDistSqM = Infinity;
  let bestKm = 0;
  let secondBestDistSqM = Infinity;
  let bestSegmentIdx = -1;

  const cosLat = Math.cos((lat * Math.PI) / 180);
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * Math.max(0.01, Math.abs(cosLat));

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const geom = segments[sIdx]?.geometry;
    if (!Array.isArray(geom) || geom.length === 0) continue;
    if (geom.length === 1) continue;

    const segCum = computeRouteCumulativeDistancesKm(geom);
    let segBestDistSqM = Infinity;
    let segBestLocalKm = 0;

    for (let i = 0; i < geom.length - 1; i++) {
      const a = geom[i];
      const b = geom[i + 1];
      const ax = (a.lng - lng) * metersPerDegLng;
      const ay = (a.lat - lat) * metersPerDegLat;
      const bx = (b.lng - lng) * metersPerDegLng;
      const by = (b.lat - lat) * metersPerDegLat;
      const abx = bx - ax;
      const aby = by - ay;
      const abLenSq = abx * abx + aby * aby;
      let t = 0;
      if (abLenSq > 1e-9) {
        t = Math.max(0, Math.min(1, -(ax * abx + ay * aby) / abLenSq));
      }
      const px = ax + t * abx;
      const py = ay + t * aby;
      const distSqM = px * px + py * py;
      if (distSqM < segBestDistSqM) {
        segBestDistSqM = distSqM;
        segBestLocalKm = segCum[i] + t * (segCum[i + 1] - segCum[i]);
      }
    }

    const globalKm = accKm + segBestLocalKm;
    if (segBestDistSqM < bestDistSqM) {
      if (bestSegmentIdx !== -1) {
        secondBestDistSqM = bestDistSqM;
      }
      bestDistSqM = segBestDistSqM;
      bestKm = globalKm;
      bestSegmentIdx = sIdx;
    } else if (segBestDistSqM < secondBestDistSqM) {
      secondBestDistSqM = segBestDistSqM;
    }

    accKm += segCum[segCum.length - 1] || 0;
  }

  const nearestM = Number.isFinite(bestDistSqM) ? Math.sqrt(bestDistSqM) : 0;
  const secondM = Number.isFinite(secondBestDistSqM) ? Math.sqrt(secondBestDistSqM) : Infinity;
  const isAmbiguous = Number.isFinite(secondM) && Math.abs(secondM - nearestM) <= 25;

  return {
    distanceKm: bestKm,
    nearestMeters: nearestM,
    isAmbiguous,
  };
}

/**
 * Resolves a photo sign's assigned distance along the route in km.
 * Uses explicit `routeDistanceKm` if present, otherwise projects its GPS coordinates onto the route.
 */
export function resolvePhotoRouteDistanceKm(
  sign: Pick<MapSign, 'lng' | 'lat' | 'routeDistanceKm'>,
  routePoints: RoutePoint[],
  totalRouteDistanceKm: number,
  cumulativeDistancesKm?: number[]
): number {
  const safeTotal = Math.max(0, Number.isFinite(totalRouteDistanceKm) ? totalRouteDistanceKm : 0);
  if (sign.routeDistanceKm !== undefined && Number.isFinite(sign.routeDistanceKm)) {
    return Math.max(0, Math.min(safeTotal > 0 ? safeTotal : sign.routeDistanceKm, sign.routeDistanceKm));
  }
  const projectedKm = projectPointOntoRouteDistanceKm(
    sign.lng,
    sign.lat,
    routePoints,
    cumulativeDistancesKm
  );
  return safeTotal > 0 ? Math.max(0, Math.min(safeTotal, projectedKm)) : Math.max(0, projectedKm);
}

function getRouteDistanceKmAtRouteClock(
  precomputed: PrecomputedProjectTimeline,
  routeClockSec: number
): number {
  const { totalDistanceKm, totalRouteDurationSec, legacyNetRouteTimeSec, segmentTimings } =
    precomputed;
  if (totalDistanceKm <= 0) return 0;

  if (legacyNetRouteTimeSec !== null) {
    const progress =
      legacyNetRouteTimeSec > 0
        ? clamp01(routeClockSec / legacyNetRouteTimeSec)
        : 0;
    return progress * totalDistanceKm;
  }

  if (segmentTimings.length === 0 || totalRouteDurationSec <= 0) {
    return 0;
  }

  const clampedClock = Math.max(0, Math.min(totalRouteDurationSec, routeClockSec));
  let lo = 0;
  let hi = segmentTimings.length - 1;
  let segIdx = hi;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segmentTimings[mid];
    const isLast = mid === segmentTimings.length - 1;
    if (clampedClock < seg.endRouteClockSec || (isLast && clampedClock <= seg.endRouteClockSec)) {
      segIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const seg = segmentTimings[segIdx];
  if (seg.durationSec <= 0) {
    return seg.endDistanceProgress * totalDistanceKm;
  }
  const segRatio = clamp01((clampedClock - seg.startRouteClockSec) / seg.durationSec);
  return seg.startDistanceKm + segRatio * seg.distanceKm;
}

/**
 * Inverts a target route distance (in km) into the local time (in seconds) within `sceneIndex`
 * using the authoritative `PrecomputedProjectTimeline`.
 * Returns `null` if the photo's route position falls outside this scene's active route range.
 */
export function findLocalTimeForRouteDistanceKm(
  precomputed: PrecomputedProjectTimeline | null,
  sceneIndex: number,
  sceneDurationSec: number,
  photoDistanceKm: number,
  triggerDistanceKm: number,
  totalRouteDistanceKm: number
): number | null {
  const safeSceneDur = Math.max(0, Number.isFinite(sceneDurationSec) ? sceneDurationSec : 0);
  if (safeSceneDur <= 0 || totalRouteDistanceKm <= 0) {
    return null;
  }

  if (!precomputed || !precomputed.ok || precomputed.sceneEntries.length === 0) {
    // Fallback for routes without segment precomputation (e.g. manual freehand/GPX)
    const ratio = clamp01(triggerDistanceKm / totalRouteDistanceKm);
    return ratio * safeSceneDur;
  }

  const entry =
    precomputed.sceneEntries[
      Math.max(0, Math.min(precomputed.sceneEntries.length - 1, sceneIndex))
    ];
  if (!entry || entry.duration <= 0) {
    return null;
  }

  const sceneStartDistKm = getRouteDistanceKmAtRouteClock(
    precomputed,
    entry.accumRouteClockSec
  );
  const sceneEndDistKm = getRouteDistanceKmAtRouteClock(
    precomputed,
    entry.accumRouteClockSec + entry.activeRouteInScene
  );

  // Align photo/trigger distance to precomputed.totalDistanceKm scale so
  // route-end photos (totalRouteDistanceKm) map cleanly to sceneEndDistKm.
  const distScale =
    totalRouteDistanceKm > 0 && precomputed.totalDistanceKm > 0
      ? precomputed.totalDistanceKm / totalRouteDistanceKm
      : 1;
  const alignedPhotoDistKm = photoDistanceKm * distScale;
  const alignedTriggerDistKm = triggerDistanceKm * distScale;

  // Multi-scene boundary check:
  // If the photo's assigned route position is strictly before or after this scene's route range,
  // it does not belong to this scene's route travel.
  const eps = 1e-6;
  if (alignedPhotoDistKm < sceneStartDistKm - eps || alignedPhotoDistKm > sceneEndDistKm + eps) {
    return null;
  }

  // If trigger distance is at or before the start of this scene's route travel,
  // it triggers immediately when route travel begins in this scene.
  if (alignedTriggerDistKm <= sceneStartDistKm + eps) {
    return entry.holdStart + entry.offsetInScene;
  }

  if (entry.activeRouteInScene <= 0) {
    return null;
  }

  const targetDistKm = Math.min(sceneEndDistKm, alignedTriggerDistKm);

  if (precomputed.legacyNetRouteTimeSec !== null) {
    const targetRouteClock =
      precomputed.totalDistanceKm > 0
        ? (targetDistKm / precomputed.totalDistanceKm) * precomputed.legacyNetRouteTimeSec
        : entry.accumRouteClockSec;
    const localOffset = Math.max(0, targetRouteClock - entry.accumRouteClockSec);
    return Math.min(entry.duration, entry.holdStart + entry.offsetInScene + localOffset);
  }

  // Invert segmentTimings for targetDistKm
  const segs = precomputed.segmentTimings;
  if (segs.length === 0) {
    return entry.holdStart + entry.offsetInScene;
  }

  let lo = 0;
  let hi = segs.length - 1;
  let segIdx = hi;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segs[mid];
    const segEndKm = seg.startDistanceKm + seg.distanceKm;
    const isLast = mid === segs.length - 1;
    if (targetDistKm <= segEndKm + eps || isLast) {
      segIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const seg = segs[segIdx];
  const segRatio =
    seg.distanceKm > 0 ? clamp01((targetDistKm - seg.startDistanceKm) / seg.distanceKm) : 0;
  const targetRouteClock = seg.startRouteClockSec + segRatio * seg.durationSec;
  const clampedClock = Math.max(
    entry.accumRouteClockSec,
    Math.min(entry.accumRouteClockSec + entry.activeRouteInScene, targetRouteClock)
  );
  const localTime =
    entry.holdStart + entry.offsetInScene + (clampedClock - entry.accumRouteClockSec);

  return Math.max(0, Math.min(entry.duration, localTime));
}

/**
 * Builds the deterministic, non-overlapping sequential photo schedule for a scene.
 * - Sorts photos by geographic route position (with original array index as stable tie-breaker).
 * - Triggers at `photoDistanceKm - triggerLeadKm` (0.1 km metric / 0.1 mi imperial).
 * - Uses `sign.pauseSec` (> 0) or defaults to 2 seconds when `pauseSec === 0` or undefined.
 * - Queues triggered photos serially so each photo receives its full display duration + 0.5 s exit
 *   before the next photo begins.
 */
export function buildScenePhotoSchedule(params: {
  signs: MapSign[];
  routePoints: RoutePoint[];
  totalRouteDistanceKm: number;
  precomputedTimeline: PrecomputedProjectTimeline | null;
  sceneIndex: number;
  sceneDurationSec: number;
  unit?: OverlayConfig['unit'];
}): ScenePhotoSchedule {
  const {
    signs,
    routePoints,
    totalRouteDistanceKm,
    precomputedTimeline,
    sceneIndex,
    sceneDurationSec,
    unit,
  } = params;

  const safeSceneDur = Math.max(0, Number.isFinite(sceneDurationSec) ? sceneDurationSec : 0);
  const safeTotalKm = Math.max(
    0,
    Number.isFinite(totalRouteDistanceKm) ? totalRouteDistanceKm : 0
  );

  if (!Array.isArray(signs) || signs.length === 0 || safeSceneDur <= 0) {
    return {
      sceneIndex,
      sceneDurationSec: safeSceneDur,
      totalRouteDistanceKm: safeTotalKm,
      items: [],
    };
  }

  const cumDistances = computeRouteCumulativeDistancesKm(routePoints);
  const effectiveTotalKm =
    safeTotalKm > 0
      ? safeTotalKm
      : cumDistances.length > 0
      ? cumDistances[cumDistances.length - 1]
      : 0;

  const leadKm = getPhotoTriggerLeadKm(unit);

  const candidates = signs
    .map((sign, originalIndex) => ({ sign, originalIndex }))
    .filter(({ sign }) => (sign.style === 'photo' ? Boolean(sign.photoUrl) : true))
    .map(({ sign, originalIndex }) => {
      const routeDistanceKm = resolvePhotoRouteDistanceKm(
        sign,
        routePoints,
        effectiveTotalKm,
        cumDistances
      );
      const triggerDistanceKm = Math.max(0, routeDistanceKm - leadKm);
      return {
        sign,
        originalIndex,
        routeDistanceKm,
        triggerDistanceKm,
      };
    });

  // Sort strictly by route distance ascending; tie-break by original array order
  candidates.sort((a, b) => {
    const diff = a.routeDistanceKm - b.routeDistanceKm;
    if (Math.abs(diff) > 1e-9) return diff;
    return a.originalIndex - b.originalIndex;
  });

  const items: ScheduledPhotoItem[] = [];
  let queueCursorSec = 0;

  for (const c of candidates) {
    const tTriggerSec = findLocalTimeForRouteDistanceKm(
      precomputedTimeline,
      sceneIndex,
      safeSceneDur,
      c.routeDistanceKm,
      c.triggerDistanceKm,
      effectiveTotalKm
    );

    if (tTriggerSec === null) {
      continue;
    }

    const rawDur = c.sign.pauseSec;
    const displayDurationSec =
      rawDur !== undefined && Number.isFinite(rawDur) && rawDur > 0
        ? rawDur
        : DEFAULT_PHOTO_DISPLAY_SEC;

    const tStartSec = Math.max(tTriggerSec, queueCursorSec);
    if (tStartSec >= safeSceneDur) {
      // Triggered/queued after scene ends; cannot start within this scene
      continue;
    }

    const tShowEndSec = tStartSec + displayDurationSec;
    const tExitEndSec = tShowEndSec + PHOTO_EXIT_DURATION_SEC;
    const enlargeDurationSec = Math.min(0.6, displayDurationSec * 0.35);

    items.push({
      sign: c.sign,
      originalIndex: c.originalIndex,
      routeDistanceKm: c.routeDistanceKm,
      triggerDistanceKm: c.triggerDistanceKm,
      tTriggerSec,
      tStartSec,
      displayDurationSec,
      tShowEndSec,
      tExitEndSec,
      enlargeDurationSec,
    });

    queueCursorSec = tExitEndSec;
  }

  return {
    sceneIndex,
    sceneDurationSec: safeSceneDur,
    totalRouteDistanceKm: effectiveTotalKm,
    items,
  };
}

/**
 * Returns all Photos and Signs whose individual `triggerMode` is `'always'`
 * (excluding photo signs without a `photoUrl`).
 */
export function getAlwaysVisibleSigns(signs: MapSign[] | undefined | null): MapSign[] {
  if (!Array.isArray(signs) || signs.length === 0) return [];
  return signs.filter(
    (s) => s.triggerMode === 'always' && (s.style === 'photo' ? Boolean(s.photoUrl) : true)
  );
}

/**
 * Pure deterministic lookup of the active photo/sign presentation at `localTimeSec`.
 * Guaranteed to return at most 1 item, identical across forward playback, backward scrubbing,
 * seeking, restart, and export, and across both `'fly_along'` and `'whole_tour'`.
 * - `'always'` items smoothly return to normal size (`enlargeProgress: 1 -> 0`, `opacity: 1`)
 *   when their highlight duration ends instead of fading out.
 * - `'onPassed'` and `'whilePassing'` items fade out smoothly when their display duration ends.
 */
export function evaluatePhotoPresentationAtTime(
  schedule: ScenePhotoSchedule | null | undefined,
  localTimeSec: number,
  _cameraPreset: CameraModePreset = 'fly_along'
): ActivePhotoPresentation | null {
  if (!schedule || schedule.items.length === 0) return null;
  if (!Number.isFinite(localTimeSec) || localTimeSec < 0) return null;

  // Clip cleanly at scene end
  if (localTimeSec >= schedule.sceneDurationSec) return null;

  for (const item of schedule.items) {
    if (localTimeSec >= item.tStartSec && localTimeSec < item.tExitEndSec) {
      const isAlways = item.sign.triggerMode === 'always';
      if (localTimeSec < item.tShowEndSec) {
        const rawEnlarge =
          item.enlargeDurationSec > 0
            ? (localTimeSec - item.tStartSec) / item.enlargeDurationSec
            : 1;
        const enlargeProgress = smoothstep(rawEnlarge);
        return {
          item,
          phase: rawEnlarge < 1 ? 'entering' : 'holding',
          enlargeProgress,
          exitProgress: 0,
          opacity: 1,
          leaderOpacity: 1 - enlargeProgress,
          scaleFactor: 1,
        };
      }

      const rawExit = (localTimeSec - item.tShowEndSec) / PHOTO_EXIT_DURATION_SEC;
      const exitProgress = smoothstep(rawExit);
      if (isAlways) {
        return {
          item,
          phase: 'exiting',
          enlargeProgress: 1 - exitProgress,
          exitProgress,
          opacity: 1,
          leaderOpacity: exitProgress,
          scaleFactor: 1,
        };
      }
      return {
        item,
        phase: 'exiting',
        enlargeProgress: 1,
        exitProgress,
        opacity: 1 - exitProgress,
        leaderOpacity: 0,
        scaleFactor: lerp(1, 0.72, exitProgress),
      };
    }
  }

  return null;
}

/**
 * Computes the exact pixel layout of the active photo card within the video frame.
 * - Target longest side: `min(frame.width, frame.height) / 2` (e.g. 540 px on 1080p).
 * - In `fly_along`, transitions from the geographic anchor (connected by a fading leader line)
 *   to the fixed top-right area of the video frame below the compass.
 * - In `whole_tour`, transitions from the geographic anchor to an enlarged position anchored
 *   near its original geographic point (avoiding covering the marker) and moves with the map.
 * - Preserves image aspect ratio and clamps strictly inside the video frame.
 */
export function computePhotoLayout(params: {
  presentation: ActivePhotoPresentation;
  frame: { x: number; y: number; width: number; height: number };
  scale: number;
  hasCompass: boolean;
  cameraPreset?: CameraModePreset;
  imageAspectRatio?: number;
  anchorPos: { x: number; y: number } | null;
  targetSizeOverride?: { width: number; height: number; startOffsetY?: number };
}): PhotoLayoutRect {
  const {
    presentation,
    frame,
    scale,
    hasCompass,
    cameraPreset: _cameraPreset = 'fly_along',
    imageAspectRatio = 1,
    anchorPos,
    targetSizeOverride,
  } = params;

  const safeAspect =
    Number.isFinite(imageAspectRatio) && imageAspectRatio > 0.1 && imageAspectRatio < 10
      ? imageAspectRatio
      : 1;

  const targetLongestSide = Math.min(frame.width, frame.height) / 2;
  const startLongestSide = Math.min(targetLongestSide, 56 * scale);

  const computeDims = (longest: number) => {
    if (safeAspect >= 1) {
      return { w: longest, h: longest / safeAspect };
    }
    return { w: longest * safeAspect, h: longest };
  };

  const targetDims = targetSizeOverride
    ? { w: targetSizeOverride.width, h: targetSizeOverride.height }
    : computeDims(targetLongestSide);
  const startDims = computeDims(startLongestSide);

  const u = presentation.enlargeProgress;
  const baseW = lerp(startDims.w, targetDims.w, u);
  const baseH = lerp(startDims.h, targetDims.h, u);
  const width = baseW * presentation.scaleFactor;
  const height = baseH * presentation.scaleFactor;

  const margin = Math.max(12, 18 * scale);
  // Top-right area below compass (compass sits at frame.y + 44, radius 22 * scale)
  const compassBottomY = hasCompass
    ? frame.y + 44 + 22 * scale + 12 * scale
    : frame.y + margin;

  // Ensure bottom-right map credit is never overlapped even on very short frames
  const minCenterX = frame.x + margin + targetDims.w / 2;
  const maxCenterX = Math.max(minCenterX, frame.x + frame.width - margin - targetDims.w / 2);
  const minCenterY = frame.y + margin + targetDims.h / 2;
  const maxCenterY = Math.max(
    minCenterY,
    frame.y + frame.height - Math.max(margin, 28 * scale) - targetDims.h / 2
  );

  const fixedCenterX = maxCenterX;
  const fixedCenterY = Math.max(
    minCenterY,
    Math.min(maxCenterY, compassBottomY + targetDims.h / 2)
  );

  let centerX = fixedCenterX;
  let centerY = fixedCenterY;
  let anchorX: number | null = null;
  let anchorY: number | null = null;
  let leaderOpacity = 0;

  if (
    anchorPos &&
    Number.isFinite(anchorPos.x) &&
    Number.isFinite(anchorPos.y)
  ) {
    anchorX = anchorPos.x;
    anchorY = anchorPos.y;
    const rawStartCenterX = anchorPos.x;
    const rawStartCenterY = anchorPos.y - (targetSizeOverride?.startOffsetY ?? 65 * scale);

    // Anchor enlarged card near its geographic route position in both Whole Route and Fly Along
    const markerGap = Math.max(16, 24 * scale);
    const aboveCenterY = anchorPos.y - (targetDims.h / 2 + markerGap);
    const belowCenterY = anchorPos.y + (targetDims.h / 2 + markerGap);

    const targetCenterX = Math.max(minCenterX, Math.min(maxCenterX, anchorPos.x));
    let targetCenterY: number;
    if (aboveCenterY >= minCenterY) {
      targetCenterY = Math.min(maxCenterY, aboveCenterY);
    } else if (belowCenterY <= maxCenterY) {
      targetCenterY = Math.max(minCenterY, belowCenterY);
    } else {
      targetCenterY = Math.max(minCenterY, Math.min(maxCenterY, aboveCenterY));
    }

    centerX = lerp(rawStartCenterX, targetCenterX, u);
    centerY = lerp(rawStartCenterY, targetCenterY, u);
    leaderOpacity = presentation.leaderOpacity;
  }

  // Strictly clamp card inside video frame boundaries at all times
  const clampMinX = frame.x + margin + width / 2;
  const clampMaxX = Math.max(clampMinX, frame.x + frame.width - margin - width / 2);
  const clampMinY = frame.y + margin + height / 2;
  const clampMaxY = Math.max(clampMinY, frame.y + frame.height - margin - height / 2);

  centerX = Math.max(clampMinX, Math.min(clampMaxX, centerX));
  centerY = Math.max(clampMinY, Math.min(clampMaxY, centerY));

  return {
    centerX,
    centerY,
    width,
    height,
    targetWidth: targetDims.w,
    targetHeight: targetDims.h,
    anchorX,
    anchorY,
    leaderOpacity,
    opacity: presentation.opacity,
    cornerRadius: Math.max(6, 10 * scale * (0.6 + 0.4 * u)),
  };
}
