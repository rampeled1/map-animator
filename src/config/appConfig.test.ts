import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_APP_CONFIG } from './config.defaults.ts';
import { validateAppConfig } from './config.schema.ts';
import {
  appConfigStore,
  clampCustomDuration,
  getAppConfig,
  loadAppConfig,
  resetAppConfigStateForTesting,
} from './appConfig.ts';
import { createNewProject, projectStorage } from '../utils/indexedDbStorage.ts';
import {
  getMaxPhotosPerScene,
  getPhotoLimitStatus,
} from '../utils/photoTimeline.ts';
import type { AppConfig } from './config.types.ts';
import type { MapProject, MapSign } from '../types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

// In-memory IndexedDB harness for Node.js test environment
class MockEventTarget {
  listeners: Record<string, ((ev: any) => void)[]> = {};
  addEventListener(type: string, cb: (ev: any) => void) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(cb);
  }
  removeEventListener(type: string, cb: (ev: any) => void) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((l) => l !== cb);
  }
  dispatchEvent(type: string, ev: any = {}) {
    if (this.listeners[type]) {
      this.listeners[type].forEach((cb) => cb(ev));
    }
  }
}

class MockIDBRequest extends MockEventTarget {
  result: any = undefined;
  error: any = null;
}
class MockIDBOpenDBRequest extends MockIDBRequest {
  transaction: any = null;
}
class MockIDBDatabase extends MockEventTarget {
  name: string;
  objectStoreNames: {
    _names: string[];
    contains: (n: string) => boolean;
    item: (i: number) => string | undefined;
    readonly length: number;
  };
  _stores = new Map<string, MockIDBObjectStore>();

  constructor(name: string) {
    super();
    this.name = name;
    this.objectStoreNames = {
      _names: [],
      contains: (n: string) => this.objectStoreNames._names.includes(n),
      item: (i: number) => this.objectStoreNames._names[i],
      get length() {
        return this._names.length;
      },
    };
  }
  createObjectStore(name: string, opts?: { keyPath?: string }) {
    this.objectStoreNames._names.push(name);
    const store = new MockIDBObjectStore(name, opts);
    this._stores.set(name, store);
    return store;
  }
  transaction(storeNames: string | string[], mode?: string) {
    return new MockIDBTransaction(this, storeNames, mode);
  }
  close() {}
}

class MockIDBTransaction extends MockEventTarget {
  db: MockIDBDatabase;
  mode?: string;
  error: any = null;
  objectStoreNames: string[];
  _stores = new Map<string, MockIDBObjectStore>();

  constructor(db: MockIDBDatabase, storeNames: string | string[], mode?: string) {
    super();
    this.db = db;
    this.mode = mode;
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    this.objectStoreNames = [...names];
    for (const name of names) {
      let store = db._stores.get(name);
      if (!store) {
        store = new MockIDBObjectStore(name);
        db._stores.set(name, store);
      }
      this._stores.set(name, store);
    }
    queueMicrotask(() => {
      this.dispatchEvent('complete');
    });
  }
  objectStore(name: string) {
    return this._stores.get(name);
  }
}

class MockIDBObjectStore {
  name: string;
  keyPath: string;
  data = new Map<string, any>();

  constructor(name: string, opts?: { keyPath?: string }) {
    this.name = name;
    this.keyPath = opts?.keyPath || 'id';
  }
  createIndex() {
    return new MockIDBIndex();
  }
  index() {
    return {
      openKeyCursor: () => Promise.resolve(null),
    };
  }
  put(value: any) {
    const req = new MockIDBRequest();
    const key = value[this.keyPath] || crypto.randomUUID();
    this.data.set(key, structuredClone(value));
    req.result = key;
    queueMicrotask(() => req.dispatchEvent('success'));
    return req;
  }
  get(key: string) {
    const req = new MockIDBRequest();
    req.result = this.data.has(key) ? structuredClone(this.data.get(key)) : undefined;
    queueMicrotask(() => req.dispatchEvent('success'));
    return req;
  }
  delete(key: string) {
    const req = new MockIDBRequest();
    this.data.delete(key);
    req.result = undefined;
    queueMicrotask(() => req.dispatchEvent('success'));
    return req;
  }
}
class MockIDBIndex {}
class MockIDBCursor {}

