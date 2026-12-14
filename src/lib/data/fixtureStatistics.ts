// CALIBRALL: Database-Backed Football Fixture Statistics & Context Builder
// Computes team strengths, expected goals, corners, cards, referee shrinkage,
// derby adjustments, and H2H statistics strictly from live matchesStore records.

import {
  Competition,
  Fixture,
  StateTag,
  VerifiedMatchOdds,
  LeagueColumnCapabilities,
  FixtureContext,
} from '@/types';
import {
  getCalibratedParams,
  getLeagueCalibratedConfig,
  getLeagueCapabilities,
  resolveLeagueGoalMeans,
} from '../prediction/calibratedParams';
import {
  evaluateShotsMarketsForFixture,
  isLeagueShotsEnabled,
} from '../prediction/shotsModel';
import { cleanDisplayText, displayName } from '../utils/formatText';
import { matchesStore } from './matchesStore';

export const COMPETITIONS: Competition[] = [
  {
    id: 'comp_pl',
    code: 'PL',
    name: 'Premier League',
    country: 'England',
    emblemUrl: 'https://crests.football-data.org/PL.png',
    tier: 1,
    avgGoalsPerGame: 2.88,
    avgCornersPerGame: 10.45,
    avgCardsPerGame: 4.12,
    isActive: true,
  },
  {
    id: 'comp_cl',
    code: 'CL',
    name: 'UEFA Champions League',
    country: 'Europe',
    emblemUrl: 'https://crests.football-data.org/CL.png',
    tier: 1,
    avgGoalsPerGame: 3.02,
    avgCornersPerGame: 9.85,
    avgCardsPerGame: 3.95,
    isActive: true,
  },
  {
    id: 'comp_pd',
    code: 'PD',
    name: 'La Liga',
    country: 'Spain',
    emblemUrl: 'https://crests.football-data.org/PD.png',
    tier: 1,
    avgGoalsPerGame: 2.54,
    avgCornersPerGame: 9.30,
    avgCardsPerGame: 4.88,
    isActive: true,
  },
  {
    id: 'comp_bl1',
    code: 'BL1',
    name: 'Bundesliga',
    country: 'Germany',
    emblemUrl: 'https://crests.football-data.org/BL1.png',
    tier: 1,
    avgGoalsPerGame: 3.18,
    avgCornersPerGame: 10.15,
    avgCardsPerGame: 3.75,
    isActive: true,
  },
  {
    id: 'comp_sa',
    code: 'SA',
    name: 'Serie A',
    country: 'Italy',
    emblemUrl: 'https://crests.football-data.org/SA.png',
    tier: 1,
    avgGoalsPerGame: 2.62,
    avgCornersPerGame: 9.60,
    avgCardsPerGame: 4.50,
    isActive: true,
  },
  {
    id: 'comp_elc',
    code: 'ELC',
    name: 'Championship',
    country: 'England',
    emblemUrl: 'https://crests.football-data.org/ELC.png',
    tier: 2,
    avgGoalsPerGame: 2.65,
    avgCornersPerGame: 10.20,
    avgCardsPerGame: 4.25,
    isActive: true,
  },
  {
    id: 'comp_fl1',
    code: 'FL1',
    name: 'Ligue 1',
    country: 'France',
    emblemUrl: 'https://crests.football-data.org/FL1.png',
    tier: 1,
    avgGoalsPerGame: 2.70,
    avgCornersPerGame: 9.75,
    avgCardsPerGame: 3.85,
    isActive: true,
  },
  {
    id: 'comp_ded',
    code: 'DED',
    name: 'Eredivisie',
    country: 'Netherlands',
    emblemUrl: 'https://crests.football-data.org/DED.png',
    tier: 1,
    avgGoalsPerGame: 3.05,
    avgCornersPerGame: 10.35,
    avgCardsPerGame: 3.65,
    isActive: true,
  },
  {
    id: 'comp_e2',
    code: 'E2',
    name: 'League One',
    country: 'England',
    emblemUrl: 'https://crests.football-data.org/ED.png',
    tier: 3,
    avgGoalsPerGame: 2.60,
    avgCornersPerGame: 10.10,
    avgCardsPerGame: 4.15,
    isActive: true,
  },
  {
    id: 'comp_e3',
    code: 'E3',
    name: 'League Two',
    country: 'England',
    emblemUrl: 'https://crests.football-data.org/ED.png',
    tier: 4,
    avgGoalsPerGame: 2.58,
    avgCornersPerGame: 10.05,
    avgCardsPerGame: 4.20,
    isActive: true,
  },
];

