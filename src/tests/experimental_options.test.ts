import assert from 'node:assert/strict';
import { selectExperimentalOptions } from '../lib/markets/experimentalOptions';

const mk = (o: any): any => ({ id: o.marketCode, calibratedProbability: 0.8, ...o });
const wf = { walkForwardValidation: { allowed: true } };
const preds = [
  mk({ marketCode: 'GOAL_RUN_3_NO', marketCategory: 'goal_runs', optionType: 'goal_runs', calibratedProbability: 0.88 }),
  mk({ marketCode: 'GOAL_RUN_3_YES', marketCategory: 'goal_runs', optionType: 'goal_runs', calibratedProbability: 0.12 }),
  mk({ marketCode: 'GOAL_RUN_2_NO', marketCategory: 'goal_runs', optionType: 'goal_runs', calibratedProbability: 0.55 }),
  mk({ marketCode: 'SHOTS_O215', marketCategory: 'total_shots', edgeOverBaseline: 0.05, evidence: wf, calibratedProbability: 0.74 }),
  mk({ marketCode: 'SHOTS_O235', marketCategory: 'total_shots', edgeOverBaseline: 0.05, evidence: wf, calibratedProbability: 0.71 }),
  mk({ marketCode: 'TEAM_SHOTS_HOME_O105', marketCategory: 'team_shots', edgeOverBaseline: 0.05, calibratedProbability: 0.9 }), // no walk-forward pass
  mk({ marketCode: 'TEAM_SOT_AWAY_O35', marketCategory: 'team_sot', edgeOverBaseline: 0.001, evidence: wf, calibratedProbability: 0.9 }), // no edge
  mk({ marketCode: 'TOTAL_GOALS_O25', marketCategory: 'total_goals', calibratedProbability: 0.9 }),
];
const out = selectExperimentalOptions(preds, { id: 'x', marketCode: 'TOTAL_GOALS_O25' });
assert.deepEqual(out.map((p: any) => p.marketCode), ['GOAL_RUN_3_NO', 'SHOTS_O215']);
// The headline pick is never repeated.
assert.equal(selectExperimentalOptions(preds, { id: 'GOAL_RUN_3_NO', marketCode: 'GOAL_RUN_3_NO' }).some((p: any) => p.marketCode === 'GOAL_RUN_3_NO'), false);
assert.deepEqual(selectExperimentalOptions(undefined), []);
console.log('experimental_options OK');