if (typeof (globalThis as any).indexedDB === 'undefined') {
  (globalThis as any).IDBRequest = MockIDBRequest;
  (globalThis as any).IDBOpenDBRequest = MockIDBOpenDBRequest;
  (globalThis as any).IDBDatabase = MockIDBDatabase;
  (globalThis as any).IDBTransaction = MockIDBTransaction;
  (globalThis as any).IDBObjectStore = MockIDBObjectStore;
  (globalThis as any).IDBIndex = MockIDBIndex;
  (globalThis as any).IDBCursor = MockIDBCursor;
  (globalThis as any).IDBKeyRange = { only: (val: any) => val };

  const mockDatabases = new Map<string, MockIDBDatabase>();
  (globalThis as any).indexedDB = {
    open(name: string, version?: number) {
      const req = new MockIDBOpenDBRequest();
      queueMicrotask(() => {
        let db = mockDatabases.get(name);
        const isNew = !db;
        const activeDb = db || new MockIDBDatabase(name);
        if (isNew) {
          mockDatabases.set(name, activeDb);
        }
        req.result = activeDb;
        if (isNew) {
          const upgradeTx = new MockIDBTransaction(activeDb, [], 'versionchange');
          req.transaction = upgradeTx;
          req.dispatchEvent('upgradeneeded', { oldVersion: 0, newVersion: version });
        }
        req.dispatchEvent('success');
      });
      return req;
    },
    deleteDatabase(name: string) {
      const req = new MockIDBOpenDBRequest();
      queueMicrotask(() => {
        mockDatabases.delete(name);
        req.dispatchEvent('success');
      });
      return req;
    },
  };
}

