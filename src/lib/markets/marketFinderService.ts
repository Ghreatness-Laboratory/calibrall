import type { ConfidenceTier, Fixture, MarketBoardEntry, MarketCategory, SupportedOptionType } from '@/types';
import { matchesStore, type StoredOddsSnapshot } from '@/lib/data/matchesStore';
import { FIXTURE_READ_COLUMNS, mapDbRowToFixture } from '@/lib/data/fixturesDatabase';
import { cachedQuery, CACHE_TAGS } from '@/lib/cache/nextDataCache';
import { getTeamLogoResolutionMap } from '@/lib/data/teamLogosService';
import {
  getFixtureCanonicalCompetitionId,
  CANONICAL_COMPETITIONS_CATALOG,
} from '@/lib/data/competitionSearch';
import { getLeagueCapabilities } from '@/lib/prediction/calibratedParams';
import {
  loadStoredFootballPicksBatch,
  type StoredFootballPickBundle,
} from '@/lib/prediction/footballPickPersistence';
import { getMarketBaseline } from '@/lib/prediction/baselines';
import { checkMarketGating } from '@/lib/prediction/marketGating';
import { getMarketFamily } from '@/lib/prediction/marketSelection';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';
import {
  isLeagueShotsEnabled,
  SHOTS_PLAIN_ENGLISH,
  SOT_PLAIN_ENGLISH,
} from '@/lib/prediction/shotsModel';
import {
  evaluateMultiCheckScorecard,
  type ScorecardCheck,
} from '@/lib/prediction/stackedMultiCheckEngine';
import {
  formatPriceAgeLabel,
  isPriceFresh,
} from '@/lib/slips/candidateBuilder';
import { getFlaggedExplanationFixtureIds } from '@/lib/slips/storage';
import { serverCache } from '@/lib/cache/serverCache';
import {
  getFreeVisibleCount,
  getMarketFinderTierPolicy,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  type MarketFinderTierPolicy,
} from '@/lib/tiers';
import { getItemKickoffMs, redactLockedMarketRow } from '@/lib/auth/tierAccess';
import {
  BTTS_EXPERIMENTAL_MIN_PROBABILITY,
  HSH_EXPERIMENTAL_MIN_PROBABILITY,
  isDisabledForMarketFinder,
  isExperimentalBttsMarket,
  isExperimentalFinderMarket,
} from '@/lib/markets';
import { getLocalDatabase, isProductionRuntime, isSupabaseConfigured, persistenceBackendInfo } from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { sanitizeServerErrorMessage } from '@/lib/utils/sanitizeError';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import { findMarketFinderVariant, getMarketEvidenceSummary, getMarketFinderCatalog, isHiddenOrUnsupportedMarketCode, type MarketEvidenceSummary, type MarketFinderFamily, type MarketFinderSuggestedMarket, type MarketFinderVariant } from './marketFinderCatalog';
import { demarginOdds } from '@/lib/prediction/marketPrimaryProbability';
import { hydrateFootballPickItem, loadRawFootballPickAndFixtureRows } from '@/lib/prediction/footballForwardRecord';

export type MarketFinderDay = 'today' | 'tomorrow' | 'next7';
export type MarketFinderMinTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type MarketFinderViewMode = 'top_picks' | 'by_market';
export type MarketFinderSort = 'lift' | 'confidence' | 'probability' | 'kickoff';
export type MarketAgreementKind = 'agrees' | 'disagrees';

export interface MarketFinderBookmakerPrice {
  bookmaker: string;
  decimalOdds: number;
  ageLabel: string;
  ageMinutes: number | null;
  observedAt: string | null;
}

export interface MarketFinderAlternativeRow {
  marketCode: string;
  marketName: string;
  selection: string;
  probability: number;
  confidenceTier: ConfidenceTier;
}

export interface MarketFinderRow {
  fixtureId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeTeamAbbr?: string;
  awayTeamAbbr?: string;
  homeCrestUrl?: string;
  awayCrestUrl?: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  marketCode?: string;
  marketName?: string;
  selectionPlain?: string;
  calibratedProbability?: number;
  baseRate?: number;
  liftOverBaseRate?: number;
  demarginedMarketProbability?: number | null;
  marketAgreement?: MarketAgreementKind | null;
  marketAgreementLabel?: 'Market agrees' | 'Market disagrees' | null;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  tier?: ConfidenceTier;
  checksPassed?: number | null;
  totalChecks?: number;
  scorecardChecks?: ScorecardCheck[];
  oneLineWhy?: string;
  priceStatus?: 'priced' | 'probability_only' | 'tier_locked';
  priceDisplay?: string;
  primaryPrice?: MarketFinderBookmakerPrice;
  bestOdds?: MarketFinderBookmakerPrice[];
  alternatives?: MarketFinderAlternativeRow[];
  isTopPick?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  predictionLocked?: boolean;
  lockedLabel?: string;
}

function isShotsMarketCode(marketCode: string): boolean {
  const c = String(marketCode || '').trim().toUpperCase();
  return (
    c.startsWith('SHOTS_') ||
    c.startsWith('SOT_') ||
    c.startsWith('TEAM_SOT_') ||
    c.startsWith('TEAM_SHOTS_')
  );
}

export type MarketFinderExclusionReasonCode =
  | 'no_prediction_row'
  | 'no_team_history'
  | 'stale_data'
  | 'no_price'
  | 'below_tier'
  | 'evidence_gate'
  | 'model_error';

export const MARKET_FINDER_EXCLUSION_CODES: MarketFinderExclusionReasonCode[] = [
  'no_prediction_row',
  'no_team_history',
  'stale_data',
  'no_price',
  'below_tier',
  'evidence_gate',
  'model_error',
];

export interface MarketFinderExcludedRow {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionName: string;
  kickoffTime: string;
  reasonCode: MarketFinderExclusionReasonCode;
  reason: string;
}

export interface MarketFinderDataFreshness {
  lastUpdatedAt: string | null;
  isBehind: boolean;
  staleMessage: string | null;
}

export interface MarketFinderLeagueOption {
  id: string;
  code: string;
  name: string;
  fixtureCount: number;
}

export interface MarketAgreementBucketStats {
  sampleSize: number;
  wins: number;
  hitRatePct: number | null;
}

export interface MarketAgreementStats {
  agree: MarketAgreementBucketStats;
  disagree: MarketAgreementBucketStats;
  minSampleRequired: number;
  showStats: boolean;
  explainerSupported: boolean;
  explainerText: string | null;
}

