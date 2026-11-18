import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPhotoDistanceKm,
  projectPointOntoSegmentsDistanceKm,
} from './photoTimeline.ts';
import {
  clampWholeTourZoomOffset,
  computeSafeWholeTourZoom,
  buildWholeTourFramingKey,
} from './cameraPresetMapper.ts';

describe('Stage 2 — Photos (Cumulative Distance & Label Visibility) and Camera (Whole Route Zoom)', () => {
  it('formats photo route distance concisely in km without extra wording', () => {
    assert.equal(formatPhotoDistanceKm(125.4), '125 km');
    assert.equal(formatPhotoDistanceKm(0), '0 km');
    assert.equal(formatPhotoDistanceKm(-5), '0 km');
  });

  it('projects off-route photos onto nearest segment and handles disconnected multi-segment routes without artificial connecting distance', () => {
    // Segment 1: (0, 0) -> (1, 0) (~111.3 km at equator)
    // Segment 2 (disconnected jump!): (5, 0) -> (6, 0) (~111.3 km)
    const segments = [
      {
        geometry: [
          { lng: 0, lat: 0 },
          { lng: 1, lat: 0 },
        ],
      },
      {
        geometry: [
          { lng: 5, lat: 0 },
          { lng: 6, lat: 0 },
        ],
      },
    ];

    // Photo off-route near midpoint of Segment 2 (lng 5.5, lat 0.01)
    const res = projectPointOntoSegmentsDistanceKm(5.5, 0.01, segments);
    // Total distance should be ~111.2 km (seg 1) + ~55.6 km (half of seg 2) ≈ 166.8 km
    // Crucially, the 4-degree disconnected gap (~445 km) MUST NOT be added!
    assert.ok(res.distanceKm > 160 && res.distanceKm < 175, `Expected ~167 km, got ${res.distanceKm}`);
    assert.equal(res.isAmbiguous, false);
  });

  it('detects ambiguous loop/out-and-back projections and preserves explicit routeDistanceKm when assigned', () => {
    // Out-and-back route: (0,0) -> (0.5,0) and (0.5,0) -> (0,0)
    const segments = [
      {
        geometry: [
          { lng: 0, lat: 0 },
          { lng: 0.5, lat: 0 },
        ],
      },
      {
        geometry: [
          { lng: 0.5, lat: 0 },
          { lng: 0, lat: 0 },
        ],
      },
    ];

    const ambiguousRes = projectPointOntoSegmentsDistanceKm(0.25, 0.0001, segments);
    assert.equal(ambiguousRes.isAmbiguous, true);

    // Explicit assignment (e.g. on return leg at 83 km) must be preserved
    const explicitRes = projectPointOntoSegmentsDistanceKm(0.25, 0.0001, segments, 83.4);
    assert.equal(explicitRes.distanceKm, 83.4);
    assert.equal(explicitRes.isAmbiguous, false);
  });

  it('clamps Whole Route zoom offset to [-4.0, 0.0] and never zooms in beyond safe fitZoom', () => {
    assert.equal(clampWholeTourZoomOffset(undefined), 0);
    assert.equal(clampWholeTourZoomOffset(1.5), 0); // Never > 0
    assert.equal(clampWholeTourZoomOffset(-10), -4.0);
    assert.equal(clampWholeTourZoomOffset(-1.5), -1.5);

    const fitZoom = 10.2;
    assert.equal(computeSafeWholeTourZoom(fitZoom, 0), fitZoom);
    assert.equal(computeSafeWholeTourZoom(fitZoom, 2.0), fitZoom); // Blocked from cropping
    assert.ok(Math.abs(computeSafeWholeTourZoom(fitZoom, -1.5) - 8.7) < 1e-9);
  });

  it('invalidates Whole Tour framing cache key when zoom offset changes', () => {
    const pts = [
      { lng: 10, lat: 45 },
      { lng: 11, lat: 46 },
    ];
    const frame = { x: 0, y: 0, width: 1920, height: 1080 };
    const k0 = buildWholeTourFramingKey(pts, '16:9', frame, 0);
    const k1 = buildWholeTourFramingKey(pts, '16:9', frame, -1.2);
    assert.notEqual(k0, k1);
  });
});
