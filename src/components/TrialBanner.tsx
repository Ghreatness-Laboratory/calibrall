'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { getPaidRenewalBannerState } from '@/lib/tiers';

export default function TrialBanner() {
  const { user, isAuthenticated, isAdmin } = useAuth();

  const paidRenewalState = getPaidRenewalBannerState({
    entitlementStatus: user?.entitlementStatus,
    tier: user?.tier,
    tierExpiresAt: user?.tierExpiresAt,
    cancelAtPeriodEnd: user?.cancelAtPeriodEnd,
    isAdmin,
  });

  const showPaidRenewalBanner = Boolean(
    isAuthenticated && user && !isAdmin && paidRenewalState.showRenewalBanner
  );

  if (!showPaidRenewalBanner) {
    return null;
  }

  const toneClass =
    paidRenewalState.tone === 'red'
      ? 'bg-[var(--danger-soft)] border-t border-[var(--danger)]/35 text-[var(--danger)]'
      : 'bg-amber-500/15 border-t border-amber-500/35 text-amber-700 dark:text-amber-300';
  const ctaClass =
    paidRenewalState.tone === 'red'
      ? 'bg-[var(--danger)] text-white'
      : 'bg-amber-500 text-slate-950';

  return (
    <div className={toneClass} data-testid="paid-renewal-banner" data-tone={paidRenewalState.tone}>
      <div className="max-w-[430px] md:max-w-4xl lg:max-w-7xl mx-auto px-4 py-1.5 flex items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <div className="min-w-0 truncate font-semibold">{paidRenewalState.label}</div>
        </div>

        <Link
          href="/pricing"
          className={`min-h-[28px] px-2.5 rounded-[8px] text-[11.5px] font-bold inline-flex items-center gap-1 transition-opacity hover:opacity-90 shrink-0 ${ctaClass}`}
        >
          <span>Renew now</span>
          <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
    </div>
  );
}