export interface MarketFinderQuery {
  view?: MarketFinderViewMode;
  family?: string;
  market?: string;
  day?: MarketFinderDay;
  league?: string;
  minTier?: MarketFinderMinTier;
  sort?: MarketFinderSort;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface MarketFinderResponse {
  query: {
    view: MarketFinderViewMode;
    familyId: string;
    marketCode: string;
    day: MarketFinderDay;
    league: string;
    minTier: MarketFinderMinTier;
    sort: MarketFinderSort;
    q: string;
  };
  selectedFamily: MarketFinderFamily;
  selectedVariant: MarketFinderVariant;
  evidence: MarketEvidenceSummary;
  catalog: MarketFinderFamily[];
  availableLeagues: MarketFinderLeagueOption[];
  tierPolicy: MarketFinderTierPolicy;
  counts: {
    windowFixtures: number;
    qualifyingTotal: number;
    qualifyingShown: number;
    excludedCount: number;
    hiddenByTierCap: number;
    freeVisibleLimit?: number | null;
    freeTotalGames?: number | null;
    lockedCount?: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalRows: number;
    totalPages: number;
  };
  marketAgreementStats: MarketAgreementStats;
  exclusionCounts: Record<MarketFinderExclusionReasonCode, number>;
  dataFreshness: MarketFinderDataFreshness;
  selectedMarketValidated: boolean;
  suggestedValidatedMarkets: MarketFinderSuggestedMarket[];
  summaryLine: string;
  sameMarketRepetitionNote: string | null;
  rows: MarketFinderRow[];
  excluded: MarketFinderExcludedRow[];
  emptyMessage: string | null;
  generatedAt: string;
}

const NON_UPCOMING_STATUSES = new Set([
  'FINISHED',
  'IN_PLAY',
  'PAUSED',
  'POSTPONED',
  'CANCELED',
  'CANCELLED',
  'SUSPENDED',
  'AWARDED',
]);

const TIER_WEIGHT: Record<ConfidenceTier | 'VERY_HIGH' | 'MODERATE' | 'SPECULATIVE', number> = {
  VERY_HIGH: 4,
  HIGH: 3,
  MEDIUM: 2,
  MODERATE: 2,
  LOW: 1,
  SPECULATIVE: 0,
};

function tierMeetsMinimum(tier: ConfidenceTier, minTier: MarketFinderMinTier): boolean {
  const req = TIER_WEIGHT[minTier];
  return TIER_WEIGHT[tier] >= req;
}

function minTierOf(a: ConfidenceTier, b: ConfidenceTier): ConfidenceTier {
  return TIER_WEIGHT[a] <= TIER_WEIGHT[b] ? a : b;
}

function formatDayWindowLabel(day: MarketFinderDay): string {
  if (day === 'tomorrow') return 'tomorrow';
  if (day === 'next7') return 'in the next 7 days';
  return 'today';
}

export function getMarketFinderDayBounds(
  day: MarketFinderDay,
  nowMs: number
): { startIso: string; endIso: string } {
  const now = new Date(nowMs);
  const utcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (day === 'tomorrow') {
    const startMs = utcMidnight + 86_400_000;
    return {
      startIso: new Date(startMs).toISOString(),
      endIso: new Date(startMs + 86_400_000).toISOString(),
    };
  }
  if (day === 'next7') {
    return {
      startIso: new Date(nowMs).toISOString(),
      endIso: new Date(utcMidnight + 8 * 86_400_000).toISOString(),
    };
  }
  return {
    startIso: new Date(Math.max(utcMidnight, nowMs)).toISOString(),
    endIso: new Date(utcMidnight + 86_400_000).toISOString(),
  };
}

function formatAhCodeSuffix(line: number): string {
  const prefix = line >= 0 ? `P${line}` : `M${Math.abs(line)}`;
  return prefix.replace('.', '_');
}

export function canonicalizeMarketCode(rawCode: string, selection?: string | null): string {
  const u = String(rawCode || '').trim().toUpperCase();
  if (!u) return '';
  if (u === 'HOME_WIN' || u === 'MATCH_RESULT_HOME') return '1X2_HOME';
  if (u === 'DRAW' || u === 'MATCH_RESULT_DRAW') return '1X2_DRAW';
  if (u === 'AWAY_WIN' || u === 'MATCH_RESULT_AWAY') return '1X2_AWAY';
  if (u === 'OVER_15') return 'TOTAL_GOALS_O15';
  if (u === 'UNDER_15') return 'TOTAL_GOALS_U15';
  if (u === 'OVER_25') return 'TOTAL_GOALS_O25';
  if (u === 'UNDER_25') return 'TOTAL_GOALS_U25';
  if (u === 'OVER_35') return 'TOTAL_GOALS_O35';
  if (u === 'UNDER_35') return 'TOTAL_GOALS_U35';
  if (u.startsWith('TOTAL_CORNERS_')) {
    return `CORNERS_${u.slice('TOTAL_CORNERS_'.length)}`;
  }
  const ahNumericMatch = u.match(/^AH_(HOME|AWAY)_([+-]?\d+(?:\.\d+)?)$/);
  if (ahNumericMatch) {
    const line = Number(ahNumericMatch[2]);
    if (Number.isFinite(line)) {
      return `AH_${ahNumericMatch[1]}_${formatAhCodeSuffix(line)}`;
    }
  }
  if (u === 'ASIAN_HANDICAP_HOME' || u === 'ASIAN_HANDICAP_AWAY') {
    const side = u.endsWith('_HOME') ? 'HOME' : 'AWAY';
    const selMatch = String(selection || '').trim().match(/([+-]?\d+(?:\.\d+)?)\s*$/);
    if (selMatch) {
      const line = Number(selMatch[1]);
      if (Number.isFinite(line)) {
        return `AH_${side}_${formatAhCodeSuffix(line)}`;
      }
    }
  }
  return u;
}

function getFallbackVerifiedPrice(
  fixture: Fixture,
  marketCode: string
): { price: number; bookmaker: string; observedAt: string | null } | null {
  const vo = fixture.verifiedOdds;
  if (!vo) return null;
  let price: number | undefined;
  switch (marketCode) {
    case '1X2_HOME':
      price = vo.homeWin;
      break;
    case '1X2_DRAW':
      price = vo.draw;
      break;
    case '1X2_AWAY':
      price = vo.awayWin;
      break;
    case 'TOTAL_GOALS_O15':
      price = vo.over15Goals;
      break;
    case 'TOTAL_GOALS_U15':
      price = vo.under15Goals;
      break;
    case 'TOTAL_GOALS_O25':
      price = vo.over25Goals;
      break;
    case 'TOTAL_GOALS_U25':
      price = vo.under25Goals;
      break;
    case 'TOTAL_GOALS_O35':
      price = vo.over35Goals;
      break;
    case 'TOTAL_GOALS_U35':
      price = vo.under35Goals;
      break;
    case 'BTTS_YES':
      price = vo.bttsYes;
      break;
    case 'BTTS_NO':
      price = vo.bttsNo;
      break;
    default: {
      const ahMatch = marketCode.match(/^AH_(HOME|AWAY)_([PM])(\d+(?:_\d+)?)$/);
      if (ahMatch) {
        const sign = ahMatch[2] === 'M' ? -1 : 1;
        const mag = Number(ahMatch[3].replace('_', '.'));
        const line = sign * mag;
        const map = ahMatch[1] === 'HOME' ? vo.asianHandicapHome : vo.asianHandicapAway;
        if (map && typeof map === 'object') {
          price = map[String(line)] ?? map[line.toFixed(1)] ?? map[line.toFixed(2)];
        }
      }
      break;
    }
  }
  if (!price || !Number.isFinite(price) || price <= 1.01) return null;
  return {
    price: Math.round(price * 1000) / 1000,
    bookmaker: cleanDisplayText(vo.bookmakerName || 'EU Bookmaker Consensus'),
    observedAt: vo.observedAt || null,
  };
}

function extractFreshQuotes(params: {
  fixture: Fixture;
  marketCode: string;
  snapshots: StoredOddsSnapshot[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
}): MarketFinderBookmakerPrice[] {
  const { fixture, marketCode, snapshots, kickoffMs, nowMs, maxPriceAgeMinutes } = params;
  const target = canonicalizeMarketCode(marketCode);
  const byBk = new Map<string, MarketFinderBookmakerPrice>();

  for (const snap of snapshots) {
    if (canonicalizeMarketCode(snap.market_code, snap.selection) !== target) continue;
    const odds = Number(snap.decimal_odds);
    if (!Number.isFinite(odds) || odds <= 1.01) continue;
    if (!isPriceFresh(snap.observed_at, kickoffMs, nowMs, maxPriceAgeMinutes)) continue;
    const bookmaker = cleanDisplayText(snap.bookmaker || 'Bookmaker');
    const age = formatPriceAgeLabel(snap.observed_at || null, nowMs);
    const quote: MarketFinderBookmakerPrice = {
      bookmaker,
      decimalOdds: Math.round(odds * 1000) / 1000,
      ageLabel: cleanDisplayText(age.label),
      ageMinutes: age.ageMinutes,
      observedAt: snap.observed_at || null,
    };
    const key = bookmaker.toLowerCase();
    const prev = byBk.get(key);
    if (!prev || Date.parse(quote.observedAt || '') > Date.parse(prev.observedAt || '')) {
      byBk.set(key, quote);
    }
  }

  const fb = getFallbackVerifiedPrice(fixture, target);
  if (fb && isPriceFresh(fb.observedAt, kickoffMs, nowMs, maxPriceAgeMinutes)) {
    const key = fb.bookmaker.toLowerCase();
    if (!byBk.has(key)) {
      const age = formatPriceAgeLabel(fb.observedAt, nowMs);
      byBk.set(key, {
        bookmaker: fb.bookmaker,
        decimalOdds: fb.price,
        ageLabel: cleanDisplayText(age.label),
        ageMinutes: age.ageMinutes,
        observedAt: fb.observedAt,
      });
    }
  }

  const arr = Array.from(byBk.values());
  arr.sort((a, b) => {
    const aCons = /consensus|average/i.test(a.bookmaker) ? 1 : 0;
    const bCons = /consensus|average/i.test(b.bookmaker) ? 1 : 0;
    if (aCons !== bCons) return aCons - bCons;
    return b.decimalOdds - a.decimalOdds;
  });
  return arr;
}

function getSiblingMarketGroup(marketCode: string): string[] {
  const c = canonicalizeMarketCode(marketCode);
  if (c === '1X2_HOME' || c === '1X2_DRAW' || c === '1X2_AWAY') {
    return ['1X2_HOME', '1X2_DRAW', '1X2_AWAY'];
  }
  if (c === 'DC_1X' || c === 'DC_X2' || c === 'DC_12') {
    return ['DC_1X', 'DC_X2', 'DC_12'];
  }
  if (c === 'BTTS_YES' || c === 'BTTS_NO') {
    return ['BTTS_YES', 'BTTS_NO'];
  }
  if (c === 'GIBH_YES' || c === 'GIBH_NO') {
    return ['GIBH_YES', 'GIBH_NO'];
  }
  if (c === 'ANY_TEAM_2PLUS_YES' || c === 'ANY_TEAM_2PLUS_NO') {
    return ['ANY_TEAM_2PLUS_YES', 'ANY_TEAM_2PLUS_NO'];
  }
  if (c === 'ANY_TEAM_3PLUS_YES' || c === 'ANY_TEAM_3PLUS_NO') {
    return ['ANY_TEAM_3PLUS_YES', 'ANY_TEAM_3PLUS_NO'];
  }
  if (c === 'CORNERS_1X2_HOME' || c === 'CORNERS_1X2_DRAW' || c === 'CORNERS_1X2_AWAY') {
    return ['CORNERS_1X2_HOME', 'CORNERS_1X2_DRAW', 'CORNERS_1X2_AWAY'];
  }
  if (c === 'GOAL_RUN_2_YES' || c === 'GOAL_RUN_2_NO') {
    return ['GOAL_RUN_2_YES', 'GOAL_RUN_2_NO'];
  }
  if (c === 'GOAL_RUN_3_YES' || c === 'GOAL_RUN_3_NO') {
    return ['GOAL_RUN_3_YES', 'GOAL_RUN_3_NO'];
  }
  if (isShotsMarketCode(c)) {
    return [c];
  }
  const ouMatch = c.match(/^(TOTAL_GOALS|CORNERS|FH_GOALS|TEAM_GOALS_HOME|TEAM_GOALS_AWAY)_([OU])(\d+)$/);
  if (ouMatch) {
    const [, prefix, dir, lineDigits] = ouMatch;
    const opp = dir === 'O' ? 'U' : 'O';
    return [`${prefix}_${dir}${lineDigits}`, `${prefix}_${opp}${lineDigits}`];
  }
  const ahMatch = c.match(/^AH_(HOME|AWAY)_(P|M)(\d+(?:_\d+)?)$/);
  if (ahMatch) {
    const [, side, signChar, mag] = ahMatch;
    const oppSide = side === 'HOME' ? 'AWAY' : 'HOME';
    const oppSign = mag === '0' ? 'P' : signChar === 'M' ? 'P' : 'M';
    return [c, `AH_${oppSide}_${oppSign}${mag}`];
  }
  return [c];
}

export function resolveMarketAgreement(
  calibratedProbability: number,
  demarginedMarketProbability: number | null
): {
  marketAgreement: MarketAgreementKind | null;
  marketAgreementLabel: 'Market agrees' | 'Market disagrees' | null;
} {
  if (
    demarginedMarketProbability === null ||
    !Number.isFinite(demarginedMarketProbability) ||
    !Number.isFinite(calibratedProbability)
  ) {
    return { marketAgreement: null, marketAgreementLabel: null };
  }
  const diffPp = Math.abs(calibratedProbability - demarginedMarketProbability) * 100;
  if (diffPp <= 5 + 1e-9) {
    return { marketAgreement: 'agrees', marketAgreementLabel: 'Market agrees' };
  }
  if (diffPp > 10 + 1e-9) {
    return { marketAgreement: 'disagrees', marketAgreementLabel: 'Market disagrees' };
  }
  return { marketAgreement: null, marketAgreementLabel: null };
}

export const AGREEMENT_RELIABILITY_MIN_SAMPLE = 30;
export const AGREEMENT_EXPLAINER_SENTENCE =
  'When the bookmaker agrees, the pick has historically been more reliable.';

export function emptyAgreementStats(): MarketAgreementStats {
  return {
    agree: { sampleSize: 0, wins: 0, hitRatePct: null },
    disagree: { sampleSize: 0, wins: 0, hitRatePct: null },
    minSampleRequired: AGREEMENT_RELIABILITY_MIN_SAMPLE,
    showStats: false,
    explainerSupported: false,
    explainerText: null,
  };
}

export function computeAgreementReliabilityStats(
  items: Array<{
    calibratedProbability: number;
    demarginedMarketProbability: number | null;
    won: number;
  }>,
  minSampleRequired: number = AGREEMENT_RELIABILITY_MIN_SAMPLE
): MarketAgreementStats {
  let agreeN = 0;
  let agreeWins = 0;
  let disagreeN = 0;
  let disagreeWins = 0;

  for (const item of items) {
    if (
      item.demarginedMarketProbability === null ||
      !Number.isFinite(item.demarginedMarketProbability) ||
      !Number.isFinite(item.calibratedProbability) ||
      !Number.isFinite(item.won)
    ) {
      continue;
    }
    const { marketAgreement } = resolveMarketAgreement(
      item.calibratedProbability,
      item.demarginedMarketProbability
    );
    if (marketAgreement === 'agrees') {
      agreeN += 1;
      agreeWins += item.won;
    } else if (marketAgreement === 'disagrees') {
      disagreeN += 1;
      disagreeWins += item.won;
    }
  }

  const agreeReady = agreeN >= minSampleRequired;
  const disagreeReady = disagreeN >= minSampleRequired;
  const showStats = agreeReady && disagreeReady;
  const agreeHitRatePct = agreeReady
    ? Math.round((agreeWins / agreeN) * 1000) / 10
    : null;
  const disagreeHitRatePct = disagreeReady
    ? Math.round((disagreeWins / disagreeN) * 1000) / 10
    : null;
  const explainerSupported =
    showStats &&
    agreeHitRatePct !== null &&
    disagreeHitRatePct !== null &&
    agreeHitRatePct > disagreeHitRatePct;

  return {
    agree: {
      sampleSize: agreeN,
      wins: Number(agreeWins.toFixed(1)),
      hitRatePct: agreeHitRatePct,
    },
    disagree: {
      sampleSize: disagreeN,
      wins: Number(disagreeWins.toFixed(1)),
      hitRatePct: disagreeHitRatePct,
    },
    minSampleRequired,
    showStats,
    explainerSupported,
    explainerText: explainerSupported ? AGREEMENT_EXPLAINER_SENTENCE : null,
  };
}

function computeDemarginedMarketProbability(params: {
  fixture: Fixture;
  marketCode: string;
  primaryQuote: MarketFinderBookmakerPrice | null;
  snapshots: StoredOddsSnapshot[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
}): number | null {
  const { fixture, marketCode, primaryQuote, snapshots, kickoffMs, nowMs, maxPriceAgeMinutes } = params;
  if (!primaryQuote || !Number.isFinite(primaryQuote.decimalOdds) || primaryQuote.decimalOdds <= 1.01) {
    return null;
  }
  const siblings = getSiblingMarketGroup(marketCode);
  const targetBkLower = primaryQuote.bookmaker.toLowerCase();
  const siblingOdds: number[] = [];

  if (siblings.length >= 2) {
    for (const sibCode of siblings) {
      if (sibCode === canonicalizeMarketCode(marketCode)) {
        siblingOdds.push(primaryQuote.decimalOdds);
        continue;
      }
      const quotes = extractFreshQuotes({
        fixture,
        marketCode: sibCode,
        snapshots,
        kickoffMs,
        nowMs,
        maxPriceAgeMinutes,
      });
      const sameBk = quotes.find((q) => q.bookmaker.toLowerCase() === targetBkLower);
      const chosen = sameBk ?? quotes[0];
      if (chosen && Number.isFinite(chosen.decimalOdds) && chosen.decimalOdds > 1.01) {
        siblingOdds.push(chosen.decimalOdds);
      }
    }
  }

  const allOutcomeOdds = siblingOdds.length === siblings.length && siblings.length >= 2 ? siblingOdds : null;
  const { demargined } = demarginOdds(primaryQuote.decimalOdds, allOutcomeOdds);
  return Number(demargined.toFixed(4));
}

function resolveStoredBoardEntry(
  bundle: StoredFootballPickBundle,
  variant: MarketFinderVariant,
  homeClean: string,
  awayClean: string
): MarketBoardEntry | null {
  const expl = bundle.writtenExplanation;
  if (!expl) return null;
  const target = canonicalizeMarketCode(variant.marketCode);
  const fromBoard = expl.marketBoard?.find(
    (entry) => canonicalizeMarketCode(entry.marketCode, entry.selection) === target
  );
  if (fromBoard) return fromBoard;

  const storedTop = expl.reasoning?.topPick;
  if (
    expl.activePickMarketCode &&
    canonicalizeMarketCode(expl.activePickMarketCode, expl.activePickSelection) === target &&
    typeof expl.activePickProbability === 'number'
  ) {
    return {
      marketCode: variant.marketCode,
      marketName: cleanDisplayText(storedTop?.marketName || variant.label),
      marketScope: expl.activePickMarketScope || variant.period,
      optionType: variant.optionType,
      marketCategory: variant.marketCategory,
      selection: cleanDisplayText(expl.activePickSelection || variant.label),
      calibratedProbability: expl.activePickProbability,
      recommended: expl.reasoning?.status !== 'abstain' && expl.reasoning?.status !== 'thin_history',
      isTopPick: true,
      isExperimental: Boolean(variant.isExperimental),
      confidenceTier: expl.activePickTier || expl.confidenceTier,
      line: variant.line,
      isValidated: true,
    };
  }

  const fromAlt = expl.alternates?.find(
    (alt) => canonicalizeMarketCode(alt.marketCode, alt.selection) === target
  );
  if (fromAlt && typeof fromAlt.probability === 'number') {
    return {
      marketCode: variant.marketCode,
      marketName: cleanDisplayText(fromAlt.marketName || variant.label),
      marketScope: fromAlt.marketScope || variant.period,
      optionType: variant.optionType,
      marketCategory: variant.marketCategory,
      selection: cleanDisplayText(
        fromAlt.selection || `${homeClean} vs ${awayClean}: ${variant.shortLabel}`
      ),
      calibratedProbability: fromAlt.probability,
      recommended: true,
      isTopPick: false,
      isExperimental: Boolean(variant.isExperimental),
      confidenceTier: fromAlt.confidenceTier,
      line: variant.line,
      isValidated: true,
    };
  }

  return null;
}

function buildFactualWhyLine(params: {
  variant: MarketFinderVariant;
  homeName: string;
  awayName: string;
  probability: number;
  baseRate: number;
  bundle: StoredFootballPickBundle;
  freshPrice: MarketFinderBookmakerPrice | null;
  checksPassed: number;
}): string {
  const { variant, homeName, awayName, probability, baseRate, bundle, freshPrice, checksPassed } =
    params;
  const expl = bundle.writtenExplanation;
  const reasoning = (expl?.reasoning || {}) as Record<string, any>;
  const serverStats = bundle.serverStats || expl?.reasoning?._meta?.serverStats;
  const pctStr = `${(probability * 100).toFixed(1)}%`;
  const liftPp = (probability - baseRate) * 100;
  const liftClause =
    Math.abs(liftPp) >= 0.5
      ? `${liftPp >= 0 ? '+' : '\u2212'}${Math.abs(liftPp).toFixed(1)}pp vs ${(
          baseRate * 100
        ).toFixed(0)}% league base`
      : `aligned with ${(baseRate * 100).toFixed(0)}% league base`;

  const code = variant.marketCode.toUpperCase();
  const hXg = Number(reasoning.homeXg ?? serverStats?.homeXg);
  const aXg = Number(reasoning.awayXg ?? serverStats?.awayXg);
  const totXg =
    Number.isFinite(hXg) && Number.isFinite(aXg)
      ? hXg + aXg
      : Number(reasoning.totalXg);
  const expCornersHome = Number(serverStats?.expectedCornersHome);
  const expCornersAway = Number(serverStats?.expectedCornersAway);
  const expCorners = Number(
    reasoning.expectedCorners ??
      (Number.isFinite(expCornersHome) && Number.isFinite(expCornersAway)
        ? expCornersHome + expCornersAway
        : NaN)
  );
  const expCards = Number(reasoning.expectedCards ?? serverStats?.expectedCards);

  const priceClause = freshPrice
    ? ` and ${freshPrice.decimalOdds.toFixed(2)} best stored odds`
    : '';

  if (code.startsWith('CORNERS_') && Number.isFinite(expCorners) && expCorners > 0) {
    if (code.startsWith('CORNERS_1X2_') && Number.isFinite(expCornersHome) && Number.isFinite(expCornersAway)) {
      return cleanDisplayText(
        `${homeName} ${expCornersHome.toFixed(1)} vs ${awayName} ${expCornersAway.toFixed(
          1
        )} projected corners puts ${pctStr} on this call (${liftClause}, ${checksPassed} of 7 checks)${priceClause}.`
      );
    }
    return cleanDisplayText(
      `Corner model projects ${expCorners.toFixed(1)} total corners (${pctStr}, ${liftClause}, ${checksPassed} of 7 checks)${priceClause}.`
    );
  }

  if ((code.startsWith('CARDS_') || code.startsWith('TEAM_CARDS_')) && Number.isFinite(expCards) && expCards > 0) {
    return cleanDisplayText(
      `Disciplinary model projects ${expCards.toFixed(1)} total cards (${pctStr}, ${liftClause}, ${checksPassed} of 7 checks)${priceClause}.`
    );
  }

  const expShotsTotal = Number(reasoning.expectedTotalShots ?? serverStats?.expectedTotalShots);
  const expSotTotal = Number(reasoning.expectedTotalSot ?? serverStats?.expectedTotalSot);
  const expHomeSot = Number(reasoning.expectedHomeSot ?? serverStats?.expectedHomeSot);
  const expAwaySot = Number(reasoning.expectedAwaySot ?? serverStats?.expectedAwaySot);

  if (code.startsWith('SHOTS_')) {
    if (Number.isFinite(expShotsTotal) && expShotsTotal > 0) {
      return cleanDisplayText(
        `Shot model projects ${expShotsTotal.toFixed(1)} total shots (${pctStr}, ${liftClause}, ${checksPassed} of 7 checks). ${SHOTS_PLAIN_ENGLISH}.`
      );
    }
    return cleanDisplayText(
      `Experimental shot model probability ${pctStr} (${liftClause}, ${checksPassed} of 7 checks). ${SHOTS_PLAIN_ENGLISH}.`
    );
  }

  if (code.startsWith('TEAM_SOT_HOME_') && Number.isFinite(expHomeSot) && expHomeSot > 0) {
    return cleanDisplayText(
      `Shots on target model projects ${expHomeSot.toFixed(1)} for ${homeName} (${pctStr}, ${liftClause}, ${checksPassed} of 7 checks). Counts ${SOT_PLAIN_ENGLISH}.`
    );
  }

  if (code.startsWith('TEAM_SOT_AWAY_') && Number.isFinite(expAwaySot) && expAwaySot > 0) {
    return cleanDisplayText(
      `Shots on target model projects ${expAwaySot.toFixed(1)} for ${awayName} (${pctStr}, ${liftClause}, ${checksPassed} of 7 checks). Counts ${SOT_PLAIN_ENGLISH}.`
    );
  }

  if (code.startsWith('SOT_') || code.startsWith('TEAM_SOT_')) {
    if (Number.isFinite(expSotTotal) && expSotTotal > 0) {
      return cleanDisplayText(
        `Shots on target model projects ${expSotTotal.toFixed(1)} total (${pctStr}, ${liftClause}, ${checksPassed} of 7 checks). Counts ${SOT_PLAIN_ENGLISH}.`
      );
    }
    return cleanDisplayText(
      `Experimental shots on target probability ${pctStr} (${liftClause}, ${checksPassed} of 7 checks). Counts ${SOT_PLAIN_ENGLISH}.`
    );
  }

  if (Number.isFinite(hXg) && Number.isFinite(aXg) && Number.isFinite(totXg) && totXg > 0) {
    return cleanDisplayText(
      `Projected ${homeName} ${hXg.toFixed(2)} xG vs ${awayName} ${aXg.toFixed(
        2
      )} xG (${totXg.toFixed(2)} total xG) yields ${pctStr} (${liftClause}, ${checksPassed} of 7 checks)${priceClause}.`
    );
  }

  return cleanDisplayText(
    `Calibrated model probability ${pctStr} (${liftClause}, ${checksPassed} of 7 checks passed)${priceClause}.`
  );
}

function buildHumanExclusionReason(params: {
  boardEntry: MarketBoardEntry | null;
  bundle?: StoredFootballPickBundle;
  isFlagged: boolean;
  compCode: string;
  variant: MarketFinderVariant;
  checksPassed?: number;
  scorecardTier?: ConfidenceTier | 'ABSTAIN';
  effectiveTier?: ConfidenceTier | 'ABSTAIN';
  minTier: MarketFinderMinTier;
  gateStatusText?: string;
  isDataFresh?: boolean;
}): string {
  const {
    boardEntry,
    bundle,
    isFlagged,
    compCode,
    variant,
    checksPassed,
    scorecardTier,
    effectiveTier,
    minTier,
    gateStatusText,
    isDataFresh,
  } = params;

  if (isFlagged || bundle?.isHidden || bundle?.voidedReason) {
    return cleanDisplayText(bundle?.voidedReason || 'Match withheld by moderation check');
  }
  if (!bundle || !bundle.writtenExplanation) {
    return cleanDisplayText(bundle?.noRecommendationReason || 'Model analysis pending next sync');
  }
  const status = bundle.writtenExplanation.reasoning?.status;
  if (status === 'abstain' || status === 'thin_history') {
    return cleanDisplayText(
      bundle.noRecommendationReason ||
        bundle.writtenExplanation.reasoning?.reason ||
        'Abstained due to limited stored history'
    );
  }
  if (!boardEntry || !Number.isFinite(Number(boardEntry.calibratedProbability))) {
    const cap = getLeagueCapabilities(compCode);
    const code = variant.marketCode.toUpperCase();
    if (code.startsWith('CORNERS_') && !cap.hasCorners) {
      return 'No corner statistics available for this league';
    }
    if ((code.startsWith('CARDS_') || code.startsWith('TEAM_CARDS_')) && !cap.hasCards) {
      return 'No disciplinary card statistics available for this league';
    }
    if (isShotsMarketCode(code)) {
      const isSot = code.startsWith('SOT_') || code.startsWith('TEAM_SOT_');
      if (!isLeagueShotsEnabled(compCode)) {
        return isSot
          ? 'No shots on target statistics available for this league (below 85% coverage)'
          : 'No shots statistics available for this league (below 85% coverage)';
      }
      return isSot
        ? 'No stored shots on target data for this game yet (Experimental)'
        : 'No stored shots data for this game yet (Experimental)';
    }
    if (
      (code.startsWith('GIBH_') || code.startsWith('FH_') || code.startsWith('2H_') || code.startsWith('HSH_')) &&
      !cap.hasHalfTimeGoals
    ) {
      return 'No half time goal statistics available for this league';
    }
    if (code.startsWith('DNB_')) {
      return 'Draw no bet is substitute only and not stored as a primary recommendation';
    }
    return 'Market not present on stored pre match board';
  }
  if (gateStatusText) {
    return cleanDisplayText(gateStatusText);
  }
  if (isDataFresh === false) {
    return 'Excluded due to stale or insufficient match data';
  }
  if (scorecardTier === 'ABSTAIN' && typeof checksPassed === 'number') {
    return cleanDisplayText(`Abstained on scorecard (${checksPassed} of 7 checks passed)`);
  }
  if (boardEntry.reasonNotRecommended) {
    const pct = `${(Number(boardEntry.calibratedProbability) * 100).toFixed(1)}%`;
    if (boardEntry.reasonNotRecommended === 'below the confidence threshold') {
      return cleanDisplayText(`Below confidence threshold (${pct})`);
    }
    return cleanDisplayText(boardEntry.reasonNotRecommended);
  }
  if (effectiveTier && effectiveTier !== 'ABSTAIN' && !tierMeetsMinimum(effectiveTier, minTier)) {
    const label = effectiveTier === 'LOW' ? 'Low' : effectiveTier === 'MEDIUM' ? 'Medium' : 'High';
    const minLabel = minTier === 'HIGH' ? 'High' : minTier === 'MEDIUM' ? 'Medium' : 'Low';
    return cleanDisplayText(`Tier is ${label} (below ${minLabel} minimum filter)`);
  }
  return 'Did not clear evidence and scorecard checks';
}

interface EvaluatedFixtureMarketResult {
  hasStoredBoardEntry?: boolean;
  qualifying?: {
    row: MarketFinderRow;
    confidenceRank: number;
    liftOverBaseRate: number;
  };
  exclusionReasonCode?: MarketFinderExclusionReasonCode;
  exclusionReason?: string;
}

function classifyMissingBundleReason(
  bundle?: StoredFootballPickBundle,
  isFlagged?: boolean
): MarketFinderExclusionReasonCode {
  if (isFlagged || bundle?.isHidden || bundle?.voidedReason) {
    return 'evidence_gate';
  }
  const msg = String(bundle?.noRecommendationReason || '').toLowerCase();
  if (/stale|out of date|recency|behind/.test(msg)) return 'stale_data';
  if (/history|stored match|thin|sample|minimum 10/.test(msg)) return 'no_team_history';
  return 'no_prediction_row';
}

function classifyMissingBoardEntryReason(
  compCode: string,
  variant: MarketFinderVariant
): MarketFinderExclusionReasonCode {
  const cap = getLeagueCapabilities(compCode);
  const code = variant.marketCode.toUpperCase();
  if (code.startsWith('CORNERS_') && !cap.hasCorners) return 'no_team_history';
  if ((code.startsWith('CARDS_') || code.startsWith('TEAM_CARDS_')) && !cap.hasCards) return 'no_team_history';
  if (
    (code.startsWith('GIBH_') || code.startsWith('FH_') || code.startsWith('2H_') || code.startsWith('HSH_')) &&
    !cap.hasHalfTimeGoals
  ) {
    return 'no_team_history';
  }
  if (isShotsMarketCode(code) && !isLeagueShotsEnabled(compCode)) return 'no_team_history';
  if (code.startsWith('DNB_')) return 'evidence_gate';
  return 'model_error';
}

function evaluateFixtureMarketCandidate(params: {
  fixture: Fixture;
  homeClean: string;
  awayClean: string;
  compId: string;
  compCode: string;
  compName: string;
  kickoffMs: number;
  bundle?: StoredFootballPickBundle;
  snapshots: StoredOddsSnapshot[];
  isFlagged: boolean;
  variant: MarketFinderVariant;
  minTier: MarketFinderMinTier;
  nowMs: number;
}): EvaluatedFixtureMarketResult {
  const {
    fixture,
    homeClean,
    awayClean,
    compId,
    compCode,
    compName,
    kickoffMs,
    bundle,
    snapshots,
    isFlagged,
    variant,
    minTier,
    nowMs,
  } = params;

  if (isFlagged || !bundle || !bundle.writtenExplanation) {
    return {
      exclusionReasonCode: classifyMissingBundleReason(bundle, isFlagged),
      exclusionReason: buildHumanExclusionReason({
        boardEntry: null,
        bundle,
        isFlagged,
        compCode,
        variant,
        minTier,
      }),
    };
  }

  const expl = bundle.writtenExplanation;
  const reasoning = (expl.reasoning || {}) as Record<string, any>;
  if (reasoning.status === 'abstain' || reasoning.status === 'thin_history') {
    const rawMsg = String(bundle.noRecommendationReason || reasoning.reason || '').toLowerCase();
    const code: MarketFinderExclusionReasonCode =
      reasoning.status === 'thin_history' || /history|stored match|sample|minimum 10/.test(rawMsg)
        ? 'no_team_history'
        : /stale|out of date|recency|behind/.test(rawMsg)
        ? 'stale_data'
        : 'evidence_gate';
    return {
      exclusionReasonCode: code,
      exclusionReason: buildHumanExclusionReason({
        boardEntry: null,
        bundle,
        isFlagged: false,
        compCode,
        variant,
        minTier,
      }),
    };
  }

  // Check evidence gate first so disabled market families always report evidence_gate clearly
  const fam = getMarketFamily(
    variant.optionType as SupportedOptionType,
    variant.marketCode,
    variant.marketCategory as MarketCategory
  );
  const gate = checkMarketGating(fam, compCode, 30, variant.multiGoalsScope);
  const isShotsCode = isShotsMarketCode(variant.marketCode);
  const isUnpromotedShots =
    isShotsCode && !shadowLearningLoop.isFamilyLive(variant.marketCode);

  const boardEntry = resolveStoredBoardEntry(bundle, variant, homeClean, awayClean);
  if (!boardEntry || !Number.isFinite(Number(boardEntry.calibratedProbability))) {
    if (!gate.isAllowed || gate.tierMode === 'DISABLED') {
      return {
        exclusionReasonCode: 'evidence_gate',
        exclusionReason: buildHumanExclusionReason({
          boardEntry: null,
          bundle,
          isFlagged: false,
          compCode,
          variant,
          minTier,
          gateStatusText: gate.statusText,
        }),
      };
    }
    return {
      exclusionReasonCode: classifyMissingBoardEntryReason(compCode, variant),
      exclusionReason: buildHumanExclusionReason({
        boardEntry: null,
        bundle,
        isFlagged: false,
        compCode,
        variant,
        minTier,
      }),
    };
  }

  if (
    isDisabledForMarketFinder({
      marketCode: boardEntry.marketCode,
      optionType: boardEntry.optionType,
      marketCategory: boardEntry.marketCategory,
      selection: boardEntry.selection,
    })
  ) {
    return { exclusionReasonCode: 'evidence_gate', exclusionReason: 'Market disabled by model policy' };
  }

  const entryFam = getMarketFamily(
    (boardEntry.optionType || variant.optionType) as SupportedOptionType,
    variant.marketCode,
    (boardEntry.marketCategory || variant.marketCategory) as MarketCategory
  );
  const entryGate =
    entryFam === fam ? gate : checkMarketGating(entryFam, compCode, 30, variant.multiGoalsScope);

  const isExperimentalHsh = isExperimentalFinderMarket({
    marketCode: boardEntry.marketCode,
    optionType: boardEntry.optionType,
  });
  if (!isExperimentalHsh && (!entryGate.isAllowed || entryGate.tierMode === 'DISABLED')) {
    return {
      hasStoredBoardEntry: true,
      exclusionReasonCode: 'evidence_gate',
      exclusionReason: buildHumanExclusionReason({
        boardEntry,
        bundle,
        isFlagged: false,
        compCode,
        variant,
        minTier,
        gateStatusText: entryGate.statusText,
      }),
    };
  }

  // Unpromoted Experimental shots markets are shown as shadow previews on /markets only,
  // even when marked recommended: false on the stored board.
  const experimentalFloor = isExperimentalBttsMarket({ marketCode: boardEntry.marketCode })
    ? BTTS_EXPERIMENTAL_MIN_PROBABILITY
    : HSH_EXPERIMENTAL_MIN_PROBABILITY;
  if (
    isExperimentalHsh &&
    Number(boardEntry.calibratedProbability) < experimentalFloor
  ) {
    return {
      hasStoredBoardEntry: true,
      exclusionReasonCode: 'evidence_gate',
      exclusionReason: cleanDisplayText(
        `Below confidence threshold (${(Number(boardEntry.calibratedProbability) * 100).toFixed(1)}%, needs ${Math.round(experimentalFloor * 100)}%)`
      ),
    };
  }

  if (boardEntry.recommended === false && !isUnpromotedShots && !isExperimentalHsh) {
    return {
      hasStoredBoardEntry: true,
      exclusionReasonCode: 'evidence_gate',
      exclusionReason: buildHumanExclusionReason({
        boardEntry,
        bundle,
        isFlagged: false,
        compCode,
        variant,
        minTier,
      }),
    };
  }

  const freshQuotes = extractFreshQuotes({
    fixture,
    marketCode: variant.marketCode,
    snapshots,
    kickoffMs,
    nowMs,
    maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
  });
  const primaryQuote = freshQuotes[0] ?? null;

  const calProb = Math.max(
    0.01,
    Math.min(0.99, Number(boardEntry.calibratedProbability))
  );
  const baseline = getMarketBaseline(
    variant.marketCode,
    compCode,
    boardEntry.line ?? variant.line
  );
  const demarginedMarketProb = computeDemarginedMarketProbability({
    fixture,
    marketCode: variant.marketCode,
    primaryQuote,
    snapshots,
    kickoffMs,
    nowMs,
    maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
  });
  const pMarket = demarginedMarketProb;
  const { marketAgreement, marketAgreementLabel } = resolveMarketAgreement(
    calProb,
    demarginedMarketProb
  );

  const serverStats = bundle.serverStats || expl.reasoning?._meta?.serverStats;
  const homeMatches = Number(
    serverStats?.homeSampleMatches ?? reasoning.homeSampleCount ?? 15
  );
  const awayMatches = Number(
    serverStats?.awaySampleMatches ?? reasoning.awaySampleCount ?? 15
  );
  const hXg = Number(reasoning.homeXg ?? serverStats?.homeXg);
  const aXg = Number(reasoning.awayXg ?? serverStats?.awayXg);
  const hScored = Number(reasoning.homeAvgScored);
  const hConceded = Number(reasoning.homeAvgConceded);
  const aScored = Number(reasoning.awayAvgScored);
  const aConceded = Number(reasoning.awayAvgConceded);

  const formDiff =
    Number.isFinite(hScored) &&
    Number.isFinite(hConceded) &&
    Number.isFinite(aScored) &&
    Number.isFinite(aConceded)
      ? Math.max(-1, Math.min(1, (hScored - hConceded - (aScored - aConceded)) / 3))
      : undefined;
  const venueDiff =
    Number.isFinite(hXg) && Number.isFinite(aXg)
      ? Math.max(-1, Math.min(1, (hXg - aXg) / 3))
      : undefined;
  const isDataFresh =
    !fixture.insufficientData &&
    !serverStats?.insufficientData &&
    !reasoning.isStaleData;

  const scorecard = evaluateMultiCheckScorecard(
    {
      marketCode: variant.marketCode,
      league: compCode,
      homeTeamName: homeClean,
      awayTeamName: awayClean,
      pGoals: calProb,
      pShots: Number.isFinite(hXg) && Number.isFinite(aXg) ? calProb : undefined,
      pMarket,
      bookmakerOdds: primaryQuote ? primaryQuote.decimalOdds : null,
      pBase: baseline.baseRate,
      formDiff,
      venueDiff,
      h2hCount: Number(reasoning.h2hMeetingsCount ?? expl.h2hPanel?.meetingsCount ?? 0),
      homeMatches,
      awayMatches,
      isDataFresh,
    },
    boardEntry.selection || variant.label
  );

  if (scorecard.recommendedTier === 'ABSTAIN') {
    const reasonCode: MarketFinderExclusionReasonCode = !isDataFresh
      ? 'stale_data'
      : homeMatches < 10 || awayMatches < 10
      ? 'no_team_history'
      : 'evidence_gate';
    return {
      hasStoredBoardEntry: true,
      exclusionReasonCode: reasonCode,
      exclusionReason: buildHumanExclusionReason({
        boardEntry,
        bundle,
        isFlagged: false,
        compCode,
        variant,
        checksPassed: scorecard.checksPassed,
        scorecardTier: scorecard.recommendedTier,
        minTier,
        isDataFresh,
      }),
    };
  }

  const storedTier: ConfidenceTier =
    boardEntry.confidenceTier === 'HIGH' ||
    boardEntry.confidenceTier === 'MEDIUM' ||
    boardEntry.confidenceTier === 'LOW'
      ? boardEntry.confidenceTier
      : calProb >= 0.72
      ? 'HIGH'
      : calProb >= 0.56
      ? 'MEDIUM'
      : 'LOW';

  let effectiveTier: ConfidenceTier = minTierOf(storedTier, scorecard.recommendedTier);
  if (entryGate.tierMode === 'SPECULATIVE_ONLY' || isUnpromotedShots || isExperimentalHsh) {
    effectiveTier = 'LOW';
  }

  if (!tierMeetsMinimum(effectiveTier, minTier)) {
    return {
      hasStoredBoardEntry: true,
      exclusionReasonCode: 'below_tier',
      exclusionReason: buildHumanExclusionReason({
        boardEntry,
        bundle,
        isFlagged: false,
        compCode,
        variant,
        checksPassed: scorecard.checksPassed,
        scorecardTier: scorecard.recommendedTier,
        effectiveTier,
        minTier,
      }),
    };
  }

  const storedUnc = Number(serverStats?.uncertaintyScore);
  const halfWidth =
    Number.isFinite(storedUnc) && storedUnc > 0
      ? Math.min(0.18, Math.max(scorecard.stacked.halfWidth, storedUnc))
      : scorecard.stacked.halfWidth;
  const uncertaintyLow = Number(Math.max(0.01, calProb - halfWidth).toFixed(4));
  const uncertaintyHigh = Number(Math.min(0.99, calProb + halfWidth).toFixed(4));

  const plainPick = cleanDisplayText(boardEntry.selection || variant.label);

  const whyLine = buildFactualWhyLine({
    variant,
    homeName: homeClean,
    awayName: awayClean,
    probability: calProb,
    baseRate: baseline.baseRate,
    bundle,
    freshPrice: primaryQuote,
    checksPassed: scorecard.checksPassed,
  });

  const alts: MarketFinderAlternativeRow[] = (expl.marketBoard || [])
    .filter(
      (m) =>
        canonicalizeMarketCode(m.marketCode, m.selection) !==
          canonicalizeMarketCode(variant.marketCode) &&
        Boolean(m.recommended) &&
        Number.isFinite(Number(m.calibratedProbability)) &&
        !isDisabledForMarketFinder(m)
    )
    .sort((a, b) => Number(b.calibratedProbability || 0) - Number(a.calibratedProbability || 0))
    .slice(0, 3)
    .map((m) => ({
      marketCode: canonicalizeMarketCode(m.marketCode, m.selection),
      marketName: cleanDisplayText(m.marketName),
      selection: cleanDisplayText(m.selection),
      probability: Number(m.calibratedProbability),
      confidenceTier: (m.confidenceTier || 'MEDIUM') as ConfidenceTier,
    }));

  const liftOverBaseRate = Number((calProb - baseline.baseRate).toFixed(4));

  const fullRow: MarketFinderRow = {
    fixtureId: fixture.id,
    homeTeamId: String(fixture.homeTeam?.id || ''),
    awayTeamId: String(fixture.awayTeam?.id || ''),
    homeTeamName: homeClean,
    awayTeamName: awayClean,
    homeTeamAbbr: fixture.homeTeam?.tla || fixture.homeTeam?.shortName,
    awayTeamAbbr: fixture.awayTeam?.tla || fixture.awayTeam?.shortName,
    homeCrestUrl: fixture.homeTeam?.crestUrl,
    awayCrestUrl: fixture.awayTeam?.crestUrl,
    competitionId: compId,
    competitionCode: compCode,
    competitionName: compName,
    kickoffTime: fixture.kickoffTime,
    marketCode: variant.marketCode,
    marketName: cleanDisplayText(boardEntry.marketName || variant.label),
    selectionPlain: plainPick,
    calibratedProbability: Number(calProb.toFixed(4)),
    baseRate: Number(baseline.baseRate.toFixed(4)),
    liftOverBaseRate,
    demarginedMarketProbability: demarginedMarketProb,
    marketAgreement,
    marketAgreementLabel,
    uncertaintyLow,
    uncertaintyHigh,
    tier: effectiveTier,
    checksPassed: scorecard.checksPassed,
    totalChecks: scorecard.totalChecks,
    scorecardChecks: scorecard.checks.map((c) => ({
      ...c,
      label: cleanDisplayText(c.label),
      reason: cleanDisplayText(c.reason),
    })),
    oneLineWhy: whyLine,
    priceStatus: primaryQuote ? 'priced' : 'probability_only',
    priceDisplay: primaryQuote
      ? cleanDisplayText(
          `${primaryQuote.decimalOdds.toFixed(2)} at ${primaryQuote.bookmaker} (${primaryQuote.ageLabel})`
        )
      : 'probability only, no market price',
    primaryPrice: primaryQuote || undefined,
    bestOdds: freshQuotes.length > 0 ? freshQuotes : undefined,
    alternatives: alts,
    isTopPick: Boolean(boardEntry.isTopPick),
    isExperimental: Boolean(variant.isExperimental || boardEntry.isExperimental || isUnpromotedShots || isExperimentalHsh),
    experimentalLabel: isExperimentalBttsMarket({ marketCode: boardEntry.marketCode })
      ? 'Experimental, near coin flip, not a pick'
      : variant.isExperimental || boardEntry.isExperimental || isUnpromotedShots || isExperimentalHsh
      ? 'Experimental'
      : undefined,
  };

  const confidenceRank =
    TIER_WEIGHT[effectiveTier] * 1000 +
    scorecard.checksPassed * 40 +
    Math.max(0, liftOverBaseRate) * 100 +
    calProb * 10 +
    (primaryQuote ? 1 : 0);

  return {
    hasStoredBoardEntry: true,
    qualifying: {
      row: fullRow,
      confidenceRank,
      liftOverBaseRate,
    },
  };
}

function redactRowForTier(
  row: MarketFinderRow,
  tierPolicy: MarketFinderTierPolicy
): MarketFinderRow {
  const redacted: MarketFinderRow = {
    fixtureId: row.fixtureId,
    homeTeamId: row.homeTeamId,
    awayTeamId: row.awayTeamId,
    homeTeamName: row.homeTeamName,
    awayTeamName: row.awayTeamName,
    homeTeamAbbr: row.homeTeamAbbr,
    awayTeamAbbr: row.awayTeamAbbr,
    homeCrestUrl: row.homeCrestUrl,
    awayCrestUrl: row.awayCrestUrl,
    competitionId: row.competitionId,
    competitionCode: row.competitionCode,
    competitionName: row.competitionName,
    kickoffTime: row.kickoffTime,
    marketCode: row.marketCode,
    marketName: row.marketName,
    selectionPlain: row.selectionPlain,
    calibratedProbability: row.calibratedProbability,
    baseRate: row.baseRate,
    liftOverBaseRate: row.liftOverBaseRate,
    demarginedMarketProbability: tierPolicy.showPrices
      ? row.demarginedMarketProbability ?? null
      : undefined,
    marketAgreement: row.marketAgreement ?? null,
    marketAgreementLabel: row.marketAgreementLabel ?? null,
    uncertaintyLow: row.uncertaintyLow,
    uncertaintyHigh: row.uncertaintyHigh,
    tier: row.tier,
    checksPassed: row.checksPassed,
    totalChecks: row.totalChecks,
    isTopPick: row.isTopPick,
    isExperimental: row.isExperimental,
    experimentalLabel: row.experimentalLabel,
    priceStatus: tierPolicy.showPrices
      ? row.priceStatus
      : row.primaryPrice
      ? 'tier_locked'
      : 'probability_only',
    priceDisplay: tierPolicy.showPrices
      ? row.priceDisplay
      : row.primaryPrice
      ? 'Premium required for live market price'
      : 'probability only, no market price',
  };

  if (tierPolicy.showOneLineWhy && row.oneLineWhy) {
    redacted.oneLineWhy = row.oneLineWhy;
  }
  if (tierPolicy.showScorecard && row.scorecardChecks) {
    redacted.scorecardChecks = row.scorecardChecks;
  }
  if (tierPolicy.showAlternatives && row.alternatives) {
    redacted.alternatives = row.alternatives;
  }
  if (tierPolicy.showPrices && row.primaryPrice) {
    redacted.primaryPrice = row.primaryPrice;
  }
  if (tierPolicy.showBestOdds && row.bestOdds) {
    redacted.bestOdds = row.bestOdds;
  }
  return redacted;
}

function rowMatchesSearchQuery(row: Pick<MarketFinderRow, 'homeTeamName' | 'awayTeamName' | 'homeTeamAbbr' | 'awayTeamAbbr' | 'competitionName' | 'competitionCode'>, qLower: string): boolean {
  if (!qLower) return true;
  const haystacks = [
    row.homeTeamName,
    row.awayTeamName,
    row.homeTeamAbbr || '',
    row.awayTeamAbbr || '',
    row.competitionName,
    row.competitionCode,
  ];
  return haystacks.some((val) => val.toLowerCase().includes(qLower));
}

interface ScoredCandidateRow {
  row: MarketFinderRow;
  sortWeight: number;
  liftOverBaseRate: number;
}

function sortCandidateRows(
  items: ScoredCandidateRow[],
  sort: MarketFinderSort
): void {
  items.sort((a, b) => {
    if (sort === 'lift') {
      if (b.liftOverBaseRate !== a.liftOverBaseRate) {
        return b.liftOverBaseRate - a.liftOverBaseRate;
      }
      if (b.sortWeight !== a.sortWeight) return b.sortWeight - a.sortWeight;
      return b.row.calibratedProbability - a.row.calibratedProbability;
    }
    if (sort === 'probability') {
      if (b.row.calibratedProbability !== a.row.calibratedProbability) {
        return b.row.calibratedProbability - a.row.calibratedProbability;
      }
      return b.sortWeight - a.sortWeight;
    }
    if (sort === 'kickoff') {
      const ka = Date.parse(a.row.kickoffTime);
      const kb = Date.parse(b.row.kickoffTime);
      if (ka !== kb) return ka - kb;
      return b.sortWeight - a.sortWeight;
    }
    // Experimental BTTS rows are all Low tier, so the usual confidence order is close to random.
    // Show them highest probability first.
    if (
      sort === 'confidence' &&
      isExperimentalBttsMarket({ marketCode: a.row.marketCode }) &&
      isExperimentalBttsMarket({ marketCode: b.row.marketCode })
    ) {
      if (b.row.calibratedProbability !== a.row.calibratedProbability) {
        return b.row.calibratedProbability - a.row.calibratedProbability;
      }
      return b.sortWeight - a.sortWeight;
    }
    if (b.sortWeight !== a.sortWeight) return b.sortWeight - a.sortWeight;
    return b.row.calibratedProbability - a.row.calibratedProbability;
  });
}

function applyTopPicksDiversityCaps(sorted: ScoredCandidateRow[]): {
  kept: ScoredCandidateRow[];
  droppedCount: number;
} {
  // Step 1: Maximum 2 per league
  const perLeagueCounter = new Map<string, number>();
  const leagueCapped: ScoredCandidateRow[] = [];
  for (const item of sorted) {
    const count = perLeagueCounter.get(item.row.competitionId) ?? 0;
    if (count >= 2) continue;
    perLeagueCounter.set(item.row.competitionId, count + 1);
    leagueCapped.push(item);
  }

  if (leagueCapped.length === 0) {
    return { kept: [], droppedCount: 0 };
  }

  // Step 2: Capped at 30% from one market
  // Find largest slate size K such that each market appears at most floor(K * 0.30) times (for K >= 4),
  // or at most 1 time when K <= 3 (unless only 1 distinct market exists, where we keep 1 pick).
  for (let targetK = leagueCapped.length; targetK >= 1; targetK -= 1) {
    const capPerMarket = targetK >= 4 ? Math.max(1, Math.floor(targetK * 0.30)) : 1;
    const perMarketCounter = new Map<string, number>();
    const chosen: ScoredCandidateRow[] = [];
    for (const item of leagueCapped) {
      const mc = item.row.marketCode;
      const cur = perMarketCounter.get(mc) ?? 0;
      if (cur >= capPerMarket) continue;
      perMarketCounter.set(mc, cur + 1);
      chosen.push(item);
      if (chosen.length === targetK) break;
    }
    if (chosen.length === targetK) {
      return {
        kept: chosen,
        droppedCount: Math.max(0, sorted.length - chosen.length),
      };
    }
  }

  return {
    kept: leagueCapped.slice(0, 1),
    droppedCount: Math.max(0, sorted.length - 1),
  };
}

function createEmptyExclusionCounts(): Record<MarketFinderExclusionReasonCode, number> {
  return {
    no_prediction_row: 0,
    no_team_history: 0,
    stale_data: 0,
    no_price: 0,
    below_tier: 0,
    evidence_gate: 0,
    model_error: 0,
  };
}

const SYNC_STALE_THRESHOLD_MS = 6 * 3_600_000;

function formatFreshnessTimestamp(iso: string | null, nowMs: number): string {
  if (!iso) return 'unknown';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const ageMin = Math.max(0, Math.round((nowMs - ts) / 60_000));
  if (ageMin < 60) return `${ageMin}m ago`;
  const ageHours = Math.round(ageMin / 60);
  if (ageHours < 48) return `${ageHours}h ago`;
  return new Date(ts).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

const REPRESENTATIVE_LEAGUE_CODES = ['E0', 'D1', 'USA'] as const;
const NOT_VALIDATED_EMPTY_MESSAGE =
  "This market hasn't passed our accuracy test yet, so we don't publish picks for it.";

function evaluateVariantValidationAcrossGroups(variant: MarketFinderVariant): {
  isValidated: boolean;
  validationLabel?: string;
  validationBss: number;
} {
  const fam = getMarketFamily(
    variant.optionType as SupportedOptionType,
    variant.marketCode,
    variant.marketCategory as MarketCategory
  );
  let anyValidated = false;
  let bestBss = -Infinity;

  for (const repCode of REPRESENTATIVE_LEAGUE_CODES) {
    const gate = checkMarketGating(fam, repCode, 30, variant.multiGoalsScope);
    if (Number.isFinite(gate.bss) && gate.bss > bestBss) {
      bestBss = gate.bss;
    }
    if (gate.isAllowed && gate.tierMode !== 'DISABLED' && gate.tierMode !== 'SPECULATIVE_ONLY') {
      anyValidated = true;
    }
  }

  return {
    isValidated: anyValidated,
    validationLabel: anyValidated ? undefined : 'Not validated yet',
    validationBss: Number.isFinite(bestBss) ? Number(bestBss.toFixed(4)) : 0,
  };
}

function enrichCatalogWithValidation(catalog: MarketFinderFamily[]): MarketFinderFamily[] {
  const enriched = catalog.map((fam) => {
    const annotatedVariants = fam.variants.map((v) => {
      const val = evaluateVariantValidationAcrossGroups(v);
      return {
        ...v,
        isValidated: val.isValidated,
        validationLabel: val.validationLabel,
        validationBss: val.validationBss,
      };
    });
    const sortedVariants = [
      ...annotatedVariants.filter((v) => v.isValidated !== false),
      ...annotatedVariants.filter((v) => v.isValidated === false),
    ];
    const defaultVariant =
      sortedVariants.find((v) => v.marketCode === fam.defaultMarketCode) || sortedVariants[0];
    const famValidated = defaultVariant.isValidated !== false;

    return {
      ...fam,
      defaultMarketCode: defaultVariant.marketCode,
      isValidated: famValidated,
      validationLabel: famValidated ? undefined : 'Not validated yet',
      validationBss: defaultVariant.validationBss ?? 0,
      variants: sortedVariants,
    };
  });

  return [
    ...enriched.filter((f) => f.isValidated !== false),
    ...enriched.filter((f) => f.isValidated === false),
  ];
}

function computeSuggestedValidatedMarkets(params: {
  catalog: MarketFinderFamily[];
  qualifyingCountsByCode?: Map<string, number>;
  excludeMarketCode?: string;
  limit?: number;
}): MarketFinderSuggestedMarket[] {
  const { catalog, qualifyingCountsByCode, excludeMarketCode, limit = 3 } = params;
  const excludeUpper = String(excludeMarketCode || '').toUpperCase();

  // Prefer one best validated variant per family (excluding Markets-only / DNB / draw-only fallbacks if stronger markets exist)
  const candidates: MarketFinderSuggestedMarket[] = [];
  for (const fam of catalog) {
    if (fam.id === 'draw_no_bet') continue;
    const validatedVars = fam.variants.filter(
      (v) => v.isValidated !== false && v.marketCode.toUpperCase() !== excludeUpper
    );
    if (validatedVars.length === 0) continue;

    // Pick variant with highest qualifying count on this window, falling back to default variant
    let bestVar =
      validatedVars.find((v) => v.marketCode === fam.defaultMarketCode) || validatedVars[0];
    let bestCount = qualifyingCountsByCode?.get(canonicalizeMarketCode(bestVar.marketCode)) ?? 0;

    if (qualifyingCountsByCode && qualifyingCountsByCode.size > 0) {
      for (const v of validatedVars) {
        const c = qualifyingCountsByCode.get(canonicalizeMarketCode(v.marketCode)) ?? 0;
        if (c > bestCount) {
          bestCount = c;
          bestVar = v;
        }
      }
    }

    candidates.push({
      familyId: fam.id,
      marketCode: bestVar.marketCode,
      label: bestVar.label,
      shortLabel: fam.label,
      qualifyingCount: bestCount,
      bss: bestVar.validationBss ?? 0,
    });
  }

  candidates.sort((a, b) => {
    if (b.qualifyingCount !== a.qualifyingCount) return b.qualifyingCount - a.qualifyingCount;
    return b.bss - a.bss;
  });

  return candidates.slice(0, limit);
}

function finalizeMarketFinderResponse(params: {
  view: MarketFinderViewMode;
  day: MarketFinderDay;
  leagueFilterLower: string;
  requestedLeague: string;
  minTier: MarketFinderMinTier;
  sort: MarketFinderSort;
  searchQuery: string;
  page: number;
  pageSize: number;
  selectedFamily: MarketFinderFamily;
  selectedVariant: MarketFinderVariant;
  catalog: MarketFinderFamily[];
  availableLeagues: MarketFinderLeagueOption[];
  windowFixturesCount: number;
  qualifyingCandidates: ScoredCandidateRow[];
  excluded: MarketFinderExcludedRow[];
  tierPolicy: MarketFinderTierPolicy;
  marketAgreementStats?: MarketAgreementStats;
  hasAnyStoredBoardData?: boolean;
  dataLastUpdatedAt?: string | null;
  qualifyingCountsByCode?: Map<string, number>;
  nowMs: number;
}): MarketFinderResponse {
  const {
    view,
    day,
    leagueFilterLower,
    requestedLeague,
    minTier,
    sort,
    searchQuery,
    page: rawPage,
    pageSize: rawPageSize,
    selectedFamily,
    selectedVariant,
    catalog,
    availableLeagues,
    windowFixturesCount,
    qualifyingCandidates,
    excluded,
    tierPolicy,
    marketAgreementStats,
    hasAnyStoredBoardData,
    dataLastUpdatedAt,
    nowMs,
  } = params;

  const pageSize = Math.max(1, Math.min(50, Math.floor(rawPageSize || 20)));
  const qLower = searchQuery.trim().toLowerCase();

  const sortedCandidates = [...qualifyingCandidates];
  sortCandidateRows(sortedCandidates, sort);

  // Filter by search query (team or league) before diversity caps / pagination
  const matchedCandidates = qLower
    ? sortedCandidates.filter((item) => rowMatchesSearchQuery(item.row, qLower))
    : sortedCandidates;
  const filteredExcluded = qLower
    ? excluded.filter((ex) => {
        const hay = `${ex.homeTeamName} ${ex.awayTeamName} ${ex.competitionName}`.toLowerCase();
        return hay.includes(qLower);
      })
    : excluded;

  const exclusionCounts = createEmptyExclusionCounts();
  for (const ex of filteredExcluded) {
    const code = ex.reasonCode || 'evidence_gate';
    exclusionCounts[code] = (exclusionCounts[code] ?? 0) + 1;
  }

  const lastUpdatedIso = dataLastUpdatedAt || null;
  const lastUpdatedMs = lastUpdatedIso ? Date.parse(lastUpdatedIso) : NaN;
  const allMissingPredictions =
    windowFixturesCount > 0 && exclusionCounts.no_prediction_row >= windowFixturesCount;
  const syncAgeStale = Number.isFinite(lastUpdatedMs) && nowMs - lastUpdatedMs > SYNC_STALE_THRESHOLD_MS;
  const isBehind = Boolean(allMissingPredictions || syncAgeStale);
  const staleMessage = isBehind
    ? lastUpdatedIso
      ? `Data last updated ${formatFreshnessTimestamp(lastUpdatedIso, nowMs)}, sync is behind.`
      : 'Data last updated unknown, sync is behind.'
    : null;
  const dataFreshness: MarketFinderDataFreshness = {
    lastUpdatedAt: lastUpdatedIso,
    isBehind,
    staleMessage,
  };

  const qualifyingTotal = matchedCandidates.length;

  let sameMarketRepetitionNote: string | null = null;
  if (view === 'by_market' && qualifyingTotal >= 4) {
    const heavyFavs = matchedCandidates.filter((x) => x.row.calibratedProbability >= 0.65).length;
    if (heavyFavs / qualifyingTotal >= 0.6) {
      sameMarketRepetitionNote = cleanDisplayText(
        `${heavyFavs} of ${qualifyingTotal} qualifying fixtures are heavy favourites clustering in this market (${selectedVariant.label}). Diversify across uncorrelated leagues or markets when combining legs.`
      );
    } else if (qualifyingTotal >= 6) {
      sameMarketRepetitionNote = cleanDisplayText(
        `All ${qualifyingTotal} games share the same market (${selectedVariant.label}), so outcomes cluster in similar match scripts.`
      );
    }
  }

  let selectedAfterCaps: ScoredCandidateRow[] = [];
  let hiddenByTierCap = 0;
  let freeVisibleLimit: number | null = null;
  let freeTotalGames: number | null = null;
  let unlockedMarketRowIds: Set<string> | null = null;

  if (view === 'top_picks') {
    const capped = applyTopPicksDiversityCaps(matchedCandidates);
    selectedAfterCaps = capped.kept;
  } else {
    selectedAfterCaps = [...matchedCandidates];
  }

  if (tierPolicy.capByVisibleFormula) {
    freeTotalGames = selectedAfterCaps.length;
    freeVisibleLimit = getFreeVisibleCount(freeTotalGames);
    const rankedForFree = [...selectedAfterCaps].sort((a, b) => {
      if (b.sortWeight !== a.sortWeight) return b.sortWeight - a.sortWeight;
      const probDiff = (b.row.calibratedProbability ?? 0) - (a.row.calibratedProbability ?? 0);
      if (probDiff !== 0) return probDiff;
      const kickDiff = getItemKickoffMs(a.row) - getItemKickoffMs(b.row);
      if (kickDiff !== 0) return kickDiff;
      return String(a.row.fixtureId || '').localeCompare(String(b.row.fixtureId || ''));
    });
    unlockedMarketRowIds = new Set(
      rankedForFree.slice(0, freeVisibleLimit).map((item) => String(item.row.fixtureId))
    );
    hiddenByTierCap = Math.max(0, freeTotalGames - unlockedMarketRowIds.size);
  }

  const totalRows = selectedAfterCaps.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.max(1, Math.min(Math.floor(rawPage || 1), totalPages));
  const start = (page - 1) * pageSize;
  const pagedRows = selectedAfterCaps
    .slice(start, start + pageSize)
    .map((item) => {
      if (unlockedMarketRowIds && !unlockedMarketRowIds.has(String(item.row.fixtureId))) {
        return redactLockedMarketRow(item.row) as MarketFinderRow;
      }
      return {
        ...redactRowForTier(item.row, tierPolicy),
        predictionLocked: false,
      };
    });

  const dayPhrase = formatDayWindowLabel(day);
  const excludedCount = filteredExcluded.length;
  const summaryLine =
    view === 'top_picks'
      ? cleanDisplayText(
          `${windowFixturesCount} ${
            windowFixturesCount === 1 ? 'fixture' : 'fixtures'
          } ${dayPhrase}, ${totalRows} top ${
            totalRows === 1 ? 'pick' : 'picks'
          } shown, ${excludedCount} below the minimum or abstained`
        )
      : cleanDisplayText(
          `${windowFixturesCount} ${
            windowFixturesCount === 1 ? 'fixture' : 'fixtures'
          } ${dayPhrase}, ${qualifyingTotal} qualify, ${excludedCount} below the minimum or abstained`
        );

  const selectedCodeUpper = selectedVariant.marketCode.toUpperCase();
  const selectedIsShots = isShotsMarketCode(selectedCodeUpper);
  const selectedIsSot =
    selectedCodeUpper.startsWith('SOT_') ||
    selectedCodeUpper.startsWith('TEAM_SOT_');
  const selectedIsDraw =
    selectedCodeUpper === '1X2_DRAW' ||
    selectedCodeUpper === '2H_RESULT_DRAW' ||
    selectedCodeUpper === 'COMBO_DRAW_OR_O25' ||
    selectedCodeUpper === 'CORNERS_1X2_DRAW';
  const selectedIsDnb = selectedCodeUpper.startsWith('DNB_');
  const selectedIsBttsFamily =
    selectedVariant.optionType === 'both_teams_to_score' ||
    selectedCodeUpper.startsWith('BTTS_') ||
    selectedCodeUpper.startsWith('COMBO_BTTS_');
  const selectedIsLowCappedDraw =
    selectedCodeUpper === 'DC_12' ||
    selectedCodeUpper === '2H_DC_12' ||
    selectedCodeUpper === 'CORNERS_1X2_DRAW';

  const bttsGateSample = selectedIsBttsFamily
    ? checkMarketGating('both_teams_to_score', 'PL', 30)
    : null;
  const bttsBlockedEverywhere =
    selectedIsBttsFamily &&
    !isExperimentalFinderMarket({ marketCode: selectedVariant.marketCode }) &&
    bttsGateSample &&
    (!bttsGateSample.isAllowed || bttsGateSample.tierMode === 'DISABLED');

  const selectedFamilyEnriched =
    catalog.find((f) => f.id === selectedFamily.id) || selectedFamily;
  const selectedVariantEnriched =
    selectedFamilyEnriched.variants.find(
      (v) => v.marketCode.toUpperCase() === selectedVariant.marketCode.toUpperCase()
    ) || selectedVariant;
  // Highest scoring half is an experimental market with its own 70% floor. It must show the
  // real per-game reasons (probability vs the floor) instead of a generic "Not validated yet".
  const selectedIsExperimentalHsh = isExperimentalFinderMarket({
    marketCode: selectedVariant.marketCode,
    optionType: selectedVariant.optionType,
  });
  const selectedMarketValidated =
    view !== 'by_market' ||
    selectedIsExperimentalHsh ||
    selectedVariantEnriched.isValidated !== false;
  const suggestedValidatedMarkets = !selectedMarketValidated
    ? computeSuggestedValidatedMarkets({
        catalog,
        qualifyingCountsByCode: params.qualifyingCountsByCode,
        excludeMarketCode: selectedVariantEnriched.marketCode,
        limit: 3,
      })
    : [];

  const emptyMessage =
    totalRows === 0
      ? view === 'by_market' && !selectedMarketValidated
        ? NOT_VALIDATED_EMPTY_MESSAGE
        : cleanDisplayText(
          qLower
            ? `No qualifying picks match "${searchQuery.trim()}". Try clearing the search or relaxing filters.`
            : isBehind && staleMessage
            ? staleMessage
            : view === 'by_market' && bttsBlockedEverywhere
            ? NOT_VALIDATED_EMPTY_MESSAGE
            : view === 'by_market' && (selectedCodeUpper === 'BTTS_YES' || selectedCodeUpper === 'BTTS_NO')
            ? `No game qualifies for ${selectedVariant.label} ${dayPhrase}. This is an Experimental preview built from each team's scoring and conceding record. It only shows games at 50% or higher and is never used for top picks or slips. Open Show excluded to see each game's probability.`
            : view === 'by_market' && selectedIsShots && !hasAnyStoredBoardData
            ? selectedIsSot
              ? `No stored shots on target data or shadow predictions are available ${dayPhrase} yet. This Over only Experimental market shows real data only.`
              : `No stored shots data or shadow predictions are available ${dayPhrase} yet. This Over only Experimental market shows real data only.`
            : view === 'by_market' && selectedIsShots && minTier !== 'LOW'
            ? 'Experimental shots previews are capped at Low tier until 40 settled shadow picks clear the 95% interval check. Switch Minimum tier to Low to inspect stored previews.'
            : view === 'by_market' && windowFixturesCount === 0 && (selectedIsDraw || selectedIsDnb || selectedCodeUpper.startsWith('DC_') || selectedCodeUpper.startsWith('2H_DC_'))
            ? `No upcoming fixtures are stored ${dayPhrase}, so ${selectedVariant.label} has no qualifying games yet.`
            : view === 'by_market' && selectedIsDnb
            ? `Draw no bet (${selectedVariant.label}) is substitute only and is not promoted as a primary board pick. No fixtures qualify ${dayPhrase}.`
            : view === 'by_market' && selectedCodeUpper === '1X2_DRAW'
            ? `No game qualifies for Draw (X) ${dayPhrase}. Draw requires at least 30% probability, is disabled on UK leagues (95% CI includes 0), and is enabled on EU leagues.`
            : view === 'by_market' && selectedCodeUpper === '2H_RESULT_DRAW'
            ? `No game qualifies for 2nd half result: Draw ${dayPhrase}. Enabled on UK and EU leagues; abstains when half-level evidence or tier threshold is not met.`
            : view === 'by_market' && selectedCodeUpper === 'CORNERS_1X2_DRAW'
            ? `No game qualifies for Corners 1X2: Equal corners ${dayPhrase}. Enabled on UK leagues only (EU 95% CI includes 0) and requires verified corner history.`
            : view === 'by_market' && selectedCodeUpper === 'COMBO_DRAW_OR_O25'
            ? `No game qualifies for Draw or Over 2.5 goals ${dayPhrase}. Enabled via double chance gating; abstains when stored entries do not clear the minimum tier.`
            : view === 'by_market' && selectedIsLowCappedDraw && minTier !== 'LOW'
            ? `${selectedVariant.label} is capped at Low tier because its walk forward interval does not beat base rate. Switch Minimum tier to Low to inspect stored entries.`
            : day === 'today'
            ? view === 'top_picks'
              ? 'No game qualifies for top picks today. The model abstains when evidence is weak.'
              : 'No game qualifies for this market today. The model abstains when evidence is weak.'
            : view === 'top_picks'
            ? `No game qualifies for top picks ${dayPhrase}. The model abstains when evidence is weak.`
            : `No game qualifies for this market ${dayPhrase}. The model abstains when evidence is weak.`
        )
      : null;

  return {
    query: {
      view,
      familyId: selectedFamily.id,
      marketCode: selectedVariant.marketCode,
      day,
      league: leagueFilterLower === 'ALL' ? 'ALL' : requestedLeague,
      minTier,
      sort,
      q: searchQuery.trim(),
    },
    selectedFamily: selectedFamilyEnriched,
    selectedVariant: selectedVariantEnriched,
    evidence: getMarketEvidenceSummary(selectedVariantEnriched.marketCode),
    catalog,
    availableLeagues,
    tierPolicy,
    counts: {
      windowFixtures: windowFixturesCount,
      qualifyingTotal,
      qualifyingShown: selectedAfterCaps.length,
      excludedCount,
      hiddenByTierCap,
      freeVisibleLimit,
      freeTotalGames,
      lockedCount: hiddenByTierCap,
    },
    pagination: {
      page,
      pageSize,
      totalRows,
      totalPages,
    },
    marketAgreementStats: marketAgreementStats ?? emptyAgreementStats(),
    exclusionCounts,
    dataFreshness,
    selectedMarketValidated,
    suggestedValidatedMarkets,
    summaryLine,
    sameMarketRepetitionNote,
    rows: pagedRows,
    excluded: filteredExcluded,
    emptyMessage,
    generatedAt: new Date(nowMs).toISOString(),
  };
}

export function evaluateMarketFinderSlate(params: {
  fixtures: Fixture[];
  pickBundles: Map<string, StoredFootballPickBundle>;
  quotesByMatch: Record<string, StoredOddsSnapshot[]>;
  flaggedFixtureIds: Set<string>;
  query: MarketFinderQuery;
  tierPolicy: MarketFinderTierPolicy;
  marketAgreementStats?: MarketAgreementStats;
  dataLastUpdatedAt?: string | null;
  nowMs?: number;
}): MarketFinderResponse {
  const nowMs = params.nowMs ?? Date.now();
  const day: MarketFinderDay =
    params.query.day === 'tomorrow'
      ? 'tomorrow'
      : params.query.day === 'next7'
      ? 'next7'
      : 'today';
  const view: MarketFinderViewMode =
    params.query.view === 'by_market'
      ? 'by_market'
      : params.query.view === 'top_picks'
      ? 'top_picks'
      : params.query.market || params.query.family
      ? 'by_market'
      : 'top_picks';
  const minTier: MarketFinderMinTier =
    params.query.minTier === 'HIGH' || params.query.minTier === 'LOW'
      ? params.query.minTier
      : 'MEDIUM';
  const sort: MarketFinderSort =
    params.query.sort === 'lift' ||
    params.query.sort === 'confidence' ||
    params.query.sort === 'probability' ||
    params.query.sort === 'kickoff'
      ? params.query.sort
      : view === 'top_picks'
      ? 'lift'
      : 'confidence';
  const requestedLeague = String(params.query.league || 'ALL').trim();
  const leagueFilterLower =
    requestedLeague && requestedLeague.toUpperCase() !== 'ALL'
      ? requestedLeague.toLowerCase()
      : 'ALL';
  const searchQuery = String(params.query.q || '').trim();
  const page = Math.max(1, Math.floor(Number(params.query.page) || 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.query.pageSize) || 20)));

  const catalog = enrichCatalogWithValidation(getMarketFinderCatalog());
  const safeRequestedMarket =
    params.query.market && isHiddenOrUnsupportedMarketCode(params.query.market)
      ? undefined
      : params.query.market;
  const { family: rawSelectedFamily, variant: rawSelectedVariant } = findMarketFinderVariant(
    safeRequestedMarket,
    params.query.family
  );
  const selectedFamily = catalog.find((f) => f.id === rawSelectedFamily.id) || rawSelectedFamily;
  const selectedVariant =
    selectedFamily.variants.find(
      (v) => v.marketCode.toUpperCase() === rawSelectedVariant.marketCode.toUpperCase()
    ) || rawSelectedVariant;

  const leagueMap = new Map<string, MarketFinderLeagueOption>();
  for (const fx of params.fixtures) {
    const cid = getFixtureCanonicalCompetitionId(fx).toLowerCase();
    const code = cleanDisplayText(fx.competition?.code || cid.toUpperCase());
    const canonicalName = CANONICAL_COMPETITIONS_CATALOG[cid]?.name;
    const name = cleanDisplayText(canonicalName || fx.competition?.name || code);
    const existing = leagueMap.get(cid);
    if (existing) {
      existing.fixtureCount += 1;
    } else {
      leagueMap.set(cid, { id: cid, code, name, fixtureCount: 1 });
    }
  }
  const availableLeagues = Array.from(leagueMap.values()).sort(
    (a, b) => b.fixtureCount - a.fixtureCount || a.name.localeCompare(b.name)
  );

  const scopedFixtures = params.fixtures.filter((fx) => {
    if (leagueFilterLower === 'ALL') return true;
    const cid = getFixtureCanonicalCompetitionId(fx).toLowerCase();
    const code = String(fx.competition?.code || '').toLowerCase();
    return cid === leagueFilterLower || code === leagueFilterLower;
  });

  const qualifyingFull: ScoredCandidateRow[] = [];
  const excluded: MarketFinderExcludedRow[] = [];
  const allVariants = catalog.flatMap((fam) => fam.variants);
  let hasAnyStoredBoardData = false;

  for (const fixture of scopedFixtures) {
    const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
    const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
    const compId = getFixtureCanonicalCompetitionId(fixture).toLowerCase();
    const compCode = cleanDisplayText(fixture.competition?.code || compId.toUpperCase());
    const compName = cleanDisplayText(
      CANONICAL_COMPETITIONS_CATALOG[compId]?.name || fixture.competition?.name || compCode
    );
    const kickoffMs = Date.parse(fixture.kickoffTime);
    const bundle = params.pickBundles.get(fixture.id);
    const isFlagged =
      params.flaggedFixtureIds.has(fixture.id) ||
      Boolean(bundle?.isHidden || bundle?.voidedReason);
    const snapshots = params.quotesByMatch[fixture.id] || [];

    if (view === 'by_market') {
      let evaluated: EvaluatedFixtureMarketResult;
      try {
        evaluated = evaluateFixtureMarketCandidate({
          fixture,
          homeClean,
          awayClean,
          compId,
          compCode,
          compName,
          kickoffMs,
          bundle,
          snapshots,
          isFlagged,
          variant: selectedVariant,
          minTier,
          nowMs,
        });
      } catch (err) {
        const msg = sanitizeServerErrorMessage(err, 'Model evaluation failed for this fixture');
        console.error(`[marketFinder] model_error fixture=${fixture.id} market=${selectedVariant.marketCode}:`, msg);
        evaluated = {
          exclusionReasonCode: 'model_error',
          exclusionReason: `Model error: ${msg}`,
        };
      }
      if (evaluated.hasStoredBoardEntry) {
        hasAnyStoredBoardData = true;
      }
      if (evaluated.qualifying) {
        qualifyingFull.push({
          row: evaluated.qualifying.row,
          sortWeight: evaluated.qualifying.confidenceRank,
          liftOverBaseRate: evaluated.qualifying.liftOverBaseRate,
        });
      } else {
        excluded.push({
          fixtureId: fixture.id,
          homeTeamName: homeClean,
          awayTeamName: awayClean,
          competitionName: compName,
          kickoffTime: fixture.kickoffTime,
          reasonCode: evaluated.exclusionReasonCode || 'evidence_gate',
          reason: evaluated.exclusionReason || 'Did not clear evidence and scorecard checks',
        });
      }
    } else {
      // top_picks: evaluate all enabled non-shadow variants on fixture and select highest lift over base rate
      let bestCandidate: ScoredCandidateRow | null = null;
      let fallbackReason = 'No market cleared confidence and scorecard checks';
      let fallbackReasonCode: MarketFinderExclusionReasonCode = bundle?.writtenExplanation
        ? 'evidence_gate'
        : classifyMissingBundleReason(bundle, isFlagged);

      for (const variant of allVariants) {
        if (
          isShotsMarketCode(variant.marketCode) &&
          !shadowLearningLoop.isFamilyLive(variant.marketCode)
        ) {
          continue;
        }
        let evaluated: EvaluatedFixtureMarketResult;
        try {
          evaluated = evaluateFixtureMarketCandidate({
            fixture,
            homeClean,
            awayClean,
            compId,
            compCode,
            compName,
            kickoffMs,
            bundle,
            snapshots,
            isFlagged,
            variant,
            minTier,
            nowMs,
          });
        } catch (err) {
          const msg = sanitizeServerErrorMessage(err, 'Model evaluation failed');
          evaluated = {
            exclusionReasonCode: 'model_error',
            exclusionReason: `Model error: ${msg}`,
          };
        }
        if (evaluated.qualifying) {
          const candidate: ScoredCandidateRow = {
            row: evaluated.qualifying.row,
            sortWeight: evaluated.qualifying.confidenceRank,
            liftOverBaseRate: evaluated.qualifying.liftOverBaseRate,
          };
          if (
            !bestCandidate ||
            candidate.liftOverBaseRate > bestCandidate.liftOverBaseRate + 1e-6 ||
            (Math.abs(candidate.liftOverBaseRate - bestCandidate.liftOverBaseRate) <= 1e-6 &&
              candidate.sortWeight > bestCandidate.sortWeight)
          ) {
            bestCandidate = candidate;
          }
        } else if (
          fallbackReason === 'No market cleared confidence and scorecard checks' &&
          evaluated.exclusionReason &&
          evaluated.exclusionReason !== 'Market not present on stored pre match board'
        ) {
          fallbackReason = evaluated.exclusionReason;
          fallbackReasonCode = evaluated.exclusionReasonCode || fallbackReasonCode;
        }
      }

      if (bestCandidate) {
        qualifyingFull.push(bestCandidate);
      } else {
        excluded.push({
          fixtureId: fixture.id,
          homeTeamName: homeClean,
          awayTeamName: awayClean,
          competitionName: compName,
          kickoffTime: fixture.kickoffTime,
          reasonCode: fallbackReasonCode,
          reason: fallbackReason,
        });
      }
    }
  }

  let latestRecordedIso: string | null = params.dataLastUpdatedAt ?? null;
  if (!latestRecordedIso) {
    let latestMs = -Infinity;
    for (const b of params.pickBundles.values()) {
      const ts = b?.recordedAt ? Date.parse(b.recordedAt) : NaN;
      if (Number.isFinite(ts) && ts > latestMs) {
        latestMs = ts;
        latestRecordedIso = b.recordedAt;
      }
    }
  }

  return finalizeMarketFinderResponse({
    view,
    day,
    leagueFilterLower,
    requestedLeague,
    minTier,
    sort,
    searchQuery,
    page,
    pageSize,
    selectedFamily,
    selectedVariant,
    catalog,
    availableLeagues,
    windowFixturesCount: scopedFixtures.length,
    qualifyingCandidates: qualifyingFull,
    excluded,
    tierPolicy: params.tierPolicy,
    marketAgreementStats: params.marketAgreementStats,
    hasAnyStoredBoardData,
    dataLastUpdatedAt: latestRecordedIso,
    nowMs,
  });
}

async function fetchUpcomingWindowFootballFixturesUncached(
  day: MarketFinderDay,
  nowMs: number
): Promise<Fixture[]> {
  const bounds = getMarketFinderDayBounds(day, nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const isRemote = persistenceBackendInfo().isRemoteSupabase;

  const serviceClient = getSupabaseServiceClient();
  if (serviceClient && isRemote) {
    const runQuery = () =>
      serviceClient
        .from('fixtures')
        .select(FIXTURE_READ_COLUMNS)
        .neq('competition_id', 'comp_nba')
        .gte('kickoff_time', bounds.startIso)
        .lt('kickoff_time', bounds.endIso)
        .gt('kickoff_time', nowIso)
        .in('status', ['TIMED', 'SCHEDULED'])
        .order('kickoff_time', { ascending: true })
        .limit(250);

    let { data, error } = await runQuery();
    // The database gateway sometimes answers with an HTML error page (timeout or
    // upstream hiccup). Retry a couple of times before giving up.
    for (let attempt = 0; error && attempt < 2; attempt++) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      ({ data, error } = await runQuery());
    }

    if (error) {
      const raw = String(error.message || '');
      const looksLikeHtml = /<\s*(!doctype|html|head|body)/i.test(raw);
      const detail = looksLikeHtml
        ? 'the database gateway returned an error page (temporary, please retry)'
        : raw.replace(/\s+/g, ' ').slice(0, 200);
      console.error('[MarketFinder] fixtures query failed:', detail);
      throw new Error(`Database error loading Market Finder fixtures: ${detail}`);
    }

    const rows = data || [];
    const logoResolutionMap =
      rows.length > 0 ? await getTeamLogoResolutionMap().catch(() => undefined) : undefined;
    const out: Fixture[] = [];
    for (const row of rows) {
      const mapped = mapDbRowToFixture(row, undefined, logoResolutionMap);
      if (!mapped || mapped.sport === 'basketball') continue;
      if (NON_UPCOMING_STATUSES.has(String(mapped.status || '').toUpperCase())) continue;
      const kMs = Date.parse(mapped.kickoffTime);
      if (!Number.isFinite(kMs) || kMs <= nowMs) continue;
      out.push(mapped);
    }
    return out;
  }

  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      try {
        const rows = db
          .prepare(
            `SELECT ${FIXTURE_READ_COLUMNS} FROM fixtures
             WHERE competition_id != 'comp_nba'
               AND kickoff_time >= ?
               AND kickoff_time < ?
               AND kickoff_time > ?
               AND status IN ('TIMED', 'SCHEDULED')
             ORDER BY kickoff_time ASC
             LIMIT 250`
          )
          .all(bounds.startIso, bounds.endIso, nowIso) as any[];
        const logoResolutionMap =
          rows.length > 0 ? await getTeamLogoResolutionMap().catch(() => undefined) : undefined;
        const out: Fixture[] = [];
        for (const row of rows) {
          const mapped = mapDbRowToFixture(row, undefined, logoResolutionMap);
          if (!mapped || mapped.sport === 'basketball') continue;
          if (NON_UPCOMING_STATUSES.has(String(mapped.status || '').toUpperCase())) continue;
          out.push(mapped);
        }
        return out;
      } catch {
        return [];
      }
    }
  }

