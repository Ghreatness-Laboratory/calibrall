import { revalidateTag, unstable_cache } from 'next/cache';

export const CACHE_TAGS = {
  fixtures: 'fixtures',
  picks: 'picks',
  markets: 'markets',
  performance: 'performance',
  competitions: 'competitions',
  basketball: 'basketball',
} as const;

export const ALL_READ_CACHE_TAGS: string[] = [
  CACHE_TAGS.fixtures,
  CACHE_TAGS.picks,
  CACHE_TAGS.markets,
  CACHE_TAGS.performance,
  CACHE_TAGS.competitions,
  CACHE_TAGS.basketball,
];

function isOutsideNextCacheContextError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('incrementalCache missing') ||
    msg.includes('staticGenerationAsyncStorage') ||
    msg.includes('Invariant: incrementalCache') ||
    msg.includes('called outside a request scope')
  );
}

/**
 * Wraps Next.js `unstable_cache` with a safe fallback when executed inside
 * standalone Node/tsx unit-test scripts outside a Next.js server request context.
 * IMPORTANT: Returned values must be JSON-serializable (no Map/Set).
 */
export function cachedQuery<TArgs extends any[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  keyParts: string[],
  options: { revalidate: number; tags: string[] }
): (...args: TArgs) => Promise<TResult> {
  const wrapped = unstable_cache(fn, keyParts, {
    revalidate: options.revalidate,
    tags: options.tags,
  });

  return async (...args: TArgs): Promise<TResult> => {
    if (process.env.NODE_ENV === 'test') {
      return fn(...args);
    }
    try {
      return await wrapped(...args);
    } catch (err) {
      if (isOutsideNextCacheContextError(err)) {
        return fn(...args);
      }
      throw err;
    }
  };
}

/**
 * Safely invalidates Next.js Data Cache tags without failing in non-Next test scripts.
 */
export function invalidateCacheTags(tags: string[] = ALL_READ_CACHE_TAGS): void {
  const uniqueTags = Array.from(new Set(tags.filter(Boolean)));
  for (const tag of uniqueTags) {
    try {
      revalidateTag(tag);
    } catch {
      // Safe no-op outside Next.js request/cache context
    }
  }
}
