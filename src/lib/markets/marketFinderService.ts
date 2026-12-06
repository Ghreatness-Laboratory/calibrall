import type { ConfidenceTier, Fixture, MarketBoardEntry, MarketCategory, SupportedOptionType } from '@/types';
import { matchesStore, type StoredOddsSnapshot } from '@/lib/data/matchesStore';
import { mapDbRowToFixture } from '@/lib/data/fixturesDatabase';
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
  getMarketFinderTierPolicy,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  type MarketFinderTierPolicy,
} from '@/lib/tiers';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import { getLocalDatabase, isProductionRuntime, isSupabaseConfigured, persistenceBackendInfo, supabase } from '@/lib/supabase/client';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import {
  findMarketFinderVariant,
  getMarketEvidenceSummary,
  getMarketFinderCatalog,
  isHiddenOrUnsupportedMarketCode,
  type MarketEvidenceSummary,
  type MarketFinderFamily,
  type MarketFinderVariant,
} from './marketFinderCatalog';

export type MarketFinderDay = 'today' | 'tomorrow' | 'next7';
export type MarketFinderMinTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type MarketFinderSort = 'confidence' | 'probability' | 'kickoff';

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
  marketCode: string;
  marketName: string;
  selectionPlain: string;
  calibratedProbability: number;
  uncertaintyLow: number;
  uncertaintyHigh: number;
  tier: ConfidenceTier;
  checksPassed: number | null;
  totalChecks: number;
  scorecardChecks?: ScorecardCheck[];
  oneLineWhy?: string;
  priceStatus: 'priced' | 'probability_only' | 'tier_locked';
  priceDisplay: string;
  primaryPrice?: MarketFinderBookmakerPrice;
  bestOdds?: MarketFinderBookmakerPrice[];
  alternatives?: MarketFinderAlternativeRow[];
  isTopPick: boolean;
}

export interface MarketFinderExcludedRow {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionName: string;
  kickoffTime: string;
  reason: string;
}

export interface MarketFinderLeagueOption {
  id: string;
  code: string;
  name: string;
  fixtureCount: number;
}

export interface MarketFinderQuery {
  family?: string;
  market?: string;
  day?: MarketFinderDay;
  league?: string;
  minTier?: MarketFinderMinTier;
  sort?: MarketFinderSort;
}