  return [];
}

const loadUpcomingWindowFootballFixturesCached = cachedQuery(
  (day: MarketFinderDay) => fetchUpcomingWindowFootballFixturesUncached(day, Date.now()),
  ['market-finder-upcoming-fixtures-v1'],
  { revalidate: 120, tags: [CACHE_TAGS.fixtures, CACHE_TAGS.markets] }
);

export async function loadUpcomingWindowFootballFixtures(
  day: MarketFinderDay,
  nowMs?: number
): Promise<Fixture[]> {
  if (typeof nowMs === 'number' && Number.isFinite(nowMs)) {
    return fetchUpcomingWindowFootballFixturesUncached(day, nowMs);
  }
  return loadUpcomingWindowFootballFixturesCached(day);
}

const AGREEMENT_STATS_CACHE_KEY = 'market_finder:agreement_stats:v1';
const AGREEMENT_STATS_TTL_SEC = 300;

const computeSettledAgreementStatsCached = cachedQuery(
  async (): Promise<MarketAgreementStats> => {
    const cached = await serverCache.get<MarketAgreementStats>(AGREEMENT_STATS_CACHE_KEY);
    if (cached) return cached;

    const observations: Array<{
    calibratedProbability: number;
    demarginedMarketProbability: number | null;
    won: number;
  }> = [];

  try {
    const { picks, fixturesById } = await loadRawFootballPickAndFixtureRows();
    const seenPickKeys = new Set<string>();
    for (const row of picks) {
      const item = hydrateFootballPickItem(row, fixturesById.get(String(row.fixture_id)) || null);
      if (!item) continue;
      if (
        item.settlementStatus !== 'WON' &&
        item.settlementStatus !== 'HALF_WON' &&
        item.settlementStatus !== 'LOST'
      ) {
        continue;
      }
      const mktProb =
        typeof item.impliedProbability === 'number' &&
        item.impliedProbability > 0.01 &&
        item.impliedProbability < 0.99
          ? item.impliedProbability
          : item.hasRealPrice && item.bookmakerOdds && item.bookmakerOdds > 1.01
          ? demarginOdds(item.bookmakerOdds).demargined
          : null;
      if (mktProb === null) continue;
      seenPickKeys.add(`${item.fixtureId}::${canonicalizeMarketCode(item.marketCode)}`);
      observations.push({
        calibratedProbability: item.calibratedProbability,
        demarginedMarketProbability: mktProb,
        won: item.settlementStatus === 'WON' ? 1 : item.settlementStatus === 'HALF_WON' ? 0.5 : 0,
      });
    }

    // Also include settled shadow picks with stored market probability if forward picks are sparse
    if (observations.length < AGREEMENT_RELIABILITY_MIN_SAMPLE * 2 && typeof window === 'undefined' && !isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const shadowRows = db
          .prepare(
            `SELECT fixture_id, market, probability, market_probability, outcome
             FROM shadow_picks
             WHERE is_pick = 1
               AND settled_at IS NOT NULL
               AND outcome IS NOT NULL
               AND market_probability IS NOT NULL
               AND market_probability > 0.01
               AND market_probability < 0.99`
          )
          .all() as any[];
        for (const s of shadowRows) {
          const key = `${String(s.fixture_id)}::${canonicalizeMarketCode(String(s.market || ''))}`;
          if (seenPickKeys.has(key)) continue;
          const outcomeNum = Number(s.outcome);
          const calP = Number(s.probability);
          const mktP = Number(s.market_probability);
          if (!Number.isFinite(outcomeNum) || !Number.isFinite(calP) || !Number.isFinite(mktP)) continue;
          if (outcomeNum !== 0 && outcomeNum !== 1 && outcomeNum !== 0.5) continue;
          observations.push({
            calibratedProbability: calP,
            demarginedMarketProbability: mktP,
            won: outcomeNum,
          });
        }
      }
    }
  } catch {
    // Non-fatal: fail closed with insufficient sample stats
  }

  const stats = computeAgreementReliabilityStats(observations, AGREEMENT_RELIABILITY_MIN_SAMPLE);
  await serverCache.set(AGREEMENT_STATS_CACHE_KEY, stats, AGREEMENT_STATS_TTL_SEC);
  return stats;
  },
  ['market-finder-agreement-stats-v1'],
  { revalidate: 300, tags: [CACHE_TAGS.markets, CACHE_TAGS.performance] }
);

