export type PlanId = 'free' | 'basic' | 'pro' | 'premium';
export type PaidPlanId = 'basic' | 'pro' | 'premium';

export const CURRENCY = 'NGN' as const;
export const NAIRA_SYMBOL = '\u20A6';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const UPGRADE_MIN_CHARGE_NGN = 100;
export const FREE_VISIBLE_DIVISOR = 6;
export const FREE_VISIBLE_MIN = 2;
export const FREE_VISIBLE_MAX = 8;
export const FREE_PLAN_VISIBLE_LIMITS = {
  divisor: FREE_VISIBLE_DIVISOR,
  min: FREE_VISIBLE_MIN,
  max: FREE_VISIBLE_MAX,
} as const;
export const FREE_DAILY_SUMMARY_LIMIT = 5;

/**
 * Single source of truth for the Free plan visible prediction count:
 * clamp(ceil(totalGames / FREE_VISIBLE_DIVISOR), FREE_VISIBLE_MIN, FREE_VISIBLE_MAX).
 * Returns 0 when there are no games in the filtered list.
 */
export function getFreeVisibleCount(totalGames: number): number {
  const n = Math.floor(Number(totalGames));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(
    FREE_VISIBLE_MAX,
    Math.max(FREE_VISIBLE_MIN, Math.ceil(n / FREE_VISIBLE_DIVISOR))
  );
}

export const PLAN_ORDER: PlanId[] = ['free', 'basic', 'pro', 'premium'];
export const PAID_PLAN_ORDER: PaidPlanId[] = ['basic', 'pro', 'premium'];

export interface PlanLimits {
  allFixturesPredictions: boolean;
  fullExplanations: boolean;
  fullRecordDetail: boolean;
  marketFinder: boolean;
  marketFinderSpecials: boolean;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  slipBuilderDailyLimit: number;
  slipScannerDailyLimit: number;
  slipScannerEnabled: boolean;
  marketFinderEnabled: boolean;
  marketFinderDailyLimit: number;
  visibleDivisor: number | null;
  visibleMin: number | null;
  visibleMax: number | null;
}

export interface PlanConfig extends PlanLimits {
  id: PlanId;
  name: string;
  tagline: string;
  badge?: string;
  summary: string;
  highlighted?: boolean;
  periodDays: number;
  monthlyPriceNgn: number;
  amountKobo: number;
  paystackPlanCodeEnv: string | null;
  billingLabel: string;
  features: string[];
}

export function formatNaira(amountNgn: number): string {
  const rounded = Math.round(Number(amountNgn) || 0);
  return `${NAIRA_SYMBOL}${rounded.toLocaleString('en-NG')}`;
}

export function formatPlanPriceLabel(amountNgn: number, periodDays: number = PLAN_PERIOD_DAYS): string {
  if (amountNgn <= 0) return 'Free';
  return `${formatNaira(amountNgn)} / ${periodDays} days`;
}

const PLAN_LIMITS = {
  free: {
    allFixturesPredictions: false,
    fullExplanations: false,
    fullRecordDetail: false,
    marketFinder: false,
    marketFinderSpecials: false,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    slipBuilderDailyLimit: 0,
    slipScannerDailyLimit: 0,
    slipScannerEnabled: false,
    marketFinderEnabled: false,
    marketFinderDailyLimit: 10,
    visibleDivisor: FREE_VISIBLE_DIVISOR,
    visibleMin: FREE_VISIBLE_MIN,
    visibleMax: FREE_VISIBLE_MAX,
  },
  basic: {
    allFixturesPredictions: true,
    fullExplanations: true,
    fullRecordDetail: true,
    marketFinder: true,
    marketFinderSpecials: false,
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    slipBuilderDailyLimit: 3,
    slipScannerDailyLimit: 2,
    slipScannerEnabled: true,
    marketFinderEnabled: true,
    marketFinderDailyLimit: 50,
    visibleDivisor: null,
    visibleMin: null,
    visibleMax: null,
  },
  pro: {
    allFixturesPredictions: true,
    fullExplanations: true,
    fullRecordDetail: true,
    marketFinder: true,
    marketFinderSpecials: true,
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    slipBuilderDailyLimit: 15,
    slipScannerDailyLimit: 10,
    slipScannerEnabled: true,
    marketFinderEnabled: true,
    marketFinderDailyLimit: 200,
    visibleDivisor: null,
    visibleMin: null,
    visibleMax: null,
  },
  premium: {
    allFixturesPredictions: true,
    fullExplanations: true,
    fullRecordDetail: true,
    marketFinder: true,
    marketFinderSpecials: true,
    dailySummaryLimit: null,
    alternatePicksVisible: 10,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    slipBuilderDailyLimit: 50,
    slipScannerDailyLimit: 30,
    slipScannerEnabled: true,
    marketFinderEnabled: true,
    marketFinderDailyLimit: 1000,
    visibleDivisor: null,
    visibleMin: null,
    visibleMax: null,
  },
} as const satisfies Record<PlanId, PlanLimits>;

/**
 * SINGLE SOURCE OF TRUTH for Calibrall plans, prices (kobo), billing period,
 * Paystack mappings, and feature limits.
 * Final prices: Free = 0, Basic = 500 NGN (50000 kobo), Pro = 1500 NGN (150000 kobo),
 * Premium = 4500 NGN (450000 kobo) per 30 days.
 */
