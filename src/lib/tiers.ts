export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const PLAN_PERIOD_DAYS = 30;
export const FREE_PREDICTIONS_PER_LEAGUE = 5;
export const FREE_DAILY_SUMMARY_LIMIT = 5;
export const UPGRADE_TO_SEE_ALL_LABEL = 'Upgrade to see all predictions and reasoning.';

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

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

const PRO_AMOUNT_KOBO = readAmountKoboEnv('PAYSTACK_PRO_AMOUNT_KOBO', 500_000);
const PREMIUM_AMOUNT_KOBO = readAmountKoboEnv('PAYSTACK_PREMIUM_AMOUNT_KOBO', 1_200_000);

export const TIER_RULES: Record<AccountTierId, TierRule> = {
  free: {
    id: 'free',
    name: 'Free',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦0 / month',
    summary: 'Top 5 model picks per league and full public record access.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      `Top ${FREE_PREDICTIONS_PER_LEAGUE} predictions per league`,
      'Full public forward record & calibration charts',
      'Basic match fixture browsing',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    monthlyPriceNgn: Math.round(PRO_AMOUNT_KOBO / 100),
    amountKobo: PRO_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${Math.round(PRO_AMOUNT_KOBO / 100).toLocaleString('en-NG')} / 30 days`,
    summary: 'Full predictions, model drivers, market finder, and daily slip builder.',
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited predictions across all supported leagues',
      'Full model drivers & 2 alternate picks per match',
      'Market Finder with odds comparison & Slip Builder',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    monthlyPriceNgn: Math.round(PREMIUM_AMOUNT_KOBO / 100),
    amountKobo: PREMIUM_AMOUNT_KOBO,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${Math.round(PREMIUM_AMOUNT_KOBO / 100).toLocaleString('en-NG')} / 30 days`,
    summary: 'Everything in Pro plus Slip Scanner, higher targets, and full research tools.',
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro with priority updates',
      'AI Bet Slip Scanner & Stage 2 risk audit',
      'Higher target odds limits & risky slip modes',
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
  const key = String(tier || 'free').toLowerCase() as AccountTierId;
  const rule = TIER_RULES[key] || TIER_RULES.free;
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
  const proPrice = TIER_RULES.pro.monthlyPriceNgn;
  const premPrice = TIER_RULES.premium.monthlyPriceNgn;
  const expMs = tierExpiresAt ? Date.parse(tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) ? Math.max(0, expMs - nowMs) : 0;
  const remainingDays = Math.min(PLAN_PERIOD_DAYS, remainingMs / MS_PER_DAY);
  const remainingWholeDays = Math.ceil(remainingDays);
  const rawCredit = Math.round((remainingDays / PLAN_PERIOD_DAYS) * proPrice);
  const creditNgn = Math.max(0, Math.min(proPrice, rawCredit));
  const chargeNgn = Math.max(100, premPrice - creditNgn);
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();
  return {
    basePriceNgn: premPrice,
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
  severity: 'info' | 'warning' | 'urgent';
  daysRemaining: number;
  title: string;
  message: string;
} {
  if (!input || input.isAdmin) {
    return { show: false, showRenewButton: false, severity: 'info', daysRemaining: 0, title: '', message: '' };
  }
  const tier = String(input.tier || 'free').toLowerCase();
  if (tier !== 'pro' && tier !== 'premium') {
    return { show: false, showRenewButton: false, severity: 'info', daysRemaining: 0, title: '', message: '' };
  }
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  if (!Number.isFinite(expMs)) {
    return { show: false, showRenewButton: false, severity: 'info', daysRemaining: 0, title: '', message: '' };
  }
  const nowMs = input.nowMs ?? Date.now();
  const daysRemaining = Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  if (input.isExpired || input.entitlementStatus === 'expired' || expMs <= nowMs) {
    return {
      show: true,
      showRenewButton: true,
      severity: 'urgent',
      daysRemaining: 0,
      title: 'Plan expired',
      message: `Your ${TIER_RULES[tier as AccountTierId].name} access has ended. Renew to restore full access.`,
    };
  }
  if (daysRemaining <= 5) {
    return {
      show: true,
      showRenewButton: true,
      severity: daysRemaining <= 2 ? 'urgent' : 'warning',
      daysRemaining,
      title: input.cancelAtPeriodEnd ? 'Plan ending soon' : 'Renewal coming up',
      message: `Your ${TIER_RULES[tier as AccountTierId].name} plan ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`,
    };
  }
  return { show: false, showRenewButton: false, severity: 'info', daysRemaining, title: '', message: '' };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  maxPerLeague: number | null;
  showPrices: boolean;
  showBestOdds: boolean;
  showScorecard: boolean;
  showOneLineWhy: boolean;
  showAlternatives: boolean;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | null | undefined,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
    };
  }
  const norm = String(tier || 'free').toLowerCase() as MarketFinderTierId;
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
    };
  }
  if (norm === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: 10,
      showPrices: true,
      showBestOdds: false,
      showScorecard: false,
      showOneLineWhy: true,
      showAlternatives: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: FREE_PREDICTIONS_PER_LEAGUE,
    showPrices: false,
    showBestOdds: false,
    showScorecard: false,
    showOneLineWhy: false,
    showAlternatives: false,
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
  const norm = isAdmin ? 'premium' : (String(tier || 'free').toLowerCase() as AccountTierId);
  if (norm === 'premium') {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin,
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
      dailyBuildLimit: 15,
      maxTargetOdds: 50,
      allowedStyles: ['safe', 'balanced'] as SlipBuildStyle[],
      bestPriceComparison: true,
    };
  }
  return {
    tier: 'free' as AccountTierId,
    isAdmin: false,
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
  const norm = isAdmin ? 'premium' : (String(tier || 'free').toLowerCase() as AccountTierId);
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
    tier: 'free' as AccountTierId,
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
