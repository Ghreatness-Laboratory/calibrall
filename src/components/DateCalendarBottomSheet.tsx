'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  DEFAULT_DISPLAY_TIME_ZONE,
  addDaysToIsoDate,
  expandIsoDateRange,
  formatDateInTimeZone,
  formatSelectedDatesSummary,
  getWeekendDates,
  isPastIsoDate,
  isSameDateSet,
} from '@/lib/utils/dateWindow';

interface DateCalendarBottomSheetProps {
  open: boolean;
  selectedDates: string[];
  countsByDate: Record<string, number>;
  timeZone?: string;
  onClose: () => void;
  onApplyDates: (dates: string[]) => void;
  onSelectPastDate: (isoDate: string) => void;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}-${mm}`;
}

function formatMonthTitle(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0));
  return dt.toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function buildMonthGrid(monthKey: string): Array<{ isoDate: string; inMonth: boolean; dayNumber: number }> {
  const [y, m] = monthKey.split('-').map(Number);
  const firstOfMonth = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0));
  const lastOfMonth = new Date(Date.UTC(y, m, 0, 12, 0, 0));
  const daysInMonth = lastOfMonth.getUTCDate();
  // Convert Sun=0..Sat=6 to Mon=0..Sun=6
  const startOffset = (firstOfMonth.getUTCDay() + 6) % 7;

  const cells: Array<{ isoDate: string; inMonth: boolean; dayNumber: number }> = [];
  const firstIso = `${monthKey}-01`;
  for (let i = startOffset; i > 0; i--) {
    const isoDate = addDaysToIsoDate(firstIso, -i);
    cells.push({
      isoDate,
      inMonth: false,
      dayNumber: Number(isoDate.slice(8, 10)),
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const isoDate = `${monthKey}-${String(d).padStart(2, '0')}`;
    cells.push({ isoDate, inMonth: true, dayNumber: d });
  }
  const trailing = (7 - (cells.length % 7)) % 7;
  const lastIso = `${monthKey}-${String(daysInMonth).padStart(2, '0')}`;
  for (let i = 1; i <= trailing; i++) {
    const isoDate = addDaysToIsoDate(lastIso, i);
    cells.push({
      isoDate,
      inMonth: false,
      dayNumber: Number(isoDate.slice(8, 10)),
    });
  }
  return cells;
}

export default function DateCalendarBottomSheet({
  open,
  selectedDates,
  countsByDate,
  timeZone = DEFAULT_DISPLAY_TIME_ZONE,
  onClose,
  onApplyDates,
  onSelectPastDate,
}: DateCalendarBottomSheetProps) {
  const [mounted, setMounted] = useState(false);
  const [draftDates, setDraftDates] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState<'multi' | 'range'>('multi');
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [monthKey, setMonthKey] = useState<string>(() =>
    toMonthKey(formatDateInTimeZone(new Date(), timeZone))
  );

  const now = useMemo(() => new Date(), [open]);
  const todayIso = useMemo(() => formatDateInTimeZone(now, timeZone), [now, timeZone]);
  const tomorrowIso = useMemo(() => addDaysToIsoDate(todayIso, 1), [todayIso]);
  const weekendDates = useMemo(() => getWeekendDates(now, timeZone), [now, timeZone]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const clean = Array.from(new Set(selectedDates)).sort();
    setDraftDates(clean);
    setRangeStart(null);
    setSelectionMode('multi');
    setMonthKey(toMonthKey(clean[0] || todayIso));
  }, [open, selectedDates, todayIso]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const draftSet = useMemo(() => new Set(draftDates), [draftDates]);
  const cells = useMemo(() => buildMonthGrid(monthKey), [monthKey]);
  const monthTitle = useMemo(() => formatMonthTitle(monthKey), [monthKey]);

  const selectedGamesCount = useMemo(() => {
    if (draftDates.length === 0) return null;
    return draftDates.reduce((sum, iso) => sum + (countsByDate[iso] || 0), 0);
  }, [draftDates, countsByDate]);

  const handleDayClick = (isoDate: string) => {
    if (isPastIsoDate(isoDate, now, timeZone)) {
      onSelectPastDate(isoDate);
      onClose();
      return;
    }

    if (selectionMode === 'range') {
      if (!rangeStart) {
        setRangeStart(isoDate);
        setDraftDates([isoDate]);
      } else {
        const range = expandIsoDateRange(rangeStart, isoDate, 31).filter(
          (d) => !isPastIsoDate(d, now, timeZone)
        );
        setDraftDates(range);
        setRangeStart(null);
      }
      return;
    }

    setDraftDates((prev) => {
      const next = new Set(prev);
      if (next.has(isoDate)) {
        next.delete(isoDate);
      } else {
        next.add(isoDate);
      }
      return Array.from(next).sort();
    });
  };

  const handleApply = () => {
    onApplyDates(draftDates);
    onClose();
  };

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="fixed inset-x-0 top-0 bottom-[calc(62px+max(16px,env(safe-area-inset-bottom,0px)))] z-[115] bg-black/65 backdrop-blur-[2px] flex items-end justify-center md:bottom-0 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Choose dates"
      data-testid="date-calendar-bottom-sheet"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[430px] md:max-w-[440px] max-h-[calc(100%-20px)] md:max-h-[84dvh] bg-[var(--surface)] border-t md:border border-[var(--line)] rounded-t-[20px] md:rounded-[20px] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:hidden pt-2 pb-1 flex justify-center shrink-0">
          <span className="w-9 h-1 rounded-full bg-[var(--line)]" />
        </div>

        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[var(--line)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-[17px] font-semibold text-[var(--text)] leading-tight">
              Choose dates
            </h2>
            <p className="text-[11.5px] text-[var(--text-2)] mt-0.5 truncate">
              Past dates open Results · {timeZone}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calendar"
            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center shrink-0 touch-press outline-none focus-visible:border-[var(--accent-border)]"
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {/* Quick shortcuts & Mode toggle */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setRangeStart(null);
                  setDraftDates([todayIso]);
                  setMonthKey(toMonthKey(todayIso));
                }}
                className={`min-h-[32px] px-2.5 rounded-full text-[11.5px] font-medium border transition-colors ${
                  draftDates.length === 1 && draftDates[0] === todayIso
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  setRangeStart(null);
                  setDraftDates([tomorrowIso]);
                  setMonthKey(toMonthKey(tomorrowIso));
                }}
                className={`min-h-[32px] px-2.5 rounded-full text-[11.5px] font-medium border transition-colors ${
                  draftDates.length === 1 && draftDates[0] === tomorrowIso
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                Tomorrow
              </button>
              <button
                type="button"
                onClick={() => {
                  setRangeStart(null);
                  setDraftDates([...weekendDates]);
                  setMonthKey(toMonthKey(weekendDates[0]));
                }}
                className={`min-h-[32px] px-2.5 rounded-full text-[11.5px] font-medium border transition-colors ${
                  isSameDateSet(draftDates, weekendDates)
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                Weekend
              </button>
            </div>

            <div className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface-2)] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSelectionMode('multi');
                  setRangeStart(null);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  selectionMode === 'multi'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                Days
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectionMode('range');
                  setRangeStart(null);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  selectionMode === 'range'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                Range
              </button>
            </div>
          </div>

          {selectionMode === 'range' && (
            <p className="text-[11.5px] text-[var(--text-2)]">
              {rangeStart
                ? `Tap an end date (starting ${rangeStart})`
                : 'Tap a start date, then an end date.'}
            </p>
          )}

          {/* Month navigation */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftMonth(m, -1))}
              aria-label="Previous month"
              className="w-9 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center touch-press"
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={2} />
            </button>
            <div className="font-display text-[15px] font-semibold text-[var(--text)]">
              {monthTitle}
            </div>
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftMonth(m, 1))}
              aria-label="Next month"
              className="w-9 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center touch-press"
            >
              <ChevronRight className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>

          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_LABELS.map((wd) => (
              <div
                key={wd}
                className="text-[11px] font-semibold text-[var(--text-3)] py-1"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Calendar grid */}
          <div className="grid grid-cols-7 gap-1" role="grid" aria-label={monthTitle}>
            {cells.map((cell) => {
              const count = countsByDate[cell.isoDate] || 0;
              const isSelected = draftSet.has(cell.isoDate);
              const isToday = cell.isoDate === todayIso;
              const isPast = isPastIsoDate(cell.isoDate, now, timeZone);

              return (
                <button
                  key={cell.isoDate}
                  type="button"
                  onClick={() => handleDayClick(cell.isoDate)}
                  aria-label={`${cell.isoDate}${count > 0 ? `, ${count} games` : ''}${isPast ? ', opens Results' : ''}`}
                  aria-pressed={isSelected}
                  className={`relative h-[44px] rounded-[10px] flex flex-col items-center justify-center gap-0.5 text-[13px] tabular-nums transition-colors border touch-press outline-none focus-visible:border-[var(--accent-border)] ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                      : isToday
                      ? 'bg-[var(--surface-2)] border-[var(--accent-border)] text-[var(--text)] font-semibold'
                      : isPast
                      ? 'bg-transparent border-transparent text-[var(--text-3)] hover:bg-[var(--surface-2)]'
                      : cell.inMonth
                      ? 'bg-transparent border-transparent text-[var(--text)] hover:bg-[var(--surface-2)]'
                      : 'bg-transparent border-transparent text-[var(--text-3)] opacity-50 hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <span>{cell.dayNumber}</span>
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full transition-opacity ${
                      count > 0
                        ? isSelected
                          ? 'bg-[var(--accent)] opacity-100'
                          : isPast
                          ? 'bg-[var(--text-3)] opacity-75'
                          : 'bg-[var(--accent)] opacity-85'
                        : 'opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setRangeStart(null);
              setDraftDates([]);
            }}
            className="min-h-[44px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[12.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)] touch-press"
          >
            Clear
          </button>

          <button
            type="button"
            onClick={handleApply}
            data-testid="date-calendar-apply"
            className="flex-1 min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[#0A0E0D] text-[13px] font-bold touch-press tabular-nums truncate"
          >
            {draftDates.length === 0
              ? 'Show all days'
              : selectedGamesCount !== null
              ? `${formatSelectedDatesSummary(draftDates, now, timeZone)} · ${selectedGamesCount}`
              : `Apply ${formatSelectedDatesSummary(draftDates, now, timeZone)}`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
