import maplibregl from 'maplibre-gl';
import type { RoutePoint, RouteSegment } from '../types/index.ts';
import type { SegmentTiming, TimelinePhase } from './routeTiming.ts';
import { shortestAngularDiff, clampFlyAlongZoom } from './cameraPresetMapper.ts';

/**
 * Geodesic distance in meters between two lat/lng points (Haversine formula)
 */
export function haversineMeters(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const R = 6371000; // Earth radius in meters
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      sinLng *
      sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface SnakePathSample {
  tipPoint: RoutePoint;
  headingDeg: number;
  drawnPoints: RoutePoint[];
  segmentIndex: number;
}

interface CumulativeDistCacheEntry {
  length: number;
  firstLng: number;
  firstLat: number;
  midLng: number;
  midLat: number;
  lastLng: number;
  lastLat: number;
  cumDists: number[];
}

const cumulativeDistCache = new WeakMap<RoutePoint[], CumulativeDistCacheEntry>();

function getOrComputeCumulativeDistances(rawPoints: RoutePoint[]): number[] {
  const len = rawPoints.length;
  const first = rawPoints[0];
  const mid = rawPoints[len >> 1];
  const last = rawPoints[len - 1];

  const cached = cumulativeDistCache.get(rawPoints);
  if (
    cached &&
    cached.length === len &&
    cached.firstLng === first.lng &&
    cached.firstLat === first.lat &&
    cached.midLng === mid.lng &&
    cached.midLat === mid.lat &&
    cached.lastLng === last.lng &&
    cached.lastLat === last.lat
  ) {
    return cached.cumDists;
  }

  const cumDists: number[] = new Array(len);
  cumDists[0] = 0;
  for (let i = 0; i < len - 1; i++) {
    if (rawPoints[i + 1]?.disconnectedFromPrev === true) {
      cumDists[i + 1] = cumDists[i];
    } else {
      const d = haversineMeters(rawPoints[i], rawPoints[i + 1]);
      cumDists[i + 1] = cumDists[i] + Math.max(d, 0.001);
    }
  }

  cumulativeDistCache.set(rawPoints, {
    length: len,
    firstLng: first.lng,
    firstLat: first.lat,
    midLng: mid.lng,
    midLat: mid.lat,
    lastLng: last.lng,
    lastLat: last.lat,
    cumDists,
  });

  return cumDists;
}

/**
 * Calculates continuous sub-pixel / sub-segment path drawing and vehicle tip kinematics.
 * Moves continuously and smoothly like a snake rather than jumping between discrete waypoints.
 */
export function getSmoothSnakePath(
  rawPoints: RoutePoint[],
  progress: number
): SnakePathSample | null {
  if (!rawPoints || rawPoints.length === 0) return null;
  const pClamped = Math.max(0, Math.min(1, progress));

  if (rawPoints.length === 1 || pClamped <= 0) {
    const first = rawPoints[0];
    let initialHeading = 0;
    if (rawPoints.length >= 2) {
      const dLng = rawPoints[1].lng - first.lng;
      const dLat = rawPoints[1].lat - first.lat;
      initialHeading = ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
    }
    return {
      tipPoint: { ...first },
      headingDeg: initialHeading,
      drawnPoints: [first],
      segmentIndex: 0,
    };
  }

  // Retrieve or pre-calculate cumulative geodesic distances via WeakMap cache
  const cumDists = getOrComputeCumulativeDistances(rawPoints);
  const totalDist = cumDists[cumDists.length - 1];

  if (pClamped >= 1) {
    const last = rawPoints[rawPoints.length - 1];
    const prev = rawPoints[Math.max(0, rawPoints.length - 2)];
    const dLng = last.lng - prev.lng;
    const dLat = last.lat - prev.lat;
    const finalHeading = ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
    return {
      tipPoint: { ...last },
      headingDeg: finalHeading,
      drawnPoints: rawPoints,
      segmentIndex: rawPoints.length - 2,
    };
  }

  // Target distance along trajectory using binary search over cumDists
  const targetDist = pClamped * totalDist;
  let low = 0;
  let high = cumDists.length - 2;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (cumDists[mid + 1] < targetDist) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  const segIdx = low;

  const segStartDist = cumDists[segIdx];
  const segEndDist = cumDists[segIdx + 1];
  const segLen = segEndDist - segStartDist;
  const u = segLen > 0 ? (targetDist - segStartDist) / segLen : 0;

  const p0 = rawPoints[segIdx];
  const p1 = rawPoints[segIdx + 1];

  // Continuous linear interpolation within segment
  const tipLng = p0.lng + u * (p1.lng - p0.lng);
  const tipLat = p0.lat + u * (p1.lat - p0.lat);
  const tipEle =
    p0.ele !== undefined && p1.ele !== undefined
      ? p0.ele + u * (p1.ele - p0.ele)
      : p0.ele;

  const tipPoint: RoutePoint = {
    lng: tipLng,
    lat: tipLat,
    ele: tipEle,
  };

  // Compute smooth heading angle at current progress
  // Blend with surrounding direction to prevent abrupt snapping around corners
  const segHeading = ((Math.atan2(p1.lng - p0.lng, p1.lat - p0.lat) * 180) / Math.PI + 360) % 360;
  let smoothHeading = segHeading;

  // If nearing the end of this segment and the next corner is not sharp, smoothly transition heading
  if (!p1.sharpCorner && segIdx < rawPoints.length - 2 && u > 0.75) {
    const p2 = rawPoints[segIdx + 2];
    const nextHeading = ((Math.atan2(p2.lng - p1.lng, p2.lat - p1.lat) * 180) / Math.PI + 360) % 360;
    // Calculate shortest angular difference
    let diff = (nextHeading - segHeading + 540) % 360 - 180;
    const blendFactor = (u - 0.75) / 0.25; // 0 to 1 over last 25% of segment
    smoothHeading = (segHeading + diff * blendFactor + 360) % 360;
  }

  // Points drawn up to current tip without cloning original RoutePoint references
  const drawnPoints: RoutePoint[] = [
    ...rawPoints.slice(0, segIdx + 1),
    tipPoint,
  ];

  return {
    tipPoint,
    headingDeg: smoothHeading,
    drawnPoints,
    segmentIndex: segIdx,
  };
}

/**
 * Convenient helper to fetch vehicle coordinate tip at normalized progress t in [0, 1]
 */
export function getPositionAtProgress(
  points: RoutePoint[],
  progress: number
): RoutePoint | null {
  const sample = getSmoothSnakePath(points, progress);
  return sample ? sample.tipPoint : null;
}

// ============================================================================
// Fly Along: Deterministic Arc-Length Camera Rail (Constant Smooth Glide)
// ============================================================================

export interface ConnectedRouteSection {
  sectionIndex: number;
  points: RoutePoint[];
  cumDists: number[];
  lengthMeters: number;
  startSegmentIndex: number;
  endSegmentIndex: number;
  startRouteDistanceMeters: number;
  endRouteDistanceMeters: number;
}

export interface PartitionedRouteSections {
  sections: ConnectedRouteSection[];
  segmentToSectionIndex: number[];
  totalRouteDistanceMeters: number;
}

export interface FlyAlongTimelineContext {
  phase?: TimelinePhase;
  sceneIndex?: number;
  localTimeSec?: number;
  routeClockSec?: number;
  totalRouteDurationSec?: number;
  routeDistanceProgress?: number;
  activeSegmentIndex?: number;
  connectedSectionIndex?: number;
  sectionLocalDistanceMeters?: number;
  segmentTimings?: ReadonlyArray<SegmentTiming>;
}

export interface FlyAlongCameraInput {
  points: ReadonlyArray<RoutePoint>;
  segments?: ReadonlyArray<
    Pick<RouteSegment, 'geometry'> &
      Partial<Pick<RouteSegment, 'fromStopId' | 'toStopId' | 'disconnectedFromPrev'>>
  >;
  timeline?: FlyAlongTimelineContext | null;
  progress?: number;
  markerLngLat?: [number, number];
  /** Normalized Web Mercator Z coordinate (`coord.z`, matching `kinematics.worldPoint[2]`) */
  markerMercatorZ?: number;
  /** Optional altitude in meters (converted to Mercator Z if `markerMercatorZ` is omitted) */
  markerAltitudeMeters?: number;
  zoom: number;
  pitch?: number;
  followOrient?: 'heading' | 'north';
  rotateOffset?: number;
  frame?: { x: number; y: number; width: number; height: number };
}

export interface PrecomputedSectionRail {
  sectionLengthMeters: number;
  railLengthMeters: number;
  meanLatRad: number;
  safeGroundRadiusMeters: number;
  windowCenterMeters: number;
  windowBearingMeters: number;
  driftMeters: number;
  driftThresholdMeters: number;
  beta: number;
  stationsS: Float64Array;
  railLng: Float64Array;
  railLat: Float64Array;
  railCumArcU: Float64Array;
  normalizedU: Float64Array;
  normalizedSpeedDerivative: Float64Array;
  smoothedBearingsDeg: Float64Array;
}

export interface FlyAlongGlidePose {
  center: [number, number];
  railCenter: [number, number];
  bearing: number;
  connectedSectionIndex: number;
  sectionLocalDistanceMeters: number;
  railArcDistanceMeters: number;
  beta: number;
  normalizedSpeedDerivative: number;
  screenDeltaU: number;
  screenDeltaV: number;
  screenRho: number;
}

/**
 * Deterministic 3-tier Connected-Section Partitioning:
 * 1. Explicit `disconnectedFromPrev === true` metadata always starts a new section.
 * 2. Topological stop ID mismatch (`seg[m-1].toStopId !== seg[m].fromStopId`) starts a new section.
 * 3. Endpoint coordinate discontinuity (`|dLng| > 1e-5 || |dLat| > 1e-5`) starts a new section.
 */
export function partitionRouteIntoConnectedSections(
  points: ReadonlyArray<RoutePoint>,
  segments?: ReadonlyArray<
    Pick<RouteSegment, 'geometry'> &
      Partial<Pick<RouteSegment, 'fromStopId' | 'toStopId' | 'disconnectedFromPrev'>>
  >
): PartitionedRouteSections {
  const validSegments =
    segments && segments.length > 0
      ? segments.filter((s) => Array.isArray(s.geometry) && s.geometry.length > 0)
      : null;

  if (validSegments && validSegments.length > 0) {
    const sections: ConnectedRouteSection[] = [];
    const segmentToSectionIndex: number[] = new Array(validSegments.length).fill(0);

    let currentPts: RoutePoint[] = [];
    let currentStartSeg = 0;

    const finalizeSection = (endSeg: number, startDistM: number): ConnectedRouteSection => {
      const cumDists = new Array<number>(currentPts.length);
      cumDists[0] = 0;
      for (let i = 0; i < currentPts.length - 1; i++) {
        cumDists[i + 1] = cumDists[i] + haversineMeters(currentPts[i], currentPts[i + 1]);
      }
      const lenM = cumDists[cumDists.length - 1] || 0;
      return {
        sectionIndex: sections.length,
        points: currentPts,
        cumDists,
        lengthMeters: lenM,
        startSegmentIndex: currentStartSeg,
        endSegmentIndex: endSeg,
        startRouteDistanceMeters: startDistM,
        endRouteDistanceMeters: startDistM + lenM,
      };
    };

    let accDistM = 0;
    for (let m = 0; m < validSegments.length; m++) {
      const seg = validSegments[m];
      const geom = seg.geometry;
      let isDisconnected = false;

      if (m > 0) {
        const prevSeg = validSegments[m - 1];
        const prevEnd = prevSeg.geometry[prevSeg.geometry.length - 1];
        const currStart = geom[0];

        // Priority 1: Explicit disconnection metadata
        if (
          seg.disconnectedFromPrev === true ||
          currStart?.disconnectedFromPrev === true
        ) {
          isDisconnected = true;
        }
        // Priority 2: Topological stop ID mismatch
        else if (
          prevSeg.toStopId !== undefined &&
          seg.fromStopId !== undefined &&
          prevSeg.toStopId !== '' &&
          seg.fromStopId !== '' &&
          prevSeg.toStopId !== seg.fromStopId
        ) {
          isDisconnected = true;
        }
        // Priority 3: Endpoint coordinate continuity tolerance (1e-5 deg)
        else if (
          !prevEnd ||
          !currStart ||
          Math.abs(prevEnd.lng - currStart.lng) > 1e-5 ||
          Math.abs(prevEnd.lat - currStart.lat) > 1e-5
        ) {
          isDisconnected = true;
        }
      }

      if (m > 0 && isDisconnected && currentPts.length > 0) {
        const sec = finalizeSection(m - 1, accDistM);
        sections.push(sec);
        accDistM = sec.endRouteDistanceMeters;
        currentPts = [];
        currentStartSeg = m;
      }

      // Append segment points into current section, splitting if an internal point has disconnectedFromPrev
      for (let i = 0; i < geom.length; i++) {
        const pt = geom[i];
        if (i > 0 && pt.disconnectedFromPrev === true && currentPts.length > 0) {
          const sec = finalizeSection(m, accDistM);
          sections.push(sec);
          accDistM = sec.endRouteDistanceMeters;
          currentPts = [pt];
          currentStartSeg = m;
          continue;
        }
        if (currentPts.length === 0) {
          currentPts.push(pt);
        } else {
          const last = currentPts[currentPts.length - 1];
          if (
            Math.abs(last.lng - pt.lng) >= 1e-7 ||
            Math.abs(last.lat - pt.lat) >= 1e-7
          ) {
            currentPts.push(pt);
          }
        }
      }
      segmentToSectionIndex[m] = sections.length;
    }

    if (currentPts.length > 0) {
      const sec = finalizeSection(validSegments.length - 1, accDistM);
      sections.push(sec);
      accDistM = sec.endRouteDistanceMeters;
    }

    return {
      sections,
      segmentToSectionIndex,
      totalRouteDistanceMeters: accDistM,
    };
  }

  // Raw points array fallback (splits on point.disconnectedFromPrev === true)
  const sections: ConnectedRouteSection[] = [];
  if (!points || points.length === 0) {
    return { sections: [], segmentToSectionIndex: [], totalRouteDistanceMeters: 0 };
  }

  let currentPts: RoutePoint[] = [points[0]];
  let accDistM = 0;
  let segCounter = 0;

  const flushRawSection = () => {
    const cumDists = new Array<number>(currentPts.length);
    cumDists[0] = 0;
    for (let i = 0; i < currentPts.length - 1; i++) {
      cumDists[i + 1] = cumDists[i] + haversineMeters(currentPts[i], currentPts[i + 1]);
    }
    const lenM = cumDists[cumDists.length - 1] || 0;
    const sec: ConnectedRouteSection = {
      sectionIndex: sections.length,
      points: currentPts,
      cumDists,
      lengthMeters: lenM,
      startSegmentIndex: segCounter,
      endSegmentIndex: segCounter,
      startRouteDistanceMeters: accDistM,
      endRouteDistanceMeters: accDistM + lenM,
    };
    sections.push(sec);
    accDistM = sec.endRouteDistanceMeters;
    segCounter++;
  };

  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    if (pt.disconnectedFromPrev === true) {
      flushRawSection();
      currentPts = [pt];
    } else {
      currentPts.push(pt);
    }
  }
  if (currentPts.length > 0) {
    flushRawSection();
  }

  return {
    sections,
    segmentToSectionIndex: sections.map((_, idx) => idx),
    totalRouteDistanceMeters: accDistM,
  };
}

