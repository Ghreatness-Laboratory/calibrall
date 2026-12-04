import { isDisabledRecommendationMarket } from '@/lib/markets';
import { getFixturesFromDatabase, getFixtureFromDatabaseById } from '@/lib/data/fixturesDatabase';
import {
  buildFixtureContextFromStats,
  getFixtureStatistics,
  type FixtureStatisticalContext,
} from '@/lib/data/fixtureStatistics';
import { matchesStore, type StoredOddsSnapshot } from '@/lib/data/matchesStore';
import { getEvaluatedFixture } from '@/lib/data/provider';
import { getMarketBaseline } from '@/lib/prediction/baselines';
import { isTeamNewsEnabled } from '@/lib/prediction/featureFlags';
import {
  loadStoredFootballPicksBatch,
  type StoredFootballPickBundle,
} from '@/lib/prediction/footballPickPersistence';
import { evaluateFixtureMarkets } from '@/lib/prediction/marketSelection';
import { SLIP_SCANNER_STAGE2_CONFIG } from '@/lib/tiers';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import type {
  Fixture,
  FixtureContext,
  H2HPanelData,
  MarketBoardEntry,
  MarketPrediction,
} from '@/types';
import { matchAndMapSlipLegs, resolveTeamsAndLeagueContext } from './fixtureMatcher';
import {
  detectUnsupportedSlipItem,
  formatSlipScopedSelectionLabel,
  mapBookmakerMarketToCanonical,
} from './marketDictionary';
import type {
  ConfirmedScannedSlipLeg,
  SlipLegRemoveReasonCode,
  SlipLegVerdict,
  Stage2AlternativeSuggestion,
  Stage2AnalysisCounts,
  Stage2AnalysisResult,
  Stage2CalibrationRowCompact,
  Stage2LegAnalysis,
} from './scannerTypes';
import { getSlipCalibrationTable } from './slipCalibration';
import { roundOdds } from './slipProbability';
import {
  buildDefaultToggles,
  HONEST_SLIP_NOTICE,
  recomputeSlipSummaryFromToggles,
  RESPONSIBLE_GAMBLING_LINE,
} from './slipStage2Summary';
import type { SlipCalibrationTable } from './types';

export interface AnalyzeConfirmedSlipOptions {
  fixturesOverride?: Fixture[];
  statsOverrideByFixtureId?: Record<string, FixtureStatisticalContext>;
  contextsOverrideByFixtureId?: Record<string, FixtureContext>;
  snapshotsByMatchId?: Record<string, StoredOddsSnapshot[]>;
  calibrationTableOverride?: SlipCalibrationTable;
  teamNewsEnabledOverride?: boolean;
  nowMs?: number;
}

const STARTED_STATUSES = new Set([
  'IN_PLAY',
  'PAUSED',
  'FINISHED',
  'AWARDED',
]);

function normalizeCanonicalMarketCode(rawCode: string | null | undefined): string | null {
  if (!rawCode) return null;
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;
  if (code === 'DNB_HOME') return 'AH_HOME_P0';
  if (code === 'DNB_AWAY') return 'AH_AWAY_P0';
  return code;
}

function normalizeSnapshotMarketCode(rawCode: string): string {
  const u = rawCode.trim().toUpperCase();
  if (u === 'HOME_WIN' || u === 'MATCH_RESULT_HOME') return '1X2_HOME';
  if (u === 'DRAW' || u === 'MATCH_RESULT_DRAW') return '1X2_DRAW';
  if (u === 'AWAY_WIN' || u === 'MATCH_RESULT_AWAY') return '1X2_AWAY';
  if (u === 'OVER_15') return 'TOTAL_GOALS_O15';
  if (u === 'UNDER_15') return 'TOTAL_GOALS_U15';
  if (u === 'OVER_25') return 'TOTAL_GOALS_O25';
  if (u === 'UNDER_25') return 'TOTAL_GOALS_U25';
  if (u === 'OVER_35') return 'TOTAL_GOALS_O35';
  if (u === 'UNDER_35') return 'TOTAL_GOALS_U35';
  return u;
}

function findRealStoredQuoteForMarket(params: {
  fixture: Fixture;
  marketCode: string;
  snapshots: StoredOddsSnapshot[];
  nowMs: number;
}): { odds: number; bookmaker: string } | null {
  const { fixture, marketCode, snapshots, nowMs } = params;
  const target = normalizeSnapshotMarketCode(marketCode);
  const kickoffMs = Date.parse(fixture.kickoffTime);
  const maxAgeMs = 180 * 60_000;

  let best: { odds: number; bookmaker: string } | null = null;
  for (const snap of snapshots) {
    if (normalizeSnapshotMarketCode(snap.market_code) !== target) continue;
    const price = Number(snap.decimal_odds);
    if (!Number.isFinite(price) || price <= 1.01) continue;
    if (snap.observed_at) {
      const obsMs = Date.parse(snap.observed_at);
      if (Number.isFinite(obsMs)) {
        if (Number.isFinite(kickoffMs) && obsMs > kickoffMs) continue;
        if (nowMs - obsMs > maxAgeMs) continue;
      }
    }
    if (!best || price > best.odds) {
      best = {
        odds: roundOdds(price),
        bookmaker: cleanDisplayText(snap.bookmaker || 'Bookmaker'),
      };
    }
  }

  if (best) return best;

  const vo = fixture.verifiedOdds;
  if (!vo) return null;
  if (vo.observedAt) {
    const obsMs = Date.parse(vo.observedAt);
    if (Number.isFinite(obsMs) && nowMs - obsMs > maxAgeMs) return null;
  }

  const map: Record<string, number | undefined> = {
    '1X2_HOME': vo.homeWin,
    '1X2_DRAW': vo.draw,
    '1X2_AWAY': vo.awayWin,
    TOTAL_GOALS_O15: vo.over15Goals,
    TOTAL_GOALS_U15: vo.under15Goals,
    TOTAL_GOALS_O25: vo.over25Goals,
    TOTAL_GOALS_U25: vo.under25Goals,
    TOTAL_GOALS_O35: vo.over35Goals,
    TOTAL_GOALS_U35: vo.under35Goals,
    BTTS_YES: vo.bttsYes,
    BTTS_NO: vo.bttsNo,
  };
  const fallbackPrice = map[target];
  if (typeof fallbackPrice === 'number' && Number.isFinite(fallbackPrice) && fallbackPrice > 1.01) {
    return {
      odds: roundOdds(fallbackPrice),
      bookmaker: cleanDisplayText(vo.bookmakerName || 'Bookmaker quote'),
    };
  }
  return null;
}

