import crypto from 'node:crypto';
import {
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import {
  AdminScannedSlipsSummary,
  ConfirmedScannedSlipLeg,
  SavedScannedSlip,
  Stage2AnalysisCounts,
} from './scannerTypes';

function ensureLocalSlipScanTables(db: any): void {
  if (!db) return;
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS slip_scan_usage (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        usage_date TEXT NOT NULL,
        scan_count INTEGER NOT NULL DEFAULT 0,
        last_scan_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, usage_date)
      );
      CREATE TABLE IF NOT EXISTS scanned_slips (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        bookmaker_name TEXT,
        total_odds REAL,
        total_odds_read REAL,
        total_odds_recomputed REAL,
        stake REAL,
        legs TEXT,
        legs_json TEXT NOT NULL,
        source TEXT,
        status TEXT,
        confirmed_for_stage2 INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS scanned_slip_analyses (
        id TEXT PRIMARY KEY,
        analyzed_date TEXT NOT NULL,
        total_legs INTEGER NOT NULL DEFAULT 0,
        analysed_legs INTEGER NOT NULL DEFAULT 0,
        keep_count INTEGER NOT NULL DEFAULT 0,
        remove_count INTEGER NOT NULL DEFAULT 0,
        change_count INTEGER NOT NULL DEFAULT 0,
        cant_analyse_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    try { db.exec('ALTER TABLE scanned_slips ADD COLUMN total_odds REAL;'); } catch {}
    try { db.exec('ALTER TABLE scanned_slips ADD COLUMN legs TEXT;'); } catch {}
    try { db.exec('ALTER TABLE scanned_slips ADD COLUMN source TEXT;'); } catch {}
    try { db.exec('ALTER TABLE scanned_slips ADD COLUMN status TEXT;'); } catch {}
  } catch {
    // non-fatal
  }
}

export async function getSlipScanUsageToday(userId: string, dateIso: string): Promise<number> {
  if (!userId || !dateIso) return 0;
  const id = `${userId}:${dateIso}`;
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('slip_scan_usage')
        .select('scan_count')
        .eq('id', id)
        .maybeSingle();
      if (!error && data && typeof data.scan_count === 'number') {
        return data.scan_count;
      }
      return 0;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        ensureLocalSlipScanTables(db);
        const row = db
          .prepare('SELECT scan_count FROM slip_scan_usage WHERE id = ?')
          .get(id) as { scan_count?: number } | undefined;
        return Number(row?.scan_count || 0);
      }
    }
  } catch {
    // non-fatal
  }
  return 0;
}

export async function incrementSlipScanUsageToday(userId: string, dateIso: string): Promise<number> {
  if (!userId || !dateIso) return 0;
  const id = `${userId}:${dateIso}`;
  const nowIso = new Date().toISOString();
  const current = await getSlipScanUsageToday(userId, dateIso);
  const nextCount = current + 1;

  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { error } = await serviceClient.from('slip_scan_usage').upsert(
        {
          id,
          user_id: userId,
          usage_date: dateIso,
          scan_count: nextCount,
          last_scan_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
      if (!error) return nextCount;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        ensureLocalSlipScanTables(db);
        db.prepare(`
          INSERT INTO slip_scan_usage (id, user_id, usage_date, scan_count, last_scan_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            scan_count = slip_scan_usage.scan_count + 1,
            last_scan_at = excluded.last_scan_at,
            updated_at = excluded.updated_at
        `).run(id, userId, dateIso, 1, nowIso, nowIso);
        const row = db
          .prepare('SELECT scan_count FROM slip_scan_usage WHERE id = ?')
          .get(id) as { scan_count?: number } | undefined;
        return Number(row?.scan_count || nextCount);
      }
    }
  } catch {
    // non-fatal
  }
  return nextCount;
}

function parseLegsField(value: unknown): ConfirmedScannedSlipLeg[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return [];
    }
  }
  return [];
}

