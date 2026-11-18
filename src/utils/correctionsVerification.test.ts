import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TITLE_MIN_SCALE,
  TITLE_MAX_SCALE,
  INFO_CARD_MIN_SCALE,
  INFO_CARD_MAX_SCALE,
  scaleToSliderPos,
  sliderPosToScale,
  computeTitleLayout,
  computeInfoCardLayout,
  drawTitleOverlayOnCanvas,
  computeMapCreditLayout,
  drawMapCreditOnCanvas,
} from './overlayVisuals.ts';
import {
  DEFAULT_MAP_CREDIT_CONFIG,
  REQUIRED_MAP_ATTRIBUTION,
  resolveMapCreditConfig,
} from '../constants/mapCredit.ts';
import {
  FLY_ALONG_MIN_ZOOM,
  FLY_ALONG_MAX_ZOOM,
  FLY_ALONG_DEFAULT_ZOOM,
  clampFlyAlongZoom,
  computeSafeWholeTourZoom,
  mapPresetToCameraBlocks,
} from './cameraPresetMapper.ts';
import { buildScenePhotoSchedule, getPhotoCount } from './photoTimeline.ts';
import {
  getExportDimensions,
  getExportBitrateBps,
  getLogicalExportStageSize,
  getExportPixelRatio,
} from './videoRecorder.ts';
import {
  STOP_PIN_BASE_SCALE,
  buildStopLabelDescriptors,
  drawStopPinAndLabelOnCanvas,
} from './stopLabels.ts';
import type { MapSign, OverlayConfig } from '../types/index.ts';

