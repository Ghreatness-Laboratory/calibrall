import assert from 'node:assert';
import crypto from 'node:crypto';
import {
  validateSupportAmountNgn,
  validateSupportEmail,
  applySupportPaymentRecord,
  listAdminSupportPayments,
  exportAdminSupportPaymentsCsv,
  SUPPORT_MIN_NGN,
  SUPPORT_MAX_NGN,
} from '../lib/payments/supportService';
import { getLocalDatabase } from '../lib/supabase/client';
import { resetRateLimitStoreForTests } from '../lib/auth/rateLimit';
import { POST as supportInitializePOST } from '../app/api/support/initialize/route';
import { GET as supportVerifyGET } from '../app/api/support/verify/route';
import { POST as paystackWebhookPOST } from '../app/api/webhooks/paystack/route';
import { GET as adminSupportGET } from '../app/api/admin/support/route';
import { signLocalSessionToken, LOCAL_SESSION_COOKIE_NAME } from '../lib/auth/localSession';

function signPaystackPayload(rawBody: string, secret: string): string {
  return crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
}

async function runTests() {
  console.log('=== SUPPORT CALIBRALL PAYMENT TESTS ===');

  // 1. Server-side validation tests
  assert.strictEqual(validateSupportAmountNgn(99).ok, false, 'Below 100 NGN must fail');
  assert.strictEqual(validateSupportAmountNgn(0).ok, false, 'Zero NGN must fail');
  assert.strictEqual(validateSupportAmountNgn(-500).ok, false, 'Negative NGN must fail');
  assert.strictEqual(validateSupportAmountNgn(SUPPORT_MAX_NGN + 1).ok, false, 'Above max NGN must fail');
  const validAmt = validateSupportAmountNgn(1000);
  assert.strictEqual(validAmt.ok, true);
  if (validAmt.ok) {
    assert.strictEqual(validAmt.amountKobo, 100000);
    assert.strictEqual(validAmt.amountNgn, 1000);
  }
  const minAmt = validateSupportAmountNgn(SUPPORT_MIN_NGN);
  assert.strictEqual(minAmt.ok, true);
  if (minAmt.ok) assert.strictEqual(minAmt.amountKobo, 10000);
  assert.strictEqual(validateSupportEmail('bad-email'), null);
  assert.strictEqual(validateSupportEmail('Supporter@Example.com '), 'supporter@example.com');
  console.log('[PASS] Server-side amount (min ₦100 -> 10000 kobo) and email validation');

  const db = getLocalDatabase();
  assert(db, 'Local SQLite database must be available');

  const testSecret = 'sk_test_calibrall_support_verification_secret';
  const prevPaystackSecret = process.env.PAYSTACK_SECRET_KEY;
  process.env.PAYSTACK_SECRET_KEY = testSecret;
  resetRateLimitStoreForTests();

  const testUserId = `sup_user_${crypto.randomUUID().slice(0, 8)}`;
  const testUserEmail = `supporter_${Date.now()}@example.com`;
  const testAdminId = `sup_admin_${crypto.randomUUID().slice(0, 8)}`;
  const testAdminEmail = `admin_${Date.now()}@example.com`;
  const initialTrialEndsAt = '2026-12-20T00:00:00.000Z';

  // Seed user and admin profiles in local DB
  db.prepare(
    `INSERT INTO profiles (id, email, display_name, role, tier, tier_expires_at, trial_started_at, trial_ends_at, suspended, created_at)
     VALUES (?, ?, 'Support Tester', 'user', 'free', NULL, '2026-12-01T00:00:00.000Z', ?, 0, CURRENT_TIMESTAMP)`
  ).run(testUserId, testUserEmail, initialTrialEndsAt);

  db.prepare(
    `INSERT INTO profiles (id, email, display_name, role, tier, tier_expires_at, suspended, created_at)
     VALUES (?, ?, 'Admin Tester', 'admin', 'premium', NULL, 0, CURRENT_TIMESTAMP)`
  ).run(testAdminId, testAdminEmail);

  const userToken = await signLocalSessionToken({
    userId: testUserId,
    email: testUserEmail,
    displayName: 'Support Tester',
    role: 'user',
    tier: 'free',
    tierExpiresAt: null,
    trialStartedAt: '2026-12-01T00:00:00.000Z',
    trialEndsAt: initialTrialEndsAt,
    createdAt: new Date().toISOString(),
    exp: Date.now() + 3600_000,
  });
  const adminToken = await signLocalSessionToken({
    userId: testAdminId,
    email: testAdminEmail,
    displayName: 'Admin Tester',
    role: 'admin',
    tier: 'premium',
    tierExpiresAt: null,
    trialStartedAt: null,
    trialEndsAt: null,
    createdAt: new Date().toISOString(),
    exp: Date.now() + 3600_000,
  });
  const userCookie = `${LOCAL_SESSION_COOKIE_NAME}=${userToken}`;
  const adminCookie = `${LOCAL_SESSION_COOKIE_NAME}=${adminToken}`;

  const originalFetch = globalThis.fetch;
  const createdReferences: string[] = [];

  try {
    // 2. Successful test-mode payment flow (Initialize -> Webhook -> Verify -> Idempotency -> No tier change)
    let paystackInitBodyCaptured: any = null;
    let successRef = '';

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.paystack.co/transaction/initialize') {
        paystackInitBodyCaptured = JSON.parse(String(init?.body || '{}'));
        const ref = String(paystackInitBodyCaptured.reference);
        return new Response(
          JSON.stringify({
            status: true,
            message: 'Authorization URL created',
            data: {
              authorization_url: `https://checkout.paystack.com/test_${ref}`,
              access_code: `ac_test_${ref}`,
              reference: ref,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://api.paystack.co/transaction/verify/')) {
        const ref = decodeURIComponent(url.split('/').pop() || '');
        if (ref === successRef) {
          return new Response(
            JSON.stringify({
              status: true,
              message: 'Verification successful',
              data: {
                id: 90123456,
                reference: ref,
                amount: 200000,
                currency: 'NGN',
                status: 'success',
                paid_at: '2026-12-08T01:05:00.000Z',
                customer: { email: testUserEmail },
                metadata: paystackInitBodyCaptured.metadata,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            status: true,
            message: 'Verification successful',
            data: {
              id: 90123457,
              reference: ref,
              amount: 100000,
              currency: 'NGN',
              status: 'failed',
              gateway_response: 'Declined by issuer (test mode)',
              paid_at: null,
              customer: { email: testUserEmail },
              metadata: paystackInitBodyCaptured.metadata,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const initSuccessRes = await supportInitializePOST(
      new Request('http://localhost:3000/api/support/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          'x-forwarded-for': '198.51.100.10',
        },
        body: JSON.stringify({
          amountNgn: 2000,
          name: 'Ada Lovelace',
          message: 'Keep up the great statistical work!',
          anonymous: false,
        }),
      })
    );
    assert.strictEqual(initSuccessRes.status, 200);
    const initSuccessJson = await initSuccessRes.json();
    successRef = initSuccessJson.reference;
    createdReferences.push(successRef);
    assert(successRef.startsWith('support_'));
    assert.strictEqual(paystackInitBodyCaptured.amount, 200000, 'Must send kobo to Paystack');
    assert.strictEqual(paystackInitBodyCaptured.currency, 'NGN');

    // Verify invalid HMAC signature rejected
    const badSigRes = await paystackWebhookPOST(
      new Request('http://localhost:3000/api/webhooks/paystack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': 'deadbeef',
        },
        body: JSON.stringify({ event: 'charge.success', data: { reference: successRef } }),
      })
    );
    assert.strictEqual(badSigRes.status, 401);

    // Valid Paystack charge.success webhook
    const webhookSuccessBody = JSON.stringify({
      event: 'charge.success',
      data: {
        id: 90123456,
        reference: successRef,
        amount: 200000,
        currency: 'NGN',
        status: 'success',
        paid_at: '2026-12-08T01:05:00.000Z',
        customer: { email: testUserEmail },
        metadata: paystackInitBodyCaptured.metadata,
      },
    });
    const webhookRes1 = await paystackWebhookPOST(
      new Request('http://localhost:3000/api/webhooks/paystack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': signPaystackPayload(webhookSuccessBody, testSecret),
        },
        body: webhookSuccessBody,
      })
    );
    assert.strictEqual(webhookRes1.status, 200);
    const webhookJson1 = await webhookRes1.json();
    assert.strictEqual(webhookJson1.kind, 'support');
    assert.strictEqual(webhookJson1.status, 'success');
    assert.strictEqual(webhookJson1.applied, true);

    // Duplicate webhook + server-side verify must be idempotent
    const webhookRes2 = await paystackWebhookPOST(
      new Request('http://localhost:3000/api/webhooks/paystack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': signPaystackPayload(webhookSuccessBody, testSecret),
        },
        body: webhookSuccessBody,
      })
    );
    const webhookJson2 = await webhookRes2.json();
    assert.strictEqual(webhookJson2.alreadyProcessed, true);

    const verifySuccessRes = await supportVerifyGET(
      new Request(`http://localhost:3000/api/support/verify?reference=${encodeURIComponent(successRef)}`, {
        headers: { Cookie: userCookie, 'x-forwarded-for': '198.51.100.10' },
      })
    );
    assert.strictEqual(verifySuccessRes.status, 200);
    const verifySuccessJson = await verifySuccessRes.json();
    assert.strictEqual(verifySuccessJson.verified, true);
    assert.strictEqual(verifySuccessJson.alreadyProcessed, true);
    assert.strictEqual(verifySuccessJson.amountKobo, 200000);

    // Ensure profile tier, trial, and paystack_payments are UNTOUCHED
    const profileAfter = db
      .prepare(`SELECT tier, tier_expires_at, trial_ends_at FROM profiles WHERE id = ?`)
      .get(testUserId) as { tier: string; tier_expires_at: string | null; trial_ends_at: string };
    assert.strictEqual(profileAfter.tier, 'free');
    assert.strictEqual(profileAfter.tier_expires_at, null);
    assert.strictEqual(profileAfter.trial_ends_at, initialTrialEndsAt);

    const subRowCount = db
      .prepare(`SELECT COUNT(*) AS c FROM paystack_payments WHERE reference = ?`)
      .get(successRef) as { c: number };
    assert.strictEqual(subRowCount.c, 0, 'Support payment must never appear in paystack_payments');
    console.log(`[PASS] Successful support payment (${successRef}, ₦2,000 / 200000 kobo) verified & idempotent; user tier unchanged`);

    // 3. Failed test-mode payment flow (anonymous supporter + failed webhook + verify)
    const initFailedRes = await supportInitializePOST(
      new Request('http://localhost:3000/api/support/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '198.51.100.11',
        },
        body: JSON.stringify({
          amountNgn: 1000,
          email: 'anon_supporter@example.com',
          name: 'Hidden Name Should Not Leak',
          message: 'Anonymous note',
          anonymous: true,
        }),
      })
    );
    assert.strictEqual(initFailedRes.status, 200);
    const initFailedJson = await initFailedRes.json();
    const failedRef = initFailedJson.reference as string;
    createdReferences.push(failedRef);

    const webhookFailBody = JSON.stringify({
      event: 'charge.failed',
      data: {
        id: 90123457,
        reference: failedRef,
        amount: 100000,
        currency: 'NGN',
        status: 'failed',
        paid_at: null,
        customer: { email: 'anon_supporter@example.com' },
        metadata: paystackInitBodyCaptured.metadata,
      },
    });
    const webhookFailRes = await paystackWebhookPOST(
      new Request('http://localhost:3000/api/webhooks/paystack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': signPaystackPayload(webhookFailBody, testSecret),
        },
        body: webhookFailBody,
      })
    );
    assert.strictEqual(webhookFailRes.status, 200);
    const webhookFailJson = await webhookFailRes.json();
    assert.strictEqual(webhookFailJson.status, 'failed');
    assert.strictEqual(webhookFailJson.applied, false);

    const verifyFailRes = await supportVerifyGET(
      new Request(`http://localhost:3000/api/support/verify?reference=${encodeURIComponent(failedRef)}`, {
        headers: { 'x-forwarded-for': '198.51.100.11' },
      })
    );
    assert.strictEqual(verifyFailRes.status, 200);
    const verifyFailJson = await verifyFailRes.json();
    assert.strictEqual(verifyFailJson.verified, false);
    assert.strictEqual(verifyFailJson.status, 'failed');
    console.log(`[PASS] Failed support payment (${failedRef}, ₦1,000) recorded as failed without changing access`);

    // 4. Abandoned & tampered-amount idempotent handling
    const abandonedRef = `support_abandoned_${crypto.randomUUID().slice(0, 8)}`;
    createdReferences.push(abandonedRef);
    const abandonedRes = await applySupportPaymentRecord({
      reference: abandonedRef,
      amountKobo: 50000,
      currency: 'NGN',
      status: 'abandoned',
    });
    assert.strictEqual(abandonedRes.record.status, 'abandoned');
    const abandonedDup = await applySupportPaymentRecord({
      reference: abandonedRef,
      amountKobo: 50000,
      currency: 'NGN',
      status: 'abandoned',
    });
    assert.strictEqual(abandonedDup.alreadyProcessed, true);

    // 5. Admin Support view + anonymity + totals + CSV export
    const adminListRes = await adminSupportGET(
      new Request('http://localhost:3000/api/admin/support', {
        headers: { Cookie: adminCookie },
      })
    );
    assert.strictEqual(adminListRes.status, 200);
    const adminListJson = await adminListRes.json();
    const anonItem = adminListJson.payments.find((p: any) => p.reference === failedRef);
    assert(anonItem, 'Anonymous failed support row must appear in admin list');
    assert.strictEqual(anonItem.supporterDisplayName, 'Anonymous');
    assert(adminListJson.totals.monthTotalKobo >= 200000);
    assert(adminListJson.totals.allTimeTotalKobo >= 200000);

    const csvText = await exportAdminSupportPaymentsCsv({});
    assert(csvText.includes('Anonymous'));
    assert(!csvText.includes('Hidden Name Should Not Leak'));
    assert(csvText.includes('Ada Lovelace'));

    // 6. Rate limiting check
    resetRateLimitStoreForTests();
    let hit429 = false;
    for (let i = 0; i < 15; i++) {
      const r = await supportInitializePOST(
        new Request('http://localhost:3000/api/support/initialize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '203.0.113.99',
          },
          body: JSON.stringify({ amountNgn: 500, email: 'rl@example.com' }),
        })
      );
      if (r.status === 429) {
        hit429 = true;
        break;
      }
      const j = await r.json().catch(() => null);
      if (j?.reference) createdReferences.push(j.reference);
    }
    assert.strictEqual(hit429, true, 'Rate limiter must enforce 429 on excessive initialize calls');

    // 7. Provider call logs recorded
    const logCountRow = db
      .prepare(`SELECT COUNT(*) AS c FROM provider_call_logs WHERE provider = 'paystack-support'`)
      .get() as { c: number };
    assert(logCountRow.c >= 3, 'Support steps must be logged in provider_call_logs');
    console.log('[PASS] Admin totals, Anonymous masking, CSV export, rate limiting, and provider_call_logs verified');

    const unusedListCheck = await listAdminSupportPayments({ page: 1, pageSize: 5 });
    assert(unusedListCheck.payments.length >= 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevPaystackSecret === undefined) {
      delete process.env.PAYSTACK_SECRET_KEY;
    } else {
      process.env.PAYSTACK_SECRET_KEY = prevPaystackSecret;
    }
    resetRateLimitStoreForTests();

    for (const ref of createdReferences) {
      db.prepare(`DELETE FROM support_payments WHERE reference = ?`).run(ref);
    }
    db.prepare(`DELETE FROM provider_call_logs WHERE provider = 'paystack-support'`).run();
    db.prepare(`DELETE FROM profiles WHERE id IN (?, ?)`).run(testUserId, testAdminId);
  }

  console.log('=== ALL SUPPORT CALIBRALL TESTS PASSED ===');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
