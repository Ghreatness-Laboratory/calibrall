import { parse } from 'csv-parse/sync';
import {
  generateScorelineDistribution,
  generateHalfByHalfGoalDistribution,
  calculateCardProbabilities,
} from '../src/lib/prediction/math';
import { computeBootstrapBSSConfidenceInterval } from '../src/lib/prediction/marketGating';

interface RawMatch {
  league: string;
  season: string;
  date: string;
  home: string;
  away: string;
  fthg: number;
  ftag: number;
  hthg: number;
  htag: number;
  referee: string;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
}

const LEAGUES = ['E0', 'E1', 'SP1', 'D1', 'I1', 'F1'];
const SEASONS = ['2324', '2425', '2526'];

function parseNum(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function fetchLeagueSeason(league: string, season: string): Promise<RawMatch[]> {
  const url = `https://www.football-data.co.uk/mmz4281/${season}/${league}.csv`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) return [];
  const text = await res.text();
  if (!text.includes('FTHG')) return [];
  const rows = parse(text, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    bom: true,
  }) as Record<string, string>[];

  const out: RawMatch[] = [];
  for (const r of rows) {
    const fthg = parseNum(r.FTHG);
    const ftag = parseNum(r.FTAG);
    const hthg = parseNum(r.HTHG);
    const htag = parseNum(r.HTAG);
    if (fthg === null || ftag === null || hthg === null || htag === null) continue;
    if (!r.HomeTeam || !r.AwayTeam) continue;
    out.push({
      league,
      season,
      date: r.Date || '',
      home: r.HomeTeam.trim(),
      away: r.AwayTeam.trim(),
      fthg,
      ftag,
      hthg,
      htag,
      referee: (r.Referee || '').trim(),
      hy: parseNum(r.HY),
      ay: parseNum(r.AY),
      hr: parseNum(r.HR),
      ar: parseNum(r.AR),
    });
  }
  return out;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

type EvalPair = { modelProb: number; baselineProb: number; outcome: boolean };

function summarize(name: string, pairs: EvalPair[]) {
  const n = pairs.length;
  if (n === 0) return { name, n: 0 };
  const baseRate = pairs.reduce((s, p) => s + (p.outcome ? 1 : 0), 0) / n;
  let brierM = 0;
  let brierB = 0;
  let llM = 0;
  for (const p of pairs) {
    const y = p.outcome ? 1 : 0;
    const mp = Math.min(0.995, Math.max(0.005, p.modelProb));
    brierM += (mp - y) ** 2;
    brierB += (p.baselineProb - y) ** 2;
    llM += -(y * Math.log(mp) + (1 - y) * Math.log(1 - mp));
  }
  brierM /= n;
  brierB /= n;
  llM /= n;
  const bss = brierB > 0 ? 1 - brierM / brierB : 0;
  const ci = computeBootstrapBSSConfidenceInterval(pairs, 400);
  const promoted = n >= 30 && bss > 0 && ci.ciLower > 0;

  const buckets: { label: string; n: number; pred: number; actual: number }[] = [];
  const edges = [0, 0.25, 0.4, 0.55, 0.7, 0.85, 1.01];
  for (let i = 0; i < edges.length - 1; i++) {
    const sub = pairs.filter((p) => p.modelProb >= edges[i] && p.modelProb < edges[i + 1]);
    if (sub.length >= 15) {
      buckets.push({
        label: `${Math.round(edges[i] * 100)}-${Math.round(Math.min(1, edges[i + 1]) * 100)}%`,
        n: sub.length,
        pred: Number(((sub.reduce((s, p) => s + p.modelProb, 0) / sub.length) * 100).toFixed(1)),
        actual: Number(((sub.reduce((s, p) => s + (p.outcome ? 1 : 0), 0) / sub.length) * 100).toFixed(1)),
      });
    }
  }
  return { name, n, baseRate, brierM, brierB, bss, ciLower: ci.ciLower, ciUpper: ci.ciUpper, llM, promoted, buckets };
}

