export function cleanDisplayText(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/_/g, ' ')
    .replace(/[\u2013\u2014]/g, ' to ')
    .replace(/(\d+)\s*-\s*(\d+)/g, '$1 to $2')
    .replace(/\s+-\s+/g, ' ')
    .replace(/([A-Za-z])-([A-Za-z])/g, '$1 $2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function displayName(
  raw: { shortName?: string | null; name?: string | null } | string | null | undefined
): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return cleanDisplayText(raw);
  return cleanDisplayText(raw.shortName || raw.name || '');
}

export function getTeamAbbreviation(
  team: { tla?: string | null; shortName?: string | null; name?: string | null } | string | null | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team === 'string') {
    const clean = cleanDisplayText(team).replace(/[^A-Za-z0-9 ]/g, '').trim();
    if (!clean) return 'TBD';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 3) {
      return (parts[0][0] + parts[1][0] + parts[2][0]).toUpperCase();
    }
    if (parts.length === 2) {
      return (parts[0].slice(0, 2) + parts[1][0]).toUpperCase();
    }
    return clean.slice(0, 3).toUpperCase();
  }
  if (team.tla && team.tla.trim().length >= 2) {
    return team.tla.trim().toUpperCase().slice(0, 4);
  }
  return getTeamAbbreviation(team.shortName || team.name || '');
}

export function formatMatchTime(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return 'TBD';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore === 'number' && typeof awayScore === 'number') {
    return `Full time ${homeScore} to ${awayScore}`;
  }
  return 'Full time';
}

export function formatLastCheckedLabel(raw: string | null | undefined): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (Number.isFinite(ts)) {
    const d = new Date(ts);
    return `Checked ${d.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })}`;
  }
  return cleanDisplayText(raw);
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const up = String(status || '').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% to ${hiPct}%`;
}
