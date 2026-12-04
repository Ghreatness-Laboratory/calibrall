import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

import { getLocalDatabase } from '../lib/supabase/client';
import {
  buildInitialTrialAssignment,
  buildServerAuthSessionFromUserAndProfile,
  getEntitlements,
  type ServerAuthSession,
} from '../lib/supabase/serverAuth';
import {
  authenticateLocalUserAccount,
  createLocalUserAccount,
  deleteLocalUserAccount,
  getLocalProfileRow,
} from '../lib/auth/localAuthDb';
import {
  computeCheckoutQuoteForProfile,
  setCancelAtPeriodEndForUser,
} from '../lib/payments/paystackService';
import { getAdminUserDetail, updateAdminUser } from '../lib/admin/adminService';
import { getAdminUserStatusDisplay } from '../components/admin/adminTypes';
import { TRIAL_DAYS, TRIAL_TIER } from '../lib/tiers';

function makeAdminSession(adminId: string, email: string): ServerAuthSession {
  return buildServerAuthSessionFromUserAndProfile(
    { id: adminId, email },
    {
      id: adminId,
      email,
      displayName: 'Test Admin',
      role: 'admin',
      tier: 'premium',
      tierExpiresAt: null,
      trialStartedAt: null,
      trialEndsAt: null,
      emailConfirmed: true,
      createdAt: new Date().toISOString(),
    }
  );
}