export async function loadSettledAgreementStats(): Promise<MarketAgreementStats> {
  return computeSettledAgreementStatsCached();
}

interface MarketFinderPoolMetaPayload {
  windowFixtures: number;
  lastUpdatedAt?: string | null;
  availableLeagues: MarketFinderLeagueOption[];
  fixtureSummaries: Array<{
    fixtureId: string;
    homeTeamName: string;
    awayTeamName: string;
    competitionId: string;
    competitionCode: string;
    competitionName: string;
    kickoffTime: string;
    blockedReasonCode?: MarketFinderExclusionReasonCode | null;
    blockedReason: string | null;
  }>;
}

interface MarketFinderPoolCandidatePayload {
  row: MarketFinderRow;
  confidenceRank: number;
  liftOverBaseRate: number;
}

interface StoredPoolRecord {
  id: string;
  pool_date: string;
  day_window: MarketFinderDay;
  fixture_id: string;
  competition_id: string;
  market_code: string;
  kickoff_time: string;
  is_fixture_top_pick: number;
  lift_over_base: number;
  row_json: string;
  computed_at: string;
}

const POOL_STALE_MS = 20 * 60_000;
const MARKET_FINDER_CACHE_TTL_SEC = 120;

async function writeMarketFinderPoolRows(
  poolDate: string,
  dayWindow: MarketFinderDay,
  records: StoredPoolRecord[]
): Promise<void> {
  const isRemote = persistenceBackendInfo().isRemoteSupabase;
  const serviceClient = getSupabaseServiceClient();
  if (serviceClient && isRemote) {
    const delRes = await serviceClient
      .from('market_finder_pool')
      .delete()
      .eq('pool_date', poolDate)
      .eq('day_window', dayWindow);
    if (delRes.error) {
      console.error('[marketFinder] pool delete error:', sanitizeServerErrorMessage(delRes.error));
    }
    if (records.length > 0) {
      const upRes = await serviceClient
        .from('market_finder_pool')
        .upsert(records, { onConflict: 'id' });
      if (upRes.error) {
        console.error('[marketFinder] pool upsert error:', sanitizeServerErrorMessage(upRes.error));
      }
    }
    return;
  }

  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const db = getLocalDatabase();
    if (!db) return;
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM market_finder_pool WHERE pool_date = ? AND day_window = ?').run(
        poolDate,
        dayWindow
      );
      const insertStmt = db.prepare(
        `INSERT INTO market_finder_pool (
          id, pool_date, day_window, fixture_id, competition_id, market_code,
          kickoff_time, is_fixture_top_pick, lift_over_base, row_json, computed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          fixture_id = excluded.fixture_id,
          competition_id = excluded.competition_id,
          market_code = excluded.market_code,
          kickoff_time = excluded.kickoff_time,
          is_fixture_top_pick = excluded.is_fixture_top_pick,
          lift_over_base = excluded.lift_over_base,
          row_json = excluded.row_json,
          computed_at = excluded.computed_at`
      );
      for (const r of records) {
        insertStmt.run(
          r.id,
          r.pool_date,
          r.day_window,
          r.fixture_id,
          r.competition_id,
          r.market_code,
          r.kickoff_time,
          r.is_fixture_top_pick,
          r.lift_over_base,
          r.row_json,
          r.computed_at
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {}
      throw err;
    }
  }
}