function samplePolylineAtDistance(
  pts: ReadonlyArray<RoutePoint>,
  cumDists: ReadonlyArray<number>,
  distM: number
): { lng: number; lat: number } {
  const n = pts.length;
  if (n === 0) return { lng: 0, lat: 0 };
  if (n === 1 || distM <= 0) return { lng: pts[0].lng, lat: pts[0].lat };
  const total = cumDists[n - 1];
  if (distM >= total) return { lng: pts[n - 1].lng, lat: pts[n - 1].lat };

  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumDists[mid + 1] < distM) lo = mid + 1;
    else hi = mid;
  }
  const s0 = cumDists[lo];
  const s1 = cumDists[lo + 1];
  const span = s1 - s0;
  const u = span > 1e-9 ? (distM - s0) / span : 0;
  return {
    lng: pts[lo].lng + u * (pts[lo + 1].lng - pts[lo].lng),
    lat: pts[lo].lat + u * (pts[lo + 1].lat - pts[lo].lat),
  };
}

/**
 * Evaluates exact prefix integral of piecewise-linear polyline coordinates over [0, s]
 * in O(log N) time using precomputed vertex prefix integrals.
 */
function evaluatePolylinePrefixIntegral(
  pts: ReadonlyArray<RoutePoint>,
  cumDists: ReadonlyArray<number>,
  prefixLng: Float64Array,
  prefixLat: Float64Array,
  s: number
): { intLng: number; intLat: number } {
  const n = pts.length;
  if (n === 0 || s <= 0) return { intLng: 0, intLat: 0 };
  const total = cumDists[n - 1];
  if (s >= total) {
    return { intLng: prefixLng[n - 1], intLat: prefixLat[n - 1] };
  }

  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumDists[mid + 1] < s) lo = mid + 1;
    else hi = mid;
  }

  const s0 = cumDists[lo];
  const s1 = cumDists[lo + 1];
  const ds = s - s0;
  const span = s1 - s0;
  const u = span > 1e-9 ? ds / span : 0;

  const lngAtS = pts[lo].lng + u * (pts[lo + 1].lng - pts[lo].lng);
  const latAtS = pts[lo].lat + u * (pts[lo + 1].lat - pts[lo].lat);

  return {
    intLng: prefixLng[lo] + 0.5 * (pts[lo].lng + lngAtS) * ds,
    intLat: prefixLat[lo] + 0.5 * (pts[lo].lat + latAtS) * ds,
  };
}

