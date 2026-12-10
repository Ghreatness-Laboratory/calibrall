// ============================================================================
// SLIP BUILDER VERIFICATION & BENCHMARK SUITE
// Runs against BOTH the real local DB slate AND isolated unit/benchmark cases.
// ============================================================================

import assert from 'node:assert/strict';
import {
  getMaxLegsForTargetOdds,
  getSlipBuilderTierPolicy,
} from '../lib/tiers';
import {
  loadAndBuildSlipCandidates,
  buildSlipCandidatesFromEvaluatedSlates,
  EvaluatedFootballSlateEntry,
} from '../lib/slips/candidateBuilder';
import {
  addBoldLegToSlip,
  buildBoldCandidatesPool,
  makeSlipSafer,
  pushSlipOddsUp,
  removeBoldLegsFromSlip,
  searchSlips,
  searchSlipsWithStats,
  validateSlipAgainstFilters,
} from '../lib/slips/slipSearch';
import { getSlipCalibrationTable } from '../lib/slips/slipCalibration';
import { computeCalibratedSlipProbabilityFromRows } from '../lib/slips/slipProbability';
import {
  computeDailyBestSettlementFromLegs,
  computeSlipSettlementFromLegs,
  ensureDailyBestListSaved,
  getDailySlipRecordSummary,
  recordBuiltSlip,
  saveBand150SlipsToRecord,
  settleDailyRecordSlips,
  settleSingleLeg,
  trackSlipInRecord,
  buildSlipBandRecordCards,
} from '../lib/slips/dailySlipRecord';
import {
  buildDailyBestFromCandidates,
  DAILY_BEST_BACKTEST_SUMMARY,
  DAILY_BEST_DEFAULT_N,
} from '../lib/slips/dailyBest';
import {
  readDailySlipCandidates,
  upsertDailySlipCandidates,
} from '../lib/slips/storage';
import {
  buildControlSlipForCandidatePool,
  evaluateSlipAbComparison,
  getGateStatusForTargetOdds,
  type SlipAbStoredPairRow,
} from '../lib/slips/slipAbEvaluation';
import { getLocalDatabase } from '../lib/supabase/client';
import type {
  Competition,
  Fixture,
  FixtureContext,
  MarketPrediction,
} from '../types';
import type { EvaluatedFixtureResult } from '../lib/prediction/marketSelection';
import type { StoredOddsSnapshot } from '../lib/data/matchesStore';
import type { DailySlipLegRecord, SlipCandidateLeg } from '../lib/slips/types';

function assertCleanText(text: string, label: string) {
  assert.ok(!text.includes('-'), `[${label}] unexpected hyphen in: "${text}"`);
  assert.ok(!text.includes('_'), `[${label}] unexpected underscore in: "${text}"`);
}

function makeComp(id: string, code: string, name: string, country: string): Competition {
  return {
    id,
    code,
    name,
    country,
    sport: 'football',
    emblemUrl: '',
    tier: 1,
    avgGoalsPerGame: 2.75,
    avgCornersPerGame: 10.1,
    avgCardsPerGame: 4.1,
    isActive: true,
  };
}

function makeFixture(params: {
  id: string;
  homeName: string;
  awayName: string;
  comp: Competition;
  kickoffTime: string;
  status?: Fixture['status'];
  insufficientData?: boolean;
}): Fixture {
  return {
    id: params.id,
    providerId: params.id,
    providerName: 'Test Fixture',
    source: 'test_slip_builder',
    isDemo: false,
    competitionId: params.comp.id,
    competition: params.comp,
    seasonYear: '2026/2027',
    homeTeam: {
      id: `team_h_${params.id}`,
      name: params.homeName,
      shortName: params.homeName,
      tla: params.homeName.slice(0, 3).toUpperCase(),
      crestUrl: '',
      storedMatchCount: 24,
    },
    awayTeam: {
      id: `team_a_${params.id}`,
      name: params.awayName,
      shortName: params.awayName,
      tla: params.awayName.slice(0, 3).toUpperCase(),
      crestUrl: '',
      storedMatchCount: 24,
    },
    kickoffTime: params.kickoffTime,
    status: params.status || 'TIMED',
    score: { home: null, away: null },
    hasMarketOdds: true,
    insufficientData: Boolean(params.insufficientData),
  };
}

function makeContext(fixture: Fixture, lineupConfirmed: boolean): FixtureContext {
  return {
    fixtureId: fixture.id,
    homeTeamName: fixture.homeTeam.name,
    awayTeamName: fixture.awayTeam.name,
    competitionCode: fixture.competition.code,
    homeAttackRating: 1.35,
    homeDefenseRating: 0.9,
    awayAttackRating: 1.05,
    awayDefenseRating: 1.15,
    homeFormPoints: 12,
    awayFormPoints: 7,
    homeGoalsScoredAvg: 1.85,
    homeGoalsConcededAvg: 0.95,
    awayGoalsScoredAvg: 1.15,
    awayGoalsConcededAvg: 1.45,
    homeXg: 1.88,
    awayXg: 1.04,
    sampleSizeMatches: 24,
    homeSampleMatches: 24,
    awaySampleMatches: 24,
    dataCoverageScore: 0.95,
    stateTags: [],
    lineupConfirmed,
    factors: {
      team_form: { isMeasured: true, value: 0.15, description: 'Strong recent home form', confidence: 0.9 },
      head_to_head: { isMeasured: true, value: 0, description: 'Balanced H2H history', confidence: 0.8 },
      home_advantage: { isMeasured: true, value: 0.12, description: 'Positive home record', confidence: 0.9 },
      schedule_fatigue: { isMeasured: false, value: 0, description: '', confidence: 0 },
      squad_absences: { isMeasured: false, value: 0, description: '', confidence: 0 },
      motivation_context: { isMeasured: false, value: 0, description: '', confidence: 0 },
    },
  };
}

function makePrediction(params: {
  marketCode: string;
  optionType: MarketPrediction['optionType'];
  marketCategory: MarketPrediction['marketCategory'];
  marketName: string;
  selection: string;
  calibratedProbability: number;
  confidenceTier: 'HIGH' | 'MEDIUM';
  line?: number;
}): MarketPrediction {
  return {
    marketCode: params.marketCode,
    optionType: params.optionType,
    marketCategory: params.marketCategory,
    marketName: params.marketName,
    selection: params.selection,
    line: params.line,
    period: 'REGULAR_TIME',
    settlementRule: 'Regular time only.',
    modelProbability: params.calibratedProbability,
    calibratedProbability: params.calibratedProbability,
    rawModelProbability: params.calibratedProbability,
    confidence: 'HIGH',
    confidenceTier: params.confidenceTier,
    riskTier: params.confidenceTier === 'HIGH' ? 'SAFE' : 'MODERATE',
    qualificationStatus: 'QUALIFIED_PROBABILITY',
    isValidated: true,
    isBestPick: true,
    dataCompletenessScore: 0.95,
    uncertaintySpread: 0.04,
    dataPoints: [],
  };
}

