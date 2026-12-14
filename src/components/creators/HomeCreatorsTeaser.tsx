import React from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { creators, getInitials } from '@/lib/creators';

export default function HomeCreatorsTeaser() {
  const { company } = creators;
  if (!company.name) return null;

  const companyInitials = getInitials(company.name);

  return (
    <section
      id="built-by"
      data-testid="meet-the-creators-section"
      className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-2.5 min-w-0"
    >
      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)] block">
        Built by
      </span>

      <div className="flex items-center gap-3 min-w-0">
        <div
          aria-hidden="true"
          className="w-10 h-10 aspect-square rounded-[10px] bg-[var(--surface-2)] text-[var(--accent)] font-display text-[14px] font-bold flex items-center justify-center shrink-0"
        >
          {companyInitials}
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-[15px] font-semibold text-[var(--text)] leading-tight">
            {company.name}
          </h2>
          <p className="text-[12px] text-[var(--text-2)] leading-tight mt-0.5">
            Technology company, {company.location || 'Nigeria'}
          </p>
        </div>
      </div>

      <p className="text-[12.5px] text-[var(--text-2)] leading-[1.55]">
        We build and operate software products and provide IT services to businesses.
      </p>

      <div>
        <Link
          href="/company"
          className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--accent)] hover:underline"
        >
          <span>About the company</span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
        </Link>
      </div>
    </section>
  );
}
