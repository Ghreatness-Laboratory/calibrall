import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateSlipAbComparison,
  getGateStatusForTargetOdds,
  type SlipAbStoredPairRow,
} from '@/lib/slips/slipAbEvaluation';
import {
  formatTargetRangeMessage,
  parseTargetOddsInput,
} from '@/lib/slips/targetOddsInput';
import {
  formatBuilderComparisonLine,
  legDiffersFromFixtures,
} from '@/lib/slips/comparisonCopy';
import { buildSlipCandidatesFromEvaluatedSlates } from '@/lib/slips/candidateBuilder';
import { searchSlipsWithStats } from '@/lib/slips/slipSearch';
import { evaluateFixtureMarkets } from '@/lib/prediction/marketSelection';
import type { SlipCandidateLeg, SlipOddsBandId } from '@/lib/slips/types';
import type { Fixture, FixtureContext } from '@/types';
import type { StoredOddsSnapshot } from '@/lib/data/matchesStore';

const NOW_ISO = '2026-12-12T10:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);
const TODAY_KICKOFF = '2026-12-12T17:00:00.000Z';

function makeAbPair(idx: number, opts: {
  band: SlipOddsBandId;
  targetOdds: number;
  builderWon: boolean;
  controlWon: boolean;
}): SlipAbStoredPairRow {
  return {
    id: `ab_${opts.band}_${idx}`,
    parentSource: 'daily_preset',
    recordDate: '2026-12-10',
    oddsBand: opts.band,
    targetOdds: opts.targetOdds,
    riskLevel: 'safe',
    oddsBasis: 'real',
    servedVariant: 'builder',
    builderCombinedOdds: opts.targetOdds,
    builderCombinedProbability: 0.45,
    builderLegs: [],
    builderStatus: opts.builderWon ? 'WON' : 'LOST',
    builderSettledOdds: opts.builderWon ? opts.targetOdds : 0,
    controlCombinedOdds: opts.targetOdds,
    controlCombinedProbability: 0.45,
    controlLegs: [],
    controlStatus: opts.controlWon ? 'WON' : 'LOST',
    controlSettledOdds: opts.controlWon ? opts.targetOdds : 0,
    createdAt: NOW_ISO,
    settledAt: NOW_ISO,
  };
}

function testAbDefaultAndRevertLogic() {
  // 1. 0 settled -> every band uses builder with proof building (0 of 30 settled)
  const emptySummary = evaluateSlipAbComparison([], { now: new Date(NOW_MS) });
  for (const target of [1.53, 2.0, 3.0, 5.0, 15.0, 60.0]) {
    const gate = getGateStatusForTargetOdds(target, emptySummary);
    assert.equal(gate.servedVariant, 'builder', `Target ${target} must default to builder at 0 settled`);
    assert.equal(gate.reverted, false);
    assert.equal(gate.statusLabel, 'Builder picks - proof building (0 of 30 settled)');
  }

  // 2. 14 settled (< 30) even if trailing -> still serves builder (proof building)
  const under30Rows: SlipAbStoredPairRow[] = [];
  for (let i = 0; i < 14; i++) {
    under30Rows.push(
      makeAbPair(i, {
        band: '1.5_to_2.5',
        targetOdds: 2.0,
        builderWon: i < 4,
        controlWon: i < 10,
      })
    );
  }
  const under30Summary = evaluateSlipAbComparison(under30Rows, { now: new Date(NOW_MS) });
  const gate14 = getGateStatusForTargetOdds(2.0, under30Summary);
  assert.equal(gate14.servedVariant, 'builder');
  assert.equal(gate14.reverted, false);
  assert.equal(gate14.statusLabel, 'Builder picks - proof building (14 of 30 settled)');

  // 3. >= 30 settled: statistically worse band (10/30 vs 24/30) reverts ONLY that band
  const revertedRows: SlipAbStoredPairRow[] = [];
  for (let i = 0; i < 30; i++) {
    revertedRows.push(
      makeAbPair(i, {
        band: '2.5_to_4.5',
        targetOdds: 3.0,
        builderWon: i < 10,
        controlWon: i < 24,
      })
    );
    // Keep 1.5_to_2.5 non-worse (18/30 vs 17/30)
    revertedRows.push(
      makeAbPair(100 + i, {
        band: '1.5_to_2.5',
        targetOdds: 2.0,
        builderWon: i < 18,
        controlWon: i < 17,
      })
    );
  }
  const revSummary = evaluateSlipAbComparison(revertedRows, { now: new Date(NOW_MS) });
  const gate3 = getGateStatusForTargetOdds(3.0, revSummary);
  assert.equal(gate3.reverted, true);
  assert.equal(gate3.servedVariant, 'control');
  assert.equal(gate3.statusLabel, 'Reverted: not better in our record');

  const gate2 = getGateStatusForTargetOdds(2.0, revSummary);
  assert.equal(gate2.reverted, false);
  assert.equal(gate2.servedVariant, 'builder');
  assert.equal(gate2.statusLabel, 'Builder picks active');

  console.log('PASS: A/B default builder & >=30 bootstrap-90% revert behavior verified');
}