function computeLegEv(pred: MarketPrediction | null, prob: number, odds: number | null): number | null {
  if (odds === null || !Number.isFinite(odds) || odds <= 1.0) return null;
  if (
    pred &&
    pred.handicapType === 'asian' &&
    typeof pred.winProb === 'number' &&
    typeof pred.lossProb === 'number'
  ) {
    const exactEv = pred.winProb * (odds - 1) - pred.lossProb;
    return Number(exactEv.toFixed(4));
  }
  return Number((prob * odds - 1).toFixed(4));
}

function formatPct(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}

function formatSignedPct(v: number): string {
  const pct = (v * 100).toFixed(1);
  return v >= 0 ? `+${pct}%` : `${pct}%`;
}

function selectBoardAlternative(params: {
  fixture: Fixture;
  predictions: MarketPrediction[];
  currentMarketCode: string;
  currentProb: number;
  currentLift: number;
  snapshots: StoredOddsSnapshot[];
  teamNewsPending: boolean;
  nowMs: number;
}): Stage2AlternativeSuggestion | null {
  const {
    fixture,
    predictions,
    currentMarketCode,
    currentProb,
    currentLift,
    snapshots,
    teamNewsPending,
    nowMs,
  } = params;
  const cfg = SLIP_SCANNER_STAGE2_CONFIG;

  // Already-strong anchor legs (80%+ probability & +5%+ lift) should remain KEEP, not swapped to 1.02 lines
  if (currentProb >= 0.8 && currentLift >= 0.05) {
    return null;
  }

  const isRescuingLowLift = currentLift < cfg.keepMinLift;
  const minRequiredProb = isRescuingLowLift
    ? Math.max(cfg.keepMinProbability, currentProb + 0.01)
    : Math.max(cfg.changeMinAltProbability, currentProb + cfg.changeMinProbGain);
  const maxAllowedProb = isRescuingLowLift ? 0.95 : 0.93;

  const candidates: Array<{
    pred: MarketPrediction;
    prob: number;
    baseRate: number;
    lift: number;
    tier: 'HIGH' | 'MEDIUM' | 'LOW';
    realQuote: { odds: number; bookmaker: string } | null;
    score: number;
  }> = [];

  for (const pred of predictions) {
    if (!pred || !pred.marketCode) continue;
    if (pred.marketCode === currentMarketCode) continue;
    // Never suggest disabled markets (e.g. under bookings / CARDS_U*)
    if (isDisabledRecommendationMarket(pred)) continue;
    if (pred.abstainReason || pred.sanityTripwire || pred.h2hConflictDetected) continue;
    if (pred.isSpeculative || pred.marketCategory === 'goal_runs' || pred.optionType === 'goal_runs') {
      continue;
    }
    if (
      pred.qualificationStatus !== 'QUALIFIED_PROBABILITY' &&
      pred.qualificationStatus !== 'QUALIFIED_VALUE'
    ) {
      continue;
    }

    const prob = Number(pred.calibratedProbability ?? pred.modelProbability);
    if (!Number.isFinite(prob) || prob > maxAllowedProb) continue;
    if (prob < minRequiredProb) continue;

    const baseRate =
      typeof pred.baselineProbability === 'number' && Number.isFinite(pred.baselineProbability)
        ? pred.baselineProbability
        : getMarketBaseline(pred.marketCode, fixture.competition.code, pred.line).baseRate;
    const lift =
      typeof pred.edgeOverBaseline === 'number' && Number.isFinite(pred.edgeOverBaseline)
        ? pred.edgeOverBaseline
        : Number((prob - baseRate).toFixed(4));

    if (lift < cfg.changeMinAltLift) continue;

    let tier: 'HIGH' | 'MEDIUM' | 'LOW' =
      pred.confidenceTier === 'HIGH'
        ? 'HIGH'
        : pred.confidenceTier === 'MEDIUM'
        ? 'MEDIUM'
        : 'LOW';
    if (teamNewsPending && tier === 'HIGH') {
      tier = 'MEDIUM';
    }

    const realQuote = findRealStoredQuoteForMarket({
      fixture,
      marketCode: pred.marketCode,
      snapshots,
      nowMs,
    });
    const realEv = realQuote ? computeLegEv(pred, prob, realQuote.odds) : null;
    if (realQuote && realEv !== null && realEv < 0) {
      continue;
    }

    const score =
      (realQuote ? 20 : 0) +
      (tier === 'HIGH' ? 25 : tier === 'MEDIUM' ? 12 : 0) +
      lift * 100 +
      prob * 25;

    candidates.push({
      pred,
      prob,
      baseRate,
      lift,
      tier,
      realQuote,
      score,
    });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score || b.prob - a.prob || b.lift - a.lift);

  const chosen = candidates[0];
  const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
  const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
  const scopedSelection = formatSlipScopedSelectionLabel({
    marketCode: chosen.pred.marketCode,
    homeTeam: homeClean,
    awayTeam: awayClean,
    line: chosen.pred.line,
    selection: chosen.pred.selection,
    canonicalLabel: chosen.pred.marketName,
  });

  const fairOdds = Math.max(1.02, roundOdds(1 / Math.max(0.05, chosen.prob)));
  const finalOdds = chosen.realQuote ? chosen.realQuote.odds : fairOdds;
  const oddsSource = chosen.realQuote ? 'real_bookmaker' : 'model_fair';
  const priceLabel = chosen.realQuote ? chosen.realQuote.bookmaker : 'Model fair odds';
  const ev = chosen.realQuote ? computeLegEv(chosen.pred, chosen.prob, finalOdds) : null;

  return {
    marketCode: chosen.pred.marketCode,
    marketFamily: chosen.pred.marketFamily || chosen.pred.marketCategory || 'unknown',
    marketName: cleanDisplayText(chosen.pred.marketName || scopedSelection),
    selection: scopedSelection,
    line: chosen.pred.line ?? null,
    calibratedProbability: Number(chosen.prob.toFixed(4)),
    baseRate: Number(chosen.baseRate.toFixed(4)),
    lift: Number(chosen.lift.toFixed(4)),
    tier: chosen.tier,
    odds: finalOdds,
    oddsSource,
    priceLabel: cleanDisplayText(priceLabel),
    breakEvenOdds: fairOdds,
    ev,
    probGain: Number((chosen.prob - currentProb).toFixed(4)),
  };
}

