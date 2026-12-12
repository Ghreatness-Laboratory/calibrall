import { isDisabledRecommendationMarket } from '@/lib/markets';
import {
  getFixtureFromDatabaseById,
  getFixturesFromDatabase,
  mapDbRowToFixture,
} from '@/lib/data/fixturesDatabase';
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
import {
  buildMarketAwareSlipLegVerdict,
  demarginOdds,
} from '@/lib/prediction/marketPrimaryProbability';
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client';
import { SLIP_BUILDER_GLOBAL_BOUNDS, SLIP_SCANNER_STAGE2_CONFIG } from '@/lib/tiers';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import type {
  Fixture,
  FixtureContext,
  H2HPanelData,
  MarketBoardEntry,
  MarketPrediction,
} from '@/types';
import {
  buildSlipCandidatesFromEvaluatedSlates,
  reconstructFootballEvalFromStoredBundle,
  type EvaluatedFootballSlateEntry,
} from './candidateBuilder';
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
  marketsContradictOnSameMatch,
  recomputeSlipSummaryFromToggles,
  RESPONSIBLE_GAMBLING_LINE,
} from './slipStage2Summary';
import { getFlaggedExplanationFixtureIds } from './storage';
import type { SlipBuildDiagnostics, SlipCalibrationTable, SlipCandidateLeg } from './types';

export interface AnalyzeConfirmedSlipOptions {
  fixturesOverride?: Fixture[];
  statsOverrideByFixtureId?: Record<string, FixtureStatisticalContext>;
  contextsOverrideByFixtureId?: Record<string, FixtureContext>;
  snapshotsByMatchId?: Record<string, StoredOddsSnapshot[]>;
  calibrationTableOverride?: SlipCalibrationTable;
  teamNewsEnabledOverride?: boolean;
  nowMs?: number;
  userTier?: 'free' | 'pro' | 'premium';
  isAdmin?: boolean;
  flaggedFixtureIdsOverride?: Set<string>;
}

const STARTED_STATUSES = new Set([
  'IN_PLAY',
  'PAUSED',
  'FINISHED',
  'AWARDED',
]);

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

function canPlanSeeTier(params: {
  userTier: 'free' | 'pro' | 'premium';
  isAdmin: boolean;
  tier: 'HIGH' | 'MEDIUM' | 'LOW';
}): boolean {
  if (params.isAdmin || params.userTier === 'premium') return true;
  if (params.userTier === 'pro') return params.tier === 'HIGH' || params.tier === 'MEDIUM';
  return params.tier === 'HIGH';
}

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
  if (u === 'DNB_HOME') return 'AH_HOME_P0';
  if (u === 'DNB_AWAY') return 'AH_AWAY_P0';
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

function parseNumericLineFromCode(code: string): number | undefined {
  const upper = code.trim().toUpperCase();
  if (upper.startsWith('AH_') || upper.startsWith('EH_')) {
    const isNeg = upper.includes('_M');
    const raw = upper.replace(/^(?:AH|EH)_(?:HOME|AWAY)_[MP]/, '').replace('_', '.');
    const val = Number(raw);
    return Number.isFinite(val) ? (isNeg ? -val : val) : undefined;
  }
  const m = upper.match(/_[OU](\d+)(?:_PUSH)?$/);
  if (m) {
    const digits = m[1];
    if (digits.length >= 2 && (digits.endsWith('5') || digits.endsWith('0'))) {
      const val = Number(`${digits.slice(0, -1)}.${digits.slice(-1)}`);
      return Number.isFinite(val) ? val : undefined;
    }
    const val = Number(digits);
    return Number.isFinite(val) ? val : undefined;
  }
  return undefined;
}

function parseBoardLine(entry: MarketBoardEntry): number | undefined {
  if (typeof entry.line === 'number' && Number.isFinite(entry.line)) {
    return entry.line;
  }
  return parseNumericLineFromCode(entry.marketCode || '');
}

const EXACT_EQUIVALENCE_GROUPS: string[][] = [
  ['DC_1X', 'AH_HOME_P0_5'],
  ['DC_X2', 'AH_AWAY_P0_5'],
  ['1X2_HOME', 'AH_HOME_M0_5'],
  ['1X2_AWAY', 'AH_AWAY_M0_5'],
  ['DNB_HOME', 'AH_HOME_P0', 'AH_HOME_M0'],
  ['DNB_AWAY', 'AH_AWAY_P0', 'AH_AWAY_M0'],
];

function isExactEquivalentMarket(codeA: string, codeB: string): boolean {
  const a = codeA.trim().toUpperCase();
  const b = codeB.trim().toUpperCase();
  if (a === b) return true;
  return EXACT_EQUIVALENCE_GROUPS.some((grp) => grp.includes(a) && grp.includes(b));
}

function isRedundantUnpricedHandicapRung(code: string): boolean {
  const u = code.trim().toUpperCase();
  if (!u.startsWith('AH_')) return false;
  return /(_P0_25|_P0_75|_P1_25|_P1|_M0_25|_M0_75|_M1_25|_M1)$/.test(u);
}