export interface FixtureStatisticalContext {
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  noRecommendationReason?: string;
  home1HAttackRating?: number;
  home1HDefenseRating?: number;
  away1HAttackRating?: number;
  away1HDefenseRating?: number;
  home2HAttackRating?: number;
  home2HDefenseRating?: number;
  away2HAttackRating?: number;
  away2HDefenseRating?: number;
  halfTimeSampleCount?: number;
  homeCornerForRating?: number;
  homeCornerAgainstRating?: number;
  awayCornerForRating?: number;
  awayCornerAgainstRating?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  homeCardForRating?: number;
  awayCardForRating?: number;
  homeCardSampleCount?: number;
  awayCardSampleCount?: number;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  homeRecentTotals?: number[];
  awayRecentTotals?: number[];
  homeRecentGoals?: number[];
  awayRecentGoals?: number[];
  h2hMeetingsCount?: number;
  h2hAvgTotalGoals?: number;
  h2hCardsMeetingsCount?: number;
  h2hAvgTotalCards?: number;
  h2hCornersMeetingsCount?: number;
  h2hAvgTotalCorners?: number;
  homeAvgYellowCards?: number | null;
  homeAvgRedCards?: number | null;
  homeAvgCardsFor?: number | null;
  homeAvgCardsAgainst?: number | null;
  homeCardsWindow?: number;
  awayAvgYellowCards?: number | null;
  awayAvgRedCards?: number | null;
  awayAvgCardsFor?: number | null;
  awayAvgCardsAgainst?: number | null;
  awayCardsWindow?: number;
  homeAvgCornersFor?: number | null;
  homeAvgCornersAgainst?: number | null;
  homeCornersWindow?: number;
  awayAvgCornersFor?: number | null;
  awayAvgCornersAgainst?: number | null;
  awayCornersWindow?: number;
  homeAvgFoulsCommitted?: number | null;
  homeAvgFoulsDrawn?: number | null;
  awayAvgFoulsCommitted?: number | null;
  awayAvgFoulsDrawn?: number | null;
  foulsSampleCount?: number | null;
  leagueAvgHomeGoals?: number;
  leagueAvgAwayGoals?: number;
  leagueAvgHomeCorners?: number;
  leagueAvgAwayCorners?: number;
  homeAdvantageGoalsDelta?: number;
  homeAdvantageCornersDelta?: number;
  shadowVenueRatings?: FixtureContext['shadowVenueRatings'];
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  homeCardAgainstRating?: number;
  awayCardAgainstRating?: number;
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number;
  standingsContext?: FixtureContext['standingsContext'];
  rollingCardsBaseline?: FixtureContext['rollingCardsBaseline'];
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: FixtureContext['shadowDataDerivedRivalry'];
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  shotsEligible?: boolean;
  homeShotsForRatio?: number;
  homeShotsAgainstRatio?: number;
  awayShotsForRatio?: number;
  awayShotsAgainstRatio?: number;
  homeSotForRatio?: number;
  homeSotAgainstRatio?: number;
  awaySotForRatio?: number;
  awaySotAgainstRatio?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
}

