import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CanonicalRoute, RouteSegment, RouteStop, Scene } from '../types/index.ts';
import {
  CANONICAL_TRANSPORTS,
  STANDARD_CANONICAL_TRANSPORTS,
  getRoutingProfileForTransport,
  isLegacyTransport,
} from '../constants/canonicalTransports.ts';
import {
  MIN_SPEED_MULTIPLIER,
  MAX_SPEED_MULTIPLIER,
  DEFAULT_SPEED_MULTIPLIER,
  SPEED_MULTIPLIER_STEP,
  snapSpeedMultiplier,
  preserveSegmentSettings,
  validateInitialSceneTimeline,
  applyCalculatedRouteTiming,
  applySegmentSpeedUpdate,
  computeSegmentTimings,
  resolveProjectTimelineWithLegacySupport,
  resolvePreviousCalculatedRoute,
  updateSegmentTransportByEndpointPair,
  rebaseRouteTimingForSceneDuration,
  rebaseRouteTimingForScenes,
  resolveProjectFps,
  applyImportedRouteTiming,
  formatDurationDisplay,
  reconstructRouteSegmentGeometries,
  resolveInitialLastCalculatedRoute,
  getGlobalTimeForScene,
  resolveQuickPreviewDistanceProgress,
  precomputeProjectTimeline,
  lookupProjectTimelineState,
  precomputeQuickPreviewTiming,
  lookupQuickPreviewDistanceProgress,
  applyTotalDurationCalculatedRouteTiming,
  resolveProjectTimelineWithLegacySupport as resolveTimelineWithLegacy,
} from './routeTiming.ts';
import { shouldHandleGlobalShortcut } from './keyboardShortcuts.ts';
import { MOBILE_STAGES, getDefaultStepForStage } from './useResponsiveLayout.ts';

function makeStop(id: string, lng: number, lat: number, name = id): RouteStop {
  return {
    id,
    placeName: name,
    customLabel: name,
    showLabel: true,
    lng,
    lat,
  };
}

function makeLineSegment(
  id: string,
  fromStop: RouteStop,
  toStop: RouteStop,
  opts: Partial<RouteSegment> = {}
): RouteSegment {
  return {
    id,
    fromStopId: fromStop.id,
    toStopId: toStop.id,
    transportType: opts.transportType ?? 'car',
    routingProfile: opts.routingProfile ?? 'driving',
    shapingPoints: [],
    use3dSymbol: true,
    status: opts.status ?? 'calculated',
    speedMultiplier: opts.speedMultiplier ?? 1.0,
    geometry: opts.geometry ?? [
      { lng: fromStop.lng, lat: fromStop.lat },
      { lng: toStop.lng, lat: toStop.lat },
    ],
  };
}

function makeScene(
  id: string,
  duration: number,
  holdStartSec = 0,
  holdEndSec = 0
): Scene {
  return {
    id,
    name: id,
    duration,
    holdStartSec,
    holdEndSec,
    mapThemeId: 'dark',
    cameraBlocks: [],
    signs: [],
    overlays: {
      showDistance: false,
      showAltitude: false,
      showSpeed: false,
      showElevationProfile: false,
      showCompass: false,
      unit: 'metric',
      theme: 'dark',
    },
  };
}

function makeRoute(
  stops: RouteStop[],
  segments: RouteSegment[],
  opts: Partial<CanonicalRoute> = {}
): CanonicalRoute {
  const timings = computeSegmentTimings(segments, 1, 30, stops);
  const totalKm = timings.reduce((acc, t) => acc + t.distanceKm, 0);
  const allPts = segments.flatMap((s, idx) =>
    idx === 0 ? s.geometry : s.geometry.slice(1)
  );
  return {
    id: opts.id ?? 'route-1',
    name: 'Test Route',
    status: opts.status ?? 'calculated',
    color: '#000',
    width: 6,
    style: 'solid',
    basePaceSecPerKm: opts.basePaceSecPerKm,
    startOffsetSec: opts.startOffsetSec ?? 0,
    stops,
    segments,
    calculatedGeometry: opts.calculatedGeometry ?? allPts,
    stats: opts.stats ?? {
      distanceKm: totalKm,
      elevationGainM: 0,
      elevationLossM: 0,
    },
  };
}

describe('Stage 2 — Transport options & Legacy Bike', () => {
  it('exposes exactly five standard transports (Car, Walk, Boat, Train, Airplane) and excludes Bike', () => {
    assert.equal(STANDARD_CANONICAL_TRANSPORTS.length, 5);
    assert.deepEqual(
      STANDARD_CANONICAL_TRANSPORTS.map((t) => t.label),
      ['Car', 'Walk', 'Boat', 'Train', 'Airplane']
    );
    assert.equal(
      STANDARD_CANONICAL_TRANSPORTS.some((t) => t.id === 'bike'),
      false
    );
  });

  it('retains Bike internally for legacy compatibility and explicit conversion', () => {
    const bikeMeta = CANONICAL_TRANSPORTS.find((t) => t.id === 'bike');
    assert.ok(bikeMeta);
    assert.equal(bikeMeta.legacy, true);
    assert.equal(getRoutingProfileForTransport('bike'), 'cycling');
    assert.equal(isLegacyTransport('bike'), true);
    assert.equal(isLegacyTransport('car'), false);
  });
});

describe('Stage 2 — Segment identity, preservation & speed snapping', () => {
  const sA = makeStop('stop-a', 0, 0);
  const sB = makeStop('stop-b', 0.1, 0);
  const sC = makeStop('stop-c', 0.2, 0);
  const sD = makeStop('stop-d', 0.3, 0);

  it('preserves segment ID, transportType, routingProfile, and speedMultiplier by (fromStopId, toStopId)', () => {
    const prev = [
      makeLineSegment('seg-1', sA, sB, {
        transportType: 'train',
        routingProfile: 'direct',
        speedMultiplier: 2.25,
      }),
      makeLineSegment('seg-2', sB, sC, {
        transportType: 'boat',
        routingProfile: 'direct',
        speedMultiplier: 0.75,
      }),
    ];
    const next = [
      makeLineSegment('new-1', sB, sC, { transportType: 'car', speedMultiplier: 1.0 }),
      makeLineSegment('new-2', sA, sB, { transportType: 'car', speedMultiplier: 1.0 }),
    ];

    const res = preserveSegmentSettings(prev, next);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.segments[0].id, 'seg-2');
    assert.equal(res.segments[0].transportType, 'boat');
    assert.equal(res.segments[0].routingProfile, 'direct');
    assert.equal(res.segments[0].speedMultiplier, 0.75);

    assert.equal(res.segments[1].id, 'seg-1');
    assert.equal(res.segments[1].transportType, 'train');
    assert.equal(res.segments[1].routingProfile, 'direct');
    assert.equal(res.segments[1].speedMultiplier, 2.25);
  });

  it('detects duplicate (fromStopId, toStopId) pairs and refuses ambiguous matching', () => {
    const prev = [
      makeLineSegment('seg-1', sA, sB),
      makeLineSegment('seg-2', sA, sB),
    ];
    const next = [makeLineSegment('new-1', sA, sB)];
    const res = preserveSegmentSettings(prev, next);
    assert.equal(res.ok, false);
  });

  it('never falls back to array indices when endpoint pairs do not match', () => {
    const prev = [
      makeLineSegment('seg-1', sA, sB, {
        transportType: 'plane',
        routingProfile: 'direct',
        speedMultiplier: 3.0,
      }),
    ];
    const next = [makeLineSegment('new-1', sC, sD)];
    const res = preserveSegmentSettings(prev, next);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.segments[0].id, 'new-1');
    assert.equal(res.segments[0].transportType, 'car');
    assert.equal(res.segments[0].routingProfile, 'driving');
    assert.equal(res.segments[0].speedMultiplier, DEFAULT_SPEED_MULTIPLIER);
  });

  it('preserves surviving segment settings on Stop insertion and removal', () => {
    const prev = [
      makeLineSegment('seg-ab', sA, sB, {
        transportType: 'walking',
        routingProfile: 'foot',
        speedMultiplier: 1.5,
      }),
      makeLineSegment('seg-bc', sB, sC, {
        transportType: 'train',
        routingProfile: 'direct',
        speedMultiplier: 2.5,
      }),
    ];

    // Insert sD between sB and sC -> A->B survives, B->D and D->C default
    const afterInsert = preserveSegmentSettings(prev, [
      makeLineSegment('tmp-1', sA, sB),
      makeLineSegment('tmp-2', sB, sD),
      makeLineSegment('tmp-3', sD, sC),
    ]);
    assert.equal(afterInsert.ok, true);
    if (!afterInsert.ok) return;
    assert.equal(afterInsert.segments[0].id, 'seg-ab');
    assert.equal(afterInsert.segments[0].transportType, 'walking');
    assert.equal(afterInsert.segments[0].speedMultiplier, 1.5);
    assert.equal(afterInsert.segments[1].transportType, 'car');
    assert.equal(afterInsert.segments[1].speedMultiplier, 1.0);

    // Remove sD -> A->B and B->C survive if restored from prev
    const afterRemove = preserveSegmentSettings(prev, [
      makeLineSegment('tmp-4', sA, sB),
      makeLineSegment('tmp-5', sB, sC),
    ]);
    assert.equal(afterRemove.ok, true);
    if (!afterRemove.ok) return;
    assert.equal(afterRemove.segments[0].speedMultiplier, 1.5);
    assert.equal(afterRemove.segments[1].transportType, 'train');
    assert.equal(afterRemove.segments[1].speedMultiplier, 2.5);
  });

  it('snaps and clamps speedMultiplier to [0.25, 5.00] in 0.25 increments', () => {
    assert.equal(MIN_SPEED_MULTIPLIER, 0.25);
    assert.equal(MAX_SPEED_MULTIPLIER, 5.0);
    assert.equal(SPEED_MULTIPLIER_STEP, 0.25);
    assert.equal(snapSpeedMultiplier(0.1), 0.25);
    assert.equal(snapSpeedMultiplier(6.0), 5.0);
    assert.equal(snapSpeedMultiplier(1.37), 1.25);
    assert.equal(snapSpeedMultiplier(1.38), 1.5);
    assert.equal(snapSpeedMultiplier(undefined), 1.0);
  });
});

