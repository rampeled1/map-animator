import type {
  CanonicalRoute,
  CanonicalTransportType,
  RouteSegment,
  RouteStop,
  Scene,
  ShapingPoint,
} from '../types/index.ts';
import { getRoutingProfileForTransport } from '../constants/canonicalTransports.ts';

export const MIN_SPEED_MULTIPLIER = 0.25;
export const MAX_SPEED_MULTIPLIER = 5.0;
export const DEFAULT_SPEED_MULTIPLIER = 1.0;

export const REORDER_DISTANCE_TOLERANCE_KM = 1e-6;
export const REORDER_SPEED_TOLERANCE = 1e-9;

export interface SegmentTiming {
  segmentId: string;
  fromStopId: string;
  toStopId: string;
  distanceKm: number;
  speedMultiplier: number;
  durationSec: number;
  startRouteClockSec: number;
  endRouteClockSec: number;
  startDistanceKm: number;
  endDistanceKm: number;
  startDistanceProgress: number;
  endDistanceProgress: number;
}

export interface ProjectTimelineOptions {
  startOffsetSec?: number;
  basePaceSecPerKm?: number | null;
  fps?: number;
  stops?: RouteStop[];
}

export type TimelinePhase =
  | 'holdStart'
  | 'startOffset'
  | 'routeActive'
  | 'holdEnd';

export interface ProjectTimelineState {
  ok: boolean;
  reason?: string;
  globalTimeSec: number;
  totalProjectDurationSec: number;
  sceneIndex: number;
  localTime: number;
  localProgress: number;
  phase: TimelinePhase;
  routeClockSec: number;
  totalRouteDurationSec: number;
  routeDistanceProgress: number;
  activeSegmentIndex: number;
}

export interface ProjectDurationResult {
  ok: boolean;
  totalProjectDurationSec: number;
  totalRouteDurationSec: number;
  reason?: string;
}

export interface LegacyRouteBudget {
  totalSceneDurationSec: number;
  totalHoldSec: number;
  totalSceneRouteActiveSec: number;
  netRouteTimeSec: number;
}

export type TargetedAdjustmentStrategy =
  | 'unchanged'
  | 'inPlace'
  | 'insert'
  | 'remove'
  | 'reorder'
  | 'zeroOldRoute'
  | 'error';

export interface TargetedSceneAdjustmentResult {
  ok: boolean;
  strategy: TargetedAdjustmentStrategy;
  sceneDurations: number[];
  totalProjectDurationSec: number;
  totalRouteDurationSec: number;
  reason?: string;
}

interface EffectiveSceneWindow {
  duration: number;
  holdStart: number;
  holdEnd: number;
  activeWindow: number;
}

interface SceneRoutePartition {
  holdStart: number;
  holdEnd: number;
  rawActive: number;
  offsetInScene: number;
  routeActive: number;
  routeStartSec: number;
  routeEndSec: number;
}

export function clampSpeedMultiplier(speed?: number): number {
  if (speed === undefined || !Number.isFinite(speed) || speed <= 0) {
    return DEFAULT_SPEED_MULTIPLIER;
  }
  return Math.min(MAX_SPEED_MULTIPLIER, Math.max(MIN_SPEED_MULTIPLIER, speed));
}

export function getMinSegmentDurationSec(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) {
    return 1 / 30;
  }
  return 1 / fps;
}

export function haversineDistanceKm(
  a: { lng: number; lat: number },
  b: { lng: number; lat: number }
): number {
  if (
    !Number.isFinite(a.lng) ||
    !Number.isFinite(a.lat) ||
    !Number.isFinite(b.lng) ||
    !Number.isFinite(b.lat)
  ) {
    return 0;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      sinHalfLng *
      sinHalfLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function getSegmentDistanceKm(
  segment: RouteSegment,
  stops?: RouteStop[]
): number {
  if (
    segment.distanceMeters !== undefined &&
    Number.isFinite(segment.distanceMeters) &&
    segment.distanceMeters >= 0
  ) {
    return segment.distanceMeters / 1000;
  }

  if (segment.geometry && segment.geometry.length >= 2) {
    let totalKm = 0;
    for (let i = 1; i < segment.geometry.length; i++) {
      totalKm += haversineDistanceKm(segment.geometry[i - 1], segment.geometry[i]);
    }
    return totalKm;
  }

  if (stops && stops.length >= 2) {
    const fromStop = stops.find((s) => s.id === segment.fromStopId);
    const toStop = stops.find((s) => s.id === segment.toStopId);
    if (fromStop && toStop) {
      return haversineDistanceKm(fromStop, toStop);
    }
  }

  return 0;
}

export function computeSegmentDurationSec(
  distanceKm: number,
  basePaceSecPerKm: number,
  speedMultiplier: number | undefined,
  fps: number
): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return 0;
  }
  if (!Number.isFinite(basePaceSecPerKm) || basePaceSecPerKm <= 0) {
    return 0;
  }
  const speed = clampSpeedMultiplier(speedMultiplier);
  const rawDuration = (distanceKm * basePaceSecPerKm) / speed;
  return Math.max(getMinSegmentDurationSec(fps), rawDuration);
}

export function computeSegmentTimings(
  segments: RouteSegment[],
  basePaceSecPerKm: number,
  fps: number,
  stops?: RouteStop[]
): SegmentTiming[] {
  const distancesKm = segments.map((seg) => getSegmentDistanceKm(seg, stops));
  const totalDistanceKm = distancesKm.reduce((sum, d) => sum + d, 0);

  let routeClockCursor = 0;
  let distanceCursorKm = 0;

  return segments.map((seg, idx) => {
    const distanceKm = distancesKm[idx];
    const speedMultiplier = clampSpeedMultiplier(seg.speedMultiplier);
    const durationSec = computeSegmentDurationSec(
      distanceKm,
      basePaceSecPerKm,
      speedMultiplier,
      fps
    );
    const startRouteClockSec = routeClockCursor;
    const endRouteClockSec = routeClockCursor + durationSec;
    const startDistanceKm = distanceCursorKm;
    const endDistanceKm = distanceCursorKm + distanceKm;

    routeClockCursor = endRouteClockSec;
    distanceCursorKm = endDistanceKm;

    return {
      segmentId: seg.id,
      fromStopId: seg.fromStopId,
      toStopId: seg.toStopId,
      distanceKm,
      speedMultiplier,
      durationSec,
      startRouteClockSec,
      endRouteClockSec,
      startDistanceKm,
      endDistanceKm,
      startDistanceProgress:
        totalDistanceKm > 0 ? startDistanceKm / totalDistanceKm : 0,
      endDistanceProgress:
        totalDistanceKm > 0 ? endDistanceKm / totalDistanceKm : 0,
    };
  });
}

/**
 * Returns new segment objects preserving speedMultiplier for any surviving
 * (fromStopId, toStopId) pair and defaulting newly created pairs to 1.0.
 * Does not mutate input arrays or segment objects.
 */
export function preserveSegmentSpeedMultipliers(
  previousSegments: RouteSegment[],
  nextSegments: RouteSegment[]
): RouteSegment[] {
  const speedByPair = new Map<string, number>();
  for (const seg of previousSegments) {
    const key = `${seg.fromStopId}\0${seg.toStopId}`;
    if (!speedByPair.has(key)) {
      speedByPair.set(key, clampSpeedMultiplier(seg.speedMultiplier));
    }
  }

  return nextSegments.map((seg) => {
    const key = `${seg.fromStopId}\0${seg.toStopId}`;
    const preserved = speedByPair.get(key);
    return {
      ...seg,
      speedMultiplier:
        preserved !== undefined
          ? preserved
          : clampSpeedMultiplier(seg.speedMultiplier),
    };
  });
}

function findLastIndex<T>(items: T[], predicate: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i--) {
    if (predicate(items[i])) return i;
  }
  return -1;
}

function getSceneHoldBounds(scene: Scene): {
  dur: number;
  holdStart: number;
  holdEnd: number;
  rawActive: number;
} {
  const dur = Number.isFinite(scene.duration) ? Math.max(0, scene.duration) : 0;
  const rawHoldStart = Number.isFinite(scene.holdStartSec)
    ? Math.max(0, scene.holdStartSec)
    : 0;
  const rawHoldEnd = Number.isFinite(scene.holdEndSec)
    ? Math.max(0, scene.holdEndSec)
    : 0;
  const holdStart = Math.min(dur, rawHoldStart);
  const holdEnd = Math.min(Math.max(0, dur - holdStart), rawHoldEnd);
  const rawActive = Math.max(0, dur - holdStart - holdEnd);
  return { dur, holdStart, holdEnd, rawActive };
}

function partitionScenesOnRouteClock(
  scenes: Scene[],
  startOffsetSec: number
): SceneRoutePartition[] {
  let remainingOffset = Number.isFinite(startOffsetSec)
    ? Math.max(0, startOffsetSec)
    : 0;
  let routeCursor = 0;

  return scenes.map((scene) => {
    const { holdStart, holdEnd, rawActive } = getSceneHoldBounds(scene);
    const offsetInScene = Math.min(rawActive, remainingOffset);
    const routeActive = Math.max(0, rawActive - offsetInScene);
    const routeStartSec = routeCursor;
    const routeEndSec = routeCursor + routeActive;

    remainingOffset -= offsetInScene;
    routeCursor = routeEndSec;

    return {
      holdStart,
      holdEnd,
      rawActive,
      offsetInScene,
      routeActive,
      routeStartSec,
      routeEndSec,
    };
  });
}

export function computeLegacyRouteBudget(
  scenes: Scene[],
  startOffsetSec = 0
): LegacyRouteBudget {
  let totalSceneDurationSec = 0;
  let totalHoldSec = 0;
  let totalSceneRouteActiveSec = 0;

  for (const scene of scenes) {
    const { dur, holdStart, holdEnd, rawActive } = getSceneHoldBounds(scene);
    totalSceneDurationSec += dur;
    totalHoldSec += holdStart + holdEnd;
    totalSceneRouteActiveSec += rawActive;
  }

  const safeOffset = Number.isFinite(startOffsetSec)
    ? Math.max(0, startOffsetSec)
    : 0;
  const netRouteTimeSec = Math.max(0, totalSceneRouteActiveSec - safeOffset);

  return {
    totalSceneDurationSec,
    totalHoldSec,
    totalSceneRouteActiveSec,
    netRouteTimeSec,
  };
}

/**
 * Resolves the effective base pace (seconds per km at 1x speed) without mutating
 * legacy scene durations, accounting analytically for T_min = 1 / fps clamping.
 * Returns null when a positive pace cannot satisfy the legacy route budget.
 */
export function resolveEffectiveBasePaceSecPerKm(
  route: Pick<CanonicalRoute, 'basePaceSecPerKm' | 'startOffsetSec' | 'segments' | 'stops'>,
  scenes: Scene[],
  fps = 30
): number | null {
  if (
    route.basePaceSecPerKm !== undefined &&
    Number.isFinite(route.basePaceSecPerKm) &&
    route.basePaceSecPerKm > 0
  ) {
    return route.basePaceSecPerKm;
  }

  const budget = computeLegacyRouteBudget(scenes, route.startOffsetSec ?? 0);
  if (budget.netRouteTimeSec <= 0) {
    return null;
  }

  const weights: number[] = [];
  for (const seg of route.segments) {
    const distanceKm = getSegmentDistanceKm(seg, route.stops);
    if (distanceKm > 0) {
      weights.push(distanceKm / clampSpeedMultiplier(seg.speedMultiplier));
    }
  }

  if (weights.length === 0) {
    return null;
  }

  const tMin = getMinSegmentDurationSec(fps);
  const n = weights.length;

  if (budget.netRouteTimeSec < n * tMin - 1e-12) {
    return null;
  }

  weights.sort((a, b) => a - b);

  const suffixSums = new Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    suffixSums[i] = suffixSums[i + 1] + weights[i];
  }

  for (let k = 0; k < n; k++) {
    const remainingBudget = budget.netRouteTimeSec - k * tMin;
    const remainingWeight = suffixSums[k];
    if (remainingBudget <= 0 || remainingWeight <= 0) {
      continue;
    }

    const candidatePace = remainingBudget / remainingWeight;
    const clampedOk = k === 0 || candidatePace * weights[k - 1] <= tMin + 1e-12;
    const unclampedOk = candidatePace * weights[k] >= tMin - 1e-12;

    if (clampedOk && unclampedOk) {
      return candidatePace;
    }
  }

  return null;
}

function distributeDeltaOverInterval(
  partitions: SceneRoutePartition[],
  intervalStartSec: number,
  intervalEndSec: number,
  deltaSec: number,
  sceneDeltas: number[]
): boolean {
  const intervalDuration = intervalEndSec - intervalStartSec;
  if (intervalDuration <= 1e-12) {
    return false;
  }

  let distributed = 0;
  for (let m = 0; m < partitions.length; m++) {
    const p = partitions[m];
    const overlap = Math.max(
      0,
      Math.min(intervalEndSec, p.routeEndSec) -
        Math.max(intervalStartSec, p.routeStartSec)
    );
    if (overlap > 0) {
      sceneDeltas[m] += deltaSec * (overlap / intervalDuration);
      distributed += overlap;
    }
  }

  return distributed > 0;
}

