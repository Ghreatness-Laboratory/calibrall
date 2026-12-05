import assert from 'node:assert/strict';
import {
  parseFootballDataCoUkUpcomingRefereesCsv,
  applyUpcomingRefereesToFixtures,
} from '../lib/data/resultsIngestion';
import { DixonColesV25Evaluator } from '../lib/prediction/v25/v25Evaluator';
import { DixonColesV25Engine } from '../lib/prediction/v25/dixonColesV25';
import { WhyPanelGenerator } from '../lib/prediction/v25/whyPanel';
import { FeatureLayerEngine } from '../lib/prediction/v25/featureLayer';
import { ConfidenceEngine } from '../lib/prediction/v25/confidenceEngine';
import { generateFootballExplanation } from '../lib/prediction/explanationGenerator';
import { getCalibratedParams } from '../lib/prediction/calibratedParams';
import type { Competition, Fixture, FixtureContext } from '../types';

function assertCleanDisplayCopy(text: string, label: string) {
  assert.ok(!text.includes('-'), `[${label}] ASCII hyphen found in: ${text}`);
  assert.ok(!text.includes('_'), `[${label}] ASCII underscore found in: ${text}`);
  assert.ok(!/\bbookings?\b/i.test(text), `[${label}] forbidden word "bookings" found in: ${text}`);
}

function makeTestCompetition(code: string, name: string, country: string, avgCards = 4.15): Competition {
  return {
    id: `test_run1_${code.toLowerCase()}`,
    code,
    name,
    country,
    emblemUrl: '',
    tier: 1,
    avgGoalsPerGame: 2.75,
    avgCornersPerGame: 10.2,
    avgCardsPerGame: avgCards,
    isActive: true,
  };
}

function makeTestFixture(
  id: string,
  homeName: string,
  awayName: string,
  comp: Competition,
  referee?: string
): Fixture {
  return {
    id: `test_run1_${id}`,
    providerId: `test_run1_${id}`,
    providerName: 'RUN1_UNIT_TEST',
    source: 'RUN1_UNIT_TEST',
    isDemo: false,
    competitionId: comp.id,
    competition: comp,
    seasonYear: '2026/2027',
    homeTeam: {
      id: `home_${id}`,
      name: homeName,
      shortName: homeName,
      tla: homeName.slice(0, 3).toUpperCase(),
      crestUrl: '',
      storedMatchCount: 28,
    },
    awayTeam: {
      id: `away_${id}`,
      name: awayName,
      shortName: awayName,
      tla: awayName.slice(0, 3).toUpperCase(),
      crestUrl: '',
      storedMatchCount: 28,
    },
    kickoffTime: '2026-12-05T12:30:00Z',
    status: 'TIMED',
    venue: 'Test Ground',
    referee,
    refereeAnnounced: Boolean(referee),
  };
}

