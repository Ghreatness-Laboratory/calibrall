import React from 'react';
import dynamic from 'next/dynamic';
import { RecordSkeleton } from '@/components/RouteSkeletons';

const SlipScannerClient = dynamic(() => import('@/components/slips/SlipScannerClient'), {
  ssr: false,
  loading: () => (
    <div className="space-y-4 py-2">
      <div className="h-8 w-52 bg-[var(--surface)] rounded-[10px] animate-pulse" />
      <RecordSkeleton rows={3} />
    </div>
  ),
});

export const metadata = {
  title: 'Bet Slip Scanner · Calibrall',
  description:
    'Upload or paste a football bet slip to extract selections, map bookmaker markets, and match Calibrall fixtures.',
};

export default function SlipScanPage() {
  return <SlipScannerClient />;
}
