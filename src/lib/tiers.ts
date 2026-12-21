export type AccountTierId = 'free' | 'basic' | 'pro' | 'premium';
export type PaidPlanId = 'basic' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId;
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const PLAN_PERIOD_DAYS = 30;
export const FREE_PREDICTIONS_PER_LEAGUE = 5;
export const FREE_DAILY_SUMMARY_LIMIT = 5;
export const UPGRADE_TO_SEE_ALL_LABEL = 'Upgrade to Basic to see this pick';

export const TIER_ORDER: AccountTierId[] = ['free', 'basic', 'pro', 'premium'];
export const PAID_TIER_ORDER: PaidPlanId[] = ['basic', 'pro', 'premium'];

export type PlanFeatureKey =
  | 'publicRecord'
  | 'allFixturesPredictions'
  | 'savedPicks'
  | 'marketFinder'
  | 'marketFinderSpecials'
  | 'slipBuilder'
  | 'dailyBest'
  | 'slipScanner'
  | 'experimentalMarkets'
  | 'fullRecordDetail';

export interface PlanFeatureFlags {
  publicRecord: boolean;
  allFixturesPredictions: boolean;
  savedPicks: boolean;
  marketFinder: boolean;
  marketFinderSpecials: boolean; // Draw, correct score, any team 2+
  slipBuilder: boolean;
  dailyBest: boolean;
  slipScanner: boolean;
  experimentalMarkets: boolean;
  fullRecordDetail: boolean;
}

/**
 * Single centralized plan -> feature matrix enforced by server routes, server components, and UI.
 */
export const PLAN_FEATURES: Record<AccountTierId, PlanFeatureFlags> = {
  free: {
    publicRecord: true,
    allFixturesPredictions: false,
    savedPicks: false,
    marketFinder: false,
    marketFinderSpecials: false,
    slipBuilder: false,
    dailyBest: false,
    slipScanner: false,
    experimentalMarkets: false,
    fullRecordDetail: false,
  },
  basic: {
    publicRecord: true,
    allFixturesPredictions: true,
    savedPicks: true,
    marketFinder: false,
    marketFinderSpecials: false,
    slipBuilder: false,
    dailyBest: false,
    slipScanner: false,
    experimentalMarkets: false,
    fullRecordDetail: false,
  },
  pro: {
    publicRecord: true,
    allFixturesPredictions: true,
    savedPicks: true,
    marketFinder: true,
    marketFinderSpecials: true,
    slipBuilder: true,
    dailyBest: true,
    slipScanner: true,
    experimentalMarkets: false,
    fullRecordDetail: false,
  },
  premium: {
    publicRecord: true,
    allFixturesPredictions: true,
    savedPicks: true,
    marketFinder: true,
    marketFinderSpecials: true,
    slipBuilder: true,
    dailyBest: true,
    slipScanner: true,
    experimentalMarkets: true,
    fullRecordDetail: true,
  },
};

export function normalizeAccountTier(raw: unknown): AccountTierId {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'premium') return 'premium';
  if (s === 'pro') return 'pro';
  if (s === 'basic') return 'basic';
  return 'free';
}

export function isPaidPlanId(raw: unknown): raw is PaidPlanId {
  const s = String(raw || '').trim().toLowerCase();
  return s === 'basic' || s === 'pro' || s === 'premium';
}

export function getTierRank(tier: AccountTierId | string | null | undefined): number {
  const norm = normalizeAccountTier(tier);
  return TIER_ORDER.indexOf(norm);
}

export function hasPlanFeature(
  tier: AccountTierId | string | null | undefined,
  feature: PlanFeatureKey,
  isAdmin: boolean = false
): boolean {
  if (isAdmin) return true;
  const norm = normalizeAccountTier(tier);
  return Boolean(PLAN_FEATURES[norm][feature]);
}

export function getRequiredPlanForFeature(feature: PlanFeatureKey): AccountTierId {
  for (const tier of TIER_ORDER) {
    if (PLAN_FEATURES[tier][feature]) return tier;
  }
  return 'premium';
}

export function getRequiredPlanLabel(feature: PlanFeatureKey): string {
  const req = getRequiredPlanForFeature(feature);
  return TIER_RULES[req].name;
}