export interface MarketFinderResponse {
  query: {
    familyId: string;
    marketCode: string;
    day: MarketFinderDay;
    league: string;
    minTier: MarketFinderMinTier;
    sort: MarketFinderSort;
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
  };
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

const TIER_WEIGHT: Record<ConfidenceTier, number> = {
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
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
  if (u === 'DOUBLE_CHANCE_1X' || u === 'DOUBLECHANCE_1X') return 'DC_1X';
  if (u === 'DOUBLE_CHANCE_X2' || u === 'DOUBLECHANCE_X2') return 'DC_X2';
  if (u === 'DOUBLE_CHANCE_12' || u === 'DOUBLECHANCE_12') return 'DC_12';
  if (u === 'OVER_05' || u === 'GOALS_O05') return 'TOTAL_GOALS_O05';
  if (u === 'UNDER_05' || u === 'GOALS_U05') return 'TOTAL_GOALS_U05';
  if (u === 'OVER_15' || u === 'GOALS_O15') return 'TOTAL_GOALS_O15';
  if (u === 'UNDER_15' || u === 'GOALS_U15') return 'TOTAL_GOALS_U15';
  if (u === 'OVER_25' || u === 'GOALS_O25') return 'TOTAL_GOALS_O25';
  if (u === 'UNDER_25' || u === 'GOALS_U25') return 'TOTAL_GOALS_U25';
  if (u === 'OVER_35' || u === 'GOALS_O35') return 'TOTAL_GOALS_O35';
  if (u === 'UNDER_35' || u === 'GOALS_U35') return 'TOTAL_GOALS_U35';
  if (u === 'OVER_45' || u === 'GOALS_O45') return 'TOTAL_GOALS_O45';
  if (u === 'UNDER_45' || u === 'GOALS_U45') return 'TOTAL_GOALS_U45';
  if (u.startsWith('TOTAL_CORNERS_')) {
    return `CORNERS_${u.slice('TOTAL_CORNERS_'.length)}`;
  }
  const cornersVerbose = u.match(/^CORNERS_(OVER|UNDER)_(\d+(?:\.\d+)?)$/);
  if (cornersVerbose) {
    const dir = cornersVerbose[1] === 'OVER' ? 'O' : 'U';
    return `CORNERS_${dir}${cornersVerbose[2].replace('.', '')}`;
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
    if (
      (code.startsWith('GIBH_') || code.startsWith('FH_') || code.startsWith('2H_') || code.startsWith('HSH_')) &&
      !cap.hasHalfTimeGoals
    ) {
      return 'No half time goal statistics available for this league';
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

export function evaluateMarketFinderSlate(params: {
  fixtures: Fixture[];
  pickBundles: Map<string, StoredFootballPickBundle>;
  quotesByMatch: Record<string, StoredOddsSnapshot[]>;
  flaggedFixtureIds: Set<string>;
  query: MarketFinderQuery;
  tierPolicy: MarketFinderTierPolicy;
  nowMs?: number;
}): MarketFinderResponse {
  const nowMs = params.nowMs ?? Date.now();
  const day: MarketFinderDay =
    params.query.day === 'tomorrow'
      ? 'tomorrow'
      : params.query.day === 'next7'
      ? 'next7'
      : 'today';
  const minTier: MarketFinderMinTier =
    params.query.minTier === 'HIGH' || params.query.minTier === 'LOW'
      ? params.query.minTier
      : 'MEDIUM';
  const sort: MarketFinderSort =
    params.query.sort === 'probability' || params.query.sort === 'kickoff'
      ? params.query.sort
      : 'confidence';
  const requestedLeague = String(params.query.league || 'ALL').trim();
  const leagueFilterLower =
    requestedLeague && requestedLeague.toUpperCase() !== 'ALL'
      ? requestedLeague.toLowerCase()
      : 'ALL';

  const catalog = getMarketFinderCatalog();
  const safeRequestedMarket =
    params.query.market && isHiddenOrUnsupportedMarketCode(params.query.market)
      ? undefined
      : params.query.market;
  const { family: selectedFamily, variant: selectedVariant } = findMarketFinderVariant(
    safeRequestedMarket,
    params.query.family
  );
  const evidence = getMarketEvidenceSummary(selectedVariant.marketCode);

  // Build available leagues dropdown from all upcoming football fixtures in window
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

  // Filter fixtures to selected league (if not ALL)
  const scopedFixtures = params.fixtures.filter((fx) => {
    if (leagueFilterLower === 'ALL') return true;
    const cid = getFixtureCanonicalCompetitionId(fx).toLowerCase();
    const code = String(fx.competition?.code || '').toLowerCase();
    return cid === leagueFilterLower || code === leagueFilterLower;
  });

  const qualifyingFull: Array<{
    row: MarketFinderRow;
    sortWeight: number;
  }> = [];
  const excluded: MarketFinderExcludedRow[] = [];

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

    if (isFlagged || !bundle || !bundle.writtenExplanation) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: buildHumanExclusionReason({
          boardEntry: null,
          bundle,
          isFlagged,
          compCode,
          variant: selectedVariant,
          minTier,
        }),
      });
      continue;
    }

    const expl = bundle.writtenExplanation;
    const reasoning = (expl.reasoning || {}) as Record<string, any>;
    if (reasoning.status === 'abstain' || reasoning.status === 'thin_history') {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: buildHumanExclusionReason({
          boardEntry: null,
          bundle,
          isFlagged: false,
          compCode,
          variant: selectedVariant,
          minTier,
        }),
      });
      continue;
    }

    const boardEntry = resolveStoredBoardEntry(bundle, selectedVariant, homeClean, awayClean);
    if (!boardEntry || !Number.isFinite(Number(boardEntry.calibratedProbability))) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: buildHumanExclusionReason({
          boardEntry: null,
          bundle,
          isFlagged: false,
          compCode,
          variant: selectedVariant,
          minTier,
        }),
      });
      continue;
    }

    if (
      isDisabledRecommendationMarket({
        marketCode: boardEntry.marketCode,
        optionType: boardEntry.optionType,
        marketCategory: boardEntry.marketCategory,
        selection: boardEntry.selection,
      })
    ) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: 'Market disabled by model policy',
      });
      continue;
    }

    // Walk-forward evidence gate
    const fam = getMarketFamily(
      (boardEntry.optionType || selectedVariant.optionType) as SupportedOptionType,
      selectedVariant.marketCode,
      (boardEntry.marketCategory || selectedVariant.marketCategory) as MarketCategory
    );
    const gate = checkMarketGating(fam, compCode, 30, selectedVariant.multiGoalsScope);
    if (!gate.isAllowed || gate.tierMode === 'DISABLED') {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: buildHumanExclusionReason({
          boardEntry,
          bundle,
          isFlagged: false,
          compCode,
          variant: selectedVariant,
          minTier,
          gateStatusText: gate.statusText,
        }),
      });
      continue;
    }

    // Check stored board validation / data availability / policy exclusions
    // Note: Do NOT blindly reject boardEntry.recommended === false when reasonNotRecommended is only
    // 'below the confidence threshold' (single-pick selector ladder collapse or 70% top-pick cutoff),
    // or for allowed goal_runs / speculative multi_goals entries — evaluate via evidence gates + scorecard below.
    const boardReasonLower = String(boardEntry.reasonNotRecommended || '').trim().toLowerCase();
    const isSpeculativeAllowedByGate =
      gate.isAllowed && gate.tierMode === 'SPECULATIVE_ONLY';
    const isGoalRunsVariant = selectedVariant.optionType === 'goal_runs';

    const blockedByBoardPolicy =
      boardReasonLower === 'no data for this market' ||
      (boardReasonLower === 'not enough history' && !isGoalRunsVariant) ||
      (boardReasonLower === 'disabled by policy' && !isSpeculativeAllowedByGate) ||
      (boardEntry.isValidated === false && !isSpeculativeAllowedByGate);

    if (blockedByBoardPolicy) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: buildHumanExclusionReason({
          boardEntry,
          bundle,
          isFlagged: false,
          compCode,
          variant: selectedVariant,
          minTier,
        }),
      });
      continue;
    }

    // Multi-goals tightness gate (max band width 3, or width 4 above 80%)
    const calProbRaw = Number(boardEntry.calibratedProbability);
    if (selectedVariant.familyId === 'multi_goals') {
      const mgMatch = selectedVariant.marketCode.match(/(\d+)_(\d+)$/);
      if (mgMatch) {
        const span = Number(mgMatch[2]) - Number(mgMatch[1]) + 1;
        if (span >= 5 || (span === 4 && calProbRaw <= 0.8)) {
          excluded.push({
            fixtureId: fixture.id,
            homeTeamName: homeClean,
            awayTeamName: awayClean,
            competitionName: compName,
            kickoffTime: fixture.kickoffTime,
            reason: cleanDisplayText(
              `Multi goals band width ${span} below tightness requirement`
            ),
          });
          continue;
        }
      }
    }

    const snapshots = params.quotesByMatch[fixture.id] || [];
    const freshQuotes = extractFreshQuotes({
      fixture,
      marketCode: selectedVariant.marketCode,
      snapshots,
      kickoffMs,
      nowMs,
      maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
    });
    const primaryQuote = freshQuotes[0] ?? null;

    const calProb = Math.max(
      0.01,
      Math.min(0.99, calProbRaw)
    );
    const minProbFloor =
      selectedVariant.familyId === 'multi_goals'
        ? 0.48
        : selectedVariant.optionType === 'goal_runs'
        ? 0.58
        : primaryQuote
        ? 0.45
        : 0.55;
    if (calProb < minProbFloor) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: cleanDisplayText(
          `Calibrated probability ${(calProb * 100).toFixed(1)}% below ${(minProbFloor * 100).toFixed(0)}% market floor`
        ),
      });
      continue;
    }
    const baseline = getMarketBaseline(
      selectedVariant.marketCode,
      compCode,
      boardEntry.line ?? selectedVariant.line
    );
    const pMarket = primaryQuote
      ? Math.max(0.02, Math.min(0.98, 1 / primaryQuote.decimalOdds / 1.045))
      : null;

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
        marketCode: selectedVariant.marketCode,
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
      boardEntry.selection || selectedVariant.label
    );

    if (!isDataFresh || scorecard.recommendedTier === 'ABSTAIN' || scorecard.liftOverBase <= 0) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason:
          !isDataFresh
            ? 'Excluded due to stale or insufficient match data'
            : scorecard.liftOverBase <= 0
            ? cleanDisplayText(
                `No positive lift vs ${(baseline.baseRate * 100).toFixed(1)}% league base rate (${scorecard.checksPassed} of 7 checks)`
              )
            : buildHumanExclusionReason({
                boardEntry,
                bundle,
                isFlagged: false,
                compCode,
                variant: selectedVariant,
                checksPassed: scorecard.checksPassed,
                scorecardTier: scorecard.recommendedTier,
                minTier,
                isDataFresh,
              }),
      });
      continue;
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
    if (gate.tierMode === 'SPECULATIVE_ONLY') {
      effectiveTier = 'LOW';
    }

    if (!tierMeetsMinimum(effectiveTier, minTier)) {
      excluded.push({
        fixtureId: fixture.id,
        homeTeamName: homeClean,
        awayTeamName: awayClean,
        competitionName: compName,
        kickoffTime: fixture.kickoffTime,
        reason: buildHumanExclusionReason({
          boardEntry,
          bundle,
          isFlagged: false,
          compCode,
          variant: selectedVariant,
          checksPassed: scorecard.checksPassed,
          scorecardTier: scorecard.recommendedTier,
          effectiveTier,
          minTier,
        }),
      });
      continue;
    }

    const storedUnc = Number(serverStats?.uncertaintyScore);
    const halfWidth =
      Number.isFinite(storedUnc) && storedUnc > 0
        ? Math.min(0.18, Math.max(scorecard.stacked.halfWidth, storedUnc))
        : scorecard.stacked.halfWidth;
    const uncertaintyLow = Number(Math.max(0.01, calProb - halfWidth).toFixed(4));
    const uncertaintyHigh = Number(Math.min(0.99, calProb + halfWidth).toFixed(4));

    const plainPick = cleanDisplayText(
      boardEntry.selection || selectedVariant.label
    );

    const whyLine = buildFactualWhyLine({
      variant: selectedVariant,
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
            canonicalizeMarketCode(selectedVariant.marketCode) &&
          Boolean(m.recommended) &&
          Number.isFinite(Number(m.calibratedProbability)) &&
          !isDisabledRecommendationMarket(m)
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

    // Build full row before tier redaction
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
      marketCode: selectedVariant.marketCode,
      marketName: cleanDisplayText(boardEntry.marketName || selectedFamily.label),
      selectionPlain: plainPick,
      calibratedProbability: Number(calProb.toFixed(4)),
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
    };

    const confidenceRank =
      TIER_WEIGHT[effectiveTier] * 1000 +
      scorecard.checksPassed * 40 +
      Math.max(0, calProb - baseline.baseRate) * 100 +
      calProb * 10 +
      (primaryQuote ? 1 : 0);

    qualifyingFull.push({ row: fullRow, sortWeight: confidenceRank });
  }

  // Sort best first according to chosen sort
  qualifyingFull.sort((a, b) => {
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
    if (b.sortWeight !== a.sortWeight) return b.sortWeight - a.sortWeight;
    return b.row.calibratedProbability - a.row.calibratedProbability;
  });

  const qualifyingTotal = qualifyingFull.length;

  // Same-market / favourite repetition notice (computed on full qualifying slate before tier cap)
  let sameMarketRepetitionNote: string | null = null;
  if (qualifyingTotal >= 3) {
    const heavyFavs = qualifyingFull.filter((x) => x.row.calibratedProbability >= 0.65).length;
    if (heavyFavs / qualifyingTotal >= 0.6) {
      sameMarketRepetitionNote = cleanDisplayText(
        `${heavyFavs} of ${qualifyingTotal} qualifying fixtures are heavy favourites clustering in ${selectedVariant.label}. Avoid stacking correlated favourites from one script.`
      );
    } else if (qualifyingTotal >= 4) {
      sameMarketRepetitionNote = cleanDisplayText(
        `All ${qualifyingTotal} qualifying picks share one market (${selectedVariant.label}), where favourites tend to cluster across similar match scripts.`
      );
    }
  }

  // Apply server-side tier limits & strip restricted fields BEFORE returning JSON
  const maxPerLeague = params.tierPolicy.maxPerLeague;
  const perLeagueCounter = new Map<string, number>();
  const keptRows: MarketFinderRow[] = [];
  let hiddenByTierCap = 0;

  for (const item of qualifyingFull) {
    if (maxPerLeague !== null) {
      const count = perLeagueCounter.get(item.row.competitionId) ?? 0;
      if (count >= maxPerLeague) {
        hiddenByTierCap += 1;
        continue;
      }
      perLeagueCounter.set(item.row.competitionId, count + 1);
    }

    const row = item.row;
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
      uncertaintyLow: row.uncertaintyLow,
      uncertaintyHigh: row.uncertaintyHigh,
      tier: row.tier,
      checksPassed: row.checksPassed,
      totalChecks: row.totalChecks,
      isTopPick: row.isTopPick,
      priceStatus: params.tierPolicy.showPrices
        ? row.priceStatus
        : row.primaryPrice
        ? 'tier_locked'
        : 'probability_only',
      priceDisplay: params.tierPolicy.showPrices
        ? row.priceDisplay
        : row.primaryPrice
        ? 'Premium required for live market price'
        : 'probability only, no market price',
    };

    if (params.tierPolicy.showOneLineWhy && row.oneLineWhy) {
      redacted.oneLineWhy = row.oneLineWhy;
    }
    if (params.tierPolicy.showScorecard && row.scorecardChecks) {
      redacted.scorecardChecks = row.scorecardChecks;
    }
    if (params.tierPolicy.showAlternatives && row.alternatives) {
      redacted.alternatives = row.alternatives;
    }
    if (params.tierPolicy.showPrices && row.primaryPrice) {
      redacted.primaryPrice = row.primaryPrice;
    }
    if (params.tierPolicy.showBestOdds && row.bestOdds) {
      redacted.bestOdds = row.bestOdds;
    }

    keptRows.push(redacted);
  }

  const windowCount = scopedFixtures.length;
  const excludedCount = excluded.length;
  const dayPhrase = formatDayWindowLabel(day);
  const summaryLine = cleanDisplayText(
    `${windowCount} ${windowCount === 1 ? 'fixture' : 'fixtures'} ${dayPhrase}, ${qualifyingTotal} qualify, ${excludedCount} below the minimum or abstained`
  );

  const emptyMessage =
    qualifyingTotal === 0
      ? cleanDisplayText(
          day === 'today'
            ? 'No game qualifies for this market today. The model abstains when evidence is weak.'
            : `No game qualifies for this market ${dayPhrase}. The model abstains when evidence is weak.`
        )
      : null;

  return {
    query: {
      familyId: selectedFamily.id,
      marketCode: selectedVariant.marketCode,
      day,
      league: leagueFilterLower === 'ALL' ? 'ALL' : requestedLeague,
      minTier,
      sort,
    },
    selectedFamily,
    selectedVariant,
    evidence,
    catalog,
    availableLeagues,
    tierPolicy: params.tierPolicy,
    counts: {
      windowFixtures: windowCount,
      qualifyingTotal,
      qualifyingShown: keptRows.length,
      excludedCount,
      hiddenByTierCap,
    },
    summaryLine,
    sameMarketRepetitionNote,
    rows: keptRows,
    excluded,
    emptyMessage,
    generatedAt: new Date(nowMs).toISOString(),
  };
}

