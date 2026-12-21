export const TRIAL_DURATION_DAYS = 0;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function buildInitialTrialAssignment(_nowMs: number = Date.now()): {
  trialStartedAt: string | null;
  trialEndsAt: string | null;
} {
  return {
    trialStartedAt: null,
    trialEndsAt: null,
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