async function readSingleQueryMarketFinderPool(
  poolDate: string,
  dayWindow: MarketFinderDay
): Promise<StoredPoolRecord[] | null> {
  const isRemote = persistenceBackendInfo().isRemoteSupabase;
  const serviceClient = getSupabaseServiceClient();
  if (serviceClient && isRemote) {
    const { data, error } = await serviceClient
      .from('market_finder_pool')
      .select('id,pool_date,day_window,fixture_id,competition_id,market_code,kickoff_time,is_fixture_top_pick,lift_over_base,row_json,computed_at')
      .eq('pool_date', poolDate)
      .eq('day_window', dayWindow)
      .order('lift_over_base', { ascending: false })
      .limit(2000);
    if (error) {
      console.error('[marketFinder] pool read error:', sanitizeServerErrorMessage(error));
      return null;
    }
    if (!Array.isArray(data)) return null;
    return data as StoredPoolRecord[];
  }

  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const db = getLocalDatabase();
    if (!db) return null;
    try {
      const rows = db
        .prepare(
          `SELECT id, pool_date, day_window, fixture_id, competition_id, market_code,
                  kickoff_time, is_fixture_top_pick, lift_over_base, row_json, computed_at
           FROM market_finder_pool
           WHERE pool_date = ? AND day_window = ?
           ORDER BY lift_over_base DESC, kickoff_time ASC`
        )
        .all(poolDate, dayWindow) as StoredPoolRecord[];
      return rows;
    } catch {
      return null;
    }
  }
  return null;
}

