export type DayFilterType = 'today' | 'tomorrow' | 'weekend' | 'next7' | 'yesterday' | 'ALL';

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function matchesDayFilter(
  kickoffIso: string,
  dayFilter: DayFilterType,
  nowMs: number = Date.now()
): boolean {
  if (!dayFilter || dayFilter === 'ALL') return true;
  const kickoffMs = Date.parse(kickoffIso);
  if (!Number.isFinite(kickoffMs)) return false;

  const nowDate = new Date(nowMs);
  const todayStart = startOfUtcDay(nowDate).getTime();
  const dayMs = 86_400_000;

  if (dayFilter === 'today') {
    return kickoffMs >= todayStart && kickoffMs < todayStart + dayMs;
  }

  if (dayFilter === 'yesterday') {
    return kickoffMs >= todayStart - dayMs && kickoffMs < todayStart;
  }

  if (dayFilter === 'tomorrow') {
    const tomorrowStart = todayStart + dayMs;
    return kickoffMs >= tomorrowStart && kickoffMs < tomorrowStart + dayMs;
  }

  if (dayFilter === 'next7') {
    return kickoffMs >= todayStart && kickoffMs < todayStart + 7 * dayMs;
  }

  if (dayFilter === 'weekend') {
    const utcDay = nowDate.getUTCDay(); // 0=Sun .. 6=Sat
    let satOffset: number;
    if (utcDay === 6) satOffset = 0;
    else if (utcDay === 0) satOffset = -1;
    else satOffset = 6 - utcDay;

    const friStart = todayStart + (satOffset - 1) * dayMs;
    const monStart = todayStart + (satOffset + 2) * dayMs;
    return kickoffMs >= friStart && kickoffMs < monStart;
  }

  return true;
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  nowMs: number = Date.now()
): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const totalDays = Math.max(1, Math.floor(daysAhead));
  const start = startOfUtcDay(new Date(nowMs));
  const datesList: string[] = [];
  for (let i = 0; i <= totalDays; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    datesList.push(d.toISOString().slice(0, 10));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}
