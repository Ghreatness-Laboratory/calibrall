import React from 'react';

export function FixtureListSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-3 py-1 animate-pulse" aria-busy="true" aria-label="Loading fixtures">
      <div className="flex items-center justify-between gap-2">
        <div className="h-7 w-40 rounded-[8px] bg-[var(--surface)]" />
        <div className="h-9 w-28 rounded-[10px] bg-[var(--surface)]" />
      </div>
      <div className="flex items-center gap-2 overflow-hidden">
        <div className="h-[40px] w-24 rounded-full bg-[var(--surface)] shrink-0" />
        <div className="h-[40px] w-20 rounded-full bg-[var(--surface)] shrink-0" />
        <div className="h-[40px] w-24 rounded-full bg-[var(--surface)] shrink-0" />
        <div className="h-[40px] w-24 rounded-full bg-[var(--surface)] shrink-0" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {Array.from({ length: cards }).map((_, idx) => (
          <div
            key={idx}
            className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-32 rounded bg-[var(--surface-2)]" />
              <div className="h-3 w-16 rounded bg-[var(--surface-2)]" />
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[var(--surface-2)] shrink-0" />
                <div className="h-4 w-36 rounded bg-[var(--surface-2)]" />
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-[var(--surface-2)] shrink-0" />
                <div className="h-4 w-32 rounded bg-[var(--surface-2)]" />
              </div>
            </div>
            <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="h-4 w-24 rounded-full bg-[var(--surface)]" />
                <div className="h-4 w-12 rounded bg-[var(--surface)]" />
              </div>
              <div className="h-5 w-40 rounded bg-[var(--surface)]" />
              <div className="h-1.5 w-full rounded-full bg-[var(--surface)]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MarketsListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-1 animate-pulse" aria-busy="true" aria-label="Loading markets">
      <div className="h-8 w-44 rounded-[8px] bg-[var(--surface)]" />
      <div className="h-11 w-full rounded-[12px] bg-[var(--surface)] border border-[var(--line)]" />
      <div className="flex gap-2 overflow-hidden">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-9 w-24 rounded-full bg-[var(--surface)] shrink-0" />
        ))}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="bg-[var(--surface)] border border-[var(--line)] rounded-[16px] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <div className="h-4 w-44 rounded bg-[var(--surface-2)]" />
              <div className="h-5 w-16 rounded-full bg-[var(--surface-2)]" />
            </div>
            <div className="h-3.5 w-56 rounded bg-[var(--surface-2)]" />
            <div className="h-1.5 w-full rounded-full bg-[var(--surface-2)]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function RecordSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-1 animate-pulse" aria-busy="true" aria-label="Loading track record">
      <div className="h-7 w-48 rounded-[8px] bg-[var(--surface)]" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-[16px] bg-[var(--surface)] border border-[var(--line)]" />
        ))}
      </div>
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="h-12 rounded-[10px] bg-[var(--surface-2)]" />
        ))}
      </div>
    </div>
  );
}