function getSaferSideRelation(params: {
  currentCode: string;
  currentLine?: number | null;
  candidateCode: string;
  candidateLine?: number | null;
}): { isSafer: boolean; lineDistance: number } {
  const cur = params.currentCode.trim().toUpperCase();
  const cand = params.candidateCode.trim().toUpperCase();
  const curLine = params.currentLine ?? parseNumericLineFromCode(cur);
  const candLine = params.candidateLine ?? parseNumericLineFromCode(cand);

  // Match total goals Over -> lower Over line
  if (cur.startsWith('TOTAL_GOALS_O') && cand.startsWith('TOTAL_GOALS_O')) {
    if (typeof curLine === 'number' && typeof candLine === 'number' && candLine < curLine) {
      return { isSafer: true, lineDistance: Math.abs(curLine - candLine) };
    }
  }
  // Match total goals Under -> higher Under line
  if (cur.startsWith('TOTAL_GOALS_U') && cand.startsWith('TOTAL_GOALS_U')) {
    if (typeof curLine === 'number' && typeof candLine === 'number' && candLine > curLine) {
      return { isSafer: true, lineDistance: Math.abs(candLine - curLine) };
    }
  }
  // Team goals Over -> lower Team goals Over line, or Match goals Over 0.5
  if (cur.startsWith('TEAM_GOALS_HOME_O')) {
    if (cand.startsWith('TEAM_GOALS_HOME_O') && typeof curLine === 'number' && typeof candLine === 'number' && candLine < curLine) {
      return { isSafer: true, lineDistance: Math.abs(curLine - candLine) };
    }
    if (cand === 'TOTAL_GOALS_O05') return { isSafer: true, lineDistance: 1.5 };
  }
  if (cur.startsWith('TEAM_GOALS_AWAY_O')) {
    if (cand.startsWith('TEAM_GOALS_AWAY_O') && typeof curLine === 'number' && typeof candLine === 'number' && candLine < curLine) {
      return { isSafer: true, lineDistance: Math.abs(curLine - candLine) };
    }
    if (cand === 'TOTAL_GOALS_O05') return { isSafer: true, lineDistance: 1.5 };
  }
  // Team goals Under -> higher Team goals Under line
  if (cur.startsWith('TEAM_GOALS_HOME_U') && cand.startsWith('TEAM_GOALS_HOME_U')) {
    if (typeof curLine === 'number' && typeof candLine === 'number' && candLine > curLine) {
      return { isSafer: true, lineDistance: Math.abs(candLine - curLine) };
    }
  }
  if (cur.startsWith('TEAM_GOALS_AWAY_U') && cand.startsWith('TEAM_GOALS_AWAY_U')) {
    if (typeof curLine === 'number' && typeof candLine === 'number' && candLine > curLine) {
      return { isSafer: true, lineDistance: Math.abs(candLine - curLine) };
    }
  }
  // First-half goals Over/Under
  if (cur.startsWith('FH_GOALS_O')) {
    if (cand.startsWith('FH_GOALS_O') && typeof curLine === 'number' && typeof candLine === 'number' && candLine < curLine) {
      return { isSafer: true, lineDistance: Math.abs(curLine - candLine) };
    }
    if (cand === 'TOTAL_GOALS_O05') return { isSafer: true, lineDistance: 1.5 };
  }
  if (cur.startsWith('FH_GOALS_U') && cand.startsWith('FH_GOALS_U')) {
    if (typeof curLine === 'number' && typeof candLine === 'number' && candLine > curLine) {
      return { isSafer: true, lineDistance: Math.abs(candLine - curLine) };
    }
  }
  // Corners Over -> lower line
  if ((cur.startsWith('CORNERS_O') || cur.startsWith('TOTAL_CORNERS_O')) && (cand.startsWith('CORNERS_O') || cand.startsWith('TOTAL_CORNERS_O'))) {
    if (typeof curLine === 'number' && typeof candLine === 'number' && candLine < curLine) {
      return { isSafer: true, lineDistance: Math.abs(curLine - candLine) };
    }
  }
  // Home Win / negative Home handicap -> Double chance 1X / DNB / positive Home handicap / Over 0.5
  if (cur === '1X2_HOME' || cur.startsWith('EH_HOME_M') || cur.startsWith('AH_HOME_M')) {
    if (cand === 'DC_1X' || cand === 'DNB_HOME' || cand === 'AH_HOME_P0' || cand === 'AH_HOME_P0_5' || cand === 'AH_HOME_P1_5') {
      return { isSafer: true, lineDistance: 1.0 };
    }
    if (cand === 'TOTAL_GOALS_O05' || cand === 'TEAM_GOALS_HOME_O05') {
      return { isSafer: true, lineDistance: 1.5 };
    }
  }
  // Away Win / negative Away handicap -> Double chance X2 / DNB / positive Away handicap / Over 0.5
  if (cur === '1X2_AWAY' || cur.startsWith('EH_AWAY_M') || cur.startsWith('AH_AWAY_M')) {
    if (cand === 'DC_X2' || cand === 'DNB_AWAY' || cand === 'AH_AWAY_P0' || cand === 'AH_AWAY_P0_5' || cand === 'AH_AWAY_P1_5') {
      return { isSafer: true, lineDistance: 1.0 };
    }
    if (cand === 'TOTAL_GOALS_O05' || cand === 'TEAM_GOALS_AWAY_O05') {
      return { isSafer: true, lineDistance: 1.5 };
    }
  }
  // Double chance 1X / DNB Home / positive Home AH -> +1.5 handicap or Over 0.5 goals
  if (cur === 'DC_1X' || cur === 'DNB_HOME' || cur.startsWith('AH_HOME_P')) {
    if (cand.startsWith('AH_HOME_P') && typeof candLine === 'number' && typeof curLine === 'number' && candLine > curLine) {
      return { isSafer: true, lineDistance: Math.abs(candLine - curLine) };
    }
    if (cur === 'DC_1X' && cand === 'AH_HOME_P1_5') {
      return { isSafer: true, lineDistance: 1.0 };
    }
    if (cand === 'TOTAL_GOALS_O05' || cand === 'TEAM_GOALS_HOME_O05') {
      return { isSafer: true, lineDistance: 1.5 };
    }
  }
  // Double chance X2 / DNB Away / positive Away AH -> +1.5 handicap or Over 0.5 goals
  if (cur === 'DC_X2' || cur === 'DNB_AWAY' || cur.startsWith('AH_AWAY_P')) {
    if (cand.startsWith('AH_AWAY_P') && typeof candLine === 'number' && typeof curLine === 'number' && candLine > curLine) {
      return { isSafer: true, lineDistance: Math.abs(candLine - curLine) };
    }
    if (cur === 'DC_X2' && cand === 'AH_AWAY_P1_5') {
      return { isSafer: true, lineDistance: 1.0 };
    }
    if (cand === 'TOTAL_GOALS_O05' || cand === 'TEAM_GOALS_AWAY_O05') {
      return { isSafer: true, lineDistance: 1.5 };
    }
  }
  // Double chance 12 -> Match goals Over 0.5
  if (cur === 'DC_12' && cand === 'TOTAL_GOALS_O05') {
    return { isSafer: true, lineDistance: 1.0 };
  }
  // BTTS Yes -> Match goals Over 1.5 or Over 0.5
  if (cur === 'BTTS_YES' && (cand === 'TOTAL_GOALS_O15' || cand === 'TOTAL_GOALS_O05')) {
    return { isSafer: true, lineDistance: cand === 'TOTAL_GOALS_O15' ? 1.0 : 2.0 };
  }
  // BTTS No -> Match goals Under 3.5 or Under 4.5
  if (cur === 'BTTS_NO' && (cand === 'TOTAL_GOALS_U35' || cand === 'TOTAL_GOALS_U45')) {
    return { isSafer: true, lineDistance: cand === 'TOTAL_GOALS_U35' ? 1.0 : 2.0 };
  }
  return { isSafer: false, lineDistance: 99 };
}

