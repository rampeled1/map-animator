import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { simplifyPolyline, chaikinSmooth } from './routeSmoothing.ts';
import {
  buildFreeModeSegmentPoints,
  buildJourneyWithSegments,
  concatenateSegmentGeometries,
  finalizeCanonicalFreeModeSegments,
} from './roadRouter.ts';
import {
  buildStopLabelDescriptors,
  computeClampedLabelOffsetX,
  wrapStopLabelLines,
} from './stopLabels.ts';
import {
  preserveSegmentSettings,
  updateSegmentCreationModeByEndpointPair,
  updateSegmentTransportByEndpointPair,
  applyTotalDurationCalculatedRouteTiming,
} from './routeTiming.ts';
import type { CanonicalRoute, RouteSegment, RouteStop, Scene } from '../types/index.ts';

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

function makeSegment(
  id: string,
  fromStopId: string,
  toStopId: string,
  overrides: Partial<RouteSegment> = {}
): RouteSegment {
  return {
    id,
    fromStopId,
    toStopId,
    transportType: 'car',
    routingProfile: 'driving',
    shapingPoints: [],
    use3dSymbol: true,
    status: 'stale',
    speedMultiplier: 1,
    geometry: [],
    ...overrides,
  };
}

describe('Free Mode — RDP Simplification & Chaikin Smoothing', () => {
  it('simplifyPolyline preserves exact endpoints and corners while removing collinear noise', () => {
    const raw = [
      { lng: 10.0, lat: 45.0 },
      { lng: 10.005, lat: 45.00001 }, // collinear noise
      { lng: 10.01, lat: 45.00002 }, // collinear noise
      { lng: 10.02, lat: 45.0 },
      { lng: 10.02, lat: 45.02 }, // sharp 90-deg corner (~2.2 km north)
      { lng: 10.03, lat: 45.02001 }, // collinear noise
      { lng: 10.04, lat: 45.02 },
    ];

    const simplified = simplifyPolyline(raw, 25);
    assert.deepEqual(simplified[0], raw[0]);
    assert.deepEqual(simplified[simplified.length - 1], raw[raw.length - 1]);
    assert.ok(simplified.length < raw.length, 'should remove redundant collinear points');
    assert.ok(
      simplified.some((p) => Math.abs(p.lng - 10.02) < 1e-6 && Math.abs(p.lat - 45.02) < 1e-6),
      'must preserve the 90-degree turn'
    );
  });

  it('chaikinSmooth preserves exact start and end coordinates', () => {
    const pts = [
      { lng: 2.3522, lat: 48.8566, sharpCorner: true },
      { lng: 2.4, lat: 48.9 },
      { lng: 2.5, lat: 48.88 },
      { lng: 2.6, lat: 48.92, sharpCorner: true },
    ];
    const smoothed = chaikinSmooth(pts, 2);
    assert.equal(smoothed[0].lng, pts[0].lng);
    assert.equal(smoothed[0].lat, pts[0].lat);
    assert.equal(smoothed[smoothed.length - 1].lng, pts[pts.length - 1].lng);
    assert.equal(smoothed[smoothed.length - 1].lat, pts[pts.length - 1].lat);
  });
});

