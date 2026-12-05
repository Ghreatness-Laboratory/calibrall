import fs from 'fs';

// Reuse quick CSV parser to run targeted subtests on cards shrinkage, ref shrinkage, standings split, data-rivalry threshold, and live 2026-12-05 slate
const LEAGUES = [
  { code: 'E0', hasRef: true }, { code: 'E1', hasRef: true }, { code: 'E2', hasRef: true }, { code: 'SC0', hasRef: true },
  { code: 'D1', hasRef: false }, { code: 'D2', hasRef: false }, { code: 'SP1', hasRef: false }, { code: 'SP2', hasRef: false },
  { code: 'I1', hasRef: false }, { code: 'I2', hasRef: false }, { code: 'F1', hasRef: false }, { code: 'F2', hasRef: false },
  { code: 'N1', hasRef: false }, { code: 'P1', hasRef: false }, { code: 'B1', hasRef: false }, { code: 'T1', hasRef: false },
];
const SEASONS = ['1819', '1920', '2021', '2122', '2223', '2324', '2425', '2526', '2627'];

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
function parseDate(d: string): number {
  const p = d.split('/');
  if (p.length !== 3) return NaN;
  let y = Number(p[2]); if (y < 100) y += 2000;
  return Date.UTC(y, Number(p[1]) - 1, Number(p[0]));
}
function num(v?: string): number | null { if (!v) return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)); }
function logGamma(z: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let x = z, y = z, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
function negBinOver(mean: number, line: number, alpha: number): number {
  let under = 0;
  for (let k = 0; k <= Math.floor(line); k++) {
    const r = 1 / alpha, p = r / (r + mean);
    under += Math.exp(logGamma(k + r) - logGamma(k + 1) - logGamma(r) + r * Math.log(p) + k * Math.log(1 - p));
  }
  return clamp(1 - under, 0.015, 0.985);
}
function brier(p: number, y: number) { return (p - y) * (p - y); }
function ll(p: number, y: number) { const c = clamp(p, 1e-6, 1 - 1e-6); return -(y * Math.log(c) + (1 - y) * Math.log(1 - c)); }
function evalCI(arr: Array<{ b: number; m: number; y: number }>, iters = 400) {
  const n = arr.length;
  if (n < 30) return { n, dB: 0, ciBL: -1, dL: 0, ciLL: -1, pass: false };
  const bd = new Float64Array(n), ld = new Float64Array(n);
  let sb = 0, sl = 0;
  for (let i = 0; i < n; i++) {
    bd[i] = brier(arr[i].b, arr[i].y) - brier(arr[i].m, arr[i].y);
    ld[i] = ll(arr[i].b, arr[i].y) - ll(arr[i].m, arr[i].y);
    sb += bd[i]; sl += ld[i];
  }
  let seed = 777;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const bs: number[] = [], ls: number[] = [];
  for (let it = 0; it < iters; it++) {
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) { const k = Math.floor(rand() * n); s1 += bd[k]; s2 += ld[k]; }
    bs.push(s1 / n); ls.push(s2 / n);
  }
  bs.sort((a, b) => a - b); ls.sort((a, b) => a - b);
  const dB = sb / n, dL = sl / n, ciBL = bs[Math.floor(iters * 0.025)], ciLL = ls[Math.floor(iters * 0.025)];
  return { n, dB, ciBL, dL, ciLL, pass: dB > 0 && dL > 0 && ciBL > 0 && ciLL > 0 };
}

