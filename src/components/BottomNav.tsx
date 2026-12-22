'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Calendar, BarChart2, Award, Bookmark, User } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { useSport } from '@/lib/context/SportContext';
import { isPublicPagePath } from '@/lib/auth/routeAccess';

export default function BottomNav() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const { sport } = useSport();
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        setIsKeyboardOpen(true);
      }
    };

    const handleFocusOut = () => {
      setIsKeyboardOpen(false);
    };

    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  if (isKeyboardOpen) return null;
  if (!isAuthenticated || isPublicPagePath(pathname)) return null;

  const isFixturesActive = pathname.startsWith('/fixtures') || pathname.startsWith('/matches');
  const isAnalysisActive =
    pathname.startsWith('/predictions') ||
    pathname.startsWith('/picks') ||
    pathname.startsWith('/markets') ||
    pathname.startsWith('/slips') ||
    pathname.startsWith('/slip-scan');
  const isRecordActive = pathname.startsWith('/performance') || pathname.startsWith('/record');
  const isSavedActive = pathname.startsWith('/saved');
  const isAccountActive =
    pathname.startsWith('/account') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/pricing') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/responsible-use') ||
    pathname.startsWith('/methodology');

  const sportQuery = sport && sport !== 'football' ? `?sport=${encodeURIComponent(sport)}` : '';

  const tabs = [
    {
      id: 'fixtures',
      label: 'Fixtures',
      href: `/fixtures${sportQuery}`,
      icon: Calendar,
      isActive: isFixturesActive,
    },
    {
      id: 'analysis',
      label: 'Analysis',
      href: `/predictions${sportQuery}`,
      icon: BarChart2,
      isActive: isAnalysisActive,
    },
    {
      id: 'record',
      label: 'Record',
      href: `/performance${sportQuery}`,
      icon: Award,
      isActive: isRecordActive,
    },
    {
      id: 'saved',
      label: 'Saved',
      href: `/saved${sportQuery}`,
      icon: Bookmark,
      isActive: isSavedActive,
    },
    {
      id: 'account',
      label: 'Account',
      href: '/account',
      icon: User,
      isActive: isAccountActive,
    },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[#111815] border-t border-[var(--line)] flex flex-col justify-start overflow-hidden"
      style={{
        height: 'calc(62px + max(16px, env(safe-area-inset-bottom, 0px)))',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div className="relative w-full max-w-[430px] mx-auto h-[62px] min-w-0">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-3 z-10 bg-gradient-to-r from-[#111815] to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-3 z-10 bg-gradient-to-l from-[#111815] to-transparent"
        />
        <div className="flex items-center h-full w-full overflow-x-auto scrollbar-none px-2.5 gap-0.5 min-w-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <Link
                key={tab.id}
                href={tab.href}
                prefetch={true}
                aria-current={tab.isActive ? 'page' : undefined}
                className="min-w-[64px] flex-1 min-h-[44px] flex flex-col items-center justify-center gap-1 transition-all duration-150 touch-press select-none rounded-[12px] shrink-0"
              >
                <Icon
                  className={`w-[22px] h-[22px] transition-colors ${
                    tab.isActive ? 'text-[var(--accent)]' : 'text-[var(--text-2)]'
                  }`}
                  strokeWidth={tab.isActive ? 2.2 : 1.75}
                />
                <span
                  className={`text-[10.5px] leading-none whitespace-nowrap transition-colors ${
                    tab.isActive ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-2)] font-medium'
                  }`}
                >
                  {tab.label}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
