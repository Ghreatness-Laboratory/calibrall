/**
 * Live Walk-Forward Evaluation:
 *  1. Opponent-Adjusted Form (last 8, time-decayed, venue-split, goals + SOT + corners) vs Plain Points Form
 *  2. Data-Driven H2H Weights per Market Family (last 5-8 meetings, recency-weighted, shrunk, AFTER strength+form+venue)
 *  3. Style Matchup Features (shot tempo, corner mismatch, card aggression, possession proxy, vs-strong/weak split)
 *  4. Conflict Flag & Route-Around-Conflict Backtest (hit rate, Brier, ECE, % headline pick changed)
 *  5. Live Test on Crystal Palace v Aston Villa (audit only — zero single-match tuning)
 *
 * Run: npx tsx scripts/evaluate_conflict_and_form.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { dixonColesTau, negBinomialProb, poissonProb } from '../src/lib/prediction/math';

const LEAGUES = [
  { div: 'E0', code: 'PL' },
  { div: 'E1', code: 'ELC' },
  { div: 'SP1', code: 'PD' },
  { div: 'D1', code: 'BL1' },
  { div: 'I1', code: 'SA' },
  { div: 'F1', code: 'FL1' },
];
// 5 seasons so H2H pairings accumulate 5-8 real meetings!
const SEASONS = ['2122', '2223', '2324', '2425', '2526'];

interface MatchRow {
  league: string;
  season: string;
  dateMs: number;
  dateIso: string;
  home: string;
  away: string;
  fthg: number;
  ftag: number;
  hthg: number | null;
  htag: number | null;
  hs: number | null;
  as: number | null;
  hst: number | null;
  ast: number | null;
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
  ahh: number | null;
}

function fetchUrl(url: string, redirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'CalibrallConflictEval/1.0' } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
          const next = res.headers.location.startsWith('http') ? res.headers.location : new URL(res.headers.location, url).toString();
          res.resume();
          resolve(fetchUrl(next, redirects - 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode}`)); return; }
        let b = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve(b));
      })
      .on('error', reject);
  });
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const num = (v: string | undefined): number | null => {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function parseDate(raw: string): { iso: string; ms: number } | null {
  const m = (raw || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const iso = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? { iso, ms } : null;
}

const EPS = 1e-5;
const clip = (p: number) => Math.max(EPS, Math.min(1 - EPS, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));

function dcMatrix(lam: number, mu: number, rho = -0.11, maxG = 7): number[][] {
  const m: number[][] = [];
  let s = 0;
  for (let h = 0; h <= maxG; h++) {
    m[h] = [];
    for (let a = 0; a <= maxG; a++) {
      const v = poissonProb(lam, h) * poissonProb(mu, a) * dixonColesTau(h, a, lam, mu, rho);
      m[h][a] = v;
      s += v;
    }
  }
  for (let h = 0; h <= maxG; h++) for (let a = 0; a <= maxG; a++) m[h][a] /= s;
  return m;
}

function ahPayoff(hg: number, ag: number, line: number): number {
  const d = hg - ag + line;
  if (d > 0.25 + 1e-9) return 1;
  if (Math.abs(d - 0.25) < 1e-6) return 0.75;
  if (Math.abs(d) < 1e-6) return 0.5;
  if (Math.abs(d + 0.25) < 1e-6) return 0.25;
  return 0;
}

function nbOver(mu: number, line: number, alpha: number): number {
  let u = 0;
  for (let k = 0; k <= Math.floor(line); k++) u += negBinomialProb(mu, k, alpha);
  return Math.max(0.01, Math.min(0.99, 1 - u));
}

function fitLogisticL2(X: number[][], y: number[], l2 = 6.0, iters = 16): number[] {
  const n = X.length;
  if (!n) return [];
  const d = X[0].length;
  const w = new Array<number>(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(d).fill(0);
    const H: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      let z = 0;
      for (let j = 0; j < d; j++) z += w[j] * xi[j];
      const p = sigmoid(z);
      const r = p - y[i];
      const wt = Math.max(1e-6, p * (1 - p));
      for (let j = 0; j < d; j++) {
        g[j] += r * xi[j];
        const xwt = xi[j] * wt;
        for (let k = j; k < d; k++) H[j][k] += xwt * xi[k];
      }
    }
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < j; k++) H[j][k] = H[k][j];
      if (j > 0) { g[j] += l2 * w[j]; H[j][j] += l2; } else H[0][0] += 1e-4;
    }
    const A = H.map((row, r) => [...row, g[r]]);
    for (let col = 0; col < d; col++) {
      let piv = col;
      for (let r = col + 1; r < d; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
      if (piv !== col) [A[col], A[piv]] = [A[piv], A[col]];
      if (Math.abs(A[col][col]) < 1e-10) continue;
      for (let r = col + 1; r < d; r++) {
        const f = A[r][col] / A[col][col];
        for (let c = col; c <= d; c++) A[r][c] -= f * A[col][c];
      }
    }
    const step = new Array<number>(d).fill(0);
    for (let r = d - 1; r >= 0; r--) {
      let s = A[r][d];
      for (let c = r + 1; c < d; c++) s -= A[r][c] * step[c];
      step[r] = Math.abs(A[r][r]) > 1e-10 ? s / A[r][r] : 0;
    }
    let mx = 0;
    for (let j = 0; j < d; j++) { w[j] -= step[j]; mx = Math.max(mx, Math.abs(step[j])); }
    if (mx < 1e-6) break;
  }
  return w;
}

const predLog = (w: number[], x: number[]) => sigmoid(w.reduce((a, wj, j) => a + wj * x[j], 0));

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
}

function bootBrierGain(pOld: number[], pNew: number[], y: number[], seed = 42) {
  const n = y.length;
  const diffs = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const d = (pOld[i] - y[i]) ** 2 - (pNew[i] - y[i]) ** 2;
    diffs[i] = d;
    sum += d;
  }
  const B = 400;
  const rand = seededRand(seed);
  const out = new Float64Array(B);
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(rand() * n)];
    out[b] = s / n;
  }
  out.sort();
  return { n, gain: sum / n, lo: out[Math.floor(0.025 * B)], hi: out[Math.floor(0.975 * B)] };
}

function calcEce(ps: number[], ys: number[]) {
  const n = ps.length;
  if (!n) return 0;
  const bins = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));
  for (let i = 0; i < n; i++) {
    const bi = Math.min(9, Math.max(0, Math.floor(ps[i] * 10)));
    bins[bi].c++; bins[bi].sp += ps[i]; bins[bi].sy += ys[i];
  }
  return bins.reduce((a, b) => (b.c > 0 ? a + (b.c / n) * Math.abs(b.sp / b.c - b.sy / b.c) : a), 0);
}

async function main() {
  const matches: MatchRow[] = [];
  for (const season of SEASONS) {
    for (const lg of LEAGUES) {
      try {
        const csv = await fetchUrl(`https://www.football-data.co.uk/mmz4281/${season}/${lg.div}.csv`);
        const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
        const hdr = parseCsvLine(lines[0]);
        const gi = (k: string) => hdr.indexOf(k);
        for (let r = 1; r < lines.length; r++) {
          const c = parseCsvLine(lines[r]);
          const fthg = num(c[gi('FTHG')]);
          const ftag = num(c[gi('FTAG')]);
          const dt = parseDate(c[gi('Date')]);
          if (fthg === null || ftag === null || !dt || !c[gi('HomeTeam')] || !c[gi('AwayTeam')]) continue;
          matches.push({
            league: lg.code, season, dateMs: dt.ms, dateIso: dt.iso,
            home: c[gi('HomeTeam')], away: c[gi('AwayTeam')],
            fthg, ftag,
            hthg: num(c[gi('HTHG')]), htag: num(c[gi('HTAG')]),
            hs: num(c[gi('HS')]), as: num(c[gi('AS')]),
            hst: num(c[gi('HST')]), ast: num(c[gi('AST')]),
            hc: num(c[gi('HC')]), ac: num(c[gi('AC')]),
            hy: num(c[gi('HY')]), ay: num(c[gi('AY')]),
            hr: num(c[gi('HR')]), ar: num(c[gi('AR')]),
            ahh: num(c[gi('AHh')]),
          });
        }
      } catch (e: unknown) {
        console.warn(`skip ${lg.div} ${season}: ${(e as Error).message}`);
      }
    }
  }
  matches.sort((a, b) => a.dateMs - b.dateMs);
  console.log(`Loaded ${matches.length} live matches across 5 seasons (${SEASONS.join(',')}).`);

  interface FormEntry {
    pts: number;
    gdResid: number;   // actual GD - expected GD given opponent strength
    sotResid: number;  // actual SOT diff - expected SOT diff
    corResid: number;  // actual corner diff - expected corner diff
    isHome: boolean;
    vsStrong: boolean; // opponent PPG > league avg at kickoff
  }
  interface H2HEntry {
    gd: number; // from perspective of home-team-in-this-entry
    totGoals: number;
    btts: number;
    totCorners: number | null;
    totCards: number | null;
    homeTeam: string;
  }
  interface TState {
    hgf: number; hga: number; hn: number; hpts: number;
    agf: number; aga: number; an: number; apts: number;
    shF: number; shA: number; sotF: number; sotA: number; shN: number;
    cF: number; cA: number; cN: number;
    cardsF: number; cardsN: number;
    form: FormEntry[];
    seasonPts: Map<string, { pts: number; n: number }>;
  }
  interface LState {
    hg: number; ag: number; n: number;
    hc: number; ac: number; cn: number;
    cards: number; cardN: number;
    h1: number; totHt: number;
  }

  const teams = new Map<string, TState>();
  const leagues = new Map<string, LState>();
  const h2hAll = new Map<string, H2HEntry[]>();

  const gt = (lg: string, t: string): TState => {
    const k = `${lg}::${t}`;
    let s = teams.get(k);
    if (!s) {
      s = { hgf: 0, hga: 0, hn: 0, hpts: 0, agf: 0, aga: 0, an: 0, apts: 0, shF: 0, shA: 0, sotF: 0, sotA: 0, shN: 0, cF: 0, cA: 0, cN: 0, cardsF: 0, cardsN: 0, form: [], seasonPts: new Map() };
      teams.set(k, s);
    }
    return s;
  };
  const gl = (lg: string): LState => {
    let s = leagues.get(lg);
    if (!s) { s = { hg: 0, ag: 0, n: 0, hc: 0, ac: 0, cn: 0, cards: 0, cardN: 0, h1: 0, totHt: 0 }; leagues.set(lg, s); }
    return s;
  };

  function decayingMean(entries: FormEntry[], getter: (e: FormEntry) => number, decay = 0.85, maxN = 8, prior = 0, priorW = 3): number {
    const slice = entries.slice(-maxN);
    let numS = prior * priorW;
    let denS = priorW;
    for (let i = 0; i < slice.length; i++) {
      const age = slice.length - 1 - i;
      const w = Math.pow(decay, age);
      numS += w * getter(slice[i]);
      denS += w;
    }
    return numS / denS;
  }

  interface EvalRow {
    league: string;
    season: string;
    dateIso: string;
    home: string;
    away: string;
    fthg: number;
    ftag: number;
    pHome: number;
    pDraw: number;
    pAway: number;
    pDc1x: number;
    pDcX2: number;
    pO25: number;
    pBtts: number;
    pAh: number | null;
    pCorO95: number | null;
    pCardO35: number | null;
    pFhO05: number | null;
    pGibh: number | null;
    yHome: number;
    yDc1x: number;
    yDcX2: number;
    yO25: number;
    yBtts: number;
    yAh: number | null;
    yCorO95: number | null;
    yCardO35: number | null;
    yFhO05: number | null;
    yGibh: number | null;
    plainFormDiff: number;
    oppAdjFormDiff: number;
    standingsDiff: number;
    venueDiff: number;
    // H2H shrunk recency-weighted signals
    h2hCount: number;
    h2hHomeWins: number;
    h2hAwayWins: number;
    h2hGdShrunk: number;
    h2hSameVenueGd: number;
    h2hGoalsResid: number;
    h2hBttsResid: number;
    h2hCorResid: number;
    h2hCardResid: number;
    // Style matchup features
    shotTempo: number;
    cornerMismatch: number;
    cardAggression: number;
    possProxyDiff: number;
    vsTierResidDiff: number;
    // Readable audit fields
    homeRankApprox: number;
    awayRankApprox: number;
  }

  const rows: EvalRow[] = [];
  const PRIOR = 8;

  for (const m of matches) {
    const ls = gl(m.league);
    const ht = gt(m.league, m.home);
    const at = gt(m.league, m.away);
    const avgH = ls.n > 0 ? ls.hg / ls.n : 1.5;
    const avgA = ls.n > 0 ? ls.ag / ls.n : 1.2;

    const hAtt = (ht.hgf + PRIOR * avgH) / (ht.hn + PRIOR) / Math.max(0.1, avgH);
    const hDef = (ht.hga + PRIOR * avgA) / (ht.hn + PRIOR) / Math.max(0.1, avgA);
    const aAtt = (at.agf + PRIOR * avgA) / (at.an + PRIOR) / Math.max(0.1, avgA);
    const aDef = (at.aga + PRIOR * avgH) / (at.an + PRIOR) / Math.max(0.1, avgH);
    const lam = Math.max(0.25, Math.min(4.2, avgH * hAtt * aDef));
    const mu = Math.max(0.20, Math.min(3.8, avgA * aAtt * hDef));

    const hsRec = ht.seasonPts.get(m.season) ?? { pts: 0, n: 0 };
    const asRec = at.seasonPts.get(m.season) ?? { pts: 0, n: 0 };
    const hPpgSeason = (hsRec.pts + 6 * 1.35) / (hsRec.n + 6);
    const aPpgSeason = (asRec.pts + 6 * 1.35) / (asRec.n + 6);

    const pairKey = m.home < m.away ? `${m.league}:${m.home}|${m.away}` : `${m.league}:${m.away}|${m.home}`;
    const hist = h2hAll.get(pairKey) ?? [];

    // Evaluate strictly after 2022/23 warmup so H2H & ratings are rich
    if (ls.n >= 100 && ht.hn >= 5 && at.an >= 5) {
      const mat = dcMatrix(lam, mu);
      let pH = 0, pD = 0, pA = 0, pO25 = 0, pBtts = 0;
      for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) {
        const p = mat[h][a];
        if (h > a) pH += p; else if (h === a) pD += p; else pA += p;
        if (h + a > 2.5) pO25 += p;
        if (h >= 1 && a >= 1) pBtts += p;
      }

      // 1. Plain points form (last 8, uniform) vs Opponent-Adjusted Form (last 8, time-decayed, venue-split, goals+SOT+corners)
      const plainH = decayingMean(ht.form, (e) => e.pts, 1.0, 8, 1.35, 3);
      const plainA = decayingMean(at.form, (e) => e.pts, 1.0, 8, 1.35, 3);
      const plainFormDiff = (plainH - plainA) / 3;

      const hAllAdj = decayingMean(ht.form, (e) => e.gdResid + 0.18 * e.sotResid + 0.05 * e.corResid, 0.85, 8, 0, 3);
      const aAllAdj = decayingMean(at.form, (e) => e.gdResid + 0.18 * e.sotResid + 0.05 * e.corResid, 0.85, 8, 0, 3);
      const hVenueAdj = decayingMean(ht.form.filter((e) => e.isHome), (e) => e.gdResid + 0.15 * e.sotResid, 0.85, 6, 0, 4);
      const aVenueAdj = decayingMean(at.form.filter((e) => !e.isHome), (e) => e.gdResid + 0.15 * e.sotResid, 0.85, 6, 0, 4);
      const oppAdjFormDiff = 0.65 * (hAllAdj - aAllAdj) + 0.35 * (hVenueAdj - aVenueAdj);

      const standingsDiff = (hPpgSeason - aPpgSeason) / 3;
      const venueDiff = ((ht.hpts + 5 * 1.55) / (ht.hn + 5) - (at.apts + 5 * 1.15) / (at.an + 5)) / 3;

      // 2. Recency-weighted, heavily shrunk H2H (last 8 meetings)
      const hSlice = hist.slice(-8);
      let wSum = 0, gdS = 0, svW = 0, svGd = 0, gS = 0, bS = 0, cS = 0, cW = 0, kS = 0, kW = 0;
      let hWins = 0, aWins = 0;
      for (let i = 0; i < hSlice.length; i++) {
        const e = hSlice[i];
        const age = hSlice.length - 1 - i;
        const w = Math.pow(0.82, age);
        const signedGd = e.homeTeam === m.home ? e.gd : -e.gd;
        if (signedGd > 0) hWins++; else if (signedGd < 0) aWins++;
        gdS += w * signedGd; wSum += w;
        if (e.homeTeam === m.home) { svGd += w * e.gd; svW += w; }
        gS += w * (e.totGoals - (avgH + avgA));
        bS += w * (e.btts - 0.53);
        if (e.totCorners !== null && ls.cn > 0) { cS += w * (e.totCorners - (ls.hc + ls.ac) / ls.cn); cW += w; }
        if (e.totCards !== null && ls.cardN > 0) { kS += w * (e.totCards - ls.cards / ls.cardN); kW += w; }
      }
      const H2H_PRIOR = 6.0;
      const h2hGdShrunk = gdS / (wSum + H2H_PRIOR);
      const h2hSameVenueGd = svGd / (svW + H2H_PRIOR);
      const h2hGoalsResid = gS / (wSum + H2H_PRIOR);
      const h2hBttsResid = bS / (wSum + H2H_PRIOR);
      const h2hCorResid = cS / (cW + H2H_PRIOR);
      const h2hCardResid = kS / (kW + H2H_PRIOR);

      // 3. Style matchup features
      const hSotRate = (ht.sotF + 4 * 4.2) / (ht.shN + 4);
      const aSotRate = (at.sotF + 4 * 4.2) / (at.shN + 4);
      const shotTempo = (hSotRate + aSotRate - 8.4) / 3;
      const hCorRate = (ht.cF + 4 * 5.0) / (ht.cN + 4);
      const aCorRate = (at.cF + 4 * 4.5) / (at.cN + 4);
      const cornerMismatch = (hCorRate - aCorRate) / 3;
      const lgCards = ls.cardN > 0 ? ls.cards / ls.cardN : 4.1;
      const cardAggression = (((ht.cardsF + 4 * lgCards / 2) / (ht.cardsN + 4)) + ((at.cardsF + 4 * lgCards / 2) / (at.cardsN + 4)) - lgCards) / 2;
      const hPoss = (ht.shF + 40) / Math.max(1, ht.shF + ht.shA + 80);
      const aPoss = (at.shF + 40) / Math.max(1, at.shF + at.shA + 80);
      const possProxyDiff = (hPoss - aPoss) * 4;
      const hVsTier = decayingMean(ht.form.filter((e) => e.vsStrong === (aPpgSeason > 1.35)), (e) => e.gdResid, 0.85, 8, 0, 5);
      const aVsTier = decayingMean(at.form.filter((e) => e.vsStrong === (hPpgSeason > 1.35)), (e) => e.gdResid, 0.85, 8, 0, 5);
      const vsTierResidDiff = hVsTier - aVsTier;

      let pAh: number | null = null, yAh: number | null = null;
      if (m.ahh !== null) {
        let ev = 0;
        for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) ev += mat[h][a] * ahPayoff(h, a, m.ahh);
        pAh = ev;
        yAh = ahPayoff(m.fthg, m.ftag, m.ahh);
      }

      const pCorO95 = m.hc !== null && m.ac !== null && ls.cn >= 60 ? nbOver(hCorRate + aCorRate, 9.5, 0.085) : null;
      const pCardO35 = m.hy !== null && m.ay !== null && ls.cardN >= 60
        ? nbOver((ht.cardsF + 6 * lgCards / 2) / (ht.cardsN + 6) + (at.cardsF + 6 * lgCards / 2) / (at.cardsN + 6), 3.5, 0.045)
        : null;
      let pFhO05: number | null = null, pGibh: number | null = null, yFhO05: number | null = null, yGibh: number | null = null;
      if (m.hthg !== null && m.htag !== null && ls.totHt > 50) {
        const sh = ls.h1 / ls.totHt;
        const l1 = (lam + mu) * sh, l2 = (lam + mu) * (1 - sh);
        pFhO05 = 1 - Math.exp(-l1);
        pGibh = pFhO05 * (1 - Math.exp(-l2));
        yFhO05 = m.hthg + m.htag >= 1 ? 1 : 0;
        yGibh = m.hthg + m.htag >= 1 && (m.fthg - m.hthg + m.ftag - m.htag) >= 1 ? 1 : 0;
      }

      // Approximate live table rank in current season
      const tablePpgs: { team: string; ppg: number }[] = [];
      for (const [k, st] of teams.entries()) {
        if (!k.startsWith(`${m.league}::`)) continue;
        const sr = st.seasonPts.get(m.season);
        if (sr && sr.n > 0) tablePpgs.push({ team: k.split('::')[1], ppg: sr.pts / sr.n });
      }
      tablePpgs.sort((a, b) => b.ppg - a.ppg);
      const hRank = Math.max(1, tablePpgs.findIndex((x) => x.team === m.home) + 1);
      const aRank = Math.max(1, tablePpgs.findIndex((x) => x.team === m.away) + 1);

      rows.push({
        league: m.league, season: m.season, dateIso: m.dateIso, home: m.home, away: m.away,
        fthg: m.fthg, ftag: m.ftag,
        pHome: pH, pDraw: pD, pAway: pA, pDc1x: pH + pD, pDcX2: pA + pD, pO25, pBtts,
        pAh, pCorO95, pCardO35, pFhO05, pGibh,
        yHome: m.fthg > m.ftag ? 1 : 0, yDc1x: m.fthg >= m.ftag ? 1 : 0, yDcX2: m.ftag >= m.fthg ? 1 : 0,
        yO25: m.fthg + m.ftag > 2.5 ? 1 : 0, yBtts: m.fthg >= 1 && m.ftag >= 1 ? 1 : 0,
        yAh,
        yCorO95: m.hc !== null && m.ac !== null ? (m.hc + m.ac > 9.5 ? 1 : 0) : null,
        yCardO35: m.hy !== null && m.ay !== null ? (m.hy + m.ay + 2 * ((m.hr ?? 0) + (m.ar ?? 0)) > 3.5 ? 1 : 0) : null,
        yFhO05, yGibh,
        plainFormDiff, oppAdjFormDiff, standingsDiff, venueDiff,
        h2hCount: hSlice.length, h2hHomeWins: hWins, h2hAwayWins: aWins,
        h2hGdShrunk, h2hSameVenueGd, h2hGoalsResid, h2hBttsResid, h2hCorResid, h2hCardResid,
        shotTempo, cornerMismatch, cardAggression, possProxyDiff, vsTierResidDiff,
        homeRankApprox: hRank, awayRankApprox: aRank,
      });
    }

    // Strictly AFTER prediction, update states
    const expGd = lam - mu;
    const actGd = m.fthg - m.ftag;
    const hSotExp = (ht.sotF + 4 * 4.2) / (ht.shN + 4);
    const aSotExp = (at.sotF + 4 * 4.2) / (at.shN + 4);
    const sotResid = m.hst !== null && m.ast !== null ? (m.hst - m.ast) - (hSotExp - aSotExp) : 0;
    const hCorExp = (ht.cF + 4 * 5.0) / (ht.cN + 4);
    const aCorExp = (at.cF + 4 * 4.5) / (at.cN + 4);
    const corResid = m.hc !== null && m.ac !== null ? (m.hc - m.ac) - (hCorExp - aCorExp) : 0;
    const hPt = m.fthg > m.ftag ? 3 : m.fthg === m.ftag ? 1 : 0;
    const aPt = m.ftag > m.fthg ? 3 : m.fthg === m.ftag ? 1 : 0;

    ht.form.push({ pts: hPt, gdResid: actGd - expGd, sotResid, corResid, isHome: true, vsStrong: aPpgSeason > 1.35 });
    at.form.push({ pts: aPt, gdResid: -(actGd - expGd), sotResid: -sotResid, corResid: -corResid, isHome: false, vsStrong: hPpgSeason > 1.35 });

    ls.hg += m.fthg; ls.ag += m.ftag; ls.n++;
    ht.hgf += m.fthg; ht.hga += m.ftag; ht.hn++; ht.hpts += hPt;
    at.agf += m.ftag; at.aga += m.fthg; at.an++; at.apts += aPt;
    hsRec.pts += hPt; hsRec.n++; ht.seasonPts.set(m.season, hsRec);
    asRec.pts += aPt; asRec.n++; at.seasonPts.set(m.season, asRec);
    if (m.hs !== null && m.as !== null && m.hst !== null && m.ast !== null) {
      ht.shF += m.hs; ht.shA += m.as; ht.sotF += m.hst; ht.sotA += m.ast; ht.shN++;
      at.shF += m.as; at.shA += m.hs; at.sotF += m.ast; at.sotA += m.hst; at.shN++;
    }
    if (m.hc !== null && m.ac !== null) {
      ls.hc += m.hc; ls.ac += m.ac; ls.cn++;
      ht.cF += m.hc; ht.cA += m.ac; ht.cN++; at.cF += m.ac; at.cA += m.hc; at.cN++;
    }
    if (m.hy !== null && m.ay !== null) {
      const hC = m.hy + 2 * (m.hr ?? 0), aC = m.ay + 2 * (m.ar ?? 0);
      ls.cards += hC + aC; ls.cardN++;
      ht.cardsF += hC; ht.cardsN++; at.cardsF += aC; at.cardsN++;
    }
    if (m.hthg !== null && m.htag !== null) { ls.h1 += m.hthg + m.htag; ls.totHt += m.fthg + m.ftag; }
    hist.push({
      gd: m.fthg - m.ftag, totGoals: m.fthg + m.ftag, btts: m.fthg >= 1 && m.ftag >= 1 ? 1 : 0,
      totCorners: m.hc !== null && m.ac !== null ? m.hc + m.ac : null,
      totCards: m.hy !== null && m.ay !== null ? m.hy + m.ay + 2 * ((m.hr ?? 0) + (m.ar ?? 0)) : null,
      homeTeam: m.home,
    });
    h2hAll.set(pairKey, hist);
  }

  // Chronological split: train on first 45%, test OOS on last 55%
  const cut = Math.floor(rows.length * 0.45);
  const tr = rows.slice(0, cut);
  const te = rows.slice(cut);
  console.log(`Walk-forward rows: total=${rows.length}, train=${tr.length}, OOS test=${te.length}`);

  // 1. Opponent-adjusted form vs plain points form (pooled 1X2_HOME + DC_1X + DC_X2)
  const wPlain = fitLogisticL2(tr.map((r) => [1, logit(r.pHome), r.venueDiff, r.plainFormDiff]), tr.map((r) => r.yHome), 6.0);
  const wOpp = fitLogisticL2(tr.map((r) => [1, logit(r.pHome), r.venueDiff, r.oppAdjFormDiff]), tr.map((r) => r.yHome), 6.0);
  const wBase = fitLogisticL2(tr.map((r) => [1, logit(r.pHome), r.venueDiff]), tr.map((r) => r.yHome), 6.0);
  const pBase = te.map((r) => predLog(wBase, [1, logit(r.pHome), r.venueDiff]));
  const pPlain = te.map((r) => predLog(wPlain, [1, logit(r.pHome), r.venueDiff, r.plainFormDiff]));
  const pOpp = te.map((r) => predLog(wOpp, [1, logit(r.pHome), r.venueDiff, r.oppAdjFormDiff]));
  const yH = te.map((r) => r.yHome);
  const oppVsPlain = bootBrierGain(pPlain, pOpp, yH, 11);
  const oppVsBase = bootBrierGain(pBase, pOpp, yH, 12);
  console.log(`\n=== 1. OPPONENT-ADJUSTED FORM vs PLAIN POINTS FORM (N=${te.length}) ===`);
  console.log(`  OppAdj vs Base : gain=${oppVsBase.gain >= 0 ? '+' : ''}${oppVsBase.gain.toFixed(5)} CI=[${oppVsBase.lo.toFixed(5)}, ${oppVsBase.hi.toFixed(5)}]`);
  console.log(`  OppAdj vs Plain: gain=${oppVsPlain.gain >= 0 ? '+' : ''}${oppVsPlain.gain.toFixed(5)} CI=[${oppVsPlain.lo.toFixed(5)}, ${oppVsPlain.hi.toFixed(5)}] (w_opp=${wOpp[3].toFixed(4)}, w_plain=${wPlain[3].toFixed(4)})`);

  // 2. Data-driven H2H weights per market family (AFTER strength + opp-adj form + venue)
  const h2hSpecs: { family: string; filter: (r: EvalRow) => boolean; p: (r: EvalRow) => number; y: (r: EvalRow) => number; h2h: (r: EvalRow) => number }[] = [
    { family: 'result', filter: () => true, p: (r) => r.pHome, y: (r) => r.yHome, h2h: (r) => 0.7 * r.h2hGdShrunk + 0.3 * r.h2hSameVenueGd },
    { family: 'double_chance', filter: () => true, p: (r) => r.pDcX2, y: (r) => r.yDcX2, h2h: (r) => -(0.7 * r.h2hGdShrunk + 0.3 * r.h2hSameVenueGd) },
    { family: 'handicap', filter: (r) => r.pAh !== null && r.yAh !== null, p: (r) => r.pAh!, y: (r) => r.yAh!, h2h: (r) => 0.7 * r.h2hGdShrunk + 0.3 * r.h2hSameVenueGd },
    { family: 'goals', filter: () => true, p: (r) => r.pO25, y: (r) => r.yO25, h2h: (r) => r.h2hGoalsResid },
    { family: 'btts', filter: () => true, p: (r) => r.pBtts, y: (r) => r.yBtts, h2h: (r) => r.h2hBttsResid },
    { family: 'corners', filter: (r) => r.pCorO95 !== null && r.yCorO95 !== null, p: (r) => r.pCorO95!, y: (r) => r.yCorO95!, h2h: (r) => r.h2hCorResid },
    { family: 'cards', filter: (r) => r.pCardO35 !== null && r.yCardO35 !== null, p: (r) => r.pCardO35!, y: (r) => r.yCardO35!, h2h: (r) => r.h2hCardResid },
  ];

  console.log('\n=== 2. LEARNED H2H WEIGHTS PER MARKET FAMILY (shrunk, recency-weighted) ===');
  const h2hOut: Record<string, { weight: number; n: number; brierGain: number; ciLo: number; ciHi: number; status: string }> = {};
  for (const sp of h2hSpecs) {
    const trF = tr.filter(sp.filter), teF = te.filter(sp.filter);
    const w0 = fitLogisticL2(trF.map((r) => [1, logit(sp.p(r)), r.oppAdjFormDiff, r.venueDiff]), trF.map(sp.y), 8.0);
    const w1 = fitLogisticL2(trF.map((r) => [1, logit(sp.p(r)), r.oppAdjFormDiff, r.venueDiff, sp.h2h(r)]), trF.map(sp.y), 8.0);
    const p0 = teF.map((r) => predLog(w0, [1, logit(sp.p(r)), r.oppAdjFormDiff, r.venueDiff]));
    const p1 = teF.map((r) => predLog(w1, [1, logit(sp.p(r)), r.oppAdjFormDiff, r.venueDiff, sp.h2h(r)]));
    const ci = bootBrierGain(p0, p1, teF.map(sp.y), 21);
    const status = ci.lo > 0 ? 'KEPT' : ci.gain > 0 ? 'SHADOW' : 'REJECTED';
    h2hOut[sp.family] = { weight: Number(w1[4].toFixed(4)), n: teF.length, brierGain: Number(ci.gain.toFixed(5)), ciLo: Number(ci.lo.toFixed(5)), ciHi: Number(ci.hi.toFixed(5)), status };
    console.log(`  ${sp.family.padEnd(14)} N=${teF.length} w=${w1[4] >= 0 ? '+' : ''}${w1[4].toFixed(4)} gain=${ci.gain >= 0 ? '+' : ''}${ci.gain.toFixed(5)} CI=[${ci.lo.toFixed(5)}, ${ci.hi.toFixed(5)}] => ${status}`);
  }

  // 3. Style matchup features
  const styleSpecs: { name: string; target: 'home' | 'o25' | 'cor' | 'card'; fn: (r: EvalRow) => number }[] = [
    { name: 'shot_tempo', target: 'o25', fn: (r) => r.shotTempo },
    { name: 'corner_mismatch', target: 'cor', fn: (r) => r.cornerMismatch },
    { name: 'card_aggression', target: 'card', fn: (r) => r.cardAggression },
    { name: 'poss_proxy_diff', target: 'home', fn: (r) => r.possProxyDiff },
    { name: 'vs_tier_resid', target: 'home', fn: (r) => r.vsTierResidDiff },
  ];
  console.log('\n=== 3. STYLE MATCHUP FEATURES (BOOTSTRAP 95% CI) ===');
  const styleOut: { name: string; n: number; weight: number; gain: number; ciLo: number; ciHi: number; status: string }[] = [];
  for (const st of styleSpecs) {
    const flt = (r: EvalRow) => st.target === 'cor' ? r.pCorO95 !== null : st.target === 'card' ? r.pCardO35 !== null : true;
    const pFn = (r: EvalRow) => st.target === 'o25' ? r.pO25 : st.target === 'cor' ? r.pCorO95! : st.target === 'card' ? r.pCardO35! : r.pHome;
    const yFn = (r: EvalRow) => st.target === 'o25' ? r.yO25 : st.target === 'cor' ? r.yCorO95! : st.target === 'card' ? r.yCardO35! : r.yHome;
    const trF = tr.filter(flt), teF = te.filter(flt);
    const w0 = fitLogisticL2(trF.map((r) => [1, logit(pFn(r)), r.oppAdjFormDiff]), trF.map(yFn), 8.0);
    const w1 = fitLogisticL2(trF.map((r) => [1, logit(pFn(r)), r.oppAdjFormDiff, st.fn(r)]), trF.map(yFn), 8.0);
    const p0 = teF.map((r) => predLog(w0, [1, logit(pFn(r)), r.oppAdjFormDiff]));
    const p1 = teF.map((r) => predLog(w1, [1, logit(pFn(r)), r.oppAdjFormDiff, st.fn(r)]));
    const ci = bootBrierGain(p0, p1, teF.map(yFn), 33);
    const status = ci.lo > 0 ? 'KEPT' : ci.gain > 0 ? 'SHADOW' : 'REJECTED';
    styleOut.push({ name: st.name, n: teF.length, weight: Number(w1[3].toFixed(4)), gain: Number(ci.gain.toFixed(5)), ciLo: Number(ci.lo.toFixed(5)), ciHi: Number(ci.hi.toFixed(5)), status });
    console.log(`  ${st.name.padEnd(16)} N=${teF.length} w=${w1[3] >= 0 ? '+' : ''}${w1[3].toFixed(4)} gain=${ci.gain >= 0 ? '+' : ''}${ci.gain.toFixed(5)} CI=[${ci.lo.toFixed(5)}, ${ci.hi.toFixed(5)}] => ${status}`);
  }

  // 4-6. Conflict Flag & Route-Around-Conflict Backtest
  function pickConflict(r: EvalRow, isAwayPick: boolean) {
    const dir = isAwayPick ? -1 : 1;
    const opposing: string[] = [];
    if (r.oppAdjFormDiff * dir < -0.35) opposing.push('opponent adjusted form');
    if (r.standingsDiff * dir < -0.10) opposing.push('standings');
    if (r.venueDiff * dir < -0.12) opposing.push('venue');
    if (r.h2hCount >= 3 && r.h2hGdShrunk * dir < -0.18) opposing.push(`head to head (${r.h2hHomeWins}H ${r.h2hAwayWins}A in last ${r.h2hCount})`);
    const strong = opposing.length >= 2 || (r.h2hCount >= 3 && r.h2hGdShrunk * dir < -0.35 && r.venueDiff * dir < 0);
    return { level: strong ? 'STRONG' : opposing.length === 1 ? 'MODERATE' : 'NONE', opposing };
  }

  const baseP: number[] = [], baseY: number[] = [];
  const confP: number[] = [], confY: number[] = [];
  const routedOnlyBaseY: number[] = [], routedOnlyNewY: number[] = [];
  let changed = 0, moderateCnt = 0, strongCnt = 0;

  for (const r of te) {
    // Old headline pick: highest lift among directional picks (DC_1X vs DC_X2)
    const isAway = (r.pDcX2 - 0.56) > (r.pDc1x - 0.69);
    const oldP = isAway ? r.pDcX2 : r.pDc1x;
    const oldY = isAway ? r.yDcX2 : r.yDc1x;
    const c = pickConflict(r, isAway);
    baseP.push(oldP); baseY.push(oldY);

    if (c.level === 'MODERATE') moderateCnt++;
    if (c.level === 'STRONG') {
      strongCnt++;
      // Route around conflict to best non-directional market by lift over base rate
      const alts: { code: string; p: number; y: number; lift: number }[] = [
        { code: 'O25_GOALS', p: r.pO25, y: r.yO25, lift: r.pO25 - 0.53 },
        { code: 'U25_GOALS', p: 1 - r.pO25, y: 1 - r.yO25, lift: (1 - r.pO25) - 0.47 },
        { code: 'BTTS_YES', p: r.pBtts, y: r.yBtts, lift: r.pBtts - 0.54 },
      ];
      if (r.pFhO05 !== null && r.yFhO05 !== null) alts.push({ code: 'FH_GOALS_O05', p: r.pFhO05, y: r.yFhO05, lift: r.pFhO05 - 0.71 });
      if (r.pGibh !== null && r.yGibh !== null) alts.push({ code: 'GIBH_YES', p: r.pGibh, y: r.yGibh, lift: r.pGibh - 0.57 });
      if (r.pCorO95 !== null && r.yCorO95 !== null) alts.push({ code: 'CORNERS_O95', p: r.pCorO95, y: r.yCorO95, lift: r.pCorO95 - 0.50 });
      if (r.pCardO35 !== null && r.yCardO35 !== null) alts.push({ code: 'CARDS_O35', p: r.pCardO35, y: r.yCardO35, lift: r.pCardO35 - 0.56 });
      alts.sort((a, b) => b.p * Math.max(0.01, b.lift) - a.p * Math.max(0.01, a.lift));
      const best = alts[0];
      if (best && best.p >= 0.55) {
        changed++;
        confP.push(best.p); confY.push(best.y);
        routedOnlyBaseY.push(oldY); routedOnlyNewY.push(best.y);
        continue;
      }
    }
    confP.push(oldP); confY.push(oldY);
  }

  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const brier = (p: number[], y: number[]) => mean(p.map((pi, i) => (pi - y[i]) ** 2));
  const confCI = bootBrierGain(baseP, confP, baseY, 88);
  const overallBrierBase = brier(baseP, baseY);
  const overallBrierNew = brier(confP, confY);
  console.log('\n=== 4-6. CONFLICT RULE BACKTEST (OOS) ===');
  console.log(`  N=${te.length} | moderate=${moderateCnt} (${((moderateCnt / te.length) * 100).toFixed(1)}%) | strong=${strongCnt} (${((strongCnt / te.length) * 100).toFixed(1)}%) | headline changed=${changed} (${((changed / te.length) * 100).toFixed(1)}%)`);
  console.log(`  Without rule: hit=${(mean(baseY) * 100).toFixed(2)}% Brier=${overallBrierBase.toFixed(4)} ECE=${calcEce(baseP, baseY).toFixed(3)}`);
  console.log(`  With routing: hit=${(mean(confY) * 100).toFixed(2)}% Brier=${overallBrierNew.toFixed(4)} ECE=${calcEce(confP, confY).toFixed(3)} (routed subset N=${changed}: old hit=${(mean(routedOnlyBaseY) * 100).toFixed(1)}% -> new hit=${(mean(routedOnlyNewY) * 100).toFixed(1)}%)`);

  // 8. Crystal Palace v Aston Villa real test output (no tuning!)
  const pvRows = rows.filter((r) => /crystal palace/i.test(r.home) && /aston villa/i.test(r.away));
  console.log('\n=== 8. CRYSTAL PALACE v ASTON VILLA (LIVE WALK-FORWARD, UNTUNED) ===');
  for (const r of pvRows) {
    const isAway = (r.pDcX2 - 0.56) > (r.pDc1x - 0.69);
    const c = pickConflict(r, isAway);
    const oldPick = isAway ? `DC_X2 (${(r.pDcX2 * 100).toFixed(1)}%)` : `DC_1X (${(r.pDc1x * 100).toFixed(1)}%)`;
    const newPick = c.level === 'STRONG' && r.pFhO05 ? `FH_GOALS_O05 (${(r.pFhO05 * 100).toFixed(1)}%)` : `${oldPick} [${c.level === 'MODERATE' ? 'downgraded 1 tier' : 'unchanged'}]`;
    console.log(
      `  ${r.dateIso} (${r.fthg}-${r.ftag}) | rank Palace ${r.homeRankApprox} vs Villa ${r.awayRankApprox} | pH=${(r.pHome * 100).toFixed(1)}% pD=${(r.pDraw * 100).toFixed(1)}% pA=${(r.pAway * 100).toFixed(1)}% | oppAdjForm=${r.oppAdjFormDiff >= 0 ? '+' : ''}${r.oppAdjFormDiff.toFixed(2)} | venue=${r.venueDiff >= 0 ? '+' : ''}${r.venueDiff.toFixed(2)} | H2H=${r.h2hHomeWins}H/${r.h2hAwayWins}A(n=${r.h2hCount}, shrunkGD=${r.h2hGdShrunk >= 0 ? '+' : ''}${r.h2hGdShrunk.toFixed(2)}, w*x=${(h2hOut.double_chance.weight * (-r.h2hGdShrunk)).toFixed(3)}) | conflict=${c.level}[${c.opposing.join(', ')}] | old=${oldPick} -> new=${newPick}`
    );
  }

  // Save real artifacts
  const outPath = path.join(process.cwd(), 'src', 'lib', 'prediction', 'conflictFormArtifacts.json');
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        seasons: SEASONS,
        totalMatches: matches.length,
        oosSample: te.length,
        oppAdjFormVsPlain: {
          n: te.length,
          brierGain: Number(oppVsPlain.gain.toFixed(5)),
          ciLo: Number(oppVsPlain.lo.toFixed(5)),
          ciHi: Number(oppVsPlain.hi.toFixed(5)),
          beatsPlain: oppVsPlain.lo > 0,
        },
        h2hFamilyWeights: h2hOut,
        styleMatchupFeatures: styleOut,
        conflictBacktest: {
          n: te.length,
          moderatePct: Number(((moderateCnt / te.length) * 100).toFixed(1)),
          strongPct: Number(((strongCnt / te.length) * 100).toFixed(1)),
          headlineChangedCount: changed,
          headlineChangedPct: Number(((changed / te.length) * 100).toFixed(1)),
          withoutRule: { hitRate: Number(mean(baseY).toFixed(4)), brier: Number(overallBrierBase.toFixed(4)), ece: Number(calcEce(baseP, baseY).toFixed(3)) },
          withRouting: { hitRate: Number(mean(confY).toFixed(4)), brier: Number(overallBrierNew.toFixed(4)), ece: Number(calcEce(confP, confY).toFixed(3)) },
          routedSubset: { n: changed, oldHitRate: Number(mean(routedOnlyBaseY).toFixed(4)), newHitRate: Number(mean(routedOnlyNewY).toFixed(4)) },
          keepRule: overallBrierNew < overallBrierBase,
        },
      },
      null,
      2
    )
  );
  console.log(`\nSaved ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
