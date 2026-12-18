import React from 'react';
import dynamic from 'next/dynamic';
import { RecordSkeleton } from '@/components/RouteSkeletons';

const SlipBuilderView = dynamic(() => import('@/components/slips/SlipBuilderView'), {
  ssr: false,
  loading: () => (
    <div className="space-y-4 py-2">
      <div className="h-8 w-48 bg-[var(--surface)] rounded-[10px] animate-pulse" />
      <RecordSkeleton rows={3} />
    </div>
  ),
});

export const metadata = {
  title: 'Slip Builder · Calibrall',
  description: 'Build multi leg match combinations from calibrated probabilities and stored prices.',
};

export default function SlipsPage() {
  return <SlipBuilderView />;
}
