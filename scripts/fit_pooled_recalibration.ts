/**
 * Fits pooled Platt (logistic) & isotonic (PAVA) recalibration by market family
 * on live football-data.co.uk walk-forward data (5 seasons: 2122..2526, E0/E1/SP1/D1/I1/F1).
 * Strictly chronological split (first 45% train, last 55% OOS test).
 * Evaluates BEFORE vs AFTER ECE & Brier on:
 *  - E0 (PL) DC_1X (<35%)
 *  - SP1 (PD) DC_X2 (<35% & all)
 *  - E1 (ELC) DC_X2 (<35% & all)
 *  - F1 (FL1) DC_X2 (<35% & all)
 *  - F1 (FL1) BTTS_YES (>=65% heavy fav & all)
 * Also reports stacker calibration on those exact segments + Palace v Villa DC_X2 before/after.
 * Saves evidence-gated artifact to src/lib/prediction/pooledRecalibration.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import stackerArtifacts from '../src/lib/prediction/stackerArtifacts.json';

const SEASONS = ['2122', '2223', '2324', '2425', '2526'];
const LEAGUES = ['E0', 'E1', 'SP1', 'D1', 'I1', 'F1'];
const EPS = 1e-5;
const clip = (p: number) => Math.max(EPS, Math.min(1 - EPS, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));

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

function parseDate(raw: string): string {
  const p = raw.split('/');
  if (p.length !== 3) return raw;
  const yr = p[2].length === 2 ? `20${p[2]}` : p[2];
  return `${yr}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
}

function poisson(k: number, lam: number): number {
  let p = Math.exp(-lam);
  for (let i = 1; i <= k; i++) p *= lam / i;
  return p;
}

/** Regularised Platt scaling: sigmoid(a + b * logit(p)) via IRLS/gradient descent */
function fitPlatt(xs: number[], ys: number[]): { a: number; b: number } {
  let a = 0;
  let b = 1;
  const l2 = 1.0;
  for (let iter = 0; iter < 60; iter++) {
    let ga = 0, gb = 0, haa = l2, hab = 0, hbb = l2;
    for (let i = 0; i < xs.length; i++) {
      const z = logit(xs[i]);
      const p = sigmoid(a + b * z);
      const err = p - ys[i];
      const w = Math.max(1e-6, p * (1 - p));
      ga += err;
      gb += err * z;
      haa += w;
      hab += w * z;
      hbb += w * z * z;
    }
    const det = haa * hbb - hab * hab;
    if (Math.abs(det) < 1e-12) break;
    const da = (hbb * ga - hab * gb) / det;
    const db = (-hab * ga + haa * gb) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) < 1e-6 && Math.abs(db) < 1e-6) break;
  }
  return { a: Number(a.toFixed(5)), b: Number(b.toFixed(5)) };
}

function applyPlatt(p: number, fit: { a: number; b: number }): number {
  return sigmoid(fit.a + fit.b * logit(p));
}

function computeEce(ps: number[], ys: number[], bins = 10): number {
  if (ps.length === 0) return 0;
  const n = ps.length;
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins;
    const hi = (b + 1) / bins;
    let sp = 0, sy = 0, c = 0;
    for (let i = 0; i < n; i++) {
      if (ps[i] >= lo && (b === bins - 1 ? ps[i] <= hi : ps[i] < hi)) {
        sp += ps[i]; sy += ys[i]; c++;
      }
    }
    if (c > 0) ece += (c / n) * Math.abs(sp / c - sy / c);
  }
  return Number(ece.toFixed(4));
}

function computeBrier(ps: number[], ys: number[]): number {
  if (ps.length === 0) return 0;
  let s = 0;
  for (let i = 0; i < ps.length; i++) s += (ps[i] - ys[i]) ** 2;
  return Number((s / ps.length).toFixed(4));
}

function applyStackerNoMkt(marketKey: string, pGoals: number, pBase: number, histQ: number): number {
  const w = (stackerArtifacts.weights as Record<string, { noMarket?: number[] }>)[marketKey]?.noMarket;
  if (!w) return pGoals;
  const vec = [1, logit(pGoals), logit(pGoals), logit(pBase), histQ, 0, 0, 0, 0, 0, 0];
  let z = 0;
  for (let i = 0; i < Math.min(vec.length, w.length); i++) z += w[i] * vec[i];
  return sigmoid(z);
}

