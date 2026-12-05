import { parse } from 'csv-parse/sync';
import fs from 'node:fs';
import path from 'node:path';

const LEAGUES = [
  'E0', 'E1', 'E2', 'E3', 'EC',
  'SC0', 'SC1', 'SC2', 'SC3',
  'SP1', 'SP2', 'I1', 'I2', 'D1', 'D2',
  'F1', 'F2', 'N1', 'B1', 'P1', 'T1', 'G1',
];

const UK_WITH_REF = new Set(['E0', 'E1', 'E2', 'E3', 'EC', 'SC0', 'SC1', 'SC2', 'SC3']);
const SEASONS = ['1920', '2021', '2122', '2223', '2324', '2425', '2526', '2627'];

interface MatchRow {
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
  homeCards: number | null;
  awayCards: number | null;
  totalCards: number | null;
}

function parseDateStr(d: string): number | null {
  const parts = d.trim().split('/');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[0], 10);
  const mon = parseInt(parts[1], 10);
  let yr = parseInt(parts[2], 10);
  if (!Number.isFinite(day) || !Number.isFinite(mon) || !Number.isFinite(yr)) return null;
  if (yr < 100) yr += 2000;
  const ms = Date.UTC(yr, mon - 1, day);
  return Number.isFinite(ms) ? ms : null;
}

