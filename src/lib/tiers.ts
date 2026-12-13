// CALIBRALL: Canonical Subscription Tier Rules & Entitlements
// Single source of truth consumed by tierAccess.ts, /pricing, and the Admin Tier Configuration viewer.

export type AccountTierId = 'free' | 'pro' | 'premium';

export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = SlipRiskLevel | 'safest';

export interface SlipRiskRuleConfig {
  id: SlipRiskLevel;
  label: string;
  minCalibratedProbability: number;
  maxLegs: number;
  maxUnder60Legs: number;
  description: string;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRuleConfig> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    minCalibratedProbability: 0.72,
    maxLegs: 4,
    maxUnder60Legs: 0,
    description: 'Up to 4 legs, each 72%+ probability',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    minCalibratedProbability: 0.72,
    maxLegs: 6,
    maxUnder60Legs: 0,
    description: 'Up to 6 legs, each 72%+ probability',
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    minCalibratedProbability: 0.50,
    maxLegs: 10,
    maxUnder60Legs: 2,
    description: 'Up to 10 legs, each 50%+ probability (incl. Low tier, Speculative & Goal runs)',
  },
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.50,
  maxCalibratedProbability: 0.62,
  maxAddedBoldLegs: 2,
} as const;

export function normalizeSlipRiskLevel(styleOrRisk?: string | null): SlipRiskLevel {
  const s = String(styleOrRisk || '').trim().toLowerCase();
  if (s === 'bold' || s === 'risky') return 'bold';
  if (s === 'balanced') return 'balanced';
  return 'safe';
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  dailyBuildLimit: number | null; // null = unlimited
  minTargetOdds: number;
  maxTargetOdds: number;
  minLegs: number;
  maxLegs: number;
  allowedStyles: SlipRiskLevel[];
  balancedStyleAllowed: boolean;
  boldStyleAllowed: boolean;
  bestPriceComparison: boolean;
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.5,
  maxTargetOdds: 10000.0,
  minLegs: 1,
  maxLegs: 25,
  defaultMaxLegs: 8,
  targetToleranceRatio: 0.08,
  maxSameLeagueLegs: 2,
  maxPriceAgeMinutes: 360,
  minLegOdds: 1.03,
  ultraShortOddsThreshold: 1.10,
  minCalibratedProbability: 0.50,
} as const;

export function getTargetOddsCeilingPct(targetOdds: number, assumedMargin: number = 1.045): number {
  const t = Math.max(1.05, Number(targetOdds) || 2.0);
  const raw = (1 / (t * Math.max(1.0, assumedMargin))) * 100;
  return Math.max(0.01, Math.min(92, raw));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const t = Math.max(1.05, Number(targetOdds) || 2.0);
  const pct = getTargetOddsCeilingPct(t);
  const targetLabel = t >= 100 ? Math.round(t).toLocaleString('en-US') : t.toFixed(2);
  const pctText = pct >= 10 ? String(Math.round(pct)) : pct >= 1 ? pct.toFixed(1) : pct.toFixed(2);
  return `a ${targetLabel} slip wins about ${pctText} percent of the time at best`;
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  eligibleMatchesCount?: number,
  riskLevel?: SlipRiskLevel
): number {
  const t = Number(targetOdds) || 2.0;
  let scaled = 8;
  if (t < 5) {
    scaled = riskLevel ? Math.min(8, SLIP_RISK_RULES[riskLevel].maxLegs) : 8;
  } else if (t < 15) {
    scaled = 8;
  } else if (t < 40) {
    scaled = 14;
  } else if (t <= 100) {
    scaled = 18;
  } else if (t <= 1000) {
    scaled = 22;
  } else {
    scaled = 25;
  }
  scaled = Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, scaled);
  if (typeof eligibleMatchesCount === 'number' && Number.isFinite(eligibleMatchesCount)) {
    return Math.max(
      SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
      Math.min(scaled, Math.max(SLIP_BUILDER_GLOBAL_BOUNDS.minLegs, Math.floor(eligibleMatchesCount)))
    );
  }
  return scaled;
}

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  badge: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  billingLabel: string;
  dailySummaryLimit: number | null; // null = unlimited
  fullExplanationsEnabled: boolean;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  allSportsAccess: boolean;
  allMarketsAccess: boolean;
  scorelineMatrixAccess: boolean;
  apiWorkflowAccess: boolean;
  slipBuilderDailyLimit: number | null; // null = unlimited
  slipBuilderMaxTargetOdds: number;
  slipBuilderAllowedStyles: SlipRiskLevel[];
  slipBuilderBestPriceComparison: boolean;
  slipScannerEnabled: boolean;
  slipScannerDailyLimit: number | null; // null = unlimited
  summary: string;
  features: string[];
  limitations: string[];
}

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export function formatNaira(amountNgn: number): string {
  const safe = Math.max(0, Math.round(Number(amountNgn) || 0));
  return `₦${safe.toLocaleString('en-US')}`;
}

