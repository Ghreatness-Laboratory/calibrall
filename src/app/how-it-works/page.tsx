import React from 'react';
import Link from 'next/link';
import { Activity, ShieldCheck, Layers, Heart, ArrowRight } from 'lucide-react';

export const metadata = {
  title: 'How it works | Calibrall',
  description:
    'Learn how Calibrall builds calibrated football and basketball probabilities, locks every call before kickoff, and grades outcomes publicly.',
};

export default function HowItWorksPage() {
  return (
    <div className="max-w-3xl mx-auto py-4 space-y-5 text-[13px] leading-[1.6] text-[var(--text-2)]">
      <header className="space-y-1.5 pb-3 border-b border-[var(--line)]">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)] block">
          How it works
        </span>
        <h1 className="font-display text-[26px] font-bold leading-[1.15] tracking-[-0.02em] text-[var(--text)]">
          Calibrated probabilities, tracked on record.
        </h1>
        <p className="text-[13px] text-[var(--text-2)]">
          Calibrall turns historical match data, team scoring rates, lineups, and bookmaker benchmarks into calibrated football and basketball probabilities.
        </p>
      </header>

      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-2">
        <h2 className="font-display text-[15px] font-semibold text-[var(--text)] flex items-center gap-2">
          <Activity className="w-4 h-4 text-[var(--accent)]" />
          <span>1. Statistical modeling &amp; calibration</span>
        </h2>
        <p>
          Football fixtures run through bivariate Poisson and Dixon Coles goal distributions, corner count models, and referee card baselines. Basketball matchups model pace and scoring variance across full game, team, and first half totals.
        </p>
      </section>

      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-2">
        <h2 className="font-display text-[15px] font-semibold text-[var(--text)] flex items-center gap-2">
          <Layers className="w-4 h-4 text-[var(--accent)]" />
          <span>2. Market price benchmark vs model view</span>
        </h2>
        <p>
          When fresh stored bookmaker odds are available, Calibrall strips the bookmaker margin to show the implied probability alongside our calibrated model figure. Picks without fresh prices are clearly marked as model estimates.
        </p>
      </section>

      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-2">
        <h2 className="font-display text-[15px] font-semibold text-[var(--text)] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
          <span>3. Pre kickoff ledger &amp; settlement</span>
        </h2>
        <p>
          Headline calls are stored with a fingerprint before kickoff and settled automatically from official final scores. Every Brier score, log loss, and hit rate stays on the Record page.
        </p>
      </section>

      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-2.5">
        <h2 className="font-display text-[15px] font-semibold text-[var(--text)] flex items-center gap-2">
          <Heart className="w-4 h-4 text-[var(--accent)]" />
          <span>Independent &amp; community supported</span>
        </h2>
        <p>
          Calibrall is free to start with a 7 day trial. If our research workspace helped you, you can make a voluntary contribution to support the team.
        </p>
        <div className="pt-1">
          <Link
            href="/support"
            className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[var(--text)] font-semibold text-[13px] inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Support Calibrall</span>
            <ArrowRight className="w-4 h-4 text-[var(--accent)]" />
          </Link>
        </div>
      </section>

      <p className="text-[11.5px] text-[var(--text-3)] px-1">
        18+ only. Predictions are probabilities, not guarantees. Calibrall does not accept bets or act as a bookmaker.
      </p>
    </div>
  );
}
