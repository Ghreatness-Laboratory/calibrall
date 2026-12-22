export interface CachedFetchOptions {
  ttlMs?: number;
  bypassCache?: boolean;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

export interface CachedFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache?: boolean;
  error?: string;
}

const memoryCache = new Map<string, { data: any; status: number; ok: boolean; expiresAt: number }>();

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

export async function cachedFetchJson<T = any>(
  url: string,
  options: CachedFetchOptions = {}
): Promise<CachedFetchResult<T>> {
  const ttlMs = options.ttlMs ?? 60_000;
  const now = Date.now();
  if (!options.bypassCache) {
    const cached = memoryCache.get(url);
    if (cached && cached.expiresAt > now) {
      return { ok: cached.ok, status: cached.status, data: cached.data as T, fromCache: true };
    }
  }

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
    if (res.ok && ttlMs > 0) {
      memoryCache.set(url, { data, status: res.status, ok: res.ok, expiresAt: now + ttlMs });
    }
    return { ok: res.ok, status: res.status, data, fromCache: false };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err?.message || 'Network request failed',
    };
  }
}
