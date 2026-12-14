/**
 * Audit shots & SOT coverage across all football-data.co.uk leagues and run
 * strictly causal walk-forward fitting, calibration (Platt), and OOS backtest.
 *
 * Run: npx tsx scripts/fit_shots_model.ts
 */
import fs from 'node:fs';
import path from 'node:path';

const CACHE_DIR = '/tmp/fdco_cache';
const ARTIFACT_PATH = path.resolve(process.cwd(), 'src/lib/prediction/shotsArtifact.json');
const CALIBRATED_PARAMS_PATH = path.resolve(process.cwd(), 'src/lib/prediction/calibratedParams.json');

const TOTAL_SHOTS_LINES = [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5, 30.5];
const TEAM_SHOTS_LINES = [7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5];
const TOTAL_SOT_LINES = [6.5, 7.5, 8.5, 9.5, 10.5, 11.5];
const TEAM_SOT_LINES = [2.5, 3.5, 4.5, 5.5, 6.5];

const COVERAGE_THRESHOLD = 0.85;
const DECAY_LAMBDA = 0.005;
const DAY_MS = 86_400_000;
const K_GOALS = 12;
const K_SHOTS = 14;
const K_SOT = 14;
const K_CONV = 18;
const MIN_LEAGUE_PRIOR = 30;
const MIN_TEAM_PRIOR = 6;

const ALIAS_TO_CANONICAL: Record<string, string> = {
  PL: 'E0',
  ELC: 'E1',
  PD: 'SP1',
  SA: 'I1',
  BL1: 'D1',
  FL1: 'F1',
  DED: 'N1',
  PPL: 'P1',
  TSL: 'T1',
  BRA: 'BSA',
  ROM: 'ROU',
  SUI: 'SWZ',
  SP: 'SC0',
};

interface RawMatch {
  league: string;
  season: string;
  dateStr: string;
  tsMs: number;
  homeTeam: string;
  awayTeam: string;
  fthg: number;
  ftag: number;
  hs: number | null;
  as: number | null;
  hst: number | null;
  ast: number | null;
}

interface SeasonCov {
  season: string;
  settledMatches: number;
  shotsRecorded: number;
  sotRecorded: number;
  bothRecorded: number;
  shotsShare: number;
  sotShare: number;
  bothShare: number;
}

interface LeagueCov {
  league: string;
  seasons: SeasonCov[];
  last3Seasons: string[];
  last3Settled: number;
  last3BothRecorded: number;
  last3ShotsShare: number;
  last3SotShare: number;
  last3BothShare: number;
  enabled: boolean;
}

interface TeamDecayState {
  matches: number;
  wSum: number;
  gfSum: number;
  gaSum: number;
  sfSum: number;
  saSum: number;
  tfSum: number;
  taSum: number;
  cfSum: number;
  caSum: number;
  lastMs: number;
}

interface LeagueRunning {
  n: number;
  sumHG: number;
  sumAG: number;
  sumHS: number;
  sumAS: number;
  sumHST: number;
  sumAST: number;
  sumHConv: number;
  sumAConv: number;
  totalShotsLineHits: number[];
  homeShotsLineHits: number[];
  awayShotsLineHits: number[];
  totalSotLineHits: number[];
  homeSotLineHits: number[];
  awaySotLineHits: number[];
}

function parseCsvLine(line: string): string[] {
  const res: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === ',' && !inQ) {
      res.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  res.push(cur.trim());
  return res;
}

