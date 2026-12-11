import React from 'react';
import nextDynamic from 'next/dynamic';
import LogoLoader from '@/components/LogoLoader';

const SlipScannerClient = nextDynamic(() => import('@/components/slips/SlipScannerClient'), {
  ssr: false,
  loading: () => <LogoLoader fullScreen size={44} label="Loading slip scanner" />,
});

export const metadata = {
  title: 'Bet Slip Scanner · Calibrall',
  description:
    'Upload or paste a football bet slip to extract selections, map bookmaker markets, and match Calibrall fixtures.',
};

export default function SlipScanPage() {
  return <SlipScannerClient />;
}
