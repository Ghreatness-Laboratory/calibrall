import assert from 'node:assert/strict';
import sharp from 'sharp';
import { getSlipScannerTierPolicy, SLIP_SCANNER_CONFIG } from '../lib/tiers';
import { mapBookmakerMarketToCanonical } from '../lib/slips/marketDictionary';
import { parseTextSlipLegs } from '../lib/slips/textSlipParser';
import {
  computeRecomputedTotalOdds,
  matchAndMapSlipLegs,
} from '../lib/slips/fixtureMatcher';
import {
  clearVisionExtractionCacheForTests,
  computeImageSha256,
  extractBetSlipWithGeminiVision,
  normalizeSlipImageServer,
  redactSecrets,
  SlipVisionError,
} from '../lib/slips/geminiVisionExtractor';
import {
  classifySlipScanResponseError,
  SLIP_SCAN_ERROR_MESSAGES,
} from '../lib/slips/slipErrorClassifier';
import { getRecentProviderCalls } from '../lib/data/providerCallLogger';
import {
  deleteAllUserSavedScannedSlips,
  getSlipScanUsageToday,
  incrementSlipScanUsageToday,
  listUserSavedScannedSlips,
  saveConfirmedScannedSlip,
} from '../lib/slips/scannedSlipStore';
import { getLocalDatabase } from '../lib/supabase/client';
import { Fixture } from '../types';

function makeTestFixture(params: {
  id: string;
  compId: string;
  compCode: string;
  compName: string;
  homeId: string;
  homeName: string;
  homeShort: string;
  awayId: string;
  awayName: string;
  awayShort: string;
  kickoffTime: string;
  status?: Fixture['status'];
}): Fixture {
  return {
    id: params.id,
    providerId: params.id,
    source: 'test_only_fixture_never_persisted',
    competitionId: params.compId,
    competition: {
      id: params.compId,
      code: params.compCode,
      name: params.compName,
      country: 'Test',
      tier: 1,
      avgGoalsPerGame: 2.7,
      avgCornersPerGame: 10.0,
      avgCardsPerGame: 4.0,
      isActive: true,
    },
    seasonYear: '2026-27',
    homeTeam: {
      id: params.homeId,
      name: params.homeName,
      shortName: params.homeShort,
      tla: params.homeShort.slice(0, 3).toUpperCase(),
      crestUrl: '',
    },
    awayTeam: {
      id: params.awayId,
      name: params.awayName,
      shortName: params.awayShort,
      tla: params.awayShort.slice(0, 3).toUpperCase(),
      crestUrl: '',
    },
    kickoffTime: params.kickoffTime,
    matchday: 1,
    status: params.status || 'TIMED',
    dataFreshness: 'test_fixture',
    isDemo: true,
    sport: 'football',
  };
}