function testTargetInputValidationAndCommas() {
  assert.equal(parseTargetOddsInput('1.50'), 1.5);
  assert.equal(parseTargetOddsInput('1,50'), 1.5);
  assert.equal(parseTargetOddsInput('1,55'), 1.55);
  assert.equal(parseTargetOddsInput('2,5'), 2.5);
  assert.equal(parseTargetOddsInput('1,000'), 1000);
  assert.equal(parseTargetOddsInput('10,000'), 10000);
  assert.equal(parseTargetOddsInput('1,250.50'), 1250.5);
  assert.ok(Number.isNaN(parseTargetOddsInput('')));
  assert.ok(Number.isNaN(parseTargetOddsInput('abc')));
  assert.ok(Number.isNaN(parseTargetOddsInput('1..5')));

  const msg = formatTargetRangeMessage();
  assert.match(msg, /1\.50/);
  assert.match(msg, /10,000\.00/);
  assert.equal(msg, 'Enter a target between 1.50 and 10,000.00.');

  console.log('PASS: Comma decimal target parsing & validation range message verified');
}

function testComparisonLineCopy() {
  const baseLeg = {
    matchId: 'm_sev',
    sport: 'football',
    matchLabel: 'Sevilla vs Getafe',
    homeTeamId: 't_sev',
    awayTeamId: 't_get',
    homeTeamName: 'Sevilla',
    awayTeamName: 'Getafe',
    competitionId: 'comp_pd',
    competitionCode: 'PD',
    competitionName: 'La Liga',
    kickoffTime: TODAY_KICKOFF,
    marketCode: 'DC_1X',
    marketGroup: 'double_chance',
    marketName: 'Double chance',
    selection: 'Sevilla or draw',
    line: null,
    decimalOdds: 1.19,
    oddsSourceType: 'model_fair',
    bookmakerName: 'Fair odds (no live price)',
    observedAt: null,
    priceAgeMinutes: null,
    priceAgeLabel: 'Fair odds (no live price)',
    calibratedProbability: 0.84,
    impliedProbability: null,
    marketEdge: null,
    expectedValue: null,
    confidenceTier: 'HIGH',
    teamNewsLowered: false,
    teamNewsNote: null,
    oneLineWhy: 'Strong home double chance profile.',
    bookmakerQuotes: [],
    fixturesPickRef: {
      marketCode: 'GB_1_3',
      marketName: 'Goal bounds',
      selection: 'Sevilla goal bounds 1 to 3',
      line: null,
      calibratedProbability: 0.72,
      confidenceTier: 'MEDIUM',
    },
  } as SlipCandidateLeg;

  assert.equal(legDiffersFromFixtures(baseLeg), true);
  assert.equal(
    formatBuilderComparisonLine(baseLeg),
    'Fixtures: Sevilla goal bounds 1 to 3, 72% -> Builder: Sevilla or draw, 84%'
  );

  const equalLeg: SlipCandidateLeg = {
    ...baseLeg,
    marketCode: 'GB_1_3',
    marketName: 'Goal bounds',
    selection: 'Sevilla goal bounds 1 to 3',
    calibratedProbability: 0.72,
  };
  assert.equal(legDiffersFromFixtures(equalLeg), false);
  assert.equal(formatBuilderComparisonLine(equalLeg), null);

  console.log('PASS: Comparison line formatting and equal-leg silence verified');
}

