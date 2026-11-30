import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import sharp from 'sharp';
import {
  supabase,
  isSupabaseConfigured,
  getLocalDatabase,
  isProductionRuntime,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { fetchAllRows, chunkArray } from '@/lib/supabase/pagination';
import { CANONICAL_TEAMS, CanonicalTeam } from './canonicalTeams';
import {
  CANONICAL_COMPETITIONS_CATALOG,
  getCanonicalCompetition,
} from './canonicalCompetitions';
import { loggedProviderFetch } from './providerCallLogger';

const CRESTS_BUCKET = 'crests';
const TARGET_MAX_PX = 128;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB input upload cap
const MAX_REMOTE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB download cap
const MAX_STORED_BYTES = 512 * 1024; // 512 KB cap per stored crest

const FOOTBALL_DATA_ORG_COMPETITIONS = [
  'PL',
  'ELC',
  'BL1',
  'PD',
  'SA',
  'FL1',
  'DED',
  'PPL',
  'CL',
] as const;

const COMPETITIONS_SPORTSDB_LEAGUE_NAMES: Record<string, string[]> = {
  PL: ['English Premier League', 'Premier League'],
  ELC: ['English League Championship', 'EFL Championship', 'Championship'],
  E2: ['English League One', 'EFL League One', 'League One'],
  E3: ['English League Two', 'EFL League Two', 'League Two'],
  EC: ['English National League', 'National League'],
  BL1: ['German Bundesliga', 'Bundesliga'],
  D2: ['German 2. Bundesliga', '2. Bundesliga'],
  PD: ['Spanish La Liga', 'La Liga', 'LaLiga'],
  SP2: ['Spanish La Liga 2', 'La Liga 2', 'Segunda Division', 'Spanish Segunda Division'],
  SA: ['Italian Serie A', 'Serie A'],
  I2: ['Italian Serie B', 'Serie B'],
  FL1: ['French Ligue 1', 'Ligue 1'],
  F2: ['French Ligue 2', 'Ligue 2'],
  DED: ['Dutch Eredivisie', 'Eredivisie'],
  PPL: ['Portuguese Primeira Liga', 'Primeira Liga', 'Liga Portugal'],
  B1: ['Belgian Pro League', 'Belgian First Division A', 'Jupiler Pro League'],
  TSL: ['Turkish Super Lig', 'Turkish Süper Lig', 'Super Lig'],
  G1: ['Greek Super League', 'Super League Greece', 'Greek Superleague'],
  SC0: ['Scottish Premier League', 'Scottish Premiership'],
  SC1: ['Scottish Championship'],
  SC2: ['Scottish League One'],
  SC3: ['Scottish League Two'],
  ARG: ['Argentine Primera Division', 'Argentinian Primera Division', 'Liga Profesional Argentina'],
  AUT: ['Austrian Football Bundesliga', 'Austrian Bundesliga'],
  BSA: ['Brazilian Serie A', 'Campeonato Brasileiro Serie A', 'Brasileirao Serie A'],
  CHN: ['Chinese Super League'],
  DNK: ['Danish Superliga', 'Superliga'],
  FIN: ['Finnish Veikkausliiga', 'Veikkausliiga'],
  IRL: ['League of Ireland Premier Division', 'Irish Premier Division'],
  JPN: ['Japanese J1 League', 'J1 League'],
  MEX: ['Mexican Primera League', 'Liga MX'],
  NOR: ['Norwegian Eliteserien', 'Eliteserien'],
  POL: ['Polish Ekstraklasa', 'Ekstraklasa'],
  ROU: ['Romanian Liga I', 'Liga I', 'SuperLiga'],
  RUS: ['Russian Premier League', 'Russian Football Premier League'],
  SWE: ['Swedish Allsvenskan', 'Allsvenskan'],
  SWZ: ['Swiss Super League'],
  USA: ['American Major League Soccer', 'Major League Soccer', 'MLS'],
  CL: ['UEFA Champions League'],
  EURO: ['UEFA European Championship', 'Euro'],
};

const COUNTRY_ALIASES: Record<string, string[]> = {
  england: ['england', 'wales', 'united kingdom', 'uk', 'great britain'], // Welsh clubs (Cardiff, Swansea, Wrexham, Newport) compete in EFL/PL
  scotland: ['scotland', 'united kingdom', 'uk', 'great britain'],
  germany: ['germany', 'deutschland'],
  spain: ['spain', 'espana', 'españa'],
  italy: ['italy', 'italia'],
  france: ['france', 'monaco'], // AS Monaco competes in French Ligue 1
  netherlands: ['netherlands', 'the netherlands', 'holland'],
  belgium: ['belgium', 'belgie', 'belgique'],
  portugal: ['portugal'],
  turkey: ['turkey', 'turkiye', 'türkiye'],
  greece: ['greece', 'hellas'],
  austria: ['austria', 'osterreich', 'österreich'],
  switzerland: ['switzerland', 'suisse', 'schweiz', 'liechtenstein'], // FC Vaduz competes in Swiss leagues
  denmark: ['denmark', 'danmark'],
  norway: ['norway', 'norge'],
  sweden: ['sweden', 'sverige'],
  finland: ['finland', 'suomi'],
  ireland: ['ireland', 'republic of ireland', 'northern ireland', 'united kingdom'], // Derry City competes in League of Ireland
  poland: ['poland', 'polska'],
  romania: ['romania'],
  russia: ['russia', 'russian federation'],
  brazil: ['brazil', 'brasil'],
  argentina: ['argentina'],
  mexico: ['mexico', 'méxico'],
  usa: ['usa', 'united states', 'united states of america', 'canada'], // Canadian MLS clubs (Toronto, Montreal, Vancouver)
  japan: ['japan'],
  china: ['china', 'china pr'],
  europe: [
    'england',
    'spain',
    'germany',
    'italy',
    'france',
    'netherlands',
    'portugal',
    'belgium',
    'scotland',
    'wales',
    'ireland',
    'northern ireland',
    'austria',
    'switzerland',
    'turkey',
    'greece',
    'denmark',
    'norway',
    'sweden',
    'finland',
    'poland',
    'romania',
    'czech republic',
    'czechia',
    'croatia',
    'ukraine',
    'serbia',
    'slovakia',
    'hungary',
    'azerbaijan',
    'kazakhstan',
    'bulgaria',
    'slovenia',
    'cyprus',
    'israel',
    'georgia',
    'armenia',
    'moldova',
    'iceland',
    'united kingdom',
  ],
};

// Same-country league families (allows clubs promoted/relegated between domestic divisions)
const COUNTRY_DOMESTIC_LEAGUE_HINTS: Record<string, string[]> = {
  england: ['english premier', 'premier league', 'championship', 'league one', 'league two', 'national league', 'efl'],
  scotland: ['scottish premier', 'scottish championship', 'scottish league one', 'scottish league two', 'highland', 'lowland'],
  germany: ['bundesliga', '2. bundesliga', '3. liga', 'regionalliga'],
  spain: ['la liga', 'laliga', 'segunda division', 'primera federacion', 'primera division rfef'],
  italy: ['serie a', 'serie b', 'serie c'],
  france: ['ligue 1', 'ligue 2', 'championnat national'],
  netherlands: ['eredivisie', 'eerste divisie', 'keuken kampioen'],
  portugal: ['primeira liga', 'liga portugal', 'liga 2', 'segunda liga'],
  belgium: ['belgian pro league', 'belgian first division', 'challenger pro league', 'jupiler'],
  turkey: ['super lig', 'tff 1. lig', 'tff first league'],
  greece: ['greek super league', 'super league greece', 'super league 2'],
  austria: ['austrian', 'admiral bundesliga', '2. liga'],
  switzerland: ['swiss super league', 'swiss challenge league'],
  denmark: ['danish superliga', 'danish 1st division', 'nordicbet'],
  norway: ['eliteserien', 'obos-ligaen', 'norwegian'],
  sweden: ['allsvenskan', 'superettan', 'swedish'],
  finland: ['veikkausliiga', 'ykkosliiga', 'ykkonen', 'finnish'],
  ireland: ['league of ireland', 'irish premier', 'irish first division'],
  poland: ['ekstraklasa', 'i liga', 'polish'],
  romania: ['romanian liga', 'superliga', 'liga 2', 'liga i'],
  russia: ['russian premier', 'russian football national'],
  brazil: ['brazilian serie', 'brasileirao', 'campeonato brasileiro', 'serie a', 'serie b'],
  argentina: ['argentine', 'argentinian', 'liga profesional', 'primera nacional'],
  mexico: ['liga mx', 'liga de expansion', 'mexican'],
  usa: ['major league soccer', 'mls', 'usl championship'],
  japan: ['j1 league', 'j2 league', 'j3 league', 'japanese'],
  china: ['chinese super league', 'china league one'],
  europe: [
    'uefa champions league',
    'uefa europa',
    'uefa conference',
    'premier league',
    'la liga',
    'bundesliga',
    'serie a',
    'ligue 1',
    'eredivisie',
    'primeira liga',
    'slovak',
    'czech',
    'chance liga',
    'ukrainian',
    'azerbaijan',
  ],
};

const NON_MEN_SENIOR_MARKERS = [
  'women',
  'feminina',
  'feminino',
  'femenino',
  'femenil',
  'femminile',
  'frauen',
  'ladies',
  'vrouwen',
  'damer',
  'futsal',
  'beach soccer',
  'esports',
  'u17',
  'u18',
  'u19',
  'u20',
  'u21',
  'u23',
  'youth',
  'reserves',
  'reserve',
  'sub-20',
  'sub-23',
];

const CLUB_STOP_WORDS = new Set([
  'fc',
  'cf',
  'afc',
  'sc',
  'ac',
  'as',
  'ss',
  'ssc',
  'sv',
  'tsg',
  'vfb',
  'vfl',
  'fsv',
  'bsc',
  'bk',
  'fk',
  'sk',
  'ik',
  'if',
  'kv',
  'ud',
  'sd',
  'cd',
  'rcd',
  'ca',
  'ec',
  'se',
  'cr',
  'gd',
  'us',
  'ogc',
  'aj',
  'rc',
  'st',
  'club',
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'calcio',
  'sporting',
  'football',
  'soccer',
  '1',
  '04',
  '05',
  '07',
  '98',
  '99',
  '1899',
  '1904',
  '1907',
  '1909',
  '1913',
  '1919',
  '1929',
  '29',
]);

// Distinguishing modifiers that must NEVER mismatch between two clubs (e.g. Manchester City vs Manchester United)
const DISTINGUISHING_MODIFIERS = new Set([
  'united',
  'utd',
  'city',
  'town',
  'rovers',
  'wanderers',
  'wednesday',
  'athletic',
  'albion',
  'county',
  'palace',
  'forest',
  'hotspur',
  'villa',
  'real',
  'atletico',
  'inter',
  'olympique',
  'olympic',
  'dynamo',
  'lokomotiv',
  'cska',
  'spartak',
  'zenit',
  'union',
  'racing',
  'independiente',
  'nacional',
  'central',
  'nord',
  'sud',
  'ost',
  'west',
  'east',
  'north',
  'south',
  'b',
  'ii',
]);

export interface TeamLogoRecord {
  id: string;
  name: string;
  shortName: string;
  competitionCode: string;
  competitionName: string;
  country: string;
  logoUrl: string | null;
  logoSource: string | null;
}

export interface LeagueLogoStats {
  competitionCode: string;
  competitionName: string;
  country: string;
  total: number;
  withLogo: number;
  missing: number;
}

export interface MissingTeamItem {
  id: string;
  name: string;
  shortName: string;
  competitionCode: string;
  competitionName: string;
  country: string;
}

export interface MissingTeamsLeagueGroup {
  competitionCode: string;
  competitionName: string;
  country: string;
  totalTeams: number;
  withLogoCount: number;
  missingCount: number;
  teams: MissingTeamItem[];
}

export interface LogoStatusSummary {
  totalTeams: number;
  withLogo: number;
  missing: number;
  byLeague: LeagueLogoStats[];
  missingByLeague: MissingTeamsLeagueGroup[];
}

export interface FetchMissingLogosReport {
  before: {
    totalTeams: number;
    withLogo: number;
    missing: number;
    byLeague: LeagueLogoStats[];
  };
  after: {
    totalTeams: number;
    withLogo: number;
    missing: number;
    byLeague: LeagueLogoStats[];
  };
  updatedCount: number;
  updatedBySource: {
    footballDataOrg: number;
    theSportsDb: number;
  };
  apiCallsMade: {
    footballDataOrg: number;
    theSportsDb: number;
  };
  skippedReasons: string[];
  stillMissingTeams: MissingTeamItem[];
  partial: boolean;
  remainingMissingCount: number;
}

declare global {
  var __calibrallTeamLogoCache:
    | { map: Map<string, string>; loadedAt: number }
    | undefined;
}

const TEAM_LOGO_CACHE_TTL_MS = 60_000;

export function invalidateTeamLogoCache(): void {
  globalThis.__calibrallTeamLogoCache = undefined;
}

export function isStoredCrestUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/crests/')) return true;
  if (trimmed.startsWith('data:image/')) return true;
  if (trimmed.includes(`/storage/v1/object/public/${CRESTS_BUCKET}/`)) return true;
  return false;
}

