import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { NextRequest } from 'next/server';

import {
  handleAuthCallback,
  resolveCallbackOrigin,
} from '../lib/auth/callbackHandler';
import {
  dynamic as callbackDynamic,
  revalidate as callbackRevalidate,
} from '../app/auth/callback/route';
import { handleAuthMiddleware } from '../middleware';
import {
  AUTH_NEXT_COOKIE_NAME,
  DEFAULT_AUTH_REDIRECT_PATH,
  sanitizeNextRedirect,
} from '../lib/auth/redirectUtils';
import {
  buildInitialTrialAssignment,
  buildServerAuthSessionFromUserAndProfile,
  getEntitlements,
  type ServerProfileRecord,
} from '../lib/supabase/serverAuth';
import { TRIAL_DAYS, TRIAL_TIER } from '../lib/tiers';

function makeRequest(url: string, opts?: { headers?: Record<string, string>; cookies?: Record<string, string> }): NextRequest {
  const headers = new Headers(opts?.headers || {});
  if (opts?.cookies) {
    const cookieHeader = Object.entries(opts.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    if (cookieHeader) headers.set('cookie', cookieHeader);
  }
  return new NextRequest(url, { headers });
}

async function runTests() {
  console.log('--- STARTING GOOGLE OAUTH CALLBACK, REDIRECT & PWA TEST SUITE ---');

  // 1. Dynamic / non-cached callback route configuration
  assert.strictEqual(callbackDynamic, 'force-dynamic', '/auth/callback must set dynamic = "force-dynamic"');
  assert.strictEqual(callbackRevalidate, 0, '/auth/callback must set revalidate = 0');

  // 2. Open redirect prevention & safe next preservation
  assert.strictEqual(sanitizeNextRedirect(undefined), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect(''), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('https://evil.example/steal'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('//evil.example/steal'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('/\\evil.example'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('/foo\\bar'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('/login?next=/fixtures'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('/signup'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('/auth/callback?code=1'), DEFAULT_AUTH_REDIRECT_PATH);
  assert.strictEqual(sanitizeNextRedirect('/predictions?league=EPL'), '/predictions?league=EPL');
  assert.strictEqual(sanitizeNextRedirect('/matches/fix_42#odds'), '/matches/fix_42#odds');
  console.log('[PASS] Same-origin next validation blocks open redirects & auth loops');

  // 3. Callback origin resolution (x-forwarded-host, explicit host, no hardcoded host)
  const proxiedReq = makeRequest('http://127.0.0.1:3000/auth/callback?code=abc', {
    headers: {
      'x-forwarded-host': 'calibrall.vercel.app',
      'x-forwarded-proto': 'https',
    },
  });
  assert.strictEqual(resolveCallbackOrigin(proxiedReq), 'https://calibrall.vercel.app');
  const localReq = makeRequest('http://localhost:3000/auth/callback?code=abc');
  assert.strictEqual(resolveCallbackOrigin(localReq), 'http://localhost:3000');
  console.log('[PASS] Callback origin resolution uses forwarded host or request origin cleanly');

  // 4. Brand-new Google user: code exchange -> cookies set on SAME redirect response -> trial profile provisioned BEFORE redirect -> lands on next or /fixtures
  const provisionedStore = new Map<string, ServerProfileRecord>();
  const callOrder: string[] = [];

  const mockProvision = async (
    userId: string,
    email: string,
    fallbackDisplayName?: string | null,
    emailConfirmed: boolean = true
  ): Promise<ServerProfileRecord> => {
    callOrder.push(`provision:${userId}`);
    const existing = provisionedStore.get(userId);
    if (existing) {
      return existing; // Idempotent: never restarts or resets existing trial/tier
    }
    const trial = buildInitialTrialAssignment();
    const record: ServerProfileRecord = {
      id: userId,
      email,
      displayName: fallbackDisplayName || email.split('@')[0],
      role: 'user',
      tier: trial.tier,
      storedTier: trial.tier,
      tierExpiresAt: trial.tierExpiresAt,
      trialStartedAt: trial.trialStartedAt,
      trialEndsAt: trial.trialEndsAt,
      emailConfirmed,
      createdAt: new Date().toISOString(),
    };
    provisionedStore.set(userId, record);
    return record;
  };

  const brandNewGoogleReq = makeRequest(
    'https://calibrall.vercel.app/auth/callback?code=google_new_code_123&next=%2Fpredictions%3Fsport%3Dbasketball',
    {
      headers: {
        'x-forwarded-host': 'calibrall.vercel.app',
        'x-forwarded-proto': 'https',
      },
      cookies: {
        'sb-aqecimlagmgqecqfktkk-auth-token-code-verifier': 'pkce_verifier_123',
        [AUTH_NEXT_COOKIE_NAME]: encodeURIComponent('/record'),
      },
    }
  );

  const newUserRes = await handleAuthCallback(brandNewGoogleReq, {
    getConfig: () => ({
      url: 'https://aqecimlagmgqecqfktkk.supabase.co',
      anonKey: 'anon-key',
      serviceRoleKey: 'service-key',
      isAuthConfigured: true,
      isAdminConfigured: true,
    }),
    createClient: (_url, _key, cookieAdapter) => ({
      auth: {
        exchangeCodeForSession: async (code: string) => {
          callOrder.push(`exchange:${code}`);
          const cookies = cookieAdapter.getAll();
          assert(
            cookies.some((c) => c.name === 'sb-aqecimlagmgqecqfktkk-auth-token-code-verifier'),
            'Code verifier cookie must be readable from callback request'
          );
          cookieAdapter.setAll([
            {
              name: 'sb-aqecimlagmgqecqfktkk-auth-token.0',
              value: 'access_chunk_0',
              options: { path: '/', httpOnly: false, sameSite: 'lax', maxAge: 3600 },
            },
            {
              name: 'sb-aqecimlagmgqecqfktkk-auth-token-code-verifier',
              value: '',
              options: { path: '/', httpOnly: false, sameSite: 'lax', maxAge: 0 },
            },
          ]);
          return {
            data: {
              user: {
                id: 'google-user-new-001',
                email: 'newgoogle@gmail.com',
                email_confirmed_at: new Date().toISOString(),
                user_metadata: { full_name: 'New Google User' },
              },
              session: { access_token: 'jwt_new', refresh_token: 'rt_new' },
            },
            error: null,
          } as any;
        },
      } as any,
    }),
    provisionProfile: mockProvision,
  });

  assert.strictEqual(newUserRes.status, 307);
  assert.strictEqual(
    newUserRes.headers.get('location'),
    'https://calibrall.vercel.app/predictions?sport=basketball',
    'New Google user must redirect to validated next param on first callback'
  );
  assert.strictEqual(
    newUserRes.headers.get('cache-control'),
    'private, no-cache, no-store, must-revalidate, max-age=0'
  );
  assert.deepStrictEqual(callOrder, ['exchange:google_new_code_123', 'provision:google-user-new-001']);

  const setCookies = newUserRes.headers.getSetCookie();
  assert(
    setCookies.some((c) => c.includes('sb-aqecimlagmgqecqfktkk-auth-token.0=access_chunk_0') && c.includes('Secure')),
    'Session cookie must be attached to the SAME 307 redirect response with Secure over HTTPS'
  );
  assert(
    setCookies.some((c) => c.includes(`${AUTH_NEXT_COOKIE_NAME}=`) && c.includes('Max-Age=0')),
    'calibrall_auth_next helper cookie must be cleared after use'
  );

  const newProfile = provisionedStore.get('google-user-new-001');
  assert(newProfile, 'Profile must exist immediately inside callback before redirect completes');
  assert.strictEqual(newProfile!.tier, TRIAL_TIER);
  const newEnt = getEntitlements(newProfile!);
  assert.strictEqual(newEnt.status, 'trial');
  assert.strictEqual(newEnt.trialDaysRemaining, TRIAL_DAYS);
  console.log('[PASS] Brand-new Google user: cookies set on 307 redirect, 7-day trial provisioned before redirect, lands on next');

  // 5. Existing Google user without ?next= uses calibrall_auth_next cookie or defaults to /fixtures & preserves original trial/tier
  const pastStart = '2025-01-01T00:00:00.000Z';
  const futurePaidExp = '2027-06-01T00:00:00.000Z';
  provisionedStore.set('google-user-existing-002', {
    id: 'google-user-existing-002',
    email: 'existing@gmail.com',
    displayName: 'Existing Pro',
    role: 'user',
    tier: 'pro',
    storedTier: 'pro',
    tierExpiresAt: futurePaidExp,
    trialStartedAt: pastStart,
    trialEndsAt: '2025-01-08T00:00:00.000Z',
    emailConfirmed: true,
    createdAt: pastStart,
  });

  const existingCookieNextReq = makeRequest(
    'https://calibrall.vercel.app/auth/callback?code=google_existing_code_456',
    {
      headers: {
        'x-forwarded-host': 'calibrall.vercel.app',
        'x-forwarded-proto': 'https',
      },
      cookies: {
        [AUTH_NEXT_COOKIE_NAME]: encodeURIComponent('/performance'),
      },
    }
  );
  const existingCookieRes = await handleAuthCallback(existingCookieNextReq, {
    getConfig: () => ({
      url: 'https://aqecimlagmgqecqfktkk.supabase.co',
      anonKey: 'anon-key',
      serviceRoleKey: 'service-key',
      isAuthConfigured: true,
      isAdminConfigured: true,
    }),
    createClient: (_url, _key, cookieAdapter) => ({
      auth: {
        exchangeCodeForSession: async () => {
          cookieAdapter.setAll([
            {
              name: 'sb-aqecimlagmgqecqfktkk-auth-token.0',
              value: 'existing_jwt_cookie',
              options: { path: '/', httpOnly: false, sameSite: 'lax', maxAge: 3600 },
            },
          ]);
          return {
            data: {
              user: {
                id: 'google-user-existing-002',
                email: 'existing@gmail.com',
                email_confirmed_at: pastStart,
              },
              session: { access_token: 'jwt_existing', refresh_token: 'rt_existing' },
            },
            error: null,
          } as any;
        },
      } as any,
    }),
    provisionProfile: mockProvision,
  });
  assert.strictEqual(existingCookieRes.status, 307);
  assert.strictEqual(
    existingCookieRes.headers.get('location'),
    'https://calibrall.vercel.app/performance'
  );
  const existingProfileAfter = provisionedStore.get('google-user-existing-002')!;
  assert.strictEqual(existingProfileAfter.tierExpiresAt, futurePaidExp);
  assert.strictEqual(existingProfileAfter.trialStartedAt, pastStart);

  // Default fallback to /fixtures when no ?next= and no cookie
  const existingDefaultReq = makeRequest(
    'https://calibrall.vercel.app/auth/callback?code=google_existing_default_789',
    {
      headers: {
        'x-forwarded-host': 'calibrall.vercel.app',
        'x-forwarded-proto': 'https',
      },
    }
  );
  const existingDefaultRes = await handleAuthCallback(existingDefaultReq, {
    getConfig: () => ({
      url: 'https://aqecimlagmgqecqfktkk.supabase.co',
      anonKey: 'anon-key',
      serviceRoleKey: 'service-key',
      isAuthConfigured: true,
      isAdminConfigured: true,
    }),
    createClient: (_url, _key, cookieAdapter) => ({
      auth: {
        exchangeCodeForSession: async () => {
          cookieAdapter.setAll([
            {
              name: 'sb-aqecimlagmgqecqfktkk-auth-token.0',
              value: 'existing_jwt_cookie_2',
              options: { path: '/', httpOnly: false, sameSite: 'lax', maxAge: 3600 },
            },
          ]);
          return {
            data: {
              user: {
                id: 'google-user-existing-002',
                email: 'existing@gmail.com',
                email_confirmed_at: pastStart,
              },
              session: { access_token: 'jwt_existing_2', refresh_token: 'rt_existing_2' },
            },
            error: null,
          } as any;
        },
      } as any,
    }),
    provisionProfile: mockProvision,
  });
  assert.strictEqual(existingDefaultRes.status, 307);
  assert.strictEqual(
    existingDefaultRes.headers.get('location'),
    'https://calibrall.vercel.app/fixtures',
    'When no next param or cookie is present, callback must land on /fixtures'
  );
  console.log('[PASS] Existing Google user: idempotent profile preserved, next cookie & /fixtures fallback verified');

  // 6. Middleware callback bypass + root /?code=... forwarding + refreshed cookie preservation
  const cbMwRes = await handleAuthMiddleware(
    makeRequest('https://calibrall.vercel.app/auth/callback?code=pkce_123'),
    { getSession: async () => null }
  );
  assert.strictEqual(cbMwRes.status, 200, 'Middleware must allow /auth/callback without session');
  assert.strictEqual(
    cbMwRes.headers.get('cache-control'),
    'private, no-cache, no-store, must-revalidate, max-age=0'
  );

  const rootCodeMwRes = await handleAuthMiddleware(
    makeRequest('https://calibrall.vercel.app/?code=fallback_code_99&next=/markets'),
    { getSession: async () => null }
  );
  assert.strictEqual(rootCodeMwRes.status, 307);
  const forwardedRootUrl = new URL(rootCodeMwRes.headers.get('location') || '');
  assert.strictEqual(forwardedRootUrl.origin, 'https://calibrall.vercel.app');
  assert.strictEqual(forwardedRootUrl.pathname, '/auth/callback');
  assert.strictEqual(forwardedRootUrl.searchParams.get('code'), 'fallback_code_99');
  assert.strictEqual(forwardedRootUrl.searchParams.get('next'), '/markets');

  const sessionObj = buildServerAuthSessionFromUserAndProfile(
    { id: 'google-user-new-001', email: 'newgoogle@gmail.com' },
    newProfile!
  );
  const fixturesAfterCbRes = await handleAuthMiddleware(
    makeRequest('https://calibrall.vercel.app/fixtures'),
    {
      getSession: async (_req, res) => {
        res.cookies.set('sb-aqecimlagmgqecqfktkk-auth-token.0', 'refreshed_token', {
          path: '/',
          httpOnly: false,
          sameSite: 'lax',
        });
        return sessionObj;
      },
    }
  );
  assert.strictEqual(fixturesAfterCbRes.status, 200);
  assert(
    fixturesAfterCbRes.headers.getSetCookie().some((c) => c.includes('refreshed_token')),
    'Middleware must preserve refreshed cookies on response'
  );

  const loginRedirectRes = await handleAuthMiddleware(
    makeRequest('https://calibrall.vercel.app/login?next=/predictions'),
    {
      getSession: async (_req, res) => {
        res.cookies.set('sb-aqecimlagmgqecqfktkk-auth-token.0', 'refreshed_on_redirect', {
          path: '/',
        });
        return sessionObj;
      },
    }
  );
  assert.strictEqual(loginRedirectRes.status, 307);
  assert.strictEqual(loginRedirectRes.headers.get('location'), 'https://calibrall.vercel.app/predictions');
  assert(
    loginRedirectRes.headers.getSetCookie().some((c) => c.includes('refreshed_on_redirect')),
    'Middleware redirect response must retain refreshed cookies'
  );
  console.log('[PASS] Middleware callback bypass, root /?code= forwarding & cookie propagation verified');

  // 7. Service Worker bypass simulation against actual public/sw.js
  const swPath = path.join(process.cwd(), 'public/sw.js');
  const swSource = fs.readFileSync(swPath, 'utf8');
  assert(swSource.includes("url.pathname.startsWith('/auth/')"), 'sw.js must explicitly bypass /auth/*');
  assert(swSource.includes("url.searchParams.has('code')"), 'sw.js must bypass OAuth ?code= requests');

  const listeners: Record<string, (ev: any) => void> = {};
  const sandbox: any = {
    URL,
    Headers,
    Response,
    caches: {
      open: async () => ({ put: async () => {}, delete: async () => {}, addAll: async () => {} }),
      keys: async () => [],
      match: async () => undefined,
      delete: async () => true,
    },
    self: {
      location: { hostname: 'calibrall.vercel.app' },
      navigator: { onLine: true },
      addEventListener: (name: string, fn: (ev: any) => void) => {
        listeners[name] = fn;
      },
      skipWaiting: () => {},
      clients: { claim: async () => {} },
    },
    fetch: async () => new Response('ok', { status: 200 }),
  };
  vm.runInNewContext(swSource, sandbox);
  assert(typeof listeners.fetch === 'function', 'sw.js must register fetch listener');

  for (const bypassUrl of [
    'https://calibrall.vercel.app/auth/callback?code=123&next=/fixtures',
    'https://calibrall.vercel.app/auth/callback?code=123&sb_flow_id=flow_abc',
    'https://calibrall.vercel.app/?code=fallback_123',
    'https://calibrall.vercel.app/?token_hash=abc&type=magiclink',
    'https://calibrall.vercel.app/login?next=/fixtures',
    'https://calibrall.vercel.app/signup',
    'https://calibrall.vercel.app/api/v1/fixtures',
    'https://calibrall.vercel.app/api/account',
    'https://calibrall.vercel.app/',
    'https://calibrall.vercel.app/fixtures',
    'https://aqecimlagmgqecqfktkk.supabase.co/auth/v1/token',
    'https://accounts.google.com/o/oauth2/v2/auth',
  ]) {
    let respondWithCalled = false;
    listeners.fetch({
      request: {
        method: 'GET',
        mode: 'navigate',
        url: bypassUrl,
        headers: new Headers(),
      },
      respondWith: () => {
        respondWithCalled = true;
      },
    });
    assert.strictEqual(
      respondWithCalled,
      false,
      `Service worker MUST NOT call event.respondWith() for ${bypassUrl}`
    );
  }

  let cookieRespondWithCalled = false;
  listeners.fetch({
    request: {
      method: 'GET',
      mode: 'cors',
      url: 'https://calibrall.vercel.app/_next/static/chunk.js',
      headers: new Headers({ cookie: 'sb-test-auth-token=abc' }),
    },
    respondWith: () => {
      cookieRespondWithCalled = true;
    },
  });
  assert.strictEqual(
    cookieRespondWithCalled,
    false,
    'Service worker MUST NOT intercept any request carrying cookies'
  );
  console.log('[PASS] Service worker network-only bypass verified on public/sw.js');

  // 8. Real @supabase/ssr createServerClient + pkce exchange + sb_flow_id + proxy middleware checks
  const realClientExchangeFlowIds: Array<string | undefined> = [];
  const sbFlowRes = await handleAuthCallback(
    makeRequest('http://127.0.0.1:3000/auth/callback?code=pkce_flow_code&sb_flow_id=flow_99&next=%2Fmarkets', {
      headers: {
        'x-forwarded-host': 'calibrall.vercel.app',
        'x-forwarded-proto': 'https',
      },
    }),
    {
      getConfig: () => ({
        url: 'https://aqecimlagmgqecqfktkk.supabase.co',
        anonKey: 'anon-key',
        serviceRoleKey: 'service-key',
        isAuthConfigured: true,
        isAdminConfigured: true,
      }),
      createClient: (_url, _key, cookieAdapter) => ({
        auth: {
          exchangeCodeForSession: async (_code: string, opts?: { flowId?: string }) => {
            realClientExchangeFlowIds.push(opts?.flowId);
            cookieAdapter.setAll([
              {
                name: 'sb-aqecimlagmgqecqfktkk-auth-token.0',
                value: 'flow_jwt',
                options: { path: '/', httpOnly: false, sameSite: 'lax', maxAge: 3600 },
              },
            ]);
            return {
              data: {
                user: { id: 'google-user-new-001', email: 'newgoogle@gmail.com', app_metadata: { provider: 'google' } },
                session: { access_token: 'jwt_flow', refresh_token: 'rt_flow' },
              },
              error: null,
            } as any;
          },
        } as any,
      }),
      provisionProfile: mockProvision,
    }
  );
  assert.strictEqual(sbFlowRes.status, 307);
  assert.strictEqual(sbFlowRes.headers.get('location'), 'https://calibrall.vercel.app/markets');
  assert.deepStrictEqual(realClientExchangeFlowIds, ['flow_99']);

  // Middleware must preserve public forwarded origin instead of loopback request.url
  const proxiedRootCodeRes = await handleAuthMiddleware(
    makeRequest('http://127.0.0.1:3000/?code=proxy_code_1&next=%2Fpredictions', {
      headers: {
        'x-forwarded-host': 'calibrall.vercel.app',
        'x-forwarded-proto': 'https',
      },
    }),
    { getSession: async () => null }
  );
  assert.strictEqual(proxiedRootCodeRes.status, 307);
  assert.strictEqual(
    proxiedRootCodeRes.headers.get('location'),
    'https://calibrall.vercel.app/auth/callback?code=proxy_code_1&next=%2Fpredictions'
  );

  const proxiedFixturesGuardRes = await handleAuthMiddleware(
    makeRequest('http://127.0.0.1:3000/fixtures?sport=football', {
      headers: {
        'x-forwarded-host': 'calibrall.vercel.app',
        'x-forwarded-proto': 'https',
      },
    }),
    { getSession: async () => null }
  );
  assert.strictEqual(proxiedFixturesGuardRes.status, 307);
  assert.strictEqual(
    proxiedFixturesGuardRes.headers.get('location'),
    'https://calibrall.vercel.app/login?next=%2Ffixtures%3Fsport%3Dfootball'
  );

  const staleErrorLoginRedirect = await handleAuthMiddleware(
    makeRequest('https://calibrall.vercel.app/login?error=auth_callback_failed'),
    { getSession: async () => sessionObj }
  );
  assert.strictEqual(staleErrorLoginRedirect.status, 307);
  assert.strictEqual(
    staleErrorLoginRedirect.headers.get('location'),
    'https://calibrall.vercel.app/fixtures'
  );
  console.log('[PASS] Reverse-proxy middleware origin, sb_flow_id forwarding & stale error login redirect verified');

  // 9. Static checks for no-flash loading state & dynamic origin on login/signup/AuthContext
  const authCtxSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/context/AuthContext.tsx'), 'utf8');
  assert(
    authCtxSrc.includes('useState<boolean>(() => !initialUser)'),
    'AuthContext must initialize isLoading = !initialUser to prevent login flash'
  );
  assert(
    authCtxSrc.includes('inFlightRefreshRef'),
    'AuthContext must deduplicate concurrent refreshProfile calls'
  );

  for (const pageRel of ['src/app/login/page.tsx', 'src/app/signup/page.tsx']) {
    const src = fs.readFileSync(path.join(process.cwd(), pageRel), 'utf8');
    assert(src.includes('useAuth()'), `${pageRel} must subscribe to useAuth()`);
    assert(
      src.includes('if (isLoading || (isAuthenticated && !callbackError))') ||
        src.includes('if (isLoading || isAuthenticated)'),
      `${pageRel} must show loading state instead of flashing login`
    );
    assert(src.includes('getClientAuthOrigin()'), `${pageRel} must use dynamic origin helper`);
    assert(src.includes('saveNextRedirectCookie('), `${pageRel} must save next cookie fallback before OAuth`);
    assert(!src.includes('calibrall.vercel.app'), `${pageRel} must not hardcode production host`);
  }
  console.log('[PASS] Login, Signup & AuthContext enforce loading state, immediate redirect & dynamic origin');

  console.log('ALL GOOGLE OAUTH CALLBACK, REDIRECT & PWA TESTS PASSED');
}

runTests().catch((err) => {
  console.error('GOOGLE OAUTH CALLBACK TEST FAILED:', err);
  process.exit(1);
});
