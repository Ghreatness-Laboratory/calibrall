import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import artifacts from '@/lib/prediction/stackerArtifacts.json';
import pooledRecalibration from '@/lib/prediction/pooledRecalibration.json';
import shadowFavRecalibration from '@/lib/prediction/shadowFavRecalibration.json';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';
import { computeBasketballReliabilityReport } from '@/lib/basketball/reliabilityCheck';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const [shadowComparison, basketballReliability] = await Promise.all([
    shadowLearningLoop.loadSummaryFromDb(),
    computeBasketballReliabilityReport(),
  ]);

  return NextResponse.json(
    {
      artifacts,
      pooledRecalibration,
      shadowFavRecalibration,
      shadowComparison,
      basketballReliability,
      lastLiveAuditAt: shadowLearningLoop.getLastAuditAt(),
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
