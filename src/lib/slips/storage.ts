import {
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import type { SlipRiskLevel } from '@/lib/tiers';
import type { SlipAbStoredPairRow } from './slipAbEvaluation';
import {
  DailySlipLegRecord,
  DailySlipRecordRow,
  SlipCandidateLeg,
  SlipOddsBasis,
  SlipOddsBandId,
} from './types';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  if (raw && typeof raw === 'object') {
    return raw as T;
  }
  return fallback;
}

/**
 * Returns fixture IDs that have an unresolved error-severity row in explanation_issues.
 */
export async function getFlaggedExplanationFixtureIds(): Promise<Set<string>> {
  const flagged = new Set<string>();
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();

    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('explanation_issues')
        .select('fixture_id')
        .eq('severity', 'error');
      if (!error && Array.isArray(data)) {
        for (const r of data) {
          if (r?.fixture_id) flagged.add(String(r.fixture_id));
        }
      }
      return flagged;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const rows = db
          .prepare(`SELECT DISTINCT fixture_id FROM explanation_issues WHERE severity = 'error'`)
          .all() as Array<{ fixture_id?: string }>;
        for (const r of rows) {
          if (r?.fixture_id) flagged.add(String(r.fixture_id));
        }
      }
    }
  } catch {
    // Non-fatal: empty set if table has no records yet
  }
  return flagged;
}

export async function getSlipBuildUsageToday(userId: string, dateIso: string): Promise<number> {
  if (!userId || !dateIso) return 0;
  const id = `${userId}:${dateIso}`;
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('slip_build_usage')
        .select('build_count')
        .eq('id', id)
        .maybeSingle();
      if (!error && data && typeof data.build_count === 'number') {
        return data.build_count;
      }
      return 0;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const row = db
          .prepare('SELECT build_count FROM slip_build_usage WHERE id = ?')
          .get(id) as { build_count?: number } | undefined;
        return Number(row?.build_count || 0);
      }
    }
  } catch {
    // ignore
  }
  return 0;
}

export async function incrementSlipBuildUsageToday(userId: string, dateIso: string): Promise<number> {
  if (!userId || !dateIso) return 0;
  const id = `${userId}:${dateIso}`;
  const nowIso = new Date().toISOString();
  const current = await getSlipBuildUsageToday(userId, dateIso);
  const nextCount = current + 1;

  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { error } = await serviceClient.from('slip_build_usage').upsert(
        {
          id,
          user_id: userId,
          usage_date: dateIso,
          build_count: nextCount,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
      if (!error) return nextCount;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(`
          INSERT INTO slip_build_usage (id, user_id, usage_date, build_count, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            build_count = slip_build_usage.build_count + 1,
            updated_at = excluded.updated_at
        `).run(id, userId, dateIso, 1, nowIso);
        const row = db
          .prepare('SELECT build_count FROM slip_build_usage WHERE id = ?')
          .get(id) as { build_count?: number } | undefined;
        return Number(row?.build_count || nextCount);
      }
    }
  } catch {
    // Non-fatal
  }
  return nextCount;
}

function mapDailySlipRow(
  raw: any,
  recordSource: 'daily_preset' | 'built_slip' = 'daily_preset'
): DailySlipRecordRow {
  const legs = safeJsonParse<DailySlipLegRecord[]>(raw.legs_json, []);
  return {
    id: String(raw.id),
    recordSource,
    recordDate: String(raw.record_date || raw.slip_date || ''),
    targetOdds: Number(raw.target_odds),
    rankIndex:
      raw.rank_index !== null && raw.rank_index !== undefined
        ? Number(raw.rank_index)
        : undefined,
    style:
      raw.style === 'balanced' ||
      raw.style === 'bold' ||
      raw.style === 'safe' ||
      raw.style === 'daily_best'
        ? raw.style
        : 'safest',
    oddsBasis: raw.odds_basis === 'model_fair' ? 'model_fair' : 'real',
    combinedOdds: Number(raw.combined_odds),
    combinedProbability: Number(raw.combined_probability),
    rawJointProbability:
      raw.raw_joint_probability !== null && raw.raw_joint_probability !== undefined
        ? Number(raw.raw_joint_probability)
        : null,
    totalMarginCostPct:
      raw.total_margin_cost_pct !== null && raw.total_margin_cost_pct !== undefined
        ? Number(raw.total_margin_cost_pct)
        : null,
    settledOdds:
      raw.settled_odds !== null && raw.settled_odds !== undefined ? Number(raw.settled_odds) : null,
    status:
      raw.status === 'WON' || raw.status === 'LOST' || raw.status === 'VOID'
        ? raw.status
        : 'PENDING',
    legsCount: Number(raw.legs_count || legs.length),
    activeLegsCount: Number(
      raw.active_legs_count ??
        legs.filter((l) => l.legStatus !== 'VOID' && l.legStatus !== 'PUSH').length
    ),
    voidedLegsCount: Number(
      raw.voided_legs_count ??
        legs.filter((l) => l.legStatus === 'VOID' || l.legStatus === 'PUSH').length
    ),
    legs,
    createdAt: String(raw.created_at),
    firstKickoffUtc: String(raw.first_kickoff_utc),
    settledAt: raw.settled_at ? String(raw.settled_at) : null,
  };
}