describe('Free Mode — Segment Geometry, Locked Endpoints & Transport Elevation', () => {
  it('locks start and end coordinates exactly while smoothing and densifying shapingPoints', () => {
    const start = { lng: 49.8671, lat: 40.4093 };
    const end = { lng: 48.1051, lat: 41.2981 };
    const shaping = [
      { lng: 49.2, lat: 40.8 },
      { lng: 48.6, lat: 41.1 },
    ];

    const pts = buildFreeModeSegmentPoints(start, end, shaping, 'walking');
    assert.ok(pts.length > 10, 'should densify smooth curve for animation');
    assert.equal(pts[0].lng, start.lng);
    assert.equal(pts[0].lat, start.lat);
    assert.equal(pts[pts.length - 1].lng, end.lng);
    assert.equal(pts[pts.length - 1].lat, end.lat);
    assert.ok(pts.every((p) => (p.ele ?? 0) === 0), 'ground transport should have ele=0');
  });

  it('applies flight altitude arc on manually drawn Airplane Free Mode routes', () => {
    const start = { lng: -73.9857, lat: 40.7484 };
    const end = { lng: -71.0589, lat: 42.3601 };
    const shaping = [{ lng: -72.5, lat: 41.8 }];

    const pts = buildFreeModeSegmentPoints(start, end, shaping, 'plane');
    assert.equal(pts[0].lng, start.lng);
    assert.equal(pts[0].lat, start.lat);
    assert.equal(pts[0].ele, 0);
    assert.equal(pts[pts.length - 1].lng, end.lng);
    assert.equal(pts[pts.length - 1].lat, end.lat);
    assert.equal(pts[pts.length - 1].ele, 0);

    const mid = pts[Math.floor(pts.length / 2)];
    assert.ok((mid.ele || 0) > 4000, 'mid-flight should have positive cruise elevation');
  });
});

