import assert from 'node:assert/strict';
import {
  evaluateMarketFinderSlate,
  MARKET_FINDER_EXCLUSION_CODES,
} from '@/lib/markets/marketFinderService';
import { getMarketFinderCatalog } from '@/lib/markets/marketFinderCatalog';
import { checkMarketGating } from '@/lib/prediction/marketGating';
import { getMarketFamily } from '@/lib/prediction/marketSelection';
import type { StoredFootballPickBundle } from '@/lib/prediction/footballPickPersistence';
import { getMarketFinderTierPolicy } from '@/lib/tiers';
import type { Fixture } from '@/types';

const nowMs = Date.UTC(2026, 11, 24, 12, 0, 0);
const kickoffIso = new Date(nowMs + 4 * 3_600_000).toISOString();

function makeFixture(id: string, compCode = 'PL', compName = 'Premier League', insufficientData = false): Fixture {
  return {
    id,
    sport: 'football',
    kickoffTime: kickoffIso,
    status: 'TIMED',
    insufficientData,
    competition: {
      id: `comp_${compCode.toLowerCase()}`,
      code: compCode,
      name: compName,
    },
    homeTeam: { id: `${id}_h`, name: 'Arsenal', shortName: 'Arsenal', tla: 'ARS' },
    awayTeam: { id: `${id}_a`, name: 'Chelsea', shortName: 'Chelsea', tla: 'CHE' },
  } as unknown as Fixture;
}

function makeBundle(
  fixtureId: string,
  marketBoard: any[],
  opts?: { status?: string; recordedAt?: string; isStaleData?: boolean; homeSampleCount?: number; awaySampleCount?: number }
): StoredFootballPickBundle {
  return {
    fixtureId,
    isHidden: false,
    voidedReason: null,
    modelVersion: 'v2.5.9',
    recordedAt: opts?.recordedAt ?? new Date(nowMs - 30 * 60_000).toISOString(),
    writtenExplanation: {
      oneLineSummary: 'Summary',
      fullSummary: 'Full summary',
      driverTiles: [],
      reasoning: {
        status: opts?.status ?? 'active',
        homeXg: 1.9,
        awayXg: 1.3,
        homeAvgScored: 2.0,
        homeAvgConceded: 0.9,
        awayAvgScored: 1.2,
        awayAvgConceded: 1.5,
        homeSampleCount: opts?.homeSampleCount ?? 20,
        awaySampleCount: opts?.awaySampleCount ?? 20,
        h2hMeetingsCount: 5,
        isStaleData: Boolean(opts?.isStaleData),
      },
      alternates: [],
      marketBoard,
      generatedAt: new Date(nowMs - 30 * 60_000).toISOString(),
      confidenceTier: 'HIGH',
      confidenceReason: 'Clear edge',
      rawProbability: 0.78,
      calibratedProbability: 0.78,
      validationPassed: true,
      validationIssues: [],
      fallbackApplied: false,
    },
  };
}

const adminPolicy = getMarketFinderTierPolicy('premium', true);

// Test 1: A validated market with qualifying data MUST return > 0 rows
{
  const fx = makeFixture('fx_qual');
  const bundles = new Map<string, StoredFootballPickBundle>([
    [
      'fx_qual',
      makeBundle('fx_qual', [
        {
          marketCode: 'TOTAL_GOALS_O15',
          marketName: 'Goals totals',
          selection: 'Over 1.5 goals',
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          line: 1.5,
          calibratedProbability: 0.81,
          confidenceTier: 'HIGH',
          recommended: true,
          isTopPick: true,
          isValidated: true,
        },
      ]),
    ],
  ]);

  const res = evaluateMarketFinderSlate({
    fixtures: [fx],
    pickBundles: bundles,
    quotesByMatch: {},
    flaggedFixtureIds: new Set(),
    query: { view: 'by_market', family: 'goals', market: 'TOTAL_GOALS_O15', day: 'next7', minTier: 'LOW' },
    tierPolicy: adminPolicy,
    nowMs,
  });

  assert.ok(
    res.counts.qualifyingTotal >= 1 && res.rows.length >= 1,
    `Expected qualifying market TOTAL_GOALS_O15 to return >= 1 row, got ${res.rows.length} (excluded: ${JSON.stringify(res.excluded)})`
  );
}

