import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSecretHeader } from '@/lib/auth/adminAuth';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { recomputeTodaysPicks } from '@/lib/admin/adminService';
import { supabase, persistenceBackendInfo } from '@/lib/supabase/client';
import { DIVISION_MAP } from '@/lib/data/sources/footballDataCoUk';
import { computeBackfillBatchOffsets } from '@/lib/admin/backfillStatsHelpers';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const JSON_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };
const SEASONS = ['2526', '2425', '2324'] as const;
const COMP_TO_DIV: Record<string, string> = Object.fromEntries(
  Object.entries(DIVISION_MAP).map(([div, comp]) => [comp, div])
);

function timingSafeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifySyncSecretHeader(req: NextRequest): boolean {
  const provided = req.headers.get('x-sync-secret')?.trim();
  if (!provided) return false;
  const candidates = [
    process.env.SYNC_SECRET?.trim(),
    process.env.CRON_SECRET?.trim(),
    process.env.ADMIN_SECRET?.trim(),
  ].filter((v): v is string => Boolean(v && v.length >= 16));
  return candidates.some((c) => timingSafeEquals(provided, c));
}

async function authorizeRequest(req: NextRequest) {
  if (req.headers.get('x-admin-secret')?.trim()) {
    const res = verifyAdminSecretHeader(req);
    return res.authorized ? { ok: true as const, session: null } : { ok: false as const, response: res.response! };
  }
  if (req.headers.get('x-sync-secret')?.trim()) {
    if (verifySyncSecretHeader(req)) {
      return { ok: true as const, session: null };
    }
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'Unauthorized: invalid x-sync-secret header.' }, { status: 401 }),
    };
  }
  const sessionAuth = await requireAdminApiUser(req);
  if (!sessionAuth.authorized) {
    return { ok: false as const, response: sessionAuth.errorResponse };
  }
  return { ok: true as const, session: sessionAuth.session };
}

interface CsvStatRow {
  dateIso: string; // YYYY-MM-DD
  homeNorm: string;
  awayNorm: string;
  hthg: number | null;
  htag: number | null;
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
}

