import React from 'react';
import { MarketsListSkeleton } from '@/components/RouteSkeletons';

export default function MarketsLoading() {
  return <MarketsListSkeleton rows={5} />;
}
