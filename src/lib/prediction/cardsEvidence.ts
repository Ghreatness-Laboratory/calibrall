import type { Fixture, MarketPrediction, WrittenMatchExplanation } from '@/types';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';

export interface CardsSupportingStats {
  homeTeamName: string;
  awayTeamName: string;
  homeCardedCount: number | null;
  homeCardedSample: number;
  awayCardedCount: number | null;
  awayCardedSample: number;
  leagueBaseRate: number | null;
  leagueAvgCards: number | null;
  refereeName: string | null;
  refereeAnnounced: boolean;
  refereeAvgCardsPerGame: number | null;
  refereeMatchCount: number;
}

export function isCardsPickMarket(
  pick?: {
    marketCode?: string | null;
    optionType?: string | null;
    marketCategory?: string | null;
    marketFamily?: string | null;
  } | null
): boolean {
  if (!pick) return false;
  const code = String(pick.marketCode || '').toUpperCase();
  const optionType = String(pick.optionType || '').toLowerCase();
  const category = String(pick.marketCategory || '').toLowerCase();
  const family = String(pick.marketFamily || '').toLowerCase();

  if (category === 'bookings') return true;
  if (family === 'cards' || family === 'bookings') return true;
  if (
    optionType === 'bookings' ||
    optionType === 'team_bookings' ||
    optionType === 'booking_points'
  ) {
    return true;
  }
  return (
    code.startsWith('CARDS_') ||
    code.startsWith('TEAM_CARDS_') ||
    code.startsWith('BOOKING_')
  );
}

export function formatFormRateWithSample(hits: number, sample: number): string {
  if (!Number.isFinite(hits) || !Number.isFinite(sample) || sample <= 0) {
    return '—';
  }
  const n = Math.max(1, Math.round(sample));
  const x = Math.min(n, Math.max(0, Math.round(hits)));
  const pct = Math.round((x / n) * 100);
  return `${pct}% (${x}/${n})`;
}

export function formatVenueCardedFormLabel(params: {
  teamName: string;
  venue: 'home' | 'away';
  count: number | null | undefined;
  sample: number | null | undefined;
}): string | null {
  const { teamName, venue, count, sample } = params;
  if (
    count === null ||
    count === undefined ||
    !Number.isFinite(count) ||
    sample === null ||
    sample === undefined ||
    !Number.isFinite(sample) ||
    sample <= 0
  ) {
    return null;
  }
  const cleanTeam = cleanDisplayText(teamName) || (venue === 'home' ? 'Home' : 'Away');
  const n = Math.min(10, Math.max(1, Math.round(sample)));
  const x = Math.min(n, Math.max(0, Math.round(count)));
  if (n === 1) {
    return cleanDisplayText(`${cleanTeam}: carded in ${x} of 1 (${venue})`);
  }
  return cleanDisplayText(`${cleanTeam}: carded in ${x} of the last ${n} (${venue})`);
}