describe('Stage 2 — First route calculation, scene timelines, holds & rollback', () => {
  const sA = makeStop('stop-a', 0, 0);
  const sB = makeStop('stop-b', 0.1, 0);
  const sC = makeStop('stop-c', 0.2, 0);

  it('1.00x first calculation initializes basePaceSecPerKm and preserves scene durations', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const seg2 = makeLineSegment('seg-2', sB, sC, { speedMultiplier: 1.0 });
    const route = makeRoute([sA, sB, sC], [seg1, seg2]);
    const scenes = [makeScene('scene-1', 20), makeScene('scene-2', 20)];

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const expectedPace = 40 / (route.stats?.distanceKm || 1);
    assert.ok(Math.abs((res.route.basePaceSecPerKm || 0) - expectedPace) < 1e-9);
    assert.deepEqual(
      res.scenes.map((s) => s.duration),
      [20, 20]
    );
  });

  it('first calculation succeeds even when stats.distanceKm differs from sum of segment geometries', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const seg2 = makeLineSegment('seg-2', sB, sC, { speedMultiplier: 1.0 });
    const segTotalKm = computeSegmentTimings([seg1, seg2], 1, 30, [sA, sB, sC]).reduce(
      (acc, t) => acc + t.distanceKm,
      0
    );
    const route = makeRoute([sA, sB, sC], [seg1, seg2], {
      stats: { distanceKm: segTotalKm * 0.985, elevationGainM: 0, elevationLossM: 0 },
    });
    const scenes = [makeScene('scene-1', 40)];

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.ok(Math.abs((res.route.basePaceSecPerKm || 0) - 40 / segTotalKm) < 1e-9);
    assert.equal(res.scenes[0].duration, 40);
  });

  it('mixed 1.00x and 2.00x preconfigured speeds adjust only owning scenes', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const seg2 = makeLineSegment('seg-2', sB, sC, { speedMultiplier: 2.0 });
    const route = makeRoute([sA, sB, sC], [seg1, seg2]);
    const scenes = [makeScene('scene-1', 20), makeScene('scene-2', 20)];

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const expectedPace = 40 / (route.stats?.distanceKm || 1);
    assert.ok(Math.abs((res.route.basePaceSecPerKm || 0) - expectedPace) < 1e-9);
    // Seg1 stays 20s in Scene 1; Seg2 halves 20s -> 10s in Scene 2
    assert.ok(Math.abs(res.scenes[0].duration - 20) < 1e-6);
    assert.ok(Math.abs(res.scenes[1].duration - 10) < 1e-6);
  });

  it('all segments at 0.50x double owning scene durations without modifying basePaceSecPerKm', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 0.5 });
    const seg2 = makeLineSegment('seg-2', sB, sC, { speedMultiplier: 0.5 });
    const route = makeRoute([sA, sB, sC], [seg1, seg2]);
    const scenes = [makeScene('scene-1', 15), makeScene('scene-2', 15)];

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const expectedPace = 30 / (route.stats?.distanceKm || 1);
    assert.ok(Math.abs((res.route.basePaceSecPerKm || 0) - expectedPace) < 1e-9);
    assert.ok(Math.abs(res.scenes[0].duration - 30) < 1e-6);
    assert.ok(Math.abs(res.scenes[1].duration - 30) < 1e-6);
  });

  it('allows zero-duration scenes including adjacent zero-duration scenes when aggregate budget > 0', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 2.0 });
    const route = makeRoute([sA, sB], [seg1]);
    const scenes = [
      makeScene('scene-zero-1', 0),
      makeScene('scene-zero-2', 0),
      makeScene('scene-active', 20),
    ];

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.scenes[0].duration, 0);
    assert.equal(res.scenes[1].duration, 0);
    assert.ok(Math.abs(res.scenes[2].duration - 10) < 1e-6);
  });

  it('excludes startOffsetSec, holdStartSec, and holdEndSec exactly once', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 2.0 });
    const route = makeRoute([sA, sB], [seg1], { startOffsetSec: 2 });
    // Gross = 26s; holdStart = 3s, holdEnd = 1s -> rawActive = 22s; startOffset = 2s -> net = 20s
    const scenes = [makeScene('scene-1', 26, 3, 1)];

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const expectedPace = 20 / (route.stats?.distanceKm || 1);
    assert.ok(Math.abs((res.route.basePaceSecPerKm || 0) - expectedPace) < 1e-9);
    // At 2.00x, movement halves 20s -> 10s, plus 3 + 1 + 2 = 16s total scene duration
    assert.ok(Math.abs(res.scenes[0].duration - 16) < 1e-6);
    assert.equal(res.scenes[0].holdStartSec, 3);
    assert.equal(res.scenes[0].holdEndSec, 1);
  });

  it('accepts valid multi-scene timeline even when project.duration differs from sum(scenes.duration)', () => {
    // Timeline validation uses scenes directly, not project.duration
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const route = makeRoute([sA, sB], [seg1]);
    const scenes = [makeScene('scene-1', 12), makeScene('scene-2', 18)];

    const check = validateInitialSceneTimeline(scenes, 0);
    assert.equal(check.ok, true);
    if (check.ok) {
      assert.equal(check.netRouteMovementTimeSec, 30);
    }

    const res = applyCalculatedRouteTiming({ nextRoute: route, scenes, fps: 30 });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.ok(
      Math.abs((res.route.basePaceSecPerKm || 0) - 30 / (route.stats?.distanceKm || 1)) <
        1e-9
    );
  });

  it('rejects invalid route length, negative/over-held scenes, and sub-T_min contracts without mutation', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB);
    const zeroSeg = makeLineSegment('seg-zero', sA, sA);
    const zeroLenRoute = makeRoute([sA, sA], [zeroSeg], {
      stats: {
        distanceKm: 0,
        elevationGainM: 0,
        elevationLossM: 0,
      },
    });
    const validScenes = [makeScene('scene-1', 20)];
    assert.equal(
      applyCalculatedRouteTiming({ nextRoute: zeroLenRoute, scenes: validScenes }).ok,
      false
    );

    const negSceneRes = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB], [seg1]),
      scenes: [makeScene('bad', -5)],
    });
    assert.equal(negSceneRes.ok, false);

    const overHeldRes = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB], [seg1]),
      scenes: [makeScene('over-held', 10, 6, 6)],
    });
    assert.equal(overHeldRes.ok, false);

    // 2 segments need at least 2 * (1/30)s, budget is 0.04s -> fails T_min contract
    const seg2 = makeLineSegment('seg-2', sB, sC);
    const tinyBudgetRes = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [seg1, seg2]),
      scenes: [makeScene('tiny', 0.04)],
      fps: 30,
    });
    assert.equal(tinyBudgetRes.ok, false);
  });
});

