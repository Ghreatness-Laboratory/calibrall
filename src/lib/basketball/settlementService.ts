// CALIBRALL: Separate Basketball Pre-Tipoff Recording & Settlement Ledger
// Strictly uses bb_picks and bb_settlements (sport = 'basketball').
// NEVER mixes basketball picks, Brier scores, Log Loss, or ROI with football.
// Settlement rules:
//   - Only pre-tipoff picks recorded while game.status === 'SCHEDULED' and kickoff_utc > now (immutable hash)
//   - Marked PENDING until game reaches FINISHED (or POSTPONED/CANCELED -> VOID)
//   - Exact integer line hit (actual === line) -> PUSH (0 Brier/LogLoss penalty)
//   - H1 markets settle strictly from real h1_home / h1_away (never estimated; remains PENDING if missing, or VOID >72h post-game)

import crypto from 'crypto';
import {
  supabase,
  isSupabaseConfigured,
  assertPersistenceConfigured,
} from '@/lib/supabase/client';
import { fetchAllRows, chunkArray } from '@/lib/supabase/pagination';
import {
  BasketballLeague,
  BasketballMarketCategory,
  BasketballMarketCode,
  BASKETBALL_CATEGORY_LABELS,
} from './markets';
import { StoredBbGame } from './store';
import {
  BasketballGameEvaluation,
  BasketballPickCandidate,
  BASKETBALL_MODEL_VERSION,
} from './picker';
import { generateBasketballExplanation } from '@/lib/prediction/explanationGenerator';
import { resolveBasketballMarketLabelAndScope } from '@/lib/prediction/marketCatalog';
import { formatBinRange, cleanDisplayText } from '@/lib/utils/formatText';
import type { CalibrationBucket, Fixture, WrittenMatchAlternate } from '@/types';

export interface BasketballForwardLeagueBreakdown {
  league: BasketballLeague;
  totalPicks: number;
  gradedCount: number;
  won: number;
  lost: number;
  pushed: number;
  voided: number;
  hitRate: number | null;
  brierScore: number | null;
  logLoss: number | null;
}

export interface BasketballForwardMarketBreakdown {
  marketCategory: BasketballMarketCategory;
  totalPicks: number;
  gradedCount: number;
  won: number;
  lost: number;
  pushed: number;
  voided: number;
  hitRate: number | null;
  brierScore: number | null;
  logLoss: number | null;
}

export interface BasketballForwardSummary {
  sport: 'basketball';
  totalPicks: number;
  settledCount: number;
  settledTodayCount: number;
  pendingCount: number;
  wonCount: number;
  lostCount: number;
  pushCount: number;
  voidCount: number;
  hitRate: number | null;
  brierScore: number | null;
  logLoss: number | null;
  pricedTotalCount: number;
  pricedSettledCount: number;
  yieldRoi: number | null;
  calibrationBuckets: CalibrationBucket[];
  byLeague: BasketballForwardLeagueBreakdown[];
  byMarketCategory: BasketballForwardMarketBreakdown[];
}

export interface BasketballForwardPickRow {
  id: string;
  gameId: string;
  sport: 'basketball';
  league: BasketballLeague;
  season: string;
  matchLabel: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffUtc: string | null;
  recordedAt: string;
  modelVersion: string;
  calibratorVersion?: string | null;
  calibratorType?: string | null;
  marketCode: BasketballMarketCode;
  marketCategory: BasketballMarketCategory;
  marketLabel: string;
  selection: string;
  line: number;
  projectedMean: number | null;
  projectedStd: number | null;
  rawProbability: number | null;
  modelProbability: number;
  hasRealPrice: boolean;
  marketOdds: number | null;
  bookmakerName: string | null;
  oddsRecordedAt: string | null;
  impliedProbability: number | null;
  expectedValue: number | null;
  isModelLine: boolean;
  priceSource: string;
  confidenceTier: string;
  qualificationStatus: string;
  isTopPick: boolean;
  recordHash: string;
  evidenceLine: string;
  summary?: string;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  settlementStatus: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID';
  settledReason: string;
  actualValue: number | null;
  actualScore: string | null;
  brierError: number | null;
  logLoss: number | null;
  settledAt: string | null;
}

export interface BasketballForwardQueryFilters {
  league?: string;
  market?: string;
  tier?: string;
  result?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export interface BasketballForwardRecordResponse {
  summary: BasketballForwardSummary;
  items: BasketballForwardPickRow[];
  totalFiltered: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: {
    leagues: string[];
    markets: string[];
    tiers: string[];
  };
}

function isRealBasketballBookmaker(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s) return false;
  return !/model line|no market price|no price|probability only/i.test(s);
}

function computeCalibrationBucketsFromPoints(
  points: Array<{ p: number; outcome: number }>
): CalibrationBucket[] {
  if (points.length === 0) return [];
  const buckets: CalibrationBucket[] = [];
  for (let i = 0; i < 10; i++) {
    const low = i * 0.1;
    const high = (i + 1) * 0.1;
    const members = points.filter((pt) =>
      i === 9 ? pt.p >= low && pt.p <= high + 1e-9 : pt.p >= low && pt.p < high
    );
    if (members.length === 0) continue;
    const predMean = members.reduce((acc, m) => acc + m.p, 0) / members.length;
    const obsMean = members.reduce((acc, m) => acc + m.outcome, 0) / members.length;
    buckets.push({
      binRange: formatBinRange(low, high),
      binCenter: Number(((low + high) / 2).toFixed(2)),
      predictedProbMean: Number(predMean.toFixed(4)),
      observedFrequency: Number(obsMean.toFixed(4)),
      sampleCount: members.length,
    });
  }
  return buckets;
}

function buildBbCategoryLabel(cat: BasketballMarketCategory | string): string {
  return (
    BASKETBALL_CATEGORY_LABELS[cat as BasketballMarketCategory] ||
    cleanDisplayText(String(cat))
  );
}