async function run() {
  const rows: any[] = [];
  const tasks: Array<{ code: string; hasRef: boolean; season: string }> = [];
  for (const l of LEAGUES) for (const s of SEASONS) tasks.push({ ...l, season: s });
  let ti = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (ti < tasks.length) {
      const t = tasks[ti++];
      try {
        const res = await fetch(`https://www.football-data.co.uk/mmz4281/${t.season}/${t.code}.csv`);
        if (!res.ok) continue;
        const lines = (await res.text()).split(/\r?\n/).filter(Boolean);
        if (lines.length < 2) continue;
        const h = parseCsvLine(lines[0]).map(x => x.replace(/^\uFEFF/, ''));
        const iD = h.indexOf('Date'), iH = h.indexOf('HomeTeam'), iA = h.indexOf('AwayTeam');
        const iHg = h.indexOf('FTHG'), iAg = h.indexOf('FTAG'), iHy = h.indexOf('HY'), iAy = h.indexOf('AY'), iHr = h.indexOf('HR'), iAr = h.indexOf('AR'), iRef = h.indexOf('Referee');
        if (iD < 0 || iHy < 0 || iAy < 0) continue;
        for (let r = 1; r < lines.length; r++) {
          const c = parseCsvLine(lines[r]);
          const ts = parseDate(c[iD] || ''), hg = num(c[iHg]), ag = num(c[iAg]), hy = num(c[iHy]), ay = num(c[iAy]);
          if (!Number.isFinite(ts) || hg === null || ag === null || hy === null || ay === null) continue;
          rows.push({
            lg: t.code, hasRef: t.hasRef, season: t.season, ts, home: c[iH], away: c[iA],
            hg, ag, hc: hy + (num(c[iHr]) ?? 0), ac: ay + (num(c[iAr]) ?? 0),
            ref: iRef >= 0 ? (c[iRef] || '').trim() : '',
          });
        }
      } catch {}
    }
  }));
  rows.sort((a, b) => a.ts - b.ts);
  const EVAL_START = Date.UTC(2020, 7, 1), MS_DAY = 86400000;

  const lgEW = new Map<string, { n: number; c: number; hc: number; ac: number; c2: number }>();
  const teamC = new Map<string, Array<{ ts: number; cf: number; ca: number; lgC: number }>>();
  const refRatios = new Map<string, Array<{ ts: number; ratio: number }>>(); // ratio = matchCards / lgEWMA
  const pairC = new Map<string, Array<{ ts: number; tot: number; lgC: number }>>();
  const tbls = new Map<string, Map<string, { mp: number; pts: number; gd: number; gf: number }>>();

  const resMap: Record<string, Array<{ b: number; m: number; y: number }>> = {};
  const add = (k: string, b: number, m: number, y: number) => { (resMap[k] ||= []).push({ b, m, y }); };

  let i = 0;
  while (i < rows.length) {
    const dayTs = rows[i].ts;
    let j = i;
    while (j < rows.length && rows[j].ts === dayTs) j++;
    for (let k = i; k < j; k++) {
      const r = rows[k];
      const lg = lgEW.get(r.lg);
      if (r.ts < EVAL_START || !lg || lg.n < 50) continue;
      const hRows = teamC.get(`${r.lg}|${r.home}`) || [];
      const aRows = teamC.get(`${r.lg}|${r.away}`) || [];
      if (hRows.length < 10 || aRows.length < 10) continue;

      const calcR = (arr: typeof hRows, K: number) => {
        let ws = 0, wf = 0, wa = 0, n = 0;
        for (let z = arr.length - 1; z >= 0; z--) {
          if (arr[z].ts < r.ts - 730 * MS_DAY) break;
          const w = Math.exp(-0.004 * ((r.ts - arr[z].ts) / MS_DAY));
          const b = Math.max(0.8, arr[z].lgC / 2);
          ws += w; wf += (arr[z].cf / b) * w; wa += (arr[z].ca / b) * w; n++;
        }
        const f = ws > 0 ? clamp(((n * (wf / ws)) + K) / (n + K), 0.60, 1.60) : 1.0;
        const a = ws > 0 ? clamp(((n * (wa / ws)) + K) / (n + K), 0.60, 1.60) : 1.0;
        return { f, a };
      };

      const lgC = lg.c;
      const hShare = lg.hc / Math.max(0.5, lg.hc + lg.ac);
      const varC = Math.max(lgC + 0.3, lg.c2 - lgC * lgC);
      const alpha = clamp((varC - lgC) / (lgC * lgC), 0.015, 0.14);
      const tot = r.hc + r.ac;
      const y35 = tot >= 4 ? 1 : 0, y45 = tot >= 5 ? 1 : 0;
      const b35 = negBinOver(lgC, 3.5, alpha), b45 = negBinOver(lgC, 4.5, alpha);

      // Test Team Card Shrinkage K = 10, 16, 22
      let mTeamK16 = lgC;
      for (const K of [10, 16, 22]) {
        const hR = calcR(hRows, K), aR = calcR(aRows, K);
        const mTot = lgC * hShare * hR.f * aR.a + lgC * (1 - hShare) * aR.f * hR.a;
        if (K === 16) mTeamK16 = mTot;
        add(`TEAM_OWN_CONC_K${K}:O35`, b35, negBinOver(mTot, 3.5, alpha), y35);
        add(`TEAM_OWN_CONC_K${K}:O45`, b45, negBinOver(mTot, 4.5, alpha), y45);
      }

      // Test Referee (normalized ratio!) with K_REF = 5, 15, 25 on UK matches where ref n >= 3
      let refMult15 = 1.0;
      if (r.hasRef && r.ref) {
        const rArr = refRatios.get(r.ref.toLowerCase()) || [];
        let ws = 0, wRat = 0, rn = 0;
        for (let z = rArr.length - 1; z >= 0; z--) {
          const w = Math.exp(-0.005 * ((r.ts - rArr[z].ts) / MS_DAY));
          ws += w; wRat += rArr[z].ratio * w; rn++;
        }
        if (rn >= 3 && ws > 0) {
          const rawRat = wRat / ws;
          for (const KR of [5, 15, 25]) {
            const mult = clamp((rn * rawRat + KR * 1.0) / (rn + KR), 0.75, 1.30);
            if (KR === 15) refMult15 = mult;
            add(`UK_REF_NORM_K${KR}_VS_C0:O45`, b45, negBinOver(lgC * mult, 4.5, alpha), y45);
            add(`UK_REF_NORM_K${KR}_OVER_TEAMS:O45`, negBinOver(mTeamK16, 4.5, alpha), negBinOver(mTeamK16 * mult, 4.5, alpha), y45);
            add(`UK_REF_NORM_K${KR}_OVER_TEAMS:O35`, negBinOver(mTeamK16, 3.5, alpha), negBinOver(mTeamK16 * mult, 3.5, alpha), y35);
          }
        }
      }

      const base12 = mTeamK16 * refMult15;
      const p35Base = negBinOver(base12, 3.5, alpha), p45Base = negBinOver(base12, 4.5, alpha);

      // Standings sub-tests separately: posGap vs stakes
      const tbl = tbls.get(`${r.lg}|${r.season}`);
      if (tbl && tbl.size >= 8) {
        const list = Array.from(tbl.entries()).map(([tm, s]) => ({ tm, ...s })).sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
        const hi = list.findIndex(x => x.tm === r.home), ai = list.findIndex(x => x.tm === r.away);
        if (hi >= 0 && ai >= 0 && list[hi].mp >= 5 && list[ai].mp >= 5) {
          const totT = list.length;
          const prog = (list.reduce((s, x) => s + x.mp, 0) / totT) / ((totT - 1) * 2);
          const posGap = Math.abs(hi - ai);
          const closeRivals = posGap <= 2 && ((hi < 6 && ai < 6) || (hi >= totT - 6 && ai >= totT - 6));
          const mPos = closeRivals ? 1.04 : posGap >= 10 ? 0.96 : 1.0;
          add('SUB_POS_GAP:O35', p35Base, negBinOver(base12 * mPos, 3.5, alpha), y35);
          add('SUB_POS_GAP:O45', p45Base, negBinOver(base12 * mPos, 4.5, alpha), y45);

          const lead = list[0].pts, top4 = list[Math.min(3, totT - 1)].pts, rel = list[Math.max(0, totT - 3)].pts;
          const hStk = prog >= 0.65 && (lead - list[hi].pts <= 9 || Math.abs(list[hi].pts - top4) <= 6 || Math.abs(list[hi].pts - rel) <= 6);
          const aStk = prog >= 0.65 && (lead - list[ai].pts <= 9 || Math.abs(list[ai].pts - top4) <= 6 || Math.abs(list[ai].pts - rel) <= 6);
          const dead = prog >= 0.70 && !hStk && !aStk && (lead - list[hi].pts > 15 && list[hi].pts - rel > 10) && (lead - list[ai].pts > 15 && list[ai].pts - rel > 10);
          const mStk = (hStk && aStk) ? 1.04 : dead ? 0.93 : 1.0;
          add('SUB_STAKES_MOTIV:O35', p35Base, negBinOver(base12 * mStk, 3.5, alpha), y35);
          add('SUB_STAKES_MOTIV:O45', p45Base, negBinOver(base12 * mStk, 4.5, alpha), y45);
        }
      }

      // Data-derived rivalry thresholds: N>=3 with excess >= +0.75 or +1.00 or +1.25
      const pk = `${r.lg}|${[r.home, r.away].sort().join('|')}`;
      const pArr = (pairC.get(pk) || []).filter(x => x.ts < r.ts && x.ts >= r.ts - 8 * 365 * MS_DAY).slice(-8);
      if (pArr.length >= 3) {
        const avgEx = pArr.reduce((s, x) => s + (x.tot - x.lgC), 0) / pArr.length;
        for (const thr of [0.75, 1.00, 1.25]) {
          const mRiv = avgEx >= thr ? 1.06 : 1.0;
          add(`DATA_RIV_EX_${thr}:O35`, p35Base, negBinOver(base12 * mRiv, 3.5, alpha), y35);
          add(`DATA_RIV_EX_${thr}:O45`, p45Base, negBinOver(base12 * mRiv, 4.5, alpha), y45);
        }
      } else {
        for (const thr of [0.75, 1.00, 1.25]) {
          add(`DATA_RIV_EX_${thr}:O35`, p35Base, p35Base, y35);
          add(`DATA_RIV_EX_${thr}:O45`, p45Base, p45Base, y45);
        }
      }
    }

    for (let k = i; k < j; k++) {
      const r = rows[k];
      let lg = lgEW.get(r.lg);
      if (!lg) { lg = { n: 0, c: 4.1, hc: 1.95, ac: 2.15, c2: 20 }; lgEW.set(r.lg, lg); }
      const preLgC = lg.n >= 15 ? lg.c : 4.1;
      const tot = r.hc + r.ac;
      (teamC.get(`${r.lg}|${r.home}`) || (teamC.set(`${r.lg}|${r.home}`, []), teamC.get(`${r.lg}|${r.home}`)!)).push({ ts: r.ts, cf: r.hc, ca: r.ac, lgC: preLgC });
      (teamC.get(`${r.lg}|${r.away}`) || (teamC.set(`${r.lg}|${r.away}`, []), teamC.get(`${r.lg}|${r.away}`)!)).push({ ts: r.ts, cf: r.ac, ca: r.hc, lgC: preLgC });
      if (r.hasRef && r.ref) {
        const rk = r.ref.toLowerCase();
        (refRatios.get(rk) || (refRatios.set(rk, []), refRatios.get(rk)!)).push({ ts: r.ts, ratio: tot / Math.max(1.5, preLgC) });
      }
      const pk = `${r.lg}|${[r.home, r.away].sort().join('|')}`;
      (pairC.get(pk) || (pairC.set(pk, []), pairC.get(pk)!)).push({ ts: r.ts, tot, lgC: preLgC });

      const sk = `${r.lg}|${r.season}`;
      let tbl = tbls.get(sk);
      if (!tbl) { tbl = new Map(); tbls.set(sk, tbl); }
      const u = (tm: string, gf: number, ga: number) => {
        let e = tbl!.get(tm);
        if (!e) { e = { mp: 0, pts: 0, gd: 0, gf: 0 }; tbl!.set(tm, e); }
        e.mp++; e.pts += gf > ga ? 3 : gf === ga ? 1 : 0; e.gd += gf - ga; e.gf += gf;
      };
      u(r.home, r.hg, r.ag); u(r.away, r.ag, r.hg);

      const alpha = lg.n < 40 ? 1 / (lg.n + 1) : 0.01;
      lg.n++;
      lg.c = (1 - alpha) * lg.c + alpha * tot;
      lg.hc = (1 - alpha) * lg.hc + alpha * r.hc;
      lg.ac = (1 - alpha) * lg.ac + alpha * r.ac;
      lg.c2 = (1 - alpha) * lg.c2 + alpha * tot * tot;
    }
    i = j;
  }

  for (const [k, v] of Object.entries(resMap)) {
    const r = evalCI(v);
    console.log(`${k.padEnd(38)} N=${String(r.n).padStart(5)} | dBrier=${r.dB >= 0 ? '+' : ''}${r.dB.toFixed(5)} (CIlo ${r.ciBL.toFixed(5)}) | dLL=${r.dL >= 0 ? '+' : ''}${r.dL.toFixed(5)} (CIlo ${r.ciLL.toFixed(5)}) | ${r.pass ? 'PASS' : 'FAIL'}`);
  }
}
run();
