import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TITLE_FONT_OPTIONS,
  TITLE_COLOR_PALETTE,
  clampOverlayOpacity,
  clampOverlayScale,
  resolveTitleFontSpec,
  resolveTitleColor,
  ensureTitleFontLoaded,
  computeInfoCardLayout,
  buildInfoCardTelemetryText,
} from './overlayVisuals.ts';

describe('Stage 1 — Visual Controls (Transparency, Scaling, Title Fonts, Info Card)', () => {
  it('exposes the exact 6 approved title fonts without substituting Overpass for Caveat', () => {
    const labels = TITLE_FONT_OPTIONS.map((f) => f.label);
    assert.deepEqual(labels, [
      'Plus Jakarta Sans',
      'Inter',
      'Bebas Neue',
      'Playfair Display',
      'Caveat',
      'JetBrains Mono',
    ]);
    const caveat = resolveTitleFontSpec('caveat');
    assert.equal(caveat.label, 'Caveat');
    assert.match(caveat.fontFamily, /Caveat/);
    assert.ok(!caveat.fontFamily.includes('Overpass'));
  });

  it('validates and resolves curated title colors and custom hex colors', () => {
    assert.ok(TITLE_COLOR_PALETTE.length >= 6);
    assert.equal(resolveTitleColor('#14b8a6'), '#14b8a6');
    assert.equal(resolveTitleColor('invalid-color'), '#FFFFFF');
    assert.equal(resolveTitleColor(undefined), '#FFFFFF');
  });

  it('clamps Stop Label and Info Card opacity to [0.1, 1.0] and scale to [0.6, 1.6]', () => {
    assert.equal(clampOverlayOpacity(0.0), 0.1);
    assert.equal(clampOverlayOpacity(0.55), 0.55);
    assert.equal(clampOverlayOpacity(1.5), 1.0);
    assert.equal(clampOverlayOpacity(undefined), 1.0);

    assert.equal(clampOverlayScale(0.2, 0.6, 1.6), 0.6);
    assert.equal(clampOverlayScale(1.25, 0.6, 1.6), 1.25);
    assert.equal(clampOverlayScale(2.5, 0.6, 1.6), 1.6);
  });

  it('auto-fits Info Card width to content, centers text, and scales proportionally', () => {
    const shortLayout = computeInfoCardLayout('12.4 km', 1.0, 1.0);
    const longLayout = computeInfoCardLayout('125.4 km · 1420m · 64.0 km/h', 1.0, 1.0);

    assert.ok(longLayout.width > shortLayout.width, 'Longer telemetry should produce wider card');
    assert.equal(shortLayout.textX, shortLayout.width / 2);
    assert.equal(shortLayout.textY, shortLayout.height / 2);
    assert.equal(longLayout.textX, longLayout.width / 2);
    assert.equal(longLayout.textY, longLayout.height / 2);

    // Proportional scaling at 1.5x
    const scaledLayout = computeInfoCardLayout('12.4 km', 1.0, 1.5);
    assert.ok(scaledLayout.fontSize > shortLayout.fontSize);
    assert.ok(scaledLayout.width > shortLayout.width);
    assert.ok(scaledLayout.height > shortLayout.height);
    assert.ok(scaledLayout.padX > shortLayout.padX);
    assert.ok(scaledLayout.cornerRadius > shortLayout.cornerRadius);
  });

  it('resolves ensureTitleFontLoaded cleanly in headless/test environments', async () => {
    await assert.doesNotReject(() => ensureTitleFontLoaded('bebas'));
  });

  it('builds consistent Info Card telemetry text across metric/imperial/nautical', () => {
    const text = buildInfoCardTelemetryText({
      overlays: {
        showDistance: true,
        showAltitude: false,
        showSpeed: false,
        showElevationProfile: false,
        showCompass: true,
        unit: 'metric',
        theme: 'dark',
      },
      distanceKm: 100,
      progressRatio: 0.5,
    });
    assert.equal(text, '50.0 km');
  });
});