export function computeBasketballPickHash(payload: {
  gameId: string;
  kickoffUtc?: string;
  recordedAt: string;
  modelVersion: string;
  marketCode: string;
  line: number;
  probability: number;
  marketOdds?: number | null;
}): string {
  const canonical = JSON.stringify({
    fixture: String(payload.gameId),
    market: String(payload.marketCode),
    line: Number(Number(payload.line).toFixed(4)),
    probability: Number(Math.max(0, Math.min(1, Number(payload.probability) || 0)).toFixed(6)),
    modelVersion: String(payload.modelVersion),
    createdAt: String(payload.recordedAt),
  });
  return '0x' + crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function makePickId(gameId: string, category: BasketballMarketCategory, side: string): string {
  return `bbp_${gameId}_${category}_${side}`;
}

/**
 * Records pre-tipoff diversified top picks strictly BEFORE scheduled kickoff.
 * Never overwrites an already-recorded immutable pick row.
 */
export async function recordPreTipoffBasketballPicks(params: {
  evaluations: BasketballGameEvaluation[];
  gamesById: Map<string, StoredBbGame>;
  nowMs?: number;
}): Promise<{ recordedCount: number; skippedExisting: number; skippedLiveOrStarted: number }> {
  assertPersistenceConfigured();
  if (!isSupabaseConfigured || !supabase) {
    return { recordedCount: 0, skippedExisting: 0, skippedLiveOrStarted: 0 };
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const candidatePicks: Array<{ ev: BasketballGameEvaluation; pick: BasketballPickCandidate; game: StoredBbGame; id: string }> = [];
  let skippedLiveOrStarted = 0;

  for (const ev of params.evaluations) {
    const pick = ev.topPick;
    if (
      !pick ||
      pick.tier === 'ABSTAIN' ||
      pick.isExperimental ||
      !pick.passedBaselineGate ||
      ev.needsHistory ||
      ev.isEarlySeason ||
      ev.projection?.isEarlySeason
    ) {
      continue;
    }

    const game = params.gamesById.get(ev.gameId);
    if (!game || game.status !== 'SCHEDULED') {
      skippedLiveOrStarted++;
      continue;
    }

    const kickoffStr = game.kickoff_utc || `${game.game_date}T23:59:59Z`;
    const kickoffMs = Date.parse(kickoffStr);
    if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) {
      skippedLiveOrStarted++;
      continue;
    }

    candidatePicks.push({
      id: makePickId(game.id, pick.marketCategory, pick.side),
      ev,
      pick,
      game,
    });
  }

  if (candidatePicks.length === 0) {
    return { recordedCount: 0, skippedExisting: 0, skippedLiveOrStarted };
  }

  // Query existing pick IDs in chunks so pre-tipoff rows remain strictly immutable
  const existingIds = new Set<string>();
  const candidateIds = candidatePicks.map((c) => c.id);
  for (const idChunk of chunkArray(candidateIds, 200)) {
    const { data } = await supabase
      .from('bb_picks')
      .select('id')
      .in('id', idChunk);
    if (Array.isArray(data)) {
      for (const row of data) {
        if (row?.id) existingIds.add(String(row.id));
      }
    }
  }

  const newEntries = candidatePicks.filter((c) => !existingIds.has(c.id));
  const skippedExisting = candidatePicks.length - newEntries.length;

  if (newEntries.length === 0) {
    return { recordedCount: 0, skippedExisting, skippedLiveOrStarted };
  }

  // Fetch team names for deterministic explanation templates when ev.writtenExplanation is absent
  const bbTeamNameMap = new Map<string, string>();
  const teamIdsNeeded = Array.from(new Set(newEntries.flatMap((e) => [e.game.home_id, e.game.away_id])));
  for (const chunk of chunkArray(teamIdsNeeded, 200)) {
    const { data: teamRows } = await supabase.from('bb_teams').select('id, name').in('id', chunk);
    for (const tr of teamRows || []) {
      bbTeamNameMap.set(String(tr.id), String(tr.name));
    }
  }

  const pickPayloads = newEntries.map(({ id, ev, pick, game }) => {
    const kickoffIso = game.kickoff_utc || `${game.game_date}T00:00:00Z`;
    const recordHash = computeBasketballPickHash({
      gameId: game.id,
      kickoffUtc: kickoffIso,
      recordedAt: nowIso,
      modelVersion: BASKETBALL_MODEL_VERSION,
      marketCode: pick.marketCode,
      line: pick.line,
      probability: pick.calibratedProbability,
      marketOdds: pick.marketOdds,
    });

    const homeLabel = bbTeamNameMap.get(game.home_id) || game.home_id;
    const awayLabel = bbTeamNameMap.get(game.away_id) || game.away_id;
    const stubFixture: Fixture = {
      id: game.id,
      providerId: game.id,
      providerName: game.source,
      fetchTime: nowIso,
      source: game.source,
      competitionId: `comp_${game.league.toLowerCase()}`,
      competition: {
        id: `comp_${game.league.toLowerCase()}`,
        code: game.league,
        name: game.league,
        country: game.league === 'EUROLEAGUE' ? 'Europe' : 'USA',
        emblemUrl: '',
        tier: 1,
        avgGoalsPerGame: 220,
        avgCornersPerGame: 0,
        avgCardsPerGame: 0,
        isActive: true,
      },
      seasonYear: game.season,
      sport: 'basketball',
      homeTeam: { id: game.home_id, name: homeLabel, shortName: homeLabel, tla: homeLabel.slice(0, 3).toUpperCase(), crestUrl: '' },
      awayTeam: { id: game.away_id, name: awayLabel, shortName: awayLabel, tla: awayLabel.slice(0, 3).toUpperCase(), crestUrl: '' },
      kickoffTime: kickoffIso,
      matchday: 1,
      status: game.status as any,
      homeScore: game.home_pts,
      awayScore: game.away_pts,
      dataFreshness: nowIso,
    };

    const expl = ev.writtenExplanation || generateBasketballExplanation({ fixture: stubFixture, evaluation: ev });

    const hasRealOdds = Boolean(
      !pick.isModelLine &&
        typeof pick.marketOdds === 'number' &&
        pick.marketOdds > 1.0 &&
        isRealBasketballBookmaker(pick.bookmakerName || pick.priceSource) &&
        pick.oddsRecordedAt
    );

    return {
      id,
      game_id: game.id,
      sport: 'basketball',
      league: game.league,
      season: game.season,
      market_code: pick.marketCode,
      market_category: pick.marketCategory,
      selection: pick.selection,
      line: pick.line,
      projected_mean: pick.projectedMean,
      projected_std: pick.projectedStd,
      raw_probability: pick.rawProbability,
      model_probability: pick.calibratedProbability,
      market_odds: hasRealOdds ? pick.marketOdds : null,
      bookmaker_name: hasRealOdds ? cleanDisplayText(String(pick.bookmakerName || pick.priceSource)) : null,
      odds_recorded_at: hasRealOdds ? String(pick.oddsRecordedAt) : null,
      implied_probability: hasRealOdds ? pick.impliedProbability : null,
      expected_value: hasRealOdds ? pick.expectedValue : null,
      model_version: BASKETBALL_MODEL_VERSION,
      model_confidence: pick.modelConfidence,
      confidence_tier: pick.tier,
      qualification_status: pick.qualificationStatus,
      is_top_pick: pick.isTopPick ? 1 : 0,
      is_model_line: hasRealOdds ? 0 : 1,
      price_source: hasRealOdds ? cleanDisplayText(String(pick.bookmakerName || pick.priceSource)) : 'Probability only, no market price',
      evidence_json: {
        evidenceLine: pick.evidenceLine,
        side: pick.side,
        passedBaselineGate: pick.passedBaselineGate,
        calibratorVersion: pick.calibratorVersion || null,
        calibratorType: pick.calibratorType || null,
        probIntervalPct: pick.probIntervalPct ?? null,
        intervalPts: pick.intervalPts ?? null,
        fairOdds: pick.fairOdds ?? null,
      },
      summary: expl.fullSummary,
      reasoning_json: JSON.stringify({
        ...(expl.reasoning || {}),
        _meta: {
          driverTiles: expl.driverTiles || [],
          marketBoard: expl.marketBoard || [],
          headlineSelectionReason: expl.headlineSelectionReason || undefined,
          activePickMarketScope: expl.activePickMarketScope || undefined,
          calibratorVersion: pick.calibratorVersion || null,
          calibratorType: pick.calibratorType || null,
        },
      }),
      alternates_json: JSON.stringify(expl.alternates || []),
      record_hash: recordHash,
      recorded_at: nowIso,
      kickoff_utc: kickoffIso,
    };
  });

  const settlementPayloads = newEntries.map(({ id, game }) => ({
    id: `bbs_${id}`,
    pick_id: id,
    game_id: game.id,
    sport: 'basketball',
    settlement_status: 'PENDING',
    actual_value: null,
    actual_score: null,
    brier_error: null,
    log_loss: null,
    settled_at: null,
    updated_at: nowIso,
  }));

  let recordedCount = 0;
  for (const chunk of chunkArray(pickPayloads, 200)) {
    const { error } = await supabase.from('bb_picks').upsert(chunk, { onConflict: 'id' });
    if (error) {
      throw new Error(`Failed recording bb_picks: ${error.message}`);
    }
    recordedCount += chunk.length;
  }

  for (const chunk of chunkArray(settlementPayloads, 200)) {
    const { error } = await supabase.from('bb_settlements').upsert(chunk, { onConflict: 'pick_id' });
    if (error) {
      throw new Error(`Failed recording bb_settlements: ${error.message}`);
    }
  }

  return { recordedCount, skippedExisting, skippedLiveOrStarted };
}

export function evaluateBasketballSettlementOutcome(params: {
  marketCode: BasketballMarketCode | string;
  marketCategory: BasketballMarketCategory | string;
  line: number;
  calibratedProbability: number;
  game: Pick<
    StoredBbGame,
    'status' | 'home_pts' | 'away_pts' | 'h1_home' | 'h1_away' | 'game_date' | 'kickoff_utc'
  >;
  nowMs?: number;
}): {
  settlementStatus: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID';
  actualValue: number | null;
  actualScore: string | null;
  brierError: number | null;
  logLoss: number | null;
} {
  const { marketCode, marketCategory, line, calibratedProbability, game } = params;
  const nowMs = params.nowMs ?? Date.now();

  if (game.status === 'POSTPONED' || game.status === 'CANCELED') {
    return {
      settlementStatus: 'VOID',
      actualValue: null,
      actualScore: game.status,
      brierError: null,
      logLoss: null,
    };
  }

  if (game.status !== 'FINISHED') {
    return {
      settlementStatus: 'PENDING',
      actualValue: null,
      actualScore: null,
      brierError: null,
      logLoss: null,
    };
  }

  const hPts = game.home_pts !== null && game.home_pts !== undefined ? Number(game.home_pts) : null;
  const aPts = game.away_pts !== null && game.away_pts !== undefined ? Number(game.away_pts) : null;
  const h1H = game.h1_home !== null && game.h1_home !== undefined ? Number(game.h1_home) : null;
  const h1A = game.h1_away !== null && game.h1_away !== undefined ? Number(game.h1_away) : null;

  let actualValue: number | null = null;
  let actualScore: string | null = hPts !== null && aPts !== null ? `${hPts} - ${aPts}` : null;

  if (marketCategory === 'moneyline') {
    if (hPts !== null && aPts !== null) {
      const margin = hPts - aPts;
      if (margin === 0) {
        return { settlementStatus: 'PUSH', actualValue: 0, actualScore, brierError: null, logLoss: null };
      }
      const isAway = String(marketCode).includes('AWAY');
      const won = isAway ? margin < 0 : margin > 0;
      const outcome = won ? 1 : 0;
      const p = Math.max(0.001, Math.min(0.999, Number(calibratedProbability) || 0.5));
      return {
        settlementStatus: won ? 'WON' : 'LOST',
        actualValue: margin,
        actualScore,
        brierError: Math.round(Math.pow(p - outcome, 2) * 10000) / 10000,
        logLoss: Math.round(-(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p)) * 10000) / 10000,
      };
    }
  } else if (marketCategory === 'spread') {
    if (hPts !== null && aPts !== null) {
      const isAway = String(marketCode).includes('AWAY');
      const teamMargin = isAway ? aPts - hPts : hPts - aPts;
      const adjusted = teamMargin + line;
      if (Math.abs(adjusted) < 1e-6) {
        return { settlementStatus: 'PUSH', actualValue: teamMargin, actualScore, brierError: null, logLoss: null };
      }
      const won = adjusted > 0;
      const outcome = won ? 1 : 0;
      const p = Math.max(0.001, Math.min(0.999, Number(calibratedProbability) || 0.5));
      return {
        settlementStatus: won ? 'WON' : 'LOST',
        actualValue: teamMargin,
        actualScore,
        brierError: Math.round(Math.pow(p - outcome, 2) * 10000) / 10000,
        logLoss: Math.round(-(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p)) * 10000) / 10000,
      };
    }
  } else if (marketCategory === 'h1_moneyline') {
    if (h1H !== null && h1A !== null) {
      actualScore = `1H ${h1H} - ${h1A} (FT ${hPts ?? '?'} - ${aPts ?? '?'})`;
      const margin = h1H - h1A;
      if (margin === 0) {
        return { settlementStatus: 'PUSH', actualValue: 0, actualScore, brierError: null, logLoss: null };
      }
      const isAway = String(marketCode).includes('AWAY');
      const won = isAway ? margin < 0 : margin > 0;
      const outcome = won ? 1 : 0;
      const p = Math.max(0.001, Math.min(0.999, Number(calibratedProbability) || 0.5));
      return {
        settlementStatus: won ? 'WON' : 'LOST',
        actualValue: margin,
        actualScore,
        brierError: Math.round(Math.pow(p - outcome, 2) * 10000) / 10000,
        logLoss: Math.round(-(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p)) * 10000) / 10000,
      };
    }
  } else if (marketCategory === 'h1_spread') {
    if (h1H !== null && h1A !== null) {
      actualScore = `1H ${h1H} - ${h1A} (FT ${hPts ?? '?'} - ${aPts ?? '?'})`;
      const isAway = String(marketCode).includes('AWAY');
      const teamMargin = isAway ? h1A - h1H : h1H - h1A;
      const adjusted = teamMargin + line;
      if (Math.abs(adjusted) < 1e-6) {
        return { settlementStatus: 'PUSH', actualValue: teamMargin, actualScore, brierError: null, logLoss: null };
      }
      const won = adjusted > 0;
      const outcome = won ? 1 : 0;
      const p = Math.max(0.001, Math.min(0.999, Number(calibratedProbability) || 0.5));
      return {
        settlementStatus: won ? 'WON' : 'LOST',
        actualValue: teamMargin,
        actualScore,
        brierError: Math.round(Math.pow(p - outcome, 2) * 10000) / 10000,
        logLoss: Math.round(-(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p)) * 10000) / 10000,
      };
    }
  } else if (marketCategory === 'game_total') {
    if (hPts !== null && aPts !== null) actualValue = hPts + aPts;
  } else if (marketCategory === 'home_total') {
    if (hPts !== null) actualValue = hPts;
  } else if (marketCategory === 'away_total') {
    if (aPts !== null) actualValue = aPts;
  } else if (marketCategory === 'h1_game_total') {
    if (h1H !== null && h1A !== null) {
      actualValue = h1H + h1A;
      actualScore = `1H ${h1H} - ${h1A} (FT ${hPts ?? '?'} - ${aPts ?? '?'})`;
    }
  } else if (marketCategory === 'h1_team_total') {
    const isAwaySide = String(marketCode).includes('AWAY');
    if (isAwaySide && h1A !== null) {
      actualValue = h1A;
      actualScore = `1H ${h1H ?? '?'} - ${h1A} (FT ${hPts ?? '?'} - ${aPts ?? '?'})`;
    } else if (!isAwaySide && h1H !== null) {
      actualValue = h1H;
      actualScore = `1H ${h1H} - ${h1A ?? '?'} (FT ${hPts ?? '?'} - ${aPts ?? '?'})`;
    }
  }

  // Never estimate missing half scores! Stay PENDING briefly in case scoreboard linescores lag, or VOID if >72h stale.
  if (actualValue === null || !Number.isFinite(actualValue)) {
    const gameMs = Date.parse(game.kickoff_utc || `${game.game_date}T23:59:59Z`);
    if (Number.isFinite(gameMs) && nowMs - gameMs > 72 * 3600_000) {
      return {
        settlementStatus: 'VOID',
        actualValue: null,
        actualScore: actualScore || 'Missing official period breakdown',
        brierError: null,
        logLoss: null,
      };
    }
    return {
      settlementStatus: 'PENDING',
      actualValue: null,
      actualScore,
      brierError: null,
      logLoss: null,
    };
  }

  // Exact integer line hit -> PUSH
  if (Math.abs(actualValue - line) < 1e-6) {
    return {
      settlementStatus: 'PUSH',
      actualValue,
      actualScore,
      brierError: null,
      logLoss: null,
    };
  }

  const isOver = String(marketCode).endsWith('_OVER');
  const won = isOver ? actualValue > line : actualValue < line;
  const outcome = won ? 1 : 0;
  const p = Math.max(0.001, Math.min(0.999, Number(calibratedProbability) || 0.5));
  const brierError = Math.round(Math.pow(p - outcome, 2) * 10000) / 10000;
  const logLoss = Math.round(-(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p)) * 10000) / 10000;

  return {
    settlementStatus: won ? 'WON' : 'LOST',
    actualValue,
    actualScore,
    brierError,
    logLoss,
  };
}

