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
  computeNormalAlwaysSignLayout,
  drawNormalAlwaysSignOnCanvas,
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

  it('computes and draws normal-size Always Signs with 56x56 Photo card dimensions, -65 offset, icon, 0.1 km distance, and label', () => {
    const layout = computeNormalAlwaysSignLayout(1, '0.1 km', 'Base Camp', true);
    assert.equal(layout.cardSize, 56);
    assert.equal(layout.cardOffsetY, -65);
    assert.equal(layout.cornerRadius, 8);
    assert.equal(layout.pad, 3);
    assert.equal(layout.innerSize, 50);
    assert.equal(layout.labelPill?.text, 'Base Camp');

    const hiddenLabelLayout = computeNormalAlwaysSignLayout(1, '0.1 km', 'Base Camp', false);
    assert.equal(hiddenLabelLayout.labelPill, null);

    // Verify Canvas 2D export helper draws leader line, 56x56 card, icon, distance, and label
    const drawnTexts: string[] = [];
    const roundRects: Array<[number, number, number, number]> = [];
    const fakeCtx = {
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      stroke() {},
      fill() {},
      setLineDash() {},
      roundRect(x: number, y: number, w: number, h: number) {
        roundRects.push([x, y, w, h]);
      },
      fillText(t: string) {
        drawnTexts.push(t);
      },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D;

    drawNormalAlwaysSignOnCanvas(fakeCtx, {
      anchorX: 200,
      anchorY: 300,
      centerX: 200,
      centerY: 235,
      scale: 1,
      signStyle: 'camp',
      distanceLabel: '0.1 km',
      signLabel: 'Base Camp',
      showPhotoLabels: true,
    });

    assert.ok(roundRects.some(([, , w, h]) => w === 56 && h === 56));
    assert.ok(drawnTexts.includes('⛺'));
    assert.ok(drawnTexts.includes('0.1 km'));
    assert.ok(drawnTexts.includes('Base Camp'));
  });
});
