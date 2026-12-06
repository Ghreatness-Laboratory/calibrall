import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { getFootballDataProvider } from '@/lib/data/provider';
import { serverCache } from '@/lib/cache/serverCache';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { extractClientIp } from '@/lib/auth/botProtection';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request?: Request) {
  if (request) {
    const rl = checkRateLimit({
      key: `health_v1:ip:${extractClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed && rl.errorResponse) {
      return rl.errorResponse;
    }
  }

  const cached = await serverCache.get<Record<string, any>>('health_v1:v1');
  if (cached) {
    return NextResponse.json(cached, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60' },
    });
  }

  const isProd = process.env.NODE_ENV === 'production';
  const provider = getFootballDataProvider();
  const providerHealth = await provider.getHealth();

  if (isProd && !isSupabaseConfigured) {
    return NextResponse.json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      environment: 'production',
      error: 'CRITICAL PERSISTENCE FAILURE: Supabase database is not configured in production. Silent in-memory and local mock fallbacks are strictly prohibited.',
      services: {
        database: {
          engine: 'PostgreSQL / Supabase',
          isConfigured: false,
          mode: 'DISCONNECTED',
          error: 'Missing SUPABASE_URL and SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY. In production, persistent storage is mandatory.',
        },
        models: {
          dixonColesGoals: 'v2.5.0-online',
          negBinomialCorners: 'v1.8.0-online',
          bookingsDisciplinary: 'v1.2.4-online',
        },
        provider: providerHealth,
      },
    }, { status: 503, headers: { 'Cache-Control': 'no-store, max-age=0' } });
  }

  const payload = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    services: {
      database: {
        engine: 'PostgreSQL / Supabase',
        isConfigured: isSupabaseConfigured,
        mode: isSupabaseConfigured ? 'CONNECTED' : 'LOCAL_DEV_SEED_MODE',
        notice: isSupabaseConfigured
          ? 'Connected to Supabase PostgreSQL persistent storage'
          : 'Development mode active. In production, unconfigured Supabase will fail loudly with HTTP 503 error.',
      },
      models: {
        dixonColesGoals: 'v2.5.0-online',
        negBinomialCorners: 'v1.8.0-online',
        bookingsDisciplinary: 'v1.2.4-online',
      },
      provider: providerHealth,
    },
  };

  await serverCache.set('health_v1:v1', payload, 120);

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60' },
  });
}