async function main() {
  const allMatches: RawMatch[] = [];
  for (const league of LEAGUES) {
    for (const season of SEASONS) {
      const rows = await fetchLeagueSeason(league, season);
      allMatches.push(...rows);
    }
  }
  console.log(`Loaded ${allMatches.length} real matches from football-data.co.uk (${LEAGUES.join(',')}, seasons ${SEASONS.join(',')})`);

  const t1All: number[] = [];
  const t2All: number[] = [];
  const leagueShares: Record<string, { h1: number; tot: number; n: number; cO25: number; cO35: number; cN: number }> = {};

  const markets = [
    'COMBO_BTTS_YES_O25',
    'COMBO_BTTS_NO_U25',
    'FH_GOALS_O05',
    'FH_GOALS_O15',
    'HSH_1ST',
    'HSH_2ND',
    'HSH_EQUAL',
    '2H_RESULT_HOME',
    '2H_RESULT_DRAW',
    '2H_RESULT_AWAY',
    '2H_DC_1X',
    '2H_DC_X2',
    'CARDS_O25',
    'CARDS_O35',
    'CARDS_O45',
  ] as const;

  const store: Record<string, EvalPair[]> = {};
  for (const m of markets) store[m] = [];

  for (const league of LEAGUES) {
    const lMatches = allMatches.filter((m) => m.league === league);
    leagueShares[league] = { h1: 0, tot: 0, n: lMatches.length, cO25: 0, cO35: 0, cN: 0 };

    // Causal expanding stats per league (zero leakage)
    let seen = 0;
    let sumHG = 0, sumAG = 0, sumH1 = 0, sumTot = 0;
    const baseHits: Record<string, number> = {};
    const teamGF: Record<string, { n: number; gf: number; ga: number; h1: number; tot: number; cards: number; cn: number }> = {};
    const refStats: Record<string, { n: number; cards: number }> = {};
    let cSeen = 0, sumCards = 0;

    const getTeam = (t: string) => {
      if (!teamGF[t]) teamGF[t] = { n: 0, gf: 0, ga: 0, h1: 0, tot: 0, cards: 0, cn: 0 };
      return teamGF[t];
    };

    for (const m of lMatches) {
      const h1G = m.hthg + m.htag;
      const h2G = m.fthg - m.hthg + (m.ftag - m.htag);
      const h2H = m.fthg - m.hthg;
      const h2A = m.ftag - m.htag;
      const totG = m.fthg + m.ftag;
      t1All.push(h1G);
      t2All.push(h2G);
      leagueShares[league].h1 += h1G;
      leagueShares[league].tot += totG;

      const hasCards = m.hy !== null && m.ay !== null;
      const totalCards = hasCards ? (m.hy! + m.ay!) + ((m.hr ?? 0) + (m.ar ?? 0)) * 2 : null;
      if (totalCards !== null) {
        leagueShares[league].cN++;
        if (totalCards > 2.5) leagueShares[league].cO25++;
        if (totalCards > 3.5) leagueShares[league].cO35++;
      }

      const ht = getTeam(m.home);
      const at = getTeam(m.away);

      if (seen >= 80 && ht.n >= 6 && at.n >= 6) {
        const avgH = sumHG / seen;
        const avgA = sumAG / seen;
        const k = 8;
        const hAtt = (ht.gf + k * avgH) / (ht.n + k) / Math.max(0.5, avgH);
        const hDef = (ht.ga + k * avgA) / (ht.n + k) / Math.max(0.5, avgA);
        const aAtt = (at.gf + k * avgA) / (at.n + k) / Math.max(0.5, avgA);
        const aDef = (at.ga + k * avgH) / (at.n + k) / Math.max(0.5, avgH);

        const lamH = Math.max(0.25, Math.min(3.8, avgH * hAtt * aDef));
        const lamA = Math.max(0.20, Math.min(3.5, avgA * aAtt * hDef));

        const lgH1Share = sumTot > 0 ? sumH1 / sumTot : 0.44;
        const shrunkH1 = ((ht.h1 + at.h1) + 16 * lgH1Share) / (Math.max(1, ht.tot + at.tot) + 16);

        const gDist = generateScorelineDistribution(lamH, lamA, 8, -0.05);
        const hDist = generateHalfByHalfGoalDistribution(lamH, lamA, shrunkH1, 6);

        const push = (code: string, mp: number, out: boolean) => {
          const bp = (baseHits[code] || 0) / seen;
          store[code].push({ modelProb: mp, baselineProb: bp, outcome: out });
        };

        push('COMBO_BTTS_YES_O25', gDist.combos.bttsYesAndOver25, m.fthg >= 1 && m.ftag >= 1 && totG >= 3);
        push('COMBO_BTTS_NO_U25', gDist.combos.bttsNoAndUnder25, (m.fthg === 0 || m.ftag === 0) && totG <= 2);
        push('FH_GOALS_O05', hDist.firstHalf.overUnderGoals[0.5].over, h1G > 0.5);
        push('FH_GOALS_O15', hDist.firstHalf.overUnderGoals[1.5].over, h1G > 1.5);
        push('HSH_1ST', hDist.highestScoringHalf.firstHalf, h1G > h2G);
        push('HSH_2ND', hDist.highestScoringHalf.secondHalf, h2G > h1G);
        push('HSH_EQUAL', hDist.highestScoringHalf.equal, h1G === h2G);
        push('2H_RESULT_HOME', hDist.secondHalf.homeWin, h2H > h2A);
        push('2H_RESULT_DRAW', hDist.secondHalf.draw, h2H === h2A);
        push('2H_RESULT_AWAY', hDist.secondHalf.awayWin, h2A > h2H);
        push('2H_DC_1X', hDist.secondHalf.homeOrDraw, h2H >= h2A);
        push('2H_DC_X2', hDist.secondHalf.awayOrDraw, h2A >= h2H);

        if (totalCards !== null && cSeen >= 80 && ht.cn >= 6 && at.cn >= 6) {
          const avgC = sumCards / cSeen;
          const hC = (ht.cards + 10 * (avgC / 2)) / (ht.cn + 10);
          const aC = (at.cards + 10 * (avgC / 2)) / (at.cn + 10);
          const ref = m.referee ? refStats[m.referee] : undefined;
          const refMult = ref && ref.n >= 5 ? ((ref.cards + 12 * avgC) / (ref.n + 12)) / avgC : 1.0;
          const expC = Math.max(1.5, Math.min(8.5, (hC + aC) * refMult));
          const cDist = calculateCardProbabilities(expC, 0.48, 16, 0.045);
          for (const ln of [2.5, 3.5, 4.5] as const) {
            const code = `CARDS_O${ln * 10}`;
            store[code].push({
              modelProb: cDist.total[ln].over,
              baselineProb: (baseHits[code] || 0) / cSeen,
              outcome: totalCards > ln,
            });
          }
        }
      }

      // Update expanding state AFTER predicting
      seen++;
      sumHG += m.fthg;
      sumAG += m.ftag;
      sumH1 += h1G;
      sumTot += totG;
      const inc = (k: string, cond: boolean) => { if (cond) baseHits[k] = (baseHits[k] || 0) + 1; };
      inc('COMBO_BTTS_YES_O25', m.fthg >= 1 && m.ftag >= 1 && totG >= 3);
      inc('COMBO_BTTS_NO_U25', (m.fthg === 0 || m.ftag === 0) && totG <= 2);
      inc('FH_GOALS_O05', h1G > 0.5);
      inc('FH_GOALS_O15', h1G > 1.5);
      inc('HSH_1ST', h1G > h2G);
      inc('HSH_2ND', h2G > h1G);
      inc('HSH_EQUAL', h1G === h2G);
      inc('2H_RESULT_HOME', h2H > h2A);
      inc('2H_RESULT_DRAW', h2H === h2A);
      inc('2H_RESULT_AWAY', h2A > h2H);
      inc('2H_DC_1X', h2H >= h2A);
      inc('2H_DC_X2', h2A >= h2H);

      ht.n++; ht.gf += m.fthg; ht.ga += m.ftag; ht.h1 += h1G; ht.tot += totG;
      at.n++; at.gf += m.ftag; at.ga += m.fthg; at.h1 += h1G; at.tot += totG;

      if (totalCards !== null) {
        cSeen++;
        sumCards += totalCards;
        ht.cn++; ht.cards += (m.hy! + (m.hr ?? 0) * 2);
        at.cn++; at.cards += (m.ay! + (m.ar ?? 0) * 2);
        if (m.referee) {
          if (!refStats[m.referee]) refStats[m.referee] = { n: 0, cards: 0 };
          refStats[m.referee].n++;
          refStats[m.referee].cards += totalCards;
        }
        inc('CARDS_O25', totalCards > 2.5);
        inc('CARDS_O35', totalCards > 3.5);
        inc('CARDS_O45', totalCards > 4.5);
      }
    }
  }

  console.log(`\n1H vs 2H goals Pearson r = ${pearson(t1All, t2All).toFixed(4)} (N=${t1All.length})`);
  console.log('\nLeague 1H Goal Shares & Bookings Base Rates (yellow=1, red=2):');
  for (const l of LEAGUES) {
    const s = leagueShares[l];
    const h1Pct = ((s.h1 / Math.max(1, s.tot)) * 100).toFixed(1);
    const o25 = ((s.cO25 / Math.max(1, s.cN)) * 100).toFixed(1);
    const o35 = ((s.cO35 / Math.max(1, s.cN)) * 100).toFixed(1);
    console.log(`  ${l}: n=${s.n}, 1H_share=${h1Pct}%, CARDS_O25_base=${o25}%, CARDS_O35_base=${o35}% (cards_n=${s.cN})`);
  }

  console.log('\nWalk-Forward Evidence Summary (Bootstrap 95% CI, 400 resamples):');
  for (const m of markets) {
    const s = summarize(m, store[m]);
    if (!('baseRate' in s) || s.baseRate === undefined) continue;
    const bStr = s.buckets.map((b) => `${b.label}:${b.pred}/${b.actual}(${b.n})`).join(' | ');
    console.log(
      `${s.name.padEnd(20)} N=${String(s.n).padEnd(5)} base=${(s.baseRate * 100).toFixed(1)}% Brier=${s.brierM.toFixed(4)} vs ${s.brierB.toFixed(4)} BSS=${s.bss.toFixed(4)} CI=[${s.ciLower.toFixed(4)},${s.ciUpper.toFixed(4)}] LL=${s.llM.toFixed(4)} -> ${s.promoted ? 'PROMOTED' : 'SPECULATIVE'}`
    );
    console.log(`   buckets(pred/act%): ${bStr}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