function selectBoardAlternatives(params: {
  fixture: Fixture;
  predictions: MarketPrediction[];
  currentMarketCode: string;
  currentSelection: string;
  currentLine: number | null;
  currentProb: number;
  slipOdds: number | null;
  isShortPrice: boolean;
  otherSlipMarketCodesOnSameFixture: string[];
  snapshots: StoredOddsSnapshot[];
  teamNewsPending: boolean;
  userTier: 'free' | 'pro' | 'premium';
  isAdmin: boolean;
  nowMs: number;
}): Stage2AlternativeSuggestion[] {
  const {
    fixture,
    predictions,
    currentMarketCode,
    currentSelection,
    currentLine,
    currentProb,
    slipOdds,
    isShortPrice,
    otherSlipMarketCodesOnSameFixture,
    snapshots,
    teamNewsPending,
    userTier,
    isAdmin,
    nowMs,
  } = params;
  const cfg = SLIP_SCANNER_STAGE2_CONFIG;

  const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
  const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
  const matchLabel = cleanDisplayText(`${homeClean} vs ${awayClean}`);
  const leagueClean = cleanDisplayText(fixture.competition?.name || 'Football');

  const candidates: Array<{
    pred: MarketPrediction;
    candCode: string;
    prob: number;
    baseRate: number;
    lift: number;
    tier: 'HIGH' | 'MEDIUM' | 'LOW';
    realQuote: { odds: number; bookmaker: string } | null;
    beProb: number | null;
    ev: number | null;
    isSaferSide: boolean;
    lineDistance: number;
    score: number;
  }> = [];

  for (const pred of predictions) {
    if (!pred || !pred.marketCode) continue;
    const candCode = normalizeCanonicalMarketCode(pred.marketCode) || pred.marketCode;
    if (candCode === currentMarketCode) continue;

    // Never suggest disabled markets (e.g. under bookings / CARDS_U*)
    if (isDisabledRecommendationMarket(pred)) continue;
    if (pred.abstainReason || pred.sanityTripwire || pred.h2hConflictDetected) continue;
    if (pred.isSpeculative || pred.marketCategory === 'goal_runs' || pred.optionType === 'goal_runs') {
      continue;
    }
    if (pred.marketCategory === 'multi_goals' && pred.isValidated === false) {
      continue;
    }

    // Never contradict or duplicate another active leg in the slip from the same match
    const contradictsSlip = otherSlipMarketCodesOnSameFixture.some(
      (otherCode) =>
        candCode === otherCode ||
        isExactEquivalentMarket(candCode, otherCode) ||
        marketsContradictOnSameMatch(candCode, otherCode)
    );
    if (contradictsSlip) continue;

    let tier: 'HIGH' | 'MEDIUM' | 'LOW' =
      pred.confidenceTier === 'HIGH'
        ? 'HIGH'
        : pred.confidenceTier === 'MEDIUM'
        ? 'MEDIUM'
        : 'LOW';
    if (teamNewsPending && tier === 'HIGH') {
      tier = 'MEDIUM';
    }
    if (!canPlanSeeTier({ userTier, isAdmin, tier })) {
      continue;
    }

    const prob = Number((pred.calibratedProbability ?? pred.modelProbability).toFixed(4));
    if (!Number.isFinite(prob) || prob < cfg.minProbability) continue;

    const baseRate =
      typeof pred.baselineProbability === 'number' && Number.isFinite(pred.baselineProbability)
        ? pred.baselineProbability
        : getMarketBaseline(candCode, fixture.competition.code, pred.line).baseRate;
    const lift =
      typeof pred.edgeOverBaseline === 'number' && Number.isFinite(pred.edgeOverBaseline)
        ? pred.edgeOverBaseline
        : Number((prob - baseRate).toFixed(4));

    const realQuote = findRealStoredQuoteForMarket({
      fixture,
      marketCode: candCode,
      snapshots,
      nowMs,
    });
    const hasRealPrice = realQuote !== null;

    if (!hasRealPrice && isExactEquivalentMarket(currentMarketCode, candCode)) {
      continue;
    }
    if (!hasRealPrice && isRedundantUnpricedHandicapRung(candCode)) {
      continue;
    }

    let beProb: number | null = null;
    let ev: number | null = null;
    if (realQuote) {
      beProb = Number((1 / realQuote.odds).toFixed(4));
      ev = computeLegEv(pred, prob, realQuote.odds);
      const aboveBreakEven =
        pred.handicapType === 'asian'
          ? prob > beProb + 1e-9 && ev !== null && ev > 0
          : prob > beProb + 1e-9 && (ev === null || ev > 0);
      if (!aboveBreakEven) {
        continue;
      }
    }

    const saferRel = getSaferSideRelation({
      currentCode: currentMarketCode,
      currentLine,
      candidateCode: candCode,
      candidateLine: pred.line ?? null,
    });

    const isRecommended =
      pred.qualificationStatus === 'QUALIFIED_PROBABILITY' ||
      pred.qualificationStatus === 'QUALIFIED_VALUE';
    const isBetterProb = prob > currentProb + 0.005;
    const isPositivePricedPick = hasRealPrice && (ev ?? 0) > 0 && prob >= cfg.keepMinProbability;

    const qualifiesNormal =
      isRecommended && lift >= cfg.changeMinAltLift && (isBetterProb || isPositivePricedPick || saferRel.isSafer);
    const qualifiesSaferSide =
      isShortPrice && saferRel.isSafer && prob > currentProb + 0.01 && lift > 0.005;
    const qualifiesPricedEv =
      hasRealPrice && beProb !== null && prob > beProb + 1e-9 && (ev === null || ev > 0) && lift >= -0.02;

    if (!qualifiesNormal && !qualifiesSaferSide && !qualifiesPricedEv) {
      continue;
    }

    const isSaferSide = saferRel.isSafer && (isShortPrice || prob > currentProb + 0.02);
    const oddsDistancePenalty =
      realQuote && slipOdds
        ? Math.abs(Math.log(realQuote.odds / slipOdds)) * 6
        : 0;

    const score =
      (tier === 'HIGH' ? 24 : tier === 'MEDIUM' ? 12 : 0) +
      (pred.isTopPick ? 12 : 0) +
      (isRecommended ? 10 : 0) +
      (saferRel.isSafer ? (saferRel.lineDistance <= 1 ? 14 : 8) : 0) +
      (ev !== null ? Math.min(0.25, ev) * 50 : 0) +
      lift * 60 +
      (prob - currentProb) * 25 -
      oddsDistancePenalty;

    candidates.push({
      pred,
      candCode,
      prob,
      baseRate,
      lift,
      tier,
      realQuote,
      beProb,
      ev,
      isSaferSide,
      lineDistance: saferRel.lineDistance,
      score,
    });
  }

  if (candidates.length === 0) return [];

  // Priced +EV picks ALWAYS rank ahead of probability-only unpriced picks
  candidates.sort((a, b) => {
    const pricedDiff = (b.realQuote ? 1 : 0) - (a.realQuote ? 1 : 0);
    if (pricedDiff !== 0) return pricedDiff;
    if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
    if (Math.abs(b.prob - a.prob) > 0.0005) return b.prob - a.prob;
    return b.lift - a.lift;
  });

  const seenCodes = new Set<string>();
  const results: Stage2AlternativeSuggestion[] = [];

  for (const item of candidates) {
    if (seenCodes.has(item.candCode)) continue;
    if (
      !item.realQuote &&
      results.some((r) => !r.hasRealPrice && isExactEquivalentMarket(r.marketCode, item.candCode))
    ) {
      continue;
    }
    seenCodes.add(item.candCode);

    const scopedSelection = formatSlipScopedSelectionLabel({
      marketCode: item.candCode,
      homeTeam: homeClean,
      awayTeam: awayClean,
      line: item.pred.line,
      selection: item.pred.selection,
      canonicalLabel: item.pred.marketName,
    });

    const hasRealPrice = item.realQuote !== null;
    const finalOdds = item.realQuote ? item.realQuote.odds : null;
    const breakEvenOdds = hasRealPrice
      ? Math.max(1.02, roundOdds(1 / Math.max(0.05, item.prob)))
      : null;

    let reason: string;
    if (item.isSaferSide) {
      if (hasRealPrice && finalOdds !== null && item.beProb !== null) {
        reason = cleanDisplayText(
          `Safer line than ${currentSelection}: ${formatPct(item.prob)} model vs ${formatPct(
            item.beProb
          )} needed at ${finalOdds.toFixed(2)}, odds will drop.`
        );
      } else {
        reason = cleanDisplayText(
          `Safer line than ${currentSelection} at ${formatPct(
            item.prob
          )} model, odds will drop. Probability only, no price.`
        );
      }
    } else if (hasRealPrice && finalOdds !== null && item.beProb !== null) {
      const evClause =
        item.ev !== null ? ` (${formatSignedPct(item.ev)} return vs price)` : '';
      reason = cleanDisplayText(
        `${formatPct(item.prob)} model vs ${formatPct(
          item.beProb
        )} needed at ${finalOdds.toFixed(2)}${evClause}.`
      );
    } else {
      reason = cleanDisplayText(
        `${formatPct(item.prob)} model (${formatSignedPct(
          item.lift
        )} vs league base rate). Probability only, no price.`
      );
    }

    results.push({
      kind: 'same_match',
      fixtureId: fixture.id,
      matchLabel,
      homeTeam: homeClean,
      awayTeam: awayClean,
      league: leagueClean,
      competitionId: fixture.competitionId,
      competitionCode: fixture.competition.code,
      kickoffTime: fixture.kickoffTime,
      marketCode: item.candCode,
      marketFamily: item.pred.marketFamily || item.pred.marketCategory || 'unknown',
      marketName: cleanDisplayText(item.pred.marketName || scopedSelection),
      selection: scopedSelection,
      line: item.pred.line ?? null,
      calibratedProbability: Number(item.prob.toFixed(4)),
      baseRate: Number(item.baseRate.toFixed(4)),
      lift: Number(item.lift.toFixed(4)),
      tier: item.tier,
      hasRealPrice,
      odds: finalOdds,
      oddsSource: hasRealPrice ? 'real_bookmaker' : 'probability_only',
      priceLabel: hasRealPrice
        ? cleanDisplayText(item.realQuote!.bookmaker)
        : 'probability only, no price',
      breakEvenOdds,
      breakEvenProbability: item.beProb,
      ev: hasRealPrice ? item.ev : null,
      probGain: Number((item.prob - currentProb).toFixed(4)),
      reason,
      isSaferSide: item.isSaferSide,
    });

    if (results.length >= 3) break;
  }

  return results;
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

function resolveStoredBoardTier(params: {
  entry: MarketBoardEntry;
  bundle?: StoredFootballPickBundle;
  prob: number;
  lift: number;
  dataQualityScore: number;
  stats: FixtureStatisticalContext;
}): 'HIGH' | 'MEDIUM' | 'LOW' {
  const { entry, bundle, prob, lift, dataQualityScore, stats } = params;
  if (entry.confidenceTier === 'HIGH' || entry.confidenceTier === 'MEDIUM' || entry.confidenceTier === 'LOW') {
    return entry.confidenceTier;
  }
  const expl = bundle?.writtenExplanation;
  const storedTop = expl?.reasoning?.topPick;
  if (storedTop?.marketCode === entry.marketCode && storedTop.confidenceTier) {
    if (storedTop.confidenceTier === 'HIGH' || storedTop.confidenceTier === 'MEDIUM' || storedTop.confidenceTier === 'LOW') {
      return storedTop.confidenceTier;
    }
  }
  const matchedAlt = expl?.alternates?.find((a) => a.marketCode === entry.marketCode);
  if (matchedAlt?.confidenceTier) {
    return matchedAlt.confidenceTier;
  }

  const topReasonLower = String(storedTop?.confidenceReason || '').toLowerCase();
  const structuralLow =
    (storedTop?.confidenceTier === 'LOW' || expl?.confidenceTier === 'LOW') &&
    (topReasonLower.includes('limited history') ||
      topReasonLower.includes('data coverage') ||
      topReasonLower.includes('uncertainty cap') ||
      topReasonLower.includes('active match risk flags') ||
      topReasonLower.includes('active risk flags'));
  const uncertainty = typeof stats.uncertaintyScore === 'number' ? stats.uncertaintyScore : 0.05;
  if (structuralLow || uncertainty > 0.085 || dataQualityScore < 0.65) {
    return 'LOW';
  }
  return prob >= 0.72 && lift >= 0.04 ? 'HIGH' : prob >= 0.6 && lift >= 0.02 ? 'MEDIUM' : 'LOW';
}

function boardEntryToCandidatePrediction(params: {
  entry: MarketBoardEntry;
  fixture: Fixture;
  bundle?: StoredFootballPickBundle;
  dataQualityScore: number;
  h2hConflictDetected: boolean;
  stats: FixtureStatisticalContext;
}): MarketPrediction | null {
  const { entry, fixture, bundle, dataQualityScore, h2hConflictDetected, stats } = params;
  if (typeof entry.calibratedProbability !== 'number' || !Number.isFinite(entry.calibratedProbability)) {
    return null;
  }
  const prob = entry.calibratedProbability;
  const line = parseBoardLine(entry);
  const base = getMarketBaseline(entry.marketCode, fixture.competition.code, line).baseRate;
  const lift = prob - base;
  const tier = resolveStoredBoardTier({
    entry,
    bundle,
    prob,
    lift,
    dataQualityScore,
    stats,
  });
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

  const reasonNotRec = String(entry.reasonNotRecommended || '').toLowerCase();
  const abstainReason =
    reasonNotRec === 'not enough history'
      ? 'Insufficient history'
      : reasonNotRec === 'no data for this market'
      ? 'No data for this market'
      : reasonNotRec === 'disabled by policy'
      ? 'Disabled by policy'
      : undefined;

  const isGoalRuns = entry.optionType === 'goal_runs' || entry.marketCategory === 'goal_runs';
  const isValidated =
    typeof entry.isValidated === 'boolean' ? entry.isValidated : !isGoalRuns || Boolean(entry.recommended);

  return {
    id: `${fixture.id}_${entry.marketCode}`,
    fixtureId: fixture.id,
    marketCode: entry.marketCode,
    optionType: entry.optionType as any,
    marketCategory: entry.marketCategory as any,
    marketFamily: entry.marketCategory || 'unknown',
    marketName: entry.marketName,
    marketScope: entry.marketScope,
    selection: entry.selection,
    line,
    handicapType: entry.marketCode.startsWith('AH_')
      ? 'asian'
      : entry.marketCode.startsWith('EH_')
      ? 'european'
      : undefined,
    period: entry.marketCode.startsWith('FH_') ? 'FIRST_HALF' : 'REGULAR_TIME',
    modelProbability: prob,
    calibratedProbability: prob,
    baselineProbability: base,
    edgeOverBaseline: lift,
    modelConfidence: tier === 'MEDIUM' ? 'MODERATE' : tier,
    confidenceTier: tier,
    qualificationStatus: entry.recommended
      ? 'QUALIFIED_PROBABILITY'
      : reasonNotRec === 'disabled by policy'
      ? 'NO_RECOMMENDATION'
      : 'UNQUALIFIED_MARGINAL',
    rankingScore: Math.round(prob * 100),
    isTopPick: Boolean(entry.isTopPick),
    isSpeculative: Boolean(entry.isExperimental),
    isValidated,
    settlementStatus: 'PENDING',
    evidenceTier: tier === 'HIGH' ? 'Tier 1' : 'Tier 2',
    dataQualityScore,
    uncertaintySpread,
    settlementRule: '',
    isProbabilityBasedAnalysis: true,
    stateTags: [],
    lineupStatus: stats.lineupConfirmed ? 'confirmed' : 'pre-lineup',
    topFactorContributions: [],
    h2hConflictDetected,
    abstainReason,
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
    fixtureId: fixture?.id ?? leg.matchedFixtureId ?? null,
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
    sameMatchAlternatives: [],
    sameMatchNoBetterReason: null,
    replacementLegs: [],
    replacementEmptyReason: null,
    riskFlags: [],
  };
}

async function buildOtherFixtureCandidatesForDays(params: {
  dayIsos: string[];
  nowMs: number;
  userTier: 'free' | 'pro' | 'premium';
  isAdmin: boolean;
  options: AnalyzeConfirmedSlipOptions;
}): Promise<Map<string, { candidates: SlipCandidateLeg[]; diagnostics: SlipBuildDiagnostics; upcomingCount: number }>> {
  const result = new Map<
    string,
    { candidates: SlipCandidateLeg[]; diagnostics: SlipBuildDiagnostics; upcomingCount: number }
  >();
  const uniqueDays = Array.from(new Set(params.dayIsos.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))));
  if (uniqueDays.length === 0) return result;

  const { nowMs, userTier, isAdmin, options } = params;
  const bestPriceComparison = userTier === 'premium' || isAdmin;
  const nowIso = new Date(nowMs).toISOString();

  let upcomingFootball: Fixture[] = [];
  let flaggedFixtureIds: Set<string> = options.flaggedFixtureIdsOverride ?? new Set<string>();

  if (Array.isArray(options.fixturesOverride)) {
    const daySet = new Set(uniqueDays);
    upcomingFootball = options.fixturesOverride.filter((f) => {
      if (f.sport === 'basketball') return false;
      if (NON_UPCOMING_STATUSES.has(String(f.status || '').toUpperCase())) return false;
      const kMs = Date.parse(f.kickoffTime);
      if (!Number.isFinite(kMs) || kMs <= nowMs) return false;
      return daySet.has(f.kickoffTime.slice(0, 10));
    });
  } else if (isSupabaseConfigured && supabase) {
    const sortedDays = [...uniqueDays].sort();
    const minIso = `${sortedDays[0]}T00:00:00.000Z`;
    const lastDayMs = Date.parse(`${sortedDays[sortedDays.length - 1]}T00:00:00.000Z`) + 86_400_000;
    const maxIso = new Date(lastDayMs).toISOString();

    const [flagged, dbRes] = await Promise.all([
      options.flaggedFixtureIdsOverride
        ? Promise.resolve(options.flaggedFixtureIdsOverride)
        : getFlaggedExplanationFixtureIds().catch(() => new Set<string>()),
      supabase
        .from('fixtures')
        .select(
          'id, provider_id, competition_id, competition_code, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, venue, referee, source, updated_at, payload_json'
        )
        .neq('competition_id', 'comp_nba')
        .gte('kickoff_time', minIso)
        .lt('kickoff_time', maxIso)
        .gt('kickoff_time', nowIso)
        .in('status', ['TIMED', 'SCHEDULED'])
        .order('kickoff_time', { ascending: true })
        .limit(250),
    ]);
    flaggedFixtureIds = flagged;
    const daySet = new Set(uniqueDays);
    for (const row of dbRes.data || []) {
      const mapped = mapDbRowToFixture(row);
      if (!mapped || mapped.sport === 'basketball') continue;
      if (NON_UPCOMING_STATUSES.has(String(mapped.status || '').toUpperCase())) continue;
      const kMs = Date.parse(mapped.kickoffTime);
      if (!Number.isFinite(kMs) || kMs <= nowMs) continue;
      if (!daySet.has(mapped.kickoffTime.slice(0, 10))) continue;
      upcomingFootball.push(mapped);
    }
  }

  const footballEntries: EvaluatedFootballSlateEntry[] = [];
  if (upcomingFootball.length > 0) {
    if (Array.isArray(options.fixturesOverride)) {
      for (const fixture of upcomingFootball) {
        const stats = options.statsOverrideByFixtureId?.[fixture.id] ?? fixture.serverStats ?? getFixtureStatistics(fixture);
        const context =
          options.contextsOverrideByFixtureId?.[fixture.id] ?? buildFixtureContextFromStats(fixture, stats);
        const evalResult = evaluateFixtureMarkets(context);
        const snapshots = options.snapshotsByMatchId?.[fixture.id] || [];
        footballEntries.push({
          fixture,
          context,
          evalResult,
          snapshots,
          isModeratedOut: false,
        });
      }
    } else {
      const fixtureIds = upcomingFootball.map((f) => f.id);
      const [pickBundles, quotesByMatch] = await Promise.all([
        loadStoredFootballPicksBatch(fixtureIds).catch(() => new Map<string, StoredFootballPickBundle>()),
        options.snapshotsByMatchId
          ? Promise.resolve(options.snapshotsByMatchId)
          : matchesStore.getBookmakerQuotesForMatches(fixtureIds).catch(() => ({} as Record<string, StoredOddsSnapshot[]>)),
        matchesStore.preloadForFixtures(upcomingFootball).catch(() => undefined),
      ]);

      for (const fixture of upcomingFootball) {
        const bundle = pickBundles.get(fixture.id);
        const isModeratedOut = Boolean(bundle?.isHidden || bundle?.voidedReason);
        const snapshots = quotesByMatch[fixture.id] || [];
        const stats = bundle?.serverStats || fixture.serverStats || getFixtureStatistics(fixture);
        const context = buildFixtureContextFromStats(fixture, stats);
        const evalResult =
          (bundle ? reconstructFootballEvalFromStoredBundle(fixture, context, bundle) : null) ??
          evaluateFixtureMarkets(context);
        footballEntries.push({
          fixture,
          context,
          evalResult,
          snapshots,
          isModeratedOut,
        });
      }
    }
  }

  for (const dayIso of uniqueDays) {
    const dayEntries = footballEntries.filter((e) => e.fixture.kickoffTime.slice(0, 10) === dayIso);
    const built = buildSlipCandidatesFromEvaluatedSlates({
      input: {
        day: 'today',
        sport: 'football',
        competitionIds: [],
        markets: [],
        oddsBasis: 'real',
        bestPriceComparison,
        maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
        nowMs,
      },
      footballEntries: dayEntries,
      basketballEntries: [],
      flaggedFixtureIds,
      skipDayFilter: true,
    });
    result.set(dayIso, {
      candidates: built.candidates,
      diagnostics: built.diagnostics,
      upcomingCount: dayEntries.length,
    });
  }

  return result;
}