const DAILY_SLIP_COLUMNS =
  'id, record_date, slip_date, target_odds, rank_index, style, odds_basis, combined_odds, combined_probability, raw_joint_probability, total_margin_cost_pct, settled_odds, status, legs_count, active_legs_count, voided_legs_count, legs_json, created_at, first_kickoff_utc, settled_at';

const BUILT_SLIP_COLUMNS =
  'id, record_date, target_odds, style, odds_basis, combined_odds, combined_probability, raw_joint_probability, total_margin_cost_pct, settled_odds, status, legs_count, active_legs_count, voided_legs_count, legs_json, created_at, first_kickoff_utc, settled_at';

const SLIP_AB_PAIR_COLUMNS =
  'id, parent_source, record_date, odds_band, target_odds, risk_level, odds_basis, served_variant, builder_combined_odds, builder_combined_probability, builder_legs_json, builder_status, builder_settled_odds, control_combined_odds, control_combined_probability, control_legs_json, control_status, control_settled_odds, created_at, settled_at';

export async function getDailySlipsForDate(dateIso: string): Promise<DailySlipRecordRow[]> {
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('daily_slip_sets')
        .select(DAILY_SLIP_COLUMNS)
        .eq('slip_date', dateIso)
        .order('target_odds', { ascending: true });
      if (!error && Array.isArray(data)) {
        return data.map((r) => mapDailySlipRow(r, 'daily_preset'));
      }
      return [];
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const rows = db
          .prepare(
            `SELECT ${DAILY_SLIP_COLUMNS} FROM daily_slip_sets WHERE COALESCE(record_date, slip_date) = ? ORDER BY target_odds ASC`
          )
          .all(dateIso);
        return (rows || []).map((r: any) => mapDailySlipRow(r, 'daily_preset'));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function listDailySlipRecordRows(limit: number = 90): Promise<DailySlipRecordRow[]> {
  const safeLimit = Math.max(1, Math.min(2000, limit));
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('daily_slip_sets')
        .select(DAILY_SLIP_COLUMNS)
        .order('slip_date', { ascending: false })
        .order('target_odds', { ascending: true })
        .limit(safeLimit);
      if (!error && Array.isArray(data)) {
        return data.map((r) => mapDailySlipRow(r, 'daily_preset'));
      }
      return [];
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const rows = db
          .prepare(
            `SELECT ${DAILY_SLIP_COLUMNS} FROM daily_slip_sets ORDER BY COALESCE(record_date, slip_date) DESC, target_odds ASC LIMIT ?`
          )
          .all(safeLimit);
        return (rows || []).map((r: any) => mapDailySlipRow(r, 'daily_preset'));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function listBuiltSlipRecordRows(limit: number = 120): Promise<DailySlipRecordRow[]> {
  const safeLimit = Math.max(1, Math.min(2000, limit));
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('built_slip_records')
        .select(BUILT_SLIP_COLUMNS)
        .order('record_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (!error && Array.isArray(data)) {
        return data.map((r) => mapDailySlipRow(r, 'built_slip'));
      }
      return [];
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const rows = db
          .prepare(
            `SELECT ${BUILT_SLIP_COLUMNS} FROM built_slip_records ORDER BY record_date DESC, created_at DESC LIMIT ?`
          )
          .all(safeLimit);
        return (rows || []).map((r: any) => mapDailySlipRow(r, 'built_slip'));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function listAllSlipRecordRows(limit: number = 150): Promise<DailySlipRecordRow[]> {
  const [dailyRows, builtRows] = await Promise.all([
    listDailySlipRecordRows(limit),
    listBuiltSlipRecordRows(limit),
  ]);
  const combined = [...builtRows, ...dailyRows];
  combined.sort((a, b) => {
    const dateCmp = String(b.recordDate || '').localeCompare(String(a.recordDate || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return combined.slice(0, limit);
}

export async function saveDailySlipRecordRows(rows: DailySlipRecordRow[]): Promise<number> {
  if (!rows || rows.length === 0) return 0;
  try {
    const payload = rows.map((r, idx) => ({
      id: r.id,
      slip_date: r.recordDate,
      sport_scope: 'all',
      target_odds: r.targetOdds,
      rank_index: r.rankIndex ?? idx + 1,
      style: r.style,
      status: r.status,
      combined_odds: r.combinedOdds,
      settled_odds: r.settledOdds,
      combined_probability: r.combinedProbability,
      raw_joint_probability: r.rawJointProbability ?? null,
      total_margin_cost_pct: r.totalMarginCostPct ?? null,
      legs_count: r.legsCount,
      includes_model_fair: r.oddsBasis === 'model_fair' ? 1 : 0,
      first_kickoff_utc: r.firstKickoffUtc,
      legs_json: JSON.stringify(r.legs),
      created_at: r.createdAt,
      settled_at: r.settledAt,
      record_date: r.recordDate,
      odds_basis: r.oddsBasis,
      active_legs_count: r.activeLegsCount,
      voided_legs_count: r.voidedLegsCount,
    }));

    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const supaPayload = payload.map((p) => ({
        ...p,
        includes_model_fair: p.includes_model_fair === 1,
      }));
      const { error } = await serviceClient
        .from('daily_slip_sets')
        .upsert(supaPayload, { onConflict: 'id' });
      if (!error) return payload.length;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const stmt = db.prepare(`
          INSERT OR IGNORE INTO daily_slip_sets (
            id, slip_date, sport_scope, target_odds, rank_index, style, status,
            combined_odds, settled_odds, combined_probability, raw_joint_probability,
            total_margin_cost_pct, legs_count, includes_model_fair, first_kickoff_utc,
            legs_json, created_at, settled_at, record_date, odds_basis,
            active_legs_count, voided_legs_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        db.exec('BEGIN');
        try {
          for (const p of payload) {
            stmt.run(
              p.id,
              p.slip_date,
              p.sport_scope,
              p.target_odds,
              p.rank_index,
              p.style,
              p.status,
              p.combined_odds,
              p.settled_odds,
              p.combined_probability,
              p.raw_joint_probability,
              p.total_margin_cost_pct,
              p.legs_count,
              p.includes_model_fair,
              p.first_kickoff_utc,
              p.legs_json,
              p.created_at,
              p.settled_at,
              p.record_date,
              p.odds_basis,
              p.active_legs_count,
              p.voided_legs_count
            );
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        return payload.length;
      }
    }
  } catch {
    // ignore
  }
  return 0;
}

export async function saveBuiltSlipRecordRow(row: DailySlipRecordRow): Promise<boolean> {
  try {
    const payload = {
      id: row.id,
      record_date: row.recordDate,
      target_odds: row.targetOdds,
      style: row.style,
      odds_basis: row.oddsBasis,
      combined_odds: row.combinedOdds,
      combined_probability: row.combinedProbability,
      raw_joint_probability: row.rawJointProbability ?? null,
      total_margin_cost_pct: row.totalMarginCostPct ?? null,
      settled_odds: row.settledOdds,
      status: row.status,
      legs_count: row.legsCount,
      active_legs_count: row.activeLegsCount,
      voided_legs_count: row.voidedLegsCount,
      legs_json: JSON.stringify(row.legs),
      created_at: row.createdAt,
      first_kickoff_utc: row.firstKickoffUtc,
      settled_at: row.settledAt,
    };

    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { error } = await serviceClient
        .from('built_slip_records')
        .upsert(payload, { onConflict: 'id' });
      return !error;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(`
          INSERT INTO built_slip_records (
            id, record_date, target_odds, style, odds_basis, combined_odds,
            combined_probability, raw_joint_probability, total_margin_cost_pct,
            settled_odds, status, legs_count, active_legs_count, voided_legs_count,
            legs_json, created_at, first_kickoff_utc, settled_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            combined_odds = excluded.combined_odds,
            combined_probability = excluded.combined_probability,
            raw_joint_probability = excluded.raw_joint_probability,
            total_margin_cost_pct = excluded.total_margin_cost_pct,
            legs_json = excluded.legs_json
        `).run(
          payload.id,
          payload.record_date,
          payload.target_odds,
          payload.style,
          payload.odds_basis,
          payload.combined_odds,
          payload.combined_probability,
          payload.raw_joint_probability,
          payload.total_margin_cost_pct,
          payload.settled_odds,
          payload.status,
          payload.legs_count,
          payload.active_legs_count,
          payload.voided_legs_count,
          payload.legs_json,
          payload.created_at,
          payload.first_kickoff_utc,
          payload.settled_at
        );
        return true;
      }
    }
  } catch {
    // Non-fatal
  }
  return false;
}

export async function updateDailySlipSettlement(params: {
  id: string;
  recordSource?: 'daily_preset' | 'built_slip';
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  settledOdds: number | null;
  activeLegsCount: number;
  voidedLegsCount: number;
  legs: DailySlipLegRecord[];
  settledAt: string | null;
}): Promise<void> {
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    const legsJson = JSON.stringify(params.legs);
    const patch = {
      status: params.status,
      settled_odds: params.settledOdds,
      active_legs_count: params.activeLegsCount,
      voided_legs_count: params.voidedLegsCount,
      legs_json: legsJson,
      settled_at: params.settledAt,
    };

    if (backend.isRemoteSupabase && serviceClient) {
      const table = params.recordSource === 'built_slip' ? 'built_slip_records' : 'daily_slip_sets';
      await serviceClient.from(table).update(patch).eq('id', params.id);
      return;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const table = params.recordSource === 'built_slip' ? 'built_slip_records' : 'daily_slip_sets';
        db.prepare(
          `UPDATE ${table}
           SET status = ?, settled_odds = ?, active_legs_count = ?, voided_legs_count = ?, legs_json = ?, settled_at = ?
           WHERE id = ?`
        ).run(
          params.status,
          params.settledOdds,
          params.activeLegsCount,
          params.voidedLegsCount,
          legsJson,
          params.settledAt,
          params.id
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

export interface SettlementMatchScore {
  id: string;
  sport: 'football' | 'basketball';
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  homeHtScore?: number | null;
  awayHtScore?: number | null;
  homeH1Score?: number | null;
  awayH1Score?: number | null;
  homeCorners?: number | null;
  awayCorners?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  goalEvents?: Array<{ minute: number; team: 'home' | 'away'; scorer?: string }>;
}

export async function loadSettlementScoresForMatchIds(
  footballIds: string[],
  basketballIds: string[]
): Promise<Map<string, SettlementMatchScore>> {
  const scores = new Map<string, SettlementMatchScore>();
  const cleanFootIds = Array.from(new Set(footballIds.filter(Boolean)));
  const cleanBbIds = Array.from(new Set(basketballIds.filter(Boolean)));

  const parseFootballPayload = (row: any): SettlementMatchScore | null => {
    const payload = safeJsonParse<Record<string, any>>(row.payload_json, {});
    const homeScore =
      row.home_score !== null && row.home_score !== undefined
        ? Number(row.home_score)
        : payload?.score?.home ?? null;
    const awayScore =
      row.away_score !== null && row.away_score !== undefined
        ? Number(row.away_score)
        : payload?.score?.away ?? null;
    return {
      id: String(row.id),
      sport: 'football',
      status: String(row.status || payload?.status || ''),
      homeScore: Number.isFinite(Number(homeScore)) ? Number(homeScore) : null,
      awayScore: Number.isFinite(Number(awayScore)) ? Number(awayScore) : null,
      homeHtScore:
        row.home_half_time_score !== null && row.home_half_time_score !== undefined
          ? Number(row.home_half_time_score)
          : payload?.score?.halfTimeHome ?? null,
      awayHtScore:
        row.away_half_time_score !== null && row.away_half_time_score !== undefined
          ? Number(row.away_half_time_score)
          : payload?.score?.halfTimeAway ?? null,
      homeCorners: row.home_corners ?? null,
      awayCorners: row.away_corners ?? null,
      homeYellowCards: row.home_yellow_cards ?? null,
      awayYellowCards: row.away_yellow_cards ?? null,
      homeRedCards: row.home_red_cards ?? null,
      awayRedCards: row.away_red_cards ?? null,
      goalEvents: Array.isArray(payload?.goalEvents) ? payload.goalEvents : undefined,
    };
  };

  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();

    if (backend.isRemoteSupabase && serviceClient) {
      if (cleanFootIds.length > 0) {
        const [{ data: fixRows }, { data: matchRows }] = await Promise.all([
          serviceClient.from('fixtures').select('id, status, payload_json').in('id', cleanFootIds),
          serviceClient
            .from('matches')
            .select(
              'id, status, home_score, away_score, home_half_time_score, away_half_time_score, home_corners, away_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards'
            )
            .in('id', cleanFootIds),
        ]);
        for (const r of fixRows || []) {
          const parsed = parseFootballPayload(r);
          if (parsed) scores.set(parsed.id, parsed);
        }
        for (const r of matchRows || []) {
          const parsed = parseFootballPayload(r);
          if (parsed && (!scores.has(parsed.id) || parsed.status === 'FINISHED')) {
            const prev = scores.get(parsed.id);
            scores.set(parsed.id, {
              ...parsed,
              goalEvents: parsed.goalEvents ?? prev?.goalEvents,
            });
          }
        }
      }

      if (cleanBbIds.length > 0) {
        const { data: bbRows } = await serviceClient
          .from('bb_games')
          .select('id, status, home_pts, away_pts, h1_home_pts, h1_away_pts')
          .in('id', cleanBbIds);
        for (const r of bbRows || []) {
          scores.set(String(r.id), {
            id: String(r.id),
            sport: 'basketball',
            status: String(r.status || ''),
            homeScore: r.home_pts !== null && r.home_pts !== undefined ? Number(r.home_pts) : null,
            awayScore: r.away_pts !== null && r.away_pts !== undefined ? Number(r.away_pts) : null,
            homeH1Score: r.h1_home_pts !== null && r.h1_home_pts !== undefined ? Number(r.h1_home_pts) : null,
            awayH1Score: r.h1_away_pts !== null && r.h1_away_pts !== undefined ? Number(r.h1_away_pts) : null,
          });
        }
      }
      return scores;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        if (cleanFootIds.length > 0) {
          const placeholders = cleanFootIds.map(() => '?').join(', ');
          const fixRows = db
            .prepare(`SELECT id, status, payload_json FROM fixtures WHERE id IN (${placeholders})`)
            .all(...cleanFootIds);
          for (const r of fixRows || []) {
            const parsed = parseFootballPayload(r);
            if (parsed) scores.set(parsed.id, parsed);
          }
          const matchRows = db
            .prepare(
              `SELECT id, status, home_score, away_score, home_half_time_score, away_half_time_score, home_corners, away_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards FROM matches WHERE id IN (${placeholders})`
            )
            .all(...cleanFootIds);
          for (const r of matchRows || []) {
            const parsed = parseFootballPayload(r);
            if (parsed && (!scores.has(parsed.id) || parsed.status === 'FINISHED')) {
              const prev = scores.get(parsed.id);
              scores.set(parsed.id, {
                ...parsed,
                goalEvents: parsed.goalEvents ?? prev?.goalEvents,
              });
            }
          }
        }

        if (cleanBbIds.length > 0) {
          const placeholders = cleanBbIds.map(() => '?').join(', ');
          const bbRows = db
            .prepare(
              `SELECT id, status, home_pts, away_pts, h1_home_pts, h1_away_pts FROM bb_games WHERE id IN (${placeholders})`
            )
            .all(...cleanBbIds) as any[];
          for (const r of bbRows || []) {
            scores.set(String(r.id), {
              id: String(r.id),
              sport: 'basketball',
              status: String(r.status || ''),
              homeScore: r.home_pts !== null && r.home_pts !== undefined ? Number(r.home_pts) : null,
              awayScore: r.away_pts !== null && r.away_pts !== undefined ? Number(r.away_pts) : null,
              homeH1Score:
                r.h1_home_pts !== null && r.h1_home_pts !== undefined ? Number(r.h1_home_pts) : null,
              awayH1Score:
                r.h1_away_pts !== null && r.h1_away_pts !== undefined ? Number(r.h1_away_pts) : null,
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
  return scores;
}

function mapSlipAbPairRow(raw: any): SlipAbStoredPairRow {
  const builderLegs = safeJsonParse<DailySlipLegRecord[]>(raw.builder_legs_json, []);
  const controlLegs = safeJsonParse<DailySlipLegRecord[]>(raw.control_legs_json, []);
  const normStatus = (val: unknown): 'PENDING' | 'WON' | 'LOST' | 'VOID' =>
    val === 'WON' || val === 'LOST' || val === 'VOID' ? val : 'PENDING';
  const normBand = (val: unknown): SlipOddsBandId =>
    val === '1.5_to_2.5' ||
    val === '2.5_to_4.5' ||
    val === '4.5_to_10' ||
    val === '10_to_50' ||
    val === '50_plus'
      ? val
      : '1.5_to_2.5';
  const normRisk = (val: unknown): SlipRiskLevel =>
    val === 'balanced' || val === 'bold' ? val : 'safe';

  return {
    id: String(raw.id),
    parentSource: raw.parent_source === 'daily_preset' ? 'daily_preset' : 'built_slip',
    recordDate: String(raw.record_date || ''),
    oddsBand: normBand(raw.odds_band),
    targetOdds: Number(raw.target_odds) || 2.0,
    riskLevel: normRisk(raw.risk_level),
    oddsBasis: raw.odds_basis === 'model_fair' ? 'model_fair' : 'real',
    servedVariant: raw.served_variant === 'builder' ? 'builder' : 'control',
    builderCombinedOdds: Number(raw.builder_combined_odds) || 1,
    builderCombinedProbability: Number(raw.builder_combined_probability) || 0,
    builderLegs,
    builderStatus: normStatus(raw.builder_status),
    builderSettledOdds:
      raw.builder_settled_odds !== null && raw.builder_settled_odds !== undefined
        ? Number(raw.builder_settled_odds)
        : null,
    controlCombinedOdds: Number(raw.control_combined_odds) || 1,
    controlCombinedProbability: Number(raw.control_combined_probability) || 0,
    controlLegs,
    controlStatus: normStatus(raw.control_status),
    controlSettledOdds:
      raw.control_settled_odds !== null && raw.control_settled_odds !== undefined
        ? Number(raw.control_settled_odds)
        : null,
    createdAt: String(raw.created_at || ''),
    settledAt: raw.settled_at ? String(raw.settled_at) : null,
  };
}

export async function listSlipAbPairRows(limit: number = 1000): Promise<SlipAbStoredPairRow[]> {
  const safeLimit = Math.max(1, Math.min(3000, limit));
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('slip_ab_records')
        .select(SLIP_AB_PAIR_COLUMNS)
        .order('record_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (!error && Array.isArray(data)) {
        return data.map(mapSlipAbPairRow);
      }
      return [];
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const rows = db
          .prepare(
            `SELECT ${SLIP_AB_PAIR_COLUMNS} FROM slip_ab_records ORDER BY record_date DESC, created_at DESC LIMIT ?`
          )
          .all(safeLimit);
        return (rows || []).map(mapSlipAbPairRow);
      }
    }
  } catch {
    // Non-fatal
  }
  return [];
}

export async function saveSlipAbPairRow(row: SlipAbStoredPairRow): Promise<boolean> {
  try {
    const payload = {
      id: row.id,
      parent_source: row.parentSource,
      record_date: row.recordDate,
      odds_band: row.oddsBand,
      target_odds: row.targetOdds,
      risk_level: row.riskLevel,
      odds_basis: row.oddsBasis,
      served_variant: row.servedVariant,
      builder_combined_odds: row.builderCombinedOdds,
      builder_combined_probability: row.builderCombinedProbability,
      builder_legs_json: JSON.stringify(row.builderLegs),
      builder_status: row.builderStatus,
      builder_settled_odds: row.builderSettledOdds,
      control_combined_odds: row.controlCombinedOdds,
      control_combined_probability: row.controlCombinedProbability,
      control_legs_json: JSON.stringify(row.controlLegs),
      control_status: row.controlStatus,
      control_settled_odds: row.controlSettledOdds,
      created_at: row.createdAt,
      settled_at: row.settledAt,
    };

    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { error } = await serviceClient
        .from('slip_ab_records')
        .upsert(payload, { onConflict: 'id' });
      return !error;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(`
          INSERT INTO slip_ab_records (
            id, parent_source, record_date, odds_band, target_odds, risk_level, odds_basis,
            served_variant, builder_combined_odds, builder_combined_probability, builder_legs_json,
            builder_status, builder_settled_odds, control_combined_odds, control_combined_probability,
            control_legs_json, control_status, control_settled_odds, created_at, settled_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            served_variant = excluded.served_variant,
            builder_combined_odds = excluded.builder_combined_odds,
            builder_combined_probability = excluded.builder_combined_probability,
            builder_legs_json = excluded.builder_legs_json,
            control_combined_odds = excluded.control_combined_odds,
            control_combined_probability = excluded.control_combined_probability,
            control_legs_json = excluded.control_legs_json
        `).run(
          payload.id,
          payload.parent_source,
          payload.record_date,
          payload.odds_band,
          payload.target_odds,
          payload.risk_level,
          payload.odds_basis,
          payload.served_variant,
          payload.builder_combined_odds,
          payload.builder_combined_probability,
          payload.builder_legs_json,
          payload.builder_status,
          payload.builder_settled_odds,
          payload.control_combined_odds,
          payload.control_combined_probability,
          payload.control_legs_json,
          payload.control_status,
          payload.control_settled_odds,
          payload.created_at,
          payload.settled_at
        );
        return true;
      }
    }
  } catch {
    // Non-fatal
  }
  return false;
}

export async function updateSlipAbPairSettlement(params: {
  id: string;
  builderLegs: DailySlipLegRecord[];
  builderStatus: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  builderSettledOdds: number | null;
  controlLegs: DailySlipLegRecord[];
  controlStatus: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  controlSettledOdds: number | null;
  settledAt: string | null;
}): Promise<void> {
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    const patch = {
      builder_legs_json: JSON.stringify(params.builderLegs),
      builder_status: params.builderStatus,
      builder_settled_odds: params.builderSettledOdds,
      control_legs_json: JSON.stringify(params.controlLegs),
      control_status: params.controlStatus,
      control_settled_odds: params.controlSettledOdds,
      settled_at: params.settledAt,
    };

    if (backend.isRemoteSupabase && serviceClient) {
      await serviceClient.from('slip_ab_records').update(patch).eq('id', params.id);
      return;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(
          `UPDATE slip_ab_records
           SET builder_legs_json = ?, builder_status = ?, builder_settled_odds = ?,
               control_legs_json = ?, control_status = ?, control_settled_odds = ?, settled_at = ?
           WHERE id = ?`
        ).run(
          patch.builder_legs_json,
          patch.builder_status,
          patch.builder_settled_odds,
          patch.control_legs_json,
          patch.control_status,
          patch.control_settled_odds,
          patch.settled_at,
          params.id
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

export async function getBuiltSlipRecordById(id: string): Promise<DailySlipRecordRow | null> {
  if (!id) return null;
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('built_slip_records')
        .select(BUILT_SLIP_COLUMNS)
        .eq('id', id)
        .maybeSingle();
      if (!error && data) {
        return mapDailySlipRow(data, 'built_slip');
      }
      return null;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const row = db
          .prepare(`SELECT ${BUILT_SLIP_COLUMNS} FROM built_slip_records WHERE id = ?`)
          .get(id);
        return row ? mapDailySlipRow(row, 'built_slip') : null;
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

export async function readDailySlipCandidates(params: {
  candidateDate: string;
  oddsBasis: SlipOddsBasis;
  bestPriceComparison: boolean;
  maxStalenessMinutes?: number;
  nowMs?: number;
}): Promise<{ candidates: SlipCandidateLeg[]; computedAt: string | null } | null> {
  const maxStaleMs = (params.maxStalenessMinutes ?? 20) * 60_000;
  const nowMs = params.nowMs ?? Date.now();
  const bestFlag = params.bestPriceComparison ? 1 : 0;

  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();

    let rawRows: any[] = [];
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('daily_slip_candidates')
        .select('leg_json, computed_at')
        .eq('candidate_date', params.candidateDate)
        .eq('odds_basis', params.oddsBasis)
        .eq('best_price_comparison', bestFlag)
        .order('kickoff_time', { ascending: true });
      if (error || !Array.isArray(data) || data.length === 0) {
        return null;
      }
      rawRows = data;
    } else if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (!db) return null;
      rawRows = db
        .prepare(
          `SELECT leg_json, computed_at
           FROM daily_slip_candidates
           WHERE candidate_date = ? AND odds_basis = ? AND best_price_comparison = ?
           ORDER BY kickoff_time ASC`
        )
        .all(params.candidateDate, params.oddsBasis, bestFlag) as any[];
      if (!rawRows || rawRows.length === 0) {
        return null;
      }
    } else {
      return null;
    }

    let newestComputedMs = 0;
    let newestComputedAt: string | null = null;
    const candidates: SlipCandidateLeg[] = [];
    for (const r of rawRows) {
      const cMs = r.computed_at ? Date.parse(String(r.computed_at)) : 0;
      if (Number.isFinite(cMs) && cMs > newestComputedMs) {
        newestComputedMs = cMs;
        newestComputedAt = String(r.computed_at);
      }
      const leg = safeJsonParse<SlipCandidateLeg | null>(r.leg_json, null);
      if (leg && leg.matchId && leg.marketCode) {
        candidates.push(leg);
      }
    }

    if (candidates.length === 0 || !newestComputedMs || nowMs - newestComputedMs > maxStaleMs) {
      return null;
    }

    return { candidates, computedAt: newestComputedAt };
  } catch {
    return null;
  }
}

export async function upsertDailySlipCandidates(params: {
  candidateDate: string;
  oddsBasis: SlipOddsBasis;
  bestPriceComparison: boolean;
  candidates: SlipCandidateLeg[];
  computedAt?: string;
}): Promise<number> {
  const bestFlag = params.bestPriceComparison ? 1 : 0;
  const computedAt = params.computedAt || new Date().toISOString();

  try {
    const rows = params.candidates.map((leg) => ({
      id: `${params.candidateDate}:${params.oddsBasis}:${bestFlag}:${leg.matchId}:${leg.marketCode}`,
      candidate_date: params.candidateDate,
      sport: leg.sport,
      fixture_id: leg.matchId,
      competition_id: leg.competitionId,
      market_code: leg.marketCode,
      market_group: leg.marketGroup,
      kickoff_time: leg.kickoffTime,
      odds_basis: params.oddsBasis,
      best_price_comparison: bestFlag,
      leg_json: JSON.stringify(leg),
      computed_at: computedAt,
    }));

    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      await serviceClient
        .from('daily_slip_candidates')
        .delete()
        .eq('candidate_date', params.candidateDate)
        .eq('odds_basis', params.oddsBasis)
        .eq('best_price_comparison', bestFlag);
      if (rows.length > 0) {
        const { error } = await serviceClient
          .from('daily_slip_candidates')
          .upsert(rows, { onConflict: 'id' });
        if (error) return 0;
      }
      return rows.length;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (!db) return 0;
      db.exec('BEGIN');
      try {
        db.prepare(
          `DELETE FROM daily_slip_candidates
           WHERE candidate_date = ? AND odds_basis = ? AND best_price_comparison = ?`
        ).run(params.candidateDate, params.oddsBasis, bestFlag);

        if (rows.length > 0) {
          const stmt = db.prepare(`
            INSERT INTO daily_slip_candidates (
              id, candidate_date, sport, fixture_id, competition_id,
              market_code, market_group, kickoff_time, odds_basis,
              best_price_comparison, leg_json, computed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (const p of rows) {
            stmt.run(
              p.id,
              p.candidate_date,
              p.sport,
              p.fixture_id,
              p.competition_id,
              p.market_code,
              p.market_group,
              p.kickoff_time,
              p.odds_basis,
              p.best_price_comparison,
              p.leg_json,
              p.computed_at
            );
          }
        }
        db.exec('COMMIT');
        return rows.length;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return 0;
}