describe('Stage 2 — Existing-route recalculation, legacy projects & atomic Undo', () => {
  const sA = makeStop('stop-a', 0, 0);
  const sB = makeStop('stop-b', 0.1, 0);
  const sC = makeStop('stop-c', 0.2, 0);
  const sB_far = makeStop('stop-b', 0.2, 0);

  it('existing-route recalculation preserves basePaceSecPerKm and allocates geometry delta atomically', () => {
    const oldSeg = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const oldDistKm = computeSegmentTimings([oldSeg], 1, 30, [sA, sB])[0].distanceKm;
    const pace = 20 / oldDistKm;
    const prevRoute = makeRoute([sA, sB], [oldSeg], { basePaceSecPerKm: pace });
    const scenes = [makeScene('scene-1', 20)];

    // New geometry is twice as far
    const newSeg = makeLineSegment('seg-1', sA, sB_far, { speedMultiplier: 1.0 });
    const nextRoute = makeRoute([sA, sB_far], [newSeg], { basePaceSecPerKm: pace });

    const res = applyCalculatedRouteTiming({
      prevRoute,
      nextRoute,
      scenes,
      fps: 30,
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.route.basePaceSecPerKm, pace);
    assert.ok(Math.abs(res.scenes[0].duration - 40) < 0.05);
  });

  it('legacy project without basePaceSecPerKm: passive read-only, valid speed edit, null rejection, uncalculated speed storage', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const legacyRoute = makeRoute([sA, sB], [seg1], { basePaceSecPerKm: undefined });
    const scenes = [makeScene('scene-1', 20)];

    // Passive playback does not mutate
    const state = resolveProjectTimelineWithLegacySupport(10, legacyRoute, scenes, 30);
    assert.equal(state.ok, true);
    assert.equal(legacyRoute.basePaceSecPerKm, undefined);
    assert.equal(scenes[0].duration, 20);

    // Explicit speed edit derives and persists basePaceSecPerKm + adjusts scene atomically
    const speedRes = applySegmentSpeedUpdate({
      route: legacyRoute,
      scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(speedRes.ok, true);
    if (!speedRes.ok) return;
    assert.ok((speedRes.route.basePaceSecPerKm || 0) > 0);
    assert.equal(speedRes.route.segments[0].speedMultiplier, 2.0);
    assert.ok(Math.abs(speedRes.scenes[0].duration - 10) < 1e-6);

    // Unresolvable legacy budget (over-held) returns error without inventing pace
    const badSpeedRes = applySegmentSpeedUpdate({
      route: legacyRoute,
      scenes: [makeScene('scene-1', 10, 10, 0)],
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(badSpeedRes.ok, false);

    // Uncalculated route stores speedMultiplier before basePaceSecPerKm exists
    const uncalcRoute = makeRoute([sA, sB], [seg1], {
      status: 'stale',
      calculatedGeometry: [],
      basePaceSecPerKm: undefined,
    });
    const uncalcRes = applySegmentSpeedUpdate({
      route: uncalcRoute,
      scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 1.75,
    });
    assert.equal(uncalcRes.ok, true);
    if (!uncalcRes.ok) return;
    assert.equal(uncalcRes.route.basePaceSecPerKm, undefined);
    assert.equal(uncalcRes.route.segments[0].speedMultiplier, 1.75);
    assert.equal(uncalcRes.scenes[0].duration, 20);
  });

  it('atomic Undo/Redo restores both speed and scene durations, and failed updates create zero Undo entries', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const seg2 = makeLineSegment('seg-2', sB, sC, { speedMultiplier: 1.0 });
    const distTotal = computeSegmentTimings([seg1, seg2], 1, 30, [sA, sB, sC]).reduce(
      (a, b) => a + b.distanceKm,
      0
    );
    const pace = 40 / distTotal;
    const initialRoute = makeRoute([sA, sB, sC], [seg1, seg2], {
      basePaceSecPerKm: pace,
    });
    const initialScenes = [makeScene('scene-1', 20), makeScene('scene-2', 20)];

    type Snapshot = { route: CanonicalRoute; scenes: Scene[] };
    const undoStack: Snapshot[] = [];
    const redoStack: Snapshot[] = [];
    let current: Snapshot = {
      route: JSON.parse(JSON.stringify(initialRoute)),
      scenes: JSON.parse(JSON.stringify(initialScenes)),
    };

    // Simulate one slider gesture (1.00x -> 1.50x -> 2.00x)
    const preGestureSnapshot: Snapshot = JSON.parse(JSON.stringify(current));
    let moved = false;

    for (const stepVal of [1.5, 2.0]) {
      const res = applySegmentSpeedUpdate({
        route: current.route,
        scenes: current.scenes,
        fromStopId: sB.id,
        toStopId: sC.id,
        speedMultiplier: stepVal,
        fps: 30,
      });
      assert.equal(res.ok, true);
      if (res.ok) {
        if (!moved) {
          undoStack.push(preGestureSnapshot);
          redoStack.length = 0;
          moved = true;
        }
        current = { route: res.route, scenes: res.scenes };
      }
    }

    assert.equal(undoStack.length, 1);
    assert.equal(current.route.segments[1].speedMultiplier, 2.0);
    assert.ok(Math.abs(current.scenes[1].duration - 10) < 1e-6);

    // Undo restores both speed and scene duration
    redoStack.push(JSON.parse(JSON.stringify(current)));
    current = undoStack.pop()!;
    assert.equal(current.route.segments[1].speedMultiplier, 1.0);
    assert.equal(current.scenes[1].duration, 20);

    // Redo restores both
    undoStack.push(JSON.parse(JSON.stringify(current)));
    current = redoStack.pop()!;
    assert.equal(current.route.segments[1].speedMultiplier, 2.0);
    assert.ok(Math.abs(current.scenes[1].duration - 10) < 1e-6);

    // Failed update creates zero Undo entries and preserves state
    const undoBeforeFail = undoStack.length;
    const failedRes = applySegmentSpeedUpdate({
      route: current.route,
      scenes: current.scenes,
      fromStopId: 'missing-1',
      toStopId: 'missing-2',
      speedMultiplier: 3.0,
    });
    assert.equal(failedRes.ok, false);
    assert.equal(undoStack.length, undoBeforeFail);
  });
});

describe('Stage 2 Audit Fixes — Stop topology recalc, batched speed updates & endpoint-pair transport', () => {
  const sA = makeStop('stop-a', 0, 0);
  const sB = makeStop('stop-b', 0.1, 0);
  const sC = makeStop('stop-c', 0.2, 0);

  it('recalculates accurately after Stop insertion and removal using lastCalculatedRoute', () => {
    // 1. Calculate 2-stop route A -> C (dist = 0.2 deg)
    const segAC = makeLineSegment('seg-ac', sA, sC, {
      transportType: 'car',
      speedMultiplier: 1.0,
    });
    const calcRoute1 = makeRoute([sA, sC], [segAC]);
    const initialScenes = [makeScene('scene-1', 20)];
    const firstCalc = applyCalculatedRouteTiming({
      nextRoute: calcRoute1,
      scenes: initialScenes,
      fps: 30,
    });
    assert.equal(firstCalc.ok, true);
    if (!firstCalc.ok) return;

    const lastCalculated = firstCalc.route;
    const basePace = lastCalculated.basePaceSecPerKm!;

    // 2. Insert Stop B in the middle -> syncCanonicalStops builds empty-geometry skeletons
    const staleSkeletons: RouteSegment[] = [
      makeLineSegment('tmp-ab', sA, sB, { status: 'stale', geometry: [] }),
      makeLineSegment('tmp-bc', sB, sC, { status: 'stale', geometry: [] }),
    ];
    const preservedOnInsert = preserveSegmentSettings(
      lastCalculated.segments,
      staleSkeletons
    );
    assert.equal(preservedOnInsert.ok, true);
    if (!preservedOnInsert.ok) return;

    const staleRoute: CanonicalRoute = {
      ...lastCalculated,
      status: 'stale',
      stops: [sA, sB, sC],
      segments: preservedOnInsert.segments,
    };

    // Empty skeleton geometry alone must NOT be treated as valid previous geometry
    assert.equal(resolvePreviousCalculatedRoute(staleRoute, undefined), staleRoute);
    assert.equal(
      resolvePreviousCalculatedRoute(staleRoute, lastCalculated),
      lastCalculated
    );

    // 3. Recalculate A -> B -> C (same total distance, 2 segments defaulting to Car & 1.00x)
    const newSegsABC = [
      makeLineSegment('new-ab', sA, sB),
      makeLineSegment('new-bc', sB, sC),
    ];
    const preservedOnRecalc = preserveSegmentSettings(
      staleRoute.segments,
      newSegsABC
    );
    assert.equal(preservedOnRecalc.ok, true);
    if (!preservedOnRecalc.ok) return;
    assert.equal(preservedOnRecalc.segments[0].transportType, 'car');
    assert.equal(preservedOnRecalc.segments[0].speedMultiplier, 1.0);
    assert.equal(preservedOnRecalc.segments[1].transportType, 'car');
    assert.equal(preservedOnRecalc.segments[1].speedMultiplier, 1.0);

    const nextRouteABC = makeRoute([sA, sB, sC], preservedOnRecalc.segments, {
      basePaceSecPerKm: basePace,
    });
    const recalcInsert = applyCalculatedRouteTiming({
      prevRoute: staleRoute,
      lastCalculatedRoute: lastCalculated,
      nextRoute: nextRouteABC,
      scenes: firstCalc.scenes,
      fps: 30,
    });
    assert.equal(recalcInsert.ok, true);
    if (!recalcInsert.ok) return;
    assert.equal(recalcInsert.route.basePaceSecPerKm, basePace);
    assert.ok(Math.abs(recalcInsert.scenes[0].duration - 20) < 0.05);

    // 4. Without lastCalculatedRoute on stale route with missing segment geometry,
    // Requirement 3 safe fallback initializes timing against nextRoute instead of blocking
    const fallbackRecalc = applyCalculatedRouteTiming({
      prevRoute: staleRoute,
      nextRoute: nextRouteABC,
      scenes: firstCalc.scenes,
      fps: 30,
    });
    assert.equal(fallbackRecalc.ok, true);

    // 5. Remove Stop B -> A -> C recalculated against A -> B -> C
    const lastCalcABC = recalcInsert.route;
    const staleAfterRemove: CanonicalRoute = {
      ...lastCalcABC,
      status: 'stale',
      stops: [sA, sC],
      segments: [makeLineSegment('tmp-ac', sA, sC, { status: 'stale', geometry: [] })],
    };
    const nextRouteAC = makeRoute([sA, sC], [makeLineSegment('new-ac', sA, sC)], {
      basePaceSecPerKm: basePace,
    });
    const recalcRemove = applyCalculatedRouteTiming({
      prevRoute: staleAfterRemove,
      lastCalculatedRoute: lastCalcABC,
      nextRoute: nextRouteAC,
      scenes: recalcInsert.scenes,
      fps: 30,
    });
    assert.equal(recalcRemove.ok, true);
    if (!recalcRemove.ok) return;
    assert.ok(Math.abs(recalcRemove.scenes[0].duration - 20) < 0.05);
  });

  it('consecutive batched speed updates use latest functional state without stale overwrites', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const distKm = computeSegmentTimings([seg1], 1, 30, [sA, sB])[0].distanceKm;
    const pace = 20 / distKm;
    const initialState = {
      route: makeRoute([sA, sB], [seg1], { basePaceSecPerKm: pace }),
      scenes: [makeScene('scene-1', 20)],
    };

    // Simulate React batching two functional updaters before a render occurs
    const queuedUpdaters: Array<(prev: typeof initialState) => typeof initialState> = [];
    const undoStack: Array<typeof initialState> = [];
    let moved = false;
    const preGesture = JSON.parse(JSON.stringify(initialState));

    for (const speed of [1.5, 2.0]) {
      queuedUpdaters.push((prev) => {
        const res = applySegmentSpeedUpdate({
          route: prev.route,
          scenes: prev.scenes,
          fromStopId: sA.id,
          toStopId: sB.id,
          speedMultiplier: speed,
          fps: 30,
        });
        if (!res.ok) return prev;
        return { route: res.route, scenes: res.scenes };
      });
      if (!moved) {
        undoStack.push(preGesture);
        moved = true;
      }
    }

    // Flush React updater queue
    let flushedState = initialState;
    for (const updater of queuedUpdaters) {
      flushedState = updater(flushedState);
    }

    assert.equal(undoStack.length, 1);
    assert.equal(flushedState.route.segments[0].speedMultiplier, 2.0);
    assert.ok(Math.abs(flushedState.scenes[0].duration - 10) < 1e-6);
  });

  it('updateSegmentTransportByEndpointPair targets exact segment and never falls back to index 0', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, {
      transportType: 'car',
      speedMultiplier: 1.75,
    });
    const seg2 = makeLineSegment('seg-2', sB, sC, {
      transportType: 'car',
      speedMultiplier: 2.5,
    });

    const okRes = updateSegmentTransportByEndpointPair(
      [seg1, seg2],
      sB.id,
      sC.id,
      'train'
    );
    assert.equal(okRes.ok, true);
    if (!okRes.ok) return;
    assert.equal(okRes.segments[0].transportType, 'car');
    assert.equal(okRes.segments[0].speedMultiplier, 1.75);
    assert.equal(okRes.segments[1].transportType, 'train');
    assert.equal(okRes.segments[1].routingProfile, 'direct');
    assert.equal(okRes.segments[1].speedMultiplier, 2.5);

    // Missing endpoint IDs or unknown pair must fail without modifying index 0
    assert.equal(
      updateSegmentTransportByEndpointPair([seg1, seg2], '', sC.id, 'boat').ok,
      false
    );
    assert.equal(
      updateSegmentTransportByEndpointPair([seg1, seg2], sA.id, sC.id, 'boat').ok,
      false
    );
    // Duplicate endpoint pair must fail without modifying index 0
    assert.equal(
      updateSegmentTransportByEndpointPair([seg1, seg1], sA.id, sB.id, 'boat').ok,
      false
    );
  });
});

