import { MappedMarketResult } from './scannerTypes';

export interface MarketMapInput {
  rawMarketText?: string | null;
  selection?: string | null;
  line?: number | null;
  homeTeam?: string | null;
  awayTeam?: string | null;
  league?: string | null;
}

interface UnsupportedCheckResult {
  unsupported: boolean;
  reason?: string;
}

const OTHER_SPORT_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\b(basketball|nba|wnba|euroleague|ncaab|ncaa\s+basketball)\b/i, label: 'Basketball' },
  { re: /\b(point\s+spread|moneyline|total\s+points|rebounds|three\s+pointers|3pt)\b/i, label: 'Basketball / US sport' },
  { re: /\b(tennis|atp|wta|itf|grand\s+slam|sets\s+handicap|total\s+games|aces)\b/i, label: 'Tennis' },
  { re: /\b(cricket|ipl|t20|odi|test\s+match|runs|wickets)\b/i, label: 'Cricket' },
  { re: /\b(nfl|american\s+football|touchdown|passing\s+yards|rushing\s+yards)\b/i, label: 'American football' },
  { re: /\b(nhl|ice\s+hockey|puck\s+line)\b/i, label: 'Ice hockey' },
  { re: /\b(mlb|baseball|innings|strikeouts)\b/i, label: 'Baseball' },
  { re: /\b(ufc|mma|boxing|round\s+betting|method\s+of\s+victory)\b/i, label: 'Combat sports' },
  { re: /\b(volleyball|handball|rugby|table\s+tennis|badminton|snooker|darts)\b/i, label: 'Other sport' },
  { re: /\b(esports|league\s+of\s+legends|lol|cs2|cs:go|dota\s*2|valorant|map\s+winner)\b/i, label: 'Esports' },
];

const VIRTUAL_PATTERNS: RegExp[] = [
  /\b(virtual|virtuals|vfl|vbl|v\-?league|zoom\s+soccer|instant\s+football|instant\s+virtuals)\b/i,
  /\b(simulated\s+reality|srl|e[\s-]?soccer|e[\s-]?football|fifa\s*\d*|volta)\b/i,
  /\b(bet9ja\s+league|sporty\s+hero|simulated\s+match|cyber\s+football)\b/i,
];

const PLAYER_PROP_PATTERNS: RegExp[] = [
  /\b(anytime\s+goal\s*scorer|first\s+goal\s*scorer|last\s+goal\s*scorer|goal\s*scorer|to\s+score\s+anytime|to\s+score\s+first|2\+\s+goals\s+player|hat[\s-]?trick)\b/i,
  /\b(player\s+shots?|shots?\s+on\s+target\s+by|player\s+to\s+be\s+booked|player\s+card|player\s+yellow|player\s+assists?|to\s+assist|player\s+tackles?|player\s+passes?)\b/i,
  /\b(score\s+or\s+assist|1\+\s+shots?\s+on\s+target|2\+\s+shots?\s+on\s+target|to\s+have\s+\d+\+?\s+shots?)\b/i,
];

