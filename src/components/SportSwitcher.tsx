'use client';

import React from 'react';
import { useSport } from '@/lib/context/SportContext';
import { SportFilter } from '@/types';
import { Layers, Trophy, Dribbble } from 'lucide-react';

export default function SportSwitcher() {
  const { sport, setSport } = useSport();

  const sports: Array<{ id: SportFilter; label: string; icon: typeof Trophy }> = [
    {
      id: 'all',
      label: 'All sports',
      icon: Layers,
    },
    {
      id: 'football',
      label: 'Football',
      icon: Trophy,
    },
    {
      id: 'basketball',
      label: 'Basketball',
      icon: Dribbble,
    },
  ];

  return (
    <div
      className="w-full flex items-center gap-2 overflow-x-auto scrollbar-none flex-nowrap"
      role="group"
      aria-label="Sport filter"
    >
      {sports.map((item) => {
        const isActive = sport === item.id;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            onClick={() => setSport(item.id)}
            type="button"
            className={`h-[40px] min-h-[40px] px-3.5 rounded-full inline-flex items-center justify-center gap-1.5 text-[12.5px] transition-colors touch-manipulation select-none whitespace-nowrap shrink-0 touch-press outline-none focus-visible:border-[var(--accent-border)] ${
              isActive
                ? 'bg-[var(--accent-fill)] text-[#0A0E0D] font-semibold border border-transparent'
                : 'bg-transparent text-[var(--text-2)] font-medium border border-[var(--line)] hover:text-[var(--text)] hover:border-[var(--accent-border)]'
            }`}
            aria-pressed={isActive}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
