'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Heart, Lock, Loader2, AlertCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { NAIRA_SYMBOL, formatNaira } from '@/config/plans';

const PRESET_AMOUNTS_NGN = [500, 1000, 2000, 5000] as const;
const MIN_AMOUNT_NGN = 100;
const MAX_AMOUNT_NGN = 500000;

function formatNairaWhole(amount: number): string {
  return formatNaira(amount);
}

export default function SupportPage() {
  const { user, isAuthenticated } = useAuth();
  const [selectedPreset, setSelectedPreset] = useState<number | null>(1000);
  const [customAmount, setCustomAmount] = useState<string>('1000');
  const [email, setEmail] = useState<string>('');
  const [name, setName] = useState<string>('');
  const namePrefilledRef = useRef(false);
  const [message, setMessage] = useState<string>('');
  const [anonymous, setAnonymous] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.email) {
      setEmail(user.email);
    }
    if (user?.displayName && !namePrefilledRef.current) {
      namePrefilledRef.current = true;
      setName(user.displayName);
    }
  }, [user?.email, user?.displayName]);

  const parsedAmount = Number(customAmount.replace(/,/g, '').trim());
  const isValidAmount =
    Number.isFinite(parsedAmount) &&
    parsedAmount >= MIN_AMOUNT_NGN &&
    parsedAmount <= MAX_AMOUNT_NGN;

  const handleSelectPreset = (amount: number) => {
    setSelectedPreset(amount);
    setCustomAmount(String(amount));
    setError(null);
  };

  const handleCustomAmountChange = (val: string) => {
    const cleaned = val.replace(/[^\d.]/g, '');
    setCustomAmount(cleaned);
    const num = Number(cleaned);
    const matchedPreset = PRESET_AMOUNTS_NGN.find((p) => p === num) ?? null;
    setSelectedPreset(matchedPreset);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidAmount) {
      setError(`Please enter an amount between ${formatNaira(MIN_AMOUNT_NGN)} and ${formatNaira(MAX_AMOUNT_NGN)}.`);
      return;
    }

    const activeEmail = (user?.email || email).trim();
    if (!activeEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(activeEmail)) {
      setError('Please enter a valid email address so Paystack can send your receipt.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/support/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountNgn: parsedAmount,
          email: activeEmail,
          name: anonymous ? undefined : name.trim() || undefined,
          message: message.trim() || undefined,
          anonymous,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.authorizationUrl) {
        setError(json?.error || 'Could not start Paystack checkout right now.');
        setSubmitting(false);
        return;
      }

      window.location.href = String(json.authorizationUrl);
    } catch {
      setError('Unable to connect to Paystack right now. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full min-w-0 max-w-xl mx-auto py-3 sm:py-5 space-y-5">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
          <Heart className="w-3.5 h-3.5" />
          <span>Voluntary contribution</span>
        </div>
        <h1 className="font-display text-[28px] sm:text-[32px] font-bold leading-[1.15] tracking-[-0.02em] text-[var(--text)]">
          Support Calibrall
        </h1>
        <p className="text-[13.5px] leading-[1.6] text-[var(--text-2)]">
          Calibrall is free to start. If it helped you, you can support the team. This is voluntary and gives no extra features or guarantees.
        </p>
      </header>

      <form
        onSubmit={handleSubmit}
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-4 min-w-0"
      >
        {/* Preset Amount Chips */}
        <div className="space-y-2">
          <label className="block text-[12px] font-semibold text-[var(--text)]">
            Choose an amount (NGN)
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PRESET_AMOUNTS_NGN.map((amt) => {
              const active = selectedPreset === amt && parsedAmount === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => handleSelectPreset(amt)}
                  className={`min-h-[44px] px-3 rounded-[12px] border text-[13.5px] font-bold tabular-nums transition-colors touch-press ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {formatNairaWhole(amt)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Amount */}
        <div className="space-y-1.5">
          <label htmlFor="support-custom-amount" className="block text-[12px] font-medium text-[var(--text-2)]">
            Or enter custom amount (minimum {formatNaira(MIN_AMOUNT_NGN)})
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-[var(--text-2)]">
              {NAIRA_SYMBOL}
            </span>
            <input
              id="support-custom-amount"
              type="number"
              inputMode="numeric"
              min={MIN_AMOUNT_NGN}
              max={MAX_AMOUNT_NGN}
              step="0.01"
              required
              value={customAmount}
              onChange={(e) => handleCustomAmountChange(e.target.value)}
              placeholder="1000"
              className="w-full min-h-[44px] pl-8 pr-3.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[14px] font-semibold tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Give Anonymously Toggle */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)]">
          <div className="min-w-0">
            <label htmlFor="support-anonymous-toggle" className="block text-[13px] font-semibold text-[var(--text)] cursor-pointer">
              Give anonymously
            </label>
            <p className="text-[11.5px] text-[var(--text-2)]">
              Your name will appear as Anonymous to the team.
            </p>
          </div>
          <button
            id="support-anonymous-toggle"
            type="button"
            role="switch"
            aria-checked={anonymous}
            onClick={() => setAnonymous((prev) => !prev)}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors touch-press ${
              anonymous
                ? 'bg-[var(--accent-fill)] border-[var(--accent)]'
                : 'bg-[var(--surface)] border-[var(--line)]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                anonymous ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Email for Paystack receipt */}
        <div className="space-y-1.5">
          <label htmlFor="support-email" className="block text-[12px] font-medium text-[var(--text-2)]">
            Email for Paystack receipt
          </label>
          {isAuthenticated && user?.email ? (
            <div className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] flex items-center text-[13px] text-[var(--text)] truncate">
              {user.email}
            </div>
          ) : (
            <input
              id="support-email"
              type="email"
              required
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[44px] px-3.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[13.5px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          )}
        </div>

        {/* Optional Name */}
        {!anonymous && (
          <div className="space-y-1.5">
            <label htmlFor="support-name" className="block text-[12px] font-medium text-[var(--text-2)]">
              Your name (optional)
            </label>
            <input
              id="support-name"
              type="text"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="How should we thank you?"
              className="w-full min-h-[44px] px-3.5 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[13.5px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        )}

        {/* Optional Message */}
        <div className="space-y-1.5">
          <label htmlFor="support-message" className="block text-[12px] font-medium text-[var(--text-2)]">
            Note to the team (optional)
          </label>
          <textarea
            id="support-message"
            rows={3}
            maxLength={240}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Share a short note or feedback"
            className="w-full p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[13.5px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)] resize-none"
          />
        </div>

        {error && (
          <div className="p-3 rounded-[12px] bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-[12.5px] text-[var(--danger)] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !isValidAmount}
          className="w-full min-h-[48px] px-4 rounded-[12px] bg-[var(--accent-fill)] hover:opacity-95 text-[var(--accent-ink)] font-bold text-[14px] flex items-center justify-center gap-2 disabled:opacity-50 transition-opacity touch-press"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Redirecting to Paystack...</span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4" />
              <span>
                Pay {isValidAmount ? formatNairaWhole(parsedAmount) : 'with Paystack'}
              </span>
            </>
          )}
        </button>

        <div className="pt-1 space-y-1.5 text-[11.5px] text-[var(--text-2)] leading-[1.5]">
          <p className="flex items-start gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
            <span>
              Payments are processed securely in NGN via Paystack. Receipts are sent by Paystack to your email.
            </span>
          </p>
          <p className="text-[11px] text-[var(--text-3)]">
            You must be 18 or older to make a voluntary contribution. Support payments never change your subscription plan.
          </p>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--text-2)] px-1">
        <Link href="/how-it-works" className="hover:text-[var(--text)] underline">
          How Calibrall works
        </Link>
        <Link href="/pricing" className="hover:text-[var(--text)] underline">
          View membership plans
        </Link>
      </div>
    </div>
  );
}