async function runTests() {
  console.log('--- STARTING TRIAL IDEMPOTENCY, BACKFILL & ADMIN BADGE TEST SUITE ---');

  // 1. Single trial constant & initial assignment check
  assert.strictEqual(TRIAL_DAYS, 7);
  assert.strictEqual(TRIAL_TIER, 'pro');
  const nowMs = Date.now();
  const initial = buildInitialTrialAssignment(nowMs);
  assert.strictEqual(initial.tier, 'pro');
  assert.strictEqual(initial.tierExpiresAt, null);
  assert.strictEqual(
    Date.parse(initial.trialEndsAt) - Date.parse(initial.trialStartedAt),
    7 * 86_400_000
  );
  console.log('[PASS] Initial trial assignment grants 7 days of TRIAL_TIER ("pro")');

  // 2. Admin status badge single-status rules
  assert.deepStrictEqual(
    getAdminUserStatusDisplay({
      role: 'user',
      tier: 'free',
      tierExpiresAt: null,
      trialEndsAt: null,
      trialDaysRemaining: 0,
      accessStatus: 'expired',
      suspended: false,
    }),
    { label: 'No trial yet', tone: 'neutral' }
  );
  assert.deepStrictEqual(
    getAdminUserStatusDisplay({
      role: 'user',
      tier: 'pro',
      tierExpiresAt: null,
      trialEndsAt: new Date(nowMs + 5 * 86_400_000).toISOString(),
      trialDaysRemaining: 5,
      accessStatus: 'trial',
      suspended: false,
    }),
    { label: 'Trial: 5 days left', tone: 'amber' }
  );
  assert.deepStrictEqual(
    getAdminUserStatusDisplay({
      role: 'user',
      tier: 'pro',
      tierExpiresAt: null,
      trialEndsAt: '2024-01-08T00:00:00.000Z',
      trialDaysRemaining: 0,
      accessStatus: 'expired',
      suspended: false,
    }),
    { label: 'EXPIRED', tone: 'danger' }
  );
  assert.deepStrictEqual(
    getAdminUserStatusDisplay({
      role: 'user',
      tier: 'pro',
      tierExpiresAt: '2027-03-15T00:00:00.000Z',
      trialEndsAt: '2026-01-08T00:00:00.000Z',
      trialDaysRemaining: 0,
      accessStatus: 'paid',
      suspended: false,
    }),
    { label: 'Paid until 15 Mar 2027', tone: 'accent' }
  );
  assert.deepStrictEqual(
    getAdminUserStatusDisplay({
      role: 'admin',
      tier: 'premium',
      tierExpiresAt: null,
      trialEndsAt: null,
      trialDaysRemaining: 0,
      accessStatus: 'admin',
      suspended: false,
    }),
    { label: 'Admin', tone: 'accent' }
  );
  assert.deepStrictEqual(
    getAdminUserStatusDisplay({
      role: 'user',
      tier: 'pro',
      tierExpiresAt: null,
      trialEndsAt: new Date(nowMs + 5 * 86_400_000).toISOString(),
      trialDaysRemaining: 5,
      accessStatus: 'trial',
      suspended: true,
    }),
    { label: 'Suspended', tone: 'danger' }
  );
  console.log('[PASS] Admin user status badges follow single-status contract');

  // 3. SQL migration integrity check
  const migPath = path.join(
    process.cwd(),
    'supabase/migrations/20261204000000_fix_trial_provisioning_and_backfill.sql'
  );
  assert(fs.existsSync(migPath), 'Backfill and trial provisioning migration SQL must exist');
  const migSql = fs.readFileSync(migPath, 'utf8');
  for (const requiredToken of [
    'trial_claims',
    'handle_new_user',
    'on_auth_user_email_confirmed',
    'BULK_TRIAL_BACKFILL',
    "LOWER(COALESCE(p.role, 'user')) <> 'admin'",
    'p.trial_ends_at IS NULL',
    'paystack_payments',
    "INTERVAL '7 days'",
    'get_admin_users_page',
    'get_admin_user_detail',
  ]) {
    assert(migSql.includes(requiredToken), `Migration SQL missing required symbol/clause: ${requiredToken}`);
  }
  console.log('[PASS] Idempotent SQL backfill & trigger migration verified');

  // 4. Local DB End-to-End Idempotency, Re-signup Prevention, Paystack Trial Handling & Admin Actions
  const db = getLocalDatabase();
  assert(db, 'Local SQLite database must be available for trial idempotency test');

  const uniq = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const emailLower = `trial_idem_${uniq}@example.com`;
  const emailMixedCase = `Trial_Idem_${uniq}@Example.COM`;
  const adminId = `trial_test_admin_${uniq}`;
  const adminEmail = `trial_test_admin_${uniq}@calibrall.app`;
  const createdUserIds: string[] = [];

  try {
    // 4a. First account signup sets trial_started_at, trial_ends_at (+7d), and tier = 'pro'
    const session1 = createLocalUserAccount({
      email: emailLower,
      password: 'Password123!',
      displayName: 'Trial Idempotency User',
    });
    createdUserIds.push(session1.userId);
    const profile1 = getLocalProfileRow(session1.userId);
    assert(profile1, 'Profile must be created on signup');
    assert.strictEqual(profile1!.tier, TRIAL_TIER);
    assert.strictEqual(profile1!.tier_expires_at, null);
    assert(profile1!.trial_started_at, 'trial_started_at must be set on signup');
    assert(profile1!.trial_ends_at, 'trial_ends_at must be set on signup');

    const deltaMs = Date.parse(profile1!.trial_ends_at) - Date.parse(profile1!.trial_started_at);
    assert(
      Math.abs(deltaMs - 7 * 86_400_000) < 5000,
      `Expected ~7 day trial duration, got ${deltaMs}ms`
    );

    const ent1 = getEntitlements({
      role: 'user',
      tier: profile1!.tier,
      tierExpiresAt: profile1!.tier_expires_at,
      trialStartedAt: profile1!.trial_started_at,
      trialEndsAt: profile1!.trial_ends_at,
      emailConfirmed: true,
    });
    assert.strictEqual(ent1.status, 'trial');
    assert.strictEqual(ent1.effectiveTier, 'pro');
    assert.strictEqual(ent1.hasModelAccess, true);

    // 4b. Repeat sign-in does NOT reset or extend trial dates or tier
    await new Promise((r) => setTimeout(r, 25));
    const session2 = authenticateLocalUserAccount({
      email: emailLower,
      password: 'Password123!',
    });
    const profile2 = getLocalProfileRow(session1.userId);
    assert.strictEqual(session2.userId, session1.userId);
    assert.strictEqual(profile2!.trial_started_at, profile1!.trial_started_at);
    assert.strictEqual(profile2!.trial_ends_at, profile1!.trial_ends_at);
    assert.strictEqual(profile2!.tier, profile1!.tier);
    console.log('[PASS] Repeat sign-in preserves identical trial_started_at, trial_ends_at & tier');

    // 4c. Pro trial user is NOT treated as a paid subscriber by Paystack quote / cancel renewal
    const quoteDuringTrial = computeCheckoutQuoteForProfile(
      {
        tier: 'pro',
        tierExpiresAt: null,
        trialEndsAt: profile1!.trial_ends_at,
        pendingTier: null,
        pendingTierEffectiveAt: null,
        cancelAtPeriodEnd: false,
      },
      'pro'
    );
    assert.strictEqual(quoteDuringTrial.mode, 'new');
    assert.strictEqual(quoteDuringTrial.isActivePaid, false);

    let cancelDuringTrialRejected = false;
    try {
      await setCancelAtPeriodEndForUser(session1.userId, true);
    } catch {
      cancelDuringTrialRejected = true;
    }
    assert.strictEqual(
      cancelDuringTrialRejected,
      true,
      'Trial-only user must not be allowed to cancel a paid renewal'
    );
    console.log('[PASS] Active Pro trial is treated as mode="new" by Paystack (not active paid)');

    // 4d. Delete account and re-signup with same email (mixed case) -> second trial blocked!
    const pastStart = '2024-01-01T00:00:00.000Z';
    const pastEnd = '2024-01-08T00:00:00.000Z';
    db.prepare(
      `UPDATE trial_claims SET trial_started_at = ?, trial_ends_at = ? WHERE email_normalized = ?`
    ).run(pastStart, pastEnd, emailLower);

    deleteLocalUserAccount(session1.userId);
    const reSignup = createLocalUserAccount({
      email: emailMixedCase,
      password: 'Password123!',
      displayName: 'Re-signup Attempt',
    });
    createdUserIds.push(reSignup.userId);
    const reProfile = getLocalProfileRow(reSignup.userId);
    assert(reProfile, 'Re-signup profile must exist');
    assert.strictEqual(reProfile!.trial_started_at, pastStart);
    assert.strictEqual(reProfile!.trial_ends_at, pastEnd);
    assert.strictEqual(reProfile!.tier, 'free', 'Expired trial claim must not re-grant Pro tier');

    const reEnt = getEntitlements({
      role: 'user',
      tier: reProfile!.tier,
      tierExpiresAt: reProfile!.tier_expires_at,
      trialStartedAt: reProfile!.trial_started_at,
      trialEndsAt: reProfile!.trial_ends_at,
      emailConfirmed: true,
    });
    assert.strictEqual(reEnt.status, 'expired');
    assert.strictEqual(reEnt.hasModelAccess, false);
    console.log('[PASS] Deleting account & re-signing up with same email blocks second trial');

    // 4e. Admin "Start trial" & "Extend trial by N days" actions on No-trial user + audit logging
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO profiles (id, email, display_name, role, tier, created_at) VALUES (?, ?, 'Trial Admin', 'admin', 'premium', ?)`
    ).run(adminId, adminEmail, nowIso);

    const noTrialUserId = `no_trial_user_${uniq}`;
    createdUserIds.push(noTrialUserId);
    db.prepare(
      `INSERT INTO profiles (id, email, display_name, role, tier, tier_expires_at, trial_started_at, trial_ends_at, created_at)
       VALUES (?, ?, 'No Trial User', 'user', 'free', NULL, NULL, NULL, ?)`
    ).run(noTrialUserId, `notrial_${uniq}@example.com`, nowIso);

    const beforeStart = await getAdminUserDetail(noTrialUserId);
    assert.strictEqual(beforeStart.user.trialEndsAt, null);
    assert.strictEqual(
      getAdminUserStatusDisplay(beforeStart.user).label,
      'No trial yet'
    );

    const adminSession = makeAdminSession(adminId, adminEmail);
    const startRes = await updateAdminUser(adminSession, noTrialUserId, {
      action: 'start_trial',
      trialDays: 7,
      note: 'Started fresh 7-day Pro trial in test',
    });
    assert.strictEqual(startRes.user.tier, 'pro');
    assert.strictEqual(startRes.user.tierExpiresAt, null);
    assert.strictEqual(startRes.user.accessStatus, 'trial');
    assert.strictEqual(startRes.user.trialDaysRemaining, 7);
    assert.strictEqual(startRes.auditLog.action, 'USER_TRIAL_STARTED');

    const firstStartEndMs = Date.parse(startRes.user.trialEndsAt!);
    const extendRes = await updateAdminUser(adminSession, noTrialUserId, {
      action: 'extend_trial',
      trialDays: 5,
      note: 'Extended trial by 5 days in test',
    });
    assert.strictEqual(extendRes.user.tier, 'pro');
    assert.strictEqual(extendRes.user.tierExpiresAt, null);
    assert.strictEqual(extendRes.user.accessStatus, 'trial');
    assert.strictEqual(extendRes.user.trialDaysRemaining, 12);
    assert.strictEqual(extendRes.auditLog.action, 'USER_TRIAL_EXTENDED');
    const extendedEndMs = Date.parse(extendRes.user.trialEndsAt!);
    assert(
      Math.abs(extendedEndMs - (firstStartEndMs + 5 * 86_400_000)) < 5000,
      'Extend trial must add N days to active trial_ends_at'
    );
    console.log('[PASS] Admin Start trial & Extend trial actions grant Pro trial & write admin_audit_log');
  } finally {
    for (const uid of createdUserIds) {
      db.prepare(`DELETE FROM admin_audit_log WHERE target_user_id = ?`).run(uid);
      db.prepare(`DELETE FROM local_auth_users WHERE id = ?`).run(uid);
      db.prepare(`DELETE FROM profiles WHERE id = ?`).run(uid);
    }
    db.prepare(`DELETE FROM admin_audit_log WHERE admin_id = ?`).run(adminId);
    db.prepare(`DELETE FROM profiles WHERE id = ?`).run(adminId);
    db.prepare(`DELETE FROM trial_claims WHERE email_normalized = ?`).run(emailLower);
  }

  console.log('ALL TRIAL IDEMPOTENCY & ADMIN TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TRIAL IDEMPOTENCY TEST FAILED:', err);
  process.exit(1);
});
