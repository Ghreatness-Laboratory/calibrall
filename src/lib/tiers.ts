import {
  ADMIN_OVERRIDE_RULE,
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_PREDICTIONS_PER_LEAGUE,
  MS_PER_DAY,
  PLAN_ORDER,
  PLAN_PERIOD_DAYS,
  PLANS,
  UPGRADE_MIN_CHARGE_NGN,
  formatMonthlyPrice,
  formatNaira,
  getPlanRank,
  isPaidPlanId,
  type PaidPlanId,
  type PlanConfig,
  type PlanId,
} from '@/config/plans';

export type AccountTierId = PlanId;
export type { PaidPlanId };
export type MarketFinderTierId = AccountTierId;
export type SlipBuildStyle = 'safest' | 'safer' | 'balanced' | 'bold' | 'safe' | 'lower_risk';
export type SlipRiskLevel = 'safe' | 'lower_risk' | 'balanced' | 'bold';

export {
  ADMIN_OVERRIDE_RULE,
  FREE_DAILY_SUMMARY_LIMIT,
  FREE_PREDICTIONS_PER_LEAGUE,
  MS_PER_DAY,
  PLAN_PERIOD_DAYS,
  formatMonthlyPrice,
  formatNaira,
  isPaidPlanId,
};

export const UPGRADE_TO_SEE_ALL_LABEL = 'Upgrade to see all predictions';
export const TIER_ORDER: AccountTierId[] = PLAN_ORDER;

export type TierRuleConfig = PlanConfig;
export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = PLANS;

export function getTierRank(tier: AccountTierId | string | null | undefined): number {
  return getPlanRank(tier);
}

export type PlanFeatureKey =
  | 'allFixturesPredictions'
  | 'fullExplanations'
  | 'fullRecordDetail'
  | 'marketFinder'
  | 'marketFinderSpecials'
  | 'slipScannerEnabled'
  | 'marketFinderEnabled';

export function hasPlanFeature(
  tier: AccountTierId | string | null | undefined,
  feature: PlanFeatureKey,
  isAdmin: boolean = false
): boolean {
  if (isAdmin) return true;
  const key = String(tier || 'free').toLowerCase() as AccountTierId;
  const rule = TIER_RULES[key] || TIER_RULES.free;
  return Boolean(rule[feature]);
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin?: boolean;
  enabled: boolean;
  unlocked: boolean;
  maxResults: number;
  maxPerLeague: number;
  dailyLimit: number;
  canViewAllMarkets: boolean;
  canFilterTier: boolean;
  showExcluded: boolean;
  showPrices: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
  showBestOdds: boolean;
  lockedMessage: string | null;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | null | undefined,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      unlocked: true,
      maxResults: 200,
      maxPerLeague: 50,
      dailyLimit: TIER_RULES.premium.marketFinderDailyLimit,
      canViewAllMarkets: true,
      canFilterTier: true,
      showExcluded: true,
      showPrices: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      showBestOdds: true,
      lockedMessage: null,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as MarketFinderTierId) || 'free';
  const rule = TIER_RULES[key] || TIER_RULES.free;
  const isProPlus = rule.id === 'pro' || rule.id === 'premium';
  return {
    tier: rule.id,
    isAdmin: false,
    enabled: rule.marketFinderEnabled,
    unlocked: rule.marketFinderEnabled,
    maxResults: rule.marketFinderEnabled ? 100 : 5,
    maxPerLeague: rule.marketFinderEnabled ? 50 : 5,
    dailyLimit: rule.marketFinderDailyLimit,
    canViewAllMarkets: rule.marketFinderEnabled,
    canFilterTier: isProPlus,
    showExcluded: isProPlus,
    showPrices: rule.id === 'premium',
    showOneLineWhy: rule.marketFinderEnabled,
    showScorecard: isProPlus,
    showAlternatives: isProPlus,
    showBestOdds: rule.id === 'premium',
    lockedMessage: rule.marketFinderEnabled
      ? null
      : 'Upgrade to unlock full Market Finder filtering and results.',
  };
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin: boolean = false
) {
  if (isAdmin) {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin: true,
      enabled: true,
      dailyBuildLimit: 200,
      maxTargetOdds: 50,
      maxLegs: 10,
      allowedStyles: ['safest', 'balanced', 'bold'] as SlipBuildStyle[],
      bestPriceComparison: true,
      allowBold: true,
      allowMultiSport: true,
      allowCustomFilters: true,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as AccountTierId) || 'free';
  const rule = TIER_RULES[key] || TIER_RULES.free;
  return {
    tier: rule.id,
    isAdmin: false,
    enabled: rule.slipBuilderDailyLimit > 0,
    dailyBuildLimit: rule.slipBuilderDailyLimit,
    maxTargetOdds: rule.id === 'premium' ? 50 : rule.id === 'pro' ? 25 : rule.id === 'basic' ? 10 : 0,
    maxLegs: rule.id === 'premium' ? 10 : rule.id === 'pro' ? 8 : rule.id === 'basic' ? 5 : 0,
    allowedStyles: (rule.id === 'pro' || rule.id === 'premium'
      ? ['safest', 'balanced', 'bold']
      : rule.id === 'basic'
      ? ['safest', 'balanced']
      : []) as SlipBuildStyle[],
    bestPriceComparison: rule.id === 'pro' || rule.id === 'premium',
    allowBold: rule.id === 'pro' || rule.id === 'premium',
    allowMultiSport: rule.id === 'pro' || rule.id === 'premium',
    allowCustomFilters: rule.id !== 'free',
  };
}

