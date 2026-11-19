import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ConfigStorageAdapter, RuntimeConfigDescriptor } from './config.types.ts';
import { DEFAULT_TITLE_FONTS_CONFIG, DEFAULT_WEBSITE_CONFIG } from './config.defaults.ts';
import { validateWebsiteConfig } from './config.schema.ts';
import { createConfigStore, resolveRuntimeConfigUrl } from './configLoader.ts';
import {
  MARKETING_CONTENT,
  getWebsiteConfig,
  loadWebsiteConfig,
  websiteConfigStore,
} from '../marketing/content.ts';
import {
  loadTitleFontsConfig,
  resetTitleFontsStateForTesting,
  titleFontsConfigStore,
} from '../utils/titleFonts.ts';

function createMemoryStorage(): ConfigStorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

interface SampleConfig {
  schemaVersion: number;
  label: string;
}

const SAMPLE_DESCRIPTOR: RuntimeConfigDescriptor<SampleConfig> = {
  domain: 'sample',
  schemaVersion: 1,
  defaultPath: '/config/sample.json',
  storageKey: 'test.sample.config.v1',
  globalUrlKey: '__TEST_SAMPLE_CONFIG_URL__',
  defaultData: { schemaVersion: 1, label: 'bundled-default' },
  validate(raw: unknown): SampleConfig | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (obj.schemaVersion !== 1 || typeof obj.label !== 'string' || !obj.label.trim()) {
      return null;
    }
    return { schemaVersion: 1, label: obj.label };
  },
};

describe('Phase 2 Shared Configuration Infrastructure', () => {
  const origFetch = globalThis.fetch;
  const g = globalThis as Record<string, unknown>;

  const clearGlobalConfigOverrides = () => {
    delete g.__TEST_SAMPLE_CONFIG_URL__;
    delete g.__MAP_ANIMATOR_CONFIG_URLS__;
    delete g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
  };

  beforeEach(() => {
    clearGlobalConfigOverrides();
    websiteConfigStore.resetForTesting();
    resetTitleFontsStateForTesting();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    clearGlobalConfigOverrides();
    websiteConfigStore.resetForTesting();
    resetTitleFontsStateForTesting();
  });

  it('resolves runtime config URLs in priority order (override -> globalUrlKey -> domain map -> base URL -> defaultPath)', () => {
    assert.equal(resolveRuntimeConfigUrl(SAMPLE_DESCRIPTOR), '/config/sample.json');

    g.__MAP_ANIMATOR_CONFIG_BASE_URL__ = 'https://cdn.example.com/configs/';
    assert.equal(
      resolveRuntimeConfigUrl(SAMPLE_DESCRIPTOR),
      'https://cdn.example.com/configs/sample.json'
    );

    g.__MAP_ANIMATOR_CONFIG_URLS__ = { sample: 'https://edge.example.com/override-sample.json' };
    assert.equal(
      resolveRuntimeConfigUrl(SAMPLE_DESCRIPTOR),
      'https://edge.example.com/override-sample.json'
    );

    g.__TEST_SAMPLE_CONFIG_URL__ = 'https://direct.example.com/direct-sample.json';
    assert.equal(
      resolveRuntimeConfigUrl(SAMPLE_DESCRIPTOR),
      'https://direct.example.com/direct-sample.json'
    );

    assert.equal(
      resolveRuntimeConfigUrl(SAMPLE_DESCRIPTOR, 'https://explicit.example.com/sample.json'),
      'https://explicit.example.com/sample.json'
    );
  });

  it('loads remote config, notifies subscribers, persists ETag/Last-Modified, and honors 304 Not Modified', async () => {
    const storage = createMemoryStorage();
    const store = createConfigStore(SAMPLE_DESCRIPTOR, storage);
    const seenLabels: string[] = [];
    const unsubscribe = store.subscribe((cfg) => seenLabels.push(cfg.label));

    let callCount = 0;
    let capturedHeaders: Record<string, string> = {};

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      callCount += 1;
      capturedHeaders = (init?.headers as Record<string, string>) ?? {};
      if (callCount === 1) {
        return new Response(JSON.stringify({ schemaVersion: 1, label: 'remote-v1' }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            ETag: '"etag-v1"',
            'Last-Modified': 'Wed, 19 Nov 2026 10:00:00 GMT',
          },
        });
      }
      return new Response(null, { status: 304 });
    }) as typeof fetch;

    const first = await store.load();
    assert.equal(first.label, 'remote-v1');
    assert.deepEqual(seenLabels, ['remote-v1']);
    assert.equal(store.getCacheMetadata()?.etag, '"etag-v1"');
    assert.equal(store.getCacheMetadata()?.lastModified, 'Wed, 19 Nov 2026 10:00:00 GMT');

    const second = await store.load();
    assert.equal(second.label, 'remote-v1');
    assert.equal(capturedHeaders['If-None-Match'], '"etag-v1"');
    assert.equal(capturedHeaders['If-Modified-Since'], 'Wed, 19 Nov 2026 10:00:00 GMT');
    unsubscribe();
  });

  it('falls back to last-known-valid cached config on malformed JSON, bad schema, incompatible schemaVersion, HTTP error, or network failure', async () => {
    const storage = createMemoryStorage();
    const store = createConfigStore(SAMPLE_DESCRIPTOR, storage);

    // Seed valid cached config
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ schemaVersion: 1, label: 'cached-valid' }), {
        status: 200,
      })) as typeof fetch;
    await store.load();
    assert.equal(store.get().label, 'cached-valid');

    // 1. Invalid JSON
    globalThis.fetch = (async () => new Response('{not-json', { status: 200 })) as typeof fetch;
    assert.equal((await store.refresh()).label, 'cached-valid');

    // 2. Incompatible schemaVersion
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ schemaVersion: 99, label: 'future' }), {
        status: 200,
      })) as typeof fetch;
    assert.equal((await store.refresh()).label, 'cached-valid');

    // 3. Invalid schema field
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ schemaVersion: 1, label: '' }), {
        status: 200,
      })) as typeof fetch;
    assert.equal((await store.refresh()).label, 'cached-valid');

    // 4. HTTP 500 error
    globalThis.fetch = (async () => new Response('Server Error', { status: 500 })) as typeof fetch;
    assert.equal((await store.refresh()).label, 'cached-valid');

    // 5. Network failure
    globalThis.fetch = (async () => {
      throw new Error('Network unreachable');
    }) as typeof fetch;
    assert.equal((await store.refresh()).label, 'cached-valid');

    // Without cached value, falls back to bundled default
    const freshStore = createConfigStore(SAMPLE_DESCRIPTOR, createMemoryStorage());
    assert.equal((await freshStore.load()).label, 'bundled-default');
  });
});

