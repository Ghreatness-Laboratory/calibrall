// CALIBRALL: Immutable Pre-Kickoff Football Explanation Persistence (SQLite)
// Stores deterministic model summaries & reasoning in `football_picks` strictly pre-kickoff.
// Never overwrites existing rows after kickoff or final score.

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
import { cleanDisplayText } from '@/lib/utils/formatText';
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
  isHidden: boolean;
  voidedReason: string | null;
  modelVersion: string | null;
  recordedAt: string | null;
}

export const CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION = 'v2.5.8';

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
      }
    | undefined;

  if (!row.summary) {
    return {
      fixtureId,
      writtenExplanation: null,
      serverStats: meta?.serverStats,
      noRecommendationReason: meta?.noRecommendationReason,
      isHidden: false,
      voidedReason: null,
      modelVersion,
      recordedAt,
    };
  }

  const homeName = cleanDisplayText(String(reasoning?.homeTeam || 'Home team'));
  const awayName = cleanDisplayText(String(reasoning?.awayTeam || 'Away team'));
  const fullSummary = cleanDisplayText(String(row.summary));
  const storedTopPick = reasoning?.topPick;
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
  const activeSelRaw = storedTopPick?.selection
    ? cleanDisplayText(storedTopPick.selection)
    : row.selection
    ? cleanDisplayText(row.selection)
    : undefined;
  const resolvedScope =
    activeCode && activeSelRaw
      ? resolveFootballMarketLabelAndScope({
          marketCode: activeCode,
          rawMarketName: storedTopPick?.marketName,
          rawSelection: activeSelRaw,
          homeTeam: homeName,
          awayTeam: awayName,
          period: storedTopPick?.period,
          side: storedTopPick?.side,
          multiGoalsMeta: storedTopPick?.multiGoalsMeta,
        })
      : null;
  const activeMarketScope =
    cleanDisplayText(
      meta?.activePickMarketScope ||
        storedTopPick?.marketScope ||
        resolvedScope?.marketScope ||
        ''
    ) || undefined;

  let loaded: WrittenMatchExplanation = {
    oneLineSummary: firstSentence(fullSummary),
    fullSummary,
    driverTiles: Array.isArray(meta?.driverTiles) ? meta!.driverTiles : undefined,
    marketBoard: Array.isArray(meta?.marketBoard) ? meta!.marketBoard : undefined,
    h2hPanel: meta?.h2hPanel,
    h2hShadowSummary: meta?.h2hShadowSummary,
    headlineSelectionReason: meta?.headlineSelectionReason,
    activePickMarketCode: activeCode,
    activePickMarketScope: activeMarketScope,
    activePickSelection: activeSelRaw,
    activePickProbability: storedCalProb,
    activePickTier: storedTier,
    reasoning,
    alternates,
    confidenceTier: storedTier,
    confidenceReason:
      typeof storedTopPick?.confidenceReason === 'string' && storedTopPick.confidenceReason
        ? storedTopPick.confidenceReason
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
            confidenceTier: storedTier,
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
}): Record<string, any> {
  const { fixture, evaluation, context } = params;
  const generated =
    params.explanation || generateFootballExplanation({ fixture, evaluation, context });
  const top = evaluation.topPick;
  const noRec = evaluation.noRecommendationReason || context?.noRecommendationReason || undefined;

  return {
    fixture_id: fixture.id,
    competition_code: fixture.competition?.code || null,
    kickoff_time: fixture.kickoffTime || null,
    market_code: top?.marketCode || null,
    market_name: top ? cleanDisplayText(top.marketName) : null,
    selection: generated.activePickSelection || (top ? cleanDisplayText(top.selection) : null),
    calibrated_probability: top
      ? Number(Math.max(0, Math.min(1, top.calibratedProbability ?? top.modelProbability)).toFixed(6))
      : null,
    confidence_tier: top?.confidenceTier || null,
    price_source: top
      ? cleanDisplayText(top.priceSource || (top.marketOdds ? 'Verified Odds' : 'Model line, no market price'))
      : null,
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
      },
    }),
    alternates_json: JSON.stringify(generated.alternates || []),
    model_version: CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
    recorded_at: generated.generatedAt,
  };
}

/**
 * Batch-upserts precomputed football picks & serverStats metadata into `football_picks`
 * on Supabase Postgres (production) or local SQLite (dev/test).
 */
export async function upsertFootballPicksBatch(rows: Array<Record<string, any>>): Promise<number> {
  if (typeof window !== 'undefined' || rows.length === 0) return 0;

  const { getSupabaseServiceClient } = await import('@/lib/supabase/serverAuth');
  const serviceClient = getSupabaseServiceClient();

  if (serviceClient) {
    let persisted = 0;
    for (let i = 0; i < rows.length; i += 100) {
      const batch = rows.slice(i, i + 100).map((r) => ({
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

  const stmt = db.prepare(
    `INSERT INTO football_picks (
      fixture_id, competition_code, kickoff_time,
      market_code, market_name, selection,
      calibrated_probability, confidence_tier, price_source,
      summary, reasoning_json, alternates_json,
      model_version, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(fixture_id) DO UPDATE SET
      competition_code = excluded.competition_code,
      kickoff_time = excluded.kickoff_time,
      market_code = excluded.market_code,
      market_name = excluded.market_name,
      selection = excluded.selection,
      calibrated_probability = excluded.calibrated_probability,
      confidence_tier = excluded.confidence_tier,
      price_source = excluded.price_source,
      summary = excluded.summary,
      reasoning_json = excluded.reasoning_json,
      alternates_json = excluded.alternates_json,
      model_version = excluded.model_version,
      recorded_at = excluded.recorded_at`
  );

  let persisted = 0;
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      stmt.run(
        row.fixture_id,
        row.competition_code ?? null,
        row.kickoff_time ?? null,
        row.market_code ?? null,
        row.market_name ?? null,
        row.selection ?? null,
        row.calibrated_probability ?? null,
        row.confidence_tier ?? null,
        row.price_source ?? null,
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
  if (existing && !isStaleThinHistory && !isStaleDisabledPreKickoff) {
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
          db.prepare(
            `INSERT INTO football_picks (
              fixture_id, competition_code, kickoff_time,
              market_code, market_name, selection,
              calibrated_probability, confidence_tier, price_source,
              summary, reasoning_json, alternates_json,
              model_version, recorded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(fixture_id) DO UPDATE SET
              market_code = excluded.market_code,
              market_name = excluded.market_name,
              selection = excluded.selection,
              calibrated_probability = excluded.calibrated_probability,
              confidence_tier = excluded.confidence_tier,
              price_source = excluded.price_source,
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
            row.calibrated_probability,
            row.confidence_tier,
            row.price_source,
            row.summary,
            row.reasoning_json,
            row.alternates_json,
            row.model_version,
            row.recorded_at
          );
        }
      }
    } catch {
      // Non-fatal persistence error; still return deterministic generated explanation
    }
  }

  return generated;
}
