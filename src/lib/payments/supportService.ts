import crypto from 'node:crypto';
import { formatNaira } from '@/config/plans';
import {
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { resolvePaystackSecretKey } from '@/lib/payments/paystackService';
import { recordProviderCall } from '@/lib/data/providerCallLogger';

export const SUPPORT_PRESET_AMOUNTS_NGN = [500, 1000, 2000, 5000] as const;
export const SUPPORT_MIN_NGN = 100;
export const SUPPORT_MAX_NGN = 500_000;
export const SUPPORT_MIN_KOBO = SUPPORT_MIN_NGN * 100;
export const SUPPORT_MAX_KOBO = SUPPORT_MAX_NGN * 100;
export const SUPPORT_REFERENCE_PREFIX = 'support_';

export type SupportPaymentStatus = 'pending' | 'success' | 'failed' | 'abandoned';

export interface SupportPaymentRecord {
  id: string;
  userId: string | null;
  email: string | null;
  amountKobo: number;
  currency: string;
  reference: string;
  status: SupportPaymentStatus;
  supporterName: string | null;
  message: string | null;
  anonymous: boolean;
  paystackId: string | null;
  createdAt: string;
  paidAt: string | null;
}

export interface AdminSupportPaymentItem {
  id: string;
  reference: string;
  amountKobo: number;
  currency: string;
  status: SupportPaymentStatus;
  supporterDisplayName: string;
  message: string | null;
  anonymous: boolean;
  createdAt: string;
  paidAt: string | null;
}

export interface AdminSupportSummaryTotals {
  monthTotalKobo: number;
  monthCount: number;
  allTimeTotalKobo: number;
  allTimeCount: number;
  currency: 'NGN';
}

function getStorageBackend() {
  const backend = persistenceBackendInfo();
  const serviceClient = getSupabaseServiceClient();
  if (backend.isRemoteSupabase || serviceClient) {
    if (!serviceClient) {
      throw new Error(backend.message);
    }
    return { mode: 'supabase' as const, serviceClient, db: null };
  }
  if (isProductionRuntime()) {
    throw new Error(backend.message);
  }
  const db = getLocalDatabase();
  if (!db) {
    throw new Error('Local database unavailable.');
  }
  return { mode: 'sqlite' as const, serviceClient: null, db };
}

export function isSupportPaymentReference(reference: string, metadata?: any): boolean {
  const ref = String(reference || '').trim().toLowerCase();
  const kind = String(metadata?.payment_kind || metadata?.type || '').trim().toLowerCase();
  return ref.startsWith(SUPPORT_REFERENCE_PREFIX) || kind === 'support';
}

export function validateSupportAmountNgn(rawAmount: unknown):
  | { ok: true; amountNgn: number; amountKobo: number }
  | { ok: false; error: string } {
  const parsed = typeof rawAmount === 'number' ? rawAmount : Number(String(rawAmount ?? '').trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { ok: false, error: 'Please enter a valid support amount in Naira.' };
  }
  if (parsed < SUPPORT_MIN_NGN) {
    return { ok: false, error: `Minimum support amount is ${formatNaira(SUPPORT_MIN_NGN)}.` };
  }
  if (parsed > SUPPORT_MAX_NGN) {
    return { ok: false, error: `Maximum support amount is ${formatNaira(SUPPORT_MAX_NGN)}.` };
  }
  const amountKobo = Math.round(parsed * 100);
  if (amountKobo < SUPPORT_MIN_KOBO || amountKobo > SUPPORT_MAX_KOBO) {
    return { ok: false, error: 'Amount is outside permitted range.' };
  }
  return {
    ok: true,
    amountNgn: amountKobo / 100,
    amountKobo,
  };
}

export function validateSupportEmail(rawEmail: unknown): string | null {
  if (typeof rawEmail !== 'string') return null;
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 120) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

export function sanitizeSupportText(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeSupportStatus(rawStatus: unknown): SupportPaymentStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'success' || s === 'succeeded') return 'success';
  if (s === 'abandoned') return 'abandoned';
  if (s === 'failed' || s === 'reversed' || s === 'cancelled') return 'failed';
  return 'pending';
}

