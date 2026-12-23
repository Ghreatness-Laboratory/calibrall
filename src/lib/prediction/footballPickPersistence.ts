// CALIBRALL: Immutable Pre-Kickoff Football Explanation Persistence (SQLite)
// Stores deterministic model summaries & reasoning in `football_picks` strictly pre-kickoff.
// Never overwrites existing rows after kickoff or final score.

import crypto from 'node:crypto';
import {
  ExplanationDriverTile,
  Fixture,
  FixtureContext,
  H2HPanelData,
  MarketBoardEntry,
  WrittenMatchAlternate,
  WrittenMatchExplanation,
} from '@/types';
import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';
import { cleanDisplayText, containsObjectObject, getTeamName, repairObjectObjectText } from '@/lib/utils/formatText';
import { generateFootballExplanation } from './explanationGenerator';
import { validateExplanationConsistency } from './explanationValidator';
import { resolveFootballMarketLabelAndScope } from './marketCatalog';
import type { EvaluatedFixtureResult } from './marketSelection';
import { isDisabledRecommendationMarket } from '@/lib/markets';

function firstSentence(text: string): string {
  const cleaned = cleanDisplayText(text).trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^(.+?[.!?])(?:\s+|$)/);
  return match ? match[1].trim() : cleaned;
}

function safeParseJson<T = any>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') {
    return raw as T;
  }
  return fallback;
}

export interface PickModerationFlag {
  isHidden: boolean;
  voidedReason: string | null;
}

export interface StoredFootballPickBundle {
  fixtureId: string;
  writtenExplanation: WrittenMatchExplanation | null;
  serverStats?: Fixture['serverStats'];
  noRecommendationReason?: string;
  inputsHash?: string | null;
  isHidden: boolean;
  voidedReason: string | null;
  modelVersion: string | null;
  recordedAt: string | null;
}

export const CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION = 'v2.5.9';

export function computeFootballPickHash(payload: {
  fixtureId: string;
  marketCode: string;
  line: number | null | undefined;
  probability: number;
  modelVersion: string;
  createdAt: string;
}): string {
  const numericLine =
    payload.line !== null && payload.line !== undefined && Number.isFinite(Number(payload.line))
      ? Number(Number(payload.line).toFixed(4))
      : null;
  const canonical = JSON.stringify({
    fixture: String(payload.fixtureId),
    market: String(payload.marketCode),
    line: numericLine,
    probability: Number(Math.max(0, Math.min(1, Number(payload.probability) || 0)).toFixed(6)),
    modelVersion: String(payload.modelVersion),
    createdAt: String(payload.createdAt),
  });
  return '0x' + crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function isRealBookmakerLabel(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s) return false;
  return !/model line|probability only|no market price|no price/i.test(s);
}

