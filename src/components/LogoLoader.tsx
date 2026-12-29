'use client';

import React, { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';

interface LogoLoaderProps {
  size?: number;
  label?: string;
  noun?: string;
  subtitle?: string;
  onRetry?: () => void;
  retryDisabled?: boolean;
  fullScreen?: boolean;
  className?: string;
}

export default function LogoLoader({
  size = 56,
  label,
  noun,
  subtitle,
  onRetry,
  retryDisabled = false,
  fullScreen = false,
  className = '',
}: LogoLoaderProps) {
  const isTimed = Boolean(noun);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!isTimed) return;
    setElapsedSeconds(0);
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isTimed, noun]);

  const handleRetry = () => {
    setElapsedSeconds(0);
    if (onRetry) {
      onRetry();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  let statusTitle = label || 'Loading';
  if (noun) {
    if (elapsedSeconds > 20) {
      statusTitle = 'Could not load. Check your connection.';
    } else if (elapsedSeconds >= 10) {
      statusTitle = 'This is taking longer than usual. Please be patient.';
    } else if (elapsedSeconds >= 4) {
      statusTitle = 'Still loading. Please be patient.';
    } else {
      statusTitle = `Loading ${noun.toLowerCase()}`;
    }
  }
  const patienceLine =
    isTimed && elapsedSeconds <= 20
      ? subtitle || 'Please be patient, this can take a moment.'
      : subtitle;

  const showRetryButton = isTimed && elapsedSeconds >= 10;

  const wrapperClass = fullScreen
    ? `min-h-[55dvh] w-full flex flex-col items-center justify-center gap-3.5 py-12 px-4 text-center ${className}`
    : isTimed
    ? `w-full flex flex-col items-center justify-center gap-3.5 py-14 px-4 text-center ${className}`
    : `flex flex-col items-center justify-center gap-2.5 ${className}`;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={statusTitle}
      className={wrapperClass}
      data-testid={isTimed ? 'page-logo-loader' : 'logo-loader'}
    >
      <div className="calibrall-loader-wrap inline-flex items-center justify-center shrink-0">
        <svg
          width={size}
          height={size}
          viewBox="0 0 100 100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Open Calibrall C-ring arc rotating smoothly */}
          <path
            d="M 75.27 72.75 A 34 34 0 1 1 75.27 27.25"
            stroke="var(--text)"
            strokeWidth="11"
            strokeLinecap="round"
            className="calibrall-loader-ring"
          />
          {/* Center pivot dot */}
          <circle cx="50" cy="50" r="5.5" fill="var(--text)" />
          {/* Lime accent dot pulsing in the opening */}
          <circle
            cx="80"
            cy="50"
            r="10.5"
            fill="#A6E04A"
            stroke="var(--bg)"
            strokeWidth="2.5"
            className="calibrall-loader-dot"
          />
        </svg>
      </div>

      {isTimed ? (
        <div className="space-y-1.5 max-w-xs flex flex-col items-center">
          <p className="font-display text-[15px] font-semibold text-[var(--text)] leading-snug">
            {statusTitle}
          </p>
          {patienceLine && (
            <p className="text-[12.5px] text-[var(--text-2)] leading-snug">
              {patienceLine}
            </p>
          )}
          <span
            aria-hidden="true"
            className="text-[13px] font-semibold text-[var(--text-2)] tabular-nums pt-0.5"
            data-testid="loader-elapsed-seconds"
          >
            {elapsedSeconds}s
          </span>
          {showRetryButton && (
            <div className="pt-2">
              <button
                type="button"
                onClick={handleRetry}
                disabled={retryDisabled}
                data-testid="loader-retry-button"
                className="min-h-[44px] px-4 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] text-[12.5px] font-semibold text-[var(--text)] inline-flex items-center gap-1.5 transition-colors touch-press disabled:opacity-50"
              >
                <RotateCw className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={2.2} />
                <span>Try again</span>
              </button>
            </div>
          )}
        </div>
      ) : label ? (
        <span className="text-[12.5px] font-medium text-[var(--text-2)]">{label}</span>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </div>
  );
}

export function InlineUpdatingLoader({
  label = 'Updating...',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="inline-updating-loader"
      className={`flex items-center justify-center gap-2 py-2 px-3 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[12px] font-medium text-[var(--text-2)] ${className}`}
    >
      <LogoLoader size={20} className="shrink-0" />
      <span>{label}</span>
    </div>
  );
}