describe('Phase 2 Website Configuration (website.json)', () => {
  const origFetch = globalThis.fetch;
  const g = globalThis as Record<string, unknown>;

  beforeEach(() => {
    delete g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
    delete g.__MAP_ANIMATOR_CONFIG_URLS__;
    websiteConfigStore.resetForTesting();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    delete g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
    delete g.__MAP_ANIMATOR_CONFIG_URLS__;
    websiteConfigStore.resetForTesting();
  });

  it('ships public/config/website.json matching DEFAULT_WEBSITE_CONFIG and MARKETING_CONTENT exactly', () => {
    const jsonPath = path.resolve(process.cwd(), 'public/config/website.json');
    const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const validated = validateWebsiteConfig(raw);
    assert.ok(validated, 'public/config/website.json must pass schema validation');
    assert.deepEqual(validated, DEFAULT_WEBSITE_CONFIG);
    assert.deepEqual(validated, MARKETING_CONTENT);
  });

  it('rejects unsafe javascript: links or malformed sections in website config', () => {
    const unsafeHref = structuredClone(DEFAULT_WEBSITE_CONFIG);
    unsafeHref.navigation.links[0].href = 'javascript:alert(1)';
    const sanitized = validateWebsiteConfig(unsafeHref);
    assert.ok(sanitized);
    assert.ok(sanitized.navigation.links.every((l) => !l.href.startsWith('javascript:')));

    const unsafePoster = structuredClone(DEFAULT_WEBSITE_CONFIG);
    unsafePoster.hero.demoVideoPoster = 'data:text/html,<script>alert(1)</script>';
    assert.equal(validateWebsiteConfig(unsafePoster), null);

    const emptySteps = structuredClone(DEFAULT_WEBSITE_CONFIG);
    emptySteps.howItWorks.steps = [];
    assert.equal(validateWebsiteConfig(emptySteps), null);
  });

  it('updates website content from external runtime URL and notifies subscribers without code rebuild', async () => {
    const externalWebsite = structuredClone(DEFAULT_WEBSITE_CONFIG);
    externalWebsite.hero.headlineHighlight = 'Edited Externally';
    externalWebsite.navigation.primaryCta = 'Launch Studio';

    let requestedUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify(externalWebsite), { status: 200 });
    }) as typeof fetch;

    let notifiedHighlight = '';
    const unsub = websiteConfigStore.subscribe((cfg) => {
      notifiedHighlight = cfg.hero.headlineHighlight;
    });

    const loaded = await loadWebsiteConfig({
      url: 'https://config.example.com/website.json',
      forceRefresh: true,
    });

    assert.equal(requestedUrl, 'https://config.example.com/website.json');
    assert.equal(loaded.hero.headlineHighlight, 'Edited Externally');
    assert.equal(getWebsiteConfig().navigation.primaryCta, 'Launch Studio');
    assert.equal(notifiedHighlight, 'Edited Externally');
    unsub();
  });

  it('retains bundled defaults if remote website.json fails to load', async () => {
    globalThis.fetch = (async () => new Response('Not Found', { status: 404 })) as typeof fetch;

    const loaded = await loadWebsiteConfig({ forceRefresh: true });
    assert.deepEqual(loaded, DEFAULT_WEBSITE_CONFIG);
  });
});

describe('Phase 2 Title Fonts Shared Store Integration', () => {
  const origFetch = globalThis.fetch;
  const g = globalThis as Record<string, unknown>;

  beforeEach(() => {
    delete g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
    resetTitleFontsStateForTesting();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    delete g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
    resetTitleFontsStateForTesting();
  });

  it('resolves fonts.json from __MAP_ANIMATOR_CONFIG_BASE_URL__ via shared configLoader', async () => {
    let requestedUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify(DEFAULT_TITLE_FONTS_CONFIG), { status: 200 });
    }) as typeof fetch;

    g.__MAP_ANIMATOR_CONFIG_BASE_URL__ = 'https://configs.example.com/prod';
    const loaded = await loadTitleFontsConfig({ forceReload: true });

    assert.equal(requestedUrl, 'https://configs.example.com/prod/fonts.json');
    assert.equal(loaded.fonts.length, 6);
    assert.equal(titleFontsConfigStore.get().fonts.length, 6);
  });
});
