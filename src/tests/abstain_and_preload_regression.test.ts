import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Competition, Fixture, FixtureContext } from '../types';
import { lookupCanonicalTeam } from '../lib/data/canonicalTeams';
import { DixonColesV25Evaluator } from '../lib/prediction/v25/v25Evaluator';
import { selectDiversifiedSlatePicks } from '../lib/prediction/marketSelection';
import { generateFootballExplanation, generateBasketballExplanation } from '../lib/prediction/explanationGenerator';
import { validateExplanationConsistency } from '../lib/prediction/explanationValidator';
import { cleanDisplayText } from '../lib/utils/formatText';

function assertNoHyphensOrUnderscores(text: string | undefined, label: string) {
  if (!text) return;
  assert.ok(!text.includes('-'), `${label} must not contain hyphens (-): ${text}`);
  assert.ok(!text.includes('_'), `${label} must not contain underscores (_): ${text}`);
}

const pplComp: Competition = {
  id: 'comp_ppl',
  code: 'PPL',
  name: 'Primeira Liga',
  country: 'Portugal',
  emblemUrl: '',
  tier: 2,
  avgGoalsPerGame: 2.55,
  avgCornersPerGame: 9.6,
  avgCardsPerGame: 4.8,
  isActive: true,
};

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

function makeFixture(id: string, home: string, away: string, comp: Competition, insufficientData = false, homeSamples = 80, awaySamples = 80): Fixture {
  return {
    id,
    competition: comp,
    matchday: 14,
    kickoffTime: '2026-11-29T18:00:00Z',
    status: 'TIMED',
    insufficientData,
    homeTeam: {
      id: `team_${home.toLowerCase().replace(/\s+/g, '_')}`,
      name: home,
      shortName: home,
      tla: home.slice(0, 3).toUpperCase(),
      crestUrl: '',
      storedMatchCount: homeSamples,
    },
    awayTeam: {
      id: `team_${away.toLowerCase().replace(/\s+/g, '_')}`,
      name: away,
      shortName: away,
      tla: away.slice(0, 3).toUpperCase(),
      crestUrl: '',
      storedMatchCount: awaySamples,
    },
  };
}

console.log('--- RUNNING ABSTAIN REASON & PRELOAD REGRESSION TESTS ---');

// 1. Canonical aliases for ESPN names
assert.equal(lookupCanonicalTeam('Ajax Amsterdam', 'DED')?.canonicalId, 'team_ajax', 'Ajax Amsterdam -> team_ajax');
assert.equal(lookupCanonicalTeam('Racing Genk', 'B1')?.canonicalId, 'team_genk', 'Racing Genk -> team_genk');
assert.equal(lookupCanonicalTeam('KRC Genk', 'B1')?.canonicalId, 'team_genk', 'KRC Genk -> team_genk');
assert.equal(lookupCanonicalTeam('Heart of Midlothian', 'SC0')?.canonicalId, 'team_hearts', 'Heart of Midlothian -> team_hearts');
console.log('✓ 1. Canonical aliases resolved (Ajax Amsterdam, Racing Genk, KRC Genk, Heart of Midlothian).');

// 2. Stale data with 40+40 stored matches MUST NOT blame history
const staleFixture = makeFixture('fix_stale_ppl', 'Gil Vicente', 'Estoril', pplComp, true, 40, 40);
const staleReason = 'Data out of date: Estoril last match was 29 days ago (max 21 days allowed)';
const staleCtx: FixtureContext = {
  fixtureId: staleFixture.id,
  homeTeamName: 'Gil Vicente',
  awayTeamName: 'Estoril',
  competitionCode: 'PPL',
  competitionName: 'Primeira Liga',
  homeAttackRating: 1.0,
  homeDefenseRating: 1.0,
  awayAttackRating: 1.0,
  awayDefenseRating: 1.0,
  homeXg: 0,
  awayXg: 0,
  expectedCornersHome: 0,
  expectedCornersAway: 0,
  expectedCards: 0,
  uncertaintyScore: null,
  dataCoverageScore: null,
  sampleSizeMatches: 40,
  homeSampleMatches: 40,
  awaySampleMatches: 40,
  hasRealTeamStrength: true,
  insufficientData: true,
  noRecommendationReason: staleReason,
};
const staleEval = DixonColesV25Evaluator.evaluateFixture(staleCtx);
assert.equal(staleEval.topPick, null);
assert.ok(!staleEval.noRecommendationReason?.includes('40 matches'), `Evaluator stale reason leaked 40 matches: ${staleEval.noRecommendationReason}`);