/**
 * Settles all PENDING basketball picks whose games have finished or been postponed/canceled.
 */
export async function settlePendingBasketballPicks(): Promise<{
  checked: number;
  settledWon: number;
  settledLost: number;
  settledPush: number;
  settledVoid: number;
  stillPending: number;
}> {
  assertPersistenceConfigured();
  if (!isSupabaseConfigured || !supabase) {
    return { checked: 0, settledWon: 0, settledLost: 0, settledPush: 0, settledVoid: 0, stillPending: 0 };
  }

  const { data: pendingRows, error } = await fetchAllRows<any>((from, to) =>
    supabase
      .from('bb_settlements')
      .select('id, pick_id, game_id, settlement_status')
      .eq('settlement_status', 'PENDING')
      .order('id', { ascending: true })
      .range(from, to)
  );

  if (error || !Array.isArray(pendingRows) || pendingRows.length === 0) {
    return { checked: 0, settledWon: 0, settledLost: 0, settledPush: 0, settledVoid: 0, stillPending: 0 };
  }

  const pickIds = Array.from(new Set(pendingRows.map((r) => String(r.pick_id))));
  const gameIds = Array.from(new Set(pendingRows.map((r) => String(r.game_id))));

  const pickMap = new Map<string, any>();
  for (const chunk of chunkArray(pickIds, 200)) {
    const { data } = await supabase
      .from('bb_picks')
      .select('id, market_code, market_category, line, model_probability')
      .in('id', chunk);
    if (Array.isArray(data)) {
      for (const p of data) pickMap.set(String(p.id), p);
    }
  }

  const gameMap = new Map<string, StoredBbGame>();
  for (const chunk of chunkArray(gameIds, 200)) {
    const { data } = await supabase
      .from('bb_games')
      .select('id, status, home_pts, away_pts, h1_home, h1_away, game_date, kickoff_utc')
      .in('id', chunk);
    if (Array.isArray(data)) {
      for (const g of data) gameMap.set(String(g.id), g as StoredBbGame);
    }
  }

  const nowIso = new Date().toISOString();
  const updates: any[] = [];
  let settledWon = 0;
  let settledLost = 0;
  let settledPush = 0;
  let settledVoid = 0;
  let stillPending = 0;

  for (const row of pendingRows) {
    const pick = pickMap.get(String(row.pick_id));
    const game = gameMap.get(String(row.game_id));
    if (!pick || !game) {
      stillPending++;
      continue;
    }

    const grade = evaluateBasketballSettlementOutcome({
      marketCode: pick.market_code,
      marketCategory: pick.market_category,
      line: Number(pick.line),
      calibratedProbability: Number(pick.model_probability),
      game,
    });

    if (grade.settlementStatus === 'PENDING') {
      stillPending++;
      continue;
    }

    if (grade.settlementStatus === 'WON') settledWon++;
    else if (grade.settlementStatus === 'LOST') settledLost++;
    else if (grade.settlementStatus === 'PUSH') settledPush++;
    else if (grade.settlementStatus === 'VOID') settledVoid++;

    updates.push({
      id: row.id,
      pick_id: row.pick_id,
      game_id: row.game_id,
      sport: 'basketball',
      settlement_status: grade.settlementStatus,
      actual_value: grade.actualValue,
      actual_score: grade.actualScore,
      brier_error: grade.brierError,
      log_loss: grade.logLoss,
      settled_at: nowIso,
      updated_at: nowIso,
    });
  }

  for (const chunk of chunkArray(updates, 200)) {
    const { error: upErr } = await supabase.from('bb_settlements').upsert(chunk, { onConflict: 'pick_id' });
    if (upErr) {
      throw new Error(`Failed settling bb_settlements: ${upErr.message}`);
    }
  }

  return {
    checked: pendingRows.length,
    settledWon,
    settledLost,
    settledPush,
    settledVoid,
    stillPending,
  };
}

