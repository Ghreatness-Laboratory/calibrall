import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { serverCache } from '@/lib/cache/serverCache';
import { getSlipScannerTierPolicy } from '@/lib/tiers';
import { analyzeConfirmedSlip } from '@/lib/slips/slipStage2Analyzer';
import {
  getSlipScanUsageToday,
  incrementSlipScanUsageToday,
  recordAnonymizedSlipAnalysisCounts,
} from '@/lib/slips/scannedSlipStore';
import type { ConfirmedScannedSlipLeg, SlipScanQuotaStatus } from '@/lib/slips/scannerTypes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

function todayUtcDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildQuotaStatus(
  policy: ReturnType<typeof getSlipScannerTierPolicy>,
  scansUsedToday: number
): SlipScanQuotaStatus {
  const scansRemainingToday =
    policy.dailyScanLimit === null
      ? null
      : Math.max(0, policy.dailyScanLimit - scansUsedToday);
  return {
    tier: policy.tier,
    isAdmin: policy.isAdmin,
    enabled: policy.enabled,
    dailyScanLimit: policy.dailyScanLimit,
    scansUsedToday,
    scansRemainingToday,
  };
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const userId = auth.session.user.id;
  const policy = getSlipScannerTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);

  if (!policy.enabled) {
    return NextResponse.json(
      {
        error: 'Scan a slip is available on Pro and Premium plans. Upgrade to Pro to analyse bet slips.',
        code: 'SLIP_SCANNER_PRO_REQUIRED',
        requiredPlan: 'pro',
        upgradeUrl: '/pricing?feature=slip_scanner',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rateCheck = checkRateLimit({
    key: `slip_analyse:${userId}`,
    limit: 20,
    windowMs: 60_000,
    message: 'Too many slip analysis requests in one minute. Please wait briefly before retrying.',
  });
  if (!rateCheck.allowed && rateCheck.errorResponse) {
    return rateCheck.errorResponse;
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
  }

  const legs = Array.isArray(body?.legs) ? (body.legs as ConfirmedScannedSlipLeg[]) : [];
  if (legs.length === 0) {
    return NextResponse.json(
      { error: 'Confirm at least one leg before running Stage 2 analysis.' },
      { status: 400 }
    );
  }

  if (legs.length > 40) {
    return NextResponse.json(
      { error: 'Maximum 40 legs per slip analysis.' },
      { status: 400 }
    );
  }

  const dateIso = todayUtcDateIso();
  const scansUsedBefore = await getSlipScanUsageToday(userId, dateIso);
  const scanAlreadyCharged = body?.scanAlreadyCharged === true;

  if (policy.dailyScanLimit !== null) {
    const limitExceeded = scanAlreadyCharged
      ? scansUsedBefore > policy.dailyScanLimit
      : scansUsedBefore >= policy.dailyScanLimit;
    if (limitExceeded) {
      return NextResponse.json(
        {
          error: `Daily Bet Slip Scanner limit reached (${policy.dailyScanLimit} scans per day). Limit resets at 00:00 UTC.`,
          code: 'SLIP_SCAN_DAILY_LIMIT',
          quota: buildQuotaStatus(policy, scansUsedBefore),
        },
        { status: 429, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }
  }

  const normBookmaker = typeof body?.bookmakerName === 'string' ? body.bookmakerName : null;
  const normTotalOdds =
    typeof body?.totalOddsRead === 'number' && Number.isFinite(body.totalOddsRead)
      ? body.totalOddsRead
      : null;
  const normStake =
    typeof body?.stake === 'number' && Number.isFinite(body.stake) ? body.stake : null;

  const cacheHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        tier: policy.tier,
        isAdmin: policy.isAdmin,
        bookmakerName: normBookmaker,
        totalOddsRead: normTotalOdds,
        stake: normStake,
        legs,
      }),
      'utf8'
    )
    .digest('hex');
  const cacheKey = `slip_analyse:v1:${cacheHash}`;

  try {
    const cachedAnalysis = await serverCache.get<Awaited<ReturnType<typeof analyzeConfirmedSlip>>>(cacheKey);
    if (cachedAnalysis) {
      return NextResponse.json(
        {
          ...cachedAnalysis,
          cacheHit: true,
          quota: buildQuotaStatus(policy, scansUsedBefore),
        },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const analysis = await analyzeConfirmedSlip({
      bookmakerName: normBookmaker,
      totalOddsRead: normTotalOdds,
      stake: normStake,
      legs,
      options: {
        userTier: policy.tier,
        isAdmin: policy.isAdmin,
      },
    });

    await serverCache.set(cacheKey, analysis, 600);

    const scansUsedToday = scanAlreadyCharged
      ? scansUsedBefore
      : await incrementSlipScanUsageToday(userId, dateIso);

    await recordAnonymizedSlipAnalysisCounts(analysis.counts);

    return NextResponse.json(
      {
        ...analysis,
        quota: buildQuotaStatus(policy, scansUsedToday),
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      {
        error: err?.message || 'Unable to analyse slip legs right now.',
        code: 'SLIP_ANALYSIS_ERROR',
      },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
