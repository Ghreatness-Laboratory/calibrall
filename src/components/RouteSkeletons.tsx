import React from 'react';

export function FixtureListSkeleton({ cards = 3 }: { cards?: number } = {}) {
  const count = Math.max(1, Math.min(8, cards));
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading fixtures">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-[var(--surface)] rounded-[18px] border border-[var(--line)] animate-pulse p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-36 bg-[var(--surface-2)] rounded" />
            <div className="h-3.5 w-14 bg-[var(--surface-2)] rounded" />
          </div>
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[var(--surface-2)]" />
              <div className="h-4 w-44 bg-[var(--surface-2)] rounded" />
            </div>
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[var(--surface-2)]" />
              <div className="h-4 w-40 bg-[var(--surface-2)] rounded" />
            </div>
          </div>
          <div className="h-20 bg-[var(--surface-2)] rounded-[12px]" />
          <div className="h-5 w-32 bg-[var(--surface-2)] rounded" />
        </div>
      ))}
    </div>
  );
}

export function MarketsListSkeleton({ rows = 3 }: { rows?: number } = {}) {
  const count = Math.max(1, Math.min(8, rows));
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading markets">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-4 space-y-3 animate-pulse"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="h-3.5 w-36 rounded bg-[var(--surface-2)]" />
            <div className="h-5 w-16 rounded-full bg-[var(--surface-2)]" />
          </div>
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-full bg-[var(--surface-2)]" />
            <div className="h-4 w-48 rounded bg-[var(--surface-2)]" />
          </div>
          <div className="h-10 rounded-[10px] bg-[var(--surface-2)]" />
          <div className="flex gap-2">
            <div className="h-11 flex-1 rounded-[11px] bg-[var(--surface-2)]" />
            <div className="h-11 flex-1 rounded-[11px] bg-[var(--surface-2)]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RecordSkeleton({ rows = 3 }: { rows?: number } = {}) {
  const count = Math.max(1, Math.min(8, rows));
  return (
    <div className="space-y-2.5 animate-pulse" aria-busy="true" aria-label="Loading record">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="p-4 rounded-[18px] bg-[var(--surface)] border border-[var(--line)] space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-32 rounded bg-[var(--surface-2)]" />
            <div className="h-5 w-16 rounded-full bg-[var(--surface-2)]" />
          </div>
          <div className="h-4 w-56 rounded bg-[var(--surface-2)]" />
          <div className="h-3.5 w-40 rounded bg-[var(--surface-2)]" />
        </div>
      ))}
    </div>
  );
}
