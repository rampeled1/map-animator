import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { CanonicalRoute, RouteSegment, Scene } from '../types/index.ts';
import {
  clampSpeedMultiplier,
  computeLegacyRouteBudget,
  computeProjectDuration,
  computeSegmentDurationSec,
  computeSegmentTimings,
  computeTargetedSceneDurations,
  getMinSegmentDurationSec,
  getSegmentDistanceKm,
  preserveSegmentSpeedMultipliers,
  resolveEffectiveBasePaceSecPerKm,
  resolveProjectTimelineAtTime,
  resolveProjectTimelineWithLegacySupport,
} from './routeTiming.ts';

function makeSegment(
  id: string,
  fromStopId: string,
  toStopId: string,
  distanceMeters?: number,
  speedMultiplier?: number
): RouteSegment {
  return {
    id,
    fromStopId,
    toStopId,
    transportType: 'car',
    shapingPoints: [],
    use3dSymbol: true,
    status: 'calculated',
    distanceMeters,
    speedMultiplier,
    geometry: [],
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
    mapThemeId: 'voyager',
    signs: [],
    cameraBlocks: [],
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

function assertClose(actual: number, expected: number, eps = 1e-9, msg?: string) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${msg ? msg + ': ' : ''}expected ${expected}, got ${actual}`
  );
}

describe('routeTiming — speed, invalid inputs & FPS minimum duration', () => {
  it('clamps speedMultiplier to [0.25, 5.0] and defaults invalid values to 1.0', () => {
    assert.equal(clampSpeedMultiplier(undefined), 1.0);
    assert.equal(clampSpeedMultiplier(0), 1.0);
    assert.equal(clampSpeedMultiplier(-2), 1.0);
    assert.equal(clampSpeedMultiplier(Number.NaN), 1.0);
    assert.equal(clampSpeedMultiplier(Number.POSITIVE_INFINITY), 1.0);
    assert.equal(clampSpeedMultiplier(0.1), 0.25);
    assert.equal(clampSpeedMultiplier(0.25), 0.25);
    assert.equal(clampSpeedMultiplier(2.0), 2.0);
    assert.equal(clampSpeedMultiplier(5.0), 5.0);
    assert.equal(clampSpeedMultiplier(10.0), 5.0);
  });

  it('handles invalid FPS, distance, and basePaceSecPerKm safely', () => {
    assertClose(getMinSegmentDurationSec(0), 1 / 30);
    assertClose(getMinSegmentDurationSec(-24), 1 / 30);
    assertClose(getMinSegmentDurationSec(Number.NaN), 1 / 30);
    assertClose(getMinSegmentDurationSec(Number.POSITIVE_INFINITY), 1 / 30);

    assert.equal(computeSegmentDurationSec(1.0, 0, 1.0, 30), 0);
    assert.equal(computeSegmentDurationSec(1.0, -5, 1.0, 30), 0);
    assert.equal(computeSegmentDurationSec(1.0, Number.NaN, 1.0, 30), 0);
    assert.equal(computeSegmentDurationSec(Number.NaN, 10, 1.0, 30), 0);
    assert.equal(computeSegmentDurationSec(-1.0, 10, 1.0, 30), 0);
  });

  it('enforces T_min = 1 / fps for non-zero segments across 24, 25, 30, 50, and 60 FPS', () => {
    const supportedFps = [24, 25, 30, 50, 60] as const;
    for (const fps of supportedFps) {
      assertClose(getMinSegmentDurationSec(fps), 1 / fps, 1e-12);
      assertClose(
        computeSegmentDurationSec(0.001, 10, 5, fps),
        1 / fps,
        1e-12,
        `Clamped duration at ${fps} FPS`
      );
    }
    assert.equal(computeSegmentDurationSec(0, 10, 1, 30), 0);
  });

  it('resolves distance via geometry and stops fallback paths', () => {
    const geomSeg: RouteSegment = {
      ...makeSegment('geom', 's1', 's2', undefined, 1.0),
      geometry: [
        { lng: 0, lat: 0 },
        { lng: 0, lat: 1 },
      ],
    };
    const geomDist = getSegmentDistanceKm(geomSeg);
    assert.ok(geomDist > 110 && geomDist < 112);

    const stopsSeg = makeSegment('stops-only', 's1', 's2', undefined, 1.0);
    const stopsDist = getSegmentDistanceKm(stopsSeg, [
      { id: 's1', placeName: 'A', customLabel: 'A', showLabel: true, lng: 0, lat: 0 },
      { id: 's2', placeName: 'B', customLabel: 'B', showLabel: true, lng: 0, lat: 1 },
    ]);
    assertClose(stopsDist, geomDist, 1e-9);
  });
});

describe('routeTiming — Targeted Scene Adjustment (Cases A–F & regression)', () => {
  // Baseline 3-scene project:
  // Start offset: 2s
  // Scene 1: 10s, holds 1/1, route-active 6s ([0, 6])
  // Scene 2: 12s, holds 0/2, route-active 10s ([6, 16])
  // Scene 3: 13s, holds 1/0, route-active 12s ([16, 28])
  // Seg A: 1.6 km @ 1x (16s), Seg B: 2.4 km @ 2x (12s) at basePace = 10 s/km
  const baseSegments = () => [
    makeSegment('seg-a', 's0', 's1', 1600, 1.0),
    makeSegment('seg-b', 's1', 's2', 2400, 2.0),
  ];
  const baseScenes = () => [
    makeScene('scene-1', 10, 1, 1),
    makeScene('scene-2', 12, 0, 2),
    makeScene('scene-3', 13, 1, 0),
  ];
  const baseOptions = { startOffsetSec: 2, basePaceSecPerKm: 10, fps: 30 };

  it('Case A & Section 6 regression: Seg B 2x -> 0.5x expands only Scene 3 (35s -> 71s) and reaches 100%', () => {
    const scenes = baseScenes();
    const prev = baseSegments();
    const next = [
      makeSegment('seg-a', 's0', 's1', 1600, 1.0),
      makeSegment('seg-b', 's1', 's2', 2400, 0.5),
    ];

    const prevSnapshot = JSON.stringify(prev);
    const scenesSnapshot = JSON.stringify(scenes);

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'inPlace');
    assertClose(res.sceneDurations[0], 10);
    assertClose(res.sceneDurations[1], 12);
    assertClose(res.sceneDurations[2], 49);
    assertClose(res.totalRouteDurationSec, 64);
    assertClose(res.totalProjectDurationSec, 71);

    // Input objects must not be mutated
    assert.equal(JSON.stringify(prev), prevSnapshot);
    assert.equal(JSON.stringify(scenes), scenesSnapshot);

    const adjustedScenes = scenes.map((s, idx) => ({
      ...s,
      duration: res.sceneDurations[idx],
    }));
    const endState = resolveProjectTimelineAtTime(71, adjustedScenes, next, baseOptions);
    assertClose(endState.totalProjectDurationSec, 71);
    assertClose(endState.routeClockSec, 64);
    assertClose(endState.routeDistanceProgress, 1.0);
  });

  it('Case B: segment crossing two scenes (Seg A 1x -> 0.5x) distributes +16s by overlap (6s / 10s), leaving Scene 3 untouched', () => {
    const scenes = baseScenes();
    const prev = baseSegments();
    const next = [
      makeSegment('seg-a', 's0', 's1', 1600, 0.5), // 16s -> 32s (+16s)
      makeSegment('seg-b', 's1', 's2', 2400, 2.0), // 12s unchanged
    ];

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'inPlace');
    assertClose(res.sceneDurations[0], 16); // 10 + 16*(6/16)
    assertClose(res.sceneDurations[1], 22); // 12 + 16*(10/16)
    assertClose(res.sceneDurations[2], 13); // untouched
    assertClose(res.totalProjectDurationSec, 51);
  });

  it('Case C: segment crossing all three scenes distributes duration change proportionally across its 3 owning scenes', () => {
    const scenes = baseScenes();
    const prev = [makeSegment('seg-all', 's0', 's1', 2800, 1.0)]; // 28s across [0,6], [6,16], [16,28]
    const next = [makeSegment('seg-all', 's0', 's1', 2800, 2.0)]; // 14s (-14s)

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'inPlace');
    assertClose(res.sceneDurations[0], 7); // 10 - 14*(6/28) = 7
    assertClose(res.sceneDurations[1], 7); // 12 - 14*(10/28) = 7
    assertClose(res.sceneDurations[2], 7); // 13 - 14*(12/28) = 7
    assertClose(res.totalProjectDurationSec, 21);
  });

  it('Case D: speed increase shrinks owning scene without violating holds + minimum route time', () => {
    const scenes = baseScenes();
    const prev = baseSegments();
    const next = [
      makeSegment('seg-a', 's0', 's1', 1600, 1.0),
      makeSegment('seg-b', 's1', 's2', 2400, 4.0), // 12s -> 6s (-6s)
    ];

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assertClose(res.sceneDurations[0], 10);
    assertClose(res.sceneDurations[1], 12);
    assertClose(res.sceneDurations[2], 7); // 1s holdStart + 6s route
    assertClose(res.totalProjectDurationSec, 29);
  });

  it('Case E: Stop insertion preserves all scene durations when total segment duration is unchanged', () => {
    const scenes = baseScenes();
    const prev = baseSegments();
    const next = [
      makeSegment('seg-a', 's0', 's1', 1600, 1.0),
      makeSegment('seg-b1', 's1', 's-mid', 1000, 2.0), // 5s
      makeSegment('seg-b2', 's-mid', 's2', 1400, 2.0), // 7s (5+7 = 12s)
    ];

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'insert');
    assertClose(res.sceneDurations[0], 10);
    assertClose(res.sceneDurations[1], 12);
    assertClose(res.sceneDurations[2], 13);
    assertClose(res.totalProjectDurationSec, 35);
  });

  it('Case F: Stop removal allocates merged segment delta across the removed interval owners', () => {
    const scenes = baseScenes();
    const prev = baseSegments(); // 16s + 12s = 28s across [0,6], [6,16], [16,28]
    const next = [makeSegment('seg-merged', 's0', 's2', 3000, 1.0)]; // 30s (+2s)

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'remove');
    assertClose(res.sceneDurations[0], 10 + 2 * (6 / 28));
    assertClose(res.sceneDurations[1], 12 + 2 * (10 / 28));
    assertClose(res.sceneDurations[2], 13 + 2 * (12 / 28));
    assertClose(res.totalProjectDurationSec, 37);
  });

  it('Case F (reorder): preserves (fromStopId, toStopId) speeds and allocates by route-clock position when a segment moves across scenes', () => {
    const scenes = [makeScene('s0', 15, 0, 0), makeScene('s1', 15, 0, 0)];
    const prev = [
      makeSegment('ab', 'A', 'B', 1000, 1.0), // [0, 10] in s0
      makeSegment('bc', 'B', 'C', 2000, 1.0), // [10, 30] in s0+s1
    ];
    // Reorder A->B->C to C->A->B: C->A (30s) then surviving A->B (10s, now at [30, 40])
    const rawNext = [
      makeSegment('ca', 'C', 'A', 3000, undefined),
      makeSegment('ab-new', 'A', 'B', 1000, undefined),
    ];
    const next = preserveSegmentSpeedMultipliers(prev, rawNext);
    assert.equal(next[0].speedMultiplier, 1.0);
    assert.equal(next[1].speedMultiplier, 1.0);

    const res = computeTargetedSceneDurations(scenes, prev, next, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'reorder');
    // Unchanged prefix = 0; suffix [0, 30] split 15/30 and 15/30; +10s => 20s, 20s
    assertClose(res.sceneDurations[0], 20);
    assertClose(res.sceneDurations[1], 20);
    assertClose(res.totalProjectDurationSec, 40);
  });

  it('reorder with unchanged leading prefix leaves prefix scene untouched', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 20, 0, 0)];
    const prev = [
      makeSegment('p0', 'S0', 'A', 1000, 1.0), // [0, 10] in s0
      makeSegment('p1', 'A', 'B', 1000, 1.0), // [10, 20]
      makeSegment('p2', 'B', 'C', 1000, 1.0), // [20, 30]
    ];
    const next = [
      makeSegment('p0', 'S0', 'A', 1000, 1.0), // unchanged prefix
      makeSegment('p1-reord', 'A', 'C', 1500, 1.0), // 15s
      makeSegment('p2-reord', 'C', 'B', 1000, 1.0), // 10s (total 35s, +5s)
    ];

    const res = computeTargetedSceneDurations(scenes, prev, next, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'reorder');
    assertClose(res.sceneDurations[0], 10); // untouched!
    assertClose(res.sceneDurations[1], 25); // +5s
    assertClose(res.totalProjectDurationSec, 35);
  });

  it('handles multiple segments changing in one operation', () => {
    const scenes = baseScenes();
    const prev = baseSegments();
    const next = [
      makeSegment('seg-a', 's0', 's1', 1600, 2.0), // 16s -> 8s (-8s across s0, s1)
      makeSegment('seg-b', 's1', 's2', 2400, 1.0), // 12s -> 24s (+12s in s2)
    ];

    const res = computeTargetedSceneDurations(scenes, prev, next, baseOptions);
    assert.equal(res.ok, true);
    assertClose(res.sceneDurations[0], 7); // 10 - 8 * (6 / 16)
    assertClose(res.sceneDurations[1], 7); // 12 - 8 * (10 / 16)
    assertClose(res.sceneDurations[2], 25); // 13 + 12
    assertClose(res.totalProjectDurationSec, 39);
  });

  it('supports multiple Stop insertions and multiple Stop removals in one operation', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 10, 0, 0)];
    const prev = [
      makeSegment('ab', 'A', 'B', 1000, 1.0), // 10s in s0
      makeSegment('bc', 'B', 'C', 1000, 1.0), // 10s in s1
    ];
    // Insert M1 between A->B (+4s) and M2 between B->C (+6s)
    const multiInserted = [
      makeSegment('am1', 'A', 'M1', 700, 1.0),
      makeSegment('m1b', 'M1', 'B', 700, 1.0), // 14s total in s0 (+4s)
      makeSegment('bm2', 'B', 'M2', 800, 1.0),
      makeSegment('m2c', 'M2', 'C', 800, 1.0), // 16s total in s1 (+6s)
    ];
    const insertRes = computeTargetedSceneDurations(scenes, prev, multiInserted, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(insertRes.ok, true);
    assert.equal(insertRes.strategy, 'insert');
    assertClose(insertRes.sceneDurations[0], 14);
    assertClose(insertRes.sceneDurations[1], 16);

    // Remove both M1 and M2 back to A->B->C
    const removeScenes = [makeScene('s0', 14, 0, 0), makeScene('s1', 16, 0, 0)];
    const removeRes = computeTargetedSceneDurations(
      removeScenes,
      multiInserted,
      prev,
      { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 }
    );
    assert.equal(removeRes.ok, true);
    assert.equal(removeRes.strategy, 'remove');
    assertClose(removeRes.sceneDurations[0], 10);
    assertClose(removeRes.sceneDurations[1], 10);
  });

  it('returns explicit error for ambiguous topology changes and duplicate stop IDs instead of reorder', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 10, 0, 0)];
    const prev = [
      makeSegment('ab', 'A', 'B', 1000, 1.0),
      makeSegment('bc', 'B', 'C', 1000, 1.0),
    ];
    const ambiguous = [
      makeSegment('xy', 'X', 'Y', 1200, 1.0),
      makeSegment('yz', 'Y', 'Z', 1200, 1.0),
    ];
    const ambRes = computeTargetedSceneDurations(scenes, prev, ambiguous, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(ambRes.ok, false);
    assert.equal(ambRes.strategy, 'error');

    const dupPrev = [
      makeSegment('ab1', 'A', 'B', 1000, 1.0),
      makeSegment('ba', 'B', 'A', 1000, 1.0), // duplicate 'A'
    ];
    const dupNext = [
      makeSegment('ba2', 'B', 'A', 1000, 1.0),
      makeSegment('ab2', 'A', 'B', 1000, 1.0),
    ];
    const dupRes = computeTargetedSceneDurations(scenes, dupPrev, dupNext, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.strategy, 'error');
  });

  it('assigns zero-duration segments at interior boundaries to the entering scene and final boundary to the last active scene', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 10, 0, 0)];
    const options = { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 };

    // Interior boundary at t = 10 between s0 [0, 10) and s1 [10, 20)
    const prevInterior = [
      makeSegment('ab', 'A', 'B', 1000, 1.0), // [0, 10]
      makeSegment('zero-mid', 'B', 'C', 0, 1.0), // at t = 10
      makeSegment('cd', 'C', 'D', 1000, 1.0), // [10, 20]
    ];
    const nextInterior = [
      makeSegment('ab', 'A', 'B', 1000, 1.0),
      makeSegment('zero-mid', 'B', 'C', 500, 1.0), // +5s -> must go to entering s1
      makeSegment('cd', 'C', 'D', 1000, 1.0),
    ];
    const interiorRes = computeTargetedSceneDurations(
      scenes,
      prevInterior,
      nextInterior,
      options
    );
    assert.equal(interiorRes.ok, true);
    assertClose(interiorRes.sceneDurations[0], 10);
    assertClose(interiorRes.sceneDurations[1], 15);

    // Final route boundary at t = 20
    const prevFinal = [
      makeSegment('ab', 'A', 'B', 1000, 1.0),
      makeSegment('bc', 'B', 'C', 1000, 1.0),
      makeSegment('zero-end', 'C', 'D', 0, 1.0), // at t = 20
    ];
    const nextFinal = [
      makeSegment('ab', 'A', 'B', 1000, 1.0),
      makeSegment('bc', 'B', 'C', 1000, 1.0),
      makeSegment('zero-end', 'C', 'D', 500, 1.0), // +5s -> last active s1
    ];
    const finalRes = computeTargetedSceneDurations(
      scenes,
      prevFinal,
      nextFinal,
      options
    );
    assert.equal(finalRes.ok, true);
    assertClose(finalRes.sceneDurations[0], 10);
    assertClose(finalRes.sceneDurations[1], 15);
  });

  it('never skips a very short positive-duration scene (5e-13s) or lets zero-duration scenes steal ownership', () => {
    // Scene 0 has routeActive = 5e-13s, Scene 1 has routeActive = 10s
    const tinyFirstScenes = [
      makeScene('s0-tiny', 5e-13, 0, 0),
      makeScene('s1-normal', 10, 0, 0),
    ];
    // Segment 0 is 0-distance at t = 0 (inside s0-tiny), Segment 1 is 10s (at basePace=1e-13? Wait: use basePace=10 and tiny seg=5e-14 km? Even simpler: fps=1e13 or pass zero-distance at t=0 + 10s segment)
    // With fps = 30, any non-zero segment >= 1/30s, so use zero-distance at t=0 and 10s+5e-13?
    // Wait: sumOldSceneRouteActive must equal oldRouteTotal within 1e-6!
    // At basePace = 10, 1000m = 10s, so oldRouteTotal = 10s matches sum(5e-13 + 10) within 5e-13 < 1e-6!
    const prevTinyFirst = [
      makeSegment('z0', 'A', 'B', 0, 1.0), // at t = 0 (owned by s0-tiny!)
      makeSegment('main', 'B', 'C', 1000, 1.0), // 10s
    ];
    const nextTinyFirst = [
      makeSegment('z0', 'A', 'B', 500, 1.0), // +5s -> must go to s0-tiny, NOT s1-normal!
      makeSegment('main', 'B', 'C', 1000, 1.0),
    ];
    const tinyRes = computeTargetedSceneDurations(
      tinyFirstScenes,
      prevTinyFirst,
      nextTinyFirst,
      { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 }
    );
    assert.equal(tinyRes.ok, true);
    assertClose(tinyRes.sceneDurations[0], 5 + 5e-13, 1e-9);
    assertClose(tinyRes.sceneDurations[1], 10, 1e-9);

    // Multiple adjacent zero-duration scenes before and after a positive scene
    const zeroWrappedScenes = [
      makeScene('z-pre-1', 0, 0, 0),
      makeScene('z-pre-2', 2, 1, 1), // holds only, 0 routeActive
      makeScene('active', 10, 0, 0),
      makeScene('z-post', 0, 0, 0),
    ];
    const zeroWrapRes = computeTargetedSceneDurations(
      zeroWrappedScenes,
      [
        makeSegment('z-start', 'A', 'B', 0, 1.0),
        makeSegment('bc', 'B', 'C', 1000, 1.0),
        makeSegment('z-end', 'C', 'D', 0, 1.0),
      ],
      [
        makeSegment('z-start', 'A', 'B', 200, 1.0), // +2s
        makeSegment('bc', 'B', 'C', 1000, 1.0),
        makeSegment('z-end', 'C', 'D', 300, 1.0), // +3s
      ],
      { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 }
    );
    assert.equal(zeroWrapRes.ok, true);
    assertClose(zeroWrapRes.sceneDurations[0], 0);
    assertClose(zeroWrapRes.sceneDurations[1], 2);
    assertClose(zeroWrapRes.sceneDurations[2], 15); // active scene owns both
    assertClose(zeroWrapRes.sceneDurations[3], 0);
  });

  it('rejects disconnected previous or next segment chains explicitly', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 10, 0, 0)];
    const valid = [
      makeSegment('ab', 'A', 'B', 1000, 1.0),
      makeSegment('bc', 'B', 'C', 1000, 1.0),
    ];
    const disconnected = [
      makeSegment('ab', 'A', 'B', 1000, 1.0),
      makeSegment('xy', 'X', 'Y', 1000, 1.0), // B !== X
    ];
    const options = { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 };

    const badPrev = computeTargetedSceneDurations(scenes, disconnected, valid, options);
    assert.equal(badPrev.ok, false);
    assert.equal(badPrev.strategy, 'error');

    const badNext = computeTargetedSceneDurations(scenes, valid, disconnected, options);
    assert.equal(badNext.ok, false);
    assert.equal(badNext.strategy, 'error');
  });

  it('supports endpoint Stop insertion/removal and reordering with non-default speeds (2.5x and 0.5x)', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 10, 0, 0)];
    const base = [
      makeSegment('ab', 'A', 'B', 1000, 1.0), // 10s in s0
      makeSegment('bc', 'B', 'C', 1000, 1.0), // 10s in s1
    ];
    const options = { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 };

    // Endpoint insertion: prepend S0->A (4s) and append C->S_end (6s)
    const withEndpoints = [
      makeSegment('s0a', 'S0', 'A', 400, 1.0),
      ...base,
      makeSegment('cs', 'C', 'S_end', 600, 1.0),
    ];
    const insEnd = computeTargetedSceneDurations(scenes, base, withEndpoints, options);
    assert.equal(insEnd.ok, true);
    assert.equal(insEnd.strategy, 'insert');
    assertClose(insEnd.sceneDurations[0], 14);
    assertClose(insEnd.sceneDurations[1], 16);

    // Endpoint removal: remove S0 and S_end back to A->B->C
    const remEnd = computeTargetedSceneDurations(
      [makeScene('s0', 14, 0, 0), makeScene('s1', 16, 0, 0)],
      withEndpoints,
      base,
      options
    );
    assert.equal(remEnd.ok, true);
    assert.equal(remEnd.strategy, 'remove');
    assertClose(remEnd.sceneDurations[0], 10);
    assertClose(remEnd.sceneDurations[1], 10);

    // Reorder with non-default speeds: A->B (2.5x) and B->C (0.5x)
    const prevFastSlow = [
      makeSegment('ab', 'A', 'B', 2500, 2.5), // 2500m * 10 / 2.5 = 10s
      makeSegment('bc', 'B', 'C', 500, 0.5), // 500m * 10 / 0.5 = 10s
    ];
    const reorderedRaw = [
      makeSegment('bc-new', 'B', 'C', 500, undefined),
      makeSegment('ca-new', 'C', 'A', 1000, undefined),
    ];
    const reordered = preserveSegmentSpeedMultipliers(prevFastSlow, reorderedRaw);
    assertClose(reordered[0].speedMultiplier!, 0.5); // preserved!
    assertClose(reordered[1].speedMultiplier!, 1.0); // new pair defaults to 1.0

    const reordRes = computeTargetedSceneDurations(
      scenes,
      prevFastSlow,
      reordered,
      options
    );
    assert.equal(reordRes.ok, true);
    assert.equal(reordRes.strategy, 'reorder');
    // New route = 10s (0.5x) + 10s (1.0x) = 20s; unchanged
    assertClose(reordRes.totalProjectDurationSec, 20);
  });
});

describe('routeTiming — edge cases, zero-duration, multi-scene offset & invariants', () => {
  it('handles zero-duration old route deterministically without global scaling', () => {
    const scenes = [makeScene('s0', 2, 1, 1), makeScene('s1', 1, 1, 0)];
    const prev = [makeSegment('z', 'a', 'b', 0, 1.0)];
    const next = [makeSegment('z', 'a', 'b', 1000, 1.0)]; // 10s

    const res = computeTargetedSceneDurations(scenes, prev, next, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(res.ok, true);
    assert.equal(res.strategy, 'zeroOldRoute');
    // All scenes had rawActive = 0 -> last scene receives 10s
    assertClose(res.sceneDurations[0], 2);
    assertClose(res.sceneDurations[1], 11);
    assertClose(res.totalProjectDurationSec, 13);
  });

  it('handles zero-distance segments and scenes with zero route-active time', () => {
    const scenes = [
      makeScene('s0-held', 4, 2, 2), // 0 active
      makeScene('s1-active', 10, 0, 0), // 10s route
    ];
    const prev = [
      makeSegment('zero', 'a', 'b', 0, 1.0),
      makeSegment('real', 'b', 'c', 1000, 1.0),
    ];
    const next = [
      makeSegment('zero', 'a', 'b', 0, 1.0),
      makeSegment('real', 'b', 'c', 1000, 0.5), // 10s -> 20s
    ];

    const res = computeTargetedSceneDurations(scenes, prev, next, {
      startOffsetSec: 0,
      basePaceSecPerKm: 10,
      fps: 30,
    });
    assert.equal(res.ok, true);
    assertClose(res.sceneDurations[0], 4); // zero-active scene untouched
    assertClose(res.sceneDurations[1], 20);
  });

  it('counts startOffsetSec once even when it spans multiple scenes', () => {
    // Scene 0 has 3s active, Scene 1 has 12s active; startOffsetSec = 5s (3s in s0, 2s in s1)
    const scenes = [makeScene('s0', 4, 1, 0), makeScene('s1', 12, 0, 0)];
    const segments = [makeSegment('seg', 'a', 'b', 1000, 1.0)]; // 10s route
    const options = { startOffsetSec: 5, basePaceSecPerKm: 10, fps: 30 };

    const durRes = computeProjectDuration(scenes, segments, options);
    assert.equal(durRes.ok, true);
    assertClose(durRes.totalProjectDurationSec, 16);

    // t = 2.0 (s0 startOffset) -> routeClock = 0
    let st = resolveProjectTimelineAtTime(2.0, scenes, segments, options);
    assert.equal(st.ok, true);
    assert.equal(st.sceneIndex, 0);
    assert.equal(st.phase, 'startOffset');
    assertClose(st.routeClockSec, 0);

    // t = 5.0 (s1 startOffset, remaining 2s) -> routeClock = 0
    st = resolveProjectTimelineAtTime(5.0, scenes, segments, options);
    assert.equal(st.sceneIndex, 1);
    assert.equal(st.phase, 'startOffset');
    assertClose(st.routeClockSec, 0);

    // t = 11.0 (5s into routeActive) -> routeClock = 5s, u_dist = 0.5
    st = resolveProjectTimelineAtTime(11.0, scenes, segments, options);
    assert.equal(st.sceneIndex, 1);
    assert.equal(st.phase, 'routeActive');
    assertClose(st.routeClockSec, 5);
    assertClose(st.routeDistanceProgress, 0.5);
  });

  it('verifies continuity across boundaries, segment-sum = route-duration, and 100% completion', () => {
    const fps = 30;
    const segments = [
      makeSegment('s1', 'a', 'b', 1, 5.0), // clamped to 1/30s
      makeSegment('s2', 'b', 'c', 1500, 1.5), // 10s
      makeSegment('s3', 'c', 'd', 1000, 0.5), // 20s
    ];
    const timings = computeSegmentTimings(segments, 10, fps);
    const sumSegDur = timings.reduce((acc, t) => acc + t.durationSec, 0);
    const scenes = [
      makeScene('sc0', 12, 1, 0), // active 11s (1.5s offset + 9.5s route)
      makeScene('sc1', sumSegDur - 9.5 + 1.0, 0, 1), // 1s holdEnd + remaining route
    ];
    const options = { startOffsetSec: 1.5, basePaceSecPerKm: 10, fps };

    const durRes = computeProjectDuration(scenes, segments, options);
    assert.equal(durRes.ok, true);
    const totalDur = durRes.totalProjectDurationSec;
    const sumSceneDur = scenes.reduce((acc, s) => acc + s.duration, 0);
    assertClose(totalDur, sumSceneDur, 1e-9);

    // Continuity at scene boundary t = 12.0
    const eps = 1e-6;
    const before = resolveProjectTimelineAtTime(12 - eps, scenes, segments, options);
    const after = resolveProjectTimelineAtTime(12 + eps, scenes, segments, options);
    assert.ok(Math.abs(after.routeDistanceProgress - before.routeDistanceProgress) < 1e-5);

    // Monotonicity and full segment coverage
    const totalFrames = Math.ceil(totalDur * fps - 1e-9);
    let prevProg = -1;
    const visited = new Set<number>();
    for (let k = 0; k < totalFrames; k++) {
      const sampleTime = Math.min(totalDur, (k + 0.5) / fps);
      const st = resolveProjectTimelineAtTime(sampleTime, scenes, segments, options);
      assert.ok(st.routeDistanceProgress >= prevProg - 1e-12);
      prevProg = st.routeDistanceProgress;
      if (st.phase === 'routeActive' && st.activeSegmentIndex >= 0) {
        visited.add(st.activeSegmentIndex);
      }
    }
    assert.equal(visited.size, segments.length);

    const end = resolveProjectTimelineAtTime(totalDur, scenes, segments, options);
    assertClose(end.routeClockSec, sumSegDur, 1e-9);
    assertClose(end.routeDistanceProgress, 1.0, 1e-9);
  });

  it('returns explicit error result when basePaceSecPerKm is missing (legacy protection)', () => {
    const scenes = [makeScene('legacy', 10, 0, 0)];
    const res = computeTargetedSceneDurations(scenes, [], [], {
      basePaceSecPerKm: null,
    });
    assert.equal(res.ok, false);
    assert.equal(res.strategy, 'error');
    assert.deepEqual(res.sceneDurations, [10]);
  });
});

describe('routeTiming — legacy single-scene & T_min-aware lazy basePace compatibility', () => {
  it('retains expected timing for single-scene legacy project without mutating scenes', () => {
    const segments = [makeSegment('seg-1', 'a', 'b', 4000)];
    const scenes = [makeScene('legacy-single', 10, 0, 0)];
    const route: Pick<
      CanonicalRoute,
      'basePaceSecPerKm' | 'startOffsetSec' | 'segments' | 'stops'
    > = {
      startOffsetSec: 2,
      segments,
      stops: [],
    };

    const derivedPace = resolveEffectiveBasePaceSecPerKm(route, scenes, 30);
    assertClose(derivedPace!, 2.0);
    const legacyDur = computeProjectDuration(scenes, segments, {
      startOffsetSec: 2,
      basePaceSecPerKm: derivedPace,
      fps: 30,
    });
    assert.equal(legacyDur.ok, true);
    assertClose(legacyDur.totalProjectDurationSec, 10);
    assert.equal(scenes[0].duration, 10);

    // Without basePaceSecPerKm, legacy scene durations are preserved as ok: true
    const rawLegacyDur = computeProjectDuration(scenes, segments, {
      startOffsetSec: 2,
      basePaceSecPerKm: null,
      fps: 30,
    });
    assert.equal(rawLegacyDur.ok, true);
    assertClose(rawLegacyDur.totalProjectDurationSec, 10);
    const rawLegacyState = resolveProjectTimelineAtTime(5, scenes, segments, {
      startOffsetSec: 2,
      basePaceSecPerKm: null,
      fps: 30,
    });
    assert.equal(rawLegacyState.ok, true);
    assertClose(rawLegacyState.totalProjectDurationSec, 10);

    // Read-only legacy wrapper animates 0 -> 1 without mutating route or scenes
    const routeSnap = JSON.stringify(route);
    const scenesSnap = JSON.stringify(scenes);
    const legacyMid = resolveProjectTimelineWithLegacySupport(6.0, route, scenes, 30);
    assert.equal(legacyMid.ok, true);
    assertClose(legacyMid.routeDistanceProgress, 0.5);
    assertClose(legacyMid.totalProjectDurationSec, 10);
    assert.equal(JSON.stringify(route), routeSnap);
    assert.equal(JSON.stringify(scenes), scenesSnap);

    // Zero-distance legacy route uses linear netRouteTime fallback
    const zeroDistRoute = { startOffsetSec: 2, segments: [makeSegment('z', 'a', 'b', 0)], stops: [] };
    const zeroMid = resolveProjectTimelineWithLegacySupport(6.0, zeroDistRoute, scenes, 30);
    assert.equal(zeroMid.ok, true);
    assertClose(zeroMid.routeDistanceProgress, 0.5);
    assertClose(zeroMid.totalProjectDurationSec, 10);
  });

  it('preserves multi-scene legacy holds, startOffsetSec, and durations without mutation', () => {
    // Scene 0: 10s (holdStart 1s, holdEnd 1s, active 8s; 2s offset -> 6s route)
    // Scene 1: 12s (holdStart 0s, holdEnd 2s, active 10s route)
    // Total = 22s, netRouteTime = 16s
    const multiScenes = [makeScene('s0', 10, 1, 1), makeScene('s1', 12, 0, 2)];
    const legacyRoute = {
      startOffsetSec: 2,
      segments: [
        makeSegment('seg1', 'a', 'b', 800),
        makeSegment('seg2', 'b', 'c', 800),
      ],
      stops: [],
    };
    const routeSnap = JSON.stringify(legacyRoute);
    const scenesSnap = JSON.stringify(multiScenes);

    // During holdStart [0, 1) -> 0
    assertClose(
      resolveProjectTimelineWithLegacySupport(0.5, legacyRoute, multiScenes, 30)
        .routeDistanceProgress,
      0
    );
    // During startOffset [1, 3) -> 0
    assertClose(
      resolveProjectTimelineWithLegacySupport(2.5, legacyRoute, multiScenes, 30)
        .routeDistanceProgress,
      0
    );
    // During Scene 0 routeActive [3, 9) -> midpoint t=6 => 3/16
    assertClose(
      resolveProjectTimelineWithLegacySupport(6.0, legacyRoute, multiScenes, 30)
        .routeDistanceProgress,
      3 / 16
    );
    // Before trailing holdEnd at t=20 -> reaches 1.0
    const beforeEndHold = resolveProjectTimelineWithLegacySupport(
      20.0,
      legacyRoute,
      multiScenes,
      30
    );
    assertClose(beforeEndHold.routeDistanceProgress, 1.0);
    // During trailing holdEnd t=21 -> remains 1.0
    const inEndHold = resolveProjectTimelineWithLegacySupport(
      21.0,
      legacyRoute,
      multiScenes,
      30
    );
    assert.equal(inEndHold.phase, 'holdEnd');
    assertClose(inEndHold.routeDistanceProgress, 1.0);
    assertClose(inEndHold.totalProjectDurationSec, 22);

    assert.equal(JSON.stringify(legacyRoute), routeSnap);
    assert.equal(JSON.stringify(multiScenes), scenesSnap);
  });

  it('rejects unsynchronized scene/route combinations explicitly without silently altering any scene', () => {
    const scenes = [makeScene('s0', 10, 0, 0), makeScene('s1', 10, 0, 0)];
    const segments = [makeSegment('seg', 'a', 'b', 3000, 1.0)]; // 30s route vs 20s scenes
    const options = { startOffsetSec: 0, basePaceSecPerKm: 10, fps: 30 };

    const durRes = computeProjectDuration(scenes, segments, options);
    assert.equal(durRes.ok, false);
    assert.ok(durRes.reason);
    assertClose(durRes.totalProjectDurationSec, 20);
    assert.equal(scenes[0].duration, 10);
    assert.equal(scenes[1].duration, 10);

    const timeRes = resolveProjectTimelineAtTime(15, scenes, segments, options);
    assert.equal(timeRes.ok, false);
    assert.ok(timeRes.reason);
    assertClose(timeRes.totalProjectDurationSec, 20);
    assert.equal(timeRes.routeDistanceProgress, 0);
    assert.equal(scenes[1].duration, 10);
  });

  it('accounts for T_min clamping in resolveEffectiveBasePaceSecPerKm', () => {
    const fps = 30;
    const segments = [
      makeSegment('seg-long', 'a', 'b', 100_000, 1.0),
      makeSegment('seg-tiny', 'b', 'c', 1, 1.0),
    ];
    const scenes = [makeScene('legacy', 10, 0, 0)];
    const derivedPace = resolveEffectiveBasePaceSecPerKm(
      { startOffsetSec: 0, segments, stops: [] },
      scenes,
      fps
    );
    assert.ok(derivedPace !== null);
    const legacyTminDur = computeProjectDuration(scenes, segments, {
      startOffsetSec: 0,
      basePaceSecPerKm: derivedPace,
      fps,
    });
    assert.equal(legacyTminDur.ok, true);
    assertClose(legacyTminDur.totalProjectDurationSec, 10, 1e-9);
  });

  it('returns null lazy basePace for zero-distance, over-held, or sub-T_min budgets', () => {
    const normalScenes = [makeScene('s0', 10, 1, 1)];
    assert.equal(
      resolveEffectiveBasePaceSecPerKm(
        { startOffsetSec: 0, segments: [makeSegment('z', 'a', 'b', 0)], stops: [] },
        normalScenes,
        30
      ),
      null
    );

    const overHeld = [makeScene('s0', 4, 2, 2)];
    assert.equal(computeLegacyRouteBudget(overHeld, 0).netRouteTimeSec, 0);
    assert.equal(
      resolveEffectiveBasePaceSecPerKm(
        { startOffsetSec: 0, segments: [makeSegment('s', 'a', 'b', 1000)], stops: [] },
        overHeld,
        30
      ),
      null
    );
  });
});