export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'Core record & top confidence picks',
    summary: `Top ${FREE_VISIBLE_MIN}–${FREE_VISIBLE_MAX} predictions per filtered slate by confidence and full public record.`,
    periodDays: 0,
    monthlyPriceNgn: 0,
    amountKobo: 0,
    paystackPlanCodeEnv: null,
    billingLabel: formatPlanPriceLabel(0, 0),
    features: [
      `Top ${FREE_VISIBLE_MIN}–${FREE_VISIBLE_MAX} predictions per filtered list (1 per ${FREE_VISIBLE_DIVISOR} games) by confidence`,
      'Full public track record & settlement ledger',
      'Basic fixture schedule and team profiles',
    ],
    ...PLAN_LIMITS.free,
  },
  basic: {
    id: 'basic',
    name: 'Basic',
    tagline: 'Full slate access across leagues',
    summary: 'All fixtures unlocked with full model explanations and daily slip builds.',
    periodDays: PLAN_PERIOD_DAYS,
    monthlyPriceNgn: 500,
    amountKobo: 50000,
    paystackPlanCodeEnv: 'PAYSTACK_BASIC_PLAN_CODE',
    billingLabel: formatPlanPriceLabel(500, PLAN_PERIOD_DAYS),
    features: [
      'All fixtures and predictions unlocked',
      'Full model explanations and drivers',
      `Daily Slip Builder (${PLAN_LIMITS.basic.slipBuilderDailyLimit}/day) & Scanner (${PLAN_LIMITS.basic.slipScannerDailyLimit}/day)`,
    ],
    ...PLAN_LIMITS.basic,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Multi-market tools and slip workflows',
    badge: 'Popular',
    summary: 'Market Finder, Correct Score analytics, Slip Builder, and Slip Scanner.',
    highlighted: true,
    periodDays: PLAN_PERIOD_DAYS,
    monthlyPriceNgn: 1500,
    amountKobo: 150000,
    paystackPlanCodeEnv: 'PAYSTACK_PRO_PLAN_CODE',
    billingLabel: formatPlanPriceLabel(1500, PLAN_PERIOD_DAYS),
    features: [
      'Everything in Basic across football & basketball',
      'Market Finder & Correct Score analytics',
      `Slip Builder (${PLAN_LIMITS.pro.slipBuilderDailyLimit}/day) & Slip Scanner (${PLAN_LIMITS.pro.slipScannerDailyLimit}/day)`,
    ],
    ...PLAN_LIMITS.pro,
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    tagline: 'Full research suite with highest limits',
    badge: 'Full Suite',
    summary: 'Highest daily limits across Market Finder, Slip Builder, and Slip Scanner.',
    periodDays: PLAN_PERIOD_DAYS,
    monthlyPriceNgn: 4500,
    amountKobo: 450000,
    paystackPlanCodeEnv: 'PAYSTACK_PREMIUM_PLAN_CODE',
    billingLabel: formatPlanPriceLabel(4500, PLAN_PERIOD_DAYS),
    features: [
      'Everything in Pro with priority limits',
      'Expanded Market Finder & deep factor audits',
      `Slip Builder (${PLAN_LIMITS.premium.slipBuilderDailyLimit}/day) & Slip Scanner (${PLAN_LIMITS.premium.slipScannerDailyLimit}/day)`,
    ],
    ...PLAN_LIMITS.premium,
  },
};

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return value === 'basic' || value === 'pro' || value === 'premium';
}

export function getPlanRank(plan: PlanId | string | null | undefined): number {
  const raw = String(plan || 'free').toLowerCase();
  if (raw === 'premium') return 3;
  if (raw === 'pro') return 2;
  if (raw === 'basic') return 1;
  return 0;
}

export function formatMonthlyPrice(planId: PlanId): string {
  const plan = PLANS[planId];
  return formatPlanPriceLabel(plan?.monthlyPriceNgn ?? 0, plan?.periodDays ?? PLAN_PERIOD_DAYS);
}

export function getPaystackPlanCode(planId: PaidPlanId): string | null {
  const envKey = PLANS[planId].paystackPlanCodeEnv;
  if (!envKey) return null;
  const val = process.env[envKey]?.trim();
  return val || null;
}

export function resolvePlanByExactAmountKobo(amountKobo: number | null | undefined): PaidPlanId | null {
  const amt = Number(amountKobo);
  if (!Number.isFinite(amt) || amt <= 0) return null;
  for (const planId of PAID_PLAN_ORDER) {
    if (PLANS[planId].amountKobo === amt) {
      return planId;
    }
  }
  return null;
}

/**
 * Strictly maps a Paystack plan code, exact NGN kobo amount, or metadata plan label to a PaidPlanId.
 * Rejects (returns null) any unrecognized plan code or non-matching amount so arbitrary amounts
 * can never activate or escalate a subscription.
 */
export function resolvePlanFromPaystack(input: {
  planCode?: string | null;
  planRaw?: string | null;
  amountKobo?: number | null;
}): PaidPlanId | null {
  const code = String(input.planCode || '').trim();
  if (code) {
    for (const planId of PAID_PLAN_ORDER) {
      const configuredCode = getPaystackPlanCode(planId);
      if (configuredCode && code === configuredCode) {
        return planId;
      }
    }
  }

  const hasAmount = input.amountKobo !== undefined && input.amountKobo !== null && Number(input.amountKobo) > 0;
  if (hasAmount) {
    const byAmount = resolvePlanByExactAmountKobo(input.amountKobo);
    if (!byAmount) return null;
    const raw = String(input.planRaw || '').trim().toLowerCase();
    if (raw && isPaidPlanId(raw) && raw !== byAmount) {
      return null;
    }
    return byAmount;
  }

  const raw = String(input.planRaw || '').trim().toLowerCase();
  if (isPaidPlanId(raw)) {
    return raw;
  }

  return null;
}

export const ADMIN_OVERRIDE_RULE = {
  label: 'Admin override',
  effectiveTier: 'premium' as PlanId,
  neverExpires: true,
  description: 'Admin accounts automatically receive full access without billing.',
};
