export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/\u2014/g, ' - ')
    .replace(/\u2013/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(
  team: { name?: string | null; shortName?: string | null } | string | null | undefined,
  preferShort: boolean = false
): string {
  if (!team) return 'Unknown Team';
  if (typeof team === 'string') return cleanDisplayText(team) || 'Unknown Team';
  const raw = preferShort ? team.shortName || team.name : team.name || team.shortName;
  return cleanDisplayText(raw) || 'Unknown Team';
}

export function getTeamAbbreviation(
  team: { shortName?: string | null; name?: string | null; tla?: string | null } | string | null | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team === 'string') {
    const cleaned = cleanDisplayText(team);
    return cleaned.slice(0, 3).toUpperCase() || 'TBD';
  }
  const tla = cleanDisplayText(team.tla);
  if (tla && tla.length <= 4) return tla.toUpperCase();
  const short = cleanDisplayText(team.shortName || team.name);
  if (!short) return 'TBD';
  const words = short.split(' ').filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  return short.slice(0, 3).toUpperCase();
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'TBD';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'TBD';
  const d = new Date(ms);
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% to ${hiPct}%`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore === 'number' && typeof awayScore === 'number') {
    return `FT ${homeScore} - ${awayScore}`;
  }
  return 'Full time';
}

export function formatLastCheckedLabel(isoOrLabel: string | null | undefined): string {
  if (!isoOrLabel) return '';
  const raw = String(isoOrLabel).trim();
  if (!raw) return '';
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return cleanDisplayText(raw);
  const d = new Date(ms);
  const timeStr = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `Checked ${timeStr}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const up = String(status || 'PENDING').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'HALF_LOST') return 'Half lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}
