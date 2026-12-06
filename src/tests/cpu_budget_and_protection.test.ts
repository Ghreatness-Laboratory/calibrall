import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

import {
  extractClientIp,
  isKnownCrawlerUserAgent,
  shouldBlockApiCrawler,
} from '../lib/auth/botProtection';
import { handleAuthMiddleware } from '../middleware';
import {
  getSlipBuilderTierPolicy,
  getSlipScannerTierPolicy,
  SLIP_BUILDER_DAILY_LIMITS,
  SLIP_SCANNER_DAILY_LIMITS,
} from '../lib/tiers';
import { evaluateFixtureMarkets } from '../lib/prediction/marketSelection';
import { shadowLearningLoop } from '../lib/prediction/shadowLearningLoop';
import { searchSlipsWithStats } from '../lib/slips/slipSearch';
import type { SlipCandidateLeg } from '../lib/slips/types';
import { GET as getHealthRoot } from '../app/api/health/route';
import type { FixtureContext } from '../types';

function makeCandidate(idx: number, odds: number, prob: number): SlipCandidateLeg {
  return {
    matchId: `fix_cpu_${idx}`,
    sport: 'football',
    matchLabel: `Home ${idx} vs Away ${idx}`,
    homeTeamId: `team_h_${idx}`,
    awayTeamId: `team_a_${idx}`,
    homeTeamName: `Home ${idx}`,
    awayTeamName: `Away ${idx}`,
    competitionId: idx % 2 === 0 ? 'comp_pl' : 'comp_pd',
    competitionCode: idx % 2 === 0 ? 'PL' : 'PD',
    competitionName: idx % 2 === 0 ? 'Premier League' : 'La Liga',
    kickoffTime: new Date(Date.now() + (idx + 2) * 3_600_000).toISOString(),
    marketCode: 'TOTAL_GOALS_O15',
    marketGroup: 'total_goals',
    marketName: 'Total Goals',
    selection: 'Over 1.5 Goals',
    line: 1.5,
    decimalOdds: odds,
    oddsSourceType: 'real_bookmaker',
    bookmakerName: 'test-book',
    observedAt: new Date().toISOString(),
    priceAgeMinutes: 5,
    priceAgeLabel: '5m ago',
    calibratedProbability: prob,
    impliedProbability: Number((1 / odds).toFixed(4)),
    marketEdge: Number((prob - 1 / odds).toFixed(4)),
    expectedValue: Number((prob * odds - 1).toFixed(4)),
    confidenceTier: 'HIGH',
    teamNewsLowered: false,
    teamNewsNote: null,
    oneLineWhy: 'Strong attacking expectation.',
    bookmakerQuotes: [],
  };
}

function makeSampleFixtureContext(fixtureId: string): FixtureContext {
  return {
    fixtureId,
    homeTeamName: 'Arsenal',
    awayTeamName: 'Chelsea',
    competitionCode: 'PL',
    homeAttackRating: 1.35,
    homeDefenseRating: 0.9,
    awayAttackRating: 1.05,
    awayDefenseRating: 1.15,
    homeFormPoints: 12,
    awayFormPoints: 7,
    homeGoalsScoredAvg: 1.85,
    homeGoalsConcededAvg: 0.95,
    awayGoalsScoredAvg: 1.15,
    awayGoalsConcededAvg: 1.45,
    homeXg: 1.88,
    awayXg: 1.04,
    expectedCornersHome: 5.8,
    expectedCornersAway: 4.5,
    expectedCards: 4.2,
    sampleSizeMatches: 24,
    homeSampleMatches: 24,
    awaySampleMatches: 24,
    dataCoverageScore: 0.95,
    stateTags: [],
    lineupConfirmed: true,
    factors: {
      team_form: { isMeasured: true, value: 0.15, description: 'Strong recent home form', confidence: 0.9 },
      head_to_head: { isMeasured: true, value: 0, description: 'Balanced H2H history', confidence: 0.8 },
      home_advantage: { isMeasured: true, value: 0.12, description: 'Positive home record', confidence: 0.9 },
      schedule_fatigue: { isMeasured: false, value: 0, description: '', confidence: 0 },
      squad_absences: { isMeasured: false, value: 0, description: '', confidence: 0 },
      motivation_context: { isMeasured: false, value: 0, description: '', confidence: 0 },
    },
  };
}