function testAllMarketFamiliesAndDiffShareAudit() {
  const matchups: Array<{
    id: string;
    comp: string;
    compName: string;
    home: string;
    away: string;
    hXg: number;
    aXg: number;
    hAtt: number;
    hDef: number;
    aAtt: number;
    aDef: number;
    hCor: number;
    aCor: number;
    cards: number;
  }> = [
    { id: 'fx_1', comp: 'PL', compName: 'Premier League', home: 'Arsenal', away: 'Everton', hXg: 2.05, aXg: 0.72, hAtt: 1.42, hDef: 0.75, aAtt: 0.80, aDef: 1.25, hCor: 6.4, aCor: 3.8, cards: 3.9 },
    { id: 'fx_2', comp: 'PD', compName: 'La Liga', home: 'Sevilla', away: 'Getafe', hXg: 1.55, aXg: 0.85, hAtt: 1.15, hDef: 0.88, aAtt: 0.85, aDef: 1.12, hCor: 5.5, aCor: 4.1, cards: 5.2 },
    { id: 'fx_3', comp: 'BL1', compName: 'Bundesliga', home: 'Bayern Munich', away: 'Augsburg', hXg: 2.45, aXg: 0.78, hAtt: 1.65, hDef: 0.78, aAtt: 0.84, aDef: 1.38, hCor: 6.8, aCor: 3.5, cards: 3.7 },
    { id: 'fx_4', comp: 'SA', compName: 'Serie A', home: 'Inter Milan', away: 'Udinese', hXg: 1.92, aXg: 0.80, hAtt: 1.35, hDef: 0.78, aAtt: 0.85, aDef: 1.18, hCor: 6.1, aCor: 4.0, cards: 4.6 },
    { id: 'fx_5', comp: 'FL1', compName: 'Ligue 1', home: 'PSG', away: 'Nantes', hXg: 2.25, aXg: 0.75, hAtt: 1.55, hDef: 0.76, aAtt: 0.82, aDef: 1.28, hCor: 6.2, aCor: 3.7, cards: 4.0 },
    { id: 'fx_6', comp: 'PL', compName: 'Premier League', home: 'Liverpool', away: 'Fulham', hXg: 2.15, aXg: 0.90, hAtt: 1.48, hDef: 0.82, aAtt: 0.92, aDef: 1.22, hCor: 6.5, aCor: 4.1, cards: 4.1 },
    { id: 'fx_7', comp: 'PD', compName: 'La Liga', home: 'Atletico Madrid', away: 'Alaves', hXg: 1.78, aXg: 0.68, hAtt: 1.28, hDef: 0.74, aAtt: 0.76, aDef: 1.16, hCor: 5.7, aCor: 3.6, cards: 4.9 },
    { id: 'fx_8', comp: 'SA', compName: 'Serie A', home: 'Napoli', away: 'Monza', hXg: 1.85, aXg: 0.82, hAtt: 1.32, hDef: 0.80, aAtt: 0.84, aDef: 1.15, hCor: 5.9, aCor: 3.9, cards: 4.3 },
  ];

  const entries = matchups.map((m) => {
    const fixture: Fixture = {
      id: m.id,
      competition: {
        id: `comp_${m.comp.toLowerCase()}`,
        name: m.compName,
        code: m.comp,
        country: 'Europe',
        season: '2026',
        sport: 'football',
      },
      homeTeam: { id: `h_${m.id}`, name: m.home, shortName: m.home },
      awayTeam: { id: `a_${m.id}`, name: m.away, shortName: m.away },
      kickoffTime: TODAY_KICKOFF,
      status: 'TIMED',
      sport: 'football',
    };

    const context: FixtureContext = {
      fixtureId: m.id,
      competitionCode: m.comp,
      competitionName: m.compName,
      homeTeamId: `h_${m.id}`,
      awayTeamId: `a_${m.id}`,
      homeTeamName: m.home,
      awayTeamName: m.away,
      homeXg: m.hXg,
      awayXg: m.aXg,
      homeAttackRating: m.hAtt,
      homeDefenseRating: m.hDef,
      awayAttackRating: m.aAtt,
      awayDefenseRating: m.aDef,
      expectedCornersHome: m.hCor,
      expectedCornersAway: m.aCor,
      expectedCards: m.cards,
      sampleSizeMatches: 22,
      homeSampleMatches: 22,
      awaySampleMatches: 22,
      dataCoverageScore: 0.92,
      hasRealTeamStrength: true,
      lineupConfirmed: true,
      homeGoalsRecent: [2, 2, 1, 3, 2, 1, 2, 2, 3, 1],
      awayGoalsRecent: [0, 1, 1, 0, 1, 1, 0, 2, 1, 0],
      homeRecentTotals: [3, 2, 2, 4, 3, 2, 2, 3, 3, 2],
      awayRecentTotals: [1, 2, 2, 1, 2, 3, 1, 3, 2, 1],
      stateTags: [],
    };

    // Provide sample stored bookmaker prices on h2h & totals so real + derived + fair mix
    const pH = Math.min(0.76, Math.max(0.45, m.hXg / (m.hXg + m.aXg + 0.55)));
    const pD = 0.23;
    const pA = Math.max(0.10, 1 - pH - pD);
    const snapshots: StoredOddsSnapshot[] = [
      {
        match_id: m.id,
        market_code: '1X2_HOME',
        selection: `${m.home} win`,
        bookmaker: 'bet365',
        decimal_odds: Number((0.95 / pH).toFixed(2)),
        observed_at: NOW_ISO,
        snapshot_type: 'live_pre_kickoff',
        source: 'the-odds-api',
      },
      {
        match_id: m.id,
        market_code: '1X2_DRAW',
        selection: 'Draw',
        bookmaker: 'bet365',
        decimal_odds: Number((0.95 / pD).toFixed(2)),
        observed_at: NOW_ISO,
        snapshot_type: 'live_pre_kickoff',
        source: 'the-odds-api',
      },
      {
        match_id: m.id,
        market_code: '1X2_AWAY',
        selection: `${m.away} win`,
        bookmaker: 'bet365',
        decimal_odds: Number((0.95 / pA).toFixed(2)),
        observed_at: NOW_ISO,
        snapshot_type: 'live_pre_kickoff',
        source: 'the-odds-api',
      },
      {
        match_id: m.id,
        market_code: 'TOTAL_GOALS_O25',
        selection: 'Over 2.5 goals',
        bookmaker: 'bet365',
        decimal_odds: Number((0.95 / 0.56).toFixed(2)),
        observed_at: NOW_ISO,
        snapshot_type: 'live_pre_kickoff',
        source: 'the-odds-api',
      },
      {
        match_id: m.id,
        market_code: 'TOTAL_GOALS_U25',
        selection: 'Under 2.5 goals',
        bookmaker: 'bet365',
        decimal_odds: Number((0.95 / 0.44).toFixed(2)),
        observed_at: NOW_ISO,
        snapshot_type: 'live_pre_kickoff',
        source: 'the-odds-api',
      },
    ];

    const evalResult = evaluateFixtureMarkets(context, 12);
    return {
      fixture,
      context,
      evalResult,
      snapshots,
      isModeratedOut: false,
    };
  });

  const buildOut = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'football',
      competitionIds: [],
      markets: [],
      oddsBasis: 'real',
      bestPriceComparison: false,
      nowMs: NOW_MS,
    },
    footballEntries: entries,
    basketballEntries: [],
    flaggedFixtureIds: new Set(),
    skipDayFilter: true,
  });

  const mediumOrHigher = buildOut.candidates.filter((c) => c.confidenceTier !== 'LOW');
  const presentGroups = new Set(mediumOrHigher.map((c) => c.marketGroup));
  console.log('Candidate groups in Medium/High pool:', Array.from(presentGroups).sort());
  assert.ok(presentGroups.size >= 5, 'Multiple market families must be eligible in Medium/High pool');

  // Verify diverse targets: 1.50-1.55, 2.00, 3.00, 5.00
  let totalLegs = 0;
  let differingLegs = 0;
  for (const spec of [
    { label: '1.50-1.55', targetOdds: 1.53, minCombinedOdds: 1.5, maxCombinedOdds: 1.55, minLegs: 1, maxLegs: 3 },
    { label: '2.00', targetOdds: 2.0, minLegs: 2, maxLegs: 4 },
    { label: '3.00', targetOdds: 3.0, minLegs: 2, maxLegs: 4 },
    { label: '5.00', targetOdds: 5.0, minLegs: 2, maxLegs: 5 },
  ]) {
    const res = searchSlipsWithStats(buildOut.candidates, {
      targetOdds: spec.targetOdds,
      minCombinedOdds: spec.minCombinedOdds,
      maxCombinedOdds: spec.maxCombinedOdds,
      minLegs: spec.minLegs,
      maxLegs: spec.maxLegs,
      style: 'safest',
      riskLevel: 'safe',
      minTier: 'MEDIUM',
      maxResults: 1,
      allowClosestFallback: true,
      selectionScope: 'builder',
      nowIso: NOW_ISO,
    });
    assert.ok(res.slips.length > 0, `Expected slip for target ${spec.label}`);
    const slip = res.slips[0];
    const diffInSlip = slip.legs.filter((l) => legDiffersFromFixtures(l)).length;
    totalLegs += slip.legs.length;
    differingLegs += diffInSlip;
    console.log(
      `Target ${spec.label}: odds=${slip.combinedOdds.toFixed(2)}, hit=${slip.estimatedHitChancePct.toFixed(1)}%, legs=${slip.legs.length}, differing=${diffInSlip}/${slip.legs.length} (${slip.legs.map((l) => `${l.marketCode}:${l.decimalOdds.toFixed(2)}`).join(', ')})`
    );
  }
  const diffPct = totalLegs > 0 ? Math.round((differingLegs / totalLegs) * 100) : 0;
  console.log(`AUDIT_DIFF_SHARE=${differingLegs}/${totalLegs} (${diffPct}%)`);
  assert.ok(differingLegs > 0, 'Builder must choose alternate markets when optimal for target');
}