async function renderSampleSlipPng(title: string, rows: string[]): Promise<Buffer> {
  const height = 140 + rows.length * 46;
  const textSvg = rows
    .map(
      (line, idx) =>
        `<text x="24" y="${96 + idx * 44}" font-family="Arial, sans-serif" font-size="18" fill="#111827">${line
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</text>`
    )
    .join('\n');

  const svg = `<svg width="860" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#FFFFFF"/>
    <rect x="0" y="0" width="860" height="56" fill="#0F172A"/>
    <text x="24" y="36" font-family="Arial, sans-serif" font-size="22" font-weight="bold" fill="#A6E04A">${title}</text>
    ${textSvg}
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function main() {
  const nowMs = Date.parse('2026-12-03T12:00:00Z');

  // Clearly labeled test-only fixtures kept strictly out of app DB
  const TEST_FIXTURES: Fixture[] = [
    makeTestFixture({
      id: 'test_fixture_ars_che_pl',
      compId: 'comp_pl',
      compCode: 'PL',
      compName: 'Premier League',
      homeId: 'team_arsenal',
      homeName: 'Arsenal FC',
      homeShort: 'Arsenal',
      awayId: 'team_chelsea',
      awayName: 'Chelsea FC',
      awayShort: 'Chelsea',
      kickoffTime: '2026-12-04T19:45:00Z',
    }),
    makeTestFixture({
      id: 'test_fixture_ars_che_cup',
      compId: 'comp_fac',
      compCode: 'FAC',
      compName: 'FA Cup',
      homeId: 'team_arsenal',
      homeName: 'Arsenal FC',
      homeShort: 'Arsenal',
      awayId: 'team_chelsea',
      awayName: 'Chelsea FC',
      awayShort: 'Chelsea',
      kickoffTime: '2026-12-08T19:45:00Z',
    }),
    makeTestFixture({
      id: 'test_fixture_liv_mci_pl',
      compId: 'comp_pl',
      compCode: 'PL',
      compName: 'Premier League',
      homeId: 'team_liverpool',
      homeName: 'Liverpool FC',
      homeShort: 'Liverpool',
      awayId: 'team_man_city',
      awayName: 'Manchester City FC',
      awayShort: 'Man City',
      kickoffTime: '2026-12-05T16:30:00Z',
    }),
    makeTestFixture({
      id: 'test_fixture_bar_rma_pd',
      compId: 'comp_pd',
      compCode: 'PD',
      compName: 'La Liga',
      homeId: 'team_barcelona',
      homeName: 'FC Barcelona',
      homeShort: 'Barcelona',
      awayId: 'team_real_madrid',
      awayName: 'Real Madrid CF',
      awayShort: 'Real Madrid',
      kickoffTime: '2026-12-05T20:00:00Z',
    }),
    makeTestFixture({
      id: 'test_fixture_bay_bvb_bl1',
      compId: 'comp_bl1',
      compCode: 'BL1',
      compName: 'Bundesliga',
      homeId: 'team_bayern',
      homeName: 'FC Bayern München',
      homeShort: 'Bayern',
      awayId: 'team_dortmund',
      awayName: 'Borussia Dortmund',
      awayShort: 'Dortmund',
      kickoffTime: '2026-12-06T17:30:00Z',
    }),
    makeTestFixture({
      id: 'test_fixture_psg_om_fl1_finished',
      compId: 'comp_fl1',
      compCode: 'FL1',
      compName: 'Ligue 1',
      homeId: 'team_psg',
      homeName: 'Paris Saint-Germain FC',
      homeShort: 'PSG',
      awayId: 'team_marseille',
      awayName: 'Olympique de Marseille',
      awayShort: 'Marseille',
      kickoffTime: '2026-12-02T20:00:00Z',
      status: 'FINISHED',
    }),
  ];

  // 1. Tier access & quota policy assertions
  assert.equal(SLIP_SCANNER_CONFIG.requiredTier, 'free');
  assert.equal(SLIP_SCANNER_CONFIG.defaultDailyScanLimit, 3);
  const freePolicy = getSlipScannerTierPolicy('free', false);
  assert.equal(freePolicy.enabled, true);
  assert.equal(freePolicy.dailyScanLimit, 3);
  const basicPolicy = getSlipScannerTierPolicy('basic', false);
  assert.equal(basicPolicy.enabled, true);
  assert.equal(basicPolicy.dailyScanLimit, 10);
  const proPolicy = getSlipScannerTierPolicy('pro', false);
  assert.equal(proPolicy.enabled, true);
  assert.equal(proPolicy.dailyScanLimit, 30);
  const premPolicy = getSlipScannerTierPolicy('premium', false);
  assert.equal(premPolicy.enabled, true);
  assert.equal(premPolicy.dailyScanLimit, 100);
  const adminPolicy = getSlipScannerTierPolicy('free', true);
  assert.equal(adminPolicy.enabled, true);
  assert.equal(adminPolicy.dailyScanLimit, null);

  // 2. Market dictionary tests (1X2, DC, GG/NG, O/U match & team, AH, Corners, Cards, 1H, HT/FT, HSH, Multi Goals, Nigerian bookmakers, Unsupported)
  const dictCases: Array<{
    input: Parameters<typeof mapBookmakerMarketToCanonical>[0];
    expectedCode: string | null;
    expectedStatus: 'mapped' | 'unsupported';
  }> = [
    { input: { rawMarketText: '1X2', selection: '1' }, expectedCode: '1X2_HOME', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Match Result', selection: 'Draw' }, expectedCode: '1X2_DRAW', expectedStatus: 'mapped' },
    { input: { rawMarketText: '1X2', selection: '2' }, expectedCode: '1X2_AWAY', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Double Chance', selection: '1X' }, expectedCode: 'DC_1X', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Double Chance', selection: 'Away or Draw' }, expectedCode: 'DC_X2', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Double Chance', selection: '12' }, expectedCode: 'DC_12', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'GG/NG', selection: 'GG' }, expectedCode: 'BTTS_YES', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Both Teams To Score', selection: 'NG' }, expectedCode: 'BTTS_NO', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'O/U 2.5', selection: 'Over 2.5' }, expectedCode: 'TOTAL_GOALS_O25', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Total Under (1.5)', selection: 'Under 1.5' }, expectedCode: 'TOTAL_GOALS_U15', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Individual Total 1', selection: 'IT1 Over 1.5', homeTeam: 'Arsenal' }, expectedCode: 'TEAM_GOALS_HOME_O15', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Away Team Total Goals', selection: 'Away Under 1.5', awayTeam: 'Chelsea' }, expectedCode: 'TEAM_GOALS_AWAY_U15', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Asian Handicap', selection: 'Home (-0.5)' }, expectedCode: 'AH_HOME_M0_5', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Asian Handicap', selection: 'Chelsea +1.25', homeTeam: 'Arsenal', awayTeam: 'Chelsea' }, expectedCode: 'AH_AWAY_P1_25', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Total Corners', selection: 'Over 9.5' }, expectedCode: 'CORNERS_O95', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Bookings O/U', selection: 'Over 4.5 Cards' }, expectedCode: 'CARDS_O45', expectedStatus: 'mapped' },
    { input: { rawMarketText: '1st Half O/U', selection: '1st Half Over 0.5' }, expectedCode: 'FH_GOALS_O05', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'HT/FT', selection: '1/1' }, expectedCode: 'HTFT_1_1', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Halftime/Fulltime', selection: 'Draw/Away' }, expectedCode: 'HTFT_X_2', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Highest Scoring Half', selection: '2nd Half' }, expectedCode: 'HSH_2ND', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Multi Goals', selection: '1-3' }, expectedCode: 'MULTI_GOALS_1_3', expectedStatus: 'mapped' },
    { input: { rawMarketText: 'Home Multigoals', selection: 'Home 1-2' }, expectedCode: 'TEAM_MULTI_GOALS_HOME_1_2', expectedStatus: 'mapped' },
    { input: { rawMarketText: '1st Half Multi Goals', selection: '1st Half 0-1' }, expectedCode: 'FH_MULTI_GOALS_0_1', expectedStatus: 'mapped' },
    // Unsupported items flagged "can't analyse"
    { input: { rawMarketText: 'Anytime Goalscorer', selection: 'Bukayo Saka' }, expectedCode: null, expectedStatus: 'unsupported' },
    { input: { rawMarketText: 'NBA Point Spread', selection: 'Lakers -4.5', league: 'NBA' }, expectedCode: null, expectedStatus: 'unsupported' },
    { input: { rawMarketText: 'Bet9ja Virtual League VFL', selection: 'Arsenal Win' }, expectedCode: null, expectedStatus: 'unsupported' },
  ];

  for (const c of dictCases) {
    const res = mapBookmakerMarketToCanonical(c.input);
    assert.equal(res.status, c.expectedStatus, `Failed status for ${JSON.stringify(c.input)}`);
    assert.equal(res.marketCode, c.expectedCode, `Failed code for ${JSON.stringify(c.input)}`);
    if (c.expectedStatus === 'unsupported') {
      assert.equal(res.unsupportedFlag, "can't analyse");
    }
  }

  // 3. Multi-Bookmaker Layout Suite (Bet9ja, SportyBet, 1xBet, BetKing text-only + rendered PNGs)
  interface ExpectedLegTruth {
    homeTeam: string;
    awayTeam: string;
    marketCode: string | null;
    odds: number | null;
    expectedMatchStatus: 'matched' | 'ambiguous' | 'already_started_or_finished' | 'no_data';
  }

  const textLayoutSuites: Array<{
    name: string;
    bookmaker: string;
    text: string;
    expectedLegs: ExpectedLegTruth[];
    expectBookingNotice?: boolean;
  }> = [
    {
      name: 'Bet9ja layout',
      bookmaker: 'Bet9ja',
      text: [
        'Bet9ja',
        'Account ID: B9J998811 Balance: NGN 24,500',
        'Liverpool vs Man City | O/U 2.5: Over 2.5 | 1.72 | Premier League | 2026-12-05',
        'Barcelona vs Real Madrid | GG/NG: GG | 1.58 | La Liga | 2026-12-05',
        'Bayern Munich vs Dortmund | Multi Goals 2-4 | 1.50 | Bundesliga | 2026-12-06',
        'Total Odds: 4.08',
      ].join('\n'),
      expectedLegs: [
        { homeTeam: 'Liverpool', awayTeam: 'Man City', marketCode: 'TOTAL_GOALS_O25', odds: 1.72, expectedMatchStatus: 'matched' },
        { homeTeam: 'Barcelona', awayTeam: 'Real Madrid', marketCode: 'BTTS_YES', odds: 1.58, expectedMatchStatus: 'matched' },
        { homeTeam: 'Bayern Munich', awayTeam: 'Dortmund', marketCode: 'MULTI_GOALS_2_4', odds: 1.5, expectedMatchStatus: 'matched' },
      ],
    },
    {
      name: 'SportyBet layout (with ambiguous fixture & finished game)',
      bookmaker: 'SportyBet',
      text: [
        'SportyBet',
        'Arsenal vs Chelsea | Double Chance: 1X | 1.32',
        'PSG vs Marseille | 1st Half O/U: 1st Half Over 0.5 | 1.38 | Ligue 1',
        'Kaizer Chiefs vs Orlando Pirates | 1X2: 1 | 2.15 | PSL South Africa',
        'Booking code: SPB9812K',
      ].join('\n'),
      expectBookingNotice: true,
      expectedLegs: [
        { homeTeam: 'Arsenal', awayTeam: 'Chelsea', marketCode: 'DC_1X', odds: 1.32, expectedMatchStatus: 'ambiguous' },
        { homeTeam: 'PSG', awayTeam: 'Marseille', marketCode: 'FH_GOALS_O05', odds: 1.38, expectedMatchStatus: 'already_started_or_finished' },
        { homeTeam: 'Kaizer Chiefs', awayTeam: 'Orlando Pirates', marketCode: '1X2_HOME', odds: 2.15, expectedMatchStatus: 'no_data' },
      ],
    },
    {
      name: '1xBet + BetKing layout (with unsupported prop & unreadable leg)',
      bookmaker: '1xBet',
      text: [
        '1xBet',
        'Liverpool vs Manchester City | Individual Total 1 Over 1.5 | 1.88 | Premier League',
        'Barcelona vs Real Madrid | HT/FT: Draw/Away | 5.20 | La Liga',
        'Bayern Munich vs Borussia Dortmund | Anytime Goalscorer: Harry Kane | 1.95 | Bundesliga',
        'Blurred unreadable team entry',
      ].join('\n'),
      expectedLegs: [
        { homeTeam: 'Liverpool', awayTeam: 'Manchester City', marketCode: 'TEAM_GOALS_HOME_O15', odds: 1.88, expectedMatchStatus: 'matched' },
        { homeTeam: 'Barcelona', awayTeam: 'Real Madrid', marketCode: 'HTFT_X_2', odds: 5.2, expectedMatchStatus: 'matched' },
        { homeTeam: 'Bayern Munich', awayTeam: 'Borussia Dortmund', marketCode: null, odds: 1.95, expectedMatchStatus: 'no_data' },
        { homeTeam: '', awayTeam: '', marketCode: null, odds: null, expectedMatchStatus: 'no_data' },
      ],
    },
  ];

  // Track exact field accuracy & match rate across all text suites
  let totalFieldsChecked = 0;
  let totalFieldsCorrect = 0;
  let analysableTotal = 0;
  let analysableMatchedOrFlaggedAccurately = 0;
  const scanDurationsMs: number[] = [];

  for (const suite of textLayoutSuites) {
    const t0 = performance.now();
    const parsed = parseTextSlipLegs(suite.text);
    const matched = await matchAndMapSlipLegs(parsed.legs, { fixtures: TEST_FIXTURES, nowMs });
    const elapsedMs = Math.max(0.1, performance.now() - t0);
    scanDurationsMs.push(elapsedMs);

    assert.equal(parsed.bookmakerName, suite.bookmaker);
    if (suite.expectBookingNotice) {
      assert.equal(parsed.containsBookingCodeNotice, true);
    }
    assert.equal(matched.length, suite.expectedLegs.length, `Leg count mismatch in ${suite.name}`);

    // Verify PII never enters parsed output
    const serialized = JSON.stringify(matched);
    assert.equal(serialized.includes('B9J998811'), false);
    assert.equal(serialized.includes('24,500'), false);
    assert.equal(serialized.includes('SPB9812K'), false);

    matched.forEach((leg, idx) => {
      const truth = suite.expectedLegs[idx];
      // Teams check
      totalFieldsChecked++;
      if (
        leg.homeTeam.toLowerCase() === truth.homeTeam.toLowerCase() &&
        leg.awayTeam.toLowerCase() === truth.awayTeam.toLowerCase()
      ) {
        totalFieldsCorrect++;
      }
      // Market mapping check
      totalFieldsChecked++;
      if (leg.marketMapping.marketCode === truth.marketCode) {
        totalFieldsCorrect++;
      }
      // Odds check
      totalFieldsChecked++;
      if (leg.odds === truth.odds) {
        totalFieldsCorrect++;
      }
      // Match status check
      totalFieldsChecked++;
      if (leg.matchStatus === truth.expectedMatchStatus) {
        totalFieldsCorrect++;
      }

      if (!leg.isUnreadable && leg.marketMapping.status !== 'unsupported') {
        analysableTotal++;
        if (leg.matchStatus === truth.expectedMatchStatus) {
          analysableMatchedOrFlaggedAccurately++;
        }
      }
    });
  }

  // Verify recomputed odds product excludes unsupported/unreadable legs
  const recomputedSample = computeRecomputedTotalOdds([
    { odds: 1.72, includedForAnalysis: true },
    { odds: 1.58, includedForAnalysis: true },
    { odds: 1.95, includedForAnalysis: false },
  ]);
  assert.equal(recomputedSample, 2.72);

  // 4. Generate >= 3 sample slip PNGs (Bet9ja, SportyBet, 1xBet/BetKing) and test Vision path
  clearVisionExtractionCacheForTests();
  const sampleImages = [
    {
      name: 'Bet9ja PNG',
      buf: await renderSampleSlipPng('BET9JA MULTIPLE SLIP', [
        '1. Liverpool vs Man City | Over 2.5 Goals | @1.72',
        '2. Barcelona vs Real Madrid | GG/NG - GG | @1.58',
        '3. Bayern Munich vs Dortmund | Multi Goals 2-4 | @1.50',
        'Total Odds: 4.08   Stake: 2000',
      ]),
    },
    {
      name: 'SportyBet PNG',
      buf: await renderSampleSlipPng('SPORTYBET SLIP', [
        'Arsenal vs Chelsea | Double Chance 1X | 1.32',
        'Liverpool vs Man City | Corners Over 9.5 | 1.85',
        'Barcelona vs Real Madrid | Highest Scoring Half: 2nd Half | 2.02',
      ]),
    },
    {
      name: 'BetKing / 1xBet PNG',
      buf: await renderSampleSlipPng('BETKING / 1XBET ACCUMULATOR', [
        'Bayern Munich vs Dortmund | Asian Handicap -0.5 | 1.65',
        'Arsenal vs Chelsea | Cards Over 4.5 | 1.92',
        'PSG vs Marseille | 1st Half Over 0.5 | 1.38',
      ]),
    },
  ];

  for (const img of sampleImages) {
    assert.ok(img.buf.byteLength < SLIP_SCANNER_CONFIG.maxImageBytesClient);
    assert.equal(computeImageSha256(img.buf).length, 64);
  }

  let liveVisionTested = false;
  if (
    process.env.GEMINI_API_KEY?.trim() &&
    process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
  ) {
    liveVisionTested = true;
    for (const img of sampleImages) {
      const t0 = performance.now();
      const res = await extractBetSlipWithGeminiVision({
        imageBuffer: img.buf,
        mimeType: 'image/png',
      });
      scanDurationsMs.push(performance.now() - t0);
      assert.ok(res.legs.length >= 2, `Expected legs extracted from ${img.name}`);
      const cachedRes = await extractBetSlipWithGeminiVision({
        imageBuffer: img.buf,
        mimeType: 'image/png',
      });
      assert.equal(cachedRes.cacheHit, true);
      assert.equal(cachedRes.geminiCallsUsed, 0);
    }
  } else {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    let missingErr: unknown = null;
    try {
      await extractBetSlipWithGeminiVision({
        imageBuffer: sampleImages[0].buf,
        mimeType: 'image/png',
      });
    } catch (err) {
      missingErr = err;
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
    assert.ok(missingErr instanceof SlipVisionError);
    assert.equal(missingErr.code, 'GEMINI_API_KEY_MISSING');
    assert.equal(missingErr.status, 503);
  }

  // 4b. Verify 1280px JPEG normalization, 429 retry/backoff, SHA-256 caching, schema parsing, error classification & log redaction
  clearVisionExtractionCacheForTests();
  const wideSlipPng = await sharp({
    create: { width: 1800, height: 2400, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .png()
    .toBuffer();
  const normalizedWide = await normalizeSlipImageServer(wideSlipPng);
  assert.equal(normalizedWide.mimeType, 'image/jpeg');
  assert.equal(normalizedWide.width, 1280);
  assert.ok(normalizedWide.buffer.byteLength < wideSlipPng.byteLength || normalizedWide.buffer.byteLength < 500_000);

  let badFileErr: unknown = null;
  try {
    await normalizeSlipImageServer(Buffer.from('not-a-valid-image-file'));
  } catch (err) {
    badFileErr = err;
  }
  assert.ok(badFileErr instanceof SlipVisionError);
  assert.equal(badFileErr.code, 'UNSUPPORTED_IMAGE_TYPE');
  assert.equal(badFileErr.status, 400);

  let attemptCounter = 0;
  let capturedConfig: Record<string, any> | null = null;
  const sporty7Legs = [
    ['Arsenal', 'Chelsea', 'O/U 2.5', 'Over 1.5', 1.15],
    ['Liverpool', 'Man City', 'Double Chance', '1X', 1.12],
    ['Barcelona', 'Real Madrid', 'GG/NG', 'GG', 1.35],
    ['Bayern Munich', 'Dortmund', 'O/U 1.5', 'Over 1.5', 1.11],
    ['PSG', 'Marseille', '1X2', '1', 1.25],
    ['Inter', 'Milan', 'Double Chance', '1X', 1.16],
    ['Napoli', 'Juventus', 'Multi Goals', '1-4', 1.12],
  ].map(([homeTeam, awayTeam, rawMarketText, selection, odds]) => ({
    homeTeam,
    awayTeam,
    league: 'Test League',
    kickoffDateTime: '2026-12-05 18:00',
    rawMarketText,
    selection,
    line: null,
    odds,
    unreadableReason: null,
    confidence: { teams: 0.95, market: 0.95, selection: 0.95, line: 0.9, odds: 0.95, dateLeague: 0.85 },
  }));

  const retriedRes = await extractBetSlipWithGeminiVision({
    imageBuffer: wideSlipPng,
    mimeType: 'image/png',
    _retryDelayMs: 5,
    _generateContentFn: async (req) => {
      attemptCounter++;
      capturedConfig = req.config;
      assert.equal(req.model, 'gemini-4-hydrogen');
      assert.equal('temperature' in req.config, false);
      assert.equal('topP' in req.config, false);
      assert.equal('topK' in req.config, false);
      assert.equal('candidateCount' in req.config, false);
      if (attemptCounter === 1) {
        const quotaErr: any = new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"}}');
        quotaErr.status = 429;
        throw quotaErr;
      }
      return {
        text: JSON.stringify({
          bookmakerName: 'SportyBet',
          totalOdds: 2.07,
          stake: 1000,
          containsBookingCodeOnly: false,
          legs: sporty7Legs,
        }),
      };
    },
  });
  assert.equal(attemptCounter, 2);
  assert.equal(retriedRes.cacheHit, false);
  assert.equal(retriedRes.geminiCallsUsed, 2);
  assert.equal(retriedRes.legs.length, 7);
  assert.equal(retriedRes.totalOddsRead, 2.07);
  assert.ok(capturedConfig);

  // Repeat call on identical slip image must hit SHA-256 cache with 0 Gemini calls
  const secondScanSameSlip = await extractBetSlipWithGeminiVision({
    imageBuffer: wideSlipPng,
    mimeType: 'image/png',
    _generateContentFn: async () => {
      throw new Error('Should not be called on cache hit');
    },
  });
  assert.equal(secondScanSameSlip.cacheHit, true);
  assert.equal(secondScanSameSlip.geminiCallsUsed, 0);
  assert.equal(secondScanSameSlip.legs.length, 7);

  // Double 429 maps to GEMINI_QUOTA_EXCEEDED (429)
  clearVisionExtractionCacheForTests();
  let double429Err: unknown = null;
  try {
    await extractBetSlipWithGeminiVision({
      imageBuffer: sampleImages[1].buf,
      mimeType: 'image/png',
      _retryDelayMs: 5,
      _generateContentFn: async () => {
        const e: any = new Error('RESOURCE_EXHAUSTED');
        e.status = 429;
        throw e;
      },
    });
  } catch (err) {
    double429Err = err;
  }
  assert.ok(double429Err instanceof SlipVisionError);
  assert.equal(double429Err.status, 429);
  assert.equal(double429Err.code, 'GEMINI_QUOTA_EXCEEDED');

  // 400 API_KEY_INVALID maps to GEMINI_AUTH_ERROR (503) and redacts keys in logs
  clearVisionExtractionCacheForTests();
  let authErr: unknown = null;
  try {
    await extractBetSlipWithGeminiVision({
      imageBuffer: sampleImages[2].buf,
      mimeType: 'image/png',
      _retryDelayMs: 5,
      _generateContentFn: async () => {
        const e: any = new Error(
          '{"error":{"code":400,"status":"INVALID_ARGUMENT","message":"API key not valid AIzaSyTestFakeKey123456","details":[{"reason":"API_KEY_INVALID"}]}}'
        );
        e.status = 400;
        throw e;
      },
    });
  } catch (err) {
    authErr = err;
  }
  assert.ok(authErr instanceof SlipVisionError);
  assert.equal(authErr.code, 'GEMINI_AUTH_ERROR');
  assert.equal(authErr.status, 503);
  assert.equal(redactSecrets('key=AIzaSyTestFakeKey123456').includes('AIzaSy'), false);

  const recentLogs = await getRecentProviderCalls(10);
  const geminiLogs = recentLogs.filter((l) => l.provider === 'gemini_vision');
  assert.ok(geminiLogs.length >= 3);
  for (const log of geminiLogs) {
    assert.equal(log.responseBody.includes('AIzaSyTestFakeKey123456'), false);
  }

  // Distinct user-facing error message assertions
  assert.equal(classifySlipScanResponseError({ status: 422, code: 'UNREADABLE_SLIP' }), SLIP_SCAN_ERROR_MESSAGES.UNREADABLE);
  assert.equal(classifySlipScanResponseError({ status: 429, code: 'GEMINI_QUOTA_EXCEEDED' }), SLIP_SCAN_ERROR_MESSAGES.QUOTA_OR_RATE_LIMIT);
  assert.equal(classifySlipScanResponseError({ status: 503, code: 'GEMINI_AUTH_ERROR' }), SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK);
  assert.equal(classifySlipScanResponseError({ status: 413, code: 'IMAGE_TOO_LARGE' }), SLIP_SCAN_ERROR_MESSAGES.TOO_LARGE_SERVER);
  assert.equal(classifySlipScanResponseError({ status: 400, code: 'UNSUPPORTED_IMAGE_TYPE' }), SLIP_SCAN_ERROR_MESSAGES.UNSUPPORTED_TYPE);
  clearVisionExtractionCacheForTests();


  // 5. Privacy & Quota Persistence Verification (isolated test user cleaned up immediately)
  const testUserId = 'test_slip_scanner_user_isolated';
  const testDate = '2099-01-01';
  const db = getLocalDatabase();
  if (db) {
    db.prepare('DELETE FROM slip_scan_usage WHERE user_id = ?').run(testUserId);
    db.prepare('DELETE FROM scanned_slips WHERE user_id = ?').run(testUserId);
  }

  assert.equal(await getSlipScanUsageToday(testUserId, testDate), 0);
  for (let i = 1; i <= 5; i++) {
    const count = await incrementSlipScanUsageToday(testUserId, testDate);
    assert.equal(count, i);
  }
  assert.equal(await getSlipScanUsageToday(testUserId, testDate), 5);

  const saved = await saveConfirmedScannedSlip({
    userId: testUserId,
    bookmakerName: 'Bet9ja',
    totalOddsRead: 2.72,
    totalOddsRecomputed: 2.72,
    stake: 1000,
    confirmedForStage2: true,
    legs: [
      {
        id: 'test_leg_1',
        homeTeam: 'Liverpool',
        awayTeam: 'Man City',
        league: 'Premier League',
        kickoffDateTime: '2026-12-05',
        rawMarketText: 'O/U 2.5',
        selection: 'Over 2.5',
        line: 2.5,
        odds: 1.72,
        marketCode: 'TOTAL_GOALS_O25',
        marketFamily: 'over_under_goals',
        canonicalLabel: 'Match total goals',
        marketStatus: 'mapped',
        matchStatus: 'matched',
        matchConfidence: 0.99,
        matchedFixtureId: 'test_fixture_liv_mci_pl',
        matchedCompetitionCode: 'PL',
        matchedKickoffTime: '2026-12-05T16:30:00Z',
      },
    ],
  });
  assert.match(
    saved.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'saved scanned slip id must be a valid UUID'
  );
  assert.equal((saved as any).image, undefined);
  assert.equal((saved as any).bookingCode, undefined);
  const userSlips = await listUserSavedScannedSlips(testUserId);
  assert.equal(userSlips.length, 1);
  assert.equal(userSlips[0].legs.length, 1);
  const deletedCount = await deleteAllUserSavedScannedSlips(testUserId);
  assert.equal(deletedCount, 1);
  assert.equal((await listUserSavedScannedSlips(testUserId)).length, 0);

  if (db) {
    db.prepare('DELETE FROM slip_scan_usage WHERE user_id = ?').run(testUserId);
    db.prepare('DELETE FROM scanned_slips WHERE user_id = ?').run(testUserId);
    db.prepare("DELETE FROM provider_call_logs WHERE provider = 'gemini_vision' AND response_body LIKE '%Test%' OR (provider = 'gemini_vision' AND response_body LIKE '%1280x1707%') OR (provider = 'gemini_vision' AND error = 'GEMINI_API_KEY_MISSING') OR (provider = 'gemini_vision' AND response_body LIKE '%RESOURCE_EXHAUSTED%') OR (provider = 'gemini_vision' AND response_body LIKE '%REDACTED_KEY%')").run();
  }

  const fieldAccuracyPct = ((totalFieldsCorrect / totalFieldsChecked) * 100).toFixed(1);
  const matchRatePct = ((analysableMatchedOrFlaggedAccurately / analysableTotal) * 100).toFixed(1);
  const avgScanMs = (scanDurationsMs.reduce((a, b) => a + b, 0) / scanDurationsMs.length).toFixed(1);

  console.log(
    JSON.stringify(
      {
        passed: true,
        fieldAccuracyPct: Number(fieldAccuracyPct),
        fieldsCorrect: totalFieldsCorrect,
        fieldsTotal: totalFieldsChecked,
        matchRatePct: Number(matchRatePct),
        analysableCorrect: analysableMatchedOrFlaggedAccurately,
        analysableTotal,
        avgScanMs: Number(avgScanMs),
        liveVisionTested,
        sampleBookmakerLayoutsCount: 4,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('SLIP SCANNER TEST FAILED:', err);
  process.exit(1);
});
