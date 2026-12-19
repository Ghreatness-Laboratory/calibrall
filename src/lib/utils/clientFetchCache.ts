export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache?: boolean;
  error?: string;
}

export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

interface CacheEntry {
  expiresAt: number;
  result: CachedFetchResult<any>;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<CachedFetchResult<any>>>();

export function bustClientFetchCache(prefixOrUrl?: string): void {
  if (!prefixOrUrl) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key === prefixOrUrl || key.startsWith(prefixOrUrl) || key.includes(prefixOrUrl)) {
      memoryCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const ttlMs = options.ttlMs ?? 60_000;
  const now = Date.now();

  if (!options.bypassCache && ttlMs > 0) {
    const cached = memoryCache.get(url);
    if (cached && cached.expiresAt > now) {
      return { ...cached.result, fromCache: true };
    }
  }

  if (!options.bypassCache) {
    const pending = inFlight.get(url);
    if (pending) return pending as Promise<CachedFetchResult<T>>;
  }

  const req = (async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: options.headers,
        signal: options.signal,
      });
      let data: T | null = null;
      try {
        data = (await res.json()) as T;
      } catch {
        data = null;
      }
      const result: CachedFetchResult<T> = {
        ok: res.ok,
        status: res.status,
        data,
        fromCache: false,
      };
      if (res.ok && ttlMs > 0) {
        memoryCache.set(url, { expiresAt: Date.now() + ttlMs, result });
      }
      return result;
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: err?.message || 'Network request failed',
      };
    } finally {
      inFlight.delete(url);
    }
  })();

  if (!options.bypassCache) {
    inFlight.set(url, req);
  }
  return req;
}
