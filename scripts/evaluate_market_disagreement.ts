/**
 * Evaluates model-versus-market disagreement (>= 5pp, >= 10pp gaps) on live
 * football-data.co.uk walk-forward data (5 seasons: 2122..2526, E0/E1/SP1/D1/I1/F1).
 * Uses strictly pre-match opening/main odds (B365/PS), NEVER closing odds (no leakage).
 * Also checks whether live CSV headers contain bookmaker odds for corners, cards, or BTTS.
 * Saves artifact to src/lib/prediction/marketDisagreementArtifact.json.
 */
import fs from 'node:fs';
import path from 'node:path';

const SEASONS = ['2122', '2223', '2324', '2425', '2526'];
const LEAGUES = ['E0', 'E1', 'SP1', 'D1', 'I1', 'F1'];

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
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

function num(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function poissonPmf(k: number, lam: number): number {
  let p = Math.exp(-lam);
  for (let i = 1; i <= k; i++) p *= lam / i;
  return p;
}

function devigTwo(o1: number | null, o2: number | null): [number, number] | null {
  if (!o1 || !o2 || o1 <= 1.01 || o2 <= 1.01) return null;
  const r1 = 1 / o1;
  const r2 = 1 / o2;
  const s = r1 + r2;
  return [r1 / s, r2 / s];
}

function devigThree(oH: number | null, oD: number | null, oA: number | null): [number, number, number] | null {
  if (!oH || !oD || !oA || oH <= 1.01 || oD <= 1.01 || oA <= 1.01) return null;
  const rH = 1 / oH;
  const rD = 1 / oD;
  const rA = 1 / oA;
  const s = rH + rD + rA;
  return [rH / s, rD / s, rA / s];
}

interface Obs {
  family: '1X2' | 'DC' | 'O25' | 'AH';
  pModel: number;
  pMarket: number;
  y: number;
}

function bootstrapMeanCi(vals: number[], iters = 300): [number, number] {
  if (vals.length === 0) return [0, 0];
  let seed = 42;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  const means: number[] = [];
  const n = vals.length;
  for (let b = 0; b < iters; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += vals[Math.floor(rnd() * n)];
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return [
    Number(means[Math.floor(iters * 0.025)].toFixed(4)),
    Number(means[Math.floor(iters * 0.975)].toFixed(4)),
  ];
}

function summarizeBucket(rows: Obs[]) {
  const n = rows.length;
  if (n === 0) {
    return { n: 0, avgModel: 0, avgMarket: 0, hitRate: 0, diffVsMarket: 0, diffCi: [0, 0] as [number, number], brierModel: 0, brierMarket: 0 };
  }
  const avgModel = rows.reduce((s, r) => s + r.pModel, 0) / n;
  const avgMarket = rows.reduce((s, r) => s + r.pMarket, 0) / n;
  const hitRate = rows.reduce((s, r) => s + r.y, 0) / n;
  const diffs = rows.map((r) => r.y - r.pMarket);
  const diffCi = bootstrapMeanCi(diffs);
  const brierModel = rows.reduce((s, r) => s + (r.pModel - r.y) ** 2, 0) / n;
  const brierMarket = rows.reduce((s, r) => s + (r.pMarket - r.y) ** 2, 0) / n;
  return {
    n,
    avgModel: Number(avgModel.toFixed(4)),
    avgMarket: Number(avgMarket.toFixed(4)),
    hitRate: Number(hitRate.toFixed(4)),
    diffVsMarket: Number((hitRate - avgMarket).toFixed(4)),
    diffCi,
    brierModel: Number(brierModel.toFixed(4)),
    brierMarket: Number(brierMarket.toFixed(4)),
  };
}

async function main() {
  const urls: { season: string; league: string; url: string }[] = [];
  for (const season of SEASONS) {
    for (const league of LEAGUES) {
      urls.push({ season, league, url: `https://www.football-data.co.uk/mmz4281/${season}/${league}.csv` });
    }
  }

  const allMatches: any[] = [];
  const sampleHeaders = new Set<string>();

  for (let i = 0; i < urls.length; i += 6) {
    const batch = urls.slice(i, i + 6);
    const texts = await Promise.all(
      batch.map(async (u) => {
        try {
          const res = await fetch(u.url, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) return { ...u, text: '' };
          return { ...u, text: await res.text() };
        } catch {
          return { ...u, text: '' };
        }
      })
    );
    for (const item of texts) {
      if (!item.text) continue;
      const lines = item.text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;
      const hdr = parseCsvLine(lines[0]);
      if (item.season === '2526' && item.league === 'E0') {
        hdr.forEach((h) => sampleHeaders.add(h));
      }
      const idx = (name: string) => hdr.indexOf(name);
      const iDate = idx('Date');
      const iHome = idx('HomeTeam');
      const iAway = idx('AwayTeam');
      const iFTHG = idx('FTHG');
      const iFTAG = idx('FTAG');
      // Pre-match main odds only (PSH/PSD/PSA or B365H/B365D/B365A), NEVER closing (PSCH/B365CH)
      const iPSH = idx('PSH');
      const iPSD = idx('PSD');
      const iPSA = idx('PSA');
      const iB365H = idx('B365H');
      const iB365D = idx('B365D');
      const iB365A = idx('B365A');
      const iPO25 = idx('P>2.5');
      const iPU25 = idx('P<2.5');
      const iBO25 = idx('B365>2.5');
      const iBU25 = idx('B365<2.5');
      const iAHh = idx('AHh');
      const iPAHH = idx('PAHH');
      const iPAHA = idx('PAHA');
      const iBAHH = idx('B365AHH');
      const iBAHA = idx('B365AHA');

      for (let r = 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r]);
        const hg = cols[iFTHG] !== '' && cols[iFTHG] != null ? Number(cols[iFTHG]) : NaN;
        const ag = cols[iFTAG] !== '' && cols[iFTAG] != null ? Number(cols[iFTAG]) : NaN;
        if (!Number.isFinite(hg) || !Number.isFinite(ag)) continue;
        const home = cols[iHome];
        const away = cols[iAway];
        if (!home || !away) continue;
        allMatches.push({
          league: item.league,
          season: item.season,
          date: parseDate(cols[iDate] ?? ''),
          home,
          away,
          hg,
          ag,
          oH: num(cols[iPSH]) ?? num(cols[iB365H]),
          oD: num(cols[iPSD]) ?? num(cols[iB365D]),
          oA: num(cols[iPSA]) ?? num(cols[iB365A]),
          oO25: num(cols[iPO25]) ?? num(cols[iBO25]),
          oU25: num(cols[iPU25]) ?? num(cols[iBU25]),
          ahh: cols[iAHh] !== '' && cols[iAHh] != null ? Number(cols[iAHh]) : null,
          oAHH: num(cols[iPAHH]) ?? num(cols[iBAHH]),
          oAHA: num(cols[iPAHA]) ?? num(cols[iBAHA]),
        });
      }
    }
  }

  allMatches.sort((a, b) => a.date.localeCompare(b.date));

  // Rolling EWM attack/defence Poisson rates strictly pre-match
  const teamStats = new Map<string, { gfH: number; gaH: number; nH: number; gfA: number; gaA: number; nA: number }>();
  const leagueStats = new Map<string, { gfH: number; gfA: number; n: number }>();
  const getTeam = (k: string) => {
    let s = teamStats.get(k);
    if (!s) {
      s = { gfH: 1.45, gaH: 1.15, nH: 0, gfA: 1.15, gaA: 1.45, nA: 0 };
      teamStats.set(k, s);
    }
    return s;
  };
  const getLeague = (l: string) => {
    let s = leagueStats.get(l);
    if (!s) {
      s = { gfH: 1.48, gfA: 1.18, n: 0 };
      leagueStats.set(l, s);
    }
    return s;
  };

  const obs: Obs[] = [];
  let processed = 0;

  for (const m of allMatches) {
    const hs = getTeam(`${m.league}::${m.home}`);
    const as = getTeam(`${m.league}::${m.away}`);
    const ls = getLeague(m.league);

    if (hs.nH >= 6 && as.nA >= 6 && ls.n >= 40) {
      const avgH = ls.gfH;
      const avgA = ls.gfA;
      const wH = Math.min(1, hs.nH / 16);
      const wA = Math.min(1, as.nA / 16);
      const hAtt = (1 - wH) + wH * (hs.gfH / avgH);
      const hDef = (1 - wH) + wH * (hs.gaH / avgA);
      const aAtt = (1 - wA) + wA * (as.gfA / avgA);
      const aDef = (1 - wA) + wA * (as.gaA / avgH);
      const lamH = Math.max(0.25, Math.min(4.2, avgH * hAtt * aDef));
      const lamA = Math.max(0.25, Math.min(4.2, avgA * aAtt * hDef));

      let pH = 0, pD = 0, pA = 0, pO25 = 0;
      for (let i = 0; i <= 8; i++) {
        const pi = poissonPmf(i, lamH);
        for (let j = 0; j <= 8; j++) {
          const pij = pi * poissonPmf(j, lamA);
          if (i > j) pH += pij;
          else if (i === j) pD += pij;
          else pA += pij;
          if (i + j >= 3) pO25 += pij;
        }
      }

      const m1x2 = devigThree(m.oH, m.oD, m.oA);
      if (m1x2) {
        obs.push({ family: '1X2', pModel: pH, pMarket: m1x2[0], y: m.hg > m.ag ? 1 : 0 });
        obs.push({ family: '1X2', pModel: pA, pMarket: m1x2[2], y: m.ag > m.hg ? 1 : 0 });
        obs.push({ family: 'DC', pModel: pH + pD, pMarket: m1x2[0] + m1x2[1], y: m.hg >= m.ag ? 1 : 0 });
        obs.push({ family: 'DC', pModel: pA + pD, pMarket: m1x2[2] + m1x2[1], y: m.ag >= m.hg ? 1 : 0 });
      }
      const mO25 = devigTwo(m.oO25, m.oU25);
      if (mO25) {
        obs.push({ family: 'O25', pModel: pO25, pMarket: mO25[0], y: m.hg + m.ag >= 3 ? 1 : 0 });
      }
      const mAH = devigTwo(m.oAHH, m.oAHA);
      if (mAH && m.ahh !== null && Number.isFinite(m.ahh)) {
        let pWin = 0, pPush = 0;
        for (let i = 0; i <= 8; i++) {
          const pi = poissonPmf(i, lamH);
          for (let j = 0; j <= 8; j++) {
            const diff = i - j + m.ahh;
            const pij = pi * poissonPmf(j, lamA);
            if (diff > 0.25) pWin += pij;
            else if (diff === 0.25) { pWin += 0.5 * pij; pPush += 0.5 * pij; }
            else if (diff === 0) pPush += pij;
            else if (diff === -0.25) pPush += 0.5 * pij;
          }
        }
        const pAhModel = pPush < 0.99 ? pWin / (1 - pPush) : 0.5;
        const actualDiff = m.hg - m.ag + m.ahh;
        if (actualDiff !== 0) {
          const yAh = actualDiff > 0.25 ? 1 : actualDiff === 0.25 ? 0.75 : actualDiff === -0.25 ? 0.25 : 0;
          obs.push({ family: 'AH', pModel: pAhModel, pMarket: mAH[0], y: yAh });
        }
      }
      processed++;
    }

    const alpha = 0.08;
    hs.gfH = hs.nH === 0 ? m.hg : (1 - alpha) * hs.gfH + alpha * m.hg;
    hs.gaH = hs.nH === 0 ? m.ag : (1 - alpha) * hs.gaH + alpha * m.ag;
    hs.nH++;
    as.gfA = as.nA === 0 ? m.ag : (1 - alpha) * as.gfA + alpha * m.ag;
    as.gaA = as.nA === 0 ? m.hg : (1 - alpha) * as.gaA + alpha * m.hg;
    as.nA++;
    const la = 0.005;
    ls.gfH = (1 - la) * ls.gfH + la * m.hg;
    ls.gfA = (1 - la) * ls.gfA + la * m.ag;
    ls.n++;
  }

  // Evaluate overall & per family for model - market >= +0.05, <= -0.05, and |gap| < 0.05
  const above5 = summarizeBucket(obs.filter((r) => r.pModel - r.pMarket >= 0.05));
  const below5 = summarizeBucket(obs.filter((r) => r.pModel - r.pMarket <= -0.05));
  const aligned = summarizeBucket(obs.filter((r) => Math.abs(r.pModel - r.pMarket) < 0.05));
  const above10 = summarizeBucket(obs.filter((r) => r.pModel - r.pMarket >= 0.10));
  const below10 = summarizeBucket(obs.filter((r) => r.pModel - r.pMarket <= -0.10));

  const perFamily: Record<string, any> = {};
  for (const fam of ['1X2', 'DC', 'O25', 'AH'] as const) {
    const fRows = obs.filter((r) => r.family === fam);
    perFamily[fam] = {
      all: summarizeBucket(fRows),
      modelAboveMarket5pp: summarizeBucket(fRows.filter((r) => r.pModel - r.pMarket >= 0.05)),
      modelBelowMarket5pp: summarizeBucket(fRows.filter((r) => r.pModel - r.pMarket <= -0.05)),
    };
  }

  // Does disagreement predict residual (y - pMarket) significantly in model's direction?
  const aboveHelps = above5.diffCi[0] > 0;
  const belowHelps = below5.diffCi[1] < 0;
  const gapIsPredictive = aboveHelps && belowHelps;

  // Check sample headers for non-main-market odds columns
  const nonMainOddsHeaders = Array.from(sampleHeaders).filter((h) =>
    /btts|gg|ng|corner|card|book|ht|1h|2h/i.test(h) && !/^(HTHG|HTAG|HTR|HC|AC|HY|AY|HR|AR)$/.test(h)
  );

  const artifact = {
    generatedAt: new Date().toISOString(),
    seasons: SEASONS,
    leagues: LEAGUES,
    totalMatchesLoaded: allMatches.length,
    evaluatedMatches: processed,
    totalMarketObservations: obs.length,
    thresholdPp: 5,
    overall: {
      modelAboveMarket5pp: above5,
      modelBelowMarket5pp: below5,
      alignedWithin5pp: aligned,
      modelAboveMarket10pp: above10,
      modelBelowMarket10pp: below10,
    },
    perFamily,
    gapIsPredictive,
    policy: gapIsPredictive ? 'adjust_with_stacker' : 'info_only_no_tier_change',
    provenStackerBeatsMarketFamilies: [] as string[],
    nonMainOddsHeadersInFootballDataCsv: nonMainOddsHeaders,
  };

  const outPath = path.join(process.cwd(), 'src/lib/prediction/marketDisagreementArtifact.json');
  fs.writeFileSync(outPath, JSON.stringify(artifact, null, 2));

  console.log(`Matches loaded=${allMatches.length}, evaluated=${processed}, market obs=${obs.length}`);
  console.log(`ALL >= +5pp: N=${above5.n} | model=${(above5.avgModel*100).toFixed(1)}% | mkt=${(above5.avgMarket*100).toFixed(1)}% | hit=${(above5.hitRate*100).toFixed(1)}% | diff=${(above5.diffVsMarket*100).toFixed(2)}pp CI=[${(above5.diffCi[0]*100).toFixed(2)}, ${(above5.diffCi[1]*100).toFixed(2)}] | Brier m=${above5.brierModel} mkt=${above5.brierMarket}`);
  console.log(`ALL <= -5pp: N=${below5.n} | model=${(below5.avgModel*100).toFixed(1)}% | mkt=${(below5.avgMarket*100).toFixed(1)}% | hit=${(below5.hitRate*100).toFixed(1)}% | diff=${(below5.diffVsMarket*100).toFixed(2)}pp CI=[${(below5.diffCi[0]*100).toFixed(2)}, ${(below5.diffCi[1]*100).toFixed(2)}] | Brier m=${below5.brierModel} mkt=${below5.brierMarket}`);
  console.log(`ALL >= +10pp: N=${above10.n} | mkt=${(above10.avgMarket*100).toFixed(1)}% | hit=${(above10.hitRate*100).toFixed(1)}% | diff=${(above10.diffVsMarket*100).toFixed(2)}pp CI=[${(above10.diffCi[0]*100).toFixed(2)}, ${(above10.diffCi[1]*100).toFixed(2)}]`);
  console.log(`ALL <= -10pp: N=${below10.n} | mkt=${(below10.avgMarket*100).toFixed(1)}% | hit=${(below10.hitRate*100).toFixed(1)}% | diff=${(below10.diffVsMarket*100).toFixed(2)}pp CI=[${(below10.diffCi[0]*100).toFixed(2)}, ${(below10.diffCi[1]*100).toFixed(2)}]`);
  console.log(`gapIsPredictive=${gapIsPredictive} => policy=${artifact.policy}`);
  console.log(`Non-main odds headers in football-data.co.uk 2526 E0:`, nonMainOddsHeaders);
  for (const fam of ['1X2', 'DC', 'O25', 'AH'] as const) {
    const a = perFamily[fam].all;
    const hi = perFamily[fam].modelAboveMarket5pp;
    const lo = perFamily[fam].modelBelowMarket5pp;
    console.log(`  ${fam}: all N=${a.n} Brier(m=${a.brierModel} vs mkt=${a.brierMarket}) | +5pp N=${hi.n} hit=${(hi.hitRate*100).toFixed(1)}% vs mkt=${(hi.avgMarket*100).toFixed(1)}% | -5pp N=${lo.n} hit=${(lo.hitRate*100).toFixed(1)}% vs mkt=${(lo.avgMarket*100).toFixed(1)}%`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