function findBoundaryOwnerSceneIndex(
  partitions: SceneRoutePartition[],
  pointSec: number
): number {
  const activeIndices: number[] = [];
  for (let i = 0; i < partitions.length; i++) {
    if (partitions[i].routeActive > 0) {
      activeIndices.push(i);
    }
  }
  if (activeIndices.length === 0) {
    return partitions.length - 1;
  }

  for (let k = 0; k < activeIndices.length - 1; k++) {
    const idx = activeIndices[k];
    const p = partitions[idx];
    const boundaryTol = Math.min(1e-12, p.routeActive * 0.25);
    if (pointSec < p.routeEndSec - boundaryTol) {
      return idx;
    }
  }

  return activeIndices[activeIndices.length - 1];
}

function extractStopSequence(segments: RouteSegment[]): string[] | null {
  if (segments.length === 0) return [];
  const stops: string[] = [segments[0].fromStopId];
  for (let i = 0; i < segments.length; i++) {
    if (i > 0 && segments[i - 1].toStopId !== segments[i].fromStopId) {
      return null;
    }
    stops.push(segments[i].toStopId);
  }
  return stops;
}

function hasUniqueStopIds(stopIds: string[]): boolean {
  return new Set(stopIds).size === stopIds.length;
}

function isStopPermutation(
  prevStops: string[],
  nextStops: string[]
): boolean {
  if (prevStops.length !== nextStops.length || prevStops.length < 2) {
    return false;
  }
  const sameOrder = prevStops.every((id, idx) => id === nextStops[idx]);
  if (sameOrder) return false;

  const sortedPrev = [...prevStops].sort();
  const sortedNext = [...nextStops].sort();
  return sortedPrev.every((id, idx) => id === sortedNext[idx]);
}

function findSubsequenceIndices(
  sub: string[],
  sup: string[]
): number[] | null {
  if (sub.length === 0 || sub.length >= sup.length) return null;
  const indices: number[] = [];
  let j = 0;
  for (let i = 0; i < sub.length; i++) {
    while (j < sup.length && sup[j] !== sub[i]) {
      j++;
    }
    if (j >= sup.length) return null;
    indices.push(j);
    j++;
  }
  return indices;
}

function detectSingleStopInsertion(
  prev: RouteSegment[],
  next: RouteSegment[]
): { prevIndex: number; insertCount: number } | null {
  if (next.length <= prev.length || prev.length === 0) {
    return null;
  }
  const extraCount = next.length - prev.length;
  const insertCount = extraCount + 1;

  let prefix = 0;
  while (
    prefix < prev.length &&
    prev[prefix].fromStopId === next[prefix].fromStopId &&
    prev[prefix].toStopId === next[prefix].toStopId
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < prev.length - prefix &&
    prev[prev.length - 1 - suffix].fromStopId ===
      next[next.length - 1 - suffix].fromStopId &&
    prev[prev.length - 1 - suffix].toStopId ===
      next[next.length - 1 - suffix].toStopId
  ) {
    suffix++;
  }

  if (prefix + suffix !== prev.length - 1) {
    return null;
  }

  const replaced = prev[prefix];
  const firstInserted = next[prefix];
  const lastInserted = next[prefix + insertCount - 1];
  if (
    firstInserted.fromStopId !== replaced.fromStopId ||
    lastInserted.toStopId !== replaced.toStopId
  ) {
    return null;
  }

  return { prevIndex: prefix, insertCount };
}

function detectSingleStopRemoval(
  prev: RouteSegment[],
  next: RouteSegment[]
): { prevStartIndex: number; removeCount: number } | null {
  if (prev.length <= next.length || next.length === 0) {
    return null;
  }
  const removeCount = prev.length - next.length + 1;

  let prefix = 0;
  while (
    prefix < next.length &&
    prev[prefix].fromStopId === next[prefix].fromStopId &&
    prev[prefix].toStopId === next[prefix].toStopId
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < next.length - prefix &&
    prev[prev.length - 1 - suffix].fromStopId ===
      next[next.length - 1 - suffix].fromStopId &&
    prev[prev.length - 1 - suffix].toStopId ===
      next[next.length - 1 - suffix].toStopId
  ) {
    suffix++;
  }

  if (prefix + suffix !== next.length - 1) {
    return null;
  }

  const firstRemoved = prev[prefix];
  const lastRemoved = prev[prefix + removeCount - 1];
  const merged = next[prefix];
  if (
    merged.fromStopId !== firstRemoved.fromStopId ||
    merged.toStopId !== lastRemoved.toStopId
  ) {
    return null;
  }

  return { prevStartIndex: prefix, removeCount };
}

/**
 * Deterministically allocates route-duration changes to the scenes that owned
 * the affected route-clock intervals before the edit, without global scaling
 * and without mutating input scenes or segments.
 */
