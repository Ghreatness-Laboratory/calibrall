'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/context/AuthContext';

export default function Footer() {
  const { isAuthenticated, user } = useAuth();
  const hasModelAccess = user?.hasModelAccess !== false;
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-8 pb-[calc(94px+env(safe-area-inset-bottom,0px))] md:pb-8 border-t border-[var(--line)] pt-5 text-[12px] text-[var(--text-2)]">
      <div className="max-w-[430px] md:max-w-4xl lg:max-w-7xl mx-auto px-4 space-y-3">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12px] text-[var(--text-2)]">
          <Link href="/about" className="hover:text-[var(--text)] transition-colors">
            About
          </Link>
          <Link href="/how-it-works" className="hover:text-[var(--text)] transition-colors">
            How it works
          </Link>
          <Link href="/support" className="hover:text-[var(--text)] transition-colors">
            Support
          </Link>
          <Link href="/creators" className="hover:text-[var(--text)] transition-colors">
            Creators
          </Link>
          <Link href="/terms" className="hover:text-[var(--text)] transition-colors">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-[var(--text)] transition-colors">
            Privacy
          </Link>
          {isAuthenticated ? (
            <>
              <Link
                href={hasModelAccess ? '/fixtures' : '/pricing?reason=trial_ended'}
                className="hover:text-[var(--text)] transition-colors"
              >
                Fixtures
              </Link>
              <Link
                href={hasModelAccess ? '/markets' : '/pricing?reason=trial_ended'}
                className="hover:text-[var(--text)] transition-colors"
              >
                Markets
              </Link>
              <Link
                href={hasModelAccess ? '/performance' : '/pricing?reason=trial_ended'}
                className="hover:text-[var(--text)] transition-colors"
              >
                Record
              </Link>
              <Link href="/account" className="hover:text-[var(--text)] transition-colors">
                Account
              </Link>
            </>
          ) : (
            <>
              <Link href="/login" className="hover:text-[var(--text)] transition-colors">
                Log in
              </Link>
              <Link href="/signup" className="hover:text-[var(--text)] transition-colors">
                Start 7-day free trial
              </Link>
            </>
          )}
        </div>

        <div className="pt-2 border-t border-[var(--line)] text-center text-[11px] text-[var(--text-3)] space-y-1 max-w-2xl mx-auto leading-relaxed">
          <p className="font-medium text-[var(--text-2)]">
            18+ only. Predictions are probabilities, not guarantees. Gamble responsibly.
          </p>
          <p className="text-[10.5px] text-[var(--text-3)]">
            © 2024 to {currentYear} Calibrall. Every call, on record.
          </p>
        </div>
      </div>
    </footer>
  );
}
