export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let str = String(input);
  if (!str) return '';

  // Remove soft hyphens, zero-width chars, and normalize dashes/hyphens in prose
  str = str
    .replace(/\u00AD/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return str;
}

export function displayName(
  team:
    | string
    | {
        name?: string | null;
        shortName?: string | null;
        tla?: string | null;
      }
    | null
    | undefined
): string {
  if (!team) return 'Unknown Team';
  if (typeof team === 'string') return cleanDisplayText(team) || 'Unknown Team';
  const raw = team.shortName || team.name || team.tla || 'Unknown Team';
  return cleanDisplayText(raw) || 'Unknown Team';
}

export function getTeamAbbreviation(
  team:
    | string
    | {
        name?: string | null;
        shortName?: string | null;
        tla?: string | null;
        abbreviation?: string | null;
      }
    | null
    | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team !== 'string') {
    const existing = team.tla || team.abbreviation;
    if (existing && String(existing).trim().length >= 2) {
      return String(existing).trim().toUpperCase().slice(0, 4);
    }
    const base = team.shortName || team.name || 'TBD';
    return getTeamAbbreviation(base);
  }

  const cleaned = cleanDisplayText(team)
    .replace(/\b(FC|CF|AC|SC|AF|AFC|F\.C\.|U21|U23)\b/gi, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TBD';
  if (words.length === 1) {
    return words[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 3) || 'TBD';
  }
  if (words.length === 2) {
    return (
      (words[0].slice(0, 2) + words[1].slice(0, 1))
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase() || 'TBD'
    );
  }
  return (
    words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase() || 'TBD'
  );
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'TBD';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'TBD';
  const d = new Date(ts);
  const now = new Date();

  const isSameUtcDay = (a: Date, b: Date) =>
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate();

  const tomorrow = new Date(now.getTime() + 86_400_000);
  const timeStr = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (isSameUtcDay(d, now)) return `Today ${timeStr}`;
  if (isSameUtcDay(d, tomorrow)) return `Tomorrow ${timeStr}`;

  const dateStr = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
  return `${dateStr}, ${timeStr}`;
}

export function formatLastCheckedLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return cleanDisplayText(trimmed);
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `Checked ${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  return `Checked ${diffDays}d ago`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore !== 'number' || typeof awayScore !== 'number') {
    return 'Full time';
  }
  return `FT ${homeScore} – ${awayScore}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const upper = String(status || 'PENDING').toUpperCase();
  switch (upper) {
    case 'WON':
      return 'Won';
    case 'HALF_WON':
      return 'Half won';
    case 'LOST':
      return 'Lost';
    case 'PUSH':
      return 'Push';
    case 'VOID':
      return 'Void';
    case 'AWAITING_GOAL_DATA':
      return 'Awaiting data';
    default:
      return 'Pending';
  }
}

export function formatBinRange(low: number, high: number): string {
  const lowPct = Math.round(low * 100);
  const highPct = Math.round(high * 100);
  return `${lowPct}% to ${highPct}%`;
}