function parseOptInt(v: string | undefined): number | null {
  if (v === undefined || v === null || v.trim() === '') return null;
  const n = parseInt(v.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function fetchCsv(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Calibrall/1.0' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    return (await res.text()).replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

async function fetchAllData() {
  const tasks: Array<{ div: string; season: string; url: string }> = [];
  for (const div of LEAGUES) {
    for (const season of SEASONS) {
      tasks.push({
        div,
        season,
        url: `https://www.football-data.co.uk/mmz4281/${season}/${div}.csv`,
      });
    }
  }

  const allMatches: MatchRow[] = [];
  const concurrency = 16;
  let idx = 0;

  const workers = Array.from({ length: concurrency }, async () => {
    while (idx < tasks.length) {
      const t = tasks[idx++];
      const text = await fetchCsv(t.url);
      if (!text) continue;
      let rows: Record<string, string>[] = [];
      try {
        rows = parse(text, {
          columns: true,
          skip_empty_lines: true,
          bom: true,
          quote: '"',
          trim: true,
          relax_column_count: true,
        });
      } catch {
        continue;
      }
      for (const r of rows) {
        const home = (r['HomeTeam'] || r['Home'] || '').trim();
        const away = (r['AwayTeam'] || r['Away'] || '').trim();
        const dateStr = (r['Date'] || '').trim();
        if (!home || !away || !dateStr) continue;
        const dateMs = parseDateStr(dateStr);
        if (dateMs === null) continue;
        const fthg = parseOptInt(r['FTHG'] ?? r['HG']);
        const ftag = parseOptInt(r['FTAG'] ?? r['AG']);
        if (fthg === null || ftag === null) continue;
        const hthg = parseOptInt(r['HTHG']);
        const htag = parseOptInt(r['HTAG']);
        const hy = parseOptInt(r['HY']);
        const ay = parseOptInt(r['AY']);
        const hr = parseOptInt(r['HR']) ?? 0;
        const ar = parseOptInt(r['AR']) ?? 0;
        const homeCards = hy !== null && ay !== null ? hy + hr : null;
        const awayCards = hy !== null && ay !== null ? ay + ar : null;
        const totalCards = homeCards !== null && awayCards !== null ? homeCards + awayCards : null;
        allMatches.push({
          div: t.div,
          season: t.season,
          dateMs,
          dateIso: new Date(dateMs).toISOString().slice(0, 10),
          home,
          away,
          fthg,
          ftag,
          hthg: hthg !== null && htag !== null && fthg >= hthg && ftag >= htag ? hthg : null,
          htag: hthg !== null && htag !== null && fthg >= hthg && ftag >= htag ? htag : null,
          homeCards,
          awayCards,
          totalCards,
        });
      }
    }
  });

  const fixturesCsvPromise = fetchCsv('https://www.football-data.co.uk/fixtures.csv');
  await Promise.all([...workers, fixturesCsvPromise]);
  const fixturesCsv = await fixturesCsvPromise;
  return { allMatches, fixturesCsv };
}

// Math helpers
function factorial(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function poissonProb(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  return Math.exp(-lambda) * Math.pow(lambda, k) / factorial(k);
}

function logGamma(z: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.001208650973866179, -0.000005395239384953,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

function negBinomialProb(mu: number, k: number, alpha: number): number {
  if (mu <= 0) return k === 0 ? 1 : 0;
  if (alpha <= 0.0001) return poissonProb(mu, k);
  const r = 1 / alpha;
  const p = r / (r + mu);
  const logP = logGamma(k + r) - logGamma(k + 1) - logGamma(r) + r * Math.log(p) + k * Math.log(1 - p);
  return Math.exp(logP);
}

function dcTau(x: number, y: number, lambda: number, mu: number, rho: number): number {
  if (x === 0 && y === 0) return Math.max(0, 1 - lambda * mu * rho);
  if (x === 0 && y === 1) return Math.max(0, 1 + lambda * rho);
  if (x === 1 && y === 0) return Math.max(0, 1 + mu * rho);
  if (x === 1 && y === 1) return Math.max(0, 1 - rho);
  return 1;
}

function buildMatrix(lambda: number, mu: number, rho: number, maxG = 8): number[][] {
  const mat: number[][] = [];
  let sum = 0;
  for (let h = 0; h <= maxG; h++) {
    const row: number[] = [];
    const ph = poissonProb(lambda, h);
    for (let a = 0; a <= maxG; a++) {
      const pa = poissonProb(mu, a);
      const val = ph * pa * dcTau(h, a, lambda, mu, rho);
      row.push(val);
      sum += val;
    }
    mat.push(row);
  }
  if (sum > 0) {
    for (let h = 0; h <= maxG; h++) {
      for (let a = 0; a <= maxG; a++) mat[h][a] /= sum;
    }
  }
  return mat;
}

function clampProb(p: number): number {
  return Math.min(0.995, Math.max(0.005, p));
}
function logit(p: number): number {
  const c = clampProb(p);
  return Math.log(c / (1 - c));
}
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
}

// Fit Platt (a, b) via gradient descent / Newton-Raphson minimizing log loss with mild L2 regularization toward (1, 0)
function fitPlatt(preds: number[], actuals: number[]): { a: number; b: number } {
  if (preds.length < 40) return { a: 1.0, b: 0.0 };
  let a = 1.0;
  let b = 0.0;
  const n = preds.length;
  const xs = preds.map(logit);
  const reg = 0.002;
  for (let iter = 0; iter < 35; iter++) {
    let gA = 0, gB = 0, hAA = 0, hAB = 0, hBB = 0;
    for (let i = 0; i < n; i++) {
      const x = xs[i];
      const y = actuals[i];
      const p = sigmoid(a * x + b);
      const diff = p - y;
      const w = Math.max(1e-5, p * (1 - p));
      gA += diff * x;
      gB += diff;
      hAA += w * x * x;
      hAB += w * x;
      hBB += w;
    }
    gA = gA / n + reg * (a - 1.0);
    gB = gB / n + reg * b;
    hAA = hAA / n + reg;
    hAB = hAB / n;
    hBB = hBB / n + reg;
    const det = hAA * hBB - hAB * hAB;
    if (Math.abs(det) < 1e-12) break;
    const da = (hBB * gA - hAB * gB) / det;
    const db = (hAA * gB - hAB * gA) / det;
    a = Math.max(0.2, Math.min(2.5, a - da));
    b = Math.max(-2.5, Math.min(2.5, b - db));
    if (Math.abs(da) < 1e-6 && Math.abs(db) < 1e-6) break;
  }
  return { a: Number(a.toFixed(4)), b: Number(b.toFixed(4)) };
}

function pearsonCorr(xs: number[], ys: number[]): { r: number; n: number } {
  const n = xs.length;
  if (n < 3) return { r: 0, n };
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n, my = sy / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const den = Math.sqrt(dx2 * dy2);
  return { r: den > 0 ? num / den : 0, n };
}

function brierScore(p: number, y: number): number {
  return (p - y) * (p - y);
}
function logLossScore(p: number, y: number): number {
  const c = Math.min(0.9999, Math.max(0.0001, p));
  return -(y * Math.log(c) + (1 - y) * Math.log(1 - c));
}

function bootstrapBss(
  modelBriers: number[],
  baseBriers: number[],
  iters = 1000
): { ciLower: number; ciUpper: number } {
  const n = modelBriers.length;
  if (n < 10) return { ciLower: -1, ciUpper: 1 };
  // Deterministic PRNG
  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const bssSamples: number[] = [];
  for (let it = 0; it < iters; it++) {
    let sumM = 0, sumB = 0;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      sumM += modelBriers[idx];
      sumB += baseBriers[idx];
    }
    const bss = sumB > 0 ? 1 - sumM / sumB : 0;
    bssSamples.push(bss);
  }
  bssSamples.sort((x, y) => x - y);
  return {
    ciLower: Number(bssSamples[Math.floor(0.025 * iters)].toFixed(4)),
    ciUpper: Number(bssSamples[Math.floor(0.975 * iters)].toFixed(4)),
  };
}

interface TeamState {
  matches: number;
  wSum: number;
  gfRatioSum: number;
  gaRatioSum: number;
  lastDateMs: number;
  // Half-time
  htMatches: number;
  h1GoalsSum: number;
  ftGoalsWithHtSum: number;
  // Cards
  cardsMatches: number;
  cardW: number;
  cardForRatioSum: number;
  cardAgRatioSum: number;
}

const MARKET_CODES = [
  'COMBO_BTTS_YES_O25',
  'COMBO_BTTS_NO_U25',
  'HSH_1ST',
  'HSH_2ND',
  'HSH_EQUAL',
  'FH_GOALS_O05',
  'FH_GOALS_O15',
  '2H_RESULT_HOME',
  '2H_RESULT_DRAW',
  '2H_RESULT_AWAY',
  '2H_DC_1X',
  '2H_DC_X2',
  'CARDS_O25',
  'CARDS_O35',
  'CARDS_O45',
] as const;

type MarketKey = typeof MARKET_CODES[number];

interface SampleRecord {
  div: string;
  dateMs: number;
  group: 'UK_WITH_REF' | 'EURO_NO_REF';
  market: MarketKey;
  rawProb: number;
  actual: number;
  baseRate: number;
}

async function main() {
  console.log('Fetching live football-data.co.uk CSVs across 22 leagues x 8 seasons + fixtures.csv...');
  const { allMatches, fixturesCsv } = await fetchAllData();
  console.log(`Fetched ${allMatches.length} finished matches cleanly.`);

  // Group by league & sort chronologically
  const byLeague = new Map<string, MatchRow[]>();
  for (const m of allMatches) {
    if (!byLeague.has(m.div)) byLeague.set(m.div, []);
    byLeague.get(m.div)!.push(m);
  }
  for (const list of byLeague.values()) {
    list.sort((a, b) => a.dateMs - b.dateMs || a.home.localeCompare(b.home));
  }

  // 1. 1H vs 2H correlation tracking (raw & expected-residual)
  const raw1H: number[] = [];
  const raw2H: number[] = [];
  const res1H: number[] = [];
  const res2H: number[] = [];
  const raw1HHome: number[] = [];
  const raw2HHome: number[] = [];
  const raw1HAway: number[] = [];
  const raw2HAway: number[] = [];
  const perLeagueCorr = new Map<string, { x: number[]; y: number[]; rx: number[]; ry: number[] }>();

  // 2. Half-share K sweep storage: for each K, accumulate Brier on FH_O05, FH_O15, HSH_*, 2H_RESULT_*, 2H_DC_*
  const K_CANDIDATES = [10, 20, 40, 80, Infinity] as const;
  const kSweepAccum = new Map<number, { fhO05: number[]; fhO15: number[]; hsh2nd: number[]; shHome: number[]; shDc1x: number[] }>();
  for (const k of K_CANDIDATES) {
    kSweepAccum.set(k, { fhO05: [], fhO15: [], hsh2nd: [], shHome: [], shDc1x: [] });
  }

  // 3. Walk-forward sample records for all target markets
  const allSamples: SampleRecord[] = [];
  const leagueCardsBaseStats = new Map<string, { n: number; o25: number; o35: number; o45: number; o55: number; sumCards: number }>();

  // Also load existing calibratedParams for rho / alpha baseline references if needed
  const calPath = path.join(process.cwd(), 'src/lib/prediction/calibratedParams.json');
  const existingCal = JSON.parse(fs.readFileSync(calPath, 'utf-8'));

  for (const [div, matches] of byLeague.entries()) {
    const group: 'UK_WITH_REF' | 'EURO_NO_REF' = UK_WITH_REF.has(div) ? 'UK_WITH_REF' : 'EURO_NO_REF';
    const leagueCfg = existingCal.leagues?.[div];
    const rho = leagueCfg?.goals?.dixonColesRho ?? -0.05;
    const cardsAlpha = leagueCfg?.cards?.overdispersionAlpha ?? 0.04;

    const teams = new Map<string, TeamState>();
    const seasonTables = new Map<string, Map<string, { pts: number; gd: number; gp: number }>>();
    const pairCardsHist = new Map<string, number[]>();

    // Expanding league averages
    let lgMatches = 0;
    let lgHomeG = 0, lgAwayG = 0;
    let lgHtMatches = 0, lg1HG = 0, lgFtGWithHt = 0;
    let lgCardsN = 0, lgCardsSum = 0;
    let lgCardsVarSum = 0;

    // Expanding actual base rates per market (pre-match causal!)
    const lgMarketHits: Record<MarketKey, { hits: number; n: number }> = {} as any;
    for (const mk of MARKET_CODES) lgMarketHits[mk] = { hits: 0, n: 0 };

    const seasonCards = new Map<string, { sum: number; n: number }>();

    const burnIn = Math.max(80, Math.floor(matches.length * 0.25));
    const perLc = { x: [] as number[], y: [] as number[], rx: [] as number[], ry: [] as number[] };
    perLeagueCorr.set(div, perLc);

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      if (!teams.has(m.home)) {
        teams.set(m.home, { matches: 0, wSum: 0, gfRatioSum: 0, gaRatioSum: 0, lastDateMs: m.dateMs, htMatches: 0, h1GoalsSum: 0, ftGoalsWithHtSum: 0, cardsMatches: 0, cardW: 0, cardForRatioSum: 0, cardAgRatioSum: 0 });
      }
      if (!teams.has(m.away)) {
        teams.set(m.away, { matches: 0, wSum: 0, gfRatioSum: 0, gaRatioSum: 0, lastDateMs: m.dateMs, htMatches: 0, h1GoalsSum: 0, ftGoalsWithHtSum: 0, cardsMatches: 0, cardW: 0, cardForRatioSum: 0, cardAgRatioSum: 0 });
      }
      const hState = teams.get(m.home)!;
      const aState = teams.get(m.away)!;

      // Prior-to-match league averages
      const avgHG = lgMatches >= 20 ? lgHomeG / lgMatches : 1.48;
      const avgAG = lgMatches >= 20 ? lgAwayG / lgMatches : 1.18;
      const league1HShare = lgHtMatches >= 20 && lgFtGWithHt > 0 ? Math.max(0.35, Math.min(0.55, lg1HG / lgFtGWithHt)) : 0.445;

      // Evaluate out-of-sample if past burn-in and both teams have >= 8 matches
      if (i >= burnIn && hState.matches >= 8 && aState.matches >= 8) {
        const hAtk = hState.wSum > 0 ? Math.max(0.3, Math.min(2.3, (hState.matches * (hState.gfRatioSum / hState.wSum) + 6 * 1.0) / (hState.matches + 6))) : 1.0;
        const hDef = hState.wSum > 0 ? Math.max(0.3, Math.min(2.3, (hState.matches * (hState.gaRatioSum / hState.wSum) + 6 * 1.0) / (hState.matches + 6))) : 1.0;
        const aAtk = aState.wSum > 0 ? Math.max(0.3, Math.min(2.3, (aState.matches * (aState.gfRatioSum / aState.wSum) + 6 * 1.0) / (aState.matches + 6))) : 1.0;
        const aDef = aState.wSum > 0 ? Math.max(0.3, Math.min(2.3, (aState.matches * (aState.gaRatioSum / aState.wSum) + 6 * 1.0) / (aState.matches + 6))) : 1.0;

        const lambda = Math.max(0.15, Math.min(4.5, hAtk * aDef * avgHG));
        const mu = Math.max(0.15, Math.min(4.5, aAtk * hDef * avgAG));

        const mat = buildMatrix(lambda, mu, rho, 8);
        let pBttsO25 = 0;
        let pBttsNoU25 = 0;
        for (let h = 0; h <= 8; h++) {
          for (let a = 0; a <= 8; a++) {
            const p = mat[h][a];
            if (h >= 1 && a >= 1 && h + a >= 3) pBttsO25 += p;
            if ((h === 0 || a === 0) && h + a <= 2) pBttsNoU25 += p;
          }
        }

        const bttsYesO25Actual = (m.fthg >= 1 && m.ftag >= 1 && m.fthg + m.ftag >= 3) ? 1 : 0;
        const bttsNoU25Actual = ((m.fthg === 0 || m.ftag === 0) && m.fthg + m.ftag <= 2) ? 1 : 0;

        if (lgMarketHits.COMBO_BTTS_YES_O25.n >= 30) {
          allSamples.push({ div, dateMs: m.dateMs, group, market: 'COMBO_BTTS_YES_O25', rawProb: pBttsO25, actual: bttsYesO25Actual, baseRate: lgMarketHits.COMBO_BTTS_YES_O25.hits / lgMarketHits.COMBO_BTTS_YES_O25.n });
          allSamples.push({ div, dateMs: m.dateMs, group, market: 'COMBO_BTTS_NO_U25', rawProb: pBttsNoU25, actual: bttsNoU25Actual, baseRate: lgMarketHits.COMBO_BTTS_NO_U25.hits / lgMarketHits.COMBO_BTTS_NO_U25.n });
        }

        // Half-time evaluation & correlation
        if (m.hthg !== null && m.htag !== null) {
          const h1 = m.hthg;
          const a1 = m.htag;
          const h2 = m.fthg - h1;
          const a2 = m.ftag - a1;
          const tot1H = h1 + a1;
          const tot2H = h2 + a2;

          raw1H.push(tot1H);
          raw2H.push(tot2H);
          raw1HHome.push(h1);
          raw2HHome.push(h2);
          raw1HAway.push(a1);
          raw2HAway.push(a2);
          const expTot1H = (lambda + mu) * league1HShare;
          const expTot2H = (lambda + mu) * (1 - league1HShare);
          res1H.push(tot1H - expTot1H);
          res2H.push(tot2H - expTot2H);
          perLc.x.push(tot1H);
          perLc.y.push(tot2H);
          perLc.rx.push(tot1H - expTot1H);
          perLc.ry.push(tot2H - expTot2H);

          const evalHalvesProbs = (share: number) => {
            const h1L = lambda * share;
            const a1L = mu * share;
            const h2L = lambda * (1 - share);
            const a2L = mu * (1 - share);
            let fhO05 = 1 - poissonProb(h1L + a1L, 0);
            let fhO15 = 1 - poissonProb(h1L + a1L, 0) - poissonProb(h1L + a1L, 1);

            let p1st = 0, p2nd = 0, pEq = 0;
            const pTot1: number[] = [];
            const pTot2: number[] = [];
            for (let k = 0; k <= 8; k++) {
              pTot1.push(poissonProb(h1L + a1L, k));
              pTot2.push(poissonProb(h2L + a2L, k));
            }
            for (let g1 = 0; g1 <= 8; g1++) {
              for (let g2 = 0; g2 <= 8; g2++) {
                const j = pTot1[g1] * pTot2[g2];
                if (g1 > g2) p1st += j;
                else if (g2 > g1) p2nd += j;
                else pEq += j;
              }
            }

            let shHome = 0, shDraw = 0, shAway = 0;
            for (let hg2 = 0; hg2 <= 6; hg2++) {
              const ph2 = poissonProb(h2L, hg2);
              for (let ag2 = 0; ag2 <= 6; ag2++) {
                const pa2 = poissonProb(a2L, ag2);
                const j = ph2 * pa2;
                if (hg2 > ag2) shHome += j;
                else if (hg2 === ag2) shDraw += j;
                else shAway += j;
              }
            }
            const sSum = shHome + shDraw + shAway;
            if (sSum > 0) {
              shHome /= sSum; shDraw /= sSum; shAway /= sSum;
            }
            return {
              fhO05, fhO15, p1st, p2nd, pEq,
              shHome, shDraw, shAway,
              shDc1x: shHome + shDraw,
              shDcX2: shAway + shDraw,
            };
          };

          const fhO05Act = tot1H > 0 ? 1 : 0;
          const fhO15Act = tot1H > 1 ? 1 : 0;
          const hsh1Act = tot1H > tot2H ? 1 : 0;
          const hsh2Act = tot2H > tot1H ? 1 : 0;
          const hshEqAct = tot1H === tot2H ? 1 : 0;
          const shHomeAct = h2 > a2 ? 1 : 0;
          const shDrawAct = h2 === a2 ? 1 : 0;
          const shAwayAct = a2 > h2 ? 1 : 0;
          const shDc1xAct = h2 >= a2 ? 1 : 0;
          const shDcX2Act = a2 >= h2 ? 1 : 0;

          // Team shrinkage K sweep
          for (const k of K_CANDIDATES) {
            let effShare = league1HShare;
            if (Number.isFinite(k)) {
              const hTeamShare = hState.htMatches > 0 && hState.ftGoalsWithHtSum > 0
                ? (hState.h1GoalsSum + k * league1HShare) / (hState.ftGoalsWithHtSum + k)
                : league1HShare;
              const aTeamShare = aState.htMatches > 0 && aState.ftGoalsWithHtSum > 0
                ? (aState.h1GoalsSum + k * league1HShare) / (aState.ftGoalsWithHtSum + k)
                : league1HShare;
              effShare = Math.max(0.33, Math.min(0.57, (hTeamShare + aTeamShare) / 2));
            }
            const hp = evalHalvesProbs(effShare);
            const acc = kSweepAccum.get(k)!;
            acc.fhO05.push(brierScore(hp.fhO05, fhO05Act));
            acc.fhO15.push(brierScore(hp.fhO15, fhO15Act));
            acc.hsh2nd.push(brierScore(hp.p2nd, hsh2Act));
            acc.shHome.push(brierScore(hp.shHome, shHomeAct));
            acc.shDc1x.push(brierScore(hp.shDc1x, shDc1xAct));
          }

          // Use league1HShare (or team K=40 later based on result, record using league1HShare baseline first)
          const hp = evalHalvesProbs(league1HShare);
          if (lgMarketHits.HSH_2ND.n >= 30) {
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'HSH_1ST', rawProb: hp.p1st, actual: hsh1Act, baseRate: lgMarketHits.HSH_1ST.hits / lgMarketHits.HSH_1ST.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'HSH_2ND', rawProb: hp.p2nd, actual: hsh2Act, baseRate: lgMarketHits.HSH_2ND.hits / lgMarketHits.HSH_2ND.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'HSH_EQUAL', rawProb: hp.pEq, actual: hshEqAct, baseRate: lgMarketHits.HSH_EQUAL.hits / lgMarketHits.HSH_EQUAL.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'FH_GOALS_O05', rawProb: hp.fhO05, actual: fhO05Act, baseRate: lgMarketHits.FH_GOALS_O05.hits / lgMarketHits.FH_GOALS_O05.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'FH_GOALS_O15', rawProb: hp.fhO15, actual: fhO15Act, baseRate: lgMarketHits.FH_GOALS_O15.hits / lgMarketHits.FH_GOALS_O15.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: '2H_RESULT_HOME', rawProb: hp.shHome, actual: shHomeAct, baseRate: lgMarketHits['2H_RESULT_HOME'].hits / lgMarketHits['2H_RESULT_HOME'].n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: '2H_RESULT_DRAW', rawProb: hp.shDraw, actual: shDrawAct, baseRate: lgMarketHits['2H_RESULT_DRAW'].hits / lgMarketHits['2H_RESULT_DRAW'].n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: '2H_RESULT_AWAY', rawProb: hp.shAway, actual: shAwayAct, baseRate: lgMarketHits['2H_RESULT_AWAY'].hits / lgMarketHits['2H_RESULT_AWAY'].n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: '2H_DC_1X', rawProb: hp.shDc1x, actual: shDc1xAct, baseRate: lgMarketHits['2H_DC_1X'].hits / lgMarketHits['2H_DC_1X'].n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: '2H_DC_X2', rawProb: hp.shDcX2, actual: shDcX2Act, baseRate: lgMarketHits['2H_DC_X2'].hits / lgMarketHits['2H_DC_X2'].n });
          }
        }

        // Cards evaluation (Run 1 features: own+conceded K=22, H2H pairing K=14 min=3, standings posGap)
        if (m.totalCards !== null && hState.cardsMatches >= 6 && aState.cardsMatches >= 6 && lgCardsN >= 40) {
          const sC = seasonCards.get(m.season);
          const lgAvgC = sC && sC.n >= 20 ? sC.sum / sC.n : lgCardsSum / lgCardsN;
          const K_CARDS = 22;
          const hFor = hState.cardW > 0 ? Math.max(0.6, Math.min(1.65, (hState.cardsMatches * (hState.cardForRatioSum / hState.cardW) + K_CARDS) / (hState.cardsMatches + K_CARDS))) : 1.0;
          const hAg = hState.cardW > 0 ? Math.max(0.6, Math.min(1.65, (hState.cardsMatches * (hState.cardAgRatioSum / hState.cardW) + K_CARDS) / (hState.cardsMatches + K_CARDS))) : 1.0;
          const aFor = aState.cardW > 0 ? Math.max(0.6, Math.min(1.65, (aState.cardsMatches * (aState.cardForRatioSum / aState.cardW) + K_CARDS) / (aState.cardsMatches + K_CARDS))) : 1.0;
          const aAg = aState.cardW > 0 ? Math.max(0.6, Math.min(1.65, (aState.cardsMatches * (aState.cardAgRatioSum / aState.cardW) + K_CARDS) / (aState.cardsMatches + K_CARDS))) : 1.0;

          const baseTeamC = lgAvgC / 2;
          let expHomeC = baseTeamC * Math.pow(hFor, 0.55) * Math.pow(aAg, 0.45);
          let expAwayC = baseTeamC * Math.pow(aFor, 0.55) * Math.pow(hAg, 0.45);
          let expTotalC = expHomeC + expAwayC;

          // Pair H2H K=14 min=3
          const pairKey = [m.home, m.away].sort().join('|');
          const pHist = pairCardsHist.get(pairKey) || [];
          if (pHist.length >= 3) {
            const recent = pHist.slice(-8);
            const avgH2h = recent.reduce((s, v) => s + v, 0) / recent.length;
            const mult = Math.max(0.84, Math.min(1.18, (recent.length * avgH2h + 14 * lgAvgC) / ((recent.length + 14) * lgAvgC)));
            expTotalC *= mult;
          }

          // Standings posGap
          const sTab = seasonTables.get(m.season);
          if (sTab && sTab.size >= 10) {
            const sorted = Array.from(sTab.entries()).sort((x, y) => y[1].pts - x[1].pts || y[1].gd - x[1].gd);
            const hPos = sorted.findIndex(x => x[0] === m.home) + 1;
            const aPos = sorted.findIndex(x => x[0] === m.away) + 1;
            if (hPos > 0 && aPos > 0) {
              const gap = Math.abs(hPos - aPos);
              const posMult = Math.max(0.95, Math.min(1.04, 1.02 - 0.004 * gap));
              expTotalC *= posMult;
            }
          }

          const calcOver = (line: number) => {
            let under = 0;
            for (let k = 0; k <= Math.floor(line); k++) under += negBinomialProb(expTotalC, k, cardsAlpha);
            return 1 - Math.min(0.98, Math.max(0.02, under));
          };

          const pO25 = calcOver(2.5);
          const pO35 = calcOver(3.5);
          const pO45 = calcOver(4.5);
          const aO25 = m.totalCards > 2.5 ? 1 : 0;
          const aO35 = m.totalCards > 3.5 ? 1 : 0;
          const aO45 = m.totalCards > 4.5 ? 1 : 0;

          if (lgMarketHits.CARDS_O25.n >= 30) {
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'CARDS_O25', rawProb: pO25, actual: aO25, baseRate: lgMarketHits.CARDS_O25.hits / lgMarketHits.CARDS_O25.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'CARDS_O35', rawProb: pO35, actual: aO35, baseRate: lgMarketHits.CARDS_O35.hits / lgMarketHits.CARDS_O35.n });
            allSamples.push({ div, dateMs: m.dateMs, group, market: 'CARDS_O45', rawProb: pO45, actual: aO45, baseRate: lgMarketHits.CARDS_O45.hits / lgMarketHits.CARDS_O45.n });
          }
        }
      }

      // Causal update AFTER match
      const updateDecay = (prevMs: number) => Math.exp(-Math.log(2) * Math.max(0, (m.dateMs - prevMs) / 86400000) / 365);
      const decayH = updateDecay(hState.lastDateMs);
      const decayA = updateDecay(aState.lastDateMs);

      hState.wSum = hState.wSum * decayH + 1;
      hState.gfRatioSum = hState.gfRatioSum * decayH + (m.fthg / Math.max(0.4, avgHG));
      hState.gaRatioSum = hState.gaRatioSum * decayH + (m.ftag / Math.max(0.4, avgAG));
      hState.matches++;
      hState.lastDateMs = m.dateMs;

      aState.wSum = aState.wSum * decayA + 1;
      aState.gfRatioSum = aState.gfRatioSum * decayA + (m.ftag / Math.max(0.4, avgAG));
      aState.gaRatioSum = aState.gaRatioSum * decayA + (m.fthg / Math.max(0.4, avgHG));
      aState.matches++;
      aState.lastDateMs = m.dateMs;

      lgMatches++;
      lgHomeG += m.fthg;
      lgAwayG += m.ftag;

      const byYes = m.fthg >= 1 && m.ftag >= 1 && m.fthg + m.ftag >= 3 ? 1 : 0;
      const bnNo = (m.fthg === 0 || m.ftag === 0) && m.fthg + m.ftag <= 2 ? 1 : 0;
      lgMarketHits.COMBO_BTTS_YES_O25.n++; lgMarketHits.COMBO_BTTS_YES_O25.hits += byYes;
      lgMarketHits.COMBO_BTTS_NO_U25.n++; lgMarketHits.COMBO_BTTS_NO_U25.hits += bnNo;

      if (m.hthg !== null && m.htag !== null) {
        const tot1H = m.hthg + m.htag;
        const totFT = m.fthg + m.ftag;
        const h2 = m.fthg - m.hthg;
        const a2 = m.ftag - m.htag;
        const tot2H = h2 + a2;

        lgHtMatches++;
        lg1HG += tot1H;
        lgFtGWithHt += totFT;

        hState.htMatches++; hState.h1GoalsSum += tot1H; hState.ftGoalsWithHtSum += totFT;
        aState.htMatches++; aState.h1GoalsSum += tot1H; aState.ftGoalsWithHtSum += totFT;

        lgMarketHits.HSH_1ST.n++; lgMarketHits.HSH_1ST.hits += tot1H > tot2H ? 1 : 0;
        lgMarketHits.HSH_2ND.n++; lgMarketHits.HSH_2ND.hits += tot2H > tot1H ? 1 : 0;
        lgMarketHits.HSH_EQUAL.n++; lgMarketHits.HSH_EQUAL.hits += tot1H === tot2H ? 1 : 0;
        lgMarketHits.FH_GOALS_O05.n++; lgMarketHits.FH_GOALS_O05.hits += tot1H > 0 ? 1 : 0;
        lgMarketHits.FH_GOALS_O15.n++; lgMarketHits.FH_GOALS_O15.hits += tot1H > 1 ? 1 : 0;
        lgMarketHits['2H_RESULT_HOME'].n++; lgMarketHits['2H_RESULT_HOME'].hits += h2 > a2 ? 1 : 0;
        lgMarketHits['2H_RESULT_DRAW'].n++; lgMarketHits['2H_RESULT_DRAW'].hits += h2 === a2 ? 1 : 0;
        lgMarketHits['2H_RESULT_AWAY'].n++; lgMarketHits['2H_RESULT_AWAY'].hits += a2 > h2 ? 1 : 0;
        lgMarketHits['2H_DC_1X'].n++; lgMarketHits['2H_DC_1X'].hits += h2 >= a2 ? 1 : 0;
        lgMarketHits['2H_DC_X2'].n++; lgMarketHits['2H_DC_X2'].hits += a2 >= h2 ? 1 : 0;
      }

      if (m.totalCards !== null && m.homeCards !== null && m.awayCards !== null) {
        const sC = seasonCards.get(m.season) || { sum: 0, n: 0 };
        const baseC = sC.n >= 20 ? sC.sum / sC.n : (lgCardsN >= 20 ? lgCardsSum / lgCardsN : 4.0);
        const halfC = Math.max(0.75, baseC / 2);

        hState.cardW = hState.cardW * decayH + 1;
        hState.cardForRatioSum = hState.cardForRatioSum * decayH + (m.homeCards / halfC);
        hState.cardAgRatioSum = hState.cardAgRatioSum * decayH + (m.awayCards / halfC);
        hState.cardsMatches++;

        aState.cardW = aState.cardW * decayA + 1;
        aState.cardForRatioSum = aState.cardForRatioSum * decayA + (m.awayCards / halfC);
        aState.cardAgRatioSum = aState.cardAgRatioSum * decayA + (m.homeCards / halfC);
        aState.cardsMatches++;

        lgCardsN++;
        lgCardsSum += m.totalCards;
        sC.sum += m.totalCards; sC.n++;
        seasonCards.set(m.season, sC);

        const pairKey = [m.home, m.away].sort().join('|');
        if (!pairCardsHist.has(pairKey)) pairCardsHist.set(pairKey, []);
        pairCardsHist.get(pairKey)!.push(m.totalCards);

        lgMarketHits.CARDS_O25.n++; lgMarketHits.CARDS_O25.hits += m.totalCards > 2.5 ? 1 : 0;
        lgMarketHits.CARDS_O35.n++; lgMarketHits.CARDS_O35.hits += m.totalCards > 3.5 ? 1 : 0;
        lgMarketHits.CARDS_O45.n++; lgMarketHits.CARDS_O45.hits += m.totalCards > 4.5 ? 1 : 0;

        const ls = leagueCardsBaseStats.get(div) || { n: 0, o25: 0, o35: 0, o45: 0, o55: 0, sumCards: 0 };
        ls.n++;
        ls.sumCards += m.totalCards;
        if (m.totalCards > 2.5) ls.o25++;
        if (m.totalCards > 3.5) ls.o35++;
        if (m.totalCards > 4.5) ls.o45++;
        if (m.totalCards > 5.5) ls.o55++;
        leagueCardsBaseStats.set(div, ls);
      }

      // Standings update
      if (!seasonTables.has(m.season)) seasonTables.set(m.season, new Map());
      const st = seasonTables.get(m.season)!;
      const hr = st.get(m.home) || { pts: 0, gd: 0, gp: 0 };
      const ar = st.get(m.away) || { pts: 0, gd: 0, gp: 0 };
      hr.gp++; ar.gp++;
      hr.gd += m.fthg - m.ftag; ar.gd += m.ftag - m.fthg;
      if (m.fthg > m.ftag) hr.pts += 3;
      else if (m.fthg === m.ftag) { hr.pts += 1; ar.pts += 1; }
      else ar.pts += 3;
      st.set(m.home, hr); st.set(m.away, ar);
    }
  }

  console.log('\n=== 1. FIRST-HALF vs SECOND-HALF INDEPENDENCE CHECK ===');
  const rawC = pearsonCorr(raw1H, raw2H);
  const resC = pearsonCorr(res1H, res2H);
  const hC = pearsonCorr(raw1HHome, raw2HHome);
  const aC = pearsonCorr(raw1HAway, raw2HAway);
  console.log(`Overall Total Goals 1H vs 2H: raw r = ${rawC.r.toFixed(4)} (N=${rawC.n}), residual r = ${resC.r.toFixed(4)} (N=${resC.n})`);
  console.log(`Home Team 1H vs 2H raw r = ${hC.r.toFixed(4)} | Away Team 1H vs 2H raw r = ${aC.r.toFixed(4)}`);

  console.log('\n=== 2. TEAM-LEVEL HALF-SHARE SHRINKAGE K SWEEP (vs K=Inf League-only Share) ===');
  const kSweepSummary: Record<string, any> = {};
  for (const k of K_CANDIDATES) {
    const acc = kSweepAccum.get(k)!;
    const mean = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
    const label = Number.isFinite(k) ? `K=${k}` : 'K=Inf';
    kSweepSummary[label] = {
      n: acc.fhO05.length,
      FH_O05: Number(mean(acc.fhO05).toFixed(6)),
      FH_O15: Number(mean(acc.fhO15).toFixed(6)),
      HSH_2ND: Number(mean(acc.hsh2nd).toFixed(6)),
      SH_HOME: Number(mean(acc.shHome).toFixed(6)),
      SH_DC_1X: Number(mean(acc.shDc1x).toFixed(6)),
    };
    console.log(
      `${label.padEnd(8)} N=${acc.fhO05.length} | FH_O05=${mean(acc.fhO05).toFixed(6)} | FH_O15=${mean(acc.fhO15).toFixed(6)} | HSH_2ND=${mean(acc.hsh2nd).toFixed(6)} | 2H_HOME=${mean(acc.shHome).toFixed(6)} | 2H_DC_1X=${mean(acc.shDc1x).toFixed(6)}`
    );
  }

  console.log('\n=== 3. WALK-FORWARD EVALUATION, SEPARATE PLATT FIT & PROMOTION GATES (OUT-OF-SAMPLE CHRONOLOGICAL) ===');
  const plattFitted: Record<string, { a: number; b: number }> = {};
  const evaluationSummary: Record<string, any> = {};

  for (const mk of MARKET_CODES) {
    const recs = allSamples
      .filter(s => s.market === mk)
      .sort((a, b) => a.dateMs - b.dateMs);
    const n = recs.length;
    if (n < 100) continue;

    // 2-fold chronological split across all leagues by dateMs: fit Platt on first 40%, test on last 60%
    const split = Math.floor(n * 0.40);
    const train = recs.slice(0, split);
    const test = recs.slice(split);

    const plattTrain = fitPlatt(train.map(r => r.rawProb), train.map(r => r.actual));
    const plattFull = fitPlatt(recs.map(r => r.rawProb), recs.map(r => r.actual));
    plattFitted[mk] = plattFull;

    const calProbs = test.map(r => sigmoid(plattTrain.a * logit(r.rawProb) + plattTrain.b));
    const modelBriers = test.map((r, idx) => brierScore(calProbs[idx], r.actual));
    const rawBriers = test.map(r => brierScore(r.rawProb, r.actual));
    const baseBriers = test.map(r => brierScore(r.baseRate, r.actual));
    const modelLLs = test.map((r, idx) => logLossScore(calProbs[idx], r.actual));
    const baseLLs = test.map(r => logLossScore(r.baseRate, r.actual));

    const mean = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
    const mBrier = mean(modelBriers);
    const rBrier = mean(rawBriers);
    const bBrier = mean(baseBriers);
    const mLL = mean(modelLLs);
    const bLL = mean(baseLLs);
    const hitRate = mean(test.map(r => r.actual));
    const bss = bBrier > 0 ? 1 - mBrier / bBrier : 0;
    const { ciLower, ciUpper } = bootstrapBss(modelBriers, baseBriers, 1000);
    const promoted = bss > 0 && ciLower > 0 && mLL < bLL && test.length >= 30;

    // Calibration buckets
    const buckets = [
      [0, 0.2], [0.2, 0.3], [0.3, 0.4], [0.4, 0.5],
      [0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]
    ].map(([lo, hi]) => {
      const inB = test
        .map((r, i) => ({ p: calProbs[i], y: r.actual }))
        .filter(x => x.p >= lo && x.p < hi);
      return {
        range: `${(lo * 100).toFixed(0)}-${(Math.min(1, hi) * 100).toFixed(0)}%`,
        n: inB.length,
        predAvg: inB.length > 0 ? Number(mean(inB.map(x => x.p)).toFixed(4)) : null,
        actualRate: inB.length > 0 ? Number(mean(inB.map(x => x.y)).toFixed(4)) : null,
      };
    }).filter(b => b.n > 0);

    // Group breakdown (UK_WITH_REF vs EURO_NO_REF)
    const groupRes: Record<string, any> = {};
    for (const grp of ['UK_WITH_REF', 'EURO_NO_REF'] as const) {
      const gIdx = test.map((r, i) => r.group === grp ? i : -1).filter(i => i >= 0);
      if (gIdx.length === 0) continue;
      const gmB = gIdx.map(i => modelBriers[i]);
      const gbB = gIdx.map(i => baseBriers[i]);
      const gmLL = gIdx.map(i => modelLLs[i]);
      const gbLL = gIdx.map(i => baseLLs[i]);
      const gBss = mean(gbB) > 0 ? 1 - mean(gmB) / mean(gbB) : 0;
      const gCi = bootstrapBss(gmB, gbB, 1000);
      groupRes[grp] = {
        n: gIdx.length,
        modelBrier: Number(mean(gmB).toFixed(5)),
        baseBrier: Number(mean(gbB).toFixed(5)),
        modelLogLoss: Number(mean(gmLL).toFixed(5)),
        baseLogLoss: Number(mean(gbLL).toFixed(5)),
        bss: Number(gBss.toFixed(4)),
        ciLower: gCi.ciLower,
        ciUpper: gCi.ciUpper,
        promoted: gBss > 0 && gCi.ciLower > 0 && mean(gmLL) < mean(gbLL) && gIdx.length >= 30,
      };
    }

    // Per-league breakdown
    const perLeagueRes: Record<string, any> = {};
    const promotedLeagues: string[] = [];
    for (const div of LEAGUES) {
      const lIdx = test.map((r, i) => r.div === div ? i : -1).filter(i => i >= 0);
      if (lIdx.length < 30) continue;
      const lmB = lIdx.map(i => modelBriers[i]);
      const lbB = lIdx.map(i => baseBriers[i]);
      const lmLL = lIdx.map(i => modelLLs[i]);
      const lbLL = lIdx.map(i => baseLLs[i]);
      const lBss = mean(lbB) > 0 ? 1 - mean(lmB) / mean(lbB) : 0;
      const lCi = bootstrapBss(lmB, lbB, 600);
      const lProm = lBss > 0 && lCi.ciLower > 0 && mean(lmLL) < mean(lbLL);
      if (lProm) promotedLeagues.push(div);
      perLeagueRes[div] = {
        n: lIdx.length,
        bss: Number(lBss.toFixed(4)),
        ciLower: lCi.ciLower,
        modelBrier: Number(mean(lmB).toFixed(5)),
        baseBrier: Number(mean(lbB).toFixed(5)),
        promoted: lProm,
      };
    }

    evaluationSummary[mk] = {
      totalN: n,
      testN: test.length,
      hitRate: Number(hitRate.toFixed(4)),
      plattFull,
      rawBrier: Number(rBrier.toFixed(5)),
      modelBrier: Number(mBrier.toFixed(5)),
      baseBrier: Number(bBrier.toFixed(5)),
      modelLogLoss: Number(mLL.toFixed(5)),
      baseLogLoss: Number(bLL.toFixed(5)),
      bss: Number(bss.toFixed(4)),
      ciLower,
      ciUpper,
      promoted,
      promotedLeagues,
      groups: groupRes,
      perLeague: perLeagueRes,
      buckets,
    };

    console.log(
      `${mk.padEnd(20)} | TestN=${String(test.length).padEnd(6)} | Hit=${(hitRate * 100).toFixed(1)}% | ModBrier=${mBrier.toFixed(5)} vs Base=${bBrier.toFixed(5)} | LL=${mLL.toFixed(5)} vs ${bLL.toFixed(5)} | BSS=${(bss >= 0 ? '+' : '') + bss.toFixed(4)} [${ciLower.toFixed(4)}, ${ciUpper.toFixed(4)}] | Platt=(${plattFull.a}, ${plattFull.b}) | ${promoted ? 'PROMOTED' : 'SPECULATIVE/SHADOW'}`
    );
    console.log(
      `   UK(n=${groupRes.UK_WITH_REF?.n}): BSS=${groupRes.UK_WITH_REF?.bss} [${groupRes.UK_WITH_REF?.ciLower}, ${groupRes.UK_WITH_REF?.ciUpper}] (${groupRes.UK_WITH_REF?.promoted ? 'PROMOTED' : 'REJECTED'}) | EURO(n=${groupRes.EURO_NO_REF?.n}): BSS=${groupRes.EURO_NO_REF?.bss} [${groupRes.EURO_NO_REF?.ciLower}, ${groupRes.EURO_NO_REF?.ciUpper}] (${groupRes.EURO_NO_REF?.promoted ? 'PROMOTED' : 'REJECTED'}) | Leagues promoted (${promotedLeagues.length}): ${promotedLeagues.join(',') || 'none'}`
    );
    console.log(
      `   Buckets: ${buckets.map(b => `${b.range}(n=${b.n}: ${(b.predAvg!*100).toFixed(1)}%->${(b.actualRate!*100).toFixed(1)}%)`).join(', ')}`
    );
  }

  console.log('\n=== 4. PER-LEAGUE CARDS BASE RATES (LIVE FD.CO.UK HISTORY) ===');
  for (const div of LEAGUES) {
    const ls = leagueCardsBaseStats.get(div);
    if (!ls) continue;
    const r25 = ls.o25 / ls.n;
    const r35 = ls.o35 / ls.n;
    const r45 = ls.o45 / ls.n;
    const flag25 = r25 >= 0.85 ? ' [>=85% CAP!]' : '';
    const flag35 = r35 >= 0.85 ? ' [>=85% CAP!]' : '';
    console.log(
      `${div.padEnd(4)} N=${String(ls.n).padEnd(5)} Avg=${(ls.sumCards / ls.n).toFixed(2)} | O2.5=${(r25 * 100).toFixed(1)}%${flag25} | O3.5=${(r35 * 100).toFixed(1)}%${flag35} | O4.5=${(r45 * 100).toFixed(1)}%`
    );
  }

  console.log('\n=== 5. LIVE UPCOMING FIXTURES SAMPLE CHECK ===');
  const liveFixturesSample: any[] = [];
  if (fixturesCsv) {
    const fixRows: Record<string, string>[] = parse(fixturesCsv, {
      columns: true,
      skip_empty_lines: true,
      bom: true,
      quote: '"',
      trim: true,
      relax_column_count: true,
    });
    console.log(`Live fixtures.csv total rows: ${fixRows.length}`);
    for (const f of fixRows.slice(0, 15)) {
      console.log(`  ${f['Div']} | ${f['Date']} ${f['Time'] || ''} | ${f['HomeTeam']} vs ${f['AwayTeam']} | Ref=${f['Referee'] || 'TBD'} | B365=${f['B365H']}/${f['B365D']}/${f['B365A']}`);
      liveFixturesSample.push({
        div: f['Div'],
        date: f['Date'],
        time: f['Time'] || '',
        home: f['HomeTeam'],
        away: f['AwayTeam'],
        referee: f['Referee'] || null,
        b365H: f['B365H'] || null,
        b365D: f['B365D'] || null,
        b365A: f['B365A'] || null,
      });
    }
  } else {
    console.log('fixtures.csv unavailable');
  }

  fs.writeFileSync(
    path.join(process.cwd(), 'tmp/research_part2_live_output.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      corr: { raw: rawC, residual: resC, home: hC, away: aC },
      kSweep: kSweepSummary,
      plattFitted,
      evaluationSummary,
      liveFixturesSample,
      leagueCardsBaseStats: Object.fromEntries(
        Array.from(leagueCardsBaseStats.entries()).map(([k, v]) => [
          k,
          {
            n: v.n,
            avg: Number((v.sumCards / v.n).toFixed(4)),
            o25Rate: Number((v.o25 / v.n).toFixed(4)),
            o35Rate: Number((v.o35 / v.n).toFixed(4)),
            o45Rate: Number((v.o45 / v.n).toFixed(4)),
            o55Rate: Number((v.o55 / v.n).toFixed(4)),
          },
        ])
      ),
    }, null, 2)
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