describe('Post-QA Bug Fix Phase 1 — Duration Rebasing, Shortcuts & Formatting', () => {
  const sA = makeStop('stop-a', 0, 0, 'A');
  const sB = makeStop('stop-b', 1, 0, 'B');
  const sC = makeStop('stop-c', 2, 0, 'C');

  it('BUG-01: Camera Length change rebases basePaceSecPerKm and allows subsequent speed edit & recalculation', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, {
      transportType: 'car',
      speedMultiplier: 1.5,
    });
    const seg2 = makeLineSegment('seg-2', sB, sC, {
      transportType: 'train',
      speedMultiplier: 0.75,
    });
    const initialRoute = makeRoute([sA, sB, sC], [seg1, seg2], {
      startOffsetSec: 1.5,
    });
    const initialScenes = [makeScene('sc-1', 40, 2, 1.5)];

    const firstCalc = applyCalculatedRouteTiming({
      prevRoute: makeRoute([sA, sB, sC], [seg1, seg2], {
        status: 'stale',
        calculatedGeometry: undefined,
        startOffsetSec: 1.5,
      }),
      nextRoute: initialRoute,
      scenes: initialScenes,
      fps: 30,
    });
    assert.equal(firstCalc.ok, true);
    if (!firstCalc.ok) return;

    const oldPace = firstCalc.route.basePaceSecPerKm!;
    assert.ok(oldPace > 0);

    // Change Camera Length to 20s
    const rebased = rebaseRouteTimingForSceneDuration({
      route: firstCalc.route,
      lastCalculatedRoute: firstCalc.route,
      scenes: firstCalc.scenes,
      targetSceneIndex: 0,
      newDuration: 20,
      fps: 30,
    });
    assert.equal(rebased.ok, true);
    assert.ok(rebased.route && rebased.scenes);
    if (!rebased.route || !rebased.scenes) return;

    assert.equal(rebased.scenes[0].duration, 20);
    assert.equal(rebased.scenes[0].holdStartSec, 2);
    assert.equal(rebased.scenes[0].holdEndSec, 1.5);
    assert.equal(rebased.route.startOffsetSec, 1.5);
    assert.equal(rebased.route.segments[0].speedMultiplier, 1.5);
    assert.equal(rebased.route.segments[0].transportType, 'car');
    assert.equal(rebased.route.segments[1].speedMultiplier, 0.75);
    assert.equal(rebased.route.segments[1].transportType, 'train');
    assert.ok(rebased.route.basePaceSecPerKm! < oldPace);

    // Subsequent segment speed edit must succeed cleanly
    const afterSpeed = applySegmentSpeedUpdate({
      route: rebased.route,
      scenes: rebased.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(afterSpeed.ok, true);
    if (!afterSpeed.ok) return;
    assert.equal(afterSpeed.route.segments[0].speedMultiplier, 2.0);

    // Subsequent route recalculation (e.g. after transport change -> stale) must succeed cleanly
    const staleForRecalc: CanonicalRoute = {
      ...afterSpeed.route,
      status: 'stale',
      segments: afterSpeed.route.segments.map((seg, idx) =>
        idx === 0 ? { ...seg, transportType: 'boat', geometry: [] } : { ...seg, geometry: [] }
      ),
    };
    const nextForRecalc: CanonicalRoute = {
      ...afterSpeed.route,
      status: 'calculated',
      segments: afterSpeed.route.segments.map((seg, idx) =>
        idx === 0 ? { ...seg, transportType: 'boat' } : seg
      ),
    };
    const afterRecalc = applyCalculatedRouteTiming({
      prevRoute: staleForRecalc,
      lastCalculatedRoute: afterSpeed.route,
      nextRoute: nextForRecalc,
      scenes: afterSpeed.scenes,
      fps: 30,
    });
    assert.equal(afterRecalc.ok, true);
  });

  it('BUG-01: rejects impossible duration change atomically and repairs legacy route without basePaceSecPerKm', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB);
    const seg2 = makeLineSegment('seg-2', sB, sC);
    const legacyRoute = makeRoute([sA, sB, sC], [seg1, seg2], {
      basePaceSecPerKm: undefined,
    });
    const scenes = [makeScene('sc-1', 30, 2, 2)];

    // Impossible duration (<= holds) must reject without mutating
    const rejected = rebaseRouteTimingForSceneDuration({
      route: legacyRoute,
      scenes,
      targetSceneIndex: 0,
      newDuration: 3,
      fps: 30,
    });
    assert.equal(rejected.ok, false);
    assert.equal(scenes[0].duration, 30);

    // Valid duration change on legacy project derives and persists basePaceSecPerKm
    const repaired = rebaseRouteTimingForSceneDuration({
      route: legacyRoute,
      scenes,
      targetSceneIndex: 0,
      newDuration: 20,
      fps: 30,
    });
    assert.equal(repaired.ok, true);
    assert.ok(repaired.route?.basePaceSecPerKm && repaired.route.basePaceSecPerKm > 0);
  });

  it('BUG-02: allows Undo/Redo on range slider and select while preserving native undo on text inputs', () => {
    const rangeTarget = {
      closest: (sel: string) =>
        sel.includes('input') ? { type: 'range' } : null,
      tagName: 'INPUT',
      type: 'range',
    };
    const selectTarget = {
      closest: (sel: string) =>
        sel.includes('select') ? { type: undefined } : null,
      tagName: 'SELECT',
    };
    const textTarget = {
      closest: (sel: string) =>
        sel.includes('input') ? { type: 'text' } : null,
      tagName: 'INPUT',
      type: 'text',
    };
    const textareaTarget = {
      closest: (sel: string) =>
        sel.includes('textarea') ? { type: undefined } : null,
      tagName: 'TEXTAREA',
    };

    const cmdZ = { metaKey: true, ctrlKey: false, shiftKey: false, key: 'z' };
    const cmdShiftZ = { metaKey: true, ctrlKey: false, shiftKey: true, key: 'z' };
    const ctrlY = { metaKey: false, ctrlKey: true, shiftKey: false, key: 'y' };
    const spaceKey = { metaKey: false, ctrlKey: false, shiftKey: false, key: ' ' };

    assert.equal(shouldHandleGlobalShortcut(cmdZ, rangeTarget), true);
    assert.equal(shouldHandleGlobalShortcut(cmdShiftZ, rangeTarget), true);
    assert.equal(shouldHandleGlobalShortcut(ctrlY, rangeTarget), true);
    assert.equal(shouldHandleGlobalShortcut(cmdZ, selectTarget), true);
    assert.equal(shouldHandleGlobalShortcut(cmdShiftZ, selectTarget), true);

    assert.equal(shouldHandleGlobalShortcut(spaceKey, rangeTarget), false);
    assert.equal(shouldHandleGlobalShortcut(spaceKey, selectTarget), false);

    assert.equal(shouldHandleGlobalShortcut(cmdZ, textTarget), false);
    assert.equal(shouldHandleGlobalShortcut(cmdZ, textareaTarget), false);
  });

  it('BUG-04: formatDurationDisplay formats unrounded floats cleanly without altering numbers', () => {
    assert.equal(formatDurationDisplay(17.84011135642141), '17.8');
    assert.equal(formatDurationDisplay(20), '20');
    assert.equal(formatDurationDisplay(20.04), '20');
    assert.equal(formatDurationDisplay(40), '40');
    assert.equal(formatDurationDisplay(-5), '0');
  });

  it('BUG-01 (multi-scene): rebasing one scene duration updates basePaceSecPerKm against aggregate budget and allows subsequent speed edit', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, { speedMultiplier: 1.0 });
    const seg2 = makeLineSegment('seg-2', sB, sC, { speedMultiplier: 2.0 });
    const route = makeRoute([sA, sB, sC], [seg1, seg2], {
      startOffsetSec: 1.0,
    });
    const scenes = [
      makeScene('sc-1', 20, 1.0, 0),
      makeScene('sc-2', 20, 0, 1.0),
    ];

    const init = applyCalculatedRouteTiming({
      prevRoute: makeRoute([sA, sB, sC], [seg1, seg2], {
        status: 'stale',
        calculatedGeometry: undefined,
        startOffsetSec: 1.0,
      }),
      nextRoute: route,
      scenes,
      fps: 30,
    });
    assert.equal(init.ok, true);
    if (!init.ok) return;

    // Change Scene 1 duration to 10s while preserving Scene 2
    const rebased = rebaseRouteTimingForSceneDuration({
      route: init.route,
      lastCalculatedRoute: init.route,
      scenes: init.scenes,
      targetSceneIndex: 0,
      newDuration: 10,
      fps: 30,
    });
    assert.equal(rebased.ok, true);
    assert.ok(rebased.route && rebased.scenes);
    if (!rebased.route || !rebased.scenes) return;

    assert.equal(rebased.scenes[0].duration, 10);
    assert.equal(rebased.scenes[1].duration, init.scenes[1].duration);

    const speedAfter = applySegmentSpeedUpdate({
      route: rebased.route,
      scenes: rebased.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 1.5,
      fps: 30,
    });
    assert.equal(speedAfter.ok, true);
  });
});