function sampleRailByArcLength(
  railLng: Float64Array,
  railLat: Float64Array,
  railCumArcU: Float64Array,
  uTarget: number
): [number, number] {
  const m = railCumArcU.length;
  if (m === 0) return [0, 0];
  if (m === 1 || uTarget <= 0) return [railLng[0], railLat[0]];
  const totalU = railCumArcU[m - 1];
  if (uTarget >= totalU) return [railLng[m - 1], railLat[m - 1]];

  let lo = 0;
  let hi = m - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (railCumArcU[mid + 1] < uTarget) lo = mid + 1;
    else hi = mid;
  }
  const u0 = railCumArcU[lo];
  const u1 = railCumArcU[lo + 1];
  const span = u1 - u0;
  const t = span > 1e-9 ? (uTarget - u0) / span : 0;
  return [
    railLng[lo] + t * (railLng[lo + 1] - railLng[lo]),
    railLat[lo] + t * (railLat[lo + 1] - railLat[lo]),
  ];
}

const sectionRailCache = new WeakMap<
  ReadonlyArray<RoutePoint>,
  Map<string, PrecomputedSectionRail>
>();

/**
 * Builds and caches the deterministic arc-length camera rail for a single connected route section.
 */
export function buildPrecomputedSectionRail(
  sectionPoints: ReadonlyArray<RoutePoint>,
  zoom: number
): PrecomputedSectionRail {
  const safeZoom = clampFlyAlongZoom(zoom);
  const zoomKey = safeZoom.toFixed(2);
  let byZoom = sectionRailCache.get(sectionPoints);
  if (byZoom) {
    const existing = byZoom.get(zoomKey);
    if (existing) return existing;
  } else {
    byZoom = new Map();
    sectionRailCache.set(sectionPoints, byZoom);
  }

  const n = sectionPoints.length;
  if (n === 0) {
    const empty: PrecomputedSectionRail = {
      sectionLengthMeters: 0,
      railLengthMeters: 0,
      meanLatRad: 0,
      safeGroundRadiusMeters: 100,
      windowCenterMeters: 0,
      windowBearingMeters: 0,
      driftMeters: 0,
      driftThresholdMeters: 35,
      beta: 0,
      stationsS: new Float64Array([0]),
      railLng: new Float64Array([0]),
      railLat: new Float64Array([0]),
      railCumArcU: new Float64Array([0]),
      normalizedU: new Float64Array([0]),
      normalizedSpeedDerivative: new Float64Array([1]),
      smoothedBearingsDeg: new Float64Array([0]),
    };
    byZoom.set(zoomKey, empty);
    return empty;
  }

  const cumDists = new Array<number>(n);
  cumDists[0] = 0;
  let sumLat = sectionPoints[0].lat;
  for (let i = 0; i < n - 1; i++) {
    cumDists[i + 1] = cumDists[i] + haversineMeters(sectionPoints[i], sectionPoints[i + 1]);
    sumLat += sectionPoints[i + 1].lat;
  }
  const sectionLengthMeters = cumDists[n - 1] || 0;
  const meanLatRad = ((sumLat / n) * Math.PI) / 180;
  const cosLat = Math.max(0.1, Math.cos(meanLatRad));

  // Logical 720p short-side 18% safe screen radius in ground meters
  const safeGroundRadiusMeters =
    (0.18 * 720 * (2 * Math.PI * 6371000 * cosLat)) / (512 * Math.pow(2, safeZoom));

  if (n === 1 || sectionLengthMeters < 0.5) {
    const single: PrecomputedSectionRail = {
      sectionLengthMeters,
      railLengthMeters: sectionLengthMeters,
      meanLatRad,
      safeGroundRadiusMeters,
      windowCenterMeters: 0,
      windowBearingMeters: 0,
      driftMeters: 0,
      driftThresholdMeters: 0.35 * safeGroundRadiusMeters,
      beta: 0,
      stationsS: new Float64Array([0]),
      railLng: new Float64Array([sectionPoints[0].lng]),
      railLat: new Float64Array([sectionPoints[0].lat]),
      railCumArcU: new Float64Array([0]),
      normalizedU: new Float64Array([0]),
      normalizedSpeedDerivative: new Float64Array([1]),
      smoothedBearingsDeg: new Float64Array([0]),
    };
    byZoom.set(zoomKey, single);
    return single;
  }

  const rawWc = Math.max(90, Math.min(8000, 240 * Math.pow(2, 15 - safeZoom) * cosLat));
  const rawWb = Math.max(220, Math.min(14000, 520 * Math.pow(2, 15 - safeZoom) * cosLat));
  const windowCenterMeters = Math.min(0.25 * sectionLengthMeters, rawWc);
  const windowBearingMeters = Math.min(0.5 * sectionLengthMeters, rawWb);

  // Prefix integrals of polyline coordinates for exact O(log N) sliding-window average
  const prefixLng = new Float64Array(n);
  const prefixLat = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) {
    const ds = cumDists[i + 1] - cumDists[i];
    prefixLng[i + 1] = prefixLng[i] + 0.5 * (sectionPoints[i].lng + sectionPoints[i + 1].lng) * ds;
    prefixLat[i + 1] = prefixLat[i] + 0.5 * (sectionPoints[i].lat + sectionPoints[i + 1].lat) * ds;
  }

  const targetStepM = Math.max(4, windowCenterMeters / 20);
  const numIntervals = Math.max(64, Math.min(2048, Math.ceil(sectionLengthMeters / targetStepM)));
  const M = numIntervals + 1;
  const stationsS = new Float64Array(M);
  const railLng = new Float64Array(M);
  const railLat = new Float64Array(M);
  const railCumArcU = new Float64Array(M);

  for (let j = 0; j < M; j++) {
    const s = (j / numIntervals) * sectionLengthMeters;
    stationsS[j] = s;

    // C^1-continuous quadratic endpoint window envelope w_c(s)
    const dEdge = Math.min(s, sectionLengthMeters - s);
    let wc = windowCenterMeters;
    if (windowCenterMeters > 1e-6 && dEdge < 2 * windowCenterMeters) {
      wc = dEdge * (1 - dEdge / (4 * windowCenterMeters));
    }

    if (wc <= 0.05) {
      const pt = samplePolylineAtDistance(sectionPoints, cumDists, s);
      railLng[j] = pt.lng;
      railLat[j] = pt.lat;
    } else {
      const sA = Math.max(0, s - wc);
      const sB = Math.min(sectionLengthMeters, s + wc);
      const span = sB - sA;
      if (span <= 1e-6) {
        const pt = samplePolylineAtDistance(sectionPoints, cumDists, s);
        railLng[j] = pt.lng;
        railLat[j] = pt.lat;
      } else {
        const iA = evaluatePolylinePrefixIntegral(sectionPoints, cumDists, prefixLng, prefixLat, sA);
        const iB = evaluatePolylinePrefixIntegral(sectionPoints, cumDists, prefixLng, prefixLat, sB);
        railLng[j] = (iB.intLng - iA.intLng) / span;
        railLat[j] = (iB.intLat - iA.intLat) / span;
      }
    }

    if (j > 0) {
      railCumArcU[j] =
        railCumArcU[j - 1] +
        haversineMeters(
          { lng: railLng[j - 1], lat: railLat[j - 1] },
          { lng: railLng[j], lat: railLat[j] }
        );
    }
  }

  const railLengthMeters = railCumArcU[M - 1] || 0;

  // Measure phase drift D_drift,k between uniform-speed rail position and un-reparameterized R_j
  let driftMeters = 0;
  if (railLengthMeters > 0 && sectionLengthMeters > 0) {
    for (let j = 0; j < M; j++) {
      const uUniform = (stationsS[j] / sectionLengthMeters) * railLengthMeters;
      const [uLng, uLat] = sampleRailByArcLength(railLng, railLat, railCumArcU, uUniform);
      const d = haversineMeters({ lng: uLng, lat: uLat }, { lng: railLng[j], lat: railLat[j] });
      if (d > driftMeters) driftMeters = d;
    }
  }

  // Exact deterministic formula for beta_k in [0, 1]
  const driftThresholdMeters = 0.35 * safeGroundRadiusMeters;
  const tauBeta =
    driftThresholdMeters > 1e-6
      ? Math.max(0, Math.min(1, (driftMeters - driftThresholdMeters) / driftThresholdMeters))
      : 0;
  const beta = tauBeta * tauBeta * (3 - 2 * tauBeta);

  // Local compression density gamma(s_j) = dU/ds and Hann-windowed density
  const rawGamma = new Float64Array(M);
  const dsStep = sectionLengthMeters / numIntervals;
  for (let j = 0; j < M - 1; j++) {
    rawGamma[j] = dsStep > 1e-9 ? Math.max(1e-4, (railCumArcU[j + 1] - railCumArcU[j]) / dsStep) : 1;
  }
  rawGamma[M - 1] = rawGamma[M - 2] || 1;

  const gammaTilde = new Float64Array(M);
  if (beta <= 1e-9) {
    gammaTilde.fill(1.0);
  } else {
    const halfSpanSteps = Math.max(
      2,
      Math.round((6 * Math.max(windowCenterMeters, dsStep)) / Math.max(1e-6, dsStep))
    );
    for (let j = 0; j < M; j++) {
      let wSum = 0;
      let gSum = 0;
      for (let k = -halfSpanSteps; k <= halfSpanSteps; k++) {
        // Reflected boundary indexing
        let idx = j + k;
        if (idx < 0) idx = -idx;
        if (idx >= M) idx = 2 * (M - 1) - idx;
        idx = Math.max(0, Math.min(M - 1, idx));
        const w = 0.5 * (1 + Math.cos((Math.PI * k) / halfSpanSteps));
        wSum += w;
        gSum += w * rawGamma[idx];
      }
      const gHann = wSum > 0 ? gSum / wSum : 1;
      gammaTilde[j] = (1 - beta) * 1.0 + beta * gHann;
    }
  }

  // Trapezoidal integration of gammaTilde and exact normalization dU_tilde/ds = L_rail * gamma_tilde / integral(gamma_tilde)
  const unnormIntegral = new Float64Array(M);
  unnormIntegral[0] = 0;
  for (let j = 0; j < M - 1; j++) {
    unnormIntegral[j + 1] =
      unnormIntegral[j] + 0.5 * (gammaTilde[j] + gammaTilde[j + 1]) * dsStep;
  }
  const totalGammaIntegral = unnormIntegral[M - 1];
  const normFactor =
    totalGammaIntegral > 1e-9 && railLengthMeters > 0
      ? railLengthMeters / totalGammaIntegral
      : sectionLengthMeters > 0
      ? railLengthMeters / sectionLengthMeters
      : 1;

  const normalizedU = new Float64Array(M);
  const normalizedSpeedDerivative = new Float64Array(M);
  for (let j = 0; j < M; j++) {
    normalizedU[j] = unnormIntegral[j] * normFactor;
    normalizedSpeedDerivative[j] = gammaTilde[j] * normFactor;
  }
  normalizedU[0] = 0;
  normalizedU[M - 1] = railLengthMeters;

  // 1D Unwrapped Rail Headings convolved with Triangular (Bartlett) Kernel over [s - 0.35 Wb, s + 0.65 Wb]
  const rawRailHeading = new Float64Array(M);
  let lastValidHeading = 0;
  // Find initial valid heading
  for (let j = 0; j < M - 1; j++) {
    const segD = railCumArcU[j + 1] - railCumArcU[j];
    if (segD >= 0.05) {
      const dLng = (railLng[j + 1] - railLng[j]) * cosLat;
      const dLat = railLat[j + 1] - railLat[j];
      lastValidHeading = ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
      break;
    }
  }
  for (let j = 0; j < M - 1; j++) {
    const segD = railCumArcU[j + 1] - railCumArcU[j];
    if (segD >= 0.05) {
      const dLng = (railLng[j + 1] - railLng[j]) * cosLat;
      const dLat = railLat[j + 1] - railLat[j];
      lastValidHeading = ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
    }
    rawRailHeading[j] = lastValidHeading;
  }
  rawRailHeading[M - 1] = lastValidHeading;

  const unwrappedHeading = new Float64Array(M);
  unwrappedHeading[0] = rawRailHeading[0];
  for (let j = 1; j < M; j++) {
    unwrappedHeading[j] =
      unwrappedHeading[j - 1] + shortestAngularDiff(rawRailHeading[j], rawRailHeading[j - 1]);
  }

  const smoothedBearingsDeg = new Float64Array(M);
  const wbBackSteps = Math.max(1, Math.round((0.35 * windowBearingMeters) / Math.max(1e-6, dsStep)));
  const wbFwdSteps = Math.max(1, Math.round((0.65 * windowBearingMeters) / Math.max(1e-6, dsStep)));

  for (let j = 0; j < M; j++) {
    let wSum = 0;
    let bSum = 0;
    for (let k = -wbBackSteps; k <= wbFwdSteps; k++) {
      const normDist = k < 0 ? -k / (wbBackSteps + 1) : k / (wbFwdSteps + 1);
      const w = Math.max(0, 1 - normDist); // Triangular (Bartlett) kernel weight
      const clampedIdx = Math.max(0, Math.min(M - 1, j + k)); // Constant endpoint extension
      wSum += w;
      bSum += w * unwrappedHeading[clampedIdx];
    }
    const avgAngle = wSum > 0 ? bSum / wSum : unwrappedHeading[j];
    smoothedBearingsDeg[j] = ((avgAngle % 360) + 360) % 360;
  }

  const result: PrecomputedSectionRail = {
    sectionLengthMeters,
    railLengthMeters,
    meanLatRad,
    safeGroundRadiusMeters,
    windowCenterMeters,
    windowBearingMeters,
    driftMeters,
    driftThresholdMeters,
    beta,
    stationsS,
    railLng,
    railLat,
    railCumArcU,
    normalizedU,
    normalizedSpeedDerivative,
    smoothedBearingsDeg,
  };
  byZoom.set(zoomKey, result);
  return result;
}

