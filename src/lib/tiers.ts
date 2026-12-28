import {
  ADMIN_OVERRIDE_RULE,
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_PLAN_VISIBLE_LIMITS,
  FREE_VISIBLE_DIVISOR,
  FREE_VISIBLE_MAX,
  FREE_VISIBLE_MIN,
  MS_PER_DAY,
  PAID_PLAN_ORDER,
  PLANS,
  PLAN_ORDER,
  PLAN_PERIOD_DAYS,
  formatMonthlyPrice,
  formatNaira,
  getFreeVisibleCount,
  getPlanRank,
  isPaidPlanId,
  type PaidPlanId,
  type PlanConfig,
  type PlanId,
  type PlanLimits,
} from '@/config/plans';

export type AccountTierId = PlanId;
export type MarketFinderTierId = PlanId;
export type SlipBuildStyle = 'safest' | 'safer' | 'balanced' | 'bold' | 'safe' | 'lower_risk';
export type TierRuleConfig = PlanConfig;
export type { PaidPlanId, PlanConfig, PlanId, PlanLimits };

export {
  ADMIN_OVERRIDE_RULE,
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_PLAN_VISIBLE_LIMITS,
  FREE_VISIBLE_DIVISOR,
  FREE_VISIBLE_MAX,
  FREE_VISIBLE_MIN,
  MS_PER_DAY,
  PLAN_PERIOD_DAYS,
  formatMonthlyPrice,
  formatNaira,
  getFreeVisibleCount,
  isPaidPlanId,
};

export const TIER_ORDER: AccountTierId[] = PLAN_ORDER;
export const TIER_RULES: Record<AccountTierId, PlanConfig> = PLANS;
export const FREE_LOCKED_LABEL = 'Upgrade to unlock';
export const UPGRADE_TO_SEE_ALL_LABEL = FREE_LOCKED_LABEL;

export function getTierRank(tier: AccountTierId | string | null | undefined): number {
  return getPlanRank(tier);
}

export function hasPlanFeature<K extends keyof PlanLimits>(
  tier: AccountTierId | string | null | undefined,
  feature: K,
  isAdmin = false
): boolean {
  if (isAdmin) return true;
  const key = (String(tier || 'free').toLowerCase() as AccountTierId);
  const plan = PLANS[key] || PLANS.free;
  const value = plan[feature];
  return typeof value === 'boolean' ? value : Boolean(value);
}

export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';

