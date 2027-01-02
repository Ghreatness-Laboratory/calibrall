'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import ThemeToggle from '@/components/ThemeToggle';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  Sliders,
  User,
  Lock,
  Contrast,
  Search,
  LogOut,
  CreditCard,
  Menu,
  X,
  Users,
} from 'lucide-react';
import DesktopInstallButton from '@/components/pwa/DesktopInstallButton';
import DropdownInstallItem from '@/components/pwa/DropdownInstallItem';
import TrialBanner from '@/components/TrialBanner';
import { useSport } from '@/lib/context/SportContext';
import { useAuth } from '@/lib/context/AuthContext';
import { sanitizeNextRedirect } from '@/lib/auth/redirectUtils';

export default function Navbar() {
  const pathname = usePathname();
  const { sport } = useSport();
  const { user, isAuthenticated, isAdmin, signOutAndClearCaches } = useAuth();
  const isBasketball = sport === 'basketball';
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [publicMenuOpen, setPublicMenuOpen] = useState(false);
  const [portalMounted, setPortalMounted] = useState(false);
  const [isMonochrome, setIsMonochrome] = useState<boolean>(false);
  const [utcTime, setUtcTime] = useState<string>('');
  const headerRef = useRef<HTMLElement>(null);

  const isFixtureDetail = /^\/matches\/[^/]+$/.test(pathname);

  useEffect(() => {
    setPortalMounted(true);
  }, []);

  useEffect(() => {
    setPublicMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!publicMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPublicMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [publicMenuOpen]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof window === 'undefined') return;

    const updateOffset = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 0) {
        document.documentElement.style.setProperty('--app-header-offset', `${Math.ceil(rect.height)}px`);
      } else {
        document.documentElement.style.removeProperty('--app-header-offset');
      }
    };

    updateOffset();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateOffset) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateOffset);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateOffset);
    };
  }, [
    isFixtureDetail,
    isAuthenticated,
    user?.entitlementStatus,
    user?.trialDaysRemaining,
    user?.tierExpiresAt,
    user?.cancelAtPeriodEnd,
    user?.pendingTier,
  ]);

  useEffect(() => {
    try {
      const updateTime = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        const d = new Date();
        setUtcTime(
          d.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })
        );
      };
      updateTime();
      const interval = setInterval(updateTime, 60000);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', updateTime);
      }
      return () => {
        clearInterval(interval);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', updateTime);
        }
      };
    } catch {
      // safe fallback
    }
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('calibrall_monochrome_mode') === 'true';
      setIsMonochrome(saved);
      if (saved) {
        document.documentElement.classList.add('monochrome');
      }
    } catch {
      // safe fallback
    }
  }, []);

  const toggleMonochrome = () => {
    const next = !isMonochrome;
    setIsMonochrome(next);
    try {
      if (next) {
        document.documentElement.classList.add('monochrome');
        localStorage.setItem('calibrall_monochrome_mode', 'true');
      } else {
        document.documentElement.classList.remove('monochrome');
        localStorage.setItem('calibrall_monochrome_mode', 'false');
      }
    } catch (e) {
      console.error('Failed to save monochrome state', e);
    }
  };

  const hasModelAccess = user?.hasModelAccess !== false;
  const gatedHref = (path: string) => (hasModelAccess ? path : '/pricing');

  const navLinks = [
    { label: 'Fixtures', href: gatedHref('/fixtures'), matchPrefixes: ['/fixtures', '/matches'] },
    { label: 'Analysis', href: gatedHref('/predictions'), matchPrefixes: ['/predictions', '/picks', '/slips', '/slip-scan'] },
    { label: 'Markets', href: gatedHref('/markets'), matchPrefixes: ['/markets'] },
    { label: 'Record', href: gatedHref('/performance'), matchPrefixes: ['/performance', '/record'] },
    { label: 'Watchlist', href: gatedHref('/saved'), matchPrefixes: ['/saved'] },
    { label: 'Creators', href: '/creators', matchPrefixes: ['/creators'] },
  ];

  const userInitial = (user?.displayName || user?.email || 'U').trim().charAt(0).toUpperCase();
  const tierLabel = isAdmin
    ? 'Admin (Full)'
    : user?.entitlementStatus === 'expired'
    ? 'Free'
    : user?.tier
    ? user.tier.charAt(0).toUpperCase() + user.tier.slice(1)
    : 'Free';

  return (
    <header
      ref={headerRef}
      className={`${
        isFixtureDetail ? 'hidden md:block' : 'block'
      } fixed top-0 left-0 right-0 z-40 bg-[var(--bg)] border-b border-[var(--line)]`}
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="max-w-[430px] md:max-w-4xl lg:max-w-7xl mx-auto px-4">
        <div className="flex items-center justify-between min-h-[54px] py-1 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href={isAuthenticated ? gatedHref('/fixtures') : '/'}
              className="flex items-center gap-2.5 group touch-press min-h-[44px]"
            >
              <div className="w-[36px] h-[36px] min-w-[36px] min-h-[36px] rounded-[10px] overflow-hidden border border-[var(--line)] flex items-center justify-center bg-[#EEF2F0] shrink-0">
                <Image
                  src="/assets/aistudio/calibrall-profile-light_3415fbe5.png"
                  alt="Calibrall logo"
                  width={36}
                  height={36}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
              <span className="font-display text-[16px] font-bold text-[var(--text)] leading-none group-hover:text-[var(--accent)] transition-colors whitespace-nowrap tracking-[-0.015em]">
                Calibrall
              </span>
            </Link>

            {isAuthenticated && (
              <nav aria-label="Desktop and tablet navigation" className="hidden md:flex items-center gap-0.5 lg:gap-1 ml-3 lg:ml-6 overflow-x-auto scrollbar-none">
                {navLinks.map((item) => {
                  const active = item.matchPrefixes.some((p) => pathname.startsWith(p));
                  return (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={`min-h-[44px] px-2 lg:px-3 flex items-center rounded-[12px] text-[12.5px] lg:text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[var(--surface-2)] text-[var(--accent)] font-semibold'
                          : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            )}
          </div>

          {isAuthenticated ? (
            <div className="flex items-center gap-2 shrink-0">
              <DesktopInstallButton />

              <Link
                href="/fixtures"
                className="hidden sm:flex w-[36px] h-[36px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] items-center justify-center transition-colors touch-press"
                title="Browse fixtures"
                aria-label="Browse fixtures"
              >
                <Search className="w-4 h-4" strokeWidth={2} />
              </Link>

              {utcTime && (
                <span className="hidden sm:inline text-[11px] tabular-nums text-[var(--text-2)] font-medium">
                  {utcTime}
                </span>
              )}

              <div className="relative">
                <button
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  type="button"
                  className="w-[36px] h-[36px] min-w-[36px] min-h-[36px] rounded-full border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--accent)] flex items-center justify-center text-[12.5px] font-semibold transition-colors touch-press outline-none focus-visible:border-[var(--accent)]"
                  title="Account menu"
                  aria-label="Account menu"
                >
                  {userInitial}
                </button>

                {userDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-60 bg-[var(--surface)] border border-[var(--line)] rounded-[14px] py-1.5 z-50 text-[12.5px]">
                    <div className="px-3.5 py-2.5 border-b border-[var(--line)]">
                      <p className="font-semibold text-[var(--text)] text-[13px] truncate">
                        {user?.displayName || user?.email || 'Member'}
                      </p>
                      <p className="text-[11px] text-[var(--text-2)] truncate mt-0.5">
                        {user?.email}
                      </p>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-[11px] text-[var(--text-2)]">Access tier:</span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)] text-[10.5px] font-semibold">
                          {tierLabel}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[10.5px] text-[var(--text-3)]">
                        {isBasketball
                          ? 'Basketball totals engine'
                          : sport === 'all'
                          ? 'Multi sport probability engine'
                          : 'Football probability engine'}
                      </div>
                    </div>
                    <div className="py-1">
                      <DropdownInstallItem onSelect={() => setUserDropdownOpen(false)} />

                      <button
                        onClick={toggleMonochrome}
                        type="button"
                        className="w-full min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-left text-[12.5px]"
                      >
                        <Contrast className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
                        <span>{isMonochrome ? 'Color mode' : 'Monochrome mode'}</span>
                      </button>

                      <ThemeToggle />

                      <Link
                        href="/account"
                        onClick={() => setUserDropdownOpen(false)}
                        className="min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-[12.5px]"
                      >
                        <Sliders className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
                        Account &amp; preferences
                      </Link>

                      <Link
                        href="/pricing"
                        onClick={() => setUserDropdownOpen(false)}
                        className="min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-[12.5px]"
                      >
                        <CreditCard className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
                        Tier details
                      </Link>

                      <Link
                        href="/about"
                        onClick={() => setUserDropdownOpen(false)}
                        className="min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-[12.5px]"
                      >
                        <User className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
                        About Calibrall
                      </Link>

                      <Link
                        href="/creators"
                        onClick={() => setUserDropdownOpen(false)}
                        className="min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-[12.5px]"
                      >
                        <User className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
                        Creators
                      </Link>

                      <Link
                        href="/community"
                        onClick={() => setUserDropdownOpen(false)}
                        className="min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-[12.5px]"
                      >
                        <Users className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
                        Community
                      </Link>

                      {isAdmin && (
                        <Link
                          href="/admin"
                          onClick={() => setUserDropdownOpen(false)}
                          className="min-h-[44px] flex items-center px-3.5 text-[var(--accent)] hover:bg-[var(--surface-2)] text-[12.5px] font-medium"
                        >
                          <Lock className="w-4 h-4 mr-2.5 text-[var(--accent)]" strokeWidth={2} />
                          System admin
                        </Link>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setUserDropdownOpen(false);
                          signOutAndClearCaches('/login');
                        }}
                        className="w-full min-h-[44px] flex items-center px-3.5 text-[var(--danger)] hover:bg-[var(--danger-soft)] text-left text-[12.5px] font-medium"
                      >
                        <LogOut className="w-4 h-4 mr-2.5" strokeWidth={2} />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            (() => {
              const isPublicSubpage =
                pathname &&
                pathname !== '/' &&
                pathname !== '/login' &&
                pathname !== '/signup' &&
                pathname !== '/forgot-password' &&
                pathname !== '/reset-password' &&
                !pathname.startsWith('/auth');
              const authNextQuery = isPublicSubpage
                ? `?next=${encodeURIComponent(sanitizeNextRedirect(pathname))}`
                : '';
              return (
                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    href={`/login${authNextQuery}`}
                    className="min-h-[36px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[12.5px] font-medium text-[var(--text)] flex items-center justify-center whitespace-nowrap touch-press"
                  >
                    Log in
                  </Link>
                  <Link
                    href={`/signup${authNextQuery}`}
                    className="min-h-[36px] px-3 rounded-[10px] bg-[var(--accent-fill)] hover:opacity-95 text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center justify-center whitespace-nowrap touch-press"
                  >
                    Sign up
                  </Link>
                  <button
                    type="button"
                    onClick={() => setPublicMenuOpen(true)}
                    aria-label="Open menu"
                    aria-expanded={publicMenuOpen}
                    data-testid="public-menu-button"
                    className="w-[36px] h-[36px] min-w-[36px] min-h-[36px] rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text)] flex items-center justify-center transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)]"
                  >
                    <Menu className="w-4 h-4" strokeWidth={2} />
                  </button>
                </div>
              );
            })()
          )}
        </div>
      </div>
      <TrialBanner />

      {!isAuthenticated &&
        portalMounted &&
        publicMenuOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-[2px] flex items-end justify-center md:items-center md:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            data-testid="public-menu-sheet"
            onClick={() => setPublicMenuOpen(false)}
          >
            <div
              className="w-full max-w-[430px] bg-[var(--surface)] border-t md:border border-[var(--line)] rounded-t-[20px] md:rounded-[20px] overflow-hidden"
              style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
                <span className="font-display text-[15px] font-semibold text-[var(--text)]">
                  Menu
                </span>
                <button
                  type="button"
                  onClick={() => setPublicMenuOpen(false)}
                  aria-label="Close menu"
                  className="w-9 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center touch-press"
                >
                  <X className="w-4 h-4" strokeWidth={2} />
                </button>
              </div>
              <nav aria-label="Public navigation menu" className="p-3 space-y-1.5">
                {[
                  { label: 'Home', href: '/' },
                  { label: 'About', href: '/about' },
                  { label: 'Creators', href: '/creators' },
                  { label: 'Community', href: '/community' },
                  { label: 'Support Calibrall', href: '/support' },
                ].map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setPublicMenuOpen(false)}
                      className={`min-h-[46px] px-4 rounded-[12px] flex items-center text-[14px] transition-colors border ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                          : 'bg-transparent border-transparent text-[var(--text)] font-medium hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
                <ThemeToggle className="min-h-[46px] px-4 rounded-[12px] flex items-center text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] text-left" />
              </nav>
            </div>
          </div>,
          document.body
        )}
    </header>
  );
}
