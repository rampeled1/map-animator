import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateRouteStops, resolveStaticRouteProgress } from './src/utils/routeValidation.ts';
import {
  clearNotifications,
  dismissNotification,
  getNotificationsSnapshot,
  notify,
} from './src/utils/notificationStore.ts';
import { createNewProject } from './src/utils/indexedDbStorage.ts';

console.log('Running targeted bug fix tests...');

// 1. Missing start destination
{
  const res = validateRouteStops([
    { id: 'stop-start', query: '   ', selectedPlace: null },
    { id: 'stop-end', query: 'Lyon, France', selectedPlace: { lng: 4.8357, lat: 45.764, name: 'Lyon' } },
  ]);
  assert.equal(res.valid, false);
  assert.equal(res.missingStart, true);
  assert.equal(res.missingFinish, false);
  assert.match(res.message || '', /Start destination is required/i);
}

// 2. Missing finish destination
{
  const res = validateRouteStops([
    { id: 'stop-start', query: 'Paris, France', selectedPlace: { lng: 2.3522, lat: 48.8566, name: 'Paris' } },
    { id: 'stop-end', query: '', selectedPlace: null },
  ]);
  assert.equal(res.valid, false);
  assert.equal(res.missingStart, false);
  assert.equal(res.missingFinish, true);
  assert.match(res.message || '', /Finish destination is required/i);
}

// 3. New project validation (both start and finish missing, empty intermediate, and valid recovery)
{
  const newProj = createNewProject([]);
  assert.equal(newProj.schemaVersion, 2);
  assert.equal(newProj.routes[0].stops.length, 0);

  const bothMissing = validateRouteStops([
    { id: 'stop-start', query: '', selectedPlace: null },
    { id: 'stop-end', query: '', selectedPlace: null },
  ]);
  assert.equal(bothMissing.valid, false);
  assert.equal(bothMissing.missingStart, true);
  assert.equal(bothMissing.missingFinish, true);
  assert.match(bothMissing.message || '', /Start and finish destinations are required/i);

  const emptyMid = validateRouteStops([
    { id: 'stop-start', query: 'Paris', selectedPlace: null },
    { id: 'stop-mid', query: '  ', selectedPlace: null },
    { id: 'stop-end', query: 'Lyon', selectedPlace: null },
  ]);
  assert.equal(emptyMid.valid, false);
  assert.deepEqual(emptyMid.missingIntermediateIndices, [1]);
  assert.match(emptyMid.message || '', /Stop #2 is empty/i);

  const valid = validateRouteStops([
    { id: 'stop-start', query: 'Paris', selectedPlace: null },
    { id: 'stop-end', query: 'Lyon', selectedPlace: null },
  ]);
  assert.equal(valid.valid, true);
  assert.equal(valid.message, null);
}

// 4. RouteEditorPanel source checks: validation before calculation, no prevStop fallback on empty query, index-aligned slots
{
  const routePanelSrc = fs.readFileSync(
    path.resolve('src/components/RouteEditorPanel.tsx'),
    'utf8'
  );
  assert.ok(routePanelSrc.includes('validateRouteStops(stops)'));
  assert.ok(routePanelSrc.includes('resolvedSlots'));
  assert.ok(routePanelSrc.includes('prevStop.placeName === trimmedQuery || prevStop.customLabel === trimmedQuery'));
  assert.ok(routePanelSrc.includes('routeValidationNotifIdRef'));
}

// 5. Plan mode route visibility (separated from playback progress)
{
  // In Plan/Route mode when Quick Preview is idle, static route path uses progress=1 regardless of playbackProgress
  assert.equal(resolveStaticRouteProgress('route', false, 0), 1);
  assert.equal(resolveStaticRouteProgress('route', false, 0.3), 1);

  // During Quick Route Preview (playing, paused, scrubbed, finished), actual playbackProgress is preserved
  assert.equal(resolveStaticRouteProgress('route', true, 0), 0);
  assert.equal(resolveStaticRouteProgress('route', true, 0.35), 0.35);
  assert.equal(resolveStaticRouteProgress('route', true, 1), 1);

  // In all other modes, actual playbackProgress is preserved
  for (const step of ['camera', 'map', 'line', 'title', 'signs', 'overlays', 'preview'] as const) {
    assert.equal(resolveStaticRouteProgress(step, false, 0), 0);
    assert.equal(resolveStaticRouteProgress(step, false, 0.42), 0.42);
    assert.equal(resolveStaticRouteProgress(step, true, 0.75), 0.75);
  }

  const editorSrc = fs.readFileSync(path.resolve('src/components/EditorPage.tsx'), 'utf8');
  assert.ok(editorSrc.includes('currentTime={currentTime}'));
  assert.ok(!editorSrc.includes('resolveMapViewerCurrentTime'));
  assert.ok(
    editorSrc.includes("setQuickPreviewState((prev) => (prev === 'idle' || prev === 'finished' ? 'paused' : prev))")
  );
  assert.ok(editorSrc.includes('onSeekQuickPreview={handleSeekQuickPreview}'));

  const mapViewerSrc = fs.readFileSync(path.resolve('src/components/MapViewer.tsx'), 'utf8');
  assert.ok(mapViewerSrc.includes('resolveStaticRouteProgress('));
  assert.ok(mapViewerSrc.includes('const d = routeProj.d;'));
  assert.ok(mapViewerSrc.includes('const tipPos = proj.tipPos;'));
  assert.ok(mapViewerSrc.includes('threeMapLayerRef.current.setProgress(effectiveProgress);'));
}

// 6. Controlled export failure & retry notification lifecycle test (no production failure injection)
{
  clearNotifications();
  let exportAttempts = 0;
  let isRendering = false;
  let exportErrorNotifId: string | null = null;

  const mockStartCanvasRecording = (
    shouldFail: boolean,
    callbacks: {
      onError: (err: Error) => void;
      onFinish: () => void;
    }
  ) => {
    exportAttempts += 1;
    if (shouldFail) {
      callbacks.onError(new Error('Simulated MediaRecorder failure'));
    } else {
      callbacks.onFinish();
    }
  };

  const runControlledExport = (shouldFail: boolean) => {
    if (isRendering) return;
    isRendering = true;
    mockStartCanvasRecording(shouldFail, {
      onError: (err) => {
        isRendering = false;
        exportErrorNotifId = notify.error(`Could not complete render: ${err.message}`, {
          action: { label: 'Retry', onClick: () => runControlledExport(false) },
        });
      },
      onFinish: () => {
        isRendering = false;
        if (exportErrorNotifId) {
          dismissNotification(exportErrorNotifId);
          exportErrorNotifId = null;
        }
        notify.success('Video exported successfully.');
      },
    });
  };

  // Trigger controlled failure
  runControlledExport(true);
  assert.equal(exportAttempts, 1);
  assert.equal(isRendering, false);

  let snap = getNotificationsSnapshot();
  assert.equal(snap.length, 1);
  assert.equal(snap[0].type, 'error');
  assert.equal(snap[0].durationMs, null); // persistent error
  assert.match(snap[0].message, /Simulated MediaRecorder failure/);
  assert.equal(snap[0].action?.label, 'Retry');

  // Trigger retry via notification action
  snap[0].action?.onClick();
  assert.equal(exportAttempts, 2);
  assert.equal(isRendering, false);

  snap = getNotificationsSnapshot();
  assert.equal(snap.length, 1);
  assert.equal(snap[0].type, 'success');
  assert.equal(snap[0].message, 'Video exported successfully.');

  clearNotifications();
}

console.log('ALL TARGETED BUG FIX TESTS PASSED!');