function mapSavedRow(raw: any): SavedScannedSlip {
  const fromLegs = parseLegsField(raw?.legs);
  const legs = fromLegs.length > 0 ? fromLegs : parseLegsField(raw?.legs_json);

  return {
    id: String(raw.id),
    userId: String(raw.user_id),
    bookmakerName: raw.bookmaker_name ? String(raw.bookmaker_name) : null,
    totalOddsRead:
      raw.total_odds_read !== null && raw.total_odds_read !== undefined
        ? Number(raw.total_odds_read)
        : raw.total_odds !== null && raw.total_odds !== undefined
        ? Number(raw.total_odds)
        : null,
    totalOddsRecomputed:
      raw.total_odds_recomputed !== null && raw.total_odds_recomputed !== undefined
        ? Number(raw.total_odds_recomputed)
        : raw.total_odds !== null && raw.total_odds !== undefined
        ? Number(raw.total_odds)
        : null,
    stake: raw.stake !== null && raw.stake !== undefined ? Number(raw.stake) : null,
    legs,
    confirmedForStage2: Boolean(raw.confirmed_for_stage2),
    createdAt: String(raw.created_at || new Date().toISOString()),
    updatedAt: String(raw.updated_at || raw.created_at || new Date().toISOString()),
  };
}

function sanitizeConfirmedLegs(legs: ConfirmedScannedSlipLeg[]): ConfirmedScannedSlipLeg[] {
  return legs.slice(0, 40).map((leg, idx) => ({
    id: String(leg.id || `leg_${idx + 1}`),
    homeTeam: String(leg.homeTeam || '').trim().slice(0, 120),
    awayTeam: String(leg.awayTeam || '').trim().slice(0, 120),
    league: String(leg.league || '').trim().slice(0, 120),
    kickoffDateTime: String(leg.kickoffDateTime || '').trim().slice(0, 80),
    rawMarketText: String(leg.rawMarketText || '').trim().slice(0, 120),
    selection: String(leg.selection || '').trim().slice(0, 120),
    line: typeof leg.line === 'number' && Number.isFinite(leg.line) ? leg.line : null,
    odds:
      typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
        ? Math.round(leg.odds * 1000) / 1000
        : null,
    marketCode: leg.marketCode ? String(leg.marketCode).slice(0, 80) : null,
    marketFamily: String(leg.marketFamily || 'unknown').slice(0, 60),
    canonicalLabel: String(leg.canonicalLabel || '').slice(0, 120),
    marketStatus:
      leg.marketStatus === 'mapped' || leg.marketStatus === 'unsupported'
        ? leg.marketStatus
        : 'unmapped',
    matchStatus:
      leg.matchStatus === 'matched' ||
      leg.matchStatus === 'ambiguous' ||
      leg.matchStatus === 'already_started_or_finished'
        ? leg.matchStatus
        : 'no_data',
    matchConfidence:
      typeof leg.matchConfidence === 'number' && Number.isFinite(leg.matchConfidence)
        ? Math.max(0, Math.min(1, leg.matchConfidence))
        : 0,
    matchedFixtureId: leg.matchedFixtureId ? String(leg.matchedFixtureId).slice(0, 120) : null,
    matchedCompetitionCode: leg.matchedCompetitionCode
      ? String(leg.matchedCompetitionCode).slice(0, 40)
      : null,
    matchedKickoffTime: leg.matchedKickoffTime ? String(leg.matchedKickoffTime).slice(0, 80) : null,
  }));
}