async function runTests() {
  console.log('=== 1. TIER & POLICY CHECKS ===');
  const freePolicy = getSlipBuilderTierPolicy('free', false);
  assert.equal(freePolicy.dailyBuildLimit, 3);
  assert.equal(freePolicy.maxTargetOdds, 3.0);
  assert.deepEqual(freePolicy.allowedStyles, ['safe']);
  assert.equal(freePolicy.bestPriceComparison, false);

  const basicPolicy = getSlipBuilderTierPolicy('basic', false);
  assert.equal(basicPolicy.dailyBuildLimit, 10);

  const proPolicy = getSlipBuilderTierPolicy('pro', false);
  assert.equal(proPolicy.dailyBuildLimit, 30);
  assert.equal(proPolicy.maxTargetOdds, 100.0);
  assert.deepEqual(proPolicy.allowedStyles, ['safe', 'balanced']);
  assert.equal(proPolicy.bestPriceComparison, false);

  const premiumPolicy = getSlipBuilderTierPolicy('premium', false);
  assert.equal(premiumPolicy.dailyBuildLimit, 100);
  assert.equal(premiumPolicy.maxTargetOdds, 10000.0);
  assert.deepEqual(premiumPolicy.allowedStyles, ['safe', 'balanced', 'bold']);
  assert.equal(premiumPolicy.bestPriceComparison, true);

  const adminPolicy = getSlipBuilderTierPolicy('free', true);
  assert.equal(adminPolicy.dailyBuildLimit, null);
  assert.equal(adminPolicy.maxTargetOdds, 10000.0);
  assert.equal(adminPolicy.balancedStyleAllowed, true);
  assert.equal(adminPolicy.boldStyleAllowed, true);
  assert.equal(adminPolicy.bestPriceComparison, true);

  assert.equal(getMaxLegsForTargetOdds(10), 8);
  assert.equal(getMaxLegsForTargetOdds(100), 10);
  assert.equal(getMaxLegsForTargetOdds(1000), 15);
  assert.equal(getMaxLegsForTargetOdds(10000), 20);
  assert.equal(getMaxLegsForTargetOdds(10000, 14), 14);
  console.log('Tier policies & scaled leg bounds verified from src/lib/tiers.ts');

  console.log('\n=== 2. REAL LOCAL DB SLATE TEST ===');
  const realDbToday = await loadAndBuildSlipCandidates({
    day: 'today',
    sport: 'all',
    competitionIds: [],
    markets: [],
    oddsBasis: 'real',
    bestPriceComparison: true,
  });
  console.log('Real DB today (Real bookmaker prices only):', realDbToday.diagnostics);
  const realDbSlips = searchSlips(realDbToday.candidates, {
    targetOdds: 2.0,
    maxLegs: 4,
    style: 'safest',
  });
  console.log(`Real DB today slips in real-price mode: ${realDbSlips.length}`);

  const realDbTomorrowFair = await loadAndBuildSlipCandidates({
    day: 'tomorrow',
    sport: 'all',
    competitionIds: [],
    markets: [],
    oddsBasis: 'model_fair',
    bestPriceComparison: true,
  });
  console.log('Real DB tomorrow (Include model fair odds):', realDbTomorrowFair.diagnostics);
  for (const t of [2.0, 3.0, 4.0]) {
    const bbSlips = searchSlips(realDbTomorrowFair.candidates, {
      targetOdds: t,
      maxLegs: 4,
      style: 'safest',
    });
    console.log(
      `Real DB tomorrow (model_fair) target=${t.toFixed(1)} -> slips=${bbSlips.length}${
        bbSlips[0]
          ? ` | best combinedOdds=${bbSlips[0].combinedOdds.toFixed(2)}, hitChance=${bbSlips[0].estimatedHitChancePct.toFixed(1)}%, legs=${bbSlips[0].legsCount}`
          : ''
      }`
    );
  }

  console.log('\n=== 3. MULTI-BOOKMAKER REAL-PRICED SLATE + UNIT INVARIANTS ===');
  const nowMs = Date.UTC(2026, 10, 27, 12, 0, 0);
  const obs14MinAgo = new Date(nowMs - 14 * 60_000).toISOString();
  const obs28MinAgo = new Date(nowMs - 28 * 60_000).toISOString();
  const obs4HoursAgo = new Date(nowMs - 240 * 60_000).toISOString(); // stale > 180 min!
  const kickoffSoon = new Date(nowMs + 3 * 3600_000).toISOString();
  const kickoffStarted = new Date(nowMs - 15 * 60_000).toISOString();

  const pl = makeComp('comp_pl', 'PL', 'Premier League', 'England');
  const pd = makeComp('comp_pd', 'PD', 'La Liga', 'Spain');
  const bl1 = makeComp('comp_bl1', 'BL1', 'Bundesliga', 'Germany');
  const sa = makeComp('comp_sa', 'SA', 'Serie A', 'Italy');

  const baseEval = (preds: MarketPrediction[]): EvaluatedFixtureResult => ({
    predictions: preds,
    rankedOptions: preds,
    topPick: preds[0] || null,
    contextEvaluation: {
      stateTags: [],
      lineupStatus: 'confirmed',
      activeFactors: [],
      missingFactors: [],
      compositeUncertaintyMultiplier: 1.0,
      dataQualityScore: 0.95,
      factorContributionsByMarket: {},
      correlationWarnings: [],
    },
  });

  const fixtureSpecs = [
    {
      id: 'm_ars_che',
      home: 'Arsenal',
      away: 'Chelsea',
      comp: pl,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.67,
          confidenceTier: 'HIGH',
        }),
        makePrediction({
          marketCode: 'TOTAL_GOALS_O25',
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: 'Total goals',
          selection: 'Over 2.5 Goals',
          calibratedProbability: 0.62,
          confidenceTier: 'MEDIUM',
          line: 2.5,
        }),
      ],
      snaps: [
        { match_id: 'm_ars_che', bookmaker: 'Bet365', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.45, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
        { match_id: 'm_ars_che', bookmaker: 'Pinnacle', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.54, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
        { match_id: 'm_ars_che', bookmaker: 'Bet365', market_code: 'TOTAL_GOALS_O25', selection: 'Over 2.5 Goals', decimal_odds: 1.88, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_liv_avl',
      home: 'Liverpool',
      away: 'Aston Villa',
      comp: pl,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.72,
          confidenceTier: 'HIGH',
        }),
        makePrediction({
          marketCode: 'BTTS_YES',
          optionType: 'both_teams_to_score',
          marketCategory: 'btts',
          marketName: 'Both teams to score',
          selection: 'BTTS Yes',
          calibratedProbability: 0.61,
          confidenceTier: 'MEDIUM',
        }),
      ],
      snaps: [
        { match_id: 'm_liv_avl', bookmaker: 'Unibet', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.36, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
        { match_id: 'm_liv_avl', bookmaker: 'Pinnacle', market_code: 'BTTS_YES', selection: 'BTTS Yes', decimal_odds: 1.85, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_rma_val',
      home: 'Real Madrid',
      away: 'Valencia',
      comp: pd,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.76,
          confidenceTier: 'HIGH',
        }),
        makePrediction({
          marketCode: 'TOTAL_GOALS_O25',
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: 'Total goals',
          selection: 'Over 2.5 Goals',
          calibratedProbability: 0.64,
          confidenceTier: 'MEDIUM',
          line: 2.5,
        }),
      ],
      snaps: [
        { match_id: 'm_rma_val', bookmaker: 'Bet365', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.36, observed_at: obs28MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
        { match_id: 'm_rma_val', bookmaker: 'Pinnacle', market_code: 'TOTAL_GOALS_O25', selection: 'Over 2.5 Goals', decimal_odds: 1.92, observed_at: obs28MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_bay_bvb',
      home: 'Bayern Munich',
      away: 'Dortmund',
      comp: bl1,
      preds: [
        makePrediction({
          marketCode: 'TOTAL_GOALS_O25',
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: 'Total goals',
          selection: 'Over 2.5 Goals',
          calibratedProbability: 0.74,
          confidenceTier: 'HIGH',
          line: 2.5,
        }),
      ],
      snaps: [
        { match_id: 'm_bay_bvb', bookmaker: 'Unibet', market_code: 'TOTAL_GOALS_O25', selection: 'Over 2.5 Goals', decimal_odds: 1.36, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_int_rom',
      home: 'Inter',
      away: 'Roma',
      comp: sa,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.65,
          confidenceTier: 'MEDIUM',
        }),
        makePrediction({
          marketCode: 'TOTAL_GOALS_O15',
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: 'Total goals',
          selection: 'Over 1.5 Goals',
          calibratedProbability: 0.77,
          confidenceTier: 'HIGH',
          line: 1.5,
        }),
      ],
      snaps: [
        { match_id: 'm_int_rom', bookmaker: 'Pinnacle', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.75, observed_at: obs28MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
        { match_id: 'm_int_rom', bookmaker: 'Pinnacle', market_code: 'TOTAL_GOALS_O15', selection: 'Over 1.5 Goals', decimal_odds: 1.25, observed_at: obs28MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_stale_only',
      home: 'Napoli',
      away: 'Lazio',
      comp: sa,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.70,
          confidenceTier: 'MEDIUM',
        }),
      ],
      snaps: [
        // Stale > 180 min -> MUST BE REJECTED
        { match_id: 'm_stale_only', bookmaker: 'Bet365', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.80, observed_at: obs4HoursAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_started',
      home: 'Barcelona',
      away: 'Sevilla',
      comp: pd,
      status: 'IN_PLAY' as const,
      kickoff: kickoffStarted,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.75,
          confidenceTier: 'MEDIUM',
        }),
      ],
      snaps: [
        { match_id: 'm_started', bookmaker: 'Bet365', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.40, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
    {
      id: 'm_flagged',
      home: 'Atletico Madrid',
      away: 'Betis',
      comp: pd,
      preds: [
        makePrediction({
          marketCode: '1X2_HOME',
          optionType: 'win',
          marketCategory: 'match_result',
          marketName: 'Match result',
          selection: 'Home Win',
          calibratedProbability: 0.68,
          confidenceTier: 'MEDIUM',
        }),
      ],
      snaps: [
        { match_id: 'm_flagged', bookmaker: 'Bet365', market_code: '1X2_HOME', selection: 'Home Win', decimal_odds: 1.55, observed_at: obs14MinAgo, snapshot_type: 'live_pre_kickoff' as const, source: 'the-odds-api' },
      ],
    },
  ];

  const entries: EvaluatedFootballSlateEntry[] = fixtureSpecs.map((spec) => {
    const fx = makeFixture({
      id: spec.id,
      homeName: spec.home,
      awayName: spec.away,
      comp: spec.comp,
      kickoffTime: spec.kickoff || kickoffSoon,
      status: spec.status || 'TIMED',
    });
    return {
      fixture: fx,
      context: makeContext(fx, false),
      evalResult: baseEval(spec.preds),
      snapshots: spec.snaps as StoredOddsSnapshot[],
    };
  });

  const candBuild = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'football',
      competitionIds: [],
      markets: [],
      oddsBasis: 'real',
      bestPriceComparison: true,
      maxPriceAgeMinutes: 180,
      nowMs,
    },
    footballEntries: entries,
    basketballEntries: [],
    flaggedFixtureIds: new Set(['m_flagged']),
    skipDayFilter: true,
  });

  // Verify stale, started, flagged rejections
  assert.ok(candBuild.diagnostics.rejectedStalePrices >= 1, 'Stale price must be rejected');
  assert.ok(candBuild.diagnostics.rejectedFlaggedExplanations >= 1, 'Flagged explanation must be rejected');
  assert.ok(!candBuild.candidates.some((c) => c.matchId === 'm_stale_only'), 'm_stale_only must not emit candidates');
  assert.ok(!candBuild.candidates.some((c) => c.matchId === 'm_started'), 'm_started must not emit candidates');
  assert.ok(!candBuild.candidates.some((c) => c.matchId === 'm_flagged'), 'm_flagged must not emit candidates');

  // Verify SSOT: Slip Builder preserves Fixtures confidenceTier without silent team-news downgrade
  const arsHome = candBuild.candidates.find((c) => c.matchId === 'm_ars_che' && c.marketCode === '1X2_HOME');
  assert.ok(arsHome, 'Arsenal candidate exists');
  assert.equal(arsHome.confidenceTier, 'HIGH', 'SSOT must preserve Fixtures confidenceTier');
  assert.equal(arsHome.teamNewsLowered, false);
  assert.equal(arsHome.decimalOdds, 1.54, 'Premium best-price comparison selects Pinnacle 1.54 over Bet365 1.45');
  assert.equal(arsHome.bookmakerQuotes.length, 2);

  // Verify no hyphens/underscores in candidate display copy
  for (const c of candBuild.candidates) {
    assertCleanText(c.matchLabel, 'matchLabel');
    assertCleanText(c.priceAgeLabel, 'priceAgeLabel');
    assertCleanText(c.oneLineWhy, 'oneLineWhy');
    assertCleanText(c.bookmakerName, 'bookmakerName');
  }

  // Lower risk (safe) & Balanced modes: strictly >= 72% legs; Risky (bold): >= 50% legs (reaches 2.0, 3.0, 4.0)
  for (const mode of ['safe', 'balanced'] as const) {
    for (const t of [2.0, 3.0]) {
      const modeSlips = searchSlips(candBuild.candidates, {
        targetOdds: t,
        maxLegs: 4,
        riskLevel: mode,
        nowIso: new Date(nowMs).toISOString(),
      });
      assert.ok(modeSlips.length >= 1, `Should find ${mode} slip for target ${t}`);
      for (const leg of modeSlips[0].legs) {
        assert.ok(leg.calibratedProbability >= 0.72, `${mode} leg prob >= 72% (${leg.calibratedProbability})`);
      }
    }
  }

  for (const t of [2.0, 3.0, 4.0]) {
    const riskySlips = searchSlips(candBuild.candidates, {
      targetOdds: t,
      maxLegs: 4,
      riskLevel: 'bold',
      nowIso: new Date(nowMs).toISOString(),
    });
    assert.ok(riskySlips.length >= 1, `Should find Risky slip for target ${t}`);
    const s = riskySlips[0];
    assert.ok(
      s.combinedOdds >= t * 0.92 && s.combinedOdds <= t * 1.08,
      `Combined odds ${s.combinedOdds} within +/-8% of ${t}`
    );
    const matchIds = new Set(s.legs.map((l) => l.matchId));
    assert.equal(matchIds.size, s.legs.length, 'Never combine 2 legs from same match');
    const leagueCounts = new Map<string, number>();
    for (const l of s.legs) {
      assert.ok(l.calibratedProbability >= 0.50, 'Risky legs >= 50%');
      leagueCounts.set(l.competitionId, (leagueCounts.get(l.competitionId) || 0) + 1);
      assert.ok((leagueCounts.get(l.competitionId) || 0) <= 2, 'Max 2 legs per league');
    }
    assertCleanText(s.honestNotice, 'honestNotice');
    assertCleanText(s.independenceNote, 'independenceNote');
  }

  // Compare Lower risk vs Risky when higher-probability picks (76% / 75.5% @ 1.43/1.44 -> 2.06) compete against higher-edge 72.5% / 72% picks (1.54/1.52 -> 2.34)
  const divergenceSlate: SlipCandidateLeg[] = [
    {
      ...candBuild.candidates[0],
      matchId: 'm_safe_a',
      matchLabel: 'Arsenal vs Wolves',
      homeTeamId: 'th_sa',
      awayTeamId: 'ta_sa',
      competitionId: 'comp_pl',
      competitionCode: 'PL',
      competitionName: 'Premier League',
      marketCode: 'TOTAL_GOALS_O15',
      marketGroup: 'total_goals',
      selection: 'Over 1.5 Goals',
      decimalOdds: 1.43,
      calibratedProbability: 0.76,
      fairProbability: 0.76,
      impliedProbability: 1 / 1.43,
      marketEdge: 0.76 - 1 / 1.43,
      expectedValue: 0.76 * 1.43 - 1,
      isTopPick: true,
      isAlternate: false,
      teamNewsLowered: false,
      teamNewsNote: null,
    },
    {
      ...candBuild.candidates[0],
      matchId: 'm_safe_b',
      matchLabel: 'Bayern vs Mainz',
      homeTeamId: 'th_sb',
      awayTeamId: 'ta_sb',
      competitionId: 'comp_bl1',
      competitionCode: 'BL1',
      competitionName: 'Bundesliga',
      marketCode: 'TOTAL_GOALS_O15',
      marketGroup: 'total_goals',
      selection: 'Over 1.5 Goals',
      decimalOdds: 1.44,
      calibratedProbability: 0.755,
      fairProbability: 0.755,
      impliedProbability: 1 / 1.44,
      marketEdge: 0.755 - 1 / 1.44,
      expectedValue: 0.755 * 1.44 - 1,
      isTopPick: true,
      isAlternate: false,
      teamNewsLowered: false,
      teamNewsNote: null,
    },
    {
      ...candBuild.candidates[0],
      matchId: 'm_value_a',
      matchLabel: 'Napoli vs Fiorentina',
      homeTeamId: 'th_nap',
      awayTeamId: 'ta_fio',
      competitionId: 'comp_ded',
      competitionCode: 'DED',
      competitionName: 'Eredivisie',
      marketCode: 'TOTAL_GOALS_O25',
      marketGroup: 'total_goals',
      selection: 'Over 2.5 Goals',
      decimalOdds: 1.54,
      calibratedProbability: 0.725,
      fairProbability: 0.725,
      impliedProbability: 1 / 1.54,
      marketEdge: 0.725 - 1 / 1.54,
      expectedValue: 0.725 * 1.54 - 1,
      isTopPick: true,
      isAlternate: false,
      teamNewsLowered: false,
      teamNewsNote: null,
    },
    {
      ...candBuild.candidates[0],
      matchId: 'm_value_b',
      matchLabel: 'Porto vs Braga',
      homeTeamId: 'th_por',
      awayTeamId: 'ta_bra',
      competitionId: 'comp_elc',
      competitionCode: 'ELC',
      competitionName: 'Championship',
      marketCode: 'BTTS_YES',
      marketGroup: 'btts',
      selection: 'BTTS Yes',
      decimalOdds: 1.52,
      calibratedProbability: 0.72,
      fairProbability: 0.72,
      impliedProbability: 1 / 1.52,
      marketEdge: 0.72 - 1 / 1.52,
      expectedValue: 0.72 * 1.52 - 1,
      isTopPick: true,
      isAlternate: false,
      teamNewsLowered: false,
      teamNewsNote: null,
    },
  ];

  const safeDiv = searchSlips(divergenceSlate, { targetOdds: 2.2, maxLegs: 4, riskLevel: 'safe', nowIso: new Date(nowMs).toISOString() });
  const balDiv = searchSlips(divergenceSlate, { targetOdds: 2.2, maxLegs: 4, riskLevel: 'balanced', nowIso: new Date(nowMs).toISOString() });
  const riskyDiv = searchSlips(divergenceSlate, { targetOdds: 2.2, maxLegs: 4, riskLevel: 'bold', nowIso: new Date(nowMs).toISOString() });
  assert.ok(safeDiv.length >= 1 && balDiv.length >= 1 && riskyDiv.length >= 1, 'Lower risk, Balanced and Risky all return slips');
  assert.ok(
    safeDiv[0].combinedProbability >= balDiv[0].combinedProbability,
    `Lower risk combined probability (${safeDiv[0].combinedProbability}) >= Balanced combined probability (${balDiv[0].combinedProbability})`
  );
  assert.ok(
    (riskyDiv[0].averageMarketEdge ?? 0) >= (safeDiv[0].averageMarketEdge ?? 0),
    `Risky average market edge (${riskyDiv[0].averageMarketEdge}) >= Lower risk average market edge (${safeDiv[0].averageMarketEdge})`
  );

  // Closest fallback check when target exceeds max 3-leg product on small slate
  const target10Fallback = searchSlipsWithStats(candBuild.candidates, {
    targetOdds: 10.0,
    maxLegs: 3,
    riskLevel: 'safe',
    allowClosestFallback: true,
    nowIso: new Date(nowMs).toISOString(),
  });
  assert.equal(target10Fallback.combinationsInBand, 0, 'Unreachable target 10.0 with maxLegs=3 has 0 in band');
  assert.equal(target10Fallback.slips.length, 1, 'Closest fallback returns closest achievable slip');
  assert.equal(target10Fallback.slips[0].isClosestFallback, true);
  assert.ok(target10Fallback.slips[0].closestLabel?.startsWith('Closest available:'));
  assert.ok(target10Fallback.maxReachableMessage?.includes('Maximum reachable today'));

  // No-combination when allowClosestFallback=false (daily record mode) or <2 eligible legs
  const strictNoFallback = searchSlips(candBuild.candidates, {
    targetOdds: 10.0,
    maxLegs: 3,
    riskLevel: 'safe',
    allowClosestFallback: false,
  });
  assert.equal(strictNoFallback.length, 0, 'With allowClosestFallback=false unreachable target returns 0 slips');

  // Deduplication check: if >=2 slips returned, they differ by at least 2 legs
  const multiCheck = searchSlips(candBuild.candidates, { targetOdds: 2.8, maxLegs: 4, riskLevel: 'balanced' });
  for (let i = 0; i < multiCheck.length; i++) {
    for (let j = i + 1; j < multiCheck.length; j++) {
      const a = multiCheck[i].legs;
      const b = multiCheck[j].legs;
      const setA = new Set(a.map((l) => l.matchId));
      const shared = b.filter((l) => setA.has(l.matchId)).length;
      assert.ok(Math.min(a.length, b.length) - shared >= 2, 'Returned slips must differ by >= 2 legs');
    }
  }

  console.log('\n=== 4. SAME-MATCH DEDUPE & VOID LEG SETTLEMENT TESTS ===');
  // Explicit unit test: even when ONLY 1 match has 2 candidates whose product hits 2.0, NEVER combine them
  const sameMatchOnly: SlipCandidateLeg[] = [
    { ...candBuild.candidates[0], matchId: 'same_1', marketCode: '1X2_HOME', decimalOdds: 1.45, calibratedProbability: 0.7 },
    { ...candBuild.candidates[0], matchId: 'same_1', marketCode: 'TOTAL_GOALS_O25', decimalOdds: 1.45, calibratedProbability: 0.65 },
  ];
  const sameMatchSlips = searchSlips(sameMatchOnly, { targetOdds: 2.1, maxLegs: 4, style: 'safest' });
  assert.equal(sameMatchSlips.length, 0, 'Two legs from same match must NEVER be combined');

  // Void leg recalculation test
  const sampleLegs: DailySlipLegRecord[] = [
    {
      matchId: 'm1',
      sport: 'football',
      matchLabel: 'Arsenal vs Chelsea',
      competitionId: 'comp_pl',
      competitionCode: 'PL',
      competitionName: 'Premier League',
      kickoffTime: kickoffSoon,
      marketCode: '1X2_HOME',
      marketName: 'Match result',
      selection: 'Home Win',
      line: null,
      decimalOdds: 1.5,
      oddsSourceType: 'real_bookmaker',
      bookmakerName: 'Bet365',
      priceAgeLabel: 'price from 10 minutes ago',
      calibratedProbability: 0.68,
      confidenceTier: 'MEDIUM',
      oneLineWhy: 'Model recommends Home Win.',
      legStatus: 'WON',
    },
    {
      matchId: 'm2',
      sport: 'football',
      matchLabel: 'Inter vs Roma',
      competitionId: 'comp_sa',
      competitionCode: 'SA',
      competitionName: 'Serie A',
      kickoffTime: kickoffSoon,
      marketCode: '1X2_HOME',
      marketName: 'Match result',
      selection: 'Home Win',
      line: null,
      decimalOdds: 2.0,
      oddsSourceType: 'real_bookmaker',
      bookmakerName: 'Pinnacle',
      priceAgeLabel: 'price from 10 minutes ago',
      calibratedProbability: 0.56,
      confidenceTier: 'MEDIUM',
      oneLineWhy: 'Model recommends Home Win.',
      legStatus: 'VOID',
    },
  ];
  const settledVoid = computeSlipSettlementFromLegs(sampleLegs);
  assert.equal(settledVoid.status, 'WON');
  assert.equal(settledVoid.settledOdds, 1.5, 'Void leg removed and odds recalculated to remaining leg 1.50');
  assert.equal(settledVoid.voidedLegsCount, 1);

  // Disabled under-bookings leg must NEVER enter Slip Builder or daily fixed slips, while historical CARDS_U45 legs still settle normally
  const cardUnderCandidate: SlipCandidateLeg = {
    matchId: 'cards_u_blocked_m1',
    sport: 'football',
    matchLabel: 'Arsenal vs Chelsea',
    homeTeamId: 'h1',
    awayTeamId: 'a1',
    homeTeamName: 'Arsenal',
    awayTeamName: 'Chelsea',
    competitionId: 'comp_pl',
    competitionCode: 'PL',
    competitionName: 'Premier League',
    kickoffTime: kickoffSoon,
    marketCode: 'CARDS_U45',
    marketGroup: 'bookings',
    marketName: 'Cards',
    selection: 'Under 4.5 cards',
    line: 4.5,
    decimalOdds: 1.45,
    oddsSourceType: 'real_bookmaker',
    bookmakerName: 'Bet365',
    observedAt: obs14MinAgo,
    priceAgeMinutes: 14,
    priceAgeLabel: 'price from 14 minutes ago',
    calibratedProbability: 0.78,
    impliedProbability: 1 / 1.45,
    marketEdge: 0.09,
    expectedValue: 0.13,
    confidenceTier: 'HIGH',
    teamNewsLowered: false,
    teamNewsNote: null,
    oneLineWhy: 'Under cards test leg.',
    bookmakerQuotes: [],
    bestQuoteApplied: false,
  };
  const goalsLeg: SlipCandidateLeg = {
    ...cardUnderCandidate,
    matchId: 'goals_allowed_m2',
    marketCode: 'TOTAL_GOALS_O15',
    marketGroup: 'total_goals',
    marketName: 'Total goals',
    selection: 'Over 1.5 goals',
    line: 1.5,
    oneLineWhy: 'Goals test leg.',
  };
  const blockedSlips = searchSlips([cardUnderCandidate, goalsLeg], { targetOdds: 2.0, maxLegs: 4, style: 'safest', nowIso: new Date(nowMs).toISOString() });
  assert.equal(blockedSlips.length, 0, 'Disabled CARDS_U45 candidate must be excluded from searchSlips');

  const historicalCardsUnderSettlement = settleSingleLeg(
    {
      ...sampleLegs[0],
      marketCode: 'CARDS_U45',
      marketName: 'Cards',
      selection: 'Under 4.5 cards',
      line: 4.5,
      legStatus: 'PENDING',
    },
    {
      status: 'FINISHED',
      homeScore: 1,
      awayScore: 1,
      homeYellowCards: 2,
      awayYellowCards: 1,
      homeRedCards: 0,
      awayRedCards: 0,
    }
  );
  assert.equal(historicalCardsUnderSettlement.legStatus, 'WON', 'Existing/historical CARDS_U45 slip legs must continue settling normally');
  console.log('Same-match prohibition, void-leg recalculation, & under-bookings slip guard verified.');

  console.log('\n=== 5. 200+ GAME PERFORMANCE BENCHMARK ===');
  const largeSlate: SlipCandidateLeg[] = [];
  const leagues = ['comp_pl', 'comp_pd', 'comp_bl1', 'comp_sa', 'comp_fl1', 'comp_ded', 'comp_ppl', 'comp_elc'];
  for (let i = 0; i < 220; i++) {
    const compId = leagues[i % leagues.length];
    const baseOdds = 1.25 + ((i % 9) * 0.08);
    const baseProb = Math.max(0.45, Math.min(0.82, 0.86 - (i % 9) * 0.04));
    for (let m = 0; m < 4; m++) {
      const odds = Math.round((baseOdds + m * 0.14) * 100) / 100;
      const prob = Math.round(Math.max(0.42, baseProb - m * 0.04) * 1000) / 1000;
      const implied = 1 / odds;
      largeSlate.push({
        matchId: `bench_m_${i}`,
        sport: 'football',
        matchLabel: `Home ${i} vs Away ${i}`,
        homeTeamId: `bh_${i}`,
        awayTeamId: `ba_${i}`,
        homeTeamName: `Home ${i}`,
        awayTeamName: `Away ${i}`,
        competitionId: compId,
        competitionCode: compId.replace('comp_', '').toUpperCase(),
        competitionName: compId,
        kickoffTime: kickoffSoon,
        marketCode: `M_${m}`,
        marketGroup: 'total_goals',
        marketName: 'Total goals',
        selection: `Selection ${m}`,
        line: 2.5,
        decimalOdds: odds,
        oddsSourceType: 'real_bookmaker',
        bookmakerName: 'Pinnacle',
        observedAt: obs14MinAgo,
        priceAgeMinutes: 14,
        priceAgeLabel: 'price from 14 minutes ago',
        calibratedProbability: prob,
        impliedProbability: implied,
        marketEdge: Math.round((prob - implied) * 10000) / 10000,
        expectedValue: Math.round((prob * odds - 1) * 10000) / 10000,
        confidenceTier: 'MEDIUM',
        teamNewsLowered: false,
        teamNewsNote: null,
        oneLineWhy: 'Calibrated benchmark leg.',
        bookmakerQuotes: [],
        bestQuoteApplied: false,
      });
    }
  }

  const t0 = performance.now();
  const benchSafe = searchSlips(largeSlate, { targetOdds: 4.0, maxLegs: 8, riskLevel: 'safe', nowIso: new Date(nowMs).toISOString() });
  const benchBalanced = searchSlips(largeSlate, { targetOdds: 5.0, maxLegs: 8, riskLevel: 'balanced', nowIso: new Date(nowMs).toISOString() });
  const benchHigh100 = searchSlips(largeSlate, { targetOdds: 100.0, maxLegs: 10, riskLevel: 'balanced', nowIso: new Date(nowMs).toISOString() });
  const benchHigh1000 = searchSlips(largeSlate, { targetOdds: 1000.0, maxLegs: 15, riskLevel: 'bold', nowIso: new Date(nowMs).toISOString() });
  const elapsedMs = performance.now() - t0;
  assert.ok(benchSafe.length >= 1, '220-game slate returns Safe slip at 4.0');
  assert.ok(benchBalanced.length >= 1, '220-game slate returns Balanced slip at 5.0');
  assert.ok(benchHigh100.length >= 1, '220-game slate reaches 100.0');
  assert.ok(benchHigh1000.length >= 1, '220-game slate reaches 1000.0');
  assert.ok(elapsedMs < 800, `Expected < 800ms for 4 searches on 220-game slate, got ${elapsedMs.toFixed(1)}ms`);
  console.log(`220-game (880-leg) search benchmark (4.0, 5.0, 100, 1000): ${elapsedMs.toFixed(2)}ms`);

  console.log('\n=== 6. FILTER CORRECTNESS INVARIANT TESTS ===');
  const filterNowMs = nowMs;
  const filterNowIso = new Date(filterNowMs).toISOString();
  const futureKickoff = new Date(filterNowMs + 2 * 3600_000).toISOString();

  const makePoolLeg = (overrides: Partial<SlipCandidateLeg> & { matchId: string }): SlipCandidateLeg => ({
    sport: 'football',
    matchLabel: `Team ${overrides.matchId} vs Opp ${overrides.matchId}`,
    homeTeamId: `h_${overrides.matchId}`,
    awayTeamId: `a_${overrides.matchId}`,
    homeTeamName: `Team ${overrides.matchId}`,
    awayTeamName: `Opp ${overrides.matchId}`,
    competitionId: 'comp_pl',
    competitionCode: 'PL',
    competitionName: 'Premier League',
    kickoffTime: futureKickoff,
    marketCode: 'TOTAL_GOALS_O15',
    marketGroup: 'total_goals',
    marketName: 'Total goals',
    selection: 'Over 1.5 goals',
    line: 1.5,
    decimalOdds: 1.35,
    oddsSourceType: 'real_bookmaker',
    bookmakerName: 'Bet365',
    observedAt: obs14MinAgo,
    priceAgeMinutes: 14,
    priceAgeLabel: 'price from 14 minutes ago',
    calibratedProbability: 0.74,
    impliedProbability: 1 / 1.35,
    marketEdge: 0.74 - 1 / 1.35,
    expectedValue: 0.74 * 1.35 - 1,
    confidenceTier: 'HIGH',
    teamNewsLowered: false,
    teamNewsNote: null,
    oneLineWhy: 'High calibrated probability.',
    bookmakerQuotes: [],
    bestQuoteApplied: false,
    ...overrides,
  });

  const mixedLegs: SlipCandidateLeg[] = [
    makePoolLeg({ matchId: 'f1', competitionId: 'comp_pl', marketGroup: 'total_goals', confidenceTier: 'HIGH', decimalOdds: 1.42, calibratedProbability: 0.74 }),
    makePoolLeg({ matchId: 'f2', competitionId: 'comp_pl', marketGroup: 'total_goals', confidenceTier: 'HIGH', decimalOdds: 1.44, calibratedProbability: 0.72 }),
    makePoolLeg({ matchId: 'f3', competitionId: 'comp_sa', marketGroup: 'btts', confidenceTier: 'MEDIUM', decimalOdds: 1.78, calibratedProbability: 0.62 }),
    makePoolLeg({ matchId: 'f4', sport: 'basketball', competitionId: 'nba', marketGroup: 'basketball_totals', confidenceTier: 'HIGH', decimalOdds: 1.55, calibratedProbability: 0.71 }),
    makePoolLeg({ matchId: 'f5', competitionId: 'comp_pl', marketGroup: 'total_goals', confidenceTier: 'MEDIUM', decimalOdds: 1.65, calibratedProbability: 0.56, isBold: true }),
    makePoolLeg({ matchId: 'f6_sub50', competitionId: 'comp_pl', marketGroup: 'total_goals', confidenceTier: 'MEDIUM', decimalOdds: 2.30, calibratedProbability: 0.45 }),
    makePoolLeg({ matchId: 'f7_stale', competitionId: 'comp_pl', marketGroup: 'total_goals', confidenceTier: 'HIGH', decimalOdds: 1.50, calibratedProbability: 0.72, priceAgeMinutes: 250 }),
  ];

  // Candidate builder filter simulation + search + server validation must NEVER leak any violating leg
  const strictReq = {
    day: 'today' as const,
    sport: 'football' as const,
    competitionIds: ['comp_pl'],
    markets: ['total_goals' as const],
    oddsBasis: 'real' as const,
    minTier: 'HIGH' as const,
    riskLevel: 'safe' as const,
    maxPriceAgeMinutes: 180,
  };
  const preFilteredForStrict = mixedLegs.filter(
    (l) =>
      l.sport === strictReq.sport &&
      strictReq.competitionIds.includes(l.competitionId) &&
      strictReq.markets.includes(l.marketGroup) &&
      l.confidenceTier === 'HIGH' &&
      l.oddsSourceType === 'real_bookmaker' &&
      (l.priceAgeMinutes ?? 999) <= strictReq.maxPriceAgeMinutes
  );
  const strictResult = searchSlipsWithStats(preFilteredForStrict, {
    targetOdds: 2.0,
    maxLegs: 4,
    riskLevel: strictReq.riskLevel,
    minTier: strictReq.minTier,
    nowIso: filterNowIso,
    filterValidationRequest: strictReq,
    skipDayFilterInValidation: true,
  });
  assert.equal(strictResult.slips.length, 1);
  for (const slip of strictResult.slips) {
    const check = validateSlipAgainstFilters(slip, strictReq, {
      nowMs: filterNowMs,
      skipDayFilter: true,
    });
    assert.equal(check.valid, true, `Strict slip failed filter validation: ${check.reasons.join('; ')}`);
    for (const leg of slip.legs) {
      assert.equal(leg.sport, 'football');
      assert.equal(leg.competitionId, 'comp_pl');
      assert.equal(leg.marketGroup, 'total_goals');
      assert.equal(leg.confidenceTier, 'HIGH');
      assert.ok(leg.calibratedProbability >= 0.70);
      assert.equal(leg.oddsSourceType, 'real_bookmaker');
      assert.ok((leg.priceAgeMinutes ?? 999) <= 180);
    }
  }

  // Must FAIL validation if any leg violates ANY filter (day, sport, league, market, tier, risk floor, <50%, model-fair in real mode, stale price, duplicate match)
  const tomorrowKickoff = new Date(filterNowMs + 30 * 3600_000).toISOString();
  const violationCases: Array<{ label: string; badLeg: SlipCandidateLeg; skipDay?: boolean }> = [
    {
      label: 'day mismatch (tomorrow leg in today filter)',
      badLeg: makePoolLeg({ matchId: 'v_day', kickoffTime: tomorrowKickoff }),
      skipDay: false,
    },
    {
      label: 'sport mismatch (basketball leg in football filter)',
      badLeg: mixedLegs[3],
      skipDay: true,
    },
    {
      label: 'league mismatch (comp_sa in comp_pl filter)',
      badLeg: makePoolLeg({ matchId: 'v_league', competitionId: 'comp_sa' }),
      skipDay: true,
    },
    {
      label: 'market mismatch (btts in total_goals filter)',
      badLeg: makePoolLeg({ matchId: 'v_market', marketGroup: 'btts', marketCode: 'BTTS_YES' }),
      skipDay: true,
    },
    {
      label: 'tier mismatch (MEDIUM in HIGH filter)',
      badLeg: makePoolLeg({ matchId: 'v_tier', confidenceTier: 'MEDIUM' }),
      skipDay: true,
    },
    {
      label: 'risk floor mismatch (64% in Safe >=70% filter)',
      badLeg: makePoolLeg({ matchId: 'v_safe', calibratedProbability: 0.64 }),
      skipDay: true,
    },
    {
      label: 'hard 50% floor violation (45%)',
      badLeg: mixedLegs[5],
      skipDay: true,
    },
    {
      label: 'model-fair odds in strict real mode',
      badLeg: makePoolLeg({
        matchId: 'v_mf',
        oddsSourceType: 'model_fair',
        priceAgeMinutes: null,
      }),
      skipDay: true,
    },
    {
      label: 'stale price in strict real mode (250m > 180m)',
      badLeg: mixedLegs[6],
      skipDay: true,
    },
    {
      label: 'duplicate matchId',
      badLeg: strictResult.slips[0].legs[0],
      skipDay: true,
    },
  ];
  for (const vc of violationCases) {
    const badSlip = {
      ...strictResult.slips[0],
      legs: [strictResult.slips[0].legs[0], vc.badLeg],
    };
    const res = validateSlipAgainstFilters(badSlip, strictReq, {
      nowMs: filterNowMs,
      skipDayFilter: vc.skipDay ?? true,
    });
    assert.equal(res.valid, false, `Expected validation failure for ${vc.label}`);
  }
  const tooManyUnder60 = {
    ...strictResult.slips[0],
    legs: [
      makePoolLeg({ matchId: 'u60_1', calibratedProbability: 0.56 }),
      makePoolLeg({ matchId: 'u60_2', calibratedProbability: 0.55 }),
      makePoolLeg({ matchId: 'u60_3', calibratedProbability: 0.54 }),
    ],
  };
  assert.equal(
    validateSlipAgainstFilters(
      tooManyUnder60,
      { ...strictReq, minTier: 'MEDIUM', riskLevel: 'bold' },
      { nowMs: filterNowMs, skipDayFilter: true }
    ).valid,
    false,
    'Bold mode must fail validation when >2 legs are under 60%'
  );

  // When >=2 eligible matches exist and every pair exceeds upperBound * 1.15 (while singles stay outside band), closest fallback returns lowest-overshoot 2-leg slip
  const highFloorLegs = [
    makePoolLeg({ matchId: 'hf_1', competitionId: 'comp_pl', decimalOdds: 1.60, calibratedProbability: 0.72 }),
    makePoolLeg({ matchId: 'hf_2', competitionId: 'comp_sa', decimalOdds: 1.65, calibratedProbability: 0.73 }),
  ];
  const overshootClosest = searchSlipsWithStats(highFloorLegs, {
    targetOdds: 2.0,
    maxLegs: 4,
    riskLevel: 'safe',
    allowClosestFallback: true,
    nowIso: filterNowIso,
  });
  assert.equal(overshootClosest.slips.length, 1, 'Closest fallback must return lowest-overshoot 2-leg slip when >=2 eligible matches exist');
  assert.equal(overshootClosest.slips[0].isClosestFallback, true);
  assert.ok(overshootClosest.slips[0].closestLabel?.startsWith('Closest available:'));

  // Bold mode allows <= 2 legs in [0.50, 0.60), NEVER < 0.50
  const boldCheckPool = [
    makePoolLeg({ matchId: 'b1', calibratedProbability: 0.72, decimalOdds: 1.38 }),
    makePoolLeg({ matchId: 'b2', calibratedProbability: 0.55, decimalOdds: 1.72, confidenceTier: 'MEDIUM' }),
    makePoolLeg({ matchId: 'b3', calibratedProbability: 0.54, decimalOdds: 1.75, confidenceTier: 'MEDIUM' }),
    makePoolLeg({ matchId: 'b4', calibratedProbability: 0.52, decimalOdds: 1.82, confidenceTier: 'MEDIUM' }),
    makePoolLeg({ matchId: 'b5_low', calibratedProbability: 0.46, decimalOdds: 2.15, confidenceTier: 'MEDIUM' }),
  ];
  const boldOut = searchSlipsWithStats(boldCheckPool, {
    targetOdds: 6.5,
    maxLegs: 5,
    riskLevel: 'bold',
    minTier: 'MEDIUM',
    nowIso: filterNowIso,
  });
  assert.ok(boldOut.slips.length >= 1, 'Bold search returns slip');
  for (const s of boldOut.slips) {
    const under60 = s.legs.filter((l) => l.calibratedProbability < 0.60).length;
    assert.ok(under60 <= 2, `Bold mode caps legs under 60% at 2 (got ${under60})`);
    assert.ok(s.legs.every((l) => l.calibratedProbability >= 0.50), 'Never include legs below 50%');
  }
  console.log('Filter correctness & risk threshold invariants passed with zero violations.');

  console.log('\n=== 7. BOLD LEG BUTTON ADD/REMOVE & SLIP CALIBRATION TESTS ===');
  const calTable = getSlipCalibrationTable();
  const baseSlip = strictResult.slips[0];
  const boldPool = buildBoldCandidatesPool(mixedLegs, 'MEDIUM');
  assert.ok(boldPool.some((b) => b.matchId === 'f5'), 'Bold pool finds eligible 56% leg');
  const withBold = addBoldLegToSlip(baseSlip, boldPool, calTable.byLegCount);
  assert.ok(withBold !== null, 'addBoldLegToSlip appends best bold leg');
  assert.equal(withBold.legsCount, baseSlip.legsCount + 1);
  assert.ok(withBold.combinedOdds > baseSlip.combinedOdds, 'Combined odds increase after adding bold leg');
  assert.ok(withBold.combinedProbability < baseSlip.combinedProbability, 'Hit chance drops after adding bold leg');
  assert.ok(withBold.legs.some((l) => l.isAddedBoldLeg && l.isBold), 'Added leg marked with Bold tag');
  assert.ok(withBold.boldDeltaText?.includes('Odds ') && withBold.boldDeltaText?.includes('hit chance '));
  const reverted = removeBoldLegsFromSlip(withBold, calTable.byLegCount);
  assert.equal(reverted.legsCount, baseSlip.legsCount);
  assert.equal(reverted.combinedOdds, baseSlip.combinedOdds);

  // Verify low-odds multi-leg search (1.18-1.26) reaches 4.0 and 5.0 with up to 8 legs
  const lowOddsSlate: SlipCandidateLeg[] = Array.from({ length: 10 }, (_, idx) =>
    makePoolLeg({
      matchId: `low_${idx}`,
      competitionId: idx < 5 ? 'comp_pl' : 'comp_pd',
      decimalOdds: 1.24 + (idx % 3) * 0.03,
      calibratedProbability: 0.74,
      confidenceTier: 'HIGH',
    })
  );
  const lowTarget4 = searchSlipsWithStats(lowOddsSlate, { targetOdds: 4.0, maxLegs: 8, riskLevel: 'safe', nowIso: filterNowIso });
  const lowTarget5 = searchSlipsWithStats(lowOddsSlate, { targetOdds: 5.0, maxLegs: 8, riskLevel: 'safe', nowIso: filterNowIso });
  assert.ok(lowTarget4.slips[0].combinedOdds >= 3.68 && lowTarget4.slips[0].combinedOdds <= 4.32, 'Low-odds 8-leg search hits 4.0');
  assert.ok(lowTarget5.slips[0].combinedOdds >= 4.60 && lowTarget5.slips[0].combinedOdds <= 5.40, 'Low-odds 8-leg search hits 5.0');

  // Verify calibration penalties & small-sample message on 12 legs
  const twelveLegs = Array.from({ length: 12 }, (_, idx) =>
    makePoolLeg({
      matchId: `cal_${idx}`,
      competitionId: 'comp_pl', // same league & same UTC day -> triggers correlation penalty
      teamNewsLowered: idx === 0,
      isThinHistory: idx === 1,
      sampleMatchesCount: idx === 1 ? 8 : 24,
      calibratedProbability: 0.75,
      decimalOdds: 1.32,
    })
  );
  const cal12 = computeCalibratedSlipProbabilityFromRows(twelveLegs, calTable.byLegCount);
  assert.equal(cal12.calibrationStatus, 'uncalibrated_small_sample');
  assert.equal(cal12.calibrationMessage, 'Not enough history to calibrate, using uncorrected estimate');
  assert.ok(cal12.calibratedProbability < cal12.rawJointProbability, 'Penalties reduce joint probability');
  assert.ok(cal12.penaltiesApplied.length >= 3, 'Applies team news, thin history, and same-league penalties');
  console.log(`Bold-leg toggle: "${withBold.boldDeltaText}" | Cal12 penalties: ${cal12.penaltiesApplied.join(', ')}`);

  console.log('\n=== 8. UPGRADED EFFICIENCY INVARIANTS (1-4 LEGS, MARGIN, CORRELATION, RECORDING) ===');
  // 8a. Best 1, 2, 3, and 4 leg combinations for target 2.00 + fewest legs marked best
  const multiLegPool: SlipCandidateLeg[] = [
    makePoolLeg({ matchId: 'ml_1a', competitionId: 'comp_pl', decimalOdds: 1.96, calibratedProbability: 0.72, fairProbability: 0.50, overround: 1.03, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_2a', competitionId: 'comp_pd', decimalOdds: 1.42, calibratedProbability: 0.74, fairProbability: 0.68, overround: 1.03, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_2b', competitionId: 'comp_bl1', decimalOdds: 1.42, calibratedProbability: 0.73, fairProbability: 0.68, overround: 1.03, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_3a', competitionId: 'comp_sa', decimalOdds: 1.26, calibratedProbability: 0.76, fairProbability: 0.76, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_3b', competitionId: 'comp_fl1', decimalOdds: 1.26, calibratedProbability: 0.76, fairProbability: 0.76, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_3c', competitionId: 'comp_ded', decimalOdds: 1.26, calibratedProbability: 0.76, fairProbability: 0.76, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_4a', competitionId: 'comp_ppl', decimalOdds: 1.19, calibratedProbability: 0.80, fairProbability: 0.80, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_4b', competitionId: 'comp_elc', decimalOdds: 1.19, calibratedProbability: 0.80, fairProbability: 0.80, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_4c', competitionId: 'comp_bra', decimalOdds: 1.19, calibratedProbability: 0.80, fairProbability: 0.80, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
    makePoolLeg({ matchId: 'ml_4d', competitionId: 'comp_tur', decimalOdds: 1.19, calibratedProbability: 0.80, fairProbability: 0.80, overround: 1.04, probabilitySource: 'demargined_market', probabilitySourceLabel: 'de margined market' }),
  ];
  const legOptionsOut = searchSlipsWithStats(multiLegPool, {
    targetOdds: 2.0,
    maxLegs: 4,
    riskLevel: 'safe',
    nowIso: filterNowIso,
  });
  assert.ok(legOptionsOut.bestByLegCount && legOptionsOut.bestByLegCount.length === 4, 'bestByLegCount returns 1..4 options');
  for (const k of [1, 2, 3, 4] as const) {
    const opt = legOptionsOut.bestByLegCount.find((o) => o.legsCount === k);
    assert.ok(opt && opt.slip !== null, `Leg count ${k} option populated when reachable`);
  }
  assert.equal(
    legOptionsOut.bestByLegCount.filter((o) => o.isBest).length,
    1,
    'Exactly one option marked isBest'
  );
  const topSlip = legOptionsOut.slips[0];
  assert.equal(topSlip.calibrationFactor, 1, 'Upgraded probability legs do not double-shrink via legacy calibration table');
  assert.ok(topSlip.totalMarginCostPct > 0, 'Margin cost reported vs joint fair probability');
  assert.ok(topSlip.correlationBreakdownText.length > 0 && topSlip.marginBreakdownText.length > 0);
  assertCleanText(topSlip.correlationBreakdownText, 'correlationBreakdownText');
  assertCleanText(topSlip.marginBreakdownText, 'marginBreakdownText');

  // 8b. Ultra-short (<1.10) leg penalty avoids padding 1.05 when clean 2-leg exists at better prob/margin
  const ultraPool: SlipCandidateLeg[] = [
    makePoolLeg({ matchId: 'us_1', competitionId: 'comp_pl', decimalOdds: 1.42, calibratedProbability: 0.72, overround: 1.02 }),
    makePoolLeg({ matchId: 'us_2', competitionId: 'comp_pd', decimalOdds: 1.42, calibratedProbability: 0.72, overround: 1.02 }),
    makePoolLeg({ matchId: 'us_3_tiny', competitionId: 'comp_sa', decimalOdds: 1.05, calibratedProbability: 0.88, isUltraShort: true, overround: 1.09 }),
  ];
  const ultraRes = searchSlips(ultraPool, { targetOdds: 2.0, maxLegs: 4, riskLevel: 'safe', nowIso: filterNowIso });
  assert.equal(ultraRes[0].legsCount, 2, 'Prefers clean 2-leg slip without <1.10 filler');

  // 8c. Model estimate probability source label when no market price exists
  const modelOnlyPool = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'football',
      competitionIds: [],
      markets: [],
      oddsBasis: 'model_fair',
      bestPriceComparison: true,
      maxPriceAgeMinutes: 180,
      nowMs,
    },
    footballEntries: entries.map((e) => ({ ...e, snapshots: [] })),
    basketballEntries: [],
    flaggedFixtureIds: new Set(),
    skipDayFilter: true,
  });
  assert.ok(
    modelOnlyPool.candidates.length > 0 &&
      modelOnlyPool.candidates.every((c) => c.probabilitySourceLabel === 'model estimate, no market price'),
    'Model fair legs labeled "model estimate, no market price"'
  );

  // 8d. Built slip recording & summary verification (with cleanup so live DB isn't polluted)
  const testDate = '2099-12-31';
  const recorded = await recordBuiltSlip(
    { ...topSlip, targetOdds: 2.0 },
    'real',
    new Date(`${testDate}T12:00:00Z`)
  );
  assert.ok(recorded && recorded.id.startsWith(`builtslip_${testDate}_`), 'Built slip saved to built_slip_records');
  const summaryAfterRec = await getDailySlipRecordSummary();
  assert.ok(
    summaryAfterRec.records.some((r) => r.id === recorded.id),
    'Recorded built slip appears in getDailySlipRecordSummary'
  );
  const localDb = getLocalDatabase();
  if (localDb && recorded) {
    localDb.prepare('DELETE FROM built_slip_records WHERE id = ?').run(recorded.id);
  }

  console.log('\n=== 9. SSOT PARITY, RISKY ISOLATION, TRADEOFF & SAFE-WORD BAN TESTS ===');
  const { SLIP_RISK_RULES } = await import('../lib/tiers');
  const { HONEST_SLIP_NOTICE, RESPONSIBLE_GAMBLING_LINE } = await import('../lib/slips/slipStage2Summary');
  assert.equal(SLIP_RISK_RULES.safe.label, 'Lower risk');
  assert.equal(SLIP_RISK_RULES.safe.minCalibratedProbability, 0.72);
  assert.equal(SLIP_RISK_RULES.balanced.minCalibratedProbability, 0.72);
  assert.equal(SLIP_RISK_RULES.bold.label, 'Risky');

  for (const labelText of [
    SLIP_RISK_RULES.safe.label,
    SLIP_RISK_RULES.balanced.label,
    SLIP_RISK_RULES.bold.label,
    HONEST_SLIP_NOTICE,
    RESPONSIBLE_GAMBLING_LINE,
    topSlip.honestNotice,
    topSlip.responsibleFooter,
  ]) {
    assert.ok(!/\b(safe|safest|guaranteed|sure)\b/i.test(labelText), `Forbidden label word in "${labelText}"`);
  }

  // Risky-only markets (LOW, isSpeculative, goal_runs, passedBacktest: false) must NEVER enter Lower risk / Balanced
  const riskyOnlyPool: SlipCandidateLeg[] = [
    makePoolLeg({ matchId: 'rk_clean1', competitionId: 'comp_pl', decimalOdds: 1.42, calibratedProbability: 0.78, isTopPick: true, isAlternate: false }),
    makePoolLeg({ matchId: 'rk_clean2', competitionId: 'comp_pd', decimalOdds: 1.42, calibratedProbability: 0.78, isTopPick: true, isAlternate: false }),
    makePoolLeg({ matchId: 'rk_low', competitionId: 'comp_bl1', decimalOdds: 1.45, calibratedProbability: 0.74, confidenceTier: 'LOW', isTopPick: false, isAlternate: true }),
    makePoolLeg({ matchId: 'rk_spec', competitionId: 'comp_sa', decimalOdds: 1.45, calibratedProbability: 0.75, isSpeculative: true, isTopPick: false, isAlternate: true }),
    makePoolLeg({ matchId: 'rk_gr', competitionId: 'comp_fl1', marketCode: 'GOAL_RUNS_HOME_1P', marketGroup: 'goal_runs', decimalOdds: 1.45, calibratedProbability: 0.79, isTopPick: false, isAlternate: true }),
    makePoolLeg({ matchId: 'rk_unval', competitionId: 'comp_ded', decimalOdds: 1.45, calibratedProbability: 0.76, passedBacktest: false, isTopPick: false, isAlternate: true }),
  ];
  for (const mode of ['safe', 'balanced'] as const) {
    const res = searchSlipsWithStats(riskyOnlyPool, { targetOdds: 2.0, maxLegs: 4, riskLevel: mode, nowIso: filterNowIso });
    assert.ok(res.slips.length >= 1, `${mode} builds from clean topPick legs`);
    for (const l of res.slips[0].legs) {
      assert.ok(l.matchId === 'rk_clean1' || l.matchId === 'rk_clean2', `${mode} must reject LOW/Speculative/goal_runs/unvalidated legs`);
      assert.equal(l.isAlternate, false);
    }
  }
  const boldIsolate = searchSlipsWithStats(
    riskyOnlyPool.filter((l) => !l.matchId.startsWith('rk_clean')),
    { targetOdds: 2.1, maxLegs: 4, riskLevel: 'bold', nowIso: filterNowIso }
  );
  assert.ok(boldIsolate.slips.length >= 1, 'Risky mode admits LOW/Speculative/goal_runs/unvalidated legs');

  // Verify bandTradeoffText exists when 2 distinct leg counts hit target band
  assert.ok(
    typeof legOptionsOut.bandTradeoffText === 'string' && legOptionsOut.bandTradeoffText.includes('percent'),
    `bandTradeoffText populated: ${legOptionsOut.bandTradeoffText}`
  );
  assertCleanText(legOptionsOut.bandTradeoffText, 'bandTradeoffText');

  console.log('\n=== 10. BUILDER LEG SELECTION, VARIETY CAPS, REAL ODDS PREF & A/B BOOTSTRAP GATE ===');
  // 10a. All-market beam search beats Fixtures-only headline pick when alternate markets give higher joint probability
  // Fixtures picks: Over 2.5 · 61% @ 1.42 (2 legs -> 2.02 odds, 37.2% joint hit)
  // Builder picks: Over 1.5 / BTTS No / Under 3.5 · 87% @ 1.26 (3 legs -> 2.00 odds, 65.9% joint hit)
  const altMarketsPool: SlipCandidateLeg[] = [
    makePoolLeg({
      matchId: 'ab_m1',
      competitionId: 'comp_pl',
      marketCode: 'TOTAL_GOALS_O25',
      marketGroup: 'total_goals',
      selection: 'Over 2.5 goals',
      line: 2.5,
      decimalOdds: 1.42,
      calibratedProbability: 0.72, // Fixtures pick
      confidenceTier: 'HIGH',
      isTopPick: true,
      isAlternate: false,
    }),
    makePoolLeg({
      matchId: 'ab_m1',
      competitionId: 'comp_pl',
      marketCode: 'TOTAL_GOALS_O15',
      marketGroup: 'total_goals',
      selection: 'Over 1.5 goals',
      line: 1.5,
      decimalOdds: 1.26,
      calibratedProbability: 0.87,
      confidenceTier: 'HIGH',
      isTopPick: false,
      isAlternate: true,
    }),
    makePoolLeg({
      matchId: 'ab_m2',
      competitionId: 'comp_pd',
      marketCode: 'TOTAL_GOALS_O25',
      marketGroup: 'total_goals',
      selection: 'Over 2.5 goals',
      line: 2.5,
      decimalOdds: 1.42,
      calibratedProbability: 0.72,
      confidenceTier: 'HIGH',
      isTopPick: true,
      isAlternate: false,
    }),
    makePoolLeg({
      matchId: 'ab_m2',
      competitionId: 'comp_pd',
      marketCode: 'BTTS_NO',
      marketGroup: 'btts',
      selection: 'BTTS No',
      line: null,
      decimalOdds: 1.26,
      calibratedProbability: 0.87,
      confidenceTier: 'HIGH',
      isTopPick: false,
      isAlternate: true,
    }),
    makePoolLeg({
      matchId: 'ab_m3',
      competitionId: 'comp_sa',
      marketCode: 'TOTAL_GOALS_O25',
      marketGroup: 'total_goals',
      selection: 'Over 2.5 goals',
      line: 2.5,
      decimalOdds: 1.42,
      calibratedProbability: 0.72,
      confidenceTier: 'HIGH',
      isTopPick: true,
      isAlternate: false,
    }),
    makePoolLeg({
      matchId: 'ab_m3',
      competitionId: 'comp_sa',
      marketCode: 'TOTAL_GOALS_U35',
      marketGroup: 'total_goals',
      selection: 'Under 3.5 goals',
      line: 3.5,
      decimalOdds: 1.26,
      calibratedProbability: 0.87,
      confidenceTier: 'HIGH',
      isTopPick: false,
      isAlternate: true,
    }),
  ];
  const builderRes = searchSlipsWithStats(altMarketsPool, {
    targetOdds: 2.0,
    maxLegs: 4,
    riskLevel: 'safe',
    selectionScope: 'builder',
    nowIso: filterNowIso,
  });
  const controlRes = searchSlipsWithStats(altMarketsPool, {
    targetOdds: 2.0,
    maxLegs: 4,
    riskLevel: 'safe',
    selectionScope: 'fixtures_only',
    nowIso: filterNowIso,
  });
  assert.ok(builderRes.slips.length >= 1 && controlRes.slips.length >= 1, 'Both builder and control find 2.00 slips');
  assert.ok(
    builderRes.slips[0].combinedProbability > controlRes.slips[0].combinedProbability + 0.10,
    `Builder (${builderRes.slips[0].combinedProbability.toFixed(3)}) beats Fixtures-only (${controlRes.slips[0].combinedProbability.toFixed(3)})`
  );
  assert.ok(builderRes.slips[0].legs.every((l) => l.isAlternate), 'Builder chose higher-prob non-topPick markets');
  assert.ok(controlRes.slips[0].legs.every((l) => l.isTopPick === true), 'Control used strictly Fixtures top picks');

  const shadowControl = buildControlSlipForCandidatePool({
    builderSlip: builderRes.slips[0],
    candidates: altMarketsPool,
    searchOptions: { targetOdds: 2.0, maxLegs: 4, riskLevel: 'safe', nowIso: filterNowIso },
  });
  assert.ok(shadowControl && shadowControl.legs.every((l) => l.isTopPick === true), 'Shadow control helper builds Fixtures-only slip');

  // 10b. Variety caps: max 30% single market & max 2 identical per league on 10-leg slip
  const varietyPool: SlipCandidateLeg[] = [];
  const marketCycle = ['TOTAL_GOALS_O15', 'TOTAL_GOALS_O25', 'BTTS_YES', 'BTTS_NO', '1X2_HOME'];
  for (let i = 0; i < 16; i++) {
    const comp = i < 10 ? 'comp_pl' : 'comp_sa';
    for (const mkt of marketCycle) {
      varietyPool.push(
        makePoolLeg({
          matchId: `var_${i}`,
          competitionId: comp,
          marketCode: mkt,
          marketGroup: mkt.startsWith('BTTS') ? 'btts' : mkt.startsWith('1X2') ? '1x2' : 'total_goals',
          decimalOdds: 1.26,
          calibratedProbability: mkt === 'TOTAL_GOALS_O15' ? 0.85 : 0.80,
          isTopPick: mkt === 'TOTAL_GOALS_O15',
          isAlternate: mkt !== 'TOTAL_GOALS_O15',
        })
      );
    }
  }
  const tenLegRes = searchSlipsWithStats(varietyPool, {
    targetOdds: 10.0,
    maxLegs: 10,
    riskLevel: 'safe',
    maxSameLeagueLegs: 10,
    nowIso: filterNowIso,
  });
  assert.ok(tenLegRes.slips.length >= 1, '10-leg varied slip built');
  const tenLegs = tenLegRes.slips[0].legs;
  const maxAllowedPerMarket = Math.max(1, Math.floor(tenLegs.length * 0.30 + 1e-9));
  const marketCounts = new Map<string, number>();
  const leagueMarketCounts = new Map<string, number>();
  for (const l of tenLegs) {
    marketCounts.set(l.marketCode, (marketCounts.get(l.marketCode) ?? 0) + 1);
    const lmKey = `${l.competitionId}::${l.marketCode}`;
    leagueMarketCounts.set(lmKey, (leagueMarketCounts.get(lmKey) ?? 0) + 1);
  }
  for (const [mkt, cnt] of marketCounts.entries()) {
    assert.ok(cnt <= maxAllowedPerMarket, `Market ${mkt} count ${cnt} <= 30% cap (${maxAllowedPerMarket})`);
  }
  for (const [lmKey, cnt] of leagueMarketCounts.entries()) {
    assert.ok(cnt <= 2, `League+market ${lmKey} count ${cnt} <= 2`);
  }

  // 10c. Prefer real bookmaker prices over model_fair legs
  const realVsModelPool: SlipCandidateLeg[] = [
    makePoolLeg({
      matchId: 'rm_1',
      competitionId: 'comp_pl',
      marketCode: 'TOTAL_GOALS_O15',
      decimalOdds: 1.42,
      calibratedProbability: 0.78,
      oddsSourceType: 'real_bookmaker',
      bookmakerName: 'Bet365',
    }),
    makePoolLeg({
      matchId: 'rm_1',
      competitionId: 'comp_pl',
      marketCode: 'BTTS_YES',
      decimalOdds: 1.42,
      calibratedProbability: 0.80,
      oddsSourceType: 'model_fair',
      bookmakerName: 'Fair odds (model)',
      priceAgeMinutes: null,
    }),
    makePoolLeg({
      matchId: 'rm_2',
      competitionId: 'comp_pd',
      marketCode: 'BTTS_NO',
      decimalOdds: 1.42,
      calibratedProbability: 0.78,
      oddsSourceType: 'real_bookmaker',
      bookmakerName: 'Pinnacle',
    }),
  ];
  const realPrefRes = searchSlips(realVsModelPool, { targetOdds: 2.0, maxLegs: 2, riskLevel: 'safe', nowIso: filterNowIso });
  assert.ok(realPrefRes.length >= 1);
  assert.ok(
    realPrefRes[0].legs.every((l) => l.oddsSourceType === 'real_bookmaker'),
    'Builder prefers real bookmaker prices over slightly higher model_fair leg'
  );

  // 10d. A/B shadow comparison & 90% bootstrap safety gate
  const nowDate = new Date();
  const todayStr = nowDate.toISOString().slice(0, 10);
  const makeAbRow = (idx: number, builderWon: boolean, controlWon: boolean): SlipAbStoredPairRow => ({
    id: `ab_${idx}`,
    parentSource: 'built_slip',
    recordDate: todayStr,
    oddsBand: '1.5_to_2.5',
    targetOdds: 2.0,
    riskLevel: 'safe',
    oddsBasis: 'real',
    servedVariant: 'control',
    builderCombinedOdds: 2.0,
    builderCombinedProbability: 0.65,
    builderLegs: [],
    builderStatus: builderWon ? 'WON' : 'LOST',
    builderSettledOdds: builderWon ? 2.0 : 0,
    controlCombinedOdds: 2.0,
    controlCombinedProbability: 0.50,
    controlLegs: [],
    controlStatus: controlWon ? 'WON' : 'LOST',
    controlSettledOdds: controlWon ? 2.0 : 0,
    createdAt: nowDate.toISOString(),
    settledAt: nowDate.toISOString(),
  });

  // Under 30 samples -> gate stays closed ("Not yet proven better")
  const under30Rows = Array.from({ length: 29 }, (_, i) => makeAbRow(i, true, false));
  const under30Eval = evaluateSlipAbComparison(under30Rows, { now: nowDate });
  const under30Gate = getGateStatusForTargetOdds(2.0, under30Eval);
  assert.equal(under30Gate.passesGate, false, 'Band under 30 slips never passes gate');
  assert.equal(under30Gate.servedVariant, 'control');
  assert.equal(under30Gate.statusLabel, 'Not yet proven better');

  // 32 samples, tie (16/32 vs 16/32) -> CI90 lower < 0 -> gate stays closed
  const tieRows = Array.from({ length: 32 }, (_, i) => makeAbRow(i, i % 2 === 0, i % 2 === 1));
  const tieGate = getGateStatusForTargetOdds(2.0, evaluateSlipAbComparison(tieRows, { now: nowDate }));
  assert.equal(tieGate.passesGate, false, 'Tie at 32 slips fails 90% bootstrap interval');
  assert.equal(tieGate.statusLabel, 'Not yet proven better');

  // 40 samples, builder clearly ahead (32/40 vs 16/40) -> passes gate -> builder default
  const winRows = Array.from({ length: 40 }, (_, i) => makeAbRow(i, i < 32, i < 16));
  const winEval = evaluateSlipAbComparison(winRows, { now: nowDate });
  const winBand = winEval.bands.find((b) => b.bandId === '1.5_to_2.5')!;
  const winGate = getGateStatusForTargetOdds(2.0, winEval);
  assert.ok((winBand.ci90LowerPctPoints ?? -1) >= 0, `CI90 lower >= 0 (got ${winBand.ci90LowerPctPoints})`);
  assert.equal(winGate.passesGate, true, 'Proven band passes safety gate');
  assert.equal(winGate.servedVariant, 'builder');
  assert.equal(winGate.statusLabel, 'Default (proven)');

  console.log('Builder beam search, variety caps, real-price preference, & A/B 90% bootstrap gate verified.');

  console.log('\n=== 11. SLIP BUILDER UPGRADES (VARIANTS, MUTATIONS, KICKOFF, TRACKING, PRECOMPUTED) ===');
  const upgradeNowMs = filterNowMs;
  const upgradeNowIso = new Date(upgradeNowMs).toISOString();
  const koPast = new Date(upgradeNowMs - 10 * 60_000).toISOString();
  const ko15m = new Date(upgradeNowMs + 15 * 60_000).toISOString();
  const ko90m = new Date(upgradeNowMs + 90 * 60_000).toISOString();
  const ko180m = new Date(upgradeNowMs + 180 * 60_000).toISOString();
  const ko240m = new Date(upgradeNowMs + 240 * 60_000).toISOString();

  // Mix of started match + 4 future fixtures (with safer and higher-odds alternatives per fixture)
  const upgradePool: SlipCandidateLeg[] = [
    makePoolLeg({
      matchId: 'upg_started',
      competitionId: 'comp_pl',
      kickoffTime: koPast,
      marketCode: 'TOTAL_GOALS_O15',
      decimalOdds: 1.45,
      calibratedProbability: 0.78,
    }),
    makePoolLeg({
      matchId: 'upg_m1',
      competitionId: 'comp_pl',
      kickoffTime: ko180m,
      marketCode: 'TOTAL_GOALS_O15',
      selection: 'Over 1.5 goals',
      decimalOdds: 1.28,
      calibratedProbability: 0.86,
      uncertaintySpread: 0.04,
      confidenceTier: 'HIGH',
    }),
    makePoolLeg({
      matchId: 'upg_m1',
      competitionId: 'comp_pl',
      kickoffTime: ko180m,
      marketCode: 'TOTAL_GOALS_O25',
      selection: 'Over 2.5 goals',
      decimalOdds: 1.58,
      calibratedProbability: 0.73,
      uncertaintySpread: 0.06,
      confidenceTier: 'MEDIUM',
    }),
    makePoolLeg({
      matchId: 'upg_m2',
      competitionId: 'comp_pd',
      kickoffTime: ko15m,
      marketCode: 'BTTS_NO',
      selection: 'BTTS No',
      decimalOdds: 1.32,
      calibratedProbability: 0.84,
      uncertaintySpread: 0.03,
      confidenceTier: 'HIGH',
    }),
    makePoolLeg({
      matchId: 'upg_m2',
      competitionId: 'comp_pd',
      kickoffTime: ko15m,
      marketCode: 'TOTAL_GOALS_O25',
      selection: 'Over 2.5 goals',
      decimalOdds: 1.62,
      calibratedProbability: 0.73,
      uncertaintySpread: 0.05,
      confidenceTier: 'MEDIUM',
    }),
    makePoolLeg({
      matchId: 'upg_m3',
      competitionId: 'comp_sa',
      kickoffTime: ko90m,
      marketCode: 'TOTAL_GOALS_U35',
      selection: 'Under 3.5 goals',
      decimalOdds: 1.30,
      calibratedProbability: 0.85,
      uncertaintySpread: 0.03,
      confidenceTier: 'HIGH',
    }),
    makePoolLeg({
      matchId: 'upg_m3',
      competitionId: 'comp_sa',
      kickoffTime: ko90m,
      marketCode: '1X2_HOME',
      marketGroup: '1x2',
      selection: 'Home Win',
      decimalOdds: 1.64,
      calibratedProbability: 0.72,
      uncertaintySpread: 0.05,
      confidenceTier: 'MEDIUM',
    }),
    makePoolLeg({
      matchId: 'upg_m4',
      competitionId: 'comp_bl1',
      kickoffTime: ko240m,
      marketCode: 'DOUBLE_CHANCE_1X',
      marketGroup: 'double_chance',
      selection: 'Home or Draw',
      decimalOdds: 1.24,
      calibratedProbability: 0.87,
      uncertaintySpread: 0.03,
      confidenceTier: 'HIGH',
    }),
    makePoolLeg({
      matchId: 'upg_m4',
      competitionId: 'comp_bl1',
      kickoffTime: ko240m,
      marketCode: 'BTTS_YES',
      marketGroup: 'btts',
      selection: 'BTTS Yes',
      decimalOdds: 1.60,
      calibratedProbability: 0.73,
      uncertaintySpread: 0.05,
      confidenceTier: 'MEDIUM',
    }),
  ];

  const tUpgStart = performance.now();
  const upgSearch = searchSlipsWithStats(upgradePool, {
    targetOdds: 2.2,
    maxLegs: 4,
    riskLevel: 'balanced',
    minTier: 'MEDIUM',
    nowIso: upgradeNowIso,
    calibrationRows: calTable.byLegCount,
  });
  const tUpgElapsed = performance.now() - tUpgStart;
  assert.ok(tUpgElapsed < 2000, `Slip search responded in ${tUpgElapsed.toFixed(1)}ms (< 2000ms)`);
  assert.ok(upgSearch.variantSlips && upgSearch.variantSlips.length === 3, 'Returns 3 variant tabs (Safest, Balanced, Max odds)');

  const safestTab = upgSearch.variantSlips!.find((v) => v.variant === 'safest');
  const balancedTab = upgSearch.variantSlips!.find((v) => v.variant === 'balanced');
  const maxOddsTab = upgSearch.variantSlips!.find((v) => v.variant === 'max_odds');
  assert.ok(safestTab?.slip && balancedTab?.slip && maxOddsTab?.slip, 'All 3 variant tabs have a populated slip');
  assert.ok(
    maxOddsTab!.slip!.estimatedHitChancePct >= safestTab!.slip!.estimatedHitChancePct * 0.5 - 1e-6,
    `Max odds hit chance (${maxOddsTab!.slip!.estimatedHitChancePct}%) >= half Safest (${safestTab!.slip!.estimatedHitChancePct}%)`
  );
  assert.ok(
    maxOddsTab!.slip!.combinedOdds >= safestTab!.slip!.combinedOdds - 1e-6,
    'Max odds combinedOdds >= Safest combinedOdds'
  );

  for (const tab of upgSearch.variantSlips!) {
    const slip = tab.slip!;
    assert.ok(slip.legs.every((l) => l.matchId !== 'upg_started'), 'Started match excluded from slip');
    // Chronological order by kickoff
    for (let i = 1; i < slip.legs.length; i++) {
      assert.ok(
        Date.parse(slip.legs[i - 1].kickoffTime) <= Date.parse(slip.legs[i].kickoffTime),
        'Slip legs ordered chronologically by kickoff'
      );
    }
    assert.ok(slip.hitChanceRangePct, 'Hit chance range present');
    assert.ok(
      slip.hitChanceRangePct![0] <= slip.estimatedHitChancePct + 0.1 &&
        slip.hitChanceRangePct![1] >= slip.estimatedHitChancePct - 0.1,
      'Hit chance range brackets estimatedHitChancePct'
    );
    assert.ok(slip.locksAtText?.startsWith('Slip locks at '), `locksAtText formatted: ${slip.locksAtText}`);
    assert.ok(slip.summaryLine?.includes('chance. Weakest leg:'), `summaryLine formatted: ${slip.summaryLine}`);
    assert.ok(slip.weakestLegLabel && slip.weakestLegLabel.length > 0, 'weakestLegLabel populated');
    assertCleanText(slip.summaryLine!, 'slip.summaryLine');
    assertCleanText(slip.locksAtText!, 'slip.locksAtText');
    assert.ok(!/\b(edge|value)\b/i.test(slip.summaryLine!), 'No edge/value wording in summaryLine');
    if (slip.startsSoonNotice) {
      assertCleanText(slip.startsSoonNotice, 'slip.startsSoonNotice');
      assert.ok(!/\b(edge|value)\b/i.test(slip.startsSoonNotice), 'No edge/value wording in startsSoonNotice');
    }
    if (slip.legs.some((l) => l.matchId === 'upg_m2')) {
      assert.ok(
        slip.startsSoonNotice &&
          slip.startsSoonNotice.includes('Kickoff notice:') &&
          slip.startsSoonNotice.includes('starts in 15 minutes'),
        `Notice shown when leg starts within 30 minutes (got: ${slip.startsSoonNotice})`
      );
    }
  }

  // Test Push odds up and Make it safer mutations with correlation recomputation
  const baseSafeSlip = safestTab!.slip!;
  const pushedSlip = pushSlipOddsUp(
    baseSafeSlip,
    upgradePool,
    calTable.byLegCount,
    upgradeNowIso
  );
  assert.ok(pushedSlip !== null, 'Push odds up succeeded');
  assert.ok(pushedSlip!.combinedOdds > baseSafeSlip.combinedOdds, 'Push odds up increased combined odds');
  assert.ok(pushedSlip!.combinedProbability <= baseSafeSlip.combinedProbability, 'Push odds up adjusted hit chance');
  assert.ok(pushedSlip!.mutationDelta?.action === 'push_odds_up', 'mutationDelta records push_odds_up');
  assert.equal(pushedSlip!.mutationDelta?.beforeOdds, baseSafeSlip.combinedOdds);
  assert.equal(pushedSlip!.mutationDelta?.afterOdds, pushedSlip!.combinedOdds);

  const madeSaferSlip = makeSlipSafer(
    pushedSlip!,
    upgradePool,
    calTable.byLegCount,
    upgradeNowIso
  );
  assert.ok(madeSaferSlip !== null, 'Make it safer succeeded on pushed slip');
  assert.ok(madeSaferSlip!.combinedOdds < pushedSlip!.combinedOdds, 'Make it safer lowered odds');
  assert.ok(madeSaferSlip!.combinedProbability > pushedSlip!.combinedProbability, 'Make it safer increased hit chance');
  assert.ok(madeSaferSlip!.mutationDelta?.action === 'make_safer', 'mutationDelta records make_safer');

  // Test precomputed daily_slip_candidates upsert + read + cleanup
  const testPreDate = '2099-12-31';
  const insertedCands = await upsertDailySlipCandidates({
    candidateDate: testPreDate,
    oddsBasis: 'real',
    bestPriceComparison: false,
    candidates: upgradePool.filter((c) => c.matchId !== 'upg_started'),
    computedAt: upgradeNowIso,
  });
  assert.equal(insertedCands, 8, 'Precomputed candidates persisted to daily_slip_candidates');
  const readBackCands = await readDailySlipCandidates({
    candidateDate: testPreDate,
    oddsBasis: 'real',
    bestPriceComparison: false,
    maxStalenessMinutes: 20,
    nowMs: upgradeNowMs,
  });
  assert.ok(readBackCands && readBackCands.candidates.length === 8, 'Precomputed candidates read back fresh');
  if (localDb) {
    localDb.prepare('DELETE FROM daily_slip_candidates WHERE candidate_date = ?').run(testPreDate);
  }

  // Test Track this slip idempotency + automatic settlement + cleanup
  const trackNow = new Date('2099-06-15T10:00:00.000Z');
  const trackFix1 = 'test_track_m1';
  const trackFix2 = 'test_track_m2';
  const trackSlip = upgSearch.variantSlips![0].slip!;
  const trackSlipPatched = {
    ...trackSlip,
    legs: [
      { ...trackSlip.legs[0], matchId: trackFix1, marketCode: 'TOTAL_GOALS_O15', selection: 'Over 1.5 goals', line: 1.5, decimalOdds: 1.35 },
      { ...trackSlip.legs[1] ?? trackSlip.legs[0], matchId: trackFix2, marketCode: 'BTTS_NO', selection: 'BTTS No', line: null, decimalOdds: 1.45 },
    ],
  };

  if (localDb) {
    localDb
      .prepare(
        `INSERT OR REPLACE INTO matches (id, provider_id, competition_code, season, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, source)
         VALUES (?, ?, 'PL', '2026', 'h1', 'a1', 'Home 1', 'Away 1', ?, 'FINISHED', 2, 0, 'test'),
                (?, ?, 'PD', '2026', 'h2', 'a2', 'Home 2', 'Away 2', ?, 'FINISHED', 3, 0, 'test')`
      )
      .run(
        trackFix1,
        `prov_${trackFix1}`,
        '2099-06-15T12:00:00.000Z',
        trackFix2,
        `prov_${trackFix2}`,
        '2099-06-15T14:00:00.000Z'
      );
  }

  const firstTrack = await trackSlipInRecord(trackSlipPatched, 'real', trackNow);
  assert.equal(firstTrack.tracked, true, 'First trackSlipInRecord call saves slip');
  assert.equal(firstTrack.alreadyTracked, false);
  const secondTrack = await trackSlipInRecord(trackSlipPatched, 'real', trackNow);
  assert.equal(secondTrack.tracked, true);
  assert.equal(secondTrack.alreadyTracked, true, 'Second tap prevents duplicate row');
  assert.equal(secondTrack.record?.id, firstTrack.record?.id);

  if (localDb && firstTrack.record?.id) {
    // Check automatic settlement settled it to WON from final scores (2-0 and 3-0)
    await settleDailyRecordSlips(trackNow);
    const settledRow = localDb
      .prepare('SELECT status, settled_odds FROM built_slip_records WHERE id = ?')
      .get(firstTrack.record.id) as { status: string; settled_odds: number | null } | undefined;
    assert.equal(settledRow?.status, 'WON', 'Tracked slip settled automatically from final scores');

    // Cleanup synthetic test records
    localDb.prepare('DELETE FROM built_slip_records WHERE id = ?').run(firstTrack.record.id);
    localDb.prepare('DELETE FROM slip_ab_records WHERE record_date = ?').run('2099-06-15');
    localDb.prepare('DELETE FROM matches WHERE id IN (?, ?)').run(trackFix1, trackFix2);
  }

  console.log('Slip builder variants, Make it safer / Push odds up, kickoff checks, tracking & precomputed table verified.');

  console.log('\n=== 8. DAILY BEST, 1.50 TO 1.55 BAND & BAND RECORD TESTS ===');
  // 8A. Walk-forward backtest summary & Default N
  assert.equal(DAILY_BEST_DEFAULT_N, 10, 'Default N from OOS backtest is 10');
  assert.ok(DAILY_BEST_BACKTEST_SUMMARY.rows.length >= 7, 'Backtest includes N = 3,4,5,6,7,8,10');
  for (const row of DAILY_BEST_BACKTEST_SUMMARY.rows) {
    assert.equal(row.hiddenSmallSample, row.settledPicks < 30, `hiddenSmallSample matches <30 rule for N=${row.n}`);
    assert.ok(row.ci90LowerPct !== null && row.ci90UpperPct !== null, `90% CI present for N=${row.n}`);
  }

  // 8B. Daily best selection, one market per fixture, tie-break on lift, gates, never pad
  const dbNowMs = Date.now();
  const dbFutureKo = new Date(dbNowMs + 4 * 3_600_000).toISOString();
  const dbPastKo = new Date(dbNowMs - 60_000).toISOString();
  const makeDbCand = (overrides: Partial<SlipCandidateLeg> & { matchId: string }): SlipCandidateLeg => ({
    ...makePoolLeg({
      matchId: overrides.matchId,
      kickoffTime: dbFutureKo,
      ...overrides,
    }),
    isRecommendedByFixtures: overrides.isRecommendedByFixtures ?? true,
    isSpeculative: overrides.isSpeculative ?? false,
    isExperimental: overrides.isExperimental ?? false,
    passedBacktest: overrides.passedBacktest ?? true,
    sampleMatchesCount: overrides.sampleMatchesCount ?? 20,
    isThinHistory: overrides.isThinHistory ?? false,
    ...overrides,
  });

  const dbPool: SlipCandidateLeg[] = [
    // Fixture A has 2 eligible markets -> only best probability wins
    makeDbCand({
      matchId: 'db_fx_a',
      marketCode: 'TOTAL_GOALS_O15',
      selection: 'Over 1.5 goals',
      calibratedProbability: 0.78,
      liftOverBaseRate: 0.08,
      confidenceTier: 'HIGH',
      oddsSourceType: 'model_fair',
      decimalOdds: 1.28,
    }),
    makeDbCand({
      matchId: 'db_fx_a',
      marketCode: 'DC_1X',
      selection: 'Home or Draw',
      calibratedProbability: 0.84,
      liftOverBaseRate: 0.11,
      confidenceTier: 'HIGH',
      oddsSourceType: 'model_fair',
      decimalOdds: 1.19,
    }),
    // Fixture B & C tie on calibratedProbability 0.80 -> higher liftOverBaseRate ranks higher
    makeDbCand({
      matchId: 'db_fx_b',
      marketCode: 'BTTS_YES',
      selection: 'BTTS Yes',
      calibratedProbability: 0.80,
      liftOverBaseRate: 0.24,
      confidenceTier: 'HIGH',
      decimalOdds: 1.52,
      oddsSourceType: 'real_bookmaker',
    }),
    makeDbCand({
      matchId: 'db_fx_c',
      marketCode: 'TOTAL_GOALS_O15',
      selection: 'Over 1.5 goals',
      calibratedProbability: 0.80,
      liftOverBaseRate: 0.09,
      confidenceTier: 'HIGH',
      decimalOdds: 1.25,
      oddsSourceType: 'real_bookmaker',
    }),
    // Fixture D is MEDIUM tier -> allowed
    makeDbCand({
      matchId: 'db_fx_d',
      marketCode: 'DC_X2',
      selection: 'Draw or Away',
      calibratedProbability: 0.70,
      liftOverBaseRate: 0.07,
      confidenceTier: 'MEDIUM',
      decimalOdds: 1.44,
      oddsSourceType: 'real_bookmaker',
    }),
    // Disqualified fixtures: LOW tier, speculative, goal_runs, thin history, not recommended, started
    makeDbCand({ matchId: 'db_low', confidenceTier: 'LOW', calibratedProbability: 0.85 }),
    makeDbCand({ matchId: 'db_spec', isSpeculative: true, calibratedProbability: 0.88 }),
    makeDbCand({ matchId: 'db_gr', marketGroup: 'goal_runs', isExperimental: true, calibratedProbability: 0.89 }),
    makeDbCand({ matchId: 'db_thin', isThinHistory: true, calibratedProbability: 0.87 }),
    makeDbCand({ matchId: 'db_abstain', isRecommendedByFixtures: false, calibratedProbability: 0.86 }),
    makeDbCand({ matchId: 'db_started', kickoffTime: dbPastKo, calibratedProbability: 0.90 }),
  ];

  const dbResult = buildDailyBestFromCandidates(dbPool, { requestedN: 10, nowMs: dbNowMs });
  assert.equal(dbResult.selectedN, 10);
  assert.equal(dbResult.totalQualifyingToday, 4, 'Exactly 4 qualifying fixtures');
  assert.equal(dbResult.picks.length, 4, 'Never pads when fewer than N qualify');
  assert.equal(dbResult.picks[0].matchId, 'db_fx_a');
  assert.equal(dbResult.picks[0].marketCode, 'DC_1X', 'Best market chosen per fixture');
  assert.equal(dbResult.picks[0].decimalOdds, null, 'Unpriced pick stores decimalOdds = null');
  assert.equal(dbResult.picks[1].matchId, 'db_fx_b', 'Probability tie broken by higher liftOverBaseRate');
  assert.equal(dbResult.picks[2].matchId, 'db_fx_c');
  assert.equal(dbResult.picks[3].matchId, 'db_fx_d');
  assert.ok(dbResult.backtestRows.every((r) => !r.hiddenSmallSample && r.settledPicks >= 30));

  // 8C. 1.50 to 1.55 band search: real stored bookmaker prices ONLY, 1-3 legs, best 3, fixed note
  const band150NowIso = new Date(dbNowMs).toISOString();
  // Model-fair only pool must produce 0 slips for 1.50 to 1.55
  const modelFairOnly150: SlipCandidateLeg[] = [
    makeDbCand({ matchId: 'b150_mf1', oddsSourceType: 'model_fair', decimalOdds: 1.52, calibratedProbability: 0.78 }),
    makeDbCand({ matchId: 'b150_mf2', oddsSourceType: 'model_fair', decimalOdds: 1.24, calibratedProbability: 0.84 }),
    makeDbCand({ matchId: 'b150_mf3', oddsSourceType: 'model_fair', decimalOdds: 1.23, calibratedProbability: 0.83 }),
  ];
  const mfSearch150 = searchSlipsWithStats(modelFairOnly150, {
    targetOdds: 1.53,
    bandId: '1.50_to_1.55',
    minLegs: 1,
    maxLegs: 3,
    minCombinedOdds: 1.50,
    maxCombinedOdds: 1.55,
    allowClosestFallback: false,
    nowIso: band150NowIso,
    calibrationRows: calTable.byLegCount,
  });
  assert.equal(mfSearch150.slips.length, 0, '1.50 to 1.55 rejects model fair odds completely');

  // Real priced pool containing both 1-leg and 2-leg and 3-leg valid slips in [1.50, 1.55]
  const realPool150: SlipCandidateLeg[] = [
    makeDbCand({ matchId: 'r150_1', competitionId: 'comp_pl', oddsSourceType: 'real_bookmaker', decimalOdds: 1.52, calibratedProbability: 0.78 }),
    makeDbCand({ matchId: 'r150_2', competitionId: 'comp_pd', oddsSourceType: 'real_bookmaker', decimalOdds: 1.24, calibratedProbability: 0.84 }),
    makeDbCand({ matchId: 'r150_3', competitionId: 'comp_sa', oddsSourceType: 'real_bookmaker', decimalOdds: 1.23, calibratedProbability: 0.83 }),
    makeDbCand({ matchId: 'r150_4', competitionId: 'comp_bl1', oddsSourceType: 'real_bookmaker', decimalOdds: 1.54, calibratedProbability: 0.75 }),
    makeDbCand({ matchId: 'r150_5', competitionId: 'comp_fl1', oddsSourceType: 'real_bookmaker', decimalOdds: 1.15, calibratedProbability: 0.88 }),
    makeDbCand({ matchId: 'r150_6', competitionId: 'comp_ded', oddsSourceType: 'real_bookmaker', decimalOdds: 1.16, calibratedProbability: 0.87 }),
    makeDbCand({ matchId: 'r150_7', competitionId: 'comp_ppl', oddsSourceType: 'real_bookmaker', decimalOdds: 1.15, calibratedProbability: 0.86 }),
  ];
  const realSearch150 = searchSlipsWithStats(realPool150, {
    targetOdds: 1.53,
    bandId: '1.50_to_1.55',
    minLegs: 1,
    maxLegs: 3,
    minCombinedOdds: 1.50,
    maxCombinedOdds: 1.55,
    maxResults: 3,
    allowClosestFallback: false,
    nowIso: band150NowIso,
    calibrationRows: calTable.byLegCount,
  });
  assert.equal(realSearch150.slips.length, 3, 'Returns best 3 distinct priced slips in 1.50 to 1.55');
  for (const s of realSearch150.slips) {
    assert.ok(s.legsCount >= 1 && s.legsCount <= 3, `Legs count ${s.legsCount} in [1, 3]`);
    assert.ok(s.combinedOdds >= 1.50 && s.combinedOdds <= 1.55, `Odds ${s.combinedOdds} in [1.50, 1.55]`);
    assert.equal(s.includesModelFairOdds, false, 'No model fair odds included');
    assert.equal(
      s.honestNotice,
      'At these odds a slip lands about 2 times in 3 at best.',
      'Fixed 1.50 to 1.55 note matches requirement'
    );
    assert.ok(s.hitChanceRangePct && s.hitChanceRangePct.length === 2, 'Hit chance range shown');
    assertCleanText(s.honestNotice, '1.50 to 1.55 honestNotice');
    assertCleanText(s.targetProximityLabel, '1.50 to 1.55 targetProximityLabel');
  }
  assert.ok(
    realSearch150.slips[0].estimatedHitChancePct >= realSearch150.slips[1].estimatedHitChancePct - 1e-6 &&
      realSearch150.slips[1].estimatedHitChancePct >= realSearch150.slips[2].estimatedHitChancePct - 1e-6,
    'Returned 1.50 to 1.55 slips are ordered by hit chance descending'
  );

  // 8D. Daily best & 1.50 to 1.55 persistence + auto-settlement + Band record < 30 filter
  const recDate = '2098-09-10';
  const recNow = new Date('2098-09-10T08:00:00.000Z');
  const recDailyBest = buildDailyBestFromCandidates(
    [
      makeDbCand({ matchId: 'rec_db_m1', kickoffTime: '2098-09-10T18:00:00.000Z', marketCode: 'TOTAL_GOALS_O15', calibratedProbability: 0.82, decimalOdds: 1.30, oddsSourceType: 'real_bookmaker' }),
      makeDbCand({ matchId: 'rec_db_m2', kickoffTime: '2098-09-10T20:00:00.000Z', marketCode: 'BTTS_NO', calibratedProbability: 0.76, decimalOdds: 1.52, oddsSourceType: 'real_bookmaker' }),
    ],
    { requestedN: 10, nowMs: recNow.getTime(), recordDate: recDate }
  );
  if (localDb) {
    localDb.prepare('DELETE FROM daily_slip_sets WHERE slip_date = ?').run(recDate);
    localDb.prepare('DELETE FROM built_slip_records WHERE record_date = ?').run(recDate);
    localDb.prepare('DELETE FROM slip_ab_records WHERE record_date = ?').run(recDate);

    try {
      localDb
        .prepare(
          `INSERT OR REPLACE INTO matches (id, provider_id, competition_code, season, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, source)
           VALUES ('rec_db_m1', 'prov_rec_db_m1', 'PL', '2026', 'h1', 'a1', 'Home A', 'Away A', '2098-09-10T18:00:00.000Z', 'FINISHED', 2, 1, 'test'),
                  ('rec_db_m2', 'prov_rec_db_m2', 'PD', '2026', 'h2', 'a2', 'Home B', 'Away B', '2098-09-10T20:00:00.000Z', 'FINISHED', 1, 0, 'test')`
        )
        .run();

      const dbSavedId = await ensureDailyBestListSaved({
        dailyBest: recDailyBest,
        candidates: dbPool,
        now: recNow,
      });
      assert.ok(dbSavedId, 'Daily best list saved cleanly');

      const b150Saved = await saveBand150SlipsToRecord([
        {
          ...realSearch150.slips[0],
          legs: [{ ...realSearch150.slips[0].legs[0], matchId: 'rec_db_m2', marketCode: 'BTTS_NO', decimalOdds: 1.52 }],
          combinedOdds: 1.52,
        },
      ], recNow);
      assert.equal(b150Saved, 1, '1.50 to 1.55 slip saved cleanly');

      await settleDailyRecordSlips(recNow);
      const dbRow = localDb
        .prepare('SELECT status, settled_odds FROM daily_slip_sets WHERE id = ?')
        .get(dbSavedId) as { status: string; settled_odds: number | null } | undefined;
      assert.equal(dbRow?.status, 'WON', 'Daily best list settled to WON automatically');
      assert.equal(dbRow?.settled_odds, 100, 'Daily best list settled_odds stores 100% hit rate');

      const b150Rows = localDb
        .prepare("SELECT status FROM built_slip_records WHERE record_date = ? AND target_odds BETWEEN 1.50 AND 1.55")
        .all(recDate) as Array<{ status: string }>;
      assert.equal(b150Rows[0]?.status, 'WON', '1.50 to 1.55 slip settled to WON automatically');
    } finally {
      localDb.prepare('DELETE FROM daily_slip_sets WHERE slip_date = ?').run(recDate);
      localDb.prepare('DELETE FROM built_slip_records WHERE record_date = ?').run(recDate);
      localDb.prepare('DELETE FROM slip_ab_records WHERE record_date = ?').run(recDate);
      localDb.prepare("DELETE FROM matches WHERE id IN ('rec_db_m1', 'rec_db_m2')").run();
    }
  }

  // Band record < 30 hiding verification
  const syntheticBandRows = [
    ...Array.from({ length: 30 }, (_, idx) => ({
      id: `band150_win_${idx}`,
      recordDate: '2026-10-01',
      targetOdds: 1.53,
      bandId: '1.50_to_1.55',
      style: 'safest' as const,
      oddsBasis: 'real' as const,
      combinedOdds: 1.52,
      combinedProbability: 0.72,
      settledOdds: 1.52,
      status: (idx < 21 ? 'WON' : 'LOST') as 'WON' | 'LOST',
      legsCount: 1,
      activeLegsCount: 1,
      voidedLegsCount: 0,
      legs: [],
      createdAt: '2026-10-01T00:00:00.000Z',
      firstKickoffUtc: '2026-10-01T12:00:00.000Z',
      settledAt: '2026-10-01T14:00:00.000Z',
    })),
    ...Array.from({ length: 12 }, (_, idx) => ({
      id: `daily_best_small_${idx}`,
      recordDate: '2026-10-01',
      targetOdds: 0,
      bandId: 'daily_best',
      style: 'daily_best' as const,
      oddsBasis: 'real' as const,
      combinedOdds: 1.40,
      combinedProbability: 0.78,
      settledOdds: 80,
      status: 'WON' as const,
      legsCount: 5,
      activeLegsCount: 5,
      voidedLegsCount: 0,
      legs: [],
      createdAt: '2026-10-01T00:00:00.000Z',
      firstKickoffUtc: '2026-10-01T12:00:00.000Z',
      settledAt: '2026-10-01T14:00:00.000Z',
    })),
  ];
  const bandCards = buildSlipBandRecordCards(syntheticBandRows);
  const card150 = bandCards.find((b) => b.bandId === '1.50_to_1.55')!;
  const cardDailyBest = bandCards.find((b) => b.bandId === 'daily_best')!;
  assert.equal(card150.slips, 30);
  assert.equal(card150.hits, 21);
  assert.equal(card150.hitRatePct, 70);
  assert.equal(card150.sampleSize, 30);
  assert.equal(card150.hiddenSmallSample, false, 'Band with 30 settled slips is visible');
  assert.equal(cardDailyBest.sampleSize, 12);
  assert.equal(cardDailyBest.hiddenSmallSample, true, 'Band under 30 settled slips is hidden');

  const mixedDailyBestSettlement = computeDailyBestSettlementFromLegs([
    { ...sampleLegs[0], legStatus: 'WON' },
    { ...sampleLegs[0], matchId: 'm2', legStatus: 'WON' },
    { ...sampleLegs[0], matchId: 'm3', legStatus: 'LOST' },
  ]);
  assert.equal(mixedDailyBestSettlement.status, 'WON');
  assert.equal(mixedDailyBestSettlement.settledOdds, 66.67);

  console.log('Daily best, 1.50 to 1.55 band, settlement & Band record cards verified.');
  console.log('\nALL SLIP BUILDER TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
