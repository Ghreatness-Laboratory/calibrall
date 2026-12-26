// CALIBRALL: Server-Side Subscription Tier Resolution & Redaction
// Enforces tier boundaries strictly from server-verified Supabase session + profiles table.
// NEVER trusts client headers (x-calibrall-tier) or client cookies (calibrall_tier).

import { WrittenMatchExplanation } from '@/types';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_LOCKED_LABEL,
  FREE_PLAN_VISIBLE_LIMITS,
  FREE_VISIBLE_DIVISOR,
  FREE_VISIBLE_MAX,
  FREE_VISIBLE_MIN,
  UPGRADE_TO_SEE_ALL_LABEL,
  getFreeVisibleCount,
  getMarketFinderTierPolicy,
  hasPlanFeature,
  type MarketFinderTierId,
  type MarketFinderTierPolicy,
} from '@/lib/tiers';
import {
  getServerAuthSession,
  type ServerAuthSession,
  type AccountTier,
} from '@/lib/supabase/serverAuth';

export type ResolvedUserTier = AccountTier;
export {
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_LOCKED_LABEL,
  FREE_PLAN_VISIBLE_LIMITS,
  FREE_VISIBLE_DIVISOR,
  FREE_VISIBLE_MAX,
  FREE_VISIBLE_MIN,
  UPGRADE_TO_SEE_ALL_LABEL,
  getFreeVisibleCount,
};

export function isUnlockedTier(
  tier: ResolvedUserTier | string | null | undefined,
  isAdmin = false
): boolean {
  if (isAdmin) return true;
  return hasPlanFeature(tier, 'allFixturesPredictions', false);
}

export function resolveTierFromSession(
  session: ServerAuthSession | null | undefined
): ResolvedUserTier {
  if (!session) return 'free';
  if (session.isAdmin) return 'premium';
  return session.effectiveTier;
}

export function resolveMarketFinderPolicyFromSession(
  session: ServerAuthSession | null | undefined
): MarketFinderTierPolicy {
  if (!session) {
    return getMarketFinderTierPolicy('free', false);
  }
  if (session.isAdmin) {
    return getMarketFinderTierPolicy('premium', true);
  }
  return getMarketFinderTierPolicy(session.effectiveTier as MarketFinderTierId, false);
}

export async function resolveRequestTier(request: Request): Promise<ResolvedUserTier> {
  const session = await getServerAuthSession(request);
  return resolveTierFromSession(session);
}

export function redactExplanationForTier(
  explanation: WrittenMatchExplanation | undefined,
  tier: ResolvedUserTier,
  summaryIndex: number,
  isAdmin = false
): WrittenMatchExplanation | undefined {
  if (!explanation) return undefined;

  if (isUnlockedTier(tier, isAdmin)) {
    return {
      ...explanation,
      tierLocked: false,
      dailySummaryLimitReached: false,
    };
  }

  const withinDailyCap = summaryIndex < FREE_DAILY_SUMMARY_LIMIT;
  return {
    oneLineSummary: withinDailyCap
      ? cleanDisplayText(explanation.oneLineSummary)
      : FREE_LOCKED_LABEL,
    fullSummary: '',
    driverTiles: [],
    headlineSelectionReason: explanation.headlineSelectionReason,
    activePickMarketCode: explanation.activePickMarketCode,
    activePickMarketScope: explanation.activePickMarketScope,
    activePickSelection: explanation.activePickSelection,
    activePickProbability: explanation.activePickProbability,
    activePickTier: explanation.activePickTier,
    reasoning: {},
    alternates: [],
    marketBoard: [],
    generatedAt: explanation.generatedAt,
    confidenceTier: explanation.confidenceTier,
    confidenceReason: explanation.confidenceReason,
    rawProbability: explanation.rawProbability,
    calibratedProbability: explanation.calibratedProbability,
    validationPassed: explanation.validationPassed,
    validationIssues: explanation.validationIssues,
    fallbackApplied: explanation.fallbackApplied,
    tierLocked: true,
    dailySummaryLimitReached: !withinDailyCap,
  };
}

