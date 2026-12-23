'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Calendar,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
import {
  TIER_ORDER,
  TIER_RULES,
  ADMIN_OVERRIDE_RULE,
  formatMonthlyPrice,
  formatNaira,
  getPaidRenewalBannerState,
  getTierRank,
  isPaidPlanId,
  type AccountTierId,
  type PaidPlanId,
} from '@/lib/tiers';
import ChangePlanSheet, { type PlanStateResponse } from '@/components/ChangePlanSheet';

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function PricingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const cancelledParam = searchParams.get('cancelled');
  const reference = searchParams.get('reference') || searchParams.get('trxref');
  const { user, isAuthenticated, isAdmin, refreshProfile } = useAuth();

  const [planState, setPlanState] = useState<PlanStateResponse | null>(null);
  const [checkingOutPlan, setCheckingOutPlan] = useState<PaidPlanId | null>(null);
  const [confirmUpgradePlan, setConfirmUpgradePlan] = useState<PaidPlanId | null>(null);
  const [mutatingAction, setMutatingAction] = useState<string | null>(null);
  const [verifyingRef, setVerifyingRef] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [retryPlan, setRetryPlan] = useState<PaidPlanId | null>(null);
  const [verifiedSuccess, setVerifiedSuccess] = useState<string | null>(null);
  const [planActionNotice, setPlanActionNotice] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetFocusPlan, setSheetFocusPlan] = useState<PaidPlanId | null>(null);

  const loadPlanState = useCallback(async (bypassCache = false) => {
    if (!isAuthenticated) {
      setPlanState(null);
      return;
    }
    try {
      const res = await cachedFetchJson<PlanStateResponse>('/api/account/plan', {
        ttlMs: 30_000,
        bypassCache,
      });
      if (res.ok && res.data?.quotes) {
        setPlanState(res.data);
      }
    } catch {
      // silent fallback to session summary
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadPlanState();
  }, [loadPlanState, user?.tier, user?.tierExpiresAt, user?.pendingTier, user?.cancelAtPeriodEnd]);

  useEffect(() => {
    if (cancelledParam === '1' && !reference) {
      let lastPlan: PaidPlanId = 'basic';
      try {
        const stored = sessionStorage.getItem('calibrall_last_checkout_plan');
        if (isPaidPlanId(stored)) lastPlan = stored;
      } catch {}
      setRetryPlan(lastPlan);
      setCheckoutError('Payment was cancelled before completion. Your current plan has not changed.');
    }
  }, [cancelledParam, reference]);

  useEffect(() => {
    if (!reference) return;
    let cancelled = false;

    const verifyPayment = async () => {
      setVerifyingRef(true);
      setCheckoutError(null);
      setRetryPlan(null);
      try {
        const res = await fetch(
          `/api/payments/paystack/verify?reference=${encodeURIComponent(reference)}`,
          { cache: 'no-store' }
        );
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !json?.verified) {
          const attempted = isPaidPlanId(json?.plan) ? json.plan : null;
          setRetryPlan(attempted);
          setCheckoutError(
            json?.error ||
              'Payment could not be confirmed yet. Your current plan has not changed.'
          );
          return;
        }
        await refreshProfile();
        await loadPlanState(true);
        const activatedPlan: PaidPlanId = isPaidPlanId(json?.plan) ? json.plan : 'basic';
        const planLabel = TIER_RULES[activatedPlan].name;
        setVerifiedSuccess(
          `${planLabel} plan activated until ${formatShortDate(json.tierExpiresAt) || 'next cycle'}. Redirecting to your dashboard...`
        );
        const destParams = new URLSearchParams({ plan_updated: activatedPlan });
        if (json.tierExpiresAt) {
          destParams.set('expires', String(json.tierExpiresAt));
        }
        router.replace(`/dashboard?${destParams.toString()}`);
      } catch {
        if (!cancelled) {
          let lastPlan: PaidPlanId = 'pro';
          try {
            const stored = sessionStorage.getItem('calibrall_last_checkout_plan');
            if (isPaidPlanId(stored)) lastPlan = stored;
          } catch {}
          setRetryPlan(lastPlan);
          setCheckoutError(
            'Unable to verify Paystack transaction right now. Your current plan has not changed.'
          );
        }
      } finally {
        if (!cancelled) setVerifyingRef(false);
      }
    };

    void verifyPayment();
    return () => {
      cancelled = true;
    };
  }, [reference, refreshProfile, loadPlanState, router]);

  const handleCheckout = async (plan: PaidPlanId) => {
    setCheckoutError(null);
    setPlanActionNotice(null);
    setRetryPlan(null);
    setCheckingOutPlan(plan);
    try {
      try {
        sessionStorage.setItem('calibrall_last_checkout_plan', plan);
      } catch {}

      const res = await fetch('/api/payments/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.authorizationUrl) {
        setRetryPlan(plan);
        setCheckoutError(
          json?.error || 'Could not start Paystack checkout. Your plan has not changed.'
        );
        setCheckingOutPlan(null);
        return;
      }
      window.location.href = String(json.authorizationUrl);
    } catch {
      setRetryPlan(plan);
      setCheckoutError(
        'Could not connect to Paystack checkout. Your plan has not changed.'
      );
      setCheckingOutPlan(null);
    }
  };

  const handlePlanMutation = async (
    action: 'schedule_downgrade' | 'cancel_pending_downgrade' | 'cancel_renewal' | 'resume_renewal',
    successMessage: string,
    targetPlan?: 'basic' | 'pro'
  ) => {
    setMutatingAction(targetPlan ? `${action}_${targetPlan}` : action);
    setCheckoutError(null);
    setPlanActionNotice(null);
    try {
      const res = await fetch('/api/account/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          targetPlan: action === 'schedule_downgrade' ? targetPlan : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCheckoutError(json?.error || 'Could not update plan settings.');
        return;
      }
      await refreshProfile();
      await loadPlanState(true);
      setPlanActionNotice(successMessage);
    } catch {
      setCheckoutError('Could not update plan settings right now.');
    } finally {
      setMutatingAction(null);
    }
  };

  const effectiveEntitlementStatus = planState?.entitlementStatus ?? user?.entitlementStatus;
  const isExpired =
    !isAdmin && (effectiveEntitlementStatus === 'expired' || user?.isExpired);
  const isPaid = !isAdmin && effectiveEntitlementStatus === 'paid';
  const storedTier: AccountTierId =
    (planState?.storedTier ?? user?.storedTier ?? user?.tier ?? 'free') as AccountTierId;
  const currentRank = isPaid ? getTierRank(storedTier) : 0;
  const tierExpiresAt = planState?.tierExpiresAt ?? user?.tierExpiresAt ?? null;
  const pendingTier = (planState?.pendingTier ?? user?.pendingTier ?? null) as PaidPlanId | null;
  const pendingTierEffectiveAt =
    planState?.pendingTierEffectiveAt ?? user?.pendingTierEffectiveAt ?? tierExpiresAt;
  const cancelAtPeriodEnd = Boolean(planState?.cancelAtPeriodEnd ?? user?.cancelAtPeriodEnd);

  const activeTier: AccountTierId = isAdmin ? 'premium' : isPaid ? storedTier : 'free';
  const expiryLabel = formatShortDate(tierExpiresAt);
  const pendingDateLabel = formatShortDate(pendingTierEffectiveAt || tierExpiresAt);
  const pendingTierName = pendingTier ? TIER_RULES[pendingTier].name : null;
  const renewalBanner = getPaidRenewalBannerState({
    entitlementStatus: effectiveEntitlementStatus,
    tier: storedTier,
    tierExpiresAt,
    cancelAtPeriodEnd,
    isAdmin,
  });

  return (
    <div className="space-y-4 py-2 max-w-6xl mx-auto">
      <header className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-[26px] font-[700] leading-[1.18] text-[var(--text)] tracking-[-0.02em]">
              {isExpired ? 'Choose a plan to continue' : 'Plans & pricing'}
            </h1>
            <p className="text-[12.5px] sm:text-[13px] text-[var(--text-2)] mt-1">
              Four monthly NGN plans verified server-side via Paystack. Predictions are probabilistic and carry uncertainty.
            </p>
          </div>
        </div>

        {/* Admin banner */}
        {isAdmin && (
          <div className="p-3.5 bg-[var(--accent-soft)] border border-[var(--accent)]/30 rounded-[14px] text-[13px] text-[var(--accent)] font-semibold flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Admin: full access</span>
            </div>
            <span className="text-[12px] font-normal text-[var(--text)]">
              {ADMIN_OVERRIDE_RULE.description}
            </span>
          </div>
        )}

        {/* Signed-in Free member summary */}
        {isAuthenticated && !isAdmin && !isPaid && !isExpired && (
          <div className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-[14px] text-[13px] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] uppercase tracking-wide font-semibold text-[var(--accent)]">
                Current plan
              </span>
              <span className="font-display text-[15px] font-bold text-[var(--text)]">
                {TIER_RULES.free.name}
              </span>
            </div>
            <span className="text-[12px] text-[var(--text-2)]">
              {TIER_RULES.free.summary}
            </span>
          </div>
        )}

        {/* Active paid member summary */}
        {isAuthenticated && isPaid && (
          <div className="p-4 bg-[var(--surface)] border border-[var(--line)] rounded-[16px] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] uppercase tracking-wide font-semibold text-[var(--accent)]">
                    Current plan
                  </span>
                  <span className="font-display text-[16px] font-bold text-[var(--text)]">
                    {TIER_RULES[storedTier]?.name || 'Free'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-2)]">
                  <Calendar className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  <span>
                    {cancelAtPeriodEnd
                      ? `Stops on ${expiryLabel || 'period end'} (access remains active until then)`
                      : expiryLabel
                      ? `Current period ends on ${expiryLabel}`
                      : 'Active subscription'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {renewalBanner.showRenewButton && isPaidPlanId(storedTier) && (
                  <button
                    type="button"
                    disabled={Boolean(checkingOutPlan) || Boolean(mutatingAction)}
                    onClick={() => handleCheckout(storedTier)}
                    className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 touch-press"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Renew now</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSheetFocusPlan(null);
                    setSheetOpen(true);
                  }}
                  className={`min-h-[44px] px-4 rounded-[12px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 touch-press ${
                    renewalBanner.showRenewButton
                      ? 'border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)]'
                      : 'bg-[var(--accent-fill)] text-[var(--accent-ink)]'
                  }`}
                >
                  <span>Change plan</span>
                </button>
              </div>
            </div>

            {pendingTier && pendingTierName && (
              <div className="pt-2.5 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]">
                <span className="text-[var(--medium)] font-medium">
                  Switches to {pendingTierName} on {pendingDateLabel || 'period end'}
                </span>
                <button
                  type="button"
                  disabled={Boolean(mutatingAction)}
                  onClick={() =>
                    handlePlanMutation(
                      'cancel_pending_downgrade',
                      `Scheduled switch to ${pendingTierName} cancelled.`
                    )
                  }
                  className="min-h-[44px] px-3.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text)] touch-press"
                >
                  Cancel pending switch
                </button>
              </div>
            )}

            {cancelAtPeriodEnd && (
              <div className="pt-2.5 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]">
                <span className="text-[var(--medium)] font-medium">
                  Cancellation scheduled: moves to Free on {expiryLabel || 'expiry'}.
                </span>
                <button
                  type="button"
                  disabled={Boolean(mutatingAction)}
                  onClick={() => handlePlanMutation('resume_renewal', 'Plan resumed.')}
                  className="min-h-[44px] px-4 rounded-[10px] bg-[var(--accent-soft)] border border-[var(--accent)] text-[12.5px] font-bold text-[var(--accent)] touch-press"
                >
                  Resume
                </button>
              </div>
            )}
          </div>
        )}

        {/* Expired paid notice */}
        {isExpired && (
          <div className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-[12px] text-[13px] text-[var(--text)] font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent)]" />
              <span>
                Your paid period has ended. Your account is now on Free — upgrade anytime to restore access.
              </span>
            </div>
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  setSheetFocusPlan(null);
                  setSheetOpen(true);
                }}
                className="min-h-[44px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold shrink-0 touch-press"
              >
                Choose a plan
              </button>
            )}
          </div>
        )}

        {verifyingRef && (
          <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-[12px] text-[12.5px] text-[var(--text)] flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
            <span>Verifying Paystack payment and activating your plan...</span>
          </div>
        )}

        {verifiedSuccess && (
          <div className="p-3.5 bg-[var(--accent-soft)] border border-[var(--accent)]/35 rounded-[12px] text-[13px] text-[var(--accent)] font-medium flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{verifiedSuccess}</span>
            </div>
            <Link
              href="/fixtures"
              className="min-h-[44px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold inline-flex items-center gap-1"
            >
              <span>Open fixtures</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {planActionNotice && (
          <div className="p-3 bg-[var(--accent-soft)] border border-[var(--accent)]/35 rounded-[12px] text-[12.5px] text-[var(--accent)] font-medium">
            {planActionNotice}
          </div>
        )}

        {checkoutError && (
          <div className="p-3.5 bg-[var(--danger-soft)] border border-[var(--danger)]/35 rounded-[12px] text-[12.5px] text-[var(--danger)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{checkoutError}</span>
            </div>
            {retryPlan && !isAdmin && (
              <button
                type="button"
                disabled={Boolean(checkingOutPlan)}
                onClick={() => handleCheckout(retryPlan)}
                className="min-h-[44px] px-4 rounded-[10px] bg-[var(--danger)] text-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 touch-press"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry payment</span>
              </button>
            )}
          </div>
        )}
      </header>

      {/* Four Plan Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {TIER_ORDER.map((tierId) => {
          const rule = TIER_RULES[tierId];
          const isFreeTier = tierId === 'free';
          const isCurrent = isAdmin
            ? tierId === 'premium'
            : isPaid
            ? activeTier === tierId
            : isFreeTier && isAuthenticated;
          const billingLabel = formatMonthlyPrice(tierId);
          const isBusy = checkingOutPlan === tierId;
          const targetRank = getTierRank(tierId);
          const isUpgradeCase = isPaid && isPaidPlanId(tierId) && targetRank > currentRank;
          const isDowngradeCase = isPaid && isPaidPlanId(tierId) && targetRank < currentRank;
          const quote = isPaidPlanId(tierId) ? planState?.quotes?.[tierId] : null;

          return (
            <div
              key={tierId}
              className={`p-5 bg-[var(--surface)] border rounded-[18px] flex flex-col justify-between space-y-5 ${
                isCurrent ? 'border-[var(--accent)]' : 'border-[var(--line)]'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] uppercase tracking-wide ${
                      tierId === 'pro' ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-2)]'
                    }`}
                  >
                    {rule.badge}
                  </span>
                  {isCurrent && (
                    <span className="text-[10.5px] bg-[var(--accent-soft)] text-[var(--accent)] px-2.5 py-0.5 rounded-full border border-[var(--accent)]/30 font-semibold">
                      {isAdmin && tierId === 'premium' ? 'Admin' : 'Current'}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="font-display text-[18px] font-bold text-[var(--text)]">
                    {rule.name}
                  </h2>
                  <div className="font-display text-[28px] font-bold tabular-nums text-[var(--text)] tracking-[-0.02em] mt-1">
                    {billingLabel}
                  </div>
                  <p className="text-[12.5px] text-[var(--text-2)] mt-1.5 leading-[1.5]">
                    {rule.summary}
                  </p>
                </div>

                <ul className="space-y-2 text-[12.5px] text-[var(--text-2)] pt-1">
                  {rule.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" strokeWidth={2} />
                      <span className="text-[var(--text)] leading-[1.35]">{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {isAdmin ? (
                <div className="w-full min-h-[44px] rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] flex items-center justify-center text-[12.5px] font-semibold text-[var(--accent)]">
                  Admin: full access
                </div>
              ) : isFreeTier ? (
                isAuthenticated ? (
                  <Link
                    href="/fixtures"
                    className="w-full min-h-[46px] rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[var(--text)] font-bold text-[13px] flex items-center justify-center gap-2 transition-colors touch-press"
                  >
                    <span>{isPaid ? 'Included in your plan' : 'Open fixtures'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                ) : (
                  <Link
                    href="/signup"
                    className="w-full min-h-[46px] rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[var(--text)] font-bold text-[13px] flex items-center justify-center gap-2 transition-colors touch-press"
                  >
                    <span>Start free account</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                )
              ) : !isAuthenticated ? (
                <Link
                  href="/signup"
                  className={`w-full min-h-[46px] rounded-[12px] font-bold text-[13px] flex items-center justify-center gap-2 transition-opacity touch-press ${
                    tierId === 'pro'
                      ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:opacity-95'
                      : 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90'
                  }`}
                >
                  <span>Choose {rule.name}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : isUpgradeCase && quote && isPaidPlanId(tierId) ? (
                confirmUpgradePlan === tierId ? (
                  <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--accent)]/40 space-y-2.5">
                    <div className="text-[12px] text-[var(--text)] leading-[1.45]">
                      <span className="font-bold text-[var(--accent)]">
                        Due today: {formatNaira(quote.amountNgn)}
                      </span>{' '}
                      ({formatNaira(quote.creditNgn)} credit for {quote.remainingWholeDays} unused days). New expiry:{' '}
                      {formatShortDate(quote.newExpiryIso)}.
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={Boolean(checkingOutPlan) || verifyingRef}
                        onClick={() => handleCheckout(tierId)}
                        className="w-full min-h-[44px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] font-bold text-[12.5px] flex items-center justify-center gap-2 disabled:opacity-50 touch-press"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CreditCard className="w-4 h-4" />
                        )}
                        <span>
                          {isBusy ? 'Opening Paystack...' : `Pay ${formatNaira(quote.amountNgn)}`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUpgradePlan(null)}
                        className="w-full min-h-[38px] px-3 rounded-[10px] border border-[var(--line)] text-[12px] font-medium text-[var(--text-2)] touch-press"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(checkingOutPlan) || verifyingRef}
                    onClick={() => setConfirmUpgradePlan(tierId)}
                    className="w-full min-h-[46px] rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] font-bold text-[13px] flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 touch-press"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Upgrade — {formatNaira(quote.amountNgn)}</span>
                  </button>
                )
              ) : isDowngradeCase && (tierId === 'basic' || tierId === 'pro') ? (
                pendingTier === tierId ? (
                  <div className="space-y-2">
                    <div className="text-[11.5px] font-medium text-[var(--medium)] text-center">
                      Switches to {rule.name} on {pendingDateLabel || 'period end'}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(mutatingAction)}
                      onClick={() =>
                        handlePlanMutation(
                          'cancel_pending_downgrade',
                          `Scheduled switch to ${rule.name} cancelled.`
                        )
                      }
                      className="w-full min-h-[44px] rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[12.5px] font-semibold text-[var(--text)] touch-press"
                    >
                      Cancel pending switch
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(mutatingAction)}
                    onClick={() =>
                      handlePlanMutation(
                        'schedule_downgrade',
                        `Switches to ${rule.name} on ${expiryLabel || 'period end'}.`,
                        tierId
                      )
                    }
                    className="w-full min-h-[46px] rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[var(--text)] font-bold text-[12.5px] flex items-center justify-center gap-2 disabled:opacity-50 touch-press"
                  >
                    {mutatingAction === `schedule_downgrade_${tierId}` && (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    )}
                    <span>Switch on {expiryLabel || 'period end'}</span>
                  </button>
                )
              ) : isPaidPlanId(tierId) ? (
                <button
                  type="button"
                  disabled={Boolean(checkingOutPlan) || verifyingRef}
                  onClick={() => handleCheckout(tierId)}
                  className={`w-full min-h-[46px] rounded-[12px] font-bold text-[13px] flex items-center justify-center gap-2 transition-opacity disabled:opacity-50 touch-press ${
                    tierId === 'pro'
                      ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] hover:opacity-95'
                      : 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90'
                  }`}
                >
                  {isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CreditCard className="w-4 h-4" />
                  )}
                  <span>
                    {isBusy
                      ? 'Opening Paystack...'
                      : isCurrent
                      ? renewalBanner.showRenewButton
                        ? `Renew now — ${formatNaira(rule.monthlyPriceNgn)}`
                        : `Renew ${rule.name} — ${formatNaira(rule.monthlyPriceNgn)}`
                      : `Choose ${rule.name} — ${formatNaira(rule.monthlyPriceNgn)}`}
                  </span>
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {!isAdmin && (
        <div className="p-4 rounded-[16px] bg-[var(--surface)] border border-[var(--line)] text-[12.5px] text-[var(--text-2)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-[var(--text)]">Public record:</span>{' '}
            Pre-kickoff predictions and settled outcomes remain visible across Free, Basic, Pro, and Premium. Predictions are probabilistic and carry uncertainty.
          </div>
          <Link href={isAuthenticated ? '/performance' : '/signup'} className="text-[var(--accent)] font-semibold hover:underline shrink-0">
            View record
          </Link>
        </div>
      )}

      <ChangePlanSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        initialFocusPlan={sheetFocusPlan}
        onPlanUpdated={async () => {
          await refreshProfile();
          await loadPlanState(true);
        }}
      />
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto py-8 text-center text-[13px] text-[var(--text-2)]">
          Loading plans...
        </div>
      }
    >
      <PricingContent />
    </Suspense>
  );
}
