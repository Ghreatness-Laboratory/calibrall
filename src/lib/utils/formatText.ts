export function cleanDisplayText(input: string | number | null | undefined): string {
  if (input === null || input === undefined || input === '') return '';
  return String(input)
    .replace(/[\u2010-\u2015\u2212]/g, ' ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(
  input:
    | string
    | { shortName?: string | null; name?: string | null }
    | null
    | undefined
): string {
  if (!input) return '';
  if (typeof input === 'object') {
    const raw = input.shortName || input.name || '';
    return String(raw).replace(/\s+/g, ' ').trim();
  }
  return String(input).replace(/\s+/g, ' ').trim();
}

export function getTeamAbbreviation(
  team: { shortName?: string | null; tla?: string | null; name?: string | null } | string | null | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team === 'string') {
    const clean = team.replace(/[^A-Za-z0-9\s]/g, '').trim();
    if (!clean) return 'TBD';
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      return parts.map((p) => p[0]).join('').slice(0, 3).toUpperCase();
    }
    return clean.slice(0, 3).toUpperCase();
  }
  if (team.tla && team.tla.trim().length >= 2) {
    return team.tla.trim().slice(0, 4).toUpperCase();
  }
  if (team.shortName && team.shortName.trim().length >= 2) {
    const s = team.shortName.trim();
    return s.length <= 4 ? s.toUpperCase() : s.slice(0, 3).toUpperCase();
  }
  return getTeamAbbreviation(team.name || '');
}

export function formatMatchTime(
  kickoffIso: string | Date | null | undefined,
  options?: { includeDate?: boolean }
): string {
  if (!kickoffIso) return 'TBD';
  const d = kickoffIso instanceof Date ? kickoffIso : new Date(kickoffIso);
  if (Number.isNaN(d.getTime())) return 'TBD';

  const timeStr = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (options?.includeDate === false) {
    return timeStr;
  }

  const now = new Date();
  const isToday =
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate();
  if (isToday) return `Today ${timeStr}`;

  const tomorrow = new Date(now.getTime() + 86_400_000);
  const isTomorrow =
    d.getUTCFullYear() === tomorrow.getUTCFullYear() &&
    d.getUTCMonth() === tomorrow.getUTCMonth() &&
    d.getUTCDate() === tomorrow.getUTCDate();
  if (isTomorrow) return `Tomorrow ${timeStr}`;

  const dateStr = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `${dateStr}, ${timeStr}`;
}

export function formatLastCheckedLabel(value: string | null | undefined): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return cleanDisplayText(trimmed);
  }
  const diffMin = Math.round((Date.now() - parsed.getTime()) / 60_000);
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `Checked ${diffHr}h ago`;
  return `Checked ${parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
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

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const s = String(status || '').toUpperCase();
  if (s === 'WON' || s === 'HIT' || s === 'CORRECT') return 'Won';
  if (s === 'HALF_WON') return 'Half won';
  if (s === 'HALF_LOST') return 'Half lost';
  if (s === 'LOST' || s === 'MISS' || s === 'INCORRECT') return 'Lost';
  if (s === 'PUSH') return 'Push';
  if (s === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const lo = Math.round(low * 100);
  const hi = Math.round(high * 100);
  return `${lo}% to ${hi}%`;
}