export function getFixtureStatistics(fixture: Fixture): FixtureStatisticalContext {
  if (fixture.serverStats) {
    return fixture.serverStats as FixtureStatisticalContext;
  }

  if (typeof window !== 'undefined') {
    return {
      homeXg: 0,
      awayXg: 0,
      expectedCornersHome: 0,
      expectedCornersAway: 0,
      expectedCards: 0,
      uncertaintyScore: null,
      dataCoverageScore: null,
      sampleSizeMatches: 0,
      homeSampleMatches: 0,
      awaySampleMatches: 0,
      hasRealTeamStrength: Boolean(fixture.hasRealTeamStrength),
      insufficientData: true,
      stateTags: [] as StateTag[],
      lineupConfirmed: false,
      verifiedOdds: fixture.verifiedOdds,
      noRecommendationReason: cleanDisplayText(
        fixture.noRecommendationReason || 'Awaiting scheduled pick recomputation'
      ),
    };
  }

  const homeTeamDisplayName = displayName(fixture.homeTeam);
  const awayTeamDisplayName = displayName(fixture.awayTeam);
  const compCode = fixture.competition?.code;

  const homeDb = matchesStore.getTeamStatsSync(fixture.homeTeam, fixture.kickoffTime, compCode);
  const awayDb = matchesStore.getTeamStatsSync(fixture.awayTeam, fixture.kickoffTime, compCode);

  const homeStoredCount = homeDb.storedMatchCount;
  const awayStoredCount = awayDb.storedMatchCount;

  const homeNeeds = homeStoredCount === 0;
  const awayNeeds = awayStoredCount === 0;

  const pluralWord = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

  if (homeNeeds || awayNeeds) {
    let reason = `Insufficient data: ${homeTeamDisplayName} has ${pluralWord(homeStoredCount, 'match', 'matches')} stored and ${awayTeamDisplayName} has ${pluralWord(awayStoredCount, 'match', 'matches')} stored in database (minimum 10 required; needs history backfill)`;
    if (homeNeeds && !awayNeeds) {
      reason = `Insufficient data: ${homeTeamDisplayName} has ${pluralWord(homeStoredCount, 'match', 'matches')} stored in database (${awayTeamDisplayName} has ${pluralWord(awayStoredCount, 'match', 'matches')} stored; minimum 10 required; needs history backfill)`;
    } else if (!homeNeeds && awayNeeds) {
      reason = `Insufficient data: ${awayTeamDisplayName} has ${pluralWord(awayStoredCount, 'match', 'matches')} stored in database (${homeTeamDisplayName} has ${pluralWord(homeStoredCount, 'match', 'matches')} stored; minimum 10 required; needs history backfill)`;
    }
    return {
      homeXg: 0,
      awayXg: 0,
      expectedCornersHome: 0,
      expectedCornersAway: 0,
      expectedCards: 0,
      uncertaintyScore: null,
      dataCoverageScore: null,
      sampleSizeMatches: Math.min(homeStoredCount, awayStoredCount),
      homeSampleMatches: homeStoredCount,
      awaySampleMatches: awayStoredCount,
      hasRealTeamStrength: false,
      insufficientData: true,
      stateTags: [] as StateTag[],
      lineupConfirmed: false,
      verifiedOdds: undefined,
      noRecommendationReason: cleanDisplayText(reason),
    };
  }

  const formattedHomeName = (homeTeamDisplayName || fixture.homeTeam.name || 'Home team').replace(/^[a-z]/, c => c.toUpperCase());
  const formattedAwayName = (awayTeamDisplayName || fixture.awayTeam.name || 'Away team').replace(/^[a-z]/, c => c.toUpperCase());

  const homeRecencyDays = homeDb.daysSinceLastScheduledMatch ?? homeDb.daysSinceLastMatch;
  const awayRecencyDays = awayDb.daysSinceLastScheduledMatch ?? awayDb.daysSinceLastMatch;
  const isHomeStale = homeRecencyDays === null || homeRecencyDays > 21 || homeDb.matchesInLast120Days < 5;
  const isAwayStale = awayRecencyDays === null || awayRecencyDays > 21 || awayDb.matchesInLast120Days < 5;

  if (isHomeStale) {
    const reportedHomeDays = homeDb.daysSinceLastMatch ?? homeRecencyDays;
    const reason = (homeRecencyDays === null || homeDb.lastMatchDate === null)
      ? `Insufficient data: ${formattedHomeName} has ${pluralWord(homeStoredCount, 'match', 'matches')} stored in database (minimum 10 required; needs history backfill)`
      : (homeRecencyDays > 21
          ? `Data out of date: ${formattedHomeName} last match was ${pluralWord(reportedHomeDays ?? homeRecencyDays, 'day', 'days')} ago (max 21 days allowed)`
          : `Data out of date: ${formattedHomeName} has only ${pluralWord(homeDb.matchesInLast120Days, 'match', 'matches')} in last 120 days (min 5 required)`);
    return {
      homeXg: 0,
      awayXg: 0,
      expectedCornersHome: 0,
      expectedCornersAway: 0,
      expectedCards: 0,
      uncertaintyScore: null,
      dataCoverageScore: null,
      sampleSizeMatches: Math.min(homeStoredCount, awayStoredCount),
      homeSampleMatches: homeStoredCount,
      awaySampleMatches: awayStoredCount,
      hasRealTeamStrength: true,
      insufficientData: true,
      stateTags: (homeStoredCount < 10 || awayStoredCount < 10 ? ['low-sample'] : []) as StateTag[],
      lineupConfirmed: false,
      verifiedOdds: fixture.verifiedOdds,
      noRecommendationReason: cleanDisplayText(reason),
    };
  }

  if (isAwayStale) {
    const reportedAwayDays = awayDb.daysSinceLastMatch ?? awayRecencyDays;
    const reason = (awayRecencyDays === null || awayDb.lastMatchDate === null)
      ? `Insufficient data: ${formattedAwayName} has ${pluralWord(awayStoredCount, 'match', 'matches')} stored in database (minimum 10 required; needs history backfill)`
      : (awayRecencyDays > 21
          ? `Data out of date: ${formattedAwayName} last match was ${pluralWord(reportedAwayDays ?? awayRecencyDays, 'day', 'days')} ago (max 21 days allowed)`
          : `Data out of date: ${formattedAwayName} has only ${pluralWord(awayDb.matchesInLast120Days, 'match', 'matches')} in last 120 days (min 5 required)`);
    return {
      homeXg: 0,
      awayXg: 0,
      expectedCornersHome: 0,
      expectedCornersAway: 0,
      expectedCards: 0,
      uncertaintyScore: null,
      dataCoverageScore: null,
      sampleSizeMatches: Math.min(homeStoredCount, awayStoredCount),
      homeSampleMatches: homeStoredCount,
      awaySampleMatches: awayStoredCount,
      hasRealTeamStrength: true,
      insufficientData: true,
      stateTags: (homeStoredCount < 10 || awayStoredCount < 10 ? ['low-sample'] : []) as StateTag[],
      lineupConfirmed: false,
      verifiedOdds: fixture.verifiedOdds,
      noRecommendationReason: cleanDisplayText(reason),
    };
  }

  const isHomeLowSample = homeStoredCount < 10;
  const isAwayLowSample = awayStoredCount < 10;
  const isLowSample = isHomeLowSample || isAwayLowSample;

  const homeAttack = isHomeLowSample ? 1.00 : homeDb.attackRating;
  const homeDefense = isHomeLowSample ? 1.00 : homeDb.defenseRating;
  const awayAttack = isAwayLowSample ? 1.00 : awayDb.attackRating;
  const awayDefense = isAwayLowSample ? 1.00 : awayDb.defenseRating;

  const goalMeans = resolveLeagueGoalMeans(compCode);
  const leagueCfg = getLeagueCalibratedConfig(compCode);
  const baseCap = getLeagueCapabilities(compCode);
  const calParams = getCalibratedParams();

  const homeXg = Number((homeAttack * awayDefense * goalMeans.avgHomeGoals).toFixed(2));
  const awayXg = Number((awayAttack * homeDefense * goalMeans.avgAwayGoals).toFixed(2));

  const cornersEligible = Boolean(
    baseCap.hasCorners &&
    leagueCfg?.corners &&
    homeDb.cornersSampleCount >= 6 &&
    awayDb.cornersSampleCount >= 6
  );
  const expectedCornersHome = cornersEligible && leagueCfg?.corners
    ? Number((leagueCfg.corners.avgHomeCorners * homeDb.cornerForRating * awayDb.cornerAgainstRating).toFixed(2))
    : 0;
  const expectedCornersAway = cornersEligible && leagueCfg?.corners
    ? Number((leagueCfg.corners.avgAwayCorners * awayDb.cornerForRating * homeDb.cornerAgainstRating).toFixed(2))
    : 0;

  const cardsCfg = baseCap.hasCards ? leagueCfg?.cards : null;
  const rollingCardsBaseline = baseCap.hasCards
    ? matchesStore.getRollingLeagueCardsBaselineSync(compCode, fixture.kickoffTime) ?? undefined
    : undefined;
  const refProfile = matchesStore.getShrunkRefereeProfileSync(fixture.referee, compCode, fixture.kickoffTime);
  const derbyInfo = matchesStore.getDerbyInfoSync(fixture.homeTeam, fixture.awayTeam, compCode);
  // Hand-written derby card multiplier rejected under walk-forward gate (kept disabled at 1.0)
  const derbyCardMult = calParams.derbySignificance.applyCardsAdjustment
    ? (derbyInfo.isDerby ? calParams.derbySignificance.cardsMultiplier : 1.0)
    : 1.0;

  const h2hResult = matchesStore.getHeadToHeadMeetingsSync(
    fixture.homeTeam,
    fixture.awayTeam,
    fixture.kickoffTime,
    compCode
  );

  const standingsCtxRaw = matchesStore.computeStandingsContextSync(
    compCode,
    fixture.seasonYear,
    fixture.homeTeam,
    fixture.awayTeam,
    fixture.kickoffTime
  );
  const standingsPosGap = standingsCtxRaw?.posGap;
  const posGapActive = calParams.cardsAndRefereeValidation?.standingsPosGapActive !== false;
  const standingsPosGapCardsMultiplier =
    posGapActive && typeof standingsPosGap === 'number'
      ? Number(Math.max(0.94, Math.min(1.04, 1 - 0.004 * (standingsPosGap - 6.5))).toFixed(4))
      : 1.0;

  const baseTotalCards = rollingCardsBaseline?.avgTotalCards ?? cardsCfg?.avgTotalCards ?? 4.10;
  const baseTeamCards = Math.max(0.8, baseTotalCards / 2);
  const rawExpHomeCards = baseTeamCards * homeDb.cardForRating * awayDb.cardAgainstRating;
  const rawExpAwayCards = baseTeamCards * awayDb.cardForRating * homeDb.cardAgainstRating;
  const rawExpTotalCards = Math.max(1.2, rawExpHomeCards + rawExpAwayCards);

  const pairMinMeetings = calParams.cardsAndRefereeValidation?.pairCardsMinMeetings ?? 3;
  const pairShrinkK = calParams.cardsAndRefereeValidation?.pairCardsShrinkageK ?? 14;
  const h2hCardsMeetingsCount = h2hResult.cardMatchesCount ?? 0;
  let pairCardsMultiplier = 1.0;
  let h2hCardsAdjustedAvg: number | undefined = undefined;
  if (
    cardsCfg &&
    h2hCardsMeetingsCount >= pairMinMeetings &&
    typeof h2hResult.normalizedCardRatio === 'number' &&
    h2hResult.normalizedCardRatio > 0
  ) {
    const h2hScaledTotal = h2hResult.normalizedCardRatio * baseTotalCards;
    const shrunkPairTotal =
      ((h2hCardsMeetingsCount * h2hScaledTotal) + (pairShrinkK * rawExpTotalCards)) /
      (h2hCardsMeetingsCount + pairShrinkK);
    h2hCardsAdjustedAvg = Number(shrunkPairTotal.toFixed(2));
    pairCardsMultiplier = Number(
      Math.max(0.78, Math.min(1.28, shrunkPairTotal / rawExpTotalCards)).toFixed(4)
    );
  }

  const expectedCardsHome = cardsCfg
    ? Number(Math.max(0.45, rawExpHomeCards * pairCardsMultiplier * standingsPosGapCardsMultiplier * derbyCardMult).toFixed(2))
    : 0;
  const expectedCardsAway = cardsCfg
    ? Number(Math.max(0.45, rawExpAwayCards * pairCardsMultiplier * standingsPosGapCardsMultiplier * derbyCardMult).toFixed(2))
    : 0;
  const expectedCards = cardsCfg
    ? Number(Math.max(1.2, expectedCardsHome + expectedCardsAway).toFixed(2))
    : 0;

  // Shadow signals (do NOT enter active model expectations)
  const shadowRefereeMultiplier =
    refProfile.announced && baseTotalCards > 0
      ? Number((refProfile.shrunkRate / baseTotalCards).toFixed(4))
      : 1.0;
  const excessCardsH2H =
    h2hCardsMeetingsCount >= pairMinMeetings && typeof h2hResult.normalizedCardRatio === 'number'
      ? Number(((h2hResult.normalizedCardRatio - 1) * baseTotalCards).toFixed(2))
      : null;
  const shadowDataDerivedRivalry: FixtureContext['shadowDataDerivedRivalry'] = {
    active: false,
    promoted: false,
    flagged: Boolean(excessCardsH2H !== null && excessCardsH2H >= 0.75),
    excessCards: excessCardsH2H,
    meetingsCount: h2hCardsMeetingsCount,
  };

  const shotsCapEnabled = isLeagueShotsEnabled(compCode);
  const shotsEligible = Boolean(
    shotsCapEnabled &&
    baseCap.hasShots !== false &&
    baseCap.hasShotsOnTarget !== false &&
    homeDb.shotsSampleCount >= 6 &&
    awayDb.shotsSampleCount >= 6
  );

  const shotsEval = shotsEligible
    ? evaluateShotsMarketsForFixture({
        competitionCode: compCode || '',
        homeXg,
        awayXg,
        homeShotsForRatio: homeDb.shotsForRating,
        homeShotsAgainstRatio: homeDb.shotsAgainstRating,
        awayShotsForRatio: awayDb.shotsForRating,
        awayShotsAgainstRatio: awayDb.shotsAgainstRating,
        homeSotForRatio: homeDb.sotForRating,
        homeSotAgainstRatio: homeDb.sotAgainstRating,
        awaySotForRatio: awayDb.sotForRating,
        awaySotAgainstRatio: awayDb.sotAgainstRating,
        homeShotsSampleCount: homeDb.shotsSampleCount,
        awayShotsSampleCount: awayDb.shotsSampleCount,
      })
    : null;

  const expectedShotsHome = shotsEval ? shotsEval.expectedHomeShots : 0;
  const expectedShotsAway = shotsEval ? shotsEval.expectedAwayShots : 0;
  const expectedSotHome = shotsEval ? shotsEval.expectedHomeSot : 0;
  const expectedSotAway = shotsEval ? shotsEval.expectedAwaySot : 0;

  const effectiveCapabilities: LeagueColumnCapabilities = {
    ...baseCap,
    hasCorners: cornersEligible,
    hasHalfTimeGoals: Boolean(baseCap.hasHalfTimeGoals && leagueCfg?.halves),
    hasCards: Boolean(baseCap.hasCards && cardsCfg),
    hasShots: shotsEligible,
    hasShotsOnTarget: shotsEligible,
  };

  const sampleMatches = homeStoredCount + awayStoredCount;

  const lineupConfirmed = Boolean(
    (fixture.homeLineup?.length && fixture.awayLineup?.length) ||
      matchesStore.hasConfirmedLineupSync(fixture.id)
  );

  const sampleCoverage = Math.min(0.78, (sampleMatches / 44) * 0.78);
  const refereeBonus = refProfile.announced ? 0.07 : 0.02;
  const lineupBonus = lineupConfirmed ? 0.08 : 0.02;
  const statusBonus = fixture.status === 'FINISHED' ? 0.05 : 0.01;
  const oddsBonus = fixture.verifiedOdds ? 0.04 : 0.0;
  const dataCoverage = Number(Math.min(0.96, Math.max(0.68, sampleCoverage + refereeBonus + lineupBonus + statusBonus + oddsBonus)).toFixed(2));

  const attackDiffSpread = Math.abs(homeAttack - awayAttack) * 0.025;
  const promotedSpread = (homeDb.isPromoted || awayDb.isPromoted) ? 0.035 : 0;
  const standardUncertainty = Number(Math.max(0.042, Math.min(0.160, 0.045 + (1 - dataCoverage) * 0.12 + attackDiffSpread + promotedSpread)).toFixed(3));
  const uncertainty = isLowSample ? 0.350 : standardUncertainty;

  const stateTags: StateTag[] = [];
  if (isLowSample) {
    stateTags.push('low-sample');
  }
  if (!lineupConfirmed) {
    stateTags.push('lineup-unconfirmed');
  }
  if (derbyInfo.isDerby) {
    stateTags.push('derby');
  }

  const h2hMeetings = h2hResult.meetings;
  const h2hMeetingsCount = h2hMeetings.length;
  const h2hAvgTotalGoals = h2hMeetingsCount > 0
    ? Number((h2hMeetings.reduce((acc, m) => acc + (m.homeGoals + m.awayGoals), 0) / h2hMeetingsCount).toFixed(2))
    : undefined;
  const h2hAvgTotalCards = h2hResult.avgTotalCards ?? undefined;
  const h2hCardsSameVenueCount = h2hResult.sameVenueCardMatchesCount ?? undefined;
  const h2hCardsSameVenueAvg = h2hResult.sameVenueAvgTotalCards ?? undefined;
  const h2hCornersMeetingsCount = h2hResult.cornerMatchesCount ?? 0;
  const h2hAvgTotalCorners = h2hResult.avgTotalCorners ?? undefined;
  const foulsSampleCount = Math.min(homeDb.foulsWindowCount, awayDb.foulsWindowCount) > 0
    ? Math.min(homeDb.foulsWindowCount, awayDb.foulsWindowCount)
    : null;

  const neutralGoalsMean = (goalMeans.avgHomeGoals + goalMeans.avgAwayGoals) / 2;
  const homeXgNeutral = homeAttack * awayDefense * neutralGoalsMean;
  const homeAdvantageGoalsDelta = Number(Math.max(0, homeXg - homeXgNeutral).toFixed(2));

  const avgHomeCorners = leagueCfg?.corners?.avgHomeCorners ?? 0;
  const avgAwayCorners = leagueCfg?.corners?.avgAwayCorners ?? 0;
  const neutralCornersMean = (avgHomeCorners + avgAwayCorners) / 2;
  const homeAdvantageCornersDelta =
    cornersEligible && avgHomeCorners > 0
      ? Number(
          Math.max(
            0,
            expectedCornersHome - neutralCornersMean * homeDb.cornerForRating * awayDb.cornerAgainstRating
          ).toFixed(2)
        )
      : 0;

  const hVen = homeDb.venueSplitShadow;
  const aVen = awayDb.venueSplitShadow;
  const shadowVenueRatings =
    hVen && aVen
      ? {
          active: false,
          promoted: false,
          shrinkageK: hVen.shrinkageK,
          homeVenueMatches: hVen.homeMatches,
          awayVenueMatches: aVen.awayMatches,
          homeVenueAttackRating: hVen.homeAttackRating,
          homeVenueDefenseRating: hVen.homeDefenseRating,
          awayVenueAttackRating: aVen.awayAttackRating,
          awayVenueDefenseRating: aVen.awayDefenseRating,
          homeVenueCornersForRating: hVen.homeCornerForRating,
          homeVenueCornersAgainstRating: hVen.homeCornerAgainstRating,
          awayVenueCornersForRating: aVen.awayCornerForRating,
          awayVenueCornersAgainstRating: aVen.awayCornerAgainstRating,
          homeVenueCardsForRating: hVen.homeCardForRating,
          homeVenueCardsAgainstRating: hVen.homeCardAgainstRating,
          awayVenueCardsForRating: aVen.awayCardForRating,
          awayVenueCardsAgainstRating: aVen.awayCardAgainstRating,
          shadowHomeXg: Number(
            (hVen.homeAttackRating * aVen.awayDefenseRating * goalMeans.avgHomeGoals).toFixed(2)
          ),
          shadowAwayXg: Number(
            (aVen.awayAttackRating * hVen.homeDefenseRating * goalMeans.avgAwayGoals).toFixed(2)
          ),
          venueGoalsDiffVsAverage: Number(
            ((hVen.homeAttackRating * aVen.awayDefenseRating - homeAttack * awayDefense) * goalMeans.avgHomeGoals).toFixed(2)
          ),
        }
      : undefined;

  return {
    homeXg,
    awayXg,
    expectedCornersHome,
    expectedCornersAway,
    expectedCards,
    expectedCardsHome,
    expectedCardsAway,
    uncertaintyScore: uncertainty,
    dataCoverageScore: dataCoverage,
    sampleSizeMatches: Math.round(sampleMatches / 2),
    homeSampleMatches: homeStoredCount,
    awaySampleMatches: awayStoredCount,
    hasRealTeamStrength: true,
    insufficientData: false,
    stateTags,
    lineupConfirmed,
    verifiedOdds: fixture.verifiedOdds,
    home1HAttackRating: homeDb.h1AttackRating,
    home1HDefenseRating: homeDb.h1DefenseRating,
    away1HAttackRating: awayDb.h1AttackRating,
    away1HDefenseRating: awayDb.h1DefenseRating,
    home2HAttackRating: homeDb.h2AttackRating,
    home2HDefenseRating: homeDb.h2DefenseRating,
    away2HAttackRating: awayDb.h2AttackRating,
    away2HDefenseRating: awayDb.h2DefenseRating,
    halfTimeSampleCount: Math.min(homeDb.halfTimeSampleCount, awayDb.halfTimeSampleCount),
    homeCornerForRating: homeDb.cornerForRating,
    homeCornerAgainstRating: homeDb.cornerAgainstRating,
    awayCornerForRating: awayDb.cornerForRating,
    awayCornerAgainstRating: awayDb.cornerAgainstRating,
    homeCornerSampleCount: homeDb.cornersSampleCount,
    awayCornerSampleCount: awayDb.cornersSampleCount,
    homeCardForRating: homeDb.cardForRating,
    homeCardAgainstRating: homeDb.cardAgainstRating,
    awayCardForRating: awayDb.cardForRating,
    awayCardAgainstRating: awayDb.cardAgainstRating,
    homeCardSampleCount: homeDb.cardsSampleCount,
    awayCardSampleCount: awayDb.cardsSampleCount,
    pairCardsMultiplier,
    h2hCardsAdjustedAvg,
    h2hCardsSameVenueCount,
    h2hCardsSameVenueAvg,
    standingsPosGapCardsMultiplier,
    standingsPosGap,
    standingsContext: standingsCtxRaw ?? undefined,
    rollingCardsBaseline,
    shadowRefereeMultiplier,
    shadowDataDerivedRivalry,
    referee: fixture.referee || undefined,
    refereeAnnounced: refProfile.announced,
    refereeMatchCount: refProfile.sampleSize,
    refereeShrunkRate: refProfile.shrunkRate,
    refereeLeagueBaseline: refProfile.leagueBaseline,
    isDerby: derbyInfo.isDerby,
    derbyName: derbyInfo.derbyName,
    derbySource: derbyInfo.source,
    leagueCapabilities: effectiveCapabilities,
    homeAvgScored: homeDb.avgGoalsScored,
    homeAvgConceded: homeDb.avgGoalsConceded,
    awayAvgScored: awayDb.avgGoalsScored,
    awayAvgConceded: awayDb.avgGoalsConceded,
    homeRecentTotals: homeDb.recentMatchTotals,
    awayRecentTotals: awayDb.recentMatchTotals,
    homeRecentGoals: homeDb.recentTeamGoals,
    awayRecentGoals: awayDb.recentTeamGoals,
    h2hMeetingsCount,
    h2hAvgTotalGoals,
    h2hCardsMeetingsCount,
    h2hAvgTotalCards,
    h2hCornersMeetingsCount,
    h2hAvgTotalCorners,
    homeAvgYellowCards: homeDb.avgYellowCards,
    homeAvgRedCards: homeDb.avgRedCards,
    homeAvgCardsFor: homeDb.avgCardsFor,
    homeAvgCardsAgainst: homeDb.avgCardsAgainst,
    homeCardsWindow: homeDb.cardsWindowCount,
    awayAvgYellowCards: awayDb.avgYellowCards,
    awayAvgRedCards: awayDb.avgRedCards,
    awayAvgCardsFor: awayDb.avgCardsFor,
    awayAvgCardsAgainst: awayDb.avgCardsAgainst,
    awayCardsWindow: awayDb.cardsWindowCount,
    homeAvgCornersFor: homeDb.avgCornersFor,
    homeAvgCornersAgainst: homeDb.avgCornersAgainst,
    homeCornersWindow: homeDb.cornersWindowCount,
    awayAvgCornersFor: awayDb.avgCornersFor,
    awayAvgCornersAgainst: awayDb.avgCornersAgainst,
    awayCornersWindow: awayDb.cornersWindowCount,
    homeAvgFoulsCommitted: homeDb.avgFoulsCommitted,
    homeAvgFoulsDrawn: homeDb.avgFoulsDrawn,
    awayAvgFoulsCommitted: awayDb.avgFoulsCommitted,
    awayAvgFoulsDrawn: awayDb.avgFoulsDrawn,
    foulsSampleCount,
    leagueAvgHomeGoals: goalMeans.avgHomeGoals,
    leagueAvgAwayGoals: goalMeans.avgAwayGoals,
    leagueAvgHomeCorners: avgHomeCorners > 0 ? avgHomeCorners : undefined,
    leagueAvgAwayCorners: avgAwayCorners > 0 ? avgAwayCorners : undefined,
    homeAdvantageGoalsDelta,
    homeAdvantageCornersDelta,
    shadowVenueRatings,
    expectedShotsHome,
    expectedShotsAway,
    expectedSotHome,
    expectedSotAway,
    shotsEligible,
    homeShotsForRatio: homeDb.shotsForRating,
    homeShotsAgainstRatio: homeDb.shotsAgainstRating,
    awayShotsForRatio: awayDb.shotsForRating,
    awayShotsAgainstRatio: awayDb.shotsAgainstRating,
    homeSotForRatio: homeDb.sotForRating,
    homeSotAgainstRatio: homeDb.sotAgainstRating,
    awaySotForRatio: awayDb.sotForRating,
    awaySotAgainstRatio: awayDb.sotAgainstRating,
    homeShotsSampleCount: homeDb.shotsSampleCount,
    awayShotsSampleCount: awayDb.shotsSampleCount,
  };
}