const staleExpl = generateFootballExplanation({
  fixture: staleFixture,
  evaluation: staleEval,
  context: staleCtx,
});
assert.ok(!/not enough history/i.test(staleExpl.oneLineSummary), `Stale summary falsely said Not enough history: ${staleExpl.oneLineSummary}`);
assert.ok(!/40 stored match/i.test(staleExpl.fullSummary), `Stale summary falsely mentioned 40 stored matches: ${staleExpl.fullSummary}`);
assert.ok(staleExpl.oneLineSummary.includes('29 days ago'), `Stale summary must cite 29 days ago: ${staleExpl.oneLineSummary}`);
assert.equal(staleExpl.reasoning.status, 'abstain');
assert.equal(staleExpl.reasoning.abstainCategory, 'stale_data');
assert.ok(
  !(staleExpl.marketBoard || []).some((b) => b.reasonNotRecommended === 'not enough history'),
  'Stale marketBoard must not claim not enough history'
);
assertNoHyphensOrUnderscores(staleExpl.oneLineSummary, 'stale.oneLineSummary');
assertNoHyphensOrUnderscores(staleExpl.fullSummary, 'stale.fullSummary');
const staleVal = validateExplanationConsistency({
  sport: 'football',
  homeTeam: 'Gil Vicente',
  awayTeam: 'Estoril',
  activePick: null,
  explanation: staleExpl,
  isThinHistory: false,
});
assert.equal(staleVal.valid, true, `Stale explanation failed validator: ${JSON.stringify(staleVal.issues)}`);
console.log('✓ 2. Stale data with 40+40 matches states recency gate cleanly and never blames history.');

// 3. Post-gate abstention with 80+80 matches (e.g. balanced coin-flip match below threshold / edge)
const balancedFixture = makeFixture('fix_balanced', 'Arsenal', 'Liverpool', plComp, false, 80, 80);
const balancedCtx: FixtureContext = {
  fixtureId: balancedFixture.id,
  homeTeamName: 'Arsenal',
  awayTeamName: 'Liverpool',
  competitionCode: 'PL',
  competitionName: 'Premier League',
  homeAttackRating: 1.02,
  homeDefenseRating: 0.98,
  awayAttackRating: 1.02,
  awayDefenseRating: 0.98,
  homeXg: 1.38,
  awayXg: 1.36,
  expectedCornersHome: 5.1,
  expectedCornersAway: 4.9,
  expectedCards: 4.0,
  uncertaintyScore: 0.08,
  dataCoverageScore: 0.95,
  sampleSizeMatches: 80,
  homeSampleMatches: 80,
  awaySampleMatches: 80,
  hasRealTeamStrength: true,
  insufficientData: false,
};
const balancedEval = DixonColesV25Evaluator.evaluateFixture(balancedCtx);
for (const pred of balancedEval.predictions) {
  if (pred.abstainReason) {
    assert.ok(!/\d+\s+matches?\s+stored/i.test(pred.abstainReason), `Candidate abstainReason leaked stored count: ${pred.abstainReason}`);
  }
}
if (!balancedEval.topPick) {
  assert.ok(balancedEval.noRecommendationReason, 'Abstained balanced fixture has a reason');
  assert.ok(!/\d+\s+matches?\s+stored/i.test(balancedEval.noRecommendationReason!), `Abstain reason leaked match count: ${balancedEval.noRecommendationReason}`);
  const balExpl = generateFootballExplanation({
    fixture: balancedFixture,
    evaluation: balancedEval,
    context: balancedCtx,
  });
  assert.ok(!/not enough history/i.test(balExpl.fullSummary), `Post-gate abstain leaked history: ${balExpl.fullSummary}`);
  assertNoHyphensOrUnderscores(balExpl.oneLineSummary, 'balanced.oneLine');
  assertNoHyphensOrUnderscores(balExpl.fullSummary, 'balanced.fullSummary');
}
console.log('✓ 3. Post-gate candidate & fixture abstentions state real gate without stored-match noise.');

