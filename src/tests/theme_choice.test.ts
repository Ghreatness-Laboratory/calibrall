import assert from 'node:assert/strict';
import { nextTheme, normalizeTheme, themeLabel } from '../lib/theme';
import { readFileSync } from 'node:fs';

assert.equal(normalizeTheme('light'), 'light');
assert.equal(normalizeTheme('dark'), 'dark');
assert.equal(normalizeTheme('blue'), 'system');
assert.equal(normalizeTheme(null), 'system');
assert.equal(nextTheme('system'), 'light');
assert.equal(nextTheme('light'), 'dark');
assert.equal(nextTheme('dark'), 'system');
assert.equal(themeLabel('system'), 'Match device');

const css = readFileSync('src/app/globals.css', 'utf8');
assert.ok(css.includes(':root[data-theme="light"]'), 'manual light palette exists');
assert.ok(css.includes('@media (prefers-color-scheme: light)') && css.includes(':root:not([data-theme="dark"])'), 'device light does not beat a manual dark choice');
const layout = readFileSync('src/app/layout.tsx', 'utf8');
assert.ok(layout.includes("calibrall_theme"), 'saved choice is applied before first paint');
console.log('theme_choice ok');