describe('Free Mode — Separation of Transport & Creation Method + Mixed Journeys', () => {
  it('changing transport preserves creationMode=free and shapingPoints; omitted creationMode defaults to auto', () => {
    const shaping = [{ id: 'sp-1', lng: 11.5, lat: 48.2 }];
    const initial: RouteSegment[] = [
      makeSegment('seg-1', 's1', 's2', {
        transportType: 'car',
        routingProfile: 'driving',
        creationMode: 'free',
        shapingPoints: shaping,
      }),
      makeSegment('seg-2', 's2', 's3', {
        transportType: 'boat',
        routingProfile: 'direct',
        // creationMode omitted -> legacy/auto behavior
      }),
    ];

    // Switch seg-1 from Car (Free) -> Airplane (Free)
    const afterTransport = updateSegmentTransportByEndpointPair(initial, 's1', 's2', 'plane');
    assert.equal(afterTransport.ok, true);
    if (!afterTransport.ok) return;
    assert.equal(afterTransport.segments[0].transportType, 'plane');
    assert.equal(afterTransport.segments[0].creationMode, 'free');
    assert.deepEqual(afterTransport.segments[0].shapingPoints, shaping);

    // seg-2 remains auto Boat (routingProfile: 'direct', creationMode: undefined)
    assert.equal(afterTransport.segments[1].transportType, 'boat');
    assert.equal(afterTransport.segments[1].routingProfile, 'direct');
    assert.equal(afterTransport.segments[1].creationMode, undefined);

    // Explicitly switch seg-1 back to Auto
    const afterMode = updateSegmentCreationModeByEndpointPair(
      afterTransport.segments,
      's1',
      's2',
      'auto'
    );
    assert.equal(afterMode.ok, true);
    if (!afterMode.ok) return;
    assert.equal(afterMode.segments[0].creationMode, 'auto');
    assert.equal(afterMode.segments[0].transportType, 'plane');

    // preserveSegmentSettings retains creationMode & shapingPoints across recalculation skeletons
    const skeletons = [
      makeSegment('new-1', 's1', 's2'),
      makeSegment('new-2', 's2', 's3'),
    ];
    const preserved = preserveSegmentSettings(afterTransport.segments, skeletons);
    assert.equal(preserved.ok, true);
    if (!preserved.ok) return;
    assert.equal(preserved.segments[0].creationMode, 'free');
    assert.deepEqual(preserved.segments[0].shapingPoints, shaping);
    assert.equal(preserved.segments[1].creationMode, undefined);
  });

  it('builds mixed Airplane (Free) -> Boat (Free) -> Train (Auto) journey with seamless shared stop boundaries', async () => {
    const stops = [
      makeStop('s1', 0.0, 51.5),
      makeStop('s2', 1.0, 51.0),
      makeStop('s3', 2.0, 51.2),
      makeStop('s4', 3.0, 51.5),
    ];

    const res = await buildJourneyWithSegments(
      stops,
      ['plane', 'boat', 'train'],
      [
        {
          transportType: 'plane',
          creationMode: 'free',
          shapingPoints: [{ lng: 0.5, lat: 51.4 }],
        },
        {
          transportType: 'boat',
          creationMode: 'free',
          shapingPoints: [{ lng: 1.5, lat: 50.9 }],
        },
        {
          transportType: 'train',
          creationMode: 'auto',
          shapingPoints: [],
        },
      ]
    );

    assert.equal(res.segmentGeometries.length, 3);
    // Segment 0 end === Stop 1 === Segment 1 start
    const seg0 = res.segmentGeometries[0];
    const seg1 = res.segmentGeometries[1];
    const seg2 = res.segmentGeometries[2];

    assert.equal(seg0[0].lng, stops[0].lng);
    assert.equal(seg0[0].lat, stops[0].lat);
    assert.equal(seg0[seg0.length - 1].lng, stops[1].lng);
    assert.equal(seg0[seg0.length - 1].lat, stops[1].lat);

    assert.equal(seg1[0].lng, stops[1].lng);
    assert.equal(seg1[0].lat, stops[1].lat);
    assert.equal(seg1[seg1.length - 1].lng, stops[2].lng);
    assert.equal(seg1[seg1.length - 1].lat, stops[2].lat);

    assert.equal(seg2[0].lng, stops[2].lng);
    assert.equal(seg2[0].lat, stops[2].lat);
    assert.equal(seg2[seg2.length - 1].lng, stops[3].lng);
    assert.equal(seg2[seg2.length - 1].lat, stops[3].lat);

    // Concatenation deduplicates shared boundaries cleanly
    const concat = concatenateSegmentGeometries(res.segmentGeometries);
    assert.equal(concat.length, res.points.length);

    // Timing compatibility check
    const canonical: CanonicalRoute = {
      id: 'route-1',
      name: 'Mixed',
      status: 'calculated',
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      stops,
      segments: [
        makeSegment('seg-1', 's1', 's2', {
          transportType: 'plane',
          routingProfile: 'direct',
          creationMode: 'free',
          shapingPoints: [{ id: 'sp-1', lng: 0.5, lat: 51.4 }],
          geometry: seg0,
          status: 'calculated',
        }),
        makeSegment('seg-2', 's2', 's3', {
          transportType: 'boat',
          routingProfile: 'direct',
          creationMode: 'free',
          shapingPoints: [{ id: 'sp-2', lng: 1.5, lat: 50.9 }],
          geometry: seg1,
          status: 'calculated',
        }),
        makeSegment('seg-3', 's3', 's4', {
          transportType: 'train',
          routingProfile: 'direct',
          creationMode: 'auto',
          geometry: seg2,
          status: 'calculated',
        }),
      ],
      calculatedGeometry: res.points,
    };

    const scene: Scene = {
      id: 'scene-1',
      name: 'Scene 1',
      duration: 40,
      holdStartSec: 0,
      holdEndSec: 0,
      mapThemeId: 'voyager',
      cameraBlocks: [],
      signs: [],
      overlays: {
        title: '',
        subtitle: '',
        showDistance: true,
        showAltitude: false,
        showClimbDescent: false,
        showSpeed: false,
        showCompass: false,
        showElevationProfile: false,
        unit: 'metric',
        theme: 'dark',
      },
    };

    const timing = applyTotalDurationCalculatedRouteTiming({
      nextRoute: canonical,
      scenes: [scene],
      fps: 30,
    });
    assert.equal(timing.ok, true);
    if (!timing.ok) return;
    assert.ok((timing.route.basePaceSecPerKm || 0) > 0);
    assert.equal(timing.route.segments[0].creationMode, 'free');
    assert.equal(timing.route.segments[1].creationMode, 'free');
    assert.equal(timing.route.segments[2].creationMode, 'auto');
  });

  it('finalizeCanonicalFreeModeSegments computes non-zero segment and total distance without double-counting shared stops', () => {
    const stops = [
      makeStop('start', 0.0, 51.5),
      makeStop('stop-1', 0.5, 51.5),
      makeStop('dest', 1.0, 51.5),
    ];
    const autoSegGeom = buildFreeModeSegmentPoints(stops[1], stops[2], [], 'train');
    const canonical: CanonicalRoute = {
      id: 'route-finalize',
      name: 'Finalize Test',
      status: 'stale',
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      stops,
      segments: [
        makeSegment('seg-0', 'start', 'stop-1', {
          transportType: 'car',
          creationMode: 'free',
          shapingPoints: [{ id: 'sp-1', lng: 0.25, lat: 51.6 }],
          geometry: [],
          status: 'stale',
        }),
        makeSegment('seg-1', 'stop-1', 'dest', {
          transportType: 'train',
          creationMode: 'auto',
          geometry: autoSegGeom,
          status: 'calculated',
        }),
      ],
      calculatedGeometry: [],
    };

    const res = finalizeCanonicalFreeModeSegments(canonical);
    assert.equal(res.allReady, true);
    assert.equal(res.hasMissingAutoSegments, false);
    assert.equal(res.route.status, 'calculated');
    assert.ok((res.route.stats?.distanceKm || 0) > 60, 'total distance must be > 0 km');
    assert.ok((res.route.segments[0].distanceMeters || 0) > 30000);
    assert.ok((res.route.segments[1].distanceMeters || 0) > 30000);

    // Ensure shared boundary stop is not duplicated in calculatedGeometry
    const boundaryCount = res.route.calculatedGeometry.filter(
      (p) => Math.abs(p.lng - stops[1].lng) < 1e-7 && Math.abs(p.lat - stops[1].lat) < 1e-7
    ).length;
    assert.equal(boundaryCount, 1, 'shared stop must appear exactly once in concatenated geometry');
  });

  it('computes accurate total distance for 1-segment Free Mode (Start -> Destination) and updates after editing shapingPoints', () => {
    const stops = [makeStop('start', 0.0, 51.5), makeStop('dest', 1.0, 51.5)];
    const initial: CanonicalRoute = {
      id: 'r-2stop',
      name: '2-Stop Free',
      status: 'stale',
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      stops,
      segments: [
        makeSegment('seg-0', 'start', 'dest', {
          transportType: 'car',
          creationMode: 'free',
          shapingPoints: [],
          geometry: [],
        }),
      ],
      calculatedGeometry: [],
    };

    const straightRes = finalizeCanonicalFreeModeSegments(initial);
    assert.equal(straightRes.allReady, true);
    const straightKm = straightRes.route.stats?.distanceKm || 0;
    assert.ok(straightKm > 60 && straightKm < 80, `expected ~69 km straight, got ${straightKm}`);

    // Add a northern detour shaping point -> distance must increase
    const withDetour: CanonicalRoute = {
      ...straightRes.route,
      segments: [
        {
          ...straightRes.route.segments[0],
          shapingPoints: [{ id: 'sp-detour', lng: 0.5, lat: 52.2 }],
        },
      ],
    };
    const detourRes = finalizeCanonicalFreeModeSegments(withDetour);
    const detourKm = detourRes.route.stats?.distanceKm || 0;
    assert.ok(detourKm > straightKm + 40, `detour (${detourKm} km) must exceed straight (${straightKm} km)`);
  });

  it('computes accurate total distance for 3-segment Auto + Free Mode + Auto without double-counting shared stops', () => {
    const stops = [
      makeStop('start', 0.0, 51.5),
      makeStop('stop-1', 0.5, 51.5),
      makeStop('stop-2', 1.0, 51.5),
      makeStop('dest', 1.5, 51.5),
    ];
    const auto0 = buildFreeModeSegmentPoints(stops[0], stops[1], [], 'train');
    const auto2 = buildFreeModeSegmentPoints(stops[2], stops[3], [], 'train');

    const canonical: CanonicalRoute = {
      id: 'r-3seg',
      name: 'Auto + Free + Auto',
      status: 'stale',
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      stops,
      segments: [
        makeSegment('seg-0', 'start', 'stop-1', {
          transportType: 'train',
          creationMode: 'auto',
          geometry: auto0,
          status: 'calculated',
        }),
        makeSegment('seg-1', 'stop-1', 'stop-2', {
          transportType: 'walking',
          creationMode: 'free',
          shapingPoints: [{ id: 'sp-mid', lng: 0.75, lat: 51.8 }],
          geometry: [],
          status: 'stale',
        }),
        makeSegment('seg-2', 'stop-2', 'dest', {
          transportType: 'train',
          creationMode: 'auto',
          geometry: auto2,
          status: 'calculated',
        }),
      ],
      calculatedGeometry: [],
    };

    const res = finalizeCanonicalFreeModeSegments(canonical);
    assert.equal(res.allReady, true);
    assert.equal(res.route.status, 'calculated');
    const sumSegKm =
      ((res.route.segments[0].distanceMeters || 0) +
        (res.route.segments[1].distanceMeters || 0) +
        (res.route.segments[2].distanceMeters || 0)) /
      1000;
    const totalKm = res.route.stats?.distanceKm || 0;
    assert.ok(Math.abs(totalKm - sumSegKm) < 0.2, `totalKm (${totalKm}) should match sum of segments (${sumSegKm})`);
  });
});