function buildSettledBasketballReason(
  status: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID',
  actualScore: string | null,
  actualValue: number | null,
  voidedReason: string | null
): string {
  if (status === 'PENDING') return 'Awaiting final';
  if (status === 'VOID') return cleanDisplayText(voidedReason || actualScore || 'Voided');
  const cleanScore = actualScore ? cleanDisplayText(actualScore) : null;
  if (cleanScore && actualValue !== null && Number.isFinite(actualValue)) {
    const scorePart = cleanScore.startsWith('1H') || cleanScore.startsWith('FT') ? cleanScore : `FT ${cleanScore}`;
    return `${scorePart}, ${actualValue} pts`;
  }
  if (cleanScore) {
    return cleanScore.startsWith('1H') || cleanScore.startsWith('FT') ? cleanScore : `FT ${cleanScore}`;
  }
  if (actualValue !== null && Number.isFinite(actualValue)) {
    return `${actualValue} pts`;
  }
  return status === 'PUSH' ? 'Push' : 'Settled';
}

function emptyBasketballSummary(): BasketballForwardSummary {
  return {
    sport: 'basketball',
    totalPicks: 0,
    settledCount: 0,
    settledTodayCount: 0,
    pendingCount: 0,
    wonCount: 0,
    lostCount: 0,
    pushCount: 0,
    voidCount: 0,
    hitRate: null,
    brierScore: null,
    logLoss: null,
    pricedTotalCount: 0,
    pricedSettledCount: 0,
    yieldRoi: null,
    calibrationBuckets: [],
    byLeague: [],
    byMarketCategory: [],
  };
}