function parseIntOpt(v: string | undefined): number | null {
  if (!v) return null;
  const t = v.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseDateMs(dStr: string | undefined): { iso: string; tsMs: number } | null {
  if (!dStr) return null;
  const parts = dStr.trim().split(/[/.-]/);
  if (parts.length !== 3) return null;
  const d = Number(parts[0]);
  const m = Number(parts[1]);
  let y = Number(parts[2]);
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(y)) return null;
  if (parts[2].length === 2) y += y > 50 ? 1900 : 2000;
  const dt = Date.UTC(y, m - 1, d, 15, 0, 0);
  if (!Number.isFinite(dt)) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { iso, tsMs: dt };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logit(p: number): number {
  const c = clamp(p, 1e-5, 1 - 1e-5);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

function negBinomialPmfArray(mu: number, alpha: number, maxK: number): number[] {
  const out = new Array<number>(maxK + 1).fill(0);
  const safeMu = Math.max(0.05, mu);
  if (alpha <= 0.0005) {
    let p = Math.exp(-safeMu);
    out[0] = p;
    for (let k = 1; k <= maxK; k++) {
      p *= safeMu / k;
      out[k] = p;
    }
  } else {
    const r = 1 / alpha;
    const p0 = r / (r + safeMu);
    const q = 1 - p0;
    let p = Math.pow(p0, r);
    out[0] = p;
    for (let k = 1; k <= maxK; k++) {
      p *= ((k - 1 + r) / k) * q;
      out[k] = p;
    }
  }
  const sum = out.reduce((s, v) => s + v, 0);
  if (sum > 0) {
    for (let k = 0; k <= maxK; k++) out[k] /= sum;
  } else {
    out[0] = 1;
  }
  return out;
}

function computeTotalProbsSarmanov(
  muH: number,
  alphaH: number,
  muA: number,
  alphaA: number,
  omega: number,
  maxSingle: number,
  lines: number[]
): Record<number, number> {
  const pH = negBinomialPmfArray(muH, alphaH, maxSingle);
  const pA = negBinomialPmfArray(muA, alphaA, maxSingle);
  const sdH = Math.sqrt(Math.max(0.1, muH + alphaH * muH * muH));
  const sdA = Math.sqrt(Math.max(0.1, muA + alphaA * muA * muA));

  // Bounded antisymmetric/centered scores using bounded z clamped to [-2.5, 2.5] then centered
  const rawZH = new Array<number>(maxSingle + 1);
  const rawZA = new Array<number>(maxSingle + 1);
  let meanZH = 0;
  let meanZA = 0;
  for (let k = 0; k <= maxSingle; k++) {
    rawZH[k] = clamp((k - muH) / sdH, -2.5, 2.5);
    rawZA[k] = clamp((k - muA) / sdA, -2.5, 2.5);
    meanZH += pH[k] * rawZH[k];
    meanZA += pA[k] * rawZA[k];
  }
  let varZH = 0;
  let varZA = 0;
  for (let k = 0; k <= maxSingle; k++) {
    rawZH[k] -= meanZH;
    rawZA[k] -= meanZA;
    varZH += pH[k] * rawZH[k] * rawZH[k];
    varZA += pA[k] * rawZA[k] * rawZA[k];
  }
  const invStdZH = varZH > 1e-6 ? 1 / Math.sqrt(varZH) : 1;
  const invStdZA = varZA > 1e-6 ? 1 / Math.sqrt(varZA) : 1;

  const totalPmf = new Array<number>(maxSingle * 2 + 1).fill(0);
  let mass = 0;
  const safeOmega = clamp(omega, -0.25, 0.25);

  for (let h = 0; h <= maxSingle; h++) {
    const ph = pH[h];
    if (ph < 1e-9) continue;
    const zh = rawZH[h] * invStdZH;
    for (let a = 0; a <= maxSingle; a++) {
      const pa = pA[a];
      if (pa < 1e-9) continue;
      const za = rawZA[a] * invStdZA;
      const factor = Math.max(0.05, 1 + safeOmega * zh * za);
      const joint = ph * pa * factor;
      totalPmf[h + a] += joint;
      mass += joint;
    }
  }
  const res: Record<number, number> = {};
  for (const l of lines) {
    const cut = Math.floor(l);
    let under = 0;
    for (let k = 0; k <= cut && k < totalPmf.length; k++) {
      under += totalPmf[k];
    }
    const underNorm = mass > 0 ? under / mass : 0.5;
    res[l] = clamp(1 - underNorm, 0.002, 0.998);
  }
  return res;
}

function computeTeamOverProbs(
  mu: number,
  alpha: number,
  maxSingle: number,
  lines: number[]
): Record<number, number> {
  const pmf = negBinomialPmfArray(mu, alpha, maxSingle);
  const res: Record<number, number> = {};
  for (const l of lines) {
    const cut = Math.floor(l);
    let under = 0;
    for (let k = 0; k <= cut && k < pmf.length; k++) under += pmf[k];
    res[l] = clamp(1 - under, 0.002, 0.998);
  }
  return res;
}

function getDecayedRatings(t: TeamDecayState | undefined, tsMs: number) {
  if (!t || t.matches === 0 || t.wSum <= 0) {
    return {
      matches: 0,
      goalAttack: 1.0,
      goalDef: 1.0,
      shotsFor: 1.0,
      shotsAg: 1.0,
      sotFor: 1.0,
      sotAg: 1.0,
      convFor: 1.0,
      convAg: 1.0,
    };
  }
  const dtDays = Math.max(0, (tsMs - t.lastMs) / DAY_MS);
  const dec = Math.exp(-DECAY_LAMBDA * dtDays);
  const w = t.wSum * dec;
  const n = t.matches;
  if (w <= 1e-9) {
    return {
      matches: n,
      goalAttack: 1.0,
      goalDef: 1.0,
      shotsFor: 1.0,
      shotsAg: 1.0,
      sotFor: 1.0,
      sotAg: 1.0,
      convFor: 1.0,
      convAg: 1.0,
    };
  }
  const avg = (s: number) => (s * dec) / w;
  return {
    matches: n,
    goalAttack: clamp((n * avg(t.gfSum) + K_GOALS) / (n + K_GOALS), 0.45, 2.2),
    goalDef: clamp((n * avg(t.gaSum) + K_GOALS) / (n + K_GOALS), 0.45, 2.2),
    shotsFor: clamp((n * avg(t.sfSum) + K_SHOTS) / (n + K_SHOTS), 0.55, 1.85),
    shotsAg: clamp((n * avg(t.saSum) + K_SHOTS) / (n + K_SHOTS), 0.55, 1.85),
    sotFor: clamp((n * avg(t.tfSum) + K_SOT) / (n + K_SOT), 0.50, 2.0),
    sotAg: clamp((n * avg(t.taSum) + K_SOT) / (n + K_SOT), 0.50, 2.0),
    convFor: clamp((n * avg(t.cfSum) + K_CONV) / (n + K_CONV), 0.65, 1.55),
    convAg: clamp((n * avg(t.caSum) + K_CONV) / (n + K_CONV), 0.65, 1.55),
  };
}

function updateTeamState(
  map: Map<string, TeamDecayState>,
  key: string,
  tsMs: number,
  vals: { gf: number; ga: number; sf: number; sa: number; tf: number; ta: number; cf: number; ca: number }
) {
  let st = map.get(key);
  if (!st) {
    st = {
      matches: 0,
      wSum: 0,
      gfSum: 0,
      gaSum: 0,
      sfSum: 0,
      saSum: 0,
      tfSum: 0,
      taSum: 0,
      cfSum: 0,
      caSum: 0,
      lastMs: tsMs,
    };
    map.set(key, st);
  } else if (st.matches > 0) {
    const dtDays = Math.max(0, (tsMs - st.lastMs) / DAY_MS);
    const dec = Math.exp(-DECAY_LAMBDA * dtDays);
    st.wSum *= dec;
    st.gfSum *= dec;
    st.gaSum *= dec;
    st.sfSum *= dec;
    st.saSum *= dec;
    st.tfSum *= dec;
    st.taSum *= dec;
    st.cfSum *= dec;
    st.caSum *= dec;
  }
  st.matches += 1;
  st.wSum += 1;
  st.gfSum += vals.gf;
  st.gaSum += vals.ga;
  st.sfSum += vals.sf;
  st.saSum += vals.sa;
  st.tfSum += vals.tf;
  st.taSum += vals.ta;
  st.cfSum += vals.cf;
  st.caSum += vals.ca;
  st.lastMs = tsMs;
}

function fitPlatt(samples: { p: number; y: number }[]): { a: number; b: number } {
  if (samples.length < 50) return { a: 1.0, b: 0.0 };
  let a = 1.0;
  let b = 0.0;
  const reg = 1e-4;
  for (let iter = 0; iter < 30; iter++) {
    let gA = reg * (a - 1);
    let gB = reg * b;
    let hAA = reg;
    let hAB = 0;
    let hBB = reg;
    for (let i = 0; i < samples.length; i++) {
      const z = logit(samples[i].p);
      const q = sigmoid(a * z + b);
      const diff = q - samples[i].y;
      const w = q * (1 - q);
      gA += diff * z;
      gB += diff;
      hAA += w * z * z;
      hAB += w * z;
      hBB += w;
    }
    const det = hAA * hBB - hAB * hAB;
    if (Math.abs(det) < 1e-12) break;
    const da = (hBB * gA - hAB * gB) / det;
    const db = (hAA * gB - hAB * gA) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) < 1e-6 && Math.abs(db) < 1e-6) break;
  }
  return {
    a: Number(clamp(a, 0.55, 1.45).toFixed(4)),
    b: Number(clamp(b, -0.5, 0.5).toFixed(4)),
  };
}

function applyPlatt(p: number, platt: { a: number; b: number }): number {
  return clamp(sigmoid(platt.a * logit(p) + platt.b), 0.002, 0.998);
}

function logLoss(p: number, y: number): number {
  const c = clamp(p, 1e-6, 1 - 1e-6);
  return -(y * Math.log(c) + (1 - y) * Math.log(1 - c));
}

