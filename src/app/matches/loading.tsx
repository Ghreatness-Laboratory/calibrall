import React from 'react';
import { FixtureListSkeleton } from '@/components/RouteSkeletons';

export default function MatchesLoading() {
  return <FixtureListSkeleton cards={6} />;
}