describe('Manual Testing Corrections — Title, Info Card, Signs & 2K/4K Export', () => {
  it('sets Title max scale to 10x (20.0 / 2000%) and Info Card max scale to 10x (16.0 / 1600%) with usable slider mapping', () => {
    assert.equal(TITLE_MAX_SCALE, 20.0);
    assert.equal(INFO_CARD_MAX_SCALE, 16.0);

    // Normal range [0.6..2.0] maps cleanly within [0..0.5]
    const midPos = scaleToSliderPos(2.0, TITLE_MIN_SCALE, 2.0, TITLE_MAX_SCALE);
    assert.equal(midPos, 0.5);
    assert.equal(sliderPosToScale(0.5, TITLE_MIN_SCALE, 2.0, TITLE_MAX_SCALE), 2.0);
    assert.equal(sliderPosToScale(1.0, TITLE_MIN_SCALE, 2.0, TITLE_MAX_SCALE), 20.0);

    // Info card range [0.6..1.6] -> [0..0.5], [1.6..16.0] -> [0.5..1.0]
    assert.equal(scaleToSliderPos(1.6, INFO_CARD_MIN_SCALE, 1.6, INFO_CARD_MAX_SCALE), 0.5);
    assert.equal(sliderPosToScale(1.0, INFO_CARD_MIN_SCALE, 1.6, INFO_CARD_MAX_SCALE), 16.0);

    // Info card scales proportionally at 16x
    const base = computeInfoCardLayout('125.0 km', 1.0, 1.0);
    const large = computeInfoCardLayout('125.0 km', 1.0, 16.0);
    assert.ok(large.width > base.width * 10);
    assert.ok(large.height > base.height * 10);
    assert.equal(large.textX, large.width / 2);
    assert.equal(large.textY, large.height / 2);
  });

  it('positions subtitle strictly below title with consistent non-overlapping spacing across scales and aspects', () => {
    const frames = [
      { x: 0, y: 0, width: 1920, height: 1080 },
      { x: 0, y: 0, width: 1080, height: 1920 },
      { x: 0, y: 0, width: 1080, height: 1080 },
    ];
    const scales = [0.6, 1.0, 2.0, 10.0, 20.0];

    for (const frame of frames) {
      for (const titleScale of scales) {
        const overlays: OverlayConfig = {
          title: 'Very Long Expedition Title Across Mountains',
          subtitle: 'Summer 2026 · 450 km',
          titleScale,
          showDistance: true,
          showAltitude: false,
          showSpeed: false,
          showElevationProfile: false,
          showCompass: true,
          unit: 'metric',
          theme: 'dark',
        };
        const layout = computeTitleLayout(overlays, frame, 1.0);
        // Subtitle baseline minus subtitle ascender (~0.85 * subtitleFontSize) must remain strictly below
        // title baseline plus descender (~0.2 * titleFontSize)
        const titleBottom = layout.titleBaselineY + layout.titleFontSize * 0.2;
        const subtitleTop = layout.subtitleBaselineY - layout.subtitleFontSize * 0.85;
        assert.ok(
          subtitleTop > titleBottom,
          `Overlap detected at scale=${titleScale}: titleBottom=${titleBottom}, subtitleTop=${subtitleTop}`
        );
      }
    }
  });

  it('schedules non-photo Signs along the route consistently with Photos without counting them toward the 10-photo limit', () => {
    const signs: MapSign[] = [
      {
        id: 'sign-camp',
        lng: 0.2,
        lat: 0,
        style: 'camp',
        text: 'Base Camp',
        triggerMode: 'whilePassing',
        pauseSec: 3,
        size: 1,
        routeDistanceKm: 20,
      },
      {
        id: 'photo-1',
        lng: 0.5,
        lat: 0,
        style: 'photo',
        text: 'Summit View',
        photoUrl: 'data:image/jpeg;base64,abc',
        triggerMode: 'whilePassing',
        pauseSec: 2,
        size: 1,
        routeDistanceKm: 50,
      },
    ];

    assert.equal(getPhotoCount(signs), 1);

    const schedule = buildScenePhotoSchedule({
      signs,
      routePoints: [
        { lng: 0, lat: 0 },
        { lng: 1, lat: 0 },
      ],
      totalRouteDistanceKm: 100,
      precomputedTimeline: null,
      sceneIndex: 0,
      sceneDurationSec: 40,
      unit: 'metric',
    });

    assert.equal(schedule.items.length, 2);
    assert.equal(schedule.items[0].sign.id, 'sign-camp');
    assert.equal(schedule.items[0].routeDistanceKm, 20);
    assert.equal(schedule.items[0].displayDurationSec, 3);
    assert.equal(schedule.items[1].sign.id, 'photo-1');
    assert.equal(schedule.items[1].routeDistanceKm, 50);
  });

  it('computes exact export dimensions and scaled bitrates for 480p, 720p, 1080p, 2K (1440p), and 4K (2160p) across 16:9, 9:16, and 1:1', () => {
    const expected: Record<number, Record<'16:9' | '9:16' | '1:1', [number, number]>> = {
      480: { '16:9': [854, 480], '9:16': [480, 854], '1:1': [480, 480] },
      720: { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] },
      1080: { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] },
      1440: { '16:9': [2560, 1440], '9:16': [1440, 2560], '1:1': [1440, 1440] },
      2160: { '16:9': [3840, 2160], '9:16': [2160, 3840], '1:1': [2160, 2160] },
    };

    for (const [sizeStr, aspects] of Object.entries(expected)) {
      const size = Number(sizeStr) as 480 | 720 | 1080 | 1440 | 2160;
      for (const [aspect, [w, h]] of Object.entries(aspects)) {
        const dims = getExportDimensions(aspect as '16:9' | '9:16' | '1:1', size);
        assert.deepEqual([dims.width, dims.height], [w, h]);
      }
    }

    assert.ok(getExportBitrateBps(1440) > getExportBitrateBps(1080));
    assert.ok(getExportBitrateBps(2160) > getExportBitrateBps(1440));
  });

  it('centers subtitle horizontally relative to title across all 6 approved fonts and varying lengths', () => {
    const fonts: OverlayConfig['titleFont'][] = [
      'jakarta',
      'inter',
      'bebas',
      'playfair',
      'caveat',
      'jetbrains',
    ];
    const pairs = [
      { title: 'Alps Tour', subtitle: 'Day 1' },
      { title: 'Hi', subtitle: 'A much longer subtitle than the title itself' },
      { title: 'Transcontinental Expedition', subtitle: '2026' },
    ];
    const frame = { x: 0, y: 0, width: 1920, height: 1080 };

    for (const titleFont of fonts) {
      for (const pair of pairs) {
        for (const titleScale of [0.8, 1.0, 2.5]) {
          const overlays: OverlayConfig = {
            title: pair.title,
            subtitle: pair.subtitle,
            titleFont,
            titleScale,
            showDistance: false,
            showAltitude: false,
            showSpeed: false,
            showElevationProfile: false,
            showCompass: false,
            theme: 'minimal',
            unit: 'metric',
          };
          const layout = computeTitleLayout(overlays, frame, 1.5);
          assert.equal(layout.blockWidth, Math.max(layout.titleWidth, layout.subtitleWidth));
          assert.equal(layout.centerX, layout.blockWidth / 2);
          assert.ok(layout.centerX > 0);
          assert.ok(layout.subtitleBaselineY > layout.titleBaselineY + layout.titleFontSize * 0.25);

          // Verify Canvas 2D draw uses textAlign = 'center' and draws both at layout.centerX
          const drawnTexts: Array<{ text: string; x: number; y: number; textAlign: string }> = [];
          const mockCtxState = {
            save() {},
            restore() {},
            translate() {},
            textAlign: 'left',
            textBaseline: 'alphabetic',
            lineJoin: 'miter',
            font: '',
            lineWidth: 1,
            strokeStyle: '',
            fillStyle: '',
            globalAlpha: 1,
            strokeText() {},
            fillText(text: string, x: number, y: number) {
              drawnTexts.push({ text, x, y, textAlign: mockCtxState.textAlign });
            },
          };
          const mockCtx = mockCtxState as unknown as CanvasRenderingContext2D;

          drawTitleOverlayOnCanvas(mockCtx, overlays, frame, 1.5);
          assert.equal(drawnTexts.length, 2);
          assert.equal(drawnTexts[0].textAlign, 'center');
          assert.equal(drawnTexts[1].textAlign, 'center');
          assert.equal(drawnTexts[0].x, layout.centerX);
          assert.equal(drawnTexts[1].x, layout.centerX);
          assert.ok(drawnTexts[1].y > drawnTexts[0].y);
        }
      }
    }
  });

  it('resolves map credit config with defaults, preserves required attribution, and draws background before text', () => {
    // Legacy project (undefined mapCredit) falls back cleanly to defaults
    const defaultResolved = resolveMapCreditConfig(undefined);
    assert.equal(defaultResolved.text, REQUIRED_MAP_ATTRIBUTION);
    assert.equal(defaultResolved.textColor, DEFAULT_MAP_CREDIT_CONFIG.textColor);
    assert.equal(defaultResolved.backgroundColor, DEFAULT_MAP_CREDIT_CONFIG.backgroundColor);

    // Custom text without OpenStreetMap attribution preserves required attribution
    const customNoOsm = resolveMapCreditConfig({
      text: 'Route by Studio',
      textColor: '#F8FAFC',
      backgroundColor: 'rgba(15, 23, 42, 0.9)',
    });
    assert.ok(customNoOsm.text.includes(REQUIRED_MAP_ATTRIBUTION));
    assert.ok(customNoOsm.text.includes('Route by Studio'));
    assert.equal(customNoOsm.textColor, '#F8FAFC');
    assert.equal(customNoOsm.backgroundColor, 'rgba(15, 23, 42, 0.9)');

    // Custom text that already includes required attribution is used as-is
    const customWithOsm = resolveMapCreditConfig({
      text: `${REQUIRED_MAP_ATTRIBUTION} · Custom`,
    });
    assert.equal(customWithOsm.text, `${REQUIRED_MAP_ATTRIBUTION} · Custom`);

    // Layout and Canvas 2D draw order: background fill() must happen BEFORE fillText()
    const frame = { x: 0, y: 0, width: 1920, height: 1080 };
    const layout = computeMapCreditLayout(customNoOsm, frame, 1.5);
    assert.ok(layout.rectWidth > 0);
    assert.ok(layout.rectHeight > 0);
    assert.ok(layout.rectX + layout.rectWidth < frame.x + frame.width);
    assert.ok(layout.rectY + layout.rectHeight < frame.y + frame.height);

    const ops: Array<{ op: string; fillStyle: string; text?: string }> = [];
    const mockCtxState = {
      save() {},
      restore() {},
      beginPath() {},
      roundRect() {},
      rect() {},
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fill() {
        ops.push({ op: 'fill', fillStyle: String(mockCtxState.fillStyle) });
      },
      fillText(text: string) {
        ops.push({ op: 'fillText', fillStyle: String(mockCtxState.fillStyle), text });
      },
    };
    const mockCtx = mockCtxState as unknown as CanvasRenderingContext2D;

    drawMapCreditOnCanvas(mockCtx, frame, 1.5, customNoOsm);
    assert.equal(ops.length, 2);
    assert.equal(ops[0].op, 'fill');
    assert.equal(ops[0].fillStyle, customNoOsm.backgroundColor);
    assert.equal(ops[1].op, 'fillText');
    assert.equal(ops[1].fillStyle, customNoOsm.textColor);
    assert.equal(ops[1].text, customNoOsm.text);
  });

  it('uses exact complete Map Credit attribution text and upgrades legacy incomplete defaults without overwriting custom text', () => {
    assert.equal(REQUIRED_MAP_ATTRIBUTION, 'Map data © OpenStreetMap contributors, MapLibre');
    assert.equal(DEFAULT_MAP_CREDIT_CONFIG.text, 'Map data © OpenStreetMap contributors, MapLibre');

    const legacySaved = resolveMapCreditConfig({
      text: '© OpenStreetMap contributors · MapLibre',
    });
    assert.equal(legacySaved.text, 'Map data © OpenStreetMap contributors, MapLibre');

    const customAttribution = resolveMapCreditConfig({
      text: 'Studio Film · Map data © OpenStreetMap contributors, MapLibre',
    });
    assert.equal(
      customAttribution.text,
      'Studio Film · Map data © OpenStreetMap contributors, MapLibre'
    );
  });

  it('enforces safe Fly Along zoom limits [10.0, 16.0] while keeping Whole Route bounds-derived', () => {
    assert.equal(FLY_ALONG_MIN_ZOOM, 10.0);
    assert.equal(FLY_ALONG_MAX_ZOOM, 16.0);
    assert.equal(FLY_ALONG_DEFAULT_ZOOM, 12.0);

    // Out-of-range legacy values clamp safely
    assert.equal(clampFlyAlongZoom(undefined), 12.0);
    assert.equal(clampFlyAlongZoom(Number.NaN), 12.0);
    assert.equal(clampFlyAlongZoom(5), 10.0);
    assert.equal(clampFlyAlongZoom(8), 10.0);
    assert.equal(clampFlyAlongZoom(12.5), 12.5);
    assert.equal(clampFlyAlongZoom(18), 16.0);
    assert.equal(clampFlyAlongZoom(20), 16.0);

    const samplePts = [
      { lng: -0.1276, lat: 51.5072 },
      { lng: 2.3522, lat: 48.8566 },
    ];
    const clampedHigh = mapPresetToCameraBlocks('fly_along', samplePts, { zoom: 20 });
    assert.equal(clampedHigh[0].zoom, 16.0);
    const clampedLow = mapPresetToCameraBlocks('fly_along', samplePts, { zoom: 6 });
    assert.equal(clampedLow[0].zoom, 10.0);

    // Whole Route remains independent of Fly Along limits (never exceeds fitZoom)
    assert.equal(computeSafeWholeTourZoom(6.2, 0), 6.2);
    assert.equal(computeSafeWholeTourZoom(6.2, -2.0), 4.2);
    assert.equal(computeSafeWholeTourZoom(18.0, 0), 18.0);
  });

  it('renders title and subtitle once per frame on Canvas 2D across 9:16 and 16:9 and strips SVG title HUD during export', async () => {
    const { readFileSync } = await import('node:fs');
    const mapViewerSrc = readFileSync(new URL('../components/MapViewer.tsx', import.meta.url), 'utf8');
    const recorderSrc = readFileSync(new URL('./videoRecorder.ts', import.meta.url), 'utf8');

    // SVG title HUD must not be rendered in export MapViewer or serialized in SVG snapshot
    assert.ok(mapViewerSrc.includes('{!isExport && overlays?.title && (() => {'));
    assert.ok(recorderSrc.includes('[data-testid="draggable-title-hud"]'));

    const frames = [
      { x: 0, y: 0, width: 1080, height: 1920 }, // 9:16
      { x: 0, y: 0, width: 1920, height: 1080 }, // 16:9
    ];
    for (const frame of frames) {
      const overlays: OverlayConfig = {
        title: 'my trip',
        subtitle: '2026-11-18',
        titleFont: 'bebas',
        titleScale: 1.5,
        showDistance: false,
        showAltitude: false,
        showSpeed: false,
        showElevationProfile: false,
        showCompass: false,
        theme: 'minimal',
        unit: 'metric',
      };
      let saveCount = 0;
      let restoreCount = 0;
      const strokeCalls: string[] = [];
      const fillCalls: string[] = [];
      const mockCtx = {
        save() { saveCount++; },
        restore() { restoreCount++; },
        translate() {},
        textAlign: 'left',
        textBaseline: 'alphabetic',
        lineJoin: 'miter',
        font: '',
        lineWidth: 1,
        strokeStyle: '',
        fillStyle: '',
        globalAlpha: 1,
        strokeText(text: string) { strokeCalls.push(text); },
        fillText(text: string) { fillCalls.push(text); },
      } as unknown as CanvasRenderingContext2D;

      drawTitleOverlayOnCanvas(mockCtx, overlays, frame, Math.min(frame.width, frame.height) / 1080);
      assert.equal(saveCount, 1);
      assert.equal(restoreCount, 1);
      assert.deepEqual(strokeCalls, ['my trip', '2026-11-18']);
      assert.deepEqual(fillCalls, ['my trip', '2026-11-18']);
    }
  });

  it('maintains identical normalized title/subtitle positioning between preview and export across 9:16, 16:9, and 1:1', () => {
    const cases: Array<{
      label: string;
      previewFrame: { x: number; y: number; width: number; height: number };
      exportFrame: { x: number; y: number; width: number; height: number };
    }> = [
      {
        label: '9:16',
        previewFrame: { x: 400, y: 40, width: 405, height: 720 },
        exportFrame: { x: 0, y: 0, width: 1080, height: 1920 },
      },
      {
        label: '16:9',
        previewFrame: { x: 100, y: 80, width: 960, height: 540 },
        exportFrame: { x: 0, y: 0, width: 1920, height: 1080 },
      },
      {
        label: '1:1',
        previewFrame: { x: 240, y: 60, width: 600, height: 600 },
        exportFrame: { x: 0, y: 0, width: 1080, height: 1080 },
      },
    ];

    const titles = [
      { title: 'Ram PELED', subtitle: '11.9.2026' },
      { title: 'Hi', subtitle: '01.01' },
      { title: 'Transcontinental Mountain Expedition 2026', subtitle: 'Stage 4 · Alpine Pass' },
    ];

    for (const c of cases) {
      const previewScale = Math.min(c.previewFrame.width, c.previewFrame.height) / 1080;
      const exportScale = Math.min(c.exportFrame.width, c.exportFrame.height) / 1080;

      for (const t of titles) {
        // Centered horizontally at titleX=50, titleY=15
        const overlays: OverlayConfig = {
          title: t.title,
          subtitle: t.subtitle,
          titleFont: 'jakarta',
          titleScale: 1.2,
          titleX: 50,
          titleY: 15,
          showDistance: false,
          showAltitude: false,
          showSpeed: false,
          showElevationProfile: false,
          showCompass: false,
          theme: 'minimal',
          unit: 'metric',
        };

        const pLayout = computeTitleLayout(overlays, c.previewFrame, previewScale);
        const eLayout = computeTitleLayout(overlays, c.exportFrame, exportScale);

        const pCenterRatio =
          (pLayout.originX + pLayout.centerX - c.previewFrame.x) / c.previewFrame.width;
        const eCenterRatio =
          (eLayout.originX + eLayout.centerX - c.exportFrame.x) / c.exportFrame.width;

        assert.ok(Math.abs(pCenterRatio - 0.5) < 0.01, `${c.label} preview center ratio ${pCenterRatio}`);
        assert.ok(Math.abs(eCenterRatio - 0.5) < 0.01, `${c.label} export center ratio ${eCenterRatio}`);

        // Never clipped by frame bounds
        assert.ok(pLayout.originX >= c.previewFrame.x);
        assert.ok(pLayout.originX + pLayout.blockWidth <= c.previewFrame.x + c.previewFrame.width);
        assert.ok(eLayout.originX >= c.exportFrame.x);
        assert.ok(eLayout.originX + eLayout.blockWidth <= c.exportFrame.x + c.exportFrame.width);

        // Extreme right drag (titleX=100) still clamps inside frame without clipping
        const edgeOverlays: OverlayConfig = { ...overlays, titleX: 100, titleY: 100 };
        const edgeExport = computeTitleLayout(edgeOverlays, c.exportFrame, exportScale);
        assert.ok(edgeExport.originX + edgeExport.blockWidth <= c.exportFrame.x + c.exportFrame.width);
        assert.ok(edgeExport.originY + edgeExport.boxHeight <= c.exportFrame.y + c.exportFrame.height);
      }
    }
  });

  it('uses consistent logical export stage + pixelRatio and scales overlays proportionally across preview, 1080p, and 4K', () => {
    const aspects: Array<'16:9' | '9:16' | '1:1'> = ['16:9', '9:16', '1:1'];
    for (const aspect of aspects) {
      const logical1080 = getLogicalExportStageSize(aspect, 1080);
      const logical4k = getLogicalExportStageSize(aspect, 2160);
      // Logical CSS viewport stays fixed regardless of 1080p vs 4K so MapLibre framing & labels match
      assert.deepEqual(logical1080, logical4k);

      const dpr1080 = getExportPixelRatio(aspect, 1080);
      const dpr4k = getExportPixelRatio(aspect, 2160);
      assert.equal(dpr1080, 1.5);
      assert.equal(dpr4k, 3.0);

      const out4k = getExportDimensions(aspect, 2160);
      assert.equal(Math.round(logical4k.width * dpr4k), out4k.width);
      assert.equal(Math.round(logical4k.height * dpr4k), out4k.height);
    }

    // Proportional Info Card & Map Credit scaling: 4K (2160p) is exactly 2x 1080p and matches preview ratio
    const previewFrame = { x: 0, y: 0, width: 1000, height: 562.5 };
    const f1080 = { x: 0, y: 0, width: 1920, height: 1080 };
    const f4k = { x: 0, y: 0, width: 3840, height: 2160 };
    const sPreview = Math.min(previewFrame.width, previewFrame.height) / 1080;
    const s1080 = Math.min(f1080.width, f1080.height) / 1080;
    const s4k = Math.min(f4k.width, f4k.height) / 1080;

    const cardPreview = computeInfoCardLayout('251.6 km', sPreview, 1.0);
    const card1080 = computeInfoCardLayout('251.6 km', s1080, 1.0);
    const card4k = computeInfoCardLayout('251.6 km', s4k, 1.0);

    assert.equal(card4k.fontSize, card1080.fontSize * 2);
    assert.ok(Math.abs(cardPreview.fontSize / previewFrame.height - card4k.fontSize / f4k.height) < 1e-4);

    const creditPreview = computeMapCreditLayout(undefined, previewFrame, sPreview);
    const credit1080 = computeMapCreditLayout(undefined, f1080, s1080);
    const credit4k = computeMapCreditLayout(undefined, f4k, s4k);

    assert.equal(credit4k.fontSize, credit1080.fontSize * 2);
    assert.ok(Math.abs(creditPreview.fontSize / previewFrame.height - credit4k.fontSize / f4k.height) < 1e-4);

    // Stop Pin & Stop Label scale uniformly via ctx.scale(scale * STOP_PIN_BASE_SCALE)
    const [desc] = buildStopLabelDescriptors([
      { id: 's1', lng: 48.0, lat: 41.3, placeName: 'Laza', customLabel: '', showLabel: true },
    ]);
    const scaleCalls: Array<[number, number]> = [];
    const mockCtx = {
      save() {},
      restore() {},
      translate() {},
      scale(sx: number, sy: number) {
        scaleCalls.push([sx, sy]);
      },
      beginPath() {},
      ellipse() {},
      moveTo() {},
      bezierCurveTo() {},
      closePath() {},
      arc() {},
      roundRect() {},
      fill() {},
      stroke() {},
      fillText() {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D;

    drawStopPinAndLabelOnCanvas(mockCtx, desc, 500, 500, s4k, f4k, 1.0, 1.0);
    assert.deepEqual(scaleCalls[0], [s4k * STOP_PIN_BASE_SCALE, s4k * STOP_PIN_BASE_SCALE]);
  });
});
