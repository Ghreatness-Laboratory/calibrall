export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/\u00ad/g, '')
    .replace(/[\u2010-\u2015]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(input: unknown): string {
  if (!input) return '';
  if (typeof input === 'string') return cleanDisplayText(input);
  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    return cleanDisplayText(obj.shortName || obj.name || obj.tla || obj.code || '');
  }
  return cleanDisplayText(input);
}

export function getTeamAbbreviation(input: unknown): string {
  if (!input) return 'TBD';
  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    if (typeof obj.tla === 'string' && obj.tla.trim().length >= 2) {
      return obj.tla.trim().toUpperCase().slice(0, 4);
    }
    const name = String(obj.shortName || obj.name || '');
    return getTeamAbbreviation(name);
  }
  const clean = cleanDisplayText(input).replace(/[^A-Za-z0-9\s]/g, '');
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TBD';
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  if (parts.length === 2) return (parts[0].slice(0, 2) + parts[1].slice(0, 1)).toUpperCase();
  return parts.slice(0, 3).map((p) => p[0]).join('').toUpperCase();
}

export function formatMatchTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return 'TBD';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return cleanDisplayText(iso);
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate();
  const timeOpts: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  };
  const dateOpts: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(timeZone ? { timeZone } : {}),
  };
  const timeStr = d.toLocaleTimeString('en-GB', timeOpts);
  if (isToday) return `Today ${timeStr}`;
  const dayStr = d.toLocaleDateString('en-GB', dateOpts);
  return cleanDisplayText(`${dayStr}, ${timeStr}`);
}

export function formatBinRange(low: number, high: number): string {
  const loPct = low <= 1 && high <= 1 ? Math.round(low * 100) : Math.round(low);
  const hiPct = low <= 1 && high <= 1 ? Math.round(high * 100) : Math.round(high);
  return `${loPct}% to ${hiPct}%`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (homeScore === null || homeScore === undefined || awayScore === null || awayScore === undefined) {
    return 'FT';
  }
  return `FT ${homeScore} : ${awayScore}`;
}

export function formatLastCheckedLabel(value: string | null | undefined): string {
  if (!value) return '';
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return cleanDisplayText(value);
  const d = new Date(ts);
  return `Checked ${d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const up = String(status || '').toUpperCase();
  if (up === 'WON' || up === 'WIN') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST' || up === 'LOSS') return 'Lost';
  if (up === 'HALF_LOST') return 'Half lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}
