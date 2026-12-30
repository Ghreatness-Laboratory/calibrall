import assert from 'node:assert/strict';
import { selectDiversifiedSlatePicks } from '../lib/prediction/marketSelection';

function pred(code: string, family: string, prob: number, extra: Record<string, unknown> = {}): any {
  return {
    marketCode: code,
    marketFamily: family,
    optionType: family,
    marketCategory: family,
    selection: code,
    calibratedProbability: prob,
    modelProbability: prob,
    competitionBaseRate: 0.45,
    baselineProbability: 0.45,
    edgeOverBaseline: 0.2,
    isValidated: true,
    isSpeculative: false,
    sanityTripwire: false,
    isGenericPick: false,
    rankingScore: 1,
    confidenceTier: 'MEDIUM',
    ...extra,
  };
}

// 8 matches: every headline pick is a stat market (corners / cards / shots), each also has a
// qualifying non-stat alternative at 71%+ in a distinct market.
const statCodes = [
  ['CORNERS_1X2_HOME', 'corners'], ['CARDS_O35', 'bookings'], ['SHOTS_O235', 'total_shots'],
  ['CORNERS_O95', 'corners'], ['CARDS_O45', 'bookings'], ['SOT_O75', 'total_sot'],
  ['CORNERS_O105', 'corners'], ['CARDS_O55', 'bookings'],
];
const altCodes = [
  ['DC_1X', 'double_chance'], ['TOTAL_GOALS_O15', 'goals_over_under'], ['1X2_HOME', 'result'],
  ['BTTS_YES', 'both_teams_to_score'], ['DC_X2', 'double_chance'], ['TOTAL_GOALS_O25', 'goals_over_under'],
  ['AH_HOME_M05', 'handicap'], ['TOTAL_GOALS_U35', 'goals_over_under'],
];
const items: any[] = statCodes.map(([code, fam], i) => {
  const top = pred(code, fam, 0.82, { isTopPick: true, rankingScore: 5 });
  const alt = pred(altCodes[i][0], altCodes[i][1], 0.72);
  return {
    fixtureId: `f${i}`, competitionCode: `L${i}`, kickoffTime: `2026-12-30T${10 + i}:00:00Z`,
    topPick: top, predictions: [top, alt],
  };
});

const out = selectDiversifiedSlatePicks(items, 0.30);
const STAT = new Set(['corners', 'bookings', 'total_shots', 'team_shots', 'total_sot', 'team_sot']);
const active = out.filter((r) => r.topPick);
const statCount = active.filter((r) => STAT.has(String((r.topPick as any).marketFamily))).length;
assert.ok(statCount <= Math.floor(active.length * 0.5), `stat picks ${statCount} of ${active.length} should be <= half`);
// Gate unchanged: every featured pick is still >= 70%.
for (const r of active) assert.ok(((r.topPick as any).calibratedProbability ?? 0) >= 0.7);
// A swap only happens when an alternative qualifies: with no qualifying alternatives nothing changes.
const noAlt = items.map((it) => ({ ...it, predictions: [it.topPick] }));
const out2 = selectDiversifiedSlatePicks(noAlt, 0.30);
console.log('stat picks kept without alternatives:', out2.filter((r) => r.topPick).length);
console.log('slate_stat_group_cap ok', statCount, '/', active.length);
