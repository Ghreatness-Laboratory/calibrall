'use client';

import React, { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { BOOKMAKER_TARGETS, formatSlipForBookmaker, type SlipLike } from '@/lib/slips/bookmakerHandoff';

export default function BookmakerHandoff({ slip }: { slip: SlipLike }) {
  const [selected, setSelected] = useState<(typeof BOOKMAKER_TARGETS)[number]['id']>('sportybet');
  const [copied, setCopied] = useState(false);
  const target = BOOKMAKER_TARGETS.find((b) => b.id === selected) || BOOKMAKER_TARGETS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatSlipForBookmaker(slip, target.name));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-[12px] p-3 bg-[var(--surface-2)] border border-[var(--line)] space-y-2.5">
      <div className="text-[12.5px] font-semibold text-[var(--text)]">Take this slip to your bookmaker</div>
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
        {BOOKMAKER_TARGETS.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setSelected(b.id)}
            className={`min-h-[34px] px-3 rounded-full border text-[11.5px] font-semibold whitespace-nowrap shrink-0 ${
              selected === b.id
                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
            }`}
          >
            {b.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] text-[12px] font-semibold inline-flex items-center gap-1.5"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : `Copy selections for ${target.name}`}</span>
        </button>
        <a
          href={target.url}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] text-[12px] font-semibold inline-flex items-center gap-1.5"
        >
          <span>Open {target.name}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
      <p className="text-[10.5px] text-[var(--text-3)] leading-[1.45]">
        Add these selections on {target.name}, then use its own Share or Booking code button to get a code. Only the
        bookmaker can create a real code. Prices here are Calibrall estimates, not live prices.
      </p>
    </div>
  );
}