function parseStoredPickRow(row: any): StoredFootballPickBundle | null {
  if (!row || !row.fixture_id) return null;
  const fixtureId = String(row.fixture_id);
  const isHidden = Boolean(row.is_hidden === 1 || row.is_hidden === true);
  const voidedReason = row.voided_reason ? String(row.voided_reason) : null;
  const modelVersion = row.model_version ? String(row.model_version) : null;
  const recordedAt = row.recorded_at ? String(row.recorded_at) : null;

  if (isHidden || voidedReason) {
    return {
      fixtureId,
      writtenExplanation: null,
      inputsHash: null,
      isHidden,
      voidedReason,
      modelVersion,
      recordedAt,
    };
  }

  const reasoning = safeParseJson<Record<string, any>>(row.reasoning_json, {});
  const parsedAlt = safeParseJson<WrittenMatchAlternate[]>(row.alternates_json, []);
  const alternates = Array.isArray(parsedAlt) ? parsedAlt : [];
  const meta = reasoning?._meta as
    | {
        driverTiles?: ExplanationDriverTile[];
        headlineSelectionReason?: string;
        marketBoard?: MarketBoardEntry[];
        h2hPanel?: H2HPanelData;
        h2hShadowSummary?: WrittenMatchExplanation['h2hShadowSummary'];
        activePickMarketScope?: string;
        serverStats?: Fixture['serverStats'];
        noRecommendationReason?: string;
        inputsHash?: string;
      }
    | undefined;
  const inputsHash =
    typeof meta?.inputsHash === 'string' && meta.inputsHash.trim()
      ? meta.inputsHash.trim()
      : null;

  if (!row.summary) {
    return {
      fixtureId,
      writtenExplanation: null,
      serverStats: meta?.serverStats,
      noRecommendationReason: meta?.noRecommendationReason,
      inputsHash,
      isHidden: false,
      voidedReason: null,
      modelVersion,
      recordedAt,
    };
  }

  const homeName = getTeamName(reasoning?.homeTeam, 'Home team');
  const awayName = getTeamName(reasoning?.awayTeam, 'Away team');
  const storedTopPick = reasoning?.topPick;
  const preferredSide: 'home' | 'away' | undefined =
    storedTopPick?.side === 'away' || /_AWAY_/.test(String(storedTopPick?.marketCode || row.market_code || ''))
      ? 'away'
      : storedTopPick?.side === 'home' || /_HOME_/.test(String(storedTopPick?.marketCode || row.market_code || ''))
      ? 'home'
      : undefined;
  const rawSummary = String(row.summary);
  const fullSummary = repairObjectObjectText(rawSummary, homeName, awayName, preferredSide);
  const storedTier = (storedTopPick?.confidenceTier || row.confidence_tier || undefined) as
    | WrittenMatchExplanation['confidenceTier']
    | undefined;
  const storedRawProb =
    typeof storedTopPick?.rawProbability === 'number' ? storedTopPick.rawProbability : undefined;
  const storedCalProb =
    typeof storedTopPick?.calibratedProbability === 'number'
      ? storedTopPick.calibratedProbability
      : typeof row.calibrated_probability === 'number'
      ? row.calibrated_probability
      : undefined;
  const activeCode = storedTopPick?.marketCode || row.market_code || undefined;
  const rawActiveSel = storedTopPick?.selection || row.selection || '';
  const activeSelCandidate = rawActiveSel
    ? repairObjectObjectText(String(rawActiveSel), homeName, awayName, preferredSide)
    : undefined;
  const rawStoredMarketName = storedTopPick?.marketName || row.market_name || '';
  const resolvedScope =
    activeCode && activeSelCandidate
      ? resolveFootballMarketLabelAndScope({
          marketCode: activeCode,
          optionType: storedTopPick?.optionType,
          marketCategory: storedTopPick?.marketCategory,
          rawMarketName: containsObjectObject(rawStoredMarketName) ? undefined : rawStoredMarketName,
          rawSelection: activeSelCandidate,
          homeTeam: homeName,
          awayTeam: awayName,
          line: storedTopPick?.line ?? row.line ?? undefined,
          period: storedTopPick?.period,
          side: storedTopPick?.side,
          multiGoalsMeta: storedTopPick?.multiGoalsMeta,
        })
      : null;
  const activeSelRaw =
    containsObjectObject(rawActiveSel) && resolvedScope?.selection
      ? resolvedScope.selection
      : activeSelCandidate;
  const rawStoredScope = meta?.activePickMarketScope || storedTopPick?.marketScope || '';
  const activeMarketScope =
    cleanDisplayText(
      (rawStoredScope && !containsObjectObject(rawStoredScope) ? rawStoredScope : '') ||
        resolvedScope?.marketScope ||
        ''
    ) || undefined;

  const repairedDriverTiles = Array.isArray(meta?.driverTiles)
    ? meta!.driverTiles.map((tile) => ({
        ...tile,
        label: repairObjectObjectText(String(tile.label || ''), homeName, awayName, preferredSide),
        value: repairObjectObjectText(String(tile.value || ''), homeName, awayName, preferredSide),
      }))
    : undefined;

  const repairedMarketBoard = Array.isArray(meta?.marketBoard)
    ? meta!.marketBoard.map((entry) => {
        const entrySide: 'home' | 'away' | undefined =
          /_AWAY_/.test(String(entry.marketCode || ''))
            ? 'away'
            : /_HOME_/.test(String(entry.marketCode || ''))
            ? 'home'
            : undefined;
        const entryScoped = resolveFootballMarketLabelAndScope({
          marketCode: entry.marketCode,
          optionType: entry.optionType,
          marketCategory: entry.marketCategory,
          rawMarketName: containsObjectObject(entry.marketName) ? undefined : entry.marketName,
          rawSelection: repairObjectObjectText(String(entry.selection || ''), homeName, awayName, entrySide),
          homeTeam: homeName,
          awayTeam: awayName,
          line: entry.line,
        });
        return {
          ...entry,
          marketName: containsObjectObject(entry.marketName)
            ? entryScoped.marketName
            : cleanDisplayText(entry.marketName),
          marketScope: containsObjectObject(entry.marketScope)
            ? entryScoped.marketScope
            : cleanDisplayText(entry.marketScope || entryScoped.marketScope),
          selection: containsObjectObject(entry.selection)
            ? entryScoped.selection
            : cleanDisplayText(entry.selection),
        };
      })
    : undefined;

  const repairedAlternates = alternates.map((alt) => {
    const altSide: 'home' | 'away' | undefined =
      /_AWAY_/.test(String(alt.marketCode || ''))
        ? 'away'
        : /_HOME_/.test(String(alt.marketCode || ''))
        ? 'home'
        : undefined;
    const altScoped = resolveFootballMarketLabelAndScope({
      marketCode: alt.marketCode,
      rawMarketName: containsObjectObject(alt.marketName) ? undefined : alt.marketName,
      rawSelection: repairObjectObjectText(String(alt.selection || ''), homeName, awayName, altSide),
      homeTeam: homeName,
      awayTeam: awayName,
    });
    return {
      ...alt,
      marketName: containsObjectObject(alt.marketName)
        ? altScoped.marketName
        : cleanDisplayText(alt.marketName),
      marketScope: containsObjectObject(alt.marketScope)
        ? altScoped.marketScope
        : alt.marketScope
        ? cleanDisplayText(alt.marketScope)
        : undefined,
      selection: containsObjectObject(alt.selection)
        ? altScoped.selection
        : cleanDisplayText(alt.selection),
    };
  });

  let loaded: WrittenMatchExplanation = {
    oneLineSummary: firstSentence(fullSummary),
    fullSummary,
    driverTiles: repairedDriverTiles,
    marketBoard: repairedMarketBoard,
    h2hPanel: meta?.h2hPanel,
    h2hShadowSummary: meta?.h2hShadowSummary,
    headlineSelectionReason: meta?.headlineSelectionReason
      ? repairObjectObjectText(meta.headlineSelectionReason, homeName, awayName, preferredSide)
      : undefined,
    activePickMarketCode: activeCode,
    activePickMarketScope: activeMarketScope,
    activePickSelection: activeSelRaw,
    activePickProbability: storedCalProb,
    activePickTier: storedTier,
    reasoning: storedTopPick
      ? {
          ...reasoning,
          homeTeam: homeName,
          awayTeam: awayName,
          topPick: {
            ...storedTopPick,
            marketName: containsObjectObject(storedTopPick.marketName)
              ? resolvedScope?.marketName || activeMarketScope
              : storedTopPick.marketName,
            marketScope: containsObjectObject(storedTopPick.marketScope)
              ? resolvedScope?.marketScope || activeMarketScope
              : storedTopPick.marketScope,
            selection: containsObjectObject(storedTopPick.selection)
              ? activeSelRaw
              : storedTopPick.selection,
          },
        }
      : { ...reasoning, homeTeam: homeName, awayTeam: awayName },
    alternates: repairedAlternates,
    confidenceTier: storedTier,
    confidenceReason:
      typeof storedTopPick?.confidenceReason === 'string' && storedTopPick.confidenceReason
        ? repairObjectObjectText(storedTopPick.confidenceReason, homeName, awayName, preferredSide)
        : undefined,
    rawProbability: storedRawProb,
    calibratedProbability: storedCalProb,
    generatedAt: recordedAt || new Date().toISOString(),
  };

  const validation = validateExplanationConsistency({
    sport: 'football',
    homeTeam: homeName,
    awayTeam: awayName,
    activePick:
      activeCode && activeSelRaw && typeof storedCalProb === 'number'
        ? {
            marketCode: activeCode,
            selection: activeSelRaw,
            probability: storedCalProb,
            confidenceTier: storedTier as any,
            period: storedTopPick?.period,
            side: storedTopPick?.side,
            multiGoalsMeta: storedTopPick?.multiGoalsMeta,
          }
        : null,
    explanation: loaded,
    isThinHistory: reasoning?.status === 'thin_history',
  });

  if (!validation.valid && validation.safeFallbackOneLine && validation.safeFallbackFull) {
    loaded = {
      ...loaded,
      oneLineSummary: validation.safeFallbackOneLine,
      fullSummary: validation.safeFallbackFull,
      validationPassed: false,
      validationIssues: validation.issues.map((i) => i.code),
      fallbackApplied: true,
    };
  } else {
    loaded.validationPassed = true;
    loaded.fallbackApplied = false;
  }

  return {
    fixtureId,
    writtenExplanation: loaded,
    serverStats: meta?.serverStats,
    noRecommendationReason: meta?.noRecommendationReason,
    inputsHash,
    isHidden: false,
    voidedReason: null,
    modelVersion,
    recordedAt,
  };
}

