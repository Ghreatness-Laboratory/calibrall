interface CacheEntry<T> {
  status: number;
  ok: boolean;
  data: T | null;
  error?: string;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();
const inFlight = new Map<string, Promise<CacheEntry<any>>>();

export interface CachedFetchOptions extends RequestInit {
  ttlMs?: number;
  bypassCache?: boolean;
}

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  fromCache?: boolean;
}

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const { ttlMs = 60_000, bypassCache = false, ...fetchInit } = options;
  const method = (fetchInit.method || 'GET').toUpperCase();
  const key = `${method}:${url}`;
  const now = Date.now();

  if (!bypassCache && method === 'GET') {
    const hit = memoryCache.get(key);
    if (hit && hit.expiresAt > now) {
      return { ok: hit.ok, status: hit.status, data: hit.data, error: hit.error, fromCache: true };
    }
    const existing = inFlight.get(key);
    if (existing) {
      const resolved = await existing;
      return {
        ok: resolved.ok,
        status: resolved.status,
        data: resolved.data,
        error: resolved.error,
        fromCache: false,
      };
    }
  }

  const reqPromise = (async (): Promise<CacheEntry<T>> => {
    try {
      const res = await fetch(url, {
        credentials: 'same-origin',
        ...fetchInit,
      });
      let data: T | null = null;
      try {
        data = (await res.json()) as T;
      } catch {
        data = null;
      }
      const entry: CacheEntry<T> = {
        ok: res.ok,
        status: res.status,
        data,
        error: res.ok ? undefined : (data as any)?.error || `HTTP ${res.status}`,
        expiresAt: Date.now() + ttlMs,
      };
      if (method === 'GET' && res.ok && ttlMs > 0) {
        if (memoryCache.size > 100) {
          const oldest = memoryCache.keys().next().value;
          if (oldest) memoryCache.delete(oldest);
        }
        memoryCache.set(key, entry);
      }
      return entry;
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: err?.message || 'Network request failed',
        expiresAt: 0,
      };
    } finally {
      inFlight.delete(key);
    }
  })();

  if (method === 'GET' && !bypassCache) {
    inFlight.set(key, reqPromise);
  }

  const resolved = await reqPromise;
  return {
    ok: resolved.ok,
    status: resolved.status,
    data: resolved.data,
    error: resolved.error,
    fromCache: false,
  };
}

export function bustClientFetchCache(pattern?: string): void {
  if (!pattern) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.includes(pattern)) {
      memoryCache.delete(key);
    }
  }
}
