export type DayFilterType =
  | 'ALL'
  | 'today'
  | 'tomorrow'
  | 'weekend'
  | 'upcoming'
  | 'yesterday'
  | string;

function startOfUtcDay(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  nowMs: number = Date.now()
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const span = Math.max(1, Math.floor(daysAhead));
  const todayStart = startOfUtcDay(nowMs);
  const oneDay = 86_400_000;
  const datesList: string[] = [];
  for (let i = 0; i <= span; i++) {
    datesList.push(formatUtcDate(todayStart + i * oneDay));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType,
  nowMs: number = Date.now()
): boolean {
  const norm = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  if (!kickoffIso) return false;

  const kickoffMs = Date.parse(kickoffIso);
  if (!Number.isFinite(kickoffMs)) return false;

  const todayStart = startOfUtcDay(nowMs);
  const oneDay = 86_400_000;
  const tomorrowStart = todayStart + oneDay;
  const dayAfterStart = tomorrowStart + oneDay;
  const yesterdayStart = todayStart - oneDay;

  if (norm === 'today') {
    return kickoffMs >= todayStart && kickoffMs < tomorrowStart;
  }
  if (norm === 'tomorrow') {
    return kickoffMs >= tomorrowStart && kickoffMs < dayAfterStart;
  }
  if (norm === 'yesterday') {
    return kickoffMs >= yesterdayStart && kickoffMs < todayStart;
  }
  if (norm === 'upcoming' || norm === 'next_48h') {
    return kickoffMs >= nowMs - 2 * 3600_000 && kickoffMs <= nowMs + 7 * oneDay;
  }
  if (norm === 'weekend') {
    const d = new Date(nowMs);
    const utcDay = d.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
    const daysUntilFri = utcDay === 0 ? -2 : utcDay <= 5 ? 5 - utcDay : -1;
    const friStart = todayStart + daysUntilFri * oneDay;
    const monStart = friStart + 3 * oneDay;
    return kickoffMs >= friStart && kickoffMs < monStart;
  }

  // Exact YYYY-MM-DD match fallback
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
    return String(kickoffIso).slice(0, 10) === norm;
  }

  return true;
}
