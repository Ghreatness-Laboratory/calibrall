export interface CachedFetchOptions {
  ttlMs?: number;
  force?: boolean;
  bypassCache?: boolean;
  fetchInit?: RequestInit;
}

export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T;
}

interface CacheEntry<T = unknown> {
  value: CachedFetchResult<T>;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<CachedFetchResult<any>>>();

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const { ttlMs = 30_000, force = false, bypassCache = false, fetchInit } = options;
  const skipCache = Boolean(force || bypassCache);
  const now = Date.now();

  if (!skipCache) {
    const existing = memoryCache.get(url);
    if (existing && existing.expiresAt > now) {
      return existing.value as CachedFetchResult<T>;
    }
    const inflight = inFlightRequests.get(url);
    if (inflight) {
      return inflight as Promise<CachedFetchResult<T>>;
    }
  }

  const reqPromise: Promise<CachedFetchResult<T>> = (async () => {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...fetchInit,
    });
    const text = await res.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    const result: CachedFetchResult<T> = {
      ok: res.ok,
      status: res.status,
      data: data as T,
    };
    if (res.ok && ttlMs > 0) {
      memoryCache.set(url, {
        value: result,
        expiresAt: Date.now() + ttlMs,
      });
    }
    return result;
  })().finally(() => {
    inFlightRequests.delete(url);
  });

  inFlightRequests.set(url, reqPromise);
  return reqPromise;
}

export function bustClientFetchCache(urlPrefixOrExact?: string): void {
  if (!urlPrefixOrExact) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key === urlPrefixOrExact || key.startsWith(urlPrefixOrExact)) {
      memoryCache.delete(key);
    }
  }
}
