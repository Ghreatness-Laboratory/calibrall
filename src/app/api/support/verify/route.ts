import { NextResponse } from 'next/server';
import { getServerAuthSession } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { extractClientIp } from '@/lib/auth/botProtection';
import {
  isSupportPaymentReference,
  verifySupportTransactionWithPaystack,
} from '@/lib/payments/supportService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit({
    key: `support:verify:ip:${clientIp}`,
    limit: 30,
    windowMs: 60_000,
    message: 'Too many verification requests. Please wait a moment.',
  });
  if (!ipLimit.allowed && ipLimit.errorResponse) {
    return ipLimit.errorResponse;
  }

  const session = await getServerAuthSession(request).catch(() => null);
  if (session?.user?.id) {
    const userLimit = checkRateLimit({
      key: `support:verify:user:${session.user.id}`,
      limit: 25,
      windowMs: 60_000,
      message: 'Too many verification requests. Please wait a moment.',
    });
    if (!userLimit.allowed && userLimit.errorResponse) {
      return userLimit.errorResponse;
    }
  }

  const { searchParams } = new URL(request.url);
  const reference = (searchParams.get('reference') || searchParams.get('trxref') || '').trim();
  if (!reference || !isSupportPaymentReference(reference)) {
    return NextResponse.json(
      { error: 'Valid support payment reference is required.', code: 'INVALID_REFERENCE' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const result = await verifySupportTransactionWithPaystack({ reference });
  if (!result.ok && !result.record) {
    return NextResponse.json(
      { error: result.error || 'Unable to verify support payment.' },
      { status: result.httpStatus, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rec = result.record;
  return NextResponse.json(
    {
      verified: result.verified,
      alreadyProcessed: result.alreadyProcessed,
      reference,
      status: rec?.status || 'pending',
      amountKobo: rec?.amountKobo ?? 0,
      currency: rec?.currency ?? 'NGN',
      paidAt: rec?.paidAt ?? null,
      anonymous: rec?.anonymous ?? false,
      error: result.error,
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