/**
 * Resolves the active Connected Section and section-local camera distance `s_cam,k`,
 * applying the non-overlapping C^2 quartic velocity fillet across interior speed-multiplier changes
 * and preserving section holds prior to disconnected-section cuts.
 */
export function resolveFlyAlongSectionAndDistance(params: {
  partitioned: PartitionedRouteSections;
  timeline?: FlyAlongTimelineContext | null;
  fallbackProgress: number;
  zoom: number;
}): {
  connectedSectionIndex: number;
  sectionLocalDistanceMeters: number;
  markerSectionLocalDistanceMeters: number;
} {
  const { partitioned, timeline, fallbackProgress, zoom } = params;
  const { sections, segmentToSectionIndex, totalRouteDistanceMeters } = partitioned;
  if (sections.length === 0) {
    return {
      connectedSectionIndex: 0,
      sectionLocalDistanceMeters: 0,
      markerSectionLocalDistanceMeters: 0,
    };
  }

  // If explicit connectedSectionIndex and sectionLocalDistanceMeters are provided
  if (
    timeline?.connectedSectionIndex !== undefined &&
    timeline.connectedSectionIndex >= 0 &&
    timeline.connectedSectionIndex < sections.length &&
    timeline.sectionLocalDistanceMeters !== undefined
  ) {
    const sec = sections[timeline.connectedSectionIndex];
    const clampedS = Math.max(0, Math.min(sec.lengthMeters, timeline.sectionLocalDistanceMeters));
    return {
      connectedSectionIndex: timeline.connectedSectionIndex,
      sectionLocalDistanceMeters: clampedS,
      markerSectionLocalDistanceMeters: clampedS,
    };
  }

  const segTimings = timeline?.segmentTimings;
  if (
    segTimings &&
    segTimings.length > 0 &&
    timeline?.routeClockSec !== undefined &&
    Number.isFinite(timeline.routeClockSec)
  ) {
    const totalRouteDur =
      timeline.totalRouteDurationSec ??
      segTimings[segTimings.length - 1].endRouteClockSec;
    const tR = Math.max(0, Math.min(totalRouteDur, timeline.routeClockSec));

    // Resolve active segment index from timeline or routeClockSec
    let activeSegIdx =
      timeline.activeSegmentIndex !== undefined &&
      timeline.activeSegmentIndex >= 0 &&
      timeline.activeSegmentIndex < segTimings.length
        ? timeline.activeSegmentIndex
        : 0;

    if (timeline.activeSegmentIndex === undefined || timeline.activeSegmentIndex < 0) {
      for (let m = 0; m < segTimings.length; m++) {
        const st = segTimings[m];
        const isLast = m === segTimings.length - 1;
        if (tR < st.endRouteClockSec || (isLast && tR <= st.endRouteClockSec)) {
          activeSegIdx = m;
          break;
        }
      }
    }

    // If holding at the end of a scene (`holdEnd`) right on a segment boundary, keep the finishing segment's section
    if (
      timeline.phase === 'holdEnd' &&
      activeSegIdx > 0 &&
      Math.abs(tR - segTimings[activeSegIdx - 1].endRouteClockSec) <= 1e-6
    ) {
      activeSegIdx = activeSegIdx - 1;
    }

    const secIdx = Math.max(
      0,
      Math.min(
        sections.length - 1,
        segmentToSectionIndex[activeSegIdx] ?? 0
      )
    );
    const sec = sections[secIdx];
    const rail = buildPrecomputedSectionRail(sec.points, zoom);

    // Collect all segment timings belonging to this connected section.
    // When `segments` was omitted (e.g. 3D sampled spline rail), the single section spans all segmentTimings.
    const mStart = Math.max(0, sec.startSegmentIndex);
    const mEnd =
      sections.length === 1 && sec.endSegmentIndex === 0 && segTimings.length > 1
        ? segTimings.length - 1
        : Math.min(segTimings.length - 1, sec.endSegmentIndex);

    // Compute section-local marker distance s_marker(t_r) and check non-overlapping C^2 quartic fillets
    const segStartLocalM = new Array<number>(mEnd - mStart + 1);
    const segLenM = new Array<number>(mEnd - mStart + 1);
    const segDurS = new Array<number>(mEnd - mStart + 1);
    const segSpeedMps = new Array<number>(mEnd - mStart + 1);

    let rawSumKm = 0;
    for (let m = mStart; m <= mEnd; m++) {
      rawSumKm += Math.max(0, segTimings[m].distanceKm);
    }
    const scaleToSectionMeters =
      rawSumKm > 1e-9 ? sec.lengthMeters / rawSumKm : 1000;

    let accLocalM = 0;
    for (let m = mStart; m <= mEnd; m++) {
      const idx = m - mStart;
      const st = segTimings[m];
      const lenM = Math.max(0, st.distanceKm * scaleToSectionMeters);
      const durS = Math.max(1e-6, st.durationSec);
      segStartLocalM[idx] = accLocalM;
      segLenM[idx] = lenM;
      segDurS[idx] = durS;
      segSpeedMps[idx] = lenM / durS;
      accLocalM += lenM;
    }

    // Exact marker local distance in this section at tR
    const activeLocalIdx = Math.max(0, Math.min(mEnd - mStart, activeSegIdx - mStart));
    const activeSt = segTimings[mStart + activeLocalIdx];
    const localSegRatio =
      activeSt.durationSec > 1e-9
        ? Math.max(0, Math.min(1, (tR - activeSt.startRouteClockSec) / activeSt.durationSec))
        : 1;
    const markerLocalM = Math.max(
      0,
      Math.min(
        sec.lengthMeters,
        segStartLocalM[activeLocalIdx] + localSegRatio * segLenM[activeLocalIdx]
      )
    );

    // During holdStart, startOffset, or holdEnd, return exact marker position without fillet drift
    if (timeline.phase && timeline.phase !== 'routeActive') {
      return {
        connectedSectionIndex: secIdx,
        sectionLocalDistanceMeters: markerLocalM,
        markerSectionLocalDistanceMeters: markerLocalM,
      };
    }

    // Check interior segment boundaries inside this connected section for C^2 quartic speed fillet
    let camLocalM = markerLocalM;
    for (let m = mStart; m < mEnd; m++) {
      const idx = m - mStart;
      const v0 = segSpeedMps[idx];
      const v1 = segSpeedMps[idx + 1];
      if (Math.abs(v1 - v0) <= 1e-4) continue;

      const tBoundary = segTimings[m].endRouteClockSec;
      const sBoundary = segStartLocalM[idx + 1];
      const dtHalf = Math.min(
        1.5,
        0.45 * segDurS[idx],
        0.45 * segDurS[idx + 1],
        (1.6 * rail.safeGroundRadiusMeters) / (Math.abs(v1 - v0) + 1e-6)
      );

      if (dtHalf > 1e-5 && Math.abs(tR - tBoundary) <= dtHalf) {
        const dt = tR - tBoundary;
        const xi = dt / dtHalf; // in [-1, 1]
        const xi2 = xi * xi;
        const xi4 = xi2 * xi2;
        camLocalM =
          sBoundary +
          0.5 * (v0 + v1) * dt +
          ((v1 - v0) / 16) * dtHalf * (3 + 6 * xi2 - xi4);
        break; // Disjoint windows guarantee at most one active fillet
      }
    }

    return {
      connectedSectionIndex: secIdx,
      sectionLocalDistanceMeters: Math.max(0, Math.min(sec.lengthMeters, camLocalM)),
      markerSectionLocalDistanceMeters: markerLocalM,
    };
  }

  // Progress-based lookup across connected sections
  const p = Math.max(
    0,
    Math.min(1, timeline?.routeDistanceProgress ?? fallbackProgress)
  );
  const targetGlobalM = p * totalRouteDistanceMeters;

  let chosenIdx = sections.length - 1;
  for (let k = 0; k < sections.length; k++) {
    const sec = sections[k];
    const isLast = k === sections.length - 1;
    if (
      targetGlobalM < sec.endRouteDistanceMeters ||
      (isLast && targetGlobalM <= sec.endRouteDistanceMeters)
    ) {
      chosenIdx = k;
      break;
    }
  }

  // Respect explicit activeSegmentIndex if provided on a boundary
  if (
    timeline?.activeSegmentIndex !== undefined &&
    timeline.activeSegmentIndex >= 0 &&
    timeline.activeSegmentIndex < segmentToSectionIndex.length
  ) {
    chosenIdx = segmentToSectionIndex[timeline.activeSegmentIndex];
  }

  const sec = sections[chosenIdx];
  const localM = Math.max(
    0,
    Math.min(sec.lengthMeters, targetGlobalM - sec.startRouteDistanceMeters)
  );
  return {
    connectedSectionIndex: chosenIdx,
    sectionLocalDistanceMeters: localM,
    markerSectionLocalDistanceMeters: localM,
  };
}