export interface SlipRiskRule {
  key: SlipRiskLevel;
  label: string;
  shortLabel: string;
  description: string;
  minLegProbability: number;
  maxTargetOdds: number;
  maxLegs: number;
  /** Lowest calibrated probability any single leg may have in this risk level. */
  minCalibratedProbability: number;
  /** How many legs under 60% calibrated probability a slip may contain. */
  maxUnder60Legs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRule> = {
  safe: {
    key: 'safe',
    label: 'Lower risk',
    shortLabel: 'Safe',
    description: 'Higher probability legs with tighter odds ceilings.',
    minLegProbability: 0.62,
    maxTargetOdds: 5,
    maxLegs: 6,
    minCalibratedProbability: 0.62,
    maxUnder60Legs: 0,
  },
  balanced: {
    key: 'balanced',
    label: 'Balanced',
    shortLabel: 'Balanced',
    description: 'Mix of probability stability and moderate odds.',
    minLegProbability: 0.5,
    maxTargetOdds: 15,
    maxLegs: 10,
    minCalibratedProbability: 0.5,
    maxUnder60Legs: 1,
  },
  bold: {
    key: 'bold',
    label: 'Risky',
    shortLabel: 'Bold',
    description: 'Higher variance legs to reach steeper target odds.',
    minLegProbability: 0.35,
    maxTargetOdds: 50,
    maxLegs: 15,
    minCalibratedProbability: 0.35,
    maxUnder60Legs: 4,
  },
};

export function normalizeSlipRiskLevel(raw: string | null | undefined): SlipRiskLevel {
  const val = String(raw || '').toLowerCase();
  if (val === 'bold' || val === 'risky' || val === 'high') return 'bold';
  if (val === 'balanced' || val === 'medium') return 'balanced';
  return 'safe';
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minLegs: 2,
  maxLegs: 30,
  defaultAutoMaxLegs: 15,
  minTargetOdds: 1.5,
  maxTargetOdds: 10000,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.2,
  minCalibratedProbability: 0.35,
  maxPriceAgeMinutes: 180,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.15,
  /** Tight band tried first for big targets so 500 lands near 500 (e.g. 475-525). */
  tightToleranceRatio: 0.05,
  tightToleranceMinTarget: 50,
};

export const BOLD_LEG_CONFIG = {
  minOdds: 1.4,
  maxOdds: 6.0,
  minProbability: 0.25,
  maxBoldLegs: 3,
  badgeLabel: 'Bold leg',
  minCalibratedProbability: 0.3,
  maxCalibratedProbability: 0.78,
  maxAddedBoldLegs: 3,
};

/**
 * Stage 2 slip scanner thresholds (restored from before the faulty sync removed them).
 * slipStage2Analyzer.ts and slipStage2Summary.ts read these at runtime.
 */
export const SLIP_SCANNER_STAGE2_CONFIG = {
  maxSwaps: 5,
  maxAlternativeLegs: 4,
  minSwapDeltaProb: 0.03,
  minCombinedProbGain: 0.02,
  highRiskLegProbThreshold: 0.45,
  lowOddsEfficiencyThreshold: 1.15,
  maxRecommendedLegs: 6,
  maxPriceAgeMinutes: 180,
  minProbability: 0.5,
  keepMinProbability: 0.58,
  keepMinLift: 0.02,
  changeMinAltLift: 0.04,
  minHistoryMatches: 5,
  staleMaxDays: 14,
  highAbstentionRatio: 0.4,
};

export const SLIP_SCANNER_CONFIG = {
  // Client compresses screenshots to <= 1.5 MB; server rejects anything over 2.5 MB.
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 2_500_000,
  maxImageBytes: 2_500_000,
  maxTextLength: 12_000,
  maxExtractedLegs: 30,
  supportedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
};

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _maxOddsPerLeg?: number,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const rule = SLIP_RISK_RULES[riskLevel] ?? SLIP_RISK_RULES.safe;
  const clamped = Math.max(SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds, Number(targetOdds) || 2);
  if (clamped <= 2.5) return Math.min(rule.maxLegs, 4);
  if (clamped <= 5) return Math.min(rule.maxLegs, 6);
  if (clamped <= 12) return Math.min(rule.maxLegs, 10);
  if (clamped <= 30) return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, 14);
  return SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs;
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const odds = Math.max(1.01, Number(targetOdds) || 2);
  const rawPct = (100 / odds).toFixed(1);
  return `At ${odds.toFixed(2)}x odds, break-even hit rate is roughly ${rawPct}%`;
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  enabled: boolean;
  specialsEnabled: boolean;
  dailyLimit: number;
  maxResultsPerPage: number;
  maxPerLeague: number | null;
  showPrices: boolean;
  showBestOdds: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
  capByVisibleFormula: boolean;
  isAdmin: boolean;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | null | undefined,
  isAdmin = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      enabled: true,
      specialsEnabled: true,
      dailyLimit: PLANS.premium.marketFinderDailyLimit,
      maxResultsPerPage: 50,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      capByVisibleFormula: false,
      isAdmin: true,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as AccountTierId);
  const plan = PLANS[key] || PLANS.free;
  const isPaid = plan.allFixturesPredictions;
  return {
    tier: plan.id,
    enabled: true,
    specialsEnabled: plan.marketFinderSpecials,
    dailyLimit: plan.marketFinderDailyLimit,
    maxResultsPerPage: isPaid ? 20 : FREE_VISIBLE_MAX,
    maxPerLeague: null,
    showPrices: isPaid,
    showBestOdds: plan.id === 'pro' || plan.id === 'premium',
    showOneLineWhy: isPaid,
    showScorecard: isPaid,
    showAlternatives: isPaid,
    capByVisibleFormula: !isPaid,
    isAdmin: false,
  };
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin = false
) {
  if (isAdmin) {
    return {
      tier: 'premium' as AccountTierId,
      enabled: true,
      allowBold: true,
      allowMultiSport: true,
      bestPriceComparison: true,
      capByVisibleFormula: false,
      dailyBuildLimit: 999,
      allowedStyles: ['safe', 'balanced', 'bold'] as SlipRiskLevel[],
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      maxLegs: SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
      isAdmin: true,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as AccountTierId);
  const plan = PLANS[key] || PLANS.free;
  const isPaid = plan.allFixturesPredictions;
  const allowedStyles: SlipRiskLevel[] =
    plan.id === 'free'
      ? ['safe']
      : plan.id === 'basic'
      ? ['safe', 'balanced']
      : ['safe', 'balanced', 'bold'];
  return {
    tier: plan.id,
    enabled: isPaid || plan.id === 'free',
    allowBold: plan.id === 'pro' || plan.id === 'premium',
    allowMultiSport: plan.id === 'pro' || plan.id === 'premium',
    bestPriceComparison: plan.id === 'pro' || plan.id === 'premium',
    capByVisibleFormula: !isPaid,
    dailyBuildLimit: isPaid ? plan.slipBuilderDailyLimit : FREE_VISIBLE_MIN,
    allowedStyles,
    maxTargetOdds: plan.id === 'premium' ? 10000 : plan.id === 'pro' ? 100 : plan.id === 'basic' ? 25 : 5,
    maxLegs: plan.id === 'premium' ? 30 : plan.id === 'pro' ? 15 : plan.id === 'basic' ? 8 : FREE_VISIBLE_MAX,
    isAdmin: false,
  };
}

export function getSlipScannerTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin = false
) {
  if (isAdmin) {
    return {
      tier: 'premium' as AccountTierId,
      enabled: true,
      dailyScanLimit: 999,
      isAdmin: true,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as AccountTierId);
  const plan = PLANS[key] || PLANS.free;
  return {
    tier: plan.id,
    enabled: plan.slipScannerEnabled,
    dailyScanLimit: plan.slipScannerDailyLimit,
    isAdmin: false,
  };
}

export interface PlanUpgradeQuote {
  targetPlan: PaidPlanId;
  currentPlan: AccountTierId;
  kind: 'new' | 'renewal' | 'upgrade' | 'downgrade' | 'current';
  fullAmountNgn: number;
  creditNgn: number;
  chargeAmountNgn: number;
  chargeAmountKobo: number;
  daysRemaining: number;
  summary: string;
}

export function calculatePlanUpgradeQuote(input: {
  currentTier: AccountTierId | string | null | undefined;
  targetPlan: PaidPlanId;
  tierExpiresAt?: string | null;
  now?: Date;
}): PlanUpgradeQuote {
  const currentKey = (String(input.currentTier || 'free').toLowerCase() as AccountTierId);
  const currentPlan: AccountTierId = PLANS[currentKey] ? currentKey : 'free';
  const target = PLANS[input.targetPlan];
  const current = PLANS[currentPlan];
  const nowMs = (input.now ?? new Date()).getTime();
  const expMs = input.tierExpiresAt ? new Date(input.tierExpiresAt).getTime() : 0;
  const daysRemaining = expMs > nowMs ? Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY)) : 0;

  if (currentPlan === 'free' || daysRemaining === 0) {
    return {
      targetPlan: input.targetPlan,
      currentPlan,
      kind: 'new',
      fullAmountNgn: target.monthlyPriceNgn,
      creditNgn: 0,
      chargeAmountNgn: target.monthlyPriceNgn,
      chargeAmountKobo: target.amountKobo,
      daysRemaining: 0,
      summary: `${formatNaira(target.monthlyPriceNgn)} for ${PLAN_PERIOD_DAYS} days.`,
    };
  }

  if (currentPlan === input.targetPlan) {
    return {
      targetPlan: input.targetPlan,
      currentPlan,
      kind: 'renewal',
      fullAmountNgn: target.monthlyPriceNgn,
      creditNgn: 0,
      chargeAmountNgn: target.monthlyPriceNgn,
      chargeAmountKobo: target.amountKobo,
      daysRemaining,
      summary: `Renew ${target.name} for another ${PLAN_PERIOD_DAYS} days.`,
    };
  }

  if (getTierRank(input.targetPlan) > getTierRank(currentPlan)) {
    const rawCredit = Math.round((current.monthlyPriceNgn * Math.min(daysRemaining, PLAN_PERIOD_DAYS)) / PLAN_PERIOD_DAYS);
    const chargeNgn = Math.max(100, target.monthlyPriceNgn - rawCredit);
    return {
      targetPlan: input.targetPlan,
      currentPlan,
      kind: 'upgrade',
      fullAmountNgn: target.monthlyPriceNgn,
      creditNgn: Math.max(0, target.monthlyPriceNgn - chargeNgn),
      chargeAmountNgn: chargeNgn,
      chargeAmountKobo: Math.round(chargeNgn * 100),
      daysRemaining,
      summary: `Upgrade to ${target.name} (${formatNaira(chargeNgn)} after prorated credit).`,
    };
  }

  return {
    targetPlan: input.targetPlan,
    currentPlan,
    kind: 'downgrade',
    fullAmountNgn: target.monthlyPriceNgn,
    creditNgn: 0,
    chargeAmountNgn: target.monthlyPriceNgn,
    chargeAmountKobo: target.amountKobo,
    daysRemaining,
    summary: `Downgrade takes effect at the end of your current cycle.`,
  };
}

