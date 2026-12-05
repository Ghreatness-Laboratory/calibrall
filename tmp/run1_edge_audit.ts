import fs from 'fs';

const LEAGUES = [
  { code: 'E0', appCode: 'PL', group: 'UK_WITH_REF', hasRef: true },
  { code: 'E1', appCode: 'ELC', group: 'UK_WITH_REF', hasRef: true },
  { code: 'E2', appCode: 'E2', group: 'UK_WITH_REF', hasRef: true },
  { code: 'SC0', appCode: 'SC0', group: 'UK_WITH_REF', hasRef: true },
  { code: 'D1', appCode: 'BL1', group: 'EURO_NO_REF', hasRef: false },
  { code: 'D2', appCode: 'D2', group: 'EURO_NO_REF', hasRef: false },
  { code: 'SP1', appCode: 'PD', group: 'EURO_NO_REF', hasRef: false },
  { code: 'SP2', appCode: 'SP2', group: 'EURO_NO_REF', hasRef: false },
  { code: 'I1', appCode: 'SA', group: 'EURO_NO_REF', hasRef: false },
  { code: 'I2', appCode: 'I2', group: 'EURO_NO_REF', hasRef: false },
  { code: 'F1', appCode: 'FL1', group: 'EURO_NO_REF', hasRef: false },
  { code: 'F2', appCode: 'F2', group: 'EURO_NO_REF', hasRef: false },
  { code: 'N1', appCode: 'DED', group: 'EURO_NO_REF', hasRef: false },
  { code: 'P1', appCode: 'PPL', group: 'EURO_NO_REF', hasRef: false },
  { code: 'B1', appCode: 'B1', group: 'EURO_NO_REF', hasRef: false },
  { code: 'T1', appCode: 'T1', group: 'EURO_NO_REF', hasRef: false },
];

const SEASONS = ['1819', '1920', '2021', '2122', '2223', '2324', '2425', '2526', '2627'];

