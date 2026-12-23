'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import SportSwitcher from '@/components/SportSwitcher';
import { useAuth } from '@/lib/context/AuthContext';

const SPORT_BAR_PREFIXES = [
  '/fixtures',
  '/matches',
  '/predictions',
  '/picks',
  '/markets',
  '/performance',
  '/record',
  '/dashboard',
  '/saved',
];

export default function TopSportBar() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const barRef = useRef<HTMLDivElement>(null);
  const lastScrollYRef = useRef<number>(0);
  const [isCompactHidden, setIsCompactHidden] = useState<boolean>(false);

  const shouldShow =
    isAuthenticated &&
    SPORT_BAR_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    ) &&
    !/^\/matches\/[^/]+$/.test(pathname);

  // Reset visibility when navigating between routes
  useEffect(() => {
    setIsCompactHidden(false);
    if (typeof window !== 'undefined') {
      lastScrollYRef.current = window.scrollY;
    }
  }, [pathname]);

  // Hide sport pills on scroll down, show on scroll up
  useEffect(() => {
    if (!shouldShow || typeof window === 'undefined') return;
    lastScrollYRef.current = window.scrollY;

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY;
        const delta = y - lastScrollYRef.current;

        if (y < 48) {
          setIsCompactHidden(false);
        } else if (delta > 8) {
          setIsCompactHidden(true);
        } else if (delta < -8) {
          setIsCompactHidden(false);
        }

        lastScrollYRef.current = y;
        ticking = false;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, [shouldShow]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!shouldShow || !barRef.current) {
      document.documentElement.style.setProperty('--sport-bar-offset', '0px');
      return;
    }

    if (isCompactHidden) {
      document.documentElement.style.setProperty('--sport-bar-offset', '0px');
      return;
    }

    const updateOffset = () => {
      if (isCompactHidden) {
        document.documentElement.style.setProperty('--sport-bar-offset', '0px');
        return;
      }
      const rect = barRef.current?.getBoundingClientRect();
      if (rect && rect.height > 0) {
        document.documentElement.style.setProperty('--sport-bar-offset', `${Math.ceil(rect.height)}px`);
      }
    };

    updateOffset();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateOffset) : null;
    ro?.observe(barRef.current);
    window.addEventListener('resize', updateOffset);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateOffset);
      document.documentElement.style.setProperty('--sport-bar-offset', '0px');
    };
  }, [shouldShow, isCompactHidden]);

  if (!shouldShow) {
    return null;
  }

  return (
    <div
      ref={barRef}
      data-testid="persistent-sport-switcher"
      aria-hidden={isCompactHidden}
      className={`sticky z-30 -mx-4 px-4 bg-[var(--bg-sticky)] backdrop-blur-sm overflow-hidden transition-[max-height,opacity,padding] duration-200 ease-out ${
        isCompactHidden
          ? 'max-h-0 opacity-0 py-0 pointer-events-none border-b border-transparent'
          : 'max-h-[60px] opacity-100 py-2 border-b border-[var(--line)]'
      }`}
      style={{ top: 'var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px)))' }}
    >
      <SportSwitcher />
    </div>
  );
}
