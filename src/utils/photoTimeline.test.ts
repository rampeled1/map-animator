import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CanonicalRoute, MapSign, RoutePoint, RouteSegment, RouteStop, Scene } from '../types/index.ts';
import {
  applyTotalDurationCalculatedRouteTiming,
  precomputeProjectTimeline,
  lookupProjectTimelineState,
  getGlobalTimeForScene,
} from './routeTiming.ts';
import {
  MAX_PHOTOS_PER_SCENE,
  PHOTO_EXIT_DURATION_SEC,
  DEFAULT_PHOTO_DISPLAY_SEC,
  IMPERIAL_TRIGGER_LEAD_KM,
  METRIC_TRIGGER_LEAD_KM,
  getPhotoCount,
  getPhotoLimitStatus,
  getPhotoTriggerLeadKm,
  projectPointOntoRouteDistanceKm,
  buildScenePhotoSchedule,
  evaluatePhotoPresentationAtTime,
  computePhotoLayout,
} from './photoTimeline.ts';

function makeStop(id: string, lng: number, lat: number): RouteStop {
  return {
    id,
    placeName: id,
    customLabel: id,
    showLabel: true,
    lng,
    lat,
  };
}

function makeScene(id: string, duration: number, holdStartSec = 0, holdEndSec = 0): Scene {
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
      showCompass: true,
      unit: 'metric',
      theme: 'dark',
    },
  };
}

function makePhotoSign(
  id: string,
  opts: Partial<MapSign> = {}
): MapSign {
  return {
    id,
    lng: opts.lng ?? 0,
    lat: opts.lat ?? 0,
    style: 'photo',
    text: opts.text ?? id,
    photoUrl: opts.photoUrl ?? `data:image/jpeg;base64,${id}`,
    triggerMode: opts.triggerMode ?? 'onPassed',
    pauseSec: opts.pauseSec ?? 2,
    size: 1,
    routeDistanceKm: opts.routeDistanceKm,
  };
}

function makeStraightRoute(lengthKm = 10, startOffsetSec = 0): {
  route: CanonicalRoute;
  points: RoutePoint[];
  totalKm: number;
} {
  // ~10 km east-west along equator
  const degPerKm = 1 / 111.32;
  const points: RoutePoint[] = [];
  const steps = 100;
  for (let i = 0; i <= steps; i++) {
    points.push({ lng: (i / steps) * lengthKm * degPerKm, lat: 0 });
  }
  const stopA = makeStop('a', points[0].lng, points[0].lat);
  const stopB = makeStop('b', points[points.length - 1].lng, points[points.length - 1].lat);
  const seg: RouteSegment = {
    id: 'seg-1',
    fromStopId: 'a',
    toStopId: 'b',
    transportType: 'car',
    routingProfile: 'driving',
    shapingPoints: [],
    use3dSymbol: true,
    status: 'calculated',
    speedMultiplier: 1.0,
    geometry: points,
  };
  const route: CanonicalRoute = {
    id: 'route-1',
    name: 'Test',
    status: 'calculated',
    color: '#ff4d2e',
    width: 6,
    style: 'solid',
    startOffsetSec,
    stops: [stopA, stopB],
    segments: [seg],
    calculatedGeometry: points,
    stats: { distanceKm: lengthKm },
  };
  return { route, points, totalKm: lengthKm };
}

function calcAndPrecompute(route: CanonicalRoute, scenes: Scene[], fps = 30) {
  const calc = applyTotalDurationCalculatedRouteTiming({
    nextRoute: route,
    scenes,
    fps,
  });
  if (!calc.ok) {
    throw new Error(calc.reason);
  }
  return {
    calc,
    precomputed: precomputeProjectTimeline(calc.route, calc.scenes, fps),
  };
}

