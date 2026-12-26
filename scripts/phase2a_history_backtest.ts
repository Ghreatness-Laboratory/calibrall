// Phase 2(a): Expanded Historical Backfill & Walk-Forward Evaluation (No Odds Input!)
// Downloads free historical CSVs from https://football-data.co.uk/mmz4281/{season}/{league}.csv
// for UK_WITH_REF (9 leagues) and EURO_NO_REF (13 leagues) across 2018/19..2025/26.
//
// Strictly compares:
//   BEFORE (Baseline): 2023/24..2025/26 only (warm-up on 2023/24, test on 2024/25..2025/26)
//   AFTER  (Phase 2a): 2018/19..2025/26      (warm-up on 2018/19..2023/24, test on exact same 2024/25..2025/26)
//
// Rules enforced:
// - Strictly leak-free chronological walk-forward: all trackers & league baselines update AFTER scoring each match.
// - ZERO odds columns parsed or used as model input.
// - highest_scoring_half excluded (dropped).
// - Live calibratedParams.json is NOT modified (output saved to reports/phase2a_history_report.json).
//
// Usage: npx tsx scripts/phase2a_history_backtest.ts

import fs from 'node:fs';
import path from 'node:path';

type LeagueGroupKey = 'UK_WITH_REF' | 'EURO_NO_REF';

const GROUP_LEAGUES: Record<LeagueGroupKey, string[]> = {
  UK_WITH_REF: ['E0', 'E1', 'E2', 'E3', 'EC', 'SC0', 'SC1', 'SC2', 'SC3'],
  EURO_NO_REF: ['B1', 'D1', 'D2', 'F1', 'F2', 'G1', 'I1', 'I2', 'N1', 'P1', 'SP1', 'SP2', 'T1'],
};

const EXPANDED_SEASONS = ['1819', '1920', '2021', '2122', '2223'];
const BASELINE_SEASONS = ['2324', '2425', '2526'];
const ALL_SEASONS = [...EXPANDED_SEASONS, ...BASELINE_SEASONS];
const TEST_START_SEASON = '2425';

const CACHE_DIR = '/tmp/fd_phase2_csvs';
const REPORT_PATH = path.resolve(process.cwd(), 'reports/phase2a_history_report.json');

const DAY_MS = 1000 * 60 * 60 * 24;
const DECAY_LAMBDA = 0.005; // ~138.6 day half-life (matches scripts/calibrate_models_from_db.ts)
const K_TEAM = 12;
const K_CORNERS = 12;
const K_HALVES = 40;
const K_REF = 10;
const FIXED_DC_RHO = -0.10; // causal-safe fixed rho used identically in both runs (no test leakage)

const GOAL_LINES = [0.5, 1.5, 2.5, 3.5, 4.5];
const TEAM_GOAL_LINES = [0.5, 1.5, 2.5];
const AH_LINES = [-1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5];
const CORNER_LINES = [7.5, 8.5, 9.5, 10.5, 11.5];
const CARD_LINES = [2.5, 3.5, 4.5, 5.5];

const MULTI_FULL_RANGES: Array<[number, number]> = [
  [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 3], [2, 4], [2, 5], [2, 6],
  [3, 4], [3, 5], [3, 6], [4, 6],
];
const MULTI_TEAM_RANGES: Array<[number, number]> = [
  [0, 1], [1, 2], [1, 3], [2, 3],
];
const MULTI_FH_RANGES: Array<[number, number]> = [
  [0, 1], [1, 2],
];

type MarketKey =
  | 'result'
  | 'draw'
  | 'double_chance'
  | 'goals_over_under'
  | 'both_teams_to_score'
  | 'handicap'
  | 'first_half_goals'
  | 'second_half_result'
  | 'corners'
  | 'bookings'
  | 'multi_goals';

const MARKETS: MarketKey[] = [
  'result',
  'draw',
  'double_chance',
  'goals_over_under',
  'both_teams_to_score',
  'handicap',
  'first_half_goals',
  'second_half_result',
  'corners',
  'bookings',
  'multi_goals',
];

interface ParsedMatch {
  id: string;
  season: string;
  league: string;
  group: LeagueGroupKey;
  dateMs: number;
  dateIso: string;
  home: string;
  away: string;
  hg: number;
  ag: number;
  h1: number | null;
  a1: number | null;
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
  referee: string | null;
}

interface DecayedTracker {
  matches: number;
  wSum: number;
  gfSum: number;
  gaSum: number;
  lastMs: number;
}

interface ClusterObs {
  sumSqModel: number;
  sumSqBase: number;
  kLines: number;
  probs: Array<{ p: number; y: number }>;
}

interface CausalLeagueStats {
  n: number;
  hg: number;
  ag: number;
  hw: number;
  dw: number;
  aw: number;
  btts: number;
  totO: Record<number, number>;
  homeO: Record<number, number>;
  awayO: Record<number, number>;
  ahRetSum: Record<number, number>;
  htN: number;
  h1g: number;
  a1g: number;
  h2g: number;
  a2g: number;
  fhO05: number;
  fhO15: number;
  shH: number;
  shD: number;
  shA: number;
  cornersN: number;
  hc: number;
  ac: number;
  cornersSumSq: number;
  cornersO: Record<number, number>;
  cardsN: number;
  cardsSum: number;
  cardsSumSq: number;
  cardsO: Record<number, number>;
  mgFull: number[];
  mgHome: number[];
  mgAway: number[];
  mgFh: number[];
  mgFhN: number;
}

