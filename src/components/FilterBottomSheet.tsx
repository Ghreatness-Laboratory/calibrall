'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface FilterBottomSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onReset?: () => void;
  onApply: () => void;
  applyLabel?: string;
  testId?: string;
  children: React.ReactNode;
}

export default function FilterBottomSheet({
  open,
  title,
  subtitle,
  onClose,
  onReset,
  onApply,
  applyLabel = 'Apply',
  testId,
  children,
}: FilterBottomSheetProps) {
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="fixed inset-x-0 top-0 bottom-[calc(62px+max(16px,env(safe-area-inset-bottom,0px)))] z-[110] bg-black/60 backdrop-blur-[2px] flex items-end justify-center md:bottom-0 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[430px] md:max-w-[460px] max-h-[calc(100%-24px)] md:max-h-[82dvh] bg-[var(--surface)] border-t md:border border-[var(--line)] rounded-t-[20px] md:rounded-[20px] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:hidden pt-2 pb-1 flex justify-center shrink-0">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        <div className="px-4 py-2.5 border-b border-[var(--line)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-[16px] font-semibold text-[var(--text)] leading-tight">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11.5px] text-[var(--text-2)] mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center shrink-0 touch-press"
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-4">
          {children}
        </div>

        <div className="px-4 py-3 border-t border-[var(--line)] bg-[var(--surface)] flex items-center gap-2.5 shrink-0">
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[13px] font-medium text-[var(--text-2)] hover:text-[var(--text)] touch-press"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onApply}
            data-testid={testId ? `${testId}-apply` : undefined}
            className="flex-1 min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13.5px] font-bold touch-press"
          >
            {applyLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