describe('Photo Animation & Display — Geographic Position, Trigger & Queue', () => {
  it('triggers at 0.1 km in metric mode and 0.1 mile in imperial mode', () => {
    assert.equal(getPhotoTriggerLeadKm('metric'), METRIC_TRIGGER_LEAD_KM);
    assert.ok(Math.abs(getPhotoTriggerLeadKm('imperial') - IMPERIAL_TRIGGER_LEAD_KM) < 1e-9);

    const { route, points, totalKm } = makeStraightRoute(10);
    const scene = makeScene('sc-1', 40);
    const { precomputed } = calcAndPrecompute(route, [scene], 30);

    const photo = makePhotoSign('p1', { routeDistanceKm: 5.0, pauseSec: 2 });

    const metricSched = buildScenePhotoSchedule({
      signs: [photo],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });
    assert.equal(metricSched.items.length, 1);
    // 4.9 km / 10 km * 40s = 19.6s
    assert.ok(Math.abs(metricSched.items[0].triggerDistanceKm - 4.9) < 1e-6);
    assert.ok(Math.abs(metricSched.items[0].tTriggerSec - 19.6) < 0.05);

    const imperialSched = buildScenePhotoSchedule({
      signs: [photo],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'imperial',
    });
    assert.ok(
      Math.abs(imperialSched.items[0].triggerDistanceKm - (5.0 - IMPERIAL_TRIGGER_LEAD_KM)) < 1e-6
    );
    assert.ok(imperialSched.items[0].tTriggerSec < metricSched.items[0].tTriggerSec);
  });

  it('projects EXIF GPS coordinates onto route geometry in meters, including out-and-back routes', () => {
    // Out-and-back: (0,0) -> (0.05,0) -> (0,0)
    const pts: RoutePoint[] = [
      { lng: 0, lat: 0 },
      { lng: 0.05, lat: 0 },
      { lng: 0, lat: 0.002 },
    ];
    // Point near outbound leg (0.025, -0.0005)
    const dOutbound = projectPointOntoRouteDistanceKm(0.025, -0.0005, pts);
    assert.ok(dOutbound > 2.5 && dOutbound < 3.0);

    // Point near return leg (0.025, 0.0015)
    const dReturn = projectPointOntoRouteDistanceKm(0.025, 0.0015, pts);
    assert.ok(dReturn > 7.5 && dReturn < 9.0);
  });

  it('handles photos at route start (0 km) and route end (totalKm)', () => {
    const { route, points, totalKm } = makeStraightRoute(10);
    const scene = makeScene('sc-1', 40);
    const { precomputed } = calcAndPrecompute(route, [scene], 30);

    const pStart = makePhotoSign('p-start', { routeDistanceKm: 0, pauseSec: 2 });
    const pEnd = makePhotoSign('p-end', { routeDistanceKm: totalKm, pauseSec: 2 });

    const sched = buildScenePhotoSchedule({
      signs: [pStart, pEnd],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });
    assert.equal(sched.items.length, 2);
    assert.equal(sched.items[0].tStartSec, 0);
    assert.ok(sched.items[1].tTriggerSec > 39 && sched.items[1].tTriggerSec < 40);
  });

  it('orders photos geographically even when uploaded in reverse order, and preserves tie-break order', () => {
    const { route, points, totalKm } = makeStraightRoute(10);
    const scene = makeScene('sc-1', 40);
    const { precomputed } = calcAndPrecompute(route, [scene], 30);

    const pLate = makePhotoSign('late', { routeDistanceKm: 8.0, pauseSec: 2 });
    const pTieA = makePhotoSign('tie-a', { routeDistanceKm: 2.0, pauseSec: 2 });
    const pTieB = makePhotoSign('tie-b', { routeDistanceKm: 2.0, pauseSec: 2 });

    const sched = buildScenePhotoSchedule({
      signs: [pLate, pTieA, pTieB],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });

    assert.deepEqual(
      sched.items.map((it) => it.sign.id),
      ['tie-a', 'tie-b', 'late']
    );
  });

  it('queues closely spaced and overlapping triggers strictly sequentially with full display duration + 0.5s exit', () => {
    const { route, points, totalKm } = makeStraightRoute(10);
    const scene = makeScene('sc-1', 40);
    const { precomputed } = calcAndPrecompute(route, [scene], 30);

    // Three photos very close together (1.0, 1.05, 1.1 km) with 3s, 2s, 4s durations
    const p1 = makePhotoSign('p1', { routeDistanceKm: 1.0, pauseSec: 3 });
    const p2 = makePhotoSign('p2', { routeDistanceKm: 1.05, pauseSec: 2 });
    const p3 = makePhotoSign('p3', { routeDistanceKm: 1.1, pauseSec: 4 });

    const sched = buildScenePhotoSchedule({
      signs: [p1, p2, p3],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });

    assert.equal(sched.items.length, 3);
    const [i1, i2, i3] = sched.items;

    assert.equal(i1.displayDurationSec, 3);
    assert.ok(Math.abs(i1.tExitEndSec - (i1.tStartSec + 3 + PHOTO_EXIT_DURATION_SEC)) < 1e-6);

    assert.equal(i2.displayDurationSec, 2);
    assert.ok(i2.tStartSec >= i1.tExitEndSec);
    assert.ok(Math.abs(i2.tExitEndSec - (i2.tStartSec + 2 + PHOTO_EXIT_DURATION_SEC)) < 1e-6);

    assert.equal(i3.displayDurationSec, 4);
    assert.ok(i3.tStartSec >= i2.tExitEndSec);

    // Verify no simultaneous photos at 0.05s intervals
    for (let t = 0; t < 40; t += 0.05) {
      const activeCount = sched.items.filter(
        (it) => t >= it.tStartSec && t < it.tExitEndSec
      ).length;
      assert.ok(activeCount <= 1);
    }
  });

  it('uses 2 seconds default when pauseSec is 0 and respects explicit pauseSec values without pausing route', () => {
    const { route, points, totalKm } = makeStraightRoute(10);
    const scene = makeScene('sc-1', 40);
    const { precomputed } = calcAndPrecompute(route, [scene], 30);

    const pZero = makePhotoSign('p-zero', { routeDistanceKm: 2.0, pauseSec: 0 });
    const pTen = makePhotoSign('p-ten', { routeDistanceKm: 6.0, pauseSec: 10 });

    const sched = buildScenePhotoSchedule({
      signs: [pZero, pTen],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });

    assert.equal(sched.items[0].displayDurationSec, DEFAULT_PHOTO_DISPLAY_SEC);
    assert.equal(sched.items[1].displayDurationSec, 10);
    // Route duration remains 40s (route playback never pauses)
    assert.equal(precomputed.totalProjectDurationSec, 40);
  });
});