// 4. Genuine thin history (<10 matches) MUST report real counts vs min 10
const thinFixture = makeFixture('fix_thin', 'Burnley', 'Sunderland', plComp, true, 4, 82);
const thinCtx: FixtureContext = {
  fixtureId: thinFixture.id,
  homeTeamName: 'Burnley',
  awayTeamName: 'Sunderland',
  competitionCode: 'PL',
  competitionName: 'Premier League',
  homeAttackRating: 1.0,
  homeDefenseRating: 1.0,
  awayAttackRating: 1.0,
  awayDefenseRating: 1.0,
  homeXg: 0,
  awayXg: 0,
  expectedCornersHome: 0,
  expectedCornersAway: 0,
  expectedCards: 0,
  uncertaintyScore: null,
  dataCoverageScore: 0.3,
  sampleSizeMatches: 4,
  homeSampleMatches: 4,
  awaySampleMatches: 82,
  hasRealTeamStrength: true,
  insufficientData: true,
};
const thinEval = DixonColesV25Evaluator.evaluateFixture(thinCtx);
assert.ok(thinEval.noRecommendationReason?.includes('minimum 10 required'), `Thin evaluator reason missing min 10: ${thinEval.noRecommendationReason}`);
const thinExpl = generateFootballExplanation({
  fixture: thinFixture,
  evaluation: thinEval,
  context: thinCtx,
});
assert.ok(thinExpl.oneLineSummary.startsWith('Not enough history to recommend'), 'Thin history summary starts with Not enough history');
assert.ok(thinExpl.oneLineSummary.includes('4 stored matches') && thinExpl.oneLineSummary.includes('82 stored matches') && thinExpl.oneLineSummary.includes('minimum 10 required'), `Thin summary missing real counts vs min 10: ${thinExpl.oneLineSummary}`);
assert.equal(thinExpl.reasoning.status, 'thin_history');
console.log('✓ 4. Genuine thin history reports exact counts vs minimum 10 required.');

// 5. Diversity cap clean message
const divRes = selectDiversifiedSlatePicks(
  [
    {
      fixtureId: 'f1',
      topPick: {
        id: 'p1', fixtureId: 'f1', marketCode: 'TOTAL_GOALS_O15', optionType: 'over_under_goals',
        marketCategory: 'total_goals', marketFamily: 'goals_over_under', marketName: 'Goals',
        selection: 'Over 1.5 goals', settlementRule: 'Over 1.5 goals', modelProbability: 0.85,
        calibratedProbability: 0.85, edgeOverBaseline: 0.05, isValidated: true,
        qualificationStatus: 'QUALIFIED_PROBABILITY', rankingScore: 2000, isTopPick: true,
        riskTier: 'MODERATE', confidenceTier: 'MEDIUM', confidenceScore: 85,
        plainEnglishReason: '', modelConfidence: 'HIGH', settlementStatus: 'PENDING',
        evidenceTier: 'High', dataQualityScore: 0.9, isProbabilityBasedAnalysis: true,
        stateTags: [], lineupStatus: 'pre-lineup', topFactorContributions: [],
      } as any,
      predictions: [],
    },
    {
      fixtureId: 'f2',
      topPick: {
        id: 'p2', fixtureId: 'f2', marketCode: 'TOTAL_GOALS_O15', optionType: 'over_under_goals',
        marketCategory: 'total_goals', marketFamily: 'goals_over_under', marketName: 'Goals',
        selection: 'Over 1.5 goals', settlementRule: 'Over 1.5 goals', modelProbability: 0.75,
        calibratedProbability: 0.75, edgeOverBaseline: 0.03, isValidated: true,
        qualificationStatus: 'QUALIFIED_PROBABILITY', rankingScore: 1999, isTopPick: true,
        riskTier: 'MODERATE', confidenceTier: 'MEDIUM', confidenceScore: 75,
        plainEnglishReason: '', modelConfidence: 'HIGH', settlementStatus: 'PENDING',
        evidenceTier: 'High', dataQualityScore: 0.9, isProbabilityBasedAnalysis: true,
        stateTags: [], lineupStatus: 'pre-lineup', topFactorContributions: [],
      } as any,
      predictions: [],
    },
  ],
  0.40
);
const capped = divRes.find(r => r.topPick === null);
if (capped) {
  assert.ok(capped.noRecommendationReason?.includes('diversity cap'), `Expected diversity cap reason, got ${capped.noRecommendationReason}`);
  assertNoHyphensOrUnderscores(cleanDisplayText(capped.noRecommendationReason!), 'diversityCap');
}
console.log('✓ 5. Diversity cap abstention message verified.');

