export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let text = String(input);
  // Replace underscores with spaces
  text = text.replace(/_/g, ' ');
  // Normalize hyphenated words/ranges where safe while preserving negative numbers and minus signs
  text = text.replace(/(\d+)\s*-\s*(\d+)/g, '$1 to $2');
  text = text.replace(/([A-Za-z])-(?=[A-Za-z])/g, '$1 ');
  text = text.replace(/\s{2,}/g, ' ').trim();
  return text;
}

export function displayName(
  teamOrName:
    | { name?: string | null; shortName?: string | null; tla?: string | null }
    | string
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
    | { tla?: string | null; shortName?: string | null; name?: string | null }
    | string
    | null
    | undefined
): string {
  if (!teamOrName) return 'TBD';
  if (typeof teamOrName !== 'string') {
    if (teamOrName.tla && teamOrName.tla.trim()) {
      return teamOrName.tla.trim().toUpperCase().slice(0, 4);
    }
    const base = teamOrName.shortName || teamOrName.name || '';
    return getTeamAbbreviation(base);
  }
  const cleaned = cleanDisplayText(teamOrName).replace(/[^A-Za-z0-9\s]/g, '').trim();
  if (!cleaned) return 'TBD';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  }
  if (words.length === 2) {
    return (words[0].slice(0, 2) + words[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 3).toUpperCase();
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'Scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled';

  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const time = d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (isToday) return `Today ${time}`;
  if (isTomorrow) return `Tomorrow ${time}`;
  const dayStr = d.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return cleanDisplayText(`${dayStr}, ${time}`);
}

export function formatLastCheckedLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `Checked ${hh}:${mm} UTC`;
}

export function formatFullTimeScoreLabel(
  homeScore?: number | null,
  awayScore?: number | null
): string {
  if (typeof homeScore !== 'number' || typeof awayScore !== 'number') {
    return '';
  }
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) {
    return '';
  }
  return `${Math.round(homeScore)} \u2013 ${Math.round(awayScore)}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const s = String(status || '').toUpperCase();
  if (s === 'WON') return 'Won';
  if (s === 'HALF_WON') return 'Half won';
  if (s === 'LOST') return 'Lost';
  if (s === 'PUSH') return 'Push';
  if (s === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const l = Math.round(low * 100);
  const h = Math.round(high * 100);
  return `${l}% to ${h}%`;
}
