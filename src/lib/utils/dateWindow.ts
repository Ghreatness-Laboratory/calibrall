export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function toUtcDayKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function matchesDayFilter(
  kickoffIso: string | Date | null | undefined,
  dayFilter: DayFilterType | string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  const filter = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!filter || filter === 'all') return true;
  if (!kickoffIso) return false;

  const kickoff = kickoffIso instanceof Date ? kickoffIso : new Date(kickoffIso);
  if (Number.isNaN(kickoff.getTime())) return false;

  const now = new Date(nowMs);
  const kickoffKey = toUtcDayKey(kickoff);

  if (filter === 'today') {
    return kickoffKey === toUtcDayKey(now);
  }

  if (filter === 'tomorrow') {
    const tomorrow = new Date(nowMs + 86_400_000);
    return kickoffKey === toUtcDayKey(tomorrow);
  }

  if (filter === 'weekend') {
    const diffDays = (kickoff.getTime() - nowMs) / 86_400_000;
    const dow = kickoff.getUTCDay();
    return diffDays >= -0.5 && diffDays <= 7 && (dow === 0 || dow === 6 || dow === 5);
  }

  if (filter === 'next7') {
    const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const endOfRange = startOfToday + 7 * 86_400_000;
    const t = kickoff.getTime();
    return t >= startOfToday && t < endOfRange;
  }

  // Exact YYYY-MM-DD match
  if (/^\d{4}-\d{2}-\d{2}$/.test(filter)) {
    return kickoffKey === filter;
  }

  return true;
}

export function computeRequestDateWindow(
  dayFilterOrDaysAhead: DayFilterType | string | number | null = 'ALL',
  optionsOrDaysBack?: { daysBack?: number; daysAhead?: number; nowMs?: number } | number
): { from: string; to: string; dateFrom: string; dateTo: string; datesList: string[] } {
  const opts = typeof optionsOrDaysBack === 'object' && optionsOrDaysBack ? optionsOrDaysBack : {};
  const nowMs = opts.nowMs ?? Date.now();

  let daysBack = 0;
  let daysAhead = 7;

  if (typeof dayFilterOrDaysAhead === 'number') {
    daysBack = Math.max(0, dayFilterOrDaysAhead);
    daysAhead = typeof optionsOrDaysBack === 'number' ? Math.max(0, optionsOrDaysBack) : 7;
  } else {
    daysBack = opts.daysBack ?? 1;
    daysAhead = opts.daysAhead ?? 7;
    const f = String(dayFilterOrDaysAhead || 'ALL').trim().toLowerCase();
    if (f === 'today') {
      const d = toUtcDayKey(new Date(nowMs));
      return { from: d, to: d, dateFrom: d, dateTo: d, datesList: [d] };
    }
    if (f === 'tomorrow') {
      const d = toUtcDayKey(new Date(nowMs + 86_400_000));
      return { from: d, to: d, dateFrom: d, dateTo: d, datesList: [d] };
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(f)) {
      return { from: f, to: f, dateFrom: f, dateTo: f, datesList: [f] };
    }
  }

  const datesList: string[] = [];
  for (let offset = -daysBack; offset <= daysAhead; offset++) {
    datesList.push(toUtcDayKey(new Date(nowMs + offset * 86_400_000)));
  }
  const from = datesList[0] || toUtcDayKey(new Date(nowMs));
  const to = datesList[datesList.length - 1] || from;
  return { from, to, dateFrom: from, dateTo: to, datesList };
}
