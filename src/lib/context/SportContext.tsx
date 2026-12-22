'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { SportFilter } from '@/types';

interface SportContextType {
  sport: SportFilter;
  setSport: (newSport: SportFilter) => void;
  isSwitching: boolean;
  isHydrated: boolean;
}

const SportContext = createContext<SportContextType>({
  sport: 'football',
  setSport: () => {},
  isSwitching: false,
  isHydrated: false,
});

const STORAGE_KEY = 'matchmind_selected_sport';

function parseSportValue(val: string | null | undefined): SportFilter | null {
  const clean = (val || '').trim().toLowerCase();
  if (clean === 'football' || clean === 'basketball' || clean === 'all') {
    return clean;
  }
  return null;
}

function SportContextProviderInner({ children }: { children: React.ReactNode }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [sport, setSportState] = useState<SportFilter>('football');
  const [isSwitching, setIsSwitching] = useState<boolean>(false);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);

  // Initialize sport from URL or localStorage
  useEffect(() => {
    let initialSport: SportFilter = 'football';

    // 1. Check URL query param
    const paramSport = parseSportValue(searchParams.get('sport'));
    if (paramSport) {
      initialSport = paramSport;
      try {
        localStorage.setItem(STORAGE_KEY, initialSport);
      } catch {
        // Safe fallback
      }
    } else {
      // 2. Check localStorage
      try {
        const storedSport = parseSportValue(localStorage.getItem(STORAGE_KEY));
        if (storedSport) {
          initialSport = storedSport;
        }
      } catch {
        // Safe fallback
      }
    }

    setSportState(initialSport);
    setIsHydrated(true);
  }, [searchParams]);

  const setSport = useCallback((newSport: SportFilter) => {
    if (newSport === sport) return;

    setIsSwitching(true);
    setSportState(newSport);

    // Save to localStorage
    try {
      localStorage.setItem(STORAGE_KEY, newSport);
    } catch {
      // Safe fallback
    }

    // Update URL param without full page reload
    const currentParams = new URLSearchParams(Array.from(searchParams.entries()));
    currentParams.set('sport', newSport);
    const newUrl = `${pathname}?${currentParams.toString()}`;
    router.replace(newUrl, { scroll: false });

    // Reset switching state after brief transition to show smooth skeleton
    setTimeout(() => {
      setIsSwitching(false);
    }, 280);
  }, [sport, searchParams, pathname, router]);

  return (
    <SportContext.Provider value={{ sport, setSport, isSwitching, isHydrated }}>
      {children}
    </SportContext.Provider>
  );
}

export function SportProvider({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<>{children}</>}>
      <SportContextProviderInner>{children}</SportContextProviderInner>
    </Suspense>
  );
}

export function useSport() {
  return useContext(SportContext);
}