function getGroup(league: string): LeagueGroupKey {
  return GROUP_LEAGUES.UK_WITH_REF.includes(league) ? 'UK_WITH_REF' : 'EURO_NO_REF';
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseFdDate(raw: string): number | null {
  const s = raw.trim();
  const parts = s.split('/');
  if (parts.length !== 3) return null;
  const d = Number(parts[0]);
  const m = Number(parts[1]);
  let y = Number(parts[2]);
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(y)) return null;
  if (y < 100) y += y >= 90 ? 1900 : 2000;
  const ms = Date.UTC(y, m - 1, d);
  return Number.isFinite(ms) ? ms : null;
}

function parseOptionalInt(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const s = raw.trim();
  if (s === '') return null;
  const v = Number(s);
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

function normTeam(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function csvFilePath(season: string, league: string): string {
  return path.join(CACHE_DIR, `${season}_${league}.csv`);
}

async function fetchWithRetry(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (res.status === 404) return null;
      if (!res.ok) {
        if (attempt === 2) return null;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return await res.text();
    } catch {
      if (attempt === 2) return null;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  return null;
}

async function downloadAllCsvs(): Promise<void> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tasks: Array<{ season: string; league: string }> = [];
  for (const season of ALL_SEASONS) {
    for (const league of [...GROUP_LEAGUES.UK_WITH_REF, ...GROUP_LEAGUES.EURO_NO_REF]) {
      tasks.push({ season, league });
    }
  }

  let downloaded = 0;
  let cached = 0;
  let missing = 0;

  const CONCURRENCY = 6;
  let idx = 0;
  const worker = async () => {
    while (idx < tasks.length) {
      const task = tasks[idx++];
      const fp = csvFilePath(task.season, task.league);
      if (fs.existsSync(fp) && fs.statSync(fp).size > 20) {
        cached++;
        continue;
      }
      const url = `https://football-data.co.uk/mmz4281/${task.season}/${task.league}.csv`;
      const text = await fetchWithRetry(url);
      if (text && text.includes('HomeTeam') && text.includes('FTHG')) {
        fs.writeFileSync(fp, text, 'utf8');
        downloaded++;
      } else {
        fs.writeFileSync(fp, '', 'utf8'); // mark absent so we don't retry
        missing++;
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(`[phase2a] CSV cache ready: downloaded=${downloaded}, cached=${cached}, missing=${missing}`);
}

function loadMatches(): { matches: ParsedMatch[]; seasonCounts: Record<string, Record<LeagueGroupKey, number>> } {
  const matches: ParsedMatch[] = [];
  const seasonCounts: Record<string, Record<LeagueGroupKey, number>> = {};

  for (const season of ALL_SEASONS) {
    seasonCounts[season] = { UK_WITH_REF: 0, EURO_NO_REF: 0 };
    for (const league of [...GROUP_LEAGUES.UK_WITH_REF, ...GROUP_LEAGUES.EURO_NO_REF]) {
      const fp = csvFilePath(season, league);
      if (!fs.existsSync(fp)) continue;
      const raw = fs.readFileSync(fp, 'utf8').replace(/^\uFEFF/, '');
      if (!raw.trim()) continue;
      const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;

      const header = parseCsvLine(lines[0]).map((h) => h.trim());
      const col = (name: string) => header.indexOf(name);
      const iDate = col('Date');
      const iHome = col('HomeTeam');
      const iAway = col('AwayTeam');
      const iHG = col('FTHG');
      const iAG = col('FTAG');
      const iH1 = col('HTHG');
      const iA1 = col('HTAG');
      const iHC = col('HC');
      const iAC = col('AC');
      const iHY = col('HY');
      const iAY = col('AY');
      const iHR = col('HR');
      const iAR = col('AR');
      const iRef = col('Referee');
      // Intentionally ignore ALL odds columns!

      if (iDate < 0 || iHome < 0 || iAway < 0 || iHG < 0 || iAG < 0) continue;
      const group = getGroup(league);

      for (let r = 1; r < lines.length; r++) {
        const vals = parseCsvLine(lines[r]);
        const dateMs = parseFdDate(vals[iDate] || '');
        const home = normTeam(vals[iHome] || '');
        const away = normTeam(vals[iAway] || '');
        const hg = parseOptionalInt(vals[iHG]);
        const ag = parseOptionalInt(vals[iAG]);
        if (dateMs === null || !home || !away || hg === null || ag === null) continue;

        const dateIso = new Date(dateMs).toISOString().slice(0, 10);
        const m: ParsedMatch = {
          id: `${season}_${league}_${dateIso}_${home}_${away}`,
          season,
          league,
          group,
          dateMs,
          dateIso,
          home,
          away,
          hg,
          ag,
          h1: iH1 >= 0 ? parseOptionalInt(vals[iH1]) : null,
          a1: iA1 >= 0 ? parseOptionalInt(vals[iA1]) : null,
          hc: iHC >= 0 ? parseOptionalInt(vals[iHC]) : null,
          ac: iAC >= 0 ? parseOptionalInt(vals[iAC]) : null,
          hy: iHY >= 0 ? parseOptionalInt(vals[iHY]) : null,
          ay: iAY >= 0 ? parseOptionalInt(vals[iAY]) : null,
          hr: iHR >= 0 ? parseOptionalInt(vals[iHR]) : null,
          ar: iAR >= 0 ? parseOptionalInt(vals[iAR]) : null,
          referee: iRef >= 0 && vals[iRef]?.trim() ? vals[iRef].trim().toLowerCase() : null,
        };
        matches.push(m);
        seasonCounts[season][group]++;
      }
    }
  }

  matches.sort((a, b) => a.dateMs - b.dateMs || a.id.localeCompare(b.id));
  return { matches, seasonCounts };
}

// --- Math helpers ---
const LOG_FACT: number[] = [0];
function logFact(n: number): number {
  while (LOG_FACT.length <= n) {
    LOG_FACT.push(LOG_FACT[LOG_FACT.length - 1] + Math.log(LOG_FACT.length));
  }
  return LOG_FACT[n];
}

function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const zm = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) x += p[i] / (zm + i);
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function poissonProb(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  return Math.exp(-lambda + k * Math.log(lambda) - logFact(k));
}

function poisOverProb(lambda: number, line: number): number {
  const kMax = Math.floor(line);
  let cdf = 0;
  for (let k = 0; k <= kMax; k++) cdf += poissonProb(lambda, k);
  return Math.max(0.001, Math.min(0.999, 1 - cdf));
}

function nbProb(mean: number, alpha: number, k: number): number {
  if (alpha <= 0.0001) return poissonProb(mean, k);
  const r = 1 / alpha;
  const p = r / (r + mean);
  return Math.exp(
    logGamma(k + r) - logGamma(r) - logFact(k) + r * Math.log(p) + k * Math.log(1 - p)
  );
}

function nbOverProb(mean: number, line: number, alpha: number, maxK: number): number {
  const kMax = Math.floor(line);
  let cdf = 0;
  for (let k = 0; k <= Math.min(kMax, maxK); k++) cdf += nbProb(mean, alpha, k);
  return Math.max(0.001, Math.min(0.999, 1 - cdf));
}

function dcTau(x: number, y: number, lam: number, mu: number, rho: number): number {
  if (x === 0 && y === 0) return Math.max(0.01, 1 - lam * mu * rho);
  if (x === 0 && y === 1) return Math.max(0.01, 1 + lam * rho);
  if (x === 1 && y === 0) return Math.max(0.01, 1 + mu * rho);
  if (x === 1 && y === 1) return Math.max(0.01, 1 - rho);
  return 1.0;
}

function settleAhReturn(hg: number, ag: number, line: number): number {
  const rem = Math.abs(line % 0.5);
  if (rem < 0.01) {
    const diff = hg + line - ag;
    if (diff > 0.001) return 1.0;
    if (Math.abs(diff) <= 0.001) return 0.5;
    return 0.0;
  }
  return 0.5 * (settleAhReturn(hg, ag, line - 0.25) + settleAhReturn(hg, ag, line + 0.25));
}

function updateTracker(
  map: Map<string, DecayedTracker>,
  key: string,
  tsMs: number,
  vFor: number,
  vAgainst: number
): void {
  let t = map.get(key);
  if (!t) {
    t = { matches: 0, wSum: 0, gfSum: 0, gaSum: 0, lastMs: tsMs };
    map.set(key, t);
  } else {
    const dtDays = Math.max(0, (tsMs - t.lastMs) / DAY_MS);
    const decay = Math.exp(-DECAY_LAMBDA * dtDays);
    t.wSum *= decay;
    t.gfSum *= decay;
    t.gaSum *= decay;
  }
  t.matches += 1;
  t.wSum += 1.0;
  t.gfSum += vFor;
  t.gaSum += vAgainst;
  t.lastMs = tsMs;
}

function currentRate(
  t: DecayedTracker | undefined,
  tsMs: number,
  priorMean: number,
  k: number
): { forRate: number; againstRate: number; matches: number } {
  if (!t || t.matches === 0 || t.wSum <= 0) {
    return { forRate: priorMean, againstRate: priorMean, matches: 0 };
  }
  const dtDays = Math.max(0, (tsMs - t.lastMs) / DAY_MS);
  const decay = Math.exp(-DECAY_LAMBDA * dtDays);
  const w = t.wSum * decay;
  const gf = t.gfSum * decay;
  const ga = t.gaSum * decay;
  return {
    forRate: (gf + k * priorMean) / (w + k),
    againstRate: (ga + k * priorMean) / (w + k),
    matches: t.matches,
  };
}

function initStats(): CausalLeagueStats {
  return {
    n: 0, hg: 0, ag: 0, hw: 0, dw: 0, aw: 0, btts: 0,
    totO: { 0.5: 0, 1.5: 0, 2.5: 0, 3.5: 0, 4.5: 0 },
    homeO: { 0.5: 0, 1.5: 0, 2.5: 0 },
    awayO: { 0.5: 0, 1.5: 0, 2.5: 0 },
    ahRetSum: Object.fromEntries(AH_LINES.map((l) => [l, 0])),
    htN: 0, h1g: 0, a1g: 0, h2g: 0, a2g: 0,
    fhO05: 0, fhO15: 0, shH: 0, shD: 0, shA: 0,
    cornersN: 0, hc: 0, ac: 0, cornersSumSq: 0,
    cornersO: { 7.5: 0, 8.5: 0, 9.5: 0, 10.5: 0, 11.5: 0 },
    cardsN: 0, cardsSum: 0, cardsSumSq: 0,
    cardsO: { 2.5: 0, 3.5: 0, 4.5: 0, 5.5: 0 },
    mgFull: new Array(MULTI_FULL_RANGES.length).fill(0),
    mgHome: new Array(MULTI_TEAM_RANGES.length).fill(0),
    mgAway: new Array(MULTI_TEAM_RANGES.length).fill(0),
    mgFh: new Array(MULTI_FH_RANGES.length).fill(0),
    mgFhN: 0,
  };
}

function runWalkForward(matches: ParsedMatch[], allowedSeasons: Set<string>): Map<string, ClusterObs> {
  const results = new Map<string, ClusterObs>(); // key = `${group}::${market}::${matchId}`
  const causalStats = new Map<string, CausalLeagueStats>();
  const teamGoals = new Map<string, DecayedTracker>();
  const team1H = new Map<string, DecayedTracker>();
  const team2H = new Map<string, DecayedTracker>();
  const teamCorners = new Map<string, DecayedTracker>();
  const teamCards = new Map<string, DecayedTracker>();
  const refTracker = new Map<string, DecayedTracker>();

  for (const m of matches) {
    if (!allowedSeasons.has(m.season)) continue;
    let cst = causalStats.get(m.league);
    if (!cst) {
      cst = initStats();
      causalStats.set(m.league, cst);
    }

    const tsMs = m.dateMs;
    const isTest = m.season >= TEST_START_SEASON;
    const homeKey = `${m.league}::${m.home}`;
    const awayKey = `${m.league}::${m.away}`;

    if (isTest && cst.n >= 30) {
      const avgHG = cst.hg / cst.n;
      const avgAG = cst.ag / cst.n;
      const avgTG = Math.max(0.5, avgHG + avgAG);
      const basePerSide = avgTG / 2;

      const hTeam = currentRate(teamGoals.get(homeKey), tsMs, basePerSide, K_TEAM);
      const aTeam = currentRate(teamGoals.get(awayKey), tsMs, basePerSide, K_TEAM);

      if (hTeam.matches >= 10 && aTeam.matches >= 10) {
        const lam = Math.max(0.25, Math.min(4.8, avgHG * (hTeam.forRate / basePerSide) * (aTeam.againstRate / basePerSide)));
        const mu = Math.max(0.25, Math.min(4.8, avgAG * (aTeam.forRate / basePerSide) * (hTeam.againstRate / basePerSide)));

        const MAX_G = 8;
        let totP = 0;
        const grid: number[][] = [];
        for (let x = 0; x <= MAX_G; x++) {
          const px = poissonProb(lam, x);
          const row: number[] = [];
          for (let y = 0; y <= MAX_G; y++) {
            const p = px * poissonProb(mu, y) * dcTau(x, y, lam, mu, FIXED_DC_RHO);
            row.push(p);
            totP += p;
          }
          grid.push(row);
        }

        let pH = 0, pD = 0, pA = 0, pBtts = 0;
        const pTotO: Record<number, number> = { 0.5: 0, 1.5: 0, 2.5: 0, 3.5: 0, 4.5: 0 };
        const pHomeO: Record<number, number> = { 0.5: 0, 1.5: 0, 2.5: 0 };
        const pAwayO: Record<number, number> = { 0.5: 0, 1.5: 0, 2.5: 0 };
        const pAhRet: Record<number, number> = Object.fromEntries(AH_LINES.map((l) => [l, 0]));
        const pMgFull = new Array(MULTI_FULL_RANGES.length).fill(0);
        const pMgHome = new Array(MULTI_TEAM_RANGES.length).fill(0);
        const pMgAway = new Array(MULTI_TEAM_RANGES.length).fill(0);

        for (let x = 0; x <= MAX_G; x++) {
          for (let y = 0; y <= MAX_G; y++) {
            const p = grid[x][y] / totP;
            if (x > y) pH += p; else if (x === y) pD += p; else pA += p;
            if (x >= 1 && y >= 1) pBtts += p;
            const tg = x + y;
            for (const l of GOAL_LINES) if (tg > l) pTotO[l] += p;
            for (const l of TEAM_GOAL_LINES) {
              if (x > l) pHomeO[l] += p;
              if (y > l) pAwayO[l] += p;
            }
            for (const l of AH_LINES) pAhRet[l] += p * settleAhReturn(x, y, l);
            for (let i = 0; i < MULTI_FULL_RANGES.length; i++) {
              const [a, b] = MULTI_FULL_RANGES[i];
              if (tg >= a && tg <= b) pMgFull[i] += p;
            }
            for (let i = 0; i < MULTI_TEAM_RANGES.length; i++) {
              const [a, b] = MULTI_TEAM_RANGES[i];
              if (x >= a && x <= b) pMgHome[i] += p;
              if (y >= a && y <= b) pMgAway[i] += p;
            }
          }
        }

        const actH = m.hg > m.ag ? 1 : 0;
        const actD = m.hg === m.ag ? 1 : 0;
        const actA = m.hg < m.ag ? 1 : 0;
        const actBtts = m.hg >= 1 && m.ag >= 1 ? 1 : 0;
        const baseH = cst.hw / cst.n;
        const baseD = cst.dw / cst.n;
        const baseA = cst.aw / cst.n;
        const baseBtts = cst.btts / cst.n;

        // 1. result
        results.set(`${m.group}::result::${m.id}`, {
          sumSqModel: (pH - actH) ** 2 + (pA - actA) ** 2,
          sumSqBase: (baseH - actH) ** 2 + (baseA - actA) ** 2,
          kLines: 2,
          probs: [{ p: pH, y: actH }, { p: pA, y: actA }],
        });

        // 2. draw
        results.set(`${m.group}::draw::${m.id}`, {
          sumSqModel: (pD - actD) ** 2,
          sumSqBase: (baseD - actD) ** 2,
          kLines: 1,
          probs: [{ p: pD, y: actD }],
        });

        // 3. double_chance
        const act1X = actH + actD;
        const actX2 = actA + actD;
        const act12 = actH + actA;
        results.set(`${m.group}::double_chance::${m.id}`, {
          sumSqModel: (pH + pD - act1X) ** 2 + (pA + pD - actX2) ** 2 + (pH + pA - act12) ** 2,
          sumSqBase: (baseH + baseD - act1X) ** 2 + (baseA + baseD - actX2) ** 2 + (baseH + baseA - act12) ** 2,
          kLines: 3,
          probs: [
            { p: pH + pD, y: act1X },
            { p: pA + pD, y: actX2 },
            { p: pH + pA, y: act12 },
          ],
        });

        // 4. goals_over_under
        let gMod = 0, gBase = 0, gK = 0;
        const gProbs: Array<{ p: number; y: number }> = [];
        const totG = m.hg + m.ag;
        for (const l of GOAL_LINES) {
          const y = totG > l ? 1 : 0;
          gMod += (pTotO[l] - y) ** 2;
          gBase += (cst.totO[l] / cst.n - y) ** 2;
          gK++;
          gProbs.push({ p: pTotO[l], y });
        }
        for (const l of TEAM_GOAL_LINES) {
          const yH = m.hg > l ? 1 : 0;
          gMod += (pHomeO[l] - yH) ** 2;
          gBase += (cst.homeO[l] / cst.n - yH) ** 2;
          gK++;
          gProbs.push({ p: pHomeO[l], y: yH });
          const yA = m.ag > l ? 1 : 0;
          gMod += (pAwayO[l] - yA) ** 2;
          gBase += (cst.awayO[l] / cst.n - yA) ** 2;
          gK++;
          gProbs.push({ p: pAwayO[l], y: yA });
        }
        results.set(`${m.group}::goals_over_under::${m.id}`, {
          sumSqModel: gMod, sumSqBase: gBase, kLines: gK, probs: gProbs,
        });

        // 5. both_teams_to_score
        results.set(`${m.group}::both_teams_to_score::${m.id}`, {
          sumSqModel: (pBtts - actBtts) ** 2,
          sumSqBase: (baseBtts - actBtts) ** 2,
          kLines: 1,
          probs: [{ p: pBtts, y: actBtts }],
        });

        // 6. handicap
        let ahMod = 0, ahBase = 0;
        const ahProbs: Array<{ p: number; y: number }> = [];
        for (const l of AH_LINES) {
          const y = settleAhReturn(m.hg, m.ag, l);
          ahMod += (pAhRet[l] - y) ** 2;
          ahBase += (cst.ahRetSum[l] / cst.n - y) ** 2;
          ahProbs.push({ p: pAhRet[l], y });
        }
        results.set(`${m.group}::handicap::${m.id}`, {
          sumSqModel: ahMod, sumSqBase: ahBase, kLines: AH_LINES.length, probs: ahProbs,
        });

        // 7. multi_goals (full + team + optional 1H when HT available)
        let mgMod = 0, mgBase = 0, mgK = 0;
        const mgProbs: Array<{ p: number; y: number }> = [];
        for (let i = 0; i < MULTI_FULL_RANGES.length; i++) {
          const [a, b] = MULTI_FULL_RANGES[i];
          const y = totG >= a && totG <= b ? 1 : 0;
          const bRate = cst.mgFull[i] / cst.n;
          mgMod += (pMgFull[i] - y) ** 2;
          mgBase += (bRate - y) ** 2;
          mgK++;
          mgProbs.push({ p: pMgFull[i], y });
        }
        for (let i = 0; i < MULTI_TEAM_RANGES.length; i++) {
          const [a, b] = MULTI_TEAM_RANGES[i];
          const yH = m.hg >= a && m.hg <= b ? 1 : 0;
          mgMod += (pMgHome[i] - yH) ** 2;
          mgBase += (cst.mgHome[i] / cst.n - yH) ** 2;
          mgK++;
          mgProbs.push({ p: pMgHome[i], y: yH });
          const yA = m.ag >= a && m.ag <= b ? 1 : 0;
          mgMod += (pMgAway[i] - yA) ** 2;
          mgBase += (cst.mgAway[i] / cst.n - yA) ** 2;
          mgK++;
          mgProbs.push({ p: pMgAway[i], y: yA });
        }
        // Halves markets (highest_scoring_half excluded as dropped)
        if (m.h1 !== null && m.a1 !== null && cst.htN >= 30 && cst.mgFhN >= 30) {
          const h1Mean = cst.h1g / cst.htN;
          const a1Mean = cst.a1g / cst.htN;
          const h2Mean = cst.h2g / cst.htN;
          const a2Mean = cst.a2g / cst.htN;
          const base1H = Math.max(0.05, (h1Mean + a1Mean) / 2);
          const base2H = Math.max(0.05, (h2Mean + a2Mean) / 2);
          const h1R = currentRate(team1H.get(homeKey), tsMs, base1H, K_HALVES);
          const a1R = currentRate(team1H.get(awayKey), tsMs, base1H, K_HALVES);
          const h2R = currentRate(team2H.get(homeKey), tsMs, base2H, K_HALVES);
          const a2R = currentRate(team2H.get(awayKey), tsMs, base2H, K_HALVES);
          if (h1R.matches >= 10 && a1R.matches >= 10) {
            const sep1H =
              Math.max(0.1, h1Mean * (h1R.forRate / base1H) * (a1R.againstRate / base1H)) +
              Math.max(0.1, a1Mean * (a1R.forRate / base1H) * (h1R.againstRate / base1H));
            const sep2HHome = Math.max(0.1, h2Mean * (h2R.forRate / base2H) * (a2R.againstRate / base2H));
            const sep2HAway = Math.max(0.1, a2Mean * (a2R.forRate / base2H) * (h2R.againstRate / base2H));

            // 1H multi goals appended
            const t1 = m.h1 + m.a1;
            for (let i = 0; i < MULTI_FH_RANGES.length; i++) {
              const [a, b] = MULTI_FH_RANGES[i];
              let pFh = 0;
              for (let g = a; g <= b; g++) pFh += poissonProb(sep1H, g);
              const y = t1 >= a && t1 <= b ? 1 : 0;
              mgMod += (pFh - y) ** 2;
              mgBase += (cst.mgFh[i] / cst.mgFhN - y) ** 2;
              mgK++;
              mgProbs.push({ p: pFh, y });
            }

            // 8. first_half_goals
            const pFh05 = poisOverProb(sep1H, 0.5);
            const pFh15 = poisOverProb(sep1H, 1.5);
            const actFh05 = t1 > 0.5 ? 1 : 0;
            const actFh15 = t1 > 1.5 ? 1 : 0;
            results.set(`${m.group}::first_half_goals::${m.id}`, {
              sumSqModel: (pFh05 - actFh05) ** 2 + (pFh15 - actFh15) ** 2,
              sumSqBase: (cst.fhO05 / cst.htN - actFh05) ** 2 + (cst.fhO15 / cst.htN - actFh15) ** 2,
              kLines: 2,
              probs: [{ p: pFh05, y: actFh05 }, { p: pFh15, y: actFh15 }],
            });

            // 9. second_half_result
            let p2H = 0, p2D = 0, p2A = 0, tot2 = 0;
            for (let x = 0; x <= 6; x++) {
              const px = poissonProb(sep2HHome, x);
              for (let y = 0; y <= 6; y++) {
                const j = px * poissonProb(sep2HAway, y);
                tot2 += j;
                if (x > y) p2H += j; else if (x === y) p2D += j; else p2A += j;
              }
            }
            p2H /= tot2; p2D /= tot2; p2A /= tot2;
            const h2a = Math.max(0, m.hg - m.h1);
            const a2a = Math.max(0, m.ag - m.a1);
            const act2H = h2a > a2a ? 1 : 0;
            const act2D = h2a === a2a ? 1 : 0;
            const act2A = h2a < a2a ? 1 : 0;
            results.set(`${m.group}::second_half_result::${m.id}`, {
              sumSqModel: (p2H - act2H) ** 2 + (p2D - act2D) ** 2 + (p2A - act2A) ** 2,
              sumSqBase: (cst.shH / cst.htN - act2H) ** 2 + (cst.shD / cst.htN - act2D) ** 2 + (cst.shA / cst.htN - act2A) ** 2,
              kLines: 3,
              probs: [{ p: p2H, y: act2H }, { p: p2D, y: act2D }, { p: p2A, y: act2A }],
            });
          }
        }
        results.set(`${m.group}::multi_goals::${m.id}`, {
          sumSqModel: mgMod, sumSqBase: mgBase, kLines: mgK, probs: mgProbs,
        });
      }

      // 10. corners
      if (m.hc !== null && m.ac !== null && cst.cornersN >= 30) {
        const avgHC = cst.hc / cst.cornersN;
        const avgAC = cst.ac / cst.cornersN;
        const avgTotC = avgHC + avgAC;
        const cMeanSide = Math.max(0.5, avgTotC / 2);
        const varC = Math.max(
          avgTotC + 0.1,
          (cst.cornersSumSq / cst.cornersN - avgTotC * avgTotC) * (cst.cornersN / Math.max(1, cst.cornersN - 1))
        );
        const alphaC = Math.max(0.01, (varC - avgTotC) / (avgTotC * avgTotC));
        const hcR = currentRate(teamCorners.get(homeKey), tsMs, cMeanSide, K_CORNERS);
        const acR = currentRate(teamCorners.get(awayKey), tsMs, cMeanSide, K_CORNERS);
        if (hcR.matches >= 10 && acR.matches >= 10) {
          const expTot = Math.max(
            4.5,
            Math.min(
              17.0,
              avgHC * (hcR.forRate / cMeanSide) * (acR.againstRate / cMeanSide) +
                avgAC * (acR.forRate / cMeanSide) * (hcR.againstRate / cMeanSide)
            )
          );
          const totC = m.hc + m.ac;
          let cMod = 0, cBase = 0;
          const cProbs: Array<{ p: number; y: number }> = [];
          for (const cl of CORNER_LINES) {
            const y = totC > cl ? 1 : 0;
            const p = nbOverProb(expTot, cl, alphaC, 30);
            cMod += (p - y) ** 2;
            cBase += (cst.cornersO[cl] / cst.cornersN - y) ** 2;
            cProbs.push({ p, y });
          }
          results.set(`${m.group}::corners::${m.id}`, {
            sumSqModel: cMod, sumSqBase: cBase, kLines: CORNER_LINES.length, probs: cProbs,
          });
        }
      }

      // 11. bookings
      if (m.hy !== null && m.ay !== null && cst.cardsN >= 30) {
        const cardMean = Math.max(1.0, cst.cardsSum / cst.cardsN);
        const varCards = Math.max(
          cardMean + 0.1,
          (cst.cardsSumSq / cst.cardsN - cardMean * cardMean) * (cst.cardsN / Math.max(1, cst.cardsN - 1))
        );
        const alphaCards = Math.max(0.01, (varCards - cardMean) / (cardMean * cardMean));
        const hCd = currentRate(teamCards.get(homeKey), tsMs, cardMean / 2, K_CORNERS);
        const aCd = currentRate(teamCards.get(awayKey), tsMs, cardMean / 2, K_CORNERS);
        if (hCd.matches >= 10 && aCd.matches >= 10) {
          const teamCardsRatio = ((hCd.forRate + hCd.againstRate + aCd.forRate + aCd.againstRate) / 2) / cardMean;
          let muCards = Math.max(1.5, Math.min(9.0, cardMean * (0.3 * teamCardsRatio + 0.7)));
          if (m.referee) {
            const rt = refTracker.get(`${m.league}::${m.referee}`);
            const refShrunk =
              rt && rt.wSum > 0
                ? (rt.gfSum * Math.exp(-DECAY_LAMBDA * Math.max(0, (tsMs - rt.lastMs) / DAY_MS)) + K_REF * cardMean) /
                  (rt.wSum * Math.exp(-DECAY_LAMBDA * Math.max(0, (tsMs - rt.lastMs) / DAY_MS)) + K_REF)
                : cardMean;
            muCards = Math.max(1.5, Math.min(9.0, 0.5 * refShrunk + 0.5 * cardMean * teamCardsRatio));
          }
          const totCd = m.hy + m.ay + (m.hr ?? 0) + (m.ar ?? 0);
          let cdMod = 0, cdBase = 0;
          const cdProbs: Array<{ p: number; y: number }> = [];
          for (const cl of CARD_LINES) {
            const y = totCd > cl ? 1 : 0;
            const p = nbOverProb(muCards, cl, alphaCards, 20);
            cdMod += (p - y) ** 2;
            cdBase += (cst.cardsO[cl] / cst.cardsN - y) ** 2;
            cdProbs.push({ p, y });
          }
          results.set(`${m.group}::bookings::${m.id}`, {
            sumSqModel: cdMod, sumSqBase: cdBase, kLines: CARD_LINES.length, probs: cdProbs,
          });
        }
      }
    }

    // --- Strictly CAUSAL updates AFTER prediction ---
    cst.n += 1;
    cst.hg += m.hg;
    cst.ag += m.ag;
    if (m.hg > m.ag) cst.hw += 1;
    else if (m.hg === m.ag) cst.dw += 1;
    else cst.aw += 1;
    if (m.hg >= 1 && m.ag >= 1) cst.btts += 1;
    const totG = m.hg + m.ag;
    for (const l of GOAL_LINES) if (totG > l) cst.totO[l] += 1;
    for (const l of TEAM_GOAL_LINES) {
      if (m.hg > l) cst.homeO[l] += 1;
      if (m.ag > l) cst.awayO[l] += 1;
    }
    for (const l of AH_LINES) cst.ahRetSum[l] += settleAhReturn(m.hg, m.ag, l);
    for (let i = 0; i < MULTI_FULL_RANGES.length; i++) {
      const [a, b] = MULTI_FULL_RANGES[i];
      if (totG >= a && totG <= b) cst.mgFull[i] += 1;
    }
    for (let i = 0; i < MULTI_TEAM_RANGES.length; i++) {
      const [a, b] = MULTI_TEAM_RANGES[i];
      if (m.hg >= a && m.hg <= b) cst.mgHome[i] += 1;
      if (m.ag >= a && m.ag <= b) cst.mgAway[i] += 1;
    }
    updateTracker(teamGoals, homeKey, tsMs, m.hg, m.ag);
    updateTracker(teamGoals, awayKey, tsMs, m.ag, m.hg);

    if (m.h1 !== null && m.a1 !== null) {
      const h2 = Math.max(0, m.hg - m.h1);
      const a2 = Math.max(0, m.ag - m.a1);
      const t1 = m.h1 + m.a1;
      cst.htN += 1;
      cst.h1g += m.h1;
      cst.a1g += m.a1;
      cst.h2g += h2;
      cst.a2g += a2;
      if (t1 > 0.5) cst.fhO05 += 1;
      if (t1 > 1.5) cst.fhO15 += 1;
      if (h2 > a2) cst.shH += 1;
      else if (h2 === a2) cst.shD += 1;
      else cst.shA += 1;
      cst.mgFhN += 1;
      for (let i = 0; i < MULTI_FH_RANGES.length; i++) {
        const [a, b] = MULTI_FH_RANGES[i];
        if (t1 >= a && t1 <= b) cst.mgFh[i] += 1;
      }
      updateTracker(team1H, homeKey, tsMs, m.h1, m.a1);
      updateTracker(team1H, awayKey, tsMs, m.a1, m.h1);
      updateTracker(team2H, homeKey, tsMs, h2, a2);
      updateTracker(team2H, awayKey, tsMs, a2, h2);
    }

    if (m.hc !== null && m.ac !== null) {
      const totC = m.hc + m.ac;
      cst.cornersN += 1;
      cst.hc += m.hc;
      cst.ac += m.ac;
      cst.cornersSumSq += totC * totC;
      for (const cl of CORNER_LINES) if (totC > cl) cst.cornersO[cl] += 1;
      updateTracker(teamCorners, homeKey, tsMs, m.hc, m.ac);
      updateTracker(teamCorners, awayKey, tsMs, m.ac, m.hc);
    }

    if (m.hy !== null && m.ay !== null) {
      const totCd = m.hy + m.ay + (m.hr ?? 0) + (m.ar ?? 0);
      cst.cardsN += 1;
      cst.cardsSum += totCd;
      cst.cardsSumSq += totCd * totCd;
      for (const cl of CARD_LINES) if (totCd > cl) cst.cardsO[cl] += 1;
      updateTracker(teamCards, homeKey, tsMs, m.hy + (m.hr ?? 0), m.ay + (m.ar ?? 0));
      updateTracker(teamCards, awayKey, tsMs, m.ay + (m.ar ?? 0), m.hy + (m.hr ?? 0));
      if (m.referee) {
        updateTracker(refTracker, `${m.league}::${m.referee}`, tsMs, totCd, 0);
      }
    }
  }

  return results;
}

interface MetricSummary {
  matches: number;
  n: number;
  modelBrier: number;
  baseBrier: number;
  bss: number;
  ci95Lower: number;
  ci95Upper: number;
  ece: number;
}

function summarizeClusters(clusters: ClusterObs[]): MetricSummary {
  if (clusters.length === 0) {
    return { matches: 0, n: 0, modelBrier: 0, baseBrier: 0, bss: 0, ci95Lower: 0, ci95Upper: 0, ece: 0 };
  }
  let sumM = 0, sumB = 0, sumK = 0;
  const binCount = 10;
  const binN = new Array(binCount).fill(0);
  const binP = new Array(binCount).fill(0);
  const binY = new Array(binCount).fill(0);

  for (const c of clusters) {
    sumM += c.sumSqModel;
    sumB += c.sumSqBase;
    sumK += c.kLines;
    for (const py of c.probs) {
      const b = Math.min(binCount - 1, Math.max(0, Math.floor(py.p * binCount)));
      binN[b]++;
      binP[b] += py.p;
      binY[b] += py.y;
    }
  }
  const modelBrier = sumM / sumK;
  const baseBrier = sumB / sumK;
  const bss = baseBrier > 0 ? 1 - modelBrier / baseBrier : 0;

  let ece = 0;
  for (let b = 0; b < binCount; b++) {
    if (binN[b] > 0) {
      ece += (binN[b] / sumK) * Math.abs(binP[b] / binN[b] - binY[b] / binN[b]);
    }
  }

  // Match-cluster bootstrap 95% CI (1000 resamples, fixed seed)
  const mLen = clusters.length;
  const boot = new Float64Array(1000);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let it = 0; it < 1000; it++) {
    let bm = 0, bb = 0;
    for (let i = 0; i < mLen; i++) {
      const c = clusters[Math.floor(nextRand() * mLen)];
      bm += c.sumSqModel;
      bb += c.sumSqBase;
    }
    boot[it] = bb > 0 ? 1 - bm / bb : 0;
  }
  const sorted = Array.from(boot).sort((a, b) => a - b);
  return {
    matches: mLen,
    n: sumK,
    modelBrier: Number(modelBrier.toFixed(5)),
    baseBrier: Number(baseBrier.toFixed(5)),
    bss: Number(bss.toFixed(4)),
    ci95Lower: Number(sorted[Math.floor(1000 * 0.025)].toFixed(4)),
    ci95Upper: Number(sorted[Math.floor(1000 * 0.975)].toFixed(4)),
    ece: Number(ece.toFixed(5)),
  };
}

async function main() {
  await downloadAllCsvs();
  const { matches, seasonCounts } = loadMatches();
  console.log('[phase2a] Season match counts (no odds read):');
  for (const s of ALL_SEASONS) {
    console.log(`  ${s}: UK_WITH_REF=${seasonCounts[s].UK_WITH_REF}, EURO_NO_REF=${seasonCounts[s].EURO_NO_REF}`);
  }

  const baseSet = new Set(BASELINE_SEASONS);
  const expSet = new Set(ALL_SEASONS);

  const beforeMap = runWalkForward(matches, baseSet);
  const afterMap = runWalkForward(matches, expSet);

  const comparison: Record<LeagueGroupKey, Record<MarketKey, {
    before: MetricSummary;
    after: MetricSummary;
    deltaBss: number;
    deltaBrier: number;
    pass: boolean;
  }>> = {
    UK_WITH_REF: {} as any,
    EURO_NO_REF: {} as any,
  };

  for (const grp of ['UK_WITH_REF', 'EURO_NO_REF'] as LeagueGroupKey[]) {
    console.log(`\n=== ${grp} (matched held-out 2024/25..2025/26, zero odds input) ===`);
    console.log('market | n | brier(B->A) | bss(B->A) | ci95_after | ece(B->A) | pass');
    for (const mkt of MARKETS) {
      const prefix = `${grp}::${mkt}::`;
      const beforeClusters: ClusterObs[] = [];
      const afterClusters: ClusterObs[] = [];
      for (const [k, bObs] of beforeMap.entries()) {
        if (!k.startsWith(prefix)) continue;
        const aObs = afterMap.get(k);
        if (!aObs) continue;
        beforeClusters.push(bObs);
        afterClusters.push(aObs);
      }
      const before = summarizeClusters(beforeClusters);
      const after = summarizeClusters(afterClusters);
      const deltaBss = Number((after.bss - before.bss).toFixed(4));
      const deltaBrier = Number((after.modelBrier - before.modelBrier).toFixed(5));
      const pass = after.bss > before.bss && after.ci95Lower > 0;
      comparison[grp][mkt] = { before, after, deltaBss, deltaBrier, pass };
      console.log(
        `${mkt} | ${after.n} | ${before.modelBrier.toFixed(5)}->${after.modelBrier.toFixed(5)} | ` +
        `${before.bss.toFixed(4)}->${after.bss.toFixed(4)} | [${after.ci95Lower.toFixed(4)},${after.ci95Upper.toFixed(4)}] | ` +
        `${before.ece.toFixed(4)}->${after.ece.toFixed(4)} | ${pass ? 'PASS' : 'NO'}`
      );
    }
  }

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    step: 'phase2a_expanded_history',
    oddsUsedAsInput: false,
    droppedMarkets: ['highest_scoring_half'],
    baselineSeasons: BASELINE_SEASONS,
    expandedSeasons: EXPANDED_SEASONS,
    testStartSeason: TEST_START_SEASON,
    seasonCounts,
    comparison,
  };
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n[phase2a] Report saved to ${REPORT_PATH} (live calibratedParams.json untouched).`);
}

main().catch((err) => {
  console.error('[phase2a] Fatal:', err);
  process.exit(1);
});
