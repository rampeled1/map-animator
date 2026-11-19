import type {
  CachedConfigRecord,
  ConfigStorageAdapter,
  RuntimeConfigDescriptor,
} from './config.types.ts';

export function createLocalStorageAdapter(): ConfigStorageAdapter {
  return {
    getItem(key: string): string | null {
      try {
        if (typeof localStorage === 'undefined') return null;
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      try {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(key, value);
      } catch {
        // Ignore storage quota or privacy-mode errors
      }
    },
    removeItem(key: string): void {
      try {
        if (typeof localStorage === 'undefined') return;
        localStorage.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    },
  };
}

export function resolveRuntimeConfigUrl<T extends { schemaVersion: number }>(
  descriptor: RuntimeConfigDescriptor<T>,
  overrideUrl?: string
): string {
  // 1. Explicit runtime URL override
  if (overrideUrl && overrideUrl.trim()) {
    return overrideUrl.trim();
  }

  // 2. Global runtime overrides (domain-specific URL, domain map, or shared base URL)
  if (typeof globalThis !== 'undefined') {
    const g = globalThis as Record<string, unknown>;
    if (descriptor.globalUrlKey) {
      const direct = g[descriptor.globalUrlKey];
      if (typeof direct === 'string' && direct.trim()) {
        return direct.trim();
      }
    }
    const domainUrls = g.__MAP_ANIMATOR_CONFIG_URLS__;
    if (domainUrls && typeof domainUrls === 'object') {
      const specific = (domainUrls as Record<string, unknown>)[descriptor.domain];
      if (typeof specific === 'string' && specific.trim()) {
        return specific.trim();
      }
    }
    const baseUrl = g.__MAP_ANIMATOR_CONFIG_BASE_URL__;
    if (typeof baseUrl === 'string' && baseUrl.trim()) {
      return `${baseUrl.trim().replace(/\/+$/, '')}/${descriptor.domain}.json`;
    }
  }

  // 3. Optional build-time environment overrides
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (env) {
    if (descriptor.envUrlKey && env[descriptor.envUrlKey]?.trim()) {
      return env[descriptor.envUrlKey]!.trim();
    }
    if (env.VITE_CONFIG_BASE_URL?.trim()) {
      return `${env.VITE_CONFIG_BASE_URL.trim().replace(/\/+$/, '')}/${descriptor.domain}.json`;
    }
  }

  // 4. Bundled same-origin fallback
  return descriptor.defaultPath;
}

export interface ConfigStore<T extends { schemaVersion: number }> {
  get: () => T;
  load: (options?: { url?: string; forceRefresh?: boolean }) => Promise<T>;
  refresh: (url?: string) => Promise<T>;
  subscribe: (listener: (data: T) => void) => () => void;
  getCacheMetadata: () => { etag?: string; lastModified?: string; fetchedAt: number } | null;
  setForTesting: (data: T) => void;
  resetForTesting: () => void;
}

export function createConfigStore<T extends { schemaVersion: number }>(
  descriptor: RuntimeConfigDescriptor<T>,
  storage: ConfigStorageAdapter = createLocalStorageAdapter()
): ConfigStore<T> {
  const readCachedRecord = (): CachedConfigRecord<T> | null => {
    try {
      const raw = storage.getItem(descriptor.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CachedConfigRecord<T>>;
      if (parsed.schemaVersion !== descriptor.schemaVersion) return null;
      const validated = descriptor.validate(parsed.data);
      if (!validated) return null;
      return {
        schemaVersion: descriptor.schemaVersion,
        data: validated,
        etag: typeof parsed.etag === 'string' ? parsed.etag : undefined,
        lastModified: typeof parsed.lastModified === 'string' ? parsed.lastModified : undefined,
        fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : 0,
      };
    } catch {
      return null;
    }
  };

  const writeCachedRecord = (record: CachedConfigRecord<T>): void => {
    try {
      storage.setItem(descriptor.storageKey, JSON.stringify(record));
    } catch {
      // Ignore serialization/storage errors
    }
  };

  let cachedRecord: CachedConfigRecord<T> | null = readCachedRecord();
  let activeData: T = cachedRecord?.data ?? descriptor.defaultData;
  let inFlightLoad: Promise<T> | null = null;
  let latestRequestId = 0;
  const listeners = new Set<(data: T) => void>();

  const notifyListeners = () => {
    for (const listener of listeners) {
      listener(activeData);
    }
  };

  const load = async (options?: { url?: string; forceRefresh?: boolean }): Promise<T> => {
    if (inFlightLoad && !options?.forceRefresh) {
      return inFlightLoad;
    }

    const url = resolveRuntimeConfigUrl(descriptor, options?.url);
    const requestId = ++latestRequestId;
    let run: Promise<T> | null = null;
    run = (async () => {
      try {
        if (typeof fetch !== 'function') {
          return activeData;
        }

        const headers: Record<string, string> = {};
        if (!options?.forceRefresh && cachedRecord) {
          if (cachedRecord.etag) headers['If-None-Match'] = cachedRecord.etag;
          if (cachedRecord.lastModified) headers['If-Modified-Since'] = cachedRecord.lastModified;
        }

        const res = await fetch(url, {
          cache: 'no-cache',
          ...(Object.keys(headers).length > 0 ? { headers } : {}),
        });

        // If a newer request has started, discard this response completely
        if (requestId !== latestRequestId) {
          return activeData;
        }

        if (res.status === 304 && cachedRecord) {
          cachedRecord = { ...cachedRecord, fetchedAt: Date.now() };
          writeCachedRecord(cachedRecord);
          return activeData;
        }

        if (!res.ok) {
          return activeData;
        }

        const rawJson: unknown = await res.json();

        // Check requestId again after asynchronous JSON parsing
        if (requestId !== latestRequestId) {
          return activeData;
        }

        const validated = descriptor.validate(rawJson);
        if (!validated) {
          // Never replace a valid cached/default config with invalid content
          return activeData;
        }

        const etag = res.headers?.get?.('etag') ?? undefined;
        const lastModified = res.headers?.get?.('last-modified') ?? undefined;
        cachedRecord = {
          schemaVersion: descriptor.schemaVersion,
          data: validated,
          ...(etag ? { etag } : {}),
          ...(lastModified ? { lastModified } : {}),
          fetchedAt: Date.now(),
        };
        activeData = validated;
        writeCachedRecord(cachedRecord);
        notifyListeners();
        return activeData;
      } catch {
        // Network/JSON failure: retain last-known-valid cached config or bundled defaults
        return activeData;
      } finally {
        if (run && inFlightLoad === run) {
          inFlightLoad = null;
        }
      }
    })();

    inFlightLoad = run;
    return run;
  };

  return {
    get: () => activeData,
    load,
    refresh: (url?: string) => load({ url, forceRefresh: true }),
    subscribe: (listener: (data: T) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getCacheMetadata: () =>
      cachedRecord
        ? {
            etag: cachedRecord.etag,
            lastModified: cachedRecord.lastModified,
            fetchedAt: cachedRecord.fetchedAt,
          }
        : null,
    setForTesting: (data: T) => {
      activeData = data;
      notifyListeners();
    },
    resetForTesting: () => {
      cachedRecord = null;
      activeData = descriptor.defaultData;
      inFlightLoad = null;
      storage.removeItem?.(descriptor.storageKey);
    },
  };
}