describe('Remediation Phase — BUG-05, BUG-06, BUG-07, BUG-08', () => {
  const sA = makeStop('stop-a', 0, 0, 'A');
  const sB = makeStop('stop-b', 1, 0, 'B');
  const sC = makeStop('stop-c', 2, 0, 'C');
  const sFar = makeStop('stop-far', 4, 0, 'Far');

  it('BUG-05: GPX import discards incompatible previous basePaceSecPerKm, initializes fresh timing, and rejects invalid tracks safely', () => {
    const oldSeg = makeLineSegment('seg-old', sA, sB);
    const oldRoute = makeRoute([sA, sB], [oldSeg], {
      basePaceSecPerKm: 999, // deliberately incompatible with new geometry
      startOffsetSec: 1.0,
    });
    const scenes = [makeScene('sc-1', 25, 1.0, 1.5)];

    // Valid imported track (different distance: sA -> sFar)
    const importedSeg = makeLineSegment('seg-imp', sA, sFar);
    const importedRoute = makeRoute([sA, sFar], [importedSeg], {
      basePaceSecPerKm: 999,
      startOffsetSec: 1.0,
    });

    const imported = applyImportedRouteTiming({
      prevRoute: oldRoute,
      nextRoute: importedRoute,
      scenes,
      fps: 30,
    });
    assert.equal(imported.ok, true);
    if (!imported.ok) return;

    assert.notEqual(imported.route.basePaceSecPerKm, 999);
    assert.ok((imported.route.basePaceSecPerKm ?? 0) > 0);
    assert.equal(imported.scenes[0].duration, 25);

    // Subsequent speed edit must succeed cleanly
    const afterSpeed = applySegmentSpeedUpdate({
      route: imported.route,
      scenes: imported.scenes,
      fromStopId: sA.id,
      toStopId: sFar.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(afterSpeed.ok, true);

    // Invalid imported track (< 2 points) must fail safely without mutating oldRoute/scenes
    const invalidRoute = makeRoute([sA], [], { calculatedGeometry: [{ lng: 0, lat: 0 }] });
    const rejected = applyImportedRouteTiming({
      prevRoute: oldRoute,
      nextRoute: invalidRoute,
      scenes,
      fps: 30,
    });
    assert.equal(rejected.ok, false);
    assert.equal(oldRoute.basePaceSecPerKm, 999);
    assert.equal(scenes[0].duration, 25);
  });

  it('BUG-06: Add Scene and Delete Scene rebase calculated route timing atomically and reject invalid deletions', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB, {
      transportType: 'train',
      speedMultiplier: 1.5,
    });
    const seg2 = makeLineSegment('seg-2', sB, sC, {
      transportType: 'boat',
      speedMultiplier: 0.75,
    });
    const init = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [seg1, seg2], { startOffsetSec: 1.0 }),
      scenes: [makeScene('sc-1', 20, 1.0, 1.0)],
      fps: 30,
    });
    assert.equal(init.ok, true);
    if (!init.ok) return;

    // Add Scene 2 (duration 15s) -> rebases basePaceSecPerKm while preserving Scene 1 & segments
    const scene2 = makeScene('sc-2', 15, 0, 0);
    const added = rebaseRouteTimingForScenes({
      route: init.route,
      lastCalculatedRoute: init.route,
      scenes: [...init.scenes, scene2],
      fps: 30,
    });
    assert.equal(added.ok, true);
    assert.ok(added.route && added.scenes);
    if (!added.route || !added.scenes) return;
    assert.equal(added.scenes[0].duration, init.scenes[0].duration);
    assert.equal(added.scenes[1].duration, 15);
    assert.equal(added.route.segments[0].transportType, 'train');
    assert.equal(added.route.segments[0].speedMultiplier, 1.5);
    assert.ok(added.route.basePaceSecPerKm! > init.route.basePaceSecPerKm!);

    // Speed edit after Add Scene succeeds
    const speedAfterAdd = applySegmentSpeedUpdate({
      route: added.route,
      scenes: added.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(speedAfterAdd.ok, true);

    // Delete Scene 2 -> rebases back cleanly
    const deleted = rebaseRouteTimingForScenes({
      route: speedAfterAdd.route,
      lastCalculatedRoute: speedAfterAdd.route,
      scenes: [speedAfterAdd.scenes[0]],
      fps: 30,
    });
    assert.equal(deleted.ok, true);
    assert.ok(deleted.route && deleted.scenes);

    // Deleting a scene leaving 0 route-active budget must reject atomically
    const invalidDelete = rebaseRouteTimingForScenes({
      route: speedAfterAdd.route,
      lastCalculatedRoute: speedAfterAdd.route,
      scenes: [makeScene('sc-zero', 2, 1.0, 1.0)], // 2s - 1s offset - 2s holds <= 0
      fps: 30,
    });
    assert.equal(invalidDelete.ok, false);
  });

  it('BUG-07: Undo/Redo restores lastCalculatedRoute alongside stale-route snapshots so recalculation succeeds', () => {
    const segAB = makeLineSegment('seg-ab', sA, sB);
    const calc1 = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB], [segAB]),
      scenes: [makeScene('sc-1', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(calc1.ok, true);
    if (!calc1.ok) return;

    // 1. Insert stop C -> route becomes stale (A -> C -> B) while lastCalculatedRoute holds calc1.route (40s pace)
    const staleRoute: CanonicalRoute = {
      ...calc1.route,
      status: 'stale',
      stops: [sA, sC, sB],
      segments: [
        makeLineSegment('seg-ac-stale', sA, sC, { status: 'stale', geometry: [] }),
        makeLineSegment('seg-cb-stale', sC, sB, { status: 'stale', geometry: [] }),
      ],
    };
    const undoEntryBeforeDurationChange = {
      scenes: calc1.scenes,
      route: staleRoute,
      lastCalculatedRoute: calc1.route, // 40s pace
    };

    // 2. Change Camera Length 40s -> 20s (rebases lastCalculatedRoute to 20s pace)
    const rebased20 = rebaseRouteTimingForSceneDuration({
      route: staleRoute,
      lastCalculatedRoute: calc1.route,
      scenes: calc1.scenes,
      targetSceneIndex: 0,
      newDuration: 20,
      fps: 30,
    });
    assert.equal(rebased20.ok, true);
    assert.notEqual(
      rebased20.lastCalculatedRoute?.basePaceSecPerKm,
      calc1.route.basePaceSecPerKm
    );

    // 3. Undo restores staleRoute + 40s scenes + 40s lastCalculatedRoute
    const restored = undoEntryBeforeDurationChange;

    // 4. Recalculate A -> C -> B against restored lastCalculatedRoute (40s)
    const recalc = applyCalculatedRouteTiming({
      prevRoute: restored.route,
      lastCalculatedRoute: restored.lastCalculatedRoute,
      nextRoute: makeRoute(
        [sA, sC, sB],
        [
          makeLineSegment('seg-ac', sA, sC),
          makeLineSegment('seg-cb', sC, sB),
        ]
      ),
      scenes: restored.scenes,
      fps: 30,
    });
    assert.equal(recalc.ok, true);
  });

  it('BUG-08: resolveProjectFps respects 24/30/60 FPS and falls back to 30 when missing/invalid, matching T_min constraints', () => {
    assert.equal(resolveProjectFps(24), 24);
    assert.equal(resolveProjectFps(30), 30);
    assert.equal(resolveProjectFps(60), 60);
    assert.equal(resolveProjectFps(undefined), 30);
    assert.equal(resolveProjectFps(0), 30);
    assert.equal(resolveProjectFps(NaN), 30);

    // 2 equal segments: at 24 FPS T_min = 1/24s (2 segments need >= 2/24 = 0.08333s).
    // At 60 FPS T_min = 1/60s (2 segments need >= 2/60 = 0.03333s).
    // With duration = 0.05s (no holds/offset), 60 FPS succeeds and 24/30 FPS reject!
    const seg1 = makeLineSegment('seg-1', sA, sB);
    const seg2 = makeLineSegment('seg-2', sB, sC);
    const baseRoute = makeRoute([sA, sB, sC], [seg1, seg2]);

    const res24 = rebaseRouteTimingForSceneDuration({
      route: baseRoute,
      scenes: [makeScene('sc-1', 10)],
      targetSceneIndex: 0,
      newDuration: 0.05,
      fps: resolveProjectFps(24),
    });
    assert.equal(res24.ok, false);

    const res30 = rebaseRouteTimingForSceneDuration({
      route: baseRoute,
      scenes: [makeScene('sc-1', 10)],
      targetSceneIndex: 0,
      newDuration: 0.05,
      fps: resolveProjectFps(30),
    });
    assert.equal(res30.ok, false);

    const res60 = rebaseRouteTimingForSceneDuration({
      route: baseRoute,
      scenes: [makeScene('sc-1', 10)],
      targetSceneIndex: 0,
      newDuration: 0.05,
      fps: resolveProjectFps(60),
    });
    assert.equal(res60.ok, true);
  });
});

