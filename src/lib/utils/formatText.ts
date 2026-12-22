export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/\u2014/g, ', ')
    .replace(/\u2013/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(input: unknown, fallback: string = 'Team'): string {
  const cleaned = cleanDisplayText(input);
  return cleaned || fallback;
}

export function getTeamAbbreviation(name: unknown): string {
  const raw = cleanDisplayText(name);
  if (!raw) return 'TBD';
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase();
}

export function formatMatchTime(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatFullTimeScoreLabel(
  homeScore?: number | null,
  awayScore?: number | null
): string {
  if (typeof homeScore !== 'number' || typeof awayScore !== 'number') {
    return 'FT';
  }
  return `FT ${homeScore} - ${awayScore}`;
}

export function formatLastCheckedLabel(input?: string | null): string | null {
  if (!input) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return cleanDisplayText(raw);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatSettlementBadgeLabel(status?: string | null): string {
  const up = String(status || 'PENDING').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'HALF_LOST') return 'Half lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const lo = Math.round(low * 100);
  const hi = Math.round(high * 100);
  return `${lo}% to ${hi}%`;
}
