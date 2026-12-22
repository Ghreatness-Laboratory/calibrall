'use client';

import React, { useEffect, useRef } from 'react';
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

  const shouldShow =
    isAuthenticated &&
    SPORT_BAR_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    ) &&
    !/^\/matches\/[^/]+$/.test(pathname);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!shouldShow || !barRef.current) {
      document.documentElement.style.setProperty('--sport-bar-offset', '0px');
      return;
    }

    const updateOffset = () => {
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
  }, [shouldShow]);

  if (!shouldShow) {
    return null;
  }

  return (
    <div
      ref={barRef}
      data-testid="persistent-sport-switcher"
      className="sticky z-30 -mx-4 px-4 py-1.5 mb-2 bg-[var(--bg)]/95 backdrop-blur-sm border-b border-[var(--line)]/60"
      style={{ top: 'var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px)))' }}
    >
      <SportSwitcher />
    </div>
  );
}