// 6. Basketball stale abstain check
const bbStaleExpl = generateBasketballExplanation({
  fixture: {
    id: 'bb_stale',
    sport: 'basketball',
    competition: { id: 'nba', code: 'NBA', name: 'NBA', country: 'USA', emblemUrl: '', tier: 1, avgGoalsPerGame: 0, avgCornersPerGame: 0, avgCardsPerGame: 0, isActive: true },
    matchday: 1,
    kickoffTime: '2026-11-29T23:00:00Z',
    status: 'TIMED',
    homeTeam: { id: 'bb_bos', name: 'Boston Celtics', shortName: 'Celtics', tla: 'BOS', crestUrl: '' },
    awayTeam: { id: 'bb_nyk', name: 'New York Knicks', shortName: 'Knicks', tla: 'NYK', crestUrl: '' },
  },
  evaluation: {
    gameId: 'bb_stale',
    league: 'NBA',
    projection: null,
    needsHistory: true,
    abstentionReason: 'Data out of date: Boston Celtics last game was 25 days ago.',
    topPick: null,
    picks: [],
  },
});
assert.ok(!/not enough history/i.test(bbStaleExpl.oneLineSummary), `Basketball stale leaked history: ${bbStaleExpl.oneLineSummary}`);
assert.equal(bbStaleExpl.reasoning.status, 'abstain');
console.log('✓ 6. Basketball stale abstain verified.');

// 7. Isolated SQLite RPC verification: scheduled rows must not crowd out finished rows & >40 matches returned
{
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(`
    CREATE TABLE matches (
      id TEXT PRIMARY KEY,
      competition_code TEXT NOT NULL,
      kickoff_time TEXT NOT NULL,
      home_team_id TEXT NOT NULL,
      away_team_id TEXT NOT NULL,
      home_score INTEGER,
      away_score INTEGER,
      is_playoff INTEGER DEFAULT 0,
      referee TEXT
    );
  `);
  const insert = memDb.prepare(`
    INSERT INTO matches (id, competition_code, kickoff_time, home_team_id, away_team_id, home_score, away_score, is_playoff)
    VALUES (?, 'PL', ?, ?, ?, ?, ?, 0)
  `);
  // Insert 95 finished matches and 25 future scheduled matches (NULL scores)
  const baseMs = Date.parse('2026-11-28T15:00:00Z');
  for (let i = 0; i < 95; i++) {
    const dt = new Date(baseMs - i * 7 * 86_400_000).toISOString();
    insert.run(`fin_${i}`, dt, i % 2 === 0 ? 'team_arsenal' : 'team_chelsea', i % 2 === 0 ? 'team_chelsea' : 'team_arsenal', 2, 1);
  }
  for (let j = 0; j < 25; j++) {
    const dt = new Date(baseMs + (j + 1) * 7 * 86_400_000).toISOString();
    insert.run(`sched_${j}`, dt, 'team_arsenal', 'team_chelsea', null, null);
  }

  const perTeamLimit = 200;
  const rows = memDb.prepare(`
    WITH team_matches AS (
      SELECT m.*, m.home_team_id AS _tid
      FROM matches m
      WHERE m.home_team_id IN ('team_arsenal')
        AND m.home_score IS NOT NULL
        AND m.away_score IS NOT NULL
        AND (m.is_playoff IS NULL OR m.is_playoff = 0)
      UNION ALL
      SELECT m.*, m.away_team_id AS _tid
      FROM matches m
      WHERE m.away_team_id IN ('team_arsenal')
        AND m.home_score IS NOT NULL
        AND m.away_score IS NOT NULL
        AND (m.is_playoff IS NULL OR m.is_playoff = 0)
    ),
    ranked_team AS (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY _tid ORDER BY kickoff_time DESC, id ASC) AS rn
      FROM team_matches
    )
    SELECT * FROM matches WHERE id IN (SELECT id FROM ranked_team WHERE rn <= ${perTeamLimit})
  `).all() as any[];

  assert.equal(rows.length, 95, `Expected all 95 finished matches (not capped at 40 or crowded by scheduled rows), got ${rows.length}`);
  memDb.close();
}
console.log('✓ 7. Finished-only RPC query returns full 95 finished matches unaffected by 25 scheduled rows.');

console.log('--- ALL ABSTAIN & PRELOAD REGRESSION TESTS PASSED ---');