export async function saveConfirmedScannedSlip(params: {
  userId: string;
  bookmakerName?: string | null;
  totalOddsRead?: number | null;
  totalOddsRecomputed?: number | null;
  stake?: number | null;
  legs: ConfirmedScannedSlipLeg[];
  confirmedForStage2?: boolean;
  source?: string | null;
  status?: string | null;
}): Promise<SavedScannedSlip> {
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const sanitizedLegs = sanitizeConfirmedLegs(params.legs);
  const totalOddsRead =
    typeof params.totalOddsRead === 'number' && Number.isFinite(params.totalOddsRead)
      ? Math.round(params.totalOddsRead * 1000) / 1000
      : null;
  const totalOddsRecomputed =
    typeof params.totalOddsRecomputed === 'number' && Number.isFinite(params.totalOddsRecomputed)
      ? Math.round(params.totalOddsRecomputed * 1000) / 1000
      : null;
  const totalOdds = totalOddsRecomputed ?? totalOddsRead ?? null;
  const stake =
    typeof params.stake === 'number' && Number.isFinite(params.stake) && params.stake > 0
      ? Math.round(params.stake * 100) / 100
      : null;
  const bookmakerName = params.bookmakerName
    ? String(params.bookmakerName).trim().slice(0, 60)
    : null;
  const source = params.source ? String(params.source).trim().slice(0, 40) : 'scanner';
  const status = params.status ? String(params.status).trim().slice(0, 40) : 'confirmed';
  const confirmedBool = params.confirmedForStage2 !== false;

  const backend = persistenceBackendInfo();
  const serviceClient = getSupabaseServiceClient();
  if (backend.isRemoteSupabase && serviceClient) {
    // Privacy contract: never store slip images or booking codes
    const remoteRow = {
      id,
      user_id: params.userId,
      created_at: nowIso,
      updated_at: nowIso,
      legs: sanitizedLegs,
      total_odds: totalOdds,
      total_odds_read: totalOddsRead,
      total_odds_recomputed: totalOddsRecomputed,
      stake,
      bookmaker_name: bookmakerName,
      source,
      status,
      confirmed_for_stage2: confirmedBool,
    };
    const { error } = await serviceClient
      .from('scanned_slips')
      .upsert(remoteRow, { onConflict: 'id' });
    if (error) {
      throw new Error(`Failed to save confirmed slip: ${error.message}`);
    }
    return mapSavedRow(remoteRow);
  }

  if (!isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      ensureLocalSlipScanTables(db);
      const serializedLegs = JSON.stringify(sanitizedLegs);
      db.prepare(`
        INSERT INTO scanned_slips (
          id, user_id, bookmaker_name, total_odds, total_odds_read, total_odds_recomputed,
          stake, legs, legs_json, source, status, confirmed_for_stage2, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        params.userId,
        bookmakerName,
        totalOdds,
        totalOddsRead,
        totalOddsRecomputed,
        stake,
        serializedLegs,
        serializedLegs,
        source,
        status,
        confirmedBool ? 1 : 0,
        nowIso,
        nowIso
      );
      return mapSavedRow({
        id,
        user_id: params.userId,
        bookmaker_name: bookmakerName,
        total_odds: totalOdds,
        total_odds_read: totalOddsRead,
        total_odds_recomputed: totalOddsRecomputed,
        stake,
        legs: sanitizedLegs,
        source,
        status,
        confirmed_for_stage2: confirmedBool,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  throw new Error('Persistence store unavailable');
}

const SCANNED_SLIP_COLUMNS =
  'id, user_id, bookmaker_name, total_odds, total_odds_read, total_odds_recomputed, stake, legs, legs_json, confirmed_for_stage2, created_at, updated_at';

export async function listUserSavedScannedSlips(
  userId: string,
  limit: number = 25
): Promise<SavedScannedSlip[]> {
  if (!userId) return [];
  const safeLimit = Math.max(1, Math.min(100, limit));
  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('scanned_slips')
        .select('id, user_id, bookmaker_name, total_odds, total_odds_read, total_odds_recomputed, stake, legs, confirmed_for_stage2, created_at, updated_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (!error && Array.isArray(data)) {
        return data.map(mapSavedRow);
      }
      return [];
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        ensureLocalSlipScanTables(db);
        const rows = db
          .prepare(`SELECT ${SCANNED_SLIP_COLUMNS} FROM scanned_slips WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
          .all(userId, safeLimit);
        return (rows || []).map(mapSavedRow);
      }
    }
  } catch {
    // non-fatal
  }
  return [];
}

export async function deleteAllUserSavedScannedSlips(userId: string): Promise<number> {
  if (!userId) return 0;
  const backend = persistenceBackendInfo();
  const serviceClient = getSupabaseServiceClient();
  if (backend.isRemoteSupabase && serviceClient) {
    const { data, error } = await serviceClient
      .from('scanned_slips')
      .delete()
      .eq('user_id', userId)
      .select('id');
    if (error) {
      throw new Error(`Failed to delete saved slips: ${error.message}`);
    }
    return Array.isArray(data) ? data.length : 0;
  }

  if (!isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      ensureLocalSlipScanTables(db);
      const res = db.prepare('DELETE FROM scanned_slips WHERE user_id = ?').run(userId) as {
        changes?: number;
      };
      return Number(res?.changes || 0);
    }
  }

  return 0;
}