// Test 2: COMBO_BTTS_YES_O25 is excluded honestly by evidence_gate (NOT lowered)
{
  const fx1 = makeFixture('fx_btts_1', 'PL', 'Premier League');
  const fx2 = makeFixture('fx_btts_2', 'PD', 'La Liga');
  const bundles = new Map<string, StoredFootballPickBundle>([
    [
      'fx_btts_1',
      makeBundle('fx_btts_1', [
        {
          marketCode: 'COMBO_BTTS_YES_O25',
          marketName: 'Over 2.5 goals and BTTS',
          selection: 'Over 2.5 goals and BTTS: Yes',
          optionType: 'both_teams_to_score',
          marketCategory: 'combos',
          line: 2.5,
          calibratedProbability: 0.56,
          confidenceTier: 'MEDIUM',
          recommended: true,
          isValidated: true,
        },
      ]),
    ],
    [
      'fx_btts_2',
      makeBundle('fx_btts_2', [
        {
          marketCode: 'COMBO_BTTS_YES_O25',
          marketName: 'Over 2.5 goals and BTTS',
          selection: 'Over 2.5 goals and BTTS: Yes',
          optionType: 'both_teams_to_score',
          marketCategory: 'combos',
          line: 2.5,
          calibratedProbability: 0.54,
          confidenceTier: 'LOW',
          recommended: true,
          isValidated: true,
        },
      ]),
    ],
  ]);

  const res = evaluateMarketFinderSlate({
    fixtures: [fx1, fx2],
    pickBundles: bundles,
    quotesByMatch: {},
    flaggedFixtureIds: new Set(),
    query: { view: 'by_market', family: 'btts', market: 'COMBO_BTTS_YES_O25', day: 'next7', minTier: 'LOW' },
    tierPolicy: adminPolicy,
    nowMs,
  });

  assert.equal(res.rows.length, 0, 'BTTS combo must remain blocked by walk-forward evidence gate');
  assert.equal(res.exclusionCounts.evidence_gate, 2, 'Both fixtures must be counted under evidence_gate');
  assert.equal(res.selectedMarketValidated, false, 'COMBO_BTTS_YES_O25 must be marked unvalidated');
  assert.equal(
    res.emptyMessage,
    "This market hasn't passed our accuracy test yet, so we don't publish picks for it.",
    `Expected exact non-validated message, got: ${res.emptyMessage}`
  );
  assert.equal(res.suggestedValidatedMarkets.length, 3, 'Must return 3 validated market jump buttons');
  for (const s of res.suggestedValidatedMarkets) {
    assert.notEqual(s.familyId, 'btts', 'Suggested market must not be unvalidated btts family');
  }
}

