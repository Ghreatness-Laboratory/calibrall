export type AccountTierId = 'free' | 'pro' | 'premium';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold' | 'daily_best';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';

export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const FREE_DAILY_SUMMARY_LIMIT = 3;
export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  badge: string;
  billingLabel: string;
  summary: string;
  features: string[];
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
}

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: 'Free',
    billingLabel: '₦0 / month',
    summary: 'Limited preview after trial with top-pick labels and up to 3 daily summaries.',
    features: [
      'Up to 3 daily match summary previews',
      'Market Finder preview (top 1 per league, no live odds)',
      'Slip Builder up to 3.00 odds (3 builds/day)',
      'Slip Scanner up to 2 scans/day',
    ],
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: 0,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Pro',
    billingLabel: '₦5,000 / 30 days',
    summary: 'Full match explanations, alternate picks, multi-goals intelligence, and expanded Slip Builder.',
    features: [
      'Unlimited daily match explanations & drivers',
      'Alternate market picks & multi-goals intelligence',
      'Market Finder with scorecards & alternatives',
      'Slip Builder up to 15.00 odds across Safe, Balanced & Risky',
      'Slip Scanner Stage 2 full market audits (15/day)',
    ],
    monthlyPriceNgn: 5_000,
    amountKobo: 500_000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Premium',
    billingLabel: '₦12,000 / 30 days',
    summary: 'Full access including live bookmaker price comparison, unlimited slips, and API workflows.',
    features: [
      'Everything in Pro with priority unlimited access',
      'Market Finder live bookmaker odds & multi-bookie comparison',
      'Unlimited Slip Builder up to 100.00 odds & best-price comparison',
      'Unlimited Slip Scanner OCR & Stage 2 audit workflows',
      'Full calibration audit & API workflow endpoints',
    ],
    monthlyPriceNgn: 12_000,
    amountKobo: 1_200_000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as const,
  neverExpires: true,
  description: 'Administrators receive unrestricted Premium capabilities with no expiry or quota cap.',
};

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.3,
  maxTargetOdds: 100,
  minLegs: 1,
  maxLegs: 10,
  maxPriceAgeMinutes: 360,
  minCalibratedProbability: 0.5,
  minLegOdds: 1.05,
  ultraShortOddsThreshold: 1.12,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.2,
} as const;

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    label: string;
    description: string;
    minCalibratedProbability: number;
    maxUnder60Legs: number;
    maxLegs: number;
  }
> = {
  safe: {
    label: 'Lower risk',
    description: 'Prioritises high-probability legs (66%+ model probability) with minimal variance',
    minCalibratedProbability: 0.66,
    maxUnder60Legs: 0,
    maxLegs: 6,
  },
  balanced: {
    label: 'Balanced',
    description: 'Blends steady core legs (58%+ model probability) with moderate odds efficiency',
    minCalibratedProbability: 0.58,
    maxUnder60Legs: 1,
    maxLegs: 8,
  },
  bold: {
    label: 'Risky',
    description: 'Permits lower-probability higher-odds legs (50%+ floor) to reach higher targets',
    minCalibratedProbability: 0.5,
    maxUnder60Legs: 6,
    maxLegs: 10,
  },
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.62,
} as const;

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 2 * 1024 * 1024,
  maxImageBytesServer: 4 * 1024 * 1024,
} as const;

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.5,
  keepMinProbability: 0.62,
  keepMinLift: 0.02,
  changeMinAltLift: 0.03,
  minHistoryMatches: 6,
  staleMaxDays: 21,
  highAbstentionRatio: 0.5,
} as const;

export function formatNaira(ngn: number): string {
  const clean = Math.max(0, Math.round(Number(ngn) || 0));
  return `₦${clean.toLocaleString('en-US')}`;
}

