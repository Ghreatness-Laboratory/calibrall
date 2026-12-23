import { cleanDisplayText, getTeamName } from '@/lib/utils/formatText';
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

function stripDiacriticsLower(s: string): string {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s.+\/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SLIP_TEAM_SHORT_ALIASES: Record<string, string[]> = {
  psg: ['paris saint germain', 'paris sg'],
  'paris saint germain': ['psg'],
  bayern: ['fc bayern munchen', 'bayern munich'],
  'man utd': ['manchester united'],
  'man united': ['manchester united'],
  'man city': ['manchester city'],
  spurs: ['tottenham hotspur', 'tottenham'],
  wolves: ['wolverhampton wanderers', 'wolverhampton'],
  sheff: ['sheffield'],
  'sheffield utd': ['sheffield united'],
  'west ham': ['west ham united'],
  sporting: ['sporting clube de portugal', 'sporting cp'],
  maritimo: ['maritimo madeira', 'cs maritimo'],
};

function buildTeamTokens(teamName?: string | null): string[] {
  const norm = stripDiacriticsLower(teamName || '');
  if (!norm) return [];
  const stopWords = new Set(['fc', 'afc', 'cf', 'sc', 'ac', 'as', 'us', 'ss', 'cd', 'ud', 'rc', 'rcd', 'sv', 'de', 'da', 'do', 'club', 'united', 'city', '1909', '07']);
  const tokens = new Set<string>([norm]);
  for (const part of norm.split(/\s+/)) {
    if (part.length >= 3 && !stopWords.has(part)) {
      tokens.add(part);
    }
  }
  const aliasHits = SLIP_TEAM_SHORT_ALIASES[norm];
  if (aliasHits) {
    for (const a of aliasHits) tokens.add(a);
  }
  for (const [alias, expansions] of Object.entries(SLIP_TEAM_SHORT_ALIASES)) {
    if (norm.includes(alias) || expansions.some((e) => norm.includes(e))) {
      tokens.add(alias);
      for (const e of expansions) tokens.add(e);
    }
  }
  return Array.from(tokens).filter((t) => t.length >= 3);
}

function textMatchesTeam(text: string, teamName?: string | null, otherTeamName?: string | null): boolean {
  const normText = stripDiacriticsLower(text);
  if (!normText) return false;
  const tokens = buildTeamTokens(teamName);
  if (tokens.length === 0) return false;
  const otherTokens = new Set(buildTeamTokens(otherTeamName));
  return tokens.some((tok) => {
    if (otherTokens.has(tok)) return false;
    return normText.includes(tok) && new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(normText);
  });
}

function detectTeamSideFromText(
  rawMarketText: string,
  selection: string,
  homeTeam?: string | null,
  awayTeam?: string | null
): 'HOME' | 'AWAY' | null {
  const combined = `${rawMarketText} ${selection}`.toLowerCase();
  const homeMatchMarket = textMatchesTeam(rawMarketText, homeTeam, awayTeam) && !textMatchesTeam(rawMarketText, awayTeam, homeTeam);
  const homeMatchSel = textMatchesTeam(selection, homeTeam, awayTeam) && !textMatchesTeam(selection, awayTeam, homeTeam);
  if (homeMatchMarket || homeMatchSel) return 'HOME';

  const awayMatchMarket = textMatchesTeam(rawMarketText, awayTeam, homeTeam) && !textMatchesTeam(rawMarketText, homeTeam, awayTeam);
  const awayMatchSel = textMatchesTeam(selection, awayTeam, homeTeam) && !textMatchesTeam(selection, homeTeam, awayTeam);
  if (awayMatchMarket || awayMatchSel) return 'AWAY';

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
  if (textMatchesTeam(t, homeTeam, awayTeam)) return '1';
  if (textMatchesTeam(t, awayTeam, homeTeam)) return '2';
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

  // 2b. BTTS & Over/Under 2.5 Goals Combo
  if (
    /\b(gg|ng|btts|bts|both\s+teams?\s+to\s+score|both\s+teams?\s+score)\b/i.test(combined) &&
    /\b(over|under|ov|un|[ou]\s*)\s*2[.,]5\b/i.test(combined)
  ) {
    const isOver25 = /\b(?:over|ov|o)\s*2[.,]5\b/i.test(combined);
    const isUnder25 = /\b(?:under|un|u)\s*2[.,]5\b/i.test(combined);
    const isBttsNo = /\b(?:ng|btts\s*no|no\s*goal|no\s+and\s+under|under\s*2[.,]5\s*(?:and|&|\+)\s*(?:btts\s*)?no)\b/i.test(combined);
    if (isOver25 && !isBttsNo) {
      return {
        status: 'mapped',
        marketCode: 'COMBO_BTTS_YES_O25',
        marketFamily: 'both_teams_to_score',
        canonicalLabel: 'BTTS and goals combo',
        normalizedSelection: 'Over 2.5 goals and BTTS: Yes',
        line: 2.5,
      };
    }
    if (isUnder25 && isBttsNo) {
      return {
        status: 'mapped',
        marketCode: 'COMBO_BTTS_NO_U25',
        marketFamily: 'both_teams_to_score',
        canonicalLabel: 'BTTS and goals combo',
        normalizedSelection: 'Under 2.5 goals and BTTS: No',
        line: 2.5,
      };
    }
  }

  // 2c. 2nd Half Double Chance & Result
  if (isSecondHalf && !/\b(corners?|cards?|bookings?|over|under|goals?)\b/i.test(combined)) {
    const hasOrDraw2H = /\b(or\s+draw|draw\s+or|or\s+tie|1x|x2)\b/i.test(combined);
    const has12_2H = /\b(12|home\s+or\s+away|no\s+draw|either\s+team)\b/i.test(combined);
    const side2H = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
    if (has12_2H && !hasOrDraw2H) {
      return {
        status: 'mapped',
        marketCode: '2H_DC_12',
        marketFamily: 'second_half_result',
        canonicalLabel: '2nd half double chance',
        normalizedSelection: '2nd half: Home or away',
        line: null,
      };
    }
    if (hasOrDraw2H) {
      if (/\b(?:1x|home)\b/i.test(combined) || side2H === 'HOME') {
        return {
          status: 'mapped',
          marketCode: '2H_DC_1X',
          marketFamily: 'second_half_result',
          canonicalLabel: '2nd half result',
          normalizedSelection: '2nd half: Home or draw',
          line: null,
        };
      }
      if (/\b(?:x2|away)\b/i.test(combined) || side2H === 'AWAY') {
        return {
          status: 'mapped',
          marketCode: '2H_DC_X2',
          marketFamily: 'second_half_result',
          canonicalLabel: '2nd half result',
          normalizedSelection: '2nd half: Away or draw',
          line: null,
        };
      }
    }
    if (side2H === 'HOME' || /\b(1|w1|home)\b/i.test(selLower)) {
      return {
        status: 'mapped',
        marketCode: '2H_RESULT_HOME',
        marketFamily: 'second_half_result',
        canonicalLabel: '2nd half result',
        normalizedSelection: '2nd half result: Home win',
        line: null,
      };
    }
    if (side2H === 'AWAY' || /\b(2|w2|away)\b/i.test(selLower)) {
      return {
        status: 'mapped',
        marketCode: '2H_RESULT_AWAY',
        marketFamily: 'second_half_result',
        canonicalLabel: '2nd half result',
        normalizedSelection: '2nd half result: Away win',
        line: null,
      };
    }
    if (/\b(x|draw|tie)\b/i.test(selLower)) {
      return {
        status: 'mapped',
        marketCode: '2H_RESULT_DRAW',
        marketFamily: 'second_half_result',
        canonicalLabel: '2nd half result',
        normalizedSelection: '2nd half result: Draw',
        line: null,
      };
    }
  }

  // 2d. Goal in Both Halves (Yes / No)
  if (/\b(goal\s+in\s+both\s+halves|score\s+in\s+both\s+halves|both\s+halves\s+(?:over\s+0[.,]5|goal))\b/i.test(combined) && !/\b(team|home|away)\s+to\s+score\b/i.test(combined)) {
    const isNo = /\b(no|false)\b/i.test(selLower);
    return {
      status: 'mapped',
      marketCode: isNo ? 'GIBH_NO' : 'GIBH_YES',
      marketFamily: 'first_half_goals',
      canonicalLabel: 'Goal in both halves',
      normalizedSelection: isNo ? 'Goal in both halves: No' : 'Goal in both halves: Yes',
      line: null,
    };
  }

  // 2e. Any team to score 2+ / 3+ goals (distinct from consecutive "in a row" goal runs)
  if (
    /\b(any|either)\s+team\s+(?:to\s+score\s+)?([23])\s*(?:\+|or\s+more)\s*(?:goals?)?\b/i.test(combined) &&
    !/\b(in\s+a\s+row|consecutive|unanswered)\b/i.test(combined)
  ) {
    const kMatch = combined.match(/\b([23])\s*(?:\+|or\s+more)/i);
    const k = kMatch && kMatch[1] === '3' ? 3 : 2;
    const isNo = /\b(no|false)\b/i.test(selLower);
    return {
      status: 'mapped',
      marketCode: `ANY_TEAM_${k}PLUS_${isNo ? 'NO' : 'YES'}`,
      marketFamily: 'goals_over_under',
      canonicalLabel: `Any team to score ${k} or more goals`,
      normalizedSelection: `Any team ${k}+ goals: ${isNo ? 'No' : 'Yes'}`,
      line: k,
    };
  }

  // 2f. 1st half goal bounds (0, 1, 2, 3+, 1 to 2, 1 to 3, 2 to 3)
  if (
    isFirstHalf &&
    /\b(goal\s*bounds?|exact\s*goals?|goals?\s*range|total\s*goals?|goals?)\b/i.test(combined) &&
    !/\b(over|under|ov|un|multi[\s-]?goals?|corners?|cards?|bookings?)\b/i.test(combined)
  ) {
    const rangeM = combined.match(/\b([12])\s*(?:-|to)\s*([23])\b/i);
    if (rangeM) {
      const a = Number(rangeM[1]);
      const b = Number(rangeM[2]);
      if ((a === 1 && b === 2) || (a === 1 && b === 3) || (a === 2 && b === 3)) {
        return {
          status: 'mapped',
          marketCode: `FH_GB_${a}_${b}`,
          marketFamily: 'first_half_goals',
          canonicalLabel: '1st half goal bounds',
          normalizedSelection: `1st half goals: ${a} to ${b} goals`,
          line: null,
        };
      }
    }
    if (/\b3\s*(?:\+|or\s+more)\b/i.test(selLower) || /\b3\s*(?:\+|or\s+more)\s+goals?\b/i.test(combined)) {
      return {
        status: 'mapped',
        marketCode: 'FH_GB_3PLUS',
        marketFamily: 'first_half_goals',
        canonicalLabel: '1st half goal bounds',
        normalizedSelection: '1st half goals: 3+ goals',
        line: null,
      };
    }
    const exactM = selLower.match(/^(?:exact(?:ly)?\s+)?([012])(?:\s+goals?)?$/i);
    if (exactM) {
      const n = exactM[1];
      return {
        status: 'mapped',
        marketCode: `FH_GB_${n}`,
        marketFamily: 'first_half_goals',
        canonicalLabel: '1st half goal bounds',
        normalizedSelection: `1st half goals: ${n} ${n === '1' ? 'goal' : 'goals'}`,
        line: null,
      };
    }
  }

  // 2g. Corners 1X2 (most corners: Home / Draw / Away)
  if (
    /\b(corners?\s*1x2|1x2\s*corners?|most\s+corners?|corner\s+match\s*bet|corner\s+winner)\b/i.test(combined) &&
    !isFirstHalf &&
    !isSecondHalf &&
    !/\b(over|under|handicap)\b/i.test(combined)
  ) {
    const sideC = detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam);
    if (/\b(x|draw|tie|equal)\b/i.test(selLower)) {
      return {
        status: 'mapped',
        marketCode: 'CORNERS_1X2_DRAW',
        marketFamily: 'corners',
        canonicalLabel: 'Corners 1X2',
        normalizedSelection: 'Corners 1X2: Equal corners (Draw)',
        line: null,
      };
    }
    if (sideC === 'HOME' || /\b(1|w1|home)\b/i.test(selLower)) {
      return {
        status: 'mapped',
        marketCode: 'CORNERS_1X2_HOME',
        marketFamily: 'corners',
        canonicalLabel: 'Corners 1X2',
        normalizedSelection: getTeamName(input.homeTeam, '')
          ? `Corners 1X2: ${getTeamName(input.homeTeam)} most corners`
          : 'Corners 1X2: Home most corners',
        line: null,
      };
    }
    if (sideC === 'AWAY' || /\b(2|w2|away)\b/i.test(selLower)) {
      return {
        status: 'mapped',
        marketCode: 'CORNERS_1X2_AWAY',
        marketFamily: 'corners',
        canonicalLabel: 'Corners 1X2',
        normalizedSelection: getTeamName(input.awayTeam, '')
          ? `Corners 1X2: ${getTeamName(input.awayTeam)} most corners`
          : 'Corners 1X2: Away most corners',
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

  // 9. Double Chance (1X, X2, 12, Home or Draw, Away or Draw, Home or Away, <Team> or Draw)
  const hasOrDrawClause = /\b(or\s+draw|draw\s+or|or\s+tie|or\s+x)\b/i.test(combined);
  const sideForOrDraw = hasOrDrawClause
    ? detectTeamSideFromText(rawMarket, rawSel, input.homeTeam, input.awayTeam)
    : null;
  const bothTeamsNoDraw =
    /\b\w+\s+or\s+\w+/i.test(selLower) &&
    textMatchesTeam(rawSel, input.homeTeam, input.awayTeam) &&
    textMatchesTeam(rawSel, input.awayTeam, input.homeTeam);

  if (
    /\b(double\s*chance|dc)\b/i.test(combined) ||
    /^(1x|x2|12|1\/x|x\/2|1\/2)$/i.test(selLower) ||
    /\b(home\s+or\s+draw|draw\s+or\s+home|away\s+or\s+draw|draw\s+or\s+away|home\s+or\s+away|or\s+draw|no\s+draw)\b/i.test(
      combined
    ) ||
    bothTeamsNoDraw
  ) {
    if (
      /\b(1x|1\/x|home\s+or\s+draw|draw\s+or\s+home|1\s*or\s*x|1\s+or\s+draw)\b/i.test(selLower) ||
      /\b(home\s+or\s+draw|draw\s+or\s+home)\b/i.test(combined) ||
      sideForOrDraw === 'HOME'
    ) {
      return {
        status: 'mapped',
        marketCode: 'DC_1X',
        marketFamily: 'double_chance',
        canonicalLabel: 'Double chance',
        normalizedSelection: getTeamName(input.homeTeam, '')
          ? `${getTeamName(input.homeTeam)} or draw`
          : 'Home or Draw (1X)',
        line: null,
      };
    }
    if (
      /\b(x2|x\/2|away\s+or\s+draw|draw\s+or\s+away|x\s*or\s*2|2\s+or\s+draw)\b/i.test(selLower) ||
      /\b(away\s+or\s+draw|draw\s+or\s+away)\b/i.test(combined) ||
      sideForOrDraw === 'AWAY'
    ) {
      return {
        status: 'mapped',
        marketCode: 'DC_X2',
        marketFamily: 'double_chance',
        canonicalLabel: 'Double chance',
        normalizedSelection: getTeamName(input.awayTeam, '')
          ? `${getTeamName(input.awayTeam)} or draw`
          : 'Away or Draw (X2)',
        line: null,
      };
    }
    if (
      /\b(12|1\/2|home\s+or\s+away|1\s*or\s*2|no\s+draw)\b/i.test(selLower) ||
      /\b(home\s+or\s+away)\b/i.test(combined) ||
      bothTeamsNoDraw
    ) {
      const hName = getTeamName(input.homeTeam, '');
      const aName = getTeamName(input.awayTeam, '');
      return {
        status: 'mapped',
        marketCode: 'DC_12',
        marketFamily: 'double_chance',
        canonicalLabel: 'Double chance',
        normalizedSelection:
          hName && aName ? `${hName} or ${aName}` : 'Home or Away (12)',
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
        normalizedSelection: `1st half match goals: ${dir === 'OVER' ? 'Over' : 'Under'} ${line}`,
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
      const scopedTeam =
        sideHint === 'HOME' ? input.homeTeam?.trim() || 'Home' : input.awayTeam?.trim() || 'Away';
      return {
        status: 'mapped',
        marketCode: `TEAM_GOALS_${sideHint}_${prefix}${lineCodeSuffix(line)}`,
        marketFamily: 'team_goals',
        canonicalLabel: `${scopedTeam} goals`,
        normalizedSelection: `${scopedTeam} goals: ${dir === 'OVER' ? 'Over' : 'Under'} ${line}`,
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
      canonicalLabel: 'Match goals',
      normalizedSelection: `Match goals: ${dirGoals === 'OVER' ? 'Over' : 'Under'} ${lineGoals}`,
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
    const selNorm = stripDiacriticsLower(rawSel);
    const homeNorm = stripDiacriticsLower(input.homeTeam || '');
    const awayNorm = stripDiacriticsLower(input.awayTeam || '');
    const homeWinTokens = buildTeamTokens(input.homeTeam);
    const awayWinTokens = buildTeamTokens(input.awayTeam);

    if (
      /^(1|w1|p1|home|home\s*win|team\s*1|1\s*win)$/i.test(selLower) ||
      (homeNorm &&
        (selNorm === homeNorm ||
          selNorm === `${homeNorm} win` ||
          selNorm === `${homeNorm} to win` ||
          homeWinTokens.some(
            (tok) => selNorm === tok || selNorm === `${tok} win` || selNorm === `${tok} to win`
          )))
    ) {
      return {
        status: 'mapped',
        marketCode: '1X2_HOME',
        marketFamily: 'match_result',
        canonicalLabel: 'Match result',
        normalizedSelection: getTeamName(input.homeTeam, '')
          ? `${getTeamName(input.homeTeam)} win`
          : 'Home Win',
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
        canonicalLabel: 'Match result',
        normalizedSelection: 'Match result: Draw',
        line: null,
      };
    }

    if (
      /^(2|w2|p2|away|away\s*win|team\s*2|2\s*win)$/i.test(selLower) ||
      (awayNorm &&
        (selNorm === awayNorm ||
          selNorm === `${awayNorm} win` ||
          selNorm === `${awayNorm} to win` ||
          awayWinTokens.some(
            (tok) => selNorm === tok || selNorm === `${tok} win` || selNorm === `${tok} to win`
          )))
    ) {
      return {
        status: 'mapped',
        marketCode: '1X2_AWAY',
        marketFamily: 'match_result',
        canonicalLabel: 'Match result',
        normalizedSelection: getTeamName(input.awayTeam, '')
          ? `${getTeamName(input.awayTeam)} win`
          : 'Away Win',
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

function parseLineFromSuffix(raw: string): number | null {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.length >= 2 && (digits.endsWith('5') || digits.endsWith('0'))) {
    const val = Number(`${digits.slice(0, -1)}.${digits.slice(-1)}`);
    return Number.isFinite(val) ? val : null;
  }
  const val = Number(digits);
  return Number.isFinite(val) ? val : null;
}

/**
 * Formats a canonical slip market selection with explicit human-readable scope
 * ("Bologna goals: Under 2.5", "Match goals: Under 4.5", "Bayern or draw") and ZERO internal IDs.
 */
export function formatSlipScopedSelectionLabel(params: {
  marketCode?: string | null;
  homeTeam?: string | null;
  awayTeam?: string | null;
  line?: number | null;
  rawMarketText?: string | null;
  selection?: string | null;
  canonicalLabel?: string | null;
}): string {
  const code = String(params.marketCode || '').trim().toUpperCase();
  const home = getTeamName(params.homeTeam, 'Home');
  const away = getTeamName(params.awayTeam, 'Away');

  if (code === '1X2_HOME') return cleanDisplayText(`${home} win`);
  if (code === '1X2_AWAY') return cleanDisplayText(`${away} win`);
  if (code === '1X2_DRAW') return 'Match result: Draw';
  if (code === 'DC_1X') return cleanDisplayText(`${home} or draw`);
  if (code === 'DC_X2') return cleanDisplayText(`${away} or draw`);
  if (code === 'DC_12') return cleanDisplayText(`${home} or ${away}`);
  if (code === 'BTTS_YES') return 'Both teams to score: Yes';
  if (code === 'BTTS_NO') return 'Both teams to score: No';
  if (code === 'DNB_HOME' || code === 'AH_HOME_P0' || code === 'AH_HOME_M0') {
    return cleanDisplayText(`${home} draw no bet`);
  }
  if (code === 'DNB_AWAY' || code === 'AH_AWAY_P0' || code === 'AH_AWAY_M0') {
    return cleanDisplayText(`${away} draw no bet`);
  }

  if (code.startsWith('TEAM_GOALS_HOME_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^TEAM_GOALS_HOME_[OU]/, '')) ?? 0.5;
    return cleanDisplayText(`${home} goals: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TEAM_GOALS_AWAY_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^TEAM_GOALS_AWAY_[OU]/, '')) ?? 0.5;
    return cleanDisplayText(`${away} goals: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TOTAL_GOALS_')) {
    const isOver = code.includes('_O');
    const isPush = code.includes('_PUSH');
    const suffix = code.replace(/^TOTAL_GOALS_[OU]/, '').replace('_PUSH', '');
    const line = params.line ?? parseLineFromSuffix(suffix) ?? 2.5;
    return cleanDisplayText(
      `Match goals: ${isOver ? 'Over' : 'Under'} ${line}${isPush ? ' (push at 2)' : ''}`
    );
  }
  if (code.startsWith('FH_GOALS_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^FH_GOALS_[OU]/, '')) ?? 0.5;
    return cleanDisplayText(`1st half match goals: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TEAM_CORNERS_HOME_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^TEAM_CORNERS_HOME_[OU]/, '')) ?? 3.5;
    return cleanDisplayText(`${home} corners: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TEAM_CORNERS_AWAY_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^TEAM_CORNERS_AWAY_[OU]/, '')) ?? 3.5;
    return cleanDisplayText(`${away} corners: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code === 'CORNERS_1X2_HOME') return cleanDisplayText(`Corners 1X2: ${home} most corners`);
  if (code === 'CORNERS_1X2_DRAW') return 'Corners 1X2: Equal corners (Draw)';
  if (code === 'CORNERS_1X2_AWAY') return cleanDisplayText(`Corners 1X2: ${away} most corners`);
  if (code.startsWith('CORNERS_') || code.startsWith('TOTAL_CORNERS_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^(?:TOTAL_)?CORNERS_[OU]/, '')) ?? 9.5;
    return cleanDisplayText(`Match corners: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TEAM_CARDS_HOME_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^TEAM_CARDS_HOME_[OU]/, '')) ?? 1.5;
    return cleanDisplayText(`${home} cards: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TEAM_CARDS_AWAY_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^TEAM_CARDS_AWAY_[OU]/, '')) ?? 1.5;
    return cleanDisplayText(`${away} cards: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('CARDS_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^CARDS_[OU]/, '')) ?? 4.5;
    return cleanDisplayText(`Match cards: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('BOOKING_POINTS_')) {
    const isOver = code.includes('_O');
    const line = params.line ?? parseLineFromSuffix(code.replace(/^BOOKING_POINTS_[OU]/, '')) ?? 40.5;
    return cleanDisplayText(`Match card points: ${isOver ? 'Over' : 'Under'} ${line}`);
  }
  if (code.startsWith('TEAM_MULTI_GOALS_HOME_')) {
    const m = code.match(/TEAM_MULTI_GOALS_HOME_(\d+)_(\d+)/);
    if (m) return cleanDisplayText(`${home} multi goals: ${m[1]} to ${m[2]}`);
  }
  if (code.startsWith('TEAM_MULTI_GOALS_AWAY_')) {
    const m = code.match(/TEAM_MULTI_GOALS_AWAY_(\d+)_(\d+)/);
    if (m) return cleanDisplayText(`${away} multi goals: ${m[1]} to ${m[2]}`);
  }
  if (code.startsWith('FH_MULTI_GOALS_')) {
    const m = code.match(/FH_MULTI_GOALS_(\d+)_(\d+)/);
    if (m) return cleanDisplayText(`1st half multi goals: ${m[1]} to ${m[2]}`);
  }
  if (code.startsWith('MULTI_GOALS_')) {
    const m = code.match(/MULTI_GOALS_(\d+)_(\d+)/);
    if (m) return cleanDisplayText(`Match multi goals: ${m[1]} to ${m[2]}`);
  }
  if (code.startsWith('AH_')) {
    const isHome = code.startsWith('AH_HOME_');
    const team = isHome ? home : away;
    const isNeg = code.includes('_M');
    const rawNum = code.replace(/^AH_(?:HOME|AWAY)_[MP]/, '').replace('_', '.');
    const val = params.line ?? (Number(rawNum) * (isNeg ? -1 : 1));
    const signStr = Number.isFinite(val) ? (val > 0 ? `+${val}` : val < 0 ? `\u2212${Math.abs(val)}` : '0') : '';
    return cleanDisplayText(`${team} Asian handicap ${signStr}`);
  }
  if (code.startsWith('EH_')) {
    const isHome = code.startsWith('EH_HOME_');
    const team = isHome ? home : away;
    const isNeg = code.includes('_M');
    const rawNum = code.replace(/^EH_(?:HOME|AWAY)_[MP]/, '').replace('_', '.');
    const val = params.line ?? (Number(rawNum) * (isNeg ? -1 : 1));
    const signStr = Number.isFinite(val) ? (val > 0 ? `+${val}` : val < 0 ? `\u2212${Math.abs(val)}` : '0') : '';
    return cleanDisplayText(`${team} handicap ${signStr}`);
  }
  if (code.startsWith('HTFT_')) {
    const m = code.match(/^HTFT_([12X])_([12X])$/);
    if (m) {
      const tok = (t: string) => (t === '1' ? home : t === '2' ? away : 'Draw');
      return cleanDisplayText(`Halftime / Fulltime: ${tok(m[1])} / ${tok(m[2])}`);
    }
  }
  if (code === 'HSH_1ST') return 'Highest scoring half: 1st half';
  if (code === 'HSH_2ND') return 'Highest scoring half: 2nd half';
  if (code === 'HSH_EQUAL') return 'Highest scoring half: Equal';
  if (code === 'COMBO_BTTS_YES_O25') return 'Over 2.5 goals and BTTS: Yes';
  if (code === 'COMBO_BTTS_NO_U25') return 'Under 2.5 goals and BTTS: No';
  if (code === '2H_RESULT_HOME') return cleanDisplayText(`2nd half result: ${home} win`);
  if (code === '2H_RESULT_AWAY') return cleanDisplayText(`2nd half result: ${away} win`);
  if (code === '2H_RESULT_DRAW') return '2nd half result: Draw';
  if (code === '2H_DC_1X') return cleanDisplayText(`2nd half: ${home} or draw`);
  if (code === '2H_DC_X2') return cleanDisplayText(`2nd half: ${away} or draw`);
  if (code === '2H_DC_12') return cleanDisplayText(`2nd half: ${home} or ${away}`);
  if (code === 'GIBH_YES') return 'Goal in both halves: Yes';
  if (code === 'GIBH_NO') return 'Goal in both halves: No';
  if (code === 'ANY_TEAM_2PLUS_YES') return 'Any team 2+ goals: Yes';
  if (code === 'ANY_TEAM_2PLUS_NO') return 'Any team 2+ goals: No';
  if (code === 'ANY_TEAM_3PLUS_YES') return 'Any team 3+ goals: Yes';
  if (code === 'ANY_TEAM_3PLUS_NO') return 'Any team 3+ goals: No';
  if (code.startsWith('FH_GB_')) {
    const suffix = code.replace('FH_GB_', '');
    const bound =
      suffix === '3PLUS'
        ? '3+ goals'
        : suffix.includes('_')
        ? `${suffix.replace('_', ' to ')} goals`
        : `${suffix} ${suffix === '1' ? 'goal' : 'goals'}`;
    return cleanDisplayText(`1st half goals: ${bound}`);
  }

  const fallbackRaw = params.selection || params.canonicalLabel || params.rawMarketText || 'Market';
  return cleanDisplayText(fallbackRaw);
}
