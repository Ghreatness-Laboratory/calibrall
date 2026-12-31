export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_STORAGE_KEY = 'calibrall_theme';
export const THEME_ORDER: ThemeChoice[] = ['system', 'light', 'dark'];

export function normalizeTheme(value: unknown): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function nextTheme(current: ThemeChoice): ThemeChoice {
  return THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
}

export function themeLabel(choice: ThemeChoice): string {
  return choice === 'light' ? 'Light' : choice === 'dark' ? 'Dark' : 'Match device';
}

// Browser only. 'system' removes the override so the device setting applies.
export function applyTheme(choice: ThemeChoice): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  const color = choice === 'light' ? '#F4F6F5' : choice === 'dark' ? '#0A0E0D' : null;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    if (color) m.setAttribute('content', color);
  });
  try {
    if (choice === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    /* storage can be blocked */
  }
}

export function readStoredTheme(): ThemeChoice {
  try {
    return normalizeTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}
