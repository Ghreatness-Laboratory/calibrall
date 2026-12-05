/**
 * Walk-forward benchmark: Model vs Pre-Match Devigged Bookmaker Market vs Blend.
 * Uses strictly PRE-MATCH odds (PSH/PSD/PSA or B365H/B365D/B365A, P>2.5/P<2.5 or B365>2.5/B365<2.5,
 * AHh + PAHH/PAHA or B365AHH/B365AHA) — ZERO closing-odds leakage (no PSCH/B365CH).
 *
 * Run: npx tsx scripts/benchmark_vs_market.ts
 */
import https from 'node:https';
import { dixonColesTau, poissonProb } from '../src/lib/prediction/math';

const LEAGUES = ['E0', 'E1', 'SP1', 'D1', 'I1', 'F1'];
const SEASONS = ['2324', '2425', '2526'];

interface Row {
  league: string;
  home: string;
  away: string;
  fthg: number;
  ftag: number;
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
      .get(url, { headers: { 'User-Agent': 'CalibrallBench/1.0' } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
          const next = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          res.resume();
          resolve(fetchUrl(next, redirects - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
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
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const numOrNull = (s: string | undefined): number | null => {
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const pickOdds = (a: number | null, b: number | null): number | null =>
  a !== null && a > 1.01 ? a : b !== null && b > 1.01 ? b : null;

function devig(odds: number[]): number[] {
  const inv = odds.map((o) => 1 / o);
  const sum = inv.reduce((a, b) => a + b, 0);
  return inv.map((x) => x / sum);
}

function buildDCMatrix(lambda: number, mu: number, rho = -0.11, maxG = 8): number[][] {
  const m: number[][] = [];
  let sum = 0;
  for (let h = 0; h <= maxG; h++) {
    m[h] = [];
    for (let a = 0; a <= maxG; a++) {
      const v = poissonProb(lambda, h) * poissonProb(mu, a) * dixonColesTau(h, a, lambda, mu, rho);
      m[h][a] = v;
      sum += v;
    }
  }
  for (let h = 0; h <= maxG; h++) for (let a = 0; a <= maxG; a++) m[h][a] /= sum;
  return m;
}

function ahPayoff(hg: number, ag: number, line: number): number {
  const diff = hg - ag + line;
  if (diff > 0.25 + 1e-9) return 1;
  if (Math.abs(diff - 0.25) < 1e-6) return 0.75;
  if (Math.abs(diff) < 1e-6) return 0.5;
  if (Math.abs(diff + 0.25) < 1e-6) return 0.25;
  return 0;
}

function ahExpected(mat: number[][], line: number): number {
  let ev = 0;
  for (let h = 0; h < mat.length; h++) {
    for (let a = 0; a < mat[h].length; a++) {
      ev += mat[h][a] * ahPayoff(h, a, line);
    }
  }
  return ev;
}

interface Triple { pm: number; pb: number; y: number }

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function score(arr: Triple[], blendW = 0.25, seed = 7) {
  const n = arr.length;
  const eps = 1e-6;
  const clip = (x: number) => Math.max(eps, Math.min(1 - eps, x));
  let bM = 0, bK = 0, bB = 0;
  let lM = 0, lK = 0, lB = 0;
  const diffMK = new Float64Array(n); // positive => model beats market
  const diffBK = new Float64Array(n); // positive => blend beats market

  const binsM = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));
  const binsK = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));
  const binsB = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));

  for (let i = 0; i < n; i++) {
    const { pm, pb, y } = arr[i];
    const pbl = blendW * pm + (1 - blendW) * pb;
    const em = (pm - y) ** 2;
    const ek = (pb - y) ** 2;
    const eb = (pbl - y) ** 2;
    bM += em; bK += ek; bB += eb;
    diffMK[i] = ek - em;
    diffBK[i] = ek - eb;

    const cm = clip(pm), ck = clip(pb), cb = clip(pbl);
    lM += -(y * Math.log(cm) + (1 - y) * Math.log(1 - cm));
    lK += -(y * Math.log(ck) + (1 - y) * Math.log(1 - ck));
    lB += -(y * Math.log(cb) + (1 - y) * Math.log(1 - cb));

    const im = Math.min(9, Math.max(0, Math.floor(pm * 10)));
    const ik = Math.min(9, Math.max(0, Math.floor(pb * 10)));
    const ib = Math.min(9, Math.max(0, Math.floor(pbl * 10)));
    binsM[im].c++; binsM[im].sp += pm; binsM[im].sy += y;
    binsK[ik].c++; binsK[ik].sp += pb; binsK[ik].sy += y;
    binsB[ib].c++; binsB[ib].sp += pbl; binsB[ib].sy += y;
  }

