import React from 'react';
import SlipScannerClient from '@/components/slips/SlipScannerClient';

export const metadata = {
  title: 'Bet Slip Scanner · Calibrall',
  description:
    'Upload or paste a football bet slip to extract selections, map bookmaker markets, and match Calibrall fixtures.',
};

export default function SlipScanPage() {
  return <SlipScannerClient />;
}
