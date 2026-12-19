interface CacheEntry<T = any> {
  data: T;
  status: number;
  ok: boolean;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<{ ok: boolean; status: number; data: any }>>();

export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  signal?: AbortSignal;
}

export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache?: boolean;
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const ttlMs = options.ttlMs ?? 60_000;
  const now = Date.now();

  if (!options.bypassCache) {
    const cached = memoryCache.get(url);
    if (cached && cached.expiresAt > now) {
      return {
        ok: cached.ok,
        status: cached.status,
        data: cached.data as T,
        fromCache: true,
      };
    }

    const existing = inFlight.get(url);
    if (existing) {
      const res = await existing;
      return { ...res, fromCache: true };
    }
  }

  const reqPromise = (async () => {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        signal: options.signal,
      });
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      const result = { ok: res.ok, status: res.status, data };
      if (res.ok && ttlMs > 0) {
        memoryCache.set(url, {
          ...result,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return result;
    } catch {
      return { ok: false, status: 0, data: null };
    } finally {
      inFlight.delete(url);
    }
  })();

  if (!options.bypassCache) {
    inFlight.set(url, reqPromise);
  }

  return reqPromise;
}

export function bustClientFetchCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.includes(prefix)) {
      memoryCache.delete(key);
    }
  }
}
