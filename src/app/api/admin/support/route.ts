import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { writeAdminAuditLog } from '@/lib/admin/adminService';
import {
  exportAdminSupportPaymentsCsv,
  listAdminSupportPayments,
} from '@/lib/payments/supportService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const rl = checkRateLimit({
    key: `admin:support:list:${auth.session.user.id}`,
    limit: 90,
    windowMs: 60_000,
  });
  if (!rl.allowed && rl.errorResponse) return rl.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || undefined;
    const search = searchParams.get('search') || undefined;
    const format = (searchParams.get('format') || '').toLowerCase();

    if (format === 'csv') {
      const csv = await exportAdminSupportPaymentsCsv({ status, search });
      try {
        await writeAdminAuditLog({
          adminSession: auth.session,
          action: 'support_csv_export',
          entityType: 'support_payments',
          note: `Exported support payments CSV (status=${status || 'all'})`,
        });
      } catch {
        // Non-fatal if audit log table unavailable
      }
      const dateStamp = new Date().toISOString().slice(0, 10);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="calibrall-support-${dateStamp}.csv"`,
          'Cache-Control': 'no-store, max-age=0',
        },
      });
    }

    const data = await listAdminSupportPayments({
      page: Number(searchParams.get('page') || 1),
      pageSize: Number(searchParams.get('pageSize') || 25),
      status,
      search,
    });

    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load support payments.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