function hydrateBasketballPickRows(
  picks: any[],
  settMap: Map<string, any>,
  gameMap: Map<string, any>,
  teamMap: Map<string, string>
): BasketballForwardPickRow[] {
  return picks
    .filter((p) => {
      const kMs = Date.parse(String(p.kickoff_utc || ''));
      const rMs = Date.parse(String(p.recorded_at || ''));
      if (!Number.isFinite(kMs) || !Number.isFinite(rMs)) return false;
      return rMs < kMs;
    })
    .map((p) => {
      const s = settMap.get(String(p.id));
      const g = gameMap.get(String(p.game_id));
      const homeName = g ? teamMap.get(String(g.home_id)) || String(g.home_id) : 'Home';
      const awayName = g ? teamMap.get(String(g.away_id)) || String(g.away_id) : 'Away';

      let evObj: any = {};
      try {
        evObj = typeof p.evidence_json === 'string' ? JSON.parse(p.evidence_json) : p.evidence_json || {};
      } catch {
        evObj = {};
      }
      let reasoningObj: Record<string, any> | undefined;
      try {
        if (p.reasoning_json) {
          reasoningObj = typeof p.reasoning_json === 'string' ? JSON.parse(p.reasoning_json) : p.reasoning_json;
        }
      } catch {
        reasoningObj = undefined;
      }
      let alternatesArr: WrittenMatchAlternate[] | undefined;
      try {
        if (p.alternates_json) {
          const parsedAlt = typeof p.alternates_json === 'string' ? JSON.parse(p.alternates_json) : p.alternates_json;
          if (Array.isArray(parsedAlt)) alternatesArr = parsedAlt;
        }
      } catch {
        alternatesArr = undefined;
      }

      const side =
        p.market_category === 'home_total'
          ? 'home'
          : p.market_category === 'away_total'
          ? 'away'
          : /home|1st half .*home/i.test(String(p.market_code || ''))
          ? 'home'
          : /away/i.test(String(p.market_code || ''))
          ? 'away'
          : 'game';
      const scopedBb = resolveBasketballMarketLabelAndScope({
        marketCode: String(p.market_code || ''),
        marketCategory: p.market_category as BasketballMarketCategory,
        side,
        rawSelection: String(p.selection || ''),
        line: Number(p.line),
        homeTeam: cleanDisplayText(homeName),
        awayTeam: cleanDisplayText(awayName),
      });

      const isModelLineFlag = Boolean(p.is_model_line === 1 || p.is_model_line === true);
      const rawOdds = p.market_odds !== null && p.market_odds !== undefined ? Number(p.market_odds) : null;
      const rawBookie = p.bookmaker_name ? String(p.bookmaker_name) : (!isModelLineFlag ? String(p.price_source || '') : '');
      const rawOddsTs = p.odds_recorded_at ? String(p.odds_recorded_at) : null;
      const hasRealPrice = Boolean(
        !isModelLineFlag &&
          rawOdds !== null &&
          Number.isFinite(rawOdds) &&
          rawOdds > 1.0 &&
          isRealBasketballBookmaker(rawBookie) &&
          rawOddsTs
      );

      const voidedReason = p.voided_reason ? String(p.voided_reason) : null;
      let settlementStatus = (s?.settlement_status || 'PENDING') as 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID';
      if (voidedReason && settlementStatus === 'PENDING') {
        settlementStatus = 'VOID';
      }

      const actualValue = s?.actual_value !== null && s?.actual_value !== undefined ? Number(s.actual_value) : null;
      const actualScore = s?.actual_score ? cleanDisplayText(String(s.actual_score)) : null;
      const modelProb = Number(p.model_probability);
      const modelVersion = String(p.model_version || BASKETBALL_MODEL_VERSION);
      const line = Number(p.line);
      const recordedAt = String(p.recorded_at || '');
      const recordHash =
        p.record_hash && String(p.record_hash).startsWith('0x')
          ? String(p.record_hash)
          : computeBasketballPickHash({
              gameId: String(p.game_id),
              recordedAt,
              modelVersion,
              marketCode: String(p.market_code),
              line,
              probability: modelProb,
            });

      return {
        id: String(p.id),
        gameId: String(p.game_id),
        sport: 'basketball',
        league: p.league as BasketballLeague,
        season: String(p.season),
        matchLabel: cleanDisplayText(`${homeName} vs ${awayName}`),
        homeTeamName: cleanDisplayText(homeName),
        awayTeamName: cleanDisplayText(awayName),
        kickoffUtc: p.kickoff_utc ? String(p.kickoff_utc) : null,
        recordedAt,
        modelVersion,
        calibratorVersion:
          (typeof evObj.calibratorVersion === 'string' && evObj.calibratorVersion) ||
          (typeof reasoningObj?._meta?.calibratorVersion === 'string' && reasoningObj._meta.calibratorVersion) ||
          null,
        calibratorType:
          (typeof evObj.calibratorType === 'string' && evObj.calibratorType) ||
          (typeof reasoningObj?._meta?.calibratorType === 'string' && reasoningObj._meta.calibratorType) ||
          null,
        marketCode: p.market_code as BasketballMarketCode,
        marketCategory: p.market_category as BasketballMarketCategory,
        marketLabel: buildBbCategoryLabel(p.market_category),
        selection: cleanDisplayText(scopedBb.selection || String(p.selection)),
        line,
        projectedMean: p.projected_mean !== null && p.projected_mean !== undefined ? Number(p.projected_mean) : null,
        projectedStd: p.projected_std !== null && p.projected_std !== undefined ? Number(p.projected_std) : null,
        rawProbability: p.raw_probability !== null && p.raw_probability !== undefined ? Number(p.raw_probability) : null,
        modelProbability: modelProb,
        hasRealPrice,
        marketOdds: hasRealPrice ? rawOdds : null,
        bookmakerName: hasRealPrice ? cleanDisplayText(rawBookie) : null,
        oddsRecordedAt: hasRealPrice ? rawOddsTs : null,
        impliedProbability: hasRealPrice && rawOdds ? Number((1 / rawOdds).toFixed(4)) : null,
        expectedValue:
          hasRealPrice && p.expected_value !== null && p.expected_value !== undefined
            ? Number(p.expected_value)
            : null,
        isModelLine: !hasRealPrice,
        priceSource: hasRealPrice ? cleanDisplayText(rawBookie) : 'No real price saved',
        confidenceTier: String(p.confidence_tier || 'MEDIUM'),
        qualificationStatus: String(p.qualification_status || ''),
        isTopPick: Boolean(p.is_top_pick === 1 || p.is_top_pick === true),
        recordHash,
        evidenceLine: String(evObj.evidenceLine || ''),
        summary: p.summary ? String(p.summary) : undefined,
        reasoning: reasoningObj,
        alternates: alternatesArr,
        settlementStatus,
        settledReason: buildSettledBasketballReason(settlementStatus, actualScore, actualValue, voidedReason),
        actualValue,
        actualScore,
        brierError: s?.brier_error !== null && s?.brier_error !== undefined ? Number(s.brier_error) : null,
        logLoss: s?.log_loss !== null && s?.log_loss !== undefined ? Number(s.log_loss) : null,
        settledAt: s?.settled_at ? String(s.settled_at) : null,
      };
    });
}

