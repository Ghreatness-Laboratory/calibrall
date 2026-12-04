// Sport Engine: Polymorphic architecture abstraction for Multi-Sport Intelligence
import { Sport, Competition, Fixture, MarketPrediction } from '@/types';
import { getCompetitionsFromDatabase } from '../data/canonicalCompetitions';
import { getFootballDataProvider } from '../data/provider';
import { getNBADataProvider } from '../data/nbaProvider';
import { BASKETBALL_COMPETITIONS } from '../basketball/readService';

export interface SportEngine {
  sport: Sport;
  name: string;
  defaultLeague: string;
  getCompetitions(): Promise<Competition[]>;
  getFixtures(params?: { competitionId?: string; status?: string; day?: string }): Promise<{
    fixtures: Fixture[];
    liveDataAvailable: boolean;
    lastUpdated: string;
    error?: string;
  }>;
  generatePredictions(fixture: Fixture): MarketPrediction[];
}

export class FootballSportEngine implements SportEngine {
  sport: Sport = 'football';
  name = 'Football';
  defaultLeague = 'ALL';

  async getCompetitions(): Promise<Competition[]> {
    const res = await getCompetitionsFromDatabase('football');
    return res.competitions;
  }

  async getFixtures(params?: { competitionId?: string; status?: string; day?: string }) {
    const provider = getFootballDataProvider();
    const result = await provider.getLiveFixtures(params);
    return {
      fixtures: result.fixtures,
      liveDataAvailable: result.liveDataAvailable,
      lastUpdated: result.lastUpdated,
      error: result.error,
    };
  }

  generatePredictions(_fixture: Fixture): MarketPrediction[] {
    return [];
  }
}

export class BasketballSportEngine implements SportEngine {
  sport: Sport = 'basketball';
  name = 'Basketball';
  defaultLeague = 'ALL';

  async getCompetitions(): Promise<Competition[]> {
    return Object.values(BASKETBALL_COMPETITIONS);
  }

  async getFixtures(params?: { competitionId?: string; status?: string; day?: string }) {
    const provider = getNBADataProvider();
    const result = await provider.getFixtures(params?.status, {
      competitionId: params?.competitionId,
      day: params?.day,
    });
    return {
      fixtures: result.fixtures,
      liveDataAvailable: result.liveDataAvailable,
      lastUpdated: result.lastUpdated,
      error: result.error,
    };
  }

  generatePredictions(_fixture: Fixture): MarketPrediction[] {
    return [];
  }
}

const footballEngine = new FootballSportEngine();
const basketballEngine = new BasketballSportEngine();

export function getSportEngine(sport: Sport): SportEngine {
  if (sport === 'basketball') {
    return basketballEngine;
  }
  return footballEngine;
}
