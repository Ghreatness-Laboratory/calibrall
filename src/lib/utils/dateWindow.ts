export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'next_3_days' | 'weekend' | string;

export const DEFAULT_DISPLAY_TIME_ZONE = 'Africa/Lagos';

export interface DateChipOption {
  isoDate: string;
  label: string;
  shortWeekday: string;
  dayNumber: number;
  isToday: boolean;
  isTomorrow: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeTimeZone(tz?: string | null, fallback: string = DEFAULT_DISPLAY_TIME_ZONE): string {
  if (!tz || typeof tz !== 'string') return fallback;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return fallback;
  }
}

export function getClientTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz || typeof tz !== 'string' || tz === 'UTC') {
      return DEFAULT_DISPLAY_TIME_ZONE;
    }
    return sanitizeTimeZone(tz, DEFAULT_DISPLAY_TIME_ZONE);
  } catch {
    return DEFAULT_DISPLAY_TIME_ZONE;
  }
}

export function formatDateInTimeZone(date: Date, timeZone: string = DEFAULT_DISPLAY_TIME_ZONE): string {
  const tz = sanitizeTimeZone(timeZone, 'UTC');
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return date.toISOString().slice(0, 10);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function isValidIsoDate(value?: string | null): value is string {
  if (!value || !ISO_DATE_RE.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getWeekdayForIsoDate(isoDate: string): number {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function expandIsoDateRange(startIso: string, endIso: string, maxSpanDays: number = 62): string[] {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) return [];
  const a = startIso <= endIso ? startIso : endIso;
  const b = startIso <= endIso ? endIso : startIso;
  const dates: string[] = [];
  let curr = a;
  let guard = 0;
  while (curr <= b && guard <= maxSpanDays) {
    dates.push(curr);
    curr = addDaysToIsoDate(curr, 1);
    guard++;
  }
  return dates;
}

/**
 * Returns the upcoming Saturday and Sunday ISO dates [satIso, sunIso] in the given timezone.
 * - On Sunday (0): returns [yesterday Sat, today Sun] so "Weekend" includes today (Sunday).
 * - On Saturday (6): returns [today Sat, tomorrow Sun].
 * - Mon–Fri (1–5): returns upcoming [Sat, Sun].
 */
export function getWeekendDates(
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE
): [string, string] {
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const weekday = getWeekdayForIsoDate(todayIso);
  if (weekday === 0) {
    return [addDaysToIsoDate(todayIso, -1), todayIso];
  }
  if (weekday === 6) {
    return [todayIso, addDaysToIsoDate(todayIso, 1)];
  }
  const daysUntilSat = 6 - weekday;
  const satIso = addDaysToIsoDate(todayIso, daysUntilSat);
  return [satIso, addDaysToIsoDate(satIso, 1)];
}

/**
 * Parses a URL/filter date value into a sorted, deduplicated list of ISO dates (`YYYY-MM-DD`).
 * Empty array means "ALL" (no date restriction).
 * Supports:
 * - 'ALL' / empty -> []
 * - 'today' -> [today]
 * - 'tomorrow' -> [tomorrow]
 * - 'yesterday' -> [yesterday]
 * - 'next_3_days' / '3d' -> [today, +1, +2]
 * - 'weekend' -> [satIso, sunIso]
 * - '2026-12-27' -> ['2026-12-27']
 * - '2026-12-27,2026-12-28' -> ['2026-12-27', '2026-12-28']
 * - '2026-12-27..2026-12-29' -> ['2026-12-27', '2026-12-28', '2026-12-29']
 */
export function parseSelectedDatesParam(
  raw?: string | null,
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE,
  now: Date = new Date()
): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') return [];

  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const lower = trimmed.toLowerCase();

  if (lower === 'today') return [todayIso];
  if (lower === 'tomorrow') return [addDaysToIsoDate(todayIso, 1)];
  if (lower === 'yesterday') return [addDaysToIsoDate(todayIso, -1)];
  if (lower === 'next_3_days' || lower === '3d') {
    return [todayIso, addDaysToIsoDate(todayIso, 1), addDaysToIsoDate(todayIso, 2)];
  }
  if (lower === 'next7' || lower === 'next_7_days' || lower === '7d') {
    return expandIsoDateRange(todayIso, addDaysToIsoDate(todayIso, 6));
  }
  if (lower === 'weekend') {
    return getWeekendDates(now, tz);
  }

  const out = new Set<string>();
  const segments = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    if (seg.includes('..')) {
      const [start, end] = seg.split('..').map((s) => s.trim());
      for (const iso of expandIsoDateRange(start, end)) {
        out.add(iso);
      }
      continue;
    }
    const segLower = seg.toLowerCase();
    if (segLower === 'today') {
      out.add(todayIso);
    } else if (segLower === 'tomorrow') {
      out.add(addDaysToIsoDate(todayIso, 1));
    } else if (segLower === 'weekend') {
      const [sat, sun] = getWeekendDates(now, tz);
      out.add(sat);
      out.add(sun);
    } else if (isValidIsoDate(seg)) {
      out.add(seg);
    }
  }
  return Array.from(out).sort();
}

/**
 * Formats a selected ISO date array into a compact URL parameter string.
 * - [] -> ''
 * - ['2026-12-27'] -> '2026-12-27'
 * - 3+ consecutive days -> '2026-12-27..2026-12-29'
 * - otherwise -> '2026-12-27,2026-12-28'
 */
export function formatDateSelectionParam(dates: string[]): string {
  const unique = Array.from(new Set(dates.filter(isValidIsoDate))).sort();
  if (unique.length === 0) return '';
  if (unique.length === 1) return unique[0];
  if (unique.length >= 3) {
    let consecutive = true;
    for (let i = 1; i < unique.length; i++) {
      if (addDaysToIsoDate(unique[i - 1], 1) !== unique[i]) {
        consecutive = false;
        break;
      }
    }
    if (consecutive) {
      return `${unique[0]}..${unique[unique.length - 1]}`;
    }
  }
  return unique.join(',');
}

export function isSameDateSet(a: string[], b: string[]): boolean {
  const sa = Array.from(new Set(a)).sort();
  const sb = Array.from(new Set(b)).sort();
  if (sa.length !== sb.length) return false;
  return sa.every((v, i) => v === sb[i]);
}

export function isPastIsoDate(
  isoDate: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE
): boolean {
  if (!isValidIsoDate(isoDate)) return false;
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  return isoDate < todayIso;
}

/**
 * Returns the date chips starting at Today, Tomorrow, then the next 7 days (total 9 chips).
 * Individual chips beyond Tomorrow are labelled e.g. "Sat 27", "Sun 28".
 */
export function getDateChipOptions(
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE,
  extraDaysAfterTomorrow: number = 7
): DateChipOption[] {
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const total = 2 + Math.max(0, extraDaysAfterTomorrow);
  const options: DateChipOption[] = [];

  for (let i = 0; i < total; i++) {
    const isoDate = addDaysToIsoDate(todayIso, i);
    const [y, m, d] = isoDate.split('-').map(Number);
    const mid = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const shortWeekday = mid.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${shortWeekday} ${d}`;
    options.push({
      isoDate,
      label,
      shortWeekday,
      dayNumber: d,
      isToday: i === 0,
      isTomorrow: i === 1,
    });
  }
  return options;
}

/**
 * Formats an ISO kickoff timestamp as "Sat 27 Dec · 13:30" in the user's local timezone
 * (defaults to Africa/Lagos when timezone is unavailable).
 */
export function formatMatchDateTime(
  iso?: string | null,
  timeZone?: string
): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const tz = sanitizeTimeZone(timeZone || getClientTimeZone(), DEFAULT_DISPLAY_TIME_ZONE);
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
    const day = parts.find((p) => p.type === 'day')?.value || '';
    const month = parts.find((p) => p.type === 'month')?.value || '';
    const hourRaw = parts.find((p) => p.type === 'hour')?.value || '00';
    const hour = hourRaw === '24' ? '00' : hourRaw;
    const minute = parts.find((p) => p.type === 'minute')?.value || '00';
    if (weekday && day && month) {
      return `${weekday} ${day} ${month} · ${hour}:${minute}`;
    }
  } catch {
    // fallback below
  }
  return d.toISOString().slice(0, 16).replace('T', ' · ');
}

export function formatShortIsoDateLabel(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function formatStickyDateHeader(
  isoDate: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE
): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const full = formatShortIsoDateLabel(isoDate);
  if (isoDate === todayIso) return `Today · ${full}`;
  if (isoDate === tomorrowIso) return `Tomorrow · ${full}`;
  return full;
}

export function formatSelectedDatesSummary(
  selectedDates: string[],
  now: Date = new Date(),
  timeZone: string = DEFAULT_DISPLAY_TIME_ZONE
): string {
  const unique = Array.from(new Set(selectedDates.filter(isValidIsoDate))).sort();
  if (unique.length === 0) return 'All days';
  const tz = sanitizeTimeZone(timeZone, DEFAULT_DISPLAY_TIME_ZONE);
  const todayIso = formatDateInTimeZone(now, tz);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const weekend = getWeekendDates(now, tz);

  if (unique.length === 1) {
    if (unique[0] === todayIso) return 'Today';
    if (unique[0] === tomorrowIso) return 'Tomorrow';
    return formatShortIsoDateLabel(unique[0]);
  }
  if (isSameDateSet(unique, weekend)) {
    return 'Weekend';
  }
  if (unique.length === 2) {
    return `${formatShortIsoDateLabel(unique[0])} & ${formatShortIsoDateLabel(unique[1])}`;
  }
  let consecutive = true;
  for (let i = 1; i < unique.length; i++) {
    if (addDaysToIsoDate(unique[i - 1], 1) !== unique[i]) {
      consecutive = false;
      break;
    }
  }
  if (consecutive) {
    return `${formatShortIsoDateLabel(unique[0])} – ${formatShortIsoDateLabel(unique[unique.length - 1])}`;
  }
  return `${unique.length} days selected`;
}

export function matchesAnyDate(
  kickoffIso?: string | null,
  selectedDates: string[] = [],
  timeZone?: string
): boolean {
  if (!selectedDates || selectedDates.length === 0) return true;
  if (!kickoffIso) return false;
  const d = new Date(kickoffIso);
  if (Number.isNaN(d.getTime())) return false;
  const tz = sanitizeTimeZone(timeZone || getClientTimeZone(), DEFAULT_DISPLAY_TIME_ZONE);
  const fixtureDate = formatDateInTimeZone(d, tz);
  return selectedDates.includes(fixtureDate);
}

/**
 * Returns generous UTC start/end bounds covering the selected dates in the given timezone
 * (padded ±1 day so timezone offsets never drop boundary matches prior to exact filtering).
 */
export function getPaddedUtcBoundsForDayFilter(
  day?: string | null,
  timeZone: string = 'UTC',
  now: Date = new Date()
): { startIso: string; endIso: string } | null {
  const dates = parseSelectedDatesParam(day, timeZone, now);
  if (dates.length === 0) return null;
  const minIso = addDaysToIsoDate(dates[0], -1);
  const maxIso = addDaysToIsoDate(dates[dates.length - 1], 2);
  const startMs = Date.parse(`${minIso}T00:00:00.000Z`);
  const endMs = Date.parse(`${maxIso}T00:00:00.000Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  timeZone: string = 'UTC'
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const tz = sanitizeTimeZone(timeZone, 'UTC');
  const dateFrom = formatDateInTimeZone(new Date(), tz);
  const dateTo = addDaysToIsoDate(dateFrom, Math.max(0, daysAhead));
  const datesList: string[] = [];
  for (let i = 0; i <= Math.max(0, daysAhead); i++) {
    datesList.push(addDaysToIsoDate(dateFrom, i));
  }
  return { dateFrom, dateTo, datesList };
}

export function matchesDayFilter(
  kickoffIso?: string | null,
  dayFilter: DayFilterType = 'ALL',
  nowOrTimeZone?: Date | string,
  explicitTimeZone?: string
): boolean {
  const rawFilter = String(dayFilter || 'ALL').trim();
  const filter = rawFilter.toLowerCase();
  if (!filter || filter === 'all') return true;
  if (!kickoffIso) return false;
  const d = new Date(kickoffIso);
  if (Number.isNaN(d.getTime())) return false;

  const now = nowOrTimeZone instanceof Date ? nowOrTimeZone : new Date();
  const tzArg = typeof nowOrTimeZone === 'string' ? nowOrTimeZone : explicitTimeZone;
  const tz = sanitizeTimeZone(tzArg || getClientTimeZone(), DEFAULT_DISPLAY_TIME_ZONE);
  const fixtureDate = formatDateInTimeZone(d, tz);

  const parsedDates = parseSelectedDatesParam(rawFilter, tz, now);
  if (parsedDates.length > 0) {
    return parsedDates.includes(fixtureDate);
  }
  return true;
}

