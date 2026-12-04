import { NextRequest } from 'next/server';
import { handleAuthCallback } from '@/lib/auth/callbackHandler';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  return handleAuthCallback(request);
}