export function getSlipScannerTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin: boolean = false
) {
  if (isAdmin) {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin: true,
      enabled: true,
      dailyScanLimit: 100,
      dailyImageScanLimit: 100,
      allowImageUpload: true,
      allowStage2: true,
      maxLegsPerSlip: 20,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as AccountTierId) || 'free';
  const rule = TIER_RULES[key] || TIER_RULES.free;
  return {
    tier: rule.id,
    isAdmin: false,
    enabled: rule.slipScannerEnabled,
    dailyScanLimit: rule.slipScannerDailyLimit,
    dailyImageScanLimit: rule.slipScannerDailyLimit,
    allowImageUpload: rule.slipScannerEnabled,
    allowStage2: rule.id === 'pro' || rule.id === 'premium',
    maxLegsPerSlip: rule.id === 'premium' ? 20 : rule.id === 'pro' ? 15 : rule.id === 'basic' ? 10 : 0,
  };
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minLegs: 2,
  maxLegs: 10,
  minTargetOdds: 1.5,
  maxTargetOdds: 50,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.2,
  minCalibratedProbability: 0.35,
  maxPriceAgeMinutes: 180,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.25,
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.3,
  maxCalibratedProbability: 0.78,
  maxAddedBoldLegs: 3,
};

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    label: string;
    description: string;
    minLegs: number;
    maxLegs: number;
    minLegProb: number;
    maxLegProb: number;
    minCalibratedProbability: number;
    maxUnder60Legs: number;
    minLegOdds: number;
    maxLegOdds: number;
  }
> = {
  safe: {
    label: 'Lower risk',
    description: 'Higher hit-chance legs with conservative odds.',
    minLegs: 2,
    maxLegs: 6,
    minLegProb: 0.62,
    maxLegProb: 0.96,
    minCalibratedProbability: 0.62,
    maxUnder60Legs: 0,
    minLegOdds: 1.15,
    maxLegOdds: 1.75,
  },
  lower_risk: {
    label: 'Lower risk',
    description: 'Higher hit-chance legs with conservative odds.',
    minLegs: 2,
    maxLegs: 6,
    minLegProb: 0.62,
    maxLegProb: 0.96,
    minCalibratedProbability: 0.62,
    maxUnder60Legs: 0,
    minLegOdds: 1.15,
    maxLegOdds: 1.75,
  },
  balanced: {
    label: 'Balanced',
    description: 'Mix of probability and price across leagues.',
    minLegs: 2,
    maxLegs: 8,
    minLegProb: 0.5,
    maxLegProb: 0.9,
    minCalibratedProbability: 0.5,
    maxUnder60Legs: 1,
    minLegOdds: 1.25,
    maxLegOdds: 2.35,
  },
  bold: {
    label: 'Risky',
    description: 'Wider odds range targeting higher combined prices.',
    minLegs: 2,
    maxLegs: 10,
    minLegProb: 0.32,
    maxLegProb: 0.8,
    minCalibratedProbability: 0.32,
    maxUnder60Legs: 4,
    minLegOdds: 1.45,
    maxLegOdds: 4.5,
  },
};

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesServer: 4 * 1024 * 1024,
  maxImageBytesClient: 8 * 1024 * 1024,
  maxTextChars: 12_000,
  maxLegsPerSlip: 20,
};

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

