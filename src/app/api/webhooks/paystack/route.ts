import { NextResponse } from 'next/server';
import {
  applyPaystackPaymentRecord,
  resolvePaystackSecretKey,
  verifyPaystackWebhookSignature,
} from '@/lib/payments/paystackService';
import {
  applySupportPaymentRecord,
  isSupportPaymentReference,
  logSupportCallStep,
} from '@/lib/payments/supportService';
import { PLAN_PERIOD_DAYS } from '@/lib/tiers';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(request: Request) {
  const secret = resolvePaystackSecretKey();
  if (!secret) {
    return NextResponse.json(
      { error: 'Paystack webhook secret is not configured.' },
      { status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-paystack-signature') || '';
  if (!verifyPaystackWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { error: 'Invalid or missing Paystack webhook signature.' },
      { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const event = String(payload?.event || '').toLowerCase();
  const data = payload?.data || {};
  const reference = String(data?.reference || '').trim();
  if (!reference) {
    return NextResponse.json({ error: 'Missing payment reference.' }, { status: 400 });
  }

  const status =
    event === 'charge.success'
      ? 'success'
      : event === 'charge.failed'
      ? 'failed'
      : String(data?.status || event || 'pending').toLowerCase();

  try {
    // Voluntary support payments are strictly isolated from subscriptions and tiers
    if (isSupportPaymentReference(reference, data?.metadata)) {
      const meta = data?.metadata && typeof data.metadata === 'object' ? data.metadata : {};
      const supportResult = await applySupportPaymentRecord({
        reference,
        userId: meta?.user_id ? String(meta.user_id) : null,
        customerEmail: data?.customer?.email ? String(data.customer.email) : null,
        amountKobo: Number(data?.amount) || 0,
        currency: String(data?.currency || 'NGN'),
        status,
        paystackId: data?.id ?? null,
        paidAt: data?.paid_at ? String(data.paid_at) : null,
        supporterName: meta?.supporter_name ? String(meta.supporter_name) : null,
        message: meta?.message ? String(meta.message) : null,
        anonymous: meta?.anonymous === true || meta?.anonymous === 'true',
      });

      await logSupportCallStep({
        endpoint: `paystack/webhook/${event || 'unknown'}`,
        method: 'POST',
        statusCode: 200,
        ok: supportResult.record.status === 'success',
        responseBody: `reference=${reference};status=${supportResult.record.status};alreadyProcessed=${supportResult.alreadyProcessed}`,
        error: supportResult.errorReason || null,
      });

      return NextResponse.json({
        received: true,
        kind: 'support',
        reference,
        status: supportResult.record.status,
        applied: supportResult.applied,
        alreadyProcessed: supportResult.alreadyProcessed,
      });
    }

    const result = await applyPaystackPaymentRecord({
      reference,
      userId: data?.metadata?.user_id ? String(data.metadata.user_id) : null,
      customerEmail: data?.customer?.email ? String(data.customer.email) : null,
      planRaw: data?.metadata?.plan || data?.plan?.name || 'pro',
      amountKobo: Number(data?.amount) || 0,
      currency: String(data?.currency || 'NGN'),
      status,
      channel: data?.channel ? String(data.channel) : 'paystack',
      paidAt: data?.paid_at ? String(data.paid_at) : null,
      durationDays: Number(data?.metadata?.duration_days || PLAN_PERIOD_DAYS),
      metadata: data?.metadata || {},
      rawWebhook: payload,
    });

    return NextResponse.json({
      received: true,
      reference,
      status: result.status,
      applied: result.applied,
      alreadyProcessed: result.alreadyProcessed,
      tierExpiresAt: result.tierExpiresAt,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to persist Paystack webhook event.' },
      { status: 503 }
    );
  }
}
