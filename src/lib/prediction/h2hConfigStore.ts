// CALIBRALL: H2H Calibrated Config & Per-League Shadow Switch Store
// Loads walk-forward fitted H2H weights & promotion decisions from h2hCalibratedConfig.json
// and manages per-league active model mode ('baseline' | 'h2h') in SQLite without auto-switching.

import h2hRuntimeConfigJson from './h2hRuntimeConfig.json';
import {
  DEFAULT_H2H_MIN_MEETINGS,
  H2HFamilyParams,
  H2HLeagueGroup,
  H2HMarketFamily,
} from './h2hEngine';
import { getCanonicalLeagueKey, getLeagueCapabilities } from './calibratedParams';
import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';

export type H2HLeagueMode = 'baseline' | 'h2h';

export interface H2HMarketEvaluationMetric {
  market: string;
  family: H2HMarketFamily;
  leagueGroup?: H2HLeagueGroup;
  samples: number;
  matchesWithMinH2H: number;
  baselineBrier: number;
  h2hBrier: number;
  brierImprovement: number;
  brierCi95Lower: number;
  brierCi95Upper: number;
  baselineLogLoss: number;
  h2hLogLoss: number;
  logLossImprovement: number;
  logLossCi95Lower: number;
  logLossCi95Upper: number;
  baselineEce: number;
  h2hEce: number;
  baselineSlope: number;
  h2hSlope: number;
  tierHitRates: Record<
    string,
    {
      nBaseline: number;
      hitRateBaseline: number | null;
      nH2H: number;
      hitRateH2H: number | null;
    }
  >;
  promoted: boolean;
  promotionReason: string;
}

export interface H2HCalibratedConfigFile {
  generatedAt: string;
  version: string;
  defaultMode: H2HLeagueMode;
  minMeetings: number;
  maxMeetings: number;
  lookbackYears: number;
  maxProbShiftCap: number;
  familyWeightsByGroup: Record<H2HLeagueGroup, Record<H2HMarketFamily, H2HFamilyParams>>;
  overallMarketSummary: Record<string, H2HMarketEvaluationMetric>;
  groupMarketPromotions?: Record<H2HLeagueGroup, Record<string, H2HMarketEvaluationMetric>>;
  leagueMarketPromotions: Record<string, Record<string, H2HMarketEvaluationMetric>>;
  rerank?: {
    maxProbDrop: number;
    minLiftGainForLowerProb: number;
    allowLowerProbFromH2HSupportOnly?: boolean;
  };
  leagueResults: Record<
    string,
    {
      competitionCode: string;
      leagueGroup: H2HLeagueGroup;
      heldOutMatches: number;
      promotedMarkets: string[];
      keptBaselineMarkets: string[];
      markets: Record<string, H2HMarketEvaluationMetric>;
    }
  >;
}

export interface H2HRuntimeConfigFile {
  generatedAt: string;
  version: string;
  defaultMode: H2HLeagueMode;
  minMeetings: number;
  maxMeetings: number;
  lookbackYears: number;
  maxProbShiftCap: number;
  familyWeightsByGroup: Record<H2HLeagueGroup, Record<H2HMarketFamily, H2HFamilyParams>>;
  promotedGroupMarkets?: Record<string, Record<string, boolean>>;
  promotedLeagueMarkets?: Record<string, Record<string, boolean>>;
  leagueCodes?: string[];
  rerank?: {
    maxProbDrop: number;
    minLiftGainForLowerProb: number;
    allowLowerProbFromH2HSupportOnly?: boolean;
  };
}

const CONFIG = h2hRuntimeConfigJson as unknown as H2HRuntimeConfigFile;

export function getH2HCalibratedConfig(): H2HRuntimeConfigFile {
  return CONFIG;
}

export function getH2HRerankConfig(): {
  maxProbDrop: number;
  minLiftGainForLowerProb: number;
  allowLowerProbFromH2HSupportOnly: boolean;
} {
  return {
    maxProbDrop: CONFIG.rerank?.maxProbDrop ?? 0.03,
    minLiftGainForLowerProb: CONFIG.rerank?.minLiftGainForLowerProb ?? 0.08,
    allowLowerProbFromH2HSupportOnly: CONFIG.rerank?.allowLowerProbFromH2HSupportOnly ?? false,
  };
}

export function getH2HFamilyParams(
  compCode?: string | null,
  family?: H2HMarketFamily | null
): H2HFamilyParams {
  const grp = getLeagueCapabilities(compCode).leagueGroup as H2HLeagueGroup;
  const f: H2HMarketFamily = family || 'goal_totals';
  const groupParams = CONFIG.familyWeightsByGroup?.[grp]?.[f];
  if (groupParams) return groupParams;
  return {
    kappa: 6,
    weight: 0,
    maxProbShift: CONFIG.maxProbShiftCap ?? 0.14,
    conflictPenaltyScale: 0.35,
    minMeetings: CONFIG.minMeetings ?? DEFAULT_H2H_MIN_MEETINGS,
  };
}

