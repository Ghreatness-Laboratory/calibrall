// CALIBRALL: Draws the slip as a PNG in the browser, using the site's live colour tokens
// and font so it matches the app in whichever theme the person is using.

import {
  buildSlipImageModel,
  slipImageFileName,
  wrapText,
  type SlipImageModel,
} from './slipImageModel';
import type { BuiltSlip } from './types';

interface Palette {
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  text: string;
  text2: string;
  text3: string;
  accent: string;
  accentInk: string;
  medium: string;
}

const FALLBACK: Palette = {
  bg: '#0A0E0D',
  surface: '#101614',
  surface2: '#151C19',
  line: '#1F2A25',
  text: '#EEF2F0',
  text2: '#9AA7A1',
  text3: '#6B7873',
  accent: '#A6E04A',
  accentInk: '#0A0E0D',
  medium: '#E8B65B',
};

function readPalette(): Palette {
  if (typeof document === 'undefined') return FALLBACK;
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb;
  return {
    bg: v('--bg', FALLBACK.bg),
    surface: v('--surface', FALLBACK.surface),
    surface2: v('--surface-2', FALLBACK.surface2),
    line: v('--line', FALLBACK.line),
    text: v('--text', FALLBACK.text),
    text2: v('--text-2', FALLBACK.text2),
    text3: v('--text-3', FALLBACK.text3),
    accent: v('--accent', FALLBACK.accent),
    accentInk: v('--accent-ink', FALLBACK.accentInk),
    medium: v('--medium', FALLBACK.medium),
  };
}