export function buildFixtureContextFromStats(
  fixture: Fixture,
  stats: FixtureStatisticalContext
): FixtureContext {
  return {
    fixtureId: fixture.id,
    homeTeamName: displayName(fixture.homeTeam) || fixture.homeTeam.name,
    awayTeamName: displayName(fixture.awayTeam) || fixture.awayTeam.name,
    competitionCode: fixture.competition.code,
    competitionName: fixture.competition.name,
    kickoffTime: fixture.kickoffTime,
    homeAttackRating: fixture.homeTeam.attackRating ?? 1.0,
    homeDefenseRating: fixture.homeTeam.defenseRating ?? 1.0,
    awayAttackRating: fixture.awayTeam.attackRating ?? 1.0,
    awayDefenseRating: fixture.awayTeam.defenseRating ?? 1.0,
    home1HAttackRating: stats.home1HAttackRating,
    home1HDefenseRating: stats.home1HDefenseRating,
    away1HAttackRating: stats.away1HAttackRating,
    away1HDefenseRating: stats.away1HDefenseRating,
    home2HAttackRating: stats.home2HAttackRating,
    home2HDefenseRating: stats.home2HDefenseRating,
    away2HAttackRating: stats.away2HAttackRating,
    away2HDefenseRating: stats.away2HDefenseRating,
    homeCornerForRating: stats.homeCornerForRating,
    homeCornerAgainstRating: stats.homeCornerAgainstRating,
    awayCornerForRating: stats.awayCornerForRating,
    awayCornerAgainstRating: stats.awayCornerAgainstRating,
    homeCornerSampleCount: stats.homeCornerSampleCount,
    awayCornerSampleCount: stats.awayCornerSampleCount,
    homeCardForRating: stats.homeCardForRating,
    homeCardAgainstRating: stats.homeCardAgainstRating,
    awayCardForRating: stats.awayCardForRating,
    awayCardAgainstRating: stats.awayCardAgainstRating,
    homeCardSampleCount: stats.homeCardSampleCount,
    awayCardSampleCount: stats.awayCardSampleCount,
    homeXg: stats.homeXg,
    awayXg: stats.awayXg,
    expectedCornersHome: stats.expectedCornersHome,
    expectedCornersAway: stats.expectedCornersAway,
    expectedCards: stats.expectedCards,
    expectedCardsHome: stats.expectedCardsHome,
    expectedCardsAway: stats.expectedCardsAway,
    pairCardsMultiplier: stats.pairCardsMultiplier,
    h2hCardsAdjustedAvg: stats.h2hCardsAdjustedAvg,
    h2hCardsSameVenueCount: stats.h2hCardsSameVenueCount,
    h2hCardsSameVenueAvg: stats.h2hCardsSameVenueAvg,
    standingsPosGapCardsMultiplier: stats.standingsPosGapCardsMultiplier,
    standingsPosGap: stats.standingsPosGap,
    standingsContext: stats.standingsContext,
    rollingCardsBaseline: stats.rollingCardsBaseline,
    shadowRefereeMultiplier: stats.shadowRefereeMultiplier,
    shadowDataDerivedRivalry: stats.shadowDataDerivedRivalry,
    referee: fixture.referee || stats.referee,
    refereeAnnounced: stats.refereeAnnounced,
    refereeMatchCount: stats.refereeMatchCount,
    refereeShrunkRate: stats.refereeShrunkRate,
    refereeLeagueBaseline: stats.refereeLeagueBaseline,
    isDerby: stats.isDerby,
    derbyName: stats.derbyName,
    derbySource: stats.derbySource,
    leagueCapabilities: stats.leagueCapabilities,
    uncertaintyScore: stats.uncertaintyScore as any,
    dataCoverageScore: stats.dataCoverageScore as any,
    sampleSizeMatches: stats.sampleSizeMatches,
    homeSampleMatches: stats.homeSampleMatches,
    awaySampleMatches: stats.awaySampleMatches,
    stateTags: stats.stateTags,
    lineupConfirmed: stats.lineupConfirmed,
    verifiedOdds: fixture.verifiedOdds || stats.verifiedOdds,
    insufficientData: stats.insufficientData || fixture.insufficientData,
    hasRealTeamStrength: stats.hasRealTeamStrength,
    noRecommendationReason: stats.noRecommendationReason,
    homeAvgScored: stats.homeAvgScored,
    homeAvgConceded: stats.homeAvgConceded,
    awayAvgScored: stats.awayAvgScored,
    awayAvgConceded: stats.awayAvgConceded,
    homeRecentTotals: stats.homeRecentTotals,
    awayRecentTotals: stats.awayRecentTotals,
    homeRecentGoals: stats.homeRecentGoals,
    awayRecentGoals: stats.awayRecentGoals,
    h2hMeetingsCount: stats.h2hMeetingsCount,
    h2hAvgTotalGoals: stats.h2hAvgTotalGoals,
    h2hCardsMeetingsCount: stats.h2hCardsMeetingsCount,
    h2hAvgTotalCards: stats.h2hAvgTotalCards,
    h2hCornersMeetingsCount: stats.h2hCornersMeetingsCount,
    h2hAvgTotalCorners: stats.h2hAvgTotalCorners,
    homeAvgYellowCards: stats.homeAvgYellowCards,
    homeAvgRedCards: stats.homeAvgRedCards,
    homeAvgCardsFor: stats.homeAvgCardsFor,
    homeAvgCardsAgainst: stats.homeAvgCardsAgainst,
    homeCardsWindow: stats.homeCardsWindow,
    awayAvgYellowCards: stats.awayAvgYellowCards,
    awayAvgRedCards: stats.awayAvgRedCards,
    awayAvgCardsFor: stats.awayAvgCardsFor,
    awayAvgCardsAgainst: stats.awayAvgCardsAgainst,
    awayCardsWindow: stats.awayCardsWindow,
    homeAvgCornersFor: stats.homeAvgCornersFor,
    homeAvgCornersAgainst: stats.homeAvgCornersAgainst,
    homeCornersWindow: stats.homeCornersWindow,
    awayAvgCornersFor: stats.awayAvgCornersFor,
    awayAvgCornersAgainst: stats.awayAvgCornersAgainst,
    awayCornersWindow: stats.awayCornersWindow,
    homeAvgFoulsCommitted: stats.homeAvgFoulsCommitted,
    homeAvgFoulsDrawn: stats.homeAvgFoulsDrawn,
    awayAvgFoulsCommitted: stats.awayAvgFoulsCommitted,
    awayAvgFoulsDrawn: stats.awayAvgFoulsDrawn,
    foulsSampleCount: stats.foulsSampleCount,
    halfTimeSampleCount: stats.halfTimeSampleCount,
    leagueAvgHomeGoals: stats.leagueAvgHomeGoals,
    leagueAvgAwayGoals: stats.leagueAvgAwayGoals,
    leagueAvgHomeCorners: stats.leagueAvgHomeCorners,
    leagueAvgAwayCorners: stats.leagueAvgAwayCorners,
    homeAdvantageGoalsDelta: stats.homeAdvantageGoalsDelta,
    homeAdvantageCornersDelta: stats.homeAdvantageCornersDelta,
    shadowVenueRatings: stats.shadowVenueRatings,
    expectedShotsHome: stats.expectedShotsHome,
    expectedShotsAway: stats.expectedShotsAway,
    expectedSotHome: stats.expectedSotHome,
    expectedSotAway: stats.expectedSotAway,
    shotsEligible: stats.shotsEligible,
    homeShotsForRatio: stats.homeShotsForRatio,
    homeShotsAgainstRatio: stats.homeShotsAgainstRatio,
    awayShotsForRatio: stats.awayShotsForRatio,
    awayShotsAgainstRatio: stats.awayShotsAgainstRatio,
    homeSotForRatio: stats.homeSotForRatio,
    homeSotAgainstRatio: stats.homeSotAgainstRatio,
    awaySotForRatio: stats.awaySotForRatio,
    awaySotAgainstRatio: stats.awaySotAgainstRatio,
    homeShotsSampleCount: stats.homeShotsSampleCount,
    awayShotsSampleCount: stats.awayShotsSampleCount,
  };
}