function testNoForbiddenWordsInSlipCopy() {
  const files = [
    'src/components/slips/SlipBuilderView.tsx',
    'src/components/slips/SlipCard.tsx',
    'src/components/slips/SlipFiltersSheet.tsx',
    'src/lib/slips/slipAbEvaluation.ts',
    'src/lib/slips/comparisonCopy.ts',
    'src/lib/slips/targetOddsInput.ts',
    'src/app/api/v1/slips/build/route.ts',
  ];
  const forbidden = /\b(perfect|guaranteed)\b/i;
  for (const rel of files) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (forbidden.test(line)) {
        assert.fail(`Forbidden word in ${rel}:${idx + 1}: ${line}`);
      }
      // Check visible string literals for edge/value (excluding identifier names like marketEdge / value={...})
      const stringLiterals = line.match(/(['"`])((?:\\.|(?!\1).)*)\1/g) || [];
      for (const lit of stringLiterals) {
        if (/\b(edge|value)\b/i.test(lit) && !lit.includes('odds_value')) {
          assert.fail(`Forbidden word in literal at ${rel}:${idx + 1}: ${lit}`);
        }
      }
    });
  }
  console.log('PASS: Zero forbidden words (perfect, guaranteed, edge, value) in Slip Builder copy');
}

testAbDefaultAndRevertLogic();
testTargetInputValidationAndCommas();
testComparisonLineCopy();
testAllMarketFamiliesAndDiffShareAudit();
testNoForbiddenWordsInSlipCopy();
