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

const SPORT_BAR_HEIGHT_PX = 57;

export default function TopSportBar() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const lastScrollYRef = useRef<number>(0);
  const hiddenRef = useRef<boolean>(false);
  const [isCompactHidden, setIsCompactHidden] = useState<boolean>(false);

  const shouldShow =
    isAuthenticated &&
    SPORT_BAR_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    ) &&
    !/^\/matches\/[^/]+$/.test(pathname);

  const applyHidden = (nextHidden: boolean) => {
    if (hiddenRef.current === nextHidden) return;
    hiddenRef.current = nextHidden;
    setIsCompactHidden(nextHidden);
    if (typeof document !== 'undefined') {
      document.documentElement.style.setProperty(
        '--sport-bar-offset',
        nextHidden ? '0px' : `${SPORT_BAR_HEIGHT_PX}px`
      );
    }
  };

  // Reset visibility when navigating between routes
  useEffect(() => {
    hiddenRef.current = false;
    setIsCompactHidden(false);
    if (typeof window !== 'undefined') {
      lastScrollYRef.current = Math.max(0, window.scrollY);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.style.setProperty(
        '--sport-bar-offset',
        shouldShow ? `${SPORT_BAR_HEIGHT_PX}px` : '0px'
      );
    }
  }, [pathname, shouldShow]);

  // Ensure offset resets to 0 on unmount
  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--sport-bar-offset', '0px');
      }
    };
  }, []);

  // GPU-composited hide on scroll down, show on scroll up (no layout height shift)
  useEffect(() => {
    if (!shouldShow || typeof window === 'undefined') return;
    lastScrollYRef.current = Math.max(0, window.scrollY);

    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const y = Math.max(0, window.scrollY);
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight
        );
        // Ignore rubber-band overscroll bounce at the bottom edge
        if (maxScroll > 0 && y >= maxScroll - 40) {
          lastScrollYRef.current = y;
          return;
        }

        const delta = y - lastScrollYRef.current;

        if (y < 64) {
          applyHidden(false);
          lastScrollYRef.current = y;
        } else if (delta > 16) {
          applyHidden(true);
          lastScrollYRef.current = y;
        } else if (delta < -16) {
          applyHidden(false);
          lastScrollYRef.current = y;
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [shouldShow]);

  if (!shouldShow) {
    return null;
  }

  return (
    <>
      {/* Constant-height spacer in document flow so hiding the bar never shifts scrollY */}
      <div aria-hidden="true" style={{ height: `${SPORT_BAR_HEIGHT_PX}px` }} />

      <div
        data-testid="persistent-sport-switcher"
        aria-hidden={isCompactHidden}
        className={`fixed left-0 right-0 z-30 bg-[var(--bg-sticky)] backdrop-blur-sm border-b border-[var(--line)] transition-transform duration-200 ease-out will-change-transform ${
          isCompactHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
        style={{
          top: 'var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px)))',
          height: `${SPORT_BAR_HEIGHT_PX}px`,
        }}
      >
        <div className="max-w-[430px] md:max-w-4xl lg:max-w-7xl mx-auto px-4 h-full flex items-center">
          <SportSwitcher />
        </div>
      </div>
    </>
  );
}
