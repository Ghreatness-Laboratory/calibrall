import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import {
  saveTeamLogoFromFile,
  saveTeamLogoFromUrl,
} from '@/lib/data/teamLogosService';
import { writeAdminAuditLog } from '@/lib/admin/adminService';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function isSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  if (!isSameOriginMutation(request)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rl = checkRateLimit({
    key: `admin:logos:team:${auth.session.user.id}`,
    limit: 60,
    windowMs: 60_000,
    message: 'Too many logo upload requests. Please wait briefly.',
  });
  if (!rl.allowed) return rl.errorResponse!;

  try {
    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const teamId = String(formData.get('teamId') || '').trim();
      const file = formData.get('file');

      if (!teamId || !/^[a-zA-Z0-9_-]{2,120}$/.test(teamId)) {
        return NextResponse.json(
          { error: 'Valid teamId is required.' },
          { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
      }

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: 'Image file is required.' },
          { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
      }

      if (file.size === 0 || file.size > 2 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'Image file must be under 2 MB.' },
          { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
      }

      const arrayBuf = await file.arrayBuffer();
      const result = await saveTeamLogoFromFile({
        teamId,
        buffer: Buffer.from(arrayBuf),
        mimeType: file.type,
        logoSource: 'admin_upload',
      });

      await serverCache.bust('live_fixtures:');

      try {
        await writeAdminAuditLog({
          adminSession: auth.session,
          action: 'logos.upload_file',
          entityType: 'team',
          entityId: teamId,
          afterState: {
            logoUrl: result.logoUrl,
            byteSize: result.byteSize,
            storageType: result.storageType,
          },
          note: `Uploaded crest file for ${teamId}`,
        });
      } catch {
        // Non-fatal
      }

      return NextResponse.json(
        {
          success: true,
          teamId,
          logoUrl: result.logoUrl,
          logoSource: 'admin_upload',
          byteSize: result.byteSize,
          storageType: result.storageType,
        },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const body = await request.json().catch(() => null);
    const teamId = String(body?.teamId || '').trim();
    const imageUrl = String(body?.imageUrl || '').trim();

    if (!teamId || !/^[a-zA-Z0-9_-]{2,120}$/.test(teamId)) {
      return NextResponse.json(
        { error: 'Valid teamId is required.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'Image URL is required.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const result = await saveTeamLogoFromUrl({
      teamId,
      imageUrl,
      logoSource: 'admin_url',
    });

    await serverCache.bust('live_fixtures:');

    try {
      await writeAdminAuditLog({
        adminSession: auth.session,
        action: 'logos.save_url',
        entityType: 'team',
        entityId: teamId,
        afterState: {
          logoUrl: result.logoUrl,
          byteSize: result.byteSize,
          storageType: result.storageType,
        },
        note: `Saved crest from URL for ${teamId}`,
      });
    } catch {
      // Non-fatal
    }

    return NextResponse.json(
      {
        success: true,
        teamId,
        logoUrl: result.logoUrl,
        logoSource: 'admin_url',
        byteSize: result.byteSize,
        storageType: result.storageType,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to store team logo.' },
      { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
