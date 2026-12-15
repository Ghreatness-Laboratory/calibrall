export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  fetchInit?: RequestInit;
}

export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

interface CacheRecord {
  data: any;
  status: number;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheRecord>();
const inflightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefixOrUrl?: string): void {
  if (!prefixOrUrl) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key === prefixOrUrl || key.startsWith(prefixOrUrl)) {
      memoryCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options?: CachedFetchOptions
): Promise<CachedFetchResult<T>> {
  const ttlMs = Math.max(0, options?.ttlMs ?? 60_000);
  const bypass = Boolean(options?.bypassCache);
  const now = Date.now();

  if (!bypass && ttlMs > 0) {
    const hit = memoryCache.get(url);
    if (hit && hit.expiresAt > now) {
      return {
        ok: hit.status >= 200 && hit.status < 300,
        status: hit.status,
        data: hit.data as T,
        fromCache: true,
      };
    }
  }

  if (!bypass) {
    const existing = inflightRequests.get(url);
    if (existing) {
      return existing as Promise<CachedFetchResult<T>>;
    }
  }

  const run = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        ...options?.fetchInit,
      });
      let parsed: T | null = null;
      try {
        parsed = (await res.json()) as T;
      } catch {
        parsed = null;
      }
      if (res.ok && ttlMs > 0 && parsed !== null) {
        memoryCache.set(url, {
          data: parsed,
          status: res.status,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return {
        ok: res.ok,
        status: res.status,
        data: parsed,
        fromCache: false,
      };
    } catch {
      return {
        ok: false,
        status: 0,
        data: null,
        fromCache: false,
      };
    } finally {
      inflightRequests.delete(url);
    }
  })();

  if (!bypass) {
    inflightRequests.set(url, run);
  }
  return run;
}
