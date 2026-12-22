import { makeFieldConfidence, type RawExtractedLeg } from './scannerTypes';

export interface ParsedTextSlipResult {
  bookmakerName: string | null;
  totalOddsRead: number | null;
  stake: number | null;
  containsBookingCodeNotice: boolean;
  bookingCodeMessage: string | null;
  legs: RawExtractedLeg[];
}

export function parseTextSlipLegs(rawText: string): ParsedTextSlipResult {
  const text = String(rawText || '').trim();
  if (!text) {
    return {
      bookmakerName: null,
      totalOddsRead: null,
      stake: null,
      containsBookingCodeNotice: false,
      bookingCodeMessage: null,
      legs: [],
    };
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const isBookingCodeOnly =
    lines.length === 1 && /^[A-Za-z0-9-]{4,12}$/.test(lines[0]) && !/\bvs\b| - /i.test(lines[0]);

  if (isBookingCodeOnly) {
    return {
      bookmakerName: null,
      totalOddsRead: null,
      stake: null,
      containsBookingCodeNotice: true,
      bookingCodeMessage: 'Booking codes alone cannot be decoded. Please paste the match selections or upload a screenshot.',
      legs: [],
    };
  }

  const legs: RawExtractedLeg[] = [];
  for (const line of lines) {
    const matchParts = line.split(/\s*(?:\||;|—|–)\s*/).filter(Boolean);
    const teamsChunk = matchParts[0] || line;
    const vsMatch = teamsChunk.match(/^(.+?)\s+(?:vs\.?|v\.?|at|-)\s+(.+?)$/i);
    if (!vsMatch) continue;

    const homeTeam = vsMatch[1].trim();
    const awayTeam = vsMatch[2].trim();
    const marketText = matchParts[1] ? matchParts[1].trim() : null;
    const selectionText = matchParts[2] ? matchParts[2].trim() : matchParts[1] ? matchParts[1].trim() : 'TBD';
    const oddsMatch = line.match(/@?\s*(\d+\.\d{1,3})\b/);
    const odds = oddsMatch ? Number(oddsMatch[1]) : null;

    legs.push({
      rawText: line,
      homeTeam,
      awayTeam,
      marketText,
      selectionText,
      odds: odds && Number.isFinite(odds) && odds > 1 ? odds : null,
      kickoffText: null,
      leagueText: null,
      confidences: {
        homeTeam: makeFieldConfidence(0.85, 'text'),
        awayTeam: makeFieldConfidence(0.85, 'text'),
        marketText: makeFieldConfidence(marketText ? 0.8 : 0.4, 'text'),
        selectionText: makeFieldConfidence(0.8, 'text'),
        odds: makeFieldConfidence(odds ? 0.9 : 0.2, 'text'),
      },
    } as unknown as RawExtractedLeg);
  }

  return {
    bookmakerName: null,
    totalOddsRead: null,
    stake: null,
    containsBookingCodeNotice: false,
    bookingCodeMessage: null,
    legs,
  };
}
