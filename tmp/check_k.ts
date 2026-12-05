import https from 'node:https';
import { poissonProb, negBinomialProb, dixonColesTau } from '../src/lib/prediction/math';

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.text() : null;
  } catch { return null; }
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const brierBin = (p: number, y: number) => (p - y) ** 2;
const llBin = (p: number, y: number) => -(y * Math.log(clamp(p, 0.001, 0.999)) + (1 - y) * Math.log(1 - clamp(p, 0.001, 0.999)));
const brier1x2 = (ph: number, pd: number, pa: number, r: number) => (((r === 0 ? 1 : 0) - ph) ** 2 + ((r === 1 ? 1 : 0) - pd) ** 2 + ((r === 2 ? 1 : 0) - pa) ** 2) / 3;
const ll1x2 = (ph: number, pd: number, pa: number, r: number) => -Math.log(clamp(r === 0 ? ph : r === 1 ? pd : pa, 0.001, 0.999));

function grid(l: number, m: number) {
  let ph = 0, pd = 0, pa = 0, po25 = 0, ph15 = 0, pa05 = 0, t = 0;
  for (let h = 0; h <= 8; h++) for (let a = 0; a <= 8; a++) {
    const p = poissonProb(l, h) * poissonProb(m, a) * dixonColesTau(h, a, l, m, -0.05);
    t += p;
    if (h > a) ph += p; else if (h === a) pd += p; else pa += p;
    if (h + a > 2.5) po25 += p;
    if (h > 1.5) ph15 += p;
    if (a > 0.5) pa05 += p;
  }
  return { ph: ph / t, pd: pd / t, pa: pa / t, po25: po25 / t, ph15: ph15 / t, pa05: pa05 / t };
}