function computeLegUncertaintyBand(params: {
  pred?: MarketPrediction | null;
  marketCategory?: string | null;
  stats: FixtureStatisticalContext;
  dataQualityScore: number | null;
  sampleMatchesCount: number;
  teamNewsPending: boolean;
}): number {
  const { pred, marketCategory, stats, dataQualityScore, sampleMatchesCount, teamNewsPending } = params;
  if (pred && typeof pred.uncertaintySpread === 'number' && Number.isFinite(pred.uncertaintySpread) && pred.uncertaintySpread > 0) {
    return Number(Math.min(0.12, Math.max(0.025, pred.uncertaintySpread)).toFixed(4));
  }
  const cat = String(marketCategory || pred?.marketCategory || '').toLowerCase();
  let categoryMultiplier = 1.05;
  switch (cat) {
    case 'double_chance': categoryMultiplier = 0.75; break;
    case 'match_result': categoryMultiplier = 0.90; break;
    case 'total_goals': categoryMultiplier = 0.95; break;
    case 'btts': categoryMultiplier = 1.00; break;
    case 'half_time': categoryMultiplier = 1.15; break;
    case 'handicap': categoryMultiplier = 1.20; break;
    case 'combos': categoryMultiplier = 1.25; break;
    case 'total_corners':
    case 'team_corners': categoryMultiplier = 1.40; break;
    case 'bookings': categoryMultiplier = 1.55; break;
    case 'goal_runs': categoryMultiplier = 1.15; break;
    default: categoryMultiplier = 1.05; break;
  }
  const baseUncertainty = stats.uncertaintyScore ?? 0.08;
  const baseMarketSpread = baseUncertainty * 0.32 * categoryMultiplier + 0.012;
  const completeness = Math.max(0.6, Math.min(0.98, dataQualityScore ?? stats.dataCoverageScore ?? 0.85));
  const completenessPenalty = (1.0 - completeness) * 0.055;
  const samplePenalty = Math.max(0, 16 - sampleMatchesCount) * 0.003;
  const riskPenalty = teamNewsPending ? 0.012 : 0.004;
  return Number(
    Math.min(0.12, Math.max(0.025, baseMarketSpread + completenessPenalty + samplePenalty + riskPenalty)).toFixed(4)
  );
}

function boardEntryToCandidatePrediction(params: {
  entry: MarketBoardEntry;
  fixture: Fixture;
  dataQualityScore: number;
  h2hConflictDetected: boolean;
  stats: FixtureStatisticalContext;
}): MarketPrediction | null {
  const { entry, fixture, dataQualityScore, h2hConflictDetected, stats } = params;
  if (typeof entry.calibratedProbability !== 'number' || !Number.isFinite(entry.calibratedProbability)) {
    return null;
  }
  const prob = entry.calibratedProbability;
  const base = getMarketBaseline(entry.marketCode, fixture.competition.code).baseRate;
  const lift = prob - base;
  const tier: 'HIGH' | 'MEDIUM' | 'LOW' =
    prob >= 0.72 && lift >= 0.04 ? 'HIGH' : prob >= 0.6 && lift >= 0.02 ? 'MEDIUM' : 'LOW';
  const sampleCount = Math.min(
    stats.homeSampleMatches ?? stats.sampleSizeMatches ?? 16,
    stats.awaySampleMatches ?? stats.sampleSizeMatches ?? 16
  );
  const uncertaintySpread = computeLegUncertaintyBand({
    marketCategory: entry.marketCategory,
    stats,
    dataQualityScore,
    sampleMatchesCount: sampleCount,
    teamNewsPending: !stats.lineupConfirmed,
  });

  return {
    id: `${fixture.id}_${entry.marketCode}`,
    fixtureId: fixture.id,
    marketCode: entry.marketCode,
    optionType: entry.optionType as any,
    marketCategory: entry.marketCategory as any,
    marketName: entry.marketName,
    marketScope: entry.marketScope,
    selection: entry.selection,
    period: entry.marketCode.startsWith('FH_') ? 'FIRST_HALF' : 'REGULAR_TIME',
    modelProbability: prob,
    calibratedProbability: prob,
    baselineProbability: base,
    edgeOverBaseline: lift,
    modelConfidence: tier === 'MEDIUM' ? 'MODERATE' : tier,
    confidenceTier: tier,
    qualificationStatus: entry.recommended ? 'QUALIFIED_PROBABILITY' : 'UNQUALIFIED_MARGINAL',
    rankingScore: Math.round(prob * 100),
    isTopPick: Boolean(entry.isTopPick),
    settlementStatus: 'PENDING',
    evidenceTier: tier === 'HIGH' ? 'Tier 1' : 'Tier 2',
    dataQualityScore,
    uncertaintySpread,
    settlementRule: '',
    isProbabilityBasedAnalysis: true,
    stateTags: [],
    lineupStatus: 'pre-lineup',
    topFactorContributions: [],
    h2hConflictDetected,
    abstainReason: entry.reasonNotRecommended === 'not enough history' ? 'Insufficient history' : undefined,
  };
}

function resolveLegLeagueDisplay(params: {
  leg: ConfirmedScannedSlipLeg;
  fixture?: Fixture | null;
  competitionCode?: string | null;
}): {
  leagueName: string;
  competitionCode: string | null;
  isCoveredLeague: boolean;
} {
  const { leg, fixture, competitionCode } = params;
  if (fixture?.competition?.name) {
    return {
      leagueName: cleanDisplayText(fixture.competition.name),
      competitionCode: fixture.competition.code || competitionCode || null,
      isCoveredLeague: true,
    };
  }
  const ctx = resolveTeamsAndLeagueContext({
    homeTeam: leg.homeTeam,
    awayTeam: leg.awayTeam,
    declaredLeague: leg.league,
    matchedCompetitionCode: competitionCode ?? leg.matchedCompetitionCode,
  });
  return {
    leagueName: cleanDisplayText(ctx.leagueName || leg.league || 'League not identified'),
    competitionCode: ctx.competitionCode ?? competitionCode ?? leg.matchedCompetitionCode ?? null,
    isCoveredLeague: ctx.isCoveredLeague,
  };
}

