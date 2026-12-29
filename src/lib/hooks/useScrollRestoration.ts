'use client';

import { useEffect, useRef } from 'react';

const PREFIX = 'calibrall_scroll_v1:';
const MAX_AGE_MS = 30 * 60_000;

/**
 * Remembers the page scroll position for `key` and restores it once `ready` is true
 * (content has rendered). Lets people open a match analysis and come back to the same spot.
 */
export function useScrollRestoration(key: string, ready: boolean) {
  const restoredFor = useRef<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      try {
        window.sessionStorage.setItem(
          PREFIX + key,
          JSON.stringify({ y: window.scrollY, at: Date.now() })
        );
      } catch {
        // storage unavailable
      }
    };
    const onScroll = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        save();
      }, 150);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', save);
      if (timer) clearTimeout(timer);
    };
  }, [key]);

  useEffect(() => {
    if (!ready || restoredFor.current === key) return;
    restoredFor.current = key;
    try {
      const raw = window.sessionStorage.getItem(PREFIX + key);
      if (!raw) return;
      const { y, at } = JSON.parse(raw) as { y: number; at: number };
      if (!Number.isFinite(y) || y <= 0 || Date.now() - at > MAX_AGE_MS) return;
      requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
    } catch {
      // ignore
    }
  }, [key, ready]);
}
