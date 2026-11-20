import { describe, it, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_EXPIRATION_DATE_ISO,
  APP_EXPIRATION_TIMESTAMP_MS,
  APP_EXPIRED_TITLE,
  APP_EXPIRED_MESSAGE,
  evaluateAppAccess,
  getAppAccessState,
} from './appAccessService.ts';
import { startCanvasRecording } from '../utils/videoRecorder.ts';
import { createNewProject, projectStorage } from '../utils/indexedDbStorage.ts';

// Minimal in-memory IndexedDB harness when running in Node.js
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
        const db = mockDatabases.get(name);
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

describe('Application Version Expiration Service', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('defines exact hardcoded UTC expiration timestamp at 2027-03-28T00:00:00.000Z', () => {
    assert.equal(APP_EXPIRATION_DATE_ISO, '2027-03-28T00:00:00.000Z');
    assert.equal(APP_EXPIRATION_TIMESTAMP_MS, Date.UTC(2027, 2, 28, 0, 0, 0, 0));
    assert.equal(APP_EXPIRED_TITLE, 'Your version of Map Animator has expired.');
    assert.equal(APP_EXPIRED_MESSAGE, 'Please update the application to continue.');
  });

  it('evaluates exact UTC boundary conditions accurately', () => {
    const oneMsBefore = Date.parse('2027-03-27T23:59:59.999Z');
    const exactBoundary = Date.parse('2027-03-28T00:00:00.000Z');
    const oneMsAfter = Date.parse('2027-03-28T00:00:00.001Z');

    const beforeState = evaluateAppAccess(oneMsBefore, 'https://mapanimator.example.com/update');
    assert.equal(beforeState.isExpired, false);
    assert.equal(beforeState.canCreateProject, true);
    assert.equal(beforeState.canExportVideo, true);
    assert.equal(beforeState.canCreateRoute, true);
    assert.equal(beforeState.updateUrl, 'https://mapanimator.example.com/update');

    const atBoundaryState = evaluateAppAccess(exactBoundary, 'https://mapanimator.example.com/update');
    assert.equal(atBoundaryState.isExpired, true);
    assert.equal(atBoundaryState.canCreateProject, false);
    assert.equal(atBoundaryState.canExportVideo, false);
    assert.equal(atBoundaryState.canCreateRoute, false);

    const afterState = evaluateAppAccess(oneMsAfter);
    assert.equal(afterState.isExpired, true);
    assert.equal(afterState.canCreateProject, false);
    assert.equal(afterState.canExportVideo, false);
    assert.equal(afterState.canCreateRoute, false);
    assert.equal(afterState.updateUrl, undefined);
  });

  it('uses Date.now() in getAppAccessState() without any production bypass', () => {
    mock.method(Date, 'now', () => Date.parse('2027-03-27T23:59:59.999Z'));
    const active = getAppAccessState('https://mapanimator.example.com/download');
    assert.equal(active.isExpired, false);
    assert.equal(active.canCreateProject, true);
    assert.equal(active.canExportVideo, true);
    assert.equal(active.canCreateRoute, true);

    mock.method(Date, 'now', () => Date.parse('2027-03-28T00:00:00.000Z'));
    const expired = getAppAccessState('https://mapanimator.example.com/download');
    assert.equal(expired.isExpired, true);
    assert.equal(expired.canCreateProject, false);
    assert.equal(expired.canExportVideo, false);
    assert.equal(expired.canCreateRoute, false);
    assert.equal(expired.updateUrl, 'https://mapanimator.example.com/download');
  });

  it('blocks direct calls to startCanvasRecording() at and after expiration', () => {
    const dummyContainer = { querySelector: () => null } as unknown as HTMLElement;

    // Before expiration: passes expiration check and fails only on missing <canvas>
    mock.method(Date, 'now', () => Date.parse('2027-03-27T23:59:59.999Z'));
    assert.throws(
      () => startCanvasRecording(dummyContainer, 'Test', { durationSec: 10, fps: 30 }),
      /No map canvas available for rendering/
    );

    // At exact expiration: blocked by expiration guard before touching DOM/canvas
    mock.method(Date, 'now', () => Date.parse('2027-03-28T00:00:00.000Z'));
    assert.throws(
      () => startCanvasRecording(dummyContainer, 'Test', { durationSec: 10, fps: 30 }),
      /Your version of Map Animator has expired/
    );
  });

  it('keeps expiration state restricted even if modal visibility is toggled closed', () => {
    mock.method(Date, 'now', () => Date.parse('2027-04-01T12:00:00.000Z'));

    let modalOpen = true;
    const closeModal = () => {
      modalOpen = false;
    };

    const stateWhileOpen = getAppAccessState();
    assert.equal(stateWhileOpen.isExpired, true);

    closeModal();
    assert.equal(modalOpen, false);

    const stateAfterClose = getAppAccessState();
    assert.equal(stateAfterClose.isExpired, true);
    assert.equal(stateAfterClose.canCreateProject, false);
    assert.equal(stateAfterClose.canExportVideo, false);
    assert.equal(stateAfterClose.canCreateRoute, false);
  });

  it('allows opening, editing (including routes/stops), and saving existing projects after expiration', async () => {
    // Create & save project before expiration
    mock.method(Date, 'now', () => Date.parse('2026-11-20T12:00:00.000Z'));
    const existing = createNewProject();
    existing.name = 'Pre-Expiration Alps Trip';
    existing.routes![0].stops = [
      {
        id: 'stop-1',
        lng: 11.4,
        lat: 47.26,
        placeName: 'Innsbruck',
        customLabel: 'Innsbruck',
        showLabel: true,
      },
    ];
    await projectStorage.saveProject(existing);

    // Advance clock past expiration
    mock.method(Date, 'now', () => Date.parse('2027-05-01T00:00:00.000Z'));
    assert.equal(getAppAccessState().isExpired, true);

    // Existing project can still be loaded, edited, and saved
    const loaded = await projectStorage.loadProject(existing.id);
    assert.ok(loaded !== null);
    assert.equal(loaded.name, 'Pre-Expiration Alps Trip');

    loaded.name = 'Updated Alps Trip After Expiration';
    loaded.routes![0].stops.push({
      id: 'stop-2',
      lng: 11.35,
      lat: 46.49,
      placeName: 'Bolzano',
      customLabel: 'Bolzano',
      showLabel: true,
    });
    await projectStorage.saveProject(loaded);

    const reloaded = await projectStorage.loadProject(existing.id);
    assert.ok(reloaded !== null);
    assert.equal(reloaded.name, 'Updated Alps Trip After Expiration');
    assert.equal(reloaded.routes![0].stops.length, 2);

    await projectStorage.deleteProject(existing.id);
  });
});
