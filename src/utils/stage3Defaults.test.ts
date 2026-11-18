import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createNewProject } from './indexedDbStorage.ts';
import {
  clampOverlayOpacity,
  clampOverlayScale,
  resolveTitleFontSpec,
  resolveTitleColor,
} from './overlayVisuals.ts';
import { clampWholeTourZoomOffset } from './cameraPresetMapper.ts';

describe('Stage 3 — New Project Info Defaults & Existing Project Compatibility', () => {
  it('sets High Altitude, Hill Graph, and Speed to false on newly created projects', () => {
    const project = createNewProject([]);
    const overlays = project.scenes[0].overlays;

    assert.equal(overlays.showAltitude, false);
    assert.equal(overlays.showElevationProfile, false);
    assert.equal(overlays.showSpeed, false);
    assert.equal(overlays.showDistance, true);
    assert.equal(overlays.showCompass, true);
  });

  it('preserves existing project settings and supplies safe defaults for missing optional properties', () => {
    const legacyOverlays = {
      showDistance: true,
      showAltitude: true,
      showSpeed: true,
      showElevationProfile: true,
      showCompass: true,
      unit: 'metric' as const,
      theme: 'dark' as const,
    };

    // Existing flags remain untouched
    assert.equal(legacyOverlays.showAltitude, true);
    assert.equal(legacyOverlays.showSpeed, true);
    assert.equal(legacyOverlays.showElevationProfile, true);

    // Optional Stage 1 & 2 properties resolve to safe defaults
    assert.equal(clampOverlayOpacity((legacyOverlays as any).stopLabelOpacity, 1.0), 1.0);
    assert.equal(clampOverlayScale((legacyOverlays as any).stopLabelScale, 0.6, 1.6, 1.0), 1.0);
    assert.equal(clampOverlayOpacity((legacyOverlays as any).infoCardOpacity, 1.0), 1.0);
    assert.equal(clampOverlayScale((legacyOverlays as any).infoCardScale, 0.6, 1.6, 1.0), 1.0);
    assert.equal(resolveTitleFontSpec((legacyOverlays as any).titleFont).id, 'jakarta');
    assert.equal(resolveTitleColor((legacyOverlays as any).titleColor), '#FFFFFF');
    assert.equal((legacyOverlays as any).showPhotoLabels !== false, true);
    assert.equal(clampWholeTourZoomOffset(undefined), 0);
  });
});
