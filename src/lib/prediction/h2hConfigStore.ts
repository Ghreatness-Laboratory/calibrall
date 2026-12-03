// CALIBRALL: H2H Calibrated Config & Per-League Shadow Switch Store
// Loads walk-forward fitted H2H weights & promotion decisions from h2hCalibratedConfig.json
// and manages per-league active model mode ('baseline' | 'h2h') in SQLite without auto-switching.

import h2hCalibratedConfigJson from './h2hCalibratedConfig.json';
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
  leagueMarketPromotions: Record<string, Record<string, H2HMarketEvaluationMetric>>;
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

const CONFIG = h2hCalibratedConfigJson as unknown as H2HCalibratedConfigFile;

export function getH2HCalibratedConfig(): H2HCalibratedConfigFile {
  return CONFIG;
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

/**
 * Checks whether the walk-forward held-out backtest promoted H2H for a given (league, market).
 * Checks exact marketCode first, then canonical market key / family mapping.
 */
export function isH2HPromotedForLeagueMarket(
  compCode?: string | null,
  marketCode?: string | null,
  family?: H2HMarketFamily | null
): boolean {
  const canon = getCanonicalLeagueKey(compCode);
  if (!canon) return false;
  const leaguePromos = CONFIG.leagueMarketPromotions?.[canon];
  if (!leaguePromos) return false;

  const code = (marketCode || '').toUpperCase();
  // Map specific market codes onto backtest evaluation keys
  let evalKey: string | null = null;
  if (code.startsWith('1X2_') || code.startsWith('DC_') || code.startsWith('DNB_') || code.startsWith('AH_') || code.startsWith('SECOND_HALF_')) {
    evalKey = 'result_1x2';
  } else if (code === 'BTTS_YES' || code === 'BTTS_NO') {
    evalKey = 'btts';
  } else if (code === 'TOTAL_GOALS_O15' || code === 'TOTAL_GOALS_U15') {
    evalKey = 'totals_o15';
  } else if (code === 'TOTAL_GOALS_O25' || code === 'TOTAL_GOALS_U25') {
    evalKey = 'totals_o25';
  } else if (code === 'TOTAL_GOALS_O35' || code === 'TOTAL_GOALS_U35') {
    evalKey = 'totals_o35';
  } else if (code.startsWith('CORNERS_') || code.startsWith('TEAM_CORNERS_') || code.startsWith('CORNER_HC_')) {
    evalKey = 'corners_o95';
  } else if (code.startsWith('CARDS_') || code.startsWith('TEAM_BOOKINGS_') || code.startsWith('BOOKING_')) {
    evalKey = 'cards_o45';
  } else if (family === 'goal_totals') {
    evalKey = 'totals_o25';
  } else if (family === 'btts') {
    evalKey = 'btts';
  } else if (family === 'corners') {
    evalKey = 'corners_o95';
  } else if (family === 'cards') {
    evalKey = 'cards_o45';
  } else if (family === 'result') {
    evalKey = 'result_1x2';
  }

  if (evalKey && leaguePromos[evalKey]) {
    return Boolean(leaguePromos[evalKey].promoted);
  }
  if (leaguePromos[code]) {
    return Boolean(leaguePromos[code].promoted);
  }
  // If league totals family has any promoted total line (e.g. o15 or o25), allow sibling goal_totals lines only if majority promoted
  if (family === 'goal_totals') {
    const totalKeys = ['totals_o15', 'totals_o25', 'totals_o35'].filter(k => leaguePromos[k]);
    if (totalKeys.length > 0) {
      const promotedCount = totalKeys.filter(k => leaguePromos[k].promoted).length;
      return promotedCount >= 2 || Boolean(leaguePromos['totals_o25']?.promoted);
    }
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
  const allLeagues = Object.keys(CONFIG.leagueResults || {});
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