export function formatMonthlyPrice(tier: AccountTierId): string {
  const rule = TIER_RULES[tier] ?? TIER_RULES.free;
  if (rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)} / month`;
}

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'bold' || v === 'risky') return 'bold';
  if (v === 'balanced' || v === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _unused?: unknown,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const odds = Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, Number(targetOdds) || 2.0)
  );
  const riskCap = SLIP_RISK_RULES[normalizeSlipRiskLevel(riskLevel)].maxLegs;
  let suggested: number;
  if (odds <= 2.2) suggested = 3;
  else if (odds <= 4.0) suggested = 4;
  else if (odds <= 8.0) suggested = 6;
  else if (odds <= 20.0) suggested = 8;
  else suggested = 10;
  return Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.min(riskCap, suggested))
  );
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const odds = Math.max(1.01, Number(targetOdds) || 2.0);
  const rawPct = (100 / odds) * 0.96;
  return Math.max(0.5, Math.min(95, rawPct));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  if (pct < 1) return `~${pct.toFixed(1)}% max theoretical hit chance`;
  return `~${pct.toFixed(1)}% implied ceiling at ${Number(targetOdds).toFixed(2)}x`;
}

export function calculateProToPremiumUpgradeQuote(input: {
  tierExpiresAt?: string | null;
  nowMs?: number;
}): {
  basePriceNgn: number;
  chargeNgn: number;
  chargeKobo: number;
  creditNgn: number;
  remainingDays: number;
  remainingWholeDays: number;
  newExpiryIso: string;
} {
  const nowMs = input.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const proPriceNgn = TIER_RULES.pro.monthlyPriceNgn;

  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) && expMs > nowMs ? expMs - nowMs : 0;
  const remainingDays = remainingMs > 0 ? remainingMs / MS_PER_DAY : 0;
  const remainingWholeDays = Math.max(0, Math.floor(remainingDays));

  const unusedFraction = Math.min(1, Math.max(0, remainingDays / PLAN_PERIOD_DAYS));
  const creditNgn = Math.round(proPriceNgn * unusedFraction);
  const chargeNgn = Math.max(500, basePriceNgn - creditNgn);
  const chargeKobo = chargeNgn * 100;
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    basePriceNgn,
    chargeNgn,
    chargeKobo,
    creditNgn,
    remainingDays: Number(remainingDays.toFixed(2)),
    remainingWholeDays,
    newExpiryIso,
  };
}

export function getTrialBannerState(input: {
  entitlementStatus?: string | null;
  trialDaysRemaining?: number | null;
  isAdmin?: boolean;
}): {
  visible: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin) {
    return {
      visible: false,
      tone: 'normal',
      label: '',
      isReminderDay: false,
      reminderStage: null,
    };
  }

  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Free trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }

  if (input.entitlementStatus !== 'trial') {
    return {
      visible: false,
      tone: 'normal',
      label: '',
      isReminderDay: false,
      reminderStage: null,
    };
  }

  const days = Math.max(1, Math.round(Number(input.trialDaysRemaining ?? TRIAL_DAYS)));
  if (days <= 1) {
    return {
      visible: true,
      tone: 'amber',
      label: '1 day left on your Pro trial',
      isReminderDay: true,
      reminderStage: 'day7',
    };
  }
  if (days <= 3) {
    return {
      visible: true,
      tone: 'amber',
      label: `${days} days left on your Pro trial`,
      isReminderDay: true,
      reminderStage: 'day5',
    };
  }

  return {
    visible: true,
    tone: 'normal',
    label: `${days} days left on your Pro trial`,
    isReminderDay: false,
    reminderStage: null,
  };
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: string | null;
  tier?: string | null;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
}): {
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  tone: 'amber' | 'red';
  label: string;
  daysRemaining?: number;
} {
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
    };
  }

  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
    };
  }

  const remainingMs = expMs - Date.now();
  const daysRemaining = Math.max(0, Math.ceil(remainingMs / MS_PER_DAY));
  const tierName = String(input.tier || '').toLowerCase() === 'premium' ? 'Premium' : 'Pro';

  if (daysRemaining <= 1) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: input.cancelAtPeriodEnd
        ? `${tierName} plan ends today`
        : `${tierName} plan expires today — renew to keep access`,
      daysRemaining,
    };
  }

  if (daysRemaining <= 5) {
    return {
      showRenewalBanner: true,
      showRenewButton: !input.cancelAtPeriodEnd,
      tone: 'amber',
      label: input.cancelAtPeriodEnd
        ? `${tierName} plan stops in ${daysRemaining} days`
        : `${tierName} plan renews in ${daysRemaining} days`,
      daysRemaining,
    };
  }

  return {
    showRenewalBanner: false,
    showRenewButton: false,
    tone: 'amber',
    label: '',
    daysRemaining,
  };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  maxPerLeague: number | null;
  showPrices: boolean;
  showBestOdds: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
}

export function getMarketFinderTierPolicy(
  tier?: MarketFinderTierId | string,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  const normalized = String(tier || 'free').toLowerCase();
  if (normalized === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (normalized === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: false,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (normalized === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: 3,
      showPrices: false,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: false,
      showAlternatives: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: 1,
    showPrices: false,
    showBestOdds: false,
    showOneLineWhy: false,
    showScorecard: false,
    showAlternatives: false,
  };
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds: number;
  allowedStyles: SlipRiskLevel[];
  bestPriceComparison: boolean;
}

export function getSlipBuilderTierPolicy(
  tier?: AccountTierId | string,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  const normalized = String(tier || 'free').toLowerCase();
  if (normalized === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (normalized === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 25,
      maxTargetOdds: 15,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 3,
    maxTargetOdds: 3,
    allowedStyles: ['safe'],
    bestPriceComparison: false,
  };
}

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
}

export function getSlipScannerTierPolicy(
  tier?: AccountTierId | string,
  isAdmin: boolean = false
): SlipScannerTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyScanLimit: null,
    };
  }
  const normalized = String(tier || 'free').toLowerCase();
  if (normalized === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: null,
    };
  }
  if (normalized === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 15,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: true,
    dailyScanLimit: 2,
  };
}
