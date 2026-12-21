'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Check,
  CreditCard,
  Loader2,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  RotateCcw,
  Calendar,
} from 'lucide-react';
import {
  TIER_ORDER,
  TIER_RULES,
  formatMonthlyPrice,
  formatNaira,
  getPaidRenewalBannerState,
  getTierRank,
  isPaidPlanId,
  type AccountTierId,
  type PaidPlanId,
} from '@/lib/tiers';
import type { CheckoutQuoteResult } from '@/lib/payments/paystackService';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';

export interface PlanStateResponse {
  isAdmin: boolean;
  entitlementStatus: 'admin' | 'paid' | 'free' | 'expired' | 'suspended';
  effectiveTier: AccountTierId;
  storedTier: AccountTierId;
  tierExpiresAt: string | null;
  pendingTier: PaidPlanId | null;
  pendingTierEffectiveAt: string | null;
  cancelAtPeriodEnd: boolean;
  quotes: {
    basic: CheckoutQuoteResult;
    pro: CheckoutQuoteResult;
    premium: CheckoutQuoteResult;
  };
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialFocusPlan?: PaidPlanId | null;
  onPlanUpdated?: () => Promise<void> | void;
}

function formatPlanDate(iso: string | null | undefined): string {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function ChangePlanSheet({
  open,
  onClose,
  initialFocusPlan = null,
  onPlanUpdated,
}: Props) {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [planState, setPlanState] = useState<PlanStateResponse | null>(null);
  const [confirmUpgradePlan, setConfirmUpgradePlan] = useState<PaidPlanId | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPlan, setLastFailedPlan] = useState<PaidPlanId | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const fetchPlanState = useCallback(async (bypassCache = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await cachedFetchJson<any>('/api/account/plan', {
        ttlMs: 30_000,
        bypassCache,
      });
      if (!res.ok) {
        if (res.status === 401) {
          setPlanState(null);
          return;
        }
        throw new Error(res.data?.error || 'Unable to load current plan details.');
      }
      setPlanState(res.data as PlanStateResponse);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load plan details right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setLastFailedPlan(null);
    setConfirmUpgradePlan(null);
    void fetchPlanState();
  }, [open, initialFocusPlan, fetchPlanState]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const startPaystackCheckout = async (plan: PaidPlanId) => {
    setBusyAction(`checkout_${plan}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    setLastFailedPlan(null);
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
      if (res.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent('/pricing')}`;
        return;
      }
      if (!res.ok || !json?.authorizationUrl) {
        setLastFailedPlan(plan);
        setErrorMsg(json?.error || 'Payment could not be started. Your plan has not changed.');
        setBusyAction(null);
        return;
      }
      window.location.href = String(json.authorizationUrl);
    } catch (err: any) {
      setLastFailedPlan(plan);
      setErrorMsg(err?.message || 'Unable to reach Paystack right now. Your plan has not changed.');
      setBusyAction(null);
    }
  };

  const runPlanMutation = async (
    action: 'schedule_downgrade' | 'cancel_pending_downgrade' | 'cancel_renewal' | 'resume_renewal',
    successText: string,
    targetPlan?: 'basic' | 'pro'
  ) => {
    setBusyAction(targetPlan ? `${action}_${targetPlan}` : action);
    setErrorMsg(null);
    setSuccessMsg(null);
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
        throw new Error(json?.error || 'Could not update your plan.');
      }
      await fetchPlanState(true);
      if (onPlanUpdated) await onPlanUpdated();
      setSuccessMsg(successText);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update your plan.');
    } finally {
      setBusyAction(null);
    }
  };

  if (!mounted || !open) return null;

  const isAdmin = Boolean(planState?.isAdmin);
  const isPaidActive = !isAdmin && planState?.entitlementStatus === 'paid';
  const currentStoredTier: AccountTierId = planState?.storedTier ?? 'free';
  const currentRank = isPaidActive ? getTierRank(currentStoredTier) : 0;
  const renewalState = planState
    ? getPaidRenewalBannerState({
        entitlementStatus: planState.entitlementStatus,
        tier: planState.effectiveTier,
        tierExpiresAt: planState.tierExpiresAt,
        cancelAtPeriodEnd: planState.cancelAtPeriodEnd,
        isAdmin: planState.isAdmin,
      })
    : null;

  const expiryLabel = formatPlanDate(planState?.tierExpiresAt);
  const pendingDateLabel = formatPlanDate(
    planState?.pendingTierEffectiveAt || planState?.tierExpiresAt
  );
  const pendingTierName = planState?.pendingTier ? TIER_RULES[planState.pendingTier].name : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end md:items-center justify-center bg-black/75 p-0 md:p-4"
      style={{ zIndex: 120 }}
      role="dialog"
      aria-modal="true"
      aria-label="Choose a plan"
      data-testid="change-plan-sheet-backdrop"
      onClick={onClose}
    >
      <div
        data-testid="change-plan-sheet"
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-5xl bg-[var(--surface)] border-t md:border border-[var(--line)] rounded-t-[22px] md:rounded-[22px] max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 pt-3 pb-3 border-b border-[var(--line)] shrink-0">
          <div aria-hidden="true" className="w-10 h-1 rounded-full bg-[var(--line)] mx-auto mb-2.5 md:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[18px] font-bold text-[var(--text)]">
                {isAdmin
                  ? 'Account access'
                  : isPaidActive
                  ? 'Change plan'
                  : 'Choose a plan'}
              </h2>
              <p className="text-[12px] text-[var(--text-2)] mt-0.5">
                {isAdmin
                  ? 'Admin: full access'
                  : isPaidActive
                  ? `Current plan: ${TIER_RULES[currentStoredTier]?.name || 'Free'} · Expires ${expiryLabel}`
                  : 'Monthly NGN plans verified securely via Paystack. Predictions are probabilistic and carry uncertainty.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close plan sheet"
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 rounded-[12px] flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] touch-press"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          className="flex-1 overflow-y-auto overscroll-y-contain p-4 sm:p-5 space-y-4"
          style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
        >
          {loading && !planState ? (
            <div className="py-10 flex items-center justify-center gap-2 text-[13px] text-[var(--text-2)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              <span>Loading plan options...</span>
            </div>
          ) : isAdmin ? (
            <div className="p-4 rounded-[14px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 space-y-1.5">
              <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--accent)]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Admin: full access</span>
              </div>
              <p className="text-[12.5px] text-[var(--text)] leading-[1.5]">
                Admin accounts permanently receive full Premium access with no payment required.
              </p>
            </div>
          ) : (
            <>
              {/* Pending downgrade / cancellation notices */}
              {isPaidActive && planState?.pendingTier && pendingTierName && (
                <div className="p-3.5 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12.5px]">
                  <div className="flex items-center gap-2 text-[var(--text)] font-medium">
                    <Calendar className="w-4 h-4 text-[var(--medium)] shrink-0" />
                    <span>Switches to {pendingTierName} on {pendingDateLabel}</span>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      runPlanMutation(
                        'cancel_pending_downgrade',
                        `Scheduled switch to ${pendingTierName} cancelled.`
                      )
                    }
                    className="min-h-[44px] px-3.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-[12px] font-semibold text-[var(--text)] hover:border-[var(--accent)] shrink-0 touch-press"
                  >
                    {busyAction === 'cancel_pending_downgrade' ? 'Cancelling...' : 'Cancel pending switch'}
                  </button>
                </div>
              )}

              {isPaidActive && planState?.cancelAtPeriodEnd && (
                <div className="p-3.5 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12.5px]">
                  <div className="text-[var(--text)] font-medium">
                    Renewal stopped. Access stays active until {expiryLabel}, then switches to Free.
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      runPlanMutation('resume_renewal', 'Plan resumed. You can renew before expiry.')
                    }
                    className="min-h-[44px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold shrink-0 touch-press"
                  >
                    {busyAction === 'resume_renewal' ? 'Resuming...' : 'Resume'}
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="p-3.5 rounded-[12px] bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[12.5px] text-[var(--danger)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                  {lastFailedPlan && (
                    <button
                      type="button"
                      onClick={() => startPaystackCheckout(lastFailedPlan)}
                      className="min-h-[44px] px-3.5 rounded-[10px] bg-[var(--danger)] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 touch-press"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[12.5px] text-[var(--accent)] font-medium">
                  {successMsg}
                </div>
              )}

              {/* All 4 Plans Side by Side */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {TIER_ORDER.map((tierId) => {
                  const rule = TIER_RULES[tierId];
                  const isFree = tierId === 'free';
                  const isCurrent = isPaidActive ? currentStoredTier === tierId : isFree;
                  const isFocused = initialFocusPlan === tierId && !isCurrent;
                  const targetRank = getTierRank(tierId);
                  const isUpgradeCase = isPaidActive && isPaidPlanId(tierId) && targetRank > currentRank;
                  const isDowngradeCase = isPaidActive && isPaidPlanId(tierId) && targetRank < currentRank;
                  const isPendingTarget = isDowngradeCase && planState?.pendingTier === tierId;
                  const quote = isPaidPlanId(tierId) ? planState?.quotes?.[tierId] : null;
                  const priceLabel = formatMonthlyPrice(tierId);

                  return (
                    <div
                      key={tierId}
                      data-testid={`plan-sheet-card-${tierId}`}
                      className={`p-3.5 rounded-[16px] border flex flex-col justify-between space-y-3.5 ${
                        isCurrent
                          ? 'bg-[var(--accent-soft)]/35 border-[var(--accent)]'
                          : isFocused
                          ? 'bg-[var(--surface-2)] border-[var(--accent)]/70'
                          : 'bg-[var(--surface-2)] border-[var(--line)]'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-[16px] font-bold text-[var(--text)]">
                            {rule.name}
                          </span>
                          {isCurrent ? (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[10.5px] font-semibold text-[var(--accent)]">
                              Current
                            </span>
                          ) : rule.badge ? (
                            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--text-2)]">
                              {rule.badge}
                            </span>
                          ) : null}
                        </div>

                        <div>
                          <div className="font-display text-[22px] font-bold text-[var(--text)] tabular-nums leading-none">
                            {priceLabel}
                          </div>
                          <p className="text-[11.5px] text-[var(--text-2)] mt-1.5 leading-[1.4]">
                            {rule.summary}
                          </p>
                        </div>

                        <ul className="space-y-1.5 text-[11.5px] text-[var(--text-2)]">
                          {rule.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-1.5">
                              <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                              <span className="text-[var(--text)] leading-[1.35]">{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-2 pt-1">
                        {isFree ? (
                          <div className="w-full min-h-[42px] px-3 rounded-[11px] border border-[var(--line)] bg-[var(--surface)] flex items-center justify-center text-[12px] font-semibold text-[var(--text-2)]">
                            {isCurrent ? 'Your current plan' : 'Included baseline'}
                          </div>
                        ) : isCurrent && isPaidPlanId(tierId) ? (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => startPaystackCheckout(tierId)}
                              className="w-full min-h-[42px] px-3 rounded-[11px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 touch-press"
                            >
                              {busyAction === `checkout_${tierId}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CreditCard className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {renewalState?.showRenewButton
                                  ? `Renew — ${formatNaira(rule.monthlyPriceNgn)}`
                                  : `Extend +30d — ${formatNaira(rule.monthlyPriceNgn)}`}
                              </span>
                            </button>

                            {!planState?.cancelAtPeriodEnd ? (
                              <button
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() =>
                                  runPlanMutation(
                                    'cancel_renewal',
                                    `Renewal stopped. Your ${rule.name} plan stays active until ${expiryLabel}.`
                                  )
                                }
                                className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-[11.5px] font-semibold text-[var(--text-2)] hover:text-[var(--text)] touch-press"
                              >
                                {busyAction === 'cancel_renewal' ? 'Updating...' : 'Stop renewing'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() =>
                                  runPlanMutation('resume_renewal', `${rule.name} plan resumed.`)
                                }
                                className="w-full min-h-[38px] px-2.5 rounded-[10px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[11.5px] font-bold text-[var(--accent)] touch-press"
                              >
                                {busyAction === 'resume_renewal' ? 'Resuming...' : 'Resume'}
                              </button>
                            )}
                          </>
                        ) : isUpgradeCase && quote && isPaidPlanId(tierId) ? (
                          confirmUpgradePlan === tierId ? (
                            <div className="p-2.5 rounded-[11px] bg-[var(--surface)] border border-[var(--accent)]/40 space-y-2">
                              <div className="text-[11px] text-[var(--text)] leading-[1.4]">
                                <span className="font-bold text-[var(--accent)]">
                                  Due today: {formatNaira(quote.amountNgn)}
                                </span>{' '}
                                ({formatNaira(quote.creditNgn)} credit for {quote.remainingWholeDays} unused days).
                              </div>
                              <button
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() => startPaystackCheckout(tierId)}
                                className="w-full min-h-[40px] px-3 rounded-[9px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 touch-press"
                              >
                                {busyAction === `checkout_${tierId}` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CreditCard className="w-3.5 h-3.5" />
                                )}
                                <span>Pay {formatNaira(quote.amountNgn)}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmUpgradePlan(null)}
                                className="w-full min-h-[34px] rounded-[9px] border border-[var(--line)] text-[11px] font-medium text-[var(--text-2)] touch-press"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() => setConfirmUpgradePlan(tierId)}
                              className="w-full min-h-[42px] px-3 rounded-[11px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold flex items-center justify-center gap-1.5 touch-press"
                            >
                              <span>Upgrade — {formatNaira(quote.amountNgn)}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )
                        ) : isDowngradeCase && (tierId === 'basic' || tierId === 'pro') ? (
                          isPendingTarget ? (
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                runPlanMutation(
                                  'cancel_pending_downgrade',
                                  'Scheduled switch cancelled.'
                                )
                              }
                              className="w-full min-h-[42px] px-3 rounded-[11px] border border-[var(--medium)]/50 bg-[var(--medium-soft)] text-[11.5px] font-semibold text-[var(--text)] touch-press"
                            >
                              Cancel switch ({pendingDateLabel})
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(busyAction)}
                              onClick={() =>
                                runPlanMutation(
                                  'schedule_downgrade',
                                  `Scheduled switch to ${rule.name} on ${expiryLabel}.`,
                                  tierId
                                )
                              }
                              className="w-full min-h-[42px] px-3 rounded-[11px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--accent)] text-[11.5px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 touch-press"
                            >
                              {busyAction === `schedule_downgrade_${tierId}` && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              )}
                              <span>Switch on {expiryLabel}</span>
                            </button>
                          )
                        ) : isPaidPlanId(tierId) ? (
                          <button
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => startPaystackCheckout(tierId)}
                            className={`w-full min-h-[42px] px-3 rounded-[11px] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 touch-press ${
                              isFocused || tierId === 'pro'
                                ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)]'
                                : 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            }`}
                          >
                            {busyAction === `checkout_${tierId}` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CreditCard className="w-3.5 h-3.5" />
                            )}
                            <span>
                              Choose {rule.name} — {formatNaira(quote ? quote.amountNgn : rule.monthlyPriceNgn)}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