export function normalizeCompetitionCodeForTeam(rawCode: string | null | undefined): string {
  const clean = String(rawCode || '').trim();
  if (!clean) return 'OTHER';
  const canon = getCanonicalCompetition(clean);
  if (canon) return canon.code;
  const upper = clean.toUpperCase();
  if (upper === 'N1') return 'DED';
  if (upper === 'P1') return 'PPL';
  if (upper === 'T1') return 'TSL';
  return upper;
}

export function normalizeClubComparisonText(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ø/gi, 'o')
    .replace(/æ/gi, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/ł/gi, 'l')
    .replace(/['’`´]/g, '')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripClubStopWords(norm: string): string {
  const tokens = norm.split(/\s+/).filter(Boolean);
  const filtered = tokens.filter((t) => !CLUB_STOP_WORDS.has(t));
  return (filtered.length > 0 ? filtered : tokens).join(' ');
}

function extractDistinguishingTokens(norm: string): Set<string> {
  const tokens = norm.split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (const t of tokens) {
    if (DISTINGUISHING_MODIFIERS.has(t)) {
      out.add(t === 'utd' ? 'united' : t);
    }
  }
  return out;
}

function containsNonSeniorMarker(text: string): boolean {
  const norm = normalizeClubComparisonText(text);
  const padded = ` ${norm} `;
  return NON_MEN_SENIOR_MARKERS.some((marker) => {
    const m = normalizeClubComparisonText(marker);
    return padded.includes(` ${m} `);
  });
}

function isSafeTeamId(teamId: string): boolean {
  return /^[a-zA-Z0-9_-]{2,120}$/.test(teamId);
}

function getCompetitionMeta(competitionCode: string): {
  code: string;
  name: string;
  country: string;
  aliases: string[];
} {
  const normCode = normalizeCompetitionCodeForTeam(competitionCode);
  const canon = getCanonicalCompetition(normCode);
  if (canon) {
    return {
      code: canon.code,
      name: canon.name,
      country: canon.country,
      aliases: canon.aliases || [],
    };
  }
  const byCode = Object.values(CANONICAL_COMPETITIONS_CATALOG).find(
    (c) => c.code.toUpperCase() === normCode.toUpperCase()
  );
  if (byCode) {
    return {
      code: byCode.code,
      name: byCode.name,
      country: byCode.country,
      aliases: byCode.aliases || [],
    };
  }
  return {
    code: normCode,
    name: normCode,
    country: 'World',
    aliases: [],
  };
}

/**
 * Verifies a TheSportsDB search result against a team's canonical name, aliases, country, and league
 * so a wrong club (wrong country, wrong league, youth/women squad, or partial homonym) is never assigned.
 */
export function verifyTheSportsDbMatch(
  team: {
    canonicalId: string;
    canonicalName: string;
    shortName?: string;
    aliases?: string[];
    competitionCode: string;
  },
  candidate: any,
  expectedCompetition?: {
    code: string;
    name: string;
    country: string;
    aliases?: string[];
  }
): { matched: boolean; score: number; reason: string } {
  if (!candidate || typeof candidate !== 'object') {
    return { matched: false, score: 0, reason: 'Empty candidate' };
  }

  const badge = typeof candidate.strBadge === 'string' ? candidate.strBadge.trim() : '';
  if (!badge || !badge.startsWith('http')) {
    return { matched: false, score: 0, reason: 'Missing strBadge' };
  }

  const sport = String(candidate.strSport || '').trim().toLowerCase();
  if (sport !== 'soccer') {
    return { matched: false, score: 0, reason: `Sport mismatch (${candidate.strSport})` };
  }

  const candTeamName = String(candidate.strTeam || '').trim();
  if (!candTeamName) {
    return { matched: false, score: 0, reason: 'Missing strTeam' };
  }

  const compMeta = expectedCompetition || getCompetitionMeta(team.competitionCode);
  const expectedCountryKey = compMeta.country.trim().toLowerCase();
  const candCountryNorm = normalizeClubComparisonText(candidate.strCountry);
  const allowedCountries = COUNTRY_ALIASES[expectedCountryKey] || [normalizeClubComparisonText(compMeta.country)];
  const countryMatches =
    expectedCountryKey === 'world' ||
    allowedCountries.some((c) => normalizeClubComparisonText(c) === candCountryNorm);

  if (!countryMatches) {
    return {
      matched: false,
      score: 0,
      reason: `Country mismatch: expected ${compMeta.country}, got ${candidate.strCountry || 'none'}`,
    };
  }

  // Reject youth / reserve / women / futsal teams unless target itself carries that marker
  const teamHasMarker = containsNonSeniorMarker(team.canonicalName);
  const candHasMarker = containsNonSeniorMarker(candTeamName);
  if (candHasMarker && !teamHasMarker) {
    return {
      matched: false,
      score: 0,
      reason: `Non-senior/women marker mismatch (${candTeamName})`,
    };
  }
  // Reject "Team B" / "Team II" unless canonical name has B/II
  const teamNormFull = normalizeClubComparisonText(team.canonicalName);
  const candNormFull = normalizeClubComparisonText(candTeamName);
  const teamTokensFull = teamNormFull.split(/\s+/);
  const candTokensFull = candNormFull.split(/\s+/);
  const teamIsB = teamTokensFull.includes('b') || teamTokensFull.includes('ii');
  const candIsB = candTokensFull.includes('b') || candTokensFull.includes('ii');
  if (candIsB && !teamIsB) {
    return {
      matched: false,
      score: 0,
      reason: `Reserve/B squad mismatch (${candTeamName})`,
    };
  }

  // League verification across candidate's primary & secondary leagues
  const candLeaguesRaw = [
    candidate.strLeague,
    candidate.strLeague2,
    candidate.strLeague3,
    candidate.strLeague4,
    candidate.strLeague5,
    candidate.strLeague6,
    candidate.strLeague7,
  ]
    .filter((x) => typeof x === 'string' && x.trim().length > 0)
    .map((x) => normalizeClubComparisonText(x));

  const exactLeaguePatterns = [
    compMeta.name,
    ...(compMeta.aliases || []),
    ...(COMPETITIONS_SPORTSDB_LEAGUE_NAMES[compMeta.code.toUpperCase()] || []),
  ]
    .map((x) => normalizeClubComparisonText(x))
    .filter(Boolean);

  const exactLeagueMatch = candLeaguesRaw.some((cl) =>
    exactLeaguePatterns.some((pat) => cl === pat || cl.includes(pat) || pat.includes(cl))
  );

  const domesticHints = COUNTRY_DOMESTIC_LEAGUE_HINTS[expectedCountryKey] || [];
  const domesticLeagueMatch = candLeaguesRaw.some((cl) =>
    domesticHints.some((hint) => cl.includes(normalizeClubComparisonText(hint)))
  );

  if (!exactLeagueMatch && !domesticLeagueMatch) {
    return {
      matched: false,
      score: 0,
      reason: `League mismatch: expected ${compMeta.name}, got [${candLeaguesRaw.join(', ')}]`,
    };
  }

  // Name verification across canonical name, shortName, aliases vs strTeam, strTeamAlternate, strTeamShort
  const targetNamesRaw = [
    team.canonicalName,
    team.shortName || '',
    ...(team.aliases || []),
  ].filter((x) => typeof x === 'string' && x.trim().length > 1 && !x.trim().startsWith('team_'));

  const candAlternates = String(candidate.strTeamAlternate || '')
    .split(/[,;/|]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const candNamesRaw = [
    candTeamName,
    ...candAlternates,
    typeof candidate.strTeamShort === 'string' ? candidate.strTeamShort.trim() : '',
  ].filter((x) => x.length > 1);

  let bestNameScore = 0;
  let matchedBy = '';

  const targetDist = extractDistinguishingTokens(teamNormFull);
  const candDist = extractDistinguishingTokens(candNormFull);
  // Check if two distinguishing tokens clash (e.g. Manchester United vs Manchester City, Real Madrid vs Real Sociedad)
  if (targetDist.size > 0 && candDist.size > 0) {
    for (const td of Array.from(targetDist)) {
      if (!candDist.has(td)) {
        // E.g. target has "united", candidate has "city" -> check if target has ANY non-overlap with candidate's modifiers
        const hasOtherConflictingModifier = Array.from(candDist).some((cd) => !targetDist.has(cd));
        if (hasOtherConflictingModifier) {
          return {
            matched: false,
            score: 0,
            reason: `Distinguishing club modifier clash (${team.canonicalName} vs ${candTeamName})`,
          };
        }
      }
    }
  }

  for (const tRaw of targetNamesRaw) {
    const tNorm = normalizeClubComparisonText(tRaw);
    const tStripped = stripClubStopWords(tNorm);
    if (!tStripped || tStripped.length < 2) continue;

    for (const cRaw of candNamesRaw) {
      const cNorm = normalizeClubComparisonText(cRaw);
      const cStripped = stripClubStopWords(cNorm);
      if (!cStripped || cStripped.length < 2) continue;

      if (tNorm === cNorm) {
        bestNameScore = Math.max(bestNameScore, 100);
        matchedBy = `exact(${tRaw}==${cRaw})`;
        continue;
      }
      if (tStripped === cStripped) {
        bestNameScore = Math.max(bestNameScore, 95);
        matchedBy = `stripped(${tStripped})`;
        continue;
      }

      // Skip ambiguous short abbreviations (<= 3 chars like 'AFC', 'PSG', 'OM') unless matched on full strTeamShort with exact league
      if (tStripped.length <= 3 || cStripped.length <= 3) {
        continue;
      }

      const tTokens = tStripped.split(/\s+/).filter((w) => w.length > 1);
      const cTokens = cStripped.split(/\s+/).filter((w) => w.length > 1);
      if (tTokens.length === 0 || cTokens.length === 0) continue;

      const tSet = new Set(tTokens);
      const cSet = new Set(cTokens);
      let overlap = 0;
      for (const tok of Array.from(tSet)) {
        if (cSet.has(tok)) overlap++;
      }

      const unionSize = new Set([...tTokens, ...cTokens]).size;
      const jaccard = unionSize > 0 ? overlap / unionSize : 0;

      // Require every token of the shorter name when token counts are >= 2 and jaccard >= 0.67
      const allShorterPresent =
        Math.min(tSet.size, cSet.size) >= 2 &&
        overlap === Math.min(tSet.size, cSet.size) &&
        jaccard >= 0.66;

      if (jaccard >= 0.8 || allShorterPresent) {
        // Ensure no critical non-overlapping modifier
        if (
          (targetDist.size > 0 && !Array.from(targetDist).every((d) => candTokensFull.includes(d) || (d === 'united' && candTokensFull.includes('utd')))) ||
          (candDist.size > 0 && !Array.from(candDist).every((d) => teamTokensFull.includes(d) || (d === 'united' && teamTokensFull.includes('utd'))))
        ) {
          continue;
        }
        const tokScore = Math.round(70 + jaccard * 20);
        if (tokScore > bestNameScore) {
          bestNameScore = tokScore;
          matchedBy = `tokens(${tStripped}~${cStripped})`;
        }
        continue;
      }

      // Safe initial+club expansion when country & league already match (e.g. "A. Klagenfurt" -> "SK Austria Klagenfurt")
      const tRawTokens = tNorm.split(/\s+/).filter(Boolean);
      if (tRawTokens.length === 2 && tRawTokens[0].length === 1 && tRawTokens[1].length >= 4) {
        const initChar = tRawTokens[0];
        const mainWord = tRawTokens[1];
        const hasMain = cTokens.includes(mainWord);
        const hasInitWord = cTokens.some((ct) => ct !== mainWord && ct.startsWith(initChar));
        if (hasMain && hasInitWord && cTokens.length <= 3) {
          if (86 > bestNameScore) {
            bestNameScore = 86;
            matchedBy = `initial(${tNorm}~${cStripped})`;
          }
        }
      }

      // Standard football prefix expansion (Atl. -> Atletico, Dep. -> Deportivo, Ind. -> Independiente, St. -> Saint)
      const expandPrefix = (s: string) =>
        s
          .replace(/^atl\s+/, 'atletico ')
          .replace(/^dep\s+/, 'deportivo ')
          .replace(/^ind\s+/, 'independiente ')
          .replace(/^st\s+/, 'saint ')
          .replace(/^sp\s+/, 'sporting ');
      const tExp = stripClubStopWords(expandPrefix(tNorm));
      const cExp = stripClubStopWords(expandPrefix(cNorm));
      if (tExp === cExp && tExp.length >= 4 && 90 > bestNameScore) {
        bestNameScore = 90;
        matchedBy = `expanded(${tExp})`;
      }
    }
  }

  if (bestNameScore < 75) {
    return {
      matched: false,
      score: bestNameScore,
      reason: `Name mismatch: "${team.canonicalName}" vs "${candTeamName}"`,
    };
  }

  const finalScore = bestNameScore + (exactLeagueMatch ? 15 : 5);
  return {
    matched: true,
    score: finalScore,
    reason: `Verified (${matchedBy}; ${exactLeagueMatch ? 'exact league' : 'domestic league'}; ${candidate.strCountry})`,
  };
}

function isPrivateOrForbiddenIp(ip: string): boolean {
  const clean = ip.toLowerCase().trim();
  if (!clean) return true;

  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrForbiddenIp(clean.slice('::ffff:'.length));
    }
    return false;
  }

  return true;
}

