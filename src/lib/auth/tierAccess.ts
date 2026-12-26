// CALIBRALL: Server-Side Subscription Tier Resolution & Redaction
// Enforces tier boundaries strictly from server-verified Supabase session + profiles table.
// NEVER trusts client headers (x-calibrall-tier) or client cookies (calibrall_tier).

import { WrittenMatchExplanation } from '@/types';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_PREDICTIONS_PER_LEAGUE,
  UPGRADE_TO_SEE_ALL_LABEL,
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
export { FREE_DAILY_SUMMARY_LIMIT, FREE_PREDICTIONS_PER_LEAGUE, UPGRADE_TO_SEE_ALL_LABEL };

export function resolveTierFromSession(
  session: ServerAuthSession | null | undefined
): ResolvedUserTier {
  if (!session) return 'free';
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
  summaryIndex: number
): WrittenMatchExplanation | undefined {
  if (!explanation) return undefined;

  if (hasPlanFeature(tier, 'allFixturesPredictions', false)) {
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
      : UPGRADE_TO_SEE_ALL_LABEL,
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
    toValidProb(item?.writtenExplanation?.calibratedProbability),
    toValidProb(item?.writtenExplanation?.activePickProbability),
    toValidProb(item?.writtenExplanation?.rawProbability),
    toValidProb(item?.rawWrittenExplanation?.calibratedProbability),
    toValidProb(item?.rawWrittenExplanation?.activePickProbability),
    toValidProb(item?.rawWrittenExplanation?.rawProbability)
  );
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

/**
 * Computes which fixture/item IDs are unlocked on the Free plan:
 * top FREE_PREDICTIONS_PER_LEAGUE (5) per league ranked by model confidence descending.
 */
export function getFreeTierUnlockedIds<T extends { id?: string; fixtureId?: string }>(
  items: T[],
  evaluationsById?: Record<string, any>,
  limitPerLeague: number = FREE_PREDICTIONS_PER_LEAGUE
): Set<string> {
  const byLeague = new Map<string, Array<{ id: string; score: number; qualified: boolean }>>();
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
    const league = getLeagueKeyForItem(item);
    const bucket = byLeague.get(league) || [];
    bucket.push({ id, score, qualified });
    byLeague.set(league, bucket);
  }
  const unlocked = new Set<string>();
  for (const bucket of Array.from(byLeague.values())) {
    bucket.sort((a, b) => {
      if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
      return b.score - a.score;
    });
    for (const entry of bucket.slice(0, limitPerLeague)) {
      unlocked.add(entry.id);
    }
  }
  return unlocked;
}

export function applyFreeTierLeagueCapToFixtures<T extends Record<string, any>>(
  fixtures: T[],
  evaluationsById: Record<string, any> | undefined,
  tier: ResolvedUserTier,
  precomputedUnlockedIds?: Set<string>
): { fixtures: T[]; evaluationsById: Record<string, any>; lockedCount: number } {
  if (hasPlanFeature(tier, 'allFixturesPredictions', false)) {
    return {
      fixtures,
      evaluationsById: evaluationsById || {},
      lockedCount: 0,
    };
  }

  const unlockedIds =
    precomputedUnlockedIds ?? getFreeTierUnlockedIds(fixtures, evaluationsById, FREE_PREDICTIONS_PER_LEAGUE);
  const redactedEvals: Record<string, any> = {};
  let lockedCount = 0;

  const cappedFixtures = fixtures.map((f) => {
    const id = String(f.id || '');
    const isUnlocked = unlockedIds.has(id);
    if (!isUnlocked) {
      lockedCount += 1;
      if (evaluationsById && evaluationsById[id]) {
        const ev = evaluationsById[id];
        redactedEvals[id] = {
          fixtureId: ev.fixtureId ?? id,
          league: ev.league ?? f.competition?.code ?? '',
          needsHistory: Boolean(ev.needsHistory),
          abstentionReason: ev.abstentionReason,
          topPick: null,
          picks: [],
          predictionLocked: true,
          lockedLabel: UPGRADE_TO_SEE_ALL_LABEL,
        };
      }
      return {
        ...f,
        topPick: null,
        predictions: [],
        writtenExplanation: undefined,
        serverStats: undefined,
        predictionLocked: true,
        lockedLabel: UPGRADE_TO_SEE_ALL_LABEL,
      } as T;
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
  };
}

export function applyFreeTierLeagueCapToRecommendations<T extends Record<string, any>>(
  items: T[],
  tier: ResolvedUserTier,
  limitPerLeague: number = FREE_PREDICTIONS_PER_LEAGUE
): { items: Array<T & { predictionLocked: boolean; lockedLabel?: string }>; lockedCount: number } {
  if (hasPlanFeature(tier, 'allFixturesPredictions', false)) {
    return {
      items: items.map((item) => ({ ...item, predictionLocked: false })),
      lockedCount: 0,
    };
  }

  const unlockedIds = getFreeTierUnlockedIds(items as any[], undefined, limitPerLeague);
  let lockedCount = 0;
  const result = items.map((item) => {
    const id = String(item.fixtureId ?? item.id ?? '');
    if (unlockedIds.has(id)) {
      return { ...item, predictionLocked: false };
    }
    lockedCount += 1;
    return {
      ...item,
      topPick: null,
      picks: [],
      writtenExplanation: undefined,
      rawWrittenExplanation: undefined,
      predictionLocked: true,
      lockedLabel: UPGRADE_TO_SEE_ALL_LABEL,
    };
  });
  return { items: result, lockedCount };
}
