import { poissonProb, negBinomialProb, dixonColesTau } from '../src/lib/prediction/math';
import { getCalibratedParams } from '../src/lib/prediction/calibratedParams';
import { DixonColesV25Engine } from '../src/lib/prediction/v25/dixonColesV25';

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.text() : null;
  } catch { return null; }
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const brierBin = (p: number, y: number) => (p - y) ** 2;
const llBin = (p: number, y: number) => -(y * Math.log(clamp(p, 0.001, 0.999)) + (1 - y) * Math.log(1 - clamp(p, 0.001, 0.999)));

function nbOver(mean: number, line: number, alpha: number): number {
  let u = 0;
  for (let k = 0; k <= Math.floor(line); k++) u += negBinomialProb(mean, k, alpha);
  return clamp(1 - u, 0.02, 0.98);
}

async function main() {
  const cal = getCalibratedParams();
  const seasons = ['1819', '1920', '2021', '2122', '2223', '2324', '2425', '2526', '2627'];
  const fdLeagues = ['E0', 'E1', 'D1', 'SP1', 'I1', 'F1', 'N1', 'P1', 'SC0'];
  const matches: any[] = [];
  for (const lg of fdLeagues) {
    const res = await Promise.all(seasons.map((s) => fetchText(`https://www.football-data.co.uk/mmz4281/${s}/${lg}.csv`)));
    for (const txt of res) {
      if (!txt) continue;
      const lines = txt.split(/\r?\n/).filter(Boolean);
      const hdr = lines[0].split(',').map((x) => x.trim().replace(/^\uFEFF/, ''));
      const idx = (n: string) => hdr.indexOf(n);
      const iD = idx('Date'), iH = idx('HomeTeam'), iA = idx('AwayTeam'), iHG = idx('FTHG'), iAG = idx('FTAG');
      const iHC = idx('HC'), iAC = idx('AC'), iHY = idx('HY'), iAY = idx('AY'), iHR = idx('HR'), iAR = idx('AR');
      const iOH = idx('AvgH') >= 0 ? idx('AvgH') : idx('B365H');
      const iOD = idx('AvgD') >= 0 ? idx('AvgD') : idx('B365D');
      const iOA = idx('AvgA') >= 0 ? idx('AvgA') : idx('B365A');
      const iOO = idx('Avg>2.5') >= 0 ? idx('Avg>2.5') : idx('B365>2.5');
      const iOU = idx('Avg<2.5') >= 0 ? idx('Avg<2.5') : idx('B365<2.5');
      for (let i = 1; i < lines.length; i++) {
        const c = lines[i].split(',');
        const ps = (c[iD] || '').split('/');
        if (ps.length !== 3) continue;
        let y = parseInt(ps[2], 10); if (y < 100) y += 2000;
        const ts = Date.UTC(y, parseInt(ps[1], 10) - 1, parseInt(ps[0], 10));
        const hg = Number(c[iHG]), ag = Number(c[iAG]);
        if (!c[iH] || !c[iA] || !Number.isFinite(hg) || !Number.isFinite(ag)) continue;
        const num = (ix: number) => ix >= 0 && c[ix] && Number.isFinite(Number(c[ix])) ? Number(c[ix]) : null;
        matches.push({
          ts, lg, h: c[iH].trim(), a: c[iA].trim(), hg, ag,
          hc: num(iHC), ac: num(iAC), hy: num(iHY), ay: num(iAY), hr: num(iHR), ar: num(iAR),
          oH: num(iOH), oD: num(iOD), oA: num(iOA), oO: num(iOO), oU: num(iOU),
        });
      }
    }
  }
  matches.sort((a, b) => a.ts - b.ts);

  // 1) Clean Cards H/A split test: symmetric vs league H/A split (normalized cleanly against respective baseline!)
  let kN = 0, bK0 = 0, bK1 = 0, lK0 = 0, lK1 = 0;
  const lkSt = new Map<string, { n: number; hk: number; ak: number }>();
  const tkSt = new Map<string, { w: number; symF: number; symA: number; haF: number; haA: number; ts: number; n: number }>();
  const getTK = (k: string) => { let v = tkSt.get(k); if (!v) { v = { w: 0, symF: 0, symA: 0, haF: 0, haA: 0, ts: 0, n: 0 }; tkSt.set(k, v); } return v; };

  for (const m of matches) {
    if (m.hy === null || m.ay === null) continue;
    const hc = m.hy + (m.hr ?? 0), ac = m.ay + (m.ar ?? 0);
    let ls = lkSt.get(m.lg); if (!ls) { ls = { n: 0, hk: 0, ak: 0 }; lkSt.set(m.lg, ls); }
    const hs = getTK(`${m.lg}::${m.h}`), as = getTK(`${m.lg}::${m.a}`);
    if (ls.n >= 100 && hs.n >= 8 && as.n >= 8) {
      const dec = (t: number) => t > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - t) / 86400000)) : 1;
      const lkH = ls.hk / ls.n, lkA = ls.ak / ls.n, lkHalf = 0.5 * (lkH + lkA);
      const hW = hs.w * dec(hs.ts), aW = as.w * dec(as.ts);
      const sHF = (hs.symF * dec(hs.ts) + 12) / (hW + 12), sHA = (hs.symA * dec(hs.ts) + 12) / (hW + 12);
      const sAF = (as.symF * dec(as.ts) + 12) / (aW + 12), sAA = (as.symA * dec(as.ts) + 12) / (aW + 12);
      const meanSym = lkHalf * sHF * sAA + lkHalf * sAF * sHA;

      const haHF = (hs.haF * dec(hs.ts) + 12) / (hW + 12), haHA = (hs.haA * dec(hs.ts) + 12) / (hW + 12);
      const haAF = (as.haF * dec(as.ts) + 12) / (aW + 12), haAA = (as.haA * dec(as.ts) + 12) / (aW + 12);
      const meanHA = lkH * haHF * haAA + lkA * haAF * haHA;

      const alpha = cal.leagues[m.lg]?.cards?.overdispersionAlpha ?? 0.085;
      const p0 = nbOver(meanSym, 3.5, alpha), p1 = nbOver(meanHA, 3.5, alpha);
      const y = (hc + ac) > 3.5 ? 1 : 0;
      bK0 += brierBin(p0, y); bK1 += brierBin(p1, y);
      lK0 += llBin(p0, y); lK1 += llBin(p1, y);
      kN++;
    }
    const cH = ls.n > 0 ? Math.max(0.8, ls.hk / ls.n) : 1.9, cA = ls.n > 0 ? Math.max(0.8, ls.ak / ls.n) : 2.1, cHalf = 0.5 * (cH + cA);
    const dH = hs.ts > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - hs.ts) / 86400000)) : 1;
    const dA = as.ts > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - as.ts) / 86400000)) : 1;
    hs.n++; hs.w = hs.w * dH + 1; hs.symF = hs.symF * dH + hc / cHalf; hs.symA = hs.symA * dH + ac / cHalf;
    hs.haF = hs.haF * dH + hc / cH; hs.haA = hs.haA * dH + ac / cA; hs.ts = m.ts;
    as.n++; as.w = as.w * dA + 1; as.symF = as.symF * dA + ac / cHalf; as.symA = as.symA * dA + hc / cHalf;
    as.haF = as.haF * dA + ac / cA; as.haA = as.haA * dA + hc / cH; as.ts = m.ts;
    ls.n++; ls.hk += hc; ls.ak += ac;
  }
  console.log(`Clean Cards League H/A vs Sym N=${kN}: b0=${(bK0/kN).toFixed(6)} b1=${(bK1/kN).toFixed(6)} dB=${((bK0-bK1)/kN).toFixed(6)} | l0=${(lK0/kN).toFixed(6)} l1=${(lK1/kN).toFixed(6)} dL=${((lK0-lK1)/kN).toFixed(6)}`);

  // 2) True Lift ((p - base)/base * confidence + realBookEdge) vs Old RawProb walk-forward backtest (2021-2026)
  const simLg = new Map<string, any>();
  const simTm = new Map<string, any>();
  const byDay = new Map<string, any[]>();
  for (const m of matches) {
    const d = new Date(m.ts).toISOString().slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d)!.push(m);
  }
  let oldN = 0, oldH = 0, oldB = 0, newN = 0, newH = 0, newB = 0;
  const oldMix: Record<string, number> = {}, newMix: Record<string, number> = {};
  for (const day of Array.from(byDay.keys()).sort()) {
    const isEval = day >= '2021-08-01';
    const oldSlate: any[] = [], newSlate: any[] = [];
    for (const m of byDay.get(day)!) {
      let ls = simLg.get(m.lg);
      if (!ls) { ls = { n: 0, hg: 0, ag: 0, hw: 0, dw: 0, aw: 0, o15: 0, o25: 0, u35: 0, btts: 0, cN: 0, hc: 0, ac: 0, co85: 0, co95: 0 }; simLg.set(m.lg, ls); }
      const hK = `${m.lg}::${m.h}`, aK = `${m.lg}::${m.a}`;
      let hs = simTm.get(hK); if (!hs) { hs = { n: 0, w: 0, gf: 0, ga: 0, ts: 0, cn: 0, cw: 0, cf: 0, ca: 0, cts: 0 }; simTm.set(hK, hs); }
      let as = simTm.get(aK); if (!as) { as = { n: 0, w: 0, gf: 0, ga: 0, ts: 0, cn: 0, cw: 0, cf: 0, ca: 0, cts: 0 }; simTm.set(aK, as); }
      if (isEval && ls.n >= 150 && hs.n >= 10 && as.n >= 10) {
        const dH = Math.exp(-0.005 * Math.max(0, (m.ts - hs.ts) / 86400000));
        const dA = Math.exp(-0.005 * Math.max(0, (m.ts - as.ts) / 86400000));
        const wH = hs.w * dH, wA = as.w * dA;
        const hAtk = (hs.gf * dH + 14) / (wH + 14), hDef = (hs.ga * dH + 14) / (wH + 14);
        const aAtk = (as.gf * dA + 14) / (wA + 14), aDef = (as.ga * dA + 14) / (wA + 14);
        const avgH = ls.hg / ls.n, avgA = ls.ag / ls.n;
        const lam = clamp(avgH * Math.pow(hAtk, 0.85) * Math.pow(aDef, 0.85), 0.3, 4.5);
        const mu = clamp(avgA * Math.pow(aAtk, 0.85) * Math.pow(hDef, 0.85), 0.25, 4.0);
        const rho = cal.leagues[m.lg]?.goals?.dixonColesRho ?? -0.05;
        let pH = 0, pD = 0, pA = 0, pO15 = 0, pO25 = 0, pU25 = 0, pU35 = 0, pBtts = 0, pHO05 = 0, pHO15 = 0, pAO05 = 0, pAO15 = 0, pMG24 = 0, tot = 0;
        for (let h = 0; h <= 8; h++) for (let a = 0; a <= 8; a++) {
          const p = poissonProb(lam, h) * poissonProb(mu, a) * dixonColesTau(h, a, lam, mu, rho);
          tot += p;
          if (h > a) pH += p; else if (h === a) pD += p; else pA += p;
          if (h + a > 1.5) pO15 += p;
          if (h + a > 2.5) pO25 += p; else pU25 += p;
          if (h + a < 3.5) pU35 += p;
          if (h + a >= 2 && h + a <= 4) pMG24 += p;
          if (h >= 1 && a >= 1) pBtts += p;
          if (h > 0) pHO05 += p; if (h > 1) pHO15 += p; if (a > 0) pAO05 += p; if (a > 1) pAO15 += p;
        }
        const shrink = (p: number) => DixonColesV25Engine.sigmoid(0.95 * DixonColesV25Engine.logit(clamp(p / tot, 0.02, 0.98)));
        const bH = ls.hw / ls.n, bD = ls.dw / ls.n, bA = ls.aw / ls.n;
        const bO15 = ls.o15 / ls.n, bO25 = ls.o25 / ls.n, bU35 = ls.u35 / ls.n, bBtts = ls.btts / ls.n;
        const bHO05 = 1 - Math.exp(-avgH), bHO15 = 1 - Math.exp(-avgH) * (1 + avgH);
        const bAO05 = 1 - Math.exp(-avgA), bAO15 = 1 - Math.exp(-avgA) * (1 + avgA);
        const bMG24 = poissonProb(avgH + avgA, 2) + poissonProb(avgH + avgA, 3) + poissonProb(avgH + avgA, 4);
        const d1x2 = (m.oH && m.oD && m.oA && m.oH > 1 && m.oD > 1 && m.oA > 1) ? (() => { const s = 1 / m.oH + 1 / m.oD + 1 / m.oA; return [(1 / m.oH) / s, (1 / m.oD) / s, (1 / m.oA) / s]; })() : null;
        const dOU = (m.oO && m.oU && m.oO > 1 && m.oU > 1) ? (() => { const s = 1 / m.oO + 1 / m.oU; return [(1 / m.oO) / s, (1 / m.oU) / s]; })() : null;
        const raws: any[] = [
          { code: '1X2_HOME', fam: 'result', p: shrink(pH), base: bH, o: m.oH, dv: d1x2?.[0], y: m.hg > m.ag ? 1 : 0 },
          { code: '1X2_AWAY', fam: 'result', p: shrink(pA), base: bA, o: m.oA, dv: d1x2?.[2], y: m.ag > m.hg ? 1 : 0 },
          { code: 'DC_1X', fam: 'double_chance', p: shrink(pH + pD), base: bH + bD, o: null, dv: null, y: m.hg >= m.ag ? 1 : 0 },
          { code: 'DC_X2', fam: 'double_chance', p: shrink(pA + pD), base: bA + bD, o: null, dv: null, y: m.ag >= m.hg ? 1 : 0 },
          { code: 'TOTAL_GOALS_O15', fam: 'goals', p: shrink(pO15), base: bO15, o: null, dv: null, y: m.hg + m.ag > 1.5 ? 1 : 0 },
          { code: 'TOTAL_GOALS_O25', fam: 'goals', p: shrink(pO25), base: bO25, o: m.oO, dv: dOU?.[0], y: m.hg + m.ag > 2.5 ? 1 : 0 },
          { code: 'TOTAL_GOALS_U25', fam: 'goals', p: shrink(pU25), base: 1 - bO25, o: m.oU, dv: dOU?.[1], y: m.hg + m.ag < 2.5 ? 1 : 0 },
          { code: 'TOTAL_GOALS_U35', fam: 'goals', p: shrink(pU35), base: bU35, o: null, dv: null, y: m.hg + m.ag < 3.5 ? 1 : 0 },
          { code: 'TEAM_GOALS_HOME_O05', fam: 'team_goals', p: shrink(pHO05), base: bHO05, o: null, dv: null, y: m.hg > 0 ? 1 : 0 },
          { code: 'TEAM_GOALS_HOME_O15', fam: 'team_goals', p: shrink(pHO15), base: bHO15, o: null, dv: null, y: m.hg > 1 ? 1 : 0 },
          { code: 'TEAM_GOALS_AWAY_O05', fam: 'team_goals', p: shrink(pAO05), base: bAO05, o: null, dv: null, y: m.ag > 0 ? 1 : 0 },
          { code: 'TEAM_GOALS_AWAY_O15', fam: 'team_goals', p: shrink(pAO15), base: bAO15, o: null, dv: null, y: m.ag > 1 ? 1 : 0 },
          { code: 'BTTS_YES', fam: 'btts', p: shrink(pBtts), base: bBtts, o: null, dv: null, y: m.hg > 0 && m.ag > 0 ? 1 : 0 },
          { code: 'MULTI_GOALS_2_4', fam: 'multi_goals', p: shrink(pMG24), base: bMG24, o: null, dv: null, y: m.hg + m.ag >= 2 && m.hg + m.ag <= 4 ? 1 : 0, minP: 0.60 },
        ];
        if (m.hc !== null && m.ac !== null && ls.cN >= 100 && hs.cn >= 6 && as.cn >= 6) {
          const dHc = Math.exp(-0.005 * Math.max(0, (m.ts - hs.cts) / 86400000));
          const dAc = Math.exp(-0.005 * Math.max(0, (m.ts - as.cts) / 86400000));
          const hCF = (hs.cf * dHc + 8) / (hs.cw * dHc + 8), hCA = (hs.ca * dHc + 8) / (hs.cw * dHc + 8);
          const aCF = (as.cf * dAc + 8) / (as.cw * dAc + 8), aCA = (as.ca * dAc + 8) / (as.cw * dAc + 8);
          const expC = (ls.hc / ls.cN) * hCF * aCA + (ls.ac / ls.cN) * aCF * hCA;
          const cA = cal.leagues[m.lg]?.corners?.overdispersionAlpha ?? 0.085;
          raws.push({ code: 'CORNERS_O85', fam: 'corners', p: DixonColesV25Engine.sigmoid(0.95 * DixonColesV25Engine.logit(nbOver(expC, 8.5, cA))), base: ls.co85 / ls.cN, o: null, dv: null, y: m.hc + m.ac > 8.5 ? 1 : 0 });
          raws.push({ code: 'CORNERS_O95', fam: 'corners', p: DixonColesV25Engine.sigmoid(0.95 * DixonColesV25Engine.logit(nbOver(expC, 9.5, cA))), base: ls.co95 / ls.cN, o: null, dv: null, y: m.hc + m.ac > 9.5 ? 1 : 0 });
        }
        const cands: any[] = [];
        for (const r of raws) {
          if (r.p < (r.minP ?? 0.70) || r.p - r.base <= 0.02) continue;
          const ev = (r.o && r.o > 1 && r.dv) ? (r.p * r.o - 1) : null;
          if (r.o && (ev === null || ev <= 0 || r.p <= r.dv)) continue;
          const relLift = (r.p - r.base) / Math.max(0.10, r.base); // true multiplicative lift over league base rate
          const isHighBaseTrivial = r.base >= 0.72 && relLift < 0.25;
          const effLift = isHighBaseTrivial ? relLift * 0.5 : relLift;
          const bookBonus = ev && ev > 0 ? Math.min(0.60, ev * 1.5 + (r.p - r.dv) * 2.0) : 0;
          const newScore = effLift * r.p + bookBonus;
          cands.push({ ...r, ev, newScore });
        }
        const cOld = [...cands].sort((a, b) => {
          const ae = a.ev > 0 ? 1 : 0, be = b.ev > 0 ? 1 : 0;
          if (be !== ae) return be - ae;
          if (ae && be) return b.ev - a.ev;
          return b.p - a.p;
        });
        const cNew = [...cands].sort((a, b) => b.newScore - a.newScore);
        oldSlate.push({ lg: m.lg, best: cOld[0] || null, cands: cOld });
        newSlate.push({ lg: m.lg, best: cNew[0] || null, cands: cNew });
      }
      const cH = ls.n > 0 ? Math.max(0.6, ls.hg / ls.n) : 1.5, cA = ls.n > 0 ? Math.max(0.5, ls.ag / ls.n) : 1.2;
      const dH = hs.ts > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - hs.ts) / 86400000)) : 1;
      const dA = as.ts > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - as.ts) / 86400000)) : 1;
      hs.n++; hs.w = hs.w * dH + 1; hs.gf = hs.gf * dH + m.hg / cH; hs.ga = hs.ga * dH + m.ag / cA; hs.ts = m.ts;
      as.n++; as.w = as.w * dA + 1; as.gf = as.gf * dA + m.ag / cA; as.ga = as.ga * dA + m.hg / cH; as.ts = m.ts;
      ls.n++; ls.hg += m.hg; ls.ag += m.ag;
      if (m.hg > m.ag) ls.hw++; else if (m.hg === m.ag) ls.dw++; else ls.aw++;
      if (m.hg + m.ag > 1.5) ls.o15++; if (m.hg + m.ag > 2.5) ls.o25++; if (m.hg + m.ag < 3.5) ls.u35++;
      if (m.hg > 0 && m.ag > 0) ls.btts++;
      if (m.hc !== null && m.ac !== null) {
        const cCH = ls.cN > 0 ? Math.max(2, ls.hc / ls.cN) : 5.5, cCA = ls.cN > 0 ? Math.max(2, ls.ac / ls.cN) : 4.5;
        const dHc = hs.cts > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - hs.cts) / 86400000)) : 1;
        const dAc = as.cts > 0 ? Math.exp(-0.005 * Math.max(0, (m.ts - as.cts) / 86400000)) : 1;
        hs.cn++; hs.cw = hs.cw * dHc + 1; hs.cf = hs.cf * dHc + m.hc / cCH; hs.ca = hs.ca * dHc + m.ac / cCA; hs.cts = m.ts;
        as.cn++; as.cw = as.cw * dAc + 1; as.cf = as.cf * dAc + m.ac / cCA; as.ca = as.ca * dAc + m.hc / cCH; as.cts = m.ts;
        ls.cN++; ls.hc += m.hc; ls.ac += m.ac; if (m.hc + m.ac > 8.5) ls.co85++; if (m.hc + m.ac > 9.5) ls.co95++;
      }
    }
    if (isEval && newSlate.length > 0) {
      for (const s of oldSlate) { if (!s.best) continue; oldN++; oldH += s.best.y; oldB += brierBin(s.best.p, s.best.y); oldMix[s.best.code] = (oldMix[s.best.code] || 0) + 1; }
      const chosen = [...newSlate];
      for (let it = 0; it < 200; it++) {
        const active = chosen.filter((x) => x.best !== null);
        if (active.length <= 1) break;
        const cap = Math.max(1, Math.floor(active.length * 0.30));
        const mc: Record<string, number> = {}, lmc: Record<string, number> = {};
        for (const a of active) { mc[a.best.code] = (mc[a.best.code] || 0) + 1; const k = `${a.lg}::${a.best.code}`; lmc[k] = (lmc[k] || 0) + 1; }
        const bM = Object.entries(mc).find(([, c]) => c > cap)?.[0];
        const bLM = Object.entries(lmc).find(([, c]) => c > 2)?.[0];
        if (!bM && !bLM) break;
        const holders = active.filter((a) => bLM ? `${a.lg}::${a.best.code}` === bLM : a.best.code === bM).sort((a, b) => a.best.newScore - b.best.newScore);
        let sw = false;
        for (const h of holders) {
          const alt = h.cands.find((c: any) => c.code !== h.best.code && (mc[c.code] || 0) < cap && (lmc[`${h.lg}::${c.code}`] || 0) < 2);
          if (alt) { h.best = alt; sw = true; break; }
        }
        if (!sw && holders[0]) holders[0].best = null;
      }
      for (const s of chosen) { if (!s.best) continue; newN++; newH += s.best.y; newB += brierBin(s.best.p, s.best.y); newMix[s.best.code] = (newMix[s.best.code] || 0) + 1; }
    }
  }
  console.log(`TRUE-LIFT OLD: N=${oldN}, Hit=${((oldH/oldN)*100).toFixed(2)}%, Brier=${(oldB/oldN).toFixed(5)}`, oldMix);
  console.log(`TRUE-LIFT NEW: N=${newN}, Hit=${((newH/newN)*100).toFixed(2)}%, Brier=${(newB/newN).toFixed(5)}`, newMix);
}
main();
