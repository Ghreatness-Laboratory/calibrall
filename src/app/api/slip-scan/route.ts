import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { getSlipScannerTierPolicy, SLIP_SCANNER_CONFIG } from '@/lib/tiers';
import {
  extractBetSlipWithGeminiVision,
  SlipVisionError,
} from '@/lib/slips/geminiVisionExtractor';
import { getProviderCallCountToday } from '@/lib/data/providerCallLogger';
import { parseTextSlipLegs } from '@/lib/slips/textSlipParser';
import {
  computeRecomputedTotalOdds,
  matchAndMapSlipLegs,
} from '@/lib/slips/fixtureMatcher';
import {
  getSlipScanUsageToday,
  incrementSlipScanUsageToday,
} from '@/lib/slips/scannedSlipStore';
import {
  makeFieldConfidence,
  RawExtractedLeg,
  SlipExtractionResult,
  SlipScanQuotaStatus,
} from '@/lib/slips/scannerTypes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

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

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const policy = getSlipScannerTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);
  const scansUsedToday = await getSlipScanUsageToday(auth.session.user.id, todayUtcDateIso());

  return NextResponse.json(
    {
      quota: buildQuotaStatus(policy, scansUsedToday),
      limits: {
        maxClientBytes: SLIP_SCANNER_CONFIG.maxImageBytesClient,
        maxServerBytes: SLIP_SCANNER_CONFIG.maxImageBytesServer,
        acceptedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
      },
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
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
        error: 'Bet Slip Scanner is a Premium feature. Upgrade to Premium to scan bet slips.',
        code: 'SLIP_SCANNER_PREMIUM_REQUIRED',
        upgradeUrl: '/pricing?feature=slip_scanner',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rateCheck = checkRateLimit({
    key: `slip_scan:${userId}`,
    limit: 12,
    windowMs: 60_000,
    message: 'The scanner is busy right now. Try again in a minute, or paste the legs instead.',
  });
  if (!rateCheck.allowed && rateCheck.errorResponse) {
    return rateCheck.errorResponse;
  }

  const dateIso = todayUtcDateIso();
  const scansUsedBefore = await getSlipScanUsageToday(userId, dateIso);

  if (policy.dailyScanLimit !== null && scansUsedBefore >= policy.dailyScanLimit) {
    return NextResponse.json(
      {
        error: 'The scanner is busy right now. Try again in a minute, or paste the legs instead.',
        code: 'SLIP_SCAN_DAILY_LIMIT',
        quota: buildQuotaStatus(policy, scansUsedBefore),
      },
      { status: 429, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid request format.', code: 'INVALID_REQUEST' },
      { status: 400 }
    );
  }

  const mode = body?.mode === 'text' ? 'text' : body?.mode === 'manual' ? 'manual' : 'image';
  const startedAt = Date.now();

  if (mode === 'text') {
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!rawText) {
      return NextResponse.json(
        { error: 'Please paste at least one bet slip leg before parsing.', code: 'EMPTY_TEXT_INPUT' },
        { status: 400 }
      );
    }
    if (rawText.length > 12000) {
      return NextResponse.json(
        { error: 'Pasted slip text is too long (12,000 character maximum).', code: 'TEXT_TOO_LONG' },
        { status: 400 }
      );
    }

    const parsed = parseTextSlipLegs(rawText);
    const legs = await matchAndMapSlipLegs(parsed.legs);
    const scansUsedToday =
      legs.length > 0 ? await incrementSlipScanUsageToday(userId, dateIso) : scansUsedBefore;

    const result: SlipExtractionResult = {
      sourceMode: 'text',
      bookmakerName: parsed.bookmakerName,
      totalOddsRead: parsed.totalOddsRead,
      totalOddsRecomputed: computeRecomputedTotalOdds(legs),
      stake: parsed.stake,
      containsBookingCodeNotice: parsed.containsBookingCodeNotice,
      bookingCodeMessage: parsed.bookingCodeMessage,
      cacheHit: false,
      scanDurationMs: Date.now() - startedAt,
      legs,
      quota: buildQuotaStatus(policy, scansUsedToday),
      imageDiscarded: true,
    };

    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  }

  if (mode === 'manual') {
    const incomingLegs = Array.isArray(body?.legs) ? body.legs : [];
    const rawLegs: RawExtractedLeg[] = incomingLegs.slice(0, 40).map((item: any) => ({
      homeTeam: item?.homeTeam ? String(item.homeTeam).trim() : null,
      awayTeam: item?.awayTeam ? String(item.awayTeam).trim() : null,
      league: item?.league ? String(item.league).trim() : null,
      kickoffDateTime: item?.kickoffDateTime ? String(item.kickoffDateTime).trim() : null,
      rawMarketText: item?.rawMarketText ? String(item.rawMarketText).trim() : null,
      selection: item?.selection ? String(item.selection).trim() : null,
      line: item?.line !== undefined && item?.line !== null && Number.isFinite(Number(item.line)) ? Number(item.line) : null,
      odds: item?.odds !== undefined && item?.odds !== null && Number.isFinite(Number(item.odds)) ? Number(item.odds) : null,
      confidence: {
        teams: makeFieldConfidence(1),
        market: makeFieldConfidence(1),
        selection: makeFieldConfidence(1),
        line: makeFieldConfidence(1),
        odds: makeFieldConfidence(item?.odds ? 1 : 0.6),
        dateLeague: makeFieldConfidence(0.9),
      },
    }));

    const legs = await matchAndMapSlipLegs(rawLegs);
    const result: SlipExtractionResult = {
      sourceMode: 'manual',
      bookmakerName: null,
      totalOddsRead: null,
      totalOddsRecomputed: computeRecomputedTotalOdds(legs),
      stake: null,
      containsBookingCodeNotice: false,
      bookingCodeMessage: null,
      cacheHit: false,
      scanDurationMs: Date.now() - startedAt,
      legs,
      quota: buildQuotaStatus(policy, scansUsedBefore),
      imageDiscarded: true,
    };

    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  }

  // mode === 'image'
  const mimeTypeRaw = String(body?.mimeType || '').toLowerCase().trim();
  const normalizedMime = mimeTypeRaw === 'image/jpg' ? 'image/jpeg' : mimeTypeRaw;
  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return NextResponse.json(
      {
        error: 'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.',
        code: 'UNSUPPORTED_IMAGE_TYPE',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const cleanBase64 = rawBase64.replace(/^data:image\/[a-z0-9+.-]+;base64,/i, '');
  if (!cleanBase64) {
    return NextResponse.json(
      {
        error: 'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.',
        code: 'UNSUPPORTED_IMAGE_TYPE',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  let imageBuffer: Buffer | null = Buffer.from(cleanBase64, 'base64');
  try {
    if (imageBuffer.byteLength === 0) {
      return NextResponse.json(
        {
          error: 'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.',
          code: 'UNSUPPORTED_IMAGE_TYPE',
        },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }
    if (imageBuffer.byteLength > SLIP_SCANNER_CONFIG.maxImageBytesServer) {
      return NextResponse.json(
        {
          error: 'This image is too large (max 2.5 MB). Crop or pick a smaller screenshot, or paste the legs instead.',
          code: 'IMAGE_TOO_LARGE',
        },
        { status: 413, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const visionOut = await extractBetSlipWithGeminiVision({
      imageBuffer,
      mimeType: normalizedMime,
    });

    if (visionOut.legs.length === 0 && !visionOut.containsBookingCodeOnly) {
      return NextResponse.json(
        {
          error: "This doesn't look like a readable slip. Try a sharper, full-screen screenshot.",
          code: 'UNREADABLE_SLIP',
          quota: buildQuotaStatus(policy, scansUsedBefore),
          geminiCallsUsed: visionOut.geminiCallsUsed,
          geminiCallsToday: visionOut.geminiCallsToday,
        },
        { status: 422, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const legs = await matchAndMapSlipLegs(visionOut.legs);
    const shouldChargeScan = !visionOut.cacheHit && (legs.length > 0 || visionOut.containsBookingCodeOnly);
    const scansUsedToday = shouldChargeScan
      ? await incrementSlipScanUsageToday(userId, dateIso)
      : scansUsedBefore;

    const result: SlipExtractionResult = {
      sourceMode: 'image',
      bookmakerName: visionOut.bookmakerName,
      totalOddsRead: visionOut.totalOddsRead,
      totalOddsRecomputed: computeRecomputedTotalOdds(legs),
      stake: visionOut.stake,
      containsBookingCodeNotice: visionOut.containsBookingCodeOnly,
      bookingCodeMessage: visionOut.containsBookingCodeOnly
        ? 'Only a booking code was visible. Booking codes cannot be resolved because there is no bookmaker API. Upload the legs view or paste the legs.'
        : null,
      cacheHit: visionOut.cacheHit,
      scanDurationMs: Date.now() - startedAt,
      legs,
      quota: buildQuotaStatus(policy, scansUsedToday),
      imageDiscarded: true,
      geminiCallsUsed: visionOut.geminiCallsUsed,
      geminiCallsToday: visionOut.geminiCallsToday,
    };

    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    const geminiCallsToday = await getProviderCallCountToday('gemini_vision').catch(() => 0);
    if (err instanceof SlipVisionError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          quota: buildQuotaStatus(policy, scansUsedBefore),
          geminiCallsUsed: err.geminiCallsUsed,
          geminiCallsToday,
        },
        { status: err.status, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }
    return NextResponse.json(
      {
        error: 'Something went wrong on our side. Try again, or paste the legs.',
        code: 'SLIP_SCAN_ERROR',
        quota: buildQuotaStatus(policy, scansUsedBefore),
        geminiCallsToday,
      },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } finally {
    // Privacy contract: wipe uploaded image bytes from memory immediately after extraction
    if (imageBuffer) {
      imageBuffer.fill(0);
      imageBuffer = null;
    }
  }
}