describe('Stop Labels — Descriptors & Frame Boundary Clamping', () => {
  it('builds Start, intermediate Stop, and Destination descriptors and respects showLabel=false', () => {
    const stops: RouteStop[] = [
      { id: 's1', placeName: 'Paris', customLabel: 'Paris', showLabel: true, lng: 2.35, lat: 48.85 },
      { id: 's2', placeName: 'Lyon', customLabel: '', showLabel: false, lng: 4.83, lat: 45.76 },
      { id: 's3', placeName: 'Nice', customLabel: 'Nice', showLabel: true, lng: 7.26, lat: 43.71 },
    ];
    const descs = buildStopLabelDescriptors(stops);
    assert.equal(descs.length, 3);
    assert.equal(descs[0].pinColor, '#10b981');
    assert.equal(descs[0].label, 'Paris');
    assert.equal(descs[1].pinColor, '#0284c7');
    assert.equal(descs[1].label, '');
    assert.equal(descs[2].pinColor, '#f97316');
    assert.equal(descs[2].label, 'Nice');
  });

  it('clamps stop label pill horizontal offset inside frame bounds to avoid edge clipping', () => {
    const frame = { x: 0, y: 0, width: 1920, height: 1080 };
    const pillWidth = 120;
    // Near left edge (anchorX = 10 -> halfW = 60 would clip to -50 without clamp)
    const leftDx = computeClampedLabelOffsetX(10, pillWidth, frame);
    assert.ok(10 + leftDx - pillWidth / 2 >= 8);
    // Near right edge (anchorX = 1910)
    const rightDx = computeClampedLabelOffsetX(1910, pillWidth, frame);
    assert.ok(1910 + rightDx + pillWidth / 2 <= 1920 - 8);
    // Centered (anchorX = 960 -> no shift needed)
    assert.equal(computeClampedLabelOffsetX(960, pillWidth, frame), 0);
  });

  it('keeps short stop labels on 1 line and wraps long stop labels into 2 balanced lines', () => {
    const shortLines = wrapStopLabelLines('Baku, Azerbaijan');
    assert.deepEqual(shortLines, ['Baku, Azerbaijan']);

    const longName = 'Heydar Aliyev International Airport (GYD)';
    const longLines = wrapStopLabelLines(longName);
    assert.equal(longLines.length, 2);
    assert.equal(longLines.join(' '), longName);

    const descs = buildStopLabelDescriptors([
      { id: 's1', placeName: 'Baku', customLabel: 'Baku', showLabel: true, lng: 49.86, lat: 40.4 },
      { id: 's2', placeName: longName, customLabel: longName, showLabel: true, lng: 50.05, lat: 40.46 },
    ]);
    assert.equal(descs[0].lines.length, 1);
    assert.equal(descs[0].pillHeight, 20);
    assert.equal(descs[1].lines.length, 2);
    assert.equal(descs[1].pillHeight, 34);
    assert.ok(descs[1].pillWidth < longName.length * 6.5 + 16, '2-line pill must be narrower than 1-line pill');
  });
});