export interface TierRule {
  id: AccountTierId;
  name: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  billingLabel: string;
  summary: string;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  badge?: string;
  features: string[];
}

function readAmountKoboEnv(envName: string, fallbackKobo: number): number {
  const raw = Number(process.env[envName]);
  return Number.isFinite(raw) && raw >= 10_000 ? Math.round(raw) : fallbackKobo;
}

const BASIC_AMOUNT_KOBO = readAmountKoboEnv('PAYSTACK_BASIC_AMOUNT_KOBO', 50_000);
const PRO_AMOUNT_KOBO = readAmountKoboEnv('PAYSTACK_PRO_AMOUNT_KOBO', 150_000);
const PREMIUM_AMOUNT_KOBO = readAmountKoboEnv('PAYSTACK_PREMIUM_AMOUNT_KOBO', 450_000);

export const TIER_RULES: Record<AccountTierId, TierRule> = {
  free: {
    id: 'free',
    name: 'Free',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦0 / month',
    summary: 'Top 5 model picks per league and the public forward record.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    badge: 'Starter',
    features: [
      `Fixtures: top ${FREE_PREDICTIONS_PER_LEAGUE} predictions per league`,
      'Locked rows shown for remaining matches',
      'Public record visible',
    ],
  },
  basic: {
    id: 'basic',
    name: 'Basic',
    monthlyPriceNgn: Math.round(BASIC_AMOUNT_KOBO / 100),
    amountKobo: BASIC_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${Math.round(BASIC_AMOUNT_KOBO / 100).toLocaleString('en-NG')} / month`,
    summary: 'Every Fixtures prediction unlocked plus saved picks.',
    dailySummaryLimit: null,
    alternatePicksVisible: 1,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    badge: 'Fixtures',
    features: [
      'All Fixtures predictions across every league',
      'Saved picks across sessions',
      'Public record visible',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    monthlyPriceNgn: Math.round(PRO_AMOUNT_KOBO / 100),
    amountKobo: PRO_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${Math.round(PRO_AMOUNT_KOBO / 100).toLocaleString('en-NG')} / month`,
    summary: 'Market Finder, Slip Builder with Daily best, and Scan a slip.',
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    badge: 'Most popular',
    features: [
      'Everything in Basic',
      'Market Finder (draw, correct score, any team 2+)',
      'Slip Builder with Daily best',
      'Scan a slip (5 scans / day)',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    monthlyPriceNgn: Math.round(PREMIUM_AMOUNT_KOBO / 100),
    amountKobo: PREMIUM_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${Math.round(PREMIUM_AMOUNT_KOBO / 100).toLocaleString('en-NG')} / month`,
    summary: 'Full access including experimental markets and full record detail.',
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    badge: 'Full research',
    features: [
      'Everything in Pro',
      'Experimental markets access',
      'Full record detail & settlement breakdowns',
      'Higher Slip Scanner limit (25 scans / day)',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Administrator accounts always receive full Premium access without expiry.',
};

export function formatNaira(amountNgn: number): string {
  const value = Number.isFinite(amountNgn) ? Math.round(amountNgn) : 0;
  return `₦${value.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: AccountTierId | string | null | undefined): string {
  const key = normalizeAccountTier(tier);
  const rule = TIER_RULES[key];
  if (rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)}/mo`;
}

export interface UpgradeQuote {
  basePriceNgn: number;
  chargeNgn: number;
  chargeKobo: number;
  amountNgn: number;
  amountKobo: number;
  creditNgn: number;
  remainingDays: number;
  remainingWholeDays: number;
  newExpiryIso: string;
}

export function calculatePlanUpgradeQuote(input: {
  currentTier: AccountTierId;
  targetTier: PaidPlanId;
  tierExpiresAt?: string | null;
  nowMs?: number;
}): UpgradeQuote {
  const nowMs = input.nowMs ?? Date.now();
  const currentPrice = TIER_RULES[input.currentTier]?.monthlyPriceNgn ?? 0;
  const targetPrice = TIER_RULES[input.targetTier].monthlyPriceNgn;
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) ? Math.max(0, expMs - nowMs) : 0;
  const remainingDays = Math.min(PLAN_PERIOD_DAYS, remainingMs / MS_PER_DAY);
  const remainingWholeDays = Math.ceil(remainingDays);
  const rawCredit = currentPrice > 0 ? Math.round((remainingDays / PLAN_PERIOD_DAYS) * currentPrice) : 0;
  const creditNgn = Math.max(0, Math.min(currentPrice, rawCredit));
  const chargeNgn = Math.max(100, targetPrice - creditNgn);
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();
  return {
    basePriceNgn: targetPrice,
    chargeNgn,
    chargeKobo: chargeNgn * 100,
    amountNgn: chargeNgn,
    amountKobo: chargeNgn * 100,
    creditNgn,
    remainingDays,
    remainingWholeDays,
    newExpiryIso,
  };
}

export function calculateProToPremiumUpgradeQuote(
  input:
    | { tierExpiresAt?: string | null; nowMs?: number }
    | string
    | null
    | undefined,
  legacyNowMs?: number
): UpgradeQuote {
  const tierExpiresAt: string | null =
    typeof input === 'string'
      ? input
      : input && typeof input === 'object'
        ? input.tierExpiresAt ?? null
        : null;
  const nowMs =
    input && typeof input === 'object'
      ? input.nowMs ?? Date.now()
      : legacyNowMs ?? Date.now();
  return calculatePlanUpgradeQuote({
    currentTier: 'pro',
    targetTier: 'premium',
    tierExpiresAt,
    nowMs,
  });
}

export function getPaidRenewalBannerState(input: {
  tier?: string | null;
  tierExpiresAt?: string | null;
  entitlementStatus?: string | null;
  isExpired?: boolean;
  isAdmin?: boolean;
  cancelAtPeriodEnd?: boolean;
  nowMs?: number;
}): {
  show: boolean;
  showRenewButton: boolean;
  showRenewalBanner: boolean;
  tone: 'amber' | 'red';
  label: string;
  severity: 'info' | 'warning' | 'urgent';
  daysRemaining: number;
  title: string;
  message: string;
} {
  const empty = {
    show: false,
    showRenewButton: false,
    showRenewalBanner: false,
    tone: 'amber' as const,
    label: '',
    severity: 'info' as const,
    daysRemaining: 0,
    title: '',
    message: '',
  };
  if (!input || input.isAdmin) return empty;
  const tier = normalizeAccountTier(input.tier);
  if (!isPaidPlanId(tier)) return empty;
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  if (!Number.isFinite(expMs)) return empty;
  const nowMs = input.nowMs ?? Date.now();
  const daysRemaining = Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  const planName = TIER_RULES[tier].name;

  if (input.isExpired || input.entitlementStatus === 'expired' || expMs <= nowMs) {
    const message = `Your ${planName} access has ended. Renew to restore access.`;
    return {
      show: true,
      showRenewButton: true,
      showRenewalBanner: true,
      tone: 'red',
      label: message,
      severity: 'urgent',
      daysRemaining: 0,
      title: 'Plan expired',
      message,
    };
  }
  if (daysRemaining <= 5) {
    const message = `Your ${planName} plan ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`;
    const isUrgent = daysRemaining <= 2;
    return {
      show: true,
      showRenewButton: true,
      showRenewalBanner: true,
      tone: isUrgent ? 'red' : 'amber',
      label: message,
      severity: isUrgent ? 'urgent' : 'warning',
      daysRemaining,
      title: input.cancelAtPeriodEnd ? 'Plan ending soon' : 'Renewal coming up',
      message,
    };
  }
  return empty;
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  enabled: boolean;
  maxPerLeague: number | null;
  showPrices: boolean;
  showBestOdds: boolean;
  showScorecard: boolean;
  showOneLineWhy: boolean;
  showAlternatives: boolean;
  showExperimental: boolean;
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
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
      showExperimental: true,
    };
  }
  const norm = normalizeAccountTier(tier);
  const enabled = hasPlanFeature(norm, 'marketFinder', false);
  const showExperimental = hasPlanFeature(norm, 'experimentalMarkets', false);
  if (enabled) {
    return {
      tier: norm,
      isAdmin: false,
      enabled: true,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
      showExperimental,
    };
  }
  return {
    tier: norm,
    isAdmin: false,
    enabled: false,
    maxPerLeague: 0,
    showPrices: false,
    showBestOdds: false,
    showScorecard: false,
    showOneLineWhy: false,
    showAlternatives: false,
    showExperimental: false,
  };
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.5,
  maxTargetOdds: 500,
  minLegs: 2,
  maxLegs: 12,
  maxSameLeagueLegs: 4,
  minLegOdds: 1.05,
  minCalibratedProbability: 0.45,
  ultraShortOddsThreshold: 1.15,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.25,
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.42,
  maxCalibratedProbability: 0.65,
  maxAddedBoldLegs: 2,
};

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    label: string;
    description: string;
    minCalibratedProbability: number;
    maxLegs: number;
    maxUnder60Legs: number;
  }
> = {
  safe: {
    label: 'Safe',
    description: 'Higher-probability legs prioritized for steadier hit rate.',
    minCalibratedProbability: 0.62,
    maxLegs: 6,
    maxUnder60Legs: 0,
  },
  balanced: {
    label: 'Balanced',
    description: 'Mix of probability and price across independent matches.',
    minCalibratedProbability: 0.54,
    maxLegs: 8,
    maxUnder60Legs: 2,
  },
  bold: {
    label: 'Bold',
    description: 'Longer-priced selections with lower hit rate and higher variance.',
    minCalibratedProbability: 0.45,
    maxLegs: 10,
    maxUnder60Legs: 4,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || 'safe').trim().toLowerCase();
  if (s === 'low' || s === 'conservative' || s === 'safe' || s === 'safest' || s === 'lower') {
    return 'safe';
  }
  if (s === 'risky' || s === 'bold' || s === 'high' || s === 'aggressive') {
    return 'bold';
  }
  if (s === 'balanced') return 'balanced';
  return 'safe';
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin: boolean = false
) {
  const norm = isAdmin ? 'premium' : normalizeAccountTier(tier);
  if (norm === 'premium') {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin,
      enabled: true,
      dailyBestEnabled: true,
      dailyBuildLimit: 50,
      maxTargetOdds: 500,
      allowedStyles: ['safe', 'balanced', 'bold'] as SlipBuildStyle[],
      bestPriceComparison: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro' as AccountTierId,
      isAdmin: false,
      enabled: true,
      dailyBestEnabled: true,
      dailyBuildLimit: 15,
      maxTargetOdds: 50,
      allowedStyles: ['safe', 'balanced'] as SlipBuildStyle[],
      bestPriceComparison: true,
    };
  }
  return {
    tier: norm,
    isAdmin: false,
    enabled: false,
    dailyBestEnabled: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 0,
    allowedStyles: [] as SlipBuildStyle[],
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 8 * 1024 * 1024,
  maxImageBytesServer: 10 * 1024 * 1024,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minHistoryMatches: 6,
  staleMaxDays: 14,
  minProbability: 0.5,
  keepMinProbability: 0.58,
  keepMinLift: 0.01,
  changeMinAltLift: 0.03,
  highAbstentionRatio: 0.5,
};

export function getSlipScannerTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin: boolean = false
) {
  const norm = isAdmin ? 'premium' : normalizeAccountTier(tier);
  if (norm === 'premium') {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin,
      enabled: true,
      dailyScanLimit: 25,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro' as AccountTierId,
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 5,
    };
  }
  return {
    tier: norm,
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const safe = Number.isFinite(targetOdds) && targetOdds > 1 ? targetOdds : 2;
  const pct = (1 / safe) * 100;
  return Math.max(0.1, Math.min(99.9, pct));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  return `${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  explicitMax?: number,
  riskLevel: SlipRiskLevel = 'balanced'
): number {
  if (typeof explicitMax === 'number' && Number.isFinite(explicitMax) && explicitMax > 0) {
    return Math.max(
      SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
      Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(explicitMax))
    );
  }
  const safe = Math.max(1.5, Number(targetOdds) || 2);
  const perLeg = riskLevel === 'safe' ? 1.35 : riskLevel === 'bold' ? 1.75 : 1.5;
  const est = Math.ceil(Math.log(safe) / Math.log(perLeg)) + 1;
  return Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, est)
  );
}