function summarizeBasketballRows(rows: BasketballForwardPickRow[], todayDateUtc: string): BasketballForwardSummary {
  if (rows.length === 0) return emptyBasketballSummary();

  let settledCount = 0;
  let settledTodayCount = 0;
  let pendingCount = 0;
  let wonCount = 0;
  let lostCount = 0;
  let pushCount = 0;
  let voidCount = 0;
  let brierSum = 0;
  let brierN = 0;
  let llSum = 0;
  let llN = 0;
  let pricedTotalCount = 0;
  let pricedSettledCount = 0;
  let pricedProfit = 0;
  const calPoints: Array<{ p: number; outcome: number }> = [];

  const leagueAgg = new Map<
    BasketballLeague,
    BasketballForwardLeagueBreakdown & { brierSum: number; llSum: number }
  >();
  const catAgg = new Map<
    BasketballMarketCategory,
    BasketballForwardMarketBreakdown & { brierSum: number; llSum: number }
  >();

  for (const row of rows) {
    if (row.hasRealPrice) pricedTotalCount++;

    const lRow = leagueAgg.get(row.league) || {
      league: row.league,
      totalPicks: 0,
      gradedCount: 0,
      won: 0,
      lost: 0,
      pushed: 0,
      voided: 0,
      hitRate: null,
      brierScore: null,
      logLoss: null,
      brierSum: 0,
      llSum: 0,
    };
    const cRow = catAgg.get(row.marketCategory) || {
      marketCategory: row.marketCategory,
      totalPicks: 0,
      gradedCount: 0,
      won: 0,
      lost: 0,
      pushed: 0,
      voided: 0,
      hitRate: null,
      brierScore: null,
      logLoss: null,
      brierSum: 0,
      llSum: 0,
    };

    lRow.totalPicks++;
    cRow.totalPicks++;

    const settledDay = (row.settledAt || row.kickoffUtc || '').slice(0, 10);
    if (row.settlementStatus === 'PENDING') {
      pendingCount++;
    } else if (row.settlementStatus === 'VOID') {
      voidCount++;
      lRow.voided++;
      cRow.voided++;
    } else if (row.settlementStatus === 'PUSH') {
      settledCount++;
      pushCount++;
      lRow.pushed++;
      cRow.pushed++;
      if (settledDay === todayDateUtc) settledTodayCount++;
      if (row.hasRealPrice && row.marketOdds) pricedSettledCount++;
    } else if (row.settlementStatus === 'WON' || row.settlementStatus === 'LOST') {
      settledCount++;
      if (settledDay === todayDateUtc) settledTodayCount++;
      const p = Math.max(0.001, Math.min(0.999, row.modelProbability));
      const outcome = row.settlementStatus === 'WON' ? 1 : 0;
      calPoints.push({ p, outcome });

      if (row.settlementStatus === 'WON') {
        wonCount++;
        lRow.won++;
        cRow.won++;
      } else {
        lostCount++;
        lRow.lost++;
        cRow.lost++;
      }
      lRow.gradedCount++;
      cRow.gradedCount++;

      const be = row.brierError !== null ? row.brierError : Math.pow(p - outcome, 2);
      const ll = row.logLoss !== null ? row.logLoss : -(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p));
      brierSum += be;
      brierN++;
      llSum += ll;
      llN++;
      lRow.brierSum += be;
      lRow.llSum += ll;
      cRow.brierSum += be;
      cRow.llSum += ll;

      if (row.hasRealPrice && row.marketOdds) {
        pricedSettledCount++;
        pricedProfit += row.settlementStatus === 'WON' ? row.marketOdds - 1 : -1;
      }
    }

    leagueAgg.set(row.league, lRow);
    catAgg.set(row.marketCategory, cRow);
  }

  const decisive = wonCount + lostCount;
  return {
    sport: 'basketball',
    totalPicks: rows.length,
    settledCount,
    settledTodayCount,
    pendingCount,
    wonCount,
    lostCount,
    pushCount,
    voidCount,
    hitRate: decisive > 0 ? Math.round((wonCount / decisive) * 10000) / 10000 : null,
    brierScore: brierN > 0 ? Math.round((brierSum / brierN) * 10000) / 10000 : null,
    logLoss: llN > 0 ? Math.round((llSum / llN) * 10000) / 10000 : null,
    pricedTotalCount,
    pricedSettledCount,
    yieldRoi: pricedSettledCount > 0 ? Math.round(((pricedProfit * 100) / pricedSettledCount) * 100) / 100 : null,
    calibrationBuckets: computeCalibrationBucketsFromPoints(calPoints),
    byLeague: Array.from(leagueAgg.values()).map((r) => ({
      league: r.league,
      totalPicks: r.totalPicks,
      gradedCount: r.gradedCount,
      won: r.won,
      lost: r.lost,
      pushed: r.pushed,
      voided: r.voided,
      hitRate: r.gradedCount > 0 ? Math.round((r.won / r.gradedCount) * 10000) / 10000 : null,
      brierScore: r.gradedCount > 0 ? Math.round((r.brierSum / r.gradedCount) * 10000) / 10000 : null,
      logLoss: r.gradedCount > 0 ? Math.round((r.llSum / r.gradedCount) * 10000) / 10000 : null,
    })),
    byMarketCategory: Array.from(catAgg.values()).map((r) => ({
      marketCategory: r.marketCategory,
      totalPicks: r.totalPicks,
      gradedCount: r.gradedCount,
      won: r.won,
      lost: r.lost,
      pushed: r.pushed,
      voided: r.voided,
      hitRate: r.gradedCount > 0 ? Math.round((r.won / r.gradedCount) * 10000) / 10000 : null,
      brierScore: r.gradedCount > 0 ? Math.round((r.brierSum / r.gradedCount) * 10000) / 10000 : null,
      logLoss: r.gradedCount > 0 ? Math.round((r.llSum / r.gradedCount) * 10000) / 10000 : null,
    })),
  };
}