export function generateSupportReference(): string {
  return `${SUPPORT_REFERENCE_PREFIX}${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
}

export async function logSupportCallStep(params: {
  endpoint: string;
  method?: string;
  statusCode: number | null;
  ok: boolean;
  latencyMs?: number;
  responseBody: string;
  error?: string | null;
}): Promise<void> {
  try {
    await recordProviderCall({
      timestamp: new Date().toISOString(),
      provider: 'paystack-support',
      endpoint: params.endpoint,
      method: params.method || 'POST',
      statusCode: params.statusCode,
      ok: params.ok,
      latencyMs: params.latencyMs ?? 0,
      leagueCode: null,
      syncMode: 'support_payment',
      quotaHeaders: {},
      quotaRemaining: null,
      responseBody: params.responseBody.slice(0, 500),
      error: params.error ? params.error.slice(0, 240) : null,
    });
  } catch {
    // Non-fatal logging failure
  }
}

export async function createPendingSupportPayment(params: {
  reference: string;
  userId: string | null;
  email: string;
  amountKobo: number;
  supporterName: string | null;
  message: string | null;
  anonymous: boolean;
}): Promise<void> {
  const storage = getStorageBackend();
  const nowIso = new Date().toISOString();
  const safeEmail = params.email.toLowerCase().trim().slice(0, 120);
  const safeName = params.anonymous ? null : sanitizeSupportText(params.supporterName, 60);
  const safeMessage = sanitizeSupportText(params.message, 240);

  if (storage.mode === 'supabase') {
    const { error } = await storage.serviceClient.from('support_payments').upsert(
      {
        user_id: params.userId,
        email: safeEmail,
        amount_kobo: params.amountKobo,
        currency: 'NGN',
        reference: params.reference,
        status: 'pending',
        supporter_name: safeName,
        message: safeMessage,
        anonymous: Boolean(params.anonymous),
        paystack_id: null,
        created_at: nowIso,
        paid_at: null,
      },
      { onConflict: 'reference' }
    );
    if (error) {
      throw new Error(`Failed to persist pending support payment: ${error.message}`);
    }
    return;
  }

  storage.db
    .prepare(
      `INSERT INTO support_payments (
        id, user_id, email, amount_kobo, currency, reference, status,
        supporter_name, message, anonymous, paystack_id, created_at, paid_at
      ) VALUES (?, ?, ?, ?, 'NGN', ?, 'pending', ?, ?, ?, NULL, ?, NULL)
      ON CONFLICT(reference) DO NOTHING`
    )
    .run(
      crypto.randomUUID(),
      params.userId,
      safeEmail,
      params.amountKobo,
      params.reference,
      safeName,
      safeMessage,
      params.anonymous ? 1 : 0,
      nowIso
    );
}

function mapSupportRow(row: any): SupportPaymentRecord {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    email: row.email ? String(row.email) : null,
    amountKobo: Number(row.amount_kobo) || 0,
    currency: String(row.currency || 'NGN').toUpperCase(),
    reference: String(row.reference),
    status: normalizeSupportStatus(row.status),
    supporterName: row.supporter_name ? String(row.supporter_name) : null,
    message: row.message ? String(row.message) : null,
    anonymous: Boolean(row.anonymous === true || row.anonymous === 1),
    paystackId: row.paystack_id ? String(row.paystack_id) : null,
    createdAt: String(row.created_at || ''),
    paidAt: row.paid_at ? String(row.paid_at) : null,
  };
}

export async function getSupportPaymentByReference(
  reference: string
): Promise<SupportPaymentRecord | null> {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) return null;
  const storage = getStorageBackend();

  if (storage.mode === 'supabase') {
    const { data, error } = await storage.serviceClient
      .from('support_payments')
      .select('id, user_id, email, amount_kobo, currency, reference, status, supporter_name, message, anonymous, paystack_id, created_at, paid_at')
      .eq('reference', cleanRef)
      .maybeSingle();

    if (error || !data) return null;
    return mapSupportRow(data);
  }

  const row = storage.db
    .prepare(
      `SELECT id, user_id, email, amount_kobo, currency, reference, status, supporter_name, message, anonymous, paystack_id, created_at, paid_at
       FROM support_payments WHERE reference = ? LIMIT 1`
    )
    .get(cleanRef) as Record<string, any> | undefined;

  return row ? mapSupportRow(row) : null;
}

/**
 * Idempotently updates support_payments by reference.
 * Strictly NEVER modifies profiles, tiers, trials, or paystack_payments.
 */
export async function applySupportPaymentRecord(params: {
  reference: string;
  userId?: string | null;
  customerEmail?: string | null;
  amountKobo: number;
  currency?: string;
  status: string;
  paystackId?: string | number | null;
  paidAt?: string | null;
  supporterName?: string | null;
  message?: string | null;
  anonymous?: boolean;
  nowMs?: number;
}): Promise<{
  applied: boolean;
  alreadyProcessed: boolean;
  record: SupportPaymentRecord;
  errorReason?: string;
}> {
  const reference = String(params.reference || '').trim();
  if (!reference) {
    throw new Error('Missing support payment reference.');
  }

  const storage = getStorageBackend();
  const existing = await getSupportPaymentByReference(reference);
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Idempotency: once a reference is confirmed as 'success', duplicate webhook/verify calls never overwrite or duplicate it.
  if (existing && existing.status === 'success') {
    return {
      applied: false,
      alreadyProcessed: true,
      record: existing,
    };
  }

  const incomingStatus = normalizeSupportStatus(params.status);
  const currency = String(params.currency || existing?.currency || 'NGN').toUpperCase();
  const receivedAmountKobo = Math.max(0, Math.round(Number(params.amountKobo) || 0));

  let effectiveStatus: SupportPaymentStatus = incomingStatus;
  let errorReason: string | undefined;

  if (incomingStatus === 'success') {
    const expectedMinKobo =
      existing && existing.amountKobo > 0 ? existing.amountKobo : SUPPORT_MIN_KOBO;
    if (
      currency !== 'NGN' ||
      receivedAmountKobo < SUPPORT_MIN_KOBO ||
      receivedAmountKobo > SUPPORT_MAX_KOBO ||
      receivedAmountKobo < expectedMinKobo
    ) {
      effectiveStatus = 'failed';
      errorReason = `Amount or currency mismatch (received ${currency} ${receivedAmountKobo} kobo, expected >= ${expectedMinKobo} kobo NGN).`;
    }
  }

  // Idempotent terminal non-success guard
  if (
    existing &&
    (existing.status === 'failed' || existing.status === 'abandoned') &&
    existing.status === effectiveStatus
  ) {
    return {
      applied: false,
      alreadyProcessed: true,
      record: existing,
      ...(errorReason ? { errorReason } : {}),
    };
  }

  const anonymous =
    params.anonymous !== undefined
      ? Boolean(params.anonymous)
      : existing?.anonymous ?? false;

  const supporterName = anonymous
    ? null
    : sanitizeSupportText(params.supporterName ?? existing?.supporterName, 60);
  const message = sanitizeSupportText(params.message ?? existing?.message, 240);
  const userId = params.userId ? String(params.userId) : existing?.userId ?? null;
  const email = params.customerEmail
    ? String(params.customerEmail).toLowerCase().trim().slice(0, 120)
    : existing?.email ?? null;
  const paystackId =
    params.paystackId !== undefined && params.paystackId !== null && String(params.paystackId).trim()
      ? String(params.paystackId).trim().slice(0, 64)
      : existing?.paystackId ?? null;
  const finalAmountKobo =
    receivedAmountKobo > 0 ? receivedAmountKobo : existing?.amountKobo ?? 0;
  const paidAt =
    effectiveStatus === 'success'
      ? params.paidAt || existing?.paidAt || nowIso
      : existing?.paidAt ?? null;
  const createdAt = existing?.createdAt || nowIso;

  if (storage.mode === 'supabase') {
    const { data, error } = await storage.serviceClient
      .from('support_payments')
      .upsert(
        {
          user_id: userId,
          email,
          amount_kobo: finalAmountKobo,
          currency,
          reference,
          status: effectiveStatus,
          supporter_name: supporterName,
          message,
          anonymous,
          paystack_id: paystackId,
          created_at: createdAt,
          paid_at: paidAt,
        },
        { onConflict: 'reference' }
      )
      .select('id, user_id, email, amount_kobo, currency, reference, status, supporter_name, message, anonymous, paystack_id, created_at, paid_at')
      .single();

    if (error || !data) {
      throw new Error(`Failed to persist support payment: ${error?.message || 'Unknown DB error'}`);
    }

    return {
      applied: effectiveStatus === 'success',
      alreadyProcessed: false,
      record: mapSupportRow(data),
      ...(errorReason ? { errorReason } : {}),
    };
  }

  const rowId = existing?.id || crypto.randomUUID();
  storage.db
    .prepare(
      `INSERT INTO support_payments (
        id, user_id, email, amount_kobo, currency, reference, status,
        supporter_name, message, anonymous, paystack_id, created_at, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(reference) DO UPDATE SET
        user_id = COALESCE(excluded.user_id, support_payments.user_id),
        email = COALESCE(excluded.email, support_payments.email),
        amount_kobo = CASE WHEN excluded.amount_kobo > 0 THEN excluded.amount_kobo ELSE support_payments.amount_kobo END,
        currency = excluded.currency,
        status = excluded.status,
        supporter_name = CASE WHEN excluded.anonymous = 1 THEN NULL ELSE COALESCE(excluded.supporter_name, support_payments.supporter_name) END,
        message = COALESCE(excluded.message, support_payments.message),
        anonymous = excluded.anonymous,
        paystack_id = COALESCE(excluded.paystack_id, support_payments.paystack_id),
        paid_at = COALESCE(excluded.paid_at, support_payments.paid_at)`
    )
    .run(
      rowId,
      userId,
      email,
      finalAmountKobo,
      currency,
      reference,
      effectiveStatus,
      supporterName,
      message,
      anonymous ? 1 : 0,
      paystackId,
      createdAt,
      paidAt
    );

  const saved = await getSupportPaymentByReference(reference);
  return {
    applied: effectiveStatus === 'success',
    alreadyProcessed: false,
    record: saved!,
    ...(errorReason ? { errorReason } : {}),
  };
}

export async function verifySupportTransactionWithPaystack(params: {
  reference: string;
  secretKey?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  record: SupportPaymentRecord | null;
  verified: boolean;
  alreadyProcessed: boolean;
  error?: string;
}> {
  const reference = String(params.reference || '').trim();
  const secret = params.secretKey ?? resolvePaystackSecretKey();
  if (!secret) {
    return {
      ok: false,
      httpStatus: 503,
      record: null,
      verified: false,
      alreadyProcessed: false,
      error: 'Paystack verification is not configured on the server.',
    };
  }

  const endpoint = `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`;
  const t0 = Date.now();

  try {
    const res = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${secret}`,
      },
      cache: 'no-store',
    });
    const latencyMs = Date.now() - t0;
    const json = await res.json().catch(() => ({}));

    if (!res.ok || !json?.status || !json?.data) {
      const errMsg = String(json?.message || `Unable to verify Paystack transaction (HTTP ${res.status}).`);
      await logSupportCallStep({
        endpoint: `paystack/verify/${reference}`,
        method: 'GET',
        statusCode: res.status,
        ok: false,
        latencyMs,
        responseBody: errMsg,
        error: errMsg,
      });
      return {
        ok: false,
        httpStatus: 502,
        record: await getSupportPaymentByReference(reference).catch(() => null),
        verified: false,
        alreadyProcessed: false,
        error: errMsg,
      };
    }

    const data = json.data;
    const meta = data?.metadata && typeof data.metadata === 'object' ? data.metadata : {};
    if (meta?.payment_kind && String(meta.payment_kind).toLowerCase() !== 'support') {
      return {
        ok: false,
        httpStatus: 400,
        record: null,
        verified: false,
        alreadyProcessed: false,
        error: 'Reference does not belong to a support payment.',
      };
    }
    const txStatus = String(data.status || 'pending').toLowerCase();
    const amountKobo = Number(data.amount) || 0;
    const currency = String(data.currency || 'NGN').toUpperCase();

    const applied = await applySupportPaymentRecord({
      reference,
      userId: meta?.user_id ? String(meta.user_id) : null,
      customerEmail: data?.customer?.email ? String(data.customer.email) : null,
      amountKobo,
      currency,
      status: txStatus,
      paystackId: data?.id ?? null,
      paidAt: data?.paid_at ? String(data.paid_at) : null,
      supporterName: meta?.supporter_name ? String(meta.supporter_name) : null,
      message: meta?.message ? String(meta.message) : null,
      anonymous: meta?.anonymous === true || meta?.anonymous === 'true',
    });

    await logSupportCallStep({
      endpoint: `paystack/verify/${reference}`,
      method: 'GET',
      statusCode: res.status,
      ok: applied.record.status === 'success',
      latencyMs,
      responseBody: `status=${applied.record.status};amountKobo=${applied.record.amountKobo};alreadyProcessed=${applied.alreadyProcessed}`,
      error: applied.errorReason || null,
    });

    const verified = applied.record.status === 'success';
    return {
      ok: true,
      httpStatus: 200,
      record: applied.record,
      verified,
      alreadyProcessed: applied.alreadyProcessed,
      error: applied.errorReason || (!verified ? `Payment status: ${applied.record.status}` : undefined),
    };
  } catch (err: any) {
    const latencyMs = Date.now() - t0;
    const errMsg = err?.message || 'Support payment verification failed.';
    await logSupportCallStep({
      endpoint: `paystack/verify/${reference}`,
      method: 'GET',
      statusCode: null,
      ok: false,
      latencyMs,
      responseBody: errMsg,
      error: errMsg,
    });
    return {
      ok: false,
      httpStatus: 500,
      record: null,
      verified: false,
      alreadyProcessed: false,
      error: errMsg,
    };
  }
}