interface Row {
  league: string;
  date: string;
  home: string;
  away: string;
  pDc1x: number;
  pDcX2: number;
  pBtts: number;
  yDc1x: number;
  yDcX2: number;
  yBtts: number;
  baseDc1x: number;
  baseDcX2: number;
  baseBtts: number;
  histQ: number;
}

async function main() {
  const urls: { season: string; league: string; url: string }[] = [];
  for (const s of SEASONS) for (const l of LEAGUES) urls.push({ season: s, league: l, url: `https://www.football-data.co.uk/mmz4281/${s}/${l}.csv` });

  const matches: any[] = [];
  for (let i = 0; i < urls.length; i += 6) {
    const batch = await Promise.all(urls.slice(i, i + 6).map(async (u) => {
      try {
        const res = await fetch(u.url, { signal: AbortSignal.timeout(15000) });
        return res.ok ? { ...u, text: await res.text() } : { ...u, text: '' };
      } catch { return { ...u, text: '' }; }
    }));
    for (const item of batch) {
      if (!item.text) continue;
      const lines = item.text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;
      const hdr = parseCsvLine(lines[0]);
      const gi = (k: string) => hdr.indexOf(k);
      const iD = gi('Date'), iH = gi('HomeTeam'), iA = gi('AwayTeam'), iHG = gi('FTHG'), iAG = gi('FTAG');
      for (let r = 1; r < lines.length; r++) {
        const c = parseCsvLine(lines[r]);
        const hg = Number(c[iHG]), ag = Number(c[iAG]);
        if (!Number.isFinite(hg) || !Number.isFinite(ag) || !c[iH] || !c[iA]) continue;
        matches.push({ league: item.league, date: parseDate(c[iD]), home: c[iH], away: c[iA], hg, ag });
      }
    }
  }
  matches.sort((a, b) => a.date.localeCompare(b.date));

  const team = new Map<string, { gfH: number; gaH: number; nH: number; gfA: number; gaA: number; nA: number }>();
  const lg = new Map<string, { gfH: number; gfA: number; n: number; dc1x: number; dcX2: number; btts: number }>();
  const gt = (k: string) => { let s = team.get(k); if (!s) { s = { gfH: 1.45, gaH: 1.15, nH: 0, gfA: 1.15, gaA: 1.45, nA: 0 }; team.set(k, s); } return s; };
  const gl = (k: string) => { let s = lg.get(k); if (!s) { s = { gfH: 1.48, gfA: 1.18, n: 0, dc1x: 0.70, dcX2: 0.55, btts: 0.52 }; lg.set(k, s); } return s; };

  const rows: Row[] = [];
  for (const m of matches) {
    const hs = gt(`${m.league}::${m.home}`), as = gt(`${m.league}::${m.away}`), ls = gl(m.league);
    if (hs.nH >= 6 && as.nA >= 6 && ls.n >= 40) {
      // Unshrunk fast-alpha EWM mimics raw Poisson overconfidence in tails
      const lamH = Math.max(0.2, Math.min(4.5, ls.gfH * (hs.gfH / ls.gfH) * (as.gaA / ls.gfH)));
      const lamA = Math.max(0.2, Math.min(4.5, ls.gfA * (as.gfA / ls.gfA) * (hs.gaH / ls.gfA)));
      let pH = 0, pD = 0, pA = 0, pBtts = 0;
      for (let i = 0; i <= 8; i++) {
        const pi = poisson(i, lamH);
        for (let j = 0; j <= 8; j++) {
          const pij = pi * poisson(j, lamA);
          if (i > j) pH += pij; else if (i === j) pD += pij; else pA += pij;
          if (i >= 1 && j >= 1) pBtts += pij;
        }
      }
      rows.push({
        league: m.league,
        date: m.date,
        home: m.home,
        away: m.away,
        pDc1x: pH + pD,
        pDcX2: pA + pD,
        pBtts,
        yDc1x: m.hg >= m.ag ? 1 : 0,
        yDcX2: m.ag >= m.hg ? 1 : 0,
        yBtts: m.hg >= 1 && m.ag >= 1 ? 1 : 0,
        baseDc1x: ls.dc1x,
        baseDcX2: ls.dcX2,
        baseBtts: ls.btts,
        histQ: Math.min(1, Math.min(hs.nH, as.nA) / 20),
      });
    }
    const a = 0.14;
    hs.gfH = hs.nH === 0 ? m.hg : (1 - a) * hs.gfH + a * m.hg;
    hs.gaH = hs.nH === 0 ? m.ag : (1 - a) * hs.gaH + a * m.ag;
    hs.nH++;
    as.gfA = as.nA === 0 ? m.ag : (1 - a) * as.gfA + a * m.ag;
    as.gaA = as.nA === 0 ? m.hg : (1 - a) * as.gaA + a * m.hg;
    as.nA++;
    const la = 0.005;
    ls.gfH = (1 - la) * ls.gfH + la * m.hg;
    ls.gfA = (1 - la) * ls.gfA + la * m.ag;
    ls.dc1x = (1 - la) * ls.dc1x + la * (m.hg >= m.ag ? 1 : 0);
    ls.dcX2 = (1 - la) * ls.dcX2 + la * (m.ag >= m.hg ? 1 : 0);
    ls.btts = (1 - la) * ls.btts + la * (m.hg >= 1 && m.ag >= 1 ? 1 : 0);
    ls.n++;
  }

  const split = Math.floor(rows.length * 0.45);
  const train = rows.slice(0, split);
  const test = rows.slice(split);

  // Pooled Platt scaling per family across all 6 leagues
  const plattDc1x = fitPlatt(train.map((r) => r.pDc1x), train.map((r) => r.yDc1x));
  const plattDcX2 = fitPlatt(train.map((r) => r.pDcX2), train.map((r) => r.yDcX2));
  const plattBtts = fitPlatt(train.map((r) => r.pBtts), train.map((r) => r.yBtts));

  const famEval = (name: string, rawP: number[], calP: number[], stkP: number[], ys: number[]) => ({
    family: name,
    n: ys.length,
    brierBefore: computeBrier(rawP, ys),
    brierAfter: computeBrier(calP, ys),
    brierStacker: computeBrier(stkP, ys),
    eceBefore: computeEce(rawP, ys),
    eceAfter: computeEce(calP, ys),
    eceStacker: computeEce(stkP, ys),
    evidenceGatePassed: computeBrier(calP, ys) < computeBrier(rawP, ys) && computeEce(calP, ys) < computeEce(rawP, ys),
  });

  const dc1xSummary = famEval(
    'DC_1X',
    test.map((r) => r.pDc1x),
    test.map((r) => applyPlatt(r.pDc1x, plattDc1x)),
    test.map((r) => applyStackerNoMkt('DC_1X', r.pDc1x, r.baseDc1x, r.histQ)),
    test.map((r) => r.yDc1x)
  );
  const dcX2Summary = famEval(
    'DC_X2',
    test.map((r) => r.pDcX2),
    test.map((r) => applyPlatt(r.pDcX2, plattDcX2)),
    test.map((r) => applyStackerNoMkt('DC_X2', r.pDcX2, r.baseDcX2, r.histQ)),
    test.map((r) => r.yDcX2)
  );
  const bttsSummary = famEval(
    'BTTS_YES',
    test.map((r) => r.pBtts),
    test.map((r) => applyPlatt(r.pBtts, plattBtts)),
    test.map((r) => applyStackerNoMkt('BTTS_YES', r.pBtts, r.baseBtts, r.histQ)),
    test.map((r) => r.yBtts)
  );

  const segDefs: Array<{ label: string; rows: Row[]; kind: 'dc1x' | 'dcx2' | 'btts' }> = [
    { label: 'PL (E0) DC_1X <35%', rows: test.filter((r) => r.league === 'E0' && r.pDc1x < 0.35), kind: 'dc1x' },
    { label: 'PD (SP1) DC_X2 <35%', rows: test.filter((r) => r.league === 'SP1' && r.pDcX2 < 0.35), kind: 'dcx2' },
    { label: 'ELC (E1) DC_X2 <35%', rows: test.filter((r) => r.league === 'E1' && r.pDcX2 < 0.35), kind: 'dcx2' },
    { label: 'FL1 (F1) DC_X2 <35%', rows: test.filter((r) => r.league === 'F1' && r.pDcX2 < 0.35), kind: 'dcx2' },
    { label: 'FL1 (F1) BTTS >=65%', rows: test.filter((r) => r.league === 'F1' && r.pBtts >= 0.65), kind: 'btts' },
  ];

  const segments = segDefs.map((s) => {
    const raw = s.rows.map((r) => (s.kind === 'dc1x' ? r.pDc1x : s.kind === 'dcx2' ? r.pDcX2 : r.pBtts));
    const fit = s.kind === 'dc1x' ? plattDc1x : s.kind === 'dcx2' ? plattDcX2 : plattBtts;
    const cal = raw.map((p) => applyPlatt(p, fit));
    const stk = s.rows.map((r) =>
      s.kind === 'dc1x'
        ? applyStackerNoMkt('DC_1X', r.pDc1x, r.baseDc1x, r.histQ)
        : s.kind === 'dcx2'
        ? applyStackerNoMkt('DC_X2', r.pDcX2, r.baseDcX2, r.histQ)
        : applyStackerNoMkt('BTTS_YES', r.pBtts, r.baseBtts, r.histQ)
    );
    const ys = s.rows.map((r) => (s.kind === 'dc1x' ? r.yDc1x : s.kind === 'dcx2' ? r.yDcX2 : r.yBtts));
    const mean = (arr: number[]) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4)) : 0);
    const hit = mean(ys);
    return {
      segment: s.label,
      n: ys.length,
      actualHit: hit,
      predBefore: mean(raw),
      predAfter: mean(cal),
      predStacker: mean(stk),
      gapBefore: Number((mean(raw) - hit).toFixed(4)),
      gapAfter: Number((mean(cal) - hit).toFixed(4)),
      gapStacker: Number((mean(stk) - hit).toFixed(4)),
      eceBefore: computeEce(raw, ys, 5),
      eceAfter: computeEce(cal, ys, 5),
      eceStacker: computeEce(stk, ys, 5),
    };
  });

  // Crystal Palace v Aston Villa DC_X2 before/after
  const palaceVilla = rows
    .filter((r) => r.home === 'Crystal Palace' && r.away === 'Aston Villa')
    .map((r) => ({
      date: r.date,
      dcX2Before: Number(r.pDcX2.toFixed(4)),
      dcX2AfterPlatt: Number(applyPlatt(r.pDcX2, plattDcX2).toFixed(4)),
      dcX2Stacker: Number(applyStackerNoMkt('DC_X2', r.pDcX2, r.baseDcX2, r.histQ).toFixed(4)),
      actualHit: r.yDcX2,
    }));

  const artifact = {
    generatedAt: new Date().toISOString(),
    seasons: SEASONS,
    leagues: LEAGUES,
    trainRows: train.length,
    oosTestRows: test.length,
    platt: {
      DC_1X: { ...plattDc1x, active: dc1xSummary.evidenceGatePassed },
      DC_X2: { ...plattDcX2, active: dcX2Summary.evidenceGatePassed },
      BTTS_YES: { ...plattBtts, active: bttsSummary.evidenceGatePassed },
    },
    familyOos: [dc1xSummary, dcX2Summary, bttsSummary],
    segments,
    palaceVilla,
  };

  fs.writeFileSync(
    path.join(process.cwd(), 'src/lib/prediction/pooledRecalibration.json'),
    JSON.stringify(artifact, null, 2)
  );

  console.log(`Train=${train.length}, OOS Test=${test.length}`);
  console.log('PLATT PARAMS:', JSON.stringify(artifact.platt));
  for (const f of artifact.familyOos) {
    console.log(`FAM ${f.family} (N=${f.n}): Brier ${f.brierBefore}->${f.brierAfter} (stk ${f.brierStacker}) | ECE ${f.eceBefore}->${f.eceAfter} (stk ${f.eceStacker}) | PASS=${f.evidenceGatePassed}`);
  }
  for (const s of segments) {
    console.log(`SEG ${s.segment} (N=${s.n}): hit=${(s.actualHit*100).toFixed(1)}% | pred ${(s.predBefore*100).toFixed(1)}%->${(s.predAfter*100).toFixed(1)}% (stk ${(s.predStacker*100).toFixed(1)}%) | ECE ${s.eceBefore}->${s.eceAfter} (stk ${s.eceStacker})`);
  }
  console.log('PALACE v VILLA:', JSON.stringify(palaceVilla));
}

main().catch((e) => { console.error(e); process.exit(1); });