export const SLIP_BUILDER_DAILY_LIMITS = {
  free: 3,
  basic: 10,
  pro: 30,
  premium: 100,
  admin: null as number | null,
} as const;

export const SLIP_SCANNER_DAILY_LIMITS = {
  free: 3,
  basic: 10,
  pro: 30,
  premium: 100,
  admin: null as number | null,
} as const;

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free Trial',
    badge: `${TRIAL_DAYS}-Day Trial`,
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: TRIAL_DAYS,
    billingLabel: `${TRIAL_DAYS}-day free trial`,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    fullExplanationsEnabled: false,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    allSportsAccess: true,
    allMarketsAccess: true,
    scorelineMatrixAccess: false,
    apiWorkflowAccess: false,
    slipBuilderDailyLimit: SLIP_BUILDER_DAILY_LIMITS.free,
    slipBuilderMaxTargetOdds: 3.0,
    slipBuilderAllowedStyles: ['safe'],
    slipBuilderBestPriceComparison: false,
    slipScannerEnabled: true,
    slipScannerDailyLimit: SLIP_SCANNER_DAILY_LIMITS.free,
    summary:
      `Active for ${TRIAL_DAYS} days after email confirmation: fixtures, calibrated probabilities, public track record, 3 match summaries per day, 3 slip builds per day up to 3.0 odds, and 3 slip scans per day.`,
    features: [
      `${TRIAL_DAYS}-day trial access upon email confirmation`,
      'Daily fixture probabilities & Record ledger',
      '3 full match summary lines per day',
      '3 Slip Builder runs per day (Lower risk, up to 3.0 odds)',
      '3 Bet Slip Scanner runs per day',
      'Football & basketball coverage',
    ],
    limitations: [
      'Requires Pro or Premium after 7 days',
      'Slip Builder capped at 3 builds/day, 3.0 target odds, and Lower risk',
      'Full written explanation locked behind paid plan',
      'Model drivers & 2 alternate picks hidden',
      'Poisson scoreline matrix restricted',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Extended',
    monthlyPriceNgn: 500,
    amountKobo: 50000,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `${formatNaira(500)}/month`,
    dailySummaryLimit: null,
    fullExplanationsEnabled: true,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    allSportsAccess: true,
    allMarketsAccess: true,
    scorelineMatrixAccess: true,
    apiWorkflowAccess: false,
    slipBuilderDailyLimit: SLIP_BUILDER_DAILY_LIMITS.pro,
    slipBuilderMaxTargetOdds: 100.0,
    slipBuilderAllowedStyles: ['safe', 'balanced'],
    slipBuilderBestPriceComparison: false,
    slipScannerEnabled: true,
    slipScannerDailyLimit: SLIP_SCANNER_DAILY_LIMITS.pro,
    summary:
      'Unlimited match explanations, multi market comparisons, corners, disciplinary factors, 30 Slip Builder runs per day, and 30 Bet Slip Scanner runs per day.',
    features: [
      'Unlimited daily match explanations',
      'Market board with probabilities and reasons for all markets',
      '30 Slip Builder runs per day (Lower & Balanced risk, targets up to 100)',
      '30 Bet Slip Scanner runs per day',
      'All football & basketball markets',
      'Multi goals ranges (full match, team and 1st half)',
      'Goal runs (2 or 3 consecutive goals, Experimental)',
      'Model drivers & 2 alternate picks delivered by API',
      'Referee & situational context factors',
    ],
    limitations: [
      'Risky level, targets up to 10,000, 100 daily slips & best available price comparison reserved for Premium',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full research',
    monthlyPriceNgn: 2500,
    amountKobo: 250000,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `${formatNaira(2500)}/month`,
    dailySummaryLimit: null,
    fullExplanationsEnabled: true,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    allSportsAccess: true,
    allMarketsAccess: true,
    scorelineMatrixAccess: true,
    apiWorkflowAccess: true,
    slipBuilderDailyLimit: SLIP_BUILDER_DAILY_LIMITS.premium,
    slipBuilderMaxTargetOdds: 10000.0,
    slipBuilderAllowedStyles: ['safe', 'balanced', 'bold'],
    slipBuilderBestPriceComparison: true,
    slipScannerEnabled: true,
    slipScannerDailyLimit: SLIP_SCANNER_DAILY_LIMITS.premium,
    summary:
      'Complete access to every statistical breakdown, calibration curve, Slip Builder up to 10,000 odds (100 runs/day) with Lower risk, Balanced & Risky levels and bookmaker price comparison, Bet Slip Scanner (100 scans/day), and API workflow.',
    features: [
      'Everything in Pro access',
      '100 Slip Builder runs per day (Lower risk, Balanced & Risky, targets up to 10,000)',
      'Bet Slip Scanner (100 screenshot or text scans per day)',
      'Best available price (line shopping across stored bookmakers)',
      'Full Poisson matrix & alternates',
      'Priority calibration audit access',
    ],
    limitations: [],
  },
};

