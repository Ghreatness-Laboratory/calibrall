import crypto from 'node:crypto';
import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';

export interface ApiResponseLogEntry {
  id: string;
  route: string;
  method: string;
  statusCode: number;
  durationMs: number;
  rowCount: number;
  sport: string | null;
  meta: Record<string, any>;
  createdAt: string;
}

function safeParseMeta(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export async function logApiResponseTime(params: {
  route: string;
  method?: string;
  statusCode: number;
  durationMs: number;
  rowCount: number;
  sport?: string | null;
  meta?: Record<string, any>;
}): Promise<void> {
  if (typeof window !== 'undefined') return;

  const id = `apilog_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const method = (params.method || 'GET').toUpperCase();
  const statusCode = Math.max(100, Math.min(599, Math.floor(params.statusCode)));
  const durationMs = Math.max(0, Math.round(params.durationMs));
  const rowCount = Math.max(0, Math.floor(params.rowCount));
  const sport = params.sport || null;
  const meta = params.meta || {};

  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      await serviceClient.from('api_response_logs').insert({
        id,
        route: params.route,
        method,
        status_code: statusCode,
        duration_ms: durationMs,
        row_count: rowCount,
        sport,
        meta_json: meta,
        created_at: createdAt,
      });
      return;
    }

    if (isProductionRuntime()) return;
    const db = getLocalDatabase();
    if (!db) return;

    db.prepare(
      `INSERT INTO api_response_logs (
        id, route, method, status_code, duration_ms, row_count, sport, meta_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, params.route, method, statusCode, durationMs, rowCount, sport, JSON.stringify(meta), createdAt);

    // Keep local SQLite telemetry table bounded to the newest 500 rows
    db.prepare(
      `DELETE FROM api_response_logs
       WHERE id NOT IN (
         SELECT id FROM api_response_logs ORDER BY created_at DESC LIMIT 500
       )`
    ).run();
  } catch {
    // Non-fatal telemetry logging
  }
}

export async function getRecentApiResponseLogs(limit = 40): Promise<ApiResponseLogEntry[]> {
  if (typeof window !== 'undefined') return [];
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));

  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { data, error } = await serviceClient
        .from('api_response_logs')
        .select('id, route, method, status_code, duration_ms, row_count, sport, meta_json, created_at')
        .order('created_at', { ascending: false })
        .range(0, safeLimit - 1);

      if (error || !Array.isArray(data)) return [];
      return data.map((r: any) => ({
        id: String(r.id),
        route: String(r.route),
        method: String(r.method || 'GET'),
        statusCode: Number(r.status_code) || 200,
        durationMs: Number(r.duration_ms) || 0,
        rowCount: Number(r.row_count) || 0,
        sport: r.sport ? String(r.sport) : null,
        meta: safeParseMeta(r.meta_json),
        createdAt: String(r.created_at || ''),
      }));
    }

    if (isProductionRuntime()) return [];
    const db = getLocalDatabase();
    if (!db) return [];

    const rows = db
      .prepare(
        `SELECT id, route, method, status_code, duration_ms, row_count, sport, meta_json, created_at FROM api_response_logs ORDER BY created_at DESC LIMIT ?`
      )
      .all(safeLimit) as any[];

    return rows.map((r) => ({
      id: String(r.id),
      route: String(r.route),
      method: String(r.method || 'GET'),
      statusCode: Number(r.status_code) || 200,
      durationMs: Number(r.duration_ms) || 0,
      rowCount: Number(r.row_count) || 0,
      sport: r.sport ? String(r.sport) : null,
      meta: safeParseMeta(r.meta_json),
      createdAt: String(r.created_at || ''),
    }));
  } catch {
    return [];
  }
}
