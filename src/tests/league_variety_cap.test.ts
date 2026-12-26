import assert from 'node:assert/strict';
import { selectDiversifiedSlatePicks, type SlatePickCandidate } from '../lib/prediction/marketSelection';
import { buildDailyBestFromCandidates } from '../lib/slips/dailyBest';
import { classifyNoPickReason } from '../lib/prediction/noPickReason';
import { getFreeTierUnlockedIds } from '../lib/auth/tierAccess';

function makePick(fixtureId: string, prob: number) {
  return {
    id: `pred_${fixtureId}`,
    fixtureId,
    marketCode: 'TOTAL_GOALS_O15',
    marketName: 'Over/Under 1.5 Goals',
    marketCategory: 'goals',
    optionType: 'over_under',
    selection: 'Over 1.5 Goals',
    modelProbability: prob,
    calibratedProbability: prob,
    rankingScore: prob * 100,
    isValidated: true,
    isTopPick: true,
    sanityTripwire: false,
    edgeOverBaseline: 0.04,
    confidenceTier: 'HIGH',
  } as any;
}

// 1. Six games in ONE league (EPL) with the exact same top pick (TOTAL_GOALS_O15)
const sixFixtures: SlatePickCandidate[] = [0.84, 0.81, 0.79, 0.77, 0.75, 0.73].map((prob, idx) => {
  const id = `fx_epl_${idx + 1}`;
  const pick = makePick(id, prob);
  return {
    fixtureId: id,
    competitionCode: 'EPL',
    kickoffTime: new Date(Date.now() + (idx + 1) * 3600_000).toISOString(),
    topPick: pick,
    predictions: [pick],
  };
});

// Fixtures list behavior (enforceDiversityCap: false): ALL 6 must show the pick
const fixturesList = selectDiversifiedSlatePicks(sixFixtures, 0.30, {
  enforceDiversityCap: false,
});
assert.equal(fixturesList.length, 6, 'Expected 6 fixtures returned');
for (const fx of fixturesList) {
  assert.ok(fx.topPick, `Fixture ${fx.fixtureId} must keep its qualified pick on Fixtures`);
  assert.equal(fx.topPick?.marketCode, 'TOTAL_GOALS_O15');
  assert.equal(fx.noRecommendationReason, undefined);
}

// 2. Daily Best / featured list: caps identical picks per league at 2 and states honestly why others were skipped
const nowMs = Date.now();
const candidates = [0.84, 0.81, 0.79, 0.77, 0.75, 0.73].map((prob, idx) => ({
  matchId: `fx_epl_${idx + 1}`,
  sport: 'football' as const,
  matchLabel: `Team ${idx + 1}A vs Team ${idx + 1}B`,
  competitionId: 'epl',
  competitionCode: 'EPL',
  competitionName: 'Premier League',
  kickoffTime: new Date(nowMs + (idx + 2) * 3600_000).toISOString(),
  marketCode: 'TOTAL_GOALS_O15',
  marketGroup: 'goals',
  marketName: 'Over/Under 1.5 Goals',
  selection: 'Over 1.5 Goals',
  line: 1.5,
  decimalOdds: 1.45,
  oddsSourceType: 'real_bookmaker' as const,
  bookmakerName: 'TestBook',
  modelProbability: prob,
  calibratedProbability: prob,
  liftOverBaseRate: 0.08,
  confidenceTier: 'HIGH' as const,
  passedBacktest: true,
  sampleMatchesCount: 20,
}));

const dailyBest = buildDailyBestFromCandidates(candidates, { nowMs, requestedN: 6 });
assert.equal(dailyBest.picks.length, 2, 'Featured Daily Best must cap identical picks per league at 2');
assert.equal(dailyBest.skippedForVariety.length, 4, 'Expected 4 picks skipped for variety');
for (const skipped of dailyBest.skippedForVariety) {
  assert.equal(skipped.note, 'also qualifies, not featured to keep variety');
}
assert.match(
  String(dailyBest.varietyCapNote || ''),
  /also qualifies, not featured to keep variety/i
);

// 3. No-pick reason codes & truthful abstention wording
assert.equal(classifyNoPickReason({ hasPredictionRow: false }).code, 'no_prediction_row');
assert.equal(classifyNoPickReason({ fixture: { insufficientData: true } as any }).code, 'no_team_history');
assert.equal(classifyNoPickReason({ fixture: { insufficientData: true } as any }).isTrueAbstention, true);
assert.equal(classifyNoPickReason({ rawReason: 'Data out of date' }).code, 'stale_data');
assert.equal(classifyNoPickReason({ rawReason: 'No fresh bookmaker price available' }).code, 'no_price');
assert.equal(classifyNoPickReason({ rawReason: 'Below minimum confidence threshold' }).code, 'below_tier');
assert.equal(classifyNoPickReason({ rawReason: 'Model abstained: evidence gate' }).code, 'evidence_gate');
assert.equal(classifyNoPickReason({ rawReason: 'model_error: evaluation failed' }).code, 'model_error');
assert.equal(classifyNoPickReason({ rawReason: 'Data out of date' }).isTrueAbstention, false);

// 4. Free-plan limit (5 per league) applied AFTER full qualification, ranked by confidence
const itemsWithUnqualified = [
  ...fixturesList.map((fx) => ({
    id: fx.fixtureId,
    competition: { code: 'EPL' },
    topPick: fx.topPick,
  })),
  { id: 'fx_epl_nopick', competition: { code: 'EPL' }, topPick: null },
];
const unlocked = getFreeTierUnlockedIds(itemsWithUnqualified as any[], undefined, 5);
assert.equal(unlocked.size, 5, 'Free plan should unlock top 5 per league');
assert.ok(unlocked.has('fx_epl_1'));
assert.ok(unlocked.has('fx_epl_5'));
assert.ok(!unlocked.has('fx_epl_6'), '6th qualified pick should be locked on free plan');
assert.ok(!unlocked.has('fx_epl_nopick'), 'Unqualified game must not displace qualified picks');

console.log('PASS: league_variety_cap.test.ts (all assertions passed)');