export function computeTargetedSceneDurations(
  scenes: Scene[],
  previousSegments: RouteSegment[],
  nextSegments: RouteSegment[],
  options: ProjectTimelineOptions = {}
): TargetedSceneAdjustmentResult {
  const fallbackDurations = scenes.map((s) => getSceneHoldBounds(s).dur);
  const fallbackTotal = fallbackDurations.reduce((sum, d) => sum + d, 0);

  if (scenes.length === 0) {
    return {
      ok: false,
      strategy: 'error',
      sceneDurations: [],
      totalProjectDurationSec: 0,
      totalRouteDurationSec: 0,
      reason: 'No scenes provided.',
    };
  }

  if (
    options.basePaceSecPerKm === undefined ||
    options.basePaceSecPerKm === null ||
    !Number.isFinite(options.basePaceSecPerKm) ||
    options.basePaceSecPerKm <= 0
  ) {
    return {
      ok: false,
      strategy: 'error',
      sceneDurations: fallbackDurations,
      totalProjectDurationSec: fallbackTotal,
      totalRouteDurationSec: 0,
      reason: 'Valid positive basePaceSecPerKm is required for targeted adjustment.',
    };
  }

  const fps = options.fps ?? 30;
  const safeOffset =
    options.startOffsetSec !== undefined && Number.isFinite(options.startOffsetSec)
      ? Math.max(0, options.startOffsetSec)
      : 0;

  const oldTimings = computeSegmentTimings(
    previousSegments,
    options.basePaceSecPerKm,
    fps,
    options.stops
  );
  const newTimings = computeSegmentTimings(
    nextSegments,
    options.basePaceSecPerKm,
    fps,
    options.stops
  );

  const oldRouteTotal =
    oldTimings.length > 0 ? oldTimings[oldTimings.length - 1].endRouteClockSec : 0;
  const newRouteTotal =
    newTimings.length > 0 ? newTimings[newTimings.length - 1].endRouteClockSec : 0;

  const partitions = partitionScenesOnRouteClock(scenes, safeOffset);
  const sumOldSceneRouteActive = partitions.reduce(
    (sum, p) => sum + p.routeActive,
    0
  );

  // Zero-duration old route: deterministic allocation without global scaling
  if (oldRouteTotal <= 1e-12) {
    if (newRouteTotal <= 1e-12) {
      return {
        ok: true,
        strategy: 'unchanged',
        sceneDurations: fallbackDurations,
        totalProjectDurationSec: fallbackTotal,
        totalRouteDurationSec: newRouteTotal,
      };
    }

    if (sumOldSceneRouteActive > 1e-6) {
      return {
        ok: false,
        strategy: 'error',
        sceneDurations: fallbackDurations,
        totalProjectDurationSec: fallbackTotal,
        totalRouteDurationSec: newRouteTotal,
        reason: 'Old route duration is zero while scenes still contain route-active time.',
      };
    }

    let targetSceneIdx = partitions.findIndex((p) => p.rawActive > 0);
    if (targetSceneIdx < 0) {
      targetSceneIdx = partitions.length - 1;
    }

    const sceneDurations = partitions.map((p, idx) => {
      const addedRoute = idx === targetSceneIdx ? newRouteTotal : 0;
      return p.holdStart + p.offsetInScene + p.routeActive + addedRoute + p.holdEnd;
    });

    return {
      ok: true,
      strategy: 'zeroOldRoute',
      sceneDurations,
      totalProjectDurationSec: sceneDurations.reduce((sum, d) => sum + d, 0),
      totalRouteDurationSec: newRouteTotal,
    };
  }

  if (Math.abs(sumOldSceneRouteActive - oldRouteTotal) > 1e-6) {
    return {
      ok: false,
      strategy: 'error',
      sceneDurations: fallbackDurations,
      totalProjectDurationSec: fallbackTotal,
      totalRouteDurationSec: newRouteTotal,
      reason: 'Scene route-active sum does not match previous route duration.',
    };
  }

  const prevStops = extractStopSequence(previousSegments);
  const nextStops = extractStopSequence(nextSegments);
  if (prevStops === null || nextStops === null) {
    return {
      ok: false,
      strategy: 'error',
      sceneDurations: fallbackDurations,
      totalProjectDurationSec: fallbackTotal,
      totalRouteDurationSec: newRouteTotal,
      reason: 'Disconnected or malformed segment chain.',
    };
  }

  const sceneDeltas = new Array<number>(partitions.length).fill(0);
  let strategy: TargetedAdjustmentStrategy = 'unchanged';

  const samePairSequence =
    previousSegments.length === nextSegments.length &&
    previousSegments.every(
      (seg, idx) =>
        seg.fromStopId === nextSegments[idx].fromStopId &&
        seg.toStopId === nextSegments[idx].toStopId
    );

  if (samePairSequence) {
    let anyChanged = false;
    for (let s = 0; s < oldTimings.length; s++) {
      const delta = newTimings[s].durationSec - oldTimings[s].durationSec;
      if (Math.abs(delta) <= 1e-12) {
        continue;
      }
      anyChanged = true;
      if (oldTimings[s].durationSec > 1e-12) {
        distributeDeltaOverInterval(
          partitions,
          oldTimings[s].startRouteClockSec,
          oldTimings[s].endRouteClockSec,
          delta,
          sceneDeltas
        );
      } else {
        // Zero-distance segment became non-zero: half-open [start, end) boundary rule
        const ownerIdx = findBoundaryOwnerSceneIndex(
          partitions,
          oldTimings[s].startRouteClockSec
        );
        sceneDeltas[ownerIdx] += delta;
      }
    }
    strategy = anyChanged ? 'inPlace' : 'unchanged';
  } else {
    const insertion = detectSingleStopInsertion(previousSegments, nextSegments);
    const removal =
      insertion === null
        ? detectSingleStopRemoval(previousSegments, nextSegments)
        : null;

    if (insertion !== null) {
      strategy = 'insert';
      const { prevIndex, insertCount } = insertion;
      for (let s = 0; s < prevIndex; s++) {
        const delta = newTimings[s].durationSec - oldTimings[s].durationSec;
        if (Math.abs(delta) > 1e-12) {
          distributeDeltaOverInterval(
            partitions,
            oldTimings[s].startRouteClockSec,
            oldTimings[s].endRouteClockSec,
            delta,
            sceneDeltas
          );
        }
      }

      const oldReplaced = oldTimings[prevIndex];
      let insertedDur = 0;
      for (let j = 0; j < insertCount; j++) {
        insertedDur += newTimings[prevIndex + j].durationSec;
      }
      const insertDelta = insertedDur - oldReplaced.durationSec;
      if (Math.abs(insertDelta) > 1e-12) {
        if (oldReplaced.durationSec > 1e-12) {
          distributeDeltaOverInterval(
            partitions,
            oldReplaced.startRouteClockSec,
            oldReplaced.endRouteClockSec,
            insertDelta,
            sceneDeltas
          );
        } else {
          const lastActiveIdx = findLastIndex(partitions, (p) => p.routeActive > 0);
          const targetIdx = lastActiveIdx >= 0 ? lastActiveIdx : partitions.length - 1;
          sceneDeltas[targetIdx] += insertDelta;
        }
      }

      for (let s = prevIndex + 1; s < oldTimings.length; s++) {
        const nextIdx = s + (insertCount - 1);
        const delta = newTimings[nextIdx].durationSec - oldTimings[s].durationSec;
        if (Math.abs(delta) > 1e-12) {
          distributeDeltaOverInterval(
            partitions,
            oldTimings[s].startRouteClockSec,
            oldTimings[s].endRouteClockSec,
            delta,
            sceneDeltas
          );
        }
      }
    } else if (removal !== null) {
      strategy = 'remove';
      const { prevStartIndex, removeCount } = removal;
      for (let s = 0; s < prevStartIndex; s++) {
        const delta = newTimings[s].durationSec - oldTimings[s].durationSec;
        if (Math.abs(delta) > 1e-12) {
          distributeDeltaOverInterval(
            partitions,
            oldTimings[s].startRouteClockSec,
            oldTimings[s].endRouteClockSec,
            delta,
            sceneDeltas
          );
        }
      }

      const firstRemoved = oldTimings[prevStartIndex];
      const lastRemoved = oldTimings[prevStartIndex + removeCount - 1];
      const removedIntervalDur =
        lastRemoved.endRouteClockSec - firstRemoved.startRouteClockSec;
      const mergedDur = newTimings[prevStartIndex].durationSec;
      const removeDelta = mergedDur - removedIntervalDur;
      if (Math.abs(removeDelta) > 1e-12) {
        if (removedIntervalDur > 1e-12) {
          distributeDeltaOverInterval(
            partitions,
            firstRemoved.startRouteClockSec,
            lastRemoved.endRouteClockSec,
            removeDelta,
            sceneDeltas
          );
        } else {
          const lastActiveIdx = findLastIndex(partitions, (p) => p.routeActive > 0);
          const targetIdx = lastActiveIdx >= 0 ? lastActiveIdx : partitions.length - 1;
          sceneDeltas[targetIdx] += removeDelta;
        }
      }

      for (let s = prevStartIndex + removeCount; s < oldTimings.length; s++) {
        const nextIdx = s - (removeCount - 1);
        const delta = newTimings[nextIdx].durationSec - oldTimings[s].durationSec;
        if (Math.abs(delta) > 1e-12) {
          distributeDeltaOverInterval(
            partitions,
            oldTimings[s].startRouteClockSec,
            oldTimings[s].endRouteClockSec,
            delta,
            sceneDeltas
          );
        }
      }
    } else {
      if (!hasUniqueStopIds(prevStops) || !hasUniqueStopIds(nextStops)) {
        return {
          ok: false,
          strategy: 'error',
          sceneDurations: fallbackDurations,
          totalProjectDurationSec: fallbackTotal,
          totalRouteDurationSec: newRouteTotal,
          reason:
            'Duplicate stop IDs prevent unambiguous topology classification.',
        };
      }

      const insertIndices = findSubsequenceIndices(prevStops, nextStops);
      const removeIndices =
        insertIndices === null
          ? findSubsequenceIndices(nextStops, prevStops)
          : null;

      if (insertIndices !== null) {
        strategy = 'insert';
        if (insertIndices[0] > 0) {
          let prefixDur = 0;
          for (let j = 0; j < insertIndices[0]; j++) {
            prefixDur += newTimings[j].durationSec;
          }
          if (prefixDur > 1e-12) {
            sceneDeltas[findBoundaryOwnerSceneIndex(partitions, 0)] += prefixDur;
          }
        }
        for (let s = 0; s < oldTimings.length; s++) {
          const newStart = insertIndices[s];
          const newEnd = insertIndices[s + 1];
          let newSpanDur = 0;
          for (let j = newStart; j < newEnd; j++) {
            newSpanDur += newTimings[j].durationSec;
          }
          const delta = newSpanDur - oldTimings[s].durationSec;
          if (Math.abs(delta) > 1e-12) {
            if (oldTimings[s].durationSec > 1e-12) {
              distributeDeltaOverInterval(
                partitions,
                oldTimings[s].startRouteClockSec,
                oldTimings[s].endRouteClockSec,
                delta,
                sceneDeltas
              );
            } else {
              sceneDeltas[
                findBoundaryOwnerSceneIndex(
                  partitions,
                  oldTimings[s].startRouteClockSec
                )
              ] += delta;
            }
          }
        }
        const lastMappedStop = insertIndices[insertIndices.length - 1];
        if (lastMappedStop < nextStops.length - 1) {
          let suffixDur = 0;
          for (let j = lastMappedStop; j < newTimings.length; j++) {
            suffixDur += newTimings[j].durationSec;
          }
          if (suffixDur > 1e-12) {
            sceneDeltas[
              findBoundaryOwnerSceneIndex(partitions, oldRouteTotal)
            ] += suffixDur;
          }
        }
      } else if (removeIndices !== null) {
        strategy = 'remove';
        if (removeIndices[0] > 0) {
          const removedPrefixEnd = oldTimings[removeIndices[0] - 1].endRouteClockSec;
          if (removedPrefixEnd > 1e-12) {
            distributeDeltaOverInterval(
              partitions,
              0,
              removedPrefixEnd,
              -removedPrefixEnd,
              sceneDeltas
            );
          }
        }
        for (let j = 0; j < newTimings.length; j++) {
          const oldStartIdx = removeIndices[j];
          const oldEndIdx = removeIndices[j + 1];
          const spanStartSec = oldTimings[oldStartIdx].startRouteClockSec;
          const spanEndSec = oldTimings[oldEndIdx - 1].endRouteClockSec;
          const oldSpanDur = spanEndSec - spanStartSec;
          const delta = newTimings[j].durationSec - oldSpanDur;
          if (Math.abs(delta) > 1e-12) {
            if (oldSpanDur > 1e-12) {
              distributeDeltaOverInterval(
                partitions,
                spanStartSec,
                spanEndSec,
                delta,
                sceneDeltas
              );
            } else {
              sceneDeltas[
                findBoundaryOwnerSceneIndex(partitions, spanStartSec)
              ] += delta;
            }
          }
        }
        const lastOldStop = removeIndices[removeIndices.length - 1];
        if (lastOldStop < prevStops.length - 1) {
          const tailStartSec = oldTimings[lastOldStop].startRouteClockSec;
          const tailDur = oldRouteTotal - tailStartSec;
          if (tailDur > 1e-12) {
            distributeDeltaOverInterval(
              partitions,
              tailStartSec,
              oldRouteTotal,
              -tailDur,
              sceneDeltas
            );
          }
        }
      } else if (isStopPermutation(prevStops, nextStops)) {
        strategy = 'reorder';
        let unchangedPrefixCount = 0;
        const minLen = Math.min(oldTimings.length, newTimings.length);
        while (unchangedPrefixCount < minLen) {
          const o = oldTimings[unchangedPrefixCount];
          const n = newTimings[unchangedPrefixCount];
          if (
            o.fromStopId === n.fromStopId &&
            o.toStopId === n.toStopId &&
            Math.abs(o.distanceKm - n.distanceKm) <= REORDER_DISTANCE_TOLERANCE_KM &&
            Math.abs(o.speedMultiplier - n.speedMultiplier) <= REORDER_SPEED_TOLERANCE
          ) {
            unchangedPrefixCount++;
          } else {
            break;
          }
        }

        const tPrefix =
          unchangedPrefixCount > 0
            ? oldTimings[unchangedPrefixCount - 1].endRouteClockSec
            : 0;
        const suffixDelta = newRouteTotal - oldRouteTotal;

        if (Math.abs(suffixDelta) > 1e-12) {
          const suffixDur = oldRouteTotal - tPrefix;
          if (suffixDur > 1e-12) {
            distributeDeltaOverInterval(
              partitions,
              tPrefix,
              oldRouteTotal,
              suffixDelta,
              sceneDeltas
            );
          } else {
            sceneDeltas[
              findBoundaryOwnerSceneIndex(partitions, oldRouteTotal)
            ] += suffixDelta;
          }
        }
      } else {
        return {
          ok: false,
          strategy: 'error',
          sceneDurations: fallbackDurations,
          totalProjectDurationSec: fallbackTotal,
          totalRouteDurationSec: newRouteTotal,
          reason:
            'Ambiguous multi-stop topology change cannot be mapped unambiguously to scene intervals.',
        };
      }
    }
  }

  const sceneDurations = partitions.map((p, m) => {
    const newRouteActive = Math.max(0, p.routeActive + sceneDeltas[m]);
    return p.holdStart + p.offsetInScene + newRouteActive + p.holdEnd;
  });

  if (sceneDurations.some((d) => !Number.isFinite(d) || d < 0)) {
    return {
      ok: false,
      strategy: 'error',
      sceneDurations: fallbackDurations,
      totalProjectDurationSec: fallbackTotal,
      totalRouteDurationSec: newRouteTotal,
      reason: 'Calculated scene duration is non-finite or negative.',
    };
  }

  return {
    ok: true,
    strategy,
    sceneDurations,
    totalProjectDurationSec: sceneDurations.reduce((sum, d) => sum + d, 0),
    totalRouteDurationSec: newRouteTotal,
  };
}

function buildEffectiveSceneWindows(
  scenes: Scene[],
  segments: RouteSegment[],
  options: ProjectTimelineOptions
): {
  ok: boolean;
  reason?: string;
  windows: EffectiveSceneWindow[];
  segmentTimings: SegmentTiming[];
  totalProjectDurationSec: number;
  totalRouteDurationSec: number;
  safeOffset: number;
} {
  const fps = options.fps ?? 30;
  const safeOffset =
    options.startOffsetSec !== undefined && Number.isFinite(options.startOffsetSec)
      ? Math.max(0, options.startOffsetSec)
      : 0;

  const validBasePace =
    options.basePaceSecPerKm !== undefined &&
    options.basePaceSecPerKm !== null &&
    Number.isFinite(options.basePaceSecPerKm) &&
    options.basePaceSecPerKm > 0
      ? options.basePaceSecPerKm
      : null;

  const segmentTimings =
    validBasePace !== null
      ? computeSegmentTimings(segments, validBasePace, fps, options.stops)
      : [];

  const totalRouteDurationSec = segmentTimings.reduce(
    (sum, t) => sum + t.durationSec,
    0
  );

  const bounds = scenes.map(getSceneHoldBounds);
  const windows: EffectiveSceneWindow[] = bounds.map((b) => ({
    duration: b.dur,
    holdStart: b.holdStart,
    holdEnd: b.holdEnd,
    activeWindow: b.rawActive,
  }));
  const totalProjectDurationSec = windows.reduce((sum, w) => sum + w.duration, 0);

  if (scenes.length === 0) {
    return {
      ok: false,
      reason: 'No scenes provided.',
      windows,
      segmentTimings,
      totalProjectDurationSec: 0,
      totalRouteDurationSec,
      safeOffset,
    };
  }

  if (validBasePace === null) {
    // Legacy project without basePaceSecPerKm: preserve existing scene durations.
    return {
      ok: true,
      windows,
      segmentTimings,
      totalProjectDurationSec,
      totalRouteDurationSec,
      safeOffset,
    };
  }

  const totalRawActive = bounds.reduce((sum, b) => sum + b.rawActive, 0);
  const requiredTotalActive = safeOffset + totalRouteDurationSec;

  if (Math.abs(requiredTotalActive - totalRawActive) > 1e-6) {
    return {
      ok: false,
      reason:
        'Scene durations are not synchronized with the route timing contract. Call computeTargetedSceneDurations() first.',
      windows,
      segmentTimings,
      totalProjectDurationSec,
      totalRouteDurationSec,
      safeOffset,
    };
  }

  return {
    ok: true,
    windows,
    segmentTimings,
    totalProjectDurationSec,
    totalRouteDurationSec,
    safeOffset,
  };
}

/**
 * Validates and returns the authoritative total project duration in seconds
 * without silently adjusting any scene duration.
 */
export function computeProjectDuration(
  scenes: Scene[],
  segments: RouteSegment[],
  options: ProjectTimelineOptions = {}
): ProjectDurationResult {
  const built = buildEffectiveSceneWindows(scenes, segments, options);
  return {
    ok: built.ok,
    totalProjectDurationSec: built.totalProjectDurationSec,
    totalRouteDurationSec: built.totalRouteDurationSec,
    reason: built.reason,
  };
}

/**
 * Authoritative project-wide timeline resolver shared by editor playback,
 * seeking/scrubbing, previews, and export.
 * Never silently adjusts scene durations; returns ok: false when unsynchronized.
 */
