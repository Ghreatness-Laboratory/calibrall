export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = SlipRiskLevel | 'safest';

export const TIER_ORDER: readonly AccountTierId[] = ['free', 'pro', 'premium'] as const;

export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  badge: string;
  billingLabel: string;
  summary: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  features: string[];
}

function readKoboEnv(name: string, fallbackKobo: number): number {
  if (typeof process === 'undefined') return fallbackKobo;
  const raw = Number(process.env?.[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : fallbackKobo;
}

const PRO_AMOUNT_KOBO = readKoboEnv('PAYSTACK_PRO_AMOUNT_KOBO', 500_000);
const PREMIUM_AMOUNT_KOBO = readKoboEnv('PAYSTACK_PREMIUM_AMOUNT_KOBO', 1_200_000);

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free Trial',
    badge: 'Trial',
    billingLabel: '₦0 · 7 days',
    summary: 'Introductory access after email confirmation with daily match summaries.',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: TRIAL_DAYS,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      `${TRIAL_DAYS}-day trial access after verification`,
      `${FREE_DAILY_SUMMARY_LIMIT} full match summaries per day`,
      'Headline pick probabilities and confidence tiers',
      'Basic slip builder (1 daily build, up to 10.0x)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Pro',
    billingLabel: `₦${Math.round(PRO_AMOUNT_KOBO / 100).toLocaleString('en-US')} / 30 days`,
    summary: 'Full match explanations, alternates, Market Finder, and daily slip builder access.',
    monthlyPriceNgn: Math.round(PRO_AMOUNT_KOBO / 100),
    amountKobo: PRO_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match summaries and model drivers',
      'Top 2 alternate market picks per fixture',
      'Market Finder with live odds comparison (up to 4/league)',
      'Daily Slip Builder (5 builds/day, targets up to 100x)',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Premium',
    billingLabel: `₦${Math.round(PREMIUM_AMOUNT_KOBO / 100).toLocaleString('en-US')} / 30 days`,
    summary: 'Unrestricted model intelligence, Bet Slip Scanner, and high-target slip building.',
    monthlyPriceNgn: Math.round(PREMIUM_AMOUNT_KOBO / 100),
    amountKobo: PREMIUM_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro with zero per-league caps',
      'AI Bet Slip Scanner (25 image/text scans per day)',
      'Unlimited daily Slip Builder up to 10,000x odds',
      'Best-price bookmaker routing and full API workflow access',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description:
    'Administrator accounts always resolve to Premium privileges without trial expiry or daily usage limits.',
};

export function formatNaira(amountNgn: number): string {
  const safe = Number.isFinite(amountNgn) ? Math.max(0, Math.round(amountNgn)) : 0;
  return `₦${safe.toLocaleString('en-US')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const rule = TIER_RULES[tierId] || TIER_RULES.free;
  if (rule.monthlyPriceNgn <= 0) {
    return `${formatNaira(0)} / free`;
  }
  return `${formatNaira(rule.monthlyPriceNgn)} / ${PLAN_PERIOD_DAYS} days`;
}

export function calculateProToPremiumUpgradeQuote(input: {
  tierExpiresAt: string | null | undefined;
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

  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.round((remainingDays / PLAN_PERIOD_DAYS) * proPriceNgn);
  const chargeNgn = Math.max(100, basePriceNgn - creditNgn);
  const chargeKobo = chargeNgn * 100;
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    basePriceNgn,
    chargeNgn,
    chargeKobo,
    creditNgn,
    remainingDays,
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
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }

  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }

  if (input.entitlementStatus === 'trial') {
    const days = Math.max(1, Math.round(Number(input.trialDaysRemaining) || 0));
    if (days <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: 'Pro trial: 1 day left',
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (days <= 3) {
      return {
        visible: true,
        tone: 'amber',
        label: `Pro trial: ${days} days left`,
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `Pro trial: ${days} days left`,
      isReminderDay: false,
      reminderStage: null,
    };
  }

  return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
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
} {
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '' };
  }

  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '' };
  }

  const daysLeft = Math.ceil((expMs - Date.now()) / MS_PER_DAY);
  const planName =
    String(input.tier || '').toLowerCase() === 'premium'
      ? TIER_RULES.premium.name
      : TIER_RULES.pro.name;

  if (daysLeft <= 2) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label:
        daysLeft <= 0
          ? `${planName} plan expires today`
          : `${planName} plan expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
    };
  }

  if (daysLeft <= 5 || input.cancelAtPeriodEnd) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'amber',
      label: input.cancelAtPeriodEnd
        ? `${planName} plan set to end in ${daysLeft} days`
        : `${planName} plan expires in ${daysLeft} days`,
    };
  }

  return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '' };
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
  rawTier: unknown,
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

  const norm = String(rawTier || 'free').toLowerCase();
  if (norm === 'premium') {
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
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: 4,
      showPrices: true,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (norm === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: 2,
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

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 10000,
  minLegs: 1,
  maxLegs: 20,
  minLegOdds: 1.05,
  ultraShortOddsThreshold: 1.12,
  minCalibratedProbability: 0.5,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.25,
} as const;

export interface SlipRiskRuleConfig {
  id: SlipRiskLevel;
  label: string;
  description: string;
  minCalibratedProbability: number;
  maxUnder60Legs: number;
  maxLegs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRuleConfig> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'Strict High/Medium legs (66%+ model probability) with compact leg counts',
    minCalibratedProbability: 0.66,
    maxUnder60Legs: 0,
    maxLegs: 6,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'High & Medium legs (58%+ model probability) balancing safety and payout',
    minCalibratedProbability: 0.58,
    maxUnder60Legs: 1,
    maxLegs: 10,
  },
  bold: {
    id: 'bold',
    label: 'Bold',
    description: 'Broader leg pool down to 50% probability and up to 16 legs for high targets',
    minCalibratedProbability: 0.5,
    maxUnder60Legs: 4,
    maxLegs: 16,
  },
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.62,
} as const;

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 2_500_000,
} as const;

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.52,
  keepMinProbability: 0.6,
  keepMinLift: 0.02,
  changeMinAltLift: 0.015,
  minHistoryMatches: 5,
  highAbstentionRatio: 0.5,
} as const;

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'bold' || s === 'aggressive' || s === 'high_risk') return 'bold';
  if (s === 'balanced' || s === 'moderate') return 'balanced';
  return 'safe';
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const safeOdds = Number.isFinite(targetOdds) && targetOdds > 1 ? targetOdds : 2;
  // Fair break-even probability ceiling in percent: 100 / targetOdds
  return Math.min(95, Math.max(0.01, (1 / safeOdds) * 100));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  const formattedPct = pct >= 10 ? `${pct.toFixed(1)}%` : pct >= 1 ? `${pct.toFixed(2)}%` : `${pct.toFixed(3)}%`;
  const roundedOdds = Number.isFinite(targetOdds) ? targetOdds.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '2';
  return `At ${roundedOdds}x total odds, fair hit rate cannot exceed ~${formattedPct}`;
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  explicitMaxLegs?: number,
  riskLevel?: SlipRiskLevel | SlipBuildStyle
): number {
  if (typeof explicitMaxLegs === 'number' && Number.isFinite(explicitMaxLegs) && explicitMaxLegs >= 1) {
    return Math.max(
      SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
      Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(explicitMaxLegs))
    );
  }
  const risk = normalizeSlipRiskLevel(riskLevel);
  const riskCap = SLIP_RISK_RULES[risk].maxLegs;
  const odds = Math.max(SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds, Number(targetOdds) || 2);

  let derived: number;
  if (odds <= 2.2) derived = 3;
  else if (odds <= 4.5) derived = 5;
  else if (odds <= 10) derived = 7;
  else if (odds <= 30) derived = 10;
  else if (odds <= 150) derived = 13;
  else if (odds <= 1000) derived = 16;
  else derived = 20;

  return Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.min(derived, riskCap))
  );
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
  rawTier: unknown,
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
  const norm = String(rawTier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 5,
      maxTargetOdds: 100,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 1,
    maxTargetOdds: 10,
    allowedStyles: ['safe', 'balanced'],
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
  rawTier: unknown,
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
  const norm = String(rawTier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 25,
    };
  }
  return {
    tier: norm === 'pro' ? 'pro' : 'free',
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}
