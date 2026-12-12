import assert from 'node:assert/strict';
import { Competition, Fixture, FixtureContext, MarketPrediction } from '../types';
import { matchesStore, type StoredMatch } from '../lib/data/matchesStore';
import {
  buildCardsSupportingStats,
  extractCardsSupportingStats,
  formatFormRateWithSample,
  formatVenueCardedFormLabel,
  isCardsPickMarket,
} from '../lib/prediction/cardsEvidence';
import { DixonColesV25Evaluator } from '../lib/prediction/v25/v25Evaluator';
import { generateFootballExplanation } from '../lib/prediction/explanationGenerator';
import { validateExplanationConsistency } from '../lib/prediction/explanationValidator';
import { getBothTeamsCardsLeagueBaseRate } from '../lib/prediction/bothTeamsCards';

const plComp: Competition = {
  id: 'comp_pl',
  code: 'PL',
  name: 'Premier League',
  country: 'England',
  emblemUrl: '',
  tier: 1,
  avgGoalsPerGame: 2.85,
  avgCornersPerGame: 10.2,
  avgCardsPerGame: 4.35,
  isActive: true,
};

function makeMatch(params: {
  id: string;
  kickoff: string;
  homeId: string;
  homeName: string;
  awayId: string;
  awayName: string;
  hy: number | null;
  ay: number | null;
  hr?: number | null;
  ar?: number | null;
  referee?: string;
}): StoredMatch {
  return {
    id: params.id,
    provider_id: params.id,
    competition_code: 'PL',
    season: '2026',
    kickoff_time: params.kickoff,
    status: 'FINISHED',
    home_team_id: params.homeId,
    home_team_name: params.homeName,
    away_team_id: params.awayId,
    away_team_name: params.awayName,
    home_score: 1,
    away_score: 1,
    home_half_time_score: 0,
    away_half_time_score: 0,
    home_corners: 5,
    away_corners: 4,
    home_yellow_cards: params.hy,
    away_yellow_cards: params.ay,
    home_red_cards: params.hr ?? 0,
    away_red_cards: params.ar ?? 0,
    home_shots: 10,
    away_shots: 9,
    home_shots_on_target: 4,
    away_shots_on_target: 3,
    home_fouls: 11,
    away_fouls: 12,
    referee: params.referee ?? 'Michael Oliver',
    source: 'test_synthetic',
    is_playoff: 0,
  };
}