async function main() {
  const seasons = ['1819', '1920', '2021', '2122', '2223', '2324', '2425', '2526'];
  const leagues = ['E0', 'D1', 'SP1', 'I1', 'F1'];
  const matches: Array<{ ts: number; lg: string; h: string; a: string; hg: number; ag: number; hc: number | null; ac: number | null; hk: number | null; ak: number | null }> = [];
  for (const lg of leagues) {
    const res = await Promise.all(seasons.map((s) => fetchText(`https://www.football-data.co.uk/mmz4281/${s}/${lg}.csv`)));
    for (const txt of res) {
      if (!txt) continue;
      const lines = txt.split(/\r?\n/).filter(Boolean);
      const hdr = lines[0].split(',').map((x) => x.trim().replace(/^\uFEFF/, ''));
      const iD = hdr.indexOf('Date'), iH = hdr.indexOf('HomeTeam'), iA = hdr.indexOf('AwayTeam'), iHG = hdr.indexOf('FTHG'), iAG = hdr.indexOf('FTAG');
      const iHC = hdr.indexOf('HC'), iAC = hdr.indexOf('AC'), iHY = hdr.indexOf('HY'), iAY = hdr.indexOf('AY');
      for (let i = 1; i < lines.length; i++) {
        const c = lines[i].split(',');
        const ps = (c[iD] || '').split('/');
        if (ps.length !== 3) continue;
        let y = parseInt(ps[2], 10); if (y < 100) y += 2000;
        const ts = Date.UTC(y, parseInt(ps[1], 10) - 1, parseInt(ps[0], 10));
        const hg = Number(c[iHG]), ag = Number(c[iAG]);
        if (!c[iH] || !c[iA] || !Number.isFinite(hg) || !Number.isFinite(ag)) continue;
        matches.push({
          ts, lg, h: c[iH].trim(), a: c[iA].trim(), hg, ag,
          hc: iHC >= 0 && c[iHC] ? Number(c[iHC]) : null,
          ac: iAC >= 0 && c[iAC] ? Number(c[iAC]) : null,
          hk: iHY >= 0 && c[iHY] ? Number(c[iHY]) : null,
          ak: iAY >= 0 && c[iAY] ? Number(c[iAY]) : null,
        });
      }
    }
  }
  matches.sort((a, b) => a.ts - b.ts);
  const DECAY = 0.005;
  for (const K_VEN of [16, 28, 40]) {
    const lgSt = new Map<string, { n: number; hg: number; ag: number }>();
    const tmSt = new Map<string, { w: number; gf: number; ga: number; ts: number; hw: number; hgf: number; hga: number; hts: number; aw: number; agf: number; aga: number; ats: number; hn: number; an: number; alln: number }>();
    const getT = (k: string) => { let v = tmSt.get(k); if (!v) { v = { w: 0, gf: 0, ga: 0, ts: 0, hw: 0, hgf: 0, hga: 0, hts: 0, aw: 0, agf: 0, aga: 0, ats: 0, hn: 0, an: 0, alln: 0 }; tmSt.set(k, v); } return v; };
    let n = 0, b1_1x2 = 0, b2_1x2 = 0, b1_o25 = 0, b2_o25 = 0, b1_h15 = 0, b2_h15 = 0, b1_a05 = 0, b2_a05 = 0;
    for (const m of matches) {
      let ls = lgSt.get(m.lg); if (!ls) { ls = { n: 0, hg: 0, ag: 0 }; lgSt.set(m.lg, ls); }
      const hs = getT(`${m.lg}::${m.h}`), as = getT(`${m.lg}::${m.a}`);
      if (ls.n >= 150 && hs.hn >= 6 && as.an >= 6 && hs.alln >= 12 && as.alln >= 12) {
        const dec = (t: number) => t > 0 ? Math.exp(-DECAY * Math.max(0, (m.ts - t) / 86400000)) : 1;
        const lh = ls.hg / ls.n, la = ls.ag / ls.n;
        const hW = hs.w * dec(hs.ts), aW = as.w * dec(as.ts);
        const hPA = ((hs.gf * dec(hs.ts)) + 14) / (hW + 14), hPD = ((hs.ga * dec(hs.ts)) + 14) / (hW + 14);
        const aPA = ((as.gf * dec(as.ts)) + 14) / (aW + 14), aPD = ((as.ga * dec(as.ts)) + 14) / (aW + 14);
        const g1 = grid(clamp(lh * Math.pow(hPA, 0.85) * Math.pow(aPD, 0.85), 0.3, 4.5), clamp(la * Math.pow(aPA, 0.85) * Math.pow(hPD, 0.85), 0.25, 4.0));

        const hvW = hs.hw * dec(hs.hts), avW = as.aw * dec(as.ats);
        const hVA = ((hs.hgf * dec(hs.hts)) + K_VEN * hPA) / (hvW + K_VEN);
        const hVD = ((hs.hga * dec(hs.hts)) + K_VEN * hPD) / (hvW + K_VEN);
        const aVA = ((as.agf * dec(as.ats)) + K_VEN * aPA) / (avW + K_VEN);
        const aVD = ((as.aga * dec(as.ats)) + K_VEN * aPD) / (avW + K_VEN);
        const g2 = grid(clamp(lh * Math.pow(hVA, 0.85) * Math.pow(aVD, 0.85), 0.3, 4.5), clamp(la * Math.pow(aVA, 0.85) * Math.pow(hVD, 0.85), 0.25, 4.0));

        const yR = m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2;
        b1_1x2 += brier1x2(g1.ph, g1.pd, g1.pa, yR); b2_1x2 += brier1x2(g2.ph, g2.pd, g2.pa, yR);
        b1_o25 += brierBin(g1.po25, m.hg + m.ag > 2.5 ? 1 : 0); b2_o25 += brierBin(g2.po25, m.hg + m.ag > 2.5 ? 1 : 0);
        b1_h15 += brierBin(g1.ph15, m.hg > 1.5 ? 1 : 0); b2_h15 += brierBin(g2.ph15, m.hg > 1.5 ? 1 : 0);
        b1_a05 += brierBin(g1.pa05, m.ag > 0.5 ? 1 : 0); b2_a05 += brierBin(g2.pa05, m.ag > 0.5 ? 1 : 0);
        n++;
      }
      const ch = ls.n > 0 ? Math.max(0.6, ls.hg / ls.n) : 1.5, ca = ls.n > 0 ? Math.max(0.5, ls.ag / ls.n) : 1.2;
      const dH = hs.ts > 0 ? Math.exp(-DECAY * Math.max(0, (m.ts - hs.ts) / 86400000)) : 1;
      const dA = as.ts > 0 ? Math.exp(-DECAY * Math.max(0, (m.ts - as.ts) / 86400000)) : 1;
      const dHV = hs.hts > 0 ? Math.exp(-DECAY * Math.max(0, (m.ts - hs.hts) / 86400000)) : 1;
      const dAV = as.ats > 0 ? Math.exp(-DECAY * Math.max(0, (m.ts - as.ats) / 86400000)) : 1;
      hs.alln++; hs.hn++; hs.w = hs.w * dH + 1; hs.gf = hs.gf * dH + m.hg / ch; hs.ga = hs.ga * dH + m.ag / ca; hs.ts = m.ts;
      hs.hw = hs.hw * dHV + 1; hs.hgf = hs.hgf * dHV + m.hg / ch; hs.hga = hs.hga * dHV + m.ag / ca; hs.hts = m.ts;
      as.alln++; as.an++; as.w = as.w * dA + 1; as.gf = as.gf * dA + m.ag / ca; as.ga = as.ga * dA + m.hg / ch; as.ts = m.ts;
      as.aw = as.aw * dAV + 1; as.agf = as.agf * dAV + m.ag / ca; as.aga = as.aga * dAV + m.hg / ch; as.ats = m.ts;
      ls.n++; ls.hg += m.hg; ls.ag += m.ag;
    }
    console.log(`K_VEN=${K_VEN} N=${n}: dB_1x2=${((b1_1x2 - b2_1x2)/n).toFixed(6)} dB_o25=${((b1_o25 - b2_o25)/n).toFixed(6)} dB_h15=${((b1_h15 - b2_h15)/n).toFixed(6)} dB_a05=${((b1_a05 - b2_a05)/n).toFixed(6)}`);
  }
}
main();
