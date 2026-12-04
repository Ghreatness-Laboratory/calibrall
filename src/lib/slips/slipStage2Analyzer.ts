import { isDisabledRecommendationMarket } from '@/lib/markets';
import { getFixturesFromDatabase, getFixtureFromDatabaseById } from '@/lib/data/fixturesDatabase';
import {
  buildFixtureContextFromStats,
  getFixtureStatistics,
  type FixtureStatisticalContext,
} from '@/lib/data/fixtureStatistics';
import { matchesStore, type StoredOddsSnapshot } from '@/lib/data/matchesStore';
import { getMarketBaseline } from '@/lib/prediction/baselines';
import { isTeamNewsEnabled } from '@/lib/prediction/featureFlags';
import { resolveFootballMarketLabelAndScope } from '@/lib/prediction/marketCatalog';
import { evaluateFixtureMarkets } from '@/lib/prediction/marketSelection';
import { SLIP_SCANNER_STAGE2_CONFIG } from '@/lib/tiers';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import type { Fixture, FixtureContext, MarketPrediction } from '@/types';
import { matchAndMapSlipLegs } from './fixtureMatcher';
import { detectUnsupportedSlipItem, mapBookmakerMarketToCanonical } from './marketDictionary';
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
  const scoped = resolveFootballMarketLabelAndScope({
    marketCode: chosen.pred.marketCode,
    optionType: chosen.pred.optionType,
    marketCategory: chosen.pred.marketCategory,
    rawMarketName: chosen.pred.marketName,
    rawSelection: chosen.pred.selection,
    homeTeam: homeClean,
    awayTeam: awayClean,
    period: chosen.pred.period,
    side: chosen.pred.side,
    line: chosen.pred.line,
    multiGoalsMeta: chosen.pred.multiGoalsMeta,
  });

  const fairOdds = Math.max(1.02, roundOdds(1 / Math.max(0.05, chosen.prob)));
  const finalOdds = chosen.realQuote ? chosen.realQuote.odds : fairOdds;
  const oddsSource = chosen.realQuote ? 'real_bookmaker' : 'model_fair';
  const priceLabel = chosen.realQuote ? chosen.realQuote.bookmaker : 'Model fair odds';
  const ev = chosen.realQuote ? computeLegEv(chosen.pred, chosen.prob, finalOdds) : null;

  return {
    marketCode: chosen.pred.marketCode,
    marketFamily: chosen.pred.marketFamily || chosen.pred.marketCategory || 'unknown',
    marketName: cleanDisplayText(scoped.marketName || chosen.pred.marketName),
    selection: cleanDisplayText(scoped.selection || chosen.pred.selection),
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

function makeUnanalysableLeg(params: {
  leg: ConfirmedScannedSlipLeg;
  index: number;
  reason: string;
  abstained?: boolean;
  kickoffTime?: string | null;
  competitionId?: string | null;
  competitionCode?: string | null;
}): Stage2LegAnalysis {
  const { leg, index, reason, abstained = false } = params;
  return {
    legId: leg.id,
    index,
    homeTeam: cleanDisplayText(leg.homeTeam || 'Unknown home'),
    awayTeam: cleanDisplayText(leg.awayTeam || 'Unknown away'),
    league: cleanDisplayText(leg.league || leg.matchedCompetitionCode || 'Uncovered league'),
    competitionId: params.competitionId ?? null,
    competitionCode: params.competitionCode ?? leg.matchedCompetitionCode ?? null,
    kickoffTime: params.kickoffTime ?? leg.matchedKickoffTime ?? (leg.kickoffDateTime || null),
    rawMarketText: cleanDisplayText(leg.rawMarketText || ''),
    selection: cleanDisplayText(leg.selection || leg.rawMarketText || 'Unknown selection'),
    marketCode: leg.marketCode || null,
    marketFamily: leg.marketFamily || 'unknown',
    canonicalLabel: cleanDisplayText(leg.canonicalLabel || 'Uncovered market'),
    line: leg.line ?? null,
    slipOdds:
      typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
        ? roundOdds(leg.odds)
        : null,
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

  // Batch load real bookmaker snapshots for matched fixtures
  const matchedIds = Array.from(
    new Set(normalizedLegs.map((l) => l.matchedFixtureId).filter((id): id is string => Boolean(id)))
  );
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
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          reason: 'Market wording could not be mapped to a supported match market',
          abstained: true,
        })
      );
      continue;
    }

    const fixture = leg.matchedFixtureId ? fixtureById.get(leg.matchedFixtureId) : undefined;
    if (!fixture || leg.matchStatus === 'no_data' || leg.matchStatus === 'ambiguous') {
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          reason:
            leg.matchStatus === 'ambiguous'
              ? 'Fixture match is ambiguous so the model abstains instead of guessing'
              : 'Match or competition is not covered in current stored fixture history',
          abstained: true,
        })
      );
      continue;
    }

    const kickoffMs = Date.parse(fixture.kickoffTime);
    const alreadyStarted =
      leg.matchStatus === 'already_started_or_finished' ||
      STARTED_STATUSES.has(String(fixture.status || '').toUpperCase()) ||
      (Number.isFinite(kickoffMs) && kickoffMs <= nowMs);

    const stats = opts.statsOverrideByFixtureId?.[fixture.id] ?? getFixtureStatistics(fixture);
    const homeSamples = stats.homeSampleMatches ?? stats.sampleSizeMatches ?? 0;
    const awaySamples = stats.awaySampleMatches ?? stats.sampleSizeMatches ?? 0;
    const minTeamSamples = Math.min(homeSamples, awaySamples);
    const reasonText = String(stats.noRecommendationReason || '');
    const isStaleData =
      /^data out of date/i.test(reasonText) ||
      (Boolean(stats.insufficientData) && Boolean(stats.hasRealTeamStrength) && minTeamSamples >= 1);

    const isNoDataStored =
      Boolean(stats.insufficientData) && !stats.hasRealTeamStrength && minTeamSamples === 0;

    if (alreadyStarted && (isNoDataStored || isStaleData)) {
      const slipOdds =
        typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
          ? roundOdds(leg.odds)
          : null;
      analysedLegs.push({
        legId: leg.id,
        index: idx,
        homeTeam: cleanDisplayText(displayName(fixture.homeTeam)),
        awayTeam: cleanDisplayText(displayName(fixture.awayTeam)),
        league: cleanDisplayText(fixture.competition.name),
        competitionId: fixture.competitionId,
        competitionCode: fixture.competition.code,
        kickoffTime: fixture.kickoffTime,
        rawMarketText: cleanDisplayText(leg.rawMarketText),
        selection: cleanDisplayText(leg.selection),
        marketCode: canonicalCode,
        marketFamily: leg.marketFamily,
        canonicalLabel: cleanDisplayText(leg.canonicalLabel),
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
      const slipOdds =
        typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
          ? roundOdds(leg.odds)
          : null;
      analysedLegs.push({
        legId: leg.id,
        index: idx,
        homeTeam: cleanDisplayText(displayName(fixture.homeTeam)),
        awayTeam: cleanDisplayText(displayName(fixture.awayTeam)),
        league: cleanDisplayText(fixture.competition.name),
        competitionId: fixture.competitionId,
        competitionCode: fixture.competition.code,
        kickoffTime: fixture.kickoffTime,
        rawMarketText: cleanDisplayText(leg.rawMarketText),
        selection: cleanDisplayText(leg.selection),
        marketCode: canonicalCode,
        marketFamily: leg.marketFamily,
        canonicalLabel: cleanDisplayText(leg.canonicalLabel),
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
        alternative: null,
        riskFlags: ['Stale match data'],
      });
      continue;
    }

    const context =
      opts.contextsOverrideByFixtureId?.[fixture.id] ??
      buildFixtureContextFromStats(fixture, stats);

    const evalResult = evaluateFixtureMarkets(context);
    const matchedPred = evalResult.predictions.find((p) => p.marketCode === canonicalCode);

    if (!matchedPred) {
      analysedLegs.push(
        makeUnanalysableLeg({
          leg,
          index: idx,
          reason: `Market ${leg.canonicalLabel || canonicalCode} is not covered for this fixture`,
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
      evalResult.h2hPanel?.meetingsCount ??
      context.h2hMeetingsCount ??
      0;
    const h2hConflictDetected = Boolean(matchedPred.h2hConflictDetected);
    const h2hEffectRaw =
      matchedPred.h2hEffectLine ||
      matchedPred.evidence?.h2h?.effectLine ||
      evalResult.h2hPanel?.effectLine ||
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

    const slipOdds =
      typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
        ? roundOdds(leg.odds)
        : null;
    const ev = computeLegEv(matchedPred, calibratedProbability, slipOdds);
    const breakEvenOdds = roundOdds(1 / Math.max(0.05, calibratedProbability));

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
    if (ev !== null && ev < cfg.minEvForKeep) {
      removeReasonCodes.push('negative_ev');
    }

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
      if (removeReasonCodes.includes('below_min_probability')) {
        parts.push(
          `Calibrated chance ${formatPct(calibratedProbability)} is below the ${formatPct(
            cfg.minProbability
          )} minimum.`
        );
      }
      if (removeReasonCodes.includes('negative_ev') && slipOdds !== null && ev !== null) {
        parts.push(
          `Slip odds ${slipOdds.toFixed(2)} give negative expected value ${formatSignedPct(
            ev
          )} (need ${breakEvenOdds.toFixed(2)} to break even at ${formatPct(calibratedProbability)}).`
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
    } else {
      // Check Market board for a strictly better alternative in the same match
      alternative = selectBoardAlternative({
        fixture,
        predictions: evalResult.predictions,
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
        reason = cleanDisplayText(
          `Same match ${alternative.selection} carries ${formatPct(
            alternative.calibratedProbability
          )} calibrated chance (${formatSignedPct(alternative.lift)} lift above ${formatPct(
            alternative.baseRate
          )} league average) vs ${formatPct(calibratedProbability)} on your pick (${priceNote}).`
        );
      } else if (calibratedProbability >= cfg.keepMinProbability && lift >= cfg.keepMinLift) {
        verdict = 'KEEP';
        const evClause =
          ev !== null && slipOdds !== null
            ? ` Expected value ${formatSignedPct(ev)} at ${slipOdds.toFixed(
                2
              )} odds (break even ${breakEvenOdds.toFixed(2)}).`
            : ` Break even odds ${breakEvenOdds.toFixed(2)}.`;
        reason = cleanDisplayText(
          `Calibrated chance ${formatPct(calibratedProbability)} (${formatSignedPct(
            lift
          )} above ${formatPct(baseRate)} league base rate) with no red flags.${evClause}`
        );
      } else {
        // Low lift with no stronger alternative on the Market board -> REMOVE
        verdict = 'REMOVE';
        removeReasonCodes.push('low_lift');
        reason = cleanDisplayText(
          `Calibrated chance ${formatPct(calibratedProbability)} sits only ${formatSignedPct(
            lift
          )} vs ${formatPct(baseRate)} league average (below ${formatSignedPct(
            cfg.keepMinLift
          )} minimum lift) with no stronger alternative on the market board.`
        );
      }
    }

    const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
    const awayClean = cleanDisplayText(displayName(fixture.awayTeam));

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
      selection: cleanDisplayText(leg.selection || matchedPred.selection),
      marketCode: canonicalCode,
      marketFamily: matchedPred.marketFamily || leg.marketFamily,
      canonicalLabel: cleanDisplayText(leg.canonicalLabel || matchedPred.marketName),
      line: matchedPred.line ?? leg.line ?? null,
      slipOdds,
      verdict,
      verdictLabel: verdict === 'KEEP' ? 'Keep' : verdict === 'REMOVE' ? 'Remove' : 'Change',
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
          `Model abstained or could not analyse ${abstainedOrUncoveredCount} of ${counts.total} legs due to uncovered markets, missing history, or stale data. We show what is verifiable rather than forcing advice.`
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