  const ece = (bins: typeof binsM) =>
    bins.reduce((acc, b) => (b.c > 0 ? acc + (b.c / n) * Math.abs(b.sp / b.c - b.sy / b.c) : acc), 0);

  const bootCI = (diffs: Float64Array, s0: number) => {
    const B = 400;
    const rand = seededRand(s0);
    const out = new Float64Array(B);
    for (let b = 0; b < B; b++) {
      let acc = 0;
      for (let i = 0; i < n; i++) acc += diffs[Math.floor(rand() * n)];
      out[b] = acc / n;
    }
    out.sort();
    return [out[Math.floor(0.025 * B)], out[Math.floor(0.975 * B)]] as const;
  };

  const [mkLo, mkHi] = bootCI(diffMK, seed);
  const [bkLo, bkHi] = bootCI(diffBK, seed + 100);

  return {
    n,
    bM: bM / n, bK: bK / n, bB: bB / n,
    lM: lM / n, lK: lK / n, lB: lB / n,
    eceM: ece(binsM), eceK: ece(binsK), eceB: ece(binsB),
    mkLo, mkHi, bkLo, bkHi,
    beatsMarket: mkLo > 0,
    blendBeatsMarket: bkLo > 0,
  };
}

async function main() {
  const rows: Row[] = [];
  for (const season of SEASONS) {
    for (const league of LEAGUES) {
      try {
        const csv = await fetchUrl(`https://www.football-data.co.uk/mmz4281/${season}/${league}.csv`);
        const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
        const hdr = parseCsvLine(lines[0]);
        const gi = (k: string) => hdr.indexOf(k);
        for (let r = 1; r < lines.length; r++) {
          const c = parseCsvLine(lines[r]);
          const fthg = numOrNull(c[gi('FTHG')]);
          const ftag = numOrNull(c[gi('FTAG')]);
          if (fthg === null || ftag === null) continue;
          // Pre-match ONLY: Pinnacle pre-match (PSH/P>2.5/PAHH) -> fallback Bet365 pre-match (B365H/B365>2.5/B365AHH)
          const oh = pickOdds(numOrNull(c[gi('PSH')]), numOrNull(c[gi('B365H')]));
          const od = pickOdds(numOrNull(c[gi('PSD')]), numOrNull(c[gi('B365D')]));
          const oa = pickOdds(numOrNull(c[gi('PSA')]), numOrNull(c[gi('B365A')]));
          const oo25 = pickOdds(numOrNull(c[gi('P>2.5')]), numOrNull(c[gi('B365>2.5')]));
          const ou25 = pickOdds(numOrNull(c[gi('P<2.5')]), numOrNull(c[gi('B365<2.5')]));
          const ahh = numOrNull(c[gi('AHh')]);
          const oahh = pickOdds(numOrNull(c[gi('PAHH')]), numOrNull(c[gi('B365AHH')]));
          const oaha = pickOdds(numOrNull(c[gi('PAHA')]), numOrNull(c[gi('B365AHA')]));
          rows.push({ league, home: c[gi('HomeTeam')], away: c[gi('AwayTeam')], fthg, ftag, oh, od, oa, oo25, ou25, ahh, oahh, oaha });
        }
      } catch (e: unknown) {
        console.warn(`skip ${league} ${season}: ${(e as Error).message}`);
      }
    }
  }

  const data: Record<string, Triple[]> = {
    '1X2_HOME': [],
    '1X2_DRAW': [],
    '1X2_AWAY': [],
    'DC_1X': [],
    'DC_X2': [],
    'DC_12': [],
    'O25_GOALS': [],
    'AH_HOME': [],
  };

  const byLg = new Map<string, Row[]>();
  for (const r of rows) { const a = byLg.get(r.league) ?? []; a.push(r); byLg.set(r.league, a); }
  const PRIOR = 8;

  for (const [, lrows] of byLg) {
    const t = new Map<string, { hgf: number; hga: number; hn: number; agf: number; aga: number; an: number }>();
    const gt = (k: string) => { let v = t.get(k); if (!v) { v = { hgf: 0, hga: 0, hn: 0, agf: 0, aga: 0, an: 0 }; t.set(k, v); } return v; };
    let lgH = 0, lgA = 0, lgN = 0;
    for (const m of lrows) {
      const ht = gt(m.home), at = gt(m.away);
      if (lgN >= 60 && ht.hn >= 5 && at.an >= 5) {
        const avgH = lgH / lgN, avgA = lgA / lgN;
        const lam = Math.max(0.25, Math.min(4.2, avgH * ((ht.hgf + PRIOR * avgH) / (ht.hn + PRIOR) / avgH) * ((at.aga + PRIOR * avgH) / (at.an + PRIOR) / avgH)));
        const mu = Math.max(0.20, Math.min(3.8, avgA * ((at.agf + PRIOR * avgA) / (at.an + PRIOR) / avgA) * ((ht.hga + PRIOR * avgA) / (ht.hn + PRIOR) / avgA)));
        const mat = buildDCMatrix(lam, mu);
        let pH = 0, pD = 0, pA = 0, pO25 = 0;
        for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) {
          const p = mat[h][a];
          if (h > a) pH += p; else if (h === a) pD += p; else pA += p;
          if (h + a > 2.5) pO25 += p;
        }
        if (m.oh && m.od && m.oa) {
          const [kH, kD, kA] = devig([m.oh, m.od, m.oa]);
          data['1X2_HOME'].push({ pm: pH, pb: kH, y: m.fthg > m.ftag ? 1 : 0 });
          data['1X2_DRAW'].push({ pm: pD, pb: kD, y: m.fthg === m.ftag ? 1 : 0 });
          data['1X2_AWAY'].push({ pm: pA, pb: kA, y: m.ftag > m.fthg ? 1 : 0 });
          data['DC_1X'].push({ pm: pH + pD, pb: kH + kD, y: m.fthg >= m.ftag ? 1 : 0 });
          data['DC_X2'].push({ pm: pA + pD, pb: kA + kD, y: m.ftag >= m.fthg ? 1 : 0 });
          data['DC_12'].push({ pm: pH + pA, pb: kH + kA, y: m.fthg !== m.ftag ? 1 : 0 });
        }
        if (m.oo25 && m.ou25) {
          const [kO] = devig([m.oo25, m.ou25]);
          data['O25_GOALS'].push({ pm: pO25, pb: kO, y: m.fthg + m.ftag > 2.5 ? 1 : 0 });
        }
        if (m.ahh !== null && m.oahh && m.oaha) {
          const [kAH] = devig([m.oahh, m.oaha]);
          data['AH_HOME'].push({ pm: ahExpected(mat, m.ahh), pb: kAH, y: ahPayoff(m.fthg, m.ftag, m.ahh) });
        }
      }
      lgH += m.fthg; lgA += m.ftag; lgN++;
      ht.hgf += m.fthg; ht.hga += m.ftag; ht.hn++;
      at.agf += m.ftag; at.aga += m.fthg; at.an++;
    }
  }

  console.log('MARKET    |    N | BRIER M/K/B(25%)        | LOGLOSS M/K/B           | ECE M/K/B         | CI(K-M)             | CI(K-B)             | BEATS MKT?');
  let s = 11;
  for (const [k, arr] of Object.entries(data)) {
    const r = score(arr, 0.25, s++);
    console.log(
      `${k.padEnd(9)} | ${String(r.n).padStart(4)} | ${r.bM.toFixed(4)}/${r.bK.toFixed(4)}/${r.bB.toFixed(4)} | ${r.lM.toFixed(4)}/${r.lK.toFixed(4)}/${r.lB.toFixed(4)} | ${r.eceM.toFixed(3)}/${r.eceK.toFixed(3)}/${r.eceB.toFixed(3)} | [${r.mkLo.toFixed(4)},${r.mkHi.toFixed(4)}] | [${r.bkLo.toFixed(4)},${r.bkHi.toFixed(4)}] | M:${r.beatsMarket ? 'YES' : 'NO'} B:${r.blendBeatsMarket ? 'YES' : 'NO'}`
    );
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
