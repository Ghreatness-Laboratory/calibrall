'use client';

import React, { useEffect, useState } from 'react';
import { Moon, Sun, Monitor } from 'lucide-react';
import { applyTheme, nextTheme, readStoredTheme, themeLabel, type ThemeChoice } from '@/lib/theme';

// One row for menus. Tap to cycle: Match device, Light, Dark.
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [choice, setChoice] = useState<ThemeChoice>('system');

  useEffect(() => {
    setChoice(readStoredTheme());
  }, []);

  const Icon = choice === 'light' ? Sun : choice === 'dark' ? Moon : Monitor;

  return (
    <button
      type="button"
      onClick={() => {
        const next = nextTheme(choice);
        setChoice(next);
        applyTheme(next);
      }}
      className={
        className ||
        'w-full min-h-[44px] flex items-center px-3.5 text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] text-left text-[12.5px]'
      }
      aria-label={`Theme: ${themeLabel(choice)}. Tap to change.`}
    >
      <Icon className="w-4 h-4 mr-2.5 text-[var(--text-2)]" strokeWidth={2} />
      <span>Theme: {themeLabel(choice)}</span>
    </button>
  );
}