// Test 3: All 7 exclusion reason codes exist and sum to excludedCount
{
  const fNoPred = makeFixture('fx_nopred');
  const fThin = makeFixture('fx_thin');
  const fStale = makeFixture('fx_stale', 'PL', 'Premier League', true);
  const fBelow = makeFixture('fx_below');
  const bundles = new Map<string, StoredFootballPickBundle>([
    ['fx_thin', makeBundle('fx_thin', [], { status: 'thin_history', homeSampleCount: 3, awaySampleCount: 4 })],
    [
      'fx_stale',
      makeBundle(
        'fx_stale',
        [
          {
            marketCode: 'TOTAL_GOALS_O15',
            marketName: 'Goals totals',
            selection: 'Over 1.5 goals',
            optionType: 'over_under_goals',
            marketCategory: 'total_goals',
            line: 1.5,
            calibratedProbability: 0.72,
            confidenceTier: 'MEDIUM',
            recommended: true,
          },
        ],
        { isStaleData: true }
      ),
    ],
    [
      'fx_below',
      makeBundle('fx_below', [
        {
          marketCode: 'TOTAL_GOALS_O15',
          marketName: 'Goals totals',
          selection: 'Over 1.5 goals',
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          line: 1.5,
          calibratedProbability: 0.65,
          confidenceTier: 'LOW',
          recommended: true,
        },
      ]),
    ],
  ]);

  const res = evaluateMarketFinderSlate({
    fixtures: [fNoPred, fThin, fStale, fBelow],
    pickBundles: bundles,
    quotesByMatch: {},
    flaggedFixtureIds: new Set(),
    query: { view: 'by_market', family: 'goals', market: 'TOTAL_GOALS_O15', day: 'next7', minTier: 'HIGH' },
    tierPolicy: adminPolicy,
    nowMs,
  });

  for (const code of MARKET_FINDER_EXCLUSION_CODES) {
    assert.equal(typeof res.exclusionCounts[code], 'number', `Missing exclusionCount bucket: ${code}`);
  }
  const sum = MARKET_FINDER_EXCLUSION_CODES.reduce((acc, k) => acc + res.exclusionCounts[k], 0);
  assert.equal(sum, res.counts.excludedCount, 'Exclusion reason counts must sum to excludedCount');
  assert.equal(res.exclusionCounts.no_prediction_row, 1);
  assert.equal(res.exclusionCounts.no_team_history, 1);
  assert.equal(res.exclusionCounts.below_tier, 1);
}

// Test 4: Stale / missing prediction data shows honest "sync is behind" message
{
  const fNoPred = makeFixture('fx_missing_1');
  const staleIso = new Date(nowMs - 14 * 3_600_000).toISOString();
  const res = evaluateMarketFinderSlate({
    fixtures: [fNoPred],
    pickBundles: new Map(),
    quotesByMatch: {},
    flaggedFixtureIds: new Set(),
    query: { view: 'by_market', family: 'goals', market: 'TOTAL_GOALS_O15', day: 'next7', minTier: 'LOW' },
    tierPolicy: adminPolicy,
    dataLastUpdatedAt: staleIso,
    nowMs,
  });

  assert.equal(res.dataFreshness.isBehind, true);
  assert.ok(
    res.emptyMessage?.includes('sync is behind') && res.emptyMessage?.includes('Data last updated'),
    `Expected honest stale-sync message, got: ${res.emptyMessage}`
  );
}

// Test 5: Catalog sorts validated markets first and fallback matches checkMarketGating
{
  const cat = getMarketFinderCatalog();
  let seenUnvalidatedFamily = false;
  for (const fam of cat) {
    if (fam.isValidated === false) {
      seenUnvalidatedFamily = true;
      assert.equal(fam.validationLabel, 'Not validated yet');
    } else {
      assert.equal(
        seenUnvalidatedFamily,
        false,
        `Validated family ${fam.id} appeared after an unvalidated family`
      );
    }

    let seenUnvalidatedVar = false;
    for (const v of fam.variants) {
      if (v.isValidated === false) {
        seenUnvalidatedVar = true;
        assert.equal(v.validationLabel, 'Not validated yet');
      } else {
        assert.equal(
          seenUnvalidatedVar,
          false,
          `Validated variant ${v.marketCode} appeared after an unvalidated variant in ${fam.id}`
        );
      }

      const mf = getMarketFamily(v.optionType, v.marketCode, v.marketCategory);
      const anyLiveValidated = (['E0', 'D1', 'USA'] as const).some((code) => {
        const g = checkMarketGating(mf, code, 30, v.multiGoalsScope);
        return g.isAllowed && g.tierMode !== 'DISABLED' && g.tierMode !== 'SPECULATIVE_ONLY';
      });
      assert.equal(
        v.isValidated !== false,
        anyLiveValidated,
        `Fallback catalog validation drifted for ${v.marketCode}: catalog=${v.isValidated}, checkMarketGating=${anyLiveValidated}`
      );
    }
  }
}

console.log('market_finder_diagnostics: ALL TESTS PASSED');