export async function validateSafeExternalImageUrl(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Image URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Private or internal hostnames are not permitted.' };
  }

  if (net.isIP(host)) {
    if (isPrivateOrForbiddenIp(host)) {
      return { ok: false, error: 'Private or loopback IP addresses are not permitted.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isPrivateOrForbiddenIp(rec.address)) {
        return { ok: false, error: 'Resolved host IP is private or loopback.' };
      }
    }
  } catch {
    return { ok: false, error: 'Unable to resolve external image hostname.' };
  }

  return { ok: true, url: parsed };
}

async function downloadVerifiedExternalImage(rawUrl: string): Promise<Buffer> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    const check = await validateSafeExternalImageUrl(currentUrl);
    if (!check.ok) {
      throw new Error(check.error);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Calibrall/2.0 (crest fetcher)',
          Accept: 'image/webp,image/png,image/jpeg,image/svg+xml,image/*;q=0.8',
        },
        cache: 'no-store',
      });
      clearTimeout(timeoutId);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`Redirect HTTP ${res.status} missing location header.`);
        currentUrl = new URL(loc, check.url).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`Image fetch returned HTTP ${res.status}.`);
      }

      const contentLength = Number(res.headers.get('content-length') || '0');
      if (contentLength > MAX_REMOTE_IMAGE_BYTES) {
        throw new Error('Remote image exceeds 5 MB limit.');
      }

      const arrBuf = await res.arrayBuffer();
      if (arrBuf.byteLength === 0) {
        throw new Error('Remote image response was empty.');
      }
      if (arrBuf.byteLength > MAX_REMOTE_IMAGE_BYTES) {
        throw new Error('Remote image exceeds 5 MB limit.');
      }

      return Buffer.from(arrBuf);
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        throw new Error('Timed out downloading external image.');
      }
      throw err;
    }
  }

  throw new Error('Too many redirects while downloading image.');
}

