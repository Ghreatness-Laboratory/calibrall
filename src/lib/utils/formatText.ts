// Display text sanitization & formatting utilities

export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  const str = String(input);
  return str
    .replace(/_/g, ' ')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export type TeamNameLike =
  | string
  | {
      name?: string | null;
      shortName?: string | null;
      displayName?: string | null;
      tla?: string | null;
    }
  | null
  | undefined;

export function displayName(teamOrName: TeamNameLike): string {
  if (!teamOrName) return '';
  if (typeof teamOrName === 'string') {
    return cleanDisplayText(teamOrName);
  }
  const raw =
    teamOrName.shortName ||
    teamOrName.displayName ||
    teamOrName.name ||
    teamOrName.tla ||
    '';
  return cleanDisplayText(raw);
}

export function getTeamAbbreviation(teamOrName: TeamNameLike): string {
  if (!teamOrName) return 'TBD';
  if (typeof teamOrName !== 'string' && teamOrName.tla) {
    const cleanTla = String(teamOrName.tla).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (cleanTla.length >= 2) return cleanTla.slice(0, 4);
  }
  const label = displayName(teamOrName)
    .replace(/\b(FC|CF|AFC|SC|AC|AS|SS|UD|CD|SD|FK|SK|BK|IF|SV|TSV|VfB|VfL|RB)\b/gi, '')
    .trim();
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TBD';
  if (words.length === 1) {
    return words[0].replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'TBD';
  }
  if (words.length === 2) {
    const a = words[0].replace(/[^a-zA-Z0-9]/g, '');
    const b = words[1].replace(/[^a-zA-Z0-9]/g, '');
    return `${a.slice(0, 2)}${b.slice(0, 1)}`.toUpperCase() || 'TBD';
  }
  return words
    .slice(0, 3)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, '')[0] || '')
    .join('')
    .toUpperCase() || 'TBD';
}

export function formatMatchTime(isoString: unknown, timeZone: string = 'UTC'): string {
  if (!isoString) return 'TBD';
  const ts = typeof isoString === 'number' ? isoString : Date.parse(String(isoString));
  if (!Number.isFinite(ts)) return 'TBD';
  const d = new Date(ts);
  try {
    return d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timeZone || 'UTC',
    });
  } catch {
    return d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    });
  }
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (
    typeof homeScore === 'number' &&
    Number.isFinite(homeScore) &&
    typeof awayScore === 'number' &&
    Number.isFinite(awayScore)
  ) {
    return `FT ${homeScore} - ${awayScore}`;
  }
  return 'Full time';
}

export function formatLastCheckedLabel(isoOrAge: unknown): string | null {
  if (!isoOrAge) return null;
  const ts = typeof isoOrAge === 'number' ? isoOrAge : Date.parse(String(isoOrAge));
  if (!Number.isFinite(ts)) return null;
  const diffMins = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMins < 1) return 'Checked just now';
  if (diffMins < 60) return `Checked ${diffMins}m ago`;
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return `Checked ${diffHours}h ago`;
  const d = new Date(ts);
  return `Checked ${d.getUTCDate()} ${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`;
}

export function formatSettlementBadgeLabel(status: unknown): string {
  const s = String(status || '').trim().toUpperCase();
  if (s === 'WON') return 'Won';
  if (s === 'LOST') return 'Lost';
  if (s === 'PUSH') return 'Push';
  if (s === 'VOID') return 'Void';
  if (s === 'PENDING') return 'Pending';
  return cleanDisplayText(status || 'Pending');
}

export function formatBinRange(low: number, high: number): string {
  const lo = Math.round((Number(low) || 0) * 100);
  const hi = Math.round((Number(high) || 0) * 100);
  return `${lo}% to ${hi}%`;
}