function seededRng(seed: number) {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

interface MatchClusterErrors {
  brierModelSum: number;
  brierBaseSum: number;
  llModelSum: number;
  llBaseSum: number;
  count: number;
}

interface EvalSample {
  p: number;
  base: number;
  y: number;
}

interface FamilyReport {
  family: string;
  nMatches: number;
  nSamples: number;
  modelBrier: number;
  baselineBrier: number;
  brierGain: number;
  brierGainCi95: [number, number];
  bss: number;
  bssCi95: [number, number];
  modelLogLoss: number;
  baselineLogLoss: number;
  logLossGain: number;
  logLossGainCi95: [number, number];
  platt: { a: number; b: number };
  reliabilityByBand: Array<{
    band: string;
    n: number;
    meanPredicted: number;
    actualRate: number;
    gap: number;
  }>;
}

const RELIABILITY_BANDS = [
  { label: '0.00 to 0.20', min: 0.0, max: 0.2 },
  { label: '0.20 to 0.30', min: 0.2, max: 0.3 },
  { label: '0.30 to 0.40', min: 0.3, max: 0.4 },
  { label: '0.40 to 0.50', min: 0.4, max: 0.5 },
  { label: '0.50 to 0.60', min: 0.5, max: 0.6 },
  { label: '0.60 to 0.70', min: 0.6, max: 0.7 },
  { label: '0.70 to 0.80', min: 0.7, max: 0.8 },
  { label: '0.80 to 1.00', min: 0.8, max: 1.0001 },
];

function buildFamilyReport(
  family: string,
  clusters: MatchClusterErrors[],
  samples: EvalSample[],
  platt: { a: number; b: number },
  seed: number
): FamilyReport {
  let bM = 0;
  let bB = 0;
  let lM = 0;
  let lB = 0;
  let totalN = 0;
  for (const c of clusters) {
    bM += c.brierModelSum;
    bB += c.brierBaseSum;
    lM += c.llModelSum;
    lB += c.llBaseSum;
    totalN += c.count;
  }
  const modelBrier = bM / totalN;
  const baselineBrier = bB / totalN;
  const modelLogLoss = lM / totalN;
  const baselineLogLoss = lB / totalN;
  const brierGain = baselineBrier - modelBrier;
  const bss = baselineBrier > 0 ? brierGain / baselineBrier : 0;
  const logLossGain = baselineLogLoss - modelLogLoss;

  // 1000-sample match-cluster bootstrap 95% CI
  const rng = seededRng(seed);
  const M = clusters.length;
  const brierGainBoots: number[] = [];
  const bssBoots: number[] = [];
  const llGainBoots: number[] = [];
  for (let b = 0; b < 1000; b++) {
    let sbM = 0;
    let sbB = 0;
    let slM = 0;
    let slB = 0;
    let sn = 0;
    for (let i = 0; i < M; i++) {
      const idx = Math.floor(rng() * M);
      const c = clusters[idx];
      sbM += c.brierModelSum;
      sbB += c.brierBaseSum;
      slM += c.llModelSum;
      slB += c.llBaseSum;
      sn += c.count;
    }
    const mb = sbM / sn;
    const bb = sbB / sn;
    const mll = slM / sn;
    const bll = slB / sn;
    brierGainBoots.push(bb - mb);
    bssBoots.push(bb > 0 ? (bb - mb) / bb : 0);
    llGainBoots.push(bll - mll);
  }
  brierGainBoots.sort((x, y) => x - y);
  bssBoots.sort((x, y) => x - y);
  llGainBoots.sort((x, y) => x - y);

  const reliabilityByBand = RELIABILITY_BANDS.map((band) => {
    const sub = samples.filter((s) => s.p >= band.min && s.p < band.max);
    if (sub.length === 0) {
      return { band: band.label, n: 0, meanPredicted: 0, actualRate: 0, gap: 0 };
    }
    const meanP = sub.reduce((acc, s) => acc + s.p, 0) / sub.length;
    const act = sub.reduce((acc, s) => acc + s.y, 0) / sub.length;
    return {
      band: band.label,
      n: sub.length,
      meanPredicted: Number(meanP.toFixed(4)),
      actualRate: Number(act.toFixed(4)),
      gap: Number((act - meanP).toFixed(4)),
    };
  });

  return {
    family,
    nMatches: clusters.length,
    nSamples: totalN,
    modelBrier: Number(modelBrier.toFixed(5)),
    baselineBrier: Number(baselineBrier.toFixed(5)),
    brierGain: Number(brierGain.toFixed(5)),
    brierGainCi95: [
      Number(brierGainBoots[25].toFixed(5)),
      Number(brierGainBoots[975].toFixed(5)),
    ],
    bss: Number(bss.toFixed(5)),
    bssCi95: [
      Number(bssBoots[25].toFixed(5)),
      Number(bssBoots[975].toFixed(5)),
    ],
    modelLogLoss: Number(modelLogLoss.toFixed(5)),
    baselineLogLoss: Number(baselineLogLoss.toFixed(5)),
    logLossGain: Number(logLossGain.toFixed(5)),
    logLossGainCi95: [
      Number(llGainBoots[25].toFixed(5)),
      Number(llGainBoots[975].toFixed(5)),
    ],
    platt,
    reliabilityByBand,
  };
}

function main() {
  if (!fs.existsSync(CACHE_DIR)) {
    throw new Error(`CSV cache directory not found: ${CACHE_DIR}`);
  }
  const files = fs.readdirSync(CACHE_DIR).filter((f) => f.endsWith('.csv')).sort();
  const covMap = new Map<string, Map<string, { settled: number; shots: number; sot: number; both: number }>>();
  const allMatches: RawMatch[] = [];

  for (const file of files) {
    const raw = fs.readFileSync(path.join(CACHE_DIR, file), 'utf8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) continue;
    const hdr = parseCsvLine(lines[0]);
    const idx = (col: string) => hdr.indexOf(col);
    const iDiv = idx('Div');
    const iDate = idx('Date');
    const iHome = idx('HomeTeam');
    const iAway = idx('AwayTeam');
    const iHomeExtra = idx('Home');
    const iAwayExtra = idx('Away');
    const iFTHG = idx('FTHG');
    const iFTAG = idx('FTAG');
    const iHG = idx('HG');
    const iAG = idx('AG');
    const iHS = idx('HS');
    const iAS = idx('AS');
    const iHST = idx('HST');
    const iAST = idx('AST');
    const iSeason = idx('Season');

    const mMain = file.match(/^(\d{4})_([A-Z0-9]+)\.csv$/);
    const baseLeague = mMain ? mMain[2] : file.replace('.csv', '');
    const canonicalBase = ALIAS_TO_CANONICAL[baseLeague] || baseLeague;
    const fileSeason = mMain ? mMain[1] : null;

    for (let i = 1; i < lines.length; i++) {
      const row = parseCsvLine(lines[i]);
      const fthg = parseIntOpt(row[iFTHG >= 0 ? iFTHG : iHG]);
      const ftag = parseIntOpt(row[iFTAG >= 0 ? iFTAG : iAG]);
      if (fthg === null || ftag === null) continue;

      const divRaw = iDiv >= 0 && row[iDiv] ? row[iDiv].trim() : canonicalBase;
      const league = ALIAS_TO_CANONICAL[divRaw] || divRaw;
      const parsedDate = parseDateMs(row[iDate]);
      const season = fileSeason || (iSeason >= 0 && row[iSeason] ? row[iSeason].trim() : parsedDate ? parsedDate.iso.slice(0, 4) : 'ALL');
      const homeTeam = (row[iHome >= 0 ? iHome : iHomeExtra] || '').trim();
      const awayTeam = (row[iAway >= 0 ? iAway : iAwayExtra] || '').trim();
      if (!homeTeam || !awayTeam) continue;

      const hs = iHS >= 0 ? parseIntOpt(row[iHS]) : null;
      const as = iAS >= 0 ? parseIntOpt(row[iAS]) : null;
      const hst = iHST >= 0 ? parseIntOpt(row[iHST]) : null;
      const ast = iAST >= 0 ? parseIntOpt(row[iAST]) : null;

      let leagueSeasons = covMap.get(league);
      if (!leagueSeasons) {
        leagueSeasons = new Map();
        covMap.set(league, leagueSeasons);
      }
      let sc = leagueSeasons.get(season);
      if (!sc) {
        sc = { settled: 0, shots: 0, sot: 0, both: 0 };
        leagueSeasons.set(season, sc);
      }
      sc.settled += 1;
      const hasShots = hs !== null && as !== null;
      const hasSot = hst !== null && ast !== null;
      if (hasShots) sc.shots += 1;
      if (hasSot) sc.sot += 1;
      if (hasShots && hasSot) sc.both += 1;

      if (parsedDate) {
        allMatches.push({
          league,
          season,
          dateStr: parsedDate.iso,
          tsMs: parsedDate.tsMs,
          homeTeam,
          awayTeam,
          fthg,
          ftag,
          hs,
          as,
          hst,
          ast,
        });
      }
    }
  }

  // 1. Coverage report per league by season & last 3 seasons >= 85%
  const coverageByLeague: Record<string, LeagueCov> = {};
  const enabledLeagues: string[] = [];
  const disabledLeagues: string[] = [];

  console.log('=== SHOTS & SHOTS ON TARGET COVERAGE REPORT (settled matches, by season & last 3 seasons) ===');
  for (const league of Array.from(covMap.keys()).sort()) {
    const sMap = covMap.get(league)!;
    const seasonKeys = Array.from(sMap.keys()).sort();
    const seasons: SeasonCov[] = seasonKeys.map((s) => {
      const c = sMap.get(s)!;
      return {
        season: s,
        settledMatches: c.settled,
        shotsRecorded: c.shots,
        sotRecorded: c.sot,
        bothRecorded: c.both,
        shotsShare: c.settled > 0 ? Number((c.shots / c.settled).toFixed(4)) : 0,
        sotShare: c.settled > 0 ? Number((c.sot / c.settled).toFixed(4)) : 0,
        bothShare: c.settled > 0 ? Number((c.both / c.settled).toFixed(4)) : 0,
      };
    });
    const last3 = seasons.slice(-3);
    const l3Settled = last3.reduce((s, x) => s + x.settledMatches, 0);
    const l3Shots = last3.reduce((s, x) => s + x.shotsRecorded, 0);
    const l3Sot = last3.reduce((s, x) => s + x.sotRecorded, 0);
    const l3Both = last3.reduce((s, x) => s + x.bothRecorded, 0);
    const l3ShotsShare = l3Settled > 0 ? l3Shots / l3Settled : 0;
    const l3SotShare = l3Settled > 0 ? l3Sot / l3Settled : 0;
    const l3BothShare = l3Settled > 0 ? l3Both / l3Settled : 0;
    const enabled = l3Settled > 0 && l3BothShare >= COVERAGE_THRESHOLD;

    coverageByLeague[league] = {
      league,
      seasons,
      last3Seasons: last3.map((x) => x.season),
      last3Settled: l3Settled,
      last3BothRecorded: l3Both,
      last3ShotsShare: Number(l3ShotsShare.toFixed(4)),
      last3SotShare: Number(l3SotShare.toFixed(4)),
      last3BothShare: Number(l3BothShare.toFixed(4)),
      enabled,
    };

    if (enabled) enabledLeagues.push(league);
    else disabledLeagues.push(league);

    const last3Detail = last3
      .map((x) => `${x.season}:${x.bothRecorded}/${x.settledMatches}(${(x.bothShare * 100).toFixed(0)}%)`)
      .join(' ');
    console.log(
      `${league.padEnd(4)} | ${enabled ? 'ENABLED ' : 'DISABLED'} | last3=${(l3BothShare * 100).toFixed(1)}% (${l3Both}/${l3Settled}) | ${last3Detail}`
    );
  }
  console.log(`\nEnabled (${enabledLeagues.length}): ${enabledLeagues.join(', ')}`);
  console.log(`Disabled (${disabledLeagues.length}): ${disabledLeagues.join(', ')}\n`);

  // 2. Chronological causal simulation on enabled leagues with complete shots & SOT
  const enabledSet = new Set(enabledLeagues);
  const eligibleRaw = allMatches
    .filter((m) => enabledSet.has(m.league) && m.hs !== null && m.as !== null && m.hst !== null && m.ast !== null)
    .sort((a, b) => a.tsMs - b.tsMs || a.league.localeCompare(b.league) || a.homeTeam.localeCompare(b.homeTeam));

  console.log(`Chronological matches with shots+SOT in enabled leagues: ${eligibleRaw.length}`);

  interface CausalStep {
    match: RawMatch;
    leagueAvgHomeGoals: number;
    leagueAvgAwayGoals: number;
    leagueAvgHomeShots: number;
    leagueAvgAwayShots: number;
    leagueAvgHomeSot: number;
    leagueAvgAwaySot: number;
    leagueHomeConv: number;
    leagueAwayConv: number;
    homeXg: number;
    awayXg: number;
    rawMuShotsHome: number;
    rawMuShotsAway: number;
    rawMuSotDirectHome: number;
    rawMuSotDirectAway: number;
    rawMuSotConvHome: number;
    rawMuSotConvAway: number;
    baseTotalShots: number[];
    baseHomeShots: number[];
    baseAwayShots: number[];
    baseTotalSot: number[];
    baseHomeSot: number[];
    baseAwaySot: number[];
  }

  const leagueState = new Map<string, LeagueRunning>();
  const teamState = new Map<string, TeamDecayState>();
  const steps: CausalStep[] = [];

  for (const m of eligibleRaw) {
    let lr = leagueState.get(m.league);
    if (!lr) {
      lr = {
        n: 0,
        sumHG: 0,
        sumAG: 0,
        sumHS: 0,
        sumAS: 0,
        sumHST: 0,
        sumAST: 0,
        sumHConv: 0,
        sumAConv: 0,
        totalShotsLineHits: new Array(TOTAL_SHOTS_LINES.length).fill(0),
        homeShotsLineHits: new Array(TEAM_SHOTS_LINES.length).fill(0),
        awayShotsLineHits: new Array(TEAM_SHOTS_LINES.length).fill(0),
        totalSotLineHits: new Array(TOTAL_SOT_LINES.length).fill(0),
        homeSotLineHits: new Array(TEAM_SOT_LINES.length).fill(0),
        awaySotLineHits: new Array(TEAM_SOT_LINES.length).fill(0),
      };
      leagueState.set(m.league, lr);
    }

    const hKey = `${m.league}::${m.homeTeam}`;
    const aKey = `${m.league}::${m.awayTeam}`;
    const hRat = getDecayedRatings(teamState.get(hKey), m.tsMs);
    const aRat = getDecayedRatings(teamState.get(aKey), m.tsMs);

    const avgHG = lr.n > 0 ? lr.sumHG / lr.n : 1.5;
    const avgAG = lr.n > 0 ? lr.sumAG / lr.n : 1.2;
    const avgHS = lr.n > 0 ? lr.sumHS / lr.n : 13.0;
    const avgAS = lr.n > 0 ? lr.sumAS / lr.n : 10.5;
    const avgHST = lr.n > 0 ? lr.sumHST / lr.n : 4.5;
    const avgAST = lr.n > 0 ? lr.sumAST / lr.n : 3.6;
    const avgHConv = lr.n > 0 ? lr.sumHConv / lr.n : 0.34;
    const avgAConv = lr.n > 0 ? lr.sumAConv / lr.n : 0.34;

    if (lr.n >= MIN_LEAGUE_PRIOR && hRat.matches >= MIN_TEAM_PRIOR && aRat.matches >= MIN_TEAM_PRIOR) {
      const homeXg = clamp(hRat.goalAttack * aRat.goalDef * avgHG, 0.25, 4.5);
      const awayXg = clamp(aRat.goalAttack * hRat.goalDef * avgAG, 0.20, 4.0);
      const rawMuShotsHome = clamp(avgHS * hRat.shotsFor * aRat.shotsAg, 3.0, 28.0);
      const rawMuShotsAway = clamp(avgAS * aRat.shotsFor * hRat.shotsAg, 2.5, 25.0);
      const rawMuSotDirectHome = clamp(avgHST * hRat.sotFor * aRat.sotAg, 1.0, 14.0);
      const rawMuSotDirectAway = clamp(avgAST * aRat.sotFor * hRat.sotAg, 0.8, 12.0);
      const rawMuSotConvHome = clamp(rawMuShotsHome * avgHConv * hRat.convFor * aRat.convAg, 1.0, 14.0);
      const rawMuSotConvAway = clamp(rawMuShotsAway * avgAConv * aRat.convFor * hRat.convAg, 0.8, 12.0);

      // Causal smoothed league-average empirical baseline per line
      const smoothRate = (hits: number, n: number, fallback: number) =>
        clamp((hits + 6 * fallback) / (n + 6), 0.01, 0.99);

      steps.push({
        match: m,
        leagueAvgHomeGoals: avgHG,
        leagueAvgAwayGoals: avgAG,
        leagueAvgHomeShots: avgHS,
        leagueAvgAwayShots: avgAS,
        leagueAvgHomeSot: avgHST,
        leagueAvgAwaySot: avgAST,
        leagueHomeConv: avgHConv,
        leagueAwayConv: avgAConv,
        homeXg,
        awayXg,
        rawMuShotsHome,
        rawMuShotsAway,
        rawMuSotDirectHome,
        rawMuSotDirectAway,
        rawMuSotConvHome,
        rawMuSotConvAway,
        baseTotalShots: TOTAL_SHOTS_LINES.map((_, idx) => smoothRate(lr!.totalShotsLineHits[idx], lr!.n, 0.5)),
        baseHomeShots: TEAM_SHOTS_LINES.map((_, idx) => smoothRate(lr!.homeShotsLineHits[idx], lr!.n, 0.5)),
        baseAwayShots: TEAM_SHOTS_LINES.map((_, idx) => smoothRate(lr!.awayShotsLineHits[idx], lr!.n, 0.5)),
        baseTotalSot: TOTAL_SOT_LINES.map((_, idx) => smoothRate(lr!.totalSotLineHits[idx], lr!.n, 0.5)),
        baseHomeSot: TEAM_SOT_LINES.map((_, idx) => smoothRate(lr!.homeSotLineHits[idx], lr!.n, 0.5)),
        baseAwaySot: TEAM_SOT_LINES.map((_, idx) => smoothRate(lr!.awaySotLineHits[idx], lr!.n, 0.5)),
      });
    }

    // Causal post-match updates
    const hs = m.hs!;
    const as = m.as!;
    const hst = m.hst!;
    const ast = m.ast!;
    const prevHG = lr.n > 0 ? lr.sumHG / lr.n : 1.5;
    const prevAG = lr.n > 0 ? lr.sumAG / lr.n : 1.2;
    const prevHS = lr.n > 0 ? lr.sumHS / lr.n : 13.0;
    const prevAS = lr.n > 0 ? lr.sumAS / lr.n : 10.5;
    const prevHST = lr.n > 0 ? lr.sumHST / lr.n : 4.5;
    const prevAST = lr.n > 0 ? lr.sumAST / lr.n : 3.6;
    const prevHC = lr.n > 0 ? lr.sumHConv / lr.n : 0.34;
    const prevAC = lr.n > 0 ? lr.sumAConv / lr.n : 0.34;

    const hConv = hs > 0 ? Math.min(1, hst / hs) : prevHC;
    const aConv = as > 0 ? Math.min(1, ast / as) : prevAC;

    updateTeamState(teamState, hKey, m.tsMs, {
      gf: m.fthg / Math.max(0.5, prevHG),
      ga: m.ftag / Math.max(0.5, prevAG),
      sf: hs / Math.max(4, prevHS),
      sa: as / Math.max(4, prevAS),
      tf: hst / Math.max(1.5, prevHST),
      ta: ast / Math.max(1.5, prevAST),
      cf: hConv / Math.max(0.15, prevHC),
      ca: aConv / Math.max(0.15, prevAC),
    });
    updateTeamState(teamState, aKey, m.tsMs, {
      gf: m.ftag / Math.max(0.5, prevAG),
      ga: m.fthg / Math.max(0.5, prevHG),
      sf: as / Math.max(4, prevAS),
      sa: hs / Math.max(4, prevHS),
      tf: ast / Math.max(1.5, prevAST),
      ta: hst / Math.max(1.5, prevHST),
      cf: aConv / Math.max(0.15, prevAC),
      ca: hConv / Math.max(0.15, prevHC),
    });

    lr.n += 1;
    lr.sumHG += m.fthg;
    lr.sumAG += m.ftag;
    lr.sumHS += hs;
    lr.sumAS += as;
    lr.sumHST += hst;
    lr.sumAST += ast;
    lr.sumHConv += hConv;
    lr.sumAConv += aConv;

    const totS = hs + as;
    const totT = hst + ast;
    TOTAL_SHOTS_LINES.forEach((l, idx) => { if (totS > l) lr!.totalShotsLineHits[idx] += 1; });
    TEAM_SHOTS_LINES.forEach((l, idx) => {
      if (hs > l) lr!.homeShotsLineHits[idx] += 1;
      if (as > l) lr!.awayShotsLineHits[idx] += 1;
    });
    TOTAL_SOT_LINES.forEach((l, idx) => { if (totT > l) lr!.totalSotLineHits[idx] += 1; });
    TEAM_SOT_LINES.forEach((l, idx) => {
      if (hst > l) lr!.homeSotLineHits[idx] += 1;
      if (ast > l) lr!.awaySotLineHits[idx] += 1;
    });
  }

  // Split chronologically: 35% fit/calibration fold, 65% strict OOS test fold
  const splitIdx = Math.floor(steps.length * 0.35);
  const fitSteps = steps.slice(0, splitIdx);
  const testSteps = steps.slice(splitIdx);
  console.log(`Walk-forward steps: total=${steps.length}, fit=${fitSteps.length} (${fitSteps[0].match.dateStr}..${fitSteps[fitSteps.length - 1].match.dateStr}), oos=${testSteps.length} (${testSteps[0].match.dateStr}..${testSteps[testSteps.length - 1].match.dateStr})`);

  // 3. Fit dispersion alphas (MoM on fit fold, shrunk per league & globally) + correlation between H & A
  const perLeagueStats: Record<string, {
    matches: number;
    avgHomeShots: number;
    avgAwayShots: number;
    avgHomeSot: number;
    avgAwaySot: number;
    avgHomeConv: number;
    avgAwayConv: number;
    alphaHomeShots: number;
    alphaAwayShots: number;
    alphaHomeSot: number;
    alphaAwaySot: number;
    shotsCorr: number;
    sotCorr: number;
  }> = {};

  function estimateAlpha(pairs: Array<{ y: number; mu: number }>): number {
    let num = 0;
    let den = 0;
    for (const p of pairs) {
      const diff = p.y - p.mu;
      num += diff * diff - p.mu;
      den += p.mu * p.mu;
    }
    return den > 0 ? clamp(num / den, 0.015, 0.35) : 0.09;
  }

  function estimateResidualCorr(pairs: Array<{ yH: number; muH: number; aH: number; yA: number; muA: number; aA: number }>): number {
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (const p of pairs) {
      const sdH = Math.sqrt(Math.max(0.1, p.muH + p.aH * p.muH * p.muH));
      const sdA = Math.sqrt(Math.max(0.1, p.muA + p.aA * p.muA * p.muA));
      const zH = (p.yH - p.muH) / sdH;
      const zA = (p.yA - p.muA) / sdA;
      sxy += zH * zA;
      sxx += zH * zH;
      syy += zA * zA;
    }
    return sxx > 0 && syy > 0 ? clamp(sxy / Math.sqrt(sxx * syy), -0.35, 0.35) : 0;
  }

  const globalAlphaHS = estimateAlpha(fitSteps.map((s) => ({ y: s.match.hs!, mu: s.rawMuShotsHome })));
  const globalAlphaAS = estimateAlpha(fitSteps.map((s) => ({ y: s.match.as!, mu: s.rawMuShotsAway })));
  const globalAlphaHT = estimateAlpha(fitSteps.map((s) => ({ y: s.match.hst!, mu: s.rawMuSotDirectHome })));
  const globalAlphaAT = estimateAlpha(fitSteps.map((s) => ({ y: s.match.ast!, mu: s.rawMuSotDirectAway })));
  const globalShotsCorr = estimateResidualCorr(
    fitSteps.map((s) => ({
      yH: s.match.hs!,
      muH: s.rawMuShotsHome,
      aH: globalAlphaHS,
      yA: s.match.as!,
      muA: s.rawMuShotsAway,
      aA: globalAlphaAS,
    }))
  );
  const globalSotCorr = estimateResidualCorr(
    fitSteps.map((s) => ({
      yH: s.match.hst!,
      muH: s.rawMuSotDirectHome,
      aH: globalAlphaHT,
      yA: s.match.ast!,
      muA: s.rawMuSotDirectAway,
      aA: globalAlphaAT,
    }))
  );

  for (const league of enabledLeagues) {
    const lr = leagueState.get(league)!;
    const fitL = fitSteps.filter((s) => s.match.league === league);
    const w = fitL.length;
    const shrink = (est: number, glob: number) => Number(((w * est + 300 * glob) / (w + 300)).toFixed(4));
    const aHS = w > 20 ? shrink(estimateAlpha(fitL.map((s) => ({ y: s.match.hs!, mu: s.rawMuShotsHome }))), globalAlphaHS) : Number(globalAlphaHS.toFixed(4));
    const aAS = w > 20 ? shrink(estimateAlpha(fitL.map((s) => ({ y: s.match.as!, mu: s.rawMuShotsAway }))), globalAlphaAS) : Number(globalAlphaAS.toFixed(4));
    const aHT = w > 20 ? shrink(estimateAlpha(fitL.map((s) => ({ y: s.match.hst!, mu: s.rawMuSotDirectHome }))), globalAlphaHT) : Number(globalAlphaHT.toFixed(4));
    const aAT = w > 20 ? shrink(estimateAlpha(fitL.map((s) => ({ y: s.match.ast!, mu: s.rawMuSotDirectAway }))), globalAlphaAT) : Number(globalAlphaAT.toFixed(4));

    const cShots = w > 20
      ? shrink(
          estimateResidualCorr(
            fitL.map((s) => ({ yH: s.match.hs!, muH: s.rawMuShotsHome, aH: aHS, yA: s.match.as!, muA: s.rawMuShotsAway, aA: aAS }))
          ),
          globalShotsCorr
        )
      : Number(globalShotsCorr.toFixed(4));
    const cSot = w > 20
      ? shrink(
          estimateResidualCorr(
            fitL.map((s) => ({ yH: s.match.hst!, muH: s.rawMuSotDirectHome, aH: aHT, yA: s.match.ast!, muA: s.rawMuSotDirectAway, aA: aAT }))
          ),
          globalSotCorr
        )
      : Number(globalSotCorr.toFixed(4));

    perLeagueStats[league] = {
      matches: lr.n,
      avgHomeShots: Number((lr.sumHS / lr.n).toFixed(4)),
      avgAwayShots: Number((lr.sumAS / lr.n).toFixed(4)),
      avgHomeSot: Number((lr.sumHST / lr.n).toFixed(4)),
      avgAwaySot: Number((lr.sumAST / lr.n).toFixed(4)),
      avgHomeConv: Number((lr.sumHConv / lr.n).toFixed(4)),
      avgAwayConv: Number((lr.sumAConv / lr.n).toFixed(4)),
      alphaHomeShots: aHS,
      alphaAwayShots: aAS,
      alphaHomeSot: aHT,
      alphaAwaySot: aAT,
      shotsCorr: cShots,
      sotCorr: cSot,
    };
  }

  console.log(`\nFitted global alphas: HS=${globalAlphaHS.toFixed(4)}, AS=${globalAlphaAS.toFixed(4)}, HST=${globalAlphaHT.toFixed(4)}, AST=${globalAlphaAT.toFixed(4)}`);
  console.log(`Fitted global residual corr(H,A): shots=${globalShotsCorr.toFixed(4)}, sot=${globalSotCorr.toFixed(4)}`);

  // 4. Tune xG covariate weight gamma on fit fold (subsampled evenly for speed)
  const tuneSteps = fitSteps.filter((_, i) => i % 2 === 0);
  const xgCovariateCandidates = [0.0, 0.08, 0.14, 0.20, 0.28];
  let bestGammaShots = 0.14;
  let bestShotsFitLL = Infinity;
  for (const gamma of xgCovariateCandidates) {
    let ll = 0;
    let cnt = 0;
    for (const st of tuneSteps) {
      const lCfg = perLeagueStats[st.match.league];
      const muH = clamp(st.rawMuShotsHome * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), gamma), 3.0, 28.0);
      const muA = clamp(st.rawMuShotsAway * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), gamma), 2.5, 25.0);
      const probsTot = computeTotalProbsSarmanov(muH, lCfg.alphaHomeShots, muA, lCfg.alphaAwayShots, lCfg.shotsCorr, 36, TOTAL_SHOTS_LINES);
      const tot = st.match.hs! + st.match.as!;
      for (const l of TOTAL_SHOTS_LINES) {
        ll += logLoss(probsTot[l], tot > l ? 1 : 0);
        cnt += 1;
      }
    }
    const meanLL = ll / cnt;
    if (meanLL < bestShotsFitLL) {
      bestShotsFitLL = meanLL;
      bestGammaShots = gamma;
    }
  }

  // Compare SOT Direct vs Shots x Conversion Rate across gammaSot on fit fold
  let bestSotMethod: 'direct' | 'conversion' = 'direct';
  let bestGammaSot = 0.14;
  let bestSotFitLL = Infinity;
  let fitLlDirectBest = Infinity;
  let fitLlConvBest = Infinity;

  for (const method of ['direct', 'conversion'] as const) {
    for (const gamma of xgCovariateCandidates) {
      let ll = 0;
      let cnt = 0;
      for (const st of tuneSteps) {
        const lCfg = perLeagueStats[st.match.league];
        const baseH = method === 'direct' ? st.rawMuSotDirectHome : st.rawMuSotConvHome;
        const baseA = method === 'direct' ? st.rawMuSotDirectAway : st.rawMuSotConvAway;
        const muH = clamp(baseH * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), gamma), 1.0, 14.0);
        const muA = clamp(baseA * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), gamma), 0.8, 12.0);
        const probsTot = computeTotalProbsSarmanov(muH, lCfg.alphaHomeSot, muA, lCfg.alphaAwaySot, lCfg.sotCorr, 18, TOTAL_SOT_LINES);
        const probsH = computeTeamOverProbs(muH, lCfg.alphaHomeSot, 18, TEAM_SOT_LINES);
        const probsA = computeTeamOverProbs(muA, lCfg.alphaAwaySot, 18, TEAM_SOT_LINES);
        const totT = st.match.hst! + st.match.ast!;
        for (const l of TOTAL_SOT_LINES) { ll += logLoss(probsTot[l], totT > l ? 1 : 0); cnt++; }
        for (const l of TEAM_SOT_LINES) {
          ll += logLoss(probsH[l], st.match.hst! > l ? 1 : 0);
          ll += logLoss(probsA[l], st.match.ast! > l ? 1 : 0);
          cnt += 2;
        }
      }
      const meanLL = ll / cnt;
      if (method === 'direct' && meanLL < fitLlDirectBest) fitLlDirectBest = meanLL;
      if (method === 'conversion' && meanLL < fitLlConvBest) fitLlConvBest = meanLL;
      if (meanLL < bestSotFitLL) {
        bestSotFitLL = meanLL;
        bestSotMethod = method;
        bestGammaSot = gamma;
      }
    }
  }

  console.log(`xG covariate gammaShots=${bestGammaShots} (fit LL=${bestShotsFitLL.toFixed(5)})`);
  console.log(`SOT method comparison on fit fold: direct=${fitLlDirectBest.toFixed(5)}, conversion=${fitLlConvBest.toFixed(5)} -> winner: ${bestSotMethod} (gammaSot=${bestGammaSot})`);

  // 5. Fit Platt recalibration parameters on second half of fitSteps (to calibrate model probabilities honestly)
  const plattSamples: Record<'total_shots' | 'team_shots' | 'total_sot' | 'team_sot', { p: number; y: number }[]> = {
    total_shots: [],
    team_shots: [],
    total_sot: [],
    team_sot: [],
  };

  for (const st of fitSteps) {
    const lCfg = perLeagueStats[st.match.league];
    const muSH = clamp(st.rawMuShotsHome * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), bestGammaShots), 3.0, 28.0);
    const muSA = clamp(st.rawMuShotsAway * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), bestGammaShots), 2.5, 25.0);
    const baseTH = bestSotMethod === 'direct' ? st.rawMuSotDirectHome : st.rawMuSotConvHome;
    const baseTA = bestSotMethod === 'direct' ? st.rawMuSotDirectAway : st.rawMuSotConvAway;
    const muTH = clamp(baseTH * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), bestGammaSot), 1.0, 14.0);
    const muTA = clamp(baseTA * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), bestGammaSot), 0.8, 12.0);

    const pTotS = computeTotalProbsSarmanov(muSH, lCfg.alphaHomeShots, muSA, lCfg.alphaAwayShots, lCfg.shotsCorr, 36, TOTAL_SHOTS_LINES);
    const pHS = computeTeamOverProbs(muSH, lCfg.alphaHomeShots, 36, TEAM_SHOTS_LINES);
    const pAS = computeTeamOverProbs(muSA, lCfg.alphaAwayShots, 36, TEAM_SHOTS_LINES);
    const pTotT = computeTotalProbsSarmanov(muTH, lCfg.alphaHomeSot, muTA, lCfg.alphaAwaySot, lCfg.sotCorr, 18, TOTAL_SOT_LINES);
    const pHT = computeTeamOverProbs(muTH, lCfg.alphaHomeSot, 18, TEAM_SOT_LINES);
    const pAT = computeTeamOverProbs(muTA, lCfg.alphaAwaySot, 18, TEAM_SOT_LINES);

    const totS = st.match.hs! + st.match.as!;
    const totT = st.match.hst! + st.match.ast!;
    for (const l of TOTAL_SHOTS_LINES) plattSamples.total_shots.push({ p: pTotS[l], y: totS > l ? 1 : 0 });
    for (const l of TEAM_SHOTS_LINES) {
      plattSamples.team_shots.push({ p: pHS[l], y: st.match.hs! > l ? 1 : 0 });
      plattSamples.team_shots.push({ p: pAS[l], y: st.match.as! > l ? 1 : 0 });
    }
    for (const l of TOTAL_SOT_LINES) plattSamples.total_sot.push({ p: pTotT[l], y: totT > l ? 1 : 0 });
    for (const l of TEAM_SOT_LINES) {
      plattSamples.team_sot.push({ p: pHT[l], y: st.match.hst! > l ? 1 : 0 });
      plattSamples.team_sot.push({ p: pAT[l], y: st.match.ast! > l ? 1 : 0 });
    }
  }

  const plattParams = {
    total_shots: fitPlatt(plattSamples.total_shots),
    team_shots: fitPlatt(plattSamples.team_shots),
    total_sot: fitPlatt(plattSamples.total_sot),
    team_sot: fitPlatt(plattSamples.team_sot),
  };

  // 6. Strictly OOS walk-forward evaluation on testSteps
  const clusters: Record<'total_shots' | 'team_shots' | 'total_sot' | 'team_sot', MatchClusterErrors[]> = {
    total_shots: [],
    team_shots: [],
    total_sot: [],
    team_sot: [],
  };
  const evalSamples: Record<'total_shots' | 'team_shots' | 'total_sot' | 'team_sot', EvalSample[]> = {
    total_shots: [],
    team_shots: [],
    total_sot: [],
    team_sot: [],
  };

  // Also check both SOT methods OOS for verification
  let oosDirectSotLLSum = 0;
  let oosDirectSotCnt = 0;
  let oosConvSotLLSum = 0;
  let oosConvSotCnt = 0;

  for (const st of testSteps) {
    const lCfg = perLeagueStats[st.match.league];
    const muSH = clamp(st.rawMuShotsHome * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), bestGammaShots), 3.0, 28.0);
    const muSA = clamp(st.rawMuShotsAway * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), bestGammaShots), 2.5, 25.0);

    const muTHDirect = clamp(st.rawMuSotDirectHome * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), bestGammaSot), 1.0, 14.0);
    const muTADirect = clamp(st.rawMuSotDirectAway * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), bestGammaSot), 0.8, 12.0);
    const muTHConv = clamp(st.rawMuSotConvHome * Math.pow(st.homeXg / Math.max(0.4, st.leagueAvgHomeGoals), bestGammaSot), 1.0, 14.0);
    const muTAConv = clamp(st.rawMuSotConvAway * Math.pow(st.awayXg / Math.max(0.4, st.leagueAvgAwayGoals), bestGammaSot), 0.8, 12.0);

    const muTH = bestSotMethod === 'direct' ? muTHDirect : muTHConv;
    const muTA = bestSotMethod === 'direct' ? muTADirect : muTAConv;

    const pTotS = computeTotalProbsSarmanov(muSH, lCfg.alphaHomeShots, muSA, lCfg.alphaAwayShots, lCfg.shotsCorr, 36, TOTAL_SHOTS_LINES);
    const pHS = computeTeamOverProbs(muSH, lCfg.alphaHomeShots, 36, TEAM_SHOTS_LINES);
    const pAS = computeTeamOverProbs(muSA, lCfg.alphaAwayShots, 36, TEAM_SHOTS_LINES);
    const pTotT = computeTotalProbsSarmanov(muTH, lCfg.alphaHomeSot, muTA, lCfg.alphaAwaySot, lCfg.sotCorr, 18, TOTAL_SOT_LINES);
    const pHT = computeTeamOverProbs(muTH, lCfg.alphaHomeSot, 18, TEAM_SOT_LINES);
    const pAT = computeTeamOverProbs(muTA, lCfg.alphaAwaySot, 18, TEAM_SOT_LINES);

    // Secondary tracking for OOS direct vs conversion comparison
    const pTotTDirect = computeTotalProbsSarmanov(muTHDirect, lCfg.alphaHomeSot, muTADirect, lCfg.alphaAwaySot, lCfg.sotCorr, 18, TOTAL_SOT_LINES);
    const pTotTConv = computeTotalProbsSarmanov(muTHConv, lCfg.alphaHomeSot, muTAConv, lCfg.alphaAwaySot, lCfg.sotCorr, 18, TOTAL_SOT_LINES);
    const totT = st.match.hst! + st.match.ast!;
    for (const l of TOTAL_SOT_LINES) {
      const y = totT > l ? 1 : 0;
      oosDirectSotLLSum += logLoss(pTotTDirect[l], y);
      oosConvSotLLSum += logLoss(pTotTConv[l], y);
      oosDirectSotCnt++;
      oosConvSotCnt++;
    }

    const totS = st.match.hs! + st.match.as!;

    // total_shots cluster
    {
      const c: MatchClusterErrors = { brierModelSum: 0, brierBaseSum: 0, llModelSum: 0, llBaseSum: 0, count: 0 };
      TOTAL_SHOTS_LINES.forEach((l, idx) => {
        const y = totS > l ? 1 : 0;
        const p = applyPlatt(pTotS[l], plattParams.total_shots);
        const base = st.baseTotalShots[idx];
        c.brierModelSum += (p - y) ** 2;
        c.brierBaseSum += (base - y) ** 2;
        c.llModelSum += logLoss(p, y);
        c.llBaseSum += logLoss(base, y);
        c.count += 1;
        evalSamples.total_shots.push({ p, base, y });
      });
      clusters.total_shots.push(c);
    }

    // team_shots cluster
    {
      const c: MatchClusterErrors = { brierModelSum: 0, brierBaseSum: 0, llModelSum: 0, llBaseSum: 0, count: 0 };
      TEAM_SHOTS_LINES.forEach((l, idx) => {
        const yH = st.match.hs! > l ? 1 : 0;
        const pH = applyPlatt(pHS[l], plattParams.team_shots);
        const bH = st.baseHomeShots[idx];
        c.brierModelSum += (pH - yH) ** 2;
        c.brierBaseSum += (bH - yH) ** 2;
        c.llModelSum += logLoss(pH, yH);
        c.llBaseSum += logLoss(bH, yH);
        c.count += 1;
        evalSamples.team_shots.push({ p: pH, base: bH, y: yH });

        const yA = st.match.as! > l ? 1 : 0;
        const pA = applyPlatt(pAS[l], plattParams.team_shots);
        const bA = st.baseAwayShots[idx];
        c.brierModelSum += (pA - yA) ** 2;
        c.brierBaseSum += (bA - yA) ** 2;
        c.llModelSum += logLoss(pA, yA);
        c.llBaseSum += logLoss(bA, yA);
        c.count += 1;
        evalSamples.team_shots.push({ p: pA, base: bA, y: yA });
      });
      clusters.team_shots.push(c);
    }

    // total_sot cluster
    {
      const c: MatchClusterErrors = { brierModelSum: 0, brierBaseSum: 0, llModelSum: 0, llBaseSum: 0, count: 0 };
      TOTAL_SOT_LINES.forEach((l, idx) => {
        const y = totT > l ? 1 : 0;
        const p = applyPlatt(pTotT[l], plattParams.total_sot);
        const base = st.baseTotalSot[idx];
        c.brierModelSum += (p - y) ** 2;
        c.brierBaseSum += (base - y) ** 2;
        c.llModelSum += logLoss(p, y);
        c.llBaseSum += logLoss(base, y);
        c.count += 1;
        evalSamples.total_sot.push({ p, base, y });
      });
      clusters.total_sot.push(c);
    }

    // team_sot cluster
    {
      const c: MatchClusterErrors = { brierModelSum: 0, brierBaseSum: 0, llModelSum: 0, llBaseSum: 0, count: 0 };
      TEAM_SOT_LINES.forEach((l, idx) => {
        const yH = st.match.hst! > l ? 1 : 0;
        const pH = applyPlatt(pHT[l], plattParams.team_sot);
        const bH = st.baseHomeSot[idx];
        c.brierModelSum += (pH - yH) ** 2;
        c.brierBaseSum += (bH - yH) ** 2;
        c.llModelSum += logLoss(pH, yH);
        c.llBaseSum += logLoss(bH, yH);
        c.count += 1;
        evalSamples.team_sot.push({ p: pH, base: bH, y: yH });

        const yA = st.match.ast! > l ? 1 : 0;
        const pA = applyPlatt(pAT[l], plattParams.team_sot);
        const bA = st.baseAwaySot[idx];
        c.brierModelSum += (pA - yA) ** 2;
        c.brierBaseSum += (bA - yA) ** 2;
        c.llModelSum += logLoss(pA, yA);
        c.llBaseSum += logLoss(bA, yA);
        c.count += 1;
        evalSamples.team_sot.push({ p: pA, base: bA, y: yA });
      });
      clusters.team_sot.push(c);
    }
  }

  const walkForwardByFamily = {
    total_shots: buildFamilyReport('total_shots', clusters.total_shots, evalSamples.total_shots, plattParams.total_shots, 101),
    team_shots: buildFamilyReport('team_shots', clusters.team_shots, evalSamples.team_shots, plattParams.team_shots, 202),
    total_sot: buildFamilyReport('total_sot', clusters.total_sot, evalSamples.total_sot, plattParams.total_sot, 303),
    team_sot: buildFamilyReport('team_sot', clusters.team_sot, evalSamples.team_sot, plattParams.team_sot, 404),
  };

  console.log(`\nOOS total_sot pre-Platt comparison: direct=${(oosDirectSotLLSum / oosDirectSotCnt).toFixed(5)} vs conversion=${(oosConvSotLLSum / oosConvSotCnt).toFixed(5)}`);
  console.log('\n=== WALK-FORWARD OOS RESULTS PER FAMILY (with 95% match-cluster bootstrap CIs) ===');
  for (const rep of Object.values(walkForwardByFamily)) {
    console.log(
      `${rep.family.padEnd(12)} | N=${rep.nMatches} (${rep.nSamples} lines) | Brier ${rep.modelBrier.toFixed(4)} vs ${rep.baselineBrier.toFixed(4)} (gain=${rep.brierGain >= 0 ? '+' : ''}${rep.brierGain.toFixed(4)}, 95%CI [${rep.brierGainCi95[0].toFixed(4)}, ${rep.brierGainCi95[1].toFixed(4)}], BSS=${(rep.bss * 100).toFixed(2)}%) | LL ${rep.modelLogLoss.toFixed(4)} vs ${rep.baselineLogLoss.toFixed(4)} (gain=${rep.logLossGain >= 0 ? '+' : ''}${rep.logLossGain.toFixed(4)}, 95%CI [${rep.logLossGainCi95[0].toFixed(4)}, ${rep.logLossGainCi95[1].toFixed(4)}]) | Platt(a=${rep.platt.a}, b=${rep.platt.b})`
    );
    const bandLine = rep.reliabilityByBand
      .filter((b) => b.n > 0)
      .map((b) => `[${b.band}: n=${b.n} pred=${(b.meanPredicted * 100).toFixed(1)}% act=${(b.actualRate * 100).toFixed(1)}%]`)
      .join(' ');
    console.log(`  Reliability: ${bandLine}`);
  }

  const artifact = {
    generatedAt: new Date().toISOString(),
    coverageThreshold: COVERAGE_THRESHOLD,
    enabledLeagues,
    disabledLeagues,
    coverageByLeague,
    sotMethodComparison: {
      winner: bestSotMethod,
      fitLogLossDirect: Number(fitLlDirectBest.toFixed(5)),
      fitLogLossConversion: Number(fitLlConvBest.toFixed(5)),
      oosLogLossDirectTotalSot: Number((oosDirectSotLLSum / oosDirectSotCnt).toFixed(5)),
      oosLogLossConversionTotalSot: Number((oosConvSotLLSum / oosConvSotCnt).toFixed(5)),
    },
    modelParams: {
      decayLambda: DECAY_LAMBDA,
      kShots: K_SHOTS,
      kSot: K_SOT,
      kConv: K_CONV,
      xgCovariateGammaShots: bestGammaShots,
      xgCovariateGammaSot: bestGammaSot,
      globalAlphaHomeShots: Number(globalAlphaHS.toFixed(4)),
      globalAlphaAwayShots: Number(globalAlphaAS.toFixed(4)),
      globalAlphaHomeSot: Number(globalAlphaHT.toFixed(4)),
      globalAlphaAwaySot: Number(globalAlphaAT.toFixed(4)),
      globalShotsCorr: Number(globalShotsCorr.toFixed(4)),
      globalSotCorr: Number(globalSotCorr.toFixed(4)),
    },
    plattParams,
    lines: {
      total_shots: TOTAL_SHOTS_LINES,
      team_shots: TEAM_SHOTS_LINES,
      total_sot: TOTAL_SOT_LINES,
      team_sot: TEAM_SOT_LINES,
    },
    leagueStats: perLeagueStats,
    walkForwardWindow: {
      totalMatches: steps.length,
      fitMatches: fitSteps.length,
      oosMatches: testSteps.length,
      oosStartDate: testSteps[0]?.match.dateStr || null,
      oosEndDate: testSteps[testSteps.length - 1]?.match.dateStr || null,
    },
    walkForwardByFamily,
  };

  fs.writeFileSync(ARTIFACT_PATH, JSON.stringify(artifact, null, 2));
  console.log(`\nWrote ${ARTIFACT_PATH}`);

  // Update capabilities.hasShots / hasShotsOnTarget / shotsSampleSize in calibratedParams.json without breaking existing fields
  if (fs.existsSync(CALIBRATED_PARAMS_PATH)) {
    const cp = JSON.parse(fs.readFileSync(CALIBRATED_PARAMS_PATH, 'utf8'));
    if (cp.leagues && typeof cp.leagues === 'object') {
      for (const [leagueKey, leagueObj] of Object.entries<any>(cp.leagues)) {
        const canonical = ALIAS_TO_CANONICAL[leagueKey] || leagueKey;
        const isEnabled = enabledSet.has(canonical);
        const cov = coverageByLeague[canonical];
        if (leagueObj && leagueObj.capabilities) {
          leagueObj.capabilities.hasShots = isEnabled;
          leagueObj.capabilities.hasShotsOnTarget = isEnabled;
          leagueObj.capabilities.shotsCoverageLast3 = cov?.last3BothShare ?? 0;
          leagueObj.capabilities.shotsSampleMatches = isEnabled ? (perLeagueStats[canonical]?.matches ?? 0) : 0;
        }
      }
      fs.writeFileSync(CALIBRATED_PARAMS_PATH, JSON.stringify(cp, null, 2));
      console.log(`Updated shots capabilities in ${CALIBRATED_PARAMS_PATH}`);
    }
  }
}

main();