function testVenueSplitCardedCountsInMatchesStore() {
  const homeTeamId = 'team_test_venue_card_home_fc';
  const awayTeamId = 'team_test_venue_card_away_fc';
  const oppId = 'team_test_venue_card_opp_fc';

  const syntheticRows: StoredMatch[] = [];
  // 10 home matches for homeTeamId: carded in ALL 10 (including 1 via red card only!)
  for (let i = 0; i < 10; i++) {
    syntheticRows.push(
      makeMatch({
        id: `t_vc_h_${i}`,
        kickoff: `2026-08-${String(i + 1).padStart(2, '0')}T15:00:00Z`,
        homeId: homeTeamId,
        homeName: 'Test Venue Home FC',
        awayId: oppId,
        awayName: 'Test Venue Opp FC',
        hy: i === 0 ? 0 : 2,
        ay: 1,
        hr: i === 0 ? 1 : 0, // match 0 has 0 yellows + 1 red => still carded!
      })
    );
  }
  // 10 away matches for homeTeamId: 0 cards received away (proves home-only split does NOT mix away matches)
  for (let i = 0; i < 10; i++) {
    syntheticRows.push(
      makeMatch({
        id: `t_vc_ha_${i}`,
        kickoff: `2026-09-${String(i + 1).padStart(2, '0')}T15:00:00Z`,
        homeId: oppId,
        homeName: 'Test Venue Opp FC',
        awayId: homeTeamId,
        awayName: 'Test Venue Home FC',
        hy: 2,
        ay: 0,
      })
    );
  }
  // 10 away matches for awayTeamId: carded in 7 of 10 away matches
  for (let i = 0; i < 10; i++) {
    syntheticRows.push(
      makeMatch({
        id: `t_vc_a_${i}`,
        kickoff: `2026-10-${String(i + 1).padStart(2, '0')}T15:00:00Z`,
        homeId: oppId,
        homeName: 'Test Venue Opp FC',
        awayId: awayTeamId,
        awayName: 'Test Venue Away FC',
        hy: 1,
        ay: i < 7 ? 2 : 0,
      })
    );
  }
  // Plus a home match with NULL card data for awayTeamId (should be skipped) and a post-cutoff match
  syntheticRows.push(
    makeMatch({
      id: 't_vc_null',
      kickoff: '2026-10-15T15:00:00Z',
      homeId: awayTeamId,
      homeName: 'Test Venue Away FC',
      awayId: oppId,
      awayName: 'Test Venue Opp FC',
      hy: null,
      ay: null,
    }),
    makeMatch({
      id: 't_vc_future',
      kickoff: '2026-12-20T15:00:00Z',
      homeId: awayTeamId,
      homeName: 'Test Venue Away FC',
      awayId: oppId,
      awayName: 'Test Venue Opp FC',
      hy: 3,
      ay: 3,
    })
  );

  matchesStore.ensureHydratedFromDbSync();
  const memMap: Map<string, StoredMatch> = (matchesStore as any).inMemoryMatches;
  for (const row of syntheticRows) {
    memMap.set(row.provider_id, row);
  }
  (matchesStore as any).rebuildTeamCounts();

  try {
    const asOf = '2026-11-01T15:00:00Z';
    const homeStats = matchesStore.getTeamStatsSync(homeTeamId, asOf, 'PL');
    const awayStats = matchesStore.getTeamStatsSync(awayTeamId, asOf, 'PL');

    assert.equal(homeStats.homeVenueCardedSample, 10, 'Home team must have 10 valid home matches');
    assert.equal(homeStats.homeVenueCardedCount, 10, 'Home team carded in 10 of last 10 home matches');
    assert.equal(homeStats.awayVenueCardedSample, 10, 'Home team also has 10 away matches tracked separately');
    assert.equal(homeStats.awayVenueCardedCount, 0, 'Home team away-only carded count must stay separated (0)');

    assert.equal(awayStats.awayVenueCardedSample, 10, 'Away team must have 10 valid away matches');
    assert.equal(awayStats.awayVenueCardedCount, 7, 'Away team carded in 7 of last 10 away matches');
    assert.equal(awayStats.homeVenueCardedSample, 0, 'Null/future home matches for away team must be excluded');
  } finally {
    for (const row of syntheticRows) {
      memMap.delete(row.provider_id);
    }
    (matchesStore as any).teamStatsMemo?.clear?.();
    (matchesStore as any).rebuildTeamCounts();
  }
}

function testFormattingNeverShowsBare100PercentAndIncludesSupportingStats() {
  const fullForm = formatVenueCardedFormLabel({
    teamName: 'Arsenal',
    venue: 'home',
    count: 10,
    sample: 10,
  });
  assert.equal(fullForm, 'Arsenal: carded in 10 of the last 10 (home)');
  assert.ok(!fullForm!.includes('100%'), 'Form figure must never emit bare 100%');

  const pctWithSample = formatFormRateWithSample(10, 10);
  assert.equal(pctWithSample, '100% (10/10)');

  const singleForm = formatVenueCardedFormLabel({
    teamName: 'Chelsea',
    venue: 'away',
    count: 1,
    sample: 1,
  });
  assert.equal(singleForm, 'Chelsea: carded in 1 of 1 (away)');

  const withRef = buildCardsSupportingStats({
    homeTeamName: 'Arsenal',
    awayTeamName: 'Chelsea',
    homeVenueCardedCount: 10,
    homeVenueCardedSample: 10,
    awayVenueCardedCount: 8,
    awayVenueCardedSample: 10,
    leagueBaseRate: getBothTeamsCardsLeagueBaseRate('PL').baseRate,
    leagueAvgCards: 4.35,
    referee: 'Michael Oliver',
    refereeAnnounced: true,
    refereeRawAvgCards: 4.48,
    refereeMatchCount: 24,
  });
  assert.ok(withRef);
  assert.equal(withRef!.homeCardedCount, 10);
  assert.equal(withRef!.homeCardedSample, 10);
  assert.equal(withRef!.awayCardedCount, 8);
  assert.equal(withRef!.awayCardedSample, 10);
  assert.ok(withRef!.leagueBaseRate && withRef!.leagueBaseRate > 0 && withRef!.leagueBaseRate < 1);
  assert.equal(withRef!.refereeAvgCardsPerGame, 4.48);

  const withoutRef = buildCardsSupportingStats({
    homeTeamName: 'Arsenal',
    awayTeamName: 'Chelsea',
    homeVenueCardedCount: 9,
    homeVenueCardedSample: 10,
    awayVenueCardedCount: 7,
    awayVenueCardedSample: 10,
    leagueBaseRate: 0.62,
    referee: undefined,
    refereeAnnounced: false,
    refereeRawAvgCards: null,
    refereeMatchCount: 0,
  });
  assert.ok(withoutRef);
  assert.equal(withoutRef!.refereeAvgCardsPerGame, null, 'Unknown referee must omit referee average');
  assert.equal(withoutRef!.refereeAnnounced, false);
}

