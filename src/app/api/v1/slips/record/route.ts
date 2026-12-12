import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';
import {
  getDailySlipRecordSummary,
  settleDailyRecordSlips,
  trackSlipInRecord,
} from '@/lib/slips/dailySlipRecord';
import type { BuiltSlip, SlipOddsBasis } from '@/lib/slips/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const RECORD_SUMMARY_CACHE_KEY = 'daily_slip_record_summary:v3';

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  try {
    const settled = await settleDailyRecordSlips();
    if (settled.settledCount > 0) {
      await serverCache.bust(RECORD_SUMMARY_CACHE_KEY);
    }
  } catch {
    // Non-fatal: still return existing summary
  }

  let summary = await serverCache.get<Awaited<ReturnType<typeof getDailySlipRecordSummary>>>(
    RECORD_SUMMARY_CACHE_KEY
  );
  if (!summary) {
    summary = await getDailySlipRecordSummary();
    await serverCache.set(RECORD_SUMMARY_CACHE_KEY, summary, 60);
  }

  return NextResponse.json(summary, {
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  let body: { slip?: BuiltSlip; oddsBasis?: SlipOddsBasis } = {};
  try {
    body = (await request.json()) || {};
  } catch {
    return NextResponse.json(
      { error: 'Invalid request payload' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const slip = body?.slip;
  if (!slip || !Array.isArray(slip.legs) || slip.legs.length === 0) {
    return NextResponse.json(
      { error: 'A valid slip with at least one leg is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  if (
    slip.includesModelFairOdds ||
    slip.isBookable === false ||
    slip.legs.some((l) => l.oddsSourceType === 'model_fair')
  ) {
    return NextResponse.json(
      { error: 'Fair odds slips are not bookable and cannot be recorded.' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const oddsBasis: SlipOddsBasis = body?.oddsBasis === 'model_fair' ? 'model_fair' : 'real';
  const result = await trackSlipInRecord(slip, oddsBasis);

  if (!result.tracked || !result.record) {
    return NextResponse.json(
      { error: 'Could not save slip to record' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  await serverCache.bust(RECORD_SUMMARY_CACHE_KEY);

  return NextResponse.json(result, {
    status: 200,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  });
}
