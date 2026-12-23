import { PLANS } from '@/config/plans';
import { getLocalDatabase } from '@/lib/supabase/client';
import { getSupabaseServiceClient, type ServerAuthSession } from '@/lib/supabase/serverAuth';

const reminderCheckMemo = new Map<string, number>();
const REMINDER_CHECK_TTL_MS = 60 * 60 * 1000;

function wasCheckedRecently(key: string): boolean {
  const exp = reminderCheckMemo.get(key);
  if (exp && exp > Date.now()) return true;
  if (reminderCheckMemo.size > 2000) {
    reminderCheckMemo.clear();
  }
  reminderCheckMemo.set(key, Date.now() + REMINDER_CHECK_TTL_MS);
  return false;
}

function getEmailProviderConfig(): {
  configured: boolean;
  provider: 'resend' | null;
  apiKey: string;
  fromAddress: string;
  appUrl: string;
} {
  const apiKey = (
    process.env.EMAIL_API_KEY?.trim() ||
    process.env.RESEND_API_KEY?.trim() ||
    ''
  );
  const rawProvider = (process.env.EMAIL_PROVIDER?.trim() || '').toLowerCase();
  const fromAddress =
    process.env.NOTIFICATION_FROM_ADDRESS?.trim() || 'Calibrall <no-reply@calibrall.app>';
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') || 'https://calibrall.app';

  if (!apiKey) {
    return { configured: false, provider: null, apiKey: '', fromAddress, appUrl };
  }

  if (rawProvider && rawProvider !== 'resend') {
    return { configured: false, provider: null, apiKey: '', fromAddress, appUrl };
  }

  return {
    configured: true,
    provider: 'resend',
    apiKey,
    fromAddress,
    appUrl,
  };
}

async function claimReminderColumn(
  userId: string,
  column:
    | 'trial_reminder_5d_sent_at'
    | 'trial_ended_email_sent_at'
    | 'renewal_reminder_sent_at',
  nowIso: string
): Promise<boolean> {
  const serviceClient = getSupabaseServiceClient();
  if (serviceClient) {
    const { data, error } = await serviceClient
      .from('profiles')
      .update({ [column]: nowIso })
      .eq('id', userId)
      .is(column, null)
      .select('id');
    return !error && Array.isArray(data) && data.length > 0;
  }

  const db = getLocalDatabase();
  if (!db) return false;
  const info = db
    .prepare(`UPDATE profiles SET ${column} = ? WHERE id = ? AND ${column} IS NULL`)
    .run(nowIso, userId);
  return info.changes > 0;
}

async function sendResendEmail(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<boolean> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.subject,
      text: params.text,
      html: params.html,
    }),
  });
  return res.ok;
}

/**
 * Trial emails are permanently disabled after removal of the 7-day free trial.
 */
export async function maybeSendTrialReminderEmail(
  _session: ServerAuthSession
): Promise<{ sent: '5d' | 'ended' | null }> {
  return { sent: null };
}

/**
 * Sends at most one renewal reminder email per billing period when a manual monthly paid plan
 * has <= 3 days remaining and cancel_at_period_end is false.
 * Strictly no-ops if no email provider/key is configured.
 */
export async function maybeSendPaidRenewalReminderEmail(
  session: ServerAuthSession
): Promise<{ sent: boolean }> {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured || !session.user.email) {
    return { sent: false };
  }

  const { entitlements, profile, user } = session;
  if (
    entitlements.status !== 'paid' ||
    session.isAdmin ||
    profile.cancelAtPeriodEnd ||
    profile.renewalReminderSentAt ||
    !profile.tierExpiresAt
  ) {
    return { sent: false };
  }

  const expMs = Date.parse(profile.tierExpiresAt);
  const nowMs = Date.now();
  if (!Number.isFinite(expMs) || expMs <= nowMs) {
    return { sent: false };
  }

  const daysLeft = Math.ceil((expMs - nowMs) / 86_400_000);
  if (daysLeft > 3) {
    return { sent: false };
  }

  const claimed = await claimReminderColumn(
    user.id,
    'renewal_reminder_sent_at',
    new Date(nowMs).toISOString()
  );
  if (!claimed) {
    return { sent: false };
  }

  const planName = PLANS[session.effectiveTier]?.name ?? PLANS.free.name;
  const dayWord = daysLeft === 1 ? 'day' : 'days';
  const pricingUrl = `${cfg.appUrl}/pricing?renew=1`;

  try {
    const ok = await sendResendEmail({
      apiKey: cfg.apiKey,
      from: cfg.fromAddress,
      to: user.email,
      subject: `Calibrall ${planName}: renews manually in ${daysLeft} ${dayWord}`,
      text: `Your Calibrall ${planName} plan ends in ${daysLeft} ${dayWord}. Renew manually whenever you are ready to keep uninterrupted access: ${pricingUrl}`,
      html: `<p>Your Calibrall <strong>${planName}</strong> plan ends in <strong>${daysLeft} ${dayWord}</strong>.</p><p>Since Calibrall uses manual monthly payments, your card will not be charged automatically. Renew here: <a href="${pricingUrl}">${pricingUrl}</a></p>`,
    });
    return { sent: ok };
  } catch {
    return { sent: false };
  }
}