function fontFamily(): string {
  if (typeof document === 'undefined') return 'system-ui, sans-serif';
  const grotesk = getComputedStyle(document.documentElement).getPropertyValue('--font-space-grotesk').trim();
  const body = getComputedStyle(document.body).fontFamily;
  return [grotesk, body, 'system-ui', 'sans-serif'].filter(Boolean).join(', ');
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export async function renderSlipImage(model: SlipImageModel): Promise<Blob> {
  const W = 1080;
  const PAD = 56;
  const scale = 1;
  const pal = readPalette();
  const fam = fontFamily();
  try {
    await (document as any).fonts?.ready;
  } catch {
    /* fonts are best effort */
  }
  const logo = await loadImage('/icons/icon-192x192.png');

  const canvas = document.createElement('canvas');
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) throw new Error('Canvas not supported');
  const font = (size: number, weight = 500) => `${weight} ${size}px ${fam}`;
  const measure = (f: string) => (s: string) => {
    measureCtx.font = f;
    return measureCtx.measureText(s).width;
  };

  // Layout pass: work out every leg's height first so the canvas is the right size.
  const innerW = W - PAD * 2;
  const legPad = 28;
  const rightCol = 190;
  const textW = innerW - legPad * 2 - rightCol;
  const legBlocks = model.legs.map((leg) => {
    const matchLines = wrapText(leg.match, textW, measure(font(26, 700)));
    const selLines = wrapText(leg.selection, textW, measure(font(32, 700)));
    const height = legPad * 2 + matchLines.length * 34 + selLines.length * 42 + (leg.market ? 32 : 0) + 44;
    return { leg, matchLines, selLines, height };
  });
  const headerH = 150;
  const summaryH = 262;
  const legsH = legBlocks.reduce((s, b) => s + b.height + 20, 0);
  const footerH = 150 + (model.locksAt ? 40 : 0);
  const H = PAD + headerH + summaryH + legsH + footerH + PAD / 2;

  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);

  // Header: logo, name, tagline
  let y = PAD;
  if (logo) {
    ctx.save();
    roundRect(ctx, PAD, y, 84, 84, 20);
    ctx.clip();
    ctx.drawImage(logo, PAD, y, 84, 84);
    ctx.restore();
  }
  ctx.fillStyle = pal.text;
  ctx.font = font(46, 700);
  ctx.fillText('Calibrall', PAD + 108, y + 40);
  ctx.fillStyle = pal.text2;
  ctx.font = font(26, 500);
  ctx.fillText('Every call, on record.', PAD + 108, y + 76);
  y += headerH;

  // Summary card
  ctx.fillStyle = pal.surface;
  roundRect(ctx, PAD, y, innerW, summaryH - 24, 28);
  ctx.fill();
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = pal.text;
  ctx.font = font(34, 700);
  ctx.fillText(model.title, PAD + 32, y + 58);
  // chips
  let cx = PAD + 32;
  for (const chip of [model.riskLabel, model.legsLabel]) {
    ctx.font = font(22, 600);
    const w = ctx.measureText(chip).width + 32;
    ctx.fillStyle = pal.surface2;
    roundRect(ctx, cx, y + 80, w, 44, 14);
    ctx.fill();
    ctx.strokeStyle = pal.line;
    ctx.stroke();
    ctx.fillStyle = pal.text2;
    ctx.fillText(chip, cx + 16, y + 110);
    cx += w + 12;
  }
  ctx.fillStyle = pal.text3;
  ctx.font = font(22, 600);
  ctx.fillText('HIT CHANCE', PAD + 32, y + 158);
  ctx.fillStyle = pal.accent;
  ctx.font = font(40, 700);
  const hitW = ctx.measureText(model.hitChance).width;
  ctx.fillText(model.hitChance, PAD + 32, y + 198);
  if (model.hitRange) {
    ctx.fillStyle = pal.text3;
    ctx.font = font(22, 500);
    ctx.fillText(`(${model.hitRange})`, PAD + 32 + hitW + 14, y + 198);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.text3;
  ctx.font = font(22, 600);
  ctx.fillText('TOTAL ODDS', PAD + innerW - 32, y + 70);
  ctx.fillStyle = pal.text;
  ctx.font = font(84, 700);
  ctx.fillText(model.totalOdds, PAD + innerW - 32, y + 160);
  ctx.textAlign = 'left';
  y += summaryH;

  // Legs
  for (const b of legBlocks) {
    ctx.fillStyle = pal.surface;
    roundRect(ctx, PAD, y, innerW, b.height, 24);
    ctx.fill();
    ctx.strokeStyle = pal.line;
    ctx.stroke();
    let ly = y + legPad + 26;
    ctx.fillStyle = pal.text2;
    ctx.font = font(26, 600);
    for (const l of b.matchLines) {
      ctx.fillText(l, PAD + legPad, ly);
      ly += 34;
    }
    ly += 6;
    ctx.fillStyle = pal.text;
    ctx.font = font(32, 700);
    for (const l of b.selLines) {
      ctx.fillText(l, PAD + legPad, ly);
      ly += 42;
    }
    if (b.leg.market) {
      ctx.fillStyle = pal.text3;
      ctx.font = font(22, 500);
      ctx.fillText(b.leg.market, PAD + legPad, ly);
      ly += 32;
    }
    // price label
    ctx.font = font(22, 600);
    if (b.leg.isFairOdds) {
      const w = ctx.measureText(b.leg.priceLabel).width + 24;
      ctx.fillStyle = 'rgba(232, 182, 91, 0.16)';
      roundRect(ctx, PAD + legPad, ly - 24, w, 36, 10);
      ctx.fill();
      ctx.fillStyle = pal.medium;
      ctx.fillText(b.leg.priceLabel, PAD + legPad + 12, ly + 2);
    } else {
      ctx.fillStyle = pal.text2;
      ctx.fillText(b.leg.priceLabel, PAD + legPad, ly + 2);
    }
    // odds and probability on the right
    ctx.textAlign = 'right';
    ctx.fillStyle = pal.text;
    ctx.font = font(44, 700);
    ctx.fillText(b.leg.odds, PAD + innerW - legPad, y + legPad + 44);
    ctx.fillStyle = pal.accent;
    ctx.font = font(24, 600);
    ctx.fillText(`Prob ${b.leg.probability}`, PAD + innerW - legPad, y + legPad + 84);
    ctx.textAlign = 'left';
    y += b.height + 20;
  }

  // Footer
  y += 16;
  ctx.fillStyle = pal.text2;
  ctx.font = font(24, 500);
  if (model.locksAt) {
    ctx.fillStyle = pal.accent;
    ctx.fillText(model.locksAt, PAD, y + 24);
    y += 44;
    ctx.fillStyle = pal.text2;
  }
  for (const l of wrapText(model.footnote, innerW, measure(font(24, 500)))) {
    ctx.fillText(l, PAD, y + 30);
    y += 34;
  }
  ctx.fillStyle = pal.text3;
  ctx.font = font(22, 500);
  const host = typeof window !== 'undefined' ? window.location.host : 'calibrall';
  ctx.fillText(`${host}  ·  ${new Date().toISOString().slice(0, 10)}`, PAD, y + 40);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create image'))), 'image/png');
  });
}

/** Builds the image for a slip and downloads it. Resolves true when a download was started. */
export async function downloadSlipImage(slip: BuiltSlip): Promise<boolean> {
  const model = buildSlipImageModel(slip);
  const blob = await renderSlipImage(model);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = slipImageFileName(model);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