async function loadUpcomingWindowFootballFixtures(
  day: MarketFinderDay,
  nowMs: number
): Promise<Fixture[]> {
  const bounds = getMarketFinderDayBounds(day, nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const isRemote = persistenceBackendInfo().isRemoteSupabase;

  const rowLimit = day === 'next7' ? 500 : 250;

  if (isSupabaseConfigured && supabase && isRemote) {
    const { data, error } = await supabase
      .from('fixtures')
      .select('*')
      .neq('competition_id', 'comp_nba')
      .gte('kickoff_time', bounds.startIso)
      .lt('kickoff_time', bounds.endIso)
      .gt('kickoff_time', nowIso)
      .in('status', ['TIMED', 'SCHEDULED'])
      .order('kickoff_time', { ascending: true })
      .limit(rowLimit);

    if (error) {
      throw new Error(`Database error loading Market Finder fixtures: ${error.message}`);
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
            `SELECT * FROM fixtures
             WHERE competition_id != 'comp_nba'
               AND kickoff_time >= ?
               AND kickoff_time < ?
               AND kickoff_time > ?
               AND status IN ('TIMED', 'SCHEDULED')
             ORDER BY kickoff_time ASC
             LIMIT ?`
          )
          .all(bounds.startIso, bounds.endIso, nowIso, rowLimit) as any[];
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

const MARKET_FINDER_CACHE_TTL_SEC = 120;

interface CachedRawMarketFinderSlate {
  fixtures: Fixture[];
  pickBundlesEntries: Array<[string, StoredFootballPickBundle]>;
  quotesByMatch: Record<string, StoredOddsSnapshot[]>;
  flaggedFixtureIdsArray: string[];
  loadedAtMs: number;
}

const inFlightRawSlates = new Map<string, Promise<CachedRawMarketFinderSlate>>();

async function loadCachedRawMarketFinderSlate(
  day: MarketFinderDay,
  nowMs: number
): Promise<{
  fixtures: Fixture[];
  pickBundles: Map<string, StoredFootballPickBundle>;
  quotesByMatch: Record<string, StoredOddsSnapshot[]>;
  flaggedFixtureIds: Set<string>;
}> {
  const slateCacheKey = `market_finder:raw_slate:v1:${day}`;
  const cachedSlate = await serverCache.get<CachedRawMarketFinderSlate>(slateCacheKey);
  if (cachedSlate) {
    return {
      fixtures: cachedSlate.fixtures,
      pickBundles: new Map(cachedSlate.pickBundlesEntries),
      quotesByMatch: cachedSlate.quotesByMatch,
      flaggedFixtureIds: new Set(cachedSlate.flaggedFixtureIdsArray),
    };
  }

  let pending = inFlightRawSlates.get(day);
  if (!pending) {
    pending = (async () => {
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
      const packed: CachedRawMarketFinderSlate = {
        fixtures: upcomingFixtures,
        pickBundlesEntries: Array.from(pickBundles.entries()),
        quotesByMatch,
        flaggedFixtureIdsArray: Array.from(flaggedFixtureIds),
        loadedAtMs: nowMs,
      };
      if (upcomingFixtures.length > 0) {
        await serverCache.set(slateCacheKey, packed, MARKET_FINDER_CACHE_TTL_SEC);
      }
      return packed;
    })().finally(() => {
      inFlightRawSlates.delete(day);
    });
    inFlightRawSlates.set(day, pending);
  }

  const resolved = await pending;
  return {
    fixtures: resolved.fixtures,
    pickBundles: new Map(resolved.pickBundlesEntries),
    quotesByMatch: resolved.quotesByMatch,
    flaggedFixtureIds: new Set(resolved.flaggedFixtureIdsArray),
  };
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
  const minTier: MarketFinderMinTier =
    params.query.minTier === 'HIGH' || params.query.minTier === 'LOW'
      ? params.query.minTier
      : 'MEDIUM';
  const sort: MarketFinderSort =
    params.query.sort === 'probability' || params.query.sort === 'kickoff'
      ? params.query.sort
      : 'confidence';
  const leagueKey = String(params.query.league || 'ALL').trim().toLowerCase() || 'all';
  const safeRequestedMarket =
    params.query.market && isHiddenOrUnsupportedMarketCode(params.query.market)
      ? undefined
      : params.query.market;
  const { family, variant } = findMarketFinderVariant(
    safeRequestedMarket,
    params.query.family
  );

  // Per-tier & per-query response cache — never shared across tiers or admin roles
  const cacheKey = [
    'market_finder',
    'v2',
    family.id,
    variant.marketCode,
    day,
    leagueKey,
    minTier,
    sort,
    params.tierPolicy.tier,
    params.tierPolicy.isAdmin ? 'admin' : 'std',
  ].join(':');

  const cached = await serverCache.get<MarketFinderResponse>(cacheKey);
  if (cached) {
    return cached;
  }

  const slate = await loadCachedRawMarketFinderSlate(day, nowMs);

  const response = evaluateMarketFinderSlate({
    fixtures: slate.fixtures,
    pickBundles: slate.pickBundles,
    quotesByMatch: slate.quotesByMatch,
    flaggedFixtureIds: slate.flaggedFixtureIds,
    query: {
      family: family.id,
      market: variant.marketCode,
      day,
      league: params.query.league || 'ALL',
      minTier,
      sort,
    },
    tierPolicy: params.tierPolicy,
    nowMs,
  });

  if (slate.fixtures.length > 0) {
    await serverCache.set(cacheKey, response, MARKET_FINDER_CACHE_TTL_SEC);
  }

  return response;
}
