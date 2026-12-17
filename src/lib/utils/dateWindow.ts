export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function startOfUtcDayMs(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType | string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  const raw = String(dayFilter || 'ALL').trim();
  const lower = raw.toLowerCase();
  if (!raw || lower === 'all') return true;

  if (!kickoffIso) return false;
  const kickoffMs = Date.parse(kickoffIso);
  if (!Number.isFinite(kickoffMs)) return false;

  const todayStart = startOfUtcDayMs(new Date(nowMs));
  const tomorrowStart = todayStart + 86_400_000;
  const dayAfterStart = todayStart + 2 * 86_400_000;

  if (lower === 'today') {
    return kickoffMs >= todayStart && kickoffMs < tomorrowStart;
  }

  if (lower === 'tomorrow') {
    return kickoffMs >= tomorrowStart && kickoffMs < dayAfterStart;
  }

  if (lower === 'weekend') {
    const kickoffDate = new Date(kickoffMs);
    const utcDay = kickoffDate.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
    const windowEnd = todayStart + 7 * 86_400_000;
    return (
      kickoffMs >= todayStart &&
      kickoffMs < windowEnd &&
      (utcDay === 5 || utcDay === 6 || utcDay === 0)
    );
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const targetStart = Date.parse(`${raw}T00:00:00.000Z`);
    if (Number.isFinite(targetStart)) {
      return kickoffMs >= targetStart && kickoffMs < targetStart + 86_400_000;
    }
  }

  return true;
}

export function computeRequestDateWindow(
  daysForward: number = 14,
  nowMs: number = Date.now()
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const startMs = startOfUtcDayMs(new Date(nowMs));
  const safeDays = Math.max(0, Math.floor(daysForward));
  const datesList: string[] = [];
  for (let i = 0; i <= safeDays; i++) {
    datesList.push(new Date(startMs + i * 86_400_000).toISOString().slice(0, 10));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

