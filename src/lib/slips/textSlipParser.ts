import { makeFieldConfidence, RawExtractedLeg } from './scannerTypes';

export interface TextSlipParseResult {
  legs: RawExtractedLeg[];
  bookmakerName: string | null;
  totalOddsRead: number | null;
  stake: number | null;
  containsBookingCodeNotice: boolean;
  bookingCodeMessage: string | null;
}

const BOOKING_CODE_LINE_RE =
  /^(?:(?:bet9ja|sportybet|1xbet|betking|msport|betway|paripesa)\s*(?:booking\s*)?code\s*[:#-]?\s*)?[A-Z0-9]{5,12}$/i;

const EXPLICIT_BOOKING_PHRASE_RE =
  /\b(booking\s*code|bet\s*code|share\s*code|coupon\s*code|load\s*code)\b/i;

const PII_LINE_RE =
  /\b(account\s*(?:id|number|no)|user\s*id|balance|wallet|available\s*balance|phone|email|ticket\s*id|bet\s*id)\b/i;

function detectBookmakerFromText(text: string): string | null {
  if (/\bbet9ja\b/i.test(text)) return 'Bet9ja';
  if (/\bsportybet\b/i.test(text)) return 'SportyBet';
  if (/\b1xbet\b/i.test(text)) return '1xBet';
  if (/\bbetking\b/i.test(text)) return 'BetKing';
  if (/\bbetway\b/i.test(text)) return 'Betway';
  if (/\bmsport\b/i.test(text)) return 'MSport';
  return null;
}

function splitMatchPair(rawTeams: string): { homeTeam: string | null; awayTeam: string | null } {
  const cleaned = rawTeams.replace(/^\d+[.)]\s*/, '').trim();
  const vsMatch = cleaned.split(/\s+(?:vs\.?|v\.?|@|-|–|—)\s+/i);
  if (vsMatch.length === 2 && vsMatch[0].trim() && vsMatch[1].trim()) {
    return {
      homeTeam: vsMatch[0].trim(),
      awayTeam: vsMatch[1].trim(),
    };
  }
  return { homeTeam: null, awayTeam: null };
}

function extractOddsToken(str: string): { odds: number | null; remainder: string } {
  // Prefer explicit @1.85 or trailing decimal odds like 1.85 / 2.10
  const atMatch = str.match(/(?:^|\s)@\s*(\d+(?:\.\d{1,3})?)\s*$/);
  if (atMatch) {
    const val = Number(atMatch[1]);
    if (Number.isFinite(val) && val > 1.0 && val <= 1000) {
      return {
        odds: val,
        remainder: str.slice(0, atMatch.index).trim(),
      };
    }
  }
  const trailMatch = str.match(/(?:\||,|\s)+(\d+\.\d{1,3})\s*$/);
  if (trailMatch) {
    const val = Number(trailMatch[1]);
    if (Number.isFinite(val) && val > 1.0 && val <= 1000) {
      return {
        odds: val,
        remainder: str.slice(0, trailMatch.index).trim(),
      };
    }
  }
  return { odds: null, remainder: str };
}

function extractLineFromMarketAndSelection(text: string): number | null {
  const cleaned = text
    .replace(/\bo\s*\/\s*u\b/gi, ' ')
    .replace(/\b(?:it1|it2|t1|t2|w1|w2|p1|p2|1st|2nd|1h|2h)\b/gi, ' ')
    .replace(/\b(?:team|individual\s*total)\s*[12]\b/gi, ' ');
  const m = cleaned.match(
    /\b(?:over|under|ov|un|o|u|ah|handicap|hdp)\s*\(?([+-]?\d+(?:\.\d+)?)\)?(?=\s|$|\)|[a-z])/i
  );
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) return n;
  }
  const paren = cleaned.match(/\(([+-]?\d+(?:\.\d+)?)\)/);
  if (paren) {
    const n = Number(paren[1]);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Deterministic line-by-line parser for "Type or paste the legs" fallback.
 * Never guesses unreadable or incomplete legs; preserves unresolved items transparently.
 */
export function parseTextSlipLegs(rawText: string): TextSlipParseResult {
  const input = String(rawText || '').replace(/\r\n/g, '\n');
  const lines = input
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const bookmakerName = detectBookmakerFromText(input);
  let totalOddsRead: number | null = null;
  let stake: number | null = null;
  let containsBookingCodeNotice = false;
  const legs: RawExtractedLeg[] = [];

  for (const line of lines) {
    // Ignore PII / account / balance lines completely
    if (PII_LINE_RE.test(line)) {
      continue;
    }

    // Slip-level summary lines (Total Odds / Stake)
    const totalOddsMatch = line.match(/^(?:total\s+odds|combined\s+odds|odds)\s*[:=-]?\s*(\d+(?:\.\d+)?)/i);
    if (totalOddsMatch) {
      const val = Number(totalOddsMatch[1]);
      if (Number.isFinite(val) && val >= 1.01) totalOddsRead = val;
      continue;
    }

    const stakeMatch = line.match(/^(?:stake|wager|amount)\s*[:=-]?\s*(?:[₦$€£]|NGN|USD)?\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i);
    if (stakeMatch) {
      const val = Number(stakeMatch[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0) stake = val;
      continue;
    }

    // Booking code detection — never store the code, only flag notice
    if (
      EXPLICIT_BOOKING_PHRASE_RE.test(line) ||
      (BOOKING_CODE_LINE_RE.test(line) && !/\b(vs|v|over|under|gg|ng|1x|x2|12)\b/i.test(line))
    ) {
      containsBookingCodeNotice = true;
      continue;
    }

    // Skip pure header/bookmaker name lines
    if (/^(bet9ja|sportybet|1xbet|betking|msport|betway|paripesa|multiple|accumulator)$/i.test(line)) {
      continue;
    }

    // Parse leg line
    // Formats supported:
    //  1) "Arsenal vs Chelsea | Over 2.5 | 1.85"
    //  2) "Arsenal vs Chelsea - GG @1.72"
    //  3) "Arsenal vs Chelsea, 1X2: Home Win, 1.90 | Premier League | 2026-04-10 15:00"
    let working = line;
    let league: string | null = null;
    let kickoffDateTime: string | null = null;

    const pipeParts = working.split('|').map((p) => p.trim()).filter(Boolean);
    if (pipeParts.length >= 2) {
      const teamsPart = pipeParts[0];
      const { homeTeam, awayTeam } = splitMatchPair(teamsPart);

      // Find odds part
      let odds: number | null = null;
      const nonOddsParts: string[] = [];
      for (let i = 1; i < pipeParts.length; i++) {
        const part = pipeParts[i];
        const pureOdds = part.match(/^@?\s*(\d+(?:\.\d{1,3})?)$/);
        if (pureOdds && odds === null) {
          const v = Number(pureOdds[1]);
          if (Number.isFinite(v) && v > 1.0 && v <= 1000) {
            odds = v;
            continue;
          }
        }
        // Check if ISO date or kickoff string
        if (/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{1,2}:\d{2}\b/.test(part) && !/\b(over|under|1st|2nd|ht|ft|0\.\d|1\.\d|2\.\d)\b/i.test(part)) {
          kickoffDateTime = part;
          continue;
        }
        nonOddsParts.push(part);
      }

      // Extract trailing odds from market part if odds wasn't a standalone column
      let marketRaw = nonOddsParts[0] || '';
      if (odds === null && marketRaw) {
        const ex = extractOddsToken(marketRaw);
        odds = ex.odds;
        marketRaw = ex.remainder;
      }
      if (nonOddsParts.length >= 2) {
        league = nonOddsParts[1];
      }

      // Split "Market: Selection" if colon present
      let rawMarketText: string | null = marketRaw || null;
      let selection: string | null = marketRaw || null;
      const colonIdx = marketRaw.indexOf(':');
      if (colonIdx > 0) {
        rawMarketText = marketRaw.slice(0, colonIdx).trim();
        selection = marketRaw.slice(colonIdx + 1).trim();
      }

      const lineNum = extractLineFromMarketAndSelection(`${rawMarketText || ''} ${selection || ''}`);
      const unreadable = !homeTeam || !awayTeam || !selection;

      legs.push({
        homeTeam,
        awayTeam,
        league,
        kickoffDateTime,
        rawMarketText,
        selection,
        line: lineNum,
        odds,
        unreadableReason: unreadable ? 'Line missing home/away teams or selection' : null,
        confidence: {
          teams: makeFieldConfidence(homeTeam && awayTeam ? 0.95 : 0.25, homeTeam && awayTeam ? undefined : 'Could not split two teams'),
          market: makeFieldConfidence(rawMarketText ? 0.9 : 0.2, rawMarketText ? undefined : 'Missing market text'),
          selection: makeFieldConfidence(selection ? 0.9 : 0.2, selection ? undefined : 'Missing selection'),
          line: makeFieldConfidence(lineNum !== null ? 0.9 : 0.75),
          odds: makeFieldConfidence(odds !== null ? 0.95 : 0.45, odds === null ? 'No odds provided on line' : undefined),
          dateLeague: makeFieldConfidence(league || kickoffDateTime ? 0.85 : 0.6),
        },
      });
      continue;
    }

    // Comma or single-line fallback: "Arsenal vs Chelsea - GG @1.75"
    const { odds, remainder } = extractOddsToken(working);
    const commaParts = remainder.split(',').map((p) => p.trim()).filter(Boolean);
    let teamsSeg = commaParts[0] || remainder;
    let marketSeg = commaParts.slice(1).join(', ').trim();

    if (!marketSeg) {
      // Try splitting after "Team A vs Team B" on dash/colon/tab
      const matchSplit = remainder.match(/^(.+?\s+(?:vs\.?|v\.?)\s+.+?)\s*(?:-|–|—|:|\t|;)\s*(.+)$/i);
      if (matchSplit) {
        teamsSeg = matchSplit[1].trim();
        marketSeg = matchSplit[2].trim();
      } else {
        // Space-separated fallback: e.g. "Bologna v Roma Roma or draw" or "Arsenal vs Chelsea Over 2.5"
        const vsPair = remainder.match(/^(.+?)\s+(vs\.?|v\.?|@)\s+(.+)$/i);
        if (vsPair) {
          const homeRaw = vsPair[1].replace(/^\d+[.)]\s*/, '').trim();
          const sep = vsPair[2];
          const afterVs = vsPair[3].trim();
          const repeatedTeamMatch = afterVs.match(
            /^(.+?)\s+(\1\s+(?:or\s+draw|to\s+win|win|dnb|draw\s+no\s+bet|double\s+chance|goals?|asian\s+handicap|handicap|ah|hdp|[+-]\d+(?:\.\d+)?).*)$/i
          );
          const escapedHome = homeRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const homeNamedMatch =
            !repeatedTeamMatch && homeRaw.length >= 2
              ? afterVs.match(
                  new RegExp(
                    `^(.+?)\\s+(${escapedHome}\\s+(?:or\\s+draw|to\\s+win|win|dnb|draw\\s+no\\s+bet|goals?|[+-]\\d+(?:\\.\\d+)?).*)$`,
                    'i'
                  )
                )
              : null;
          const keywordSplit =
            repeatedTeamMatch ||
            homeNamedMatch ||
            afterVs.match(
              /^(.+?)\s+((?:over|under|ov|un|btts|both\s+teams(?:\s+to\s+score)?|gg\/ng|gg|ng|double\s+chance|1x|x2|12|draw\s+no\s+bet|dnb|asian\s+handicap|handicap|hdp|total\s+corners|corners|total\s+cards|cards|bookings|1st\s+half|ht\/ft|halftime\/fulltime|highest\s+scoring\s+half|multi\s*goals|1x2|match\s+result|draw)\b.*)$/i
            );
          if (keywordSplit && keywordSplit[1].trim() && keywordSplit[2].trim()) {
            teamsSeg = `${homeRaw} ${sep} ${keywordSplit[1].trim()}`;
            marketSeg = keywordSplit[2].trim();
          }
        }
      }
    }

    const { homeTeam, awayTeam } = splitMatchPair(teamsSeg);
    let rawMarketText: string | null = marketSeg || null;
    let selection: string | null = marketSeg || null;
    if (marketSeg.includes(':')) {
      const idx = marketSeg.indexOf(':');
      rawMarketText = marketSeg.slice(0, idx).trim();
      selection = marketSeg.slice(idx + 1).trim();
    }

    const lineNum = extractLineFromMarketAndSelection(`${rawMarketText || ''} ${selection || ''}`);
    const isUnreadable = !homeTeam || !awayTeam || !selection;

    legs.push({
      homeTeam,
      awayTeam,
      league: null,
      kickoffDateTime: null,
      rawMarketText,
      selection,
      line: lineNum,
      odds,
      unreadableReason: isUnreadable ? 'Unreadable leg line; please review teams and market' : null,
      confidence: {
        teams: makeFieldConfidence(homeTeam && awayTeam ? 0.92 : 0.2, homeTeam && awayTeam ? undefined : 'Missing clear Home vs Away pair'),
        market: makeFieldConfidence(rawMarketText ? 0.85 : 0.2, rawMarketText ? undefined : 'Missing market'),
        selection: makeFieldConfidence(selection ? 0.85 : 0.2, selection ? undefined : 'Missing selection'),
        line: makeFieldConfidence(lineNum !== null ? 0.85 : 0.7),
        odds: makeFieldConfidence(odds !== null ? 0.92 : 0.4, odds === null ? 'No odds found on line' : undefined),
        dateLeague: makeFieldConfidence(0.55),
      },
    });
  }

  return {
    legs,
    bookmakerName,
    totalOddsRead,
    stake,
    containsBookingCodeNotice,
    bookingCodeMessage: containsBookingCodeNotice
      ? 'Booking codes cannot be resolved because there is no bookmaker API. Upload a screenshot or paste the match legs instead.'
      : null,
  };
}