async function fetchAllHydratedBasketballRows(): Promise<BasketballForwardPickRow[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const [{ data: picks }, { data: settlements }] = await Promise.all([
    fetchAllRows<any>((from, to) =>
      supabase
        .from('bb_picks')
        .select('*')
        .order('kickoff_utc', { ascending: false })
        .order('recorded_at', { ascending: false })
        .range(from, to)
    ),
    fetchAllRows<any>((from, to) =>
      supabase.from('bb_settlements').select('*').order('id', { ascending: true }).range(from, to)
    ),
  ]);

  if (!Array.isArray(picks) || picks.length === 0) return [];

  const settMap = new Map<string, any>();
  for (const s of settlements || []) settMap.set(String(s.pick_id), s);

  const gameIds = Array.from(new Set(picks.map((p: any) => String(p.game_id))));
  const gameMap = new Map<string, any>();
  const teamIds = new Set<string>();
  for (const chunk of chunkArray(gameIds, 200)) {
    const { data: games } = await supabase
      .from('bb_games')
      .select('id, home_id, away_id, game_date')
      .in('id', chunk);
    for (const g of games || []) {
      gameMap.set(String(g.id), g);
      teamIds.add(String(g.home_id));
      teamIds.add(String(g.away_id));
    }
  }

  const teamMap = new Map<string, string>();
  for (const chunk of chunkArray(Array.from(teamIds), 200)) {
    const { data: teams } = await supabase.from('bb_teams').select('id, name').in('id', chunk);
    for (const t of teams || []) teamMap.set(String(t.id), String(t.name));
  }

  const hydrated = hydrateBasketballPickRows(picks, settMap, gameMap, teamMap);
  hydrated.sort((a, b) => {
    const ka = Date.parse(a.kickoffUtc || a.recordedAt) || 0;
    const kb = Date.parse(b.kickoffUtc || b.recordedAt) || 0;
    if (kb !== ka) return kb - ka;
    return (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0);
  });
  return hydrated;
}

