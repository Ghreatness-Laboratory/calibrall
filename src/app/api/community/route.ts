import { NextResponse } from 'next/server';
import { loadPublicCommunityLinks } from '@/lib/community/communityLinks';

export const dynamic = 'force-dynamic';

export async function GET() {
  const links = await loadPublicCommunityLinks();
  return NextResponse.json(
    { links: links.map((l) => ({ key: l.key, label: l.label, url: l.url })) },
    { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60' } }
  );
}