function mapCardsCodeToEvalKey(code: string): string | null {
  if (code === 'CARDS_O25') return 'cards_o25';
  if (code === 'CARDS_O35') return 'cards_o35';
  if (code === 'CARDS_O45') return 'cards_o45';
  if (code === 'CARDS_O55') return 'cards_o55';
  if (code === 'CARDS_O65') return 'cards_o65';
  return null;
}

/**
 * Checks whether the walk-forward held-out backtest promoted H2H for a given (league, market).
 * Strictly applies H2H adjustments ONLY to promoted cards-over lines in promoted groups where fitted weight > 0.
 */
export function isH2HPromotedForLeagueMarket(
  compCode?: string | null,
  marketCode?: string | null,
  family?: H2HMarketFamily | null
): boolean {
  const canon = getCanonicalLeagueKey(compCode);
  if (!canon) return false;
  const caps = getLeagueCapabilities(canon);
  const grp = caps.leagueGroup as H2HLeagueGroup;
  const code = (marketCode || '').toUpperCase();

  // Disabled under cards markets and team/booking-point variants remain inactive
  if (code.startsWith('CARDS_U') || code.startsWith('TEAM_BOOKINGS_') || code.startsWith('BOOKING_')) {
    return false;
  }

  // Only cards over markets passed walk-forward validation (results, goal totals, BTTS, corners did not)
  const isCardsCode = code.startsWith('CARDS_O');
  if (!isCardsCode && family !== 'cards') {
    return false;
  }
  if (!caps.hasCards) return false;

  const cardsParams = getH2HFamilyParams(canon, 'cards');
  if (!cardsParams || cardsParams.weight <= 0) return false;

  const evalKey = isCardsCode ? mapCardsCodeToEvalKey(code) : 'cards_o45';
  if (!evalKey) return false;

  const groupPromos = CONFIG.promotedGroupMarkets?.[grp];
  if (groupPromos && evalKey in groupPromos) {
    return Boolean(groupPromos[evalKey]);
  }

  // Fallback when groupMarketPromotions hasn't been populated yet: require global + league promotion
  const leaguePromos = CONFIG.promotedLeagueMarkets?.[canon];
  if (leaguePromos && evalKey in leaguePromos) {
    return Boolean(leaguePromos[evalKey]);
  }
  return false;
}

/**
 * Reads per-league H2H mode from SQLite (`h2h_league_settings`).
 * Always defaults to `'baseline'` (shadow mode; never auto-switched).
 */
export function getLeagueH2HModeSync(compCode?: string | null): H2HLeagueMode {
  const canon = getCanonicalLeagueKey(compCode);
  if (!canon) return 'baseline';
  if (typeof window !== 'undefined' || isProductionRuntime()) {
    return 'baseline';
  }
  try {
    const db = getLocalDatabase();
    if (!db) return 'baseline';
    const row = db
      .prepare('SELECT mode FROM h2h_league_settings WHERE competition_code = ?')
      .get(canon) as { mode?: string } | undefined;
    if (row?.mode === 'h2h') return 'h2h';
    return 'baseline';
  } catch {
    return 'baseline';
  }
}

export function listAllLeagueH2HModesSync(): Record<string, { mode: H2HLeagueMode; updatedAt: string | null; updatedBy: string | null }> {
  const out: Record<string, { mode: H2HLeagueMode; updatedAt: string | null; updatedBy: string | null }> = {};
  const allLeagues = CONFIG.leagueCodes || [];
  for (const code of allLeagues) {
    out[code] = { mode: 'baseline', updatedAt: null, updatedBy: null };
  }
  if (typeof window !== 'undefined' || isProductionRuntime()) {
    return out;
  }
  try {
    const db = getLocalDatabase();
    if (!db) return out;
    const rows = db
      .prepare('SELECT competition_code, mode, updated_at, updated_by FROM h2h_league_settings')
      .all() as Array<{ competition_code: string; mode: string; updated_at: string; updated_by: string | null }>;
    for (const r of rows) {
      const canon = getCanonicalLeagueKey(r.competition_code);
      out[canon] = {
        mode: r.mode === 'h2h' ? 'h2h' : 'baseline',
        updatedAt: r.updated_at || null,
        updatedBy: r.updated_by || null,
      };
    }
  } catch {
    // ignore
  }
  return out;
}

export function setLeagueH2HModeSync(
  compCode: string,
  mode: H2HLeagueMode,
  updatedBy?: string | null
): { competitionCode: string; previousMode: H2HLeagueMode; mode: H2HLeagueMode; updatedAt: string } {
  const canon = getCanonicalLeagueKey(compCode);
  const previousMode = getLeagueH2HModeSync(canon);
  const now = new Date().toISOString();
  if (typeof window === 'undefined' && !isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      db.prepare(
        `INSERT INTO h2h_league_settings (competition_code, mode, updated_at, updated_by)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(competition_code) DO UPDATE SET
           mode = excluded.mode,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`
      ).run(canon, mode, now, updatedBy || null);
    }
  }
  return {
    competitionCode: canon,
    previousMode,
    mode,
    updatedAt: now,
  };
}
