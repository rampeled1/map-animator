import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isPlaneTransportMode,
  buildPlaneSegmentPoints,
  shouldHidePlaneSvgRoute,
} from './src/utils/planeRouteMode.ts';
import { buildJourneyWithSegments } from './src/utils/roadRouter.ts';
import { createNewProject } from './src/utils/indexedDbStorage.ts';
import { migrateProjectDefaults } from './src/utils/projectStorage.ts';
import { computeWholeTourFitPadding } from './src/utils/cameraPresetMapper.ts';

console.log('Running Plane mode & Whole Tour default tests...');

// 1. Independence of planeRouteMode.ts from Boat mode
{
  const planeSrc = fs.readFileSync(path.resolve('src/utils/planeRouteMode.ts'), 'utf8');
  assert.ok(!planeSrc.includes('isBoat') && !planeSrc.includes("'boat'") && !planeSrc.includes('"boat"'), 'planeRouteMode.ts must not reference Boat mode');
  assert.ok(isPlaneTransportMode('plane'));
  assert.ok(!isPlaneTransportMode('boat'));
  assert.ok(!isPlaneTransportMode('car'));
}

// 2. Plane route visibility & geometry recalculation
{
  assert.equal(shouldHidePlaneSvgRoute(false), false);
  assert.equal(shouldHidePlaneSvgRoute(undefined), false);
  assert.equal(shouldHidePlaneSvgRoute(true), true);

  const pts1 = buildPlaneSegmentPoints({ lng: 2.35, lat: 48.85 }, { lng: 13.4, lat: 52.52 });
  assert.equal(pts1.length, 80);
  assert.ok(pts1.some((p) => (p.ele || 0) > 0));
  assert.ok(Math.abs(pts1[pts1.length - 1].lng - 13.4) < 1e-6);
  assert.ok(Math.abs(pts1[pts1.length - 1].lat - 52.52) < 1e-6);

  // Recalculation with changed destination updates coordinates cleanly
  const pts2 = buildPlaneSegmentPoints({ lng: 2.35, lat: 48.85 }, { lng: -0.12, lat: 51.5 });
  assert.equal(pts2.length, 80);
  assert.ok(Math.abs(pts2[pts2.length - 1].lng - -0.12) < 1e-6);
  assert.ok(Math.abs(pts2[pts2.length - 1].lat - 51.5) < 1e-6);
}

// 3. buildJourneyWithSegments handles plane and boat independently
{
  const planeJourney = await buildJourneyWithSegments(
    [{ lng: 0, lat: 0 }, { lng: 10, lat: 10 }],
    'plane'
  );
  assert.ok(planeJourney.points.length >= 80);
  assert.ok(planeJourney.points.some((p) => (p.ele || 0) > 0));

  const boatJourney = await buildJourneyWithSegments(
    [{ lng: 0, lat: 0 }, { lng: 10, lat: 10 }],
    'boat'
  );
  assert.ok(boatJourney.points.length >= 60);
  assert.ok(boatJourney.points.every((p) => (p.ele || 0) === 0));
}

// 4. MapViewer uses Plane-specific visibility without hiding Plane SVG route during playback
{
  const mapViewerSrc = fs.readFileSync(path.resolve('src/components/MapViewer.tsx'), 'utf8');
  assert.ok(mapViewerSrc.includes('isPlaneTransportMode('));
  assert.ok(mapViewerSrc.includes('shouldHidePlaneSvgRoute('));
}

// 5. Whole Tour default camera preset for new & migrated projects, preserving explicit selections
{
  const newProj = createNewProject([]);
  assert.equal(newProj.cameraPreset, 'whole_tour');
  assert.equal(newProj.cameraSettings?.preset, 'whole_tour');
  assert.equal(newProj.scenes[0].cameraBlocks[0].kind, 'still');
  assert.equal(newProj.scenes[0].cameraBlocks[0].pitch, 10);

  const migratedUnset = migrateProjectDefaults({ id: 'p1', name: 'Legacy' });
  assert.equal(migratedUnset.cameraPreset, 'whole_tour');
  assert.equal(migratedUnset.cameraSettings?.preset, 'whole_tour');

  const migratedExplicitFlyAlong = migrateProjectDefaults({
    id: 'p2',
    name: 'Explicit Fly Along',
    cameraPreset: 'fly_along',
    cameraSettings: { preset: 'fly_along', smoothness: 0.7 },
  });
  assert.equal(migratedExplicitFlyAlong.cameraPreset, 'fly_along');
  assert.equal(migratedExplicitFlyAlong.cameraSettings?.preset, 'fly_along');

  const migratedExplicitNorth = migrateProjectDefaults({
    id: 'p3',
    name: 'Explicit North Up',
    cameraPreset: 'follow_north_up',
  });
  assert.equal(migratedExplicitNorth.cameraPreset, 'follow_north_up');
}

// 6. Whole Tour framing works for 16:9, 9:16, 1:1
{
  const frames = [
    { x: 50, y: 100, width: 1100, height: 600 }, // 16:9
    { x: 400, y: 40, width: 400, height: 720 },  // 9:16
    { x: 250, y: 50, width: 700, height: 700 },  // 1:1
  ];
  for (const frame of frames) {
    const pad = computeWholeTourFitPadding(1200, 800, frame);
    assert.ok(pad.top > 0 && pad.bottom > 0 && pad.left > 0 && pad.right > 0);
  }
}

console.log('ALL PLANE MODE & WHOLE TOUR DEFAULT TESTS PASSED!');