const csvCache = new Map<string, { fetchedAt: number; rows: CsvStatRow[] }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function normTeam(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/\b(fc|cf|sc|afc|ac|as|ssc|rcd|ud|cd|sd|sv|vfb|tsg|rb|us|ogc|olympique|real|club|de)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function parseCsvDate(raw: string): string | null {
  const m = String(raw || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function toInt(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

async function loadDivisionCsv(div: string, season: string): Promise<CsvStatRow[]> {
  const key = `${season}:${div}`;
  const cached = csvCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.rows;

  const url = `https://www.football-data.co.uk/mmz4281/${season}/${div}.csv`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'CalibrallBackfill/1.0' },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!resp || !resp.ok) {
    csvCache.set(key, { fetchedAt: Date.now(), rows: [] });
    return [];
  }
  const text = (await resp.text()).replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const hdr = parseCsvLine(lines[0]);
  const gi = (k: string) => hdr.indexOf(k);
  const rows: CsvStatRow[] = [];
  for (let r = 1; r < lines.length; r++) {
    const c = parseCsvLine(lines[r]);
    const dateIso = parseCsvDate(c[gi('Date')]);
    if (!dateIso) continue;
    rows.push({
      dateIso,
      homeNorm: normTeam(c[gi('HomeTeam')]),
      awayNorm: normTeam(c[gi('AwayTeam')]),
      hthg: toInt(c[gi('HTHG')]),
      htag: toInt(c[gi('HTAG')]),
      hc: toInt(c[gi('HC')]),
      ac: toInt(c[gi('AC')]),
      hy: toInt(c[gi('HY')]),
      ay: toInt(c[gi('AY')]),
      hr: toInt(c[gi('HR')]),
      ar: toInt(c[gi('AR')]),
    });
  }
  csvCache.set(key, { fetchedAt: Date.now(), rows });
  return rows;
}

function daysBetween(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 999;
  return Math.abs(ta - tb) / 86_400_000;
}

async function getLiveCoverageStats() {
  const backend = persistenceBackendInfo();
  const client: any = supabase;
  if (!client || typeof client.from !== 'function') {
    return { configured: false, backend, totalFinished: 0, missingHalfTime: 0, missingCorners: 0, missingCards: 0, missingAny: 0 };
  }
  try {
    const { data: rows, error } = await client
      .from('fixtures')
      .select('id, home_half_time_score, away_half_time_score, home_corners, away_corners, home_yellow_cards, away_yellow_cards')
      .eq('status', 'FINISHED');
    if (error || !Array.isArray(rows)) {
      return { configured: backend.isRemoteSupabase, backend, error: error?.message, totalFinished: 0, missingHalfTime: 0, missingCorners: 0, missingCards: 0, missingAny: 0 };
    }
    let missingHalfTime = 0;
    let missingCorners = 0;
    let missingCards = 0;
    let missingAny = 0;
    for (const r of rows) {
      const mHt = r.home_half_time_score == null || r.away_half_time_score == null;
      const mCo = r.home_corners == null || r.away_corners == null;
      const mCa = r.home_yellow_cards == null || r.away_yellow_cards == null;
      if (mHt) missingHalfTime++;
      if (mCo) missingCorners++;
      if (mCa) missingCards++;
      if (mHt || mCo || mCa) missingAny++;
    }
    return {
      configured: backend.isRemoteSupabase,
      backend,
      totalFinished: rows.length,
      missingHalfTime,
      missingCorners,
      missingCards,
      missingAny,
    };
  } catch (e: unknown) {
    return { configured: backend.isRemoteSupabase, backend, error: (e as Error).message, totalFinished: 0, missingHalfTime: 0, missingCorners: 0, missingCards: 0, missingAny: 0 };
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeRequest(req);
    if (!auth.ok) return auth.response;

    const stats = await getLiveCoverageStats();
    return NextResponse.json(
      {
        service: 'Resumable Half Time, Corners, and Cards Backfill',
        authModes: ['Admin session cookie', 'x-admin-secret', 'x-sync-secret'],
        supportedLeagues: Object.keys(COMP_TO_DIV),
        seasons: SEASONS,
        ...stats,
      },
      { headers: JSON_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: (err as Error)?.message || 'Failed to inspect stats coverage.' },
      { status: 500, headers: JSON_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const t0 = Date.now();
  try {
    const auth = await authorizeRequest(req);
    if (!auth.ok) return auth.response;

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const rawBatch = Number(body?.batchSize ?? 25);
    const batchSize = Math.max(5, Math.min(40, Number.isFinite(rawBatch) ? Math.round(rawBatch) : 25));
    const rawOffset = Number(body?.offset ?? 0);
    const offset = Math.max(0, Number.isFinite(rawOffset) ? Math.round(rawOffset) : 0);
    const shouldRecompute = body?.recompute === true;

    const backend = persistenceBackendInfo();
    const client: any = supabase;
    if (!client || typeof client.from !== 'function') {
      return NextResponse.json(
        { success: false, error: 'Database client is not configured.' },
        { status: 503, headers: JSON_HEADERS }
      );
    }

    const { data: missingRows, error: queryErr } = await client
      .from('fixtures')
      .select(
        'id, competition_code, kickoff_time, home_team_name, away_team_name, home_half_time_score, away_half_time_score, home_corners, away_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards'
      )
      .eq('status', 'FINISHED')
      .order('kickoff_time', { ascending: false });

    if (queryErr || !Array.isArray(missingRows)) {
      return NextResponse.json(
        { success: false, error: queryErr?.message || 'Failed to query finished fixtures.' },
        { status: 500, headers: JSON_HEADERS }
      );
    }

    const candidates = missingRows.filter(
      (r: any) =>
        r.home_half_time_score == null ||
        r.away_half_time_score == null ||
        r.home_corners == null ||
        r.away_corners == null ||
        r.home_yellow_cards == null ||
        r.away_yellow_cards == null
    );

    const slice = candidates.slice(offset, offset + batchSize);
    let rowsUpdated = 0;
    let rowsSkipped = 0;
    let processedInBatch = 0;
    let timedOutInBatch = false;
    const batchDeadlineMs = t0 + 20_000;
    const pendingReasons: Record<string, number> = {};
    const bumpReason = (reason: string) => {
      pendingReasons[reason] = (pendingReasons[reason] || 0) + 1;
    };

    for (const fx of slice) {
      if (processedInBatch > 0 && Date.now() >= batchDeadlineMs) {
        timedOutInBatch = true;
        break;
      }
      processedInBatch++;

      const comp = String(fx.competition_code || '').toUpperCase();
      const div = COMP_TO_DIV[comp];
      if (!div) {
        rowsSkipped++;
        bumpReason(`league ${comp || 'unknown'} not in football-data.co.uk corner and card CSV archive`);
        continue;
      }
      const kickoffIso = String(fx.kickoff_time || '').slice(0, 10);
      const hNorm = normTeam(fx.home_team_name || '');
      const aNorm = normTeam(fx.away_team_name || '');
      let matched: CsvStatRow | undefined;
      for (const season of SEASONS) {
        const csvRows = await loadDivisionCsv(div, season);
        matched = csvRows.find(
          (c) =>
            daysBetween(c.dateIso, kickoffIso) <= 2 &&
            (c.homeNorm === hNorm || c.homeNorm.includes(hNorm) || hNorm.includes(c.homeNorm)) &&
            (c.awayNorm === aNorm || c.awayNorm.includes(aNorm) || aNorm.includes(c.awayNorm))
        );
        if (matched) break;
      }

      if (!matched) {
        rowsSkipped++;
        bumpReason('recent or unmatched fixture awaiting football-data.co.uk weekly CSV upload');
        continue;
      }

      const patch: Record<string, number> = {};
      if (fx.home_half_time_score == null && matched.hthg != null) patch.home_half_time_score = matched.hthg;
      if (fx.away_half_time_score == null && matched.htag != null) patch.away_half_time_score = matched.htag;
      if (fx.home_corners == null && matched.hc != null) patch.home_corners = matched.hc;
      if (fx.away_corners == null && matched.ac != null) patch.away_corners = matched.ac;
      if (fx.home_yellow_cards == null && matched.hy != null) patch.home_yellow_cards = matched.hy;
      if (fx.away_yellow_cards == null && matched.ay != null) patch.away_yellow_cards = matched.ay;
      if (fx.home_red_cards == null && matched.hr != null) patch.home_red_cards = matched.hr;
      if (fx.away_red_cards == null && matched.ar != null) patch.away_red_cards = matched.ar;

      if (Object.keys(patch).length === 0) {
        rowsSkipped++;
        bumpReason('CSV row has blank half time, corner, or card fields');
        continue;
      }

      const { error: updErr } = await client.from('fixtures').update(patch).eq('id', fx.id);
      if (updErr) {
        rowsSkipped++;
        bumpReason(`write error: ${updErr.message}`);
      } else {
        rowsUpdated++;
      }
    }

    const progress = computeBackfillBatchOffsets({
      totalCandidates: candidates.length,
      offset,
      rowsUpdated,
      rowsSkipped,
    });

    let recomputed: { ran: boolean; message?: string; remaining?: number } = { ran: false };
    if (shouldRecompute && !progress.hasMore && Date.now() - t0 < 22_000) {
      try {
        const rec = await recomputeTodaysPicks(auth.session, {
          reset: true,
          timeBudgetMs: Math.max(5_000, 38_000 - (Date.now() - t0)),
        });
        recomputed = {
          ran: true,
          remaining: rec.remaining,
          message: rec.done
            ? 'Stored picks and market boards recomputed.'
            : `Recomputed batch (${rec.processed} of ${rec.total}); ${rec.remaining} remaining.`,
        };
      } catch (e: unknown) {
        recomputed = { ran: false, message: (e as Error).message };
      }
    }

    return NextResponse.json(
      {
        success: true,
        backend: backend.isRemoteSupabase ? 'supabase_remote' : 'local_fallback',
        batchSize,
        durationMs: Math.max(0, Date.now() - t0),
        timedOutInBatch,
        totalCandidates: candidates.length,
        batchProcessed: processedInBatch,
        rowsDone: progress.nextOffset,
        rowsUpdated,
        rowsSkipped,
        rowsLeft: progress.rowsLeft,
        nextOffset: progress.nextOffset,
        hasMore: progress.hasMore,
        stillPending: progress.stillPending,
        pendingReasons,
        recomputed,
      },
      { headers: JSON_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: (err as Error)?.message || 'Backfill stats batch failed.',
        durationMs: Math.max(0, Date.now() - t0),
      },
      { status: 500, headers: JSON_HEADERS }
    );
  }
}
