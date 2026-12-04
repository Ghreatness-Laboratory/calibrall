import crypto from 'node:crypto';
import { getLocalDatabase } from '@/lib/supabase/client';
import { TRIAL_TIER } from '@/lib/tiers';
import { buildInitialTrialAssignment } from '@/lib/supabase/authCore';
import {
  LOCAL_SESSION_TTL_MS,
  type LocalSessionTokenPayload,
} from '@/lib/auth/localSession';

export class LocalAuthError extends Error {
  status: number;
  constructor(message: string, status: number = 400) {
    super(message);
    this.status = status;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function ensureLocalAuthSchema(db: any) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_auth_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS trial_claims (
      email_normalized TEXT PRIMARY KEY,
      first_user_id TEXT NULL,
      trial_started_at TEXT NOT NULL,
      trial_ends_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function buildPayloadFromProfileRow(
  row: Record<string, any>
): LocalSessionTokenPayload {
  const role = String(row.role || '').toLowerCase() === 'admin' ? 'admin' : 'user';
  const rawTier = String(row.tier || '').toLowerCase();
  const tier =
    rawTier === 'premium' ? 'premium' : rawTier === 'pro' ? 'pro' : 'free';
  return {
    userId: String(row.id),
    email: String(row.email),
    displayName: row.display_name ? String(row.display_name) : null,
    role,
    tier,
    tierExpiresAt: row.tier_expires_at ? String(row.tier_expires_at) : null,
    trialStartedAt: row.trial_started_at ? String(row.trial_started_at) : null,
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    exp: Date.now() + LOCAL_SESSION_TTL_MS,
  };
}

export function getLocalProfileRow(userId: string): Record<string, any> | null {
  const db = getLocalDatabase();
  if (!db) return null;
  const row = db
    .prepare(
      `SELECT id, email, display_name, role, tier, tier_expires_at, pending_tier,
              pending_tier_effective_at, cancel_at_period_end, renewal_reminder_sent_at,
              trial_started_at, trial_ends_at, trial_reminder_5d_sent_at,
              trial_ended_email_sent_at, suspended, suspended_at, suspended_reason,
              last_sign_in_at, created_at
       FROM profiles WHERE id = ?`
    )
    .get(userId) as Record<string, any> | undefined;
  return row || null;
}

/**
 * Single server-side profile provisioning entrypoint for local auth.
 * Starts the TRIAL_TIER trial strictly once on first profile creation,
 * never modifies trial dates on subsequent sign-ins, and prevents repeat trials per email.
 */
export function provisionInitialLocalProfile(
  db: any,
  input: {
    userId: string;
    email: string;
    displayName?: string | null;
    nowMs?: number;
  }
): Record<string, any> {
  ensureLocalAuthSchema(db);
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const normalizedEmail = input.email.trim().toLowerCase();
  const cleanName = input.displayName?.trim() || normalizedEmail.split('@')[0] || 'Member';

  const existingById = getLocalProfileRow(input.userId);
  if (existingById) {
    db.prepare('UPDATE profiles SET last_sign_in_at = ? WHERE id = ?').run(nowIso, input.userId);
    return getLocalProfileRow(input.userId) || existingById;
  }

  // Also check if another profile row already exists for this email (e.g. legacy pre-auth row)
  const existingByEmail = db
    .prepare('SELECT id FROM profiles WHERE LOWER(TRIM(email)) = ? LIMIT 1')
    .get(normalizedEmail) as { id: string } | undefined;
  if (existingByEmail?.id) {
    db.prepare('UPDATE profiles SET last_sign_in_at = ? WHERE id = ?').run(nowIso, existingByEmail.id);
    return getLocalProfileRow(existingByEmail.id)!;
  }

  // First profile creation: check trial_claims to block duplicate trials on same email
  const initialTrial = buildInitialTrialAssignment(nowMs);
  db.prepare(
    `INSERT OR IGNORE INTO trial_claims (email_normalized, first_user_id, trial_started_at, trial_ends_at, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    normalizedEmail,
    input.userId,
    initialTrial.trialStartedAt,
    initialTrial.trialEndsAt,
    nowIso
  );

  const canonicalClaim = db
    .prepare(
      `SELECT trial_started_at, trial_ends_at FROM trial_claims WHERE email_normalized = ? LIMIT 1`
    )
    .get(normalizedEmail) as { trial_started_at: string; trial_ends_at: string } | undefined;

  const assignedStartIso = canonicalClaim?.trial_started_at || initialTrial.trialStartedAt;
  const assignedEndIso = canonicalClaim?.trial_ends_at || initialTrial.trialEndsAt;
  const endMs = Date.parse(assignedEndIso);
  const assignedTier = Number.isFinite(endMs) && endMs > nowMs ? TRIAL_TIER : 'free';

  db.prepare(
    `INSERT OR IGNORE INTO profiles (
      id, email, display_name, role, tier, tier_expires_at,
      trial_started_at, trial_ends_at, last_sign_in_at, created_at
    ) VALUES (?, ?, ?, 'user', ?, NULL, ?, ?, ?, ?)`
  ).run(
    input.userId,
    normalizedEmail,
    cleanName,
    assignedTier,
    assignedStartIso,
    assignedEndIso,
    nowIso,
    nowIso
  );

  const created = getLocalProfileRow(input.userId);
  if (!created) {
    throw new LocalAuthError('Failed to provision user profile.', 500);
  }
  return created;
}

export function createLocalUserAccount(input: {
  email: string;
  password: string;
  displayName?: string;
}): LocalSessionTokenPayload {
  const db = getLocalDatabase();
  if (!db) {
    throw new LocalAuthError('Local database unavailable.', 503);
  }
  ensureLocalAuthSchema(db);

  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new LocalAuthError('Please enter a valid email address.', 400);
  }
  if (!input.password || input.password.length < 8) {
    throw new LocalAuthError('Password must be at least 8 characters long.', 400);
  }

  const existingAuth = db
    .prepare('SELECT id FROM local_auth_users WHERE LOWER(email) = ?')
    .get(email) as { id: string } | undefined;
  if (existingAuth) {
    throw new LocalAuthError('An account with this email already exists. Please log in.', 409);
  }

  const existingProfile = db
    .prepare('SELECT id FROM profiles WHERE LOWER(TRIM(email)) = ?')
    .get(email) as { id: string } | undefined;

  const userId = existingProfile?.id || `local_${crypto.randomUUID()}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanName =
    input.displayName?.trim() || email.split('@')[0] || 'Member';
  const passwordHash = hashPassword(input.password);

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO local_auth_users (id, email, password_hash, display_name, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(userId, email, passwordHash, cleanName, nowIso);

    provisionInitialLocalProfile(db, {
      userId,
      email,
      displayName: cleanName,
      nowMs,
    });
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    throw err;
  }

  const row = getLocalProfileRow(userId);
  if (!row) {
    throw new LocalAuthError('Failed to provision user profile.', 500);
  }
  return buildPayloadFromProfileRow(row);
}

export function authenticateLocalUserAccount(input: {
  email: string;
  password: string;
}): LocalSessionTokenPayload {
  const db = getLocalDatabase();
  if (!db) {
    throw new LocalAuthError('Local database unavailable.', 503);
  }
  ensureLocalAuthSchema(db);

  const email = input.email.trim().toLowerCase();
  const authRow = db
    .prepare('SELECT id, email, password_hash, display_name FROM local_auth_users WHERE LOWER(email) = ?')
    .get(email) as { id: string; email: string; password_hash: string; display_name: string | null } | undefined;

  if (!authRow || !verifyPassword(input.password, authRow.password_hash)) {
    throw new LocalAuthError('Invalid email or password.', 401);
  }

  const existing = getLocalProfileRow(authRow.id);
  if (existing && (existing.suspended === true || existing.suspended === 1)) {
    throw new LocalAuthError('This account has been suspended.', 403);
  }

  const profile = provisionInitialLocalProfile(db, {
    userId: authRow.id,
    email,
    displayName: authRow.display_name,
  });

  if (profile.suspended === true || profile.suspended === 1) {
    throw new LocalAuthError('This account has been suspended.', 403);
  }
  return buildPayloadFromProfileRow(profile);
}

export function authenticateLocalTrialAccount(): LocalSessionTokenPayload {
  const db = getLocalDatabase();
  if (!db) {
    throw new LocalAuthError('Local database unavailable.', 503);
  }
  ensureLocalAuthSchema(db);

  const profile = provisionInitialLocalProfile(db, {
    userId: 'local_trial_member_default',
    email: 'member@calibrall.local',
    displayName: 'Trial Member',
  });
  return buildPayloadFromProfileRow(profile);
}

export function updateLocalProfileDisplayName(
  userId: string,
  displayName: string
): Record<string, any> | null {
  const db = getLocalDatabase();
  if (!db) return null;
  db.prepare('UPDATE profiles SET display_name = ? WHERE id = ?').run(displayName, userId);
  try {
    db.prepare('UPDATE local_auth_users SET display_name = ? WHERE id = ?').run(displayName, userId);
  } catch {}
  return getLocalProfileRow(userId);
}

export function deleteLocalUserAccount(userId: string): boolean {
  const db = getLocalDatabase();
  if (!db) return false;
  db.prepare('DELETE FROM local_auth_users WHERE id = ?').run(userId);
  db.prepare('DELETE FROM profiles WHERE id = ?').run(userId);
  return true;
}
