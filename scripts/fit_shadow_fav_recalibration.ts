/**
 * Check 2: Walk-Forward Platt Recalibration for 1X2 & Double Chance (Shadow Only)
 *
 * Fits L2-regularised Platt scaling per probability band and league group
 * (with pooled fallback when segment N < 150) strictly walk-forward (t < i)
 * on football-data.co.uk E0/E1/SP1/D1/I1/F1 (2021/22 to 2025/26, closing odds excluded).
 *
 * Outputs parameters & bootstrap 95% CI evaluation to:
 *   src/lib/prediction/shadowFavRecalibration.json
 *
 * Run: npx tsx scripts/fit_shadow_fav_recalibration.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { dixonColesTau, poissonProb } from '../src/lib/prediction/math';
import artifacts from '../src/lib/prediction/stackerArtifacts.json';

const LEAGUES = [
  { div: 'E0', code: 'PL' },
  { div: 'E1', code: 'ELC' },
  { div: 'SP1', code: 'PD' },
  { div: 'D1', code: 'BL1' },
  { div: 'I1', code: 'SA' },
  { div: 'F1', code: 'FL1' },
];
const SEASONS = ['2122', '2223', '2324', '2425', '2526'];
const MIN_GROUP_N = 150;
const BOOTSTRAP_REPS = 1000;

export function getShadowLeagueGroup(leagueCode: string): string {
  const lg = String(leagueCode || '').toUpperCase();
  if (lg === 'PL' || lg === 'ELC') return 'ENG';
  if (lg === 'PD' || lg === 'FL1') return 'SW_EU';
  return 'CENT_EU';
}

function getBand(p: number): string {
  if (p >= 0.65) return 'heavy_fav(65%+)';
  if (p >= 0.50) return 'slight_fav(50-65%)';
  if (p >= 0.35) return 'balanced(35-50%)';
  return 'underdog(<35%)';
}

function fetchUrl(url: string, redirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'CalibrallShadowRecal/1.0' } }, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects > 0
        ) {
          const next = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          res.resume();
          resolve(fetchUrl(next, redirects - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} for ${url}`));
          return;
        }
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
    else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const num = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : null);
const pickOdds = (a: number | null, b: number | null) =>
  a !== null && a > 1.01 ? a : b !== null && b > 1.01 ? b : null;

function parseDate(raw: string): { iso: string; ms: number } | null {
  const m = (raw || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const iso = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? { iso, ms } : null;
}

const EPS = 1e-5;
const clip = (p: number) => Math.max(EPS, Math.min(1 - EPS, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));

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

function fitPlattBand(ps: number[], ys: number[], l2a: number, l2b: number): { a: number; b: number } {
  let a = 0;
  let b = 1;
  for (let it = 0; it < 25; it++) {
    let g0 = l2a * a;
    let g1 = l2b * (b - 1);
    let h00 = l2a;
    let h01 = 0;
    let h11 = l2b;
    for (let i = 0; i < ps.length; i++) {
      const x = logit(ps[i]);
      const p = sigmoid(a + b * x);
      const r = p - ys[i];
      const w = Math.max(1e-6, p * (1 - p));
      g0 += r;
      g1 += r * x;
      h00 += w;
      h01 += w * x;
      h11 += w * x * x;
    }
    const det = h00 * h11 - h01 * h01;
    if (Math.abs(det) < 1e-12) break;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (-h01 * g0 + h00 * g1) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-6) break;
  }
  return { a, b };
}

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function bootstrapBrierSummary(
  beforeProbs: number[],
  afterProbs: number[],
  ys: number[],
  seed = 42
) {
  const n = ys.length;
  if (n === 0) {
    return {
      n: 0,
      brierBefore: null as number | null,
      brierBeforeCI: null as [number, number] | null,
      brierAfter: null as number | null,
      brierAfterCI: null as [number, number] | null,
      brierGain: null as number | null,
      brierGainCI: null as [number, number] | null,
    };
  }
  const b0Arr = new Float64Array(n);
  const b1Arr = new Float64Array(n);
  const diffArr = new Float64Array(n);
  let sum0 = 0;
  let sum1 = 0;
  for (let i = 0; i < n; i++) {
    const e0 = (beforeProbs[i] - ys[i]) ** 2;
    const e1 = (afterProbs[i] - ys[i]) ** 2;
    b0Arr[i] = e0;
    b1Arr[i] = e1;
    diffArr[i] = e0 - e1;
    sum0 += e0;
    sum1 += e1;
  }
  const rand = seededRand(seed);
  const out0 = new Float64Array(BOOTSTRAP_REPS);
  const out1 = new Float64Array(BOOTSTRAP_REPS);
  const outDiff = new Float64Array(BOOTSTRAP_REPS);
  for (let k = 0; k < BOOTSTRAP_REPS; k++) {
    let s0 = 0;
    let s1 = 0;
    let sd = 0;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      s0 += b0Arr[idx];
      s1 += b1Arr[idx];
      sd += diffArr[idx];
    }
    out0[k] = s0 / n;
    out1[k] = s1 / n;
    outDiff[k] = sd / n;
  }
  out0.sort();
  out1.sort();
  outDiff.sort();
  const loIdx = Math.floor(0.025 * BOOTSTRAP_REPS);
  const hiIdx = Math.floor(0.975 * BOOTSTRAP_REPS);
  const mean0 = sum0 / n;
  const mean1 = sum1 / n;
  const r4 = (v: number) => Number(v.toFixed(4));
  return {
    n,
    brierBefore: r4(mean0),
    brierBeforeCI: [r4(out0[loIdx]), r4(out0[hiIdx])] as [number, number],
    brierAfter: r4(mean1),
    brierAfterCI: [r4(out1[loIdx]), r4(out1[hiIdx])] as [number, number],
    brierGain: r4(mean0 - mean1),
    brierGainCI: [r4(outDiff[loIdx]), r4(outDiff[hiIdx])] as [number, number],
  };
}

interface MatchRow {
  league: string;
  season: string;
  dateMs: number;
  dateIso: string;
  home: string;
  away: string;
  fthg: number;
  ftag: number;
  hst: number | null;
  ast: number | null;
  oh: number | null;
  od: number | null;
  oa: number | null;
}

interface MarketSample {
  league: string;
  leagueGroup: string;
  season: string;
  dateMs: number;
  market: string;
  family: 'result' | 'double_chance';
  pG: number;
  pNo: number;
  pWith: number;
  pM: number;
  bandM: string;
  y: number;
}

type CellFit = { a: number; b: number; n: number; source: 'league_group' | 'pooled' };

function fitTableFromRows(
  trainRows: MarketSample[],
  probKey: 'pNo' | 'pWith',
  l2a: number,
  l2b: number
): Record<string, CellFit> {
  const groups = new Map<string, { ps: number[]; ys: number[] }>();
  for (const tr of trainRows) {
    const kGrp = `${tr.leagueGroup}|${tr.family}|${tr.bandM}`;
    const kPool = `POOLED|${tr.family}|${tr.bandM}`;
    for (const k of [kGrp, kPool]) {
      const g = groups.get(k) ?? { ps: [], ys: [] };
      g.ps.push(tr[probKey]);
      g.ys.push(tr.y);
      groups.set(k, g);
    }
  }
  const out: Record<string, CellFit> = {};
  for (const [k, g] of groups.entries()) {
    const isPool = k.startsWith('POOLED|');
    if (!isPool && g.ps.length < MIN_GROUP_N) continue;
    if (g.ps.length < 30) continue;
    const { a, b } = fitPlattBand(g.ps, g.ys, l2a, l2b);
    out[k] = {
      a: Number(a.toFixed(5)),
      b: Number(b.toFixed(5)),
      n: g.ps.length,
      source: isPool ? 'pooled' : 'league_group',
    };
  }
  return out;
}

function applyCellFit(
  table: Record<string, CellFit>,
  sample: MarketSample,
  probKey: 'pNo' | 'pWith'
): number {
  const p = sample[probKey];
  const fit =
    table[`${sample.leagueGroup}|${sample.family}|${sample.bandM}`] ??
    table[`POOLED|${sample.family}|${sample.bandM}`];
  if (!fit) return p;
  return Math.max(0.01, Math.min(0.99, sigmoid(fit.a + fit.b * logit(p))));
}

async function main() {
  const allMatches: MatchRow[] = [];
  for (const season of SEASONS) {
    for (const lg of LEAGUES) {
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
          league: lg.code,
          season,
          dateMs: dt.ms,
          dateIso: dt.iso,
          home: c[gi('HomeTeam')],
          away: c[gi('AwayTeam')],
          fthg,
          ftag,
          hst: num(c[gi('HST')]),
          ast: num(c[gi('AST')]),
          // Strictly pre-match opening odds; closing odds (PSCH/D/A, B365CH/D/A) excluded
          oh: pickOdds(num(c[gi('PSH')]), num(c[gi('B365H')])),
          od: pickOdds(num(c[gi('PSD')]), num(c[gi('B365D')])),
          oa: pickOdds(num(c[gi('PSA')]), num(c[gi('B365A')])),
        });
      }
    }
  }
  allMatches.sort((a, b) => a.dateMs - b.dateMs);

  const PRIOR = 8;
  const teams = new Map<string, any>();
  const leagues = new Map<string, any>();
  const gt = (lg: string, n: string) => {
    const k = `${lg}::${n}`;
    let t = teams.get(k);
    if (!t) {
      t = {
        hgf: 0, hga: 0, hn: 0, hpts: 0,
        agf: 0, aga: 0, an: 0, apts: 0,
        hsot: 0, hsota: 0, asot: 0, asota: 0,
        recentPts: [], seasonPts: new Map(), lastMs: null,
      };
      teams.set(k, t);
    }
    return t;
  };
  const gl = (lg: string) => {
    let s = leagues.get(lg);
    if (!s) {
      s = { hg: 0, ag: 0, n: 0, sot: 0, sotG: 0, sotN: 0, baseHits: {} };
      leagues.set(lg, s);
    }
    return s;
  };
  const getBase = (ls: any, m: string, fb: number) => {
    const b = ls.baseHits[m];
    return b && b.n >= 30 ? (b.hit + 10 * fb) / (b.n + 10) : fb;
  };
  const addBase = (ls: any, m: string, y: number) => {
    const b = ls.baseHits[m] ?? { hit: 0, n: 0 };
    b.hit += y;
    b.n++;
    ls.baseHits[m] = b;
  };

  const weights = artifacts.weights as Record<string, { noMarket: number[]; withMarket: number[] | null }>;
  const predStack = (mkt: string, inp: any, withMkt: boolean) => {
    const w = weights[mkt];
    const restDiff = (inp.hRest - inp.aRest) / 7;
    if (!w) {
      const pNo = sigmoid(0.75 * logit(inp.pGoals) + 0.25 * logit(inp.pShots));
      return withMkt && inp.pMarket ? 0.25 * pNo + 0.75 * inp.pMarket : pNo;
    }
    const baseVec = [
      1, logit(inp.pGoals), logit(inp.pShots), logit(inp.pBase), inp.histQuality,
      restDiff, inp.formDiff, inp.standingsDiff, inp.venueDiff, 0, 0,
    ];
    const vec = withMkt && inp.pMarket && w.withMarket ? [...baseVec, logit(inp.pMarket)] : baseVec;
    const ww = withMkt && inp.pMarket && w.withMarket ? w.withMarket : w.noMarket;
    let z = 0;
    for (let i = 0; i < ww.length; i++) z += ww[i] * vec[i];
    return sigmoid(z);
  };

  const rows: MarketSample[] = [];
  for (const m of allMatches) {
    const ls = gl(m.league);
    const ht = gt(m.league, m.home);
    const at = gt(m.league, m.away);

    if (ls.n >= 60 && ht.hn >= 5 && at.an >= 5 && m.oh && m.od && m.oa) {
      const avgH = ls.hg / ls.n;
      const avgA = ls.ag / ls.n;
      const lamG = Math.max(0.25, Math.min(4.2, avgH * ((ht.hgf + PRIOR * avgH) / (ht.hn + PRIOR) / avgH) * ((at.aga + PRIOR * avgH) / (at.an + PRIOR) / avgH)));
      const muG = Math.max(0.20, Math.min(3.8, avgA * ((at.agf + PRIOR * avgA) / (at.an + PRIOR) / avgA) * ((ht.hga + PRIOR * avgA) / (ht.hn + PRIOR) / avgA)));
      const matG = dcMatrix(lamG, muG);
      let lamS = lamG;
      let muS = muG;
      if (ls.sotN >= 60 && ls.sot > 0) {
        const avgSot = ls.sot / (2 * ls.sotN);
        const conv = ls.sotG / ls.sot;
        lamS = Math.max(0.25, Math.min(4.2, (((ht.hsot + PRIOR * avgSot) / (ht.hn + PRIOR)) * ((at.asota + PRIOR * avgSot) / (at.an + PRIOR)) / avgSot) * conv * 1.04));
        muS = Math.max(0.20, Math.min(3.8, (((at.asot + PRIOR * avgSot) / (at.an + PRIOR)) * ((ht.hsota + PRIOR * avgSot) / (ht.hn + PRIOR)) / avgSot) * conv * 0.96));
      }
      const matS = dcMatrix(lamS, muS);
      const sum = (mat: number[][]) => {
        let pH = 0, pD = 0, pA = 0;
        for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) {
          if (h > a) pH += mat[h][a];
          else if (h === a) pD += mat[h][a];
          else pA += mat[h][a];
        }
        return { pH, pD, pA };
      };
      const sg = sum(matG);
      const ss = sum(matS);
      const ppg5 = (arr: number[]) => arr.length === 0 ? 1.35 : (arr.slice(-5).reduce((a, b) => a + b, 0) + 3 * 1.35) / (Math.min(5, arr.length) + 3);
      const formDiff = (ppg5(ht.recentPts) - ppg5(at.recentPts)) / 3;
      const hs = ht.seasonPts.get(m.season) ?? { pts: 0, n: 0 };
      const as = at.seasonPts.get(m.season) ?? { pts: 0, n: 0 };
      const standingsDiff = ((hs.pts + 6 * 1.35) / (hs.n + 6) - (as.pts + 6 * 1.35) / (as.n + 6)) / 3;
      const venueDiff = ((ht.hpts + 5 * 1.55) / (ht.hn + 5) - (at.apts + 5 * 1.15) / (at.an + 5)) / 3;
      const histQuality = Math.min(1, Math.min(ht.hn, at.an) / 20);
      const hRest = ht.lastMs ? Math.min(14, (m.dateMs - ht.lastMs) / 86_400_000) : 7;
      const aRest = at.lastMs ? Math.min(14, (m.dateMs - at.lastMs) / 86_400_000) : 7;
      const inv = [1 / m.oh, 1 / m.od, 1 / m.oa];
      const sinv = inv[0] + inv[1] + inv[2];
      const [kH, kD, kA] = inv.map((x) => x / sinv);

      const mkts: Array<{ market: string; family: 'result' | 'double_chance'; pG: number; pS: number; pM: number; pB: number; y: number }> = [
        { market: '1X2_HOME', family: 'result', pG: sg.pH, pS: ss.pH, pM: kH, pB: getBase(ls, '1X2_HOME', 0.44), y: m.fthg > m.ftag ? 1 : 0 },
        { market: '1X2_DRAW', family: 'result', pG: sg.pD, pS: ss.pD, pM: kD, pB: getBase(ls, '1X2_DRAW', 0.26), y: m.fthg === m.ftag ? 1 : 0 },
        { market: '1X2_AWAY', family: 'result', pG: sg.pA, pS: ss.pA, pM: kA, pB: getBase(ls, '1X2_AWAY', 0.30), y: m.ftag > m.fthg ? 1 : 0 },
        { market: 'DC_1X', family: 'double_chance', pG: sg.pH + sg.pD, pS: ss.pH + ss.pD, pM: kH + kD, pB: getBase(ls, 'DC_1X', 0.69), y: m.fthg >= m.ftag ? 1 : 0 },
        { market: 'DC_X2', family: 'double_chance', pG: sg.pA + sg.pD, pS: ss.pA + ss.pD, pM: kA + kD, pB: getBase(ls, 'DC_X2', 0.56), y: m.ftag >= m.fthg ? 1 : 0 },
        { market: 'DC_12', family: 'double_chance', pG: sg.pH + sg.pA, pS: ss.pH + ss.pA, pM: kH + kA, pB: getBase(ls, 'DC_12', 0.74), y: m.fthg !== m.ftag ? 1 : 0 },
      ];
      for (const mk of mkts) {
        const inp = { pGoals: mk.pG, pShots: mk.pS, pMarket: mk.pM, pBase: mk.pB, histQuality, hRest, aRest, formDiff, standingsDiff, venueDiff };
        rows.push({
          league: m.league,
          leagueGroup: getShadowLeagueGroup(m.league),
          season: m.season,
          dateMs: m.dateMs,
          market: mk.market,
          family: mk.family,
          pG: mk.pG,
          pNo: predStack(mk.market, inp, false),
          pWith: predStack(mk.market, inp, true),
          pM: mk.pM,
          bandM: getBand(mk.pM),
          y: mk.y,
        });
      }
    }

    ls.hg += m.fthg;
    ls.ag += m.ftag;
    ls.n++;
    const hPt = m.fthg > m.ftag ? 3 : m.fthg === m.ftag ? 1 : 0;
    const aPt = m.ftag > m.fthg ? 3 : m.fthg === m.ftag ? 1 : 0;
    ht.hgf += m.fthg; ht.hga += m.ftag; ht.hn++; ht.hpts += hPt; ht.recentPts.push(hPt); ht.lastMs = m.dateMs;
    at.agf += m.ftag; at.aga += m.fthg; at.an++; at.apts += aPt; at.recentPts.push(aPt); at.lastMs = m.dateMs;
    const hsr = ht.seasonPts.get(m.season) ?? { pts: 0, n: 0 }; hsr.pts += hPt; hsr.n++; ht.seasonPts.set(m.season, hsr);
    const asr = at.seasonPts.get(m.season) ?? { pts: 0, n: 0 }; asr.pts += aPt; asr.n++; at.seasonPts.set(m.season, asr);
    if (m.hst !== null && m.ast !== null) {
      ls.sot += m.hst + m.ast; ls.sotG += m.fthg + m.ftag; ls.sotN++;
      ht.hsot += m.hst; ht.hsota += m.ast; at.asot += m.ast; at.asota += m.hst;
    }
    addBase(ls, '1X2_HOME', m.fthg > m.ftag ? 1 : 0);
    addBase(ls, '1X2_DRAW', m.fthg === m.ftag ? 1 : 0);
    addBase(ls, '1X2_AWAY', m.ftag > m.fthg ? 1 : 0);
    addBase(ls, 'DC_1X', m.fthg >= m.ftag ? 1 : 0);
    addBase(ls, 'DC_X2', m.ftag >= m.fthg ? 1 : 0);
    addBase(ls, 'DC_12', m.fthg !== m.ftag ? 1 : 0);
  }

  const idx2324 = rows.findIndex((r) => r.season === '2324');
  const len2326 = rows.length - idx2324;
  const oosStart = idx2324 + Math.floor(len2326 * 0.45);

  function runWalkForward(evalStart: number, probKey: 'pNo' | 'pWith', l2a: number, l2b: number) {
    const out: Array<{ row: MarketSample; pBefore: number; pAfter: number }> = [];
    let lastFitMs = 0;
    let table: Record<string, CellFit> = {};
    for (let i = evalStart; i < rows.length; i++) {
      const r = rows[i];
      if (i === evalStart || r.dateMs - lastFitMs >= 14 * 86_400_000) {
        let cut = i;
        while (cut > 0 && rows[cut - 1].dateMs >= r.dateMs) cut--;
        table = fitTableFromRows(rows.slice(0, cut), probKey, l2a, l2b);
        lastFitMs = r.dateMs;
      }
      const pBefore = r[probKey];
      const pAfter = applyCellFit(table, r, probKey);
      out.push({ row: r, pBefore, pAfter });
    }
    return out;
  }

  const wfNoFull = runWalkForward(idx2324, 'pNo', 15, 30);
  const wfNoHoldout = runWalkForward(oosStart, 'pNo', 15, 30);
  const wfWithHoldout = runWalkForward(oosStart, 'pWith', 60, 120);

  const summarize = (pairs: Array<{ row: MarketSample; pBefore: number; pAfter: number }>, seedOffset: number) => {
    const overall = bootstrapBrierSummary(
      pairs.map((p) => p.pBefore),
      pairs.map((p) => p.pAfter),
      pairs.map((p) => p.row.y),
      100 + seedOffset
    );
    const byFamily: Record<string, ReturnType<typeof bootstrapBrierSummary>> = {};
    for (const fam of ['result', 'double_chance'] as const) {
      const sub = pairs.filter((p) => p.row.family === fam);
      byFamily[fam] = bootstrapBrierSummary(
        sub.map((p) => p.pBefore),
        sub.map((p) => p.pAfter),
        sub.map((p) => p.row.y),
        200 + seedOffset
      );
    }
    const worstSegments = (artifacts.worstSegments as Array<{ market: string; league: string; band: string; n: number; predicted: number; actual: number; gap: number }>).map((w, idx) => {
      const inScope = w.market.startsWith('1X2_') || w.market.startsWith('DC_');
      if (!inScope) {
        return {
          market: w.market,
          league: w.league,
          band: w.band,
          inScope: false,
          note: 'Outside 1X2 and Double Chance scope; untouched',
          n: w.n,
          brierBefore: null,
          brierBeforeCI: null,
          brierAfter: null,
          brierAfterCI: null,
          brierGain: 0,
          brierGainCI: [0, 0],
        };
      }
      const seg = pairs.filter((p) => p.row.market === w.market && p.row.league === w.league && p.row.bandM === w.band);
      const stats = bootstrapBrierSummary(
        seg.map((p) => p.pBefore),
        seg.map((p) => p.pAfter),
        seg.map((p) => p.row.y),
        300 + idx + seedOffset
      );
      return {
        market: w.market,
        league: w.league,
        band: w.band,
        inScope: true,
        leagueGroup: getShadowLeagueGroup(w.league),
        ...stats,
      };
    });
    return { overall, byFamily, worstSegments };
  };

  const noFullSummary = summarize(wfNoFull, 0);
  const noHoldoutSummary = summarize(wfNoHoldout, 1000);
  const withHoldoutSummary = summarize(wfWithHoldout, 2000);

  // Final shadow tables fitted strictly across historical pre-deployment seasons (2021/22..2025/26, closing odds excluded)
  const noMarketTable = fitTableFromRows(rows, 'pNo', 15, 30);
  const withMarketTable = fitTableFromRows(rows, 'pWith', 60, 120);

  const output = {
    generatedAt: new Date().toISOString(),
    shadowOnly: true,
    promotedLive: false,
    method: 'L2-regularised Platt scaling per probability band and league group with pooled fallback when N < 150',
    minGroupN: MIN_GROUP_N,
    bootstrapReps: BOOTSTRAP_REPS,
    scopeMarkets: ['1X2_HOME', '1X2_DRAW', '1X2_AWAY', 'DC_1X', 'DC_X2', 'DC_12'],
    leagueGroups: {
      ENG: ['PL', 'ELC'],
      SW_EU: ['PD', 'FL1'],
      CENT_EU: ['BL1', 'SA'],
    },
    source: 'football-data.co.uk (E0, E1, SP1, D1, I1, F1; 2021/22 to 2025/26; closing odds excluded)',
    walkForwardEval: {
      noMarketFull2326: noFullSummary,
      noMarketHoldout55: noHoldoutSummary,
      withMarketHoldout55: withHoldoutSummary,
    },
    tables: {
      noMarket: noMarketTable,
      withMarket: withMarketTable,
    },
  };

  const outPath = path.join(process.cwd(), 'src', 'lib', 'prediction', 'shadowFavRecalibration.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

  console.log('\n=== CHECK 2 WALK-FORWARD BRIER (noMarket 23/24..25/26 full OOS, N=' + noFullSummary.overall.n + ') ===');
  console.log(
    `OVERALL: before=${noFullSummary.overall.brierBefore} CI=${JSON.stringify(noFullSummary.overall.brierBeforeCI)} -> after=${noFullSummary.overall.brierAfter} CI=${JSON.stringify(noFullSummary.overall.brierAfterCI)} | gain=${noFullSummary.overall.brierGain} CI=${JSON.stringify(noFullSummary.overall.brierGainCI)}`
  );
  for (const s of noFullSummary.worstSegments) {
    console.log(
      `  ${s.market.padEnd(10)} ${s.league.padEnd(3)} ${s.band.padEnd(18)} N=${String(s.n).padStart(3)} | ${s.brierBefore ?? 'n/a'} -> ${s.brierAfter ?? 'n/a'} | gain=${s.brierGain} CI=${JSON.stringify(s.brierGainCI)}`
    );
  }
  console.log('\n=== CHECK 2 WALK-FORWARD BRIER (withMarket 55% strict OOS holdout, N=' + withHoldoutSummary.overall.n + ') ===');
  console.log(
    `OVERALL: before=${withHoldoutSummary.overall.brierBefore} CI=${JSON.stringify(withHoldoutSummary.overall.brierBeforeCI)} -> after=${withHoldoutSummary.overall.brierAfter} CI=${JSON.stringify(withHoldoutSummary.overall.brierAfterCI)} | gain=${withHoldoutSummary.overall.brierGain} CI=${JSON.stringify(withHoldoutSummary.overall.brierGainCI)}`
  );
  console.log(`\nSaved ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
