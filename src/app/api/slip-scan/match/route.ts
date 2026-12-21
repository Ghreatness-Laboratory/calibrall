import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { getSlipScannerTierPolicy } from '@/lib/tiers';
import { computeRecomputedTotalOdds, matchAndMapSlipLegs } from '@/lib/slips/fixtureMatcher';
import { makeFieldConfidence, RawExtractedLeg } from '@/lib/slips/scannerTypes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Re-maps market wording and re-matches edited or manually added legs against
 * Calibrall fixtures without spending a vision scan quota call.
 */
export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const policy = getSlipScannerTierPolicy(auth.session.effectiveTier, auth.session.isAdmin);
  if (!policy.enabled) {
    return NextResponse.json(
      {
        error: 'Scan a slip requires a Pro or Premium plan.',
        code: 'SLIP_SCANNER_PRO_REQUIRED',
        requiredPlan: 'pro',
      },
      { status: 403 }
    );
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
  }

  const inputLegs = Array.isArray(body?.legs) ? body.legs : [];
  if (inputLegs.length === 0) {
    return NextResponse.json(
      { legs: [], totalOddsRecomputed: null },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rawLegs: RawExtractedLeg[] = inputLegs.slice(0, 40).map((item: any) => ({
    homeTeam: item?.homeTeam ? String(item.homeTeam).trim() : null,
    awayTeam: item?.awayTeam ? String(item.awayTeam).trim() : null,
    league: item?.league ? String(item.league).trim() : null,
    kickoffDateTime: item?.kickoffDateTime ? String(item.kickoffDateTime).trim() : null,
    rawMarketText: item?.rawMarketText ? String(item.rawMarketText).trim() : null,
    selection: item?.selection ? String(item.selection).trim() : null,
    line:
      item?.line !== undefined && item?.line !== null && item?.line !== '' && Number.isFinite(Number(item.line))
        ? Number(item.line)
        : null,
    odds:
      item?.odds !== undefined && item?.odds !== null && item?.odds !== '' && Number.isFinite(Number(item.odds))
        ? Number(item.odds)
        : null,
    confidence: item?.confidence || {
      teams: makeFieldConfidence(1),
      market: makeFieldConfidence(1),
      selection: makeFieldConfidence(1),
      line: makeFieldConfidence(1),
      odds: makeFieldConfidence(item?.odds ? 1 : 0.6),
      dateLeague: makeFieldConfidence(0.9),
    },
  }));

  const legs = await matchAndMapSlipLegs(rawLegs);

  return NextResponse.json(
    {
      legs,
      totalOddsRecomputed: computeRecomputedTotalOdds(legs),
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