function buildPoolRecordsForDayWindow(params: {
  poolDate: string;
  dayWindow: MarketFinderDay;
  fixtures: Fixture[];
  pickBundles: Map<string, StoredFootballPickBundle>;
  quotesByMatch: Record<string, StoredOddsSnapshot[]>;
  flaggedFixtureIds: Set<string>;
  allVariants: MarketFinderVariant[];
  nowMs: number;
}): StoredPoolRecord[] {
  const {
    poolDate,
    dayWindow,
    fixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds,
    allVariants,
    nowMs,
  } = params;
  const computedAt = new Date(nowMs).toISOString();

  const leagueMap = new Map<string, MarketFinderLeagueOption>();
  for (const fx of fixtures) {
    const cid = getFixtureCanonicalCompetitionId(fx).toLowerCase();
    const code = cleanDisplayText(fx.competition?.code || cid.toUpperCase());
    const canonicalName = CANONICAL_COMPETITIONS_CATALOG[cid]?.name;
    const name = cleanDisplayText(canonicalName || fx.competition?.name || code);
    const existing = leagueMap.get(cid);
    if (existing) existing.fixtureCount += 1;
    else leagueMap.set(cid, { id: cid, code, name, fixtureCount: 1 });
  }
  const availableLeagues = Array.from(leagueMap.values()).sort(
    (a, b) => b.fixtureCount - a.fixtureCount || a.name.localeCompare(b.name)
  );

  const fixtureSummaries: MarketFinderPoolMetaPayload['fixtureSummaries'] = [];
  const records: StoredPoolRecord[] = [];

  for (const fixture of fixtures) {
    const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
    const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
    const compId = getFixtureCanonicalCompetitionId(fixture).toLowerCase();
    const compCode = cleanDisplayText(fixture.competition?.code || compId.toUpperCase());
    const compName = cleanDisplayText(
      CANONICAL_COMPETITIONS_CATALOG[compId]?.name || fixture.competition?.name || compCode
    );
    const kickoffMs = Date.parse(fixture.kickoffTime);
    const bundle = pickBundles.get(fixture.id);
    const isFlagged =
      flaggedFixtureIds.has(fixture.id) ||
      Boolean(bundle?.isHidden || bundle?.voidedReason);
    const snapshots = quotesByMatch[fixture.id] || [];

    const fixtureCandidates: Array<{
      marketCode: string;
      row: MarketFinderRow;
      confidenceRank: number;
      liftOverBaseRate: number;
    }> = [];
    let blockedReason: string | null = null;
    let blockedReasonCode: MarketFinderExclusionReasonCode | null = null;

    if (isFlagged || !bundle || !bundle.writtenExplanation) {
      blockedReasonCode = classifyMissingBundleReason(bundle, isFlagged);
      blockedReason = buildHumanExclusionReason({
        boardEntry: null,
        bundle,
        isFlagged,
        compCode,
        variant: allVariants[0],
        minTier: 'LOW',
      });
    } else {
      const status = (bundle.writtenExplanation.reasoning as any)?.status;
      if (status === 'abstain' || status === 'thin_history') {
        const rawMsg = String(bundle.noRecommendationReason || (bundle.writtenExplanation.reasoning as any)?.reason || '').toLowerCase();
        blockedReasonCode =
          status === 'thin_history' || /history|stored match|sample|minimum 10/.test(rawMsg)
            ? 'no_team_history'
            : /stale|out of date|recency|behind/.test(rawMsg)
            ? 'stale_data'
            : 'evidence_gate';
        blockedReason = buildHumanExclusionReason({
          boardEntry: null,
          bundle,
          isFlagged: false,
          compCode,
          variant: allVariants[0],
          minTier: 'LOW',
        });
      }
    }

    if (!blockedReason) {
      for (const variant of allVariants) {
        try {
          const evaluated = evaluateFixtureMarketCandidate({
            fixture,
            homeClean,
            awayClean,
            compId,
            compCode,
            compName,
            kickoffMs,
            bundle,
            snapshots,
            isFlagged: false,
            variant,
            minTier: 'LOW',
            nowMs,
          });
          if (evaluated.qualifying) {
            fixtureCandidates.push({
              marketCode: variant.marketCode,
              row: evaluated.qualifying.row,
              confidenceRank: evaluated.qualifying.confidenceRank,
              liftOverBaseRate: evaluated.qualifying.liftOverBaseRate,
            });
          }
        } catch (err) {
          console.error(`[marketFinder] pool model_error fixture=${fixture.id} market=${variant.marketCode}:`, sanitizeServerErrorMessage(err));
        }
      }
    }

    fixtureSummaries.push({
      fixtureId: fixture.id,
      homeTeamName: homeClean,
      awayTeamName: awayClean,
      competitionId: compId,
      competitionCode: compCode,
      competitionName: compName,
      kickoffTime: fixture.kickoffTime,
      blockedReasonCode:
        blockedReasonCode ||
        (fixtureCandidates.length === 0 ? 'evidence_gate' : null),
      blockedReason:
        blockedReason ||
        (fixtureCandidates.length === 0 ? 'No market cleared confidence and scorecard checks' : null),
    });

    if (fixtureCandidates.length > 0) {
      fixtureCandidates.sort((a, b) => {
        if (b.liftOverBaseRate !== a.liftOverBaseRate) {
          return b.liftOverBaseRate - a.liftOverBaseRate;
        }
        return b.confidenceRank - a.confidenceRank;
      });
      fixtureCandidates.forEach((cand, idx) => {
        const payload: MarketFinderPoolCandidatePayload = {
          row: cand.row,
          confidenceRank: cand.confidenceRank,
          liftOverBaseRate: cand.liftOverBaseRate,
        };
        records.push({
          id: `${poolDate}:${dayWindow}:${fixture.id}:${cand.marketCode}`,
          pool_date: poolDate,
          day_window: dayWindow,
          fixture_id: fixture.id,
          competition_id: compId,
          market_code: cand.marketCode,
          kickoff_time: fixture.kickoffTime,
          is_fixture_top_pick: idx === 0 ? 1 : 0,
          lift_over_base: cand.liftOverBaseRate,
          row_json: JSON.stringify(payload),
          computed_at: computedAt,
        });
      });
    }
  }

  let latestPickIso: string | null = null;
  let latestPickMs = -Infinity;
  for (const b of pickBundles.values()) {
    const ts = b?.recordedAt ? Date.parse(b.recordedAt) : NaN;
    if (Number.isFinite(ts) && ts > latestPickMs) {
      latestPickMs = ts;
      latestPickIso = b.recordedAt;
    }
  }

  const metaPayload: MarketFinderPoolMetaPayload = {
    windowFixtures: fixtures.length,
    lastUpdatedAt: latestPickIso,
    availableLeagues,
    fixtureSummaries,
  };
  records.unshift({
    id: `meta:${poolDate}:${dayWindow}`,
    pool_date: poolDate,
    day_window: dayWindow,
    fixture_id: '__META__',
    competition_id: '__META__',
    market_code: '__META__',
    kickoff_time: '',
    is_fixture_top_pick: 0,
    lift_over_base: 999,
    row_json: JSON.stringify(metaPayload),
    computed_at: computedAt,
  });

  return records;
}