async function runTests() {
  console.log('=== CPU BUDGET, BOT PROTECTION & CACHE VERIFICATION ===');

  // 1. Crawler detection & API route blocking
  assert.strictEqual(isKnownCrawlerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.strictEqual(isKnownCrawlerUserAgent('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.0)'), true);
  assert.strictEqual(isKnownCrawlerUserAgent('AhrefsBot/7.0'), true);
  assert.strictEqual(isKnownCrawlerUserAgent('python-requests/2.31.0'), true);
  assert.strictEqual(isKnownCrawlerUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'), false);

  const botApiReq = new Request('http://localhost:3000/api/v1/fixtures', {
    headers: { 'user-agent': 'Googlebot/2.1' },
  });
  const blockedRes = shouldBlockApiCrawler('/api/v1/fixtures', botApiReq);
  assert.ok(blockedRes, 'Googlebot on /api/v1/fixtures must be blocked');
  assert.strictEqual(blockedRes.status, 403);
  const blockedBody = await blockedRes.json();
  assert.strictEqual(blockedBody.code, 'BOT_BLOCKED');

  // Exemptions: webhooks & authenticated sync/admin/bearer callers
  const webhookReq = new Request('http://localhost:3000/api/payments/paystack/webhook', {
    headers: { 'user-agent': 'python-requests/2.31.0' },
  });
  assert.strictEqual(shouldBlockApiCrawler('/api/payments/paystack/webhook', webhookReq), null);

  const syncReq = new Request('http://localhost:3000/api/v1/sync', {
    headers: { 'user-agent': 'python-requests/2.31.0', 'x-sync-secret': 'secret-123' },
  });
  assert.strictEqual(shouldBlockApiCrawler('/api/v1/sync', syncReq), null);

  // IP extraction uses first forwarded IP cleanly
  const xffReq = new Request('http://localhost:3000/api/health', {
    headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
  });
  assert.strictEqual(extractClientIp(xffReq), '203.0.113.10');

  // 2. Middleware crawler block & IP rate limiting on /api/auth/*
  const mwBotRes = await handleAuthMiddleware(
    new NextRequest('http://localhost:3000/api/v1/markets', {
      headers: { 'user-agent': 'GPTBot/1.0' },
    })
  );
  assert.strictEqual(mwBotRes.status, 403);

  const testAuthIp = '198.51.100.44';
  for (let i = 0; i < 30; i++) {
    const okRes = await handleAuthMiddleware(
      new NextRequest('http://localhost:3000/api/auth/login', {
        headers: { 'x-forwarded-for': testAuthIp, 'user-agent': 'Mozilla/5.0' },
      })
    );
    assert.strictEqual(okRes.status, 200, `Request #${i + 1} within IP limit should pass`);
  }
  const overAuthRes = await handleAuthMiddleware(
    new NextRequest('http://localhost:3000/api/auth/login', {
      headers: { 'x-forwarded-for': testAuthIp, 'user-agent': 'Mozilla/5.0' },
    })
  );
  assert.strictEqual(overAuthRes.status, 429, '31st request within 60s to /api/auth/* must be rate-limited (429)');

  // Unauthenticated visitor hitting / passes fast without session cookies
  const landingRes = await handleAuthMiddleware(
    new NextRequest('http://localhost:3000/', {
      headers: { 'x-forwarded-for': '198.51.100.45', 'user-agent': 'Mozilla/5.0' },
    })
  );
  assert.strictEqual(landingRes.status, 200);

  // 3. Tier daily limits: Free 3, Basic 10, Pro 30, Premium 100, admin unlimited
  assert.deepStrictEqual(SLIP_BUILDER_DAILY_LIMITS, {
    free: 3,
    basic: 10,
    pro: 30,
    premium: 100,
    admin: null,
  });
  assert.deepStrictEqual(SLIP_SCANNER_DAILY_LIMITS, {
    free: 3,
    basic: 10,
    pro: 30,
    premium: 100,
    admin: null,
  });
  assert.strictEqual(getSlipBuilderTierPolicy('free', false).dailyBuildLimit, 3);
  assert.strictEqual(getSlipBuilderTierPolicy('basic', false).dailyBuildLimit, 10);
  assert.strictEqual(getSlipBuilderTierPolicy('pro', false).dailyBuildLimit, 30);
  assert.strictEqual(getSlipBuilderTierPolicy('premium', false).dailyBuildLimit, 100);
  assert.strictEqual(getSlipBuilderTierPolicy('free', true).dailyBuildLimit, null);

  assert.strictEqual(getSlipScannerTierPolicy('free', false).dailyScanLimit, 3);
  assert.strictEqual(getSlipScannerTierPolicy('basic', false).dailyScanLimit, 10);
  assert.strictEqual(getSlipScannerTierPolicy('pro', false).dailyScanLimit, 30);
  assert.strictEqual(getSlipScannerTierPolicy('premium', false).dailyScanLimit, 100);
  assert.strictEqual(getSlipScannerTierPolicy('free', true).dailyScanLimit, null);

  // 4. Read-only evaluation guard: shadow pairs are NOT persisted on read requests unless persistShadow: true
  const beforeShadowCount = shadowLearningLoop.getSummary().totalRecorded;
  evaluateFixtureMarkets(makeSampleFixtureContext('fix_cpu_readonly_1'), 6, undefined);
  const afterReadOnlyCount = shadowLearningLoop.getSummary().totalRecorded;
  assert.strictEqual(
    afterReadOnlyCount,
    beforeShadowCount,
    'evaluateFixtureMarkets without persistShadow must not write shadow pairs on read requests'
  );

  // 5. Slip search hard budget cap (<= 4000ms)
  const samplePool: SlipCandidateLeg[] = Array.from({ length: 18 }, (_, i) =>
    makeCandidate(i, 1.25 + (i % 4) * 0.1, 0.78 - (i % 3) * 0.02)
  );
  const t0 = Date.now();
  const slipStats = searchSlipsWithStats(samplePool, {
    targetOdds: 4.0,
    style: 'safe',
    riskLevel: 'safe',
    timeBudgetMs: 120_000, // deliberately huge; must clamp cleanly
  });
  const searchElapsed = Date.now() - t0;
  assert.ok(searchElapsed < 4_500, `Slip search exceeded hard time cap: ${searchElapsed}ms`);
  assert.ok(slipStats.slips.length > 0, 'Slip search should return slips within time cap');

  // 6. Health route caching header & IP rate limit
  const healthIp = '198.51.100.77';
  const healthRes = await getHealthRoot(
    new Request('http://localhost:3000/api/health', {
      headers: { 'x-forwarded-for': healthIp, 'user-agent': 'Mozilla/5.0' },
    })
  );
  if (healthRes.status === 200) {
    const cc = healthRes.headers.get('cache-control') || '';
    assert.ok(cc.includes('s-maxage=120'), `200 /api/health must expose s-maxage=120, got ${cc}`);
  }
  let sawHealth429 = false;
  for (let i = 0; i < 65; i++) {
    const res = await getHealthRoot(
      new Request('http://localhost:3000/api/health', {
        headers: { 'x-forwarded-for': healthIp, 'user-agent': 'Mozilla/5.0' },
      })
    );
    if (res.status === 429) {
      sawHealth429 = true;
      break;
    }
  }
  assert.strictEqual(sawHealth429, true, '/api/health must enforce per-IP rate limit');

  // 7. Scheduled workflow cadence & SW cache hygiene
  const syncWorkflow = fs.readFileSync(
    path.join(process.cwd(), '.github/workflows/scheduled-sync.yml'),
    'utf8'
  );
  assert.ok(syncWorkflow.includes("cron: '0 */2 * * *'"), 'Scheduled sync cron must run every 2 hours');

  const swCode = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  assert.ok(swCode.includes('no-store'), 'Service worker must skip caching no-store responses');

  console.log('ALL CPU BUDGET, BOT PROTECTION & CACHE CHECKS PASSED');
}

runTests().catch((err) => {
  console.error('cpu_budget_and_protection.test.ts FAILED:', err);
  process.exit(1);
});
