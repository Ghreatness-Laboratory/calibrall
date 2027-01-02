import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight } from 'lucide-react';

export default function Footer() {
  return (
    <footer
      data-testid="site-footer"
      className="w-full mt-8 border-t border-[var(--line)] bg-[var(--surface)]/70 pb-[calc(94px+env(safe-area-inset-bottom,0px))] md:pb-10"
    >
      <div className="max-w-[430px] md:max-w-4xl lg:max-w-7xl mx-auto px-4 pt-6 sm:pt-8 space-y-5">
        {/* Thin lime rule at the top-left edge */}
        <div className="w-12 h-[2px] rounded-full bg-[var(--accent-fill)]" aria-hidden="true" />

        {/* Brand row: 52px rounded logo tile + small caps + Ghreatness Labs */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-[52px] h-[52px] min-w-[52px] min-h-[52px] rounded-[12px] bg-white border border-[var(--line)] overflow-hidden flex items-center justify-center shrink-0">
            <Image
              src="/assets/aistudio/ghT_b7301fca.jpeg"
              alt="Ghreatness Labs logo"
              width={52}
              height={52}
              className="w-full h-full object-contain p-1"
            />
          </div>
          <div className="min-w-0">
            <span className="block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-3)] leading-tight">
              A product of
            </span>
            <span className="block font-display text-[17px] sm:text-[18px] font-bold text-[var(--text)] leading-tight mt-0.5">
              Ghreatness Labs
            </span>
          </div>
        </div>

        {/* One sentence + text link About the company */}
        <div className="space-y-2 max-w-2xl">
          <p className="text-[13px] leading-[1.6] text-[var(--text-2)]">
            A Nigerian technology company. We build and operate software products and provide IT services to businesses.
          </p>
          <Link
            href="/creators"
            className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--accent)] hover:underline"
          >
            <span>About the company</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          </Link>
        </div>

        {/* Links row */}
        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] font-medium text-[var(--text-2)]"
        >
          <Link href="/about" className="hover:text-[var(--text)] transition-colors">
            About
          </Link>
          <Link href="/creators" className="hover:text-[var(--text)] transition-colors">
            Company
          </Link>
          <Link href="/community" className="hover:text-[var(--text)] transition-colors">
            Community
          </Link>
          <Link href="/support" className="hover:text-[var(--text)] transition-colors">
            Support
          </Link>
          <Link href="/terms" className="hover:text-[var(--text)] transition-colors">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-[var(--text)] transition-colors">
            Privacy
          </Link>
        </nav>

        {/* Data sources & legal line */}
        <div className="pt-4 border-t border-[var(--line)] space-y-2 text-[11.5px] text-[var(--text-3)] leading-relaxed">
          <p>
            <span className="font-semibold text-[var(--text-2)]">Data sources:</span>{' '}
            Basketball data: hoopR / sportsdataverse (CC BY 4.0), ESPN.
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="font-medium text-[var(--text-2)]">
              18+ only. Predictions are probabilities, not guarantees. Gamble responsibly.
            </p>
            <p className="text-[11px] text-[var(--text-3)] whitespace-nowrap">
              © 2026 Ghreatness Labs
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
