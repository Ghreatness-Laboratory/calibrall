import React, { Suspense } from 'react';
import Link from 'next/link';
import { ArrowRight, ShieldCheck, Activity, Layers, Check } from 'lucide-react';
import { getServerAuthSession } from '@/lib/supabase/serverAuth';
import { queryFootballForwardRecord } from '@/lib/prediction/footballForwardRecord';
import LandingInstallHint from '@/components/pwa/LandingInstallHint';
import HomeCreatorsTeaser from '@/components/creators/HomeCreatorsTeaser';
import { TIER_RULES, formatMonthlyPrice } from '@/lib/tiers';

export const dynamic = 'force-dynamic';

interface HeroPublicRecordStats {
  settledCount: number;
  hitRate: number | null;
  brierScore: number | null;
}

async function getHeroPublicRecordStats(): Promise<HeroPublicRecordStats> {
  try {
    const result = await Promise.race([
      queryFootballForwardRecord({ pageSize: 1 }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (!result?.summary) {
      return { settledCount: 0, hitRate: null, brierScore: null };
    }
    return {
      settledCount: Number.isFinite(result.summary.settledCount) ? result.summary.settledCount : 0,
      hitRate: typeof result.summary.hitRate === 'number' ? result.summary.hitRate : null,
      brierScore: typeof result.summary.brierScore === 'number' ? result.summary.brierScore : null,
    };
  } catch {
    return { settledCount: 0, hitRate: null, brierScore: null };
  }
}

export default async function LandingPage() {
  const [session, recordStats] = await Promise.all([
    getServerAuthSession(),
    getHeroPublicRecordStats(),
  ]);

  const hasEstablishedRecord =
    recordStats.settledCount >= 30 &&
    recordStats.hitRate !== null &&
    recordStats.brierScore !== null;

  const blocks = [
    {
      icon: Activity,
      title: 'How it works',
      body: 'Models read historical results, scoring rates, referees, rest days, and head to head records to output calibrated probabilities.',
    },
    {
      icon: ShieldCheck,
      title: 'Accountability',
      body: 'Every pick is posted and timestamped before kickoff, then settled publicly on the Record page after full time.',
    },
    {
      icon: Layers,
      title: 'Markets covered',
      body: 'Football covers goals, multi goals, corners, cards, both teams to score, half markets, double chance, and handicap. Basketball covers game, team, and 1st half totals.',
    },
  ];

  return (
    <div className="max-w-3xl mx-auto py-4 sm:py-8 space-y-6">
      <div className="space-y-3">
        {/* Hero */}
        <section
          aria-label="Introduction"
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[22px] p-6 sm:p-9 space-y-6"
        >
          <div className="space-y-3">
            <h1 className="font-display text-[32px] sm:text-[42px] font-bold leading-[1.08] tracking-[-0.025em] text-[var(--text)] [text-wrap:balance] max-w-2xl">
              Football predictions with a public record.
            </h1>
            <p className="text-[14.5px] sm:text-[15.5px] leading-[1.6] text-[var(--text-2)] max-w-xl">
              Every pick is timestamped before kickoff and scored after full time, so you can judge the results yourself.
            </p>
          </div>

          <div>
            {session ? (
              <Link
                href={session.entitlements.hasModelAccess ? '/fixtures' : '/pricing?reason=trial_ended'}
                className="w-full sm:w-auto min-h-[46px] px-6 rounded-[12px] bg-[var(--accent-fill)] hover:opacity-95 text-[var(--accent-ink)] font-bold text-[14px] inline-flex items-center justify-center gap-2 transition-opacity touch-press whitespace-nowrap shrink-0"
              >
                <span>{session.entitlements.hasModelAccess ? 'Open fixtures' : 'Choose a plan'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.2} />
              </Link>
            ) : (
              <div className="flex flex-col items-center sm:items-start gap-2">
                <Link
                  href="/signup"
                  className="w-full sm:w-auto min-h-[46px] px-6 rounded-[12px] bg-[var(--accent-fill)] hover:opacity-95 text-[var(--accent-ink)] font-bold text-[14px] inline-flex items-center justify-center gap-2 transition-opacity touch-press whitespace-nowrap shrink-0"
                >
                  <span>Start your 7-day free trial</span>
                  <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                </Link>
                <p className="text-[12px] text-[var(--text-3)]">
                  No card needed
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Public record strip */}
        <section
          aria-label="Public record"
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] px-5 py-4 sm:px-6 sm:py-5"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-[13px] font-semibold text-[var(--text)]">
              Public record
            </h2>
            <Link
              href="/performance"
              className="text-[12.5px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View full record</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
            </Link>
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--line)]">
            {hasEstablishedRecord ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
                <div className="space-y-0.5">
                  <div className="text-[11.5px] text-[var(--text-2)]">Settled picks</div>
                  <div className="font-display text-[22px] font-bold leading-tight text-[var(--text)] tabular-nums">
                    {recordStats.settledCount.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="text-[11.5px] text-[var(--text-2)]">Hit rate</div>
                  <div className="font-display text-[22px] font-bold leading-tight text-[var(--text)] tabular-nums">
                    {(recordStats.hitRate! * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="text-[11.5px] text-[var(--text-2)]">Calibration (Brier score)</div>
                  <div className="font-display text-[22px] font-bold leading-tight text-[var(--text)] tabular-nums">
                    {recordStats.brierScore!.toFixed(3)}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">Lower is better</div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11.5px] text-[var(--text-2)]">Settled picks</div>
                  <div className="font-display text-[22px] font-bold leading-tight text-[var(--text)] tabular-nums">
                    {recordStats.settledCount.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="sm:text-right space-y-0.5">
                  <div className="text-[14px] font-semibold text-[var(--text)]">
                    Record building
                  </div>
                  <div className="text-[12px] text-[var(--text-2)]">
                    Hit rate and calibration publish at 30 settled picks.
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Mobile Add to Home Screen Hint */}
      <LandingInstallHint />

      {/* 3 Core Blocks */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {blocks.map((block) => {
          const Icon = block.icon;
          return (
            <div
              key={block.title}
              className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-2.5"
            >
              <div className="w-9 h-9 rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                <Icon className="w-4 h-4" strokeWidth={2} />
              </div>
              <h2 className="font-display text-[15px] font-semibold text-[var(--text)]">
                {block.title}
              </h2>
              <p className="text-[12.5px] leading-[1.55] text-[var(--text-2)]">
                {block.body}
              </p>
            </div>
          );
        })}
      </section>

      {/* Plans preview from single source of truth */}
      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[20px] p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[17px] font-bold text-[var(--text)]">
              Monthly plans after your trial
            </h2>
            <p className="text-[12.5px] text-[var(--text-2)]">
              Manual 30-day billing in NGN. No unexpected auto-charges.
            </p>
          </div>
          <Link
            href="/pricing"
            className="text-[12.5px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
          >
            <span>See plans</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(['pro', 'premium'] as const).map((tierId) => {
            const rule = TIER_RULES[tierId];
            return (
              <div
                key={tierId}
                className="p-4 rounded-[14px] bg-[var(--surface-2)] border border-[var(--line)] flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-[16px] font-bold text-[var(--text)]">
                      {rule.name}
                    </span>
                    <span className="font-display text-[20px] font-bold text-[var(--accent)] tabular-nums">
                      {formatMonthlyPrice(tierId)}
                    </span>
                  </div>
                  <ul className="space-y-1 text-[12px] text-[var(--text-2)]">
                    {rule.features.slice(0, 3).map((feat) => (
                      <li key={feat} className="flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="text-[var(--text)]">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={session ? '/pricing' : '/signup'}
                  className="min-h-[44px] px-4 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--accent)] text-[12.5px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 transition-colors touch-press"
                >
                  <span>Choose {rule.name}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* Meet the creators */}
      <Suspense
        fallback={
          <div className="h-44 rounded-[20px] bg-[var(--surface)] border border-[var(--line)] animate-pulse" />
        }
      >
        <HomeCreatorsTeaser />
      </Suspense>

      {/* Responsible use & 18+ notice */}
      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[16px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px] text-[var(--text-2)]">
        <p className="font-medium text-[var(--text)]">
          18+ only. Predictions are probabilities, not guarantees. Gamble responsibly.
        </p>
        <div className="flex flex-wrap items-center gap-4 shrink-0 text-[12px]">
          {session && (
            <Link
              href={session.entitlements.hasModelAccess ? '/markets' : '/pricing?reason=trial_ended'}
              className="text-[var(--accent)] hover:underline"
            >
              Markets
            </Link>
          )}
          <Link href="/about" className="text-[var(--accent)] hover:underline">
            About
          </Link>
          <Link href="/company" className="text-[var(--accent)] hover:underline">
            Company
          </Link>
          <Link href="/terms" className="hover:text-[var(--text)]">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-[var(--text)]">
            Privacy
          </Link>
        </div>
      </section>
    </div>
  );
}