function makeUnanalysableLeg(params: {
  leg: ConfirmedScannedSlipLeg;
  index: number;
  reason: string;
  abstained?: boolean;
  fixture?: Fixture | null;
  kickoffTime?: string | null;
  competitionId?: string | null;
  competitionCode?: string | null;
}): Stage2LegAnalysis {
  const { leg, index, reason, abstained = false, fixture } = params;
  const leagueInfo = resolveLegLeagueDisplay({
    leg,
    fixture,
    competitionCode: params.competitionCode,
  });
  const slipOdds =
    typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
      ? roundOdds(leg.odds)
      : null;
  const breakEvenProbability =
    slipOdds !== null ? Number((1 / slipOdds).toFixed(4)) : null;
  const valueComparisonLine =
    slipOdds !== null && breakEvenProbability !== null
      ? cleanDisplayText(
          `at ${slipOdds.toFixed(2)} this needs ${(breakEvenProbability * 100).toFixed(1)}% to break even`
        )
      : null;

  const canonicalCode = normalizeCanonicalMarketCode(leg.marketCode);
  const displaySelection =
    canonicalCode && leg.marketStatus === 'mapped'
      ? formatSlipScopedSelectionLabel({
          marketCode: canonicalCode,
          homeTeam: fixture ? displayName(fixture.homeTeam) : leg.homeTeam,
          awayTeam: fixture ? displayName(fixture.awayTeam) : leg.awayTeam,
          line: leg.line,
          rawMarketText: leg.rawMarketText,
          selection: leg.selection,
          canonicalLabel: leg.canonicalLabel,
        })
      : cleanDisplayText(leg.selection || leg.rawMarketText || 'Unknown selection');

  return {
    legId: leg.id,
    index,
    homeTeam: cleanDisplayText(fixture ? displayName(fixture.homeTeam) : leg.homeTeam || 'Unknown home'),
    awayTeam: cleanDisplayText(fixture ? displayName(fixture.awayTeam) : leg.awayTeam || 'Unknown away'),
    league: leagueInfo.leagueName,
    competitionId: params.competitionId ?? fixture?.competitionId ?? null,
    competitionCode: leagueInfo.competitionCode,
    kickoffTime:
      params.kickoffTime ??
      fixture?.kickoffTime ??
      leg.matchedKickoffTime ??
      (leg.kickoffDateTime || null),
    rawMarketText: cleanDisplayText(leg.rawMarketText || ''),
    selection: displaySelection,
    marketCode: leg.marketCode || null,
    marketFamily: leg.marketFamily || 'unknown',
    canonicalLabel: cleanDisplayText(leg.canonicalLabel || 'Uncovered market'),
    line: leg.line ?? null,
    slipOdds,
    verdict: 'CANT_ANALYSE',
    verdictLabel: "Can't analyse",
    reason: cleanDisplayText(reason),
    removeReasonCodes: [],
    alreadyStarted: false,
    isUnsupportedOrUncovered: true,
    abstained,
    calibratedProbability: null,
    baseRate: null,
    lift: null,
    tier: null,
    dataQualityScore: null,
    sampleMatchesCount: null,
    isThinHistory: false,
    h2hEffect: null,
    h2hConflictDetected: false,
    h2hMeetingsCount: 0,
    teamNewsPending: false,
    teamNewsNote: null,
    ev: null,
    breakEvenOdds: null,
    breakEvenProbability,
    valueComparisonLine,
    alternative: null,
    riskFlags: [],
  };
}