let bucketChecked = false;
async function ensureCrestsBucketExists(): Promise<void> {
  if (bucketChecked) return;
  const serviceClient = getSupabaseServiceClient();
  if (!serviceClient) return;

  const { data: existing, error: getErr } = await serviceClient.storage.getBucket(CRESTS_BUCKET);
  if (existing && !getErr) {
    bucketChecked = true;
    return;
  }

  const { error: createErr } = await serviceClient.storage.createBucket(CRESTS_BUCKET, {
    public: true,
    fileSizeLimit: MAX_STORED_BYTES,
    allowedMimeTypes: ['image/webp', 'image/png', 'image/jpeg'],
  });
  if (createErr && !String(createErr.message || '').toLowerCase().includes('already exists')) {
    throw new Error(`Failed to provision '${CRESTS_BUCKET}' storage bucket: ${createErr.message}`);
  }
  bucketChecked = true;
}

export async function resizeAndStoreTeamLogo(params: {
  teamId: string;
  imageBuffer: Buffer;
  logoSource: string;
}): Promise<{ logoUrl: string; byteSize: number; storageType: 'supabase' | 'local' }> {
  const safeId = params.teamId.trim();
  if (!isSafeTeamId(safeId)) {
    throw new Error('Invalid team ID.');
  }
  if (!Buffer.isBuffer(params.imageBuffer) || params.imageBuffer.length === 0) {
    throw new Error('Uploaded image is empty.');
  }
  if (params.imageBuffer.length > MAX_REMOTE_IMAGE_BYTES) {
    throw new Error('Image exceeds maximum allowed input size.');
  }

  // Decode & verify genuine raster/vector image via sharp and resize to <= 128px small WebP
  const image = sharp(params.imageBuffer, {
    limitInputPixels: 25_000_000,
    density: 180,
  });
  const meta = await image.metadata();
  if (!meta.format) {
    throw new Error('Unsupported or invalid image format.');
  }

  const webpBuffer = await image
    .rotate()
    .resize({
      width: TARGET_MAX_PX,
      height: TARGET_MAX_PX,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({
      quality: 82,
      alphaQuality: 90,
      effort: 4,
    })
    .toBuffer();

  if (webpBuffer.length === 0 || webpBuffer.length > MAX_STORED_BYTES) {
    throw new Error(`Processed crest size (${webpBuffer.length} bytes) outside valid bounds.`);
  }

  const fileName = `${safeId}.webp`;
  const serviceClient = getSupabaseServiceClient();
  const nowIso = new Date().toISOString();
  let publicUrl = '';
  let storageType: 'supabase' | 'local' = 'local';

  if (serviceClient) {
    await ensureCrestsBucketExists();
    const { error: uploadErr } = await serviceClient.storage
      .from(CRESTS_BUCKET)
      .upload(fileName, webpBuffer, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: true,
      });

    if (uploadErr) {
      throw new Error(`Failed uploading crest to Supabase Storage: ${uploadErr.message}`);
    }

    const { data: pub } = serviceClient.storage.from(CRESTS_BUCKET).getPublicUrl(fileName);
    publicUrl = pub?.publicUrl || '';
    if (!publicUrl) {
      throw new Error('Supabase Storage did not return a public crest URL.');
    }
    storageType = 'supabase';
  } else {
    if (isProductionRuntime()) {
      throw new Error('Supabase service role client is required to store team crests in production.');
    }
    const crestsDir = path.resolve(process.cwd(), 'public', CRESTS_BUCKET);
    await fs.mkdir(crestsDir, { recursive: true });
    const targetPath = path.resolve(crestsDir, fileName);
    if (!targetPath.startsWith(crestsDir + path.sep)) {
      throw new Error('Resolved storage path escapes crests directory.');
    }
    await fs.writeFile(targetPath, webpBuffer);
    publicUrl = `/${CRESTS_BUCKET}/${fileName}`;
    storageType = 'local';
  }

  const dbClient = serviceClient || supabase;
  if (isSupabaseConfigured && dbClient) {
    const { error: updateErr } = await dbClient
      .from('teams')
      .update({
        logo_url: publicUrl,
        logo_source: params.logoSource,
        updated_at: nowIso,
      })
      .eq('id', safeId);

    if (updateErr) {
      throw new Error(`Failed updating teams.logo_url: ${updateErr.message}`);
    }
  }

  invalidateTeamLogoCache();
  return {
    logoUrl: publicUrl,
    byteSize: webpBuffer.length,
    storageType,
  };
}

export async function saveTeamLogoFromUrl(params: {
  teamId: string;
  imageUrl: string;
  logoSource?: string;
}): Promise<{ logoUrl: string; byteSize: number; storageType: 'supabase' | 'local' }> {
  await ensureCanonicalTeamsInDatabase();
  const team = await getTeamByIdFromDatabase(params.teamId);
  if (!team) {
    throw new Error(`Team '${params.teamId}' not found.`);
  }
  const buffer = await downloadVerifiedExternalImage(params.imageUrl);
  return resizeAndStoreTeamLogo({
    teamId: team.id,
    imageBuffer: buffer,
    logoSource: params.logoSource || 'admin_url',
  });
}

export async function saveTeamLogoFromFile(params: {
  teamId: string;
  buffer: Buffer;
  mimeType: string;
  logoSource?: string;
}): Promise<{ logoUrl: string; byteSize: number; storageType: 'supabase' | 'local' }> {
  await ensureCanonicalTeamsInDatabase();
  const team = await getTeamByIdFromDatabase(params.teamId);
  if (!team) {
    throw new Error(`Team '${params.teamId}' not found.`);
  }
  if (params.buffer.length === 0 || params.buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Uploaded file must be between 1 byte and 2 MB.');
  }
  const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml', 'image/gif'];
  const cleanMime = String(params.mimeType || '').toLowerCase().split(';')[0].trim();
  if (cleanMime && !allowedMimes.includes(cleanMime)) {
    throw new Error(`Unsupported file type '${cleanMime}'. Use PNG, WebP, JPEG, or SVG.`);
  }
  return resizeAndStoreTeamLogo({
    teamId: team.id,
    imageBuffer: params.buffer,
    logoSource: params.logoSource || 'admin_upload',
  });
}

async function getTeamByIdFromDatabase(teamId: string): Promise<{ id: string; name: string } | null> {
  const client = getSupabaseServiceClient() || supabase;
  if (!isSupabaseConfigured || !client) return null;
  const { data, error } = await client
    .from('teams')
    .select('id, name')
    .eq('id', teamId)
    .limit(1);
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return { id: String(data[0].id), name: String(data[0].name) };
}

/**
 * Ensures all canonical football clubs exist in the `teams` table without touching
 * existing logo_url, logo_source, ratings, or sample_matches.
 */
export async function ensureCanonicalTeamsInDatabase(): Promise<{ inserted: number; totalCanonical: number }> {
  const client = getSupabaseServiceClient() || supabase;
  if (!isSupabaseConfigured || !client) {
    return { inserted: 0, totalCanonical: Object.keys(CANONICAL_TEAMS).length };
  }

  const existingIds = new Set<string>();
  const { data: existingRows } = await fetchAllRows((from, to) =>
    client
      .from('teams')
      .select('id')
      .order('id', { ascending: true })
      .range(from, to)
  );

  for (const r of existingRows || []) {
    if (r?.id) existingIds.add(String(r.id));
  }

  const nowIso = new Date().toISOString();
  const missingRows: Record<string, any>[] = [];

  for (const t of Object.values(CANONICAL_TEAMS)) {
    if (existingIds.has(t.canonicalId)) continue;
    const normCode = normalizeCompetitionCodeForTeam(t.competitionCode);
    missingRows.push({
      id: t.canonicalId,
      name: t.canonicalName,
      short_name: t.shortName,
      tla: t.tla || null,
      competition_code: normCode,
      crest_url: null,
      logo_url: null,
      logo_source: null,
      updated_at: nowIso,
    });
  }

  let inserted = 0;
  for (const batch of chunkArray(missingRows, 400)) {
    const { error } = await client.from('teams').upsert(batch, { onConflict: 'id' });
    if (error) {
      throw new Error(`Failed seeding canonical teams: ${error.message}`);
    }
    inserted += batch.length;
  }

  return { inserted, totalCanonical: Object.keys(CANONICAL_TEAMS).length };
}

async function fetchAllTeamRows(): Promise<TeamLogoRecord[]> {
  await ensureCanonicalTeamsInDatabase();
  const client = getSupabaseServiceClient() || supabase;
  if (!isSupabaseConfigured || !client) {
    return [];
  }

  const { data: rows, error } = await fetchAllRows((from, to) =>
    client
      .from('teams')
      .select('id, name, short_name, competition_code, logo_url, logo_source')
      .order('id', { ascending: true })
      .range(from, to)
  );

  if (error) {
    throw new Error(`Failed reading teams table: ${error.message}`);
  }

  return (rows || []).map((r: any) => {
    const compCode = normalizeCompetitionCodeForTeam(r.competition_code);
    const meta = getCompetitionMeta(compCode);
    const rawLogo = typeof r.logo_url === 'string' && r.logo_url.trim() ? r.logo_url.trim() : null;
    const validStoredLogo = rawLogo && isStoredCrestUrl(rawLogo) ? rawLogo : null;

    return {
      id: String(r.id),
      name: String(r.name || r.id),
      shortName: String(r.short_name || r.name || r.id),
      competitionCode: compCode,
      competitionName: meta.name,
      country: meta.country,
      logoUrl: validStoredLogo,
      logoSource: typeof r.logo_source === 'string' && r.logo_source.trim() ? r.logo_source.trim() : null,
    };
  });
}

export async function getTeamLogoUrlMap(): Promise<Map<string, string>> {
  const cached = globalThis.__calibrallTeamLogoCache;
  if (cached && Date.now() - cached.loadedAt < TEAM_LOGO_CACHE_TTL_MS) {
    return cached.map;
  }

  const map = new Map<string, string>();
  if (!isSupabaseConfigured) return map;

  try {
    const client = getSupabaseServiceClient() || supabase;
    if (!client) return map;

    const { data: rows, error } = await fetchAllRows((from, to) =>
      client
        .from('teams')
        .select('id, logo_url')
        .not('logo_url', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (!error && Array.isArray(rows)) {
      for (const r of rows) {
        const id = String(r?.id || '').trim();
        const url = typeof r?.logo_url === 'string' ? r.logo_url.trim() : '';
        if (id && isStoredCrestUrl(url)) {
          map.set(id, url);
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }

  globalThis.__calibrallTeamLogoCache = { map, loadedAt: Date.now() };
  return map;
}

export async function getTeamsLogoSummaryAndMissing(): Promise<LogoStatusSummary> {
  const teams = await fetchAllTeamRows();
  return summarizeTeamLogos(teams);
}

function summarizeTeamLogos(teams: TeamLogoRecord[]): LogoStatusSummary {
  const leagueMap = new Map<
    string,
    {
      competitionCode: string;
      competitionName: string;
      country: string;
      total: number;
      withLogo: number;
      missingTeams: MissingTeamItem[];
    }
  >();

  let withLogo = 0;

  for (const t of teams) {
    if (!leagueMap.has(t.competitionCode)) {
      leagueMap.set(t.competitionCode, {
        competitionCode: t.competitionCode,
        competitionName: t.competitionName,
        country: t.country,
        total: 0,
        withLogo: 0,
        missingTeams: [],
      });
    }
    const bucket = leagueMap.get(t.competitionCode)!;
    bucket.total++;
    if (t.logoUrl) {
      withLogo++;
      bucket.withLogo++;
    } else {
      bucket.missingTeams.push({
        id: t.id,
        name: t.name,
        shortName: t.shortName,
        competitionCode: t.competitionCode,
        competitionName: t.competitionName,
        country: t.country,
      });
    }
  }

  const byLeague: LeagueLogoStats[] = Array.from(leagueMap.values())
    .map((b) => ({
      competitionCode: b.competitionCode,
      competitionName: b.competitionName,
      country: b.country,
      total: b.total,
      withLogo: b.withLogo,
      missing: b.missingTeams.length,
    }))
    .sort((a, b) => a.competitionName.localeCompare(b.competitionName));

  const missingByLeague: MissingTeamsLeagueGroup[] = Array.from(leagueMap.values())
    .filter((b) => b.missingTeams.length > 0)
    .map((b) => ({
      competitionCode: b.competitionCode,
      competitionName: b.competitionName,
      country: b.country,
      totalTeams: b.total,
      withLogoCount: b.withLogo,
      missingCount: b.missingTeams.length,
      teams: b.missingTeams.sort((x, y) => x.name.localeCompare(y.name)),
    }))
    .sort((a, b) => a.competitionName.localeCompare(b.competitionName));

  return {
    totalTeams: teams.length,
    withLogo,
    missing: teams.length - withLogo,
    byLeague,
    missingByLeague,
  };
}

function matchFootballDataTeamToCanonical(
  fdTeam: any,
  candidatePool: Array<{ row: TeamLogoRecord; canon?: CanonicalTeam }>
): TeamLogoRecord | null {
  const fdId = fdTeam?.id !== undefined && fdTeam?.id !== null ? String(fdTeam.id).trim() : '';
  const fdNames = [fdTeam?.name, fdTeam?.shortName, fdTeam?.tla]
    .filter((x) => typeof x === 'string' && x.trim().length > 1)
    .map((x) => stripClubStopWords(normalizeClubComparisonText(x)));

  let best: { row: TeamLogoRecord; score: number } | null = null;

  for (const item of candidatePool) {
    const names = [
      item.row.name,
      item.row.shortName,
      ...(item.canon?.aliases || []),
    ]
      .filter((x) => typeof x === 'string' && x.trim().length > 1)
      .map((x) => stripClubStopWords(normalizeClubComparisonText(x)));

    const nameOverlap = fdNames.some((fn) => names.some((tn) => fn === tn));
    const providerIdMatches = Boolean(fdId && item.canon?.providerIds?.footballDataOrg === fdId);

    // Never trust providerId alone when name clashes (guards against duplicate legacy IDs like 98/112/676)
    if (providerIdMatches && nameOverlap) {
      return item.row;
    }

    if (nameOverlap) {
      const score = 95;
      if (!best || score > best.score) {
        best = { row: item.row, score };
      }
      continue;
    }

    // Check token-level match when exact stripped doesn't hit
    for (const fn of fdNames) {
      if (fn.length <= 3) continue;
      const fTokens = new Set(fn.split(/\s+/).filter((t) => t.length > 1));
      for (const tn of names) {
        if (tn.length <= 3) continue;
        const tTokens = new Set(tn.split(/\s+/).filter((t) => t.length > 1));
        let overlap = 0;
        for (const tok of Array.from(fTokens)) {
          if (tTokens.has(tok)) overlap++;
        }
        const unionSize = new Set([...Array.from(fTokens), ...Array.from(tTokens)]).size;
        const jaccard = unionSize > 0 ? overlap / unionSize : 0;
        if (jaccard >= 0.8 && (!best || jaccard * 100 > best.score)) {
          best = { row: item.row, score: Math.round(jaccard * 100) };
        }
      }
    }
  }

  return best ? best.row : null;
}

function buildSearchQueriesForTeam(row: TeamLogoRecord, canon?: CanonicalTeam): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (val: string | undefined) => {
    if (!val) return;
    const clean = val.trim();
    if (clean.length < 3 || clean.startsWith('team_')) return;
    if (/^the\s+/i.test(clean)) return; // Skip fan nicknames like "the dons"
    const key = normalizeClubComparisonText(clean);
    if (!key || key.length < 3) return;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(clean);
    }
  };

  pushUnique(row.name);

  // Strip club affixes for cleaner search query
  const stripped = row.name
    .replace(/^\d+\.\s*(FC|FSV|BVB)\s+/i, '')
    .replace(/\b(FC|CF|AFC|SC|BSC|SV|FK|SK|BK|IK|IF|KV|AC|AS|SS|SSC)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  pushUnique(stripped);

  // If abbreviated "A. Klagenfurt", also try the main town/club word "Klagenfurt"
  const abbrMatch = row.name.match(/^[A-Z]\.\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]{3,})$/);
  if (abbrMatch && abbrMatch[1]) {
    pushUnique(abbrMatch[1].trim());
  }

  pushUnique(row.shortName);
  if (canon) {
    for (const alias of canon.aliases || []) {
      if (alias.length >= 4 && !/^[a-z]{2,4}$/i.test(alias)) {
        pushUnique(alias);
      }
      if (candidates.length >= 3) break;
    }
  }

  return candidates.slice(0, 2);
}

/**
 * Fetches missing team logos:
 * 1) Football-Data.org /v4/competitions/{code}/teams crest fields (when FOOTBALL_DATA_API_KEY is set)
 * 2) TheSportsDB search_all_teams + searchteams.php by canonical name and aliases with strict
 *    (name + country + league) verification
 * Downloads each crest once, resizes to <= 128px WebP, stores in Supabase Storage 'crests' bucket
 * (or public/crests/ in local dev), and updates teams.logo_url & teams.logo_source.
 */
export async function fetchMissingTeamLogos(options?: {
  limit?: number;
  timeBudgetMs?: number;
  competitions?: string[];
  skipLeagueBatch?: boolean;
}): Promise<FetchMissingLogosReport> {
  const startedAt = Date.now();
  const timeBudgetMs = options?.timeBudgetMs ?? 0; // 0 = no timeout budget (CLI full run)
  const limit = options?.limit && options.limit > 0 ? options.limit : Infinity;

  const isBudgetExceeded = () =>
    timeBudgetMs > 0 && Date.now() - startedAt >= timeBudgetMs;

  const initialTeams = await fetchAllTeamRows();
  const beforeSummary = summarizeTeamLogos(initialTeams);

  const compFilter = options?.competitions
    ? new Set(options.competitions.map((c) => normalizeCompetitionCodeForTeam(c)))
    : null;

  const missingMap = new Map<string, TeamLogoRecord>();
  for (const t of initialTeams) {
    if (t.logoUrl) continue;
    if (compFilter && !compFilter.has(t.competitionCode)) continue;
    missingMap.set(t.id, t);
  }

  let updatedFootballData = 0;
  let updatedSportsDb = 0;
  let fdCalls = 0;
  let tsdbCalls = 0;
  const skippedReasons: string[] = [];

  // -------------------------------------------------------------------------
  // STEP 1: Football-Data.org crest fields (teams in its competitions)
  // -------------------------------------------------------------------------
  const fdApiKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
  if (fdApiKey && missingMap.size > 0 && !isBudgetExceeded()) {
    let lastFdCall = 0;
    const fdMinIntervalMs = 6100;

    for (const fdCode of FOOTBALL_DATA_ORG_COMPETITIONS) {
      if (isBudgetExceeded() || updatedFootballData + updatedSportsDb >= limit) break;

      const internalCompCode = fdCode;
      const missingInComp = Array.from(missingMap.values()).filter(
        (t) => fdCode === 'CL' || t.competitionCode === internalCompCode
      );
      if (missingInComp.length === 0) continue;

      const elapsed = Date.now() - lastFdCall;
      if (lastFdCall > 0 && elapsed < fdMinIntervalMs) {
        await new Promise((r) => setTimeout(r, fdMinIntervalMs - elapsed));
      }
      lastFdCall = Date.now();
      fdCalls++;

      const url = `https://api.football-data.org/v4/competitions/${fdCode}/teams`;
      const res = await loggedProviderFetch('football-data', url, {
        leagueCode: fdCode,
        syncMode: 'logos',
        timeoutMs: 12_000,
        headers: {
          'X-Auth-Token': fdApiKey,
          'User-Agent': 'Calibrall/2.0 (crest sync)',
        },
      });

      if (!res.ok || !Array.isArray(res.json?.teams)) {
        skippedReasons.push(`football-data.org ${fdCode}: ${res.error || 'No teams array returned'}`);
        continue;
      }

      const pool = missingInComp.map((row) => ({
        row,
        canon: CANONICAL_TEAMS[row.id],
      }));

      for (const fdTeam of res.json.teams) {
        if (updatedFootballData + updatedSportsDb >= limit || isBudgetExceeded()) break;
        const crestUrl = typeof fdTeam?.crest === 'string' ? fdTeam.crest.trim() : '';
        if (!crestUrl || !crestUrl.startsWith('http')) continue;

        const matchedRow = matchFootballDataTeamToCanonical(fdTeam, pool);
        if (!matchedRow || !missingMap.has(matchedRow.id)) continue;

        try {
          const imgBuf = await downloadVerifiedExternalImage(crestUrl);
          await resizeAndStoreTeamLogo({
            teamId: matchedRow.id,
            imageBuffer: imgBuf,
            logoSource: 'football-data.org',
          });
          missingMap.delete(matchedRow.id);
          updatedFootballData++;
        } catch (err: any) {
          skippedReasons.push(`fd ${matchedRow.id}: ${err?.message || 'download failed'}`);
        }
      }
    }
  } else if (!fdApiKey) {
    skippedReasons.push('FOOTBALL_DATA_API_KEY not set; skipped football-data.org API and used TheSportsDB.');
  }

  // -------------------------------------------------------------------------
  // STEP 2: TheSportsDB verified lookup (league batch + per-team alias search)
  // -------------------------------------------------------------------------
  if (missingMap.size > 0 && updatedFootballData + updatedSportsDb < limit && !isBudgetExceeded()) {
    const tsdbKey = process.env.THESPORTSDB_API_KEY?.trim() || '123';
    let lastTsdbCall = 0;
    const tsdbMinIntervalMs = 2080; // Stay safely under TheSportsDB 30 req/min Cloudflare limit
    const queryCache = new Map<string, any[]>();

    const rateLimitedTsdbFetch = async (url: string, leagueCode: string): Promise<any | null> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (isBudgetExceeded()) return null;
        const elapsed = Date.now() - lastTsdbCall;
        if (lastTsdbCall > 0 && elapsed < tsdbMinIntervalMs) {
          await new Promise((r) => setTimeout(r, tsdbMinIntervalMs - elapsed));
        }
        lastTsdbCall = Date.now();
        tsdbCalls++;

        const res = await loggedProviderFetch('thesportsdb', url, {
          leagueCode,
          syncMode: 'logos',
          timeoutMs: 12_000,
          headers: {
            'User-Agent': 'Calibrall/2.0 (crest sync)',
          },
        });

        if (res.status === 429) {
          const retryRaw = res.quotaHeaders?.['retry-after'];
          const retrySec = retryRaw ? parseInt(retryRaw, 10) : NaN;
          const waitMs = Math.min(Math.max(Number.isFinite(retrySec) ? retrySec : 65, 5), 120) * 1000 + 1500;
          if (timeBudgetMs > 0 && Date.now() - startedAt + waitMs >= timeBudgetMs) {
            return null;
          }
          await new Promise((r) => setTimeout(r, waitMs));
          lastTsdbCall = Date.now();
          continue;
        }

        return res.ok ? res.json : null;
      }
      return null;
    };

    // 2a. Fast league-level batch check (1 request per league with missing teams)
    if (!options?.skipLeagueBatch) {
      const leaguesWithMissing = new Set(Array.from(missingMap.values()).map((t) => t.competitionCode));
      for (const compCode of Array.from(leaguesWithMissing)) {
        if (updatedFootballData + updatedSportsDb >= limit || isBudgetExceeded()) break;
        const leagueNames = COMPETITIONS_SPORTSDB_LEAGUE_NAMES[compCode];
        if (!leagueNames || leagueNames.length === 0) continue;

        const leagueUrl = `https://www.thesportsdb.com/api/v1/json/${tsdbKey}/search_all_teams.php?l=${encodeURIComponent(leagueNames[0])}`;
        const data = await rateLimitedTsdbFetch(leagueUrl, compCode);
        const leagueTeams: any[] = Array.isArray(data?.teams) ? data.teams : [];
        if (leagueTeams.length === 0) continue;

        const compMeta = getCompetitionMeta(compCode);
        const pendingForLeague = Array.from(missingMap.values()).filter(
          (t) => t.competitionCode === compCode
        );

        for (const teamRow of pendingForLeague) {
          if (updatedFootballData + updatedSportsDb >= limit || isBudgetExceeded()) break;
          if (!missingMap.has(teamRow.id)) continue;

          const canon = CANONICAL_TEAMS[teamRow.id];
          let bestCand: { cand: any; score: number } | null = null;
          for (const cand of leagueTeams) {
            const check = verifyTheSportsDbMatch(
              {
                canonicalId: teamRow.id,
                canonicalName: teamRow.name,
                shortName: teamRow.shortName,
                aliases: canon?.aliases || [],
                competitionCode: teamRow.competitionCode,
              },
              cand,
              compMeta
            );
            if (check.matched && (!bestCand || check.score > bestCand.score)) {
              bestCand = { cand, score: check.score };
            }
          }

          if (bestCand) {
            const badgeUrl = String(bestCand.cand.strBadge).trim();
            try {
              const imgBuf = await downloadVerifiedExternalImage(badgeUrl);
              await resizeAndStoreTeamLogo({
                teamId: teamRow.id,
                imageBuffer: imgBuf,
                logoSource: 'thesportsdb',
              });
              missingMap.delete(teamRow.id);
              updatedSportsDb++;
            } catch (err: any) {
              skippedReasons.push(`tsdb-batch ${teamRow.id}: ${err?.message || 'download failed'}`);
            }
          }
        }
      }
    }

    // 2b. Per-team searchteams.php across canonical name + aliases
    for (const teamRow of Array.from(missingMap.values())) {
      if (updatedFootballData + updatedSportsDb >= limit || isBudgetExceeded()) break;
      if (!missingMap.has(teamRow.id)) continue;

      const canon = CANONICAL_TEAMS[teamRow.id];
      const compMeta = getCompetitionMeta(teamRow.competitionCode);
      const queries = buildSearchQueriesForTeam(teamRow, canon);

      let bestMatch: { cand: any; score: number } | null = null;

      for (const q of queries) {
        if (isBudgetExceeded()) break;
        const cacheKey = q.toLowerCase();
        const cached = queryCache.get(cacheKey);
        let candidates: any[];
        if (cached) {
          candidates = cached;
        } else {
          const searchUrl = `https://www.thesportsdb.com/api/v1/json/${tsdbKey}/searchteams.php?t=${encodeURIComponent(q)}`;
          const data = await rateLimitedTsdbFetch(searchUrl, teamRow.competitionCode);
          candidates = Array.isArray(data?.teams) ? data.teams : [];
          queryCache.set(cacheKey, candidates);
        }

        for (const cand of candidates) {
          const check = verifyTheSportsDbMatch(
            {
              canonicalId: teamRow.id,
              canonicalName: teamRow.name,
              shortName: teamRow.shortName,
              aliases: canon?.aliases || [],
              competitionCode: teamRow.competitionCode,
            },
            cand,
            compMeta
          );
          if (check.matched && (!bestMatch || check.score > bestMatch.score)) {
            bestMatch = { cand, score: check.score };
          }
        }

        if (bestMatch && bestMatch.score >= 85) {
          break;
        }
      }

      if (bestMatch) {
        const badgeUrl = String(bestMatch.cand.strBadge).trim();
        try {
          const imgBuf = await downloadVerifiedExternalImage(badgeUrl);
          await resizeAndStoreTeamLogo({
            teamId: teamRow.id,
            imageBuffer: imgBuf,
            logoSource: 'thesportsdb',
          });
          missingMap.delete(teamRow.id);
          updatedSportsDb++;
        } catch (err: any) {
          skippedReasons.push(`tsdb ${teamRow.id}: ${err?.message || 'download failed'}`);
        }
      }
    }
  }

  const finalTeams = await fetchAllTeamRows();
  const afterSummary = summarizeTeamLogos(finalTeams);
  const stillMissingTeams = afterSummary.missingByLeague.flatMap((g) => g.teams);

  return {
    before: {
      totalTeams: beforeSummary.totalTeams,
      withLogo: beforeSummary.withLogo,
      missing: beforeSummary.missing,
      byLeague: beforeSummary.byLeague,
    },
    after: {
      totalTeams: afterSummary.totalTeams,
      withLogo: afterSummary.withLogo,
      missing: afterSummary.missing,
      byLeague: afterSummary.byLeague,
    },
    updatedCount: updatedFootballData + updatedSportsDb,
    updatedBySource: {
      footballDataOrg: updatedFootballData,
      theSportsDb: updatedSportsDb,
    },
    apiCallsMade: {
      footballDataOrg: fdCalls,
      theSportsDb: tsdbCalls,
    },
    skippedReasons: skippedReasons.slice(0, 40),
    stillMissingTeams,
    partial: missingMap.size > 0 && (isBudgetExceeded() || updatedFootballData + updatedSportsDb >= limit),
    remainingMissingCount: afterSummary.missing,
  };
}
