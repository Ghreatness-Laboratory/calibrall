export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function toUtcDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  nowMs: number = Date.now()
): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const start = new Date(nowMs);
  const datesList: string[] = [];
  const totalDays = Math.max(1, Math.min(60, Math.round(daysAhead)));

  for (let i = 0; i <= totalDays; i++) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i));
    datesList.push(toUtcDateStr(d));
  }

  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  day: DayFilterType | string,
  nowMs: number = Date.now()
): boolean {
  const normalized = String(day || 'ALL').trim().toLowerCase();
  if (!normalized || normalized === 'all') return true;
  if (!kickoffIso) return false;

  const kickoffMs = Date.parse(kickoffIso);
  if (!Number.isFinite(kickoffMs)) return false;

  const now = new Date(nowMs);
  const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startOfTomorrowUtc = startOfTodayUtc + 86_400_000;
  const startOfDayAfterTomorrowUtc = startOfTodayUtc + 2 * 86_400_000;

  if (normalized === 'today') {
    return kickoffMs >= startOfTodayUtc && kickoffMs < startOfTomorrowUtc;
  }

  if (normalized === 'tomorrow') {
    return kickoffMs >= startOfTomorrowUtc && kickoffMs < startOfDayAfterTomorrowUtc;
  }

  if (normalized === 'next7') {
    const endOfNext7Utc = startOfTodayUtc + 7 * 86_400_000;
    return kickoffMs >= startOfTodayUtc && kickoffMs < endOfNext7Utc;
  }

  if (normalized === 'weekend') {
    const d = new Date(kickoffMs);
    const dow = d.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
    const endOfWindow = startOfTodayUtc + 8 * 86_400_000;
    return kickoffMs >= startOfTodayUtc && kickoffMs < endOfWindow && (dow === 5 || dow === 6 || dow === 0);
  }

  return true;
}