export async function precomputeMarketFinderPool(
  nowMs: number = Date.now(),
  targetDays: MarketFinderDay[] = ['today', 'tomorrow', 'next7']
): Promise<{ poolDate: string; daysComputed: number; rowsStored: number }> {
  const poolDate = new Date(nowMs).toISOString().slice(0, 10);
  const catalog = getMarketFinderCatalog();
  const allVariants = catalog.flatMap((f) => f.variants);

  // Load widest window ('next7') once, then slice fixtures by exact day bounds
  const widestFixtures = await loadUpcomingWindowFootballFixtures('next7', nowMs);
  const fixtureIds = widestFixtures.map((f) => f.id);
  const [pickBundles, quotesByMatch, flaggedFixtureIds] =
    fixtureIds.length > 0
      ? await Promise.all([
          loadStoredFootballPicksBatch(fixtureIds),
          matchesStore.getBookmakerQuotesForMatches(fixtureIds),
          getFlaggedExplanationFixtureIds(),
        ])
      : [
          new Map<string, StoredFootballPickBundle>(),
          {} as Record<string, StoredOddsSnapshot[]>,
          new Set<string>(),
        ];

  let totalStored = 0;
  for (const dayWindow of targetDays) {
    const bounds = getMarketFinderDayBounds(dayWindow, nowMs);
    const dayFixtures = widestFixtures.filter((fx) => {
      const kMs = Date.parse(fx.kickoffTime);
      return (
        fx.kickoffTime >= bounds.startIso &&
        fx.kickoffTime < bounds.endIso &&
        Number.isFinite(kMs) &&
        kMs > nowMs
      );
    });
    const records = buildPoolRecordsForDayWindow({
      poolDate,
      dayWindow,
      fixtures: dayFixtures,
      pickBundles,
      quotesByMatch,
      flaggedFixtureIds,
      allVariants,
      nowMs,
    });
    await writeMarketFinderPoolRows(poolDate, dayWindow, records);
    totalStored += records.length;
  }

  return {
    poolDate,
    daysComputed: targetDays.length,
    rowsStored: totalStored,
  };
}