function testEvaluatorAndValidatorForCardsSupportingStats() {
  const ctx: FixtureContext = {
    fixtureId: 'fx_cards_ev_test',
    homeTeamId: 'team_arsenal',
    awayTeamId: 'team_chelsea',
    homeTeamName: 'Arsenal',
    awayTeamName: 'Chelsea',
    competitionCode: 'PL',
    competitionName: 'Premier League',
    kickoffTime: '2026-11-29T18:00:00Z',
    homeAttackRating: 1.3,
    homeDefenseRating: 0.85,
    awayAttackRating: 1.15,
    awayDefenseRating: 1.0,
    homeXg: 1.75,
    awayXg: 1.15,
    expectedCornersHome: 5.8,
    expectedCornersAway: 4.5,
    expectedCards: 5.2,
    expectedCardsHome: 2.5,
    expectedCardsAway: 2.7,
    homeCardForRating: 1.15,
    awayCardForRating: 1.22,
    homeCardAgainstRating: 1.05,
    awayCardAgainstRating: 1.08,
    homeCardSampleCount: 25,
    awayCardSampleCount: 25,
    homeAvgCardsFor: 2.4,
    awayAvgCardsFor: 2.6,
    homeAvgYellowCards: 2.3,
    awayAvgYellowCards: 2.5,
    homeAvgRedCards: 0.1,
    awayAvgRedCards: 0.1,
    homeAvgCardsAgainst: 2.1,
    awayAvgCardsAgainst: 2.2,
    homeCardsWindow: 10,
    awayCardsWindow: 10,
    homeVenueCardedCount: 10,
    homeVenueCardedSample: 10,
    awayVenueCardedCount: 8,
    awayVenueCardedSample: 10,
    referee: 'Michael Oliver',
    refereeAnnounced: true,
    refereeMatchCount: 28,
    refereeRawAvgCards: 4.52,
    refereeShrunkRate: 4.35,
    refereeLeagueBaseline: 4.12,
    sampleSizeMatches: 40,
    homeSampleMatches: 40,
    awaySampleMatches: 40,
    dataCoverageScore: 0.95,
    uncertaintyScore: 0.04,
    hasRealTeamStrength: true,
    insufficientData: false,
    lineupConfirmed: true,
  };

  const evaluated = DixonColesV25Evaluator.evaluateFixture(ctx);
  const cardsPredictions = evaluated.predictions.filter((p) => isCardsPickMarket(p));
  assert.ok(cardsPredictions.length > 0, 'Evaluator should generate cards predictions');

  for (const cp of cardsPredictions) {
    assert.ok(cp.evidence?.cardsEvidence, `Cards prediction ${cp.marketCode} must carry cardsEvidence`);
    assert.equal(cp.evidence!.cardsEvidence!.homeCardedCount, 10);
    assert.equal(cp.evidence!.cardsEvidence!.homeCardedSample, 10);
    assert.equal(cp.evidence!.cardsEvidence!.awayCardedCount, 8);
    assert.equal(cp.evidence!.cardsEvidence!.awayCardedSample, 10);
    assert.ok(
      typeof cp.evidence!.cardsEvidence!.leagueBaseRate === 'number' &&
        cp.evidence!.cardsEvidence!.leagueBaseRate > 0,
      'League base rate must be populated'
    );
    assert.equal(cp.evidence!.cardsEvidence!.refereeAvgCardsPerGame, 4.52);
  }

  // Test explanation generation & validator when top pick is a cards pick
  const forcedCardsTop = cardsPredictions[0];
  const fixture: Fixture = {
    id: ctx.fixtureId!,
    competition: plComp,
    matchday: 14,
    kickoffTime: ctx.kickoffTime!,
    status: 'TIMED',
    homeTeam: { id: 'team_arsenal', name: 'Arsenal', shortName: 'Arsenal', tla: 'ARS', crestUrl: '' },
    awayTeam: { id: 'team_chelsea', name: 'Chelsea', shortName: 'Chelsea', tla: 'CHE', crestUrl: '' },
    referee: 'Michael Oliver',
    serverStats: {
      homeXg: 1.75,
      awayXg: 1.15,
      expectedCornersHome: 5.8,
      expectedCornersAway: 4.5,
      expectedCards: 5.2,
      uncertaintyScore: 0.04,
      dataCoverageScore: 0.95,
      sampleSizeMatches: 40,
      homeVenueCardedCount: 10,
      homeVenueCardedSample: 10,
      awayVenueCardedCount: 8,
      awayVenueCardedSample: 10,
      referee: 'Michael Oliver',
      refereeAnnounced: true,
      refereeMatchCount: 28,
      refereeRawAvgCards: 4.52,
    },
  };

  const expl = generateFootballExplanation({
    fixture,
    evaluation: {
      ...evaluated,
      topPick: forcedCardsTop,
    },
    context: ctx,
  });

  assert.equal(expl.reasoning?.homeVenueCardedCount, 10);
  assert.equal(expl.reasoning?.awayVenueCardedCount, 8);
  assert.equal(expl.reasoning?.refereeRawAvgCards, 4.52);
  assert.ok(expl.reasoning?.cardsEvidence, 'Reasoning must preserve cardsEvidence');

  const extracted = extractCardsSupportingStats({
    prediction: forcedCardsTop,
    fixture,
    explanation: expl,
  });
  assert.ok(extracted);
  assert.equal(extracted!.homeCardedCount, 10);
  assert.equal(extracted!.awayCardedCount, 8);
  assert.equal(extracted!.refereeAvgCardsPerGame, 4.52);

  // Non-cards markets must NOT emit cards supporting stats
  const nonCardsPick: MarketPrediction = {
    ...forcedCardsTop,
    marketCode: 'TOTAL_GOALS_O25',
    optionType: 'over_under_goals',
    marketCategory: 'total_goals',
    marketFamily: 'goals',
  };
  assert.equal(extractCardsSupportingStats({ prediction: nonCardsPick, fixture }), null);

  // Validator check: bare "100%" as form figure without sample size must fail
  const badFormRes = validateExplanationConsistency({
    sport: 'football',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    activePick: {
      marketCode: forcedCardsTop.marketCode,
      selection: forcedCardsTop.selection,
      probability: forcedCardsTop.calibratedProbability ?? forcedCardsTop.modelProbability,
      confidenceTier: forcedCardsTop.confidenceTier,
    },
    explanation: {
      ...expl,
      fullSummary: `${expl.fullSummary} Arsenal carded form stands at 100%.`,
    },
  });
  assert.equal(badFormRes.valid, false);
  assert.ok(
    badFormRes.issues.some((i) => i.code === 'FORM_PERCENT_MISSING_SAMPLE'),
    'Validator must reject bare 100% form figure without sample size'
  );

  // Sample-paired 100% form figure passes
  const goodFormRes = validateExplanationConsistency({
    sport: 'football',
    homeTeam: 'Arsenal',
    awayTeam: 'Chelsea',
    activePick: {
      marketCode: forcedCardsTop.marketCode,
      selection: forcedCardsTop.selection,
      probability: forcedCardsTop.calibratedProbability ?? forcedCardsTop.modelProbability,
      confidenceTier: forcedCardsTop.confidenceTier,
    },
    explanation: {
      ...expl,
      fullSummary: `${expl.fullSummary} Arsenal carded form stands at 100% (10/10).`,
    },
  });
  assert.ok(
    !goodFormRes.issues.some((i) => i.code === 'FORM_PERCENT_MISSING_SAMPLE'),
    'Sample-paired 100% (10/10) must pass validator'
  );
}

testVenueSplitCardedCountsInMatchesStore();
testFormattingNeverShowsBare100PercentAndIncludesSupportingStats();
testEvaluatorAndValidatorForCardsSupportingStats();
console.log('ALL CARDS EVIDENCE ROW TESTS PASSED');