export function resolveProjectTimelineAtTime(
  tGlobal: number,
  scenes: Scene[],
  segments: RouteSegment[],
  options: ProjectTimelineOptions = {}
): ProjectTimelineState {
  const {
    ok,
    reason,
    windows,
    segmentTimings,
    totalProjectDurationSec,
    totalRouteDurationSec,
    safeOffset,
  } = buildEffectiveSceneWindows(scenes, segments, options);

  if (!ok || scenes.length === 0) {
    return {
      ok: false,
      reason,
      globalTimeSec: 0,
      totalProjectDurationSec,
      sceneIndex: 0,
      localTime: 0,
      localProgress: 0,
      phase: 'holdStart',
      routeClockSec: 0,
      totalRouteDurationSec,
      routeDistanceProgress: 0,
      activeSegmentIndex: -1,
    };
  }

  const clampedGlobalTime = Number.isNaN(tGlobal)
    ? 0
    : Math.min(totalProjectDurationSec, Math.max(0, tGlobal));

  let sceneStartCursor = 0;
  let remainingOffset = safeOffset;
  let accumRouteClockSec = 0;

  let resolvedSceneIndex = windows.length - 1;
  let resolvedLocalTime = 0;
  let resolvedLocalProgress = 0;
  let resolvedPhase: TimelinePhase = 'holdEnd';
  let resolvedRouteClockSec = 0;

  for (let i = 0; i < windows.length; i++) {
    const win = windows[i];
    const offsetInScene = Math.min(win.activeWindow, remainingOffset);
    const activeRouteInScene = Math.max(0, win.activeWindow - offsetInScene);

    const sceneEnd = sceneStartCursor + win.duration;
    const isLastScene = i === windows.length - 1;
    const inThisScene =
      clampedGlobalTime < sceneEnd || (isLastScene && clampedGlobalTime <= sceneEnd);

    if (inThisScene) {
      resolvedSceneIndex = i;
      resolvedLocalTime = Math.min(
        win.duration,
        Math.max(0, clampedGlobalTime - sceneStartCursor)
      );
      resolvedLocalProgress =
        win.duration > 0
          ? Math.min(1, Math.max(0, resolvedLocalTime / win.duration))
          : 0;

      if (resolvedLocalTime < win.holdStart) {
        resolvedPhase = 'holdStart';
        resolvedRouteClockSec = accumRouteClockSec;
      } else if (resolvedLocalTime < win.holdStart + offsetInScene) {
        resolvedPhase = 'startOffset';
        resolvedRouteClockSec = accumRouteClockSec;
      } else if (resolvedLocalTime < win.holdStart + win.activeWindow) {
        resolvedPhase = 'routeActive';
        resolvedRouteClockSec =
          accumRouteClockSec +
          (resolvedLocalTime - win.holdStart - offsetInScene);
      } else {
        resolvedPhase = 'holdEnd';
        resolvedRouteClockSec = accumRouteClockSec + activeRouteInScene;
      }
      break;
    }

    sceneStartCursor = sceneEnd;
    remainingOffset -= offsetInScene;
    accumRouteClockSec += activeRouteInScene;
  }

  let routeDistanceProgress = 0;
  let activeSegmentIndex = -1;

  if (segmentTimings.length > 0 && totalRouteDurationSec > 0) {
    const clampedRouteClock = Math.min(
      totalRouteDurationSec,
      Math.max(0, resolvedRouteClockSec)
    );
    const totalDistanceKm = segmentTimings[segmentTimings.length - 1].endDistanceKm;

    if (totalDistanceKm > 0) {
      for (let s = 0; s < segmentTimings.length; s++) {
        const seg = segmentTimings[s];
        const isLastSeg = s === segmentTimings.length - 1;
        if (
          clampedRouteClock < seg.endRouteClockSec ||
          (isLastSeg && clampedRouteClock <= seg.endRouteClockSec)
        ) {
          activeSegmentIndex = s;
          if (seg.durationSec > 0) {
            const segRatio = Math.min(
              1,
              Math.max(0, (clampedRouteClock - seg.startRouteClockSec) / seg.durationSec)
            );
            const distKm = seg.startDistanceKm + segRatio * seg.distanceKm;
            routeDistanceProgress = distKm / totalDistanceKm;
          } else {
            routeDistanceProgress = seg.endDistanceProgress;
          }
          break;
        }
      }
    }
  }

  return {
    ok: true,
    globalTimeSec: clampedGlobalTime,
    totalProjectDurationSec,
    sceneIndex: resolvedSceneIndex,
    localTime: resolvedLocalTime,
    localProgress: resolvedLocalProgress,
    phase: resolvedPhase,
    routeClockSec: resolvedRouteClockSec,
    totalRouteDurationSec,
    routeDistanceProgress,
    activeSegmentIndex,
  };
}

/**
 * Read-only playback resolver supporting both pace-driven routes and legacy
 * routes without a persisted basePaceSecPerKm. Never mutates route or scenes.
 *
 * Note for Stage 3 callers: when pace derivation returns null (e.g., zero-distance
 * or sub-T_min legacy routes), activeSegmentIndex remains -1; callers must handle
 * -1 explicitly when selecting transport symbols.
 */
export function resolveProjectTimelineWithLegacySupport(
  tGlobal: number,
  route: Pick<
    CanonicalRoute,
    'basePaceSecPerKm' | 'startOffsetSec' | 'segments' | 'stops'
  >,
  scenes: Scene[],
  fps = 30
): ProjectTimelineState {
  if (
    route.basePaceSecPerKm !== undefined &&
    Number.isFinite(route.basePaceSecPerKm) &&
    route.basePaceSecPerKm > 0
  ) {
    return resolveProjectTimelineAtTime(tGlobal, scenes, route.segments, {
      startOffsetSec: route.startOffsetSec,
      basePaceSecPerKm: route.basePaceSecPerKm,
      fps,
      stops: route.stops,
    });
  }

  const derivedPace = resolveEffectiveBasePaceSecPerKm(route, scenes, fps);
  if (derivedPace !== null) {
    return resolveProjectTimelineAtTime(tGlobal, scenes, route.segments, {
      startOffsetSec: route.startOffsetSec,
      basePaceSecPerKm: derivedPace,
      fps,
      stops: route.stops,
    });
  }

  // Zero-distance or sub-T_min legacy fallback: preserve scene durations and
  // animate linearly across netRouteTimeSec when available.
  const baseState = resolveProjectTimelineAtTime(tGlobal, scenes, route.segments, {
    startOffsetSec: route.startOffsetSec,
    basePaceSecPerKm: null,
    fps,
    stops: route.stops,
  });
  const budget = computeLegacyRouteBudget(scenes, route.startOffsetSec ?? 0);
  if (baseState.ok && budget.netRouteTimeSec > 0) {
    return {
      ...baseState,
      totalRouteDurationSec: budget.netRouteTimeSec,
      routeDistanceProgress: Math.min(
        1,
        Math.max(0, baseState.routeClockSec / budget.netRouteTimeSec)
      ),
    };
  }
  return baseState;
}

/**
 * Converts a scene-local timestamp into project-global timeline seconds
 * across all preceding scenes.
 */
export function getGlobalTimeForScene(
  scenes: Pick<Scene, 'duration'>[],
  sceneIndex: number,
  localTimeSec: number
): number {
  if (!Array.isArray(scenes) || scenes.length === 0) {
    return Math.max(0, Number.isFinite(localTimeSec) ? localTimeSec : 0);
  }
  const safeIdx = Math.max(0, Math.min(scenes.length - 1, sceneIndex));
  let offset = 0;
  for (let i = 0; i < safeIdx; i++) {
    const dur = scenes[i]?.duration;
    if (Number.isFinite(dur) && dur > 0) {
      offset += dur;
    }
  }
  const safeLocal = Number.isFinite(localTimeSec) ? Math.max(0, localTimeSec) : 0;
  return offset + safeLocal;
}

/**
 * Precomputed lookup structure for O(log N) per-frame playback & export
 * time-to-routeDistanceProgress resolution without per-frame allocations.
 */
export interface PrecomputedProjectTimeline {
  ok: boolean;
  reason?: string;
  totalProjectDurationSec: number;
  totalRouteDurationSec: number;
  totalDistanceKm: number;
  legacyNetRouteTimeSec: number | null;
  segmentTimings: SegmentTiming[];
  sceneEntries: Array<{
    startSec: number;
    endSec: number;
    duration: number;
    holdStart: number;
    activeWindow: number;
    offsetInScene: number;
    activeRouteInScene: number;
    accumRouteClockSec: number;
  }>;
}

export function precomputeProjectTimeline(
  route: Pick<
    CanonicalRoute,
    'basePaceSecPerKm' | 'startOffsetSec' | 'segments' | 'stops'
  >,
  scenes: Scene[],
  fps = 30
): PrecomputedProjectTimeline {
  const hasExplicitPace =
    route.basePaceSecPerKm !== undefined &&
    Number.isFinite(route.basePaceSecPerKm) &&
    route.basePaceSecPerKm > 0;
  const effectivePace = hasExplicitPace
    ? route.basePaceSecPerKm!
    : resolveEffectiveBasePaceSecPerKm(route, scenes, fps);

  const built = buildEffectiveSceneWindows(scenes, route.segments, {
    startOffsetSec: route.startOffsetSec,
    basePaceSecPerKm: effectivePace,
    fps,
    stops: route.stops,
  });

  if (!built.ok || scenes.length === 0) {
    return {
      ok: false,
      reason: built.reason,
      totalProjectDurationSec: built.totalProjectDurationSec,
      totalRouteDurationSec: built.totalRouteDurationSec,
      totalDistanceKm: 0,
      legacyNetRouteTimeSec: null,
      segmentTimings: [],
      sceneEntries: [],
    };
  }

  let sceneStartCursor = 0;
  let remainingOffset = built.safeOffset;
  let accumRouteClockSec = 0;
  const sceneEntries: PrecomputedProjectTimeline['sceneEntries'] = [];

  for (let i = 0; i < built.windows.length; i++) {
    const win = built.windows[i];
    const offsetInScene = Math.min(win.activeWindow, remainingOffset);
    const activeRouteInScene = Math.max(0, win.activeWindow - offsetInScene);
    const endSec = sceneStartCursor + win.duration;
    sceneEntries.push({
      startSec: sceneStartCursor,
      endSec,
      duration: win.duration,
      holdStart: win.holdStart,
      activeWindow: win.activeWindow,
      offsetInScene,
      activeRouteInScene,
      accumRouteClockSec,
    });
    sceneStartCursor = endSec;
    remainingOffset -= offsetInScene;
    accumRouteClockSec += activeRouteInScene;
  }

  const totalDistanceKm =
    built.segmentTimings.length > 0
      ? built.segmentTimings[built.segmentTimings.length - 1].endDistanceKm
      : 0;

  let legacyNetRouteTimeSec: number | null = null;
  let totalRouteDurationSec = built.totalRouteDurationSec;
  if (effectivePace === null) {
    const budget = computeLegacyRouteBudget(scenes, route.startOffsetSec ?? 0);
    if (budget.netRouteTimeSec > 0) {
      legacyNetRouteTimeSec = budget.netRouteTimeSec;
      totalRouteDurationSec = budget.netRouteTimeSec;
    }
  }

  return {
    ok: true,
    totalProjectDurationSec: built.totalProjectDurationSec,
    totalRouteDurationSec,
    totalDistanceKm,
    legacyNetRouteTimeSec,
    segmentTimings: built.segmentTimings,
    sceneEntries,
  };
}