export function buildCardsSupportingStats(params: {
  homeTeamName: string;
  awayTeamName: string;
  homeVenueCardedCount?: number | null;
  homeVenueCardedSample?: number | null;
  awayVenueCardedCount?: number | null;
  awayVenueCardedSample?: number | null;
  leagueBaseRate?: number | null;
  leagueAvgCards?: number | null;
  referee?: string | null;
  refereeAnnounced?: boolean;
  refereeRawAvgCards?: number | null;
  refereeShrunkRate?: number | null;
  refereeMatchCount?: number | null;
}): CardsSupportingStats | null {
  const homeTeamName = cleanDisplayText(params.homeTeamName) || 'Home';
  const awayTeamName = cleanDisplayText(params.awayTeamName) || 'Away';

  const homeSampleRaw = params.homeVenueCardedSample;
  const awaySampleRaw = params.awayVenueCardedSample;
  const homeCardedSample =
    typeof homeSampleRaw === 'number' && Number.isFinite(homeSampleRaw) && homeSampleRaw > 0
      ? Math.min(10, Math.round(homeSampleRaw))
      : 0;
  const awayCardedSample =
    typeof awaySampleRaw === 'number' && Number.isFinite(awaySampleRaw) && awaySampleRaw > 0
      ? Math.min(10, Math.round(awaySampleRaw))
      : 0;

  const homeCardedCount =
    homeCardedSample > 0 &&
    typeof params.homeVenueCardedCount === 'number' &&
    Number.isFinite(params.homeVenueCardedCount)
      ? Math.min(homeCardedSample, Math.max(0, Math.round(params.homeVenueCardedCount)))
      : null;
  const awayCardedCount =
    awayCardedSample > 0 &&
    typeof params.awayVenueCardedCount === 'number' &&
    Number.isFinite(params.awayVenueCardedCount)
      ? Math.min(awayCardedSample, Math.max(0, Math.round(params.awayVenueCardedCount)))
      : null;

  const leagueBaseRate =
    typeof params.leagueBaseRate === 'number' &&
    Number.isFinite(params.leagueBaseRate) &&
    params.leagueBaseRate > 0 &&
    params.leagueBaseRate < 1
      ? Number(params.leagueBaseRate.toFixed(4))
      : null;

  const leagueAvgCards =
    typeof params.leagueAvgCards === 'number' &&
    Number.isFinite(params.leagueAvgCards) &&
    params.leagueAvgCards > 0
      ? Number(params.leagueAvgCards.toFixed(2))
      : null;

  const refereeName =
    params.refereeAnnounced && params.referee && cleanDisplayText(params.referee)
      ? cleanDisplayText(params.referee)
      : null;
  const refereeMatchCount =
    typeof params.refereeMatchCount === 'number' &&
    Number.isFinite(params.refereeMatchCount) &&
    params.refereeMatchCount > 0
      ? Math.round(params.refereeMatchCount)
      : 0;

  let refereeAvgCardsPerGame: number | null = null;
  if (refereeName && refereeMatchCount > 0) {
    if (
      typeof params.refereeRawAvgCards === 'number' &&
      Number.isFinite(params.refereeRawAvgCards) &&
      params.refereeRawAvgCards > 0
    ) {
      refereeAvgCardsPerGame = Number(params.refereeRawAvgCards.toFixed(2));
    } else if (
      params.refereeRawAvgCards === undefined &&
      typeof params.refereeShrunkRate === 'number' &&
      Number.isFinite(params.refereeShrunkRate) &&
      params.refereeShrunkRate > 0
    ) {
      refereeAvgCardsPerGame = Number(params.refereeShrunkRate.toFixed(2));
    }
  }

  const hasAnyItem =
    homeCardedCount !== null ||
    awayCardedCount !== null ||
    leagueBaseRate !== null ||
    refereeAvgCardsPerGame !== null;

  if (!hasAnyItem) {
    return null;
  }

  return {
    homeTeamName,
    awayTeamName,
    homeCardedCount,
    homeCardedSample,
    awayCardedCount,
    awayCardedSample,
    leagueBaseRate,
    leagueAvgCards,
    refereeName,
    refereeAnnounced: Boolean(params.refereeAnnounced && refereeName),
    refereeAvgCardsPerGame,
    refereeMatchCount,
  };
}

