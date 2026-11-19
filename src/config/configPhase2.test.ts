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
  ensureWebsiteConfigLoaded,
  getWebsiteConfig,
  loadWebsiteConfig,
  resetWebsiteConfigStateForTesting,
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

  it('guarantees newer requests cannot be overwritten by delayed older requests (A/B race, forced refresh, HTTP 304, in-flight cleanup)', async () => {
    const storage = createMemoryStorage();
    const store = createConfigStore(SAMPLE_DESCRIPTOR, storage);
    const seenLabels: string[] = [];
    const unsub = store.subscribe((c) => seenLabels.push(c.label));

    // Test A & B: Slower request A overtaken by newer request B (forced refresh)
    let resolveA!: (res: Response) => void;
    let resolveB!: (res: Response) => void;

    let callCount = 0;
    globalThis.fetch = (() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((res) => {
          resolveA = res;
        });
      }
      return new Promise<Response>((res) => {
        resolveB = res;
      });
    }) as typeof fetch;

    const pA = store.load();
    const pB = store.refresh(); // Starts request B, bumping requestId and assigning inFlightLoad to B

    // Complete B first with valid data and ETag
    resolveB(
      new Response(JSON.stringify({ schemaVersion: 1, label: 'newer-B' }), {
        status: 200,
        headers: { ETag: '"etag-B"' },
      })
    );
    const resB = await pB;
    assert.equal(resB.label, 'newer-B');
    assert.equal(store.get().label, 'newer-B');
    assert.equal(store.getCacheMetadata()?.etag, '"etag-B"');

    // Complete A afterward with an older payload
    resolveA(
      new Response(JSON.stringify({ schemaVersion: 1, label: 'stale-A' }), {
        status: 200,
        headers: { ETag: '"etag-A"' },
      })
    );
    const resA = await pA;
    // Request A returns activeData without overwriting B
    assert.equal(resA.label, 'newer-B');
    assert.equal(store.get().label, 'newer-B');
    assert.equal(store.getCacheMetadata()?.etag, '"etag-B"');
    assert.deepEqual(seenLabels, ['newer-B']); // 'stale-A' was never published

    // Test C: In-flight cleanup race - request A finishing does not clear inFlightLoad if inFlightLoad belongs to B
    let resolveC1!: (res: Response) => void;
    let resolveC2!: (res: Response) => void;
    let countC = 0;
    globalThis.fetch = (() => {
      countC += 1;
      if (countC === 1) {
        return new Promise<Response>((res) => {
          resolveC1 = res;
        });
      }
      return new Promise<Response>((res) => {
        resolveC2 = res;
      });
    }) as typeof fetch;

    const pC1 = store.load(); // Normal load
    const pC2 = store.refresh(); // Forced refresh replaces inFlightLoad with pC2

    // Resolve C1 while C2 is still pending
    resolveC1(new Response(JSON.stringify({ schemaVersion: 1, label: 'c1' }), { status: 200 }));
    await pC1;

    // A concurrent load() should still coalesce onto pending pC2 instead of launching a 3rd fetch
    const pC3 = store.load();
    assert.equal(countC, 2); // No 3rd fetch triggered

    resolveC2(new Response(JSON.stringify({ schemaVersion: 1, label: 'newer-C2' }), { status: 200 }));
    await Promise.all([pC2, pC3]);
    assert.equal(store.get().label, 'newer-C2');

    // Test E: Stale HTTP 304 cannot overwrite or tamper with newer configuration
    let resolveD1!: (res: Response) => void;
    let resolveD2!: (res: Response) => void;
    let countD = 0;
    globalThis.fetch = (() => {
      countD += 1;
      if (countD === 1) {
        return new Promise<Response>((res) => {
          resolveD1 = res;
        });
      }
      return new Promise<Response>((res) => {
        resolveD2 = res;
      });
    }) as typeof fetch;

    const pD1 = store.load(); // Request 1
    const pD2 = store.refresh(); // Request 2

    // Request 2 completes first
    resolveD2(new Response(JSON.stringify({ schemaVersion: 1, label: 'final-D2' }), { status: 200 }));
    await pD2;
    const metaBefore304 = store.getCacheMetadata();

    // Request 1 completes later with 304 Not Modified
    resolveD1(new Response(null, { status: 304 }));
    await pD1;

    assert.equal(store.get().label, 'final-D2');
    assert.deepEqual(store.getCacheMetadata(), metaBefore304);

    unsub();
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

