import { NextResponse } from 'next/server';
import {
  applyPaystackPaymentRecord,
  handlePaystackSubscriptionEvent,
  recordLastPaystackWebhook,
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

const SUBSCRIPTION_EVENTS = new Set([
  'subscription.create',
  'subscription.disable',
  'subscription.not_renew',
  'invoice.create',
  'invoice.update',
  'invoice.payment_failed',
]);

export async function POST(request: Request) {
  const secret = resolvePaystackSecretKey();
  if (!secret) {
    await recordLastPaystackWebhook({
      event: 'unconfigured',
      result: 'rejected: missing PAYSTACK_SECRET_KEY',
      httpStatus: 503,
    });
    return NextResponse.json(
      { error: 'Paystack webhook secret is not configured.' },
      { status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-paystack-signature') || '';
  if (!verifyPaystackWebhookSignature(rawBody, signature, secret)) {
    await recordLastPaystackWebhook({
      event: 'signature_invalid',
      result: 'rejected: invalid x-paystack-signature',
      httpStatus: 401,
    });
    return NextResponse.json(
      { error: 'Invalid or missing Paystack webhook signature.' },
      { status: 401, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    await recordLastPaystackWebhook({
      event: 'invalid_json',
      result: 'rejected: invalid JSON body',
      httpStatus: 400,
    });
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const event = String(payload?.event || '').toLowerCase();
  const data = payload?.data || {};
  const reference = String(data?.reference || data?.transaction?.reference || data?.invoice_code || '').trim();

  try {
    // Handle subscription and invoice lifecycle events (may not include data.reference)
    if (SUBSCRIPTION_EVENTS.has(event)) {
      const subResult = await handlePaystackSubscriptionEvent({
        event,
        data,
        rawPayload: payload,
      });

      await recordLastPaystackWebhook({
        event,
        result: `${subResult.action}${subResult.plan ? ` (${subResult.plan})` : ''}`,
        reference: reference || data?.subscription_code || null,
        httpStatus: 200,
      });

      return NextResponse.json({
        received: true,
        event,
        handled: subResult.handled,
        action: subResult.action,
        plan: subResult.plan,
        tierExpiresAt: subResult.tierExpiresAt,
      });
    }

    if (!reference) {
      await recordLastPaystackWebhook({
        event: event || 'unknown',
        result: 'rejected: missing payment reference',
        httpStatus: 400,
      });
      return NextResponse.json({ error: 'Missing payment reference.' }, { status: 400 });
    }

    const status =
      event === 'charge.success'
        ? 'success'
        : event === 'charge.failed'
        ? 'failed'
        : String(data?.status || event || 'pending').toLowerCase();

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

      await recordLastPaystackWebhook({
        event: event || 'charge',
        result: `support:${supportResult.record.status}${supportResult.alreadyProcessed ? ' (duplicate)' : ''}`,
        reference,
        httpStatus: 200,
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

    const isRenewalFailure =
      event === 'charge.failed' &&
      Boolean(data?.plan?.plan_code || data?.metadata?.checkout_mode === 'renewal' || data?.invoice_code);

    const result = await applyPaystackPaymentRecord({
      reference,
      userId: data?.metadata?.user_id ? String(data.metadata.user_id) : null,
      customerEmail: data?.customer?.email ? String(data.customer.email) : null,
      planCode: data?.plan?.plan_code || data?.plan_object?.plan_code || null,
      planRaw: data?.metadata?.plan || data?.plan?.name || null,
      amountKobo: Number(data?.amount) || 0,
      currency: String(data?.currency || 'NGN'),
      status,
      channel: data?.channel ? String(data.channel) : 'paystack',
      paidAt: data?.paid_at ? String(data.paid_at) : null,
      durationDays: Number(data?.metadata?.duration_days || PLAN_PERIOD_DAYS),
      autoDowngradeOnFailure: isRenewalFailure,
      metadata: data?.metadata || {},
      rawWebhook: payload,
    });

    await recordLastPaystackWebhook({
      event: event || 'charge',
      result: result.alreadyProcessed
        ? `duplicate (${result.plan})`
        : result.applied
        ? `applied ${result.plan}`
        : result.errorReason || `${result.status} (${result.plan})`,
      reference,
      httpStatus: 200,
    });

    return NextResponse.json({
      received: true,
      reference,
      plan: result.plan,
      status: result.status,
      applied: result.applied,
      alreadyProcessed: result.alreadyProcessed,
      tierExpiresAt: result.tierExpiresAt,
      ...(result.errorReason ? { reason: result.errorReason } : {}),
    });
  } catch (err: any) {
    await recordLastPaystackWebhook({
      event: event || 'unknown',
      result: `error: ${err?.message || 'persist failed'}`,
      reference: reference || null,
      httpStatus: 503,
    });
    return NextResponse.json(
      { error: err?.message || 'Failed to persist Paystack webhook event.' },
      { status: 503 }
    );
  }
}
