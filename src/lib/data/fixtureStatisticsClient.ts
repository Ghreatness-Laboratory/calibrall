// CALIBRALL: Browser-Safe Football Fixture Statistics & Context Helpers
// Zero server/matchesStore/Supabase imports so client routes stay lightweight.

import {
  Competition,
  Fixture,
  StateTag,
  VerifiedMatchOdds,
  LeagueColumnCapabilities,
  FixtureContext,
} from '@/types';
import { cleanDisplayText, displayName } from '../utils/formatText';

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
  refereeRawAvgCards?: number | null;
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
  homeVenueCardedCount?: number;
  homeVenueCardedSample?: number;
  awayAvgYellowCards?: number | null;
  awayAvgRedCards?: number | null;
  awayAvgCardsFor?: number | null;
  awayAvgCardsAgainst?: number | null;
  awayCardsWindow?: number;
  awayVenueCardedCount?: number;
  awayVenueCardedSample?: number;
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
}

export function getFixtureStatistics(fixture: Fixture): FixtureStatisticalContext {
  if (fixture.serverStats) {
    return fixture.serverStats as FixtureStatisticalContext;
  }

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
    refereeRawAvgCards: stats.refereeRawAvgCards,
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
    homeVenueCardedCount: stats.homeVenueCardedCount,
    homeVenueCardedSample: stats.homeVenueCardedSample,
    awayAvgYellowCards: stats.awayAvgYellowCards,
    awayAvgRedCards: stats.awayAvgRedCards,
    awayAvgCardsFor: stats.awayAvgCardsFor,
    awayAvgCardsAgainst: stats.awayAvgCardsAgainst,
    awayCardsWindow: stats.awayCardsWindow,
    awayVenueCardedCount: stats.awayVenueCardedCount,
    awayVenueCardedSample: stats.awayVenueCardedSample,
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
  };
}
