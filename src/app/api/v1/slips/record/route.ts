import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';
import { getDailySlipRecordSummary } from '@/lib/slips/dailySlipRecord';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const cacheKey = 'daily_slip_record_summary:v2';
  let summary = await serverCache.get<Awaited<ReturnType<typeof getDailySlipRecordSummary>>>(cacheKey);
  if (!summary) {
    summary = await getDailySlipRecordSummary();
    await serverCache.set(cacheKey, summary, 120);
  }

  return NextResponse.json(summary, {
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}
