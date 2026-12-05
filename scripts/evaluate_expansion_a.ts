/**
 * Walk-forward evaluation of Expansion A derivable markets on live football-data.co.uk CSVs.
 * Zero fake data. Strictly out-of-sample expanding team/league ratings with empirical Bayes shrinkage.
 *
 * Run: npx tsx scripts/evaluate_expansion_a.ts
 */
import https from 'node:https';
import { calculateCorners1X2, dixonColesTau, poissonProb } from '../src/lib/prediction/math';

const LEAGUES = ['E0', 'E1', 'SP1', 'D1', 'I1', 'F1'];
const SEASONS = ['2324', '2425', '2526'];

interface MatchRow {
  league: string;
  season: string;
  date: string;
  home: string;
  away: string;
  fthg: number;
  ftag: number;
  hthg: number | null;
  htag: number | null;
  hc: number | null;
  ac: number | null;
}

function fetchUrl(url: string, redirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'CalibrallEval/1.0' } }, (res) => {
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
        res.on('data', (chunk) => (body += chunk));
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

function toIntOrNull(v: string | undefined): number | null {
  if (v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

interface Obs {
  p: number;
  y: number; // binary [0,1] or AH payoff in {0, 0.25, 0.5, 0.75, 1}
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function computeStats(obs: Obs[], seed = 42) {
  const n = obs.length;
  if (n === 0) return null;
  let sumP = 0;
  let sumY = 0;
  for (const o of obs) {
    sumP += o.p;
    sumY += o.y;
  }
  const meanP = sumP / n;
  const baseRate = sumY / n;

  let brierModel = 0;
  let brierBase = 0;
  let logLoss = 0;
  let logLossBase = 0;
  const eps = 1e-6;
  const clip = (x: number) => Math.max(eps, Math.min(1 - eps, x));

  const diffs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const { p, y } = obs[i];
    const bm = (p - y) * (p - y);
    const bb = (baseRate - y) * (baseRate - y);
    brierModel += bm;
    brierBase += bb;
    diffs[i] = bb - bm; // positive => model better than base rate
    const pc = clip(p);
    const bc = clip(baseRate);
    logLoss += -(y * Math.log(pc) + (1 - y) * Math.log(1 - pc));
    logLossBase += -(y * Math.log(bc) + (1 - y) * Math.log(1 - bc));
  }
  brierModel /= n;
  brierBase /= n;
  logLoss /= n;
  logLossBase /= n;
  const bss = brierBase > 0 ? (brierBase - brierModel) / brierBase : 0;

  // 10-bin ECE
  const bins = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));
  for (const o of obs) {
    const idx = Math.min(9, Math.max(0, Math.floor(o.p * 10)));
    bins[idx].c++;
    bins[idx].sp += o.p;
    bins[idx].sy += o.y;
  }
  let ece = 0;
  for (const b of bins) {
    if (b.c > 0) ece += (b.c / n) * Math.abs(b.sp / b.c - b.sy / b.c);
  }

  // Bootstrap 95% CI on (brierBase - brierModel)
  const B = 400;
  const rand = seededRand(seed);
  const boot = new Float64Array(B);
  for (let b = 0; b < B; b++) {
    let acc = 0;
    for (let i = 0; i < n; i++) {
      acc += diffs[Math.floor(rand() * n)];
    }
    boot[b] = acc / n;
  }
  boot.sort();
  const ciLow = boot[Math.floor(0.025 * B)];
  const ciHigh = boot[Math.floor(0.975 * B)];

  const promoted = n >= 250 && bss > 0.005 && ciLow > 0 && ece <= 0.04;
  return {
    n,
    baseRate,
    meanP,
    calErr: meanP - baseRate,
    ece,
    brierModel,
    brierBase,
    bss,
    ciLow,
    ciHigh,
    logLoss,
    logLossBase,
    decision: promoted ? 'PROMOTED (High/Med eligible)' : 'SPECULATIVE (Low cap)',
  };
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
  for (let h = 0; h <= maxG; h++) {
    for (let a = 0; a <= maxG; a++) m[h][a] /= sum;
  }
  return m;
}

function ahExpectedPayoff(matrix: number[][], line: number): number {
  let ev = 0;
  for (let h = 0; h < matrix.length; h++) {
    for (let a = 0; a < matrix[h].length; a++) {
      const p = matrix[h][a];
      const diff = h - a + line;
      if (diff > 0.25 + 1e-9) ev += p * 1;
      else if (Math.abs(diff - 0.25) < 1e-6) ev += p * 0.75;
      else if (Math.abs(diff) < 1e-6) ev += p * 0.5;
      else if (Math.abs(diff + 0.25) < 1e-6) ev += p * 0.25;
      // else 0
    }
  }
  return ev;
}

function ahActualPayoff(hg: number, ag: number, line: number): number {
  const diff = hg - ag + line;
  if (diff > 0.25 + 1e-9) return 1;
  if (Math.abs(diff - 0.25) < 1e-6) return 0.75;
  if (Math.abs(diff) < 1e-6) return 0.5;
  if (Math.abs(diff + 0.25) < 1e-6) return 0.25;
  return 0;
}

async function main() {
  const allRows: MatchRow[] = [];
  for (const season of SEASONS) {
    for (const league of LEAGUES) {
      const url = `https://www.football-data.co.uk/mmz4281/${season}/${league}.csv`;
      try {
        const csv = await fetchUrl(url);
        const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) continue;
        const header = parseCsvLine(lines[0]);
        const idx = (name: string) => header.indexOf(name);
        const iHome = idx('HomeTeam');
        const iAway = idx('AwayTeam');
        const iDate = idx('Date');
        const iFthg = idx('FTHG');
        const iFtag = idx('FTAG');
        const iHthg = idx('HTHG');
        const iHtag = idx('HTAG');
        const iHc = idx('HC');
        const iAc = idx('AC');
        if (iHome < 0 || iAway < 0 || iFthg < 0 || iFtag < 0) continue;
        for (let r = 1; r < lines.length; r++) {
          const cols = parseCsvLine(lines[r]);
          const fthg = toIntOrNull(cols[iFthg]);
          const ftag = toIntOrNull(cols[iFtag]);
          if (fthg === null || ftag === null || !cols[iHome] || !cols[iAway]) continue;
          allRows.push({
            league,
            season,
            date: cols[iDate] || '',
            home: cols[iHome],
            away: cols[iAway],
            fthg,
            ftag,
            hthg: iHthg >= 0 ? toIntOrNull(cols[iHthg]) : null,
            htag: iHtag >= 0 ? toIntOrNull(cols[iHtag]) : null,
            hc: iHc >= 0 ? toIntOrNull(cols[iHc]) : null,
            ac: iAc >= 0 ? toIntOrNull(cols[iAc]) : null,
          });
        }
      } catch (e: unknown) {
        console.warn(`Skip ${league} ${season}: ${(e as Error).message}`);
      }
    }
  }

  console.log(`Loaded ${allRows.length} live matches from football-data.co.uk (${LEAGUES.join(',')}, ${SEASONS.join(',')})`);

  const buckets: Record<string, Obs[]> = {
    BTTS_YES: [],
    BTTS_NO: [],
    DC_1X: [],
    DC_X2: [],
    DC_12: [],
    AH_HOME_M075: [],
    AH_HOME_P025: [],
    AH_HOME_P125: [],
    GIBH_YES: [],
    GIBH_NO: [],
    ANY_TEAM_2PLUS_YES: [],
    ANY_TEAM_3PLUS_YES: [],
    FH_GB_0: [],
    FH_GB_1: [],
    FH_GB_2: [],
    FH_GB_3PLUS: [],
    FH_GB_1_2: [],
    FH_GB_1_3: [],
    FH_GB_2_3: [],
    '2H_DC_1X': [],
    '2H_DC_X2': [],
    '2H_DC_12': [],
    CORNERS_1X2_HOME: [],
    CORNERS_1X2_DRAW: [],
    CORNERS_1X2_AWAY: [],
  };

  interface TeamRec {
    hgf: number; hga: number; hn: number;
    agf: number; aga: number; an: number;
    h1g: number; totg: number;
    hcf: number; hca: number; hcn: number;
    acf: number; aca: number; acn: number;
  }

  const byLeague = new Map<string, MatchRow[]>();
  for (const r of allRows) {
    const arr = byLeague.get(r.league) ?? [];
    arr.push(r);
    byLeague.set(r.league, arr);
  }

  const PRIOR_G = 8;
  const PRIOR_C = 8;

  for (const [, rows] of byLeague) {
    const teams = new Map<string, TeamRec>();
    const getT = (name: string): TeamRec => {
      let t = teams.get(name);
      if (!t) {
        t = { hgf: 0, hga: 0, hn: 0, agf: 0, aga: 0, an: 0, h1g: 0, totg: 0, hcf: 0, hca: 0, hcn: 0, acf: 0, aca: 0, acn: 0 };
        teams.set(name, t);
      }
      return t;
    };

    let lgHg = 0, lgAg = 0, lgN = 0;
    let lgH1 = 0, lgTotHt = 0;
    let lgHc = 0, lgAc = 0, lgCn = 0;

    for (const m of rows) {
      const ht = getT(m.home);
      const at = getT(m.away);

      // Walk-forward prediction ONLY after warmup (league >= 60, both teams >= 5 venue games)
      if (lgN >= 60 && ht.hn >= 5 && at.an >= 5) {
        const avgH = lgHg / lgN;
        const avgA = lgAg / lgN;
        const hAtt = (ht.hgf + PRIOR_G * avgH) / (ht.hn + PRIOR_G) / avgH;
        const hDef = (ht.hga + PRIOR_G * avgA) / (ht.hn + PRIOR_G) / avgA;
        const aAtt = (at.agf + PRIOR_G * avgA) / (at.an + PRIOR_G) / avgA;
        const aDef = (at.aga + PRIOR_G * avgH) / (at.an + PRIOR_G) / avgH;

        const lambda = Math.max(0.25, Math.min(4.2, avgH * hAtt * aDef));
        const mu = Math.max(0.20, Math.min(3.8, avgA * aAtt * hDef));
        const mat = buildDCMatrix(lambda, mu);

        let pHome = 0, pDraw = 0, pAway = 0, pBtts = 0, pAny2 = 0, pAny3 = 0;
        for (let h = 0; h < mat.length; h++) {
          for (let a = 0; a < mat[h].length; a++) {
            const p = mat[h][a];
            if (h > a) pHome += p;
            else if (h === a) pDraw += p;
            else pAway += p;
            if (h >= 1 && a >= 1) pBtts += p;
            const mx = Math.max(h, a);
            if (mx >= 2) pAny2 += p;
            if (mx >= 3) pAny3 += p;
          }
        }

        const yBtts = m.fthg >= 1 && m.ftag >= 1 ? 1 : 0;
        buckets.BTTS_YES.push({ p: pBtts, y: yBtts });
        buckets.BTTS_NO.push({ p: 1 - pBtts, y: 1 - yBtts });

        buckets.DC_1X.push({ p: pHome + pDraw, y: m.fthg >= m.ftag ? 1 : 0 });
        buckets.DC_X2.push({ p: pAway + pDraw, y: m.ftag >= m.fthg ? 1 : 0 });
        buckets.DC_12.push({ p: pHome + pAway, y: m.fthg !== m.ftag ? 1 : 0 });

        buckets.AH_HOME_M075.push({ p: ahExpectedPayoff(mat, -0.75), y: ahActualPayoff(m.fthg, m.ftag, -0.75) });
        buckets.AH_HOME_P025.push({ p: ahExpectedPayoff(mat, 0.25), y: ahActualPayoff(m.fthg, m.ftag, 0.25) });
        buckets.AH_HOME_P125.push({ p: ahExpectedPayoff(mat, 1.25), y: ahActualPayoff(m.fthg, m.ftag, 1.25) });

        const mxAct = Math.max(m.fthg, m.ftag);
        buckets.ANY_TEAM_2PLUS_YES.push({ p: pAny2, y: mxAct >= 2 ? 1 : 0 });
        buckets.ANY_TEAM_3PLUS_YES.push({ p: pAny3, y: mxAct >= 3 ? 1 : 0 });

        if (m.hthg !== null && m.htag !== null && lgTotHt > 50) {
          const lgShare = lgH1 / lgTotHt;
          const teamH1Share = ((ht.h1g + at.h1g) + 40 * lgShare) / ((ht.totg + at.totg) + 40);
          const lamH1 = (lambda + mu) * teamH1Share;
          const lamH2 = (lambda + mu) * (1 - teamH1Share);
          const pGibh = (1 - Math.exp(-lamH1)) * (1 - Math.exp(-lamH2));
          const h1Tot = m.hthg + m.htag;
          const h2Home = m.fthg - m.hthg;
          const h2Away = m.ftag - m.htag;
          const h2Tot = h2Home + h2Away;
          const yGibh = h1Tot >= 1 && h2Tot >= 1 ? 1 : 0;
          buckets.GIBH_YES.push({ p: pGibh, y: yGibh });
          buckets.GIBH_NO.push({ p: 1 - pGibh, y: 1 - yGibh });

          const p0 = poissonProb(lamH1, 0);
          const p1 = poissonProb(lamH1, 1);
          const p2 = poissonProb(lamH1, 2);
          const p3 = poissonProb(lamH1, 3);
          buckets.FH_GB_0.push({ p: p0, y: h1Tot === 0 ? 1 : 0 });
          buckets.FH_GB_1.push({ p: p1, y: h1Tot === 1 ? 1 : 0 });
          buckets.FH_GB_2.push({ p: p2, y: h1Tot === 2 ? 1 : 0 });
          buckets.FH_GB_3PLUS.push({ p: Math.max(0, 1 - p0 - p1 - p2), y: h1Tot >= 3 ? 1 : 0 });
          buckets.FH_GB_1_2.push({ p: p1 + p2, y: h1Tot >= 1 && h1Tot <= 2 ? 1 : 0 });
          buckets.FH_GB_1_3.push({ p: p1 + p2 + p3, y: h1Tot >= 1 && h1Tot <= 3 ? 1 : 0 });
          buckets.FH_GB_2_3.push({ p: p2 + p3, y: h1Tot >= 2 && h1Tot <= 3 ? 1 : 0 });

          const lam2H = lambda * (1 - teamH1Share);
          const mu2H = mu * (1 - teamH1Share);
          let p2hH = 0, p2hD = 0, p2hA = 0;
          for (let h = 0; h <= 6; h++) {
            for (let a = 0; a <= 6; a++) {
              const p = poissonProb(lam2H, h) * poissonProb(mu2H, a);
              if (h > a) p2hH += p;
              else if (h === a) p2hD += p;
              else p2hA += p;
            }
          }
          const s2 = p2hH + p2hD + p2hA;
          p2hH /= s2; p2hD /= s2; p2hA /= s2;
          buckets['2H_DC_1X'].push({ p: p2hH + p2hD, y: h2Home >= h2Away ? 1 : 0 });
          buckets['2H_DC_X2'].push({ p: p2hA + p2hD, y: h2Away >= h2Home ? 1 : 0 });
          buckets['2H_DC_12'].push({ p: p2hH + p2hA, y: h2Home !== h2Away ? 1 : 0 });
        }

        if (m.hc !== null && m.ac !== null && lgCn >= 60 && ht.hcn >= 5 && at.acn >= 5) {
          const avgHc = lgHc / lgCn;
          const avgAc = lgAc / lgCn;
          const hcAtt = (ht.hcf + PRIOR_C * avgHc) / (ht.hcn + PRIOR_C) / avgHc;
          const hcDef = (ht.hca + PRIOR_C * avgAc) / (ht.hcn + PRIOR_C) / avgAc;
          const acAtt = (at.acf + PRIOR_C * avgAc) / (at.acn + PRIOR_C) / avgAc;
          const acDef = (at.aca + PRIOR_C * avgHc) / (at.acn + PRIOR_C) / avgHc;
          const expHc = Math.max(1.5, Math.min(11, avgHc * hcAtt * acDef));
          const expAc = Math.max(1.2, Math.min(10, avgAc * acAtt * hcDef));
          const c1x2 = calculateCorners1X2(expHc, expAc, 0.085);
          buckets.CORNERS_1X2_HOME.push({ p: c1x2.home, y: m.hc > m.ac ? 1 : 0 });
          buckets.CORNERS_1X2_DRAW.push({ p: c1x2.draw, y: m.hc === m.ac ? 1 : 0 });
          buckets.CORNERS_1X2_AWAY.push({ p: c1x2.away, y: m.ac > m.hc ? 1 : 0 });
        }
      }

      // Update expanding state (strictly AFTER prediction)
      lgHg += m.fthg; lgAg += m.ftag; lgN++;
      ht.hgf += m.fthg; ht.hga += m.ftag; ht.hn++;
      at.agf += m.ftag; at.aga += m.fthg; at.an++;
      if (m.hthg !== null && m.htag !== null) {
        const h1 = m.hthg + m.htag;
        const ft = m.fthg + m.ftag;
        lgH1 += h1; lgTotHt += ft;
        ht.h1g += h1; ht.totg += ft;
        at.h1g += h1; at.totg += ft;
      }
      if (m.hc !== null && m.ac !== null) {
        lgHc += m.hc; lgAc += m.ac; lgCn++;
        ht.hcf += m.hc; ht.hca += m.ac; ht.hcn++;
        at.acf += m.ac; at.aca += m.hc; at.acn++;
      }
    }
  }

  console.log('\nMARKET                |     N |  BASE |  MEAN |   ECE |  BRIER |  B_BASE |     BSS |  CI_LOW | DECISION');
  console.log('----------------------+-------+-------+-------+-------+--------+---------+---------+---------+-----------------------------');
  let seed = 101;
  for (const [name, obs] of Object.entries(buckets)) {
    const s = computeStats(obs, seed++);
    if (!s) continue;
    console.log(
      `${name.padEnd(21)} | ${String(s.n).padStart(5)} | ${s.baseRate.toFixed(3)} | ${s.meanP.toFixed(3)} | ${s.ece.toFixed(3)} | ${s.brierModel.toFixed(4)} |  ${s.brierBase.toFixed(4)} | ${(s.bss * 100).toFixed(2).padStart(6)}% | ${s.ciLow.toFixed(4).padStart(7)} | ${s.decision}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