function getSupporterDisplayName(row: {
  anonymous: boolean;
  supporterName: string | null;
  email: string | null;
}): string {
  if (row.anonymous) return 'Anonymous';
  if (row.supporterName && row.supporterName.trim()) return row.supporterName.trim();
  if (row.email && row.email.trim()) return row.email.trim();
  return 'Supporter';
}

function startOfCurrentUtcMonthIso(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
}

export async function listAdminSupportPayments(options: {
  page?: number;
  pageSize?: number;
  status?: string;
  search?: string;
  nowMs?: number;
}): Promise<{
  payments: AdminSupportPaymentItem[];
  totals: AdminSupportSummaryTotals;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, Math.floor(Number(options.page) || 1));
  const pageSize = Math.max(1, Math.min(100, Math.floor(Number(options.pageSize) || 25)));
  const offset = (page - 1) * pageSize;
  const status = (options.status || 'all').trim().toLowerCase();
  const search = (options.search || '').trim();
  const monthStartIso = startOfCurrentUtcMonthIso(options.nowMs);
  const storage = getStorageBackend();

  if (storage.mode === 'supabase') {
    const sc = storage.serviceClient;
    let query = sc
      .from('support_payments')
      .select(
        'id, reference, amount_kobo, currency, status, supporter_name, message, anonymous, email, created_at, paid_at',
        { count: 'exact' }
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: true });

    if (status !== 'all') {
      query = query.eq('status', status);
    }
    if (search) {
      const cleanQ = search.replace(/[%_,()]/g, '');
      query = query.or(
        `reference.ilike.%${cleanQ}%,supporter_name.ilike.%${cleanQ}%,message.ilike.%${cleanQ}%`
      );
    }

    const [{ data, count, error }, { data: allSuccessRows }] = await Promise.all([
      query.range(offset, offset + pageSize - 1),
      sc
        .from('support_payments')
        .select('amount_kobo, paid_at, created_at')
        .eq('status', 'success'),
    ]);

    if (error) {
      throw new Error(`Failed to load support payments: ${error.message}`);
    }

    let monthTotalKobo = 0;
    let monthCount = 0;
    let allTimeTotalKobo = 0;
    let allTimeCount = 0;
    for (const sRow of allSuccessRows || []) {
      const kobo = Number((sRow as any).amount_kobo) || 0;
      const effectiveTs = String((sRow as any).paid_at || (sRow as any).created_at || '');
      allTimeTotalKobo += kobo;
      allTimeCount += 1;
      if (effectiveTs >= monthStartIso) {
        monthTotalKobo += kobo;
        monthCount += 1;
      }
    }

    const payments: AdminSupportPaymentItem[] = (data || []).map((r: any) => {
      const mapped = mapSupportRow(r);
      return {
        id: mapped.id,
        reference: mapped.reference,
        amountKobo: mapped.amountKobo,
        currency: mapped.currency,
        status: mapped.status,
        supporterDisplayName: getSupporterDisplayName(mapped),
        message: mapped.message,
        anonymous: mapped.anonymous,
        createdAt: mapped.createdAt,
        paidAt: mapped.paidAt,
      };
    });

    const total = Number(count) || 0;
    return {
      payments,
      totals: {
        monthTotalKobo,
        monthCount,
        allTimeTotalKobo,
        allTimeCount,
        currency: 'NGN',
      },
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  const db = storage.db;
  const where: string[] = [];
  const params: any[] = [];
  if (status !== 'all') {
    where.push('LOWER(status) = ?');
    params.push(status);
  }
  if (search) {
    const pat = `%${search.toLowerCase()}%`;
    where.push(
      `(LOWER(reference) LIKE ? OR (anonymous = 0 AND LOWER(COALESCE(supporter_name, '')) LIKE ?) OR LOWER(COALESCE(message, '')) LIKE ?)`
    );
    params.push(pat, pat, pat);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS c FROM support_payments ${whereSql}`)
    .get(...params) as { c: number } | undefined;
  const total = Number(totalRow?.c) || 0;

  const rows = db
    .prepare(
      `SELECT id, reference, amount_kobo, currency, status, supporter_name, message, anonymous, email, created_at, paid_at
       FROM support_payments ${whereSql}
       ORDER BY created_at DESC, id ASC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as Array<Record<string, any>>;

  const aggRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(amount_kobo), 0) AS allTimeTotalKobo,
         COUNT(*) AS allTimeCount,
         COALESCE(SUM(CASE WHEN COALESCE(paid_at, created_at) >= ? THEN amount_kobo ELSE 0 END), 0) AS monthTotalKobo,
         COALESCE(SUM(CASE WHEN COALESCE(paid_at, created_at) >= ? THEN 1 ELSE 0 END), 0) AS monthCount
       FROM support_payments
       WHERE LOWER(status) = 'success'`
    )
    .get(monthStartIso, monthStartIso) as Record<string, any> | undefined;

  const payments: AdminSupportPaymentItem[] = rows.map((r) => {
    const mapped = mapSupportRow(r);
    return {
      id: mapped.id,
      reference: mapped.reference,
      amountKobo: mapped.amountKobo,
      currency: mapped.currency,
      status: mapped.status,
      supporterDisplayName: getSupporterDisplayName(mapped),
      message: mapped.message,
      anonymous: mapped.anonymous,
      createdAt: mapped.createdAt,
      paidAt: mapped.paidAt,
    };
  });

  return {
    payments,
    totals: {
      monthTotalKobo: Number(aggRow?.monthTotalKobo) || 0,
      monthCount: Number(aggRow?.monthCount) || 0,
      allTimeTotalKobo: Number(aggRow?.allTimeTotalKobo) || 0,
      allTimeCount: Number(aggRow?.allTimeCount) || 0,
      currency: 'NGN',
    },
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export async function exportAdminSupportPaymentsCsv(options: {
  status?: string;
  search?: string;
}): Promise<string> {
  const result = await listAdminSupportPayments({
    page: 1,
    pageSize: 100,
    status: options.status,
    search: options.search,
  });

  const allItems: AdminSupportPaymentItem[] = [...result.payments];
  const totalPages = result.totalPages;
  for (let p = 2; p <= totalPages; p++) {
    const next = await listAdminSupportPayments({
      page: p,
      pageSize: 100,
      status: options.status,
      search: options.search,
    });
    allItems.push(...next.payments);
  }

  const header = ['Date', 'Reference', 'Supporter', 'Amount (NGN)', 'Currency', 'Status', 'Message'].join(',');
  const lines = allItems.map((item) =>
    [
      escapeCsvCell(item.paidAt || item.createdAt),
      escapeCsvCell(item.reference),
      escapeCsvCell(item.anonymous ? 'Anonymous' : item.supporterDisplayName),
      escapeCsvCell((item.amountKobo / 100).toFixed(2)),
      escapeCsvCell(item.currency),
      escapeCsvCell(item.status),
      escapeCsvCell(item.message || ''),
    ].join(',')
  );

  return [header, ...lines].join('\n');
}
