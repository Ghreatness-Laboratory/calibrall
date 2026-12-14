import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Fixture } from '@/types';
import type { StoredFootballPickBundle } from '@/lib/prediction/footballPickPersistence';
import {
  computeCorrectScoreBackgroundAudit,
  computeCorrectScoreMatrix,
  evaluateCorrectScoreSlate,
  formatActualScoreOutcomeKey,
  loadCorrectScoreScorecard,
  wilsonCi95,
  type CorrectScoreScorecard,
} from '@/lib/markets/correctScoreService';
import { getLocalDatabase } from '@/lib/supabase/client';
import { serverCache } from '@/lib/cache/serverCache';
import { getMarketFinderCatalog } from '@/lib/markets/marketFinderCatalog';
import { GET as getCorrectScoreRoute } from '@/app/api/v1/markets/correct-score/route';

function makeFixture(
  id: string,
  compId: string,
  compCode: string,
  compName: string,
  home: string,
  away: string,
  kickoffIso: string,
  serverStats?: { homeXg?: number; awayXg?: number }
): Fixture {
  return {
    id,
    sport: 'football',
    homeTeam: { id: `${id}_h`, name: home, shortName: home, tla: home.slice(0, 3).toUpperCase() },
    awayTeam: { id: `${id}_a`, name: away, shortName: away, tla: away.slice(0, 3).toUpperCase() },
    competition: { id: compId, code: compCode, name: compName, country: 'England' },
    kickoffTime: kickoffIso,
    status: 'TIMED',
    serverStats: serverStats
      ? {
          homeXg: serverStats.homeXg ?? 0,
          awayXg: serverStats.awayXg ?? 0,
          expectedCorners: 9.5,
          expectedCards: 3.8,
          homeAvgScored: serverStats.homeXg ?? 1.4,
          homeAvgConceded: 1.1,
          awayAvgScored: serverStats.awayXg ?? 1.1,
          awayAvgConceded: 1.2,
          homeSampleMatches: 18,
          awaySampleMatches: 18,
        }
      : undefined,
  };
}

function makeBundle(
  fixtureId: string,
  homeXg: number,
  awayXg: number,
  status = 'ok'
): StoredFootballPickBundle {
  return {
    fixtureId,
    isHidden: false,
    voidedReason: null,
    modelVersion: 'v2.5.9',
    recordedAt: '2026-12-06T08:00:00.000Z',
    serverStats: {
      homeXg,
      awayXg,
      homeSampleMatches: 18,
      awaySampleMatches: 18,
      insufficientData: status === 'abstain',
    },
    writtenExplanation: {
      fixtureId,
      topHeadline: 'Match goals Over 1.5',
      matchupSummary: 'Model sees balanced tempo.',
      topReasons: [],
      drivers: [],
      reasoning: {
        status,
        homeXg,
        awayXg,
      },
      marketBoard: [],
    },
  };
}