export interface PaidRenewalBannerState {
  show: boolean;
  tone: 'warn' | 'danger' | 'info';
  title: string;
  body: string;
  daysRemaining: number | null;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: string | null;
  tier?: string | null;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  now?: Date;
}): PaidRenewalBannerState {
  const tier = String(input.tier || 'free').toLowerCase();
  if (!isPaidPlanId(tier)) {
    return {
      show: false,
      tone: 'info',
      title: '',
      body: '',
      daysRemaining: null,
      isExpiringSoon: false,
      isExpired: input.entitlementStatus === 'expired',
    };
  }
  const nowMs = (input.now ?? new Date()).getTime();
  const expMs = input.tierExpiresAt ? new Date(input.tierExpiresAt).getTime() : 0;
  if (!expMs || Number.isNaN(expMs)) {
    return {
      show: false,
      tone: 'info',
      title: '',
      body: '',
      daysRemaining: null,
      isExpiringSoon: false,
      isExpired: false,
    };
  }
  const daysRemaining = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (daysRemaining <= 0) {
    return {
      show: true,
      tone: 'danger',
      title: `${PLANS[tier].name} plan expired`,
      body: 'Renew your plan to restore full fixture and tool access.',
      daysRemaining: 0,
      isExpiringSoon: false,
      isExpired: true,
    };
  }
  if (input.cancelAtPeriodEnd) {
    return {
      show: true,
      tone: 'warn',
      title: `${PLANS[tier].name} ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`,
      body: 'Renewal is cancelled. You keep access until the end of your current period.',
      daysRemaining,
      isExpiringSoon: daysRemaining <= 5,
      isExpired: false,
    };
  }
  if (daysRemaining <= 5) {
    return {
      show: true,
      tone: 'warn',
      title: `${PLANS[tier].name} expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`,
      body: 'Renew manually before expiry to avoid losing access.',
      daysRemaining,
      isExpiringSoon: true,
      isExpired: false,
    };
  }
  return {
    show: false,
    tone: 'info',
    title: '',
    body: '',
    daysRemaining,
    isExpiringSoon: false,
    isExpired: false,
  };
}

export { PAID_PLAN_ORDER };
