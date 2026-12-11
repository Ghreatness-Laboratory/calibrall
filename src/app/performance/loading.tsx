import React from 'react';
import { RecordSkeleton } from '@/components/RouteSkeletons';

export default function PerformanceLoading() {
  return <RecordSkeleton rows={5} />;
}
