import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { getSlipScannerTierPolicy } from '@/lib/tiers';
import {
  deleteAllUserSavedScannedSlips,
  listUserSavedScannedSlips,
  saveConfirmedScannedSlip,
} from '@/lib/slips/scannedSlipStore';
import { ConfirmedScannedSlipLeg } from '@/lib/slips/scannerTypes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const slips = await listUserSavedScannedSlips(auth.session.user.id, 30);
  return NextResponse.json(
    { slips },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}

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

  if (body?.confirmed !== true) {
    return NextResponse.json(
      { error: 'Please review and confirm legs ("Looks right, analyse") before saving.' },
      { status: 400 }
    );
  }

  const legs = Array.isArray(body?.legs) ? (body.legs as ConfirmedScannedSlipLeg[]) : [];
  if (legs.length === 0) {
    return NextResponse.json(
      { error: 'At least one leg is required to confirm and save a scanned slip.' },
      { status: 400 }
    );
  }

  try {
    const saved = await saveConfirmedScannedSlip({
      userId: auth.session.user.id,
      bookmakerName: typeof body?.bookmakerName === 'string' ? body.bookmakerName : null,
      totalOddsRead:
        typeof body?.totalOddsRead === 'number' && Number.isFinite(body.totalOddsRead)
          ? body.totalOddsRead
          : null,
      totalOddsRecomputed:
        typeof body?.totalOddsRecomputed === 'number' && Number.isFinite(body.totalOddsRecomputed)
          ? body.totalOddsRecomputed
          : null,
      stake: typeof body?.stake === 'number' && Number.isFinite(body.stake) ? body.stake : null,
      legs,
      confirmedForStage2: true,
      source: typeof body?.source === 'string' ? body.source : 'scanner',
      status: typeof body?.status === 'string' ? body.status : 'confirmed',
    });

    return NextResponse.json(
      { slip: saved },
      { status: 201, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Unable to save confirmed slip.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  try {
    const deletedCount = await deleteAllUserSavedScannedSlips(auth.session.user.id);
    return NextResponse.json(
      { deletedCount, message: 'All your saved scanned slips have been deleted.' },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to delete saved slips.' },
      { status: 500 }
    );
  }
}
