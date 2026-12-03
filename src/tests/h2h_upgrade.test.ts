import assert from 'assert';
import {
  buildH2HFeatureBundle,
  computeH2HMarketAdjustment,
  mapMarketCodeToH2HFamily,
  DEFAULT_H2H_MIN_MEETINGS,
  type H2HMeetingRecord,
} from '../lib/prediction/h2hEngine';
import {
  getH2HCalibratedConfig,
  getH2HFamilyParams,
  getLeagueH2HModeSync,
  setLeagueH2HModeSync,
  isH2HPromotedForLeagueMarket,
} from '../lib/prediction/h2hConfigStore';
import { matchesStore } from '../lib/data/matchesStore';
import { getLeagueCapabilities } from '../lib/prediction/calibratedParams';
import { DixonColesV25Evaluator } from '../lib/prediction/v25/v25Evaluator';
import { generateFootballExplanation, buildFootballMarketBoard } from '../lib/prediction/explanationGenerator';
import { redactExplanationForTier } from '../lib/auth/tierAccess';
import { isDisabledRecommendationMarket } from '../lib/markets';
import { FixtureContext } from '../types';

function hasDisallowedPunctuation(text?: string | null): boolean {
  if (!text) return false;
  return text.includes('-') || text.includes('_');
}

async function runTests() {
  console.log('--- STARTING HEAD-TO-HEAD (H2H) UPGRADE TESTS ---');

  // 1. Feature Builder: <= 8 meetings, 5y lookback, zero leakage, venue splits, recency & manager decay
  {
    const kickoff = '2026-12-03T15:00:00Z';
    const syntheticMeetings: H2HMeetingRecord[] = [
      // Future match — MUST be filtered out (zero leakage)
      {
        date: '2026-12-10T15:00:00Z',
        season: '2026/27',
        competitionCode: 'SC0',
        homeTeam: 'Alpha',
        awayTeam: 'Beta',
        homeGoals: 5,
        awayGoals: 0,
        isSimilarManagerContext: true,
      },
      // Older than 5 years — MUST be filtered out
      {
        date: '2020-01-15T15:00:00Z',
        season: '2019/20',
        competitionCode: 'SC0',
        homeTeam: 'Beta',
        awayTeam: 'Alpha',
        homeGoals: 4,
        awayGoals: 0,
        isSimilarManagerContext: true,
      },
      // 9 valid meetings in last 5 years across league & cup — only 8 most recent kept
      {
        date: '2026-10-01T15:00:00Z',
        season: '2026/27',
        competitionCode: 'FAC',
        homeTeam: 'Alpha',
        awayTeam: 'Beta',
        homeGoals: 2,
        awayGoals: 1,
        totalCorners: 11,
        totalCards: 6,
        referee: 'J Ref',
        isSimilarManagerContext: true,
      },
      {
        date: '2026-04-01T15:00:00Z',
        season: '2025/26',
        competitionCode: 'SC0',
        homeTeam: 'Beta',
        awayTeam: 'Alpha',
        homeGoals: 1,
        awayGoals: 1,
        totalCorners: 9,
        totalCards: 5,
        isSimilarManagerContext: true,
      },
      {
        date: '2025-11-01T15:00:00Z',
        season: '2025/26',
        competitionCode: 'SC0',
        homeTeam: 'Alpha',
        awayTeam: 'Beta',
        homeGoals: 3,
        awayGoals: 1,
        totalCorners: 12,
        totalCards: 4,
        isSimilarManagerContext: true,
      },
      {
        date: '2025-02-01T15:00:00Z',
        season: '2024/25',
        competitionCode: 'SC0',
        homeTeam: 'Beta',
        awayTeam: 'Alpha',
        homeGoals: 0,
        awayGoals: 2,
        totalCorners: 8,
        totalCards: 5,
        isSimilarManagerContext: true,
      },
      {
        date: '2024-09-01T15:00:00Z',
        season: '2024/25',
        competitionCode: 'SC0',
        homeTeam: 'Alpha',
        awayTeam: 'Beta',
        homeGoals: 1,
        awayGoals: 0,
        totalCorners: 10,
        totalCards: 6,
        isSimilarManagerContext: false,
      },
      {
        date: '2024-02-01T15:00:00Z',
        season: '2023/24',
        competitionCode: 'SC0',
        homeTeam: 'Beta',
        awayTeam: 'Alpha',
        homeGoals: 2,
        awayGoals: 2,
        totalCorners: 10,
        totalCards: 4,
        isSimilarManagerContext: true,
      },
      {
        date: '2023-08-01T15:00:00Z',
        season: '2023/24',
        competitionCode: 'SC0',
        homeTeam: 'Alpha',
        awayTeam: 'Beta',
        homeGoals: 2,
        awayGoals: 0,
        totalCorners: 9,
        totalCards: 3,
        isSimilarManagerContext: true,
      },
      {
        date: '2023-01-01T15:00:00Z',
        season: '2022/23',
        competitionCode: 'SC0',
        homeTeam: 'Beta',
        awayTeam: 'Alpha',
        homeGoals: 1,
        awayGoals: 1,
        totalCorners: 7,
        totalCards: 2,
        isSimilarManagerContext: true,
      },
      {
        date: '2022-03-01T15:00:00Z',
        season: '2021/22',
        competitionCode: 'SC0',
        homeTeam: 'Alpha',
        awayTeam: 'Beta',
        homeGoals: 0,
        awayGoals: 4,
        isSimilarManagerContext: true,
      },
    ];

    const bundle = buildH2HFeatureBundle('Alpha', 'Beta', syntheticMeetings, {
      kickoffTime: kickoff,
      expectedHomeXg: 1.5,
      expectedAwayXg: 1.1,
      expectedCorners: 9.5,
      expectedCards: 3.5,
      referee: 'J Ref',
    });

    assert.strictEqual(bundle.meetingsCount, 8, 'Must cap to 8 valid pre-kickoff meetings within 5 years');
    assert.strictEqual(bundle.sameVenue.n, 4, 'Must track same-venue meeting count');
    assert.strictEqual(bundle.reverseVenue.n, 4, 'Must track reverse-venue meeting count');
    assert.strictEqual(bundle.refereeMatchCount, 1, 'Must match referee meetings when known');
    assert(bundle.effectiveSampleSize > 0 && bundle.effectiveSampleSize < bundle.meetingsCount, 'Effective n reflects recency/venue/manager downweighting');
    console.log('✓ PASS [Feature Builder]: 8-meeting cap, 5y lookback, zero leakage, venue splits, referee count');
  }

  // 2. Shrinkage, Probability Cap, and Below-Minimum H2H Behavior (n < 3)
  {
    const famParams = {
      kappa: 6,
      weight: 1.4,
      maxProbShift: 0.08,
      conflictPenaltyScale: 0.65,
      minMeetings: DEFAULT_H2H_MIN_MEETINGS,
    };

    const twoMeetings: H2HMeetingRecord[] = [
      {
        date: '2026-09-01T15:00:00Z',
        season: '2026/27',
        competitionCode: 'PL',
        homeTeam: 'Home FC',
        awayTeam: 'Away FC',
        homeGoals: 0,
        awayGoals: 3,
        totalCards: 8,
        isSimilarManagerContext: true,
      },
      {
        date: '2026-02-01T15:00:00Z',
        season: '2025/26',
        competitionCode: 'PL',
        homeTeam: 'Away FC',
        awayTeam: 'Home FC',
        homeGoals: 3,
        awayGoals: 0,
        totalCards: 7,
        isSimilarManagerContext: true,
      },
    ];

    const smallBundle = buildH2HFeatureBundle('Home FC', 'Away FC', twoMeetings, {
      kickoffTime: '2026-12-03T15:00:00Z',
      expectedHomeXg: 1.5,
      expectedAwayXg: 1.0,
    });
    const smallAdj = computeH2HMarketAdjustment({
      marketCode: 'CARDS_O45',
      baselineProb: 0.60,
      bundle: smallBundle,
      homeTeam: 'Home FC',
      awayTeam: 'Away FC',
      familyParams: famParams,
      promotedForLeagueMarket: true,
    });
    assert.strictEqual(smallAdj.sufficientHistory, false);
    assert.strictEqual(smallAdj.delta, 0);
    assert.strictEqual(smallAdj.adjustedProb, 0.60);
    assert.strictEqual(smallAdj.effectLine, 'Not enough meetings to use H2H');

    // Larger sample n=8 vs n=3 shrinkage check + maxProbShift cap
    const makeMeetings = (count: number): H2HMeetingRecord[] =>
      Array.from({ length: count }, (_, i) => ({
        date: new Date(Date.UTC(2026, 10 - i, 1, 15, 0, 0)).toISOString(),
        season: '2025/26',
        competitionCode: 'PL',
        homeTeam: i % 2 === 0 ? 'Home FC' : 'Away FC',
        awayTeam: i % 2 === 0 ? 'Away FC' : 'Home FC',
        homeGoals: 2,
        awayGoals: 2,
        totalCards: 9,
        isSimilarManagerContext: true,
      }));

    const b3 = buildH2HFeatureBundle('Home FC', 'Away FC', makeMeetings(3), {
      kickoffTime: '2026-12-03T15:00:00Z',
      expectedHomeXg: 1.4,
      expectedAwayXg: 1.2,
      expectedCards: 3.5,
    });
    const b8 = buildH2HFeatureBundle('Home FC', 'Away FC', makeMeetings(8), {
      kickoffTime: '2026-12-03T15:00:00Z',
      expectedHomeXg: 1.4,
      expectedAwayXg: 1.2,
      expectedCards: 3.5,
    });

    const adj3 = computeH2HMarketAdjustment({
      marketCode: 'CARDS_O45',
      baselineProb: 0.55,
      bundle: b3,
      homeTeam: 'Home FC',
      awayTeam: 'Away FC',
      familyParams: famParams,
      promotedForLeagueMarket: true,
    });
    const adj8 = computeH2HMarketAdjustment({
      marketCode: 'CARDS_O45',
      baselineProb: 0.55,
      bundle: b8,
      homeTeam: 'Home FC',
      awayTeam: 'Away FC',
      familyParams: famParams,
      promotedForLeagueMarket: true,
    });

    assert(adj8.shrinkage > adj3.shrinkage, 'More H2H meetings must yield stronger shrinkage factor');
    assert(adj8.delta >= adj3.delta, 'Larger sample must carry greater or equal H2H shift');
    assert(Math.abs(adj8.delta) <= famParams.maxProbShift + 1e-6, 'Shift must obey maxProbShift cap');

    // Verify evaluator does NOT activate marketChoiceScore when n < 3 even in h2h mode
    const plCap = getLeagueCapabilities('PL');
    const noH2HCtx: FixtureContext = {
      fixtureId: 'test_h2h_under_min',
      homeTeamName: 'Completely Rare Home Club XYZ',
      awayTeamName: 'Completely Rare Away Club ZYX',
      competitionCode: 'PL',
      competitionName: 'Premier League',
      kickoffTime: '2026-12-05T15:00:00Z',
      homeAttackRating: 1.30,
      homeDefenseRating: 0.90,
      awayAttackRating: 0.95,
      awayDefenseRating: 1.15,
      homeXg: 1.85,
      awayXg: 0.95,
      leagueCapabilities: plCap,
      uncertaintyScore: 0.08,
      dataCoverageScore: 0.90,
      sampleSizeMatches: 25,
      homeSampleMatches: 25,
      awaySampleMatches: 25,
      hasRealTeamStrength: true,
    };
    const baseEvalNoH2H = DixonColesV25Evaluator.evaluateFixture({ ...noH2HCtx, h2hModeOverride: 'baseline' });
    const h2hEvalNoH2H = DixonColesV25Evaluator.evaluateFixture({ ...noH2HCtx, h2hModeOverride: 'h2h' });
    assert.strictEqual(h2hEvalNoH2H.h2hPanel?.sufficientHistory, false);
    assert.strictEqual(h2hEvalNoH2H.h2hPanel?.effectLine, 'Not enough meetings to use H2H');
    assert.strictEqual(h2hEvalNoH2H.topPick?.marketChoiceScore, undefined, 'n < 3 must NOT set marketChoiceScore');
    assert.strictEqual(h2hEvalNoH2H.topPick?.marketCode, baseEvalNoH2H.topPick?.marketCode, 'n < 3 must keep baseline headline');
    console.log('✓ PASS [Shrinkage & Min Threshold]: shrinkage grows with n, cap respected, n<3 applies 0 shift');
  }

  // 3. Real SQLite Case Study: St Johnstone vs St Mirren (SC0) returns to baseline probability & tier
  {
    const refKickoff = '2026-12-03T15:00:00Z';
    const sjH2H = matchesStore.getHeadToHeadMeetingsSync('St Johnstone', 'St Mirren', refKickoff);
    assert(sjH2H.meetings.length >= 6, `Expected >= 6 real SC0 H2H meetings, got ${sjH2H.meetings.length}`);

    const sc0Cap = getLeagueCapabilities('SC0');
    const sjCtx: FixtureContext = {
      fixtureId: 'test_sc0_st_johnstone_vs_st_mirren',
      homeTeamName: 'St Johnstone',
      awayTeamName: 'St Mirren',
      competitionCode: 'SC0',
      competitionName: 'Scottish Premiership',
      kickoffTime: refKickoff,
      homeAttackRating: 1.18,
      homeDefenseRating: 0.90,
      awayAttackRating: 0.94,
      awayDefenseRating: 1.08,
      homeXg: 1.72,
      awayXg: 0.98,
      expectedCornersHome: 5.2,
      expectedCornersAway: 4.5,
      expectedCards: 3.8,
      leagueCapabilities: sc0Cap,
      uncertaintyScore: 0.08,
      dataCoverageScore: 0.90,
      sampleSizeMatches: 25,
      homeSampleMatches: 25,
      awaySampleMatches: 25,
      hasRealTeamStrength: true,
    };

    const baseRes = DixonColesV25Evaluator.evaluateFixture({ ...sjCtx, h2hModeOverride: 'baseline' });
    const h2hRes = DixonColesV25Evaluator.evaluateFixture({ ...sjCtx, h2hModeOverride: 'h2h' });

    const dc1xBase = baseRes.predictions.find(p => p.marketCode === 'DC_1X');
    const dc1xH2H = h2hRes.predictions.find(p => p.marketCode === 'DC_1X');
    assert(dc1xBase && dc1xH2H, 'DC_1X candidate must exist');
    assert.strictEqual(dc1xH2H.h2hConflictDetected, false, 'Conflict penalty must NOT apply to unpromoted result/DC markets');
    assert.strictEqual(dc1xH2H.h2hDelta ?? 0, 0, 'Unpromoted DC_1X must have 0 H2H probability delta');
    assert.strictEqual(dc1xH2H.calibratedProbability, dc1xBase.calibratedProbability, 'DC_1X must keep exact baseline probability');
    assert.strictEqual(dc1xH2H.confidenceTier, dc1xBase.confidenceTier, 'DC_1X must keep exact baseline tier');
    assert.strictEqual(h2hRes.topPick?.marketCode, baseRes.topPick?.marketCode, 'SC0 headline must match baseline when unpromoted');

    assert(h2hRes.h2hPanel?.sufficientHistory === true);
    assert((h2hRes.h2hPanel?.meetingsCount ?? 0) >= 6);
    assert(!hasDisallowedPunctuation(h2hRes.h2hPanel?.effectLine), `h2hPanel.effectLine must have zero hyphens/underscores: ${h2hRes.h2hPanel?.effectLine}`);
    assert(!hasDisallowedPunctuation(h2hRes.h2hPanel?.resultsSummary), `h2hPanel.resultsSummary must have zero hyphens/underscores: ${h2hRes.h2hPanel?.resultsSummary}`);

    // Dual With / Without H2H Market Board + Tier Redaction check
    const board = buildFootballMarketBoard({
      predictions: h2hRes.predictions,
      topPick: h2hRes.topPick,
      context: sjCtx,
    });
    assert(board.length > 0, 'Market board should be non-empty');
    const boardDc1x = board.find(b => b.marketCode === 'DC_1X');
    if (boardDc1x) {
      assert.strictEqual(
        boardDc1x.probabilityWithH2H,
        boardDc1x.probabilityWithoutH2H,
        'Market board must keep unpromoted DC_1X equal With/Without H2H'
      );
    }

    const exp = generateFootballExplanation({
      fixture: {
        id: sjCtx.fixtureId,
        sport: 'football',
        competition: {
          id: 'sc0',
          code: 'SC0',
          name: 'Scottish Premiership',
          country: 'Scotland',
          tier: 1,
        },
        kickoffTime: refKickoff,
        status: 'TIMED',
        homeTeam: { id: 'sj', name: 'St Johnstone', shortName: 'St Johnstone' },
        awayTeam: { id: 'sm', name: 'St Mirren', shortName: 'St Mirren' },
      },
      evaluation: {
        topPick: h2hRes.topPick,
        predictions: h2hRes.predictions,
        h2hPanel: h2hRes.h2hPanel,
        activeH2HMode: h2hRes.activeH2HMode,
        shadowH2HTopPick: h2hRes.shadowH2HTopPick,
      },
      context: sjCtx,
    });
    assert(exp.h2hPanel?.sufficientHistory === true, 'Explanation must include h2hPanel');
    const proRedacted = redactExplanationForTier(exp, 'pro', 0)!;
    const freeRedacted = redactExplanationForTier(exp, 'free', 0)!;
    assert(Boolean(proRedacted.h2hPanel), 'Pro tier must keep Head to head panel');
    assert.strictEqual(freeRedacted.h2hPanel, undefined, 'Free tier must redact Head to head panel');
    console.log(
      `✓ PASS [St Johnstone vs St Mirren]: n=${h2hRes.h2hPanel?.meetingsCount}, DC_1X ${(dc1xBase.calibratedProbability! * 100).toFixed(1)}% (${dc1xBase.confidenceTier}) unchanged under H2H`
    );
  }

  // 4. Config Integrity, Cards Lines 2.5-6.5 Promotions, Shadow Mode Default, Guarded Re-ranking
  {
    const cfg = getH2HCalibratedConfig();
    assert.strictEqual(cfg.defaultMode, 'baseline', 'Config must default to baseline shadow mode');
    assert.strictEqual(cfg.overallMarketSummary.cards_o25.promoted, false, 'Global cards_o25 must not be promoted when CI crosses 0');
    assert.strictEqual(cfg.overallMarketSummary.cards_o35.promoted, true, 'Global cards_o35 must be promoted per walk-forward CI');
    assert.strictEqual(cfg.overallMarketSummary.cards_o45.promoted, true, 'Global cards_o45 must be promoted per walk-forward CI');
    assert.strictEqual(cfg.overallMarketSummary.cards_o55.promoted, false, 'Global cards_o55 must not be promoted when ECE worsens');
    assert.strictEqual(cfg.overallMarketSummary.cards_o65.promoted, false, 'Global cards_o65 must not be promoted when CI crosses 0');
    assert.strictEqual(cfg.overallMarketSummary.result_1x2.promoted, false, 'Global result_1x2 must not be promoted');
    assert.strictEqual(cfg.overallMarketSummary.totals_o25.promoted, false, 'Global totals_o25 must not be promoted');
    assert.strictEqual(cfg.overallMarketSummary.btts.promoted, false, 'Global btts must not be promoted');
    assert.strictEqual(cfg.overallMarketSummary.corners_o95.promoted, false, 'Global corners_o95 must not be promoted');

    assert.strictEqual(isH2HPromotedForLeagueMarket('G1', 'CARDS_O35', 'cards'), true, 'G1 cards_o35 must report promoted');
    assert.strictEqual(isH2HPromotedForLeagueMarket('G1', 'CARDS_O45', 'cards'), true, 'G1 cards_o45 must report promoted');
    assert.strictEqual(isH2HPromotedForLeagueMarket('G1', 'CARDS_O25', 'cards'), false, 'G1 cards_o25 must stay unpromoted');
    assert.strictEqual(isH2HPromotedForLeagueMarket('E0', 'CARDS_O45', 'cards'), false, 'UK_WITH_REF cards_o45 must stay unpromoted when group CI includes 0');
    assert.strictEqual(isH2HPromotedForLeagueMarket('PL', 'TOTAL_GOALS_O25', 'goal_totals'), false, 'PL totals_o25 must remain unpromoted');
    assert.strictEqual(mapMarketCodeToH2HFamily('CARDS_U45'), 'cards');
    assert.strictEqual(
      isDisabledRecommendationMarket({ marketCode: 'CARDS_U45', optionType: 'bookings', marketName: 'Cards', selection: 'Under 4.5 cards' }),
      true,
      'Under cards market must remain disabled'
    );

    // Shadow mode default & manual toggle round-trip (restoring baseline in finally)
    const testLeague = 'SC0';
    const initialMode = getLeagueH2HModeSync(testLeague);
    assert.strictEqual(initialMode, 'baseline', 'SC0 must default to baseline shadow mode without auto-switch');
    try {
      setLeagueH2HModeSync(testLeague, 'h2h', 'test-runner');
      assert.strictEqual(getLeagueH2HModeSync(testLeague), 'h2h', 'Manual switch must persist h2h mode');
    } finally {
      setLeagueH2HModeSync(testLeague, 'baseline', 'test-cleanup');
      assert.strictEqual(getLeagueH2HModeSync(testLeague), 'baseline', 'Cleanup must restore baseline mode');
    }

    const sp1CardsParams = getH2HFamilyParams('SP1', 'cards');
    assert(sp1CardsParams.weight > 0, 'Fitted EURO_NO_REF cards weight should be > 0');
    console.log('✓ PASS [Backtest Config, Cards 2.5-6.5 & Gating]: defaults=baseline, EURO cards_o35 & cards_o45 promoted');
  }

  // 5. LOW Tier Reason Guarantee (>=70%) & Forward Settled Brier/LogLoss Aggregation
  {
    const { ConfidenceEngine } = await import('../lib/prediction/v25/confidenceEngine');
    const { aggregateForwardComparisonSamples, gradeBinaryOutcome } = await import('../lib/prediction/h2hForwardEval');

    const conf = ConfidenceEngine.evaluateConfidence(
      0.716,
      0.088, // uncertainty cap exceeded -> triggers LOW
      0.85,
      0.06,
      {
        flags: [],
        downgradesCount: 0,
        hasVenueH2HContradiction: false,
        hasAdverseFormGap: false,
        hasKeyAbsences: false,
        hasScheduleCongestion: false,
        hasDerbyRivalry: false,
        hasNewManager: false,
        hasMissingLineup: false,
      },
      'double_chance'
    );
    assert.strictEqual(conf.confidenceTier, 'LOW');
    assert(conf.confidenceReasons.length > 0, '71.6% pick labelled LOW must include explicit stated reason');

    assert.strictEqual(
      gradeBinaryOutcome('CARDS_O35', { homeScore: 1, awayScore: 0, homeYellowCards: 3, awayYellowCards: 1 }),
      1
    );
    assert.strictEqual(
      gradeBinaryOutcome('CARDS_O35', { homeScore: 1, awayScore: 0, homeYellowCards: null, awayYellowCards: null }),
      null,
      'Must return null instead of guessing when real card stats are missing'
    );
    const emptyFwd = aggregateForwardComparisonSamples([], 12);
    assert.strictEqual(emptyFwd.settledCount, 0);
    assert.strictEqual(emptyFwd.baselineBrier, null);
    assert.strictEqual(emptyFwd.h2hBrier, null);

    const sampleFwd = aggregateForwardComparisonSamples(
      [
        { fixtureId: 'f1', competitionCode: 'SP1', marketCode: 'CARDS_O35', selection: 'Over 3.5 cards', outcome: 1, baselineProb: 0.72, h2hProb: 0.76 },
        { fixtureId: 'f2', competitionCode: 'SP1', marketCode: 'DC_1X', selection: 'Home or Draw', outcome: 1, baselineProb: 0.80, h2hProb: 0.80 },
      ],
      10
    );
    assert.strictEqual(sampleFwd.settledCount, 2);
    assert.strictEqual(sampleFwd.cardsSettledCount, 1);
    assert(sampleFwd.h2hBrier! < sampleFwd.baselineBrier!, 'Improved H2H cards prob must lower forward Brier');
    assert(sampleFwd.h2hLogLoss! < sampleFwd.baselineLogLoss!, 'Improved H2H cards prob must lower forward log loss');
    console.log('✓ PASS [LOW Tier Reasons & Forward Brier/LogLoss]: verified explicit reason + real settled scoring');
  }

  console.log('--- ALL HEAD-TO-HEAD (H2H) UPGRADE TESTS PASSED ---');
}

runTests().catch(err => {
  console.error('❌ H2H TEST FAILED:', err);
  process.exit(1);
});