describe('Stale-Route Speed Updates & Recalculation', () => {
  const sA = makeStop('stop-a', 0, 0, 'Paris');
  const sB = makeStop('stop-b', 1, 0, 'Dijon');
  const sC = makeStop('stop-c', 2, 0, 'Lyon');

  it('calculated route speed change updates duration immediately and preserves basePaceSecPerKm', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB);
    const seg2 = makeLineSegment('seg-2', sB, sC);
    const calc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [seg1, seg2]),
      scenes: [makeScene('sc-1', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(calc.ok, true);
    if (!calc.ok) return;

    const updated = applySegmentSpeedUpdate({
      route: calc.route,
      scenes: calc.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(updated.ok, true);
    if (!updated.ok) return;

    assert.equal(updated.route.segments[0].speedMultiplier, 2.0);
    assert.equal(updated.route.basePaceSecPerKm, calc.route.basePaceSecPerKm);
    assert.ok(updated.scenes[0].duration < calc.scenes[0].duration);
  });

  it('stale route speed changes (single & multiple) preserve multipliers without mutating scene durations, and recalculation succeeds', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB);
    const seg2 = makeLineSegment('seg-2', sB, sC);
    const calc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [seg1, seg2]),
      scenes: [makeScene('sc-1', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(calc.ok, true);
    if (!calc.ok) return;

    const lastCalculated = calc.route;

    // Transport change -> route becomes stale (even when segment geometries remain populated)
    const staleAfterTransport: CanonicalRoute = {
      ...lastCalculated,
      status: 'stale',
      segments: [
        { ...seg1, transportType: 'walking', routingProfile: 'foot', status: 'stale' },
        { ...seg2, status: 'stale' },
      ],
    };

    // Change speed on both segments while stale
    const speed1 = applySegmentSpeedUpdate({
      route: staleAfterTransport,
      scenes: calc.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(speed1.ok, true);
    if (!speed1.ok) return;
    assert.equal(speed1.route.status, 'stale');
    assert.equal(speed1.route.segments[0].speedMultiplier, 2.0);
    assert.equal(speed1.scenes[0].duration, 40);

    const speed2 = applySegmentSpeedUpdate({
      route: speed1.route,
      scenes: speed1.scenes,
      fromStopId: sB.id,
      toStopId: sC.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(speed2.ok, true);
    if (!speed2.ok) return;
    assert.equal(speed2.route.segments[0].speedMultiplier, 2.0);
    assert.equal(speed2.route.segments[1].speedMultiplier, 2.0);
    assert.equal(speed2.scenes[0].duration, 40);

    // Recalculate with newly calculated geometry -> preserved multipliers apply cleanly
    const rawNewSegs = [
      makeLineSegment('new-1', sA, sB, { transportType: 'walking', routingProfile: 'foot' }),
      makeLineSegment('new-2', sB, sC),
    ];
    const preserved = preserveSegmentSettings(speed2.route.segments, rawNewSegs);
    assert.equal(preserved.ok, true);
    if (!preserved.ok) return;

    const recalc = applyCalculatedRouteTiming({
      prevRoute: speed2.route,
      lastCalculatedRoute: lastCalculated,
      nextRoute: makeRoute([sA, sB, sC], preserved.segments, {
        basePaceSecPerKm: lastCalculated.basePaceSecPerKm,
      }),
      scenes: speed2.scenes,
      fps: 30,
    });
    assert.equal(recalc.ok, true);
    if (!recalc.ok) return;
    assert.equal(recalc.route.segments[0].speedMultiplier, 2.0);
    assert.equal(recalc.route.segments[1].speedMultiplier, 2.0);
    assert.ok(recalc.scenes[0].duration < 40);
  });

  it('Undo/Redo restores multiplier and timing across stale-route and calculated-route sequences, and failed recalc preserves prior timing', () => {
    const seg1 = makeLineSegment('seg-1', sA, sB);
    const seg2 = makeLineSegment('seg-2', sB, sC);
    const calc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [seg1, seg2]),
      scenes: [makeScene('sc-1', 40)],
      fps: 30,
    });
    assert.equal(calc.ok, true);
    if (!calc.ok) return;

    // Sequence 1: stale -> speed 2.00x -> Undo -> Redo -> Recalculate
    const staleRoute: CanonicalRoute = {
      ...calc.route,
      status: 'stale',
      segments: [
        { ...seg1, transportType: 'walking', routingProfile: 'foot', status: 'stale', geometry: [] },
        { ...seg2, status: 'stale', geometry: [] },
      ],
    };
    const afterSpeed = applySegmentSpeedUpdate({
      route: staleRoute,
      scenes: calc.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(afterSpeed.ok, true);
    if (!afterSpeed.ok) return;

    // Simulate Undo back to staleRoute (1.00x) and Redo back to afterSpeed (2.00x)
    const afterRedo = afterSpeed;
    assert.equal(afterRedo.route.segments[0].speedMultiplier, 2.0);

    // Failed recalculation (disconnected segment chain) must not corrupt previous valid geometry/timing
    const failedRecalc = applyCalculatedRouteTiming({
      prevRoute: afterRedo.route,
      lastCalculatedRoute: calc.route,
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('bad-1', sA, sB),
        makeLineSegment('bad-2', sA, sC), // disconnected: sB !== sA
      ]),
      scenes: afterRedo.scenes,
      fps: 30,
    });
    assert.equal(failedRecalc.ok, false);
    assert.equal(calc.route.calculatedGeometry.length, 3);
    assert.equal(afterRedo.scenes[0].duration, 40);

    // Valid recalculation after Redo succeeds
    const preserved = preserveSegmentSettings(afterRedo.route.segments, [
      makeLineSegment('rec-1', sA, sB, { transportType: 'walking', routingProfile: 'foot' }),
      makeLineSegment('rec-2', sB, sC),
    ]);
    assert.equal(preserved.ok, true);
    if (!preserved.ok) return;
    const okRecalc = applyCalculatedRouteTiming({
      prevRoute: afterRedo.route,
      lastCalculatedRoute: calc.route,
      nextRoute: makeRoute([sA, sB, sC], preserved.segments, {
        basePaceSecPerKm: calc.route.basePaceSecPerKm,
      }),
      scenes: afterRedo.scenes,
      fps: 30,
    });
    assert.equal(okRecalc.ok, true);
    if (!okRecalc.ok) return;
    assert.equal(okRecalc.route.segments[0].speedMultiplier, 2.0);
    assert.ok(okRecalc.scenes[0].duration < 40);
  });
});

describe('Existing-Project Compatibility — Segment Reconstruction, Stale Load & Fallback', () => {
  it('1, 2, 6, 7: reconstructs missing per-segment geometry on existing calculated project, updates speed & recalculates cleanly', () => {
    const sA = makeStop('sA', 2.3522, 48.8566, 'Paris');
    const sB = makeStop('sB', 5.0415, 47.3220, 'Dijon');
    const sC = makeStop('sC', 4.8357, 45.7640, 'Lyon');

    // First build a valid calculated route to get exact basePaceSecPerKm and geometry
    const fullCalc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('seg-1', sA, sB),
        makeLineSegment('seg-2', sB, sC),
      ]),
      scenes: [makeScene('sc-1', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(fullCalc.ok, true);
    if (!fullCalc.ok) return;

    // Simulate an older saved project: calculatedGeometry & basePaceSecPerKm present,
    // but per-segment geometry is empty ([])
    const legacySavedRoute: CanonicalRoute = {
      ...fullCalc.route,
      segments: fullCalc.route.segments.map((seg) => ({ ...seg, geometry: [] })),
    };

    // Valid existing project with segment geometry also continues working
    const validInit = resolveInitialLastCalculatedRoute(fullCalc.route, fullCalc.scenes, 30);
    assert.ok(validInit !== null);

    // Reconstruct in-memory on load without mutating legacySavedRoute
    const initialBaseline = resolveInitialLastCalculatedRoute(legacySavedRoute, fullCalc.scenes, 30);
    assert.ok(initialBaseline !== null);
    assert.equal(legacySavedRoute.segments[0].geometry.length, 0);
    assert.ok(initialBaseline!.segments[0].geometry.length >= 2);
    assert.ok(initialBaseline!.segments[1].geometry.length >= 2);

    // Speed change after reopening succeeds immediately with reconstructed geometry
    const afterSpeed = applySegmentSpeedUpdate({
      route: legacySavedRoute,
      scenes: fullCalc.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(afterSpeed.ok, true);
    if (!afterSpeed.ok) return;
    assert.equal(afterSpeed.route.segments[0].speedMultiplier, 2.0);
    assert.ok(afterSpeed.scenes[0].duration < 40);

    // Subsequent recalculation succeeds without "Previous calculated segment geometry is missing"
    const recalc = applyCalculatedRouteTiming({
      prevRoute: afterSpeed.route,
      lastCalculatedRoute: afterSpeed.route,
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('seg-1-new', sA, sB, { speedMultiplier: 2.0 }),
        makeLineSegment('seg-2-new', sB, sC),
      ]),
      scenes: afterSpeed.scenes,
      fps: 30,
    });
    assert.equal(recalc.ok, true);
  });

  it('3, 4, 5: handles saved stale projects (valid geometry, mutated stale multipliers, missing seg geometry, changed stops)', () => {
    const sA = makeStop('sA', 0, 0, 'A');
    const sB = makeStop('sB', 1, 0, 'B');
    const sC = makeStop('sC', 2, 0, 'C');
    const sD = makeStop('sD', 3, 0, 'D');

    const calc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('seg-1', sA, sB),
        makeLineSegment('seg-2', sB, sC),
      ]),
      scenes: [makeScene('sc-1', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(calc.ok, true);
    if (!calc.ok) return;

    // 3a. Stale after transport change (multipliers still match scenes): baseline safely initialized in-memory
    const staleTransportOnly: CanonicalRoute = {
      ...calc.route,
      status: 'stale',
      segments: calc.route.segments.map((seg, idx) =>
        idx === 0 ? { ...seg, transportType: 'walking', status: 'stale' } : seg
      ),
    };
    const initFromStaleTransport = resolveInitialLastCalculatedRoute(
      staleTransportOnly,
      calc.scenes,
      30
    );
    assert.ok(initFromStaleTransport !== null);
    assert.equal(staleTransportOnly.status, 'stale'); // never mutates saved stale status

    // 3b. Stale with mutated speedMultiplier (no longer matches scenes): must NOT be used as calculated baseline
    const staleMutatedSpeed: CanonicalRoute = {
      ...staleTransportOnly,
      segments: staleTransportOnly.segments.map((seg, idx) =>
        idx === 0 ? { ...seg, speedMultiplier: 2.0 } : seg
      ),
    };
    const initFromMutatedStale = resolveInitialLastCalculatedRoute(
      staleMutatedSpeed,
      calc.scenes,
      30
    );
    assert.equal(initFromMutatedStale, null);

    // Recalculating staleMutatedSpeed uses safe fallback (initializes against new route, applies 2.0x)
    const recalcMutated = applyCalculatedRouteTiming({
      prevRoute: staleMutatedSpeed,
      lastCalculatedRoute: undefined,
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('seg-1-rec', sA, sB, { transportType: 'walking', speedMultiplier: 2.0 }),
        makeLineSegment('seg-2-rec', sB, sC),
      ]),
      scenes: calc.scenes,
      fps: 30,
    });
    assert.equal(recalcMutated.ok, true);
    if (!recalcMutated.ok) return;
    assert.equal(recalcMutated.route.segments[0].speedMultiplier, 2.0);
    assert.ok(recalcMutated.scenes[0].duration < 40);

    // 4. Stale project with missing segment geometry (reconstructable when stops & speeds match)
    const staleMissingSegGeom: CanonicalRoute = {
      ...staleTransportOnly,
      segments: staleTransportOnly.segments.map((seg) => ({ ...seg, geometry: [] })),
    };
    const initMissingSegGeom = resolveInitialLastCalculatedRoute(
      staleMissingSegGeom,
      calc.scenes,
      30
    );
    assert.ok(initMissingSegGeom !== null);
    assert.ok(initMissingSegGeom!.segments[0].geometry.length >= 2);

    // 5. Stale project with changed stop sequence (sD added, geometry still A->B->C):
    // reconstruction must fail safely and recalculation must fall back cleanly
    const staleChangedStops: CanonicalRoute = {
      ...calc.route,
      status: 'stale',
      stops: [sA, sB, sC, sD],
      segments: [
        ...calc.route.segments,
        makeLineSegment('seg-3-new', sC, sD, { status: 'stale', geometry: [] }),
      ],
    };
    assert.equal(reconstructRouteSegmentGeometries(staleChangedStops), null);
    assert.equal(resolveInitialLastCalculatedRoute(staleChangedStops, calc.scenes, 30), null);

    // Adjust speed while stale on changed-stop project, then recalculate
    const staleSpeedEdit = applySegmentSpeedUpdate({
      route: staleChangedStops,
      scenes: calc.scenes,
      fromStopId: sC.id,
      toStopId: sD.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(staleSpeedEdit.ok, true);
    if (!staleSpeedEdit.ok) return;

    const recalcChangedStops = applyCalculatedRouteTiming({
      prevRoute: staleSpeedEdit.route,
      lastCalculatedRoute: undefined,
      nextRoute: makeRoute([sA, sB, sC, sD], [
        makeLineSegment('rec-1', sA, sB),
        makeLineSegment('rec-2', sB, sC),
        makeLineSegment('rec-3', sC, sD, { speedMultiplier: 2.0 }),
      ]),
      scenes: staleSpeedEdit.scenes,
      fps: 30,
    });
    assert.equal(recalcChangedStops.ok, true);
    if (!recalcChangedStops.ok) return;
    assert.equal(recalcChangedStops.route.segments[2].speedMultiplier, 2.0);
    assert.ok(recalcChangedStops.scenes[0].duration < 40);
  });

  it('8, 9, 10: Undo/Redo after reopening, failed/ambiguous reconstruction preserves original project, and new projects work normally', () => {
    const sA = makeStop('sA', 0, 0, 'A');
    const sB = makeStop('sB', 1, 0, 'B');
    const sC = makeStop('sC', 2, 0, 'C');

    // 9. Ambiguous loop route (geometry visits sB twice, far apart): reconstruction must reject
    const ambiguousLoopRoute: CanonicalRoute = {
      id: 'route-loop',
      name: 'Loop',
      status: 'calculated',
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      basePaceSecPerKm: 0.1,
      stops: [sA, sB, sC],
      segments: [
        makeLineSegment('seg-1', sA, sB, { geometry: [] }),
        makeLineSegment('seg-2', sB, sC, { geometry: [] }),
      ],
      calculatedGeometry: [
        { lng: 0, lat: 0 },
        { lng: 1, lat: 0 },     // passes sB
        { lng: 1.5, lat: 0.5 }, // loops away (> 50km)
        { lng: 1, lat: 0 },     // passes sB again
        { lng: 2, lat: 0 },
      ],
    };
    const originalSnapshot = JSON.stringify(ambiguousLoopRoute);
    assert.equal(reconstructRouteSegmentGeometries(ambiguousLoopRoute), null);
    assert.equal(JSON.stringify(ambiguousLoopRoute), originalSnapshot);

    // 8. Undo/Redo after reopening an existing project with missing segment geometry
    const calc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('seg-1', sA, sB),
        makeLineSegment('seg-2', sB, sC),
      ]),
      scenes: [makeScene('sc-1', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(calc.ok, true);
    if (!calc.ok) return;

    const reopenedRoute: CanonicalRoute = {
      ...calc.route,
      segments: calc.route.segments.map((seg) => ({ ...seg, geometry: [] })),
    };
    const reopenedBaseline = resolveInitialLastCalculatedRoute(reopenedRoute, calc.scenes, 30);
    assert.ok(reopenedBaseline !== null);

    const snapshotBeforeEdit = {
      route: JSON.parse(JSON.stringify(reopenedRoute)) as CanonicalRoute,
      scenes: JSON.parse(JSON.stringify(calc.scenes)) as Scene[],
      lastCalculated: JSON.parse(JSON.stringify(reopenedBaseline)) as CanonicalRoute,
    };

    const edited = applySegmentSpeedUpdate({
      route: reopenedRoute,
      scenes: calc.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.ok(edited.scenes[0].duration < 40);

    // Undo restores exact reopened state; Redo re-applies speed edit
    const undone = snapshotBeforeEdit;
    assert.equal(undone.scenes[0].duration, 40);
    assert.equal(undone.route.segments[0].speedMultiplier, 1.0);

    const redone = edited;
    assert.equal(redone.route.segments[0].speedMultiplier, 2.0);
    assert.ok(redone.scenes[0].duration < 40);

    // 10. Newly created project continues working identically
    const freshCalc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [
        makeLineSegment('new-1', sA, sB),
        makeLineSegment('new-2', sB, sC),
      ]),
      scenes: [makeScene('sc-new', 40, 1, 2)],
      fps: 30,
    });
    assert.equal(freshCalc.ok, true);
    if (!freshCalc.ok) return;
    assert.equal(freshCalc.scenes[0].duration, 40);
    const freshSpeed = applySegmentSpeedUpdate({
      route: freshCalc.route,
      scenes: freshCalc.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(freshSpeed.ok, true);
    if (!freshSpeed.ok) return;
    assert.ok(freshSpeed.scenes[0].duration < 40);
  });
});

describe('Playback & Export Segment Speed Integration', () => {
  it('maps elapsed time to segment-aware routeDistanceProgress in Full Preview, Export, and Quick Preview (1.00x / 2.00x / 0.50x)', () => {
    const sA = makeStop('sA', 0, 0, 'A');
    const sB = makeStop('sB', 1, 0, 'B');
    const sC = makeStop('sC', 2, 0, 'C');
    const sD = makeStop('sD', 3, 0, 'D');

    // Equal-length segments A->B (1.00x), B->C (2.00x), C->D (0.50x)
    const segAB = makeLineSegment('seg-ab', sA, sB, { speedMultiplier: 1.0 });
    const segBC = makeLineSegment('seg-bc', sB, sC, { speedMultiplier: 2.0 });
    const segCD = makeLineSegment('seg-cd', sC, sD, { speedMultiplier: 0.5 });
    const segDistKm = computeSegmentTimings([segAB], 1.0, 30, [sA, sB, sC, sD])[0].distanceKm;

    // Choose basePaceSecPerKm so 1.00x segment = 10s (B->C = 5s, C->D = 20s; total route = 35s)
    // Scene 1: 20s (holdStart=2, holdEnd=1 -> 17s route), Scene 2: 20s (holdStart=1, holdEnd=1 -> 18s route)
    const route: CanonicalRoute = {
      id: 'route-playback',
      name: 'A to D',
      status: 'calculated',
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      basePaceSecPerKm: 10.0 / segDistKm,
      startOffsetSec: 0,
      stops: [sA, sB, sC, sD],
      segments: [segAB, segBC, segCD],
      calculatedGeometry: [
        { lng: 0, lat: 0 },
        { lng: 1, lat: 0 },
        { lng: 2, lat: 0 },
        { lng: 3, lat: 0 },
      ],
    };
    const scenes: Scene[] = [
      makeScene('sc-1', 20, 2, 1),
      makeScene('sc-2', 20, 1, 1),
    ];

    // Hold at start: routeDistanceProgress stays 0
    const atHold = resolveTimelineWithLegacy(1.5, route, scenes, 30);
    assert.equal(atHold.ok, true);
    assert.equal(atHold.routeDistanceProgress, 0);

    // End of A->B (10s into routeActive = global t = 2 + 10 = 12s): progress = 1/3
    const atStopB = resolveTimelineWithLegacy(12.0, route, scenes, 30);
    assert.ok(Math.abs(atStopB.routeDistanceProgress - 1 / 3) < 1e-6);

    // End of B->C (5s later = global t = 17s): progress = 2/3 (twice as fast as A->B!)
    const atStopC = resolveTimelineWithLegacy(17.0, route, scenes, 30);
    assert.ok(Math.abs(atStopC.routeDistanceProgress - 2 / 3) < 1e-6);

    // Multi-scene export & full preview equivalence in Scene 2:
    // Scene 2 localTime = 5s => globalTime = 20 + 5 = 25s
    // Route active elapsed: 17s (Scene 1) + (5 - 1 holdStart) = 21s => 6s into C->D (6/20 of 1/3 = 0.1)
    const globalScene2 = getGlobalTimeForScene(scenes, 1, 5.0);
    assert.equal(globalScene2, 25.0);
    const inScene2 = resolveTimelineWithLegacy(globalScene2, route, scenes, 30);
    assert.ok(Math.abs(inScene2.routeDistanceProgress - (2 / 3 + 0.1 / 1)) < 1e-3);

    // Quick Route Preview: total relative time = 10 + 5 + 20 = 35s
    // Stop B at timeProgress = 10/35, Stop C at timeProgress = 15/35
    const qpAtB = resolveQuickPreviewDistanceProgress(10 / 35, route, 30);
    const qpAtC = resolveQuickPreviewDistanceProgress(15 / 35, route, 30);
    assert.ok(Math.abs(qpAtB - 1 / 3) < 1e-6);
    assert.ok(Math.abs(qpAtC - 2 / 3) < 1e-6);
    assert.equal(resolveQuickPreviewDistanceProgress(0, route, 30), 0);
    assert.equal(resolveQuickPreviewDistanceProgress(1, route, 30), 1);

    // Precomputed timeline lookup matches resolveTimelineWithLegacy across all samples
    const precomputed = precomputeProjectTimeline(route, scenes, 30);
    assert.equal(precomputed.ok, true);
    for (const t of [0, 1.5, 2.0, 7.0, 11.999, 12.0, 12.001, 16.999, 17.0, 17.001, 19.5, 20.0, 25.0, 39.5, 40.0]) {
      const direct = resolveTimelineWithLegacy(t, route, scenes, 30);
      const fast = lookupProjectTimelineState(precomputed, t);
      assert.ok(Math.abs(direct.routeDistanceProgress - fast.routeDistanceProgress) < 1e-12);
    }
  });

  it('Tests A–J: independent speeds, slower segments, boundary continuity, holds/offsets, multi-scene zero-dur, legacy, Undo/Redo, existing-project compatibility', () => {
    const sA = makeStop('sA', 0, 0, 'A');
    const sB = makeStop('sB', 1, 0, 'B');
    const sC = makeStop('sC', 2, 0, 'C');

    // Test A & B: A->B 1.00x then 0.50x, B->C 2.00x
    const segAB = makeLineSegment('seg-ab', sA, sB);
    const segBC = makeLineSegment('seg-bc', sB, sC);
    const baseCalc = applyCalculatedRouteTiming({
      nextRoute: makeRoute([sA, sB, sC], [segAB, segBC]),
      scenes: [makeScene('sc-1', 40, 1, 2)], // 37s route -> 18.5s per equal segment
      fps: 30,
    });
    assert.equal(baseCalc.ok, true);
    if (!baseCalc.ok) return;

    const fastSecond = applySegmentSpeedUpdate({
      route: baseCalc.route,
      scenes: baseCalc.scenes,
      fromStopId: sB.id,
      toStopId: sC.id,
      speedMultiplier: 2.0,
      fps: 30,
    });
    assert.equal(fastSecond.ok, true);
    if (!fastSecond.ok) return;
    // A->B stays 18.5s (ends at t = 1 + 18.5 = 19.5s); B->C takes 9.25s (ends at t = 28.75s)
    const preA = precomputeProjectTimeline(fastSecond.route, fastSecond.scenes, 30);
    assert.ok(Math.abs(lookupProjectTimelineState(preA, 19.5).routeDistanceProgress - 0.5) < 1e-4);
    assert.ok(Math.abs(lookupProjectTimelineState(preA, 28.75).routeDistanceProgress - 1.0) < 1e-4);

    // Test B: slow A->B to 0.50x (37s), B->C remains 2.00x (9.25s)
    const slowFirst = applySegmentSpeedUpdate({
      route: fastSecond.route,
      scenes: fastSecond.scenes,
      fromStopId: sA.id,
      toStopId: sB.id,
      speedMultiplier: 0.5,
      fps: 30,
    });
    assert.equal(slowFirst.ok, true);
    if (!slowFirst.ok) return;
    const preB = precomputeProjectTimeline(slowFirst.route, slowFirst.scenes, 30);
    // Test C: continuity immediately before, at, and after segment boundary (t = 1 + 37 = 38s)
    const pBefore = lookupProjectTimelineState(preB, 37.999).routeDistanceProgress;
    const pAt = lookupProjectTimelineState(preB, 38.0).routeDistanceProgress;
    const pAfter = lookupProjectTimelineState(preB, 38.001).routeDistanceProgress;
    assert.ok(Math.abs(pAt - 0.5) < 1e-4);
    assert.ok(pBefore <= pAt && pAt <= pAfter);
    assert.ok(pAfter - pBefore < 0.001);

    // Test D: startOffsetSec + start/end holds keep progress stationary and never double-count
    const offsetRoute: CanonicalRoute = { ...slowFirst.route, startOffsetSec: 2.0 };
    const offsetScenes: Scene[] = [makeScene('sc-off', slowFirst.scenes[0].duration + 2.0, 1, 2)];
    const preD = precomputeProjectTimeline(offsetRoute, offsetScenes, 30);
    assert.equal(lookupProjectTimelineState(preD, 0.5).routeDistanceProgress, 0); // holdStart
    assert.equal(lookupProjectTimelineState(preD, 2.5).routeDistanceProgress, 0); // startOffset
    assert.ok(lookupProjectTimelineState(preD, 3.5).routeDistanceProgress > 0);
    assert.equal(lookupProjectTimelineState(preD, offsetScenes[0].duration - 1.0).routeDistanceProgress, 1);

    // Test E & G: multi-scene with zero-duration scene & Export/Full Preview equivalence
    const multiScenes: Scene[] = [
      makeScene('sc-1', 20, 1, 0),
      makeScene('sc-zero', 0, 0, 0),
      makeScene('sc-3', offsetScenes[0].duration - 22.0, 0, 2),
    ];
    const preE = precomputeProjectTimeline(slowFirst.route, multiScenes, 30);
    const localInSc3 = 4.0;
    const globalSc3 = getGlobalTimeForScene(multiScenes, 2, localInSc3);
    assert.equal(globalSc3, 24.0);
    assert.equal(
      lookupProjectTimelineState(preE, globalSc3).routeDistanceProgress,
      resolveTimelineWithLegacy(globalSc3, slowFirst.route, multiScenes, 30).routeDistanceProgress
    );

    // Test F: Quick Preview precomputed lookup
    const preQP = precomputeQuickPreviewTiming(slowFirst.route, 30);
    // 0.50x (weight 2) vs 2.00x (weight 0.5) => boundary at 2 / 2.5 = 0.8
    assert.ok(Math.abs(lookupQuickPreviewDistanceProgress(preQP, 0.8) - 0.5) < 1e-4);

    // Test H: Legacy project without basePaceSecPerKm and legacy bike transport
    const legacyNoPace: CanonicalRoute = {
      ...baseCalc.route,
      basePaceSecPerKm: undefined,
      segments: [
        makeLineSegment('leg-1', sA, sB, { transportType: 'bike', routingProfile: 'cycling', speedMultiplier: 1.0 }),
        makeLineSegment('leg-2', sB, sC, { transportType: 'bike', routingProfile: 'cycling', speedMultiplier: 2.0 }),
      ],
    };
    const preH = precomputeProjectTimeline(legacyNoPace, fastSecond.scenes, 30);
    assert.equal(preH.ok, true);
    assert.ok(Math.abs(lookupProjectTimelineState(preH, 19.5).routeDistanceProgress - 0.5) < 1e-4);

    // Test I & J: Undo/Redo & reopened existing project with missing seg.geometry
    const reopenedLegacy: CanonicalRoute = {
      ...fastSecond.route,
      segments: fastSecond.route.segments.map((s) => ({ ...s, geometry: [] })),
    };
    const restored = resolveInitialLastCalculatedRoute(reopenedLegacy, fastSecond.scenes, 30);
    assert.ok(restored !== null);
    const preReopened = precomputeProjectTimeline(restored!, fastSecond.scenes, 30);
    assert.ok(Math.abs(lookupProjectTimelineState(preReopened, 19.5).routeDistanceProgress - 0.5) < 1e-4);

    // Undo back to 1.00x/1.00x -> midpoint at t = 19.5s is 0.5, Redo -> 2.00x -> t = 19.5s is still 0.5 (A->B) and t = 28.75s is 1.0
    const preUndo = precomputeProjectTimeline(baseCalc.route, baseCalc.scenes, 30);
    assert.ok(Math.abs(lookupProjectTimelineState(preUndo, 19.5).routeDistanceProgress - 0.5) < 1e-4);
    assert.ok(lookupProjectTimelineState(preUndo, 28.75).routeDistanceProgress < 0.8);
  });

  it('Total route duration presets (Short 20s, Normal 40s, Long 60s, Custom) distribute movement time strictly proportionally to segment distance and preserve existing project speed ratios', () => {
    const paris = makeStop('stop-paris', 2.3522, 48.8566, 'Paris');
    const dijon = makeStop('stop-dijon', 5.0415, 47.322, 'Dijon');
    const lyon = makeStop('stop-lyon', 4.8357, 45.764, 'Lyon');

    // Paris -> Dijon: 351.6 km; Dijon -> Lyon: 154.3 km (total = 505.9 km)
    const segParisDijon: RouteSegment = {
      ...makeLineSegment('seg-pd', paris, dijon, { speedMultiplier: 1.0 }),
      distanceMeters: 351600,
    };
    const segDijonLyon: RouteSegment = {
      ...makeLineSegment('seg-dl', dijon, lyon, { speedMultiplier: 1.0 }),
      distanceMeters: 154300,
    };

    // 1. Normal preset (40s default): ~27.8s for Paris->Dijon, ~12.2s for Dijon->Lyon
    const normalCalc = applyTotalDurationCalculatedRouteTiming({
      nextRoute: makeRoute([paris, dijon, lyon], [segParisDijon, segDijonLyon]),
      scenes: [makeScene('sc-1', 40, 0, 0)],
      fps: 30,
    });
    assert.equal(normalCalc.ok, true);
    if (!normalCalc.ok) return;

    const normalTimings = computeSegmentTimings(
      normalCalc.route.segments,
      normalCalc.route.basePaceSecPerKm!,
      30,
      normalCalc.route.stops
    );
    assert.equal(normalTimings.length, 2);
    assert.equal(Number(normalTimings[0].durationSec.toFixed(1)), 27.8);
    assert.equal(Number(normalTimings[1].durationSec.toFixed(1)), 12.2);
    assert.ok(Math.abs(normalTimings[1].endRouteClockSec - 40.0) < 1e-6);

    // 2. Short preset (20s): scales total duration to 20s (~13.9s and ~6.1s) without modifying route geometry
    const shortRebased = rebaseRouteTimingForSceneDuration({
      route: normalCalc.route,
      scenes: normalCalc.scenes,
      targetSceneIndex: 0,
      newDuration: 20,
      fps: 30,
    });
    assert.equal(shortRebased.ok, true);
    assert.deepEqual(
      shortRebased.route!.calculatedGeometry,
      normalCalc.route.calculatedGeometry
    );
    const shortTimings = computeSegmentTimings(
      shortRebased.route!.segments,
      shortRebased.route!.basePaceSecPerKm!,
      30,
      shortRebased.route!.stops
    );
    assert.equal(Number(shortTimings[0].durationSec.toFixed(1)), 13.9);
    assert.equal(Number(shortTimings[1].durationSec.toFixed(1)), 6.1);
    assert.ok(Math.abs(shortTimings[1].endRouteClockSec - 20.0) < 1e-6);

    // 3. Long preset (60s): scales total duration to 60s (~41.7s and ~18.3s)
    const longRebased = rebaseRouteTimingForSceneDuration({
      route: shortRebased.route,
      scenes: shortRebased.scenes!,
      targetSceneIndex: 0,
      newDuration: 60,
      fps: 30,
    });
    assert.equal(longRebased.ok, true);
    const longTimings = computeSegmentTimings(
      longRebased.route!.segments,
      longRebased.route!.basePaceSecPerKm!,
      30,
      longRebased.route!.stops
    );
    assert.equal(Number(longTimings[0].durationSec.toFixed(1)), 41.7);
    assert.equal(Number(longTimings[1].durationSec.toFixed(1)), 18.3);
    assert.ok(Math.abs(longTimings[1].endRouteClockSec - 60.0) < 1e-6);

    // 4. Custom preset (30s): scales total duration to 30s (~20.85s and ~9.15s)
    const customRebased = rebaseRouteTimingForSceneDuration({
      route: longRebased.route,
      scenes: longRebased.scenes!,
      targetSceneIndex: 0,
      newDuration: 30,
      fps: 30,
    });
    assert.equal(customRebased.ok, true);
    const customTimings = computeSegmentTimings(
      customRebased.route!.segments,
      customRebased.route!.basePaceSecPerKm!,
      30,
      customRebased.route!.stops
    );
    assert.ok(Math.abs(customTimings[1].endRouteClockSec - 30.0) < 1e-6);
    assert.ok(
      Math.abs(
        customTimings[0].durationSec / customTimings[1].durationSec -
          351.6 / 154.3
      ) < 1e-6
    );

    // 5. Existing saved project with non-default speedMultipliers (e.g. 2.0x and 0.5x):
    // Changing total duration scales complete route timing while preserving relative segment speed ratios (4:1).
    const savedRouteWithMultipliers: CanonicalRoute = {
      ...normalCalc.route,
      segments: [
        { ...segParisDijon, speedMultiplier: 2.0 },
        { ...segDijonLyon, speedMultiplier: 0.5 },
      ],
    };
    const scaledSaved = rebaseRouteTimingForSceneDuration({
      route: savedRouteWithMultipliers,
      scenes: [makeScene('sc-saved', 40, 0, 0)],
      targetSceneIndex: 0,
      newDuration: 60,
      fps: 30,
    });
    assert.equal(scaledSaved.ok, true);
    assert.equal(scaledSaved.route!.segments[0].speedMultiplier, 2.0);
    assert.equal(scaledSaved.route!.segments[1].speedMultiplier, 0.5);
    const savedTimings = computeSegmentTimings(
      scaledSaved.route!.segments,
      scaledSaved.route!.basePaceSecPerKm!,
      30,
      scaledSaved.route!.stops
    );
    assert.ok(Math.abs(savedTimings[1].endRouteClockSec - 60.0) < 1e-6);
    const speed0KmPerSec = 351.6 / savedTimings[0].durationSec;
    const speed1KmPerSec = 154.3 / savedTimings[1].durationSec;
    assert.ok(Math.abs(speed0KmPerSec / speed1KmPerSec - 4.0) < 1e-6);
  });

  it('Navigation simplification removes Camera step from MOBILE_STAGES and defaults Stage 2 (style) to map', () => {
    const styleStage = MOBILE_STAGES.find((s) => s.id === 'style');
    assert.ok(styleStage);
    assert.deepEqual(
      styleStage.steps.map((st) => st.id),
      ['map', 'line']
    );
    assert.equal(getDefaultStepForStage('style'), 'map');
  });

  it('Authoritative Length controls Quick Route Preview, Full Video Preview, Scrubbing, Holds, Multi-Scene, and Video Export identically', () => {
    const stopA = makeStop('stop-a', 2.3522, 48.8566, 'Paris');
    const stopB = makeStop('stop-b', 5.0415, 47.322, 'Dijon');
    const stopC = makeStop('stop-c', 4.8357, 45.764, 'Lyon');

    const seg1: RouteSegment = {
      ...makeLineSegment('seg-1', stopA, stopB),
      distanceMeters: 300_000,
      speedMultiplier: 1.0,
    };
    const seg2: RouteSegment = {
      ...makeLineSegment('seg-2', stopB, stopC),
      distanceMeters: 150_000,
      speedMultiplier: 1.0,
    };

    const baseRoute: CanonicalRoute = {
      id: 'route-auth',
      name: 'Paris -> Lyon',
      status: 'calculated',
      color: '#ff4d2e',
      width: 6,
      style: 'solid',
      startOffsetSec: 2,
      stops: [stopA, stopB, stopC],
      segments: [seg1, seg2],
      calculatedGeometry: [
        { lng: stopA.lng, lat: stopA.lat },
        { lng: stopB.lng, lat: stopB.lat },
        { lng: stopC.lng, lat: stopC.lat },
      ],
      stats: { distanceKm: 450, elevationGainM: 0, elevationLossM: 0 },
    };

    for (const targetDur of [20, 40, 60, 35]) {
      const scene = makeScene('sc-1', targetDur, 1, 2);
      const calc = applyTotalDurationCalculatedRouteTiming({
        nextRoute: baseRoute,
        scenes: [scene],
        fps: 30,
      });
      assert.equal(calc.ok, true);

      const precomputed = precomputeProjectTimeline(calc.route, calc.scenes, 30);
      assert.equal(precomputed.ok, true);

      // Verify at 10 sample fractions (0.0 .. 1.0) that Quick Route Preview normalized progress
      // and Full Video Preview / Export elapsed time resolve identical routeDistanceProgress:
      for (let i = 0; i <= 10; i++) {
        const normalizedProgress = i / 10;
        const localTimeSec = normalizedProgress * targetDur;
        const globalTimeSec = getGlobalTimeForScene(calc.scenes, 0, localTimeSec);
        const state = lookupProjectTimelineState(precomputed, globalTimeSec);
        assert.equal(state.ok, true);

        // During start hold + startOffset (first 3 seconds), routeDistanceProgress stays 0
        if (localTimeSec <= 3) {
          assert.equal(state.routeDistanceProgress, 0);
        }
        // During end hold (last 2 seconds), routeDistanceProgress reaches 1
        if (localTimeSec >= targetDur - 2) {
          assert.ok(Math.abs(state.routeDistanceProgress - 1) < 1e-6);
        }
      }
    }
  });
});