function selectOtherFixtureReplacements(params: {
  leg: Stage2LegAnalysis;
  daySlate:
    | { candidates: SlipCandidateLeg[]; diagnostics: SlipBuildDiagnostics; upcomingCount: number }
    | undefined;
  slipFixtureIds: Set<string>;
  userTier: 'free' | 'pro' | 'premium';
  isAdmin: boolean;
}): {
  legs: Stage2AlternativeSuggestion[];
  emptyReason: string | null;
} {
  const { leg, daySlate, slipFixtureIds, userTier, isAdmin } = params;
  const cfg = SLIP_SCANNER_STAGE2_CONFIG;

  if (!daySlate || daySlate.upcomingCount === 0) {
    return {
      legs: [],
      emptyReason: 'No other upcoming fixtures are scheduled on this matchday.',
    };
  }

  const targetOdds = leg.slipOdds && leg.slipOdds > 1.01 ? leg.slipOdds : 1.35;
  const bestByMatch = new Map<
    string,
    { cand: SlipCandidateLeg; beProb: number; ev: number | null; score: number }
  >();

  for (const cand of daySlate.candidates) {
    if (slipFixtureIds.has(cand.matchId)) continue;
    if (cand.confidenceTier !== 'HIGH' && cand.confidenceTier !== 'MEDIUM') continue;
    if (!canPlanSeeTier({ userTier, isAdmin, tier: cand.confidenceTier })) continue;
    if (cand.oddsSourceType !== 'real_bookmaker') continue;
    if (!Number.isFinite(cand.decimalOdds) || cand.decimalOdds <= 1.01) continue;

    const prob = cand.calibratedProbability;
    if (!Number.isFinite(prob) || prob < cfg.minProbability) continue;
    const beProb = Number((1 / cand.decimalOdds).toFixed(4));
    const ev =
      typeof cand.expectedValue === 'number' && Number.isFinite(cand.expectedValue)
        ? cand.expectedValue
        : Number((prob * cand.decimalOdds - 1).toFixed(4));
    if (prob <= beProb + 1e-9 || ev <= 0) continue;

    const relOddsDiff = Math.abs(Math.log(cand.decimalOdds / targetOdds));
    const score =
      -relOddsDiff * 40 +
      (cand.confidenceTier === 'HIGH' ? 12 : 6) +
      Math.min(0.25, ev) * 35 +
      (cand.isTopPick ? 4 : 0);

    const existing = bestByMatch.get(cand.matchId);
    if (!existing || score > existing.score) {
      bestByMatch.set(cand.matchId, { cand, beProb, ev, score });
    }
  }

  const ranked = Array.from(bestByMatch.values()).sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, 3);

  if (top.length === 0) {
    const d = daySlate.diagnostics;
    let emptyReason: string;
    if (d.realPricedMatches === 0 && d.rejectedStalePrices > 0) {
      emptyReason = 'No other upcoming matches on this day have fresh bookmaker prices within the last 3 hours.';
    } else if (d.realPricedMatches === 0) {
      emptyReason = 'No other upcoming matches on this day have stored bookmaker prices yet.';
    } else {
      emptyReason =
        'No other upcoming matches on this day met High or Medium confidence with a qualifying stored price.';
    }
    return { legs: [], emptyReason: cleanDisplayText(emptyReason) };
  }

  const baseProb = leg.calibratedProbability ?? 0;
  const legs: Stage2AlternativeSuggestion[] = top.map(({ cand, beProb, ev }) => {
    const roundedOdds = roundOdds(cand.decimalOdds);
    const baseRate = getMarketBaseline(cand.marketCode, cand.competitionCode, cand.line ?? undefined).baseRate;
    const lift = Number((cand.calibratedProbability - baseRate).toFixed(4));
    const bookmakerClean = cleanDisplayText(cand.bookmakerName || 'Bookmaker');
    return {
      kind: 'other_fixture',
      fixtureId: cand.matchId,
      matchLabel: cleanDisplayText(cand.matchLabel),
      homeTeam: cleanDisplayText(cand.homeTeamName),
      awayTeam: cleanDisplayText(cand.awayTeamName),
      league: cleanDisplayText(cand.competitionName),
      competitionId: cand.competitionId,
      competitionCode: cleanDisplayText(cand.competitionCode),
      kickoffTime: cand.kickoffTime,
      marketCode: cand.marketCode,
      marketFamily: cand.marketGroup,
      marketName: cleanDisplayText(cand.marketName),
      selection: cleanDisplayText(cand.selection),
      line: cand.line,
      calibratedProbability: Number(cand.calibratedProbability.toFixed(4)),
      baseRate: Number(baseRate.toFixed(4)),
      lift,
      tier: cand.confidenceTier,
      hasRealPrice: true,
      odds: roundedOdds,
      oddsSource: 'real_bookmaker',
      priceLabel: bookmakerClean,
      breakEvenOdds: Math.max(1.02, roundOdds(1 / Math.max(0.05, cand.calibratedProbability))),
      breakEvenProbability: beProb,
      ev: ev !== null ? Number(ev.toFixed(4)) : null,
      probGain: Number((cand.calibratedProbability - baseProb).toFixed(4)),
      reason: cleanDisplayText(
        `${formatPct(cand.calibratedProbability)} model vs ${formatPct(
          beProb
        )} needed at ${roundedOdds.toFixed(2)} (${bookmakerClean}).`
      ),
    };
  });

  return { legs, emptyReason: null };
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
  const userTier = opts.userTier ?? 'premium';
  const isAdmin = opts.isAdmin ?? false;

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
  const slipFixtureIds = new Set<string>(matchedIds);

  // Build lookup of other mapped active market codes per fixture on this slip (for contradiction checks)
  const slipMarketCodesByFixtureId = new Map<string, Array<{ legId: string; marketCode: string }>>();
  for (const l of normalizedLegs) {
    if (!l.matchedFixtureId || l.marketStatus === 'unsupported' || l.marketStatus === 'unmapped') continue;
    const code = normalizeCanonicalMarketCode(l.marketCode);
    if (!code) continue;
    if (
      isDisabledRecommendationMarket({
        marketCode: code,
        marketFamily: l.marketFamily,
        marketName: l.rawMarketText,
        selection: l.selection,
      })
    ) {
      continue;
    }
    const arr = slipMarketCodesByFixtureId.get(l.matchedFixtureId) || [];
    arr.push({ legId: l.id, marketCode: code });
    slipMarketCodesByFixtureId.set(l.matchedFixtureId, arr);
  }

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
              bundle,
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
        fixtureId: fixture.id,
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
        sameMatchAlternatives: [],
        sameMatchNoBetterReason: cleanDisplayText('Match already started or finished.'),
        replacementLegs: [],
        replacementEmptyReason: null,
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
        fixtureId: fixture.id,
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
        sameMatchAlternatives: [],
        sameMatchNoBetterReason: cleanDisplayText('Recent match data is out of date.'),
        replacementLegs: [],
        replacementEmptyReason: null,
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

    const withinUncertaintyBand =
      priceDiff !== null && Math.abs(priceDiff) <= uncertaintyBand + 1e-9;

    const finalSelection = formatSlipScopedSelectionLabel({
      marketCode: canonicalCode,
      homeTeam: homeClean,
      awayTeam: awayClean,
      line: matchedPred.line ?? leg.line,
      rawMarketText: leg.rawMarketText,
      selection: leg.selection,
      canonicalLabel: leg.canonicalLabel,
    });

    const snapshots = snapshotsByMatchId[fixture.id] || [];
    const sameFixtureCount = (slipMarketCodesByFixtureId.get(fixture.id) || []).length;
    const isCorrelatedLeg = sameFixtureCount > 1;
    const deviggedLeg =
      slipOdds !== null && slipOdds > 1.01 ? demarginOdds(slipOdds) : null;
    const marketAware = buildMarketAwareSlipLegVerdict({
      slipOdds,
      modelProbability: calibratedProbability,
      demarginedMarketProbability:
        typeof matchedPred.impliedProbability === 'number' &&
        matchedPred.impliedProbability > 0.01 &&
        matchedPred.impliedProbability < 0.99
          ? matchedPred.impliedProbability
          : deviggedLeg?.demargined ?? null,
      isCorrelated: isCorrelatedLeg,
      totalSlipLegs: params.legs.length,
      alreadyStarted,
      isThinHistory,
    });

    let verdict: SlipLegVerdict = marketAware.verdict;
    let verdictLabel = marketAware.verdictLabel;
    let reason = cleanDisplayText(marketAware.shortReason);

    if (removeReasonCodes.includes('already_started')) {
      verdict = 'REMOVE';
      verdictLabel = 'Remove';
      reason = cleanDisplayText(`Match has already started or finished (${fixture.status}).`);
    } else if (slipOdds === null) {
      // Unpriced leg: rely on model estimate clearly labelled
      if (removeReasonCodes.includes('below_min_probability')) {
        verdict = 'REMOVE';
        verdictLabel = 'Remove';
        reason = cleanDisplayText(
          `Model estimate ${formatPct(calibratedProbability)}, no market price (below ${formatPct(
            cfg.minProbability
          )} minimum).`
        );
      } else if (removeReasonCodes.includes('thin_history')) {
        verdict = 'CHANGE';
        verdictLabel = 'Thin data';
        reason = cleanDisplayText(
          `Model estimate ${formatPct(calibratedProbability)}, no market price. Only ${effectiveSampleCount} recent matches stored.`
        );
      } else if (removeReasonCodes.includes('h2h_conflict')) {
        verdict = 'CHANGE';
        verdictLabel = 'Risky';
        reason = cleanDisplayText(
          `Model estimate ${formatPct(calibratedProbability)}, no market price. ${
            matchedPred.h2hConflictReason || 'Signals disagree on head to head record.'
          }`
        );
      } else if (calibratedProbability >= cfg.keepMinProbability && lift >= cfg.keepMinLift) {
        verdict = 'KEEP';
        verdictLabel = 'Keep';
        reason = cleanDisplayText(
          `Model estimate ${formatPct(calibratedProbability)}, no market price (${formatSignedPct(
            lift
          )} vs ${formatPct(baseRate)} league base rate).`
        );
      } else {
        verdict = 'REMOVE';
        verdictLabel = 'Remove';
        removeReasonCodes.push('low_lift');
        reason = cleanDisplayText(
          `Model estimate ${formatPct(calibratedProbability)}, no market price (${formatSignedPct(
            lift
          )} vs ${formatPct(baseRate)} league average).`
        );
      }
    } else if (removeReasonCodes.includes('h2h_conflict') && verdict === 'KEEP') {
      verdict = 'CHANGE';
      verdictLabel = 'Risky';
      reason = cleanDisplayText(
        `${marketAware.shortReason} Signals disagree on head to head record.`
      );
    }

    let sameMatchAlternatives: Stage2AlternativeSuggestion[] = [];
    let sameMatchNoBetterReason: string | null = null;
    if ((verdict === 'CHANGE' || verdict === 'REMOVE') && !alreadyStarted && !isThinHistory) {
      const otherCodes = (slipMarketCodesByFixtureId.get(fixture.id) || [])
        .filter((x) => x.legId !== leg.id)
        .map((x) => x.marketCode);
      const isShortPrice =
        (slipOdds !== null && slipOdds <= 1.3) ||
        withinUncertaintyBand ||
        removeReasonCodes.includes('negative_ev') ||
        removeReasonCodes.includes('below_min_probability') ||
        calibratedProbability >= 0.7;

      sameMatchAlternatives = selectBoardAlternatives({
        fixture,
        predictions: evalPredictions,
        currentMarketCode: canonicalCode,
        currentSelection: finalSelection,
        currentLine: matchedPred.line ?? leg.line ?? null,
        currentProb: calibratedProbability,
        slipOdds,
        isShortPrice,
        otherSlipMarketCodesOnSameFixture: otherCodes,
        snapshots,
        teamNewsPending,
        userTier,
        isAdmin,
        nowMs,
      });
      if (sameMatchAlternatives.length === 0) {
        sameMatchNoBetterReason = cleanDisplayText(
          'No other stored market on this match had a better risk reward profile within your plan.'
        );
      }
    } else if (verdict === 'CHANGE' || verdict === 'REMOVE') {
      sameMatchNoBetterReason = cleanDisplayText(
        alreadyStarted
          ? 'Match already started or finished.'
          : 'Early season thin history limits alternatives on this match.'
      );
    }

    const firstRealAlt = sameMatchAlternatives.find((a) => a.hasRealPrice) ?? null;

    analysedLegs.push({
      legId: leg.id,
      index: idx,
      fixtureId: fixture.id,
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
      verdictLabel,
      reason,
      removeReasonCodes,
      alreadyStarted,
      isUnsupportedOrUncovered: false,
      abstained: false,
      calibratedProbability,
      marketImpliedProbability: deviggedLeg ? Number(deviggedLeg.rawImplied.toFixed(4)) : null,
      marketDemarginedProbability: deviggedLeg ? Number(deviggedLeg.demargined.toFixed(4)) : null,
      probabilitySourceLabel:
        slipOdds !== null
          ? 'Market probability (model second opinion shown)'
          : 'Model estimate, no market price',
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
      alternative: firstRealAlt,
      sameMatchAlternatives,
      sameMatchNoBetterReason,
      replacementLegs: [],
      replacementEmptyReason: null,
      riskFlags: riskFlags.map((f) => cleanDisplayText(f)),
    });
  }

  // Populate cross-fixture same-day replacement suggestions for flagged legs with no same-match alternative
  const flaggedNeedReplacement = analysedLegs.filter(
    (l) => (l.verdict === 'CHANGE' || l.verdict === 'REMOVE') && l.sameMatchAlternatives.length === 0
  );
  if (flaggedNeedReplacement.length > 0) {
    const neededDays = flaggedNeedReplacement
      .map((l) => (l.kickoffTime ? String(l.kickoffTime).slice(0, 10) : ''))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    const slatesByDay = await buildOtherFixtureCandidatesForDays({
      dayIsos: neededDays,
      nowMs,
      userTier,
      isAdmin,
      options: opts,
    });

    for (const leg of flaggedNeedReplacement) {
      const dayIso = leg.kickoffTime ? String(leg.kickoffTime).slice(0, 10) : '';
      const daySlate = dayIso ? slatesByDay.get(dayIso) : undefined;
      const rep = selectOtherFixtureReplacements({
        leg,
        daySlate,
        slipFixtureIds,
        userTier,
        isAdmin,
      });
      leg.replacementLegs = rep.legs;
      leg.replacementEmptyReason = rep.emptyReason;
    }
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
    subtitle: 'Drops Remove legs and swaps Change legs to stronger market board options',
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