export const SLIP_SCANNER_CONFIG = {
  requiredTier: 'free' as AccountTierId,
  defaultDailyScanLimit: SLIP_SCANNER_DAILY_LIMITS.free,
  adminUnlimited: true,
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 2_500_000,
} as const;

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.55,
  keepMinProbability: 0.55,
  keepMinLift: 0.01,
  minEvForKeep: 0.0,
  minHistoryMatches: 10,
  staleMaxDays: 21,
  changeMinAltProbability: 0.60,
  changeMinAltLift: 0.01,
  changeMinProbGain: 0.05,
  highAbstentionRatio: 0.4,
} as const;

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  requiredTier: AccountTierId;
  dailyScanLimit: number | null; // null = unlimited
}

export const ADMIN_OVERRIDE_RULE = {
  role: 'admin' as const,
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  allSportsAccess: true,
  allMarketsAccess: true,
  allLeaguesAccess: true,
  slipBuilderDailyLimit: null as number | null,
  slipBuilderMaxTargetOdds: 10000.0,
  slipBuilderAllowedStyles: ['safe', 'balanced', 'bold'] as SlipRiskLevel[],
  slipBuilderBestPriceComparison: true,
  slipScannerEnabled: true,
  slipScannerDailyLimit: null as number | null,
  description:
    'Admin accounts permanently receive Premium access across every page, market, league, and sport with no expiry.',
};