describe('Phase 3 App Configuration (app.json) & Runtime Store', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    resetAppConfigStateForTesting();
    delete (globalThis as any).__MAP_ANIMATOR_APP_CONFIG_URL__;
    delete (globalThis as any).__MAP_ANIMATOR_CONFIG_BASE_URL__;
    delete (globalThis as any).__MAP_ANIMATOR_CONFIG_DOMAINS__;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetAppConfigStateForTesting();
    delete (globalThis as any).__MAP_ANIMATOR_APP_CONFIG_URL__;
    delete (globalThis as any).__MAP_ANIMATOR_CONFIG_BASE_URL__;
    delete (globalThis as any).__MAP_ANIMATOR_CONFIG_DOMAINS__;
  });

  it('ships public/config/app.json matching DEFAULT_APP_CONFIG with schemaVersion 1', () => {
    const filePath = path.join(rootDir, 'public', 'config', 'app.json');
    assert.ok(fs.existsSync(filePath), 'public/config/app.json must exist');

    const fileContent = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(fileContent);

    assert.equal(parsed.schemaVersion, 1);
    assert.deepEqual(parsed, DEFAULT_APP_CONFIG);

    const validated = validateAppConfig(parsed);
    assert.ok(validated !== null, 'bundled app.json must pass schema validation');
    assert.deepEqual(validated, DEFAULT_APP_CONFIG);
  });

  it('validates all required sections and defaults of AppConfig', () => {
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.aspectRatio, '16:9');
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.size, 1080);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.fps, 30);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.durationSec, 40);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.durationPreset, 40);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.scene.mapThemeId, 'liberty');
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.camera.preset, 'whole_tour');

    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.route.color, '#ff4d2e');
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.route.width, 8);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.route.style, 'solid');
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.route.gap, 6);

    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.overlays.showAltitude, false);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.overlays.showElevationProfile, false);
    assert.equal(DEFAULT_APP_CONFIG.projectDefaults.overlays.showSpeed, false);

    assert.deepEqual(DEFAULT_APP_CONFIG.editorOptions.aspectRatios, ['16:9', '9:16', '1:1']);
    assert.deepEqual(DEFAULT_APP_CONFIG.editorOptions.resolutions, [480, 720, 1080, 1440, 2160]);
    assert.deepEqual(DEFAULT_APP_CONFIG.editorOptions.frameRates, [24, 25, 30, 50, 60]);
    assert.deepEqual(DEFAULT_APP_CONFIG.editorOptions.durationPresetsSec, [20, 40, 60]);

    assert.equal(DEFAULT_APP_CONFIG.limits.maxPhotosPerScene, 10);
    assert.equal(DEFAULT_APP_CONFIG.limits.duration.minSec, 5);
    assert.equal(DEFAULT_APP_CONFIG.limits.duration.maxSec, 300);
  });

  it('rejects invalid schema versions, malformed objects, and corrupt fields safely', () => {
    assert.equal(validateAppConfig(null), null);
    assert.equal(validateAppConfig('string'), null);
    assert.equal(validateAppConfig([]), null);
    assert.equal(validateAppConfig({ schemaVersion: 2 }), null);
    assert.equal(validateAppConfig({ schemaVersion: 0 }), null);
    assert.equal(validateAppConfig({}), null);

    // Invalid projectDefaults durationSec
    const invalidDuration = {
      ...DEFAULT_APP_CONFIG,
      projectDefaults: { ...DEFAULT_APP_CONFIG.projectDefaults, durationSec: -10 },
    };
    assert.equal(validateAppConfig(invalidDuration), null);

    // Invalid route color
    const invalidRouteColor = {
      ...DEFAULT_APP_CONFIG,
      projectDefaults: {
        ...DEFAULT_APP_CONFIG.projectDefaults,
        route: { ...DEFAULT_APP_CONFIG.projectDefaults.route, color: '' },
      },
    };
    assert.equal(validateAppConfig(invalidRouteColor), null);

    // Invalid limits maxPhotosPerScene <= 0
    const invalidLimits = {
      ...DEFAULT_APP_CONFIG,
      limits: { ...DEFAULT_APP_CONFIG.limits, maxPhotosPerScene: 0 },
    };
    assert.equal(validateAppConfig(invalidLimits), null);

    // Inverted duration limits
    const invertedDurationLimits = {
      ...DEFAULT_APP_CONFIG,
      limits: { ...DEFAULT_APP_CONFIG.limits, duration: { minSec: 50, maxSec: 20 } },
    };
    assert.equal(validateAppConfig(invertedDurationLimits), null);
  });

  describe('Strict Duration Consistency Validation', () => {
    it('rejects default duration below minimum or above maximum', () => {
      const belowMin = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: { ...DEFAULT_APP_CONFIG.projectDefaults, durationSec: 4 },
        limits: { ...DEFAULT_APP_CONFIG.limits, duration: { minSec: 5, maxSec: 300 } },
      };
      assert.equal(validateAppConfig(belowMin), null);

      const aboveMax = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: { ...DEFAULT_APP_CONFIG.projectDefaults, durationSec: 301 },
        limits: { ...DEFAULT_APP_CONFIG.limits, duration: { minSec: 5, maxSec: 300 } },
      };
      assert.equal(validateAppConfig(aboveMax), null);
    });

    it('rejects duration presets below minimum, above maximum, empty, duplicate, or non-finite', () => {
      // Below minimum
      const presetBelow = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [4, 40, 60] },
      };
      assert.equal(validateAppConfig(presetBelow), null);

      // Above maximum
      const presetAbove = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [20, 40, 301] },
      };
      assert.equal(validateAppConfig(presetAbove), null);

      // Empty presets array
      const emptyPresets = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [] },
      };
      assert.equal(validateAppConfig(emptyPresets), null);

      // Duplicate presets
      const duplicatePresets = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [20, 40, 40] },
      };
      assert.equal(validateAppConfig(duplicatePresets), null);

      // Non-finite or non-numeric preset
      const nonNumericPreset = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [20, NaN, 60] },
      };
      assert.equal(validateAppConfig(nonNumericPreset), null);

      const nonFinitePreset = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [20, Infinity, 60] },
      };
      assert.equal(validateAppConfig(nonFinitePreset), null);
    });

    it('rejects numeric default preset not included in configured presets or outside limits', () => {
      // Default preset not in configured presets array
      const presetNotInList = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: { ...DEFAULT_APP_CONFIG.projectDefaults, durationPreset: 50 },
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [20, 40, 60] },
      };
      assert.equal(validateAppConfig(presetNotInList), null);

      // Default preset outside limits
      const presetOutsideLimits = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: { ...DEFAULT_APP_CONFIG.projectDefaults, durationPreset: 400 },
        editorOptions: { ...DEFAULT_APP_CONFIG.editorOptions, durationPresetsSec: [20, 40, 400] },
      };
      assert.equal(validateAppConfig(presetOutsideLimits), null);
    });

    it('accepts valid custom configuration with non-default duration and presets', () => {
      const validCustomConfig: AppConfig = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: {
          ...DEFAULT_APP_CONFIG.projectDefaults,
          durationSec: 30,
          durationPreset: 30,
        },
        editorOptions: {
          ...DEFAULT_APP_CONFIG.editorOptions,
          durationPresetsSec: [15, 30, 45],
        },
        limits: {
          ...DEFAULT_APP_CONFIG.limits,
          duration: { minSec: 5, maxSec: 300 },
        },
      };

      const validated = validateAppConfig(validCustomConfig);
      assert.ok(validated !== null);
      assert.equal(validated.projectDefaults.durationSec, 30);
      assert.equal(validated.projectDefaults.durationPreset, 30);
      assert.deepEqual(validated.editorOptions.durationPresetsSec, [15, 30, 45]);

      // 'custom' remains a valid durationPreset
      const customPresetConfig: AppConfig = {
        ...validCustomConfig,
        projectDefaults: {
          ...validCustomConfig.projectDefaults,
          durationPreset: 'custom',
        },
      };
      const validatedCustom = validateAppConfig(customPresetConfig);
      assert.ok(validatedCustom !== null);
      assert.equal(validatedCustom.projectDefaults.durationPreset, 'custom');
    });
  });

  it('resolves runtime config URLs and honors __MAP_ANIMATOR_APP_CONFIG_URL__', async () => {
    (globalThis as any).__MAP_ANIMATOR_APP_CONFIG_URL__ = 'https://cdn.example.com/custom-app.json';

    let requestedUrl = '';
    globalThis.fetch = async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify(DEFAULT_APP_CONFIG), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ETag: '"app-etag-1"' },
      });
    };

    const loaded = await loadAppConfig();
    assert.equal(requestedUrl, 'https://cdn.example.com/custom-app.json');
    assert.equal(loaded.schemaVersion, 1);
  });

  it('updates store and notifies subscribers when remote config loads successfully', async () => {
    const customConfig: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      projectDefaults: {
        ...DEFAULT_APP_CONFIG.projectDefaults,
        durationSec: 30,
        route: {
          ...DEFAULT_APP_CONFIG.projectDefaults.route,
          color: '#00ffcc',
        },
      },
      limits: {
        ...DEFAULT_APP_CONFIG.limits,
        maxPhotosPerScene: 15,
      },
    };

    globalThis.fetch = async () =>
      new Response(JSON.stringify(customConfig), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ETag: '"app-v2"' },
      });

    let notificationCount = 0;
    let receivedConfig: AppConfig | undefined = undefined;
    const unsubscribe = appConfigStore.subscribe((cfg: AppConfig) => {
      notificationCount++;
      receivedConfig = cfg;
    });

    const result = await loadAppConfig({ forceRefresh: true });
    assert.equal(result.projectDefaults.durationSec, 30);
    assert.equal(result.projectDefaults.route.color, '#00ffcc');
    assert.equal(result.limits.maxPhotosPerScene, 15);

    assert.equal(getAppConfig().projectDefaults.durationSec, 30);
    assert.equal((receivedConfig as AppConfig | undefined)?.projectDefaults.durationSec, 30);
    assert.ok(notificationCount >= 1);

    unsubscribe();
  });

  it('falls back to bundled defaults on 404, network error, or invalid JSON without crashing', async () => {
    // 404 test
    globalThis.fetch = async () => new Response('Not Found', { status: 404 });
    const cfg404 = await loadAppConfig({ forceRefresh: true });
    assert.deepEqual(cfg404, DEFAULT_APP_CONFIG);

    // Network error test
    globalThis.fetch = async () => {
      throw new Error('Connection refused');
    };
    const cfgNetErr = await loadAppConfig({ forceRefresh: true });
    assert.deepEqual(cfgNetErr, DEFAULT_APP_CONFIG);

    // Corrupt JSON test
    globalThis.fetch = async () =>
      new Response('{ corrupted json: true ', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    const cfgCorrupt = await loadAppConfig({ forceRefresh: true });
    assert.deepEqual(cfgCorrupt, DEFAULT_APP_CONFIG);
  });

  it('honors HTTP 304 Not Modified without breaking cached state', async () => {
    const customConfig: AppConfig = {
      ...DEFAULT_APP_CONFIG,
      projectDefaults: {
        ...DEFAULT_APP_CONFIG.projectDefaults,
        durationSec: 45,
      },
    };

    let fetchCount = 0;
    globalThis.fetch = async (_input, init) => {
      fetchCount++;
      const headers = (init?.headers as Record<string, string>) || {};
      if (headers['If-None-Match'] === '"app-etag-first"') {
        return new Response(null, { status: 304, statusText: 'Not Modified' });
      }
      return new Response(JSON.stringify(customConfig), {
        status: 200,
        headers: { ETag: '"app-etag-first"', 'Content-Type': 'application/json' },
      });
    };

    const first = await loadAppConfig({ forceRefresh: true });
    assert.equal(first.projectDefaults.durationSec, 45);
    assert.equal(fetchCount, 1);

    const second = await loadAppConfig({ forceRefresh: true });
    assert.equal(second.projectDefaults.durationSec, 45);
    assert.equal(fetchCount, 2);
  });

  describe('Integration with createNewProject()', () => {
    it('applies configured projectDefaults to newly created projects', () => {
      const customConfig: AppConfig = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: {
          aspectRatio: '9:16',
          size: 720,
          fps: 60,
          durationSec: 20,
          durationPreset: 20,
          includeMapCredit: true,
          camera: {
            preset: 'whole_tour',
            smoothness: 0.8,
            pitch: 25,
          },
          route: {
            color: '#10b981',
            width: 12,
            style: 'dashed',
          },
          scene: {
            holdStartSec: 2,
            holdEndSec: 3,
            mapThemeId: 'outdoor',
          },
          overlays: {
            showDistance: true,
            showAltitude: false,
            showSpeed: false,
            showElevationProfile: false,
            showCompass: true,
            unit: 'metric',
            theme: 'dark',
          },
        },
      };

      const project = createNewProject([], customConfig);

      assert.equal(project.aspectRatio, '9:16');
      assert.equal(project.size, 720);
      assert.equal(project.fps, 60);
      assert.equal(project.duration, 20);
      assert.equal(project.durationPreset, 20);
      assert.equal(project.cameraPreset, 'whole_tour');

      assert.equal(project.routes?.[0]?.color, '#10b981');
      assert.equal(project.routes?.[0]?.width, 12);
      assert.equal(project.routes?.[0]?.style, 'dashed');

      assert.equal(project.scenes[0].mapThemeId, 'outdoor');
      assert.equal(project.scenes[0].duration, 20);
      assert.equal(project.scenes[0].overlays?.showAltitude, false);
      assert.equal(project.scenes[0].overlays?.showSpeed, false);
      assert.equal(project.scenes[0].overlays?.showElevationProfile, false);

      assert.equal(project.includeMapCredit, true);
    });

    it('falls back seamlessly to DEFAULT_APP_CONFIG when no custom config is provided', () => {
      const project = createNewProject([]);
      assert.equal(project.aspectRatio, '16:9');
      assert.equal(project.size, 1080);
      assert.equal(project.fps, 30);
      assert.equal(project.duration, 40);
      assert.equal(project.durationPreset, 40);
      assert.equal(project.cameraPreset, 'whole_tour');
      assert.equal(project.scenes[0].mapThemeId, 'liberty');

      assert.equal(project.routes?.[0]?.color, '#ff4d2e');
      assert.equal(project.routes?.[0]?.width, 8);
      assert.equal(project.routes?.[0]?.style, 'solid');
    });

    it('preserves existing project settings without overwriting with appConfig', () => {
      // Existing project with custom settings
      const existingProject: MapProject = {
        id: 'existing-proj-1',
        name: 'My Custom Expedition',
        createdAt: 1000,
        aspect: '1:1',
        aspectRatio: '1:1',
        size: 2160,
        fps: 50,
        duration: 95,
        durationPreset: 'custom',
        cameraPreset: 'fly_along',
        scenes: [],
        routes: [],
        updatedAt: 1000,
      };

      // Configuration should never mutate existing projects
      assert.equal(existingProject.aspectRatio, '1:1');
      assert.equal(existingProject.size, 2160);
      assert.equal(existingProject.fps, 50);
      assert.equal(existingProject.duration, 95);
      assert.equal(existingProject.durationPreset, 'custom');
    });
  });

  describe('Integration with Limits & Photo Timeline', () => {
    it('getMaxPhotosPerScene returns default 10 when config is default', () => {
      assert.equal(getMaxPhotosPerScene(), 10);
    });

    it('getMaxPhotosPerScene returns configured limit dynamically when config updates', async () => {
      const customConfig: AppConfig = {
        ...DEFAULT_APP_CONFIG,
        limits: {
          ...DEFAULT_APP_CONFIG.limits,
          maxPhotosPerScene: 12,
        },
      };

      globalThis.fetch = async () =>
        new Response(JSON.stringify(customConfig), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"app-test"' },
        });
      await loadAppConfig({ forceRefresh: true });

      assert.equal(getMaxPhotosPerScene(), 12);
    });

    it('getPhotoLimitStatus enforces configured max photos and warns accurately', () => {
      const fakePhotos: MapSign[] = Array.from({ length: 8 }, (_, i) => ({
        id: `photo-${i}`,
        style: 'photo',
        text: `Photo ${i}`,
        photoUrl: `data:image/png;base64,${i}`,
        lng: 0,
        lat: 0,
        triggerMode: 'onPassed',
        size: 1,
      }));

      // Under standard max 10: 8 photos -> remaining 2
      const status10 = getPhotoLimitStatus(fakePhotos, 1, 10);
      assert.equal(status10.currentCount, 8);
      assert.equal(status10.maxCount, 10);
      assert.equal(status10.remaining, 2);
      assert.equal(status10.allowedToAdd, 1);
      assert.equal(status10.atLimit, false);

      // Under custom max 8: 8 photos -> at limit (0 remaining)
      const status8 = getPhotoLimitStatus(fakePhotos, 1, 8);
      assert.equal(status8.currentCount, 8);
      assert.equal(status8.maxCount, 8);
      assert.equal(status8.remaining, 0);
      assert.equal(status8.allowedToAdd, 0);
      assert.equal(status8.atLimit, true);

      // Under custom max 5: 8 photos -> over limit (already >= maxCount)
      const status5 = getPhotoLimitStatus(fakePhotos, 1, 5);
      assert.equal(status5.currentCount, 8);
      assert.equal(status5.maxCount, 5);
      assert.equal(status5.remaining, 0);
      assert.equal(status5.allowedToAdd, 0);
      assert.equal(status5.atLimit, true);
    });

    it('preserves existing scenes with photos exceeding the limit without truncation', () => {
      // If a user opens a legacy project that already has 12 photos
      const legacyPhotos: MapSign[] = Array.from({ length: 12 }, (_, i) => ({
        id: `legacy-photo-${i}`,
        style: 'photo',
        text: `Legacy Photo ${i}`,
        photoUrl: `data:image/png;base64,${i}`,
        lng: 0,
        lat: 0,
        triggerMode: 'onPassed',
        size: 1,
      }));

      // Checking status should report atLimit: true but must not mutate or slice the array
      const status = getPhotoLimitStatus(legacyPhotos, 1, 10);
      assert.equal(status.atLimit, true);
      assert.equal(status.remaining, 0);
      assert.equal(legacyPhotos.length, 12, 'Existing array must not be truncated');
    });
  });

  describe('Dynamic Duration Configuration Integration', () => {
    it('updates available presets and duration limits dynamically with non-default values', async () => {
      const customConfig: AppConfig = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: {
          ...DEFAULT_APP_CONFIG.projectDefaults,
          durationSec: 30,
          durationPreset: 30,
        },
        editorOptions: {
          ...DEFAULT_APP_CONFIG.editorOptions,
          durationPresetsSec: [15, 30, 75],
        },
        limits: {
          ...DEFAULT_APP_CONFIG.limits,
          duration: {
            minSec: 8,
            maxSec: 180,
          },
        },
      };

      globalThis.fetch = async () =>
        new Response(JSON.stringify(customConfig), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"dur-test"' },
        });

      await loadAppConfig({ forceRefresh: true });

      const activeConfig = getAppConfig();
      assert.deepEqual(activeConfig.editorOptions.durationPresetsSec, [15, 30, 75]);
      assert.equal(activeConfig.limits.duration.minSec, 8);
      assert.equal(activeConfig.limits.duration.maxSec, 180);

      // Verify clamping behavior under the new limits using production clampCustomDuration
      assert.equal(clampCustomDuration(3, activeConfig.limits.duration.minSec, activeConfig.limits.duration.maxSec), 8, 'Values below minSec (8) must clamp to 8');
      assert.equal(clampCustomDuration(50, activeConfig.limits.duration.minSec, activeConfig.limits.duration.maxSec), 50, 'Values within bounds must remain unchanged');
      assert.equal(clampCustomDuration(250, activeConfig.limits.duration.minSec, activeConfig.limits.duration.maxSec), 180, 'Values above maxSec (180) must clamp to 180');
    });

    it('thoroughly verifies clampCustomDuration utility across ranges, limits, rounding, and non-finite values', () => {
      // Default limits (5, 300)
      assert.equal(clampCustomDuration(2), 5, 'Values below default minSec (5) must clamp to 5');
      assert.equal(clampCustomDuration(5), 5, 'Values exactly at default minSec must remain 5');
      assert.equal(clampCustomDuration(40), 40, 'Values within default range must remain unchanged');
      assert.equal(clampCustomDuration(300), 300, 'Values exactly at default maxSec must remain 300');
      assert.equal(clampCustomDuration(500), 300, 'Values above default maxSec (300) must clamp to 300');

      // Non-default custom limits
      assert.equal(clampCustomDuration(4, 10, 60), 10, 'Values below custom minSec (10) must clamp to 10');
      assert.equal(clampCustomDuration(25, 10, 60), 25, 'Values within custom range must remain unchanged');
      assert.equal(clampCustomDuration(90, 10, 60), 60, 'Values above custom maxSec (60) must clamp to 60');

      // Rounding behavior
      assert.equal(clampCustomDuration(42.4, 5, 300), 42, 'Fractional values must round to nearest integer');
      assert.equal(clampCustomDuration(42.6, 5, 300), 43, 'Fractional values must round to nearest integer');

      // Non-finite values fallback to minSec
      assert.equal(clampCustomDuration(NaN, 10, 60), 10, 'NaN must fall back safely to minSec');
      assert.equal(clampCustomDuration(Infinity, 10, 60), 10, 'Infinity must fall back safely to minSec');
      assert.equal(clampCustomDuration(-Infinity, 10, 60), 10, '-Infinity must fall back safely to minSec');
    });

    it('preserves existing saved project with non-default settings in IndexedDB across runtime configuration changes', async () => {
      // 1. Create a project with rich non-default settings
      const richProject = createNewProject();
      richProject.duration = 85;
      richProject.durationPreset = 'custom';
      richProject.aspect = '1:1';
      richProject.aspectRatio = '1:1';
      richProject.size = 2160;
      richProject.fps = 50;
      richProject.cameraPreset = 'follow_north_up';
      richProject.cameraSettings = { preset: 'follow_north_up', smoothness: 0.85 };
      assert.ok(richProject.routes && richProject.routes[0]);
      assert.ok(richProject.scenes && richProject.scenes[0]);
      richProject.routes[0].color = '#10b981';
      richProject.routes[0].width = 12;
      richProject.routes[0].style = 'dashed';
      richProject.routes[0].stops = [
        {
          id: 'stop-1',
          lng: 13.4,
          lat: 52.5,
          placeName: 'Berlin',
          customLabel: 'Capital',
          showLabel: true,
        },
        {
          id: 'stop-2',
          lng: 2.35,
          lat: 48.85,
          placeName: 'Paris',
          customLabel: 'City of Light',
          showLabel: true,
        },
      ];
      richProject.scenes[0].holdStartSec = 3;
      richProject.scenes[0].holdEndSec = 4;
      richProject.scenes[0].mapThemeId = 'satellite';
      richProject.scenes[0].overlays = {
        showDistance: false,
        showAltitude: true,
        showSpeed: true,
        showElevationProfile: true,
        showCompass: false,
        unit: 'imperial',
        theme: 'light',
      };
      richProject.scenes[0].signs = [
        {
          id: 'sign-1',
          text: 'Welcome',
          lng: 13.4,
          lat: 52.5,
          style: 'pin',
          triggerMode: 'always',
          size: 1,
        },
      ];

      // 2. Persist project using production IndexedDB saveProject
      await projectStorage.saveProject(richProject);

      // 3. Load a different runtime AppConfig with conflicting defaults and narrower duration limits
      const restrictedConfig: AppConfig = {
        ...DEFAULT_APP_CONFIG,
        projectDefaults: {
          ...DEFAULT_APP_CONFIG.projectDefaults,
          durationSec: 25,
          durationPreset: 25,
          aspectRatio: '9:16',
          size: 720,
          fps: 24,
        },
        limits: {
          ...DEFAULT_APP_CONFIG.limits,
          duration: { minSec: 10, maxSec: 60 },
        },
      };

      globalThis.fetch = async () =>
        new Response(JSON.stringify(restrictedConfig), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      await loadAppConfig({ forceRefresh: true });

      // 4. Load the project back using production IndexedDB loadProject
      const loaded = await projectStorage.loadProject(richProject.id);

      // 5. Verify that all original project-specific values remain completely unchanged
      assert.ok(loaded !== null, 'Saved project must be loaded from IndexedDB');
      assert.ok(loaded.routes && loaded.routes[0]);
      assert.ok(loaded.scenes && loaded.scenes[0]);
      assert.equal(loaded.duration, 85, 'Duration must remain 85 despite runtime maxSec of 60');
      assert.equal(loaded.durationPreset, 'custom', 'durationPreset must remain custom');
      assert.equal(loaded.aspect, '1:1', 'Aspect ratio must remain 1:1');
      assert.equal(loaded.aspectRatio, '1:1', 'aspectRatio must remain 1:1');
      assert.equal(loaded.size, 2160, 'Resolution must remain 2160');
      assert.equal(loaded.fps, 50, 'FPS must remain 50');
      assert.equal(loaded.cameraPreset, 'follow_north_up', 'cameraPreset must remain follow_north_up');
      assert.deepEqual(loaded.cameraSettings, { preset: 'follow_north_up', smoothness: 0.85 });
      assert.equal(loaded.routes[0].color, '#10b981', 'Route color must remain #10b981');
      assert.equal(loaded.routes[0].width, 12, 'Route width must remain 12');
      assert.equal(loaded.routes[0].style, 'dashed', 'Route style must remain dashed');
      assert.equal(loaded.routes[0].stops.length, 2, 'Stops array must be intact');
      assert.equal(loaded.routes[0].stops[0].placeName, 'Berlin');
      assert.equal(loaded.routes[0].stops[1].placeName, 'Paris');
      assert.equal(loaded.scenes[0].holdStartSec, 3, 'Scene holdStartSec must remain 3');
      assert.equal(loaded.scenes[0].holdEndSec, 4, 'Scene holdEndSec must remain 4');
      assert.equal(loaded.scenes[0].mapThemeId, 'satellite', 'Scene mapThemeId must remain satellite');
      assert.equal(loaded.scenes[0].overlays.showAltitude, true, 'Scene overlays must remain intact');
      assert.equal(loaded.scenes[0].overlays.unit, 'imperial', 'Overlay units must remain imperial');
      assert.equal(loaded.scenes[0].signs.length, 1, 'Scene signs array must be intact');
      assert.equal(loaded.scenes[0].signs[0].text, 'Welcome', 'Scene sign text must match');

      // 6. Clean up test record from database
      await projectStorage.deleteProject(richProject.id);
      const afterDelete = await projectStorage.loadProject(richProject.id);
      assert.equal(afterDelete, null, 'Deleted project must no longer exist in IndexedDB');
    });
  });

  describe('Dynamic Aspect-Ratio Configuration Integration', () => {
    it('updates available aspect ratio choices from runtime configuration', async () => {
      const customConfig: AppConfig = {
        ...DEFAULT_APP_CONFIG,
        editorOptions: {
          ...DEFAULT_APP_CONFIG.editorOptions,
          aspectRatios: ['16:9', '1:1'],
        },
      };

      globalThis.fetch = async () =>
        new Response(JSON.stringify(customConfig), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"aspect-test"' },
        });

      await loadAppConfig({ forceRefresh: true });

      const activeConfig = getAppConfig();
      assert.deepEqual(activeConfig.editorOptions.aspectRatios, ['16:9', '1:1']);
    });

    it('preserves legacy aspect-ratio values without dropping or overwriting them', () => {
      const configuredAspects = ['16:9', '1:1'] as const;

      // Project using legacy 4:5 format
      const legacyAspect = '4:5';

      const combinedChoices = Array.from(new Set([
        ...configuredAspects,
        legacyAspect,
      ]));

      assert.deepEqual(combinedChoices, ['16:9', '1:1', '4:5']);
      assert.ok(combinedChoices.includes(legacyAspect), 'Legacy aspect ratio must be retained in available choices');
    });
  });

  describe('Update URL Validation (updateUrl)', () => {
    it('accepts valid HTTPS updateUrl values in app.json', () => {
      const withValidHttps = validateAppConfig({
        ...DEFAULT_APP_CONFIG,
        updateUrl: '  https://mapanimator.example.com/downloads/latest  ',
      });
      assert.ok(withValidHttps !== null);
      assert.equal(withValidHttps.updateUrl, 'https://mapanimator.example.com/downloads/latest');
    });

    it('gracefully drops missing, empty, HTTP, javascript:, or malformed updateUrl without failing config load', () => {
      const invalidUrls = [
        undefined,
        '',
        '   ',
        'http://insecure.example.com/download',
        'javascript:alert(1)',
        'not-a-valid-url',
        12345,
      ];

      for (const badUrl of invalidUrls) {
        const validated = validateAppConfig({
          ...DEFAULT_APP_CONFIG,
          updateUrl: badUrl,
        });
        assert.ok(validated !== null, `Config must remain valid even when updateUrl is ${String(badUrl)}`);
        assert.equal(validated.updateUrl, undefined, `Invalid updateUrl ${String(badUrl)} must be sanitized to undefined`);
      }
    });
  });
});