/**
 * Pure, deterministic Fly Along camera pose calculator.
 * Evaluates the arc-length-reparameterized camera rail, smooth triangular-windowed bearing,
 * and closed-form 3D perspective anisotropic screen-space elliptical tether.
 */
export function computeFlyAlongGlidePose(input: FlyAlongCameraInput): FlyAlongGlidePose {
  const {
    points,
    segments,
    timeline,
    progress = 0,
    zoom,
    pitch = 50,
    followOrient = 'heading',
    rotateOffset = 0,
    frame = { x: 0, y: 0, width: 1280, height: 720 },
  } = input;

  const safeZoom = clampFlyAlongZoom(zoom);
  const partitioned = partitionRouteIntoConnectedSections(points, segments);
  if (partitioned.sections.length === 0) {
    const fallbackCenter: [number, number] = input.markerLngLat ?? [0, 0];
    return {
      center: fallbackCenter,
      railCenter: fallbackCenter,
      bearing: ((rotateOffset % 360) + 360) % 360,
      connectedSectionIndex: 0,
      sectionLocalDistanceMeters: 0,
      railArcDistanceMeters: 0,
      beta: 0,
      normalizedSpeedDerivative: 1,
      screenDeltaU: 0,
      screenDeltaV: 0,
      screenRho: 0,
    };
  }

  const resolved = resolveFlyAlongSectionAndDistance({
    partitioned,
    timeline,
    fallbackProgress: progress,
    zoom: safeZoom,
  });

  const sec = partitioned.sections[resolved.connectedSectionIndex];
  const rail = buildPrecomputedSectionRail(sec.points, safeZoom);
  const sLocal = resolved.sectionLocalDistanceMeters;

  // Interpolate normalizedU(sLocal), normalizedSpeedDerivative(sLocal), and smoothedBearingsDeg(sLocal)
  const M = rail.stationsS.length;
  let uTarget = 0;
  let speedDeriv = 1;
  let corridorBearing = 0;

  if (M === 1 || rail.sectionLengthMeters <= 1e-6) {
    uTarget = 0;
    speedDeriv = rail.normalizedSpeedDerivative[0] ?? 1;
    corridorBearing = rail.smoothedBearingsDeg[0] ?? 0;
  } else {
    const fIdx = Math.max(
      0,
      Math.min(M - 1, (sLocal / rail.sectionLengthMeters) * (M - 1))
    );
    const i0 = Math.min(M - 2, Math.floor(fIdx));
    const i1 = i0 + 1;
    const frac = fIdx - i0;

    uTarget =
      rail.normalizedU[i0] + frac * (rail.normalizedU[i1] - rail.normalizedU[i0]);
    speedDeriv =
      rail.normalizedSpeedDerivative[i0] +
      frac * (rail.normalizedSpeedDerivative[i1] - rail.normalizedSpeedDerivative[i0]);
    const b0 = rail.smoothedBearingsDeg[i0];
    const bDiff = shortestAngularDiff(rail.smoothedBearingsDeg[i1], b0);
    corridorBearing = ((b0 + frac * bDiff) % 360 + 360) % 360;
  }

  const railCenter = sampleRailByArcLength(
    rail.railLng,
    rail.railLat,
    rail.railCumArcU,
    uTarget
  );

  const bearing =
    followOrient === 'heading'
      ? ((corridorBearing + rotateOffset) % 360 + 360) % 360
      : ((rotateOffset % 360) + 360) % 360;

  // Determine authoritative active marker position & normalized Mercator Z altitude
  const markerPt = input.markerLngLat
    ? { lng: input.markerLngLat[0], lat: input.markerLngLat[1] }
    : samplePolylineAtDistance(
        sec.points,
        sec.cumDists,
        resolved.markerSectionLocalDistanceMeters
      );

  const mcP = maplibregl.MercatorCoordinate.fromLngLat(
    [markerPt.lng, markerPt.lat],
    input.markerAltitudeMeters || 0
  );
  const mercatorZ =
    input.markerMercatorZ !== undefined && Number.isFinite(input.markerMercatorZ)
      ? input.markerMercatorZ
      : mcP.z;

  // Exact 3D perspective screen-space projection and C^2 anisotropic elliptical soft tether
  const frameW = Math.max(1, frame.width);
  const frameH = Math.max(1, frame.height);
  const rx = 0.18 * frameW;
  const ry = 0.18 * frameH;
  const d = 1.5 * frameH;
  const S = 512 * Math.pow(2, safeZoom);
  const theta = (pitch * Math.PI) / 180;
  const psi = (bearing * Math.PI) / 180;
  const cosTheta = Math.cos(theta);
  const sinTheta = Math.sin(theta);
  const cosPsi = Math.cos(psi);
  const sinPsi = Math.sin(psi);

  const mcC = maplibregl.MercatorCoordinate.fromLngLat(railCenter, 0);
  const dX = (mcP.x - mcC.x) * S;
  const dY = (mcP.y - mcC.y) * S;
  const dCosTheta = d * cosTheta;
  const Z = Math.max(-0.75 * dCosTheta, Math.min(0.75 * dCosTheta, mercatorZ * S));

  const x1 = dX * cosPsi + dY * sinPsi;
  const y1 = -dX * sinPsi + dY * cosPsi;
  const xEye = x1;
  const yEye = y1 * cosTheta - Z * sinTheta;
  const wClip = Math.max(1, d - y1 * sinTheta - Z * cosTheta);

  const duRaw = (xEye * d) / wClip;
  const dvRaw = (yEye * d) / wClip;
  const rhoRaw = Math.hypot(duRaw / rx, dvRaw / ry);

  let finalCenter: [number, number] = railCenter;
  let duFinal = duRaw;
  let dvFinal = dvRaw;
  let rhoFinal = rhoRaw;

  const rho0 = 0.65;
  if (rhoRaw > rho0) {
    // C^2 smooth saturation phi(rho) keeping marker strictly inside rho < 1.0
    const phi =
      (rho0 + (1 - rho0) * Math.tanh((rhoRaw - rho0) / (1 - rho0))) / rhoRaw;
    duFinal = duRaw * phi;
    dvFinal = dvRaw * phi;
    rhoFinal = rhoRaw * phi;

    // Closed-form 3D perspective inverse camera-center solver
    const denom = Math.max(1, d * cosTheta + dvFinal * sinTheta);
    const x1T = (duFinal * (d * cosTheta - Z)) / denom;
    const y1T = (dvFinal * (d - Z * cosTheta) + d * Z * sinTheta) / denom;

    const mcCx = Math.max(0, Math.min(1, mcP.x - (x1T * cosPsi - y1T * sinPsi) / S));
    const mcCy = Math.max(0, Math.min(1, mcP.y - (x1T * sinPsi + y1T * cosPsi) / S));
    const llFinal = new maplibregl.MercatorCoordinate(mcCx, mcCy, 0).toLngLat();
    finalCenter = [llFinal.lng, llFinal.lat];
  }

  return {
    center: finalCenter,
    railCenter,
    bearing,
    connectedSectionIndex: resolved.connectedSectionIndex,
    sectionLocalDistanceMeters: sLocal,
    railArcDistanceMeters: uTarget,
    beta: rail.beta,
    normalizedSpeedDerivative: speedDeriv,
    screenDeltaU: duFinal,
    screenDeltaV: dvFinal,
    screenRho: rhoFinal,
  };
}