export function lookupProjectTimelineState(
  precomputed: PrecomputedProjectTimeline,
  tGlobal: number
): ProjectTimelineState {
  if (!precomputed.ok || precomputed.sceneEntries.length === 0) {
    return {
      ok: false,
      reason: precomputed.reason,
      globalTimeSec: 0,
      totalProjectDurationSec: precomputed.totalProjectDurationSec,
      sceneIndex: 0,
      localTime: 0,
      localProgress: 0,
      phase: 'holdStart',
      routeClockSec: 0,
      totalRouteDurationSec: precomputed.totalRouteDurationSec,
      routeDistanceProgress: 0,
      activeSegmentIndex: -1,
    };
  }

  const { sceneEntries, segmentTimings, totalProjectDurationSec, totalRouteDurationSec } =
    precomputed;
  const clampedGlobalTime = Number.isNaN(tGlobal)
    ? 0
    : Math.min(totalProjectDurationSec, Math.max(0, tGlobal));

  // Binary search for active scene
  let lo = 0;
  let hi = sceneEntries.length - 1;
  let sceneIndex = hi;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const entry = sceneEntries[mid];
    const isLast = mid === sceneEntries.length - 1;
    if (clampedGlobalTime < entry.endSec || (isLast && clampedGlobalTime <= entry.endSec)) {
      sceneIndex = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const entry = sceneEntries[sceneIndex];
  const localTime = Math.min(
    entry.duration,
    Math.max(0, clampedGlobalTime - entry.startSec)
  );
  const localProgress =
    entry.duration > 0
      ? Math.min(1, Math.max(0, localTime / entry.duration))
      : 0;

  let phase: TimelinePhase;
  let routeClockSec: number;
  if (localTime < entry.holdStart) {
    phase = 'holdStart';
    routeClockSec = entry.accumRouteClockSec;
  } else if (localTime < entry.holdStart + entry.offsetInScene) {
    phase = 'startOffset';
    routeClockSec = entry.accumRouteClockSec;
  } else if (localTime < entry.holdStart + entry.activeWindow) {
    phase = 'routeActive';
    routeClockSec =
      entry.accumRouteClockSec + (localTime - entry.holdStart - entry.offsetInScene);
  } else {
    phase = 'holdEnd';
    routeClockSec = entry.accumRouteClockSec + entry.activeRouteInScene;
  }

  let routeDistanceProgress = 0;
  let activeSegmentIndex = -1;

  if (precomputed.legacyNetRouteTimeSec !== null) {
    routeDistanceProgress = Math.min(
      1,
      Math.max(0, routeClockSec / precomputed.legacyNetRouteTimeSec)
    );
  } else if (
    segmentTimings.length > 0 &&
    totalRouteDurationSec > 0 &&
    precomputed.totalDistanceKm > 0
  ) {
    const clampedRouteClock = Math.min(
      totalRouteDurationSec,
      Math.max(0, routeClockSec)
    );
    let sLo = 0;
    let sHi = segmentTimings.length - 1;
    activeSegmentIndex = sHi;
    while (sLo <= sHi) {
      const sMid = (sLo + sHi) >> 1;
      const seg = segmentTimings[sMid];
      const isLastSeg = sMid === segmentTimings.length - 1;
      if (
        clampedRouteClock < seg.endRouteClockSec ||
        (isLastSeg && clampedRouteClock <= seg.endRouteClockSec)
      ) {
        activeSegmentIndex = sMid;
        sHi = sMid - 1;
      } else {
        sLo = sMid + 1;
      }
    }
    const seg = segmentTimings[activeSegmentIndex];
    if (seg.durationSec > 0) {
      const segRatio = Math.min(
        1,
        Math.max(0, (clampedRouteClock - seg.startRouteClockSec) / seg.durationSec)
      );
      const distKm = seg.startDistanceKm + segRatio * seg.distanceKm;
      routeDistanceProgress = distKm / precomputed.totalDistanceKm;
    } else {
      routeDistanceProgress = seg.endDistanceProgress;
    }
  }

  return {
    ok: true,
    globalTimeSec: clampedGlobalTime,
    totalProjectDurationSec,
    sceneIndex,
    localTime,
    localProgress,
    phase,
    routeClockSec,
    totalRouteDurationSec,
    routeDistanceProgress,
    activeSegmentIndex,
  };
}

export interface PrecomputedQuickPreviewTiming {
  timings: SegmentTiming[];
  totalTimeSec: number;
}

export function precomputeQuickPreviewTiming(
  route?: CanonicalRoute,
  fps = 30
): PrecomputedQuickPreviewTiming | null {
  if (!route || !Array.isArray(route.segments) || route.segments.length === 0) {
    return null;
  }
  const pace =
    route.basePaceSecPerKm !== undefined &&
    Number.isFinite(route.basePaceSecPerKm) &&
    route.basePaceSecPerKm > 0
      ? route.basePaceSecPerKm
      : 1.0;
  const timings = computeSegmentTimings(route.segments, pace, fps, route.stops);
  if (timings.length === 0) {
    return null;
  }
  const totalTimeSec = timings[timings.length - 1].endRouteClockSec;
  if (!Number.isFinite(totalTimeSec) || totalTimeSec <= 0) {
    return null;
  }
  return { timings, totalTimeSec };
}

export function lookupQuickPreviewDistanceProgress(
  precomputed: PrecomputedQuickPreviewTiming | null,
  timeProgress: number
): number {
  const clamped = Number.isFinite(timeProgress)
    ? Math.max(0, Math.min(1, timeProgress))
    : 0;
  if (clamped <= 0) return 0;
  if (clamped >= 1) return 1;
  if (!precomputed) return clamped;

  const { timings, totalTimeSec } = precomputed;
  const targetClockSec = clamped * totalTimeSec;

  let lo = 0;
  let hi = timings.length - 1;
  let segIdx = hi;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = timings[mid];
    const isLast = mid === timings.length - 1;
    if (targetClockSec <= seg.endRouteClockSec || isLast) {
      segIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const seg = timings[segIdx];
  const localRatio =
    seg.durationSec > 0
      ? Math.max(
          0,
          Math.min(1, (targetClockSec - seg.startRouteClockSec) / seg.durationSec)
        )
      : 1;
  const distProg =
    seg.startDistanceProgress +
    localRatio * (seg.endDistanceProgress - seg.startDistanceProgress);
  return Math.max(0, Math.min(1, distProg));
}

/**
 * Maps Quick Route Preview normalized time progress [0, 1] to geographic
 * route-distance progress [0, 1] using computeSegmentTimings() so each
 * segment's speedMultiplier visibly affects Quick Preview movement speed
 * while preserving Quick Preview's hybrid total duration.
 */
export function resolveQuickPreviewDistanceProgress(
  timeProgress: number,
  route?: CanonicalRoute,
  fps = 30
): number {
  return lookupQuickPreviewDistanceProgress(
    precomputeQuickPreviewTiming(route, fps),
    timeProgress
  );
}

export const SPEED_MULTIPLIER_STEP = 0.25;

export function snapSpeedMultiplier(speed?: number): number {
  const clamped = clampSpeedMultiplier(speed);
  const stepped =
    Math.round(clamped / SPEED_MULTIPLIER_STEP) * SPEED_MULTIPLIER_STEP;
  return clampSpeedMultiplier(Number(stepped.toFixed(2)));
}

export type PreserveSegmentSettingsResult =
  | { ok: true; segments: RouteSegment[] }
  | { ok: false; reason: string };

/**
 * Preserves segment ID, transportType, routingProfile, and speedMultiplier for
 * matching (fromStopId, toStopId) pairs. Rejects duplicate or missing endpoint IDs
 * instead of silently falling back to array indices.
 */
export function preserveSegmentSettings(
  previousSegments: RouteSegment[],
  nextSegments: RouteSegment[]
): PreserveSegmentSettingsResult {
  const prevByPair = new Map<string, RouteSegment>();
  for (const seg of previousSegments) {
    if (!seg.fromStopId || !seg.toStopId) {
      return {
        ok: false,
        reason: 'Previous route contains a segment with missing stop IDs.',
      };
    }
    const key = `${seg.fromStopId}\0${seg.toStopId}`;
    if (prevByPair.has(key)) {
      return {
        ok: false,
        reason: `Ambiguous duplicate endpoint pair (${seg.fromStopId} -> ${seg.toStopId}) in previous segments.`,
      };
    }
    prevByPair.set(key, seg);
  }

  const seenNextPairs = new Set<string>();
  const resolved: RouteSegment[] = [];

  for (const seg of nextSegments) {
    if (!seg.fromStopId || !seg.toStopId) {
      return {
        ok: false,
        reason: 'Next route contains a segment with missing stop IDs.',
      };
    }
    const key = `${seg.fromStopId}\0${seg.toStopId}`;
    if (seenNextPairs.has(key)) {
      return {
        ok: false,
        reason: `Ambiguous duplicate endpoint pair (${seg.fromStopId} -> ${seg.toStopId}) in next segments.`,
      };
    }
    seenNextPairs.add(key);

    const prev = prevByPair.get(key);
    if (prev) {
      const transportType = prev.transportType || 'car';
      resolved.push({
        ...seg,
        id: prev.id,
        transportType,
        routingProfile:
          prev.routingProfile || getRoutingProfileForTransport(transportType),
        creationMode: seg.creationMode ?? prev.creationMode,
        shapingPoints:
          seg.shapingPoints && seg.shapingPoints.length > 0
            ? seg.shapingPoints
            : (prev.shapingPoints || []),
        speedMultiplier: clampSpeedMultiplier(prev.speedMultiplier),
        geometry: seg.geometry.length > 0 ? seg.geometry : prev.geometry,
      });
    } else {
      const transportType = seg.transportType || 'car';
      resolved.push({
        ...seg,
        transportType,
        routingProfile:
          seg.routingProfile || getRoutingProfileForTransport(transportType),
        speedMultiplier: clampSpeedMultiplier(seg.speedMultiplier),
      });
    }
  }

  return { ok: true, segments: resolved };
}

/**
 * Appends a new stop at the end of a canonical route while strictly preserving every
 * existing segment's routing mode (`creationMode`), `shapingPoints`, `transportType`,
 * `speedMultiplier`, endpoints, ordering, and `geometry`. Creates only the single new
 * trailing segment `(prevLastStop.id -> newStop.id)`.
 */
export function appendStopPreservingSegments(
  previousSegments: RouteSegment[],
  stops: RouteStop[],
  newStop: RouteStop
): { ok: true; stops: RouteStop[]; segments: RouteSegment[] } | { ok: false; reason: string } {
  const nextStops = [...stops, newStop];
  if (nextStops.length < 2) {
    return { ok: true, stops: nextStops, segments: [] };
  }

  const prevLastStop = stops[stops.length - 1];
  const newTrailingSegment: RouteSegment = {
    id: `seg-${Date.now()}-${nextStops.length - 2}`,
    fromStopId: prevLastStop.id,
    toStopId: newStop.id,
    transportType: 'car',
    routingProfile: 'driving',
    creationMode: 'auto',
    shapingPoints: [],
    use3dSymbol: true,
    status: 'stale',
    speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
    geometry: [],
  };

  // Preserve all existing segments verbatim via preserveSegmentSettings
  const skeletons: RouteSegment[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    skeletons.push({
      id: `seg-${Date.now()}-${i}`,
      fromStopId: stops[i].id,
      toStopId: stops[i + 1].id,
      transportType: 'car',
      routingProfile: 'driving',
      shapingPoints: [],
      use3dSymbol: true,
      status: 'stale',
      speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
      geometry: [],
    });
  }
  skeletons.push(newTrailingSegment);

  const preserved = preserveSegmentSettings(previousSegments, skeletons);
  if (!preserved.ok) {
    return { ok: false, reason: preserved.reason };
  }
  return { ok: true, stops: nextStops, segments: preserved.segments };
}

function hasValidStopCoords(stop: Pick<RouteStop, 'lng' | 'lat'> | undefined): boolean {
  return Boolean(
    stop &&
      Number.isFinite(stop.lng) &&
      Number.isFinite(stop.lat) &&
      (stop.lng !== 0 || stop.lat !== 0)
  );
}

/**
 * Splits a Free Hand segment's `shapingPoints` between `(fromStop -> splitStop)` and
 * `(splitStop -> toStop)` according to `splitStop`'s closest edge along the control chain
 * `[fromStop, ...shapingPoints, toStop]`, preserving every shaping dot's ID, coordinates,
 * and original order. When `splitStop` does not yet have valid coordinates, all shaping
 * points are retained on `before` so none are lost before the stop is placed.
 */
export function splitFreeHandShapingPoints(
  fromStop: Pick<RouteStop, 'lng' | 'lat'> | undefined,
  toStop: Pick<RouteStop, 'lng' | 'lat'> | undefined,
  splitStop: Pick<RouteStop, 'lng' | 'lat'> | undefined,
  shapingPoints: ShapingPoint[]
): { before: ShapingPoint[]; after: ShapingPoint[] } {
  const cloned = (shapingPoints || []).map((sp) => ({ ...sp }));
  if (cloned.length === 0) {
    return { before: [], after: [] };
  }
  if (!hasValidStopCoords(fromStop) || !hasValidStopCoords(toStop) || !hasValidStopCoords(splitStop)) {
    return { before: cloned, after: [] };
  }

  const chain: Array<{ lng: number; lat: number }> = [
    fromStop as { lng: number; lat: number },
    ...cloned,
    toStop as { lng: number; lat: number },
  ];
  const target = splitStop as { lng: number; lat: number };
  const cosLat = Math.cos((target.lat * Math.PI) / 180);

  let bestEdgeIdx = 0;
  let bestDistSq = Infinity;

  for (let i = 0; i < chain.length - 1; i++) {
    const a = chain[i];
    const b = chain[i + 1];
    const ax = a.lng * cosLat;
    const ay = a.lat;
    const bx = b.lng * cosLat;
    const by = b.lat;
    const px = target.lng * cosLat;
    const py = target.lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const distSq = (px - projX) ** 2 + (py - projY) ** 2;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestEdgeIdx = i;
    }
  }

  return {
    before: cloned.slice(0, bestEdgeIdx),
    after: cloned.slice(bestEdgeIdx),
  };
}

/**
 * Inserts a new stop immediately before the destination stop while preserving all existing
 * stop names/IDs and all unaffected segments verbatim. For the split trailing segment
 * `(prevPenultimate -> destination)`, its `creationMode` (`'free'` vs `'auto'`),
 * `transportType`, and (when `'free'`) `shapingPoints` are preserved across the split.
 */
export function insertStopBeforeDestinationPreservingSegments(
  previousSegments: RouteSegment[],
  stops: RouteStop[],
  newStop: RouteStop
): { ok: true; stops: RouteStop[]; segments: RouteSegment[] } | { ok: false; reason: string } {
  if (stops.length < 2) {
    return appendStopPreservingSegments(previousSegments, stops, newStop);
  }

  const insertIdx = stops.length - 1;
  const nextStops = [...stops.slice(0, insertIdx), newStop, stops[insertIdx]];
  const prevPenultimate = stops[insertIdx - 1];
  const destinationStop = stops[insertIdx];

  const splitSourceSeg = previousSegments.find(
    (s) => s.fromStopId === prevPenultimate.id && s.toStopId === destinationStop.id
  );
  const splitMode = splitSourceSeg?.creationMode === 'free' ? 'free' : 'auto';
  const splitTransport = splitSourceSeg?.transportType || 'car';
  const splitProfile =
    splitSourceSeg?.routingProfile || getRoutingProfileForTransport(splitTransport);
  const splitShaping =
    splitMode === 'free'
      ? splitFreeHandShapingPoints(
          prevPenultimate,
          destinationStop,
          newStop,
          splitSourceSeg?.shapingPoints || []
        )
      : { before: [], after: [] };

  const skeletons: RouteSegment[] = [];
  for (let i = 0; i < nextStops.length - 1; i++) {
    const fromStop = nextStops[i];
    const toStop = nextStops[i + 1];
    const isFirstHalf = fromStop.id === prevPenultimate.id && toStop.id === newStop.id;
    const isSecondHalf = fromStop.id === newStop.id && toStop.id === destinationStop.id;
    const isSplitHalf = isFirstHalf || isSecondHalf;

    skeletons.push({
      id: `seg-${Date.now()}-${i}`,
      fromStopId: fromStop.id,
      toStopId: toStop.id,
      transportType: isSplitHalf ? splitTransport : 'car',
      routingProfile: isSplitHalf ? splitProfile : 'driving',
      ...(isSplitHalf ? { creationMode: splitMode } : {}),
      shapingPoints: isFirstHalf
        ? splitShaping.before
        : isSecondHalf
          ? splitShaping.after
          : [],
      use3dSymbol: true,
      status: 'stale',
      speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
      geometry: [],
    });
  }

  const preserved = preserveSegmentSettings(previousSegments, skeletons);
  if (!preserved.ok) {
    return { ok: false, reason: preserved.reason };
  }
  return { ok: true, stops: nextStops, segments: preserved.segments };
}

/**
 * Removes an intermediate stop while preserving every unaffected segment verbatim
 * (`id`, `creationMode`, `shapingPoints`, `transportType`, `speedMultiplier`, `geometry`, `status`, etc.).
 * When removing `removedStopId` bridges `incomingSeg` (`A -> removedStopId`) and
 * `outgoingSeg` (`removedStopId -> B`) into a single new connection `A -> B`:
 * - The new connection is initialized with the incoming segment's routing mode
 *   (`incomingSeg.creationMode === 'free' ? 'free' : 'auto'`) and transportType.
 * - If the incoming segment is `'free'`, all of its existing `shapingPoints` are preserved
 *   in their original order and coordinates (without copying `outgoingSeg` shaping points).
 * - If the incoming segment is `'auto'`, `shapingPoints` is `[]`.
 * - `geometry` starts as `[]` so only the affected connection is recalculated.
 */
export function removeStopPreservingSegments(
  previousSegments: RouteSegment[],
  stops: RouteStop[],
  removedStopId: string
):
  | {
      ok: true;
      stops: RouteStop[];
      segments: RouteSegment[];
      joinedPair: { fromStopId: string; toStopId: string };
    }
  | { ok: false; reason: string } {
  const removedIdx = stops.findIndex((s) => s.id === removedStopId);
  if (removedIdx <= 0 || removedIdx >= stops.length - 1 || stops.length <= 2) {
    return { ok: false, reason: 'Cannot remove start or destination stop.' };
  }

  const prevStop = stops[removedIdx - 1];
  const removedStop = stops[removedIdx];
  const nextStop = stops[removedIdx + 1];
  const nextStops = stops.filter((s) => s.id !== removedStopId);

  const incomingSeg = previousSegments.find(
    (s) => s.fromStopId === prevStop.id && s.toStopId === removedStop.id
  );

  const joinedMode: 'auto' | 'free' = incomingSeg?.creationMode === 'free' ? 'free' : 'auto';
  const joinedTransport = incomingSeg?.transportType || 'car';
  const joinedProfile =
    incomingSeg?.routingProfile || getRoutingProfileForTransport(joinedTransport);
  const joinedSpeedMultiplier = clampSpeedMultiplier(incomingSeg?.speedMultiplier);
  const joinedShapingPoints =
    joinedMode === 'free'
      ? (incomingSeg?.shapingPoints || []).map((sp) => ({ ...sp }))
      : [];

  const skeletons: RouteSegment[] = [];
  for (let i = 0; i < nextStops.length - 1; i++) {
    const fromStop = nextStops[i];
    const toStop = nextStops[i + 1];
    const isJoined = fromStop.id === prevStop.id && toStop.id === nextStop.id;
    skeletons.push({
      id: `seg-${Date.now()}-${i}`,
      fromStopId: fromStop.id,
      toStopId: toStop.id,
      transportType: isJoined ? joinedTransport : 'car',
      routingProfile: isJoined ? joinedProfile : 'driving',
      ...(isJoined ? { creationMode: joinedMode } : {}),
      shapingPoints: isJoined ? joinedShapingPoints : [],
      use3dSymbol: true,
      status: 'stale',
      speedMultiplier: isJoined ? joinedSpeedMultiplier : DEFAULT_SPEED_MULTIPLIER,
      geometry: [],
    });
  }

  const preserved = preserveSegmentSettings(previousSegments, skeletons);
  if (!preserved.ok) {
    return { ok: false, reason: preserved.reason };
  }

  const prevByPair = new Map<string, RouteSegment>();
  for (const seg of previousSegments) {
    prevByPair.set(`${seg.fromStopId}\0${seg.toStopId}`, seg);
  }
  const finalSegments = preserved.segments.map((seg) => {
    const isJoined = seg.fromStopId === prevStop.id && seg.toStopId === nextStop.id;
    if (isJoined) return seg;
    return prevByPair.get(`${seg.fromStopId}\0${seg.toStopId}`) || seg;
  });

  return {
    ok: true,
    stops: nextStops,
    segments: finalSegments,
    joinedPair: { fromStopId: prevStop.id, toStopId: nextStop.id },
  };
}

/**
 * Updates transportType and routingProfile on the single segment matching
 * (fromStopId, toStopId), preserving segment ID and speedMultiplier.
 * Rejects missing or duplicate endpoint pairs without falling back to index 0.
 */
export function updateSegmentTransportByEndpointPair(
  segments: RouteSegment[],
  fromStopId: string,
  toStopId: string,
  transportType: CanonicalTransportType
): PreserveSegmentSettingsResult {
  if (!fromStopId || !toStopId) {
    return {
      ok: false,
      reason: 'Segment endpoint IDs are required to update transport.',
    };
  }

  const matchingIndices: number[] = [];
  for (let i = 0; i < segments.length; i++) {
    if (
      segments[i].fromStopId === fromStopId &&
      segments[i].toStopId === toStopId
    ) {
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length === 0) {
    return {
      ok: false,
      reason: `Segment (${fromStopId} -> ${toStopId}) was not found.`,
    };
  }
  if (matchingIndices.length > 1) {
    return {
      ok: false,
      reason: `Ambiguous duplicate endpoint pair (${fromStopId} -> ${toStopId}).`,
    };
  }

  const targetIdx = matchingIndices[0];
  const routingProfile = getRoutingProfileForTransport(transportType);

  return {
    ok: true,
    segments: segments.map((seg, idx) =>
      idx === targetIdx
        ? {
            ...seg,
            transportType,
            routingProfile,
            status: 'stale',
            speedMultiplier: clampSpeedMultiplier(seg.speedMultiplier),
          }
        : seg
    ),
  };
}

/**
 * Updates creationMode ('auto' | 'free') on the single segment matching
 * (fromStopId, toStopId), preserving transportType, routingProfile, shapingPoints,
 * segment ID, and speedMultiplier.
 */
export function updateSegmentCreationModeByEndpointPair(
  segments: RouteSegment[],
  fromStopId: string,
  toStopId: string,
  creationMode: 'auto' | 'free'
): PreserveSegmentSettingsResult {
  if (!fromStopId || !toStopId) {
    return {
      ok: false,
      reason: 'Segment endpoint IDs are required to update creation mode.',
    };
  }

  const matchingIndices: number[] = [];
  for (let i = 0; i < segments.length; i++) {
    if (
      segments[i].fromStopId === fromStopId &&
      segments[i].toStopId === toStopId
    ) {
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length === 0) {
    return {
      ok: false,
      reason: `Segment (${fromStopId} -> ${toStopId}) was not found.`,
    };
  }
  if (matchingIndices.length > 1) {
    return {
      ok: false,
      reason: `Ambiguous duplicate endpoint pair (${fromStopId} -> ${toStopId}).`,
    };
  }

  const targetIdx = matchingIndices[0];
  return {
    ok: true,
    segments: segments.map((seg, idx) =>
      idx === targetIdx
        ? {
            ...seg,
            creationMode,
            status: 'stale',
            speedMultiplier: clampSpeedMultiplier(seg.speedMultiplier),
          }
        : seg
    ),
  };
}

function hasValidSegmentGeometry(route?: CanonicalRoute): boolean {
  if (!route || !Array.isArray(route.segments) || route.segments.length === 0) {
    return false;
  }
  return route.segments.every(
    (seg) => Array.isArray(seg.geometry) && seg.geometry.length >= 2
  );
}

const MAX_RECONSTRUCT_STOP_SNAP_KM = 5.0;
const AMBIGUOUS_RECONSTRUCT_SEPARATION_KM = 1.0;

function hasMatchingStopSegmentChain(route?: CanonicalRoute): boolean {
  if (
    !route ||
    !Array.isArray(route.stops) ||
    !Array.isArray(route.segments) ||
    route.stops.length < 2 ||
    route.segments.length !== route.stops.length - 1
  ) {
    return false;
  }
  for (let i = 0; i < route.segments.length; i++) {
    const seg = route.segments[i];
    if (
      seg.fromStopId !== route.stops[i].id ||
      seg.toStopId !== route.stops[i + 1].id
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Safely reconstructs per-segment geometry in-memory from route.calculatedGeometry
 * when saved stops and segments form a matching contiguous chain and every stop
 * maps unambiguously and monotonically onto calculatedGeometry.
 * Returns null if correspondence, ordering, continuity, or uniqueness cannot be validated.
 */
export function reconstructRouteSegmentGeometries(
  route?: CanonicalRoute
): CanonicalRoute | null {
  if (!route || !hasMatchingStopSegmentChain(route)) {
    return null;
  }
  const geom = route.calculatedGeometry;
  const stops = route.stops;
  if (!Array.isArray(geom) || geom.length < stops.length || geom.length < 2) {
    return null;
  }
  for (const pt of geom) {
    if (!Number.isFinite(pt.lng) || !Number.isFinite(pt.lat)) {
      return null;
    }
  }
  for (const stop of stops) {
    if (!Number.isFinite(stop.lng) || !Number.isFinite(stop.lat)) {
      return null;
    }
  }

  // Validate start and end stop correspondence with geometry endpoints
  if (
    haversineDistanceKm(stops[0], geom[0]) > MAX_RECONSTRUCT_STOP_SNAP_KM ||
    haversineDistanceKm(stops[stops.length - 1], geom[geom.length - 1]) >
      MAX_RECONSTRUCT_STOP_SNAP_KM
  ) {
    return null;
  }

  // Precompute cumulative distance along calculatedGeometry for ambiguity checks
  const cumDistKm = new Array<number>(geom.length).fill(0);
  for (let j = 1; j < geom.length; j++) {
    cumDistKm[j] = cumDistKm[j - 1] + haversineDistanceKm(geom[j - 1], geom[j]);
  }

  const stopIndices = new Array<number>(stops.length);
  stopIndices[0] = 0;
  stopIndices[stops.length - 1] = geom.length - 1;

  for (let k = 1; k < stops.length - 1; k++) {
    const minIdx = stopIndices[k - 1] + 1;
    const maxIdx = geom.length - 1 - (stops.length - 1 - k);
    if (minIdx > maxIdx) {
      return null;
    }

    let bestIdx = -1;
    let bestDistKm = Infinity;
    const dists: number[] = new Array<number>(maxIdx - minIdx + 1);
    for (let j = minIdx; j <= maxIdx; j++) {
      const d = haversineDistanceKm(stops[k], geom[j]);
      dists[j - minIdx] = d;
      if (d < bestDistKm) {
        bestDistKm = d;
        bestIdx = j;
      }
    }

    if (bestIdx < 0 || bestDistKm > MAX_RECONSTRUCT_STOP_SNAP_KM) {
      return null;
    }

    // Reject ambiguous matches (e.g. loop/revisited corridor where another distant
    // point along the route is also comparably close to the same stop)
    const comparableThresholdKm = Math.max(bestDistKm * 1.5, bestDistKm + 0.2);
    for (let j = minIdx; j <= maxIdx; j++) {
      const d = dists[j - minIdx];
      if (
        d <= MAX_RECONSTRUCT_STOP_SNAP_KM &&
        d <= comparableThresholdKm &&
        Math.abs(cumDistKm[j] - cumDistKm[bestIdx]) >
          AMBIGUOUS_RECONSTRUCT_SEPARATION_KM
      ) {
        return null;
      }
    }

    stopIndices[k] = bestIdx;
  }

  const reconstructedSegments: RouteSegment[] = route.segments.map((seg, i) => {
    const slice = geom.slice(stopIndices[i], stopIndices[i + 1] + 1);
    return {
      ...seg,
      geometry: slice,
    };
  });

  // Verify segment length and continuity invariants
  for (let i = 0; i < reconstructedSegments.length; i++) {
    const segGeom = reconstructedSegments[i].geometry;
    if (!Array.isArray(segGeom) || segGeom.length < 2) {
      return null;
    }
    if (i > 0) {
      const prevEnd = reconstructedSegments[i - 1].geometry[
        reconstructedSegments[i - 1].geometry.length - 1
      ];
      const currStart = segGeom[0];
      if (prevEnd.lng !== currStart.lng || prevEnd.lat !== currStart.lat) {
        return null;
      }
    }
  }

  return {
    ...route,
    segments: reconstructedSegments,
  };
}

/**
 * Resolves a safe in-memory lastCalculatedRoute reference when loading or
 * restoring a project from storage.
 * - For 'calculated' routes: uses existing segment geometry or safely reconstructs it.
 * - For 'stale' routes: reconstructs/validates geometry only when stops & endpoint
 *   pairs match AND saved segment multipliers still match saved scene durations
 *   (never treating mutated stale multipliers as the previous calculated baseline).
 */
export function resolveInitialLastCalculatedRoute(
  route: CanonicalRoute | undefined,
  scenes: Scene[],
  fps = 30
): CanonicalRoute | null {
  if (
    !route ||
    !Array.isArray(route.calculatedGeometry) ||
    route.calculatedGeometry.length < 2 ||
    !Array.isArray(route.segments) ||
    route.segments.length === 0
  ) {
    return null;
  }

  if (route.status === 'calculated') {
    if (hasValidSegmentGeometry(route)) {
      return route;
    }
    return reconstructRouteSegmentGeometries(route);
  }

  if (route.status === 'stale') {
    if (!hasMatchingStopSegmentChain(route)) {
      return null;
    }
    const candidate = hasValidSegmentGeometry(route)
      ? route
      : reconstructRouteSegmentGeometries(route);
    if (!candidate) {
      return null;
    }

    const pace =
      candidate.basePaceSecPerKm !== undefined &&
      Number.isFinite(candidate.basePaceSecPerKm) &&
      candidate.basePaceSecPerKm > 0
        ? candidate.basePaceSecPerKm
        : null;
    if (pace === null) {
      return null;
    }

    const timings = computeSegmentTimings(
      candidate.segments,
      pace,
      fps,
      candidate.stops
    );
    const routeTotal =
      timings.length > 0 ? timings[timings.length - 1].endRouteClockSec : 0;
    const partitions = partitionScenesOnRouteClock(
      scenes,
      candidate.startOffsetSec ?? 0
    );
    const sumSceneRouteActive = partitions.reduce(
      (sum, p) => sum + p.routeActive,
      0
    );

    // Only accept as previous calculated baseline if saved multipliers & geometry
    // match the saved scene durations (i.e. multipliers were not mutated while stale).
    if (Math.abs(routeTotal - sumSceneRouteActive) > 1e-6) {
      return null;
    }

    return {
      ...candidate,
      status: 'calculated',
    };
  }

  return null;
}

/**
 * Selects the authoritative previous calculated route for timing comparison.
 * When Stop topology edits replaced currentRoute.segments with empty skeletons,
 * falls back to lastCalculatedRoute if it holds valid calculated segment geometry.
 */
export function resolvePreviousCalculatedRoute(
  currentRoute?: CanonicalRoute,
  lastCalculatedRoute?: CanonicalRoute
): CanonicalRoute | undefined {
  if (
    currentRoute &&
    currentRoute.status === 'calculated' &&
    Array.isArray(currentRoute.calculatedGeometry) &&
    currentRoute.calculatedGeometry.length >= 2 &&
    hasValidSegmentGeometry(currentRoute)
  ) {
    return currentRoute;
  }
  if (
    lastCalculatedRoute &&
    Array.isArray(lastCalculatedRoute.calculatedGeometry) &&
    lastCalculatedRoute.calculatedGeometry.length >= 2 &&
    hasValidSegmentGeometry(lastCalculatedRoute)
  ) {
    return lastCalculatedRoute;
  }
  return currentRoute;
}

export type SceneTimelineValidationResult =
  | { ok: true; netRouteMovementTimeSec: number }
  | { ok: false; reason: string };

/**
 * Validates that project.scenes and startOffsetSec establish an unambiguous,
 * finite, positive net route-movement budget. Zero-duration scenes are allowed
 * when aggregate netRouteMovementTimeSec > 0.
 */
export function validateInitialSceneTimeline(
  scenes: Scene[],
  startOffsetSec = 0
): SceneTimelineValidationResult {
  if (!Array.isArray(scenes) || scenes.length === 0) {
    return { ok: false, reason: 'Project must contain at least one scene.' };
  }

  if (!Number.isFinite(startOffsetSec) || startOffsetSec < 0) {
    return {
      ok: false,
      reason: 'Route start offset must be a finite non-negative number.',
    };
  }

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    if (!Number.isFinite(scene.duration) || scene.duration < 0) {
      return {
        ok: false,
        reason: `Scene ${i + 1} has an invalid duration (${String(scene.duration)}).`,
      };
    }
    if (
      scene.holdStartSec !== undefined &&
      (!Number.isFinite(scene.holdStartSec) || scene.holdStartSec < 0)
    ) {
      return {
        ok: false,
        reason: `Scene ${i + 1} has an invalid start hold.`,
      };
    }
    if (
      scene.holdEndSec !== undefined &&
      (!Number.isFinite(scene.holdEndSec) || scene.holdEndSec < 0)
    ) {
      return {
        ok: false,
        reason: `Scene ${i + 1} has an invalid end hold.`,
      };
    }
    const holdSum = (scene.holdStartSec ?? 0) + (scene.holdEndSec ?? 0);
    if (holdSum > scene.duration + 1e-9) {
      return {
        ok: false,
        reason: `Scene ${i + 1} holds (${holdSum.toFixed(2)}s) exceed scene duration (${scene.duration.toFixed(2)}s).`,
      };
    }
  }

  const budget = computeLegacyRouteBudget(scenes, startOffsetSec);
  if (!Number.isFinite(budget.netRouteTimeSec) || budget.netRouteTimeSec <= 0) {
    return {
      ok: false,
      reason:
        'Available route movement time is zero or negative after subtracting holds and start offset.',
    };
  }

  return { ok: true, netRouteMovementTimeSec: budget.netRouteTimeSec };
}

export type AtomicTimingUpdateResult =
  | { ok: true; route: CanonicalRoute; scenes: Scene[] }
  | { ok: false; reason: string };

function applySceneDurations(scenes: Scene[], sceneDurations: number[]): Scene[] {
  return scenes.map((scene, idx) => ({
    ...scene,
    duration: sceneDurations[idx] ?? scene.duration,
  }));
}

/**
 * Orchestrates Stage 2 route calculation timing atomically:
 * - First-time calculation: validates scene timeline, initializes basePaceSecPerKm
 *   from netRouteMovementTimeSec / totalRouteLengthKm, preserves 1.00x scene
 *   durations, or allocates preconfigured non-default speeds via computeTargetedSceneDurations.
 * - Existing-route recalculation: preserves basePaceSecPerKm and allocates
 *   geometry-change deltas via computeTargetedSceneDurations.
 */
export function applyCalculatedRouteTiming(params: {
  prevRoute?: CanonicalRoute;
  lastCalculatedRoute?: CanonicalRoute;
  nextRoute: CanonicalRoute;
  scenes: Scene[];
  fps?: number;
}): AtomicTimingUpdateResult {
  const { nextRoute, scenes } = params;
  const prevRoute = resolvePreviousCalculatedRoute(
    params.prevRoute,
    params.lastCalculatedRoute
  );
  const fps = params.fps ?? 30;

  if (!Number.isFinite(fps) || fps <= 0) {
    return { ok: false, reason: 'Project FPS must be finite and positive.' };
  }

  const existingPace =
    prevRoute?.basePaceSecPerKm !== undefined &&
    Number.isFinite(prevRoute.basePaceSecPerKm) &&
    prevRoute.basePaceSecPerKm > 0
      ? prevRoute.basePaceSecPerKm
      : null;

  const hasPrevCalculatedGeometry =
    Array.isArray(prevRoute?.calculatedGeometry) &&
    prevRoute.calculatedGeometry.length >= 2;

  // Never use stale geometry for targeted timing calculations.
  // If prevRoute is calculated and lacks per-segment geometry, attempt validated
  // in-memory reconstruction; if unavailable or ambiguous, fall back to fresh
  // timing initialization against nextRoute.
  let usablePrevRoute: CanonicalRoute | null = null;
  if (
    existingPace !== null &&
    hasPrevCalculatedGeometry &&
    prevRoute &&
    prevRoute.status === 'calculated'
  ) {
    if (hasValidSegmentGeometry(prevRoute)) {
      usablePrevRoute = prevRoute;
    } else {
      usablePrevRoute = reconstructRouteSegmentGeometries(prevRoute);
    }
  }

  if (usablePrevRoute && existingPace !== null) {
    const adj = computeTargetedSceneDurations(
      scenes,
      usablePrevRoute.segments,
      nextRoute.segments,
      {
        basePaceSecPerKm: existingPace,
        startOffsetSec: nextRoute.startOffsetSec,
        fps,
        stops: nextRoute.stops,
      }
    );
    if (!adj.ok) {
      return {
        ok: false,
        reason:
          adj.reason ||
          'Route recalculation could not satisfy the scene timing contract.',
      };
    }
    return {
      ok: true,
      route: {
        ...nextRoute,
        basePaceSecPerKm: existingPace,
      },
      scenes: applySceneDurations(scenes, adj.sceneDurations),
    };
  }

  const timelineCheck = validateInitialSceneTimeline(
    scenes,
    nextRoute.startOffsetSec ?? 0
  );
  if (!timelineCheck.ok) {
    return timelineCheck;
  }

  const segmentDistancesKm = nextRoute.segments.map((seg) =>
    getSegmentDistanceKm(seg, nextRoute.stops)
  );
  const sumSegmentDistanceKm = segmentDistancesKm.reduce((acc, d) => acc + d, 0);
  const totalRouteLengthKm =
    sumSegmentDistanceKm > 0
      ? sumSegmentDistanceKm
      : (nextRoute.stats?.distanceKm ?? 0);
  if (!Number.isFinite(totalRouteLengthKm) || totalRouteLengthKm <= 0) {
    return {
      ok: false,
      reason: 'Calculated route distance must be finite and positive to initialize timing.',
    };
  }

  // When falling back because previous calculated segment geometry was unavailable
  // (or prevRoute was stale), initialize fresh basePaceSecPerKm against nextRoute.
  const canReuseExistingPace =
    existingPace !== null && !hasPrevCalculatedGeometry && !prevRoute;
  const basePaceSecPerKm = canReuseExistingPace
    ? existingPace
    : timelineCheck.netRouteMovementTimeSec / totalRouteLengthKm;

  if (!Number.isFinite(basePaceSecPerKm) || basePaceSecPerKm <= 0) {
    return {
      ok: false,
      reason: 'Could not derive a valid positive base pace from route distance and timeline.',
    };
  }

  const baselineSegments: RouteSegment[] = nextRoute.segments.map((seg) => ({
    ...seg,
    speedMultiplier: DEFAULT_SPEED_MULTIPLIER,
  }));

  const baselineTimings = computeSegmentTimings(
    baselineSegments,
    basePaceSecPerKm,
    fps,
    nextRoute.stops
  );

  if (baselineTimings.length !== nextRoute.segments.length) {
    return {
      ok: false,
      reason: 'Calculated segments could not all be timed against the current timeline.',
    };
  }

  const baselineTotalSec =
    baselineTimings.length > 0
      ? baselineTimings[baselineTimings.length - 1].endRouteClockSec
      : 0;

  if (
    Math.abs(baselineTotalSec - timelineCheck.netRouteMovementTimeSec) > 1e-6
  ) {
    return {
      ok: false,
      reason:
        'Route segments violate minimum frame duration (1/fps) or distance constraints for the current timeline budget.',
    };
  }

  const hasNonDefaultSpeed = nextRoute.segments.some(
    (seg) => Math.abs(clampSpeedMultiplier(seg.speedMultiplier) - 1.0) > 1e-9
  );

  if (!hasNonDefaultSpeed) {
    return {
      ok: true,
      route: {
        ...nextRoute,
        basePaceSecPerKm,
      },
      scenes,
    };
  }

  const adj = computeTargetedSceneDurations(
    scenes,
    baselineSegments,
    nextRoute.segments,
    {
      basePaceSecPerKm,
      startOffsetSec: nextRoute.startOffsetSec,
      fps,
      stops: nextRoute.stops,
    }
  );

  if (!adj.ok) {
    return {
      ok: false,
      reason:
        adj.reason ||
        'Preconfigured segment speeds could not be allocated to the current scenes.',
    };
  }

  return {
    ok: true,
    route: {
      ...nextRoute,
      basePaceSecPerKm,
    },
    scenes: applySceneDurations(scenes, adj.sceneDurations),
  };
}

/**
 * Applies a segment speedMultiplier update atomically:
 * - Uncalculated routes store speedMultiplier without requiring basePaceSecPerKm.
 * - Calculated routes resolve basePaceSecPerKm (if missing, via resolveEffectiveBasePaceSecPerKm)
 *   and allocate timing deltas via computeTargetedSceneDurations.
 */
export function applySegmentSpeedUpdate(params: {
  route: CanonicalRoute;
  scenes: Scene[];
  fromStopId: string;
  toStopId: string;
  speedMultiplier: number;
  fps?: number;
}): AtomicTimingUpdateResult {
  const { route, scenes, fromStopId, toStopId, speedMultiplier } = params;
  const fps = params.fps ?? 30;

  if (!fromStopId || !toStopId) {
    return { ok: false, reason: 'Segment endpoint IDs are required.' };
  }

  const matchingIndices: number[] = [];
  for (let i = 0; i < route.segments.length; i++) {
    const seg = route.segments[i];
    if (seg.fromStopId === fromStopId && seg.toStopId === toStopId) {
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length === 0) {
    return {
      ok: false,
      reason: `Segment (${fromStopId} -> ${toStopId}) was not found.`,
    };
  }
  if (matchingIndices.length > 1) {
    return {
      ok: false,
      reason: `Ambiguous duplicate endpoint pair (${fromStopId} -> ${toStopId}).`,
    };
  }

  const targetIdx = matchingIndices[0];
  const nextSpeed = snapSpeedMultiplier(speedMultiplier);
  const nextSegments = route.segments.map((seg, idx) =>
    idx === targetIdx ? { ...seg, speedMultiplier: nextSpeed } : seg
  );

  const isCalculated =
    route.status === 'calculated' &&
    Array.isArray(route.calculatedGeometry) &&
    route.calculatedGeometry.length >= 2;

  if (!isCalculated) {
    return {
      ok: true,
      route: {
        ...route,
        segments: nextSegments,
      },
      scenes,
    };
  }

  const hasValidSegGeom = hasValidSegmentGeometry(route);
  const workingRoute = hasValidSegGeom
    ? route
    : reconstructRouteSegmentGeometries(route);

  if (!workingRoute) {
    // Segment geometry is missing and could not be reliably reconstructed from
    // calculatedGeometry. Attempt targeted timing only if existing distanceMeters
    // or stop fallback still satisfies the scene contract; otherwise preserve the
    // multiplier and mark the route stale for explicit recalculation.
    const fallbackPace = resolveEffectiveBasePaceSecPerKm(route, scenes, fps);
    if (
      fallbackPace !== null &&
      Number.isFinite(fallbackPace) &&
      fallbackPace > 0
    ) {
      const fallbackAdj = computeTargetedSceneDurations(
        scenes,
        route.segments,
        nextSegments,
        {
          basePaceSecPerKm: fallbackPace,
          startOffsetSec: route.startOffsetSec,
          fps,
          stops: route.stops,
        }
      );
      if (fallbackAdj.ok) {
        return {
          ok: true,
          route: {
            ...route,
            basePaceSecPerKm: fallbackPace,
            segments: nextSegments,
          },
          scenes: applySceneDurations(scenes, fallbackAdj.sceneDurations),
        };
      }
    }
    return {
      ok: true,
      route: {
        ...route,
        status: 'stale',
        segments: nextSegments,
      },
      scenes,
    };
  }

  const workingNextSegments = hasValidSegGeom
    ? nextSegments
    : workingRoute.segments.map((seg, idx) =>
        idx === targetIdx ? { ...seg, speedMultiplier: nextSpeed } : seg
      );

  const effectivePace = resolveEffectiveBasePaceSecPerKm(
    workingRoute,
    scenes,
    fps
  );
  if (
    effectivePace === null ||
    !Number.isFinite(effectivePace) ||
    effectivePace <= 0
  ) {
    return {
      ok: false,
      reason:
        'Cannot adjust segment speed: unable to derive a valid route pace from current scene durations and holds.',
    };
  }

  const adj = computeTargetedSceneDurations(
    scenes,
    workingRoute.segments,
    workingNextSegments,
    {
      basePaceSecPerKm: effectivePace,
      startOffsetSec: workingRoute.startOffsetSec,
      fps,
      stops: workingRoute.stops,
    }
  );

  if (!adj.ok) {
    return {
      ok: false,
      reason:
        adj.reason ||
        'Cannot apply segment speed: scene timing allocation failed.',
    };
  }

  return {
    ok: true,
    route: {
      ...workingRoute,
      basePaceSecPerKm: effectivePace,
      segments: workingNextSegments,
    },
    scenes: applySceneDurations(scenes, adj.sceneDurations),
  };
}

export interface RebaseSceneDurationResult {
  ok: boolean;
  reason?: string;
  scenes?: Scene[];
  route?: CanonicalRoute;
  lastCalculatedRoute?: CanonicalRoute;
}

export function resolveProjectFps(fps?: number): number {
  return typeof fps === 'number' && Number.isFinite(fps) && fps > 0 ? fps : 30;
}

/**
 * Rebases canonical route basePaceSecPerKm (and any pending lastCalculatedRoute)
 * against an updated scene timeline (e.g., after adding, deleting, or resizing scenes),
 * preserving all segment transportType, speedMultiplier, holds, and startOffsetSec values.
 */
export function rebaseRouteTimingForScenes(params: {
  route?: CanonicalRoute;
  lastCalculatedRoute?: CanonicalRoute;
  scenes: Scene[];
  fps?: number;
}): RebaseSceneDurationResult {
  const { route, lastCalculatedRoute, scenes } = params;
  const fps = resolveProjectFps(params.fps);

  if (!Array.isArray(scenes) || scenes.length === 0) {
    return {
      ok: false,
      reason: 'Project must contain at least one scene.',
    };
  }

  for (const scene of scenes) {
    if (!Number.isFinite(scene.duration) || scene.duration < 0) {
      return {
        ok: false,
        reason: 'Scene duration must be a valid non-negative number.',
      };
    }
  }

  if (!route) {
    return {
      ok: true,
      scenes,
      lastCalculatedRoute,
    };
  }

  const isRouteCalculated =
    route.status === 'calculated' &&
    Array.isArray(route.calculatedGeometry) &&
    route.calculatedGeometry.length >= 2;

  const isLastCalculated = Boolean(
    lastCalculatedRoute &&
      lastCalculatedRoute.status === 'calculated' &&
      Array.isArray(lastCalculatedRoute.calculatedGeometry) &&
      lastCalculatedRoute.calculatedGeometry.length >= 2
  );

  if (!isRouteCalculated && !isLastCalculated) {
    return {
      ok: true,
      scenes,
      route,
      lastCalculatedRoute,
    };
  }

  let nextRoute = route;
  if (isRouteCalculated) {
    const rebasedPace = resolveEffectiveBasePaceSecPerKm(
      { ...route, basePaceSecPerKm: undefined },
      scenes,
      fps
    );
    if (
      rebasedPace === null ||
      !Number.isFinite(rebasedPace) ||
      rebasedPace <= 0
    ) {
      return {
        ok: false,
        reason:
          'Cannot update timeline: the resulting scene durations cannot accommodate holds, start offset, and minimum segment frame durations.',
      };
    }
    nextRoute = {
      ...route,
      basePaceSecPerKm: rebasedPace,
    };
  }

  let nextLastCalculated = lastCalculatedRoute;
  if (isLastCalculated && lastCalculatedRoute) {
    const rebasedLastPace = resolveEffectiveBasePaceSecPerKm(
      { ...lastCalculatedRoute, basePaceSecPerKm: undefined },
      scenes,
      fps
    );
    if (
      rebasedLastPace === null ||
      !Number.isFinite(rebasedLastPace) ||
      rebasedLastPace <= 0
    ) {
      return {
        ok: false,
        reason:
          'Cannot update timeline: the resulting scene durations cannot accommodate holds, start offset, and minimum segment frame durations.',
      };
    }
    nextLastCalculated = {
      ...lastCalculatedRoute,
      basePaceSecPerKm: rebasedLastPace,
    };
  }

  return {
    ok: true,
    scenes,
    route: nextRoute,
    lastCalculatedRoute: nextLastCalculated,
  };
}

/**
 * Rebases canonical route basePaceSecPerKm (and any pending lastCalculatedRoute)
 * when a scene's duration is explicitly changed by the user, preserving all
 * segment transportType, speedMultiplier, holds, and startOffsetSec values.
 */
export function rebaseRouteTimingForSceneDuration(params: {
  route?: CanonicalRoute;
  lastCalculatedRoute?: CanonicalRoute;
  scenes: Scene[];
  targetSceneIndex: number;
  newDuration: number;
  fps?: number;
}): RebaseSceneDurationResult {
  const {
    route,
    lastCalculatedRoute,
    scenes,
    targetSceneIndex,
    newDuration,
  } = params;

  if (!Number.isFinite(newDuration) || newDuration < 0) {
    return {
      ok: false,
      reason: 'Scene duration must be a valid non-negative number.',
    };
  }

  if (
    !Array.isArray(scenes) ||
    targetSceneIndex < 0 ||
    targetSceneIndex >= scenes.length
  ) {
    return {
      ok: false,
      reason: 'Target scene index is out of range.',
    };
  }

  const updatedScenes = scenes.map((s, idx) =>
    idx === targetSceneIndex ? { ...s, duration: newDuration } : s
  );

  return rebaseRouteTimingForScenes({
    route,
    lastCalculatedRoute,
    scenes: updatedScenes,
    fps: params.fps,
  });
}

/**
 * Computes initial timing for a newly imported route geometry (GPX/KML/KMZ/IGC),
 * discarding any incompatible basePaceSecPerKm from the previous route.
 */
export function applyImportedRouteTiming(params: {
  prevRoute?: CanonicalRoute;
  nextRoute: CanonicalRoute;
  scenes: Scene[];
  fps?: number;
}): AtomicTimingUpdateResult {
  const { prevRoute, nextRoute, scenes } = params;
  const fps = resolveProjectFps(params.fps);

  if (
    !Array.isArray(nextRoute.calculatedGeometry) ||
    nextRoute.calculatedGeometry.length < 2
  ) {
    return {
      ok: false,
      reason: 'Imported track must contain at least 2 valid route points.',
    };
  }

  return applyCalculatedRouteTiming({
    prevRoute: prevRoute
      ? {
          ...prevRoute,
          status: 'idle',
          basePaceSecPerKm: undefined,
          calculatedGeometry: [],
        }
      : undefined,
    nextRoute: {
      ...nextRoute,
      basePaceSecPerKm: undefined,
    },
    scenes,
    fps,
  });
}

/**
 * Applies total-duration route timing when a route is calculated or recalculated:
 * - Preserves current scene durations (e.g., Short 20s, Normal 40s, Long 60s, Custom)
 *   and holds/startOffsetSec.
 * - Distributes net route movement time across segments proportionally to segment
 *   distance (and any preserved legacy segment speedMultiplier ratios) by resolving
 *   basePaceSecPerKm against the current scene timeline.
 */
export function applyTotalDurationCalculatedRouteTiming(params: {
  nextRoute: CanonicalRoute;
  scenes: Scene[];
  fps?: number;
}): AtomicTimingUpdateResult {
  const { nextRoute, scenes } = params;
  const fps = params.fps ?? 30;

  if (!Number.isFinite(fps) || fps <= 0) {
    return { ok: false, reason: 'Project FPS must be finite and positive.' };
  }

  const timelineCheck = validateInitialSceneTimeline(
    scenes,
    nextRoute.startOffsetSec ?? 0
  );
  if (!timelineCheck.ok) {
    return timelineCheck;
  }

  if (!Array.isArray(nextRoute.segments) || nextRoute.segments.length === 0) {
    return {
      ok: false,
      reason: 'Calculated route must contain at least one segment.',
    };
  }

  const segmentDistancesKm = nextRoute.segments.map((seg) =>
    getSegmentDistanceKm(seg, nextRoute.stops)
  );
  const sumSegmentDistanceKm = segmentDistancesKm.reduce((acc, d) => acc + d, 0);
  if (
    !Number.isFinite(sumSegmentDistanceKm) ||
    sumSegmentDistanceKm <= 0 ||
    segmentDistancesKm.some((d) => !Number.isFinite(d) || d <= 0)
  ) {
    return {
      ok: false,
      reason:
        'Calculated route distance must be finite and positive to initialize timing.',
    };
  }

  const rebasedPace = resolveEffectiveBasePaceSecPerKm(
    {
      ...nextRoute,
      basePaceSecPerKm: undefined,
    },
    scenes,
    fps
  );

  if (
    rebasedPace === null ||
    !Number.isFinite(rebasedPace) ||
    rebasedPace <= 0
  ) {
    return {
      ok: false,
      reason:
        'Route segments violate minimum frame duration (1/fps) or distance constraints for the current timeline budget.',
    };
  }

  return {
    ok: true,
    route: {
      ...nextRoute,
      basePaceSecPerKm: rebasedPace,
    },
    scenes,
  };
}

/**
 * Formats a numeric duration in seconds for UI display without altering
 * the underlying floating-point duration stored in project state.
 */
export function formatDurationDisplay(durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    return '0';
  }
  const rounded = Number(durationSec.toFixed(1));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
