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
  shortestAngularDiff,
} from './cameraPresetMapper.ts';
import maplibregl from 'maplibre-gl';
import {
  haversineMeters,
  getSmoothSnakePath,
  partitionRouteIntoConnectedSections,
  buildPrecomputedSectionRail,
  computeFlyAlongGlidePose,
} from './snakePathInterpolation.ts';
import {
  enforceSafeScreenTetherOnMap,
} from './routeProjection.ts';
import { CatmullRom3DPath } from './catmullRom3DPath.ts';
import {
  appendStopPreservingSegments,
  insertStopBeforeDestinationPreservingSegments,
  removeStopPreservingSegments,
  splitFreeHandShapingPoints,
  type SegmentTiming,
} from './routeTiming.ts';
import { buildFreeModeSegmentPoints } from './roadRouter.ts';
import { buildMapStyle } from './mapStyleBuilder.ts';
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
import type { MapSign, OverlayConfig, RouteSegment, RouteStop } from '../types/index.ts';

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

  it('enforces safe Fly Along zoom limits [10.0, 11.0] while keeping Whole Route bounds-derived', () => {
    assert.equal(FLY_ALONG_MIN_ZOOM, 10.0);
    assert.equal(FLY_ALONG_MAX_ZOOM, 11.0);
    assert.equal(FLY_ALONG_DEFAULT_ZOOM, 10.5);

    // Out-of-range legacy values clamp safely
    assert.equal(clampFlyAlongZoom(undefined), 10.5);
    assert.equal(clampFlyAlongZoom(Number.NaN), 10.5);
    assert.equal(clampFlyAlongZoom(5), 10.0);
    assert.equal(clampFlyAlongZoom(8), 10.0);
    assert.equal(clampFlyAlongZoom(10.0), 10.0);
    assert.equal(clampFlyAlongZoom(10.5), 10.5);
    assert.equal(clampFlyAlongZoom(11.0), 11.0);
    assert.equal(clampFlyAlongZoom(11.5), 11.0);
    assert.equal(clampFlyAlongZoom(12.5), 11.0);
    assert.equal(clampFlyAlongZoom(18), 11.0);
    assert.equal(clampFlyAlongZoom(20), 11.0);

    const samplePts = [
      { lng: -0.1276, lat: 51.5072 },
      { lng: 2.3522, lat: 48.8566 },
    ];
    const clampedHigh = mapPresetToCameraBlocks('fly_along', samplePts, { zoom: 20 });
    assert.equal(clampedHigh[0].zoom, 11.0);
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

describe('Fly Along — Constant Smooth Glide (Deterministic Arc-Length Camera Rail)', () => {
  it('verifies normalized speed derivative integral == L_rail and constant rail speed across straight, 90° curve, and curve-to-straight transitions', () => {
    // Build a 10 km route: 4 km North -> 90° circular curve (radius 800m, ~1.256 km) -> 4 km East
    const pts: Array<{ lng: number; lat: number }> = [];
    const lat0 = 45.0;
    const lng0 = 10.0;
    const mPerDegLat = 111_132;
    const mPerDegLng = 111_320 * Math.cos((lat0 * Math.PI) / 180);

    for (let i = 0; i <= 80; i++) {
      const yM = (i / 80) * 4000;
      pts.push({ lng: lng0, lat: lat0 + yM / mPerDegLat });
    }
    const rM = 800;
    const cxM = rM;
    const cyM = 4000;
    for (let i = 1; i <= 40; i++) {
      const ang = Math.PI - (i / 40) * (Math.PI / 2);
      const xM = cxM + rM * Math.cos(ang);
      const yM = cyM + rM * Math.sin(ang);
      pts.push({ lng: lng0 + xM / mPerDegLng, lat: lat0 + yM / mPerDegLat });
    }
    for (let i = 1; i <= 80; i++) {
      const xM = rM + (i / 80) * 4000;
      const yM = 4000 + rM;
      pts.push({ lng: lng0 + xM / mPerDegLng, lat: lat0 + yM / mPerDegLat });
    }

    const rail = buildPrecomputedSectionRail(pts, 13.0);
    assert.equal(rail.beta, 0, 'Standard turn within drift threshold has beta = 0');

    // Trapezoidal integral of normalizedSpeedDerivative must equal railLengthMeters
    const M = rail.stationsS.length;
    const ds = rail.sectionLengthMeters / (M - 1);
    let integralDeriv = 0;
    for (let j = 0; j < M - 1; j++) {
      integralDeriv +=
        0.5 *
        (rail.normalizedSpeedDerivative[j] + rail.normalizedSpeedDerivative[j + 1]) *
        ds;
    }
    assert.ok(
      Math.abs(integralDeriv - rail.railLengthMeters) < 1e-6,
      `Integral of dU_tilde/ds (${integralDeriv}) must equal L_rail (${rail.railLengthMeters})`
    );

    // Sample uniform progress steps across straight leg, curve apex, and exit straight leg
    const steps = 200;
    const stepDisplacements: number[] = [];
    let prevPose = computeFlyAlongGlidePose({ points: pts, progress: 0, zoom: 13.0 });
    for (let k = 1; k <= steps; k++) {
      const p = k / steps;
      const pose = computeFlyAlongGlidePose({ points: pts, progress: p, zoom: 13.0 });
      const dM = haversineMeters(
        { lng: prevPose.railCenter[0], lat: prevPose.railCenter[1] },
        { lng: pose.railCenter[0], lat: pose.railCenter[1] }
      );
      stepDisplacements.push(dM);
      prevPose = pose;
    }

    const straightSpeed = stepDisplacements[20];
    const curveApexSpeed = stepDisplacements[100];
    const exitStraightSpeed = stepDisplacements[180];

    assert.ok(
      Math.abs(curveApexSpeed / straightSpeed - 1) < 0.01,
      `Curve apex speed ratio ${curveApexSpeed / straightSpeed} must be within 1% of straight speed`
    );
    assert.ok(
      Math.abs(exitStraightSpeed / straightSpeed - 1) < 0.01,
      `Exit straight speed ratio ${exitStraightSpeed / straightSpeed} must be within 1%`
    );
    for (let k = 1; k < stepDisplacements.length; k++) {
      const relDelta =
        Math.abs(stepDisplacements[k] - stepDisplacements[k - 1]) /
        Math.max(1e-6, stepDisplacements[k - 1]);
      assert.ok(relDelta < 0.015, `Frame-to-frame speed change ${relDelta} must be < 1.5%`);
    }
  });

  it('suppresses micro-jitter on noisy straight routes and rotates smoothly across 90° turns, 180° hairpins, and S-curves', () => {
    const lat0 = 45.0;
    const lng0 = 10.0;
    const mPerDegLat = 111_132;
    const mPerDegLng = 111_320 * Math.cos((lat0 * Math.PI) / 180);

    // 1. Noisy straight route: 5 km North with +/- 12m lateral zig-zag every 25m
    const noisyStraight: Array<{ lng: number; lat: number }> = [];
    for (let i = 0; i <= 200; i++) {
      const yM = i * 25;
      const xM = i === 0 || i === 200 ? 0 : (i % 2 === 0 ? 12 : -12);
      noisyStraight.push({
        lng: lng0 + xM / mPerDegLng,
        lat: lat0 + yM / mPerDegLat,
      });
    }
    for (let k = 20; k <= 80; k++) {
      const pose = computeFlyAlongGlidePose({
        points: noisyStraight,
        progress: k / 100,
        zoom: 13.0,
      });
      const bearingErr = Math.abs(shortestAngularDiff(pose.bearing, 0));
      assert.ok(bearingErr < 0.25, `Noisy straight bearing ripple ${bearingErr}° must be < 0.25°`);
      const lateralErrM = Math.abs(pose.railCenter[0] - lng0) * mPerDegLng;
      assert.ok(lateralErrM < 0.5, `Lateral center jitter ${lateralErrM}m must be < 0.5m`);
    }

    // 2. 180° Hairpin U-turn: 2 km North -> 40m East -> 2 km South (no vector cancellation flip)
    const hairpin: Array<{ lng: number; lat: number }> = [];
    for (let i = 0; i <= 40; i++) {
      hairpin.push({ lng: lng0, lat: lat0 + (i * 50) / mPerDegLat });
    }
    for (let i = 1; i <= 4; i++) {
      hairpin.push({
        lng: lng0 + (i * 10) / mPerDegLng,
        lat: lat0 + 2000 / mPerDegLat,
      });
    }
    for (let i = 1; i <= 40; i++) {
      hairpin.push({
        lng: lng0 + 40 / mPerDegLng,
        lat: lat0 + (2000 - i * 50) / mPerDegLat,
      });
    }

    let prevB = computeFlyAlongGlidePose({ points: hairpin, progress: 210 / 600, zoom: 14.0 }).bearing;
    for (let k = 211; k <= 390; k++) {
      const curB = computeFlyAlongGlidePose({
        points: hairpin,
        progress: k / 600,
        zoom: 14.0,
      }).bearing;
      const stepDeg = shortestAngularDiff(curB, prevB);
      assert.ok(
        stepDeg >= -0.01 && stepDeg < 4.5,
        `Hairpin per-frame bearing step ${stepDeg}° must rotate monotonically clockwise without 180° flip`
      );
      prevB = curB;
    }

    // 3. S-curve chicane (consecutive opposite turns) maintains bounded, smooth angular velocity
    const sCurve: Array<{ lng: number; lat: number }> = [];
    for (let i = 0; i <= 100; i++) {
      const yM = i * 40;
      const xM = 120 * Math.sin((i / 100) * Math.PI * 2);
      sCurve.push({ lng: lng0 + xM / mPerDegLng, lat: lat0 + yM / mPerDegLat });
    }
    let prevSB = computeFlyAlongGlidePose({ points: sCurve, progress: 0, zoom: 13.0 }).bearing;
    for (let k = 1; k <= 100; k++) {
      const curSB = computeFlyAlongGlidePose({
        points: sCurve,
        progress: k / 100,
        zoom: 13.0,
      }).bearing;
      assert.ok(Math.abs(shortestAngularDiff(curSB, prevSB)) < 6.0);
      prevSB = curSB;
    }
  });

  it('enforces 3-tier connected-section partitioning, non-overlapping 4-segment speed fillets, and timeline hold stability', () => {
    const pA = { lng: 10.0, lat: 45.0 };
    const pB = { lng: 10.0, lat: 45.02 };
    const pB_near = { lng: 10.0, lat: 45.02005 }; // ~5.5m away
    const pC = { lng: 10.0, lat: 45.04 };

    // Priority 1: Explicit disconnectedFromPrev splits even when coordinates and stop IDs match
    const partExplicit = partitionRouteIntoConnectedSections([], [
      { fromStopId: 's1', toStopId: 's2', geometry: [pA, pB] },
      { fromStopId: 's2', toStopId: 's3', disconnectedFromPrev: true, geometry: [pB, pC] },
    ]);
    assert.equal(partExplicit.sections.length, 2);
    assert.deepEqual(partExplicit.segmentToSectionIndex, [0, 1]);

    // Priority 2: Topological stop ID mismatch splits even when endpoints are only 5.5m apart
    const partTopo = partitionRouteIntoConnectedSections([], [
      { fromStopId: 's1', toStopId: 's2', geometry: [pA, pB] },
      { fromStopId: 's99', toStopId: 's3', geometry: [pB_near, pC] },
    ]);
    assert.equal(partTopo.sections.length, 2);
    assert.deepEqual(partTopo.segmentToSectionIndex, [0, 1]);

    // Priority 3: Connected 4-segment chain with consecutive speed multipliers [0.5x, 2.0x, 0.75x, 3.0x]
    const s0 = { lng: 10.0, lat: 45.0 };
    const s1 = { lng: 10.0, lat: 45.02 };
    const s2 = { lng: 10.0, lat: 45.04 };
    const s3 = { lng: 10.0, lat: 45.06 };
    const s4 = { lng: 10.0, lat: 45.08 };
    const connectedSegs = [
      { fromStopId: 'a', toStopId: 'b', geometry: [s0, s1] },
      { fromStopId: 'b', toStopId: 'c', geometry: [s1, s2] },
      { fromStopId: 'c', toStopId: 'd', geometry: [s2, s3] },
      { fromStopId: 'd', toStopId: 'e', geometry: [s3, s4] },
    ];
    const allPts = [s0, s1, s2, s3, s4];
    const segTimings: SegmentTiming[] = [
      {
        segmentId: 'seg0',
        fromStopId: 'a',
        toStopId: 'b',
        distanceKm: 2.22,
        speedMultiplier: 0.5,
        durationSec: 8.0,
        startRouteClockSec: 0,
        endRouteClockSec: 8.0,
        startDistanceKm: 0,
        endDistanceKm: 2.22,
        startDistanceProgress: 0,
        endDistanceProgress: 0.25,
      },
      {
        segmentId: 'seg1',
        fromStopId: 'b',
        toStopId: 'c',
        distanceKm: 2.22,
        speedMultiplier: 2.0,
        durationSec: 2.0,
        startRouteClockSec: 8.0,
        endRouteClockSec: 10.0,
        startDistanceKm: 2.22,
        endDistanceKm: 4.44,
        startDistanceProgress: 0.25,
        endDistanceProgress: 0.5,
      },
      {
        segmentId: 'seg2',
        fromStopId: 'c',
        toStopId: 'd',
        distanceKm: 2.22,
        speedMultiplier: 0.75,
        durationSec: 6.0,
        startRouteClockSec: 10.0,
        endRouteClockSec: 16.0,
        startDistanceKm: 4.44,
        endDistanceKm: 6.66,
        startDistanceProgress: 0.5,
        endDistanceProgress: 0.75,
      },
      {
        segmentId: 'seg3',
        fromStopId: 'd',
        toStopId: 'e',
        distanceKm: 2.22,
        speedMultiplier: 3.0,
        durationSec: 1.5,
        startRouteClockSec: 16.0,
        endRouteClockSec: 17.5,
        startDistanceKm: 6.66,
        endDistanceKm: 8.88,
        startDistanceProgress: 0.75,
        endDistanceProgress: 1.0,
      },
    ];

    // Sample at 60 FPS across the 8.0s, 10.0s, and 16.0s speed-multiplier boundaries
    let prevDist = 0;
    let prevVel = 0;
    const dt = 1 / 60;
    for (let step = 1; step <= Math.floor(17.5 / dt); step++) {
      const tR = step * dt;
      let activeIdx = 0;
      for (let m = 0; m < segTimings.length; m++) {
        if (tR <= segTimings[m].endRouteClockSec || m === segTimings.length - 1) {
          activeIdx = m;
          break;
        }
      }
      const st = segTimings[activeIdx];
      const p =
        st.startDistanceProgress +
        ((tR - st.startRouteClockSec) / st.durationSec) *
          (st.endDistanceProgress - st.startDistanceProgress);

      const pose = computeFlyAlongGlidePose({
        points: allPts,
        segments: connectedSegs,
        timeline: {
          phase: 'routeActive',
          routeClockSec: tR,
          totalRouteDurationSec: 17.5,
          routeDistanceProgress: p,
          activeSegmentIndex: activeIdx,
          segmentTimings: segTimings,
        },
        progress: p,
        zoom: 13.0,
      });

      const vel = (pose.sectionLocalDistanceMeters - prevDist) / dt;
      if (step > 2) {
        const relVelStep = Math.abs(vel - prevVel) / Math.max(1, vel, prevVel);
        assert.ok(
          relVelStep < 0.08,
          `Continuous velocity across 4-segment speed boundaries at t=${tR.toFixed(2)}s (relStep=${relVelStep})`
        );
      }
      assert.ok(pose.screenRho < 1.0, `Marker remains inside safe screen ellipse (rho=${pose.screenRho})`);
      prevDist = pose.sectionLocalDistanceMeters;
      prevVel = vel;
    }

    // Disconnected section cut + holdEnd stability:
    // During Scene 1 holdEnd at end of Section 0, camera stays on Section 0; cuts to Section 1 at Scene 2 holdStart
    const discSegs = [
      { fromStopId: 's1', toStopId: 's2', geometry: [pA, pB] },
      { fromStopId: 's3', toStopId: 's4', disconnectedFromPrev: true, geometry: [{ lng: 20.0, lat: 50.0 }, { lng: 20.0, lat: 50.05 }] },
    ];
    const discTimings: SegmentTiming[] = [
      {
        segmentId: 'd0',
        fromStopId: 's1',
        toStopId: 's2',
        distanceKm: 2.22,
        speedMultiplier: 1,
        durationSec: 10,
        startRouteClockSec: 0,
        endRouteClockSec: 10,
        startDistanceKm: 0,
        endDistanceKm: 2.22,
        startDistanceProgress: 0,
        endDistanceProgress: 0.5,
      },
      {
        segmentId: 'd1',
        fromStopId: 's3',
        toStopId: 's4',
        distanceKm: 5.55,
        speedMultiplier: 1,
        durationSec: 10,
        startRouteClockSec: 10,
        endRouteClockSec: 20,
        startDistanceKm: 2.22,
        endDistanceKm: 7.77,
        startDistanceProgress: 0.5,
        endDistanceProgress: 1.0,
      },
    ];

    const holdEndPoseA = computeFlyAlongGlidePose({
      points: [],
      segments: discSegs,
      timeline: {
        phase: 'holdEnd',
        sceneIndex: 0,
        localTimeSec: 11.0,
        routeClockSec: 10.0,
        totalRouteDurationSec: 20.0,
        routeDistanceProgress: 0.5,
        activeSegmentIndex: 1, // Even if binary search hit boundary index 1 at tR=10, holdEnd keeps finishing section 0
        segmentTimings: discTimings,
      },
      zoom: 13.0,
    });
    const holdEndPoseB = computeFlyAlongGlidePose({
      points: [],
      segments: discSegs,
      timeline: {
        phase: 'holdEnd',
        sceneIndex: 0,
        localTimeSec: 12.0,
        routeClockSec: 10.0,
        totalRouteDurationSec: 20.0,
        routeDistanceProgress: 0.5,
        activeSegmentIndex: 1,
        segmentTimings: discTimings,
      },
      zoom: 13.0,
    });
    assert.equal(holdEndPoseA.connectedSectionIndex, 0);
    assert.deepEqual(holdEndPoseA.center, [pB.lng, pB.lat]);
    assert.deepEqual(holdEndPoseA.center, holdEndPoseB.center);

    // Scene 2 holdStart at tR=10.0 with activeSegmentIndex=1 cuts cleanly to Section 1 start (20.0, 50.0)
    const scene2HoldStartPose = computeFlyAlongGlidePose({
      points: [],
      segments: discSegs,
      timeline: {
        phase: 'holdStart',
        sceneIndex: 1,
        localTimeSec: 0.5,
        routeClockSec: 10.0,
        totalRouteDurationSec: 20.0,
        routeDistanceProgress: 0.5,
        activeSegmentIndex: 1,
        segmentTimings: discTimings,
      },
      zoom: 13.0,
    });
    assert.equal(scene2HoldStartPose.connectedSectionIndex, 1);
    assert.deepEqual(scene2HoldStartPose.center, [20.0, 50.0]);
  });

  it('validates 2D polyline & 3D Catmull-Rom elevated paths, kinematics.worldPoint[2] Mercator Z units, and authoritative MapLibre screen tether across 16:9, 9:16, 1:1 and zooms 10–16', () => {
    // Build an elevated 3D switchback / flight arc route
    const rawPts = [
      { lng: 48.0, lat: 41.0, ele: 0 },
      { lng: 48.04, lat: 41.03, ele: 1500 },
      { lng: 48.01, lat: 41.06, ele: 3200 },
      { lng: 48.06, lat: 41.09, ele: 1800 },
      { lng: 48.08, lat: 41.12, ele: 0 },
    ];
    const path3D = new CatmullRom3DPath(rawPts);
    const sampled3D = path3D.getSampledPathPoints();
    assert.equal(sampled3D.length, 1000);

    // Verify kinematics.worldPoint[2] is in normalized Web Mercator Z units (coord.z = eleMeters * meterInMercatorCoordinateUnits)
    const midU = path3D.getSplineParameterAtDistanceProgress(0.5);
    const sampleMid = path3D.sample(midU)!;
    const mcMid = maplibregl.MercatorCoordinate.fromLngLat(
      [sampleMid.worldPoint[0], sampleMid.worldPoint[1]],
      0
    );
    const muMerc = mcMid.meterInMercatorCoordinateUnits();
    const recoveredAltitudeMeters = sampleMid.worldPoint[2] / muMerc;
    assert.ok(
      recoveredAltitudeMeters > 1500 && recoveredAltitudeMeters < 3500,
      `Recovered 3D altitude ${recoveredAltitudeMeters}m must match route elevation profile`
    );

    const frames = [
      { label: '16:9', x: 0, y: 0, width: 1920, height: 1080 },
      { label: '9:16', x: 0, y: 0, width: 1080, height: 1920 },
      { label: '1:1', x: 0, y: 0, width: 1080, height: 1080 },
    ];
    const zooms = [10.0, 12.0, 14.0, 16.0];

    // Mock MapLibre instance implementing exact MapLibre perspective projection & inverse unprojection
    const createExactMockMap = (frameW: number, frameH: number) => {
      let curCenter: [number, number] = [48.0, 41.0];
      let curZoom = 12.0;
      let curPitch = 50;
      let curBearing = 0;

      const projectGround = (ll: [number, number] | { lng: number; lat: number }) => {
        const lng = Array.isArray(ll) ? ll[0] : ll.lng;
        const lat = Array.isArray(ll) ? ll[1] : ll.lat;
        const mcC = maplibregl.MercatorCoordinate.fromLngLat(curCenter, 0);
        const mcP = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
        const S = 512 * Math.pow(2, curZoom);
        const d = 1.5 * frameH;
        const theta = (curPitch * Math.PI) / 180;
        const psi = (curBearing * Math.PI) / 180;
        const dX = (mcP.x - mcC.x) * S;
        const dY = (mcP.y - mcC.y) * S;
        const x1 = dX * Math.cos(psi) + dY * Math.sin(psi);
        const y1 = -dX * Math.sin(psi) + dY * Math.cos(psi);
        const wClip = Math.max(1, d - y1 * Math.sin(theta));
        return new maplibregl.Point(
          frameW / 2 + (x1 * d) / wClip,
          frameH / 2 + (y1 * Math.cos(theta) * d) / wClip
        );
      };

      const unprojectGround = (pt: [number, number] | { x: number; y: number }) => {
        const px = Array.isArray(pt) ? pt[0] : pt.x;
        const py = Array.isArray(pt) ? pt[1] : pt.y;
        const du = px - frameW / 2;
        const dv = py - frameH / 2;
        const mcC = maplibregl.MercatorCoordinate.fromLngLat(curCenter, 0);
        const S = 512 * Math.pow(2, curZoom);
        const d = 1.5 * frameH;
        const theta = (curPitch * Math.PI) / 180;
        const psi = (curBearing * Math.PI) / 180;
        const denom = d * Math.cos(theta) + dv * Math.sin(theta);
        const x1 = (du * d * Math.cos(theta)) / denom;
        const y1 = (dv * d) / denom;
        const mcX = mcC.x + (x1 * Math.cos(psi) - y1 * Math.sin(psi)) / S;
        const mcY = mcC.y + (x1 * Math.sin(psi) + y1 * Math.cos(psi)) / S;
        return new maplibregl.MercatorCoordinate(mcX, mcY, 0).toLngLat();
      };

      return {
        getCenter: () => new maplibregl.LngLat(curCenter[0], curCenter[1]),
        getZoom: () => curZoom,
        getPitch: () => curPitch,
        getBearing: () => curBearing,
        jumpTo: (opts: {
          center?: [number, number];
          zoom?: number;
          pitch?: number;
          bearing?: number;
        }) => {
          if (opts.center) curCenter = opts.center;
          if (opts.zoom !== undefined) curZoom = opts.zoom;
          if (opts.pitch !== undefined) curPitch = opts.pitch;
          if (opts.bearing !== undefined) curBearing = opts.bearing;
        },
        project: projectGround as any,
        unproject: unprojectGround as any,
      };
    };

    for (const frame of frames) {
      const mockMap = createExactMockMap(frame.width, frame.height);
      const rx = 0.18 * frame.width;
      const ry = 0.18 * frame.height;

      for (const zoom of zooms) {
        for (let step = 0; step <= 25; step++) {
          const p = step / 25;

          // 1. Validate 2D Polyline Mode
          const snake2D = getSmoothSnakePath(rawPts, p)!;
          const pose2D = computeFlyAlongGlidePose({
            points: rawPts,
            progress: p,
            markerLngLat: [snake2D.tipPoint.lng, snake2D.tipPoint.lat],
            markerMercatorZ: 0,
            zoom,
            pitch: 50,
            frame,
          });
          const verified2D = enforceSafeScreenTetherOnMap({
            map: mockMap,
            center: pose2D.center,
            zoom,
            pitch: 50,
            bearing: pose2D.bearing,
            markerLngLat: [snake2D.tipPoint.lng, snake2D.tipPoint.lat],
            mercatorZ: 0,
            frame,
          });
          assert.ok(
            Math.abs(verified2D.screenX - frame.width / 2) <= rx,
            `2D ${frame.label} z=${zoom} |du| <= Rx`
          );
          assert.ok(
            Math.abs(verified2D.screenY - frame.height / 2) <= ry,
            `2D ${frame.label} z=${zoom} |dv| <= Ry`
          );
          assert.ok(verified2D.rho <= 1.0, `2D ${frame.label} z=${zoom} rho <= 1.0`);

          // 2. Validate 3D Catmull-Rom Elevated Mode
          const u3D = path3D.getSplineParameterAtDistanceProgress(p);
          const kin3D = path3D.sample(u3D)!;
          const pose3D = computeFlyAlongGlidePose({
            points: sampled3D,
            progress: p,
            markerLngLat: [kin3D.worldPoint[0], kin3D.worldPoint[1]],
            markerMercatorZ: kin3D.worldPoint[2],
            zoom,
            pitch: 50,
            frame,
          });
          const verified3D = enforceSafeScreenTetherOnMap({
            map: mockMap,
            center: pose3D.center,
            zoom,
            pitch: 50,
            bearing: pose3D.bearing,
            markerLngLat: [kin3D.worldPoint[0], kin3D.worldPoint[1]],
            mercatorZ: kin3D.worldPoint[2],
            frame,
          });
          assert.ok(
            Math.abs(verified3D.screenX - frame.width / 2) <= rx,
            `3D ${frame.label} z=${zoom} |du| <= Rx`
          );
          assert.ok(
            Math.abs(verified3D.screenY - frame.height / 2) <= ry,
            `3D ${frame.label} z=${zoom} |dv| <= Ry`
          );
          assert.ok(verified3D.rho <= 1.0, `3D ${frame.label} z=${zoom} rho <= 1.0`);

          // Verify 3D ray-ground projection matches direct 3D camera matrix projection to < 1e-6 px
          const mcC = maplibregl.MercatorCoordinate.fromLngLat(verified3D.center, 0);
          const mcP = maplibregl.MercatorCoordinate.fromLngLat(
            [kin3D.worldPoint[0], kin3D.worldPoint[1]],
            0
          );
          const S = 512 * Math.pow(2, zoom);
          const d = 1.5 * frame.height;
          const theta = (50 * Math.PI) / 180;
          const psi = (pose3D.bearing * Math.PI) / 180;
          const dX = (mcP.x - mcC.x) * S;
          const dY = (mcP.y - mcC.y) * S;
          const dCosTheta = d * Math.cos(theta);
          const Z = Math.max(-0.75 * dCosTheta, Math.min(0.75 * dCosTheta, kin3D.worldPoint[2] * S));
          const x1 = dX * Math.cos(psi) + dY * Math.sin(psi);
          const y1 = -dX * Math.sin(psi) + dY * Math.cos(psi);
          const wClip = d - y1 * Math.sin(theta) - Z * Math.cos(theta);
          const uDirect3D = frame.width / 2 + (x1 * d) / wClip;
          const vDirect3D =
            frame.height / 2 + ((y1 * Math.cos(theta) - Z * Math.sin(theta)) * d) / wClip;
          assert.ok(
            Math.hypot(verified3D.screenX - uDirect3D, verified3D.screenY - vDirect3D) < 1e-6
          );
        }
      }
    }

    // 3. Verify one-step closed-loop correction when an artificially offset camera center is passed
    const mockMap = createExactMockMap(1920, 1080);
    const corrected = enforceSafeScreenTetherOnMap({
      map: mockMap,
      center: [48.0, 41.0],
      zoom: 15.0,
      pitch: 50,
      bearing: 35,
      markerLngLat: [48.03, 41.02], // Far outside 18% safe ellipse at zoom 15
      mercatorZ: 1200 * muMerc,
      frame: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    assert.equal(corrected.corrected, true);
    assert.ok(
      Math.abs(corrected.rho - 0.995) < 1e-4,
      `One-step correction converges to rho=0.995 (got ${corrected.rho})`
    );
    // Re-evaluating with corrected.center requires zero further correction (no oscillation)
    const reEval = enforceSafeScreenTetherOnMap({
      map: mockMap,
      center: corrected.center,
      zoom: 15.0,
      pitch: 50,
      bearing: 35,
      markerLngLat: [48.03, 41.02],
      mercatorZ: 1200 * muMerc,
      frame: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    assert.equal(reEval.corrected, false);
    assert.ok(Math.hypot(reEval.center[0] - corrected.center[0], reEval.center[1] - corrected.center[1]) < 1e-12);
  });

  it('guarantees bit-for-bit identical camera poses across 60 FPS preview, 24 FPS export, and random seeking', () => {
    const pts = [
      { lng: 10.0, lat: 45.0 },
      { lng: 10.03, lat: 45.02 },
      { lng: 10.01, lat: 45.05 },
      { lng: 10.06, lat: 45.08 },
    ];
    const frame = { x: 0, y: 0, width: 1280, height: 720 };

    // Evaluate sequentially at 60 FPS
    const poses60 = new Map<string, [number, number, number]>();
    for (let i = 0; i <= 60; i++) {
      const p = i / 60;
      const pose = computeFlyAlongGlidePose({ points: pts, progress: p, zoom: 13.5, frame });
      poses60.set(p.toFixed(4), [pose.center[0], pose.center[1], pose.bearing]);
    }

    // Evaluate at 24 FPS and random seeks at shared timestamps (0, 0.25, 0.5, 0.75, 1.0)
    for (const p of [0.75, 0.25, 1.0, 0.0, 0.5]) {
      const seekPose = computeFlyAlongGlidePose({ points: pts, progress: p, zoom: 13.5, frame });
      const refPose = poses60.get(p.toFixed(4))!;
      assert.ok(Math.abs(seekPose.center[0] - refPose[0]) < 1e-12);
      assert.ok(Math.abs(seekPose.center[1] - refPose[1]) < 1e-12);
      assert.ok(Math.abs(seekPose.bearing - refPose[2]) < 1e-12);
    }
  });

  it('advances smoothly across all segments in multi-segment 3D sampled spline mode when segments array is omitted', () => {
    const pts = [
      { lng: 10.0, lat: 45.0 },
      { lng: 10.0, lat: 45.02 },
      { lng: 10.0, lat: 45.04 },
      { lng: 10.0, lat: 45.06 },
    ];
    const segTimings: SegmentTiming[] = [
      {
        segmentId: 'm0',
        fromStopId: 'a',
        toStopId: 'b',
        distanceKm: 2.22,
        speedMultiplier: 1,
        durationSec: 5,
        startRouteClockSec: 0,
        endRouteClockSec: 5,
        startDistanceKm: 0,
        endDistanceKm: 2.22,
        startDistanceProgress: 0,
        endDistanceProgress: 1 / 3,
      },
      {
        segmentId: 'm1',
        fromStopId: 'b',
        toStopId: 'c',
        distanceKm: 2.22,
        speedMultiplier: 1,
        durationSec: 5,
        startRouteClockSec: 5,
        endRouteClockSec: 10,
        startDistanceKm: 2.22,
        endDistanceKm: 4.44,
        startDistanceProgress: 1 / 3,
        endDistanceProgress: 2 / 3,
      },
      {
        segmentId: 'm2',
        fromStopId: 'c',
        toStopId: 'd',
        distanceKm: 2.22,
        speedMultiplier: 1,
        durationSec: 5,
        startRouteClockSec: 10,
        endRouteClockSec: 15,
        startDistanceKm: 4.44,
        endDistanceKm: 6.66,
        startDistanceProgress: 2 / 3,
        endDistanceProgress: 1,
      },
    ];

    const poseMidSeg1 = computeFlyAlongGlidePose({
      points: pts,
      segments: undefined, // Simulates 3D sampled spline rail path
      timeline: {
        phase: 'routeActive',
        routeClockSec: 7.5, // Midpoint of segment 1 (50% of total route)
        totalRouteDurationSec: 15,
        routeDistanceProgress: 0.5,
        activeSegmentIndex: 1,
        segmentTimings: segTimings,
      },
      progress: 0.5,
      zoom: 12.0,
    });

    // Must be near 50% of total section length (~3335m), NOT jumped to the end (~6670m)
    assert.ok(
      poseMidSeg1.sectionLocalDistanceMeters > 3100 &&
        poseMidSeg1.sectionLocalDistanceMeters < 3600,
      `Expected ~3335m at segment 1 midpoint, got ${poseMidSeg1.sectionLocalDistanceMeters}m`
    );
  });
});

describe('Free Mode Stop Addition & Fly Along Max Zoom 11', () => {
  const makeStop = (id: string, name: string, lng: number, lat: number): RouteStop => ({
    id,
    placeName: name,
    customLabel: name,
    showLabel: true,
    lng,
    lat,
  });

  it('preserves all existing Free Hand segments and geometry when adding a stop (Example A)', () => {
    const stops: RouteStop[] = [
      makeStop('stop-start', 'Start', 10.0, 45.0),
      makeStop('stop-1', 'Stop 1', 10.1, 45.1),
      makeStop('stop-2', 'Stop 2', 10.2, 45.2),
    ];
    const seg0Geom = [
      { lng: 10.0, lat: 45.0 },
      { lng: 10.05, lat: 45.06 },
      { lng: 10.1, lat: 45.1 },
    ];
    const seg1Geom = [
      { lng: 10.1, lat: 45.1 },
      { lng: 10.14, lat: 45.17 },
      { lng: 10.2, lat: 45.2 },
    ];
    const prevSegs: RouteSegment[] = [
      {
        id: 'seg-0',
        fromStopId: 'stop-start',
        toStopId: 'stop-1',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp0', lng: 10.05, lat: 45.06 }],
        use3dSymbol: true,
        status: 'calculated',
        geometry: seg0Geom,
      },
      {
        id: 'seg-1',
        fromStopId: 'stop-1',
        toStopId: 'stop-2',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp1', lng: 10.14, lat: 45.17 }],
        use3dSymbol: true,
        status: 'calculated',
        geometry: seg1Geom,
      },
    ];

    const stop3 = makeStop('stop-3', 'Stop 3', 10.3, 45.3);
    const res = appendStopPreservingSegments(prevSegs, stops, stop3);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.deepEqual(
      res.stops.map((s) => s.id),
      ['stop-start', 'stop-1', 'stop-2', 'stop-3']
    );
    assert.equal(res.segments.length, 3);

    // Existing segment 0 & segment 1 remain Free Hand with exact geometry & shapingPoints
    assert.equal(res.segments[0].fromStopId, 'stop-start');
    assert.equal(res.segments[0].toStopId, 'stop-1');
    assert.equal(res.segments[0].creationMode, 'free');
    assert.deepEqual(res.segments[0].geometry, seg0Geom);

    assert.equal(res.segments[1].fromStopId, 'stop-1');
    assert.equal(res.segments[1].toStopId, 'stop-2');
    assert.equal(res.segments[1].creationMode, 'free');
    assert.deepEqual(res.segments[1].geometry, seg1Geom);

    // Only the newly created trailing segment is initialized to auto
    assert.equal(res.segments[2].fromStopId, 'stop-2');
    assert.equal(res.segments[2].toStopId, 'stop-3');
    assert.equal(res.segments[2].creationMode, 'auto');
    assert.deepEqual(res.segments[2].geometry, []);
  });

  it('preserves mixed Free Hand and Auto segments when adding a stop (Example B)', () => {
    const stops: RouteStop[] = [
      makeStop('stop-start', 'Start', 10.0, 45.0),
      makeStop('stop-1', 'Stop 1', 10.1, 45.1),
      makeStop('stop-2', 'Stop 2', 10.2, 45.2),
      makeStop('stop-3', 'Stop 3', 10.3, 45.3),
    ];
    const seg0Geom = [{ lng: 10.0, lat: 45.0 }, { lng: 10.1, lat: 45.1 }];
    const seg1Geom = [{ lng: 10.1, lat: 45.1 }, { lng: 10.2, lat: 45.2 }];
    const seg2Geom = [{ lng: 10.2, lat: 45.2 }, { lng: 10.3, lat: 45.3 }];
    const prevSegs: RouteSegment[] = [
      {
        id: 'seg-0',
        fromStopId: 'stop-start',
        toStopId: 'stop-1',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp0', lng: 10.04, lat: 45.05 }],
        use3dSymbol: true,
        status: 'calculated',
        geometry: seg0Geom,
      },
      {
        id: 'seg-1',
        fromStopId: 'stop-1',
        toStopId: 'stop-2',
        transportType: 'car',
        creationMode: 'auto',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'calculated',
        geometry: seg1Geom,
      },
      {
        id: 'seg-2',
        fromStopId: 'stop-2',
        toStopId: 'stop-3',
        transportType: 'boat',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp2', lng: 10.25, lat: 45.22 }],
        use3dSymbol: true,
        status: 'calculated',
        geometry: seg2Geom,
      },
    ];

    const stop4 = makeStop('stop-4', 'Stop 4', 10.4, 45.4);
    const res = appendStopPreservingSegments(prevSegs, stops, stop4);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.segments.length, 4);
    assert.equal(res.segments[0].creationMode, 'free');
    assert.deepEqual(res.segments[0].geometry, seg0Geom);
    assert.equal(res.segments[1].creationMode, 'auto');
    assert.deepEqual(res.segments[1].geometry, seg1Geom);
    assert.equal(res.segments[2].creationMode, 'free');
    assert.equal(res.segments[2].transportType, 'boat');
    assert.deepEqual(res.segments[2].geometry, seg2Geom);
    assert.equal(res.segments[3].fromStopId, 'stop-3');
    assert.equal(res.segments[3].toStopId, 'stop-4');
    assert.equal(res.segments[3].creationMode, 'auto');
  });

  it('inserts new stop before destination without copying destination name and preserves Free Hand segments', () => {
    const stops: RouteStop[] = [
      makeStop('stop-start', 'London', 0.0, 51.5),
      makeStop('stop-1', 'Calais', 1.85, 50.95),
      makeStop('stop-dest', 'Paris', 2.35, 48.85),
    ];
    const seg0Geom = [
      { lng: 0.0, lat: 51.5 },
      { lng: 0.9, lat: 51.2 },
      { lng: 1.85, lat: 50.95 },
    ];
    const seg1Geom = [
      { lng: 1.85, lat: 50.95 },
      { lng: 2.1, lat: 49.9 },
      { lng: 2.35, lat: 48.85 },
    ];
    const prevSegs: RouteSegment[] = [
      {
        id: 'seg-0',
        fromStopId: 'stop-start',
        toStopId: 'stop-1',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp0', lng: 0.9, lat: 51.2 }],
        use3dSymbol: true,
        status: 'calculated',
        speedMultiplier: 1.25,
        geometry: seg0Geom,
      },
      {
        id: 'seg-1',
        fromStopId: 'stop-1',
        toStopId: 'stop-dest',
        transportType: 'train',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp1', lng: 2.1, lat: 49.9 }],
        use3dSymbol: true,
        status: 'calculated',
        speedMultiplier: 1.5,
        geometry: seg1Geom,
      },
    ];

    const newEmptyStop = makeStop('stop-new', '', Number.NaN, Number.NaN);
    const res = insertStopBeforeDestinationPreservingSegments(prevSegs, stops, newEmptyStop);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.deepEqual(
      res.stops.map((s) => ({ id: s.id, name: s.placeName })),
      [
        { id: 'stop-start', name: 'London' },
        { id: 'stop-1', name: 'Calais' },
        { id: 'stop-new', name: '' },
        { id: 'stop-dest', name: 'Paris' },
      ]
    );
    assert.equal(res.stops[2].customLabel, '');

    assert.equal(res.segments.length, 3);
    // Unaffected segment 0 preserved verbatim
    assert.equal(res.segments[0].id, 'seg-0');
    assert.equal(res.segments[0].creationMode, 'free');
    assert.equal(res.segments[0].speedMultiplier, 1.25);
    assert.deepEqual(res.segments[0].geometry, seg0Geom);

    // Split halves preserve Free Hand mode and transportType
    assert.equal(res.segments[1].fromStopId, 'stop-1');
    assert.equal(res.segments[1].toStopId, 'stop-new');
    assert.equal(res.segments[1].creationMode, 'free');
    assert.equal(res.segments[1].transportType, 'train');

    assert.equal(res.segments[2].fromStopId, 'stop-new');
    assert.equal(res.segments[2].toStopId, 'stop-dest');
    assert.equal(res.segments[2].creationMode, 'free');
    assert.equal(res.segments[2].transportType, 'train');
  });

  it('keeps new stop independent even when destination name is empty', () => {
    const stops: RouteStop[] = [
      makeStop('stop-start', 'Start', 10.0, 45.0),
      makeStop('stop-dest', '', Number.NaN, Number.NaN),
    ];
    const prevSegs: RouteSegment[] = [
      {
        id: 'seg-0',
        fromStopId: 'stop-start',
        toStopId: 'stop-dest',
        transportType: 'car',
        creationMode: 'auto',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'stale',
        geometry: [],
      },
    ];
    const newStop = makeStop('stop-mid', '', Number.NaN, Number.NaN);
    const res = insertStopBeforeDestinationPreservingSegments(prevSegs, stops, newStop);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.deepEqual(
      res.stops.map((s) => s.id),
      ['stop-start', 'stop-mid', 'stop-dest']
    );
    assert.equal(res.stops[1].placeName, '');
    assert.equal(res.stops[2].placeName, '');
  });

  it('initializes new connection from incoming segment mode across all 4 combinations while preserving unaffected segments verbatim', () => {
    const cases: Array<{
      name: string;
      incomingMode: 'free' | 'auto';
      outgoingMode: 'free' | 'auto';
      expectedMode: 'free' | 'auto';
    }> = [
      { name: 'Free Hand + Free Hand -> Free Hand', incomingMode: 'free', outgoingMode: 'free', expectedMode: 'free' },
      { name: 'Free Hand + Auto -> Free Hand', incomingMode: 'free', outgoingMode: 'auto', expectedMode: 'free' },
      { name: 'Auto + Free Hand -> Auto', incomingMode: 'auto', outgoingMode: 'free', expectedMode: 'auto' },
      { name: 'Auto + Auto -> Auto', incomingMode: 'auto', outgoingMode: 'auto', expectedMode: 'auto' },
    ];

    for (const c of cases) {
      const stops: RouteStop[] = [
        makeStop('stop-start', 'Start', 10.0, 45.0),
        makeStop('stop-1', 'Stop 1', 10.1, 45.1),
        makeStop('stop-2', 'Stop 2', 10.2, 45.2),
        makeStop('stop-3', 'Stop 3', 10.3, 45.3),
        makeStop('stop-dest', 'Dest', 10.4, 45.4),
      ];
      const beforeGeom = [{ lng: 10.0, lat: 45.0 }, { lng: 10.05, lat: 45.06 }, { lng: 10.1, lat: 45.1 }];
      const afterGeom = [{ lng: 10.3, lat: 45.3 }, { lng: 10.35, lat: 45.37 }, { lng: 10.4, lat: 45.4 }];
      const prevSegs: RouteSegment[] = [
        {
          id: 'seg-unaffected-before',
          fromStopId: 'stop-start',
          toStopId: 'stop-1',
          transportType: 'train',
          creationMode: 'free',
          shapingPoints: [{ id: 'sp-before', lng: 10.05, lat: 45.06 }],
          use3dSymbol: true,
          status: 'calculated',
          distanceMeters: 12345,
          speedMultiplier: 1.4,
          geometry: beforeGeom,
        },
        {
          id: 'seg-incoming',
          fromStopId: 'stop-1',
          toStopId: 'stop-2',
          transportType: 'boat',
          creationMode: c.incomingMode,
          shapingPoints:
            c.incomingMode === 'free'
              ? [
                  { id: 'sp-in-1', lng: 10.13, lat: 45.14 },
                  { id: 'sp-in-2', lng: 10.17, lat: 45.16 },
                ]
              : [],
          use3dSymbol: true,
          status: 'calculated',
          speedMultiplier: 1.8,
          geometry: [{ lng: 10.1, lat: 45.1 }, { lng: 10.2, lat: 45.2 }],
        },
        {
          id: 'seg-outgoing',
          fromStopId: 'stop-2',
          toStopId: 'stop-3',
          transportType: 'car',
          creationMode: c.outgoingMode,
          shapingPoints: c.outgoingMode === 'free' ? [{ id: 'sp-out', lng: 10.25, lat: 45.25 }] : [],
          use3dSymbol: true,
          status: 'calculated',
          speedMultiplier: 1.0,
          geometry: [{ lng: 10.2, lat: 45.2 }, { lng: 10.3, lat: 45.3 }],
        },
        {
          id: 'seg-unaffected-after',
          fromStopId: 'stop-3',
          toStopId: 'stop-dest',
          transportType: 'plane',
          creationMode: 'auto',
          shapingPoints: [],
          use3dSymbol: true,
          status: 'calculated',
          distanceMeters: 23456,
          speedMultiplier: 2.2,
          geometry: afterGeom,
        },
      ];

      const res = removeStopPreservingSegments(prevSegs, stops, 'stop-2');
      assert.equal(res.ok, true, c.name);
      if (!res.ok) continue;

      assert.deepEqual(
        res.stops.map((s) => s.id),
        ['stop-start', 'stop-1', 'stop-3', 'stop-dest'],
        c.name
      );
      assert.equal(res.segments.length, 3, c.name);
      assert.deepEqual(res.joinedPair, { fromStopId: 'stop-1', toStopId: 'stop-3' }, c.name);

      // Unaffected segment BEFORE removed stop is preserved verbatim
      assert.equal(res.segments[0].id, 'seg-unaffected-before', c.name);
      assert.equal(res.segments[0].creationMode, 'free', c.name);
      assert.equal(res.segments[0].transportType, 'train', c.name);
      assert.equal(res.segments[0].speedMultiplier, 1.4, c.name);
      assert.equal(res.segments[0].status, 'calculated', c.name);
      assert.equal(res.segments[0].distanceMeters, 12345, c.name);
      assert.deepEqual(res.segments[0].shapingPoints, [{ id: 'sp-before', lng: 10.05, lat: 45.06 }], c.name);
      assert.deepEqual(res.segments[0].geometry, beforeGeom, c.name);

      // New connection initialized from incoming segment's mode, preserving incoming shapingPoints only when Free Hand
      assert.equal(res.segments[1].fromStopId, 'stop-1', c.name);
      assert.equal(res.segments[1].toStopId, 'stop-3', c.name);
      assert.equal(res.segments[1].creationMode, c.expectedMode, c.name);
      assert.equal(res.segments[1].transportType, 'boat', c.name);
      assert.equal(res.segments[1].speedMultiplier, 1.8, c.name);
      if (c.incomingMode === 'free') {
        assert.deepEqual(
          res.segments[1].shapingPoints,
          [
            { id: 'sp-in-1', lng: 10.13, lat: 45.14 },
            { id: 'sp-in-2', lng: 10.17, lat: 45.16 },
          ],
          c.name
        );
        // Verify Free Hand geometry connects B -> sp-in-1 -> sp-in-2 -> D in order
        const stopB = res.stops[1];
        const stopD = res.stops[2];
        const freePts = buildFreeModeSegmentPoints(
          stopB,
          stopD,
          res.segments[1].shapingPoints,
          res.segments[1].transportType
        );
        assert.equal(freePts[0].lng, stopB.lng, c.name);
        assert.equal(freePts[0].lat, stopB.lat, c.name);
        assert.equal(freePts[freePts.length - 1].lng, stopD.lng, c.name);
        assert.equal(freePts[freePts.length - 1].lat, stopD.lat, c.name);
        assert.ok(
          freePts.some((p) => Math.abs(p.lng - 10.13) < 1e-6 && Math.abs(p.lat - 45.14) < 1e-6),
          `${c.name}: missing sp-in-1`
        );
        assert.ok(
          freePts.some((p) => Math.abs(p.lng - 10.17) < 1e-6 && Math.abs(p.lat - 45.16) < 1e-6),
          `${c.name}: missing sp-in-2`
        );
        assert.ok(
          !freePts.some((p) => Math.abs(p.lng - 10.25) < 1e-6 && Math.abs(p.lat - 45.25) < 1e-6),
          `${c.name}: must not include outgoing sp-out`
        );
      } else {
        assert.deepEqual(res.segments[1].shapingPoints, [], c.name);
      }
      assert.deepEqual(res.segments[1].geometry, [], c.name);

      // Unaffected segment AFTER removed stop is preserved verbatim
      assert.equal(res.segments[2].id, 'seg-unaffected-after', c.name);
      assert.equal(res.segments[2].creationMode, 'auto', c.name);
      assert.equal(res.segments[2].transportType, 'plane', c.name);
      assert.equal(res.segments[2].speedMultiplier, 2.2, c.name);
      assert.equal(res.segments[2].status, 'calculated', c.name);
      assert.equal(res.segments[2].distanceMeters, 23456, c.name);
      assert.deepEqual(res.segments[2].geometry, afterGeom, c.name);
    }
  });

  it('supports repeated stop removal without corrupting remaining segments or endpoints', () => {
    const stops: RouteStop[] = [
      makeStop('stop-start', 'Start', 10.0, 45.0),
      makeStop('stop-1', 'Stop 1', 10.1, 45.1),
      makeStop('stop-2', 'Stop 2', 10.2, 45.2),
      makeStop('stop-dest', 'Dest', 10.3, 45.3),
    ];
    const prevSegs: RouteSegment[] = [
      {
        id: 'seg-0',
        fromStopId: 'stop-start',
        toStopId: 'stop-1',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp0', lng: 10.05, lat: 45.05 }],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.0, lat: 45.0 }, { lng: 10.1, lat: 45.1 }],
      },
      {
        id: 'seg-1',
        fromStopId: 'stop-1',
        toStopId: 'stop-2',
        transportType: 'car',
        creationMode: 'auto',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.1, lat: 45.1 }, { lng: 10.2, lat: 45.2 }],
      },
      {
        id: 'seg-2',
        fromStopId: 'stop-2',
        toStopId: 'stop-dest',
        transportType: 'car',
        creationMode: 'auto',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.2, lat: 45.2 }, { lng: 10.3, lat: 45.3 }],
      },
    ];

    // First removal: remove stop-2 (Auto -> Auto => Auto) while seg-0 stays Free Hand
    const first = removeStopPreservingSegments(prevSegs, stops, 'stop-2');
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.segments[0].creationMode, 'free');
    assert.equal(first.segments[1].creationMode, 'auto');

    // Second removal: remove stop-1 (Free Hand -> Auto => Free Hand)
    const second = removeStopPreservingSegments(first.segments, first.stops, 'stop-1');
    assert.equal(second.ok, true);
    if (!second.ok) return;

    assert.deepEqual(
      second.stops.map((s) => s.id),
      ['stop-start', 'stop-dest']
    );
    assert.equal(second.segments.length, 1);
    assert.equal(second.segments[0].fromStopId, 'stop-start');
    assert.equal(second.segments[0].toStopId, 'stop-dest');
    assert.equal(second.segments[0].creationMode, 'free');
    assert.deepEqual(second.segments[0].shapingPoints, [{ id: 'sp0', lng: 10.05, lat: 45.05 }]);
  });

  it('handles Free Hand with no shaping dots, first-stop removal, and pre-destination stop removal', () => {
    const stops: RouteStop[] = [
      makeStop('A', 'Start A', 10.0, 45.0),
      makeStop('B', 'Stop B', 10.1, 45.1),
      makeStop('C', 'Stop C', 10.2, 45.2),
      makeStop('D', 'Stop D', 10.3, 45.3),
      makeStop('E', 'Dest E', 10.4, 45.4),
    ];
    const segs: RouteSegment[] = [
      {
        id: 'seg-AB',
        fromStopId: 'A',
        toStopId: 'B',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [
          { id: 'sp-ab-1', lng: 10.03, lat: 45.04 },
          { id: 'sp-ab-2', lng: 10.07, lat: 45.06 },
        ],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.0, lat: 45.0 }, { lng: 10.1, lat: 45.1 }],
      },
      {
        id: 'seg-BC',
        fromStopId: 'B',
        toStopId: 'C',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.1, lat: 45.1 }, { lng: 10.2, lat: 45.2 }],
      },
      {
        id: 'seg-CD',
        fromStopId: 'C',
        toStopId: 'D',
        transportType: 'train',
        creationMode: 'free',
        shapingPoints: [{ id: 'sp-cd-1', lng: 10.25, lat: 45.28 }],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.2, lat: 45.2 }, { lng: 10.3, lat: 45.3 }],
      },
      {
        id: 'seg-DE',
        fromStopId: 'D',
        toStopId: 'E',
        transportType: 'car',
        creationMode: 'auto',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.3, lat: 45.3 }, { lng: 10.4, lat: 45.4 }],
      },
    ];

    // 1) Remove C when B->C is Free Hand with 0 shaping dots -> direct Free Hand B->D
    const resDirect = removeStopPreservingSegments(segs, stops, 'C');
    assert.equal(resDirect.ok, true);
    if (!resDirect.ok) return;
    assert.equal(resDirect.segments[1].fromStopId, 'B');
    assert.equal(resDirect.segments[1].toStopId, 'D');
    assert.equal(resDirect.segments[1].creationMode, 'free');
    assert.deepEqual(resDirect.segments[1].shapingPoints, []);
    const directPts = buildFreeModeSegmentPoints(stops[1], stops[3], [], 'car');
    assert.ok(directPts.length >= 2);
    assert.deepEqual(directPts[0], { lng: 10.1, lat: 45.1, ele: 0 });
    assert.deepEqual(directPts[directPts.length - 1], { lng: 10.3, lat: 45.3, ele: 0 });

    // 2) Remove first intermediate stop B -> uses A->B (Free Hand + 2 shaping dots) for A->C
    const resFirst = removeStopPreservingSegments(segs, stops, 'B');
    assert.equal(resFirst.ok, true);
    if (!resFirst.ok) return;
    assert.equal(resFirst.segments[0].fromStopId, 'A');
    assert.equal(resFirst.segments[0].toStopId, 'C');
    assert.equal(resFirst.segments[0].creationMode, 'free');
    assert.deepEqual(resFirst.segments[0].shapingPoints, [
      { id: 'sp-ab-1', lng: 10.03, lat: 45.04 },
      { id: 'sp-ab-2', lng: 10.07, lat: 45.06 },
    ]);
    assert.equal(resFirst.segments[1].id, 'seg-CD');
    assert.equal(resFirst.segments[2].id, 'seg-DE');

    // 3) Remove stop D immediately before destination E -> uses C->D (Free Hand + sp-cd-1) for C->E
    const resPreDest = removeStopPreservingSegments(segs, stops, 'D');
    assert.equal(resPreDest.ok, true);
    if (!resPreDest.ok) return;
    assert.equal(resPreDest.segments[0].id, 'seg-AB');
    assert.equal(resPreDest.segments[1].id, 'seg-BC');
    assert.equal(resPreDest.segments[2].fromStopId, 'C');
    assert.equal(resPreDest.segments[2].toStopId, 'E');
    assert.equal(resPreDest.segments[2].creationMode, 'free');
    assert.equal(resPreDest.segments[2].transportType, 'train');
    assert.deepEqual(resPreDest.segments[2].shapingPoints, [
      { id: 'sp-cd-1', lng: 10.25, lat: 45.28 },
    ]);
  });

  it('splits Free Hand shaping dots across B->F and F->D when adding stop F between B and D while preserving unaffected segments', () => {
    const stops: RouteStop[] = [
      makeStop('A', 'Start A', 10.0, 45.0),
      makeStop('B', 'Stop B', 10.1, 45.1),
      makeStop('D', 'Dest D', 10.5, 45.1),
    ];
    const unaffectedGeom = [
      { lng: 10.0, lat: 45.0 },
      { lng: 10.05, lat: 45.08 },
      { lng: 10.1, lat: 45.1 },
    ];
    const sp1 = { id: 'sp1', lng: 10.2, lat: 45.18 };
    const sp2 = { id: 'sp2', lng: 10.3, lat: 45.22 };
    const sp3 = { id: 'sp3', lng: 10.4, lat: 45.16 };

    const prevSegs: RouteSegment[] = [
      {
        id: 'seg-AB',
        fromStopId: 'A',
        toStopId: 'B',
        transportType: 'train',
        creationMode: 'auto',
        shapingPoints: [],
        use3dSymbol: true,
        status: 'calculated',
        speedMultiplier: 1.5,
        geometry: unaffectedGeom,
      },
      {
        id: 'seg-BD',
        fromStopId: 'B',
        toStopId: 'D',
        transportType: 'car',
        creationMode: 'free',
        shapingPoints: [sp1, sp2, sp3],
        use3dSymbol: true,
        status: 'calculated',
        geometry: [{ lng: 10.1, lat: 45.1 }, { lng: 10.5, lat: 45.1 }],
      },
    ];

    // Place F between sp2 (10.3, 45.22) and sp3 (10.4, 45.16)
    const stopF = makeStop('F', 'Stop F', 10.35, 45.19);
    const res = insertStopBeforeDestinationPreservingSegments(prevSegs, stops, stopF);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.deepEqual(
      res.stops.map((s) => s.id),
      ['A', 'B', 'F', 'D']
    );
    assert.equal(res.segments.length, 3);

    // Unaffected A->B segment remains completely unchanged
    assert.equal(res.segments[0].id, 'seg-AB');
    assert.equal(res.segments[0].creationMode, 'auto');
    assert.equal(res.segments[0].transportType, 'train');
    assert.equal(res.segments[0].speedMultiplier, 1.5);
    assert.deepEqual(res.segments[0].geometry, unaffectedGeom);

    // B->F gets shaping dots before F in original order and coordinates
    assert.equal(res.segments[1].fromStopId, 'B');
    assert.equal(res.segments[1].toStopId, 'F');
    assert.equal(res.segments[1].creationMode, 'free');
    assert.deepEqual(res.segments[1].shapingPoints, [sp1, sp2]);

    // F->D gets remaining shaping dots after F in original order and coordinates
    assert.equal(res.segments[2].fromStopId, 'F');
    assert.equal(res.segments[2].toStopId, 'D');
    assert.equal(res.segments[2].creationMode, 'free');
    assert.deepEqual(res.segments[2].shapingPoints, [sp3]);

    // Verify rendered Free Hand geometry: B -> sp1 -> sp2 -> F and F -> sp3 -> D
    const geomBF = buildFreeModeSegmentPoints(
      stops[1],
      stopF,
      res.segments[1].shapingPoints,
      'car'
    );
    assert.deepEqual(geomBF[0], { lng: stops[1].lng, lat: stops[1].lat, ele: 0 });
    assert.deepEqual(geomBF[geomBF.length - 1], { lng: stopF.lng, lat: stopF.lat, ele: 0 });
    assert.ok(geomBF.some((p) => Math.abs(p.lng - sp1.lng) < 1e-6 && Math.abs(p.lat - sp1.lat) < 1e-6));
    assert.ok(geomBF.some((p) => Math.abs(p.lng - sp2.lng) < 1e-6 && Math.abs(p.lat - sp2.lat) < 1e-6));

    const geomFD = buildFreeModeSegmentPoints(
      stopF,
      stops[2],
      res.segments[2].shapingPoints,
      'car'
    );
    assert.deepEqual(geomFD[0], { lng: stopF.lng, lat: stopF.lat, ele: 0 });
    assert.deepEqual(geomFD[geomFD.length - 1], { lng: stops[2].lng, lat: stops[2].lat, ele: 0 });
    assert.ok(geomFD.some((p) => Math.abs(p.lng - sp3.lng) < 1e-6 && Math.abs(p.lat - sp3.lat) < 1e-6));
  });

  it('preserves Free Hand shaping dots across two-step empty add-stop then coordinate placement, and keeps direct Free Hand & Auto unchanged', () => {
    const stopB = makeStop('B', 'Stop B', 10.1, 45.1);
    const stopD = makeStop('D', 'Dest D', 10.5, 45.1);
    const sp1 = { id: 'sp1', lng: 10.2, lat: 45.18 };
    const sp2 = { id: 'sp2', lng: 10.4, lat: 45.16 };

    // 1) Two-step UI flow: empty stop F inserted first, then placed between sp1 and sp2
    const freeSeg: RouteSegment = {
      id: 'seg-BD',
      fromStopId: 'B',
      toStopId: 'D',
      transportType: 'car',
      creationMode: 'free',
      shapingPoints: [sp1, sp2],
      use3dSymbol: true,
      status: 'calculated',
      geometry: [],
    };
    const emptyF = makeStop('F', '', Number.NaN, Number.NaN);
    const step1 = insertStopBeforeDestinationPreservingSegments([freeSeg], [stopB, stopD], emptyF);
    assert.equal(step1.ok, true);
    if (!step1.ok) return;

    // None of the shaping dots are lost while F is unplaced
    const combinedBeforePlacement = [
      ...(step1.segments[0].shapingPoints || []),
      ...(step1.segments[1].shapingPoints || []),
    ];
    assert.deepEqual(combinedBeforePlacement, [sp1, sp2]);

    // When F gets coordinates between sp1 and sp2, splitFreeHandShapingPoints divides them cleanly
    const placedF = makeStop('F', 'Stop F', 10.3, 45.17);
    const split = splitFreeHandShapingPoints(stopB, stopD, placedF, combinedBeforePlacement);
    assert.deepEqual(split.before, [sp1]);
    assert.deepEqual(split.after, [sp2]);

    // 2) Free Hand with 0 shaping dots retains direct-line behavior
    const directFreeSeg: RouteSegment = { ...freeSeg, shapingPoints: [] };
    const directRes = insertStopBeforeDestinationPreservingSegments(
      [directFreeSeg],
      [stopB, stopD],
      placedF
    );
    assert.equal(directRes.ok, true);
    if (!directRes.ok) return;
    assert.equal(directRes.segments[0].creationMode, 'free');
    assert.deepEqual(directRes.segments[0].shapingPoints, []);
    assert.equal(directRes.segments[1].creationMode, 'free');
    assert.deepEqual(directRes.segments[1].shapingPoints, []);

    // 3) Auto connection add-stop behavior remains unchanged
    const autoSeg: RouteSegment = { ...freeSeg, creationMode: 'auto', shapingPoints: [] };
    const autoRes = insertStopBeforeDestinationPreservingSegments(
      [autoSeg],
      [stopB, stopD],
      placedF
    );
    assert.equal(autoRes.ok, true);
    if (!autoRes.ok) return;
    assert.equal(autoRes.segments[0].creationMode, 'auto');
    assert.deepEqual(autoRes.segments[0].shapingPoints, []);
    assert.equal(autoRes.segments[1].creationMode, 'auto');
    assert.deepEqual(autoRes.segments[1].shapingPoints, []);
  });

  it('disables 3D Mountains terrain mesh even with legacy terrain=true while preserving independent hillshade relief', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          version: 8,
          sources: { openmaptiles: { type: 'vector', tiles: [] } },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#ffffff' } },
            { id: 'water', type: 'fill', 'source-layer': 'water', paint: { 'fill-color': '#a0c8f0' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    try {
      // Even with legacy terrain: true on a standard theme ('positron'), 3D terrain mesh must not activate
      const positronLegacy = await buildMapStyle({ mapStyle: 'positron', terrain: true });
      assert.equal(positronLegacy.terrain, undefined);
      assert.equal(positronLegacy.sources?.terrain, undefined);
      assert.equal(positronLegacy.sources?.hillshade, undefined);

      // Independent terrain relief / hillshading on 'liberty' still works without 3D terrain mesh
      const libertyStyle = await buildMapStyle({ mapStyle: 'liberty', terrain: true });
      assert.equal(libertyStyle.terrain, undefined);
      assert.equal(libertyStyle.sources?.terrain, undefined);
      assert.ok(libertyStyle.sources?.hillshade);
      assert.ok(libertyStyle.layers.some((l: { id: string }) => l.id === 'hillshade-3d'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
