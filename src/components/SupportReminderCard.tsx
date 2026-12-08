'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Heart, X, ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const STORAGE_KEY_PREFIX = 'calibrall_support_card_v1:';

interface SupportPromptState {
  lastShownAt?: number;
  dismissedAt?: number;
}

export function markSupportCardHandledForUser(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_KEY_PREFIX}${userId || 'guest'}`;
    const now = Date.now();
    window.localStorage.setItem(
      key,
      JSON.stringify({ lastShownAt: now, dismissedAt: now } satisfies SupportPromptState)
    );
  } catch {
    // Non-fatal storage error
  }
}

export default function SupportReminderCard() {
  const { user, isAdmin, isLoading } = useAuth();
  const [visible, setVisible] = useState(false);
  const evaluatedRef = React.useRef<string | null>(null);
  const storageKey = `${STORAGE_KEY_PREFIX}${user?.id || 'guest'}`;

  useEffect(() => {
    if (typeof window === 'undefined' || isLoading) return;
    if (isAdmin) {
      setVisible(false);
      return;
    }
    if (evaluatedRef.current === storageKey) {
      return;
    }
    evaluatedRef.current = storageKey;
    try {
      const now = Date.now();
      const raw = window.localStorage.getItem(storageKey);
      let state: SupportPromptState = {};
      if (raw) {
        state = JSON.parse(raw) || {};
      }
      const lastAction = Math.max(
        Number(state.dismissedAt) || 0,
        Number(state.lastShownAt) || 0
      );
      if (lastAction > 0 && now - lastAction < THIRTY_DAYS_MS) {
        setVisible(false);
        return;
      }

      // Show at most once per 30 days and remember immediately
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({ ...state, lastShownAt: now } satisfies SupportPromptState)
      );
      setVisible(true);
    } catch {
      setVisible(false);
    }
  }, [storageKey, isAdmin, isLoading]);

  if (!visible) return null;

  const handleDismiss = () => {
    markSupportCardHandledForUser(user?.id);
    setVisible(false);
  };

  return (
    <aside
      aria-label="Optional support card"
      className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-9 h-9 rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
          <Heart className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="text-[13.5px] font-semibold text-[var(--text)]">
            Support Calibrall
          </div>
          <p className="text-[12px] text-[var(--text-2)] leading-[1.5]">
            Calibrall is free to start. If our public ledger helped you, voluntary support helps keep it independent.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        <Link
          href="/support"
          className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[12px] font-semibold text-[var(--text)] inline-flex items-center gap-1.5 transition-colors"
        >
          <span>Support Calibrall</span>
          <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)]" />
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss support card for 30 days"
          className="min-h-[40px] min-w-[40px] rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
