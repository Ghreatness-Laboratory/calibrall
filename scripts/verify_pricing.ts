import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PAID_PLAN_ORDER,
  PLAN_ORDER,
  PLAN_PERIOD_DAYS,
  PLANS,
  resolvePlanFromPaystack,
  type PaidPlanId,
} from '../src/config/plans';
import { TIER_RULES } from '../src/lib/tiers';

const EXPECTED_KOBO: Record<(typeof PLAN_ORDER)[number], number> = {
  free: 0,
  basic: 50000,
  pro: 150000,
  premium: 450000,
};

const REQUIRED_POLICY_LINE =
  'Pricing is fixed in src/config/plans.ts. Never change prices, limits or plan names unless the owner asks in this chat. Never re-create billing files from memory.';

function fail(msg: string): never {
  console.error(`[pricing-verify] FAIL: ${msg}`);
  process.exit(1);
}

// 1. Canonical prices & TIER_RULES parity
for (const planId of PLAN_ORDER) {
  const plan = PLANS[planId];
  const tierRule = TIER_RULES[planId];
  assert.ok(plan, `Missing plan ${planId} in src/config/plans.ts`);
  assert.equal(plan.amountKobo, EXPECTED_KOBO[planId], `${planId} amountKobo drift`);
  assert.equal(plan.monthlyPriceNgn * 100, plan.amountKobo, `${planId} NGN/kobo mismatch`);
  assert.equal(tierRule.amountKobo, plan.amountKobo, `TIER_RULES.${planId} amountKobo drift`);
  assert.equal(tierRule.monthlyPriceNgn, plan.monthlyPriceNgn, `TIER_RULES.${planId} NGN drift`);
  assert.equal(tierRule.name, plan.name, `TIER_RULES.${planId} name drift`);
  assert.equal(tierRule.billingLabel, plan.billingLabel, `TIER_RULES.${planId} billingLabel drift`);
}

// 2. Paystack mapping completeness and uniqueness
const seenAmounts = new Set<number>();
const seenEnvKeys = new Set<string>();
for (const paidId of PAID_PLAN_ORDER) {
  const plan = PLANS[paidId];
  assert.ok(plan.amountKobo > 0, `${paidId} must have positive amountKobo`);
  assert.equal(plan.periodDays, PLAN_PERIOD_DAYS, `${paidId} must use PLAN_PERIOD_DAYS`);
  assert.ok(plan.paystackPlanCodeEnv && plan.paystackPlanCodeEnv.trim().length > 0, `${paidId} missing paystackPlanCodeEnv`);
  assert.ok(!seenAmounts.has(plan.amountKobo), `Duplicate amountKobo for ${paidId}`);
  assert.ok(!seenEnvKeys.has(plan.paystackPlanCodeEnv), `Duplicate paystackPlanCodeEnv for ${paidId}`);
  seenAmounts.add(plan.amountKobo);
  seenEnvKeys.add(plan.paystackPlanCodeEnv);
}

// 3. Strict webhook/verify plan resolution rejects unmatched amounts
const exactCases: Array<[number, PaidPlanId]> = [
  [50000, 'basic'],
  [150000, 'pro'],
  [450000, 'premium'],
];
for (const [amountKobo, expectedPlan] of exactCases) {
  assert.equal(
    resolvePlanFromPaystack({ amountKobo }),
    expectedPlan,
    `Expected exact ${amountKobo} kobo to map to ${expectedPlan}`
  );
}

const invalidAmounts = [1, 100, 49999, 50001, 100000, 300000, 500000, 750000, 1500000];
for (const badAmount of invalidAmounts) {
  assert.equal(
    resolvePlanFromPaystack({ amountKobo: badAmount }),
    null,
    `Expected non-matching amount ${badAmount} kobo to be rejected (null)`
  );
}

assert.equal(
  resolvePlanFromPaystack({ planRaw: 'basic', amountKobo: 150000 }),
  null,
  'Expected mismatched planRaw + amountKobo to be rejected (null)'
);

// 4. Scan repo source files for hardcoded Naira amounts or stale plan prices outside src/config/plans.ts
const ROOT = process.cwd();
const SCAN_DIRS = ['src', 'scripts'];
const IGNORED_FILES = new Set([
  path.join('src', 'config', 'plans.ts'),
  path.join('scripts', 'verify_pricing.ts'),
]);

const FORBIDDEN_PATTERNS: Array<{ label: string; regex: RegExp; ignoreLine?: RegExp }> = [
  { label: 'raw naira symbol with digits', regex: /(?:\u20A6|\\u20A6)\s*[\d{]/ },
  { label: 'raw naira symbol literal', regex: /\u20A6/ },
  { label: 'stale plan price 3,000', regex: /\b3,000\b/ },
  { label: 'stale plan price 7,500', regex: /\b7,500\b/ },
  { label: 'stale plan price 15,000', regex: /\b15,000\b/ },
  { label: 'stale plan price 5,000', regex: /\b5,000\b/ },
  {
    label: 'hard-coded 12,000 price',
    regex: /\b12,000\b/,
    ignoreLine: /character maximum/i,
  },
  { label: 'stale plan kobo 300000', regex: /\b300000\b/ },
  { label: 'stale plan kobo 750000', regex: /\b750000\b/ },
  { label: 'stale plan kobo 1500000', regex: /\b1500000\b/ },
];

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'tests') continue;
      walkFiles(full, out);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const violations: string[] = [];
for (const scanDir of SCAN_DIRS) {
  for (const absPath of walkFiles(path.join(ROOT, scanDir))) {
    const relPath = path.relative(ROOT, absPath);
    if (IGNORED_FILES.has(relPath)) continue;
    const lines = fs.readFileSync(absPath, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(line)) {
          if (rule.ignoreLine && rule.ignoreLine.test(line)) continue;
          violations.push(`${relPath}:${idx + 1} (${rule.label}): ${line.trim()}`);
        }
      }
    });
  }
}

if (violations.length > 0) {
  fail(`Hard-coded price/naira literals found outside src/config/plans.ts:\n${violations.join('\n')}`);
}

// 5. Verify README.md and AGENTS.md carry the verbatim pricing lock policy
for (const docFile of ['README.md', 'AGENTS.md']) {
  const full = path.join(ROOT, docFile);
  if (!fs.existsSync(full)) fail(`${docFile} is missing`);
  const content = fs.readFileSync(full, 'utf8');
  if (!content.includes(REQUIRED_POLICY_LINE)) {
    fail(`${docFile} is missing required pricing policy sentence`);
  }
}

console.log('[pricing-verify] OK: plans.ts, Paystack strict mapping, zero drift literals, and docs policy verified.');