export function normalizeSlipRiskLevel(input?: string | null): SlipRiskLevel {
  const raw = String(input || '').toLowerCase();
  if (raw === 'bold' || raw === 'risky' || raw === 'high') return 'bold';
  if (raw === 'safe' || raw === 'safest' || raw === 'safer' || raw === 'lower_risk' || raw === 'low') return 'safe';
  return 'balanced';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _style?: string,
  riskLevel?: SlipRiskLevel | string
): number {
  const risk = normalizeSlipRiskLevel(riskLevel);
  const t = Number(targetOdds) || 3;
  if (risk === 'safe' || risk === 'lower_risk') {
    return t <= 2.5 ? 4 : t <= 5 ? 6 : 8;
  }
  if (risk === 'bold') {
    return t <= 5 ? 4 : t <= 15 ? 7 : 10;
  }
  return t <= 3 ? 4 : t <= 8 ? 6 : 8;
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const t = Math.max(1.5, Number(targetOdds) || 3);
  const impliedPct = (100 / t).toFixed(1);
  return `At ${t.toFixed(2)} combined odds, the break-even hit rate is roughly ${impliedPct}%`;
}

export function calculatePlanUpgradeQuote(input: {
  currentTier: PaidPlanId;
  targetTier: PaidPlanId;
  tierExpiresAt: string;
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES[input.targetTier].monthlyPriceNgn;
  const currentPriceNgn = TIER_RULES[input.currentTier].monthlyPriceNgn;
  const expMs = Date.parse(input.tierExpiresAt);
  const remainingDays = Number.isFinite(expMs) && expMs > nowMs
    ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
    : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.round((currentPriceNgn * remainingDays) / PLAN_PERIOD_DAYS);
  const chargeNgn = Math.max(UPGRADE_MIN_CHARGE_NGN, basePriceNgn - creditNgn);
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();
  return {
    basePriceNgn,
    creditNgn,
    chargeNgn,
    chargeKobo: chargeNgn * 100,
    remainingDays,
    remainingWholeDays,
    newExpiryIso,
  };
}

export function getPaidRenewalBannerState(input: {
  tier?: AccountTierId | string | null;
  storedTier?: AccountTierId | string | null;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  entitlementStatus?: string | null;
  isAdmin?: boolean;
  nowMs?: number;
  [key: string]: any;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const tier = String(input.storedTier ?? input.tier ?? 'free').toLowerCase() as AccountTierId;
  if (input.isAdmin || !isPaidPlanId(tier) || !input.tierExpiresAt) {
    return {
      show: false,
      showRenewalBanner: false,
      showRenewButton: false,
      severity: 'none' as const,
      tone: 'neutral' as const,
      daysRemaining: 0,
      expired: false,
      label: '',
      message: '',
    };
  }
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return {
      show: false,
      showRenewalBanner: false,
      showRenewButton: false,
      severity: 'none' as const,
      tone: 'neutral' as const,
      daysRemaining: 0,
      expired: false,
      label: '',
      message: '',
    };
  }
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) {
    const msg = `Your ${TIER_RULES[tier].name} plan has expired. Renew to restore full access.`;
    return {
      show: true,
      showRenewalBanner: true,
      showRenewButton: true,
      severity: 'expired' as const,
      tone: 'red' as const,
      daysRemaining: 0,
      expired: true,
      label: msg,
      message: msg,
    };
  }
  const daysRemaining = Math.ceil(diffMs / MS_PER_DAY);
  if (daysRemaining <= 7) {
    const msg = input.cancelAtPeriodEnd
      ? `Your ${TIER_RULES[tier].name} plan ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`
      : `Your ${TIER_RULES[tier].name} plan expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}. Renew early to avoid interruption.`;
    return {
      show: true,
      showRenewalBanner: true,
      showRenewButton: true,
      severity: 'warning' as const,
      tone: 'warn' as const,
      daysRemaining,
      expired: false,
      label: msg,
      message: msg,
    };
  }
  return {
    show: false,
    showRenewalBanner: false,
    showRenewButton: false,
    severity: 'none' as const,
    tone: 'neutral' as const,
    daysRemaining,
    expired: false,
    label: '',
    message: '',
  };
}
