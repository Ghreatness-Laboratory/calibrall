import { NextResponse } from 'next/server';
import { getServerAuthSession } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { extractClientIp } from '@/lib/auth/botProtection';
import { resolvePaystackSecretKey } from '@/lib/payments/paystackService';
import {
  createPendingSupportPayment,
  generateSupportReference,
  logSupportCallStep,
  sanitizeSupportText,
  validateSupportAmountNgn,
  validateSupportEmail,
} from '@/lib/payments/supportService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(request: Request) {
  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit({
    key: `support:init:ip:${clientIp}`,
    limit: 12,
    windowMs: 60_000,
    message: 'Too many payment attempts from this address. Please wait a minute.',
  });
  if (!ipLimit.allowed && ipLimit.errorResponse) {
    return ipLimit.errorResponse;
  }

  const session = await getServerAuthSession(request).catch(() => null);
  if (session?.user?.id) {
    const userLimit = checkRateLimit({
      key: `support:init:user:${session.user.id}`,
      limit: 10,
      windowMs: 60_000,
      message: 'Too many payment attempts. Please wait a minute.',
    });
    if (!userLimit.allowed && userLimit.errorResponse) {
      return userLimit.errorResponse;
    }
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object') {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = {};
  }

  const amountCheck = validateSupportAmountNgn(body.amountNgn);
  if (!amountCheck.ok) {
    const errMsg = 'error' in amountCheck ? amountCheck.error : 'Invalid support amount.';
    return NextResponse.json(
      { error: errMsg, code: 'INVALID_AMOUNT' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const anonymous = body.anonymous === true || body.anonymous === 'true';
  const sessionEmail = session?.user?.email ? validateSupportEmail(session.user.email) : null;
  const inputEmail = validateSupportEmail(body.email);
  const resolvedEmail = sessionEmail || inputEmail;

  if (!resolvedEmail) {
    return NextResponse.json(
      { error: 'Please provide a valid email address for your Paystack receipt.', code: 'INVALID_EMAIL' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const supporterName = anonymous ? null : sanitizeSupportText(body.name, 60);
  const message = sanitizeSupportText(body.message, 240);

  const secret = resolvePaystackSecretKey();
  if (!secret) {
    await logSupportCallStep({
      endpoint: 'paystack/initialize',
      method: 'POST',
      statusCode: 503,
      ok: false,
      responseBody: 'PAYSTACK_UNCONFIGURED',
      error: 'Paystack secret key is not configured.',
    });
    return NextResponse.json(
      {
        error: 'Paystack is not configured in this environment yet.',
        code: 'PAYSTACK_UNCONFIGURED',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const reference = generateSupportReference();
  const reqOrigin = new URL(request.url).origin;
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || reqOrigin).replace(/\/+$/, '');
  const callbackUrl = `${baseUrl}/support/thank-you`;

  const t0 = Date.now();
  try {
    await createPendingSupportPayment({
      reference,
      userId: session?.user?.id ?? null,
      email: resolvedEmail,
      amountKobo: amountCheck.amountKobo,
      supporterName,
      message,
      anonymous,
    });

    const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: resolvedEmail,
        amount: amountCheck.amountKobo,
        currency: 'NGN',
        reference,
        callback_url: callbackUrl,
        metadata: {
          payment_kind: 'support',
          user_id: session?.user?.id ?? null,
          expected_amount_kobo: amountCheck.amountKobo,
          anonymous,
          supporter_name: supporterName,
          message,
        },
      }),
    });

    const latencyMs = Date.now() - t0;
    const json = await paystackRes.json().catch(() => ({}));

    if (!paystackRes.ok || !json?.status || !json?.data?.authorization_url) {
      const errMsg = String(json?.message || 'Unable to initialize Paystack support payment.');
      await logSupportCallStep({
        endpoint: 'paystack/initialize',
        method: 'POST',
        statusCode: paystackRes.status,
        ok: false,
        latencyMs,
        responseBody: errMsg,
        error: errMsg,
      });
      return NextResponse.json(
        { error: errMsg },
        { status: 502, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    await logSupportCallStep({
      endpoint: 'paystack/initialize',
      method: 'POST',
      statusCode: paystackRes.status,
      ok: true,
      latencyMs,
      responseBody: `reference=${reference};amountKobo=${amountCheck.amountKobo};anonymous=${anonymous}`,
    });

    return NextResponse.json(
      {
        authorizationUrl: String(json.data.authorization_url),
        reference: String(json.data.reference || reference),
        amountNgn: amountCheck.amountNgn,
        amountKobo: amountCheck.amountKobo,
        currency: 'NGN',
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    const latencyMs = Date.now() - t0;
    const errMsg = err?.message || 'Support payment initialization failed.';
    await logSupportCallStep({
      endpoint: 'paystack/initialize',
      method: 'POST',
      statusCode: null,
      ok: false,
      latencyMs,
      responseBody: errMsg,
      error: errMsg,
    });
    return NextResponse.json(
      { error: errMsg },
      { status: 502, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
