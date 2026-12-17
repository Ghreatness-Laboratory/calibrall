export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
  error?: string;
}

interface CacheEntry {
  data: any;
  status: number;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefixOrUrl?: string): void {
  if (!prefixOrUrl) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.includes(prefixOrUrl)) {
      memoryCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options?: {
    ttlMs?: number;
    bypassCache?: boolean;
    fetchInit?: RequestInit;
  }
): Promise<CachedFetchResult<T>> {
  const ttlMs = options?.ttlMs ?? 60_000;
  const bypassCache = Boolean(options?.bypassCache);
  const now = Date.now();

  if (!bypassCache) {
    const cached = memoryCache.get(url);
    if (cached && cached.expiresAt > now) {
      return {
        ok: true,
        status: cached.status,
        data: cached.data as T,
        fromCache: true,
      };
    }
    const existing = inFlight.get(url);
    if (existing) {
      return existing as Promise<CachedFetchResult<T>>;
    }
  }

  const run = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        ...options?.fetchInit,
        cache: bypassCache ? 'no-store' : options?.fetchInit?.cache ?? 'default',
      });
      const text = await res.text();
      let parsed: T | null = null;
      if (text) {
        try {
          parsed = JSON.parse(text) as T;
        } catch {
          parsed = null;
        }
      }
      if (res.ok && parsed !== null && ttlMs > 0) {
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
        error: res.ok ? undefined : `HTTP ${res.status}`,
      };
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        data: null,
        fromCache: false,
        error: err?.message || 'Network error',
      };
    } finally {
      inFlight.delete(url);
    }
  })();

  if (!bypassCache) {
    inFlight.set(url, run);
  }
  return run;
}