/**
 * Reads separate basketball forward ledger summary strictly from bb_picks + bb_settlements.
 */
export async function getBasketballForwardSummary(): Promise<BasketballForwardSummary> {
  try {
    const rows = await fetchAllHydratedBasketballRows();
    const todayUtc = new Date().toISOString().slice(0, 10);
    return summarizeBasketballRows(rows, todayUtc);
  } catch {
    return emptyBasketballSummary();
  }
}

export async function getBasketballForwardRecords(limit = 50): Promise<BasketballForwardPickRow[]> {
  try {
    const rows = await fetchAllHydratedBasketballRows();
    return rows.slice(0, limit);
  } catch {
    return [];
  }
}

export async function queryBasketballForwardRecords(
  filters: BasketballForwardQueryFilters = {}
): Promise<BasketballForwardRecordResponse> {
  const pageSize = Math.max(1, Math.min(50, Number(filters.pageSize) || 20));
  const requestedPage = Math.max(1, Number(filters.page) || 1);

  try {
    const allRows = await fetchAllHydratedBasketballRows();
    const todayUtc = new Date().toISOString().slice(0, 10);
    const summary = summarizeBasketballRows(allRows, todayUtc);

    const leagues = Array.from(new Set(allRows.map((r) => r.league))).sort();
    const markets = Array.from(new Set(allRows.map((r) => r.marketCategory))).sort();
    const tiers = Array.from(new Set(allRows.map((r) => r.confidenceTier))).sort();

    const filtered = allRows.filter((row) => {
      if (filters.league && filters.league !== 'ALL' && row.league !== filters.league) return false;
      if (filters.market && filters.market !== 'ALL' && row.marketCategory !== filters.market) return false;
      if (filters.tier && filters.tier !== 'ALL' && row.confidenceTier !== filters.tier) return false;
      if (filters.result && filters.result !== 'ALL' && row.settlementStatus !== filters.result) return false;

      const dateStr = (row.kickoffUtc || row.recordedAt || '').slice(0, 10);
      if (filters.dateFrom && dateStr && dateStr < filters.dateFrom) return false;
      if (filters.dateTo && dateStr && dateStr > filters.dateTo) return false;
      return true;
    });

    const totalFiltered = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return {
      summary,
      items,
      totalFiltered,
      page,
      pageSize,
      totalPages,
      filterOptions: { leagues, markets, tiers },
    };
  } catch {
    return {
      summary: emptyBasketballSummary(),
      items: [],
      totalFiltered: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      filterOptions: { leagues: [], markets: [], tiers: [] },
    };
  }
}
