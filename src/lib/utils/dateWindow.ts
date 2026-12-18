// UTC calendar window helpers for fixture filtering and provider date ranges

export type DayFilterType =
  | 'ALL'
  | 'all'
  | 'today'
  | 'tomorrow'
  | 'yesterday'
  | 'weekend'
  | 'next7'
  | string;

function startOfUtcDayMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType,
  nowMs: number = Date.now()
): boolean {
  const normalized = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!normalized || normalized === 'all') return true;
  if (!kickoffIso) return false;

  const kickoffMs = Date.parse(kickoffIso);
  if (!Number.isFinite(kickoffMs)) return false;

  const todayStart = startOfUtcDayMs(nowMs);
  const dayMs = 86_400_000;

  if (normalized === 'today') {
    return kickoffMs >= todayStart && kickoffMs < todayStart + dayMs;
  }
  if (normalized === 'tomorrow') {
    return kickoffMs >= todayStart + dayMs && kickoffMs < todayStart + 2 * dayMs;
  }
  if (normalized === 'yesterday') {
    return kickoffMs >= todayStart - dayMs && kickoffMs < todayStart;
  }
  if (normalized === 'next7') {
    return kickoffMs >= todayStart && kickoffMs < todayStart + 7 * dayMs;
  }
  if (normalized === 'weekend') {
    const todayDow = new Date(todayStart).getUTCDay(); // 0 Sun .. 6 Sat
    let satOffset: number;
    if (todayDow === 6) satOffset = 0; // Saturday
    else if (todayDow === 0) satOffset = -1; // Sunday -> yesterday's Saturday
    else satOffset = 6 - todayDow;
    const weekendStart = todayStart + satOffset * dayMs;
    const weekendEnd = weekendStart + 2 * dayMs;
    return kickoffMs >= weekendStart && kickoffMs < weekendEnd;
  }

  // Fallback: YYYY-MM-DD exact prefix match
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return new Date(kickoffMs).toISOString().slice(0, 10) === normalized;
  }

  return true;
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  daysBack: number = 0,
  nowMs: number = Date.now()
): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const startDayMs = startOfUtcDayMs(nowMs) - Math.max(0, daysBack) * 86_400_000;
  const totalDays = Math.max(1, daysBack + daysAhead + 1);
  const datesList: string[] = [];
  for (let i = 0; i < totalDays; i++) {
    datesList.push(new Date(startDayMs + i * 86_400_000).toISOString().slice(0, 10));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}
