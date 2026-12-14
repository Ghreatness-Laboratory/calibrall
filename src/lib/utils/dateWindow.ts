export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function utcDateIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function matchesDayFilter(
  kickoffIso: string | null | undefined,
  dayFilter: DayFilterType | string,
  nowMs: number = Date.now()
): boolean {
  const norm = String(dayFilter || 'ALL').trim();
  if (!norm || norm.toUpperCase() === 'ALL') return true;
  if (!kickoffIso) return false;
  const ts = Date.parse(kickoffIso);
  if (!Number.isFinite(ts)) return false;

  const kickoffDateObj = new Date(ts);
  const kickoffDate = utcDateIso(kickoffDateObj);
  const today = new Date(nowMs);
  const todayStr = utcDateIso(today);

  const lower = norm.toLowerCase();
  if (lower === 'today') {
    return kickoffDate === todayStr;
  }
  if (lower === 'tomorrow') {
    const tmrw = new Date(nowMs + 86_400_000);
    return kickoffDate === utcDateIso(tmrw);
  }
  if (lower === 'yesterday') {
    const yest = new Date(nowMs - 86_400_000);
    return kickoffDate === utcDateIso(yest);
  }
  if (lower === 'weekend') {
    const dayOfWeek = today.getUTCDay(); // 0 = Sun, 6 = Sat
    let satOffset: number;
    if (dayOfWeek === 6) {
      satOffset = 0;
    } else if (dayOfWeek === 0) {
      satOffset = -1;
    } else {
      satOffset = 6 - dayOfWeek;
    }
    const satStr = utcDateIso(new Date(nowMs + satOffset * 86_400_000));
    const sunStr = utcDateIso(new Date(nowMs + (satOffset + 1) * 86_400_000));
    return kickoffDate === satStr || kickoffDate === sunStr;
  }
  if (lower === 'next3') {
    const end = new Date(nowMs + 3 * 86_400_000);
    return kickoffDate >= todayStr && kickoffDate <= utcDateIso(end);
  }
  if (lower === 'next7') {
    const end = new Date(nowMs + 7 * 86_400_000);
    return kickoffDate >= todayStr && kickoffDate <= utcDateIso(end);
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
  const start = new Date(nowMs - 86_400_000);
  const safeDays = Math.max(1, Math.min(30, Math.round(daysAhead)));
  const datesList: string[] = [];
  for (let i = 0; i <= safeDays; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    datesList.push(utcDateIso(d));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}
