export function parseTextSlipLegs(rawText: string): Array<{
  rawLine: string;
  homeTeam?: string;
  awayTeam?: string;
  matchLabel: string;
  selection: string;
  odds: number | null;
}> {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const out: Array<{
    rawLine: string;
    homeTeam?: string;
    awayTeam?: string;
    matchLabel: string;
    selection: string;
    odds: number | null;
  }> = [];

  for (const line of lines) {
    const oddsMatch = line.match(/@\s*(\d+(?:\.\d{1,3})?)\b/);
    const odds = oddsMatch ? Number(oddsMatch[1]) : null;
    const withoutOdds = line.replace(/@\s*\d+(?:\.\d{1,3})?\b/, '').trim();
    const parts = withoutOdds.split(/\s*[|–—-]\s*/).map((p) => p.trim()).filter(Boolean);
    const matchLabel = parts[0] || withoutOdds;
    const selection = parts.slice(1).join(' - ') || 'Unknown selection';
    const vsParts = matchLabel.split(/\s+(?:vs\.?|v\.?)\s+/i).map((s) => s.trim());
    out.push({
      rawLine: line,
      homeTeam: vsParts.length === 2 ? vsParts[0] : undefined,
      awayTeam: vsParts.length === 2 ? vsParts[1] : undefined,
      matchLabel,
      selection,
      odds: Number.isFinite(odds as number) ? odds : null,
    });
  }
  return out;
}
