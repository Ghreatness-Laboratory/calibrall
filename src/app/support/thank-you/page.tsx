'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, AlertCircle, Loader2, Heart, ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { NAIRA_SYMBOL } from '@/config/plans';
import { markSupportCardHandledForUser } from '@/components/SupportReminderCard';

interface VerifySupportResponse {
  verified: boolean;
  alreadyProcessed?: boolean;
  reference: string;
  status: 'pending' | 'success' | 'failed' | 'abandoned';
  amountKobo: number;
  currency: string;
  paidAt: string | null;
  error?: string;
}

function formatNairaAmount(amountKobo: number): string {
  const naira = (Number(amountKobo) || 0) / 100;
  return `${NAIRA_SYMBOL}${naira.toLocaleString('en-NG', {
    minimumFractionDigits: naira % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function ThankYouContent() {
  const searchParams = useSearchParams();
  const reference = (searchParams.get('reference') || searchParams.get('trxref') || '').trim();
  const { user, isAuthenticated } = useAuth();

  const [loading, setLoading] = useState<boolean>(Boolean(reference));
  const [result, setResult] = useState<VerifySupportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!reference) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function verify() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/support/verify?reference=${encodeURIComponent(reference)}`,
          { cache: 'no-store' }
        );
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(json?.error || 'Could not confirm this payment yet.');
          setResult(null);
          return;
        }
        const parsed = json as VerifySupportResponse;
        setResult(parsed);
      } catch {
        if (!cancelled) {
          setError('Unable to reach payment verification right now.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void verify();
    return () => {
      cancelled = true;
    };
  }, [reference]);

  useEffect(() => {
    if (result?.verified) {
      markSupportCardHandledForUser(user?.id);
    }
  }, [result?.verified, user?.id]);

  if (!reference) {
    return (
      <div className="w-full min-w-0 max-w-lg mx-auto py-6">
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-5 space-y-4 text-center">
          <div className="w-11 h-11 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mx-auto">
            <Heart className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-[22px] font-bold text-[var(--text)]">
              Support Calibrall
            </h1>
            <p className="text-[13px] text-[var(--text-2)] leading-[1.55]">
              No payment reference was found in this link. If you completed a contribution, check your email for your Paystack receipt.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              href="/support"
              className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center gap-1.5"
            >
              <span>Go to Support page</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href={isAuthenticated ? '/fixtures' : '/'}
              className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)] text-[13px] font-semibold inline-flex items-center"
            >
              {isAuthenticated ? 'Back to fixtures' : 'Home'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="w-full min-w-0 max-w-lg mx-auto py-6">
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-6 text-center space-y-3">
          <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)] mx-auto" />
          <div className="space-y-1">
            <h1 className="font-display text-[19px] font-bold text-[var(--text)]">
              Confirming your support payment
            </h1>
            <p className="text-[12.5px] text-[var(--text-2)]">
              Checking transaction status directly with Paystack...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (result?.verified) {
    return (
      <div className="w-full min-w-0 max-w-lg mx-auto py-6">
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[var(--accent)] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-[22px] font-bold text-[var(--text)] leading-tight">
                Thank you for supporting Calibrall
              </h1>
              <p className="text-[12.5px] text-[var(--text-2)] mt-0.5">
                Your voluntary contribution has been confirmed.
              </p>
            </div>
          </div>

          <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[14px] p-4 space-y-2 text-[13px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Amount</span>
              <span className="font-display font-bold text-[16px] text-[var(--accent)] tabular-nums">
                {formatNairaAmount(result.amountKobo)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Reference</span>
              <span className="font-mono text-[12px] text-[var(--text)] break-all text-right">
                {result.reference}
              </span>
            </div>
          </div>

          <p className="text-[12.5px] text-[var(--text-2)] leading-[1.55]">
            Paystack has sent a receipt to your email. Thank you for helping keep Calibrall independent. This contribution does not alter your plan.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Link
              href={isAuthenticated ? '/fixtures' : '/'}
              className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center gap-1.5"
            >
              <span>{isAuthenticated ? 'Back to fixtures' : 'Back to home'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/performance"
              className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)] text-[13px] font-semibold inline-flex items-center"
            >
              View record
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const statusText =
    result?.status === 'abandoned'
      ? 'This payment was not completed before leaving Paystack.'
      : result?.status === 'failed'
      ? 'This payment could not be completed by Paystack.'
      : error || result?.error || 'This payment has not been confirmed yet.';

  return (
    <div className="w-full min-w-0 max-w-lg mx-auto py-6">
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-[20px] font-bold text-[var(--text)] leading-tight">
              Payment not completed
            </h1>
            <p className="text-[12.5px] text-[var(--text-2)] mt-0.5">{statusText}</p>
          </div>
        </div>

        <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[14px] p-3.5 text-[12px] space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--text-2)]">Reference</span>
            <span className="font-mono text-[var(--text)] break-all text-right">{reference}</span>
          </div>
          {result?.status && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Status</span>
              <span className="capitalize font-medium text-[var(--text)]">{result.status}</span>
            </div>
          )}
        </div>

        <p className="text-[12.5px] text-[var(--text-2)] leading-[1.55]">
          Nothing was charged if the transaction did not succeed. You can return anytime.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/support"
            className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center gap-1.5"
          >
            <span>Return to Support</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href={isAuthenticated ? '/fixtures' : '/'}
            className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)] text-[13px] font-semibold inline-flex items-center"
          >
            {isAuthenticated ? 'Back to fixtures' : 'Home'}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function SupportThankYouPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-w-0 max-w-lg mx-auto py-6">
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-6 text-center text-[13px] text-[var(--text-2)]">
            Checking payment status...
          </div>
        </div>
      }
    >
      <ThankYouContent />
    </Suspense>
  );
}
