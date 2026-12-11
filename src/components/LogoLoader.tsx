import React from 'react';

interface LogoLoaderProps {
  size?: number;
  label?: string;
  fullScreen?: boolean;
  className?: string;
}

export default function LogoLoader({
  size = 44,
  label,
  fullScreen = false,
  className = '',
}: LogoLoaderProps) {
  const wrapperClass = fullScreen
    ? `min-h-[55dvh] w-full flex flex-col items-center justify-center gap-3 py-12 ${className}`
    : `flex flex-col items-center justify-center gap-2.5 ${className}`;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading Calibrall'}
      className={wrapperClass}
    >
      <div className="calibrall-loader-wrap inline-flex items-center justify-center">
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
      {label ? (
        <span className="text-[12.5px] font-medium text-[var(--text-2)]">{label}</span>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </div>
  );
}
