import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TITLE_FONTS_CONFIG,
  validateTitleFontsConfig,
  loadTitleFontsConfig,
  getEnabledTitleFontOptions,
  resolveTitleFontOption,
  ensureTitleFontOptionLoaded,
  setTitleFontsConfigForTesting,
  resetTitleFontsStateForTesting,
} from './titleFonts.ts';
import {
  resolveTitleFontSpec,
  computeTitleLayout,
  drawTitleOverlayOnCanvas,
} from './overlayVisuals.ts';
import type { OverlayConfig } from '../types/index.ts';

describe('Configurable Title Fonts (Stage 1)', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    resetTitleFontsStateForTesting();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    resetTitleFontsStateForTesting();
  });

  it('ships a valid public/config/fonts.json with all 6 default Title fonts enabled', () => {
    const jsonPath = path.resolve(process.cwd(), 'public/config/fonts.json');
    const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const validated = validateTitleFontsConfig(raw);
    assert.ok(validated);
    assert.equal(validated.fonts.length, 6);
    assert.deepEqual(
      validated.fonts.map((f) => f.id),
      ['jakarta', 'inter', 'bebas', 'playfair', 'caveat', 'jetbrains']
    );
    assert.ok(validated.fonts.every((f) => f.enabled));
  });

  it('loads valid runtime configuration, hides disabled fonts from selection, and supports newly added fonts (including woff2)', async () => {
    const customConfig = {
      schemaVersion: 1,
      fonts: [
        {
          id: 'jakarta',
          name: 'Plus Jakarta Sans',
          family: 'Plus Jakarta Sans',
          category: 'sans-serif',
          weights: [700, 800],
          defaultWeight: 800,
          source: { type: 'google-fonts' },
          enabled: false, // Disabled globally
        },
        {
          id: 'oswald',
          name: 'Oswald',
          family: 'Oswald',
          category: 'display',
          sample: 'MOUNTAIN PASS',
          weights: [500, 700],
          defaultWeight: 700,
          source: { type: 'google-fonts' },
          enabled: true,
        },
        {
          id: 'custom-woff2',
          name: 'Expedition Sans',
          family: 'Expedition Sans',
          category: 'sans-serif',
          weights: [600, 700],
          defaultWeight: 700,
          source: {
            type: 'woff2',
            urls: {
              '600': '/fonts/expedition-600.woff2',
              '700': 'https://cdn.example.com/expedition-700.woff2',
            },
          },
          enabled: true,
        },
      ],
    };

    globalThis.fetch = (async () =>
      new Response(JSON.stringify(customConfig), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const loaded = await loadTitleFontsConfig({ url: '/config/fonts.json', forceReload: true });
    assert.equal(loaded.fonts.length, 3);

    const enabled = getEnabledTitleFontOptions();
    assert.deepEqual(
      enabled.map((f) => f.id),
      ['oswald', 'custom-woff2']
    );

    // Disabled font still resolves for existing saved projects
    const savedDisabled = resolveTitleFontOption('jakarta');
    assert.equal(savedDisabled.id, 'jakarta');
    assert.equal(savedDisabled.fontFamily, '"Plus Jakarta Sans", sans-serif');
    assert.equal(savedDisabled.weight, '800');
  });

  it('ignores invalid font entries while keeping valid ones, and falls back on invalid root config', () => {
    const partial = validateTitleFontsConfig({
      schemaVersion: 1,
      fonts: [
        { id: '', name: 'Bad', family: 'Bad', weights: [400], source: { type: 'system' }, enabled: true },
        { id: 'bad-url', name: 'Bad URL', family: 'Bad', weights: [400], source: { type: 'css', url: 'javascript:alert(1)' }, enabled: true },
        { id: 'good', name: 'Good Serif', family: 'Good Serif', category: 'serif', weights: [400, 700], source: { type: 'system' }, enabled: true },
      ],
    });
    assert.ok(partial);
    assert.equal(partial.fonts.length, 1);
    assert.equal(partial.fonts[0].id, 'good');

    assert.equal(validateTitleFontsConfig({ schemaVersion: 2, fonts: [] }), null);
    assert.equal(validateTitleFontsConfig({ schemaVersion: 1, fonts: [] }), null);
  });

  it('falls back gracefully on missing config (404) and network failure without breaking existing defaults', async () => {
    globalThis.fetch = (async () => new Response('Not Found', { status: 404 })) as typeof fetch;
    const after404 = await loadTitleFontsConfig({ url: '/config/missing.json', forceReload: true });
    assert.equal(after404.fonts.length, DEFAULT_TITLE_FONTS_CONFIG.fonts.length);

    globalThis.fetch = (async () => {
      throw new Error('Network offline');
    }) as typeof fetch;
    const afterErr = await loadTitleFontsConfig({ url: '/config/fonts.json', forceReload: true });
    assert.equal(afterErr.fonts.length, DEFAULT_TITLE_FONTS_CONFIG.fonts.length);
  });

  it('handles font-loading failures safely and ensures preview & export use the same configured font', async () => {
    setTitleFontsConfigForTesting({
      schemaVersion: 1,
      fonts: [
        ...DEFAULT_TITLE_FONTS_CONFIG.fonts,
        {
          id: 'merriweather',
          name: 'Merriweather',
          family: 'Merriweather',
          category: 'serif',
          weights: [700],
          defaultWeight: 700,
          source: { type: 'google-fonts' },
          enabled: true,
        },
      ],
    });

    await assert.doesNotReject(() => ensureTitleFontOptionLoaded('merriweather'));
    await assert.doesNotReject(() => ensureTitleFontOptionLoaded('non-existent-font-id'));

    const spec = resolveTitleFontSpec('merriweather');
    assert.equal(spec.fontFamily, '"Merriweather", serif');
    assert.equal(spec.weight, '700');

    // Unavailable saved font falls back cleanly for rendering without throwing
    const fallbackSpec = resolveTitleFontSpec('removed-custom-font');
    assert.equal(fallbackSpec.id, 'jakarta');

    // Preview layout and Canvas 2D export use identical fontFamily and weight
    const overlays: OverlayConfig = {
      title: 'Alpine Traverse',
      subtitle: 'Stage 1',
      titleFont: 'merriweather',
      showDistance: false,
      showAltitude: false,
      showSpeed: false,
      showElevationProfile: false,
      showCompass: false,
      unit: 'metric',
      theme: 'dark',
    };
    const frame = { x: 0, y: 0, width: 1920, height: 1080 };
    const layout = computeTitleLayout(overlays, frame, 1);
    assert.ok(layout.titleFontSize > 0);

    const fontsUsed: string[] = [];
    const fakeCtx = {
      save() {},
      restore() {},
      translate() {},
      fillText() {},
      strokeText() {},
      set font(v: string) {
        fontsUsed.push(v);
      },
      get font() {
        return fontsUsed[fontsUsed.length - 1] || '';
      },
      textAlign: 'center',
      textBaseline: 'alphabetic',
      fillStyle: '#fff',
      strokeStyle: '#000',
      lineWidth: 1,
      lineJoin: 'round',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    drawTitleOverlayOnCanvas(fakeCtx, overlays, frame, 1);
    assert.ok(fontsUsed.some((f) => f.includes('700') && f.includes('"Merriweather", serif')));
  });
});