export async function loadFootballPickModerationMap(
  fixtureIds: string[]
): Promise<Map<string, PickModerationFlag>> {
  const result = new Map<string, PickModerationFlag>();
  if (typeof window !== 'undefined' || fixtureIds.length === 0) return result;

  try {
    const db = getLocalDatabase();
    if (!isProductionRuntime() && db) {
      const uniqueIds = Array.from(new Set(fixtureIds));
      for (let i = 0; i < uniqueIds.length; i += 200) {
        const chunk = uniqueIds.slice(i, i + 200);
        const placeholders = chunk.map(() => '?').join(', ');
        try {
          const rows = db
            .prepare(
              `SELECT fixture_id, is_hidden, voided_reason
               FROM football_picks
               WHERE fixture_id IN (${placeholders})`
            )
            .all(...chunk) as Array<{
              fixture_id: string;
              is_hidden?: number | boolean | null;
              voided_reason?: string | null;
            }>;
          for (const row of rows) {
            result.set(String(row.fixture_id), {
              isHidden: Boolean(row.is_hidden === 1 || row.is_hidden === true),
              voidedReason: row.voided_reason ? String(row.voided_reason) : null,
            });
          }
        } catch {
          // Graceful fallback if moderation columns do not exist yet
        }
      }
      return result;
    }

    const { getSupabaseServiceClient } = await import('@/lib/supabase/serverAuth');
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const uniqueIds = Array.from(new Set(fixtureIds));
      for (let i = 0; i < uniqueIds.length; i += 200) {
        const chunk = uniqueIds.slice(i, i + 200);
        const { data, error } = await serviceClient
          .from('football_picks')
          .select('fixture_id, is_hidden, voided_reason')
          .in('fixture_id', chunk);
        if (!error && Array.isArray(data)) {
          for (const row of data) {
            result.set(String(row.fixture_id), {
              isHidden: Boolean(row.is_hidden === true || row.is_hidden === 1),
              voidedReason: row.voided_reason ? String(row.voided_reason) : null,
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal moderation lookup
  }

  return result;
}

/**
 * Loads precomputed football picks + embedded serverStats in one batched DB query per 200 IDs.
 * Supports BOTH Supabase Postgres (production) and local SQLite (dev/test).
 */
export async function loadStoredFootballPicksBatch(
  fixtureIds: string[]
): Promise<Map<string, StoredFootballPickBundle>> {
  const result = new Map<string, StoredFootballPickBundle>();
  if (typeof window !== 'undefined' || fixtureIds.length === 0) return result;

  const uniqueIds = Array.from(new Set(fixtureIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  try {
    const { getSupabaseServiceClient } = await import('@/lib/supabase/serverAuth');
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      for (let i = 0; i < uniqueIds.length; i += 200) {
        const chunk = uniqueIds.slice(i, i + 200);
        const { data, error } = await serviceClient
          .from('football_picks')
          .select(
            'fixture_id, market_code, selection, summary, reasoning_json, alternates_json, recorded_at, model_version, confidence_tier, calibrated_probability, is_hidden, voided_reason'
          )
          .in('fixture_id', chunk);
        if (!error && Array.isArray(data)) {
          for (const row of data) {
            const parsed = parseStoredPickRow(row);
            if (parsed) result.set(parsed.fixtureId, parsed);
          }
        }
      }
      return result;
    }

    if (isProductionRuntime()) return result;
    const db = getLocalDatabase();
    if (!db) return result;

    for (let i = 0; i < uniqueIds.length; i += 200) {
      const chunk = uniqueIds.slice(i, i + 200);
      const placeholders = chunk.map(() => '?').join(', ');
      let rows: any[] = [];
      try {
        rows = db
          .prepare(
            `SELECT fixture_id, market_code, selection, summary, reasoning_json, alternates_json, recorded_at, model_version, confidence_tier, calibrated_probability, is_hidden, voided_reason
             FROM football_picks
             WHERE fixture_id IN (${placeholders})`
          )
          .all(...chunk) as any[];
      } catch {
        rows = db
          .prepare(
            `SELECT fixture_id, summary, reasoning_json, alternates_json, recorded_at
             FROM football_picks
             WHERE fixture_id IN (${placeholders})`
          )
          .all(...chunk) as any[];
      }
      for (const row of rows) {
        const parsed = parseStoredPickRow(row);
        if (parsed) result.set(parsed.fixtureId, parsed);
      }
    }
  } catch {
    // Non-fatal DB read error
  }

  return result;
}

export async function loadStoredFootballExplanationAsync(
  fixtureId: string,
  options?: { requireCurrentVersion?: boolean }
): Promise<WrittenMatchExplanation | null> {
  const map = await loadStoredFootballPicksBatch([fixtureId]);
  const bundle = map.get(fixtureId);
  if (!bundle || !bundle.writtenExplanation) return null;
  if (
    options?.requireCurrentVersion &&
    bundle.modelVersion !== CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION
  ) {
    return null;
  }
  return bundle.writtenExplanation;
}

export function loadStoredFootballExplanation(
  fixtureId: string,
  options?: { requireCurrentVersion?: boolean }
): WrittenMatchExplanation | null {
  if (typeof window !== 'undefined') return null;
  try {
    if (isProductionRuntime()) return null;
    const db = getLocalDatabase();
    if (!db) return null;

    let row: any;
    try {
      row = db
        .prepare(
          `SELECT fixture_id, market_code, selection, summary, reasoning_json, alternates_json, recorded_at, model_version, confidence_tier, calibrated_probability, is_hidden, voided_reason
           FROM football_picks
           WHERE fixture_id = ?
           LIMIT 1`
        )
        .get(fixtureId);
    } catch {
      row = db
        .prepare(
          `SELECT fixture_id, summary, reasoning_json, alternates_json, recorded_at
           FROM football_picks
           WHERE fixture_id = ?
           LIMIT 1`
        )
        .get(fixtureId);
    }

    const parsed = parseStoredPickRow(row);
    if (!parsed || !parsed.writtenExplanation) return null;
    if (
      options?.requireCurrentVersion &&
      parsed.modelVersion !== CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION
    ) {
      return null;
    }
    return parsed.writtenExplanation;
  } catch {
    return null;
  }
}

export function buildFootballPickDbRow(params: {
  fixture: Fixture;
  evaluation: Pick<EvaluatedFixtureResult, 'topPick' | 'predictions' | 'noRecommendationReason'>;
  context?: FixtureContext;
  explanation?: WrittenMatchExplanation;
  inputsHash?: string;
}): Record<string, any> {
  const { fixture, evaluation, context } = params;
  const generated =
    params.explanation || generateFootballExplanation({ fixture, evaluation, context });
  const top = evaluation.topPick;
  const noRec = evaluation.noRecommendationReason || context?.noRecommendationReason || undefined;

  const extractedLine =
    top && typeof top.line === 'number' && Number.isFinite(top.line)
      ? Number(top.line)
      : top && typeof top.handicapLine === 'number' && Number.isFinite(top.handicapLine)
      ? Number(top.handicapLine)
      : null;

  const calProb = top
    ? Number(Math.max(0, Math.min(1, top.calibratedProbability ?? top.modelProbability)).toFixed(6))
    : null;

  const candidateBookmaker =
    top?.bookmakerName ||
    context?.verifiedOdds?.bookmakerName ||
    (isRealBookmakerLabel(top?.priceSource) ? top?.priceSource : null);
  const candidateOddsTs =
    top?.oddsTimestamp || context?.verifiedOdds?.observedAt || generated.generatedAt;
  const hasRealPrice = Boolean(
    top &&
      typeof top.marketOdds === 'number' &&
      Number.isFinite(top.marketOdds) &&
      top.marketOdds > 1.0 &&
      !top.isProbabilityBasedAnalysis &&
      isRealBookmakerLabel(candidateBookmaker) &&
      candidateOddsTs
  );

  const bookmakerOdds = hasRealPrice ? Number(top!.marketOdds!.toFixed(4)) : null;
  const bookmakerName = hasRealPrice ? cleanDisplayText(String(candidateBookmaker)) : null;
  const oddsRecordedAt = hasRealPrice ? String(candidateOddsTs) : null;

  const recordedAt = generated.generatedAt;
  const modelVersion = CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION;
  const recordHash =
    top?.marketCode && calProb !== null
      ? computeFootballPickHash({
          fixtureId: fixture.id,
          marketCode: top.marketCode,
          line: extractedLine,
          probability: calProb,
          modelVersion,
          createdAt: recordedAt,
        })
      : null;

  return {
    fixture_id: fixture.id,
    competition_code: fixture.competition?.code || null,
    kickoff_time: fixture.kickoffTime || null,
    market_code: top?.marketCode || null,
    market_name: top ? cleanDisplayText(top.marketName) : null,
    selection: generated.activePickSelection || (top ? cleanDisplayText(top.selection) : null),
    line: extractedLine,
    calibrated_probability: calProb,
    confidence_tier: top?.confidenceTier || null,
    price_source: hasRealPrice
      ? bookmakerName
      : top
      ? 'Probability only, no market price'
      : null,
    bookmaker_odds: bookmakerOdds,
    bookmaker_name: bookmakerName,
    odds_recorded_at: oddsRecordedAt,
    record_hash: recordHash,
    summary: generated.fullSummary,
    reasoning_json: JSON.stringify({
      ...(generated.reasoning || {}),
      _meta: {
        driverTiles: generated.driverTiles || [],
        marketBoard: generated.marketBoard || [],
        h2hPanel: generated.h2hPanel || undefined,
        h2hShadowSummary: generated.h2hShadowSummary || undefined,
        headlineSelectionReason: generated.headlineSelectionReason || undefined,
        activePickMarketScope: generated.activePickMarketScope || undefined,
        serverStats: fixture.serverStats || undefined,
        noRecommendationReason: noRec,
        ...(params.inputsHash ? { inputsHash: params.inputsHash } : {}),
      },
    }),
    alternates_json: JSON.stringify(generated.alternates || []),
    model_version: modelVersion,
    recorded_at: recordedAt,
  };
}

function isStrictlyPreKickoffRow(row: Record<string, any>, nowMs: number): boolean {
  const kickoffMs = Date.parse(String(row.kickoff_time || ''));
  const recordedMs = Date.parse(String(row.recorded_at || ''));
  if (!Number.isFinite(kickoffMs) || !Number.isFinite(recordedMs)) return false;
  return recordedMs < kickoffMs && kickoffMs > nowMs;
}

/**
 * Batch-upserts precomputed football picks & serverStats metadata into `football_picks`
 * on Supabase Postgres (production) or local SQLite (dev/test).
 * Enforces strict pre-kickoff lock: never inserts post-kickoff rows and never modifies rows once kickoff starts.
 */
export async function upsertFootballPicksBatch(rows: Array<Record<string, any>>): Promise<number> {
  if (typeof window !== 'undefined' || rows.length === 0) return 0;

  const nowMs = Date.now();
  const validRows = rows.filter((r) => isStrictlyPreKickoffRow(r, nowMs));
  if (validRows.length === 0) return 0;

  const { getSupabaseServiceClient } = await import('@/lib/supabase/serverAuth');
  const serviceClient = getSupabaseServiceClient();

  if (serviceClient) {
    const existingLockedIds = new Set<string>();
    const ids = Array.from(new Set(validRows.map((r) => String(r.fixture_id))));
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const { data } = await serviceClient
        .from('football_picks')
        .select('fixture_id, kickoff_time')
        .in('fixture_id', chunk);
      for (const existing of data || []) {
        const kMs = Date.parse(String(existing.kickoff_time || ''));
        if (Number.isFinite(kMs) && kMs <= nowMs) {
          existingLockedIds.add(String(existing.fixture_id));
        }
      }
    }

    const unlockedRows = validRows.filter((r) => !existingLockedIds.has(String(r.fixture_id)));
    if (unlockedRows.length === 0) return 0;

    let persisted = 0;
    for (let i = 0; i < unlockedRows.length; i += 100) {
      const batch = unlockedRows.slice(i, i + 100).map((r) => ({
        ...r,
        reasoning_json: safeParseJson<Record<string, any>>(r.reasoning_json, {}),
        alternates_json: safeParseJson<any[]>(r.alternates_json, []),
      }));
      const { error } = await serviceClient
        .from('football_picks')
        .upsert(batch, { onConflict: 'fixture_id' });
      if (error) {
        throw new Error(`Failed to upsert football_picks batch: ${error.message}`);
      }
      persisted += batch.length;
    }
    return persisted;
  }

  if (isProductionRuntime()) return 0;
  const db = getLocalDatabase();
  if (!db) return 0;

  const existingLockedIds = new Set<string>();
  const ids = Array.from(new Set(validRows.map((r) => String(r.fixture_id))));
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const placeholders = chunk.map(() => '?').join(', ');
    try {
      const exRows = db
        .prepare(`SELECT fixture_id, kickoff_time FROM football_picks WHERE fixture_id IN (${placeholders})`)
        .all(...chunk) as Array<{ fixture_id: string; kickoff_time: string | null }>;
      for (const existing of exRows) {
        const kMs = Date.parse(String(existing.kickoff_time || ''));
        if (Number.isFinite(kMs) && kMs <= nowMs) {
          existingLockedIds.add(String(existing.fixture_id));
        }
      }
    } catch (_) {}
  }

  const unlockedRows = validRows.filter((r) => !existingLockedIds.has(String(r.fixture_id)));
  if (unlockedRows.length === 0) return 0;

  const stmt = db.prepare(
    `INSERT INTO football_picks (
      fixture_id, competition_code, kickoff_time,
      market_code, market_name, selection, line,
      calibrated_probability, confidence_tier, price_source,
      bookmaker_odds, bookmaker_name, odds_recorded_at, record_hash,
      summary, reasoning_json, alternates_json,
      model_version, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(fixture_id) DO UPDATE SET
      competition_code = excluded.competition_code,
      kickoff_time = excluded.kickoff_time,
      market_code = excluded.market_code,
      market_name = excluded.market_name,
      selection = excluded.selection,
      line = excluded.line,
      calibrated_probability = excluded.calibrated_probability,
      confidence_tier = excluded.confidence_tier,
      price_source = excluded.price_source,
      bookmaker_odds = excluded.bookmaker_odds,
      bookmaker_name = excluded.bookmaker_name,
      odds_recorded_at = excluded.odds_recorded_at,
      record_hash = excluded.record_hash,
      summary = excluded.summary,
      reasoning_json = excluded.reasoning_json,
      alternates_json = excluded.alternates_json,
      model_version = excluded.model_version,
      recorded_at = excluded.recorded_at`
  );

  let persisted = 0;
  db.exec('BEGIN');
  try {
    for (const row of unlockedRows) {
      stmt.run(
        row.fixture_id,
        row.competition_code ?? null,
        row.kickoff_time ?? null,
        row.market_code ?? null,
        row.market_name ?? null,
        row.selection ?? null,
        row.line ?? null,
        row.calibrated_probability ?? null,
        row.confidence_tier ?? null,
        row.price_source ?? null,
        row.bookmaker_odds ?? null,
        row.bookmaker_name ?? null,
        row.odds_recorded_at ?? null,
        row.record_hash ?? null,
        row.summary,
        typeof row.reasoning_json === 'string'
          ? row.reasoning_json
          : JSON.stringify(row.reasoning_json || {}),
        typeof row.alternates_json === 'string'
          ? row.alternates_json
          : JSON.stringify(row.alternates_json || []),
        row.model_version ?? CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
        row.recorded_at ?? new Date().toISOString()
      );
      persisted++;
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    throw e;
  }
  return persisted;
}

export function persistOrLoadImmutableFootballExplanation(
  fixture: Fixture,
  evaluation: Pick<EvaluatedFixtureResult, 'topPick' | 'predictions' | 'noRecommendationReason'>,
  context?: FixtureContext
): WrittenMatchExplanation {
  const isUpcoming = fixture.status === 'TIMED' || fixture.status === 'SCHEDULED';
  const kickoffMs = Date.parse(fixture.kickoffTime);
  const isPreKickoff = isUpcoming && Number.isFinite(kickoffMs) && kickoffMs > Date.now();

  const existing = loadStoredFootballExplanation(fixture.id, {
    requireCurrentVersion: isPreKickoff,
  });
  const hasRealDataNow = Boolean(
    evaluation.topPick ||
      (evaluation.predictions && evaluation.predictions.length > 0) ||
      (context && !context.insufficientData && context.hasRealTeamStrength !== false)
  );
  const isStaleThinHistory =
    isPreKickoff && existing?.reasoning?.status === 'thin_history' && hasRealDataNow;
  const isStaleDisabledPreKickoff =
    isPreKickoff &&
    isDisabledRecommendationMarket({
      marketCode: existing?.reasoning?.topPick?.marketCode,
      marketName: existing?.reasoning?.topPick?.marketName,
      selection: existing?.reasoning?.topPick?.selection,
    });
  const isPoisonedPreKickoff =
    isPreKickoff &&
    existing &&
    (containsObjectObject(existing.activePickSelection) ||
      containsObjectObject(existing.activePickMarketScope) ||
      containsObjectObject(existing.fullSummary) ||
      containsObjectObject(existing.oneLineSummary));
  if (existing && !isStaleThinHistory && !isStaleDisabledPreKickoff && !isPoisonedPreKickoff) {
    return existing;
  }

  const generated = generateFootballExplanation({ fixture, evaluation, context });

  if (typeof window === 'undefined') {
    try {
      if (isPreKickoff && !isProductionRuntime()) {
        const db = getLocalDatabase();
        if (db) {
          const row = buildFootballPickDbRow({
            fixture,
            evaluation,
            context,
            explanation: generated,
          });
          if (isStrictlyPreKickoffRow(row, Date.now())) {
            db.prepare(
              `INSERT INTO football_picks (
                fixture_id, competition_code, kickoff_time,
                market_code, market_name, selection, line,
                calibrated_probability, confidence_tier, price_source,
                bookmaker_odds, bookmaker_name, odds_recorded_at, record_hash,
                summary, reasoning_json, alternates_json,
                model_version, recorded_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(fixture_id) DO UPDATE SET
                market_code = excluded.market_code,
                market_name = excluded.market_name,
                selection = excluded.selection,
                line = excluded.line,
                calibrated_probability = excluded.calibrated_probability,
                confidence_tier = excluded.confidence_tier,
                price_source = excluded.price_source,
                bookmaker_odds = excluded.bookmaker_odds,
                bookmaker_name = excluded.bookmaker_name,
                odds_recorded_at = excluded.odds_recorded_at,
                record_hash = excluded.record_hash,
                summary = excluded.summary,
                reasoning_json = excluded.reasoning_json,
                alternates_json = excluded.alternates_json,
                model_version = excluded.model_version,
                recorded_at = excluded.recorded_at`
            ).run(
              row.fixture_id,
              row.competition_code,
              row.kickoff_time,
              row.market_code,
              row.market_name,
              row.selection,
              row.line,
              row.calibrated_probability,
              row.confidence_tier,
              row.price_source,
              row.bookmaker_odds,
              row.bookmaker_name,
              row.odds_recorded_at,
              row.record_hash,
              row.summary,
              row.reasoning_json,
              row.alternates_json,
              row.model_version,
              row.recorded_at
            );
          }
        }
      }
    } catch {
      // Non-fatal persistence error; still return deterministic generated explanation
    }
  }

  return generated;
}