export function getSlipScannerTierPolicy(
  tier: AccountTierId | 'basic' | string | undefined,
  isAdmin: boolean = false
): SlipScannerTierPolicy {
  const norm = String(tier || 'free').trim().toLowerCase();
  if (isAdmin) {
    return {
      tier: ADMIN_OVERRIDE_RULE.effectiveTier,
      isAdmin: true,
      enabled: ADMIN_OVERRIDE_RULE.slipScannerEnabled,
      requiredTier: SLIP_SCANNER_CONFIG.requiredTier,
      dailyScanLimit: ADMIN_OVERRIDE_RULE.slipScannerDailyLimit,
    };
  }

  if (norm === 'basic') {
    return {
      tier: 'free',
      isAdmin: false,
      enabled: true,
      requiredTier: SLIP_SCANNER_CONFIG.requiredTier,
      dailyScanLimit: SLIP_SCANNER_DAILY_LIMITS.basic,
    };
  }

  const effectiveTier: AccountTierId =
    norm === 'premium' ? 'premium' : norm === 'pro' ? 'pro' : 'free';
  const cfg = TIER_RULES[effectiveTier];

  return {
    tier: effectiveTier,
    isAdmin: false,
    enabled: cfg.slipScannerEnabled,
    requiredTier: SLIP_SCANNER_CONFIG.requiredTier,
    dailyScanLimit: cfg.slipScannerDailyLimit,
  };
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | 'basic' | string | undefined,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    const allowedStyles = [...ADMIN_OVERRIDE_RULE.slipBuilderAllowedStyles];
    return {
      tier: ADMIN_OVERRIDE_RULE.effectiveTier,
      isAdmin: true,
      dailyBuildLimit: ADMIN_OVERRIDE_RULE.slipBuilderDailyLimit,
      minTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
      maxTargetOdds: ADMIN_OVERRIDE_RULE.slipBuilderMaxTargetOdds,
      minLegs: SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
      maxLegs: SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
      allowedStyles,
      balancedStyleAllowed: allowedStyles.includes('balanced'),
      boldStyleAllowed: allowedStyles.includes('bold'),
      bestPriceComparison: ADMIN_OVERRIDE_RULE.slipBuilderBestPriceComparison,
    };
  }

  const norm = String(tier || 'free').trim().toLowerCase();
  if (norm === 'basic') {
    const allowedStyles: SlipRiskLevel[] = ['safe'];
    return {
      tier: 'free',
      isAdmin: false,
      dailyBuildLimit: SLIP_BUILDER_DAILY_LIMITS.basic,
      minTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
      maxTargetOdds: 10.0,
      minLegs: SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
      maxLegs: SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
      allowedStyles,
      balancedStyleAllowed: false,
      boldStyleAllowed: false,
      bestPriceComparison: false,
    };
  }

  const effectiveTier: AccountTierId =
    norm === 'premium' ? 'premium' : norm === 'pro' ? 'pro' : 'free';
  const cfg = TIER_RULES[effectiveTier];
  const allowedStyles = [...cfg.slipBuilderAllowedStyles];

  return {
    tier: effectiveTier,
    isAdmin: false,
    dailyBuildLimit: cfg.slipBuilderDailyLimit,
    minTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
    maxTargetOdds: cfg.slipBuilderMaxTargetOdds,
    minLegs: SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
    maxLegs: SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
    allowedStyles,
    balancedStyleAllowed: allowedStyles.includes('balanced'),
    boldStyleAllowed: allowedStyles.includes('bold'),
    bestPriceComparison: cfg.slipBuilderBestPriceComparison,
  };
}

export type MarketFinderTierId = AccountTierId | 'basic';

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  maxPerLeague: number | null;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
  showPrices: boolean;
  showBestOdds: boolean;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | undefined | null,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxPerLeague: null,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      showPrices: true,
      showBestOdds: true,
    };
  }

  const normalized = String(tier || 'free').trim().toLowerCase();
  if (normalized === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      maxPerLeague: null,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      showPrices: true,
      showBestOdds: true,
    };
  }
  if (normalized === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      showPrices: false,
      showBestOdds: false,
    };
  }
  if (normalized === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: null,
      showOneLineWhy: true,
      showScorecard: false,
      showAlternatives: false,
      showPrices: false,
      showBestOdds: false,
    };
  }

  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: 2,
    showOneLineWhy: false,
    showScorecard: false,
    showAlternatives: false,
    showPrices: false,
    showBestOdds: false,
  };
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  if (tierId === 'free') return TIER_RULES.free.billingLabel;
  return `${formatNaira(TIER_RULES[tierId].monthlyPriceNgn)}/month`;
}

export function getDisplayBillingLabel(tierId: AccountTierId): string {
  return formatMonthlyPrice(tierId);
}

export interface ProToPremiumUpgradeQuote {
  remainingDays: number;
  remainingWholeDays: number;
  basePriceNgn: number;
  creditNgn: number;
  chargeNgn: number;
  chargeKobo: number;
  newExpiryIso: string;
}

/**
 * Computes prorated upgrade charge from active Pro to Premium:
 * charge = max(0, 2500 - (remaining_days / 30) * 500) rounded to nearest Naira.
 * New expiry = now + 30 days.
 */