export async function analyzeConfirmedSlip(params: {
  bookmakerName?: string | null;
  totalOddsRead?: number | null;
  stake?: number | null;
  legs: ConfirmedScannedSlipLeg[];
  options?: AnalyzeConfirmedSlipOptions;
}): Promise<Stage2AnalysisResult> {
  const opts = params.options || {};
  const nowMs = opts.nowMs ?? Date.now();
  const cfg = SLIP_SCANNER_STAGE2_CONFIG;
  const globalTeamNewsEnabled = opts.teamNewsEnabledOverride ?? isTeamNewsEnabled();

  let fixtures: Fixture[] = [];
  if (Array.isArray(opts.fixturesOverride)) {
    fixtures = opts.fixturesOverride;
  } else {
    try {
      fixtures = await getFixturesFromDatabase({ sport: 'football' });
    } catch {
      fixtures = [];
    }
  }
  const fixtureById = new Map<string, Fixture>();
  for (const f of fixtures) {
    fixtureById.set(f.id, f);
  }

  // Fallback match any confirmed leg missing matchedFixtureId when fixtures exist
  const normalizedLegs: ConfirmedScannedSlipLeg[] = [];
  for (const leg of params.legs) {
    let working = { ...leg };
    if (!working.marketCode && working.marketStatus !== 'unsupported') {
      const remapped = mapBookmakerMarketToCanonical({
        rawMarketText: working.rawMarketText,
        selection: working.selection,
        line: working.line,
        homeTeam: working.homeTeam,
        awayTeam: working.awayTeam,
        league: working.league,
      });
      working = {
        ...working,
        marketCode: remapped.marketCode,
        marketFamily: remapped.marketFamily,
        canonicalLabel: remapped.canonicalLabel,
        marketStatus: remapped.status,
        line: remapped.line ?? working.line,
      };
    }

    if (!working.matchedFixtureId && fixtures.length > 0 && working.marketStatus !== 'unsupported') {
      const [rematched] = await matchAndMapSlipLegs(
        [
          {
            homeTeam: working.homeTeam,
            awayTeam: working.awayTeam,
            league: working.league,
            kickoffDateTime: working.kickoffDateTime,
            rawMarketText: working.rawMarketText,
            selection: working.selection,
            line: working.line,
            odds: working.odds,
            confidence: {
              teams: { score: 1, band: 'high' },
              market: { score: 1, band: 'high' },
              selection: { score: 1, band: 'high' },
              line: { score: 1, band: 'high' },
              odds: { score: 1, band: 'high' },
              dateLeague: { score: 1, band: 'high' },
            },
          },
        ],
        { fixtures, nowMs }
      );
      if (rematched && rematched.matchedFixture) {
        working = {
          ...working,
          matchStatus: rematched.matchStatus,
          matchConfidence: rematched.matchConfidence,
          matchedFixtureId: rematched.matchedFixture.fixtureId,
          matchedCompetitionCode: rematched.matchedFixture.competitionCode,
          matchedKickoffTime: rematched.matchedFixture.kickoffTime,
        };
      }
    }
    normalizedLegs.push(working);
  }

  // Load any fixture IDs not already in memory from DB
  for (const leg of normalizedLegs) {
    if (leg.matchedFixtureId && !fixtureById.has(leg.matchedFixtureId) && !opts.fixturesOverride) {
      const dbFix = await getFixtureFromDatabaseById(leg.matchedFixtureId).catch(() => null);
      if (dbFix) fixtureById.set(dbFix.id, dbFix);
    }
  }

  const matchedIds = Array.from(
    new Set(normalizedLegs.map((l) => l.matchedFixtureId).filter((id): id is string => Boolean(id)))
  );

  // Batch load stored model outputs (football_picks) & fallback to the exact same
  // getEvaluatedFixture loader used by /api/v1/fixtures/[id]/predictions when missing.
  const canUseStoredOutputs =
    !opts.fixturesOverride && !opts.statsOverrideByFixtureId && !opts.contextsOverrideByFixtureId;
  const storedBundlesById = canUseStoredOutputs
    ? await loadStoredFootballPicksBatch(matchedIds).catch(() => new Map<string, StoredFootballPickBundle>())
    : new Map<string, StoredFootballPickBundle>();

  const evaluatedByFixtureId = new Map<
    string,
    {
      fixture: Fixture;
      stats: FixtureStatisticalContext;
      context: FixtureContext;
      predictions: MarketPrediction[];
      marketBoard: MarketBoardEntry[];
      h2hPanel?: H2HPanelData;
    }
  >();

  if (canUseStoredOutputs) {
    for (const fid of matchedIds) {
      const existingFix = fixtureById.get(fid);
      const bundle = storedBundlesById.get(fid);
      const board = bundle?.writtenExplanation?.marketBoard;
      if (existingFix && bundle && Array.isArray(board) && board.length > 0 && bundle.serverStats) {
        const stats = bundle.serverStats;
        const context = buildFixtureContextFromStats(existingFix, stats);
        const dataQ = stats.dataCoverageScore ?? 0.9;
        const h2hConflict = Boolean(bundle.writtenExplanation?.h2hPanel?.conflictDetected);
        const preds = board
          .map((entry) =>
            boardEntryToCandidatePrediction({
              entry,
              fixture: existingFix,
              dataQualityScore: dataQ,
              h2hConflictDetected: h2hConflict,
              stats,
            })
          )
          .filter((p): p is MarketPrediction => p !== null);

        evaluatedByFixtureId.set(fid, {
          fixture: existingFix,
          stats,
          context,
          predictions: preds,
          marketBoard: board,
          h2hPanel: bundle.writtenExplanation?.h2hPanel,
        });
        continue;
      }

      // Stored football_picks row not yet materialized -> invoke the exact same loader as Match Detail
      try {
        const evaluated = await getEvaluatedFixture(fid);
        if (evaluated) {
          fixtureById.set(fid, evaluated.fixture);
          const stats = evaluated.fixture.serverStats || getFixtureStatistics(evaluated.fixture);
          evaluatedByFixtureId.set(fid, {
            fixture: evaluated.fixture,
            stats,
            context: evaluated.context,
            predictions: evaluated.predictions || [],
            marketBoard: evaluated.writtenExplanation?.marketBoard || [],
            h2hPanel: evaluated.writtenExplanation?.h2hPanel,
          });
        }
      } catch {
        // Handled safely per leg below
      }
    }
  }

  // Batch load real bookmaker snapshots for matched fixtures
  let snapshotsByMatchId: Record<string, StoredOddsSnapshot[]> = opts.snapshotsByMatchId || {};
  if (!opts.snapshotsByMatchId && matchedIds.length > 0) {
    try {
      snapshotsByMatchId = await matchesStore.getBookmakerQuotesForMatches(matchedIds);
    } catch {
      snapshotsByMatchId = {};
    }
  }

  const calTable = opts.calibrationTableOverride || getSlipCalibrationTable();
  const compactCalibrationRows: Stage2CalibrationRowCompact[] = calTable.byLegCount.map((r) => ({
    legsCount: r.legsCount,
    sampleSlips: r.sampleSlips,
    distinctDates: r.distinctDates,
    predictedHitRatePct: r.predictedHitRatePct,
    actualHitRatePct: r.actualHitRatePct,
    diffPctPoints: r.diffPctPoints,
    calibrationFactor: r.calibrationFactor,
    status: r.status,
  }));

  const analysedLegs: Stage2LegAnalysis[] = [];

  for (let idx = 0; idx < normalizedLegs.length; idx++) {
    const leg = normalizedLegs[idx];
    const unsupportedCheck = detectUnsupportedSlipItem({
      rawMarketText: leg.rawMarketText,
      selection: leg.selection,
      league: leg.league,
      homeTeam: leg.homeTeam,
      awayTeam: leg.awayTeam,
    });

    if (leg.marketStatus === 'unsupported' || unsupportedCheck.unsupported) {
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          reason:
            unsupportedCheck.reason ||
            'Market or sport is outside football slip analysis and cannot be recommended',
        })
      );
      continue;
    }

    if (
      isDisabledRecommendationMarket({
        marketCode: leg.marketCode,
        marketFamily: leg.marketFamily,
        marketName: leg.rawMarketText,
        selection: leg.selection,
      })
    ) {
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          reason:
            'Under bookings market is disabled from recommendations because one early card or heated match breaks it',
        })
      );
      continue;
    }

    const canonicalCode = normalizeCanonicalMarketCode(leg.marketCode);
    if (!canonicalCode || leg.marketStatus === 'unmapped') {
      const unmatchedFix = leg.matchedFixtureId ? fixtureById.get(leg.matchedFixtureId) : null;
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          fixture: unmatchedFix,
          reason: 'Market wording could not be mapped to a supported match market',
          abstained: true,
        })
      );
      continue;
    }

    const fixture = leg.matchedFixtureId ? fixtureById.get(leg.matchedFixtureId) : undefined;
    if (!fixture || leg.matchStatus === 'no_data' || leg.matchStatus === 'ambiguous') {
      const leagueCtx = resolveTeamsAndLeagueContext({
        homeTeam: leg.homeTeam,
        awayTeam: leg.awayTeam,
        declaredLeague: leg.league,
        matchedCompetitionCode: leg.matchedCompetitionCode,
      });
      const noMatchReason =
        leg.matchStatus === 'ambiguous'
          ? 'Fixture match is ambiguous so the model abstains instead of guessing'
          : leagueCtx.isCoveredLeague && leagueCtx.leagueName
          ? `${leagueCtx.leagueName} is a covered league, but no upcoming fixture for ${cleanDisplayText(
              leg.homeTeam
            )} vs ${cleanDisplayText(leg.awayTeam)} is in the current schedule.`
          : leagueCtx.leagueName
          ? `${leagueCtx.leagueName} is not in the active upcoming fixtures schedule.`
          : 'Match is not in the active upcoming fixtures schedule.';

      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          reason: noMatchReason,
          abstained: true,
          competitionCode: leagueCtx.competitionCode,
        })
      );
      continue;
    }

    const kickoffMs = Date.parse(fixture.kickoffTime);
    const alreadyStarted =
      leg.matchStatus === 'already_started_or_finished' ||
      STARTED_STATUSES.has(String(fixture.status || '').toUpperCase()) ||
      (Number.isFinite(kickoffMs) && kickoffMs <= nowMs);

    const hydratedEval = evaluatedByFixtureId.get(fixture.id);
    const stats =
      opts.statsOverrideByFixtureId?.[fixture.id] ??
      hydratedEval?.stats ??
      fixture.serverStats ??
      getFixtureStatistics(fixture);
    const homeSamples = stats.homeSampleMatches ?? stats.sampleSizeMatches ?? 0;
    const awaySamples = stats.awaySampleMatches ?? stats.sampleSizeMatches ?? 0;
    const minTeamSamples = Math.min(homeSamples, awaySamples);
    const reasonText = String(stats.noRecommendationReason || '');
    const isStaleData =
      /^data out of date/i.test(reasonText) ||
      (Boolean(stats.insufficientData) && Boolean(stats.hasRealTeamStrength) && minTeamSamples >= 1);

    const isNoDataStored =
      Boolean(stats.insufficientData) && !stats.hasRealTeamStrength && minTeamSamples === 0;

    const slipOdds =
      typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
        ? roundOdds(leg.odds)
        : null;
    const breakEvenProbability =
      slipOdds !== null ? Number((1 / slipOdds).toFixed(4)) : null;
    const valueComparisonLine =
      slipOdds !== null && breakEvenProbability !== null
        ? cleanDisplayText(
            `at ${slipOdds.toFixed(2)} this needs ${(breakEvenProbability * 100).toFixed(1)}% to break even`
          )
        : null;

    const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
    const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
    const scopedSelection = formatSlipScopedSelectionLabel({
      marketCode: canonicalCode,
      homeTeam: homeClean,
      awayTeam: awayClean,
      line: leg.line,
      rawMarketText: leg.rawMarketText,
      selection: leg.selection,
      canonicalLabel: leg.canonicalLabel,
    });

    if (alreadyStarted && (isNoDataStored || isStaleData)) {
      analysedLegs.push({
        legId: leg.id,
        index: idx,
        homeTeam: homeClean,
        awayTeam: awayClean,
        league: cleanDisplayText(fixture.competition.name),
        competitionId: fixture.competitionId,
        competitionCode: fixture.competition.code,
        kickoffTime: fixture.kickoffTime,
        rawMarketText: cleanDisplayText(leg.rawMarketText),
        selection: scopedSelection,
        marketCode: canonicalCode,
        marketFamily: leg.marketFamily,
        canonicalLabel: scopedSelection,
        line: leg.line ?? null,
        slipOdds,
        verdict: 'REMOVE',
        verdictLabel: 'Remove',
        reason: cleanDisplayText(
          `Match has already started or finished (${fixture.status}), so pre match slip entry is closed.`
        ),
        removeReasonCodes: ['already_started'],
        alreadyStarted: true,
        isUnsupportedOrUncovered: false,
        abstained: false,
        calibratedProbability: null,
        baseRate: null,
        lift: null,
        tier: null,
        dataQualityScore: stats.dataCoverageScore ?? null,
        sampleMatchesCount: minTeamSamples,
        isThinHistory: minTeamSamples > 0 && minTeamSamples < cfg.minHistoryMatches,
        h2hEffect: null,
        h2hConflictDetected: false,
        h2hMeetingsCount: stats.h2hMeetingsCount ?? 0,
        teamNewsPending: false,
        teamNewsNote: null,
        ev: null,
        breakEvenOdds: null,
        breakEvenProbability,
        valueComparisonLine,
        alternative: null,
        riskFlags: ['Match already started or finished'],
      });
      continue;
    }

    if (isNoDataStored) {
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          fixture,
          reason:
            stats.noRecommendationReason ||
            'No stored match history for one or both teams, so model abstains',
          abstained: true,
          kickoffTime: fixture.kickoffTime,
          competitionId: fixture.competitionId,
          competitionCode: fixture.competition.code,
        })
      );
      continue;
    }

    if (isStaleData) {
      analysedLegs.push({
        legId: leg.id,
        index: idx,
        homeTeam: homeClean,
        awayTeam: awayClean,
        league: cleanDisplayText(fixture.competition.name),
        competitionId: fixture.competitionId,
        competitionCode: fixture.competition.code,
        kickoffTime: fixture.kickoffTime,
        rawMarketText: cleanDisplayText(leg.rawMarketText),
        selection: scopedSelection,
        marketCode: canonicalCode,
        marketFamily: leg.marketFamily,
        canonicalLabel: scopedSelection,
        line: leg.line ?? null,
        slipOdds,
        verdict: 'REMOVE',
        verdictLabel: 'Remove',
        reason: cleanDisplayText(
          stats.noRecommendationReason ||
            `Recent team match data is older than ${cfg.staleMaxDays} days, flagging stale data risk.`
        ),
        removeReasonCodes: ['stale_data'],
        alreadyStarted: false,
        isUnsupportedOrUncovered: false,
        abstained: true,
        calibratedProbability: null,
        baseRate: null,
        lift: null,
        tier: 'LOW',
        dataQualityScore: stats.dataCoverageScore ?? 0.5,
        sampleMatchesCount: minTeamSamples,
        isThinHistory: minTeamSamples < cfg.minHistoryMatches,
        h2hEffect: null,
        h2hConflictDetected: false,
        h2hMeetingsCount: stats.h2hMeetingsCount ?? 0,
        teamNewsPending: !globalTeamNewsEnabled || !stats.lineupConfirmed,
        teamNewsNote: 'Team news pending',
        ev: null,
        breakEvenOdds: null,
        breakEvenProbability,
        valueComparisonLine,
        alternative: null,
        riskFlags: ['Stale match data'],
      });
      continue;
    }

    const context =
      opts.contextsOverrideByFixtureId?.[fixture.id] ??
      hydratedEval?.context ??
      buildFixtureContextFromStats(fixture, stats);

    const evalPredictions =
      hydratedEval && !opts.statsOverrideByFixtureId && !opts.contextsOverrideByFixtureId
        ? hydratedEval.predictions
        : evaluateFixtureMarkets(context).predictions;
    const evalH2hPanel = hydratedEval?.h2hPanel;
    const boardEntry = hydratedEval?.marketBoard?.find((b) => b.marketCode === canonicalCode);
    const matchedPred = evalPredictions.find((p) => p.marketCode === canonicalCode);

    if (!matchedPred) {
      const notModelledMsg =
        boardEntry?.reasonNotRecommended === 'disabled by policy'
          ? 'This market is disabled by model policy for recommendations'
          : 'Market not modelled';
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          fixture,
          reason: notModelledMsg,
          abstained: true,
          kickoffTime: fixture.kickoffTime,
          competitionId: fixture.competitionId,
          competitionCode: fixture.competition.code,
        })
      );
      continue;
    }

    const calibratedProbability = Number(
      (matchedPred.calibratedProbability ?? matchedPred.modelProbability).toFixed(4)
    );
    const baseline = getMarketBaseline(
      matchedPred.marketCode,
      fixture.competition.code,
      matchedPred.line
    );
    const baseRate = Number((matchedPred.baselineProbability ?? baseline.baseRate).toFixed(4));
    const lift = Number(
      (matchedPred.edgeOverBaseline ?? calibratedProbability - baseRate).toFixed(4)
    );
    const teamNewsPending = !globalTeamNewsEnabled || context.lineupConfirmed !== true;

    let tier: 'HIGH' | 'MEDIUM' | 'LOW' =
      matchedPred.confidenceTier === 'HIGH'
        ? 'HIGH'
        : matchedPred.confidenceTier === 'MEDIUM'
        ? 'MEDIUM'
        : 'LOW';
    if (teamNewsPending && tier === 'HIGH') {
      tier = 'MEDIUM';
    }
    const teamNewsNote = teamNewsPending ? 'Team news pending' : 'Lineups confirmed';

    const dataQualityScore =
      typeof matchedPred.dataQualityScore === 'number'
        ? Number(matchedPred.dataQualityScore.toFixed(3))
        : typeof stats.dataCoverageScore === 'number'
        ? Number(stats.dataCoverageScore.toFixed(3))
        : null;

    const h2hMeetingsCount =
      matchedPred.evidence?.h2h?.meetingsCount ??
      evalH2hPanel?.meetingsCount ??
      context.h2hMeetingsCount ??
      0;
    const h2hConflictDetected = Boolean(matchedPred.h2hConflictDetected);
    const h2hEffectRaw =
      matchedPred.h2hEffectLine ||
      matchedPred.evidence?.h2h?.effectLine ||
      evalH2hPanel?.effectLine ||
      (h2hMeetingsCount > 0
        ? `${h2hMeetingsCount} recent ${h2hMeetingsCount === 1 ? 'meeting' : 'meetings'} checked`
        : 'Limited head to head sample');
    const h2hEffect = cleanDisplayText(h2hEffectRaw);

    const ctxHomeSamples = context.homeSampleMatches ?? context.sampleSizeMatches ?? 0;
    const ctxAwaySamples = context.awaySampleMatches ?? context.sampleSizeMatches ?? 0;
    const effectiveSampleCount = Math.min(ctxHomeSamples, ctxAwaySamples);
    const isThinHistory =
      effectiveSampleCount < cfg.minHistoryMatches ||
      Boolean(context.stateTags?.includes('low-sample'));

    const ev = computeLegEv(matchedPred, calibratedProbability, slipOdds);
    const breakEvenOdds = roundOdds(1 / Math.max(0.05, calibratedProbability));
    const uncertaintyBand = computeLegUncertaintyBand({
      pred: matchedPred,
      marketCategory: matchedPred.marketCategory,
      stats,
      dataQualityScore,
      sampleMatchesCount: effectiveSampleCount,
      teamNewsPending,
    });

    const riskFlags: string[] = [];
    const removeReasonCodes: SlipLegRemoveReasonCode[] = [];

    if (alreadyStarted) {
      removeReasonCodes.push('already_started');
      riskFlags.push('Match already started or finished');
    }
    if (isThinHistory) {
      removeReasonCodes.push('thin_history');
      riskFlags.push(`Early season thin history (${effectiveSampleCount} matches stored)`);
    }
    if (h2hConflictDetected) {
      removeReasonCodes.push('h2h_conflict');
      riskFlags.push(
        cleanDisplayText(
          matchedPred.h2hConflictReason || 'Strong head to head conflict against this leg'
        )
      );
    }
    if (calibratedProbability < cfg.minProbability) {
      removeReasonCodes.push('below_min_probability');
    }

    const isAsianHandicap = matchedPred.handicapType === 'asian' && ev !== null && slipOdds !== null;
    const priceDiff =
      slipOdds !== null && breakEvenProbability !== null
        ? isAsianHandicap
          ? (ev as number) / slipOdds
          : calibratedProbability - breakEvenProbability
        : null;

    if (priceDiff !== null && priceDiff < -uncertaintyBand - 1e-9) {
      removeReasonCodes.push('negative_ev');
    }

    const withinUncertaintyBand =
      priceDiff !== null && Math.abs(priceDiff) <= uncertaintyBand + 1e-9;

    const snapshots = snapshotsByMatchId[fixture.id] || [];
    let verdict: SlipLegVerdict;
    let alternative: Stage2AlternativeSuggestion | null = null;
    let reason = '';

    if (removeReasonCodes.length > 0) {
      verdict = 'REMOVE';
      const parts: string[] = [];
      if (removeReasonCodes.includes('already_started')) {
        parts.push(`Match has already started or finished (${fixture.status}).`);
      }
      if (
        removeReasonCodes.includes('negative_ev') &&
        slipOdds !== null &&
        breakEvenProbability !== null
      ) {
        parts.push(
          `Below break even: model ${formatPct(calibratedProbability)} vs ${formatPct(
            breakEvenProbability
          )} needed at ${slipOdds.toFixed(2)}.`
        );
      }
      if (removeReasonCodes.includes('below_min_probability')) {
        parts.push(
          `Model ${formatPct(calibratedProbability)} is below the ${formatPct(
            cfg.minProbability
          )} minimum.`
        );
      }
      if (removeReasonCodes.includes('thin_history')) {
        parts.push(
          `Early season thin history with only ${effectiveSampleCount} recent matches stored (minimum ${cfg.minHistoryMatches}).`
        );
      }
      if (removeReasonCodes.includes('h2h_conflict')) {
        parts.push(
          matchedPred.h2hConflictReason || 'Strong head to head trend conflicts with this pick.'
        );
      }
      reason = cleanDisplayText(parts.join(' '));
    } else if (withinUncertaintyBand && slipOdds !== null && breakEvenProbability !== null) {
      verdict = 'CHANGE';
      alternative = selectBoardAlternative({
        fixture,
        predictions: evalPredictions,
        currentMarketCode: canonicalCode,
        currentProb: calibratedProbability,
        currentLift: lift,
        snapshots,
        teamNewsPending,
        nowMs,
      });
      reason = cleanDisplayText(
        `No edge at this price: model ${formatPct(calibratedProbability)} vs ${formatPct(
          breakEvenProbability
        )} needed.`
      );
    } else {
      // Check Market board for a strictly better alternative in the same match
      alternative = selectBoardAlternative({
        fixture,
        predictions: evalPredictions,
        currentMarketCode: canonicalCode,
        currentProb: calibratedProbability,
        currentLift: lift,
        snapshots,
        teamNewsPending,
        nowMs,
      });

      if (alternative) {
        verdict = 'CHANGE';
        const priceNote =
          alternative.oddsSource === 'real_bookmaker'
            ? `stored price ${alternative.odds.toFixed(2)}`
            : `Model fair odds ${alternative.odds.toFixed(2)}`;
        const priceClause =
          slipOdds !== null && breakEvenProbability !== null
            ? `, needs ${formatPct(breakEvenProbability)} at ${slipOdds.toFixed(2)}`
            : '';
        reason = cleanDisplayText(
          `Model ${formatPct(calibratedProbability)}${priceClause}: change to ${
            alternative.selection
          } (${formatPct(alternative.calibratedProbability)}, ${priceNote}).`
        );
      } else if (calibratedProbability >= cfg.keepMinProbability && lift >= cfg.keepMinLift) {
        verdict = 'KEEP';
        const priceClause =
          slipOdds !== null && breakEvenProbability !== null
            ? `, needs ${formatPct(breakEvenProbability)} at ${slipOdds.toFixed(2)}`
            : '';
        reason = cleanDisplayText(
          `Model ${formatPct(calibratedProbability)}${priceClause}: keep (${formatSignedPct(
            lift
          )} vs ${formatPct(baseRate)} league base rate, no red flags).`
        );
      } else {
        // Low lift with no stronger alternative on the Market board -> REMOVE
        verdict = 'REMOVE';
        removeReasonCodes.push('low_lift');
        const priceClause =
          slipOdds !== null && breakEvenProbability !== null
            ? `, needs ${formatPct(breakEvenProbability)} at ${slipOdds.toFixed(2)}`
            : '';
        reason = cleanDisplayText(
          `Model ${formatPct(calibratedProbability)}${priceClause} sits only ${formatSignedPct(
            lift
          )} vs ${formatPct(baseRate)} league average (below ${formatSignedPct(
            cfg.keepMinLift
          )} minimum lift): remove.`
        );
      }
    }

    const finalSelection = formatSlipScopedSelectionLabel({
      marketCode: canonicalCode,
      homeTeam: homeClean,
      awayTeam: awayClean,
      line: matchedPred.line ?? leg.line,
      rawMarketText: leg.rawMarketText,
      selection: leg.selection,
      canonicalLabel: leg.canonicalLabel,
    });

    analysedLegs.push({
      legId: leg.id,
      index: idx,
      homeTeam: homeClean,
      awayTeam: awayClean,
      league: cleanDisplayText(fixture.competition.name),
      competitionId: fixture.competitionId,
      competitionCode: fixture.competition.code,
      kickoffTime: fixture.kickoffTime,
      rawMarketText: cleanDisplayText(leg.rawMarketText),
      selection: finalSelection,
      marketCode: canonicalCode,
      marketFamily: matchedPred.marketFamily || leg.marketFamily,
      canonicalLabel: finalSelection,
      line: matchedPred.line ?? leg.line ?? null,
      slipOdds,
      verdict,
      verdictLabel: verdict === 'KEEP' ? 'Keep' : verdict === 'REMOVE' ? 'Remove' : 'Risky',
      reason,
      removeReasonCodes,
      alreadyStarted,
      isUnsupportedOrUncovered: false,
      abstained: false,
      calibratedProbability,
      baseRate,
      lift,
      tier,
      dataQualityScore,
      sampleMatchesCount: effectiveSampleCount,
      isThinHistory,
      h2hEffect,
      h2hConflictDetected,
      h2hMeetingsCount,
      teamNewsPending,
      teamNewsNote: cleanDisplayText(teamNewsNote),
      ev,
      breakEvenOdds,
      breakEvenProbability,
      uncertaintyBand,
      valueComparisonLine,
      alternative,
      riskFlags: riskFlags.map((f) => cleanDisplayText(f)),
    });
  }

  const counts: Stage2AnalysisCounts = {
    total: analysedLegs.length,
    analysed: analysedLegs.filter((l) => l.calibratedProbability !== null).length,
    keep: analysedLegs.filter((l) => l.verdict === 'KEEP').length,
    remove: analysedLegs.filter((l) => l.verdict === 'REMOVE').length,
    change: analysedLegs.filter((l) => l.verdict === 'CHANGE').length,
    cantAnalyse: analysedLegs.filter((l) => l.verdict === 'CANT_ANALYSE').length,
    abstained: analysedLegs.filter((l) => l.abstained).length,
  };

  const abstainedOrUncoveredCount = analysedLegs.filter(
    (l) => l.verdict === 'CANT_ANALYSE' || l.abstained
  ).length;
  const abstentionRatio =
    counts.total > 0 ? abstainedOrUncoveredCount / counts.total : 0;
  const highAbstentionWarning =
    counts.total > 0 && (abstentionRatio >= cfg.highAbstentionRatio || counts.analysed === 0)
      ? cleanDisplayText(
          `Model abstained or could not analyse ${abstainedOrUncoveredCount} of ${counts.total} legs due to unscheduled fixtures, unmodelled markets, or missing data.`
        )
      : null;

  const emptyToggles = {};
  const currentSlip = recomputeSlipSummaryFromToggles({
    variant: 'current',
    title: 'Current slip',
    subtitle: 'Your confirmed slip legs and bookmaker odds',
    legs: analysedLegs,
    toggles: emptyToggles,
    calibrationRows: compactCalibrationRows,
    baselineHitChancePct: null,
  });

  const pricedOdds = analysedLegs
    .map((l) => l.slipOdds)
    .filter((o): o is number => typeof o === 'number' && Number.isFinite(o) && o > 1);
  const lowOddsLegsCount = pricedOdds.filter((o) => o < 1.2).length;
  const lowOddsSlipNote =
    analysedLegs.length >= 2 &&
    pricedOdds.length >= 2 &&
    lowOddsLegsCount > pricedOdds.length / 2 &&
    currentSlip.combinedOdds !== null
      ? cleanDisplayText(
          `${analysedLegs.length} legs at very low odds: one miss loses the whole slip while the total pays only ${currentSlip.combinedOdds.toFixed(2)}.`
        )
      : null;

  const defaultTogglesSafer = buildDefaultToggles(analysedLegs, 'safer');
  const improvedSlipSafer = recomputeSlipSummaryFromToggles({
    variant: 'safer',
    title: 'Improved slip A (Safer)',
    subtitle: 'Drops Remove legs while keeping your remaining real odds',
    legs: analysedLegs,
    toggles: defaultTogglesSafer,
    calibrationRows: compactCalibrationRows,
    baselineHitChancePct: currentSlip.estimatedHitChancePct,
  });

  const defaultTogglesBalanced = buildDefaultToggles(analysedLegs, 'balanced');
  const improvedSlipBalanced = recomputeSlipSummaryFromToggles({
    variant: 'balanced',
    title: 'Improved slip B (Balanced)',
    subtitle:
      'Drops Remove legs and swaps Change legs to stronger market board options',
    legs: analysedLegs,
    toggles: defaultTogglesBalanced,
    calibrationRows: compactCalibrationRows,
    baselineHitChancePct: currentSlip.estimatedHitChancePct,
  });

  return {
    analyzedAt: new Date(nowMs).toISOString(),
    bookmakerName: params.bookmakerName ? cleanDisplayText(params.bookmakerName) : null,
    totalOddsRead:
      typeof params.totalOddsRead === 'number' && Number.isFinite(params.totalOddsRead)
        ? roundOdds(params.totalOddsRead)
        : null,
    stake:
      typeof params.stake === 'number' && Number.isFinite(params.stake) && params.stake > 0
        ? params.stake
        : null,
    legs: analysedLegs,
    counts,
    highAbstentionWarning,
    lowOddsSlipNote,
    currentSlip,
    improvedSlipSafer,
    improvedSlipBalanced,
    defaultTogglesSafer,
    defaultTogglesBalanced,
    calibrationTableRows: compactCalibrationRows,
    honestNotice: HONEST_SLIP_NOTICE,
    responsibleFooter: RESPONSIBLE_GAMBLING_LINE,
  };
}
