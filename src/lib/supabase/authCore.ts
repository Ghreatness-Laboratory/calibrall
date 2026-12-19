export const DEFAULT_TRIAL_DAYS = 7;

export function countSupabaseAuthCookies(
  cookies: Array<{ name: string; value?: string }>
): number {
  if (!Array.isArray(cookies)) return 0;
  let count = 0;
  for (const c of cookies) {
    const name = String(c?.name || '');
    if (name.startsWith('sb-') && name.includes('-auth-token')) {
      count += 1;
    }
  }
  return count;
}

export function buildInitialTrialAssignment(
  nowMs: number = Date.now(),
  trialDays: number = DEFAULT_TRIAL_DAYS
): {
  trialStartedAt: string;
  trialEndsAt: string;
} {
  const started = new Date(nowMs);
  const ends = new Date(nowMs + trialDays * 24 * 60 * 60 * 1000);
  return {
    trialStartedAt: started.toISOString(),
    trialEndsAt: ends.toISOString(),
  };
}