async function run() {
  console.log('--- STARTING CORRECT SCORE TESTS ---');

  // 1. Matrix distribution sums to 1, covers 0..6 x 0..6 + ANY_OTHER, and computes 1 in N cleanly
  const summary = computeCorrectScoreMatrix({
    lambda: 1.42,
    mu: 1.11,
    rho: -0.05,
  });
  assert.ok(
    Math.abs(summary.matrixSumCheck - 1) < 1e-6,
    `Matrix must sum strictly to 1, got ${summary.matrixSumCheck}`
  );
  assert.equal(summary.top3.length, 3);
  assert.equal(summary.top6.length, 6);
  assert.ok(summary.top3[0].probability >= summary.top3[1].probability);
  assert.ok(summary.top3[1].probability >= summary.top3[2].probability);
  assert.equal(
    summary.oneInN,
    Math.max(1, Math.round(1 / summary.top1Probability)),
    'oneInN must be computed directly from top1Probability'
  );
  const resultSum =
    summary.impliedResult.homeWin +
    summary.impliedResult.draw +
    summary.impliedResult.awayWin;
  assert.ok(Math.abs(resultSum - 1) < 0.002, `Implied result must sum to 1, got ${resultSum}`);
  assert.ok(
    Math.abs(
      summary.impliedTotalGoals.over25Probability +
        summary.impliedTotalGoals.under25Probability -
        1
    ) < 0.002
  );
  assert.equal(
    summary.plainSummaryLine,
    `These are the model's most likely scores. Even the top one usually lands about 1 time in ${summary.oneInN}.`
  );
  assert.ok(
    !/\b(picks?|tips?|bets?|recommended)\b/i.test(summary.plainSummaryLine),
    'plainSummaryLine must not use pick/tip/bet/recommended language'
  );

  // Check tail outcome key helper
  assert.equal(formatActualScoreOutcomeKey(2, 1), '2-1');
  assert.equal(formatActualScoreOutcomeKey(6, 6), '6-6');
  assert.equal(formatActualScoreOutcomeKey(7, 0), 'ANY_OTHER');

  // 2. High scoring match gives mass to ANY_OTHER when > 6 goals occur
  const highScoring = computeCorrectScoreMatrix({ lambda: 4.2, mu: 3.1, rho: -0.03 });
  assert.ok(Math.abs(highScoring.matrixSumCheck - 1) < 1e-6);

  // 3. Slate evaluation: zero gating (shows abstained / low-prob matches, zero per-league caps),
  //    default kickoff ascending sort, optional top_score sort, and league/search filters.
  const nowMs = Date.UTC(2026, 11, 6, 10, 0, 0);
  const fixtures: Fixture[] = [
    // High parity -> lower top1Probability, kickoff earliest
    makeFixture('cs_1', 'comp_pl', 'PL', 'Premier League', 'Arsenal', 'Chelsea', new Date(nowMs + 1 * 3_600_000).toISOString(), { homeXg: 1.9, awayXg: 1.8 }),
    // Same league, 3rd match -> must NOT be capped on free tier!
    makeFixture('cs_2', 'comp_pl', 'PL', 'Premier League', 'Liverpool', 'Everton', new Date(nowMs + 2 * 3_600_000).toISOString(), { homeXg: 1.05, awayXg: 0.72 }),
    makeFixture('cs_3', 'comp_pl', 'PL', 'Premier League', 'Brentford', 'Fulham', new Date(nowMs + 3 * 3_600_000).toISOString(), { homeXg: 1.25, awayXg: 1.15 }),
    // Even if status was abstain in regular markets, Correct score still shows it!
    makeFixture('cs_4', 'comp_sa', 'SA', 'Serie A', 'Como', 'Monza', new Date(nowMs + 4 * 3_600_000).toISOString()),
    // No team strength / no xG anywhere -> omitted cleanly
    makeFixture('cs_no_matrix', 'comp_pd', 'PD', 'La Liga', 'NoStrengthA', 'NoStrengthB', new Date(nowMs + 5 * 3_600_000).toISOString()),
  ];

  const bundles = new Map<string, StoredFootballPickBundle>([
    ['cs_1', makeBundle('cs_1', 1.9, 1.8, 'ok')],
    ['cs_2', makeBundle('cs_2', 1.05, 0.72, 'ok')],
    ['cs_3', makeBundle('cs_3', 1.25, 1.15, 'ok')],
    ['cs_4', makeBundle('cs_4', 1.1, 0.9, 'abstain')],
  ]);

  const emptyScorecard: CorrectScoreScorecard = {
    minSampleRequired: 30,
    settledCount: 12,
    hasSufficientSample: false,
    top1Hits: null,
    top1Rate: null,
    top1Ci95: null,
    top3Hits: null,
    top3Rate: null,
    top3Ci95: null,
    settlementBasis: 'Regular time 90m score only',
  };

  const kickoffRes = evaluateCorrectScoreSlate({
    fixtures,
    pickBundles: bundles,
    day: 'today',
    sort: 'kickoff',
    scorecard: emptyScorecard,
    nowMs,
  });

  assert.equal(kickoffRes.counts.shownMatches, 4, 'All 4 matches with score matrices must be shown without caps or abstain gates');
  assert.deepEqual(
    kickoffRes.rows.map((r) => r.fixtureId),
    ['cs_1', 'cs_2', 'cs_3', 'cs_4'],
    'Default sort must be kickoff time ascending'
  );
  assert.equal(kickoffRes.scorecard.hasSufficientSample, false);
  assert.equal(kickoffRes.scorecard.top1Rate, null);

  const topScoreRes = evaluateCorrectScoreSlate({
    fixtures,
    pickBundles: bundles,
    day: 'today',
    sort: 'top_score',
    scorecard: emptyScorecard,
    nowMs,
  });
  assert.ok(
    topScoreRes.rows[0].top1Probability >= topScoreRes.rows[1].top1Probability &&
      topScoreRes.rows[1].top1Probability >= topScoreRes.rows[2].top1Probability,
    'top_score sort must order by top1Probability descending'
  );

  // Search & League filter check
  const plOnly = evaluateCorrectScoreSlate({
    fixtures,
    pickBundles: bundles,
    day: 'today',
    league: 'comp_pl',
    q: 'Brentford',
    scorecard: emptyScorecard,
    nowMs,
  });
  assert.equal(plOnly.rows.length, 1);
  assert.equal(plOnly.rows[0].fixtureId, 'cs_3');

  // 4. Wilson 95% CI sanity
  const ci = wilsonCi95(4, 30);
  assert.ok(ci && ci[0] > 0 && ci[1] < 1 && ci[0] < 4 / 30 && ci[1] > 4 / 30);

  // Live empty scorecard loader works cleanly
  const liveScorecard = await loadCorrectScoreScorecard();
  assert.equal(typeof liveScorecard.settledCount, 'number');
  if (liveScorecard.settledCount < 30) {
    assert.equal(liveScorecard.hasSufficientSample, false);
    assert.equal(liveScorecard.top1Rate, null);
    assert.equal(liveScorecard.top3Rate, null);
  }

  // 5. Strict Isolation Checks
  const catalog = getMarketFinderCatalog();
  assert.ok(
    !catalog.some((f) => f.id === 'correct_score' || f.variants.some((v) => v.marketCode.includes('CORRECT_SCORE'))),
    'Correct score must NEVER appear in RAW_MARKET_FINDER_FAMILIES / market_finder_pool'
  );

  for (const rel of [
    'src/app/matches/page.tsx',
    'src/app/matches/[id]/page.tsx',
    'src/app/saved/page.tsx',
    'src/app/slips/page.tsx',
    'src/app/performance/page.tsx',
    'src/lib/slips/dailyBest.ts',
    'src/lib/prediction/footballForwardRecord.ts',
  ]) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.ok(
      !/CORRECT_SCORE|correctScore/i.test(content),
      `Correct score must NEVER leak into ${rel}`
    );
  }

  // Correct score UI components must avoid pick/tip/bet/recommended & slip links
  const detailModalCode = fs.readFileSync(
    path.join(process.cwd(), 'src/components/CorrectScoreDetailModal.tsx'),
    'utf8'
  );
  assert.ok(
    !/\b(picks?|tips?|bets?|recommended)\b/i.test(detailModalCode),
    'CorrectScoreDetailModal must not use pick/tip/bet/recommended language'
  );
  assert.ok(!detailModalCode.includes('Add to slip'), 'CorrectScoreDetailModal must not have Add to slip');

  const marketsPageCode = fs.readFileSync(
    path.join(process.cwd(), 'src/app/markets/page.tsx'),
    'utf8'
  );
  const csUiBlockStart = marketsPageCode.indexOf('{/* Correct Score View */}');
  const csUiBlockEnd = marketsPageCode.indexOf('{/* Summary & Excluded Toggle */}');
  assert.ok(csUiBlockStart > 0 && csUiBlockEnd > csUiBlockStart, 'Expected Correct Score View JSX block in /markets');
  const csUiSlice = marketsPageCode
    .slice(csUiBlockStart, csUiBlockEnd)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  assert.ok(
    !/\b(picks?|tips?|bets?|recommended)\b/i.test(csUiSlice),
    'Correct score UI block in /markets must not contain pick/tip/bet/recommended language'
  );
  assert.ok(!csUiSlice.includes('Add to slip'), 'Correct score UI block must not contain Add to slip');
  assert.ok(!csUiSlice.includes('/matches/'), 'Correct score match rows must not link to /matches/[id]');

  // 6. Auth guard on /api/v1/markets/correct-score
  const unauthRes = await getCorrectScoreRoute(
    new Request('http://localhost:3000/api/v1/markets/correct-score?day=today', {
      headers: { 'x-calibrall-tier': 'premium' },
    })
  );
  assert.equal(unauthRes.status, 401, 'GET /api/v1/markets/correct-score must reject unauthenticated callers with 401');

  // 7. Background audit & strict CI95 > 0 draw/low-score correction gate check
  await serverCache.bust('correct_score:background_audit:v1');
  const emptyAudit = await computeCorrectScoreBackgroundAudit();
  assert.equal(emptyAudit.correctionEval.applied, false);

  const db = getLocalDatabase();
  if (db) {
    const testPrefix = 'cs_audit_test_';
    try {
      await serverCache.bust('correct_score:background_audit:v1');
      db.prepare(`DELETE FROM matches WHERE id LIKE ?`).run(`${testPrefix}%`);
      const insertStmt = db.prepare(
        `INSERT INTO matches (id, provider_id, competition_code, season, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, source)
         VALUES (?, ?, 'PL', '2025', ?, ?, ?, ?, ?, 'FINISHED', ?, ?, 'test')`
      );
      const baseDate = Date.UTC(2025, 0, 1, 15, 0, 0);
      const teams = Array.from({ length: 12 }, (_, idx) => `cs_audit_team_${idx}`);
      const sampleScores: Array<[number, number]> = [
        [1, 1], [1, 0], [2, 1], [0, 0], [2, 0], [0, 1], [1, 2], [2, 2], [3, 1], [0, 2],
      ];
      for (let i = 0; i < 500; i += 1) {
        const h = teams[i % teams.length];
        const a = teams[(i + 1 + (i % 5)) % teams.length];
        const [hs, as] = sampleScores[i % sampleScores.length];
        const ko = new Date(baseDate + i * 86_400_000).toISOString();
        const rowId = `${testPrefix}${i}`;
        insertStmt.run(rowId, rowId, h, a, h, a, ko, hs, as);
      }

      const fullAudit = await computeCorrectScoreBackgroundAudit();
      assert.equal(fullAudit.status, 'ready');
      assert.ok(fullAudit.sampleSize > 200);
      assert.ok(fullAudit.modelLogLoss !== null && fullAudit.leagueEmpiricalLogLoss !== null);
      assert.equal(fullAudit.lowScoreCalibration.length, 5);
      assert.ok(fullAudit.correctionEval.holdoutSampleSize >= 200);
      if (fullAudit.correctionEval.applied) {
        assert.ok(
          fullAudit.correctionEval.improvementCi95 !== null &&
            fullAudit.correctionEval.improvementCi95[0] > 0,
          'Correction may only apply when CI95 lower > 0'
        );
      } else {
        assert.deepEqual(fullAudit.correctionEval.multipliers, {
          '0-0': 1,
          '1-1': 1,
          '1-0': 1,
          '0-1': 1,
        });
      }
    } finally {
      db.prepare(`DELETE FROM matches WHERE id LIKE ?`).run(`${testPrefix}%`);
      await serverCache.bust('correct_score:background_audit:v1');
    }
  }

  console.log('ALL CORRECT SCORE TESTS PASSED.');
}

void run().catch((err) => {
  console.error('correct_score.test.ts FAILED:', err);
  process.exit(1);
});