function toValidProb(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function getItemConfidenceScore(item: any): number {
  return Math.max(
    toValidProb(item?.topPick?.calibratedProbability),
    toValidProb(item?.topPick?.modelProbability),
    toValidProb(item?.calibratedProbability),
    toValidProb(item?.modelProbability),
    toValidProb(item?.writtenExplanation?.calibratedProbability),
    toValidProb(item?.writtenExplanation?.activePickProbability),
    toValidProb(item?.writtenExplanation?.rawProbability),
    toValidProb(item?.rawWrittenExplanation?.calibratedProbability),
    toValidProb(item?.rawWrittenExplanation?.activePickProbability),
    toValidProb(item?.rawWrittenExplanation?.rawProbability),
    toValidProb(item?.confidence)
  );
}

export function getItemKickoffMs(item: any, ev?: any): number {
  const raw =
    item?.kickoffTime ??
    item?.kickoff ??
    item?.date ??
    ev?.kickoffTime ??
    ev?.date ??
    '';
  if (!raw) return Number.POSITIVE_INFINITY;
  const parsed = typeof raw === 'number' ? raw : Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

export function getLeagueKeyForItem(item: any): string {
  const key =
    item?.competition?.id ||
    item?.competitionId ||
    item?.competition?.code ||
    item?.league ||
    (typeof item?.competition === 'string' ? item.competition : '') ||
    item?.competition?.name ||
    'unknown';
  return String(key).trim().toLowerCase() || 'unknown';
}

function isFinishedOrLiveStatus(status: unknown): boolean {
  const s = String(status || '').trim().toUpperCase();
  if (!s) return false;
  return (
    s === 'FINISHED' ||
    s === 'FT' ||
    s === 'LIVE' ||
    s === 'IN_PLAY' ||
    s === 'PAUSED' ||
    s === 'HT' ||
    s === 'FINAL' ||
    s === 'AET' ||
    s === 'PEN'
  );
}

/**
 * Computes which fixture/item IDs are unlocked on the Free plan across the
 * ENTIRE current filtered list (selected day(s), leagues, sport).
 *
 * Limit formula (single source of truth in src/config/plans.ts):
 *   visible = getFreeVisibleCount(totalGames) = clamp(ceil(totalGames / 6), 2, 8)
 *
 * Ranking:
 *   1. Qualified picks first
 *   2. Model confidence descending
 *   3. Earliest kickoff ascending (tie-breaker)
 *   4. Deterministic ID ascending
 */
export function getFreeTierUnlockedIds<T extends { id?: string; fixtureId?: string }>(
  items: T[],
  evaluationsById?: Record<string, any>,
  explicitLimit?: number
): Set<string> {
  const entries: Array<{
    id: string;
    score: number;
    qualified: boolean;
    kickoffMs: number;
  }> = [];

  for (const item of items) {
    const id = String((item as any).id ?? (item as any).fixtureId ?? '');
    if (!id) continue;
    const ev = evaluationsById?.[id];
    const score = Math.max(getItemConfidenceScore(item), getItemConfidenceScore(ev));
    const qualified = Boolean(
      (item as any)?.topPick ||
        ev?.topPick ||
        (item as any)?.writtenExplanation?.activePickMarketCode ||
        (item as any)?.rawWrittenExplanation?.activePickMarketCode ||
        score > 0
    );
    const kickoffMs = getItemKickoffMs(item, ev);
    entries.push({ id, score, qualified, kickoffMs });
  }

  entries.sort((a, b) => {
    if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.kickoffMs !== b.kickoffMs) return a.kickoffMs - b.kickoffMs;
    return a.id.localeCompare(b.id);
  });

  const visibleLimit =
    typeof explicitLimit === 'number' && Number.isFinite(explicitLimit)
      ? Math.max(0, Math.floor(explicitLimit))
      : getFreeVisibleCount(entries.length);

  const unlocked = new Set<string>();
  for (const entry of entries.slice(0, visibleLimit)) {
    unlocked.add(entry.id);
  }
  return unlocked;
}

/**
 * Strict allowlist redactor for a locked fixture sent to Free users.
 * NEVER includes pick, probability, odds, explanation, projections, or model stats.
 */
export function redactLockedFixture<T extends Record<string, any>>(f: T): T {
  const safe: Record<string, any> = {
    id: f.id,
    sport: f.sport ?? (f.basketballStats ? 'basketball' : 'football'),
    competitionId: f.competitionId ?? f.competition?.id,
    competition: f.competition
      ? {
          id: f.competition.id,
          code: f.competition.code,
          name: f.competition.name,
          country: f.competition.country,
          logoUrl: f.competition.logoUrl,
          emblem: f.competition.emblem,
          sport: f.competition.sport,
        }
      : undefined,
    homeTeam: f.homeTeam
      ? {
          id: f.homeTeam.id,
          name: f.homeTeam.name,
          shortName: f.homeTeam.shortName,
          tla: f.homeTeam.tla,
          abbr: f.homeTeam.abbr,
          crest: f.homeTeam.crest,
          logoUrl: f.homeTeam.logoUrl,
        }
      : undefined,
    awayTeam: f.awayTeam
      ? {
          id: f.awayTeam.id,
          name: f.awayTeam.name,
          shortName: f.awayTeam.shortName,
          tla: f.awayTeam.tla,
          abbr: f.awayTeam.abbr,
          crest: f.awayTeam.crest,
          logoUrl: f.awayTeam.logoUrl,
        }
      : undefined,
    kickoffTime: f.kickoffTime ?? f.date,
    date: f.date ?? f.kickoffTime,
    status: f.status ?? 'SCHEDULED',
    matchday: f.matchday,
    round: f.round,
    seasonYear: f.seasonYear,
    venue: f.venue,
    predictionLocked: true,
    lockedLabel: FREE_LOCKED_LABEL,
  };

  if (isFinishedOrLiveStatus(f.status)) {
    if (f.homeScore !== undefined) safe.homeScore = f.homeScore;
    if (f.awayScore !== undefined) safe.awayScore = f.awayScore;
    if (f.score !== undefined) safe.score = f.score;
  }

  return safe as T;
}

/**
 * Strict allowlist redactor for a locked evaluation object sent to Free users.
 */
export function redactLockedEvaluation(ev: any, fixture?: any): Record<string, any> {
  return {
    fixtureId: ev?.fixtureId ?? fixture?.id ?? '',
    league: ev?.league ?? fixture?.competition?.code ?? '',
    predictionLocked: true,
    lockedLabel: FREE_LOCKED_LABEL,
  };
}

/**
 * Strict allowlist redactor for a locked Market Finder row sent to Free users.
 */
export function redactLockedMarketRow(row: any): Record<string, any> {
  return {
    fixtureId: row.fixtureId,
    homeTeamId: row.homeTeamId,
    awayTeamId: row.awayTeamId,
    homeTeamName: row.homeTeamName,
    awayTeamName: row.awayTeamName,
    homeTeamAbbr: row.homeTeamAbbr,
    awayTeamAbbr: row.awayTeamAbbr,
    homeCrestUrl: row.homeCrestUrl,
    awayCrestUrl: row.awayCrestUrl,
    competitionId: row.competitionId,
    competitionCode: row.competitionCode,
    competitionName: row.competitionName,
    kickoffTime: row.kickoffTime,
    predictionLocked: true,
    lockedLabel: FREE_LOCKED_LABEL,
  };
}

export function applyFreeTierCapToFixtures<T extends Record<string, any>>(
  fixtures: T[],
  evaluationsById: Record<string, any> | undefined,
  tier: ResolvedUserTier,
  precomputedUnlockedIds?: Set<string>,
  options?: { isAdmin?: boolean; totalGames?: number; visibleLimit?: number }
): {
  fixtures: T[];
  evaluationsById: Record<string, any>;
  lockedCount: number;
  visibleLimit: number | null;
  totalGames: number;
} {
  const totalGames = Math.max(fixtures.length, options?.totalGames ?? 0);
  if (isUnlockedTier(tier, options?.isAdmin)) {
    return {
      fixtures,
      evaluationsById: evaluationsById || {},
      lockedCount: 0,
      visibleLimit: null,
      totalGames,
    };
  }

  const visibleLimit =
    typeof options?.visibleLimit === 'number' && Number.isFinite(options.visibleLimit)
      ? Math.max(0, Math.floor(options.visibleLimit))
      : getFreeVisibleCount(totalGames);

  const unlockedIds =
    precomputedUnlockedIds ?? getFreeTierUnlockedIds(fixtures, evaluationsById, visibleLimit);
  const redactedEvals: Record<string, any> = {};
  let lockedCount = 0;

  const cappedFixtures = fixtures.map((f) => {
    const id = String(f.id || '');
    const isUnlocked = unlockedIds.has(id);
    if (!isUnlocked) {
      lockedCount += 1;
      if (evaluationsById && evaluationsById[id]) {
        redactedEvals[id] = redactLockedEvaluation(evaluationsById[id], f);
      }
      return redactLockedFixture(f);
    }

    if (evaluationsById && evaluationsById[id]) {
      redactedEvals[id] = evaluationsById[id];
    }
    return {
      ...f,
      predictionLocked: false,
    } as T;
  });

  return {
    fixtures: cappedFixtures,
    evaluationsById: redactedEvals,
    lockedCount,
    visibleLimit,
    totalGames,
  };
}

export function applyFreeTierCapToRecommendations<T extends Record<string, any>>(
  items: T[],
  tier: ResolvedUserTier,
  options?: { isAdmin?: boolean; totalGames?: number; explicitLimit?: number }
): {
  items: Array<Record<string, any> & { predictionLocked: boolean; lockedLabel?: string }>;
  lockedCount: number;
  visibleLimit: number | null;
  totalGames: number;
} {
  const totalGames = Math.max(items.length, options?.totalGames ?? 0);
  if (isUnlockedTier(tier, options?.isAdmin)) {
    return {
      items: items.map((item) => ({ ...item, predictionLocked: false })),
      lockedCount: 0,
      visibleLimit: null,
      totalGames,
    };
  }

  const visibleLimit =
    typeof options?.explicitLimit === 'number' && Number.isFinite(options.explicitLimit)
      ? Math.max(0, Math.floor(options.explicitLimit))
      : getFreeVisibleCount(totalGames);

  const unlockedIds = getFreeTierUnlockedIds(items as any[], undefined, visibleLimit);
  let lockedCount = 0;
  const result = items.map((item) => {
    const id = String(item.fixtureId ?? item.id ?? '');
    if (unlockedIds.has(id)) {
      return { ...item, predictionLocked: false };
    }
    lockedCount += 1;
    return {
      fixtureId: item.fixtureId ?? item.id,
      id: item.id ?? item.fixtureId,
      sport: item.sport,
      homeTeam: item.homeTeam,
      awayTeam: item.awayTeam,
      homeTeamName: item.homeTeamName,
      awayTeamName: item.awayTeamName,
      awayCrestUrl: item.awayCrestUrl,
      homeCrestUrl: item.homeCrestUrl,
      competition: item.competition,
      competitionId: item.competitionId,
      competitionName: item.competitionName,
      league: item.league,
      kickoffTime: item.kickoffTime ?? item.date,
      date: item.date ?? item.kickoffTime,
      status: item.status,
      predictionLocked: true,
      lockedLabel: FREE_LOCKED_LABEL,
    };
  });
  return { items: result, lockedCount, visibleLimit, totalGames };
}

/**
 * Redacts a Slip Builder slip for Free users when it exceeds the visible cap.
 * Keeps only slipId, teams, league, kickoff time, and locked flags.
 */
export function redactLockedSlip(slip: any): Record<string, any> {
  const legs = Array.isArray(slip?.legs)
    ? slip.legs.map((leg: any) => ({
        matchId: leg?.matchId ?? leg?.fixtureId ?? '',
        sport: leg?.sport ?? 'football',
        matchLabel: leg?.matchLabel ?? '',
        competitionName: leg?.competitionName ?? leg?.league ?? '',
        kickoffTime: leg?.kickoffTime ?? '',
        predictionLocked: true,
        lockedLabel: FREE_LOCKED_LABEL,
      }))
    : [];
  return {
    slipId: slip?.slipId ?? '',
    variant: slip?.variant,
    legsCount: legs.length,
    legs,
    predictionLocked: true,
    lockedLabel: FREE_LOCKED_LABEL,
  };
}

export function applyFreeTierCapToSlips<T extends Record<string, any>>(
  slips: T[],
  tier: ResolvedUserTier,
  options?: { isAdmin?: boolean; totalCount?: number }
): {
  slips: Array<Record<string, any>>;
  unlockedIds: Set<string>;
  lockedCount: number;
  visibleLimit: number | null;
  totalCount: number;
} {
  const totalCount = Math.max(slips.length, options?.totalCount ?? 0);
  if (isUnlockedTier(tier, options?.isAdmin)) {
    return {
      slips: slips.map((s) => ({ ...s, predictionLocked: false })),
      unlockedIds: new Set(slips.map((s) => String(s.slipId || '')).filter(Boolean)),
      lockedCount: 0,
      visibleLimit: null,
      totalCount,
    };
  }

  const visibleLimit = getFreeVisibleCount(totalCount);
  const ranked = slips.map((s, idx) => {
    const legs = Array.isArray(s.legs) ? s.legs : [];
    let earliestKickoff = Number.POSITIVE_INFINITY;
    for (const leg of legs) {
      const ms = getItemKickoffMs(leg);
      if (ms < earliestKickoff) earliestKickoff = ms;
    }
    const prob = Number(s.estimatedHitChancePct ?? s.combinedProbability ?? 0);
    return {
      slipId: String(s.slipId ?? `slip_${idx}`),
      score: Number.isFinite(prob) ? prob : 0,
      kickoffMs: earliestKickoff,
    };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.kickoffMs !== b.kickoffMs) return a.kickoffMs - b.kickoffMs;
    return a.slipId.localeCompare(b.slipId);
  });

  const unlockedIds = new Set(ranked.slice(0, visibleLimit).map((r) => r.slipId));
  let lockedCount = 0;

  const result = slips.map((s, idx) => {
    const id = String(s.slipId ?? `slip_${idx}`);
    if (unlockedIds.has(id)) {
      return { ...s, predictionLocked: false };
    }
    lockedCount += 1;
    return redactLockedSlip(s);
  });

  return { slips: result, unlockedIds, lockedCount, visibleLimit, totalCount };
}

/**
 * Redacts a Slip Builder leg candidate map (`fixtureAlternatives`) for Free users
 * so locked fixtures never leak odds/selection/probabilities in alternatives.
 */
export function redactSlipAlternativesForFree(
  alternatives: Record<string, any[]> | undefined,
  unlockedMatchIds: Set<string>
): Record<string, any[]> {
  if (!alternatives) return {};
  const out: Record<string, any[]> = {};
  for (const [matchId, legs] of Object.entries(alternatives)) {
    if (unlockedMatchIds.has(matchId) && Array.isArray(legs)) {
      out[matchId] = legs;
    }
  }
  return out;
}
