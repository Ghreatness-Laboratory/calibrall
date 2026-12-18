import { MS_PER_DAY, TRIAL_DAYS } from '@/lib/tiers';

export function buildInitialTrialAssignment(nowMs: number = Date.now()): {
  trialStartedAt: string;
  trialEndsAt: string;
} {
  return {
    trialStartedAt: new Date(nowMs).toISOString(),
    trialEndsAt: new Date(nowMs + TRIAL_DAYS * MS_PER_DAY).toISOString(),
  };
}