export function extractCardsSupportingStats(params: {
  prediction?: MarketPrediction | null;
  fixture?: Fixture | null;
  explanation?: WrittenMatchExplanation | null;
}): CardsSupportingStats | null {
  const { prediction, fixture, explanation } = params;
  const checkTarget = prediction || (explanation?.activePickMarketCode
    ? { marketCode: explanation.activePickMarketCode }
    : null);
  if (!isCardsPickMarket(checkTarget)) {
    return null;
  }

  const predCards = prediction?.evidence?.cardsEvidence as CardsSupportingStats | undefined;
  const reasoningCards = explanation?.reasoning?.cardsEvidence as CardsSupportingStats | undefined;
  const serverStats = fixture?.serverStats;
  const reasoning = explanation?.reasoning;
  const refEvidence = prediction?.evidence?.referee;

  const homeTeamName =
    predCards?.homeTeamName ||
    reasoningCards?.homeTeamName ||
    (fixture ? displayName(fixture.homeTeam) : '') ||
    (typeof reasoning?.homeTeam === 'string' ? reasoning.homeTeam : '') ||
    'Home';
  const awayTeamName =
    predCards?.awayTeamName ||
    reasoningCards?.awayTeamName ||
    (fixture ? displayName(fixture.awayTeam) : '') ||
    (typeof reasoning?.awayTeam === 'string' ? reasoning.awayTeam : '') ||
    'Away';

  const homeVenueCardedCount =
    predCards?.homeCardedCount ??
    reasoningCards?.homeCardedCount ??
    serverStats?.homeVenueCardedCount ??
    reasoning?.homeVenueCardedCount ??
    null;
  const homeVenueCardedSample =
    predCards?.homeCardedSample ??
    reasoningCards?.homeCardedSample ??
    serverStats?.homeVenueCardedSample ??
    reasoning?.homeVenueCardedSample ??
    0;

  const awayVenueCardedCount =
    predCards?.awayCardedCount ??
    reasoningCards?.awayCardedCount ??
    serverStats?.awayVenueCardedCount ??
    reasoning?.awayVenueCardedCount ??
    null;
  const awayVenueCardedSample =
    predCards?.awayCardedSample ??
    reasoningCards?.awayCardedSample ??
    serverStats?.awayVenueCardedSample ??
    reasoning?.awayVenueCardedSample ??
    0;

  const leagueBaseRate =
    predCards?.leagueBaseRate ??
    reasoningCards?.leagueBaseRate ??
    (typeof reasoning?.cardsLeagueBaseRate === 'number' ? reasoning.cardsLeagueBaseRate : null) ??
    (typeof prediction?.baselineProbability === 'number' &&
    prediction.baselineProbability > 0 &&
    prediction.baselineProbability < 1
      ? prediction.baselineProbability
      : typeof prediction?.competitionBaseRate === 'number' &&
        prediction.competitionBaseRate > 0 &&
        prediction.competitionBaseRate < 1
      ? prediction.competitionBaseRate
      : null);

  const leagueAvgCards =
    predCards?.leagueAvgCards ??
    reasoningCards?.leagueAvgCards ??
    serverStats?.rollingCardsBaseline?.avgTotalCards ??
    serverStats?.refereeLeagueBaseline ??
    (typeof reasoning?.refereeLeagueBaseline === 'number' ? reasoning.refereeLeagueBaseline : null) ??
    (typeof fixture?.competition?.avgCardsPerGame === 'number' && fixture.competition.avgCardsPerGame > 0
      ? fixture.competition.avgCardsPerGame
      : null);

  const refereeAnnounced = Boolean(
    predCards?.refereeAnnounced ??
      reasoningCards?.refereeAnnounced ??
      refEvidence?.announced ??
      serverStats?.refereeAnnounced ??
      Boolean(reasoning?.referee)
  );
  const referee =
    predCards?.refereeName ||
    reasoningCards?.refereeName ||
    refEvidence?.name ||
    serverStats?.referee ||
    fixture?.referee ||
    (typeof reasoning?.referee === 'string' ? reasoning.referee : null) ||
    null;
  const refereeMatchCount =
    predCards?.refereeMatchCount ??
    reasoningCards?.refereeMatchCount ??
    prediction?.evidence?.sampleSizes?.refereeMatches ??
    serverStats?.refereeMatchCount ??
    reasoning?.refereeMatchCount ??
    0;
  const refereeRawAvgCards =
    predCards?.refereeAvgCardsPerGame ??
    reasoningCards?.refereeAvgCardsPerGame ??
    refEvidence?.rawAvgCardsPerMatch ??
    serverStats?.refereeRawAvgCards ??
    reasoning?.refereeRawAvgCards ??
    null;

  return buildCardsSupportingStats({
    homeTeamName,
    awayTeamName,
    homeVenueCardedCount,
    homeVenueCardedSample,
    awayVenueCardedCount,
    awayVenueCardedSample,
    leagueBaseRate,
    leagueAvgCards,
    referee,
    refereeAnnounced,
    refereeRawAvgCards,
    refereeMatchCount,
  });
}