describe('Phase 2 Website Startup Lifecycle (ensureWebsiteConfigLoaded — headless, no React mount)', () => {
  const origFetch = globalThis.fetch;
  const g = globalThis as Record<string, unknown>;

  const clearOverrides = () => {
    delete g.__MAP_ANIMATOR_WEBSITE_CONFIG_URL__;
    delete g.__MAP_ANIMATOR_CONFIG_URLS__;
    delete g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
  };

  beforeEach(() => {
    clearOverrides();
    resetWebsiteConfigStateForTesting();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    clearOverrides();
    resetWebsiteConfigStateForTesting();
  });

  it('1. first call loads configuration and 8. notifies store subscribers with valid updates', async () => {
    const remote = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remote.hero.headlineHighlight = 'Startup Loaded';

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response(JSON.stringify(remote), { status: 200 });
    }) as typeof fetch;

    const observed: string[] = [];
    const unsub = websiteConfigStore.subscribe((cfg) => observed.push(cfg.hero.headlineHighlight));

    assert.equal(getWebsiteConfig().hero.headlineHighlight, DEFAULT_WEBSITE_CONFIG.hero.headlineHighlight);
    const loaded = await ensureWebsiteConfigLoaded();

    assert.equal(fetchCount, 1);
    assert.equal(loaded.hero.headlineHighlight, 'Startup Loaded');
    assert.deepEqual(observed, ['Startup Loaded']);
    unsub();
  });

  it('2. concurrent calls for the same URL share one in-flight request', async () => {
    const remote = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remote.hero.headlineHighlight = 'Coalesced';

    let fetchCount = 0;
    let resolveFetch!: (res: Response) => void;
    globalThis.fetch = (() => {
      fetchCount += 1;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    }) as typeof fetch;

    const p1 = ensureWebsiteConfigLoaded();
    const p2 = ensureWebsiteConfigLoaded();
    const p3 = ensureWebsiteConfigLoaded();

    assert.equal(fetchCount, 1);
    resolveFetch(new Response(JSON.stringify(remote), { status: 200 }));

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.equal(r1.hero.headlineHighlight, 'Coalesced');
    assert.equal(r2.hero.headlineHighlight, 'Coalesced');
    assert.equal(r3.hero.headlineHighlight, 'Coalesced');
    assert.equal(fetchCount, 1);
  });

  it('3. successful loading prevents redundant sequential requests for the same URL (Strict Mode / remounts)', async () => {
    const remote = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remote.hero.headlineHighlight = 'Loaded Once';

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response(JSON.stringify(remote), { status: 200 });
    }) as typeof fetch;

    await ensureWebsiteConfigLoaded();
    await ensureWebsiteConfigLoaded();
    await ensureWebsiteConfigLoaded();

    assert.equal(fetchCount, 1);
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'Loaded Once');
  });

  it('4. treats HTTP 304 Not Modified as successful loading and prevents redundant subsequent requests', async () => {
    const remote = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remote.hero.headlineHighlight = 'Cached ETag';

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return new Response(JSON.stringify(remote), {
          status: 200,
          headers: { ETag: '"website-v1"' },
        });
      }
      await new Promise((r) => setTimeout(r, 5));
      return new Response(null, { status: 304 });
    }) as typeof fetch;

    // Seed cache via direct store load
    await loadWebsiteConfig();
    assert.equal(fetchCount, 1);

    // First ensureWebsiteConfigLoaded hits 304 and marks URL as succeeded
    const firstEnsure = await ensureWebsiteConfigLoaded();
    assert.equal(fetchCount, 2);
    assert.equal(firstEnsure.hero.headlineHighlight, 'Cached ETag');

    // Subsequent ensureWebsiteConfigLoaded skips redundant request
    const secondEnsure = await ensureWebsiteConfigLoaded();
    assert.equal(fetchCount, 2);
    assert.equal(secondEnsure.hero.headlineHighlight, 'Cached ETag');
  });

  it('5. failed requests do not mark URL as loaded and can be retried on later mount', async () => {
    const remote = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remote.hero.headlineHighlight = 'Recovered After Failure';

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(JSON.stringify(remote), { status: 200 });
    }) as typeof fetch;

    const first = await ensureWebsiteConfigLoaded();
    assert.equal(fetchCount, 1);
    assert.equal(first.hero.headlineHighlight, DEFAULT_WEBSITE_CONFIG.hero.headlineHighlight);

    // Retry succeeds because first attempt failed
    const second = await ensureWebsiteConfigLoaded();
    assert.equal(fetchCount, 2);
    assert.equal(second.hero.headlineHighlight, 'Recovered After Failure');

    // Third call is now skipped because second succeeded
    await ensureWebsiteConfigLoaded();
    assert.equal(fetchCount, 2);
  });

  it('6. different resolved URLs load independently, and older request A cannot overwrite newer B', async () => {
    const remoteA = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remoteA.hero.headlineHighlight = 'From URL A';
    const remoteB = structuredClone(DEFAULT_WEBSITE_CONFIG);
    remoteB.hero.headlineHighlight = 'From URL B';

    const requestedUrls: string[] = [];
    let resolveA!: (res: Response) => void;
    globalThis.fetch = ((input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === 'https://a.example.com/website.json') {
        return new Promise<Response>((resolve) => {
          resolveA = resolve;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify(remoteB), {
          status: 200,
          headers: { ETag: '"etag-b"' },
        })
      );
    }) as typeof fetch;

    const subscriberEvents: string[] = [];
    const unsub = websiteConfigStore.subscribe((cfg) =>
      subscriberEvents.push(cfg.hero.headlineHighlight)
    );

    g.__MAP_ANIMATOR_WEBSITE_CONFIG_URL__ = 'https://a.example.com/website.json';
    const promiseA = ensureWebsiteConfigLoaded();

    // Change runtime URL while A is still in progress
    g.__MAP_ANIMATOR_WEBSITE_CONFIG_URL__ = 'https://b.example.com/website.json';
    const resultB = await ensureWebsiteConfigLoaded();
    assert.equal(resultB.hero.headlineHighlight, 'From URL B');
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'From URL B');
    assert.equal(websiteConfigStore.getCacheMetadata()?.etag, '"etag-b"');

    // Now resolve delayed A
    resolveA(
      new Response(JSON.stringify(remoteA), {
        status: 200,
        headers: { ETag: '"etag-a"' },
      })
    );
    await promiseA;

    // Assert that B remains authoritative and stale A did NOT overwrite state
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'From URL B');
    assert.equal(websiteConfigStore.getCacheMetadata()?.etag, '"etag-b"');
    assert.deepEqual(subscriberEvents, ['From URL B']); // Stale A never published

    assert.deepEqual(requestedUrls, [
      'https://a.example.com/website.json',
      'https://b.example.com/website.json',
    ]);
    unsub();
  });

  it('7. forceRefresh: true bypasses the successful-load guard', async () => {
    const v1 = structuredClone(DEFAULT_WEBSITE_CONFIG);
    v1.hero.headlineHighlight = 'Version 1';
    const v2 = structuredClone(DEFAULT_WEBSITE_CONFIG);
    v2.hero.headlineHighlight = 'Version 2';

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response(JSON.stringify(fetchCount === 1 ? v1 : v2), { status: 200 });
    }) as typeof fetch;

    await ensureWebsiteConfigLoaded();
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'Version 1');

    // Normal call is skipped
    await ensureWebsiteConfigLoaded();
    assert.equal(fetchCount, 1);

    // Forced refresh bypasses guard
    await ensureWebsiteConfigLoaded({ forceRefresh: true });
    assert.equal(fetchCount, 2);
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'Version 2');
  });

  it('9. invalid configuration preserves the last valid value', async () => {
    const valid = structuredClone(DEFAULT_WEBSITE_CONFIG);
    valid.hero.headlineHighlight = 'Last Known Valid';

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return new Response(JSON.stringify(valid), { status: 200 });
      }
      return new Response(JSON.stringify({ schemaVersion: 1, invalid: true }), { status: 200 });
    }) as typeof fetch;

    await ensureWebsiteConfigLoaded();
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'Last Known Valid');

    const afterInvalid = await ensureWebsiteConfigLoaded({ forceRefresh: true });
    assert.equal(afterInvalid.hero.headlineHighlight, 'Last Known Valid');
    assert.equal(getWebsiteConfig().hero.headlineHighlight, 'Last Known Valid');
  });
});