export function calculateProToPremiumUpgradeQuote(params: {
  tierExpiresAt: string | null | undefined;
  nowMs?: number;
}): ProToPremiumUpgradeQuote {
  const nowMs = params.nowMs ?? Date.now();
  const proPriceNgn = TIER_RULES.pro.monthlyPriceNgn;
  const premiumPriceNgn = TIER_RULES.premium.monthlyPriceNgn;

  let remainingDays = 0;
  if (params.tierExpiresAt) {
    const expMs = Date.parse(params.tierExpiresAt);
    if (Number.isFinite(expMs) && expMs > nowMs) {
      const clampedMs = Math.min(PLAN_PERIOD_DAYS * MS_PER_DAY, Math.max(0, expMs - nowMs));
      remainingDays = clampedMs / MS_PER_DAY;
    }
  }

  const rawCharge = Math.max(0, premiumPriceNgn - (remainingDays / PLAN_PERIOD_DAYS) * proPriceNgn);
  const chargeNgn = Math.round(rawCharge);
  const creditNgn = Math.max(0, premiumPriceNgn - chargeNgn);
  const chargeKobo = chargeNgn * 100;
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    remainingDays,
    remainingWholeDays: Math.ceil(remainingDays),
    basePriceNgn: premiumPriceNgn,
    creditNgn,
    chargeNgn,
    chargeKobo,
    newExpiryIso,
  };
}

export type TrialBannerTone = 'normal' | 'amber' | 'red';

export interface TrialBannerState {
  visible: boolean;
  tone: TrialBannerTone;
  daysLeft: number;
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | null;
}

export function getTrialBannerState(input: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired';
  trialDaysRemaining?: number;
  isAdmin?: boolean;
}): TrialBannerState {
  if (input.isAdmin || input.entitlementStatus === 'admin' || input.entitlementStatus === 'paid') {
    return {
      visible: false,
      tone: 'normal',
      daysLeft: 0,
      label: '',
      isReminderDay: false,
      reminderStage: null,
    };
  }

  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      tone: 'red',
      daysLeft: 0,
      label: 'Free trial ended. Choose a plan to continue',
      isReminderDay: true,
      reminderStage: 'day7',
    };
  }

  if (input.entitlementStatus === 'trial') {
    const daysLeft = Math.max(1, Math.min(TRIAL_DAYS, Number(input.trialDaysRemaining) || 1));
    const tone: TrialBannerTone = daysLeft <= 1 ? 'red' : daysLeft <= 2 ? 'amber' : 'normal';
    const dayWord = daysLeft === 1 ? 'day' : 'days';
    return {
      visible: true,
      tone,
      daysLeft,
      label: `Free trial: ${daysLeft} ${dayWord} left`,
      isReminderDay: daysLeft <= 2,
      reminderStage: daysLeft <= 1 ? 'day7' : daysLeft <= 2 ? 'day5' : null,
    };
  }

  return {
    visible: false,
    tone: 'normal',
    daysLeft: 0,
    label: '',
    isReminderDay: false,
    reminderStage: null,
  };
}

export interface PaidRenewalBannerState {
  daysLeft: number;
  showRenewButton: boolean;
  showRenewalBanner: boolean;
  tone: TrialBannerTone;
  label: string;
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired';
  tier?: AccountTierId;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}): PaidRenewalBannerState {
  if (
    input.isAdmin ||
    input.entitlementStatus !== 'paid' ||
    !input.tierExpiresAt ||
    input.cancelAtPeriodEnd
  ) {
    return {
      daysLeft: 0,
      showRenewButton: false,
      showRenewalBanner: false,
      tone: 'normal',
      label: '',
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs) || expMs <= nowMs) {
    return {
      daysLeft: 0,
      showRenewButton: false,
      showRenewalBanner: false,
      tone: 'normal',
      label: '',
    };
  }

  const daysLeft = Math.max(1, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  const showRenewButton = daysLeft <= 5;
  const showRenewalBanner = daysLeft <= 3;
  const planName = input.tier === 'premium' ? TIER_RULES.premium.name : TIER_RULES.pro.name;
  const dayWord = daysLeft === 1 ? 'day' : 'days';

  return {
    daysLeft,
    showRenewButton,
    showRenewalBanner,
    tone: daysLeft <= 1 ? 'red' : 'amber',
    label: `${planName} plan ends in ${daysLeft} ${dayWord}. Renew now to keep access`,
  };
}

