export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let text = String(input);
  if (!text) return '';

  // Repair common UTF-8 mojibake sequences if present
  text = text
    .replace(/â€”/g, '\u2014')
    .replace(/â€“/g, '\u2013')
    .replace(/â€™/g, '\u2019')
    .replace(/â€œ/g, '\u201C')
    .replace(/â€\u009d/g, '\u201D')
    .replace(/Â·/g, '\u00B7')
    .replace(/Ã©/g, 'é')
    .replace(/Ã¨/g, 'è')
    .replace(/Ã¡/g, 'á')
    .replace(/Ã³/g, 'ó')
    .replace(/Ã±/g, 'ñ')
    .replace(/Ã¼/g, 'ü')
    .replace(/Ã¶/g, 'ö')
    .replace(/Ã¤/g, 'ä');

  // Collapse control characters and extra whitespace
  text = text.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return text;
}

export function displayName(
  teamOrName:
    | {
        shortName?: string | null;
        name?: string | null;
        tla?: string | null;
      }
    | string
    | null
    | undefined
): string {
  if (!teamOrName) return '';
  if (typeof teamOrName === 'string') {
    return cleanDisplayText(teamOrName);
  }
  const preferred = teamOrName.shortName || teamOrName.name || teamOrName.tla || '';
  return cleanDisplayText(preferred);
}

export function getTeamAbbreviation(
  teamOrName:
    | {
        tla?: string | null;
        shortName?: string | null;
        name?: string | null;
      }
    | string
    | null
    | undefined
): string {
  if (!teamOrName) return 'TBD';
  if (typeof teamOrName !== 'string') {
    const tla = (teamOrName.tla || '').trim();
    if (tla) return tla.toUpperCase().slice(0, 4);
    const label = teamOrName.shortName || teamOrName.name || '';
    return getTeamAbbreviation(label);
  }
  const clean = cleanDisplayText(teamOrName);
  if (!clean) return 'TBD';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  if (words.length === 2) {
    return `${words[0].slice(0, 2)}${words[1][0]}`.toUpperCase();
  }
  return words[0].replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'TBD';
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

export function formatLastCheckedLabel(isoOrLabel: string | null | undefined): string {
  if (!isoOrLabel) return 'Updated recently';
  const str = String(isoOrLabel).trim();
  if (!str) return 'Updated recently';
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) {
    return cleanDisplayText(str);
  }
  const diffMin = Math.max(0, Math.round((Date.now() - d.getTime()) / 60_000));
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `Checked ${diffHr}h ago`;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `Checked ${d.toISOString().slice(0, 10)} ${hh}:${mm} UTC`;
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
    return `FT ${homeScore} \u2013 ${awayScore}`;
  }
  return 'FT';
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const upper = String(status || '').toUpperCase();
  if (upper === 'WON') return 'Won';
  if (upper === 'LOST') return 'Lost';
  if (upper === 'VOID') return 'Void';
  if (upper === 'PUSH') return 'Push';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% \u2013 ${hiPct}%`;
}
