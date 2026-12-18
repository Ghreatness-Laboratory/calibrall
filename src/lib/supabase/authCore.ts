import { MS_PER_DAY, TRIAL_DAYS } from '@/lib/tiers';

export function buildInitialTrialAssignment(nowMs: number = Date.now()): {
  trialStartedAt: string;
  trialEndsAt: string;
} {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  return {
    trialStartedAt: new Date(safeNowMs).toISOString(),
    trialEndsAt: new Date(safeNowMs + TRIAL_DAYS * MS_PER_DAY).toISOString(),
  };
}