/**
 * Stores strictly anonymous aggregate verdict counts per analysed slip.
 * Contains zero user_id, team names, bookmakers, or personal identifiers.
 */
export async function recordAnonymizedSlipAnalysisCounts(
  counts: Stage2AnalysisCounts
): Promise<string | null> {
  const id = `scan_stat_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const analyzedDate = nowIso.slice(0, 10);
  const row = {
    id,
    analyzed_date: analyzedDate,
    total_legs: Math.max(0, Math.round(counts.total)),
    analysed_legs: Math.max(0, Math.round(counts.analysed)),
    keep_count: Math.max(0, Math.round(counts.keep)),
    remove_count: Math.max(0, Math.round(counts.remove)),
    change_count: Math.max(0, Math.round(counts.change)),
    cant_analyse_count: Math.max(0, Math.round(counts.cantAnalyse)),
    created_at: nowIso,
  };

  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { error } = await serviceClient.from('scanned_slip_analyses').insert(row);
      if (!error) return id;
      return null;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        ensureLocalSlipScanTables(db);
        db.prepare(`
          INSERT INTO scanned_slip_analyses (
            id, analyzed_date, total_legs, analysed_legs,
            keep_count, remove_count, change_count, cant_analyse_count, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          row.id,
          row.analyzed_date,
          row.total_legs,
          row.analysed_legs,
          row.keep_count,
          row.remove_count,
          row.change_count,
          row.cant_analyse_count,
          row.created_at
        );
        return id;
      }
    }
  } catch {
    // non-fatal telemetry
  }
  return null;
}

export async function getAdminScannedSlipsSummary(): Promise<AdminScannedSlipsSummary> {
  const empty: AdminScannedSlipsSummary = {
    totalCount: 0,
    totalLegs: 0,
    verdictMix: {
      keep: 0,
      remove: 0,
      change: 0,
      cantAnalyse: 0,
    },
  };

  try {
    const backend = persistenceBackendInfo();
    const serviceClient = getSupabaseServiceClient();
    if (backend.isRemoteSupabase && serviceClient) {
      const { data, error } = await serviceClient
        .from('scanned_slip_analyses')
        .select('total_legs, keep_count, remove_count, change_count, cant_analyse_count');
      if (!error && Array.isArray(data)) {
        return data.reduce<AdminScannedSlipsSummary>(
          (acc, row: any) => ({
            totalCount: acc.totalCount + 1,
            totalLegs: acc.totalLegs + Number(row?.total_legs || 0),
            verdictMix: {
              keep: acc.verdictMix.keep + Number(row?.keep_count || 0),
              remove: acc.verdictMix.remove + Number(row?.remove_count || 0),
              change: acc.verdictMix.change + Number(row?.change_count || 0),
              cantAnalyse: acc.verdictMix.cantAnalyse + Number(row?.cant_analyse_count || 0),
            },
          }),
          empty
        );
      }
      return empty;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        ensureLocalSlipScanTables(db);
        const row = db
          .prepare(`
            SELECT
              COUNT(*) AS total_count,
              COALESCE(SUM(total_legs), 0) AS total_legs,
              COALESCE(SUM(keep_count), 0) AS keep_count,
              COALESCE(SUM(remove_count), 0) AS remove_count,
              COALESCE(SUM(change_count), 0) AS change_count,
              COALESCE(SUM(cant_analyse_count), 0) AS cant_analyse_count
            FROM scanned_slip_analyses
          `)
          .get() as any;

        return {
          totalCount: Number(row?.total_count || 0),
          totalLegs: Number(row?.total_legs || 0),
          verdictMix: {
            keep: Number(row?.keep_count || 0),
            remove: Number(row?.remove_count || 0),
            change: Number(row?.change_count || 0),
            cantAnalyse: Number(row?.cant_analyse_count || 0),
          },
        };
      }
    }
  } catch {
    // non-fatal
  }
  return empty;
}