function normalizeSpaces(s: string): string {
  return s
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectUnsupportedSlipItem(input: MarketMapInput): UnsupportedCheckResult {
  const combined = normalizeSpaces(
    [input.rawMarketText, input.selection, input.league, input.homeTeam, input.awayTeam]
      .filter(Boolean)
      .join(' | ')
  );
  if (!combined) return { unsupported: false };

  for (const re of VIRTUAL_PATTERNS) {
    if (re.test(combined)) {
      return {
        unsupported: true,
        reason: 'Virtual or simulated league selection',
      };
    }
  }

  for (const re of PLAYER_PROP_PATTERNS) {
    if (re.test(combined)) {
      return {
        unsupported: true,
        reason: 'Player prop market not supported',
      };
    }
  }

  for (const { re, label } of OTHER_SPORT_PATTERNS) {
    if (re.test(combined)) {
      return {
        unsupported: true,
        reason: `${label} is outside football slip analysis`,
      };
    }
  }

  return { unsupported: false };
}

function extractNumericLine(text: string, explicitLine?: number | null): number | null {
  if (typeof explicitLine === 'number' && Number.isFinite(explicitLine)) {
    return explicitLine;
  }
  const cleaned = text
    .replace(/\b(?:it1|it2|t1|t2|w1|w2|p1|p2|1st|2nd|1h|2h)\b/gi, ' ')
    .replace(/\b(?:team|individual\s*total)\s*[12]\b/gi, ' ');
  const dirAdjacent = cleaned.match(/\b(?:over|under|ov|un|o|u)\s*\(?([+-]?\d+(?:\.\d+)?)\)?/i);
  if (dirAdjacent) {
    const parsed = Number(dirAdjacent[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  const decimalMatch = cleaned.match(/([+-]?\d+\.\d+)/);
  if (decimalMatch) {
    const parsed = Number(decimalMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  const m = cleaned.match(/([+-]?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const parsed = Number(m[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function lineCodeSuffix(line: number): string {
  return String(line).replace('.', '').replace('-', '');
}

function formatAhCode(side: 'HOME' | 'AWAY', line: number): string {
  const absStr = String(Math.abs(line)).replace('.', '_');
  const sign = line < 0 ? 'M' : 'P';
  return `AH_${side}_${sign}${absStr}`;
}

function detectTeamSideFromText(
  rawMarketText: string,
  selection: string,
  homeTeam?: string | null,
  awayTeam?: string | null
): 'HOME' | 'AWAY' | null {
  const combined = `${rawMarketText} ${selection}`.toLowerCase();
  const home = String(homeTeam || '').trim().toLowerCase();
  const away = String(awayTeam || '').trim().toLowerCase();

  if (home && home.length >= 3) {
    const homeTokens = home.split(/\s+/).filter((t) => t.length >= 3 && t !== 'fc' && t !== 'afc');
    if (combined.includes(home) || homeTokens.some((tok) => new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(combined))) {
      // Avoid collision when both team names appear in combined title ("Arsenal vs Chelsea")
      const appearsInMarketOnly =
        rawMarketText.toLowerCase().includes(home) && !rawMarketText.toLowerCase().includes(away || '__none__');
      const appearsInSelection =
        selection.toLowerCase().includes(home) && !selection.toLowerCase().includes(away || '__none__');
      if (appearsInMarketOnly || appearsInSelection) return 'HOME';
    }
  }

  if (away && away.length >= 3) {
    const awayTokens = away.split(/\s+/).filter((t) => t.length >= 3 && t !== 'fc' && t !== 'afc');
    if (combined.includes(away) || awayTokens.some((tok) => new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(combined))) {
      const appearsInMarketOnly =
        rawMarketText.toLowerCase().includes(away) && !rawMarketText.toLowerCase().includes(home || '__none__');
      const appearsInSelection =
        selection.toLowerCase().includes(away) && !selection.toLowerCase().includes(home || '__none__');
      if (appearsInMarketOnly || appearsInSelection) return 'AWAY';
    }
  }

  if (
    /\b(home|team\s*1|t1|it1|w1|p1|host)\b/i.test(combined) ||
    /\b1\s+(?:over|under|to|multi|cards?|corners?|goals?|[-+])/i.test(combined)
  ) {
    return 'HOME';
  }
  if (
    /\b(away|team\s*2|t2|it2|w2|p2|visitor|guest)\b/i.test(combined) ||
    /\b2\s+(?:over|under|to|multi|cards?|corners?|goals?|[-+])/i.test(combined)
  ) {
    return 'AWAY';
  }
  return null;
}

function parseDirection(text: string): 'OVER' | 'UNDER' | null {
  if (/\b(over|ov|o)\b/i.test(text) || /(?:^|\s)o\s*\d+(?:\.\d+)?/i.test(text)) {
    return 'OVER';
  }
  if (/\b(under|un|u)\b/i.test(text) || /(?:^|\s)u\s*\d+(?:\.\d+)?/i.test(text)) {
    return 'UNDER';
  }
  return null;
}

function normalizeHtFtToken(tok: string, homeTeam?: string | null, awayTeam?: string | null): '1' | 'X' | '2' | null {
  const t = tok.trim().toLowerCase();
  if (t === '1' || t === 'home' || t === 'w1' || t === 'p1' || t === 'h') return '1';
  if (t === 'x' || t === 'draw' || t === 'd') return 'X';
  if (t === '2' || t === 'away' || t === 'w2' || t === 'p2' || t === 'a') return '2';
  const h = (homeTeam || '').trim().toLowerCase();
  const a = (awayTeam || '').trim().toLowerCase();
  if (h && t.includes(h)) return '1';
  if (a && t.includes(a)) return '2';
  return null;
}

/**
 * Maps raw bookmaker market & selection wording (including Bet9ja, SportyBet, 1xBet, BetKing)
 * onto Calibrall canonical market IDs.
 */
export function mapBookmakerMarketToCanonical(input: MarketMapInput): MappedMarketResult {
  const rawMarket = normalizeSpaces(input.rawMarketText || '');
  const rawSel = normalizeSpaces(input.selection || '');
  const combined = normalizeSpaces(`${rawMarket} ${rawSel}`);
  const selLower = rawSel.toLowerCase();
  const marketLower = rawMarket.toLowerCase();

  // 0. Unsupported check ("can't analyse")
  const unsupportedCheck = detectUnsupportedSlipItem(input);
  if (unsupportedCheck.unsupported) {
    return {
      status: 'unsupported',
      marketCode: null,
      marketFamily: 'unsupported',
      canonicalLabel: "Can't analyse",
      normalizedSelection: rawSel || rawMarket || 'Unsupported item',
      line: null,
      unsupportedFlag: "can't analyse",
      unsupportedReason: unsupportedCheck.reason || 'Unsupported market or sport',
    };
  }

  if (!combined) {
    return {
      status: 'unmapped',
      marketCode: null,
      marketFamily: 'unknown',
      canonicalLabel: 'Unresolved market',
      normalizedSelection: '',
      line: typeof input.line === 'number' ? input.line : null,
    };
  }

  const isFirstHalf =
    /\b(1st\s*half|first\s*half|1h|half\s*time(?!\s*\/\s*full\s*time)|ht(?!\s*\/\s*ft|-ft))\b/i.test(
      combined
    );
  const isSecondHalf = /\b(2nd\s*half|second\s*half|2h)\b/i.test(combined);

  // 1. HT / FT (Halftime / Fulltime)
  const isHtFtMarket =
    /\b(ht\s*\/\s*ft|ht[\s-]*ft|half\s*time\s*\/\s*full\s*time|halftime\s*\/\s*fulltime|ht\/ft)\b/i.test(
      combined
    );
  if (isHtFtMarket) {
    const slashMatch = combined.match(
      /\b([12x]|home|away|draw|w1|w2|p1|p2)\s*(?:\/|-|,|\band\b)\s*([12x]|home|away|draw|w1|w2|p1|p2)\b/i
    );
    const compact1xBet = combined.match(/\b([12x]|w1|w2)([12x]|w1|w2)\b/i);
    let hTok: '1' | 'X' | '2' | null = null;
    let fTok: '1' | 'X' | '2' | null = null;
    if (slashMatch) {
      hTok = normalizeHtFtToken(slashMatch[1], input.homeTeam, input.awayTeam);
      fTok = normalizeHtFtToken(slashMatch[2], input.homeTeam, input.awayTeam);
    } else if (compact1xBet && compact1xBet[0].toLowerCase() !== 'ht') {
      hTok = normalizeHtFtToken(compact1xBet[1], input.homeTeam, input.awayTeam);
      fTok = normalizeHtFtToken(compact1xBet[2], input.homeTeam, input.awayTeam);
    }
    if (hTok && fTok) {
      const labelToken = (t: '1' | 'X' | '2') => (t === '1' ? 'Home' : t === '2' ? 'Away' : 'Draw');
      return {
        status: 'mapped',
        marketCode: `HTFT_${hTok}_${fTok}`,
        marketFamily: 'ht_ft',
        canonicalLabel: 'Halftime / Fulltime',
        normalizedSelection: `HT/FT: ${labelToken(hTok)} / ${labelToken(fTok)}`,
        line: null,
      };
    }
  }

  // 2. Highest Scoring Half
  if (
    /\b(highest\s+scoring\s+half|half\s+with\s+most\s+goals|most\s+goals\s+half|hsh)\b/i.test(
      combined
    )
  ) {
    if (/\b(2nd|second|2h)\b/i.test(combined)) {
      return {
        status: 'mapped',
        marketCode: 'HSH_2ND',
        marketFamily: 'highest_scoring_half',
        canonicalLabel: 'Highest scoring half',
        normalizedSelection: 'Highest scoring half: 2nd half',
        line: null,
      };
    }
    if (/\b(1st|first|1h)\b/i.test(combined)) {
      return {
        status: 'mapped',
        marketCode: 'HSH_1ST',
        marketFamily: 'highest_scoring_half',
        canonicalLabel: 'Highest scoring half',
        normalizedSelection: 'Highest scoring half: 1st half',
        line: null,
      };
    }
    if (/\b(equal|draw|tie|same)\b/i.test(combined)) {
      return {
        status: 'mapped',
        marketCode: 'HSH_EQUAL',
        marketFamily: 'highest_scoring_half',
        canonicalLabel: 'Highest scoring half',
        normalizedSelection: 'Highest scoring half: Equal',
        line: null,
      };
    }
  }

  // 3. Multi Goals (Full match, Team, 1st Half)
  if (
    /\b(multi[\s-]?goals?|goal\s*range|mg)\b/i.test(combined) ||
    /\b\d+\s*(?:-|to)\s*\d+\s+goals\b/i.test(combined)
  ) {
    const bandMatch = combined.match(/\b(\d)\s*(?:-|to)\s*(\d)\b/i);
    if (bandMatch) {
      const minG = Number(bandMatch[1]);
      const maxG = Number(bandMatch[2]);
      if (Number.isFinite(minG) && Number.isFinite(maxG) && minG <= maxG) {
        if (isFirstHalf) {
          return {
            status: 'mapped',
            marketCode: `FH_MULTI_GOALS_${minG}_${maxG}`,
            marketFamily: 'multi_goals',
            canonicalLabel: '1st half multi goals',
            normalizedSelection: `1st half multi goals ${minG} to ${maxG}`,
            line: null,
          };
        }
        const side = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
        if (side === 'HOME' || side === 'AWAY') {
          return {
            status: 'mapped',
            marketCode: `TEAM_MULTI_GOALS_${side}_${minG}_${maxG}`,
            marketFamily: 'multi_goals',
            canonicalLabel: side === 'HOME' ? 'Home team multi goals' : 'Away team multi goals',
            normalizedSelection: `${side === 'HOME' ? 'Home' : 'Away'} multi goals ${minG} to ${maxG}`,
            line: null,
          };
        }
        return {
          status: 'mapped',
          marketCode: `MULTI_GOALS_${minG}_${maxG}`,
          marketFamily: 'multi_goals',
          canonicalLabel: 'Multi goals',
          normalizedSelection: `Multi goals ${minG} to ${maxG}`,
          line: null,
        };
      }
    }
  }

  // 4. Corners Over / Under (Match & Team)
  if (/\b(corner|corners|crn)\b/i.test(combined)) {
    const dir = parseDirection(rawSel) || parseDirection(rawMarket);
    const line = extractNumericLine(rawSel, input.line) ?? extractNumericLine(rawMarket, null);
    if (dir && line !== null && line > 0) {
      const side = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
      const prefix = dir === 'OVER' ? 'O' : 'U';
      const suf = lineCodeSuffix(line);
      if (side === 'HOME' || side === 'AWAY') {
        return {
          status: 'mapped',
          marketCode: `TEAM_CORNERS_${side}_${prefix}${suf}`,
          marketFamily: 'corners',
          canonicalLabel: `${side === 'HOME' ? 'Home' : 'Away'} team corners`,
          normalizedSelection: `${side === 'HOME' ? 'Home' : 'Away'} corners: ${dir === 'OVER' ? 'Over' : 'Under'} ${line}`,
          line,
        };
      }
      return {
        status: 'mapped',
        marketCode: `CORNERS_${prefix}${suf}`,
        marketFamily: 'corners',
        canonicalLabel: 'Total corners',
        normalizedSelection: `${dir === 'OVER' ? 'Over' : 'Under'} ${line} corners`,
        line,
      };
    }
  }

  // 5. Cards / Bookings Over / Under (Match, Team, Booking Points)
  if (/\b(card|cards|booking|bookings|yellow\s*cards?)\b/i.test(combined)) {
    const isPoints = /\b(points?|pts)\b/i.test(combined);
    const dir = parseDirection(rawSel) || parseDirection(rawMarket);
    const line = extractNumericLine(rawSel, input.line) ?? extractNumericLine(rawMarket, null);
    if (dir && line !== null && line > 0) {
      const prefix = dir === 'OVER' ? 'O' : 'U';
      const suf = lineCodeSuffix(line);
      if (isPoints) {
        return {
          status: 'mapped',
          marketCode: `BOOKING_POINTS_${prefix}${suf}`,
          marketFamily: 'cards',
          canonicalLabel: 'Booking points',
          normalizedSelection: `Booking points: ${dir === 'OVER' ? 'Over' : 'Under'} ${line}`,
          line,
        };
      }
      const side = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
      if (side === 'HOME' || side === 'AWAY') {
        return {
          status: 'mapped',
          marketCode: `TEAM_CARDS_${side}_${prefix}${suf}`,
          marketFamily: 'cards',
          canonicalLabel: `${side === 'HOME' ? 'Home' : 'Away'} team cards`,
          normalizedSelection: `${side === 'HOME' ? 'Home' : 'Away'} cards: ${dir === 'OVER' ? 'Over' : 'Under'} ${line}`,
          line,
        };
      }
      return {
        status: 'mapped',
        marketCode: `CARDS_${prefix}${suf}`,
        marketFamily: 'cards',
        canonicalLabel: 'Total cards',
        normalizedSelection: `${dir === 'OVER' ? 'Over' : 'Under'} ${line} cards`,
        line,
      };
    }
  }

  // 6. Asian Handicap / European Handicap
  if (/\b(asian\s*h(?:an)?d(?:i)?c(?:a)?p|ah\b|hdp\b|handicap|3[\s-]?way\s*handicap|euro(?:pean)?\s*handicap)\b/i.test(combined)) {
    const isEuro = /\b(3[\s-]?way|european\s*handicap|eh\b)\b/i.test(combined);
    // Match signed or zero line like (-0.5), +1.25, 0.0, -1, (0)
    const lineMatch =
      rawSel.match(/\(([+-]?\d+(?:\.\d+)?)\)/) ||
      rawSel.match(/([+-]\d+(?:\.\d+)?)\b/) ||
      rawMarket.match(/\(([+-]?\d+(?:\.\d+)?)\)/) ||
      rawMarket.match(/([+-]\d+(?:\.\d+)?)\b/);
    let line: number | null =
      typeof input.line === 'number' && Number.isFinite(input.line)
        ? input.line
        : lineMatch
        ? Number(lineMatch[1])
        : null;
    if (line === null && /\b(0\.0|level|pk|pick\s*em)\b/i.test(combined)) {
      line = 0;
    }
    const side = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);

    if (isEuro && line !== null && (side === 'HOME' || side === 'AWAY')) {
      const sign = line < 0 ? 'M' : 'P';
      return {
        status: 'mapped',
        marketCode: `EH_${side}_${sign}${Math.abs(line)}`,
        marketFamily: 'european_handicap',
        canonicalLabel: 'European handicap',
        normalizedSelection: `${side === 'HOME' ? 'Home' : 'Away'} (${line > 0 ? `+${line}` : line})`,
        line,
      };
    }

    if (line !== null && (side === 'HOME' || side === 'AWAY')) {
      return {
        status: 'mapped',
        marketCode: formatAhCode(side, line),
        marketFamily: 'asian_handicap',
        canonicalLabel: 'Asian handicap',
        normalizedSelection: `${side === 'HOME' ? 'Home' : 'Away'} Asian handicap ${line > 0 ? `+${line}` : line}`,
        line,
      };
    }
  }

  // 7. GG / NG / Both Teams to Score
  if (
    /\b(gg|ng|gg\s*\/\s*ng|btts|bts|both\s+teams?\s+to\s+score|both\s+teams?\s+score|goal\s*\/\s*goal|no\s*goal)\b/i.test(
      combined
    )
  ) {
    const isNo =
      /\b(ng|no|n\/g|no\s+goal)\b/i.test(selLower) ||
      (/\bng\b/i.test(combined) && !/\bgg\b/i.test(selLower) && !/\byes\b/i.test(selLower));
    const isYes =
      /\b(gg|yes|y|goal\s*\/\s*goal)\b/i.test(selLower) ||
      (/\bgg\b/i.test(rawSel) && !/\bng\b/i.test(rawSel));

    if (isNo && !isYes) {
      return {
        status: 'mapped',
        marketCode: 'BTTS_NO',
        marketFamily: 'btts',
        canonicalLabel: 'Both teams to score',
        normalizedSelection: 'BTTS: No',
        line: null,
      };
    }
    if (isYes && !isNo) {
      return {
        status: 'mapped',
        marketCode: 'BTTS_YES',
        marketFamily: 'btts',
        canonicalLabel: 'Both teams to score',
        normalizedSelection: 'BTTS: Yes',
        line: null,
      };
    }
  }

  // 8. Draw No Bet (DNB)
  if (/\b(dnb|draw\s+no\s+bet)\b/i.test(combined)) {
    const side = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
    if (side === 'HOME' || side === 'AWAY') {
      return {
        status: 'mapped',
        marketCode: `DNB_${side}`,
        marketFamily: 'draw_no_bet',
        canonicalLabel: 'Draw no bet',
        normalizedSelection: `${side === 'HOME' ? 'Home' : 'Away'} draw no bet`,
        line: null,
      };
    }
  }

  // 9. Double Chance (1X, X2, 12, Home or Draw, Away or Draw, Home or Away)
  if (
    /\b(double\s*chance|dc)\b/i.test(combined) ||
    /^(1x|x2|12|1\/x|x\/2|1\/2)$/i.test(selLower) ||
    /\b(home\s+or\s+draw|draw\s+or\s+home|away\s+or\s+draw|draw\s+or\s+away|home\s+or\s+away|or\s+draw|no\s+draw)\b/i.test(
      selLower
    )
  ) {
    if (
      /\b(1x|1\/x|home\s+or\s+draw|draw\s+or\s+home|1\s*or\s*x|1\s+or\s+draw)\b/i.test(selLower) ||
      /\b(home\s+or\s+draw)\b/i.test(combined)
    ) {
      return {
        status: 'mapped',
        marketCode: 'DC_1X',
        marketFamily: 'double_chance',
        canonicalLabel: 'Double chance',
        normalizedSelection: 'Home or Draw (1X)',
        line: null,
      };
    }
    if (
      /\b(x2|x\/2|away\s+or\s+draw|draw\s+or\s+away|x\s*or\s*2|2\s+or\s+draw)\b/i.test(selLower) ||
      /\b(away\s+or\s+draw)\b/i.test(combined)
    ) {
      return {
        status: 'mapped',
        marketCode: 'DC_X2',
        marketFamily: 'double_chance',
        canonicalLabel: 'Double chance',
        normalizedSelection: 'Away or Draw (X2)',
        line: null,
      };
    }
    if (
      /\b(12|1\/2|home\s+or\s+away|1\s*or\s*2|no\s+draw)\b/i.test(selLower) ||
      /\b(home\s+or\s+away)\b/i.test(combined)
    ) {
      return {
        status: 'mapped',
        marketCode: 'DC_12',
        marketFamily: 'double_chance',
        canonicalLabel: 'Double chance',
        normalizedSelection: 'Home or Away (12)',
        line: null,
      };
    }
  }

  // 10. 1st Half Goals Over / Under
  if (
    isFirstHalf &&
    !isSecondHalf &&
    (/\b(over|under|ov|un|o\/u|goals?|total)\b/i.test(combined) || /^[ou]\s*\d+(?:\.\d+)?$/i.test(selLower))
  ) {
    const dir = parseDirection(rawSel) || parseDirection(rawMarket);
    const strippedSel = rawSel.replace(/\b(1st|first|1h)\b/gi, '');
    const strippedMkt = rawMarket.replace(/\b(1st|first|1h)\b/gi, '');
    const line = extractNumericLine(strippedSel, input.line) ?? extractNumericLine(strippedMkt, null);
    if (dir && line !== null && line >= 0.5 && line <= 4.5) {
      const prefix = dir === 'OVER' ? 'O' : 'U';
      return {
        status: 'mapped',
        marketCode: `FH_GOALS_${prefix}${lineCodeSuffix(line)}`,
        marketFamily: 'first_half_goals',
        canonicalLabel: '1st half goals',
        normalizedSelection: `1st half ${dir === 'OVER' ? 'Over' : 'Under'} ${line} goals`,
        line,
      };
    }
  }

  // 11. Team Goals Over / Under (Match)
  const sideHint = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
  const looksTeamGoals =
    /\b(team\s*(?:total\s*)?goals?|individual\s*total|it1|it2|home\s+o\/u|away\s+o\/u|home\s+goals|away\s+goals|team\s*[12]\s*(?:over|under|total))\b/i.test(
      combined
    ) ||
    (sideHint !== null &&
      /\b(over|under|ov|un)\b/i.test(combined) &&
      !/\b(1x2|win|draw|handicap|corners?|cards?)\b/i.test(combined));

  if (looksTeamGoals && (sideHint === 'HOME' || sideHint === 'AWAY')) {
    const dir = parseDirection(rawSel) || parseDirection(rawMarket);
    const line = extractNumericLine(rawSel, input.line) ?? extractNumericLine(rawMarket, null);
    if (dir && line !== null && line >= 0.5 && line <= 5.5) {
      const prefix = dir === 'OVER' ? 'O' : 'U';
      return {
        status: 'mapped',
        marketCode: `TEAM_GOALS_${sideHint}_${prefix}${lineCodeSuffix(line)}`,
        marketFamily: 'team_goals',
        canonicalLabel: `${sideHint === 'HOME' ? 'Home' : 'Away'} team goals`,
        normalizedSelection: `${sideHint === 'HOME' ? 'Home' : 'Away'} ${dir === 'OVER' ? 'Over' : 'Under'} ${line} goals`,
        line,
      };
    }
  }

  // 12. Match Total Goals Over / Under (O2.5, Over 2.5, U1.5, O/U 2.5 - Over, Total Over (2.5))
  const dirGoals = parseDirection(rawSel) || parseDirection(rawMarket);
  const lineGoals = extractNumericLine(rawSel, input.line) ?? extractNumericLine(rawMarket, null);
  if (
    dirGoals &&
    lineGoals !== null &&
    lineGoals >= 0.5 &&
    lineGoals <= 7.5 &&
    !/\b(corner|card|booking|handicap|hdp)\b/i.test(combined)
  ) {
    const prefix = dirGoals === 'OVER' ? 'O' : 'U';
    const suf = Number.isInteger(lineGoals) ? `${lineGoals}0_PUSH` : lineCodeSuffix(lineGoals);
    return {
      status: 'mapped',
      marketCode: `TOTAL_GOALS_${prefix}${suf}`,
      marketFamily: 'over_under_goals',
      canonicalLabel: 'Match total goals',
      normalizedSelection: `${dirGoals === 'OVER' ? 'Over' : 'Under'} ${lineGoals} goals`,
      line: lineGoals,
    };
  }

  // 13. 1X2 / Match Result (1, X, 2, Home, Draw, Away, W1, W2, Straight Win)
  const isResultContext =
    !combined ||
    /\b(1x2|1\s*x\s*2|match\s*result|full\s*time\s*result|winner|moneyline|regular\s*time|straight\s*win|result)\b/i.test(
      marketLower
    ) ||
    /^(1|x|2|home|away|draw|w1|w2|p1|p2|home\s*win|away\s*win)$/i.test(selLower) ||
    rawMarket === '' ||
    Boolean(input.homeTeam || input.awayTeam);

  if (isResultContext) {
    const home = (input.homeTeam || '').trim().toLowerCase();
    const away = (input.awayTeam || '').trim().toLowerCase();

    if (
      /^(1|w1|p1|home|home\s*win|team\s*1|1\s*win)$/i.test(selLower) ||
      (home && home.length >= 3 && (selLower === home || selLower === `${home} win` || selLower === `${home} to win`))
    ) {
      return {
        status: 'mapped',
        marketCode: '1X2_HOME',
        marketFamily: 'match_result',
        canonicalLabel: 'Match result (1X2)',
        normalizedSelection: 'Home Win (1)',
        line: null,
      };
    }

    if (
      /^(x|draw|d|tie)$/i.test(selLower) ||
      /\b(full\s*time\s*draw|match\s*draw)\b/i.test(selLower)
    ) {
      return {
        status: 'mapped',
        marketCode: '1X2_DRAW',
        marketFamily: 'match_result',
        canonicalLabel: 'Match result (1X2)',
        normalizedSelection: 'Draw (X)',
        line: null,
      };
    }

    if (
      /^(2|w2|p2|away|away\s*win|team\s*2|2\s*win)$/i.test(selLower) ||
      (away && away.length >= 3 && (selLower === away || selLower === `${away} win` || selLower === `${away} to win`))
    ) {
      return {
        status: 'mapped',
        marketCode: '1X2_AWAY',
        marketFamily: 'match_result',
        canonicalLabel: 'Match result (1X2)',
        normalizedSelection: 'Away Win (2)',
        line: null,
      };
    }
  }

  return {
    status: 'unmapped',
    marketCode: null,
    marketFamily: 'unknown',
    canonicalLabel: 'Unresolved market',
    normalizedSelection: rawSel || rawMarket,
    line: typeof input.line === 'number' && Number.isFinite(input.line) ? input.line : null,
  };
}
