interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<any>>();

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  fromCache?: boolean;
}

export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  headers?: HeadersInit;
}

export function bustClientFetchCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T = any>(
  url: string,
  options?: CachedFetchOptions
): Promise<CachedFetchResult<T>> {
  const ttlMs = options?.ttlMs ?? 30_000;
  const now = Date.now();
  if (!options?.bypassCache) {
    const hit = memoryCache.get(url);
    if (hit && hit.expiresAt > now) {
      return { ok: true, status: 200, data: hit.data as T, fromCache: true };
    }
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: options?.headers,
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (res.ok && ttlMs > 0) {
      memoryCache.set(url, { data, expiresAt: now + ttlMs });
    }
    return {
      ok: res.ok,
      status: res.status,
      data: data as T | null,
      error: !res.ok ? data?.error || `HTTP ${res.status}` : undefined,
      fromCache: false,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err?.message || 'Network error',
      fromCache: false,
    };
  }
}