interface ParsedMatch {
  league: string;
  group: string;
  hasRef: boolean;
  season: string;
  dateStr: string;
  ts: number;
  home: string;
  away: string;
  hg: number;
  ag: number;
  ftr: 'H' | 'D' | 'A';
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number;
  ar: number;
  ref: string;
  closeH: number | null;
  closeD: number | null;
  closeA: number | null;
  closeO25: number | null;
  closeU25: number | null;
  ahLine: number | null;
  closeAhh: number | null;
  closeAha: number | null;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseDate(d: string): number {
  const parts = d.split('/');
  if (parts.length !== 3) return NaN;
  const day = Number(parts[0]);
  const mon = Number(parts[1]);
  let yr = Number(parts[2]);
  if (yr < 100) yr += 2000;
  return Date.UTC(yr, mon - 1, day);
}

function num(v: string | undefined): number | null {
  if (!v || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function posOdd(v: string | undefined): number | null {
  const n = num(v);
  return n !== null && n > 1.01 ? n : null;
}

async function fetchAllCsvs(): Promise<ParsedMatch[]> {
  const tasks: Array<{ league: typeof LEAGUES[number]; season: string }> = [];
  for (const league of LEAGUES) {
    for (const season of SEASONS) {
      tasks.push({ league, season });
    }
  }

  const all: ParsedMatch[] = [];
  const CONCURRENCY = 16;
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      const t = tasks[idx++];
      const url = `https://www.football-data.co.uk/mmz4281/${t.season}/${t.league.code}.csv`;
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const text = await res.text();
        const lines = text.split(/\r?\n/).filter(Boolean);
        if (lines.length < 2) continue;
        const hdr = parseCsvLine(lines[0]).map(h => h.replace(/^\uFEFF/, ''));
        const col = (name: string) => hdr.indexOf(name);
        const iDate = col('Date');
        const iHome = col('HomeTeam');
        const iAway = col('AwayTeam');
        const iFthg = col('FTHG');
        const iFtag = col('FTAG');
        const iFtr = col('FTR');
        const iRef = col('Referee');
        const iHc = col('HC');
        const iAc = col('AC');
        const iHy = col('HY');
        const iAy = col('AY');
        const iHr = col('HR');
        const iAr = col('AR');

        const firstCol = (...names: string[]) => {
          for (const n of names) {
            const c = col(n);
            if (c >= 0) return c;
          }
          return -1;
        };

        const iAvgCh = firstCol('AvgCH', 'PSCH', 'BbAvH');
        const iAvgCd = firstCol('AvgCD', 'PSCD', 'BbAvD');
        const iAvgCa = firstCol('AvgCA', 'PSCA', 'BbAvA');
        const iAvgCo25 = firstCol('AvgC>2.5', 'PC>2.5', 'BbAv>2.5');
        const iAvgCu25 = firstCol('AvgC<2.5', 'PC<2.5', 'BbAv<2.5');
        const iAhCh = firstCol('AHCh', 'BbAHh', 'AHh');
        const iAvgCahh = firstCol('AvgCAHH', 'PCAHH', 'BbAvAHH');
        const iAvgCaha = firstCol('AvgCAHA', 'PCAHA', 'BbAvAHA');

        if (iDate < 0 || iHome < 0 || iAway < 0 || iFthg < 0 || iFtag < 0) continue;

        for (let r = 1; r < lines.length; r++) {
          const row = parseCsvLine(lines[r]);
          const ts = parseDate(row[iDate] || '');
          const hg = num(row[iFthg]);
          const ag = num(row[iFtag]);
          if (!Number.isFinite(ts) || hg === null || ag === null) continue;
          const home = row[iHome];
          const away = row[iAway];
          if (!home || !away) continue;
          const ftrRaw = (row[iFtr] || '').toUpperCase();
          const ftr: 'H' | 'D' | 'A' = ftrRaw === 'H' ? 'H' : ftrRaw === 'A' ? 'A' : (hg > ag ? 'H' : hg < ag ? 'A' : 'D');
          all.push({
            league: t.league.code,
            group: t.league.group,
            hasRef: t.league.hasRef,
            season: t.season,
            dateStr: row[iDate],
            ts,
            home,
            away,
            hg,
            ag,
            ftr,
            hc: iHc >= 0 ? num(row[iHc]) : null,
            ac: iAc >= 0 ? num(row[iAc]) : null,
            hy: iHy >= 0 ? num(row[iHy]) : null,
            ay: iAy >= 0 ? num(row[iAy]) : null,
            hr: iHr >= 0 ? (num(row[iHr]) ?? 0) : 0,
            ar: iAr >= 0 ? (num(row[iAr]) ?? 0) : 0,
            ref: iRef >= 0 ? (row[iRef] || '').trim() : '',
            closeH: iAvgCh >= 0 ? posOdd(row[iAvgCh]) : null,
            closeD: iAvgCd >= 0 ? posOdd(row[iAvgCd]) : null,
            closeA: iAvgCa >= 0 ? posOdd(row[iAvgCa]) : null,
            closeO25: iAvgCo25 >= 0 ? posOdd(row[iAvgCo25]) : null,
            closeU25: iAvgCu25 >= 0 ? posOdd(row[iAvgCu25]) : null,
            ahLine: iAhCh >= 0 ? num(row[iAhCh]) : null,
            closeAhh: iAvgCahh >= 0 ? posOdd(row[iAvgCahh]) : null,
            closeAha: iAvgCaha >= 0 ? posOdd(row[iAvgCaha]) : null,
          });
        }
      } catch {
        // skip
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  all.sort((a, b) => a.ts - b.ts || a.league.localeCompare(b.league) || a.home.localeCompare(b.home));
  return all;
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
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function negBinPmf(mean: number, k: number, alpha: number): number {
  if (mean <= 0) return k === 0 ? 1 : 0;
  if (alpha <= 1e-6) {
    let lf = 0;
    for (let i = 2; i <= k; i++) lf += Math.log(i);
    return Math.exp(-mean + k * Math.log(mean) - lf);
  }
  const r = 1 / alpha;
  const p = r / (r + mean);
  const logP =
    logGamma(k + r) -
    logGamma(k + 1) -
    logGamma(r) +
    r * Math.log(p) +
    k * Math.log(1 - p);
  return Math.exp(logP);
}

function negBinOver(mean: number, line: number, alpha: number): number {
  let under = 0;
  const maxK = Math.floor(line);
  for (let k = 0; k <= maxK; k++) under += negBinPmf(mean, k, alpha);
  return Math.min(0.985, Math.max(0.015, 1 - under));
}

function poissonPmf(mean: number, k: number): number {
  if (mean <= 0) return k === 0 ? 1 : 0;
  let lf = 0;
  for (let i = 2; i <= k; i++) lf += Math.log(i);
  return Math.exp(-mean + k * Math.log(mean) - lf);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logit(p: number): number {
  const c = clamp(p, 0.005, 0.995);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function brier(p: number, y: number): number {
  const d = p - y;
  return d * d;
}

function logLoss(p: number, y: number): number {
  const c = clamp(p, 1e-6, 1 - 1e-6);
  return -(y * Math.log(c) + (1 - y) * Math.log(1 - c));
}

function bootstrapDiff(
  pairs: Array<{ baseP: number; modelP: number; y: number }>,
  iters: number = 400
): {
  n: number;
  baseBrier: number;
  modelBrier: number;
  brierDiff: number;
  bss: number;
  brierCiLo: number;
  brierCiHi: number;
  baseLL: number;
  modelLL: number;
  llDiff: number;
  llCiLo: number;
  llCiHi: number;
} {
  const n = pairs.length;
  if (n < 30) {
    return {
      n,
      baseBrier: 0,
      modelBrier: 0,
      brierDiff: 0,
      bss: 0,
      brierCiLo: -1,
      brierCiHi: 1,
      baseLL: 0,
      modelLL: 0,
      llDiff: 0,
      llCiLo: -1,
      llCiHi: 1,
    };
  }
  let sBB = 0, sMB = 0, sBL = 0, sML = 0;
  const bArr = new Float64Array(n);
  const mArr = new Float64Array(n);
  const blArr = new Float64Array(n);
  const mlArr = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const it = pairs[i];
    const bb = brier(it.baseP, it.y);
    const mb = brier(it.modelP, it.y);
    const bl = logLoss(it.baseP, it.y);
    const ml = logLoss(it.modelP, it.y);
    bArr[i] = bb;
    mArr[i] = mb;
    blArr[i] = bl;
    mlArr[i] = ml;
    sBB += bb;
    sMB += mb;
    sBL += bl;
    sML += ml;
  }
  const baseBrier = sBB / n;
  const modelBrier = sMB / n;
  const brierDiff = baseBrier - modelBrier;
  const bss = baseBrier > 0 ? brierDiff / baseBrier : 0;
  const baseLL = sBL / n;
  const modelLL = sML / n;
  const llDiff = baseLL - modelLL;

  let seed = 424242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const bDiffs: number[] = new Array(iters);
  const lDiffs: number[] = new Array(iters);
  for (let it = 0; it < iters; it++) {
    let bd = 0, ld = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.floor(rand() * n);
      bd += bArr[k] - mArr[k];
      ld += blArr[k] - mlArr[k];
    }
    bDiffs[it] = bd / n;
    lDiffs[it] = ld / n;
  }
  bDiffs.sort((a, b) => a - b);
  lDiffs.sort((a, b) => a - b);
  return {
    n,
    baseBrier,
    modelBrier,
    brierDiff,
    bss,
    brierCiLo: bDiffs[Math.floor(iters * 0.025)],
    brierCiHi: bDiffs[Math.floor(iters * 0.975)],
    baseLL,
    modelLL,
    llDiff,
    llCiLo: lDiffs[Math.floor(iters * 0.025)],
    llCiHi: lDiffs[Math.floor(iters * 0.975)],
  };
}

// Known hand-written derby pairs for A/B comparison
const HAND_DERBIES: Array<[string, string]> = [
  ['Arsenal', 'Tottenham'],
  ['Man City', 'Man United'],
  ['Liverpool', 'Everton'],
  ['Arsenal', 'Chelsea'],
  ['Man United', 'Liverpool'],
  ['Real Madrid', 'Barcelona'],
  ['Real Madrid', 'Ath Madrid'],
  ['Bayern Munich', 'Dortmund'],
  ['Inter', 'Milan'],
  ['Juventus', 'Inter'],
  ['Roma', 'Lazio'],
];
function isHandDerby(h: string, a: string): boolean {
  const hl = h.toLowerCase(), al = a.toLowerCase();
  return HAND_DERBIES.some(([x, y]) => {
    const xl = x.toLowerCase(), yl = y.toLowerCase();
    return (hl.includes(xl) && al.includes(yl)) || (hl.includes(yl) && al.includes(xl));
  });
}

interface TeamHistRow {
  ts: number;
  isHome: boolean;
  gf: number;
  ga: number;
  pts: number;
  cf: number | null;
  ca: number | null;
  cardF: number | null;
  cardA: number | null;
  lgAvgHg: number;
  lgAvgAg: number;
  lgAvgHc: number;
  lgAvgAc: number;
  lgAvgCards: number;
}

interface LeagueState {
  nMatches: number;
  sumHg: number;
  sumAg: number;
  ewmaHg: number;
  ewmaAg: number;
  sumO25: number;
  sumBtts: number;
  sumHw: number;
  sumD: number;
  sumAw: number;
  nCorners: number;
  sumHc: number;
  sumAc: number;
  ewmaHc: number;
  ewmaAc: number;
  sumTotC2: number;
  sumCo95: number;
  sumCo85: number;
  nCards: number;
  sumCards: number;
  ewmaCards: number;
  ewmaHomeCards: number;
  ewmaAwayCards: number;
  ewmaCards2: number;
  ewmaCaO35: number;
  ewmaCaO45: number;
  ewmaCaO55: number;
  sumCards2: number;
  sumCaO25: number;
  sumCaO35: number;
  sumCaO45: number;
  sumCaO55: number;
  sumHomeCards: number;
  sumAwayCards: number;
}

interface StandingsEntry {
  mp: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  pts: number;
  hMp: number;
  hPts: number;
  aMp: number;
  aPts: number;
  lastPts: number[];
}

function buildScoreGrid(lambda: number, mu: number, rho: number = -0.05) {
  const maxG = 9;
  let hw = 0, d = 0, aw = 0, o15 = 0, o25 = 0, o35 = 0, btts = 0;
  let sumP = 0;
  const grid: number[][] = [];
  for (let i = 0; i <= maxG; i++) {
    grid[i] = [];
    const pi = poissonPmf(lambda, i);
    for (let j = 0; j <= maxG; j++) {
      let tau = 1;
      if (i === 0 && j === 0) tau = 1 - lambda * mu * rho;
      else if (i === 0 && j === 1) tau = 1 + lambda * rho;
      else if (i === 1 && j === 0) tau = 1 + mu * rho;
      else if (i === 1 && j === 1) tau = 1 - rho;
      tau = Math.max(0.1, tau);
      const p = pi * poissonPmf(mu, j) * tau;
      grid[i][j] = p;
      sumP += p;
    }
  }
  for (let i = 0; i <= maxG; i++) {
    for (let j = 0; j <= maxG; j++) {
      const p = grid[i][j] / sumP;
      grid[i][j] = p;
      if (i > j) hw += p;
      else if (i === j) d += p;
      else aw += p;
      if (i + j >= 2) o15 += p;
      if (i + j >= 3) o25 += p;
      if (i + j >= 4) o35 += p;
      if (i >= 1 && j >= 1) btts += p;
    }
  }
  return { hw, d, aw, o15, o25, o35, btts, grid };
}

function ahHomeProb(grid: number[][], line: number): { effWin: number; win: number; halfWin: number; push: number; halfLoss: number; loss: number } {
  let win = 0, halfWin = 0, push = 0, halfLoss = 0, loss = 0;
  const rem = Math.abs(line % 0.5);
  for (let h = 0; h < grid.length; h++) {
    for (let a = 0; a < grid[h].length; a++) {
      const p = grid[h][a];
      if (rem < 0.01) {
        const diff = h + line - a;
        if (diff > 0.001) win += p;
        else if (Math.abs(diff) <= 0.001) push += p;
        else loss += p;
      } else {
        const dLo = h + (line - 0.25) - a;
        const dHi = h + (line + 0.25) - a;
        if (dLo > 0.001 && dHi > 0.001) win += p;
        else if ((dLo > 0.001 && Math.abs(dHi) <= 0.001) || (Math.abs(dLo) <= 0.001 && dHi > 0.001)) halfWin += p;
        else if (Math.abs(dLo) <= 0.001 && Math.abs(dHi) <= 0.001) push += p;
        else if ((dLo < -0.001 && Math.abs(dHi) <= 0.001) || (Math.abs(dLo) <= 0.001 && dHi < -0.001)) halfLoss += p;
        else loss += p;
      }
    }
  }
  const nonPush = win + halfWin + halfLoss + loss;
  const effWin = nonPush > 0 ? (win + 0.5 * halfWin) / nonPush : 0.5;
  return { effWin, win, halfWin, push, halfLoss, loss };
}

function settleAhOutcome(hg: number, ag: number, line: number, side: 'H' | 'A', odds: number): { pnl: number; yBin: number | null } {
  const diffSign = side === 'H' ? (hg - ag + line) : (ag - hg - line);
  const rem = Math.abs(line % 0.5);
  if (rem < 0.01) {
    if (diffSign > 0.001) return { pnl: odds - 1, yBin: 1 };
    if (Math.abs(diffSign) <= 0.001) return { pnl: 0, yBin: null };
    return { pnl: -1, yBin: 0 };
  } else {
    const l1 = side === 'H' ? (hg - ag + line - 0.25) : (ag - hg - (line - 0.25));
    const l2 = side === 'H' ? (hg - ag + line + 0.25) : (ag - hg - (line + 0.25));
    let pnl = 0;
    for (const d of [l1, l2]) {
      if (d > 0.001) pnl += 0.5 * (odds - 1);
      else if (d < -0.001) pnl -= 0.5;
    }
    const yBin = pnl > 0 ? 1 : pnl < 0 ? 0 : null;
    return { pnl, yBin };
  }
}

async function run() {
  console.log('Fetching live football-data.co.uk CSVs (1819..2627)...');
  const matches = await fetchAllCsvs();
  console.log(`Loaded ${matches.length} finished matches across 16 leagues.`);

  const EVAL_START = Date.UTC(2020, 7, 1);
  const MS_DAY = 86400000;
  const DECAY = 0.004;

  const leagueStates = new Map<string, LeagueState>();
  const teamHist = new Map<string, TeamHistRow[]>(); // key: league|team
  const refHist = new Map<string, Array<{ ts: number; cards: number }>>();
  const h2hHist = new Map<string, Array<{
    ts: number;
    home: string;
    away: string;
    hg: number;
    ag: number;
    totC: number | null;
    hc: number | null;
    ac: number | null;
    totCards: number | null;
    homeCards: number | null;
    awayCards: number | null;
  }>>();
  const seasonTables = new Map<string, Map<string, StandingsEntry>>(); // key: league|season -> team

  const getLg = (lg: string): LeagueState => {
    let s = leagueStates.get(lg);
    if (!s) {
      s = {
        nMatches: 0, sumHg: 0, sumAg: 0, ewmaHg: 1.48, ewmaAg: 1.18, sumO25: 0, sumBtts: 0, sumHw: 0, sumD: 0, sumAw: 0,
        nCorners: 0, sumHc: 0, sumAc: 0, ewmaHc: 5.3, ewmaAc: 4.5, sumTotC2: 0, sumCo95: 0, sumCo85: 0,
        nCards: 0, sumCards: 0, ewmaCards: 4.1, ewmaHomeCards: 1.95, ewmaAwayCards: 2.15, ewmaCards2: 20.0,
        ewmaCaO35: 0.58, ewmaCaO45: 0.40, ewmaCaO55: 0.24,
        sumCards2: 0, sumCaO25: 0, sumCaO35: 0, sumCaO45: 0, sumCaO55: 0,
        sumHomeCards: 0, sumAwayCards: 0,
      };
      leagueStates.set(lg, s);
    }
    return s;
  };

  function computeTeamRatings(lg: string, team: string, nowTs: number, lState: LeagueState) {
    const rows = teamHist.get(`${lg}|${team}`) || [];
    const n = rows.length;
    let wG = 0, wGf = 0, wGa = 0;
    let wHg = 0, wHgf = 0, wHga = 0, nHg = 0;
    let wAg = 0, wAgf = 0, wAga = 0, nAg = 0;

    let wC = 0, wCf = 0, wCa = 0, nC = 0;
    let wHc = 0, wHcf = 0, wHca = 0, nHc = 0;
    let wAc = 0, wAcf = 0, wAca = 0, nAc = 0;

    let wK = 0, wKf = 0, wKa = 0, nK = 0;
    let wHk = 0, wHkf = 0, wHka = 0, nHk = 0;
    let wAk = 0, wAkf = 0, wAka = 0, nAk = 0;

    const minTs = nowTs - 730 * MS_DAY;
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      if (r.ts < minTs) break;
      const w = Math.exp(-DECAY * ((nowTs - r.ts) / MS_DAY));
      const baseGf = r.isHome ? r.lgAvgHg : r.lgAvgAg;
      const baseGa = r.isHome ? r.lgAvgAg : r.lgAvgHg;
      wG += w;
      wGf += (r.gf / Math.max(0.4, baseGf)) * w;
      wGa += (r.ga / Math.max(0.4, baseGa)) * w;
      if (r.isHome) {
        nHg++; wHg += w; wHgf += (r.gf / Math.max(0.4, baseGf)) * w; wHga += (r.ga / Math.max(0.4, baseGa)) * w;
      } else {
        nAg++; wAg += w; wAgf += (r.gf / Math.max(0.4, baseGf)) * w; wAga += (r.ga / Math.max(0.4, baseGa)) * w;
      }

      if (r.cf !== null && r.ca !== null) {
        const baseCf = r.isHome ? r.lgAvgHc : r.lgAvgAc;
        const baseCa = r.isHome ? r.lgAvgAc : r.lgAvgHc;
        nC++; wC += w; wCf += (r.cf / Math.max(1.5, baseCf)) * w; wCa += (r.ca / Math.max(1.5, baseCa)) * w;
        if (r.isHome) {
          nHc++; wHc += w; wHcf += (r.cf / Math.max(1.5, baseCf)) * w; wHca += (r.ca / Math.max(1.5, baseCa)) * w;
        } else {
          nAc++; wAc += w; wAcf += (r.cf / Math.max(1.5, baseCf)) * w; wAca += (r.ca / Math.max(1.5, baseCa)) * w;
        }
      }

      if (r.cardF !== null && r.cardA !== null) {
        const baseCard = Math.max(0.8, r.lgAvgCards / 2);
        nK++; wK += w; wKf += (r.cardF / baseCard) * w; wKa += (r.cardA / baseCard) * w;
        if (r.isHome) {
          nHk++; wHk += w; wHkf += (r.cardF / baseCard) * w; wHka += (r.cardA / baseCard) * w;
        } else {
          nAk++; wAk += w; wAkf += (r.cardF / baseCard) * w; wAka += (r.cardA / baseCard) * w;
        }
      }
    }

    const K_G = n < 10 ? 18 : 6;
    const att = wG > 0 ? clamp(((n * (wGf / wG)) + K_G) / (n + K_G), 0.35, 2.2) : 1.0;
    const def = wG > 0 ? clamp(((n * (wGa / wG)) + K_G) / (n + K_G), 0.35, 2.2) : 1.0;
    const K_V = 16;
    const venAttH = wHg > 0 ? clamp(((nHg * (wHgf / wHg)) + K_V * att) / (nHg + K_V), 0.35, 2.2) : att;
    const venDefH = wHg > 0 ? clamp(((nHg * (wHga / wHg)) + K_V * def) / (nHg + K_V), 0.35, 2.2) : def;
    const venAttA = wAg > 0 ? clamp(((nAg * (wAgf / wAg)) + K_V * att) / (nAg + K_V), 0.35, 2.2) : att;
    const venDefA = wAg > 0 ? clamp(((nAg * (wAga / wAg)) + K_V * def) / (nAg + K_V), 0.35, 2.2) : def;

    const K_C = 8;
    const corFor = wC > 0 ? clamp(((nC * (wCf / wC)) + K_C) / (nC + K_C), 0.55, 1.75) : 1.0;
    const corAg = wC > 0 ? clamp(((nC * (wCa / wC)) + K_C) / (nC + K_C), 0.55, 1.75) : 1.0;
    const venCorForH = wHc > 0 ? clamp(((nHc * (wHcf / wHc)) + K_V * corFor) / (nHc + K_V), 0.55, 1.75) : corFor;
    const venCorAgH = wHc > 0 ? clamp(((nHc * (wHca / wHc)) + K_V * corAg) / (nHc + K_V), 0.55, 1.75) : corAg;
    const venCorForA = wAc > 0 ? clamp(((nAc * (wAcf / wAc)) + K_V * corFor) / (nAc + K_V), 0.55, 1.75) : corFor;
    const venCorAgA = wAc > 0 ? clamp(((nAc * (wAca / wAc)) + K_V * corAg) / (nAc + K_V), 0.55, 1.75) : corAg;

    const K_K = 10;
    const cardFor = wK > 0 ? clamp(((nK * (wKf / wK)) + K_K) / (nK + K_K), 0.60, 1.65) : 1.0;
    const cardAg = wK > 0 ? clamp(((nK * (wKa / wK)) + K_K) / (nK + K_K), 0.60, 1.65) : 1.0;
    const venCardForH = wHk > 0 ? clamp(((nHk * (wHkf / wHk)) + K_V * cardFor) / (nHk + K_V), 0.60, 1.65) : cardFor;
    const venCardAgH = wHk > 0 ? clamp(((nHk * (wHka / wHk)) + K_V * cardAg) / (nHk + K_V), 0.60, 1.65) : cardAg;
    const venCardForA = wAk > 0 ? clamp(((nAk * (wAkf / wAk)) + K_V * cardFor) / (nAk + K_V), 0.60, 1.65) : cardFor;
    const venCardAgA = wAk > 0 ? clamp(((nAk * (wAka / wAk)) + K_V * cardAg) / (nAk + K_V), 0.60, 1.65) : cardAg;

    return {
      n, nC, nK,
      att, def, venAttH, venDefH, venAttA, venDefA,
      corFor, corAg, venCorForH, venCorAgH, venCorForA, venCorAgA,
      cardFor, cardAg, venCardForH, venCardAgH, venCardForA, venCardAgA,
    };
  }

  function getRefRate(refName: string, nowTs: number, leagueMeanCards: number) {
    if (!refName) return { announced: false, shrunk: leagueMeanCards, n: 0 };
    const arr = refHist.get(refName.toLowerCase()) || [];
    let wSum = 0, cSum = 0, n = 0;
    for (let i = arr.length - 1; i >= 0; i--) {
      const w = Math.exp(-0.005 * ((nowTs - arr[i].ts) / MS_DAY));
      wSum += w;
      cSum += arr[i].cards * w;
      n++;
    }
    if (n === 0 || wSum <= 0) return { announced: true, shrunk: leagueMeanCards, n: 0 };
    const raw = cSum / wSum;
    const K_REF = 5;
    const shrunk = (n * raw + K_REF * leagueMeanCards) / (n + K_REF);
    return { announced: true, shrunk, n };
  }

  function getTableContext(lg: string, season: string, home: string, away: string) {
    const tbl = seasonTables.get(`${lg}|${season}`);
    if (!tbl || tbl.size < 8) return null;
    const rows = Array.from(tbl.entries()).map(([team, s]) => ({
      team,
      mp: s.mp,
      pts: s.pts,
      gd: s.gf - s.ga,
      gf: s.gf,
      ppg: s.mp > 0 ? s.pts / s.mp : 1.3,
      gdPg: s.mp > 0 ? (s.gf - s.ga) / s.mp : 0,
      hPpg: s.hMp > 0 ? s.hPts / s.hMp : (s.mp > 0 ? s.pts / s.mp : 1.3),
      aPpg: s.aMp > 0 ? s.aPts / s.aMp : (s.mp > 0 ? s.pts / s.mp : 1.3),
      l5Ppg: s.lastPts.length > 0 ? s.lastPts.reduce((a, b) => a + b, 0) / s.lastPts.length : 1.3,
    }));
    rows.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
    const totalTeams = rows.length;
    const expectedSeasonRounds = (totalTeams - 1) * 2;
    const avgMp = rows.reduce((s, r) => s + r.mp, 0) / totalTeams;
    const seasonProg = expectedSeasonRounds > 0 ? avgMp / expectedSeasonRounds : 0;

    const hIdx = rows.findIndex(r => r.team === home);
    const aIdx = rows.findIndex(r => r.team === away);
    if (hIdx < 0 || aIdx < 0) return null;
    const hRow = rows[hIdx], aRow = rows[aIdx];
    if (hRow.mp < 5 || aRow.mp < 5) return null;

    const leaderPts = rows[0].pts;
    const top4Idx = Math.min(3, totalTeams - 1);
    const relIdx = Math.max(0, totalTeams - 3);
    const top4Pts = rows[top4Idx].pts;
    const relPts = rows[relIdx].pts;

    const hPos = hIdx + 1, aPos = aIdx + 1;
    const posGap = Math.abs(hPos - aPos);
    const hHighStakes = seasonProg >= 0.65 && (
      (leaderPts - hRow.pts <= 9) ||
      (Math.abs(hRow.pts - top4Pts) <= 6) ||
      (Math.abs(hRow.pts - relPts) <= 6)
    );
    const aHighStakes = seasonProg >= 0.65 && (
      (leaderPts - aRow.pts <= 9) ||
      (Math.abs(aRow.pts - top4Pts) <= 6) ||
      (Math.abs(aRow.pts - relPts) <= 6)
    );
    const bothDeadRubber = seasonProg >= 0.70 && !hHighStakes && !aHighStakes &&
      (leaderPts - hRow.pts > 15 && hRow.pts - relPts > 10) &&
      (leaderPts - aRow.pts > 15 && aRow.pts - relPts > 10);

    return {
      totalTeams,
      seasonProg,
      hPos,
      aPos,
      posGap,
      hRow,
      aRow,
      hHighStakes,
      aHighStakes,
      eitherHighStakes: hHighStakes || aHighStakes,
      bothHighStakes: hHighStakes && aHighStakes,
      bothDeadRubber,
      closeRivalsInTable: posGap <= 2 && (hPos <= 6 && aPos <= 6 || hPos >= totalTeams - 5 && aPos >= totalTeams - 5),
    };
  }

  // Metric accumulators
  const cardsAcc: Record<string, Record<'O25' | 'O35' | 'O45' | 'O55' | 'TH_O15' | 'TA_O15', Array<{ baseP: number; modelP: number; y: number }>>> = {};
  const addCardObs = (feat: string, mkt: 'O25' | 'O35' | 'O45' | 'O55' | 'TH_O15' | 'TA_O15', baseP: number, modelP: number, y: number) => {
    if (!cardsAcc[feat]) cardsAcc[feat] = { O25: [], O35: [], O45: [], O55: [], TH_O15: [], TA_O15: [] };
    cardsAcc[feat][mkt].push({ baseP, modelP, y });
  };
  const cardsAccUkRef: Array<{ feat: string; baseP: number; modelP: number; y: number }> = [];

  const h2hAcc: Record<string, Array<{ group: string; league: string; baseP: number; modelP: number; y: number }>> = {};
  const addH2hObs = (mkt: string, group: string, league: string, baseP: number, modelP: number, y: number) => {
    if (!h2hAcc[mkt]) h2hAcc[mkt] = [];
    h2hAcc[mkt].push({ group, league, baseP, modelP, y });
  };

  const standAcc: Record<string, Record<string, Array<{ baseP: number; modelP: number; y: number }>>> = {};
  const addStandObs = (feat: string, mkt: string, baseP: number, modelP: number, y: number) => {
    if (!standAcc[feat]) standAcc[feat] = {};
    if (!standAcc[feat][mkt]) standAcc[feat][mkt] = [];
    standAcc[feat][mkt].push({ baseP, modelP, y });
  };

  const venueAcc: Record<string, Array<{ baseP: number; modelP: number; y: number }>> = {};
  const addVenueObs = (mkt: string, baseP: number, modelP: number, y: number) => {
    if (!venueAcc[mkt]) venueAcc[mkt] = [];
    venueAcc[mkt].push({ baseP, modelP, y });
  };

  // Closing market edge accumulators
  type EdgeObs = {
    modelP: number;
    mktP: number;
    y: number | null; // null if AH push
    odds: number;
    pnl: number;
  };
  const edgeAcc: Record<string, EdgeObs[]> = {
    '1X2_HOME': [], '1X2_DRAW': [], '1X2_AWAY': [],
    'DC_1X': [], 'DC_X2': [], 'DC_12': [],
    'O25': [], 'U25': [],
    'AH': [],
  };

  // Process day by day to prevent same-day leakage
  let i = 0;
  while (i < matches.length) {
    const dayTs = matches[i].ts;
    let j = i;
    while (j < matches.length && matches[j].ts === dayTs) j++;

    // Score batch [i .. j)
    for (let k = i; k < j; k++) {
      const m = matches[k];
      const lg = getLg(m.league);
      if (m.ts < EVAL_START || lg.nMatches < 60) continue;

      const avgHg = lg.ewmaHg;
      const avgAg = lg.ewmaAg;
      const hR = computeTeamRatings(m.league, m.home, m.ts, lg);
      const aR = computeTeamRatings(m.league, m.away, m.ts, lg);
      if (hR.n < 10 || aR.n < 10) continue;

      const lambdaPool = clamp(hR.att * aR.def * avgHg, 0.25, 4.5);
      const muPool = clamp(aR.att * hR.def * avgAg, 0.25, 4.5);
      const gridPool = buildScoreGrid(lambdaPool, muPool, -0.05);

      const lambdaVen = clamp(hR.venAttH * aR.venDefA * avgHg, 0.25, 4.5);
      const muVen = clamp(aR.venAttA * hR.venDefH * avgAg, 0.25, 4.5);
      const gridVen = buildScoreGrid(lambdaVen, muVen, -0.05);

      // Venue Goals check
      addVenueObs('1X2_HOME_GOALS', gridPool.hw, gridVen.hw, m.ftr === 'H' ? 1 : 0);
      addVenueObs('O25_GOALS', gridPool.o25, gridVen.o25, m.hg + m.ag >= 3 ? 1 : 0);

      // Pair H2H history (last 8y)
      const pairKey = [m.home, m.away].sort().join('|');
      const pairAll = (h2hHist.get(`${m.league}|${pairKey}`) || []).filter(
        x => x.ts < m.ts && x.ts >= m.ts - 8 * 365 * MS_DAY
      );
      const pairRecent = pairAll.slice(-8);
      const pairVenueRecent = pairAll.filter(x => x.home === m.home && x.away === m.away).slice(-8);

      // Standings
      const tblCtx = getTableContext(m.league, m.season, m.home, m.away);

      // ---- 1. CARDS ABLATION ----
      if (m.hy !== null && m.ay !== null && lg.nCards >= 40) {
        const totCardsObs = m.hy + m.ay + m.hr + m.ar;
        const hCardsObs = m.hy + m.hr;
        const aCardsObs = m.ay + m.ar;
        const lgMeanCards = lg.ewmaCards;
        const lgVarCards = Math.max(lgMeanCards + 0.3, lg.ewmaCards2 - lgMeanCards * lgMeanCards);
        const alphaCards = clamp((lgVarCards - lgMeanCards) / (lgMeanCards * lgMeanCards), 0.015, 0.14);

        const y25 = totCardsObs >= 3 ? 1 : 0;
        const y35 = totCardsObs >= 4 ? 1 : 0;
        const y45 = totCardsObs >= 5 ? 1 : 0;
        const y55 = totCardsObs >= 6 ? 1 : 0;
        const yTh15 = hCardsObs >= 2 ? 1 : 0;
        const yTa15 = aCardsObs >= 2 ? 1 : 0;

        const baseO25 = negBinOver(lgMeanCards, 2.5, alphaCards);
        const baseO35 = negBinOver(lgMeanCards, 3.5, alphaCards);
        const baseO45 = negBinOver(lgMeanCards, 4.5, alphaCards);
        const baseO55 = negBinOver(lgMeanCards, 5.5, alphaCards);

        const hShareLg = lg.ewmaHomeCards / Math.max(0.5, lg.ewmaHomeCards + lg.ewmaAwayCards);
        const baseTh15 = negBinOver(lgMeanCards * hShareLg, 1.5, alphaCards * 1.4);
        const baseTa15 = negBinOver(lgMeanCards * (1 - hShareLg), 1.5, alphaCards * 1.4);

        // C1_own (own cardsFor only, pooled)
        const c1OwnMean = lgMeanCards * ((hR.cardFor + aR.cardFor) / 2);
        // C1_own_conceded (side-specific: homeExp = lgHome * hCardFor * aCardAg, awayExp = lgAway * aCardFor * hCardAg)
        const lgHCard = lgMeanCards * hShareLg;
        const lgACard = lgMeanCards * (1 - hShareLg);
        const hExpC = lgHCard * hR.cardFor * aR.cardAg;
        const aExpC = lgACard * aR.cardFor * hR.cardAg;
        const c1BothMean = hExpC + aExpC;

        // C1_venue (home-only cardFor/cardAgainst + away-only cardFor/cardAgainst)
        const hVenExpC = lgHCard * hR.venCardForH * aR.venCardAgA;
        const aVenExpC = lgACard * aR.venCardForA * hR.venCardAgH;
        const c1VenMean = hVenExpC + aVenExpC;

        // C2_ref (referee shrunk rate vs league mean)
        const refProf = getRefRate(m.ref, m.ts, lgMeanCards);
        const refMult = (m.hasRef && refProf.announced && refProf.n > 0) ? clamp(refProf.shrunk / lgMeanCards, 0.70, 1.35) : 1.0;

        // Evaluate separately vs C0:
        for (const [label, meanTot, meanH, meanA] of [
          ['C1_own', c1OwnMean, lgHCard * hR.cardFor, lgACard * aR.cardFor],
          ['C1_own_conceded', c1BothMean, hExpC, aExpC],
          ['C1_venue_split', c1VenMean, hVenExpC, aVenExpC],
          ['C2_ref_only', lgMeanCards * refMult, lgHCard * refMult, lgACard * refMult],
          ['C12_teams_plus_ref', c1BothMean * refMult, hExpC * refMult, aExpC * refMult],
        ] as Array<[string, number, number, number]>) {
          addCardObs(label, 'O25', baseO25, negBinOver(meanTot, 2.5, alphaCards), y25);
          addCardObs(label, 'O35', baseO35, negBinOver(meanTot, 3.5, alphaCards), y35);
          addCardObs(label, 'O45', baseO45, negBinOver(meanTot, 4.5, alphaCards), y45);
          addCardObs(label, 'O55', baseO55, negBinOver(meanTot, 5.5, alphaCards), y55);
          addCardObs(label, 'TH_O15', baseTh15, negBinOver(meanH, 1.5, alphaCards * 1.4), yTh15);
          addCardObs(label, 'TA_O15', baseTa15, negBinOver(meanA, 1.5, alphaCards * 1.4), yTa15);
        }

        // Track venue vs pooled directly for cards
        addVenueObs('CARDS_O35_VEN_VS_POOL', negBinOver(c1BothMean, 3.5, alphaCards), negBinOver(c1VenMean, 3.5, alphaCards), y35);
        addVenueObs('CARDS_O45_VEN_VS_POOL', negBinOver(c1BothMean, 4.5, alphaCards), negBinOver(c1VenMean, 4.5, alphaCards), y45);
        addVenueObs('TEAM_CARDS_H_O15_VEN_VS_POOL', negBinOver(hExpC, 1.5, alphaCards * 1.4), negBinOver(hVenExpC, 1.5, alphaCards * 1.4), yTh15);
        addVenueObs('TEAM_CARDS_A_O15_VEN_VS_POOL', negBinOver(aExpC, 1.5, alphaCards * 1.4), negBinOver(aVenExpC, 1.5, alphaCards * 1.4), yTa15);

        // On UK matches where ref is known & n>=3, isolate Ref effect vs Team-only
        if (m.hasRef && refProf.announced && refProf.n >= 3) {
          cardsAccUkRef.push({ feat: 'REF_VS_C0_O45', baseP: baseO45, modelP: negBinOver(lgMeanCards * refMult, 4.5, alphaCards), y: y45 });
          cardsAccUkRef.push({ feat: 'REF_INCREMENTAL_OVER_TEAMS_O45', baseP: negBinOver(c1BothMean, 4.5, alphaCards), modelP: negBinOver(c1BothMean * refMult, 4.5, alphaCards), y: y45 });
          cardsAccUkRef.push({ feat: 'REF_INCREMENTAL_OVER_TEAMS_O35', baseP: negBinOver(c1BothMean, 3.5, alphaCards), modelP: negBinOver(c1BothMean * refMult, 3.5, alphaCards), y: y35 });
        }

        const c12Mean = c1BothMean * refMult;
        const c12O35 = negBinOver(c12Mean, 3.5, alphaCards);
        const c12O45 = negBinOver(c12Mean, 4.5, alphaCards);
        const c12Th15 = negBinOver(hExpC * refMult, 1.5, alphaCards * 1.4);
        const c12Ta15 = negBinOver(aExpC * refMult, 1.5, alphaCards * 1.4);

        // C3_pair_overall & C3_pair_venue (vs C12_teams_plus_ref baseline!)
        const pairCardsAll = pairRecent.filter(x => x.totCards !== null);
        if (pairCardsAll.length > 0) {
          const avgPairCards = pairCardsAll.reduce((s, x) => s + (x.totCards as number), 0) / pairCardsAll.length;
          // Heavy shrinkage K=14 toward c12Mean (only applied cleanly when N>=3 for active, or continuous shrinkage across N>=1)
          const shrunkPairK14 = (pairCardsAll.length * avgPairCards + 14 * c12Mean) / (pairCardsAll.length + 14);
          const shrunkPairK14Min3 = pairCardsAll.length >= 3 ? shrunkPairK14 : c12Mean;

          // Also team side pair cards
          const hPairCards = pairCardsAll.reduce((s, x) => s + (x.home === m.home ? (x.homeCards as number) : (x.awayCards as number)), 0) / pairCardsAll.length;
          const aPairCards = pairCardsAll.reduce((s, x) => s + (x.away === m.away ? (x.awayCards as number) : (x.homeCards as number)), 0) / pairCardsAll.length;
          const shH = pairCardsAll.length >= 3 ? (pairCardsAll.length * hPairCards + 14 * (hExpC * refMult)) / (pairCardsAll.length + 14) : (hExpC * refMult);
          const shA = pairCardsAll.length >= 3 ? (pairCardsAll.length * aPairCards + 14 * (aExpC * refMult)) / (pairCardsAll.length + 14) : (aExpC * refMult);

          addCardObs('INC_PAIR_ALL_K14_N3', 'O35', c12O35, negBinOver(shrunkPairK14Min3, 3.5, alphaCards), y35);
          addCardObs('INC_PAIR_ALL_K14_N3', 'O45', c12O45, negBinOver(shrunkPairK14Min3, 4.5, alphaCards), y45);
          addCardObs('INC_PAIR_ALL_K14_N3', 'TH_O15', c12Th15, negBinOver(shH, 1.5, alphaCards * 1.4), yTh15);
          addCardObs('INC_PAIR_ALL_K14_N3', 'TA_O15', c12Ta15, negBinOver(shA, 1.5, alphaCards * 1.4), yTa15);

          // Data-derived rivalry flag: >= 3 meetings AND pair avg cards >= league avg + 0.75
          const isDataDerby = pairCardsAll.length >= 3 && (avgPairCards - lgMeanCards >= 0.75);
          const dataDerbyMult = isDataDerby ? 1.07 : 1.0;
          addCardObs('INC_DATA_RIVALRY_FLAG', 'O35', c12O35, negBinOver(c12Mean * dataDerbyMult, 3.5, alphaCards), y35);
          addCardObs('INC_DATA_RIVALRY_FLAG', 'O45', c12O45, negBinOver(c12Mean * dataDerbyMult, 4.5, alphaCards), y45);
        } else {
          addCardObs('INC_PAIR_ALL_K14_N3', 'O35', c12O35, c12O35, y35);
          addCardObs('INC_PAIR_ALL_K14_N3', 'O45', c12O45, c12O45, y45);
          addCardObs('INC_DATA_RIVALRY_FLAG', 'O35', c12O35, c12O35, y35);
          addCardObs('INC_DATA_RIVALRY_FLAG', 'O45', c12O45, c12O45, y45);
        }

        // Hand-written derby flag incremental test
        const handDerbyMult = isHandDerby(m.home, m.away) ? 1.07 : 1.0;
        addCardObs('INC_HAND_DERBY_FLAG', 'O35', c12O35, negBinOver(c12Mean * handDerbyMult, 3.5, alphaCards), y35);
        addCardObs('INC_HAND_DERBY_FLAG', 'O45', c12O45, negBinOver(c12Mean * handDerbyMult, 4.5, alphaCards), y45);

        // Same-venue pairing cards test
        const pairCardsVenue = pairVenueRecent.filter(x => x.totCards !== null);
        if (pairCardsVenue.length >= 3) {
          const avgV = pairCardsVenue.reduce((s, x) => s + (x.totCards as number), 0) / pairCardsVenue.length;
          const shV = (pairCardsVenue.length * avgV + 16 * c12Mean) / (pairCardsVenue.length + 16);
          addCardObs('INC_PAIR_VENUE_K16_N3', 'O35', c12O35, negBinOver(shV, 3.5, alphaCards), y35);
          addCardObs('INC_PAIR_VENUE_K16_N3', 'O45', c12O45, negBinOver(shV, 4.5, alphaCards), y45);
        } else {
          addCardObs('INC_PAIR_VENUE_K16_N3', 'O35', c12O35, c12O35, y35);
          addCardObs('INC_PAIR_VENUE_K16_N3', 'O45', c12O45, c12O45, y45);
        }

        // C5_standings_ctx on cards: close table rivals or high stakes + dead rubber
        if (tblCtx) {
          let ctxMult = 1.0;
          if (tblCtx.closeRivalsInTable) ctxMult *= 1.04;
          else if (tblCtx.posGap >= 10) ctxMult *= 0.96;
          if (tblCtx.bothHighStakes) ctxMult *= 1.04;
          else if (tblCtx.bothDeadRubber) ctxMult *= 0.93;
          addCardObs('INC_STANDINGS_CARDS', 'O35', c12O35, negBinOver(c12Mean * ctxMult, 3.5, alphaCards), y35);
          addCardObs('INC_STANDINGS_CARDS', 'O45', c12O45, negBinOver(c12Mean * ctxMult, 4.5, alphaCards), y45);
        }
      }

      // ---- 2. VENUE SPLIT ON CORNERS ----
      if (m.hc !== null && m.ac !== null && lg.nCorners >= 40 && hR.nC >= 6 && aR.nC >= 6) {
        const avgHc = lg.sumHc / lg.nCorners;
        const avgAc = lg.sumAc / lg.nCorners;
        const avgTotC = avgHc + avgAc;
        const varC = Math.max(avgTotC + 0.5, lg.sumTotC2 / lg.nCorners - avgTotC * avgTotC);
        const alphaC = clamp((varC - avgTotC) / (avgTotC * avgTotC), 0.02, 0.14);

        const totCObs = m.hc + m.ac;
        const yCo85 = totCObs >= 9 ? 1 : 0;
        const yCo95 = totCObs >= 10 ? 1 : 0;

        const poolExpC = avgHc * hR.corFor * aR.corAg + avgAc * aR.corFor * hR.corAg;
        const venExpC = avgHc * hR.venCorForH * aR.venCorAgA + avgAc * aR.venCorForA * hR.venCorAgH;

        addVenueObs('CORNERS_O85_POOL_VS_LG', negBinOver(avgTotC, 8.5, alphaC), negBinOver(poolExpC, 8.5, alphaC), yCo85);
        addVenueObs('CORNERS_O85_VEN_VS_POOL', negBinOver(poolExpC, 8.5, alphaC), negBinOver(venExpC, 8.5, alphaC), yCo85);
        addVenueObs('CORNERS_O95_VEN_VS_POOL', negBinOver(poolExpC, 9.5, alphaC), negBinOver(venExpC, 9.5, alphaC), yCo95);

        // H2H Corners test (overall K=20, min 3 meetings)
        const pairC = pairRecent.filter(x => x.totC !== null);
        if (pairC.length >= 3) {
          const avgPairC = pairC.reduce((s, x) => s + (x.totC as number), 0) / pairC.length;
          const shC = (pairC.length * avgPairC + 20 * poolExpC) / (pairC.length + 20);
          addH2hObs('CORNERS_O95', m.group, m.league, negBinOver(poolExpC, 9.5, alphaC), negBinOver(shC, 9.5, alphaC), yCo95);
          addH2hObs('CORNERS_O85', m.group, m.league, negBinOver(poolExpC, 8.5, alphaC), negBinOver(shC, 8.5, alphaC), yCo85);
        } else {
          addH2hObs('CORNERS_O95', m.group, m.league, negBinOver(poolExpC, 9.5, alphaC), negBinOver(poolExpC, 9.5, alphaC), yCo95);
          addH2hObs('CORNERS_O85', m.group, m.league, negBinOver(poolExpC, 8.5, alphaC), negBinOver(poolExpC, 8.5, alphaC), yCo85);
        }
      }

      // ---- 3. H2H ON GOALS / BTTS / HANDICAPS / 1X2 (new heavy shrinkage K=20) ----
      {
        const yO25 = m.hg + m.ag >= 3 ? 1 : 0;
        const yBtts = m.hg >= 1 && m.ag >= 1 ? 1 : 0;
        const yHw = m.ftr === 'H' ? 1 : 0;
        const ahM05Base = ahHomeProb(gridPool.grid, -0.5).effWin; // home -0.5 = home win
        if (pairRecent.length >= 3) {
          const nP = pairRecent.length;
          const pO25H2H = pairRecent.filter(x => x.hg + x.ag >= 3).length / nP;
          const pBttsH2H = pairRecent.filter(x => x.hg >= 1 && x.ag >= 1).length / nP;
          const pHwH2H = pairRecent.filter(x => {
            const hIsHomeNow = x.home === m.home;
            return hIsHomeNow ? x.hg > x.ag : x.ag > x.hg;
          }).length / nP;
          const pDrawH2H = pairRecent.filter(x => x.hg === x.ag).length / nP;
          const K_H2H = 20;
          const shO25 = (nP * pO25H2H + K_H2H * gridPool.o25) / (nP + K_H2H);
          const shBtts = (nP * pBttsH2H + K_H2H * gridPool.btts) / (nP + K_H2H);
          const shHw = (nP * pHwH2H + K_H2H * gridPool.hw) / (nP + K_H2H);
          const shDraw = (nP * pDrawH2H + K_H2H * gridPool.d) / (nP + K_H2H);
          addH2hObs('GOALS_O25', m.group, m.league, gridPool.o25, shO25, yO25);
          addH2hObs('BTTS_YES', m.group, m.league, gridPool.btts, shBtts, yBtts);
          addH2hObs('1X2_HOME', m.group, m.league, gridPool.hw, shHw, yHw);
          addH2hObs('1X2_DRAW', m.group, m.league, gridPool.d, shDraw, m.ftr === 'D' ? 1 : 0);
          addH2hObs('AH_HOME_M05', m.group, m.league, ahM05Base, shHw, yHw);
        } else {
          addH2hObs('GOALS_O25', m.group, m.league, gridPool.o25, gridPool.o25, yO25);
          addH2hObs('BTTS_YES', m.group, m.league, gridPool.btts, gridPool.btts, yBtts);
          addH2hObs('1X2_HOME', m.group, m.league, gridPool.hw, gridPool.hw, yHw);
          addH2hObs('1X2_DRAW', m.group, m.league, gridPool.d, gridPool.d, m.ftr === 'D' ? 1 : 0);
          addH2hObs('AH_HOME_M05', m.group, m.league, ahM05Base, ahM05Base, yHw);
        }
      }

      // ---- 4. STANDINGS & FORM FEATURES (separately vs Base Dixon-Coles) ----
      if (tblCtx) {
        const yHw = m.ftr === 'H' ? 1 : 0;
        const yAw = m.ftr === 'A' ? 1 : 0;
        const yO25 = m.hg + m.ag >= 3 ? 1 : 0;

        // S1: PPG diff nudge in logit space (+0.18 * (hPpg - aPpg - meanDiff))
        const ppgDiff = tblCtx.hRow.ppg - tblCtx.aRow.ppg;
        const gdDiff = tblCtx.hRow.gdPg - tblCtx.aRow.gdPg;
        const l5Diff = tblCtx.hRow.l5Ppg - tblCtx.aRow.l5Ppg;
        const haTblDiff = tblCtx.hRow.hPpg - tblCtx.aRow.aPpg;

        const pHwPpg = sigmoid(logit(gridPool.hw) + 0.14 * ppgDiff);
        const pHwGd = sigmoid(logit(gridPool.hw) + 0.12 * gdDiff);
        const pHwL5 = sigmoid(logit(gridPool.hw) + 0.12 * l5Diff);
        const pHwHa = sigmoid(logit(gridPool.hw) + 0.12 * haTblDiff);

        // Motivation proxy (late season): if home needs points & away is dead rubber -> boost home slightly
        let pHwMot = gridPool.hw;
        let pO25Mot = gridPool.o25;
        if (tblCtx.seasonProg >= 0.70) {
          if (tblCtx.hHighStakes && !tblCtx.aHighStakes) pHwMot = sigmoid(logit(gridPool.hw) + 0.10);
          else if (tblCtx.aHighStakes && !tblCtx.hHighStakes) pHwMot = sigmoid(logit(gridPool.hw) - 0.10);
          if (tblCtx.bothHighStakes) pO25Mot = sigmoid(logit(gridPool.o25) - 0.08);
        }

        addStandObs('S1_PPG', '1X2_HOME', gridPool.hw, pHwPpg, yHw);
        addStandObs('S2_GD', '1X2_HOME', gridPool.hw, pHwGd, yHw);
        addStandObs('S3_LAST5_FORM', '1X2_HOME', gridPool.hw, pHwL5, yHw);
        addStandObs('S4_HA_TABLE', '1X2_HOME', gridPool.hw, pHwHa, yHw);
        addStandObs('S5_MOTIVATION', '1X2_HOME', gridPool.hw, pHwMot, yHw);
        addStandObs('S5_MOTIVATION', 'O25', gridPool.o25, pO25Mot, yO25);
        addStandObs('S1_PPG_AWAY', '1X2_AWAY', gridPool.aw, sigmoid(logit(gridPool.aw) - 0.14 * ppgDiff), yAw);
      }

      // ---- 5. MEASURE EDGE VS CLOSING BOOKMAKER ODDS (PURE MODEL vs DEVIGGED CLOSING MARKET) ----
      if (m.closeH && m.closeD && m.closeA) {
        const inv = 1 / m.closeH + 1 / m.closeD + 1 / m.closeA;
        const mH = (1 / m.closeH) / inv;
        const mD = (1 / m.closeD) / inv;
        const mA = (1 / m.closeA) / inv;
        edgeAcc['1X2_HOME'].push({
          modelP: gridPool.hw, mktP: mH, y: m.ftr === 'H' ? 1 : 0,
          odds: m.closeH, pnl: m.ftr === 'H' ? (m.closeH - 1) : -1,
        });
        edgeAcc['1X2_DRAW'].push({
          modelP: gridPool.d, mktP: mD, y: m.ftr === 'D' ? 1 : 0,
          odds: m.closeD, pnl: m.ftr === 'D' ? (m.closeD - 1) : -1,
        });
        edgeAcc['1X2_AWAY'].push({
          modelP: gridPool.aw, mktP: mA, y: m.ftr === 'A' ? 1 : 0,
          odds: m.closeA, pnl: m.ftr === 'A' ? (m.closeA - 1) : -1,
        });
        // Double chance implied fair probs and synthetic fair-vig odds (~1.05 overround)
        const dc1X = mH + mD, dcX2 = mA + mD, dc12 = mH + mA;
        const o1X = 1 / (dc1X * 1.05), oX2 = 1 / (dcX2 * 1.05), o12 = 1 / (dc12 * 1.05);
        edgeAcc['DC_1X'].push({
          modelP: gridPool.hw + gridPool.d, mktP: dc1X, y: m.ftr !== 'A' ? 1 : 0,
          odds: o1X, pnl: m.ftr !== 'A' ? (o1X - 1) : -1,
        });
        edgeAcc['DC_X2'].push({
          modelP: gridPool.aw + gridPool.d, mktP: dcX2, y: m.ftr !== 'H' ? 1 : 0,
          odds: oX2, pnl: m.ftr !== 'H' ? (oX2 - 1) : -1,
        });
        edgeAcc['DC_12'].push({
          modelP: gridPool.hw + gridPool.aw, mktP: dc12, y: m.ftr !== 'D' ? 1 : 0,
          odds: o12, pnl: m.ftr !== 'D' ? (o12 - 1) : -1,
        });
      }
      if (m.closeO25 && m.closeU25) {
        const inv = 1 / m.closeO25 + 1 / m.closeU25;
        const mO = (1 / m.closeO25) / inv;
        const mU = (1 / m.closeU25) / inv;
        const yO = m.hg + m.ag >= 3 ? 1 : 0;
        edgeAcc['O25'].push({
          modelP: gridPool.o25, mktP: mO, y: yO,
          odds: m.closeO25, pnl: yO === 1 ? (m.closeO25 - 1) : -1,
        });
        edgeAcc['U25'].push({
          modelP: 1 - gridPool.o25, mktP: mU, y: 1 - yO,
          odds: m.closeU25, pnl: yO === 0 ? (m.closeU25 - 1) : -1,
        });
      }
      if (m.ahLine !== null && m.closeAhh && m.closeAha) {
        const inv = 1 / m.closeAhh + 1 / m.closeAha;
        const mAhh = (1 / m.closeAhh) / inv;
        const mAha = (1 / m.closeAha) / inv;
        const ahH = ahHomeProb(gridPool.grid, m.ahLine);
        const sH = settleAhOutcome(m.hg, m.ag, m.ahLine, 'H', m.closeAhh);
        const sA = settleAhOutcome(m.hg, m.ag, m.ahLine, 'A', m.closeAha);
        edgeAcc['AH'].push({
          modelP: ahH.effWin, mktP: mAhh, y: sH.yBin, odds: m.closeAhh, pnl: sH.pnl,
        });
        edgeAcc['AH'].push({
          modelP: 1 - ahH.effWin, mktP: mAha, y: sA.yBin, odds: m.closeAha, pnl: sA.pnl,
        });
      }
    }

    // Update causal state with day [i .. j)
    for (let k = i; k < j; k++) {
      const m = matches[k];
      const lg = getLg(m.league);
      const avgHg = lg.nMatches >= 15 ? lg.ewmaHg : 1.48;
      const avgAg = lg.nMatches >= 15 ? lg.ewmaAg : 1.18;
      const avgHc = lg.nCorners >= 15 ? lg.ewmaHc : 5.3;
      const avgAc = lg.nCorners >= 15 ? lg.ewmaAc : 4.5;
      const avgCards = lg.nCards >= 15 ? lg.ewmaCards : 4.1;

      const hCard = m.hy !== null && m.ay !== null ? (m.hy + m.hr) : null;
      const aCard = m.hy !== null && m.ay !== null ? (m.ay + m.ar) : null;

      const pushTeam = (team: string, isHome: boolean) => {
        const key = `${m.league}|${team}`;
        let arr = teamHist.get(key);
        if (!arr) { arr = []; teamHist.set(key, arr); }
        const gf = isHome ? m.hg : m.ag;
        const ga = isHome ? m.ag : m.hg;
        arr.push({
          ts: m.ts,
          isHome,
          gf,
          ga,
          pts: gf > ga ? 3 : gf === ga ? 1 : 0,
          cf: m.hc !== null && m.ac !== null ? (isHome ? m.hc : m.ac) : null,
          ca: m.hc !== null && m.ac !== null ? (isHome ? m.ac : m.hc) : null,
          cardF: hCard !== null && aCard !== null ? (isHome ? hCard : aCard) : null,
          cardA: hCard !== null && aCard !== null ? (isHome ? aCard : hCard) : null,
          lgAvgHg: avgHg,
          lgAvgAg: avgAg,
          lgAvgHc: avgHc,
          lgAvgAc: avgAc,
          lgAvgCards: avgCards,
        });
      };
      pushTeam(m.home, true);
      pushTeam(m.away, false);

      // Update referee
      if (m.hasRef && m.ref && hCard !== null && aCard !== null) {
        const rk = m.ref.toLowerCase();
        let arr = refHist.get(rk);
        if (!arr) { arr = []; refHist.set(rk, arr); }
        arr.push({ ts: m.ts, cards: hCard + aCard });
      }

      // Update H2H
      const pairKey = `${m.league}|${[m.home, m.away].sort().join('|')}`;
      let harr = h2hHist.get(pairKey);
      if (!harr) { harr = []; h2hHist.set(pairKey, harr); }
      harr.push({
        ts: m.ts,
        home: m.home,
        away: m.away,
        hg: m.hg,
        ag: m.ag,
        totC: m.hc !== null && m.ac !== null ? m.hc + m.ac : null,
        hc: m.hc,
        ac: m.ac,
        totCards: hCard !== null && aCard !== null ? hCard + aCard : null,
        homeCards: hCard,
        awayCards: aCard,
      });

      // Update standings
      const sKey = `${m.league}|${m.season}`;
      let tbl = seasonTables.get(sKey);
      if (!tbl) { tbl = new Map(); seasonTables.set(sKey, tbl); }
      const updTbl = (team: string, isHome: boolean, gf: number, ga: number) => {
        let e = tbl!.get(team);
        if (!e) {
          e = { mp: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, hMp: 0, hPts: 0, aMp: 0, aPts: 0, lastPts: [] };
          tbl!.set(team, e);
        }
        const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
        e.mp++;
        if (pts === 3) e.w++; else if (pts === 1) e.d++; else e.l++;
        e.gf += gf; e.ga += ga; e.pts += pts;
        if (isHome) { e.hMp++; e.hPts += pts; } else { e.aMp++; e.aPts += pts; }
        e.lastPts.push(pts);
        if (e.lastPts.length > 5) e.lastPts.shift();
      };
      updTbl(m.home, true, m.hg, m.ag);
      updTbl(m.away, false, m.ag, m.hg);

      // Update league rolling counters (EWMA smoothing ~100 matches, alpha=0.01)
      const ewmaAlpha = lg.nMatches < 40 ? 1 / (lg.nMatches + 1) : 0.01;
      lg.nMatches++;
      lg.sumHg += m.hg;
      lg.sumAg += m.ag;
      lg.ewmaHg = (1 - ewmaAlpha) * lg.ewmaHg + ewmaAlpha * m.hg;
      lg.ewmaAg = (1 - ewmaAlpha) * lg.ewmaAg + ewmaAlpha * m.ag;
      if (m.hg + m.ag >= 3) lg.sumO25++;
      if (m.hg >= 1 && m.ag >= 1) lg.sumBtts++;
      if (m.ftr === 'H') lg.sumHw++; else if (m.ftr === 'D') lg.sumD++; else lg.sumAw++;
      if (m.hc !== null && m.ac !== null) {
        const tc = m.hc + m.ac;
        const ewA = lg.nCorners < 40 ? 1 / (lg.nCorners + 1) : 0.01;
        lg.nCorners++;
        lg.sumHc += m.hc;
        lg.sumAc += m.ac;
        lg.ewmaHc = (1 - ewA) * lg.ewmaHc + ewA * m.hc;
        lg.ewmaAc = (1 - ewA) * lg.ewmaAc + ewA * m.ac;
        lg.sumTotC2 += tc * tc;
        if (tc >= 10) lg.sumCo95++;
        if (tc >= 9) lg.sumCo85++;
      }
      if (hCard !== null && aCard !== null) {
        const tk = hCard + aCard;
        const ewA = lg.nCards < 40 ? 1 / (lg.nCards + 1) : 0.01;
        lg.nCards++;
        lg.sumCards += tk;
        lg.sumCards2 += tk * tk;
        lg.sumHomeCards += hCard;
        lg.sumAwayCards += aCard;
        lg.ewmaCards = (1 - ewA) * lg.ewmaCards + ewA * tk;
        lg.ewmaHomeCards = (1 - ewA) * lg.ewmaHomeCards + ewA * hCard;
        lg.ewmaAwayCards = (1 - ewA) * lg.ewmaAwayCards + ewA * aCard;
        lg.ewmaCards2 = (1 - ewA) * lg.ewmaCards2 + ewA * tk * tk;
        lg.ewmaCaO35 = (1 - ewA) * lg.ewmaCaO35 + ewA * (tk >= 4 ? 1 : 0);
        lg.ewmaCaO45 = (1 - ewA) * lg.ewmaCaO45 + ewA * (tk >= 5 ? 1 : 0);
        lg.ewmaCaO55 = (1 - ewA) * lg.ewmaCaO55 + ewA * (tk >= 6 ? 1 : 0);
        if (tk >= 3) lg.sumCaO25++;
        if (tk >= 4) lg.sumCaO35++;
        if (tk >= 5) lg.sumCaO45++;
        if (tk >= 6) lg.sumCaO55++;
      }
    }
    i = j;
  }

  const outLines: string[] = [];
  const log = (s: string) => { outLines.push(s); };

  log('================ 1. CARDS ABLATION (Walk-Forward 2020-08..2026-12) ================');
  const fmtStat = (label: string, arr: Array<{ baseP: number; modelP: number; y: number }>) => {
    const r = bootstrapDiff(arr);
    const pass = r.brierDiff > 0 && r.llDiff > 0 && r.brierCiLo > 0 && r.llCiLo > 0;
    log(
      `${label.padEnd(36)} N=${String(r.n).padStart(5)} | Brier ${r.baseBrier.toFixed(5)}->${r.modelBrier.toFixed(5)} (diff ${r.brierDiff >= 0 ? '+' : ''}${r.brierDiff.toFixed(5)}, CI [${r.brierCiLo.toFixed(5)}, ${r.brierCiHi.toFixed(5)}]) | LL diff ${r.llDiff >= 0 ? '+' : ''}${r.llDiff.toFixed(5)} [${r.llCiLo.toFixed(5)}, ${r.llCiHi.toFixed(5)}] | ${pass ? 'PASS' : 'FAIL'}`
    );
  };
  for (const feat of Object.keys(cardsAcc)) {
    for (const mkt of ['O35', 'O45', 'O55', 'TH_O15', 'TA_O15'] as const) {
      fmtStat(`${feat}:${mkt}`, cardsAcc[feat][mkt]);
    }
  }
  log('--- UK Referee Known-Only Check ---');
  for (const f of ['REF_VS_C0_O45', 'REF_INCREMENTAL_OVER_TEAMS_O45', 'REF_INCREMENTAL_OVER_TEAMS_O35']) {
    fmtStat(f, cardsAccUkRef.filter(x => x.feat === f));
  }

  log('\n================ 2. H2H PAIRING EFFECT ON OTHER MARKETS (K=20, min 3 mtgs) ================');
  for (const mkt of Object.keys(h2hAcc)) {
    fmtStat(`ALL:${mkt}`, h2hAcc[mkt]);
    for (const grp of ['UK_WITH_REF', 'EURO_NO_REF']) {
      fmtStat(`${grp}:${mkt}`, h2hAcc[mkt].filter(x => x.group === grp));
    }
  }
  log('--- Per-League H2H Breakdown (CI_lo > 0 or notable) ---');
  for (const mkt of ['GOALS_O25', 'BTTS_YES', 'CORNERS_O95', '1X2_HOME']) {
    for (const lgObj of LEAGUES) {
      const sub = (h2hAcc[mkt] || []).filter(x => x.league === lgObj.code);
      if (sub.length >= 200) {
        const r = bootstrapDiff(sub, 300);
        if (r.brierCiLo > 0 || Math.abs(r.brierDiff) >= 0.00025) {
          log(`  ${lgObj.code} ${mkt}: N=${r.n} dBrier=${r.brierDiff >= 0 ? '+' : ''}${r.brierDiff.toFixed(5)} CI=[${r.brierCiLo.toFixed(5)},${r.brierCiHi.toFixed(5)}] dLL=${r.llDiff >= 0 ? '+' : ''}${r.llDiff.toFixed(5)}`);
        }
      }
    }
  }

  log('\n================ 3. STANDINGS & FORM FEATURES (vs Base Dixon-Coles) ================');
  for (const feat of Object.keys(standAcc)) {
    for (const mkt of Object.keys(standAcc[feat])) {
      fmtStat(`${feat}:${mkt}`, standAcc[feat][mkt]);
    }
  }

  log('\n================ 4. VENUE SPLIT (Cards, Corners, Goals) ================');
  for (const mkt of Object.keys(venueAcc)) {
    fmtStat(mkt, venueAcc[mkt]);
  }

  log('\n================ 5. MODEL VS DEVIGGED CLOSING BOOKMAKER ODDS ================');
  for (const mkt of Object.keys(edgeAcc)) {
    const raw = edgeAcc[mkt];
    const binPairs = raw.filter(x => x.y !== null).map(x => ({ baseP: x.mktP, modelP: x.modelP, y: x.y as number }));
    const res = bootstrapDiff(binPairs, 400);
    const valBets3 = raw.filter(x => (x.modelP - x.mktP) >= 0.03);
    const roi3 = valBets3.length > 0 ? valBets3.reduce((s, x) => s + x.pnl, 0) / valBets3.length : 0;
    const valBets5 = raw.filter(x => (x.modelP - x.mktP) >= 0.05);
    const roi5 = valBets5.length > 0 ? valBets5.reduce((s, x) => s + x.pnl, 0) / valBets5.length : 0;
    log(
      `${mkt.padEnd(10)} N=${String(res.n).padStart(5)} | MktBrier=${res.baseBrier.toFixed(5)} ModelBrier=${res.modelBrier.toFixed(5)} (diff=${res.brierDiff >= 0 ? '+' : ''}${res.brierDiff.toFixed(5)}, CI=[${res.brierCiLo.toFixed(5)}, ${res.brierCiHi.toFixed(5)}]) | LL diff=${res.llDiff >= 0 ? '+' : ''}${res.llDiff.toFixed(5)} | Edge>=3pp: n=${valBets3.length}, ROI=${(roi3 * 100).toFixed(2)}% | Edge>=5pp: n=${valBets5.length}, ROI=${(roi5 * 100).toFixed(2)}%`
    );
  }

  // ---- 6. LIVE CHELSEA v LIVERPOOL (2026-12-05) ----
  log('\n================ 6. LIVE 2026-12-05 CHELSEA v LIVERPOOL CARDS BREAKDOWN ================');
  const fixRes = await fetch('https://www.football-data.co.uk/fixtures.csv');
  const fixText = await fixRes.text();
  const fixLines = fixText.split(/\r?\n/).filter(Boolean);
  const fHdr = parseCsvLine(fixLines[0]);
  const fiDate = fHdr.indexOf('Date');
  const fiHome = fHdr.indexOf('HomeTeam');
  const fiAway = fHdr.indexOf('AwayTeam');
  const fiRef = fHdr.indexOf('Referee');

  const cheLivRow = fixLines.slice(1).map(parseCsvLine).find(r => r[fiHome] === 'Chelsea' && r[fiAway] === 'Liverpool');
  const todayTs = Date.UTC(2026, 11, 5);
  const e0Lg = getLg('E0');
  const e0MeanCards = e0Lg.ewmaCards;
  const e0VarCards = Math.max(e0MeanCards + 0.3, e0Lg.ewmaCards2 - e0MeanCards * e0MeanCards);
  const e0Alpha = clamp((e0VarCards - e0MeanCards) / (e0MeanCards * e0MeanCards), 0.015, 0.14);
  const e0HShare = e0Lg.ewmaHomeCards / (e0Lg.ewmaHomeCards + e0Lg.ewmaAwayCards);
  const cheR = computeTeamRatings('E0', 'Chelsea', todayTs, e0Lg);
  const livR = computeTeamRatings('E0', 'Liverpool', todayTs, e0Lg);
  const refName = cheLivRow && fiRef >= 0 ? (cheLivRow[fiRef] || '').trim() : '';
  const refP = getRefRate(refName, todayTs, e0MeanCards);
  const refMultLive = (refP.announced && refP.n > 0) ? clamp(refP.shrunk / e0MeanCards, 0.70, 1.35) : 1.0;

  const hCardsBase = e0MeanCards * e0HShare * cheR.cardFor * livR.cardAg * refMultLive;
  const aCardsBase = e0MeanCards * (1 - e0HShare) * livR.cardFor * cheR.cardAg * refMultLive;
  const totCardsBase = hCardsBase + aCardsBase;

  const cheLivPairKey = `E0|${['Chelsea', 'Liverpool'].sort().join('|')}`;
  const cheLivAll = (h2hHist.get(cheLivPairKey) || []).filter(x => x.totCards !== null && x.ts >= todayTs - 8 * 365 * MS_DAY);
  const cheLivLast8 = cheLivAll.slice(-8);
  const cheLivVenue = cheLivAll.filter(x => x.home === 'Chelsea' && x.away === 'Liverpool').slice(-8);
  const pairAvgCards = cheLivLast8.length > 0 ? cheLivLast8.reduce((s, x) => s + (x.totCards as number), 0) / cheLivLast8.length : null;
  const pairVenueAvgCards = cheLivVenue.length > 0 ? cheLivVenue.reduce((s, x) => s + (x.totCards as number), 0) / cheLivVenue.length : null;
  const shrunkTotCards = pairAvgCards !== null && cheLivLast8.length >= 3
    ? (cheLivLast8.length * pairAvgCards + 14 * totCardsBase) / (cheLivLast8.length + 14)
    : totCardsBase;

  const e0Tbl = getTableContext('E0', '2627', 'Chelsea', 'Liverpool');
  const e0BaseO35 = e0Lg.ewmaCaO35;
  const e0BaseO45 = e0Lg.ewmaCaO45;
  const e0BaseO55 = e0Lg.ewmaCaO55;

  log(`PL rolling avg cards (EWMA): ${e0MeanCards.toFixed(3)} (hist mean=${(e0Lg.sumCards / e0Lg.nCards).toFixed(3)}, alpha=${e0Alpha.toFixed(4)}, N=${e0Lg.nCards})`);
  log(`PL rolling rates: O3.5=${(e0BaseO35 * 100).toFixed(1)}%, O4.5=${(e0BaseO45 * 100).toFixed(1)}%, O5.5=${(e0BaseO55 * 100).toFixed(1)}%`);
  log(`Fixture date=${cheLivRow ? cheLivRow[fiDate] : 'N/A'}, Referee=${refName || 'Unannounced'} (n=${refP.n}, shrunk=${refP.shrunk.toFixed(3)}, mult=${refMultLive.toFixed(3)})`);
  log(`Chelsea cardFor=${cheR.cardFor.toFixed(3)}, cardAg=${cheR.cardAg.toFixed(3)} (nK=${cheR.nK}, homeCardFor=${cheR.venCardForH.toFixed(3)})`);
  log(`Liverpool cardFor=${livR.cardFor.toFixed(3)}, cardAg=${livR.cardAg.toFixed(3)} (nK=${livR.nK}, awayCardFor=${livR.venCardForA.toFixed(3)})`);
  log(`Expected Cards (Own+Conceded+Ref): Total=${totCardsBase.toFixed(2)} | Chelsea=${hCardsBase.toFixed(2)} | Liverpool=${aCardsBase.toFixed(2)}`);
  log(`H2H Cards (last ${cheLivLast8.length} mtgs): avg=${pairAvgCards?.toFixed(2)} (venue last ${cheLivVenue.length}: ${pairVenueAvgCards?.toFixed(2)}), Data-Rivalry (>=lg+0.75)=${pairAvgCards !== null && pairAvgCards - e0MeanCards >= 0.75}, Shrunk Total=${shrunkTotCards.toFixed(2)}`);
  if (e0Tbl) {
    log(`2627 Table Context: Chelsea pos=${e0Tbl.hPos} (${e0Tbl.hRow.pts} pts), Liverpool pos=${e0Tbl.aPos} (${e0Tbl.aRow.pts} pts), gap=${e0Tbl.posGap}`);
  }
  for (const [line, baseRate] of [[3.5, e0BaseO35], [4.5, e0BaseO45], [5.5, e0BaseO55]] as const) {
    const pBase = negBinOver(totCardsBase, line, e0Alpha);
    const pPair = negBinOver(shrunkTotCards, line, e0Alpha);
    const liftBase = (pBase - baseRate) / baseRate;
    const liftPair = (pPair - baseRate) / baseRate;
    log(`  CARDS_O${String(line).replace('.', '')}: p(Teams+Ref)=${(pBase * 100).toFixed(1)}% (lift ${(liftBase * 100).toFixed(1)}%), p(+PairK14)=${(pPair * 100).toFixed(1)}% (lift ${(liftPair * 100).toFixed(1)}%) vs PL ${(baseRate * 100).toFixed(1)}%`);
  }
  log(`  TEAM_CARDS: Chelsea O1.5=${(negBinOver(hCardsBase, 1.5, e0Alpha * 1.4) * 100).toFixed(1)}%, Liverpool O1.5=${(negBinOver(aCardsBase, 1.5, e0Alpha * 1.4) * 100).toFixed(1)}%`);

  fs.writeFileSync('/app/applet/tmp/run1_out.txt', outLines.join('\n'), 'utf8');
  console.log(outLines.join('\n'));
}

run().catch(console.error);
