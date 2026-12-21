export const TRIAL_DURATION_DAYS = 7;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function buildInitialTrialAssignment(nowMs: number = Date.now()): {
  trialStartedAt: string;
  trialEndsAt: string;
} {
  const startMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const endMs = startMs + TRIAL_DURATION_DAYS * MS_PER_DAY;
  return {
    trialStartedAt: new Date(startMs).toISOString(),
    trialEndsAt: new Date(endMs).toISOString(),
  };
}

export function countSupabaseAuthCookies(
  cookiesList: Array<{ name: string; value?: string }>
): number {
  if (!Array.isArray(cookiesList)) return 0;
  return cookiesList.filter(
    (c) =>
      c &&
      typeof c.name === 'string' &&
      c.name.startsWith('sb-') &&
      (c.name.includes('auth-token') || c.name.includes('access-token') || c.name.includes('refresh-token'))
  ).length;
}