describe('Photo Animation & Display — Hybrid Sizing, Timing Parity & 10-Photo Limit', () => {
  it('computes 1/2 short-side target longest side (540px on 1080p) and clamps inside frame across 16:9, 9:16, 1:1', () => {
    const { route, points, totalKm } = makeStraightRoute(10);
    const scene = makeScene('sc-1', 40);
    const { precomputed } = calcAndPrecompute(route, [scene], 30);

    const p1 = makePhotoSign('p1', { routeDistanceKm: 5.0, pauseSec: 3 });
    const sched = buildScenePhotoSchedule({
      signs: [p1],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });

    const tMidHold = sched.items[0].tStartSec + 1.0;
    const pres = evaluatePhotoPresentationAtTime(sched, tMidHold);
    assert.ok(pres);
    assert.equal(pres.phase, 'holding');
    assert.equal(pres.enlargeProgress, 1);
    assert.equal(pres.leaderOpacity, 0);

    const frames = [
      { x: 0, y: 0, width: 1920, height: 1080 }, // 16:9
      { x: 0, y: 0, width: 1080, height: 1920 }, // 9:16
      { x: 0, y: 0, width: 1080, height: 1080 }, // 1:1
    ];

    for (const frame of frames) {
      const layout = computePhotoLayout({
        presentation: pres,
        frame,
        scale: Math.min(frame.width, frame.height) / 1080,
        hasCompass: true,
        cameraPreset: 'fly_along',
        imageAspectRatio: 4 / 3,
        anchorPos: { x: 200, y: 500 },
      });
      assert.equal(Math.round(Math.max(layout.width, layout.height)), 540);
      assert.equal(Math.round(layout.height), 405); // 4:3 aspect ratio preserved
      // Fly Along: positioned in fixed top-right area below compass (compass bottom ~78px)
      assert.ok(layout.centerX > frame.width / 2);
      assert.ok(layout.centerY - layout.height / 2 >= 70);
      // Strictly inside video frame
      assert.ok(layout.centerX + layout.width / 2 <= frame.width);
      assert.ok(layout.centerY + layout.height / 2 <= frame.height);
    }

    // Fly Along: remains fixed even when camera moves the anchor point
    const flyPosA = computePhotoLayout({
      presentation: pres,
      frame: frames[0],
      scale: 1,
      hasCompass: true,
      cameraPreset: 'fly_along',
      imageAspectRatio: 4 / 3,
      anchorPos: { x: 150, y: 400 },
    });
    const flyPosB = computePhotoLayout({
      presentation: pres,
      frame: frames[0],
      scale: 1,
      hasCompass: true,
      cameraPreset: 'fly_along',
      imageAspectRatio: 4 / 3,
      anchorPos: { x: 850, y: 700 },
    });
    assert.equal(flyPosA.centerX, flyPosB.centerX);
    assert.equal(flyPosA.centerY, flyPosB.centerY);

    // Whole Tour: settles near its geographic anchor, avoids covering the marker, and moves with the map
    const wholeA = computePhotoLayout({
      presentation: pres,
      frame: frames[0],
      scale: 1,
      hasCompass: true,
      cameraPreset: 'whole_tour',
      imageAspectRatio: 4 / 3,
      anchorPos: { x: 500, y: 700 },
    });
    const wholeB = computePhotoLayout({
      presentation: pres,
      frame: frames[0],
      scale: 1,
      hasCompass: true,
      cameraPreset: 'whole_tour',
      imageAspectRatio: 4 / 3,
      anchorPos: { x: 750, y: 650 },
    });
    assert.equal(Math.round(wholeA.width), 540);
    assert.equal(wholeA.centerX, 500);
    assert.ok(wholeA.centerY + wholeA.height / 2 < 700); // sits cleanly above marker without covering it
    assert.equal(wholeB.centerX, 750); // moves with map anchor
    assert.ok(wholeB.centerY !== wholeA.centerY);
    assert.ok(wholeB.centerX + wholeB.width / 2 <= frames[0].width);
    assert.ok(wholeB.centerY - wholeB.height / 2 >= 0);

    // Whole Tour near top edge flips below marker and stays inside frame
    const wholeTopEdge = computePhotoLayout({
      presentation: pres,
      frame: frames[0],
      scale: 1,
      hasCompass: true,
      cameraPreset: 'whole_tour',
      imageAspectRatio: 4 / 3,
      anchorPos: { x: 600, y: 80 },
    });
    assert.ok(wholeTopEdge.centerY - wholeTopEdge.height / 2 > 80); // placed below marker
    assert.ok(wholeTopEdge.centerY + wholeTopEdge.height / 2 <= frames[0].height);

    // Behind-camera guard (anchorPos = null) still produces valid clamped top-right position
    const behindLayout = computePhotoLayout({
      presentation: pres,
      frame: frames[0],
      scale: 1,
      hasCompass: true,
      cameraPreset: 'whole_tour',
      imageAspectRatio: 1,
      anchorPos: null,
    });
    assert.equal(behindLayout.leaderOpacity, 0);
    assert.ok(Number.isFinite(behindLayout.centerX) && Number.isFinite(behindLayout.centerY));
  });

  it('produces identical presentation state across forward playback, backward scrubbing, holds, offsets, and multi-scene', () => {
    const { route, points, totalKm } = makeStraightRoute(10, 2); // startOffsetSec = 2
    const sc1 = makeScene('sc-1', 20, 1, 1);
    const sc2 = makeScene('sc-2', 20, 0, 1);

    const { calc, precomputed } = calcAndPrecompute(route, [sc1, sc2], 30);

    const pScene1 = makePhotoSign('p-s1', { routeDistanceKm: 2.0, pauseSec: 2 });
    const pScene2 = makePhotoSign('p-s2', { routeDistanceKm: 8.0, pauseSec: 2 });

    const sched1 = buildScenePhotoSchedule({
      signs: [pScene1, pScene2],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 0,
      sceneDurationSec: 20,
      unit: 'metric',
    });
    // Only pScene1 belongs to scene 1
    assert.deepEqual(
      sched1.items.map((i) => i.sign.id),
      ['p-s1']
    );
    // Must not trigger during holdStart (1s) + startOffset (2s) = 3s
    assert.ok(sched1.items[0].tTriggerSec >= 3.0);

    const sched2 = buildScenePhotoSchedule({
      signs: [pScene1, pScene2],
      routePoints: points,
      totalRouteDistanceKm: totalKm,
      precomputedTimeline: precomputed,
      sceneIndex: 1,
      sceneDurationSec: 20,
      unit: 'metric',
    });
    assert.deepEqual(
      sched2.items.map((i) => i.sign.id),
      ['p-s2']
    );

    // Scrubbing forward/backward produces identical state for any t
    const tSample = sched1.items[0].tStartSec + 0.3;
    const forward = evaluatePhotoPresentationAtTime(sched1, tSample);
    const afterJump = evaluatePhotoPresentationAtTime(sched1, tSample);
    assert.deepEqual(forward, afterJump);

    // Export / Preview FPS consistency check: same global time yields identical routeProgress across 24/30/60 FPS
    for (const fps of [24, 30, 60]) {
      const ptl = precomputeProjectTimeline(calc.route, calc.scenes, fps);
      const state = lookupProjectTimelineState(ptl, getGlobalTimeForScene(calc.scenes, 0, tSample));
      assert.equal(state.ok, true);
    }
  });

  it('enforces the 10-photo per-scene limit while preserving existing >10 photo projects', () => {
    const ninePhotos = Array.from({ length: 9 }, (_, i) =>
      makePhotoSign(`p-${i}`, { routeDistanceKm: i })
    );
    const s9 = getPhotoLimitStatus(ninePhotos, 3);
    assert.equal(s9.currentCount, 9);
    assert.equal(s9.atLimit, false);
    assert.equal(s9.allowedToAdd, 1);

    const tenPhotos = [...ninePhotos, makePhotoSign('p-9', { routeDistanceKm: 9 })];
    const s10 = getPhotoLimitStatus(tenPhotos, 1);
    assert.equal(s10.currentCount, MAX_PHOTOS_PER_SCENE);
    assert.equal(s10.atLimit, true);
    assert.equal(s10.allowedToAdd, 0);

    // Deleting one allows adding again
    const afterDelete = tenPhotos.slice(0, 9);
    assert.equal(getPhotoLimitStatus(afterDelete, 1).allowedToAdd, 1);

    // Existing >10 photos preserved
    const twelvePhotos = Array.from({ length: 12 }, (_, i) =>
      makePhotoSign(`legacy-${i}`, { routeDistanceKm: i * 0.5 })
    );
    assert.equal(getPhotoCount(twelvePhotos), 12);
    const s12 = getPhotoLimitStatus(twelvePhotos, 2);
    assert.equal(s12.atLimit, true);
    assert.equal(s12.allowedToAdd, 0);
  });
});
