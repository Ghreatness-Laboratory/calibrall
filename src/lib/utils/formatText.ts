export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let str = String(input);
  if (!str) return '';

  // Normalize underscores and ASCII hyphens in user-facing copy while preserving decimal signs & unicode minus (\u2212)
  str = str
    .replace(/_/g, ' ')
    .replace(/(\d+)\s*-\s*(\d+)/g, '$1 to $2')
    .replace(/\s+-\s+/g, ', ')
    .replace(/([A-Za-z])-(?=[A-Za-z0-9])/g, '$1 ')
    .replace(/([A-Za-z0-9])-(?=[A-Za-z])/g, '$1 ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return str;
}

export function displayName(
  teamOrName:
    | string
    | { shortName?: string | null; name?: string | null; tla?: string | null }
    | null
    | undefined
): string {
  if (!teamOrName) return '';
  if (typeof teamOrName === 'string') {
    return cleanDisplayText(teamOrName);
  }
  const raw = teamOrName.shortName || teamOrName.name || teamOrName.tla || '';
  return cleanDisplayText(raw);
}

export function getTeamAbbreviation(
  teamOrName:
    | string
    | { tla?: string | null; shortName?: string | null; name?: string | null }
    | null
    | undefined
): string {
  if (!teamOrName) return 'TEA';
  if (typeof teamOrName !== 'string') {
    if (teamOrName.tla && teamOrName.tla.trim().length >= 2) {
      return teamOrName.tla.trim().toUpperCase().slice(0, 4);
    }
    const rawName = teamOrName.shortName || teamOrName.name || '';
    return getTeamAbbreviation(rawName);
  }
  const cleaned = cleanDisplayText(teamOrName)
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return 'TEA';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    return (words[0][0] + words[1][0] + words[2][0]).toUpperCase();
  }
  if (words.length === 2) {
    return (words[0].slice(0, 2) + words[1][0]).toUpperCase();
  }
  return words[0].slice(0, 3).toUpperCase();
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

export function formatBinRange(rangeOrLow: string | number, high?: number): string {
  if (typeof rangeOrLow === 'number') {
    const loPct = Math.round(rangeOrLow * 100);
    const hiPct = Math.round((high ?? rangeOrLow + 0.1) * 100);
    return `${loPct}%-${hiPct}%`;
  }
  const clean = cleanDisplayText(rangeOrLow);
  return clean.replace(/\s+-\s+/g, ' to ');
}

export function formatLastCheckedLabel(
  isoOrText: string | null | undefined
): string | null {
  if (!isoOrText) return null;
  const ms = Date.parse(isoOrText);
  if (!Number.isFinite(ms)) {
    return cleanDisplayText(isoOrText);
  }
  const diffMins = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (diffMins < 1) return 'Checked just now';
  if (diffMins < 60) return `Checked ${diffMins}m ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return `Checked ${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  return `Checked ${diffDays}d ago`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore === 'number' && typeof awayScore === 'number') {
    return `Full time ${homeScore} : ${awayScore}`;
  }
  return 'Full time';
}

export function formatSettlementBadgeLabel(
  status: string | null | undefined
): string {
  const upper = String(status || '').toUpperCase();
  switch (upper) {
    case 'WON':
      return 'Won';
    case 'LOST':
      return 'Lost';
    case 'PUSH':
      return 'Push';
    case 'VOID':
      return 'Void';
    case 'AWAITING_GOAL_DATA':
      return 'Awaiting goal data';
    case 'PENDING':
      return 'Pending';
    default:
      return cleanDisplayText(status || 'Pending');
  }
}
