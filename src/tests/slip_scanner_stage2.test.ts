import assert from 'node:assert/strict';
import { getLocalDatabase } from '../lib/supabase/client';
import { isDisabledRecommendationMarket } from '../lib/markets';
import { getSlipScannerTierPolicy, SLIP_SCANNER_STAGE2_CONFIG } from '../lib/tiers';
import { analyzeConfirmedSlip } from '../lib/slips/slipStage2Analyzer';
import { matchAndMapSlipLegs } from '../lib/slips/fixtureMatcher';
import { parseTextSlipLegs } from '../lib/slips/textSlipParser';
import { formatSlipScopedSelectionLabel } from '../lib/slips/marketDictionary';
import {
  buildDefaultToggles,
  buildImprovedSlipDiffLines,
  computeEffectiveLegStates,
  computeProductOdds,
  differsFromCurrentSlip,
  formatImprovedSlipAsText,
  getModelHitTone,
  getSafeBuilderTargetOdds,
  HONEST_SLIP_NOTICE,
  marketsContradictOnSameMatch,
  recomputeSlipSummaryFromToggles,
  RESPONSIBLE_GAMBLING_LINE,
} from '../lib/slips/slipStage2Summary';
import {
  buildShareResultPayload,
  getShareLayoutMetrics,
  getShareModelHitColor,
  SHARE_MAX_HEIGHT,
  SHARE_MIN_HEIGHT,
} from '../lib/slips/shareResultImage';
import {
  getAdminScannedSlipsSummary,
  recordAnonymizedSlipAnalysisCounts,
} from '../lib/slips/scannedSlipStore';
import { roundOdds } from '../lib/slips/slipProbability';
import {
  buildFixtureContextFromStats,
  type FixtureStatisticalContext,
} from '../lib/data/fixtureStatistics';
import type { ConfirmedScannedSlipLeg } from '../lib/slips/scannerTypes';
import type { Fixture, FixtureContext } from '../types';

function makeTestFixture(params: {
  id: string;
  compCode: string;
  compName: string;
  homeName: string;
  awayName: string;
  kickoffTime: string;
  status?: Fixture['status'];
  homeAttackRating?: number;
  homeDefenseRating?: number;
  awayAttackRating?: number;
  awayDefenseRating?: number;
}): Fixture {
  return {
    id: params.id,
    providerId: params.id,
    source: 'test_only_stage2',
    competitionId: `comp_${params.compCode.toLowerCase()}`,
    competition: {
      id: `comp_${params.compCode.toLowerCase()}`,
      code: params.compCode,
      name: params.compName,
      country: 'Test',
      tier: 1,
      avgGoalsPerGame: 2.75,
      avgCornersPerGame: 10.2,
      avgCardsPerGame: 4.1,
      isActive: true,
    },
    seasonYear: '2026-27',
    homeTeam: {
      id: `home_${params.id}`,
      name: params.homeName,
      shortName: params.homeName,
      tla: params.homeName.slice(0, 3).toUpperCase(),
      crestUrl: '',
      attackRating: params.homeAttackRating ?? 1.35,
      defenseRating: params.homeDefenseRating ?? 0.78,
    },
    awayTeam: {
      id: `away_${params.id}`,
      name: params.awayName,
      shortName: params.awayName,
      tla: params.awayName.slice(0, 3).toUpperCase(),
      crestUrl: '',
      attackRating: params.awayAttackRating ?? 0.85,
      defenseRating: params.awayDefenseRating ?? 1.4,
    },
    kickoffTime: params.kickoffTime,
    matchday: 14,
    status: params.status || 'TIMED',
    dataFreshness: 'test_fixture',
    isDemo: false,
    sport: 'football',
  };
}

function makeRichStats(overrides?: Partial<FixtureStatisticalContext>): FixtureStatisticalContext {
  return {
    homeXg: 2.05,
    awayXg: 0.92,
    expectedCornersHome: 6.1,
    expectedCornersAway: 3.9,
    expectedCards: 4.1,
    uncertaintyScore: 0.12,
    dataCoverageScore: 0.92,
    sampleSizeMatches: 16,
    homeSampleMatches: 16,
    awaySampleMatches: 16,
    hasRealTeamStrength: true,
    insufficientData: false,
    lineupConfirmed: false,
    homeAvgScored: 2.1,
    homeAvgConceded: 0.78,
    awayAvgScored: 0.92,
    awayAvgConceded: 1.65,
    h2hMeetingsCount: 6,
    h2hAvgTotalGoals: 2.8,
    ...overrides,
  };
}

function makeRichContext(
  fixture: Fixture,
  statsOverrides?: Partial<FixtureStatisticalContext>,
  ctxOverrides?: Partial<FixtureContext>
): FixtureContext {
  const stats = makeRichStats(statsOverrides);
  return {
    ...buildFixtureContextFromStats(fixture, stats),
    ...ctxOverrides,
  };
}

function makeConfirmedLeg(
  partial: Partial<ConfirmedScannedSlipLeg> & {
    id: string;
    homeTeam: string;
    awayTeam: string;
    selection: string;
    marketCode: string | null;
    odds: number | null;
  }
): ConfirmedScannedSlipLeg {
  return {
    id: partial.id,
    homeTeam: partial.homeTeam,
    awayTeam: partial.awayTeam,
    league: partial.league || 'Premier League',
    kickoffDateTime: partial.kickoffDateTime || '2026-12-05T15:00:00Z',
    rawMarketText: partial.rawMarketText || partial.selection,
    selection: partial.selection,
    line: partial.line ?? null,
    odds: partial.odds,
    marketCode: partial.marketCode,
    marketFamily: partial.marketFamily || 'match_result',
    canonicalLabel: partial.canonicalLabel || partial.selection,
    marketStatus: partial.marketStatus || (partial.marketCode ? 'mapped' : 'unmapped'),
    matchStatus: partial.matchStatus || 'matched',
    matchConfidence: partial.matchConfidence ?? 0.98,
    matchedFixtureId: partial.matchedFixtureId ?? null,
    matchedCompetitionCode: partial.matchedCompetitionCode ?? 'PL',
    matchedKickoffTime: partial.matchedKickoffTime ?? '2026-12-05T15:00:00Z',
  };
}

