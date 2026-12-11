import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import nextDynamic from 'next/dynamic';
import LogoLoader from '@/components/LogoLoader';

const AdminConsoleClient = nextDynamic(() => import('@/components/admin/AdminConsoleClient'), {
  ssr: false,
  loading: () => <LogoLoader fullScreen size={46} label="Loading admin console" />,
});

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'System admin | Calibrall',
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminPage() {
  return (
    <Suspense
      fallback={<LogoLoader fullScreen size={46} label="Loading admin console" />}
    >
      <AdminConsoleClient />
    </Suspense>
  );
}