async function runTests() {
  console.log('--- STARTING RUN 1 MODEL EDGE UPGRADE TESTS ---');

  const cal = getCalibratedParams();
  assert.strictEqual(cal.cardsAndRefereeValidation?.refereeShadowOnly, true, 'Referee cards adjustment must stay in shadow mode');
  assert.strictEqual(cal.cardsAndRefereeValidation?.standingsPosGapActive, true, 'Standings position gap cards feature must be active');
  assert.strictEqual(cal.cardsAndRefereeValidation?.lateMotivation1x2Active, true, 'Late motivation 1X2 feature must be active');
  assert.strictEqual(cal.derbySignificance.applyCardsAdjustment, false, 'Static derby cards adjustment must be disabled');
  assert.strictEqual(cal.derbySignificance.cardsMultiplier, 1.0, 'Static derby cards multiplier must be 1.0');

  // 1. Live football-data.co.uk fixtures.csv parser + referee attachment
  const sampleCsv = [
    'Div,Date,Time,HomeTeam,AwayTeam,Referee,B365H,B365D,B365A',
    'E0,05/12/2026,12:30,Chelsea,Liverpool,S Hooper,2.60,3.50,2.55',
    'E0,05/12/2026,15:00,Arsenal,Man United,A Taylor,1.65,4.10,5.00',
  ].join('\n');

  const assignments = parseFootballDataCoUkUpcomingRefereesCsv(sampleCsv);
  assert.strictEqual(assignments.length, 2);
  assert.strictEqual(assignments[0].competitionCode, 'PL');
  assert.strictEqual(assignments[0].homeTeamName, 'Chelsea FC');
  assert.strictEqual(assignments[0].awayTeamName, 'Liverpool FC');
  assert.strictEqual(assignments[0].referee, 'S Hooper');
  assert.strictEqual(assignments[0].kickoffDate, '2026-12-05');

  const plComp = makeTestCompetition('PL', 'Premier League', 'England', 4.18);
  const chelseaFix = makeTestFixture('chelsea_liv', 'Chelsea FC', 'Liverpool FC', plComp);
  const patchedCount = applyUpcomingRefereesToFixtures([chelseaFix], assignments);
  assert.strictEqual(patchedCount, 1);
  assert.strictEqual(chelseaFix.referee, 'S Hooper');
  assert.strictEqual(chelseaFix.refereeAnnounced, true);
  console.log('✓ PASS [1]: football-data.co.uk fixtures.csv referee parser & fixture patching');

  // 2. Active Cards Features (own+conceded K=22, H2H pairing K=14 min=3, standings posGap) vs Shadow Referee/Derby
  const e0CardsCtx: FixtureContext = {
    fixtureId: chelseaFix.id,
    homeTeamName: 'Chelsea',
    awayTeamName: 'Liverpool',
    competitionCode: 'E0',
    competitionName: 'Premier League',
    homeAttackRating: 1.18,
    homeDefenseRating: 0.94,
    awayAttackRating: 1.24,
    awayDefenseRating: 0.89,
    homeXg: 1.48,
    awayXg: 1.54,
    expectedCornersHome: 5.5,
    expectedCornersAway: 5.2,
    expectedCards: 4.88,
    expectedCardsHome: 2.52,
    expectedCardsAway: 2.36,
    homeCardForRating: 1.18,
    awayCardForRating: 1.04,
    homeCardAgainstRating: 1.05,
    awayCardAgainstRating: 1.12,
    pairCardsMultiplier: 1.14,
    h2hCardsMeetingsCount: 6,
    h2hAvgTotalCards: 5.2,
    h2hCardsAdjustedAvg: 4.92,
    standingsPosGap: 1,
    standingsPosGapCardsMultiplier: 1.018,
    rollingCardsBaseline: {
      sampleSize: 250,
      avgTotalCards: 4.12,
      avgTeamCards: 2.06,
      o25Rate: 0.80,
      o35Rate: 0.61,
      o45Rate: 0.40,
      o55Rate: 0.22,
      homeO15Rate: 0.62,
      homeO25Rate: 0.31,
      awayO15Rate: 0.66,
      awayO25Rate: 0.35,
    },
    referee: 'S Hooper',
    refereeAnnounced: true,
    refereeShrunkRate: 5.95, // Deliberately high shadow rate — MUST NOT move active expectedTotalBookings!
    refereeMatchCount: 42,
    refereeLeagueBaseline: 4.12,
    shadowRefereeMultiplier: 1.32,
    shadowDataDerivedRivalry: {
      active: false,
      promoted: false,
      flagged: true,
      excessCards: 1.08,
      meetingsCount: 6,
    },
    homeSampleMatches: 28,
    awaySampleMatches: 28,
    sampleSizeMatches: 28,
    dataCoverageScore: 0.96,
    isDerby: true,
    stateTags: ['derby'],
    h2hMeetingsCount: 6,
    h2hAvgTotalGoals: 2.67,
  };

  const evalCards = DixonColesV25Evaluator.evaluateFixture(e0CardsCtx);
  assert.strictEqual(evalCards.features.discipline.derbyCardMultiplier, 1.0, 'Derby multiplier must remain 1.0');
  assert.strictEqual(evalCards.features.discipline.shadowRefereeMultiplier, 1.32, 'Shadow referee multiplier should be tracked without affecting active cards projection');
  assert.ok(evalCards.features.discipline.refereeExplanation.includes('shadow mode'), 'Referee explanation must note shadow mode');
  assert.ok(
    Math.abs(evalCards.features.discipline.expectedTotalBookings - 4.88) < 0.05,
    `Active expectedTotalBookings must NOT absorb shadow referee boost (got ${evalCards.features.discipline.expectedTotalBookings})`
  );
  assert.ok(evalCards.features.discipline.expectedHomeCards > 2.2 && evalCards.features.discipline.expectedAwayCards > 2.0);
  assert.strictEqual(evalCards.features.shadowVenueEffect?.active, false, 'Venue split must stay shadow-only');

  // Verify Over-only Team Cards & Zero Under Bookings anywhere
  const allCardsPreds = evalCards.predictions.filter(
    p => p.optionType === 'bookings' || p.optionType === 'team_bookings' || p.optionType === 'booking_points'
  );
  assert.ok(allCardsPreds.some(p => p.marketCode === 'TEAM_CARDS_HOME_O15'), 'TEAM_CARDS_HOME_O15 must be emitted');
  assert.ok(allCardsPreds.some(p => p.marketCode === 'TEAM_CARDS_AWAY_O15'), 'TEAM_CARDS_AWAY_O15 must be emitted');
  assert.ok(allCardsPreds.some(p => p.marketCode === 'TEAM_CARDS_HOME_O25'), 'TEAM_CARDS_HOME_O25 must be emitted');
  assert.ok(allCardsPreds.some(p => p.marketCode === 'TEAM_CARDS_AWAY_O25'), 'TEAM_CARDS_AWAY_O25 must be emitted');
  const underBookings = evalCards.predictions.filter(
    p =>
      p.marketCode.includes('CARDS_U') ||
      p.marketCode.includes('TEAM_CARDS_HOME_U') ||
      p.marketCode.includes('TEAM_CARDS_AWAY_U') ||
      p.marketCode.includes('BOOKING_POINTS_U')
  );
  assert.strictEqual(underBookings.length, 0, 'Zero under bookings markets may be emitted');
  console.log('✓ PASS [2]: Promoted cards features active, shadow referee/derby excluded, team cards Over-only emitted');

  // 3. Why text integrity for Cards: active H2H phrasing, no invented unused shadow factors, no hyphens/underscores/"bookings"
  const o45CardPred = evalCards.predictions.find(p => p.marketCode === 'CARDS_O45');
  assert.ok(o45CardPred, 'CARDS_O45 should exist for E0 fixture');
  const expl = generateFootballExplanation({
    fixture: chelseaFix,
    evaluation: { topPick: o45CardPred!, predictions: [o45CardPred!] },
    context: e0CardsCtx,
  });
  assert.ok(
    expl.fullSummary.includes('last 6 meetings averaged 5.2 cards, league average 4.1, adjusted for sample size'),
    `Expected exact H2H pairing phrasing in explanation, got: ${expl.fullSummary}`
  );
  assert.ok(
    expl.fullSummary.includes('S Hooper') && expl.fullSummary.includes('shadow'),
    'When referee appears for E0 shadow tracking, it must be clearly labeled shadow'
  );
  assert.ok(!expl.fullSummary.includes('rivalry intensity applies'), 'Must not claim disabled derby cards uplift is active');
  assertCleanDisplayCopy(expl.oneLineSummary, 'explanation.oneLineSummary');
  assertCleanDisplayCopy(expl.fullSummary, 'explanation.fullSummary');

  const o45Risk = ConfidenceEngine.evaluateRiskFlags(
    o45CardPred!.optionType,
    o45CardPred!.selection,
    evalCards.features
  );
  const v25Why = WhyPanelGenerator.generateWhyPanel(
    'bookings',
    'Over 4.5 cards',
    o45CardPred!.calibratedProbability,
    0.04,
    evalCards.features,
    o45Risk
  );
  assert.ok(
    v25Why.factorsFor.some(f => f.includes('Last 6 meetings averaged 5.2 cards, league average 4.1, adjusted for sample size')),
    'V25 why panel should include active H2H pairing evidence'
  );
  v25Why.factorsFor.forEach((f, i) => assertCleanDisplayCopy(f, `v25Why.factorsFor[${i}]`));
  v25Why.factorsAgainst.forEach((f, i) => assertCleanDisplayCopy(f, `v25Why.factorsAgainst[${i}]`));
  console.log('✓ PASS [3]: Why text cites only active factors with clean display formatting');

  // 4. Late-season motivation 1X2 zero-sum shift preserves draw + goals totals
  const baseMatrix = DixonColesV25Engine.generateScorelineMatrix(
    1.45,
    1.45,
    {
      ...evalCards.features,
      standingsContext: {
        homePos: 3,
        awayPos: 12,
        teamCount: 20,
        posGap: 9,
        seasonProgress: 0.85,
        homeStakesGap: 2,
        awayStakesGap: 14,
        asymmetricMotivation: 'balanced',
        motivationHomeShift: 0,
      },
    },
    -0.05,
    8
  );
  const shiftedMatrix = DixonColesV25Engine.generateScorelineMatrix(
    1.45,
    1.45,
    {
      ...evalCards.features,
      standingsContext: {
        homePos: 3,
        awayPos: 12,
        teamCount: 20,
        posGap: 9,
        seasonProgress: 0.85,
        homeStakesGap: 2,
        awayStakesGap: 14,
        asymmetricMotivation: 'home',
        motivationHomeShift: 0.025,
      },
    },
    -0.05,
    8
  );
  assert.ok(shiftedMatrix.homeWin > baseMatrix.homeWin, 'Positive motivationHomeShift must lift homeWin');
  assert.ok(shiftedMatrix.awayWin < baseMatrix.awayWin, 'Positive motivationHomeShift must trim awayWin symmetrically');
  assert.ok(Math.abs(shiftedMatrix.draw - baseMatrix.draw) < 1e-6, 'Zero-sum shift must preserve draw probability');
  assert.ok(Math.abs(shiftedMatrix.overUnderGoals[2.5].over - baseMatrix.overUnderGoals[2.5].over) < 1e-6, 'Zero-sum 1X2 shift must preserve Over 2.5 probability');
  console.log('✓ PASS [4]: Late-season motivation 1X2 shift preserves draw & O/U 2.5 invariants');

  // 5. Promoted EURO_NO_REF TOTAL_GOALS_O25 H2H adjustment (D1 active vs E0 NOT applied)
  const d1BaseCtx: FixtureContext = {
    ...e0CardsCtx,
    fixtureId: 'test_d1_o25_h2h',
    competitionCode: 'D1',
    competitionName: 'Bundesliga',
    homeTeamName: 'Dortmund',
    awayTeamName: 'Leverkusen',
    referee: undefined,
    refereeAnnounced: false,
    h2hMeetingsCount: 8,
    h2hAvgTotalGoals: 4.5, // high historical goals -> pulls D1 O2.5 slightly higher than no-H2H
    h2hOver25Rate: 0.875,
  };
  const d1NoH2h = DixonColesV25Evaluator.evaluateFixture({ ...d1BaseCtx, h2hMeetingsCount: 0, h2hAvgTotalGoals: undefined, h2hOver25Rate: undefined });
  const d1WithH2h = DixonColesV25Evaluator.evaluateFixture(d1BaseCtx);
  const d1O25No = d1NoH2h.predictions.find(p => p.marketCode === 'TOTAL_GOALS_O25')!;
  const d1O25Yes = d1WithH2h.predictions.find(p => p.marketCode === 'TOTAL_GOALS_O25')!;
  assert.ok(d1O25Yes.calibratedProbability > d1O25No.calibratedProbability, 'EURO_NO_REF D1 O2.5 must lift when H2H avg goals is high');

  const plNoH2h = DixonColesV25Evaluator.evaluateFixture({ ...e0CardsCtx, h2hMeetingsCount: 0, h2hAvgTotalGoals: undefined, h2hOver25Rate: undefined });
  const plWithH2h = DixonColesV25Evaluator.evaluateFixture({ ...e0CardsCtx, h2hMeetingsCount: 8, h2hAvgTotalGoals: 4.5, h2hOver25Rate: 0.875 });
  const plO25No = plNoH2h.predictions.find(p => p.marketCode === 'TOTAL_GOALS_O25')!;
  const plO25Yes = plWithH2h.predictions.find(p => p.marketCode === 'TOTAL_GOALS_O25')!;
  assert.ok(
    Math.abs(plO25Yes.calibratedProbability - plO25No.calibratedProbability) < 0.005,
    `UK_WITH_REF PL O2.5 must NOT receive EURO_NO_REF H2H goals adjustment (diff=${Math.abs(plO25Yes.calibratedProbability - plO25No.calibratedProbability)})`
  );
  console.log('✓ PASS [5]: EURO_NO_REF TOTAL_GOALS_O25 H2H active on D1 and gated off on UK_WITH_REF PL');

  // 6. FeatureLayerEngine without H2H pairing must not claim H2H pairing in why copy
  const featNoH2h = FeatureLayerEngine.computeFixtureFeatures({
    ...e0CardsCtx,
    pairCardsMultiplier: 1.0,
    h2hCardsMeetingsCount: 1,
    h2hAvgTotalCards: 7.0,
  });
  const noH2hRisk = ConfidenceEngine.evaluateRiskFlags(
    'bookings',
    'Over 4.5 cards',
    featNoH2h
  );
  const whyNoH2h = WhyPanelGenerator.generateWhyPanel(
    'bookings',
    'Over 4.5 cards',
    0.58,
    0.04,
    featNoH2h,
    noH2hRisk
  );
  assert.ok(
    !whyNoH2h.factorsFor.some(f => f.includes('meetings averaged')),
    'Must NOT mention H2H meetings average when pairCardsMultiplier === 1.0 / sample < 3'
  );
  console.log('✓ PASS [6]: Why copy omits inactive H2H pairing when sample < 3');

  console.log('--- ALL RUN 1 TESTS PASSED ---');
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