async function main() {
  const nowMs = Date.parse('2026-12-03T18:00:00Z');

  // Fixtures covering: strong keep, swap candidate, weak low-prob draw, started match, thin history
  const fKeep = makeTestFixture({
    id: 'test_s2_keep',
    compCode: 'PL',
    compName: 'Premier League',
    homeName: 'Strong Home FC',
    awayName: 'Weak Away FC',
    kickoffTime: '2026-12-05T15:00:00Z',
    homeAttackRating: 1.75,
    homeDefenseRating: 0.65,
    awayAttackRating: 0.65,
    awayDefenseRating: 1.6,
  });
  const fChange = makeTestFixture({
    id: 'test_s2_change',
    compCode: 'PD',
    compName: 'La Liga',
    homeName: 'Home Favorites FC',
    awayName: 'Visitors FC',
    kickoffTime: '2026-12-06T17:00:00Z',
    homeAttackRating: 1.65,
    homeDefenseRating: 0.7,
    awayAttackRating: 0.72,
    awayDefenseRating: 1.5,
  });
  const fLowProb = makeTestFixture({
    id: 'test_s2_lowprob',
    compCode: 'SA',
    compName: 'Serie A',
    homeName: 'Milan Test',
    awayName: 'Parma Test',
    kickoffTime: '2026-12-06T19:45:00Z',
  });
  const fStarted = makeTestFixture({
    id: 'test_s2_started',
    compCode: 'BL1',
    compName: 'Bundesliga',
    homeName: 'Bayern Test',
    awayName: 'Bremen Test',
    kickoffTime: '2026-12-03T17:00:00Z',
    status: 'IN_PLAY',
  });
  const fThin = makeTestFixture({
    id: 'test_s2_thin',
    compCode: 'FL1',
    compName: 'Ligue 1',
    homeName: 'Paris Test',
    awayName: 'Nantes Test',
    kickoffTime: '2026-12-06T20:00:00Z',
  });

  const fixtures = [fKeep, fChange, fLowProb, fStarted, fThin];
  const statsOverrideByFixtureId: Record<string, FixtureStatisticalContext> = {
    [fKeep.id]: makeRichStats({
      homeXg: 2.35,
      awayXg: 0.58,
    }),
    [fChange.id]: makeRichStats({
      homeXg: 2.15,
      awayXg: 0.68,
      // Give low card propensity so disabled under-bookings market would otherwise look tempting
      expectedCards: 2.6,
    }),
    [fLowProb.id]: makeRichStats(),
    [fStarted.id]: makeRichStats(),
    [fThin.id]: makeRichStats({
      sampleSizeMatches: 5,
      homeSampleMatches: 5,
      awaySampleMatches: 6,
    }),
  };

  const contextsOverrideByFixtureId: Record<string, FixtureContext> = {
    [fKeep.id]: makeRichContext(fKeep, statsOverrideByFixtureId[fKeep.id]),
    [fChange.id]: makeRichContext(fChange, statsOverrideByFixtureId[fChange.id]),
    [fLowProb.id]: makeRichContext(fLowProb),
    [fStarted.id]: makeRichContext(fStarted),
    [fThin.id]: makeRichContext(
      fThin,
      statsOverrideByFixtureId[fThin.id],
      {
        stateTags: ['low-sample'],
      }
    ),
  };

  // Leg 1: Double Chance 1X on fKeep with generous odds so EV >= 0 and prob is top -> KEEP or CHANGE
  // Wait: let's pick DC_1X on fKeep (~92% prob) at 1.25 odds (break even ~1.09 -> EV positive, highest safe market -> KEEP!)
  // Leg 2: 1X2_HOME on fChange (~74% prob) at 1.48 odds -> Market board has DC_1X (~92% prob, > +5% higher prob, good lift) -> CHANGE!
  // Leg 3: 1X2_DRAW on fLowProb (~17% prob) at 3.60 odds -> below minProbability -> REMOVE!
  // Leg 4: 1X2_HOME on fStarted (IN_PLAY) -> alreadyStarted ALWAYS flagged -> REMOVE!
  // Leg 5: CARDS_U45 (Under 4.5 bookings, disabled market) -> CANT_ANALYSE!
  const confirmedLegs: ConfirmedScannedSlipLeg[] = [
    makeConfirmedLeg({
      id: 'leg_keep',
      homeTeam: 'Strong Home FC',
      awayTeam: 'Weak Away FC',
      league: 'Premier League',
      selection: 'Double Chance 1X',
      marketCode: 'DC_1X',
      odds: 1.25,
      matchedFixtureId: fKeep.id,
      matchedCompetitionCode: 'PL',
    }),
    makeConfirmedLeg({
      id: 'leg_change',
      homeTeam: 'Home Favorites FC',
      awayTeam: 'Visitors FC',
      league: 'La Liga',
      selection: 'Home Favorites Win',
      marketCode: '1X2_HOME',
      odds: 1.48,
      matchedFixtureId: fChange.id,
      matchedCompetitionCode: 'PD',
    }),
    makeConfirmedLeg({
      id: 'leg_lowprob',
      homeTeam: 'Milan Test',
      awayTeam: 'Parma Test',
      league: 'Serie A',
      selection: 'Draw',
      marketCode: '1X2_DRAW',
      odds: 3.6,
      matchedFixtureId: fLowProb.id,
      matchedCompetitionCode: 'SA',
    }),
    makeConfirmedLeg({
      id: 'leg_started',
      homeTeam: 'Bayern Test',
      awayTeam: 'Bremen Test',
      league: 'Bundesliga',
      selection: 'Bayern Win',
      marketCode: '1X2_HOME',
      odds: 1.35,
      matchedFixtureId: fStarted.id,
      matchedCompetitionCode: 'BL1',
      matchStatus: 'already_started_or_finished',
      matchedKickoffTime: fStarted.kickoffTime,
    }),
    makeConfirmedLeg({
      id: 'leg_disabled',
      homeTeam: 'Home Favorites FC',
      awayTeam: 'Visitors FC',
      league: 'La Liga',
      rawMarketText: 'Bookings Under 4.5',
      selection: 'Under 4.5 Cards',
      marketCode: 'CARDS_U45',
      odds: 1.55,
      matchedFixtureId: fChange.id,
      matchedCompetitionCode: 'PD',
    }),
    makeConfirmedLeg({
      id: 'leg_thin',
      homeTeam: 'Paris Test',
      awayTeam: 'Nantes Test',
      league: 'Ligue 1',
      selection: 'Paris Win',
      marketCode: '1X2_HOME',
      odds: 1.65,
      matchedFixtureId: fThin.id,
      matchedCompetitionCode: 'FL1',
    }),
  ];

  const analysis = await analyzeConfirmedSlip({
    bookmakerName: 'Bet9ja',
    totalOddsRead: roundOdds(1.25 * 1.48 * 3.6 * 1.35 * 1.55 * 1.65),
    stake: 1000,
    legs: confirmedLegs,
    options: {
      fixturesOverride: fixtures,
      statsOverrideByFixtureId,
      contextsOverrideByFixtureId,
      teamNewsEnabledOverride: false,
      nowMs,
    },
  });

  // TEST 1: REMOVE probability threshold rule
  for (const leg of analysis.legs) {
    if (leg.verdict === 'REMOVE' && leg.removeReasonCodes.includes('below_min_probability')) {
      assert.ok(
        leg.calibratedProbability !== null &&
          leg.calibratedProbability < SLIP_SCANNER_STAGE2_CONFIG.minProbability,
        `below_min_probability REMOVE leg had prob=${leg.calibratedProbability}`
      );
    }
  }
  const lowProbLeg = analysis.legs.find((l) => l.legId === 'leg_lowprob')!;
  assert.equal(lowProbLeg.verdict, 'REMOVE');
  assert.ok(lowProbLeg.removeReasonCodes.includes('below_min_probability'));
  assert.ok(lowProbLeg.calibratedProbability! < SLIP_SCANNER_STAGE2_CONFIG.minProbability);

  // Additional direct assertion: test every REMOVE leg whose ONLY reason would be low probability never exceeds minProbability
  const cleanAboveMinLeg = analysis.legs.find((l) => l.legId === 'leg_keep')!;
  assert.equal(cleanAboveMinLeg.verdict, 'KEEP');
  assert.ok(cleanAboveMinLeg.calibratedProbability! >= SLIP_SCANNER_STAGE2_CONFIG.keepMinProbability);
  assert.ok(cleanAboveMinLeg.teamNewsPending === true);

  // TEST 2: Started game is ALWAYS flagged
  const startedLeg = analysis.legs.find((l) => l.legId === 'leg_started')!;
  assert.equal(startedLeg.alreadyStarted, true);
  assert.equal(startedLeg.verdict, 'REMOVE');
  assert.ok(startedLeg.removeReasonCodes.includes('already_started'));
  assert.ok(startedLeg.riskFlags.some((f) => /started/i.test(f)));

  // Thin history leg must be flagged REMOVE
  const thinLeg = analysis.legs.find((l) => l.legId === 'leg_thin')!;
  assert.equal(thinLeg.isThinHistory, true);
  assert.equal(thinLeg.verdict, 'REMOVE');
  assert.ok(thinLeg.removeReasonCodes.includes('thin_history'));

  // TEST 3: No suggestion comes from a disabled market (and disabled user leg is CANT_ANALYSE)
  const disabledUserLeg = analysis.legs.find((l) => l.legId === 'leg_disabled')!;
  assert.equal(disabledUserLeg.verdict, 'CANT_ANALYSE');
  assert.equal(disabledUserLeg.verdictLabel, "Can't analyse");

  for (const leg of analysis.legs) {
    for (const alt of [...leg.sameMatchAlternatives, ...leg.replacementLegs]) {
      assert.equal(
        isDisabledRecommendationMarket({
          marketCode: alt.marketCode,
          marketFamily: alt.marketFamily,
          marketName: alt.marketName,
          selection: alt.selection,
        }),
        false,
        `Alternative came from disabled market: ${alt.marketCode}`
      );
      assert.equal(alt.marketCode.startsWith('CARDS_U'), false);
      if (!alt.hasRealPrice) {
        assert.equal(alt.odds, null);
        assert.equal(alt.ev, null);
        assert.equal(alt.breakEvenProbability, null);
        assert.equal(alt.oddsSource, 'probability_only');
        assert.equal(alt.priceLabel, 'probability only, no price');
      } else {
        assert.ok(alt.odds !== null && alt.odds > 1);
        assert.ok(alt.breakEvenProbability !== null);
        assert.ok(
          alt.calibratedProbability > alt.breakEvenProbability,
          `Recommended priced alt ${alt.marketCode} must beat break-even: ${alt.calibratedProbability} vs ${alt.breakEvenProbability}`
        );
      }
    }
  }

  const changeLeg = analysis.legs.find((l) => l.legId === 'leg_change')!;
  assert.equal(changeLeg.verdict, 'CHANGE');
  assert.ok(changeLeg.sameMatchAlternatives.length >= 1 && changeLeg.sameMatchAlternatives.length <= 3);
  const topSameAlt = changeLeg.sameMatchAlternatives[0];
  assert.ok(topSameAlt.calibratedProbability > changeLeg.calibratedProbability!);
  assert.equal(topSameAlt.hasRealPrice, false);
  assert.equal(topSameAlt.odds, null);
  assert.equal(topSameAlt.oddsSource, 'probability_only');
  assert.equal(topSameAlt.priceLabel, 'probability only, no price');

  // TEST 4: Combined odds strictly equal product of leg odds across Current, Slip A, live toggles, and Swaps
  const expectedCurrentProduct = computeProductOdds(confirmedLegs.map((l) => l.odds));
  assert.equal(analysis.currentSlip.combinedOdds, expectedCurrentProduct);
  assert.equal(
    analysis.currentSlip.combinedOdds,
    roundOdds(1.25 * 1.48 * 3.6 * 1.35 * 1.55 * 1.65)
  );

  // Slip A drops REMOVE legs (leg_lowprob, leg_started, leg_thin), leaving leg_keep (1.25), leg_change (1.48), leg_disabled (1.55)
  const expectedSaferProduct = roundOdds(1.25 * 1.48 * 1.55);
  assert.equal(analysis.improvedSlipSafer.combinedOdds, expectedSaferProduct);
  assert.equal(analysis.improvedSlipSafer.combinedOddsIsEstimate, false);
  assert.ok(
    analysis.improvedSlipSafer.estimatedHitChancePct! >
      analysis.currentSlip.estimatedHitChancePct!
  );

  // When changeLeg only has probability-only alternatives, improvedSlipBalanced does not fabricate odds
  assert.equal(analysis.improvedSlipBalanced.combinedOdds, expectedSaferProduct);
  assert.equal(differsFromCurrentSlip(analysis.currentSlip, analysis.currentSlip, {}), false);

  // Live toggle verification: turn OFF removal of leg_lowprob -> combinedOdds updates to exact product including 3.60
  const customToggles = buildDefaultToggles(analysis.legs, 'safer');
  customToggles['leg_lowprob'] = false;
  const customSummary = recomputeSlipSummaryFromToggles({
    variant: 'custom',
    title: 'Custom',
    subtitle: 'Custom',
    legs: analysis.legs,
    toggles: customToggles,
    explicitSwapsOnly: true,
    calibrationRows: analysis.calibrationTableRows,
    baselineHitChancePct: analysis.currentSlip.estimatedHitChancePct,
  });
  assert.equal(
    customSummary.combinedOdds,
    roundOdds(1.25 * 1.48 * 3.6 * 1.55)
  );
  assert.ok(customSummary.estimatedHitChancePct! < analysis.improvedSlipSafer.estimatedHitChancePct!);

  // Swapping leg_change to an unpriced probability_only alternative nulls combinedOdds & sets unpricedLegsCount=1
  const swappedUnpricedSummary = recomputeSlipSummaryFromToggles({
    variant: 'custom',
    title: 'Custom swap',
    subtitle: 'Custom swap',
    legs: analysis.legs,
    toggles: buildDefaultToggles(analysis.legs, 'safer'),
    swapsByLegId: { [changeLeg.legId]: topSameAlt },
    explicitSwapsOnly: true,
    calibrationRows: analysis.calibrationTableRows,
    baselineHitChancePct: analysis.currentSlip.estimatedHitChancePct,
  });
  assert.equal(swappedUnpricedSummary.combinedOdds, null);
  assert.equal(swappedUnpricedSummary.unpricedLegsCount, 1);

  // Honest line, 18+ compliance, copy text, and zero ASCII hyphens/underscores in displayed copy
  assert.equal(analysis.honestNotice, HONEST_SLIP_NOTICE);
  assert.equal(analysis.responsibleFooter, RESPONSIBLE_GAMBLING_LINE);
  assert.ok(analysis.responsibleFooter.includes('18+'));
  const shareText = formatImprovedSlipAsText({
    summary: swappedUnpricedSummary,
    legs: analysis.legs,
    toggles: buildDefaultToggles(analysis.legs, 'safer'),
    swapsByLegId: { [changeLeg.legId]: topSameAlt },
    explicitSwapsOnly: true,
    bookmakerName: analysis.bookmakerName,
  });
  assert.ok(shareText.includes('probability only, no price'));
  assert.ok(shareText.includes(HONEST_SLIP_NOTICE));
  assert.ok(shareText.includes('18+'));

  for (const leg of analysis.legs) {
    assert.equal(/[-_]/.test(leg.reason), false, `Hyphen/underscore in reason: ${leg.reason}`);
    assert.equal(/[-_]/.test(leg.verdictLabel), false);
    if (leg.h2hEffect) {
      assert.equal(/[-_]/.test(leg.h2hEffect), false, `Hyphen/underscore in h2hEffect: ${leg.h2hEffect}`);
    }
    for (const alt of [...leg.sameMatchAlternatives, ...leg.replacementLegs]) {
      assert.equal(/[-_]/.test(alt.reason), false, `Hyphen/underscore in alt reason: ${alt.reason}`);
    }
  }

  // TEST 5: High abstention warning when >= 40% legs abstain or cannot be analysed
  const abstentionSlip = await analyzeConfirmedSlip({
    legs: [
      makeConfirmedLeg({
        id: 'abs_1',
        homeTeam: 'Unknown One',
        awayTeam: 'Unknown Two',
        selection: 'Anytime Goalscorer: Player X',
        marketCode: null,
        marketStatus: 'unsupported',
        matchStatus: 'no_data',
        odds: 2.4,
      }),
      makeConfirmedLeg({
        id: 'abs_2',
        homeTeam: 'Unknown Three',
        awayTeam: 'Unknown Four',
        selection: 'Unknown Draw',
        marketCode: '1X2_DRAW',
        marketStatus: 'mapped',
        matchStatus: 'no_data',
        odds: 3.1,
      }),
      makeConfirmedLeg({
        id: 'abs_3',
        homeTeam: 'Strong Home FC',
        awayTeam: 'Weak Away FC',
        selection: 'Double Chance 1X',
        marketCode: 'DC_1X',
        odds: 1.25,
        matchedFixtureId: fKeep.id,
      }),
    ],
    options: {
      fixturesOverride: fixtures,
      statsOverrideByFixtureId,
      contextsOverrideByFixtureId,
      nowMs,
    },
  });
  assert.ok(abstentionSlip.highAbstentionWarning && abstentionSlip.highAbstentionWarning.length > 20);
  assert.equal(abstentionSlip.counts.cantAnalyse, 2);

  // TEST 6: Per-plan daily scan limits & public ledger isolation & anonymized admin telemetry
  assert.equal(getSlipScannerTierPolicy('free', false).dailyScanLimit, 3);
  assert.equal(getSlipScannerTierPolicy('basic', false).dailyScanLimit, 10);
  assert.equal(getSlipScannerTierPolicy('pro', false).dailyScanLimit, 30);
  assert.equal(getSlipScannerTierPolicy('premium', false).dailyScanLimit, 100);
  assert.equal(getSlipScannerTierPolicy('free', true).dailyScanLimit, null);

  const db = getLocalDatabase();
  const publicSlipsBefore = db
    ? Number((db.prepare('SELECT COUNT(*) as c FROM daily_slip_sets').get() as any)?.c || 0)
    : 0;
  const publicPicksBefore = db
    ? Number((db.prepare('SELECT COUNT(*) as c FROM football_picks').get() as any)?.c || 0)
    : 0;

  const insertedId = await recordAnonymizedSlipAnalysisCounts(analysis.counts);
  assert.ok(insertedId && insertedId.startsWith('scan_stat_'));
  const summaryAfter = await getAdminScannedSlipsSummary();
  assert.ok(summaryAfter.totalCount >= 1);
  assert.ok(summaryAfter.verdictMix.keep >= 1);

  if (db) {
    // Verify schema has zero PII columns
    const cols = (db.prepare('PRAGMA table_info(scanned_slip_analyses)').all() as any[]).map(
      (c) => c.name
    );
    assert.equal(cols.includes('user_id'), false);
    assert.equal(cols.includes('bookmaker_name'), false);
    assert.equal(cols.includes('legs_json'), false);

    // Clean up test telemetry row
    db.prepare('DELETE FROM scanned_slip_analyses WHERE id = ?').run(insertedId);

    // Confirm zero spillover into public record tables
    const publicSlipsAfter = Number(
      (db.prepare('SELECT COUNT(*) as c FROM daily_slip_sets').get() as any)?.c || 0
    );
    const publicPicksAfter = Number(
      (db.prepare('SELECT COUNT(*) as c FROM football_picks').get() as any)?.c || 0
    );
    assert.equal(publicSlipsAfter, publicSlipsBefore);
    assert.equal(publicPicksAfter, publicPicksBefore);
  }

  // TEST 7: Scoped labels with zero internal IDs + 7-leg real-DB verification + Market not modelled + break-even value line + low-odds note
  assert.equal(
    formatSlipScopedSelectionLabel({
      marketCode: 'TEAM_GOALS_HOME_U25',
      homeTeam: 'Bologna',
      awayTeam: 'Roma',
      line: 2.5,
    }),
    'Bologna goals: Under 2.5'
  );
  assert.equal(
    formatSlipScopedSelectionLabel({
      marketCode: 'TOTAL_GOALS_U45',
      homeTeam: 'Toulouse',
      awayTeam: 'PSG',
      line: 4.5,
    }),
    'Match goals: Under 4.5'
  );
  assert.equal(
    formatSlipScopedSelectionLabel({
      marketCode: 'DC_1X',
      homeTeam: 'Bayern',
      awayTeam: 'Paderborn',
    }),
    'Bayern or draw'
  );

  const sevenRawLegs = [
    {
      homeTeam: 'Bayern',
      awayTeam: 'Paderborn',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Double Chance',
      selection: 'Bayern or draw',
      line: null,
      odds: 1.05,
    },
    {
      homeTeam: 'Bologna',
      awayTeam: 'Roma',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Home Team Goals',
      selection: 'Bologna Under 2.5',
      line: 2.5,
      odds: 1.09,
    },
    {
      homeTeam: 'Toulouse',
      awayTeam: 'PSG',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Total Goals',
      selection: 'Under 4.5',
      line: 4.5,
      odds: 1.15,
    },
    {
      homeTeam: 'Alaves',
      awayTeam: 'Espanyol',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Total Goals',
      selection: 'Under 4.5',
      line: 4.5,
      odds: 1.08,
    },
    {
      homeTeam: 'Sheffield United',
      awayTeam: 'West Ham',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Double Chance',
      selection: '1X',
      line: null,
      odds: 1.24,
    },
    {
      homeTeam: 'Telstar',
      awayTeam: 'Groningen',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Total Goals',
      selection: 'Under 4.5',
      line: 4.5,
      odds: 1.12,
    },
    {
      homeTeam: 'Sporting',
      awayTeam: 'Maritimo Madeira',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Match Result',
      selection: 'Sporting win',
      line: null,
      odds: 1.14,
    },
  ];

  const matchedSeven = await matchAndMapSlipLegs(
    sevenRawLegs.map((r) => ({
      ...r,
      confidence: {
        teams: { score: 1, band: 'high' as const },
        market: { score: 1, band: 'high' as const },
        selection: { score: 1, band: 'high' as const },
        line: { score: 1, band: 'high' as const },
        odds: { score: 1, band: 'high' as const },
        dateLeague: { score: 1, band: 'high' as const },
      },
    }))
  );

  assert.equal(matchedSeven[5].inferredLeague, 'Eredivisie');
  assert.equal(matchedSeven[5].inferredLeagueCovered, true);
  assert.equal(matchedSeven[6].inferredLeague, 'Primeira Liga');
  assert.equal(matchedSeven[6].inferredLeagueCovered, true);

  const sevenConfirmed: ConfirmedScannedSlipLeg[] = matchedSeven.map((l) => ({
    id: l.id,
    homeTeam: l.homeTeam,
    awayTeam: l.awayTeam,
    league: l.league,
    kickoffDateTime: l.kickoffDateTime,
    rawMarketText: l.rawMarketText,
    selection: l.selection,
    line: l.line,
    odds: l.odds,
    marketCode: l.marketMapping.marketCode,
    marketFamily: l.marketMapping.marketFamily,
    canonicalLabel: l.marketMapping.canonicalLabel,
    marketStatus: l.marketMapping.status,
    matchStatus: l.matchStatus,
    matchConfidence: l.matchConfidence,
    matchedFixtureId: l.matchedFixture?.fixtureId ?? null,
    matchedCompetitionCode: l.matchedFixture?.competitionCode ?? null,
    matchedKickoffTime: l.matchedFixture?.kickoffTime ?? null,
  }));

  const sevenStage2 = await analyzeConfirmedSlip({
    bookmakerName: 'TestBook',
    totalOddsRead: computeProductOdds(sevenConfirmed.map((l) => l.odds)),
    legs: sevenConfirmed,
  });

  // Verify the 5 matched legs in data/supabase.db were analysed with real probabilities (never "0 matches stored")
  assert.equal(sevenStage2.counts.analysed, 5);
  for (let i = 0; i < 5; i++) {
    const leg = sevenStage2.legs[i];
    assert.ok(leg.calibratedProbability !== null, `Leg ${i} missing calibratedProbability`);
    assert.equal(
      /0 matches stored/i.test(leg.reason),
      false,
      `Leg ${i} had 0 matches bug: ${leg.reason}`
    );
    assert.equal(
      /\b[A-Z]{2,}[A-Z0-9]*_[A-Z0-9_]+\b/.test(leg.selection),
      false,
      `Internal ID leaked in selection: ${leg.selection}`
    );
    assert.equal(
      /\b[A-Z]{2,}[A-Z0-9]*_[A-Z0-9_]+\b/.test(leg.reason),
      false,
      `Internal ID leaked in reason: ${leg.reason}`
    );
  }

  // Value comparison check for 1.05 leg
  assert.equal(
    sevenStage2.legs[0].valueComparisonLine,
    'at 1.05 this needs 95.2% to break even'
  );
  // Low-odds parlay warning check (6 of 7 priced < 1.20)
  assert.ok(
    sevenStage2.lowOddsSlipNote && sevenStage2.lowOddsSlipNote.includes('very low odds'),
    `Expected lowOddsSlipNote, got: ${sevenStage2.lowOddsSlipNote}`
  );

  // Primeira Liga & Eredivisie coverage check (never "Uncovered league")
  assert.equal(sevenStage2.legs[5].league, 'Eredivisie');
  assert.equal(/uncovered league/i.test(sevenStage2.legs[5].reason), false);
  assert.equal(sevenStage2.legs[6].league, 'Primeira Liga');
  assert.equal(/uncovered league/i.test(sevenStage2.legs[6].reason), false);

  // Market not modelled check on a hydrated fixture
  const unmodelledLegRes = await analyzeConfirmedSlip({
    legs: [
      makeConfirmedLeg({
        id: 'unmodelled_1',
        homeTeam: 'Strong Home FC',
        awayTeam: 'Weak Away FC',
        league: 'Premier League',
        selection: 'Exact Score 9:9',
        marketCode: 'EXACT_SCORE_9_9',
        marketStatus: 'mapped',
        odds: 15.0,
        matchedFixtureId: fKeep.id,
        matchedCompetitionCode: 'PL',
      }),
    ],
    options: {
      fixturesOverride: fixtures,
      statsOverrideByFixtureId,
      contextsOverrideByFixtureId,
      nowMs,
    },
  });
  assert.equal(unmodelledLegRes.counts.analysed, 0);
  assert.equal(unmodelledLegRes.legs[0].verdict, 'CANT_ANALYSE');
  assert.equal(unmodelledLegRes.legs[0].reason, 'Market not modelled');

  // TEST 8: Model hit colour thresholds, uncertainty-band Risky/Remove verdicts, and empty-outcome target odds
  assert.equal(getModelHitTone(55.1, 55.0), 'green');
  assert.equal(getModelHitTone(55.0, 55.0), 'amber'); // not strictly above break-even
  assert.equal(getModelHitTone(52.0, 55.0), 'amber'); // within 3.0 pts below
  assert.equal(getModelHitTone(51.9, 55.0), 'red'); // > 3.0 pts below
  assert.equal(getModelHitTone(null, 55.0), 'neutral');

  assert.equal(getSafeBuilderTargetOdds({ combinedOdds: 1.32, totalOddsRead: 1.32 }), 1.5);
  assert.equal(getSafeBuilderTargetOdds({ combinedOdds: 4.85, totalOddsRead: 4.85 }), 4.85);

  const romaPsgRawLegs = [
    {
      homeTeam: 'Bologna',
      awayTeam: 'Roma',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Double Chance',
      selection: 'Roma or draw',
      line: null,
      odds: 1.16,
    },
    {
      homeTeam: 'Toulouse',
      awayTeam: 'PSG',
      league: null,
      kickoffDateTime: null,
      rawMarketText: 'Double Chance',
      selection: 'PSG or draw',
      line: null,
      odds: 1.14,
    },
  ];
  const matchedRomaPsg = await matchAndMapSlipLegs(
    romaPsgRawLegs.map((r) => ({
      ...r,
      confidence: {
        teams: { score: 1, band: 'high' as const },
        market: { score: 1, band: 'high' as const },
        selection: { score: 1, band: 'high' as const },
        line: { score: 1, band: 'high' as const },
        odds: { score: 1, band: 'high' as const },
        dateLeague: { score: 1, band: 'high' as const },
      },
    }))
  );
  const romaPsgConfirmed: ConfirmedScannedSlipLeg[] = matchedRomaPsg.map((l) => ({
    id: l.id,
    homeTeam: l.homeTeam,
    awayTeam: l.awayTeam,
    league: l.league,
    kickoffDateTime: l.kickoffDateTime,
    rawMarketText: l.rawMarketText,
    selection: l.selection,
    line: l.line,
    odds: l.odds,
    marketCode: l.marketMapping.marketCode,
    marketFamily: l.marketMapping.marketFamily,
    canonicalLabel: l.marketMapping.canonicalLabel,
    marketStatus: l.marketMapping.status,
    matchStatus: l.matchStatus,
    matchConfidence: l.matchConfidence,
    matchedFixtureId: l.matchedFixture?.fixtureId ?? null,
    matchedCompetitionCode: l.matchedFixture?.competitionCode ?? null,
    matchedKickoffTime: l.matchedFixture?.kickoffTime ?? null,
  }));
  const romaPsgAnalysis = await analyzeConfirmedSlip({
    bookmakerName: 'TestBook',
    totalOddsRead: computeProductOdds([1.16, 1.14]),
    legs: romaPsgConfirmed,
  });
  assert.equal(romaPsgAnalysis.counts.analysed, 2);
  assert.equal(romaPsgAnalysis.legs[0].verdict, 'CHANGE');
  assert.equal(romaPsgAnalysis.legs[0].verdictLabel, 'Risky');
  assert.ok(
    romaPsgAnalysis.legs[0].reason.startsWith('No edge at this price: model '),
    `Expected No edge reason, got: ${romaPsgAnalysis.legs[0].reason}`
  );
  assert.equal(romaPsgAnalysis.legs[1].verdict, 'REMOVE');
  assert.equal(romaPsgAnalysis.legs[1].verdictLabel, 'Remove');
  assert.ok(
    romaPsgAnalysis.legs[1].reason.startsWith('Below break even: model '),
    `Expected Below break even reason, got: ${romaPsgAnalysis.legs[1].reason}`
  );
  // Both Bologna v Roma and Toulouse v PSG read stored marketBoard alternatives cleanly (<= 3 per leg)
  assert.ok(
    romaPsgAnalysis.legs[0].sameMatchAlternatives.length === 3,
    `Expected 3 alternatives for Bologna v Roma, got ${romaPsgAnalysis.legs[0].sameMatchAlternatives.length}`
  );
  assert.ok(
    romaPsgAnalysis.legs[1].sameMatchAlternatives.length === 3,
    `Expected 3 alternatives for Toulouse v PSG, got ${romaPsgAnalysis.legs[1].sameMatchAlternatives.length}`
  );
  assert.ok(
    romaPsgAnalysis.legs[0].sameMatchAlternatives.some((a) => /odds will drop/i.test(a.reason)),
    'Expected safer-side alternative noting odds will drop'
  );

  // Share image payload + layout metrics verification
  const sharePayload2Legs = buildShareResultPayload(romaPsgAnalysis, {
    summary: romaPsgAnalysis.currentSlip,
    toggles: {},
    explicitSwapsOnly: true,
  })!;
  assert.ok(sharePayload2Legs);
  assert.equal(sharePayload2Legs.combinedOddsText, romaPsgAnalysis.currentSlip.combinedOdds!.toFixed(2));
  assert.equal(sharePayload2Legs.modelHitText, `${romaPsgAnalysis.currentSlip.estimatedHitChancePct!.toFixed(1)}%`);
  assert.equal(sharePayload2Legs.modelHitColor, getShareModelHitColor(romaPsgAnalysis.currentSlip.modelHitTone!));
  assert.ok(sharePayload2Legs.plainProductText !== null);
  assert.ok(sharePayload2Legs.adjustmentNote === 'Adjusted for correlation and uncertainty');
  assert.equal(sharePayload2Legs.legs.length, 2);
  assert.ok(sharePayload2Legs.legs.every((l) => l.reasonText.length > 0 && !/[-_]/.test(l.reasonText)));
  const layout2Legs = getShareLayoutMetrics(sharePayload2Legs);
  assert.equal(layout2Legs.height, SHARE_MIN_HEIGHT);

  const sharePayload7Legs = buildShareResultPayload(sevenStage2)!;
  const layout7Legs = getShareLayoutMetrics(sharePayload7Legs);
  assert.ok(layout7Legs.height >= SHARE_MIN_HEIGHT && layout7Legs.height <= SHARE_MAX_HEIGHT);

  // Toggling both legs off yields 0 active legs & null share payload
  const allOffSummary = recomputeSlipSummaryFromToggles({
    variant: 'custom',
    title: 'Custom',
    subtitle: 'Custom',
    legs: romaPsgAnalysis.legs,
    toggles: {
      [romaPsgAnalysis.legs[0].legId]: true,
      [romaPsgAnalysis.legs[1].legId]: true,
    },
    explicitSwapsOnly: true,
    calibrationRows: romaPsgAnalysis.calibrationTableRows,
    baselineHitChancePct: romaPsgAnalysis.currentSlip.estimatedHitChancePct,
  });
  assert.equal(allOffSummary.legsCount, 0);
  assert.equal(buildShareResultPayload(romaPsgAnalysis, { summary: allOffSummary }), null);

  // TEST 9: Stored marketBoard same-match contradiction, plan-tier filtering, negative-EV exclusion, priced swap recalculation, and cross-fixture replacement
  assert.equal(marketsContradictOnSameMatch('TOTAL_GOALS_U25', 'TOTAL_GOALS_O35'), true);
  assert.equal(marketsContradictOnSameMatch('TOTAL_GOALS_U15', 'BTTS_YES'), true);
  assert.equal(marketsContradictOnSameMatch('TOTAL_GOALS_U25', 'BTTS_YES'), false); // 1-1 satisfies both
  assert.equal(marketsContradictOnSameMatch('1X2_HOME', 'DC_X2'), true);
  assert.equal(marketsContradictOnSameMatch('DC_1X', '1X2_AWAY'), true);
  assert.equal(marketsContradictOnSameMatch('DC_X2', 'TOTAL_GOALS_O05'), false);

  // Use a real stored Bologna v Roma pick but insert temporary odds_snapshots to verify priced +EV vs -EV ranking
  if (db) {
    const romaFixId = 'fix_of_sa_2026-12-06_team_bologna_team_roma';
    const psgFixId = 'fix_of_fl1_2026-12-05_team_toulouse_team_psg';
    const recentObs = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const tmpSnapIds = [
      'test_snap_roma_ahp05',
      'test_snap_roma_neg_ev',
      'test_snap_roma_o25',
    ];
    try {
      db.prepare('DELETE FROM odds_snapshots WHERE id IN (?, ?, ?)').run(...tmpSnapIds);
      // AH_AWAY_P0_5 (~86.9% prob): 1.29 odds -> BE 77.5% (+EV, should rank #1 above probability-only!)
      db.prepare(
        `INSERT INTO odds_snapshots (id, match_id, market_code, selection, decimal_odds, bookmaker, observed_at, snapshot_type, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'live_pre_kickoff', 'test_stage2')`
      ).run(tmpSnapIds[0], romaFixId, 'AH_AWAY_P0_5', 'Roma +0.5', 1.29, 'TestBook', recentObs);
      // TOTAL_GOALS_O15: 1.04 odds -> BE 96.2% (-EV, must NEVER be recommended!)
      db.prepare(
        `INSERT INTO odds_snapshots (id, match_id, market_code, selection, decimal_odds, bookmaker, observed_at, snapshot_type, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'live_pre_kickoff', 'test_stage2')`
      ).run(tmpSnapIds[1], romaFixId, 'TOTAL_GOALS_O15', 'Over 1.5 goals', 1.04, 'TestBook', recentObs);
      // TOTAL_GOALS_O25: 2.65 odds -> contradicts TOTAL_GOALS_U15 active leg on same match
      db.prepare(
        `INSERT INTO odds_snapshots (id, match_id, market_code, selection, decimal_odds, bookmaker, observed_at, snapshot_type, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'live_pre_kickoff', 'test_stage2')`
      ).run(tmpSnapIds[2], romaFixId, 'TOTAL_GOALS_O25', 'Over 2.5 goals', 2.65, 'TestBook', recentObs);

      // Slip with Bologna v Roma (DC_X2 @ 1.16) + Bologna v Roma (TOTAL_GOALS_U15 @ 3.20) -> contradicts O25 and O05? Wait: U15 contradicts O15 & O25!
      const conflictTestSlip = await analyzeConfirmedSlip({
        legs: [
          romaPsgConfirmed[0],
          makeConfirmedLeg({
            id: 'leg_roma_u15',
            homeTeam: 'Bologna',
            awayTeam: 'Roma',
            league: 'Serie A',
            selection: 'Match goals: Under 1.5',
            marketCode: 'TOTAL_GOALS_U15',
            odds: 3.2,
            matchedFixtureId: romaFixId,
            matchedCompetitionCode: 'SA',
          }),
          romaPsgConfirmed[1],
        ],
        options: {
          userTier: 'premium',
          isAdmin: false,
        },
      });

      const romaLeg = conflictTestSlip.legs[0];
      // Ranked #1 must be priced +EV AH_AWAY_P0_5 @ 1.29
      assert.equal(romaLeg.sameMatchAlternatives[0].marketCode, 'AH_AWAY_P0_5');
      assert.equal(romaLeg.sameMatchAlternatives[0].hasRealPrice, true);
      assert.equal(romaLeg.sameMatchAlternatives[0].odds, 1.29);
      assert.ok(romaLeg.sameMatchAlternatives[0].ev! > 0);
      // Negative-EV TOTAL_GOALS_O15 @ 1.04 AND TOTAL_GOALS_O25 (contradicts U15 on same match) must BOTH be excluded
      assert.equal(
        romaLeg.sameMatchAlternatives.some((a) => a.marketCode === 'TOTAL_GOALS_O15'),
        false
      );
      assert.equal(
        romaLeg.sameMatchAlternatives.some((a) => a.marketCode === 'TOTAL_GOALS_O25'),
        false
      );

      // Swap Roma or draw -> Roma +0.5 (1.29) and check live recalculation + Improved slip diff
      const romaSwapMap = {
        [romaLeg.legId]: romaLeg.sameMatchAlternatives[0],
      };
      const swappedSummary = recomputeSlipSummaryFromToggles({
        variant: 'custom',
        title: 'Improved',
        subtitle: 'Live swap',
        legs: conflictTestSlip.legs,
        toggles: { leg_roma_u15: true }, // remove conflicting U15 leg
        swapsByLegId: romaSwapMap,
        explicitSwapsOnly: true,
        calibrationRows: conflictTestSlip.calibrationTableRows,
        baselineHitChancePct: conflictTestSlip.currentSlip.estimatedHitChancePct,
      });
      assert.equal(swappedSummary.combinedOdds, roundOdds(1.29 * 1.14));
      assert.equal(swappedSummary.unpricedLegsCount, 0);
      const diffLines = buildImprovedSlipDiffLines({
        legs: conflictTestSlip.legs,
        toggles: { leg_roma_u15: true },
        swapsByLegId: romaSwapMap,
        explicitSwapsOnly: true,
      });
      assert.ok(
        diffLines.some((l) => l.includes('Replaced Roma or draw with Roma Asian handicap +0.5, odds 1.16 to 1.29')),
        `Unexpected diff lines: ${JSON.stringify(diffLines)}`
      );
      assert.ok(diffLines.some((l) => l.includes('Removed Match goals: Under 1.5')));

      // Effective verdict & counts update after swap
      const swappedEffective = computeEffectiveLegStates({
        legs: conflictTestSlip.legs,
        toggles: {},
        swapsByLegId: romaSwapMap,
        explicitSwapsOnly: true,
      });
      assert.equal(swappedEffective.items[0].verdict, 'KEEP');
      assert.equal(swappedEffective.items[0].odds, 1.29);

      // Free plan hides LOW/MEDIUM alternatives (Bologna v Roma marketBoard picks in DB are all LOW tier -> 0 same-match alts under free plan!)
      const freePlanAnalysis = await analyzeConfirmedSlip({
        legs: [romaPsgConfirmed[0], romaPsgConfirmed[1]],
        options: {
          userTier: 'free',
          isAdmin: false,
        },
      });
      assert.equal(freePlanAnalysis.legs[0].sameMatchAlternatives.length, 0);
      assert.ok(
        freePlanAnalysis.legs[0].sameMatchNoBetterReason &&
          freePlanAnalysis.legs[0].sameMatchNoBetterReason.length > 0 &&
          freePlanAnalysis.legs[0].sameMatchNoBetterReason !== 'No better pick on this match'
      );
      // Verify space-separated slip parsing for the Roma / PSG test slip
      const parsedRomaPsgText = parseTextSlipLegs(
        'Bologna v Roma Roma or draw 1.16\nToulouse v PSG PSG or draw 1.14'
      );
      assert.equal(parsedRomaPsgText.legs.length, 2);
      assert.equal(parsedRomaPsgText.legs[0].homeTeam, 'Bologna');
      assert.equal(parsedRomaPsgText.legs[0].awayTeam, 'Roma');
      assert.equal(parsedRomaPsgText.legs[0].odds, 1.16);
      assert.equal(parsedRomaPsgText.legs[1].homeTeam, 'Toulouse');
      assert.equal(parsedRomaPsgText.legs[1].awayTeam, 'PSG');
      assert.equal(parsedRomaPsgText.legs[1].odds, 1.14);
      // Since freePlanAnalysis has 0 sameMatchAlternatives, it checks cross-fixture replacementLegs
      assert.ok(
        freePlanAnalysis.legs[0].replacementLegs.length > 0 ||
          (freePlanAnalysis.legs[0].replacementEmptyReason !== null &&
            freePlanAnalysis.legs[0].replacementEmptyReason.length > 0)
      );
      assert.ok(psgFixId.length > 0);
    } finally {
      db.prepare('DELETE FROM odds_snapshots WHERE id IN (?, ?, ?)').run(...tmpSnapIds);
    }
  }

  // Fallback empty replacement reason on an isolated synthetic fixture with no other day candidates
  const isolatedRes = await analyzeConfirmedSlip({
    legs: [
      makeConfirmedLeg({
        id: 'iso_leg',
        homeTeam: 'Milan Test',
        awayTeam: 'Parma Test',
        league: 'Serie A',
        selection: 'Draw',
        marketCode: '1X2_DRAW',
        odds: 3.6,
        matchedFixtureId: fLowProb.id,
        matchedCompetitionCode: 'SA',
        matchedKickoffTime: fLowProb.kickoffTime,
      }),
    ],
    options: {
      fixturesOverride: [fLowProb],
      statsOverrideByFixtureId: { [fLowProb.id]: statsOverrideByFixtureId[fLowProb.id] },
      contextsOverrideByFixtureId: { [fLowProb.id]: contextsOverrideByFixtureId[fLowProb.id] },
      userTier: 'free',
      nowMs,
    },
  });
  assert.equal(isolatedRes.legs[0].sameMatchAlternatives.length, 0);
  assert.equal(isolatedRes.legs[0].replacementLegs.length, 0);
  assert.ok(
    isolatedRes.legs[0].replacementEmptyReason &&
      isolatedRes.legs[0].replacementEmptyReason.length > 10
  );

  console.log(
    JSON.stringify(
      {
        passed: true,
        checks: [
          'remove_probability_below_minimum_enforced',
          'started_game_always_flagged',
          'no_disabled_market_suggestions',
          'combined_odds_equals_leg_odds_product',
          'live_toggles_and_swaps_recompute_odds_and_hit_chance',
          'high_abstention_warning',
          'tier_limits_and_zero_pii_admin_counter',
          'public_record_isolated',
          'seven_leg_real_db_hydration_no_zero_matches_bug',
          'eredivisie_and_primeira_liga_covered_league_recognition',
          'scoped_labels_zero_internal_ids_and_breakeven_value_line',
          'market_not_modelled_reason_when_missing_from_board',
          'model_hit_tone_and_roma_psg_uncertainty_band_verdicts',
          'share_card_dynamic_height_reasons_and_zero_leg_guard',
          'same_match_alternatives_ev_tier_conflict_honesty_and_cross_fixture_replacements',
        ],
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('STAGE 2 SLIP SCANNER TEST FAILED:', err);
  process.exit(1);
});