function isPoolFresh(records: StoredPoolRecord[] | null, nowMs: number): records is StoredPoolRecord[] {
  if (!records || records.length === 0) return false;
  const metaRow = records.find((r) => r.fixture_id === '__META__');
  if (!metaRow) return false;
  const ts = Date.parse(metaRow.computed_at);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= POOL_STALE_MS;
}

export async function queryMarketFinder(params: {
  query: MarketFinderQuery;
  tierPolicy: MarketFinderTierPolicy;
  nowMs?: number;
}): Promise<MarketFinderResponse> {
  const nowMs = params.nowMs ?? Date.now();
  const day: MarketFinderDay =
    params.query.day === 'tomorrow'
      ? 'tomorrow'
      : params.query.day === 'next7'
      ? 'next7'
      : 'today';
  const view: MarketFinderViewMode =
    params.query.view === 'by_market'
      ? 'by_market'
      : params.query.view === 'top_picks'
      ? 'top_picks'
      : params.query.market || params.query.family
      ? 'by_market'
      : 'top_picks';
  const minTier: MarketFinderMinTier =
    params.query.minTier === 'HIGH' || params.query.minTier === 'LOW'
      ? params.query.minTier
      : 'MEDIUM';
  const sort: MarketFinderSort =
    params.query.sort === 'lift' ||
    params.query.sort === 'confidence' ||
    params.query.sort === 'probability' ||
    params.query.sort === 'kickoff'
      ? params.query.sort
      : view === 'top_picks'
      ? 'lift'
      : 'confidence';
  const requestedLeague = String(params.query.league || 'ALL').trim();
  const leagueFilterLower =
    requestedLeague && requestedLeague.toUpperCase() !== 'ALL'
      ? requestedLeague.toLowerCase()
      : 'ALL';
  const searchQuery = String(params.query.q || '').trim();
  const page = Math.max(1, Math.floor(Number(params.query.page) || 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.query.pageSize) || 20)));

  const catalog = enrichCatalogWithValidation(getMarketFinderCatalog());
  const safeRequestedMarket =
    params.query.market && isHiddenOrUnsupportedMarketCode(params.query.market)
      ? undefined
      : params.query.market;
  const { family: rawFamily, variant: rawVariant } = findMarketFinderVariant(
    safeRequestedMarket,
    params.query.family
  );
  const family = catalog.find((f) => f.id === rawFamily.id) || rawFamily;
  const variant =
    family.variants.find((v) => v.marketCode.toUpperCase() === rawVariant.marketCode.toUpperCase()) ||
    rawVariant;

  const cacheKey = [
    'market_finder',
    'v3',
    view,
    family.id,
    variant.marketCode,
    day,
    leagueFilterLower,
    minTier,
    sort,
    searchQuery.toLowerCase(),
    page,
    pageSize,
    params.tierPolicy.tier,
    params.tierPolicy.isAdmin ? 'admin' : 'std',
  ].join(':');

  const cached = await serverCache.get<MarketFinderResponse>(cacheKey);
  if (cached) {
    return cached;
  }

  const poolDate = new Date(nowMs).toISOString().slice(0, 10);
  const marketAgreementStats = await loadSettledAgreementStats();
  let poolRecords = await readSingleQueryMarketFinderPool(poolDate, day);

  if (!isPoolFresh(poolRecords, nowMs)) {
    // Fallback compute & store if schedule has not populated pool yet
    try {
      await precomputeMarketFinderPool(nowMs, [day]);
      poolRecords = await readSingleQueryMarketFinderPool(poolDate, day);
    } catch {
      poolRecords = null;
    }
  }

  if (poolRecords && poolRecords.length > 0) {
    const metaRec = poolRecords.find((r) => r.fixture_id === '__META__');
    let meta: MarketFinderPoolMetaPayload = {
      windowFixtures: 0,
      availableLeagues: [],
      fixtureSummaries: [],
    };
    if (metaRec) {
      try {
        meta = JSON.parse(metaRec.row_json) as MarketFinderPoolMetaPayload;
      } catch {}
    }

    // Reconstruct active upcoming fixture summaries (excluding started matches)
    const activeSummaries = meta.fixtureSummaries.filter((fx) => {
      const kMs = Date.parse(fx.kickoffTime);
      return Number.isFinite(kMs) && kMs > nowMs;
    });

    const leagueCountMap = new Map<string, MarketFinderLeagueOption>();
    for (const fx of activeSummaries) {
      const existing = leagueCountMap.get(fx.competitionId);
      if (existing) existing.fixtureCount += 1;
      else {
        leagueCountMap.set(fx.competitionId, {
          id: fx.competitionId,
          code: fx.competitionCode,
          name: fx.competitionName,
          fixtureCount: 1,
        });
      }
    }
    const availableLeagues = Array.from(leagueCountMap.values()).sort(
      (a, b) => b.fixtureCount - a.fixtureCount || a.name.localeCompare(b.name)
    );

    const scopedSummaries = activeSummaries.filter((fx) => {
      if (leagueFilterLower === 'ALL') return true;
      return (
        fx.competitionId === leagueFilterLower ||
        fx.competitionCode.toLowerCase() === leagueFilterLower
      );
    });
    const scopedFixtureIds = new Set(scopedSummaries.map((fx) => fx.fixtureId));

    const qualifyingByFixture = new Map<string, ScoredCandidateRow>();
    const qualifyingForMarket: ScoredCandidateRow[] = [];
    const qualifyingFixturesByMarket = new Map<string, Set<string>>();
    const targetMarketCode = canonicalizeMarketCode(variant.marketCode);
    let hasAnyStoredBoardData = false;

    for (const rec of poolRecords) {
      if (rec.fixture_id === '__META__') continue;
      if (!scopedFixtureIds.has(rec.fixture_id)) continue;
      const kMs = Date.parse(rec.kickoff_time);
      if (!Number.isFinite(kMs) || kMs <= nowMs) continue;

      const recCode = canonicalizeMarketCode(rec.market_code);
      if (view === 'by_market' && recCode === targetMarketCode) {
        hasAnyStoredBoardData = true;
      }

      let parsed: MarketFinderPoolCandidatePayload | null = null;
      try {
        parsed = JSON.parse(rec.row_json) as MarketFinderPoolCandidatePayload;
      } catch {
        continue;
      }
      if (!parsed || !parsed.row) continue;
      if (!tierMeetsMinimum(parsed.row.tier, minTier)) continue;

      let codeFixtures = qualifyingFixturesByMarket.get(recCode);
      if (!codeFixtures) {
        codeFixtures = new Set<string>();
        qualifyingFixturesByMarket.set(recCode, codeFixtures);
      }
      codeFixtures.add(rec.fixture_id);

      const cand: ScoredCandidateRow = {
        row: parsed.row,
        sortWeight: parsed.confidenceRank,
        liftOverBaseRate: parsed.liftOverBaseRate,
      };

      if (view === 'top_picks') {
        if (
          isShotsMarketCode(recCode) &&
          !shadowLearningLoop.isFamilyLive(recCode)
        ) {
          continue;
        }
        const prev = qualifyingByFixture.get(rec.fixture_id);
        if (
          !prev ||
          cand.liftOverBaseRate > prev.liftOverBaseRate + 1e-6 ||
          (Math.abs(cand.liftOverBaseRate - prev.liftOverBaseRate) <= 1e-6 &&
            cand.sortWeight > prev.sortWeight)
        ) {
          qualifyingByFixture.set(rec.fixture_id, cand);
        }
      } else if (recCode === targetMarketCode) {
        qualifyingForMarket.push(cand);
      }
    }

    const qualifyingCountsByCode = new Map<string, number>();
    for (const [code, fset] of qualifyingFixturesByMarket.entries()) {
      qualifyingCountsByCode.set(code, fset.size);
    }

    const qualifyingCandidates =
      view === 'top_picks'
        ? Array.from(qualifyingByFixture.values())
        : qualifyingForMarket;
    const qualifyingFixtureSet = new Set(qualifyingCandidates.map((c) => c.row.fixtureId));

    const selectedFamKey = getMarketFamily(
      variant.optionType as SupportedOptionType,
      variant.marketCode,
      variant.marketCategory as MarketCategory
    );

    const excluded: MarketFinderExcludedRow[] = scopedSummaries
      .filter((fx) => !qualifyingFixtureSet.has(fx.fixtureId))
      .map((fx) => {
        if (fx.blockedReason && fx.blockedReasonCode) {
          return {
            fixtureId: fx.fixtureId,
            homeTeamName: fx.homeTeamName,
            awayTeamName: fx.awayTeamName,
            competitionName: fx.competitionName,
            kickoffTime: fx.kickoffTime,
            reasonCode: fx.blockedReasonCode,
            reason: cleanDisplayText(fx.blockedReason),
          };
        }
        if (view === 'by_market') {
          const gate = checkMarketGating(
            selectedFamKey,
            fx.competitionCode,
            30,
            variant.multiGoalsScope
          );
          if (!gate.isAllowed || gate.tierMode === 'DISABLED') {
            return {
              fixtureId: fx.fixtureId,
              homeTeamName: fx.homeTeamName,
              awayTeamName: fx.awayTeamName,
              competitionName: fx.competitionName,
              kickoffTime: fx.kickoffTime,
              reasonCode: 'evidence_gate',
              reason: cleanDisplayText(gate.statusText),
            };
          }
          if (isShotsMarketCode(variant.marketCode) && !isLeagueShotsEnabled(fx.competitionCode)) {
            return {
              fixtureId: fx.fixtureId,
              homeTeamName: fx.homeTeamName,
              awayTeamName: fx.awayTeamName,
              competitionName: fx.competitionName,
              kickoffTime: fx.kickoffTime,
              reasonCode: 'no_team_history',
              reason: variant.marketCode.toUpperCase().startsWith('SHOTS_')
                ? 'No shots statistics available for this league (below 85% coverage)'
                : 'No shots on target statistics available for this league (below 85% coverage)',
            };
          }
          if (hasAnyStoredBoardData && minTier !== 'LOW') {
            return {
              fixtureId: fx.fixtureId,
              homeTeamName: fx.homeTeamName,
              awayTeamName: fx.awayTeamName,
              competitionName: fx.competitionName,
              kickoffTime: fx.kickoffTime,
              reasonCode: 'below_tier',
              reason: cleanDisplayText(
                `Below ${minTier === 'HIGH' ? 'High' : 'Medium'} minimum tier filter`
              ),
            };
          }
        }
        const inferredCode: MarketFinderExclusionReasonCode = fx.blockedReason
          ? /history|sample|thin/i.test(fx.blockedReason)
            ? 'no_team_history'
            : /stale|out of date|recency|behind/i.test(fx.blockedReason)
            ? 'stale_data'
            : /pending next sync|no prediction/i.test(fx.blockedReason)
            ? 'no_prediction_row'
            : 'evidence_gate'
          : view === 'by_market' && isShotsMarketCode(variant.marketCode) && !hasAnyStoredBoardData
          ? 'no_prediction_row'
          : 'evidence_gate';
        return {
          fixtureId: fx.fixtureId,
          homeTeamName: fx.homeTeamName,
          awayTeamName: fx.awayTeamName,
          competitionName: fx.competitionName,
          kickoffTime: fx.kickoffTime,
          reasonCode: inferredCode,
          reason: cleanDisplayText(
            fx.blockedReason ||
              (view === 'top_picks'
                ? 'No market cleared confidence and minimum tier filters'
                : isShotsMarketCode(variant.marketCode)
                ? hasAnyStoredBoardData
                  ? 'Experimental shots preview capped at Low tier until 40 settled shadow picks clear the 95% interval'
                  : 'No stored shots data for this game yet (Experimental)'
                : 'Market below minimum tier or did not clear scorecard checks')
          ),
        };
      });

    const response = finalizeMarketFinderResponse({
      view,
      day,
      leagueFilterLower,
      requestedLeague,
      minTier,
      sort,
      searchQuery,
      page,
      pageSize,
      selectedFamily: family,
      selectedVariant: variant,
      catalog,
      availableLeagues,
      windowFixturesCount: scopedSummaries.length,
      qualifyingCandidates,
      excluded,
      tierPolicy: params.tierPolicy,
      marketAgreementStats,
      hasAnyStoredBoardData,
      dataLastUpdatedAt: meta.lastUpdatedAt ?? metaRec?.computed_at ?? null,
      qualifyingCountsByCode,
      nowMs,
    });

    await serverCache.set(cacheKey, response, MARKET_FINDER_CACHE_TTL_SEC);
    return response;
  }

  // Fallback direct evaluation if pool storage is unavailable
  const upcomingFixtures = await loadUpcomingWindowFootballFixtures(day, nowMs);
  const fixtureIds = upcomingFixtures.map((f) => f.id);
  const [pickBundles, quotesByMatch, flaggedFixtureIds] =
    fixtureIds.length > 0
      ? await Promise.all([
          loadStoredFootballPicksBatch(fixtureIds),
          matchesStore.getBookmakerQuotesForMatches(fixtureIds),
          getFlaggedExplanationFixtureIds(),
        ])
      : [
          new Map<string, StoredFootballPickBundle>(),
          {} as Record<string, StoredOddsSnapshot[]>,
          new Set<string>(),
        ];

  const response = evaluateMarketFinderSlate({
    fixtures: upcomingFixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds,
    query: {
      view,
      family: family.id,
      market: variant.marketCode,
      day,
      league: params.query.league || 'ALL',
      minTier,
      sort,
      q: searchQuery,
      page,
      pageSize,
    },
    tierPolicy: params.tierPolicy,
    marketAgreementStats,
    nowMs,
  });

  if (upcomingFixtures.length > 0) {
    await serverCache.set(cacheKey, response, MARKET_FINDER_CACHE_TTL_SEC);
  }

  return response;
}
