/**
 * MODEL OVERHAUL — PHASE 1 (Walk-Forward Dataset & Miss Audit) + PHASE 2 (L2 Logistic Stacker, Feature Ablation, 4-Way Comparison).
 * Uses live football-data.co.uk CSVs (E0, E1, SP1, D1, I1, F1; seasons 2324, 2425, 2526).
 *
 * STRICT LEAKAGE EXCLUSION:
 *  - Closing odds (PSCH/D/A, B365CH/D/A, PC>2.5, AHCh, PAHCH/A, MaxC*, AvgC*) are NEVER read.
 *  - Only pre-match opening/listed odds (PSH/PSD/PSA or B365H/D/A, P>2.5/P<2.5 or B365>2.5/<2.5, AHh + PAHH/PAHA) are used.
 *  - All team, venue, shots-on-target, form, standings, H2H, referee, and league stats use strictly prior matches (t < i).
 *
 * Outputs learned data-driven weights & real miss audit to src/lib/prediction/stackerArtifacts.json.
 * Run: npx tsx scripts/overhaul_stacker_and_audit.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { calculateCorners1X2, dixonColesTau, negBinomialProb, poissonProb } from '../src/lib/prediction/math';

const LEAGUES: { div: string; code: string }[] = [
  { div: 'E0', code: 'PL' },
  { div: 'E1', code: 'ELC' },
  { div: 'SP1', code: 'PD' },
  { div: 'D1', code: 'BL1' },
  { div: 'I1', code: 'SA' },
  { div: 'F1', code: 'FL1' },
];
const SEASONS = ['2324', '2425', '2526'];

interface RawMatch {
  league: string;
  div: string;
  season: string;
  dateMs: number;
  dateIso: string;
  home: string;
  away: string;
  fthg: number;
  ftag: number;
  hthg: number | null;
  htag: number | null;
  hst: number | null;
  ast: number | null;
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
  referee: string;
  // Pre-match ONLY (closing odds strictly excluded)
  oh: number | null;
  od: number | null;
  oa: number | null;
  oo25: number | null;
  ou25: number | null;
  ahh: number | null;
  oahh: number | null;
  oaha: number | null;
}

function fetchUrl(url: string, redirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'CalibrallOverhaul/1.0' } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
          const next = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          res.resume();
          resolve(fetchUrl(next, redirects - 1));
          return;
        }
        if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode}`)); return; }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve(body));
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
const pickOdds = (a: number | null, b: number | null): number | null =>
  a !== null && a > 1.01 ? a : b !== null && b > 1.01 ? b : null;

function parseDate(raw: string): { iso: string; ms: number } | null {
  const m = (raw || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
  const iso = `${yyyy}-${mm}-${dd}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? { iso, ms } : null;
}

const eps = 1e-5;
const clip = (p: number) => Math.max(eps, Math.min(1 - eps, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));

function devig(odds: number[]): number[] {
  const inv = odds.map((o) => 1 / o);
  const s = inv.reduce((a, b) => a + b, 0);
  return inv.map((x) => x / s);
}

function dcMatrix(lam: number, mu: number, rho = -0.11, maxG = 7): number[][] {
  const m: number[][] = [];
  let sum = 0;
  for (let h = 0; h <= maxG; h++) {
    m[h] = [];
    for (let a = 0; a <= maxG; a++) {
      const v = poissonProb(lam, h) * poissonProb(mu, a) * dixonColesTau(h, a, lam, mu, rho);
      m[h][a] = v;
      sum += v;
    }
  }
  for (let h = 0; h <= maxG; h++) for (let a = 0; a <= maxG; a++) m[h][a] /= sum;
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

// L2-regularised logistic regression via Newton-IRLS (deterministic, fast, exact)
function fitLogisticL2(X: number[][], y: number[], l2 = 4.0, iters = 18): number[] {
  const n = X.length;
  if (n === 0) return [];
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
        const xij = xi[j] * wt;
        for (let k = j; k < d; k++) H[j][k] += xij * xi[k];
      }
    }
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < j; k++) H[j][k] = H[k][j];
      if (j > 0) {
        g[j] += l2 * w[j];
        H[j][j] += l2;
      } else {
        H[0][0] += 1e-4;
      }
    }
    // Gaussian elimination with partial pivoting
    const A = H.map((row, r) => [...row, g[r]]);
    for (let col = 0; col < d; col++) {
      let piv = col;
      for (let r = col + 1; r < d; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
      if (piv !== col) [A[col], A[piv]] = [A[piv], A[col]];
      const diag = A[col][col];
      if (Math.abs(diag) < 1e-10) continue;
      for (let r = col + 1; r < d; r++) {
        const f = A[r][col] / diag;
        for (let c = col; c <= d; c++) A[r][c] -= f * A[col][c];
      }
    }
    const step = new Array<number>(d).fill(0);
    for (let r = d - 1; r >= 0; r--) {
      let s = A[r][d];
      for (let c = r + 1; c < d; c++) s -= A[r][c] * step[c];
      step[r] = Math.abs(A[r][r]) > 1e-10 ? s / A[r][r] : 0;
    }
    let maxStep = 0;
    for (let j = 0; j < d; j++) {
      w[j] -= step[j];
      if (Math.abs(step[j]) > maxStep) maxStep = Math.abs(step[j]);
    }
    if (maxStep < 1e-6) break;
  }
  return w;
}

const predictLogistic = (w: number[], x: number[]) => {
  let z = 0;
  for (let j = 0; j < w.length; j++) z += w[j] * x[j];
  return sigmoid(z);
};

interface Sample {
  league: string;
  dateIso: string;
  home: string;
  away: string;
  market: string;
  family: string;
  pGoals: number;
  pShots: number;
  pMarket: number | null;
  odds: number | null;
  pBase: number;
  formDiff: number;
  standingsDiff: number;
  venueDiff: number;
  h2hDiff: number;
  h2hCount: number;
  refCardsDiff: number;
  histQuality: number;
  restDiff: number;
  y: number;
  priceBand: string;
}

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
}

function evalProbs(preds: number[], ys: number[]) {
  const n = preds.length;
  let brier = 0, ll = 0;
  const bins = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));
  for (let i = 0; i < n; i++) {
    const p = clip(preds[i]);
    const y = ys[i];
    brier += (p - y) ** 2;
    ll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    const bi = Math.min(9, Math.max(0, Math.floor(p * 10)));
    bins[bi].c++; bins[bi].sp += p; bins[bi].sy += y;
  }
  const ece = bins.reduce((a, b) => (b.c > 0 ? a + (b.c / n) * Math.abs(b.sp / b.c - b.sy / b.c) : a), 0);
  return { n, brier: brier / n, logLoss: ll / n, ece };
}

function bootDiffCI(a: number[], b: number[], ys: number[], seed = 42) {
  // positive => b has LOWER (better) Brier than a
  const n = ys.length;
  const diffs = new Float64Array(n);
  for (let i = 0; i < n; i++) diffs[i] = (a[i] - ys[i]) ** 2 - (b[i] - ys[i]) ** 2;
  const B = 400;
  const rand = seededRand(seed);
  const out = new Float64Array(B);
  for (let k = 0; k < B; k++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(rand() * n)];
    out[k] = s / n;
  }
  out.sort();
  return {
    mean: diffs.reduce((x, y) => x + y, 0) / n,
    lo: out[Math.floor(0.025 * B)],
    hi: out[Math.floor(0.975 * B)],
  };
}

async function main() {
  const allMatches: RawMatch[] = [];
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
          allMatches.push({
            league: lg.code, div: lg.div, season,
            dateMs: dt.ms, dateIso: dt.iso,
            home: c[gi('HomeTeam')], away: c[gi('AwayTeam')],
            fthg, ftag,
            hthg: num(c[gi('HTHG')]), htag: num(c[gi('HTAG')]),
            hst: num(c[gi('HST')]), ast: num(c[gi('AST')]),
            hc: num(c[gi('HC')]), ac: num(c[gi('AC')]),
            hy: num(c[gi('HY')]), ay: num(c[gi('AY')]),
            hr: num(c[gi('HR')]), ar: num(c[gi('AR')]),
            referee: c[gi('Referee')] || '',
            // STRICTLY PRE-MATCH ODDS (closing columns PSCH/B365CH/etc. excluded)
            oh: pickOdds(num(c[gi('PSH')]), num(c[gi('B365H')])),
            od: pickOdds(num(c[gi('PSD')]), num(c[gi('B365D')])),
            oa: pickOdds(num(c[gi('PSA')]), num(c[gi('B365A')])),
            oo25: pickOdds(num(c[gi('P>2.5')]), num(c[gi('B365>2.5')])),
            ou25: pickOdds(num(c[gi('P<2.5')]), num(c[gi('B365<2.5')])),
            ahh: num(c[gi('AHh')]),
            oahh: pickOdds(num(c[gi('PAHH')]), num(c[gi('B365AHH')])),
            oaha: pickOdds(num(c[gi('PAHA')]), num(c[gi('B365AHA')])),
          });
        }
      } catch (e: unknown) {
        console.warn(`skip ${lg.div} ${season}: ${(e as Error).message}`);
      }
    }
  }
  allMatches.sort((a, b) => a.dateMs - b.dateMs);
  console.log(`Loaded ${allMatches.length} matches strictly ordered by date (closing odds excluded).`);

  interface TState {
    hgf: number; hga: number; hn: number; hpts: number;
    agf: number; aga: number; an: number; apts: number;
    hsot: number; hsota: number; asot: number; asota: number; sn: number;
    hcf: number; hca: number; hcn: number; acf: number; aca: number; acn: number;
    cardF: number; cardN: number;
    h1g: number; totg: number;
    recentPts: number[];
    seasonPts: Map<string, { pts: number; n: number }>;
    lastMs: number | null;
  }
  interface LState {
    hg: number; ag: number; n: number;
    sot: number; sotG: number; sotN: number;
    hc: number; ac: number; cn: number;
    cards: number; cardN: number;
    h1: number; totHt: number;
    baseHits: Record<string, { hit: number; n: number }>;
  }

  const teams = new Map<string, TState>();
  const leagues = new Map<string, LState>();
  const h2h = new Map<string, { gdSum: number; n: number }>();
  const refs = new Map<string, { cards: number; n: number }>();

  const gt = (lg: string, name: string): TState => {
    const k = `${lg}::${name}`;
    let t = teams.get(k);
    if (!t) {
      t = {
        hgf: 0, hga: 0, hn: 0, hpts: 0, agf: 0, aga: 0, an: 0, apts: 0,
        hsot: 0, hsota: 0, asot: 0, asota: 0, sn: 0,
        hcf: 0, hca: 0, hcn: 0, acf: 0, aca: 0, acn: 0,
        cardF: 0, cardN: 0, h1g: 0, totg: 0,
        recentPts: [], seasonPts: new Map(), lastMs: null,
      };
      teams.set(k, t);
    }
    return t;
  };
  const gl = (lg: string): LState => {
    let s = leagues.get(lg);
    if (!s) {
      s = { hg: 0, ag: 0, n: 0, sot: 0, sotG: 0, sotN: 0, hc: 0, ac: 0, cn: 0, cards: 0, cardN: 0, h1: 0, totHt: 0, baseHits: {} };
      leagues.set(lg, s);
    }
    return s;
  };
  const getBase = (ls: LState, mkt: string, fallback: number) => {
    const b = ls.baseHits[mkt];
    return b && b.n >= 30 ? (b.hit + 10 * fallback) / (b.n + 10) : fallback;
  };
  const addBase = (ls: LState, mkt: string, y: number) => {
    const b = ls.baseHits[mkt] ?? { hit: 0, n: 0 };
    b.hit += y; b.n++;
    ls.baseHits[mkt] = b;
  };

  const samples: Sample[] = [];
  const PRIOR = 8;

  // Real-world example lookup (e.g., Crystal Palace vs Aston Villa) — audit only, never tuned
  const palaceVillaCases: string[] = [];

  for (const m of allMatches) {
    const ls = gl(m.league);
    const ht = gt(m.league, m.home);
    const at = gt(m.league, m.away);
    const pairKey = m.home < m.away ? `${m.league}:${m.home}|${m.away}` : `${m.league}:${m.away}|${m.home}`;
    const pairSign = m.home < m.away ? 1 : -1;
    const hRec = h2h.get(pairKey) ?? { gdSum: 0, n: 0 };

    if (ls.n >= 60 && ht.hn >= 5 && at.an >= 5) {
      const avgH = ls.hg / ls.n;
      const avgA = ls.ag / ls.n;
      const lamG = Math.max(0.25, Math.min(4.2, avgH * ((ht.hgf + PRIOR * avgH) / (ht.hn + PRIOR) / avgH) * ((at.aga + PRIOR * avgH) / (at.an + PRIOR) / avgH)));
      const muG = Math.max(0.20, Math.min(3.8, avgA * ((at.agf + PRIOR * avgA) / (at.an + PRIOR) / avgA) * ((ht.hga + PRIOR * avgA) / (ht.hn + PRIOR) / avgA)));
      const matG = dcMatrix(lamG, muG);

      // Shots-on-target sub-model
      let lamS = lamG, muS = muG;
      if (ls.sotN >= 60 && ls.sot > 0) {
        const avgSot = ls.sot / (2 * ls.sotN);
        const conv = ls.sotG / ls.sot;
        const hSotF = (ht.hsot + PRIOR * avgSot) / (ht.hn + PRIOR);
        const hSotA = (ht.hsota + PRIOR * avgSot) / (ht.hn + PRIOR);
        const aSotF = (at.asot + PRIOR * avgSot) / (at.an + PRIOR);
        const aSotA = (at.asota + PRIOR * avgSot) / (at.an + PRIOR);
        lamS = Math.max(0.25, Math.min(4.2, (hSotF * aSotA / avgSot) * conv * 1.04));
        muS = Math.max(0.20, Math.min(3.8, (aSotF * hSotA / avgSot) * conv * 0.96));
      }
      const matS = dcMatrix(lamS, muS);

      const sumMat = (mat: number[][]) => {
        let pH = 0, pD = 0, pA = 0, pO25 = 0, pBtts = 0, pHO15 = 0;
        for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) {
          const p = mat[h][a];
          if (h > a) pH += p; else if (h === a) pD += p; else pA += p;
          if (h + a > 2.5) pO25 += p;
          if (h >= 1 && a >= 1) pBtts += p;
          if (h >= 2) pHO15 += p;
        }
        return { pH, pD, pA, pO25, pBtts, pHO15 };
      };
      const sg = sumMat(matG);
      const ss = sumMat(matS);

      // Independent contextual features (strictly pre-match)
      const ppg5 = (arr: number[]) => arr.length === 0 ? 1.35 : (arr.slice(-5).reduce((a, b) => a + b, 0) + 3 * 1.35) / (Math.min(5, arr.length) + 3);
      const formDiff = (ppg5(ht.recentPts) - ppg5(at.recentPts)) / 3;
      const hs = ht.seasonPts.get(m.season) ?? { pts: 0, n: 0 };
      const as = at.seasonPts.get(m.season) ?? { pts: 0, n: 0 };
      const standingsDiff = ((hs.pts + 6 * 1.35) / (hs.n + 6) - (as.pts + 6 * 1.35) / (as.n + 6)) / 3;
      const hVenuePpg = (ht.hpts + 5 * 1.55) / (ht.hn + 5);
      const aVenuePpg = (at.apts + 5 * 1.15) / (at.an + 5);
      const venueDiff = (hVenuePpg - aVenuePpg) / 3;
      const h2hDiff = (hRec.gdSum * pairSign) / (hRec.n + 6);
      const histQuality = Math.min(1, Math.min(ht.hn, at.an) / 20);
      const hRest = ht.lastMs ? Math.min(14, (m.dateMs - ht.lastMs) / 86_400_000) : 7;
      const aRest = at.lastMs ? Math.min(14, (m.dateMs - at.lastMs) / 86_400_000) : 7;
      const restDiff = (hRest - aRest) / 7;
      const lgAvgCards = ls.cardN > 0 ? ls.cards / ls.cardN : 4.1;
      const rRec = m.referee ? refs.get(m.referee) : undefined;
      const refExp = rRec ? (rRec.cards + 8 * lgAvgCards) / (rRec.n + 8) : lgAvgCards;
      const refCardsDiff = (refExp - lgAvgCards) / 2;

      const common = {
        league: m.league, dateIso: m.dateIso, home: m.home, away: m.away,
        formDiff, standingsDiff, venueDiff, h2hDiff, h2hCount: hRec.n,
        refCardsDiff, histQuality, restDiff,
      };

      const band = (p: number | null, fallbackP: number) => {
        const v = p ?? fallbackP;
        if (v >= 0.65) return 'heavy_fav(65%+)';
        if (v >= 0.50) return 'slight_fav(50-65%)';
        if (v >= 0.35) return 'balanced(35-50%)';
        return 'underdog(<35%)';
      };

      // 1X2 & Double Chance
      if (m.oh && m.od && m.oa) {
        const [kH, kD, kA] = devig([m.oh, m.od, m.oa]);
        const dc1xOdds = 1 / (1 / m.oh + 1 / m.od);
        const dcx2Odds = 1 / (1 / m.oa + 1 / m.od);
        samples.push({ ...common, market: '1X2_HOME', family: 'result_dc', pGoals: sg.pH, pShots: ss.pH, pMarket: kH, odds: m.oh, pBase: getBase(ls, '1X2_HOME', 0.44), y: m.fthg > m.ftag ? 1 : 0, priceBand: band(kH, sg.pH) });
        samples.push({ ...common, market: '1X2_AWAY', family: 'result_dc', pGoals: sg.pA, pShots: ss.pA, pMarket: kA, odds: m.oa, pBase: getBase(ls, '1X2_AWAY', 0.30), y: m.ftag > m.fthg ? 1 : 0, priceBand: band(kA, sg.pA) });
        samples.push({ ...common, market: 'DC_1X', family: 'result_dc', pGoals: sg.pH + sg.pD, pShots: ss.pH + ss.pD, pMarket: kH + kD, odds: dc1xOdds, pBase: getBase(ls, 'DC_1X', 0.69), y: m.fthg >= m.ftag ? 1 : 0, priceBand: band(kH + kD, sg.pH + sg.pD) });
        samples.push({ ...common, market: 'DC_X2', family: 'result_dc', pGoals: sg.pA + sg.pD, pShots: ss.pA + ss.pD, pMarket: kA + kD, odds: dcx2Odds, pBase: getBase(ls, 'DC_X2', 0.56), y: m.ftag >= m.fthg ? 1 : 0, priceBand: band(kA + kD, sg.pA + sg.pD) });

        if (/crystal palace/i.test(m.home) && /aston villa/i.test(m.away)) {
          palaceVillaCases.push(`${m.dateIso} ${m.home} ${m.fthg}-${m.ftag} ${m.away} | DC_X2 model=${((sg.pA + sg.pD) * 100).toFixed(1)}% mkt=${((kA + kD) * 100).toFixed(1)}% hit=${m.ftag >= m.fthg ? 'Y' : 'N'}`);
        }
      }

      // Handicap
      if (m.ahh !== null && m.oahh && m.oaha) {
        const [kAH] = devig([m.oahh, m.oaha]);
        const ev = (mat: number[][]) => {
          let s = 0;
          for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) s += mat[h][a] * ahPayoff(h, a, m.ahh!);
          return s;
        };
        samples.push({ ...common, market: 'AH_HOME', family: 'handicap', pGoals: ev(matG), pShots: ev(matS), pMarket: kAH, odds: m.oahh, pBase: 0.50, y: ahPayoff(m.fthg, m.ftag, m.ahh), priceBand: band(kAH, 0.5) });
      }

      // Goals O2.5
      if (m.oo25 && m.ou25) {
        const [kO] = devig([m.oo25, m.ou25]);
        samples.push({ ...common, market: 'O25_GOALS', family: 'goals_totals', pGoals: sg.pO25, pShots: ss.pO25, pMarket: kO, odds: m.oo25, pBase: getBase(ls, 'O25_GOALS', 0.53), y: m.fthg + m.ftag > 2.5 ? 1 : 0, priceBand: band(kO, sg.pO25) });
      }

      // Team Goals (Home O1.5 — market-free in CSV)
      samples.push({ ...common, market: 'TEAM_HOME_O15', family: 'team_goals', pGoals: sg.pHO15, pShots: ss.pHO15, pMarket: null, odds: null, pBase: getBase(ls, 'TEAM_HOME_O15', 0.46), y: m.fthg >= 2 ? 1 : 0, priceBand: band(null, sg.pHO15) });

      // BTTS (market-free in CSV)
      samples.push({ ...common, market: 'BTTS_YES', family: 'btts', pGoals: sg.pBtts, pShots: ss.pBtts, pMarket: null, odds: null, pBase: getBase(ls, 'BTTS_YES', 0.54), y: m.fthg >= 1 && m.ftag >= 1 ? 1 : 0, priceBand: band(null, sg.pBtts) });

      // Corners (market-free in CSV)
      if (m.hc !== null && m.ac !== null && ls.cn >= 60 && ht.hcn >= 5 && at.acn >= 5) {
        const avgHc = ls.hc / ls.cn, avgAc = ls.ac / ls.cn;
        const eHc = Math.max(1.5, Math.min(11, avgHc * ((ht.hcf + PRIOR * avgHc) / (ht.hcn + PRIOR) / avgHc) * ((at.aca + PRIOR * avgHc) / (at.acn + PRIOR) / avgHc)));
        const eAc = Math.max(1.2, Math.min(10, avgAc * ((at.acf + PRIOR * avgAc) / (at.acn + PRIOR) / avgAc) * ((ht.hca + PRIOR * avgAc) / (ht.hcn + PRIOR) / avgAc)));
        const pCO95 = nbOver(eHc + eAc, 9.5, 0.085);
        const c1x2 = calculateCorners1X2(eHc, eAc, 0.085);
        samples.push({ ...common, market: 'CORNERS_O95', family: 'corners', pGoals: pCO95, pShots: pCO95, pMarket: null, odds: null, pBase: getBase(ls, 'CORNERS_O95', 0.50), y: m.hc + m.ac > 9.5 ? 1 : 0, priceBand: band(null, pCO95) });
        samples.push({ ...common, market: 'CORNERS_1X2_HOME', family: 'corners', pGoals: c1x2.home, pShots: ss.pH, pMarket: null, odds: null, pBase: getBase(ls, 'CORNERS_1X2_HOME', 0.55), y: m.hc > m.ac ? 1 : 0, priceBand: band(null, c1x2.home) });
      }

      // Cards (market-free in CSV; Over 3.5 — no under bookings)
      if (m.hy !== null && m.ay !== null && ls.cardN >= 60 && ht.cardN >= 5 && at.cardN >= 5) {
        const halfLg = lgAvgCards / 2;
        const eH = (ht.cardF + PRIOR * halfLg) / (ht.cardN + PRIOR);
        const eA = (at.cardF + PRIOR * halfLg) / (at.cardN + PRIOR);
        const pCdBase = nbOver(eH + eA, 3.5, 0.045);
        const totCards = m.hy + m.ay + 2 * ((m.hr ?? 0) + (m.ar ?? 0));
        samples.push({ ...common, market: 'CARDS_O35', family: 'cards', pGoals: pCdBase, pShots: pCdBase, pMarket: null, odds: null, pBase: getBase(ls, 'CARDS_O35', 0.56), y: totCards > 3.5 ? 1 : 0, priceBand: band(null, pCdBase) });
      }

      // Half markets (market-free in CSV)
      if (m.hthg !== null && m.htag !== null && ls.totHt > 50) {
        const lgShare = ls.h1 / ls.totHt;
        const share = ((ht.h1g + at.h1g) + 40 * lgShare) / ((ht.totg + at.totg) + 40);
        const l1 = (lamG + muG) * share, l2 = (lamG + muG) * (1 - share);
        const s1 = (lamS + muS) * share, s2 = (lamS + muS) * (1 - share);
        const h1t = m.hthg + m.htag;
        const h2h = m.fthg - m.hthg, h2a = m.ftag - m.htag;
        samples.push({ ...common, market: 'FH_GOALS_O05', family: 'half_markets', pGoals: 1 - Math.exp(-l1), pShots: 1 - Math.exp(-s1), pMarket: null, odds: null, pBase: getBase(ls, 'FH_GOALS_O05', 0.71), y: h1t >= 1 ? 1 : 0, priceBand: band(null, 1 - Math.exp(-l1)) });
        samples.push({ ...common, market: 'GIBH_YES', family: 'half_markets', pGoals: (1 - Math.exp(-l1)) * (1 - Math.exp(-l2)), pShots: (1 - Math.exp(-s1)) * (1 - Math.exp(-s2)), pMarket: null, odds: null, pBase: getBase(ls, 'GIBH_YES', 0.57), y: h1t >= 1 && (h2h + h2a) >= 1 ? 1 : 0, priceBand: band(null, (1 - Math.exp(-l1)) * (1 - Math.exp(-l2))) });
      }
    }

    // Update states strictly AFTER prediction
    ls.hg += m.fthg; ls.ag += m.ftag; ls.n++;
    const hPt = m.fthg > m.ftag ? 3 : m.fthg === m.ftag ? 1 : 0;
    const aPt = m.ftag > m.fthg ? 3 : m.fthg === m.ftag ? 1 : 0;
    ht.hgf += m.fthg; ht.hga += m.ftag; ht.hn++; ht.hpts += hPt; ht.recentPts.push(hPt); ht.lastMs = m.dateMs;
    at.agf += m.ftag; at.aga += m.fthg; at.an++; at.apts += aPt; at.recentPts.push(aPt); at.lastMs = m.dateMs;
    const hsRec = ht.seasonPts.get(m.season) ?? { pts: 0, n: 0 }; hsRec.pts += hPt; hsRec.n++; ht.seasonPts.set(m.season, hsRec);
    const asRec = at.seasonPts.get(m.season) ?? { pts: 0, n: 0 }; asRec.pts += aPt; asRec.n++; at.seasonPts.set(m.season, asRec);

    hRec.gdSum += (m.fthg - m.ftag) * pairSign; hRec.n++; h2h.set(pairKey, hRec);
    if (m.hst !== null && m.ast !== null) {
      ls.sot += m.hst + m.ast; ls.sotG += m.fthg + m.ftag; ls.sotN++;
      ht.hsot += m.hst; ht.hsota += m.ast; at.asot += m.ast; at.asota += m.hst; ht.sn++; at.sn++;
    }
    if (m.hc !== null && m.ac !== null) {
      ls.hc += m.hc; ls.ac += m.ac; ls.cn++;
      ht.hcf += m.hc; ht.hca += m.ac; ht.hcn++; at.acf += m.ac; at.aca += m.hc; at.acn++;
      addBase(ls, 'CORNERS_O95', m.hc + m.ac > 9.5 ? 1 : 0);
      addBase(ls, 'CORNERS_1X2_HOME', m.hc > m.ac ? 1 : 0);
    }
    if (m.hy !== null && m.ay !== null) {
      const hC = m.hy + 2 * (m.hr ?? 0), aC = m.ay + 2 * (m.ar ?? 0);
      ls.cards += hC + aC; ls.cardN++;
      ht.cardF += hC; ht.cardN++; at.cardF += aC; at.cardN++;
      if (m.referee) { const rr = refs.get(m.referee) ?? { cards: 0, n: 0 }; rr.cards += hC + aC; rr.n++; refs.set(m.referee, rr); }
      addBase(ls, 'CARDS_O35', hC + aC > 3.5 ? 1 : 0);
    }
    if (m.hthg !== null && m.htag !== null) {
      const h1 = m.hthg + m.htag, ft = m.fthg + m.ftag;
      ls.h1 += h1; ls.totHt += ft; ht.h1g += h1; ht.totg += ft; at.h1g += h1; at.totg += ft;
      addBase(ls, 'FH_GOALS_O05', h1 >= 1 ? 1 : 0);
      addBase(ls, 'GIBH_YES', h1 >= 1 && ft - h1 >= 1 ? 1 : 0);
    }
    addBase(ls, '1X2_HOME', m.fthg > m.ftag ? 1 : 0);
    addBase(ls, '1X2_AWAY', m.ftag > m.fthg ? 1 : 0);
    addBase(ls, 'DC_1X', m.fthg >= m.ftag ? 1 : 0);
    addBase(ls, 'DC_X2', m.ftag >= m.fthg ? 1 : 0);
    addBase(ls, 'O25_GOALS', m.fthg + m.ftag > 2.5 ? 1 : 0);
    addBase(ls, 'TEAM_HOME_O15', m.fthg >= 2 ? 1 : 0);
    addBase(ls, 'BTTS_YES', m.fthg >= 1 && m.ftag >= 1 ? 1 : 0);
  }

  // ===== PHASE 1: MISS AUDIT (Worst-calibrated segments, min N=40) =====
  const segMap = new Map<string, { market: string; league: string; band: string; sp: number; sy: number; n: number }>();
  for (const s of samples) {
    const k = `${s.market}|${s.league}|${s.priceBand}`;
    const rec = segMap.get(k) ?? { market: s.market, league: s.league, band: s.priceBand, sp: 0, sy: 0, n: 0 };
    rec.sp += s.pGoals; rec.sy += s.y; rec.n++;
    segMap.set(k, rec);
  }
  const worstSegments = Array.from(segMap.values())
    .filter((r) => r.n >= 40)
    .map((r) => ({
      market: r.market,
      league: r.league,
      band: r.band,
      n: r.n,
      predicted: Number((r.sp / r.n).toFixed(4)),
      actual: Number((r.sy / r.n).toFixed(4)),
      gap: Number(((r.sp - r.sy) / r.n).toFixed(4)), // positive => overconfident
    }))
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
    .slice(0, 10);

  // Away DC (DC_X2) overconfidence audit overall & heavy fav
  const dcX2All = samples.filter((s) => s.market === 'DC_X2');
  const dcX2Fav = dcX2All.filter((s) => s.pGoals >= 0.65);
  const dcX2FavPred = dcX2Fav.reduce((a, b) => a + b.pGoals, 0) / Math.max(1, dcX2Fav.length);
  const dcX2FavAct = dcX2Fav.reduce((a, b) => a + b.y, 0) / Math.max(1, dcX2Fav.length);

  console.log('\n=== PHASE 1: CRYSTAL PALACE vs ASTON VILLA EXAMPLES (AUDIT ONLY) ===');
  for (const line of palaceVillaCases) console.log(' ', line);
  console.log(`  DC_X2 overall heavy-fav (p>=65%): N=${dcX2Fav.length}, pred=${(dcX2FavPred * 100).toFixed(1)}%, actual=${(dcX2FavAct * 100).toFixed(1)}%, gap=${((dcX2FavPred - dcX2FavAct) * 100).toFixed(1)}pp`);

  console.log('\n=== PHASE 1: TOP 10 WORST-CALIBRATED SEGMENTS (N>=40) ===');
  for (const w of worstSegments) {
    console.log(`  ${w.market.padEnd(16)} ${w.league.padEnd(4)} ${w.band.padEnd(18)} N=${String(w.n).padStart(4)} pred=${(w.predicted * 100).toFixed(1)}% act=${(w.actual * 100).toFixed(1)}% gap=${w.gap > 0 ? '+' : ''}${(w.gap * 100).toFixed(1)}pp`);
  }

  // ===== PHASE 2: REGULARIZED LOGISTIC STACKER (strict chronological 45/55 train/test split) =====
  const marketsList = [
    '1X2_HOME', '1X2_AWAY', 'DC_1X', 'DC_X2', 'AH_HOME', 'O25_GOALS',
    'TEAM_HOME_O15', 'BTTS_YES', 'CORNERS_O95', 'CORNERS_1X2_HOME', 'CARDS_O35', 'FH_GOALS_O05', 'GIBH_YES',
  ];

  // Feature ablation on OOS Brier (without market, pooled across result_dc + goals_totals + btts + cards)
  const ablateTargets = [
    { name: 'shots', mkts: ['1X2_HOME', '1X2_AWAY', 'DC_1X', 'DC_X2', 'O25_GOALS', 'BTTS_YES'], fn: (s: Sample) => logit(s.pShots) - logit(s.pGoals) },
    { name: 'form', mkts: ['1X2_HOME', '1X2_AWAY', 'DC_1X', 'DC_X2'], fn: (s: Sample) => s.formDiff },
    { name: 'standings', mkts: ['1X2_HOME', '1X2_AWAY', 'DC_1X', 'DC_X2'], fn: (s: Sample) => s.standingsDiff },
    { name: 'venue', mkts: ['1X2_HOME', '1X2_AWAY', 'DC_1X', 'DC_X2'], fn: (s: Sample) => s.venueDiff },
    { name: 'h2h', mkts: ['1X2_HOME', '1X2_AWAY', 'DC_1X', 'DC_X2'], fn: (s: Sample) => s.h2hDiff },
    { name: 'referee', mkts: ['CARDS_O35'], fn: (s: Sample) => s.refCardsDiff },
  ];

  console.log('\n=== PHASE 2: FEATURE ABLATION (BOOTSTRAP 95% CI ON BRIER GAIN) ===');
  const ablationResults: { feature: string; n: number; brierGain: number; ciLo: number; ciHi: number; status: 'KEPT' | 'SHADOW' | 'REJECTED' }[] = [];
  for (const ab of ablateTargets) {
    const pBaseAll: number[] = [], pWithAll: number[] = [], yAll: number[] = [];
    for (const mkt of ab.mkts) {
      const ms = samples.filter((s) => s.market === mkt);
      const cut = Math.floor(ms.length * 0.45);
      const tr = ms.slice(0, cut), te = ms.slice(cut);
      const w0 = fitLogisticL2(tr.map((s) => [1, logit(s.pGoals), logit(s.pBase), s.histQuality]), tr.map((s) => s.y), 4.0);
      const w1 = fitLogisticL2(tr.map((s) => [1, logit(s.pGoals), logit(s.pBase), s.histQuality, ab.fn(s)]), tr.map((s) => s.y), 4.0);
      for (const s of te) {
        pBaseAll.push(predictLogistic(w0, [1, logit(s.pGoals), logit(s.pBase), s.histQuality]));
        pWithAll.push(predictLogistic(w1, [1, logit(s.pGoals), logit(s.pBase), s.histQuality, ab.fn(s)]));
        yAll.push(s.y);
      }
    }
    const ci = bootDiffCI(pBaseAll, pWithAll, yAll, 77);
    const status: 'KEPT' | 'SHADOW' | 'REJECTED' = ci.lo > 0 ? 'KEPT' : ci.mean > 0 ? 'SHADOW' : 'REJECTED';
    ablationResults.push({ feature: ab.name, n: yAll.length, brierGain: Number(ci.mean.toFixed(6)), ciLo: Number(ci.lo.toFixed(6)), ciHi: Number(ci.hi.toFixed(6)), status });
    console.log(`  ${ab.name.padEnd(10)} N=${String(yAll.length).padStart(5)} gain=${ci.mean >= 0 ? '+' : ''}${ci.mean.toFixed(5)} CI=[${ci.lo.toFixed(5)},${ci.hi.toFixed(5)}] => ${status}`);
  }

  const keptSet = new Set(ablationResults.filter((a) => a.status === 'KEPT').map((a) => a.feature));

  // Four-way comparison per market
  console.log('\n=== PHASE 2: FOUR-WAY OOS COMPARISON (CURRENT / STACK-NO-MKT / STACK+MKT / MARKET) ===');
  const weightsOut: Record<string, { noMarket: number[]; withMarket: number[] | null; featuresNoMkt: string[]; featuresWithMkt: string[] | null }> = {};
  const comparisonOut: any[] = [];

  for (const mkt of marketsList) {
    const ms = samples.filter((s) => s.market === mkt);
    if (ms.length < 200) continue;
    const cut = Math.floor(ms.length * 0.45);
    const tr = ms.slice(0, cut), te = ms.slice(cut);
    const hasMkt = tr.every((s) => s.pMarket !== null);

    const fNoMkt = (s: Sample) => [
      1,
      logit(s.pGoals),
      logit(s.pShots),
      logit(s.pBase),
      s.histQuality,
      s.restDiff,
      keptSet.has('form') ? s.formDiff : 0,
      keptSet.has('standings') ? s.standingsDiff : 0,
      keptSet.has('venue') ? s.venueDiff : 0,
      keptSet.has('h2h') ? s.h2hDiff : 0,
      mkt === 'CARDS_O35' && keptSet.has('referee') ? s.refCardsDiff : 0,
    ];
    const wNo = fitLogisticL2(tr.map(fNoMkt), tr.map((s) => s.y), 6.0);
    const wWith = hasMkt
      ? fitLogisticL2(tr.map((s) => [...fNoMkt(s), logit(s.pMarket!)]), tr.map((s) => s.y), 6.0)
      : null;

    weightsOut[mkt] = {
      noMarket: wNo.map((v) => Number(v.toFixed(5))),
      withMarket: wWith ? wWith.map((v) => Number(v.toFixed(5))) : null,
      featuresNoMkt: ['bias', 'logit_goals', 'logit_shots', 'logit_base', 'hist_quality', 'rest_diff', 'form', 'standings', 'venue', 'h2h', 'referee'],
      featuresWithMkt: wWith ? ['bias', 'logit_goals', 'logit_shots', 'logit_base', 'hist_quality', 'rest_diff', 'form', 'standings', 'venue', 'h2h', 'referee', 'logit_market'] : null,
    };

    const pCur = te.map((s) => s.pGoals);
    const pNo = te.map((s) => predictLogistic(wNo, fNoMkt(s)));
    const pWith = wWith ? te.map((s) => predictLogistic(wWith, [...fNoMkt(s), logit(s.pMarket!)])) : null;
    const pMkt = hasMkt ? te.map((s) => s.pMarket!) : null;
    const ys = te.map((s) => s.y);

    const eCur = evalProbs(pCur, ys);
    const eNo = evalProbs(pNo, ys);
    const eWith = pWith ? evalProbs(pWith, ys) : null;
    const eMkt = pMkt ? evalProbs(pMkt, ys) : null;

    // Flat-stake ROI where stacker (with market, else without) beats market by >= 3pp
    let roiN = 0, roiProfit = 0;
    if (hasMkt && pNo && pMkt) {
      for (let i = 0; i < te.length; i++) {
        const ps = pNo[i];
        const edge = ps - pMkt[i];
        const odd = te[i].odds;
        if (edge >= 0.03 && odd && odd > 1.01) {
          roiN++;
          roiProfit += te[i].y * odd - 1;
        }
      }
    }
    const roiPct = roiN > 0 ? (roiProfit / roiN) * 100 : null;
    const ciVsMkt = pWith && pMkt ? bootDiffCI(pMkt, pWith, ys, 99) : null;
    const ciNoVsCur = bootDiffCI(pCur, pNo, ys, 55);

    comparisonOut.push({
      market: mkt,
      n: te.length,
      hasMarketOdds: hasMkt,
      current: { brier: Number(eCur.brier.toFixed(4)), logLoss: Number(eCur.logLoss.toFixed(4)), ece: Number(eCur.ece.toFixed(3)) },
      stackNoMkt: { brier: Number(eNo.brier.toFixed(4)), logLoss: Number(eNo.logLoss.toFixed(4)), ece: Number(eNo.ece.toFixed(3)) },
      stackWithMkt: eWith ? { brier: Number(eWith.brier.toFixed(4)), logLoss: Number(eWith.logLoss.toFixed(4)), ece: Number(eWith.ece.toFixed(3)) } : null,
      marketOnly: eMkt ? { brier: Number(eMkt.brier.toFixed(4)), logLoss: Number(eMkt.logLoss.toFixed(4)), ece: Number(eMkt.ece.toFixed(3)) } : null,
      stackBeatsCurCI: [Number(ciNoVsCur.lo.toFixed(4)), Number(ciNoVsCur.hi.toFixed(4))],
      stackWithMktBeatsMktCI: ciVsMkt ? [Number(ciVsMkt.lo.toFixed(4)), Number(ciVsMkt.hi.toFixed(4))] : null,
      edge3ppBets: roiN,
      edge3ppRoiPct: roiPct !== null ? Number(roiPct.toFixed(2)) : null,
    });

    console.log(
      `  ${mkt.padEnd(16)} N=${String(te.length).padStart(4)} | Brier cur=${eCur.brier.toFixed(4)} noMkt=${eNo.brier.toFixed(4)} wMkt=${eWith ? eWith.brier.toFixed(4) : '  n/a '} mkt=${eMkt ? eMkt.brier.toFixed(4) : '  n/a '} | 3ppROI=${roiPct !== null ? `${roiPct.toFixed(1)}%(n=${roiN})` : 'n/a'}`
    );
  }

  // Save artifacts JSON for Phase 3 (Multi-Check Engine) & Phase 4 (/admin/model-audit)
  const artifactPath = path.join(process.cwd(), 'src', 'lib', 'prediction', 'stackerArtifacts.json');
  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'football-data.co.uk (E0, E1, SP1, D1, I1, F1; 2023/24 to 2025/26)',
    leakageExcluded: [
      'Closing odds (PSCH/D/A, B365CH/D/A, PC>2.5/<2.5, AHCh, PAHCH/A, MaxC*, AvgC*) excluded; pre-match odds only.',
      'All team, venue, shots-on-target, form, standings, H2H, referee, and league stats computed strictly prior to kickoff.',
      'Strict chronological 45% train / 55% out-of-sample test split for logistic stacker fitting.',
    ],
    totalMatchesLoaded: allMatches.length,
    totalSamples: samples.length,
    palaceVillaAudit: palaceVillaCases,
    awayDcHeavyFavAudit: {
      n: dcX2Fav.length,
      predicted: Number(dcX2FavPred.toFixed(4)),
      actual: Number(dcX2FavAct.toFixed(4)),
      gap: Number((dcX2FavPred - dcX2FavAct).toFixed(4)),
    },
    worstSegments,
    ablationResults,
    comparison: comparisonOut,
    weights: weightsOut,
  };
  fs.writeFileSync(artifactPath, JSON.stringify(payload, null, 2));
  console.log(`\nSaved real learned artifacts to ${artifactPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
