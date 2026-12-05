import https from 'node:https';
import { getCalibratedParams, getCanonicalLeagueKey, getLeagueCapabilities } from '../src/lib/prediction/calibratedParams';
import { getFootballDataProvider } from '../src/lib/data/provider';
import { matchesStore } from '../src/lib/data/matchesStore';
import { getFixtureStatistics, buildFixtureContextFromStats } from '../src/lib/data/fixtureStatistics';
import { FeatureLayerEngine } from '../src/lib/prediction/v25/featureLayer';
import { DixonColesV25Engine } from '../src/lib/prediction/v25/dixonColesV25';
import { DixonColesV25Evaluator } from '../src/lib/prediction/v25/v25Evaluator';
import { poissonProb, negBinomialProb, dixonColesTau } from '../src/lib/prediction/math';

interface CsvMatch {
  season: string;
  league: string;
  dateStr: string;
  ts: number;
  home: string;
  away: string;
  hg: number;
  ag: number;
  hs: number | null;
  as: number | null;
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
  oddH: number | null;
  oddD: number | null;
  oddA: number | null;
  oddO25: number | null;
  oddU25: number | null;
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function parseFdDate(s: string): number {
  const parts = (s || '').trim().split('/');
  if (parts.length !== 3) return NaN;
  const d = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  let y = parseInt(parts[2], 10);
  if (y < 100) y += 2000;
  return Date.UTC(y, m - 1, d, 15, 0, 0);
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
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function numOrNull(v: string | undefined): number | null {
  if (v === undefined || v === null) return null;
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseCsvMatches(text: string, season: string, league: string): CsvMatch[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.trim().replace(/^\uFEFF/, ''));
  const idx = (name: string) => header.indexOf(name);
  const iDate = idx('Date');
  const iHome = idx('HomeTeam') >= 0 ? idx('HomeTeam') : idx('HT');
  const iAway = idx('AwayTeam') >= 0 ? idx('AwayTeam') : idx('AT');
  const iFthg = idx('FTHG') >= 0 ? idx('FTHG') : idx('HG');
  const iFtag = idx('FTAG') >= 0 ? idx('FTAG') : idx('AG');
  if (iDate < 0 || iHome < 0 || iAway < 0 || iFthg < 0 || iFtag < 0) return [];

  const iHc = idx('HC');
  const iAc = idx('AC');
  const iHy = idx('HY');
  const iAy = idx('AY');
  const iHr = idx('HR');
  const iAr = idx('AR');
  const iOddH = idx('AvgH') >= 0 ? idx('AvgH') : idx('B365H');
  const iOddD = idx('AvgD') >= 0 ? idx('AvgD') : idx('B365D');
  const iOddA = idx('AvgA') >= 0 ? idx('AvgA') : idx('B365A');
  const iOddO25 = idx('Avg>2.5') >= 0 ? idx('Avg>2.5') : idx('B365>2.5');
  const iOddU25 = idx('Avg<2.5') >= 0 ? idx('Avg<2.5') : idx('B365<2.5');

  const out: CsvMatch[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const home = (cols[iHome] || '').trim();
    const away = (cols[iAway] || '').trim();
    const hg = numOrNull(cols[iFthg]);
    const ag = numOrNull(cols[iFtag]);
    const ts = parseFdDate(cols[iDate] || '');
    if (!home || !away || hg === null || ag === null || !Number.isFinite(ts)) continue;
    out.push({
      season,
      league,
      dateStr: cols[iDate] || '',
      ts,
      home,
      away,
      hg,
      ag,
      hs: null,
      as: null,
      hc: iHc >= 0 ? numOrNull(cols[iHc]) : null,
      ac: iAc >= 0 ? numOrNull(cols[iAc]) : null,
      hy: iHy >= 0 ? numOrNull(cols[iHy]) : null,
      ay: iAy >= 0 ? numOrNull(cols[iAy]) : null,
      hr: iHr >= 0 ? numOrNull(cols[iHr]) : null,
      ar: iAr >= 0 ? numOrNull(cols[iAr]) : null,
      oddH: iOddH >= 0 ? numOrNull(cols[iOddH]) : null,
      oddD: iOddD >= 0 ? numOrNull(cols[iOddD]) : null,
      oddA: iOddA >= 0 ? numOrNull(cols[iOddA]) : null,
      oddO25: iOddO25 >= 0 ? numOrNull(cols[iOddO25]) : null,
      oddU25: iOddU25 >= 0 ? numOrNull(cols[iOddU25]) : null,
    });
  }
  return out;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function brierBinary(p: number, y: 0 | 1): number {
  const d = p - y;
  return d * d;
}

function llBinary(p: number, y: 0 | 1): number {
  const c = clamp(p, 0.001, 0.999);
  return -(y * Math.log(c) + (1 - y) * Math.log(1 - c));
}

function brier1x2(pH: number, pD: number, pA: number, res: 0 | 1 | 2): number {
  const yH = res === 0 ? 1 : 0;
  const yD = res === 1 ? 1 : 0;
  const yA = res === 2 ? 1 : 0;
  return ((pH - yH) ** 2 + (pD - yD) ** 2 + (pA - yA) ** 2) / 3;
}

function ll1x2(pH: number, pD: number, pA: number, res: 0 | 1 | 2): number {
  const p = res === 0 ? pH : res === 1 ? pD : pA;
  return -Math.log(clamp(p, 0.001, 0.999));
}

function computeEce(preds: number[], ys: number[]): number {
  if (preds.length === 0) return 0;
  const bins = Array.from({ length: 10 }, () => ({ c: 0, sp: 0, sy: 0 }));
  for (let i = 0; i < preds.length; i++) {
    const p = clamp(preds[i], 0.001, 0.999);
    const b = Math.min(9, Math.max(0, Math.floor(p * 10)));
    bins[b].c++;
    bins[b].sp += p;
    bins[b].sy += ys[i];
  }
  let ece = 0;
  for (const b of bins) {
    if (b.c > 0) ece += (b.c / preds.length) * Math.abs(b.sy / b.c - b.sp / b.c);
  }
  return ece;
}

function bootstrapCi95(diffs: number[], iterations = 1000): [number, number] {
  const n = diffs.length;
  if (n === 0) return [0, 0];
  let seed = 20261205;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const means: number[] = [];
  for (let b = 0; b < iterations; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(rand() * n)];
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(0.025 * iterations)], means[Math.floor(0.975 * iterations)]];
}

function scoreGrid(lambda: number, mu: number, rho = -0.05) {
  let pH = 0, pD = 0, pA = 0, pO25 = 0, pHO05 = 0, pHO15 = 0, pAO05 = 0, pAO15 = 0, pBtts = 0;
  let tot = 0;
  const g: number[][] = [];
  for (let h = 0; h <= 8; h++) {
    g[h] = [];
    const ph = poissonProb(lambda, h);
    for (let a = 0; a <= 8; a++) {
      const pa = poissonProb(mu, a);
      const tau = dixonColesTau(h, a, lambda, mu, rho);
      const p = ph * pa * tau;
      g[h][a] = p;
      tot += p;
    }
  }
  const inv = tot > 0 ? 1 / tot : 1;
  for (let h = 0; h <= 8; h++) {
    for (let a = 0; a <= 8; a++) {
      const p = g[h][a] * inv;
      if (h > a) pH += p;
      else if (h === a) pD += p;
      else pA += p;
      if (h + a > 2.5) pO25 += p;
      if (h > 0.5) pHO05 += p;
      if (h > 1.5) pHO15 += p;
      if (a > 0.5) pAO05 += p;
      if (a > 1.5) pAO15 += p;
      if (h >= 1 && a >= 1) pBtts += p;
    }
  }
  return { pH, pD, pA, pO25, pHO05, pHO15, pAO05, pAO15, pBtts };
}

function nbOver(mean: number, line: number, alpha: number): number {
  let under = 0;
  for (let k = 0; k <= Math.floor(line); k++) {
    under += negBinomialProb(mean, k, alpha);
  }
  return clamp(1 - under, 0.02, 0.98);
}

interface TeamSplitState {
  // pooled
  allN: number;
  allW: number;
  allGfRatio: number;
  allGaRatio: number;
  lastTs: number;
  // home venue
  hN: number;
  hW: number;
  hGfRatio: number;
  hGaRatio: number;
  hLastTs: number;
  // away venue
  aN: number;
  aW: number;
  aGfRatio: number;
  aGaRatio: number;
  aLastTs: number;
  // corners pooled & split
  cAllN: number;
  cAllW: number;
  cAllForRatio: number;
  cAllAgRatio: number;
  cHN: number;
  cHW: number;
  cHForRatio: number;
  cHAgRatio: number;
  cAN: number;
  cAW: number;
  cAForRatio: number;
  cAAgRatio: number;
  cLastTs: number;
  // cards pooled & split
  kAllN: number;
  kAllW: number;
  kAllForRatio: number;
  kAllAgRatio: number;
  kHN: number;
  kHW: number;
  kHForRatio: number;
  kHAgRatio: number;
  kAN: number;
  kAW: number;
  kAForRatio: number;
  kAAgRatio: number;
  kLastTs: number;
}

function initTeamState(): TeamSplitState {
  return {
    allN: 0, allW: 0, allGfRatio: 0, allGaRatio: 0, lastTs: 0,
    hN: 0, hW: 0, hGfRatio: 0, hGaRatio: 0, hLastTs: 0,
    aN: 0, aW: 0, aGfRatio: 0, aGaRatio: 0, aLastTs: 0,
    cAllN: 0, cAllW: 0, cAllForRatio: 0, cAllAgRatio: 0,
    cHN: 0, cHW: 0, cHForRatio: 0, cHAgRatio: 0,
    cAN: 0, cAW: 0, cAForRatio: 0, cAAgRatio: 0, cLastTs: 0,
    kAllN: 0, kAllW: 0, kAllForRatio: 0, kAllAgRatio: 0,
    kHN: 0, kHW: 0, kHForRatio: 0, kHAgRatio: 0,
    kAN: 0, kAW: 0, kAForRatio: 0, kAAgRatio: 0, kLastTs: 0,
  };
}

interface MetricAccumulator {
  b0: number[]; b1: number[];
  l0: number[]; l1: number[];
  p0: number[]; p1: number[];
  y: number[];
}

function newAcc(): MetricAccumulator {
  return { b0: [], b1: [], l0: [], l1: [], p0: [], p1: [], y: [] };
}

function summarizeComparison(name: string, acc: MetricAccumulator) {
  const n = acc.b0.length;
  if (n === 0) return { name, n: 0, promoted: false };
  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const bBase = mean(acc.b0);
  const bCand = mean(acc.b1);
  const lBase = mean(acc.l0);
  const lCand = mean(acc.l1);
  const bDiffs = acc.b0.map((v, i) => v - acc.b1[i]);
  const lDiffs = acc.l0.map((v, i) => v - acc.l1[i]);
  const bImp = bBase - bCand;
  const lImp = lBase - lCand;
  const [bLo, bHi] = bootstrapCi95(bDiffs, 1000);
  const [lLo, lHi] = bootstrapCi95(lDiffs, 1000);
  const eceBase = computeEce(acc.p0, acc.y);
  const eceCand = computeEce(acc.p1, acc.y);
  const promoted = n >= 30 && bImp > 1e-6 && lImp > 1e-6 && bLo > 0 && lLo > 0 && eceCand <= eceBase + 1e-6;
  return {
    name,
    n,
    bBase: Number(bBase.toFixed(6)),
    bCand: Number(bCand.toFixed(6)),
    bImp: Number(bImp.toFixed(6)),
    bCi95: [Number(bLo.toFixed(6)), Number(bHi.toFixed(6))],
    lBase: Number(lBase.toFixed(6)),
    lCand: Number(lCand.toFixed(6)),
    lImp: Number(lImp.toFixed(6)),
    lCi95: [Number(lLo.toFixed(6)), Number(lHi.toFixed(6))],
    eceBase: Number(eceBase.toFixed(5)),
    eceCand: Number(eceCand.toFixed(5)),
    promoted,
  };
}

async function main() {
  console.log('=== 1. PARAMETERIZED HOME ADVANTAGE AUDIT ===');
  const cal = getCalibratedParams();
  const leaguesList = ['E0', 'E1', 'D1', 'SP1', 'I1', 'F1', 'N1', 'P1', 'SC0'];
  for (const lc of leaguesList) {
    const g = cal.leagues[lc]?.goals;
    const c = cal.leagues[lc]?.corners;
    const k = cal.leagues[lc]?.cards;
    if (!g) continue;
    const gRatio = g.avgHomeGoals / g.avgAwayGoals;
    const cRatio = c ? (c.avgHomeCorners / c.avgAwayCorners) : null;
    console.log(
      `  ${lc}: N=${g.sampleSize} avgH=${g.avgHomeGoals.toFixed(3)} avgA=${g.avgAwayGoals.toFixed(3)} ratio=${gRatio.toFixed(4)} logRate=${Math.log(gRatio).toFixed(4)} rho=${g.dixonColesRho}` +
      (cRatio ? ` | corners=${c!.avgHomeCorners.toFixed(2)}/${c!.avgAwayCorners.toFixed(2)} (${cRatio.toFixed(3)}x)` : '') +
      (k ? ` | cardsTotal=${k.avgTotalCards.toFixed(2)} (NO H/A split)` : '')
    );
  }

  console.log('\n=== 2. LIVE ESPN & TODAY CLEAN BEFORE SLATE + CHELSEA v LIVERPOOL ===');
  const espnRaw = await fetchText('https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard');
  if (espnRaw) {
    const espnJson = JSON.parse(espnRaw);
    const events = espnJson.events || [];
    console.log(`Live ESPN PL scoreboard events today: ${events.length}`);
    for (const ev of events.slice(0, 5)) {
      console.log(`  ESPN: ${ev.date} | ${ev.name} | ${ev.status?.type?.name} | ${ev.competitions?.[0]?.competitors?.map((c: any) => `${c.team.displayName}:${c.score}`).join(' - ')}`);
    }
  }

  const prov = getFootballDataProvider();
  const live = await prov.getLiveFixtures();
  const fbFixtures = live.fixtures.filter((f) => f.sport !== 'basketball');
  await matchesStore.preloadForFixtures(fbFixtures);

  // Evaluate clean BEFORE slate (bypassing 'Awaiting scheduled pick recomputation' lock for diagnostics)
  const beforeMixStored: Record<string, number> = {};
  const beforeMixCleanToday: Record<string, number> = {};
  let todayQualifiedCount = 0;
  let todayTotalCount = 0;

  for (const raw of fbFixtures) {
    if (raw.writtenExplanation?.activePickMarketCode) {
      beforeMixStored[raw.writtenExplanation.activePickMarketCode] = (beforeMixStored[raw.writtenExplanation.activePickMarketCode] || 0) + 1;
    }
    const cleanFix = { ...raw, insufficientData: false, noRecommendationReason: undefined };
    const enriched = prov.buildBaseEnrichedFixture(cleanFix);
    const stats = enriched.serverStats || getFixtureStatistics(enriched);
    const ctx = buildFixtureContextFromStats(enriched, stats);
    const ev = DixonColesV25Evaluator.evaluateFixture(ctx);

    const isToday = raw.kickoffTime.startsWith('2026-12-05');
    if (isToday) {
      todayTotalCount++;
      if (ev.topPick) {
        todayQualifiedCount++;
        beforeMixCleanToday[ev.topPick.marketCode] = (beforeMixCleanToday[ev.topPick.marketCode] || 0) + 1;
      }
    }

    if (/chelsea/i.test(raw.homeTeam.name) && /liverpool/i.test(raw.awayTeam.name)) {
      console.log('\n--- CHELSEA v LIVERPOOL (CLEAN BEFORE) ---');
      console.log(`  id=${raw.id} kickoff=${raw.kickoffTime} homeSamples=${stats.homeSampleMatches} awaySamples=${stats.awaySampleMatches}`);
      console.log(`  baseStats xG: home=${ctx.homeXg}, away=${ctx.awayXg}`);
      console.log(`  homeAvgScored=${ctx.homeAvgScored}, homeAvgConceded=${ctx.homeAvgConceded}, awayAvgScored=${ctx.awayAvgScored}, awayAvgConceded=${ctx.awayAvgConceded}`);
      console.log(`  v25 lambda (Chelsea)=${ev.scorelineMatrix.lambda}, mu (Liverpool)=${ev.scorelineMatrix.mu}`);
      console.log(`  v25 hardcoded homeAdvantage feature:`, JSON.stringify(ev.features.homeAdvantage));
      const mat = ev.scorelineMatrix.matrix;
      let pLiv0 = 0;
      let pLiv1Plus = 0;
      for (let h = 0; h < mat.length; h++) {
        pLiv0 += mat[h][0];
        for (let a = 1; a < mat[h].length; a++) pLiv1Plus += mat[h][a];
      }
      console.log(`  Score Matrix Liverpool 0 goals=${pLiv0.toFixed(5)} (${(pLiv0 * 100).toFixed(2)}%), 1+ goals=${pLiv1Plus.toFixed(5)} (${(pLiv1Plus * 100).toFixed(2)}%)`);
      console.log(`  Team Goals Away O0.5 raw=${ev.scorelineMatrix.teamGoalsOverUnder.away[0.5].over.toFixed(5)}`);
      const livPick = ev.predictions.find((p) => p.marketCode === 'TEAM_GOALS_AWAY_O05');
      console.log(`  TEAM_GOALS_AWAY_O05 calibrated=${livPick?.calibratedProbability}, baseRate=${livPick?.baselineProbability}, edge=${livPick?.edgeOverBaseline}`);
      console.log(`  topPick BEFORE=${ev.topPick?.marketCode} (${ev.topPick?.selection}, cal=${ev.topPick?.calibratedProbability}, base=${ev.topPick?.baselineProbability})`);
      console.log('  Top 8 predictions BEFORE:', JSON.stringify(ev.predictions.slice(0, 8).map((p) => ({
        code: p.marketCode, cal: p.calibratedProbability, base: p.baselineProbability, edge: p.edgeOverBaseline, rankScore: p.rankingScore, cat: p.marketCategory
      }))));
      console.log('  Alts BEFORE:', JSON.stringify(ev.alternativePicks.map((p) => ({ code: p.marketCode, cat: p.marketCategory, cal: p.calibratedProbability }))));
    }
  }
  console.log('\nBEFORE stored football_picks:', beforeMixStored);
  console.log(`BEFORE clean 2026-12-05 today (${todayQualifiedCount}/${todayTotalCount} qualified):`, beforeMixCleanToday);

  console.log('\n=== 3. FETCH LIVE MULTI-SEASON DATA FROM FOOTBALL-DATA.CO.UK (8 SEASONS) ===');
  const seasons = ['1819', '1920', '2021', '2122', '2223', '2324', '2425', '2526', '2627'];
  const fdLeagues = ['E0', 'E1', 'D1', 'SP1', 'I1', 'F1', 'N1', 'P1', 'SC0'];
  const allCsvMatches: CsvMatch[] = [];
  for (const lg of fdLeagues) {
    const texts = await Promise.all(
      seasons.map((s) => fetchText(`https://www.football-data.co.uk/mmz4281/${s}/${lg}.csv`).then((txt) => ({ s, txt }))),
    );
    let lgCount = 0;
    for (const { s, txt } of texts) {
      if (!txt) continue;
      const parsed = parseCsvMatches(txt, s, lg);
      allCsvMatches.push(...parsed);
      lgCount += parsed.length;
    }
    console.log(`  Fetched ${lg}: ${lgCount} matches across seasons 2018-2026`);
  }
  allCsvMatches.sort((a, b) => a.ts - b.ts);
  console.log(`Total live-fetched historical matches: ${allCsvMatches.length}`);

  // Also check current season 2526 & 2627 date ranges
  const latestTs = allCsvMatches.length > 0 ? new Date(allCsvMatches[allCsvMatches.length - 1].ts).toISOString().slice(0, 10) : 'none';
  console.log(`Latest live football-data.co.uk match date: ${latestTs}`);

  console.log('\n=== 4. WALK-FORWARD HOME ADVANTAGE & STADIUM EFFECT BACKTEST ===');
  // Models compared causally at every match t:
  // M0: Global HA (global rolling avgHomeGoals/avgAwayGoals & global corner ratio)
  // M1: League HA (league rolling avgHomeGoals/avgAwayGoals & league corner ratio & league card HA ratio)
  // M2: Team Venue Split (time-decayed half-life ~180d + Bayesian shrinkage K=16 toward league 1.00)
  // M3: Venue + Opponent H2H residual at same ground over past 5-8 years (heavy shrinkage K=10, w=0.08)

  const teamMap = new Map<string, TeamSplitState>();
  const getTeam = (league: string, name: string) => {
    const key = `${league}::${name}`;
    let st = teamMap.get(key);
    if (!st) { st = initTeamState(); teamMap.set(key, st); }
    return st;
  };

  interface LeagueState {
    n: number; hg: number; ag: number;
    cN: number; hc: number; ac: number;
    kN: number; hk: number; ak: number;
  }
  const leagueMap = new Map<string, LeagueState>();
  const getLeague = (lg: string) => {
    let l = leagueMap.get(lg);
    if (!l) { l = { n: 0, hg: 0, ag: 0, cN: 0, hc: 0, ac: 0, kN: 0, hk: 0, ak: 0 }; leagueMap.set(lg, l); }
    return l;
  };

  let gN = 0, gHg = 0, gAg = 0;
  let gCN = 0, gHc = 0, gAc = 0;
  let gKN = 0, gHk = 0, gAk = 0;

  // Venue-specific H2H history: `${league}::${home}::${away}` -> list of past meetings
  const venueH2HMap = new Map<string, Array<{ ts: number; hg: number; ag: number; expHg: number; expAg: number }>>();

  // Metrics storage pooled and per league
  const initLeagueMetrics = () => ({
    // M1 vs M0
    lgVsGlob_1x2: newAcc(),
    lgVsGlob_o25: newAcc(),
    lgVsGlob_tgH15: newAcc(),
    lgVsGlob_tgA05: newAcc(),
    lgVsGlob_cor95: newAcc(),
    lgVsGlob_crd35: newAcc(),
    // M2 vs M1
    venVsLg_1x2: newAcc(),
    venVsLg_o25: newAcc(),
    venVsLg_tgH15: newAcc(),
    venVsLg_tgA05: newAcc(),
    venVsLg_cor95: newAcc(),
    venVsLg_crd35: newAcc(),
    // M3 (Venue+Opp H2H) vs M1 (only on pairs with >=2 same-venue meetings)
    h2hVsLg_1x2: newAcc(),
    h2hVsLg_o25: newAcc(),
  });

  const pooled = initLeagueMetrics();
  const byLeague = new Map<string, ReturnType<typeof initLeagueMetrics>>();
  for (const lg of fdLeagues) byLeague.set(lg, initLeagueMetrics());

  const HALF_LIFE_DAYS = 180;
  const DECAY_RATE = Math.LN2 / HALF_LIFE_DAYS;
  const K_POOLED = 14;
  const K_VENUE = 16;
  const K_COR_VENUE = 14;
  const K_CRD_VENUE = 16;

  // Also track Chelsea FC home vs away split specifically across 2018-2026 AND last 3 seasons (2023-2026)
  const chelseaStats = { allH: { n: 0, gf: 0, ga: 0, cf: 0, ca: 0, kf: 0, ka: 0 }, allA: { n: 0, gf: 0, ga: 0, cf: 0, ca: 0, kf: 0, ka: 0 }, e0H: { n: 0, gf: 0, ga: 0 }, e0A: { n: 0, gf: 0, ga: 0 } };

  for (const m of allCsvMatches) {
    const lSt = getLeague(m.league);
    const hSt = getTeam(m.league, m.home);
    const aSt = getTeam(m.league, m.away);

    // Track Chelsea summary
    if (m.league === 'E0') {
      lSt.n > 0 && chelseaStats.e0H.n++;
      if (m.home === 'Chelsea') {
        chelseaStats.allH.n++; chelseaStats.allH.gf += m.hg; chelseaStats.allH.ga += m.ag;
        if (m.hc !== null && m.ac !== null) { chelseaStats.allH.cf += m.hc; chelseaStats.allH.ca += m.ac; }
        if (m.hy !== null && m.ay !== null) { chelseaStats.allH.kf += m.hy + (m.hr ?? 0); chelseaStats.allH.ka += m.ay + (m.ar ?? 0); }
      }
      if (m.away === 'Chelsea') {
        chelseaStats.allA.n++; chelseaStats.allA.gf += m.ag; chelseaStats.allA.ga += m.hg;
        if (m.hc !== null && m.ac !== null) { chelseaStats.allA.cf += m.ac; chelseaStats.allA.ca += m.hc; }
        if (m.hy !== null && m.ay !== null) { chelseaStats.allA.kf += m.ay + (m.ar ?? 0); chelseaStats.allA.ka += m.hy + (m.hr ?? 0); }
      }
    }

    // Evaluate after warm-up: >= 150 league matches and >= 10 team matches & >= 5 home/away matches
    const warmedUp = gN >= 300 && lSt.n >= 150 && hSt.hN >= 6 && aSt.aN >= 6 && hSt.allN >= 12 && aSt.allN >= 12;

    if (warmedUp) {
      const dec = (lastTs: number) => (lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - lastTs) / 86400000)) : 1);

      const gAvgH = gHg / gN;
      const gAvgA = gAg / gN;
      const gTot = gAvgH + gAvgA;
      const lAvgH = lSt.hg / lSt.n;
      const lAvgA = lSt.ag / lSt.n;
      const lTot = lAvgH + lAvgA;

      // Global HA preserves league total mean, applies global H/A split
      const globShareH = gAvgH / gTot;
      const globH = lTot * globShareH;
      const globA = lTot * (1 - globShareH);

      // Pooled time-decayed ratings (used by M0 and M1)
      const hAllW = hSt.allW * dec(hSt.lastTs);
      const aAllW = aSt.allW * dec(aSt.lastTs);
      const hPoolAtk = hAllW > 0 ? ((hSt.allGfRatio * dec(hSt.lastTs)) + K_POOLED * 1.0) / (hAllW + K_POOLED) : 1.0;
      const hPoolDef = hAllW > 0 ? ((hSt.allGaRatio * dec(hSt.lastTs)) + K_POOLED * 1.0) / (hAllW + K_POOLED) : 1.0;
      const aPoolAtk = aAllW > 0 ? ((aSt.allGfRatio * dec(aSt.lastTs)) + K_POOLED * 1.0) / (aAllW + K_POOLED) : 1.0;
      const aPoolDef = aAllW > 0 ? ((aSt.allGaRatio * dec(aSt.lastTs)) + K_POOLED * 1.0) / (aAllW + K_POOLED) : 1.0;

      // M0: Global HA + pooled team strengths
      const lam0 = clamp(globH * Math.pow(hPoolAtk, 0.85) * Math.pow(aPoolDef, 0.85), 0.3, 4.5);
      const mu0 = clamp(globA * Math.pow(aPoolAtk, 0.85) * Math.pow(hPoolDef, 0.85), 0.25, 4.0);

      // M1: League HA + pooled team strengths
      const lam1 = clamp(lAvgH * Math.pow(hPoolAtk, 0.85) * Math.pow(aPoolDef, 0.85), 0.3, 4.5);
      const mu1 = clamp(lAvgA * Math.pow(aPoolAtk, 0.85) * Math.pow(hPoolDef, 0.85), 0.25, 4.0);

      // M2: Team-specific Venue Split (Home attack/defense shrunk toward team pooled / league HA; Away attack/defense shrunk toward pooled)
      const hVenW = hSt.hW * dec(hSt.hLastTs);
      const aVenW = aSt.aW * dec(aSt.aLastTs);
      const hVenAtk = hVenW > 0 ? ((hSt.hGfRatio * dec(hSt.hLastTs)) + K_VENUE * hPoolAtk) / (hVenW + K_VENUE) : hPoolAtk;
      const hVenDef = hVenW > 0 ? ((hSt.hGaRatio * dec(hSt.hLastTs)) + K_VENUE * hPoolDef) / (hVenW + K_VENUE) : hPoolDef;
      const aVenAtk = aVenW > 0 ? ((aSt.aGfRatio * dec(aSt.aLastTs)) + K_VENUE * aPoolAtk) / (aVenW + K_VENUE) : aPoolAtk;
      const aVenDef = aVenW > 0 ? ((aSt.aGaRatio * dec(aSt.aLastTs)) + K_VENUE * aPoolDef) / (aVenW + K_VENUE) : aPoolDef;

      const lam2 = clamp(lAvgH * Math.pow(hVenAtk, 0.85) * Math.pow(aVenDef, 0.85), 0.3, 4.5);
      const mu2 = clamp(lAvgA * Math.pow(aVenAtk, 0.85) * Math.pow(hVenDef, 0.85), 0.25, 4.0);

      const rho = cal.leagues[m.league]?.goals?.dixonColesRho ?? -0.05;
      const g0 = scoreGrid(lam0, mu0, rho);
      const g1 = scoreGrid(lam1, mu1, rho);
      const g2 = scoreGrid(lam2, mu2, rho);

      const yRes: 0 | 1 | 2 = m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2;
      const yO25: 0 | 1 = m.hg + m.ag > 2.5 ? 1 : 0;
      const yH15: 0 | 1 = m.hg > 1.5 ? 1 : 0;
      const yA05: 0 | 1 = m.ag > 0.5 ? 1 : 0;

      const lgMetrics = byLeague.get(m.league)!;
      for (const bucket of [pooled, lgMetrics]) {
        // M1 vs M0: 1X2
        bucket.lgVsGlob_1x2.b0.push(brier1x2(g0.pH, g0.pD, g0.pA, yRes));
        bucket.lgVsGlob_1x2.b1.push(brier1x2(g1.pH, g1.pD, g1.pA, yRes));
        bucket.lgVsGlob_1x2.l0.push(ll1x2(g0.pH, g0.pD, g0.pA, yRes));
        bucket.lgVsGlob_1x2.l1.push(ll1x2(g1.pH, g1.pD, g1.pA, yRes));
        bucket.lgVsGlob_1x2.p0.push(g0.pH);
        bucket.lgVsGlob_1x2.p1.push(g1.pH);
        bucket.lgVsGlob_1x2.y.push(yRes === 0 ? 1 : 0);

        bucket.lgVsGlob_o25.b0.push(brierBinary(g0.pO25, yO25));
        bucket.lgVsGlob_o25.b1.push(brierBinary(g1.pO25, yO25));
        bucket.lgVsGlob_o25.l0.push(llBinary(g0.pO25, yO25));
        bucket.lgVsGlob_o25.l1.push(llBinary(g1.pO25, yO25));
        bucket.lgVsGlob_o25.p0.push(g0.pO25); bucket.lgVsGlob_o25.p1.push(g1.pO25); bucket.lgVsGlob_o25.y.push(yO25);

        bucket.lgVsGlob_tgH15.b0.push(brierBinary(g0.pHO15, yH15));
        bucket.lgVsGlob_tgH15.b1.push(brierBinary(g1.pHO15, yH15));
        bucket.lgVsGlob_tgH15.l0.push(llBinary(g0.pHO15, yH15));
        bucket.lgVsGlob_tgH15.l1.push(llBinary(g1.pHO15, yH15));
        bucket.lgVsGlob_tgH15.p0.push(g0.pHO15); bucket.lgVsGlob_tgH15.p1.push(g1.pHO15); bucket.lgVsGlob_tgH15.y.push(yH15);

        bucket.lgVsGlob_tgA05.b0.push(brierBinary(g0.pAO05, yA05));
        bucket.lgVsGlob_tgA05.b1.push(brierBinary(g1.pAO05, yA05));
        bucket.lgVsGlob_tgA05.l0.push(llBinary(g0.pAO05, yA05));
        bucket.lgVsGlob_tgA05.l1.push(llBinary(g1.pAO05, yA05));
        bucket.lgVsGlob_tgA05.p0.push(g0.pAO05); bucket.lgVsGlob_tgA05.p1.push(g1.pAO05); bucket.lgVsGlob_tgA05.y.push(yA05);

        // M2 vs M1
        bucket.venVsLg_1x2.b0.push(brier1x2(g1.pH, g1.pD, g1.pA, yRes));
        bucket.venVsLg_1x2.b1.push(brier1x2(g2.pH, g2.pD, g2.pA, yRes));
        bucket.venVsLg_1x2.l0.push(ll1x2(g1.pH, g1.pD, g1.pA, yRes));
        bucket.venVsLg_1x2.l1.push(ll1x2(g2.pH, g2.pD, g2.pA, yRes));
        bucket.venVsLg_1x2.p0.push(g1.pH); bucket.venVsLg_1x2.p1.push(g2.pH); bucket.venVsLg_1x2.y.push(yRes === 0 ? 1 : 0);

        bucket.venVsLg_o25.b0.push(brierBinary(g1.pO25, yO25));
        bucket.venVsLg_o25.b1.push(brierBinary(g2.pO25, yO25));
        bucket.venVsLg_o25.l0.push(llBinary(g1.pO25, yO25));
        bucket.venVsLg_o25.l1.push(llBinary(g2.pO25, yO25));
        bucket.venVsLg_o25.p0.push(g1.pO25); bucket.venVsLg_o25.p1.push(g2.pO25); bucket.venVsLg_o25.y.push(yO25);

        bucket.venVsLg_tgH15.b0.push(brierBinary(g1.pHO15, yH15));
        bucket.venVsLg_tgH15.b1.push(brierBinary(g2.pHO15, yH15));
        bucket.venVsLg_tgH15.l0.push(llBinary(g1.pHO15, yH15));
        bucket.venVsLg_tgH15.l1.push(llBinary(g2.pHO15, yH15));
        bucket.venVsLg_tgH15.p0.push(g1.pHO15); bucket.venVsLg_tgH15.p1.push(g2.pHO15); bucket.venVsLg_tgH15.y.push(yH15);

        bucket.venVsLg_tgA05.b0.push(brierBinary(g1.pAO05, yA05));
        bucket.venVsLg_tgA05.b1.push(brierBinary(g2.pAO05, yA05));
        bucket.venVsLg_tgA05.l0.push(llBinary(g1.pAO05, yA05));
        bucket.venVsLg_tgA05.l1.push(llBinary(g2.pAO05, yA05));
        bucket.venVsLg_tgA05.p0.push(g1.pAO05); bucket.venVsLg_tgA05.p1.push(g2.pAO05); bucket.venVsLg_tgA05.y.push(yA05);
      }

      // Corners (M0 global HA vs M1 league HA vs M2 team venue split)
      if (m.hc !== null && m.ac !== null && gCN >= 200 && lSt.cN >= 100 && hSt.cHN >= 5 && aSt.cAN >= 5) {
        const gcH = gHc / gCN, gcA = gAc / gCN, gcT = gcH + gcA;
        const lcH = lSt.hc / lSt.cN, lcA = lSt.ac / lSt.cN, lcT = lcH + lcA;
        const gShareC = gcH / gcT;
        const globCH = lcT * gShareC, globCA = lcT * (1 - gShareC);

        const cHW = hSt.cAllW * dec(hSt.cLastTs), cAW = aSt.cAllW * dec(aSt.cLastTs);
        const hCPoolF = cHW > 0 ? ((hSt.cAllForRatio * dec(hSt.cLastTs)) + 10) / (cHW + 10) : 1;
        const hCPoolA = cHW > 0 ? ((hSt.cAllAgRatio * dec(hSt.cLastTs)) + 10) / (cHW + 10) : 1;
        const aCPoolF = cAW > 0 ? ((aSt.cAllForRatio * dec(aSt.cLastTs)) + 10) / (cAW + 10) : 1;
        const aCPoolA = cAW > 0 ? ((aSt.cAllAgRatio * dec(aSt.cLastTs)) + 10) / (cAW + 10) : 1;

        const cAlpha = cal.leagues[m.league]?.corners?.overdispersionAlpha ?? 0.085;
        const meanC0 = globCH * hCPoolF * aCPoolA + globCA * aCPoolF * hCPoolA;
        const meanC1 = lcH * hCPoolF * aCPoolA + lcA * aCPoolF * hCPoolA;

        const chW = hSt.cHW * dec(hSt.cLastTs), caW = aSt.cAW * dec(aSt.cLastTs);
        const hCVenF = chW > 0 ? ((hSt.cHForRatio * dec(hSt.cLastTs)) + K_COR_VENUE * hCPoolF) / (chW + K_COR_VENUE) : hCPoolF;
        const hCVenA = chW > 0 ? ((hSt.cHAgRatio * dec(hSt.cLastTs)) + K_COR_VENUE * hCPoolA) / (chW + K_COR_VENUE) : hCPoolA;
        const aCVenF = caW > 0 ? ((aSt.cAForRatio * dec(aSt.cLastTs)) + K_COR_VENUE * aCPoolF) / (caW + K_COR_VENUE) : aCPoolF;
        const aCVenA = caW > 0 ? ((aSt.cAAgRatio * dec(aSt.cLastTs)) + K_COR_VENUE * aCPoolA) / (caW + K_COR_VENUE) : aCPoolA;
        const meanC2 = lcH * hCVenF * aCVenA + lcA * aCVenF * hCVenA;

        const pC0 = nbOver(meanC0, 9.5, cAlpha);
        const pC1 = nbOver(meanC1, 9.5, cAlpha);
        const pC2 = nbOver(meanC2, 9.5, cAlpha);
        const yC: 0 | 1 = (m.hc + m.ac) > 9.5 ? 1 : 0;

        for (const bucket of [pooled, lgMetrics]) {
          bucket.lgVsGlob_cor95.b0.push(brierBinary(pC0, yC));
          bucket.lgVsGlob_cor95.b1.push(brierBinary(pC1, yC));
          bucket.lgVsGlob_cor95.l0.push(llBinary(pC0, yC));
          bucket.lgVsGlob_cor95.l1.push(llBinary(pC1, yC));
          bucket.lgVsGlob_cor95.p0.push(pC0); bucket.lgVsGlob_cor95.p1.push(pC1); bucket.lgVsGlob_cor95.y.push(yC);

          bucket.venVsLg_cor95.b0.push(brierBinary(pC1, yC));
          bucket.venVsLg_cor95.b1.push(brierBinary(pC2, yC));
          bucket.venVsLg_cor95.l0.push(llBinary(pC1, yC));
          bucket.venVsLg_cor95.l1.push(llBinary(pC2, yC));
          bucket.venVsLg_cor95.p0.push(pC1); bucket.venVsLg_cor95.p1.push(pC2); bucket.venVsLg_cor95.y.push(yC);
        }
      }

      // Cards (M0 symmetric total vs M1 league H/A card ratio vs M2 team venue card split)
      if (m.hy !== null && m.ay !== null && gKN >= 200 && lSt.kN >= 100 && hSt.kHN >= 5 && aSt.kAN >= 5) {
        const lkH = lSt.hk / lSt.kN, lkA = lSt.ak / lSt.kN, lkHalf = 0.5 * (lkH + lkA);
        const kHW = hSt.kAllW * dec(hSt.kLastTs), kAW = aSt.kAllW * dec(aSt.kLastTs);
        const hKPoolF = kHW > 0 ? ((hSt.kAllForRatio * dec(hSt.kLastTs)) + 12) / (kHW + 12) : 1;
        const hKPoolA = kHW > 0 ? ((hSt.kAllAgRatio * dec(hSt.kLastTs)) + 12) / (kHW + 12) : 1;
        const aKPoolF = kAW > 0 ? ((aSt.kAllForRatio * dec(aSt.kLastTs)) + 12) / (kAW + 12) : 1;
        const aKPoolA = kAW > 0 ? ((aSt.kAllAgRatio * dec(aSt.kLastTs)) + 12) / (kAW + 12) : 1;

        const kAlpha = cal.leagues[m.league]?.cards?.overdispersionAlpha ?? 0.085;
        const meanK0 = lkHalf * hKPoolF * aKPoolA + lkHalf * aKPoolF * hKPoolA;
        const meanK1 = lkH * hKPoolF * aKPoolA + lkA * aKPoolF * hKPoolA;

        const khW = hSt.kHW * dec(hSt.kLastTs), kaW = aSt.kAW * dec(aSt.kLastTs);
        const hKVenF = khW > 0 ? ((hSt.kHForRatio * dec(hSt.kLastTs)) + K_CRD_VENUE * hKPoolF) / (khW + K_CRD_VENUE) : hKPoolF;
        const hKVenA = khW > 0 ? ((hSt.kHAgRatio * dec(hSt.kLastTs)) + K_CRD_VENUE * hKPoolA) / (khW + K_CRD_VENUE) : hKPoolA;
        const aKVenF = kaW > 0 ? ((aSt.kAForRatio * dec(aSt.kLastTs)) + K_CRD_VENUE * aKPoolF) / (kaW + K_CRD_VENUE) : aKPoolF;
        const aKVenA = kaW > 0 ? ((aSt.kAAgRatio * dec(aSt.kLastTs)) + K_CRD_VENUE * aKPoolA) / (kaW + K_CRD_VENUE) : aKPoolA;
        const meanK2 = lkH * hKVenF * aKVenA + lkA * aKVenF * hKVenA;

        const pK0 = nbOver(meanK0, 3.5, kAlpha);
        const pK1 = nbOver(meanK1, 3.5, kAlpha);
        const pK2 = nbOver(meanK2, 3.5, kAlpha);
        const totCards = m.hy + m.ay + (m.hr ?? 0) + (m.ar ?? 0);
        const yK: 0 | 1 = totCards > 3.5 ? 1 : 0;

        for (const bucket of [pooled, lgMetrics]) {
          bucket.lgVsGlob_crd35.b0.push(brierBinary(pK0, yK));
          bucket.lgVsGlob_crd35.b1.push(brierBinary(pK1, yK));
          bucket.lgVsGlob_crd35.l0.push(llBinary(pK0, yK));
          bucket.lgVsGlob_crd35.l1.push(llBinary(pK1, yK));
          bucket.lgVsGlob_crd35.p0.push(pK0); bucket.lgVsGlob_crd35.p1.push(pK1); bucket.lgVsGlob_crd35.y.push(yK);

          bucket.venVsLg_crd35.b0.push(brierBinary(pK1, yK));
          bucket.venVsLg_crd35.b1.push(brierBinary(pK2, yK));
          bucket.venVsLg_crd35.l0.push(llBinary(pK1, yK));
          bucket.venVsLg_crd35.l1.push(llBinary(pK2, yK));
          bucket.venVsLg_crd35.p0.push(pK1); bucket.venVsLg_crd35.p1.push(pK2); bucket.venVsLg_crd35.y.push(yK);
        }
      }

      // M3: Venue + Opponent residual H2H at same ground (past 5-8 years, heavy shrinkage K=10, residual over expectation)
      const vKey = `${m.league}::${m.home}::${m.away}`;
      const vList = (venueH2HMap.get(vKey) || []).filter((r) => m.ts - r.ts <= 8 * 365 * 86400000);
      if (vList.length >= 2) {
        let wSum = 0, wDiffResid = 0, wTotResid = 0;
        for (const r of vList) {
          const ageYrs = Math.max(0, (m.ts - r.ts) / (365 * 86400000));
          const w = Math.exp(-0.25 * ageYrs);
          wSum += w;
          wDiffResid += w * ((r.hg - r.ag) - (r.expHg - r.expAg));
          wTotResid += w * ((r.hg + r.ag) - (r.expHg + r.expAg));
        }
        const shrunkDiffResid = wDiffResid / (wSum + 10.0); // heavy shrinkage K=10
        const shrunkTotResid = wTotResid / (wSum + 12.0);
        const lam3 = clamp(lam1 * Math.exp(0.08 * shrunkDiffResid + 0.04 * shrunkTotResid), 0.3, 4.5);
        const mu3 = clamp(mu1 * Math.exp(-0.08 * shrunkDiffResid + 0.04 * shrunkTotResid), 0.25, 4.0);
        const g3 = scoreGrid(lam3, mu3, rho);

        for (const bucket of [pooled, lgMetrics]) {
          bucket.h2hVsLg_1x2.b0.push(brier1x2(g1.pH, g1.pD, g1.pA, yRes));
          bucket.h2hVsLg_1x2.b1.push(brier1x2(g3.pH, g3.pD, g3.pA, yRes));
          bucket.h2hVsLg_1x2.l0.push(ll1x2(g1.pH, g1.pD, g1.pA, yRes));
          bucket.h2hVsLg_1x2.l1.push(ll1x2(g3.pH, g3.pD, g3.pA, yRes));
          bucket.h2hVsLg_1x2.p0.push(g1.pH); bucket.h2hVsLg_1x2.p1.push(g3.pH); bucket.h2hVsLg_1x2.y.push(yRes === 0 ? 1 : 0);

          bucket.h2hVsLg_o25.b0.push(brierBinary(g1.pO25, yO25));
          bucket.h2hVsLg_o25.b1.push(brierBinary(g3.pO25, yO25));
          bucket.h2hVsLg_o25.l0.push(llBinary(g1.pO25, yO25));
          bucket.h2hVsLg_o25.l1.push(llBinary(g3.pO25, yO25));
          bucket.h2hVsLg_o25.p0.push(g1.pO25); bucket.h2hVsLg_o25.p1.push(g3.pO25); bucket.h2hVsLg_o25.y.push(yO25);
        }
      }

      // Record venue meeting causally AFTER prediction
      venueH2HMap.set(vKey, [...vList, { ts: m.ts, hg: m.hg, ag: m.ag, expHg: lam1, expAg: mu1 }]);
    }

    // Update running league & team states causally AFTER match
    const curLAvgH = lSt.n > 0 ? Math.max(0.6, lSt.hg / lSt.n) : 1.5;
    const curLAvgA = lSt.n > 0 ? Math.max(0.5, lSt.ag / lSt.n) : 1.2;

    const decHAll = hSt.lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - hSt.lastTs) / 86400000)) : 1;
    const decAAll = aSt.lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - aSt.lastTs) / 86400000)) : 1;
    const decHV = hSt.hLastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - hSt.hLastTs) / 86400000)) : 1;
    const decAV = aSt.aLastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - aSt.aLastTs) / 86400000)) : 1;

    hSt.allN++; hSt.allW = hSt.allW * decHAll + 1;
    hSt.allGfRatio = hSt.allGfRatio * decHAll + (m.hg / curLAvgH);
    hSt.allGaRatio = hSt.allGaRatio * decHAll + (m.ag / curLAvgA);
    hSt.lastTs = m.ts;
    hSt.hN++; hSt.hW = hSt.hW * decHV + 1;
    hSt.hGfRatio = hSt.hGfRatio * decHV + (m.hg / curLAvgH);
    hSt.hGaRatio = hSt.hGaRatio * decHV + (m.ag / curLAvgA);
    hSt.hLastTs = m.ts;

    aSt.allN++; aSt.allW = aSt.allW * decAAll + 1;
    aSt.allGfRatio = aSt.allGfRatio * decAAll + (m.ag / curLAvgA);
    aSt.allGaRatio = aSt.allGaRatio * decAAll + (m.hg / curLAvgH);
    aSt.lastTs = m.ts;
    aSt.aN++; aSt.aW = aSt.aW * decAV + 1;
    aSt.aGfRatio = aSt.aGfRatio * decAV + (m.ag / curLAvgA);
    aSt.aGaRatio = aSt.aGaRatio * decAV + (m.hg / curLAvgH);
    aSt.aLastTs = m.ts;

    if (m.hc !== null && m.ac !== null) {
      const curCH = lSt.cN > 0 ? Math.max(2, lSt.hc / lSt.cN) : 5.5;
      const curCA = lSt.cN > 0 ? Math.max(2, lSt.ac / lSt.cN) : 4.5;
      const dHc = hSt.cLastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - hSt.cLastTs) / 86400000)) : 1;
      const dAc = aSt.cLastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - aSt.cLastTs) / 86400000)) : 1;
      hSt.cAllN++; hSt.cAllW = hSt.cAllW * dHc + 1; hSt.cAllForRatio = hSt.cAllForRatio * dHc + m.hc / curCH; hSt.cAllAgRatio = hSt.cAllAgRatio * dHc + m.ac / curCA;
      hSt.cHN++; hSt.cHW = hSt.cHW * dHc + 1; hSt.cHForRatio = hSt.cHForRatio * dHc + m.hc / curCH; hSt.cHAgRatio = hSt.cHAgRatio * dHc + m.ac / curCA;
      hSt.cLastTs = m.ts;
      aSt.cAllN++; aSt.cAllW = aSt.cAllW * dAc + 1; aSt.cAllForRatio = aSt.cAllForRatio * dAc + m.ac / curCA; aSt.cAllAgRatio = aSt.cAllAgRatio * dAc + m.hc / curCH;
      aSt.cAN++; aSt.cAW = aSt.cAW * dAc + 1; aSt.cAForRatio = aSt.cAForRatio * dAc + m.ac / curCA; aSt.cAAgRatio = aSt.cAAgRatio * dAc + m.hc / curCH;
      aSt.cLastTs = m.ts;
      lSt.cN++; lSt.hc += m.hc; lSt.ac += m.ac;
      gCN++; gHc += m.hc; gAc += m.ac;
    }

    if (m.hy !== null && m.ay !== null) {
      const hc = m.hy + (m.hr ?? 0), ac = m.ay + (m.ar ?? 0);
      const curKH = lSt.kN > 0 ? Math.max(0.8, lSt.hk / lSt.kN) : 2.0;
      const curKA = lSt.kN > 0 ? Math.max(0.8, lSt.ak / lSt.kN) : 2.1;
      const dHk = hSt.kLastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - hSt.kLastTs) / 86400000)) : 1;
      const dAk = aSt.kLastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - aSt.kLastTs) / 86400000)) : 1;
      hSt.kAllN++; hSt.kAllW = hSt.kAllW * dHk + 1; hSt.kAllForRatio = hSt.kAllForRatio * dHk + hc / curKH; hSt.kAllAgRatio = hSt.kAllAgRatio * dHk + ac / curKA;
      hSt.kHN++; hSt.kHW = hSt.kHW * dHk + 1; hSt.kHForRatio = hSt.kHForRatio * dHk + hc / curKH; hSt.kHAgRatio = hSt.kHAgRatio * dHk + ac / curKA;
      hSt.kLastTs = m.ts;
      aSt.kAllN++; aSt.kAllW = aSt.kAllW * dAk + 1; aSt.kAllForRatio = aSt.kAllForRatio * dAk + ac / curKA; aSt.kAllAgRatio = aSt.kAllAgRatio * dAk + hc / curKH;
      aSt.kAN++; aSt.kAW = aSt.kAW * dAk + 1; aSt.kAForRatio = aSt.kAForRatio * dAk + ac / curKA; aSt.kAAgRatio = aSt.kAAgRatio * dAk + hc / curKH;
      aSt.kLastTs = m.ts;
      lSt.kN++; lSt.hk += hc; lSt.ak += ac;
      gKN++; gHk += hc; gAk += ac;
    }

    lSt.n++; lSt.hg += m.hg; lSt.ag += m.ag;
    gN++; gHg += m.hg; gAg += m.ag;
  }

  console.log('\n--- POOLED WALK-FORWARD RESULTS (ALL LEAGUES, CAUSAL) ---');
  for (const [k, acc] of Object.entries(pooled)) {
    console.log(JSON.stringify(summarizeComparison(`POOLED_${k}`, acc)));
  }

  console.log('\n--- PER-LEAGUE WALK-FORWARD SUMMARY (E0, D1, SP1, I1, F1) ---');
  for (const lg of ['E0', 'D1', 'SP1', 'I1', 'F1']) {
    const b = byLeague.get(lg)!;
    console.log(`League ${lg}:`);
    for (const k of ['lgVsGlob_1x2', 'lgVsGlob_o25', 'lgVsGlob_cor95', 'venVsLg_1x2', 'venVsLg_o25', 'venVsLg_tgH15', 'venVsLg_tgA05', 'venVsLg_cor95', 'venVsLg_crd35'] as const) {
      console.log('  ' + JSON.stringify(summarizeComparison(k, b[k])));
    }
  }

  // Empirical League Cards H/A split check
  console.log('\n--- EMPIRICAL CARDS H/A SPLIT PER LEAGUE ---');
  for (const lg of fdLeagues) {
    const ls = leagueMap.get(lg)!;
    console.log(`  ${lg}: N=${ls.kN} avgHomeCards=${(ls.hk / Math.max(1, ls.kN)).toFixed(3)} avgAwayCards=${(ls.ak / Math.max(1, ls.kN)).toFixed(3)} away/home=${((ls.ak / Math.max(1, ls.kN)) / (ls.hk / Math.max(1, ls.kN))).toFixed(3)}`);
  }

  // Chelsea Stadium-Specific Empirical Report (from live-fetched E0 2018-2026 & E0 league average)
  const e0L = leagueMap.get('E0')!;
  const plAvgH = e0L.hg / e0L.n, plAvgA = e0L.ag / e0L.n;
  const plAvgCH = e0L.hc / e0L.cN, plAvgCA = e0L.ac / e0L.cN;
  const plAvgKH = e0L.hk / e0L.kN, plAvgKA = e0L.ak / e0L.kN;
  console.log('\n--- CHELSEA HOME VS AWAY STADIUM PROFILE (LIVE E0 2018-2026) ---');
  console.log(`  PL Home avg: ${plAvgH.toFixed(3)} GF, ${plAvgA.toFixed(3)} GA | Corners: ${plAvgCH.toFixed(2)}/${plAvgCA.toFixed(2)} | Cards: ${plAvgKH.toFixed(2)}/${plAvgKA.toFixed(2)}`);
  console.log(`  Chelsea HOME (N=${chelseaStats.allH.n}): ${(chelseaStats.allH.gf / chelseaStats.allH.n).toFixed(3)} GF, ${(chelseaStats.allH.ga / chelseaStats.allH.n).toFixed(3)} GA | Corners ${(chelseaStats.allH.cf / chelseaStats.allH.n).toFixed(2)}/${(chelseaStats.allH.ca / chelseaStats.allH.n).toFixed(2)} | Cards ${(chelseaStats.allH.kf / chelseaStats.allH.n).toFixed(2)}/${(chelseaStats.allH.ka / chelseaStats.allH.n).toFixed(2)}`);
  console.log(`  Chelsea AWAY (N=${chelseaStats.allA.n}): ${(chelseaStats.allA.gf / chelseaStats.allA.n).toFixed(3)} GF, ${(chelseaStats.allA.ga / chelseaStats.allA.n).toFixed(3)} GA | Corners ${(chelseaStats.allA.cf / chelseaStats.allA.n).toFixed(2)}/${(chelseaStats.allA.ca / chelseaStats.allA.n).toFixed(2)} | Cards ${(chelseaStats.allA.kf / chelseaStats.allA.n).toFixed(2)}/${(chelseaStats.allA.ka / chelseaStats.allA.n).toFixed(2)}`);

  // Compute Chelsea v Liverpool from LIVE DB team venue split vs pooled (using DB matches pre-kickoff 2026-12-05)
  const chelseaFix = fbFixtures.find((f) => /chelsea/i.test(f.homeTeam.name) && /liverpool/i.test(f.awayTeam.name));
  if (chelseaFix) {
    const chDb = matchesStore.getTeamStatsSync(chelseaFix.homeTeam, chelseaFix.kickoffTime, 'E0');
    const lvDb = matchesStore.getTeamStatsSync(chelseaFix.awayTeam, chelseaFix.kickoffTime, 'E0');
    const chHistory = await matchesStore.getTeamHistoryAndForm(chelseaFix.homeTeam, chelseaFix.kickoffTime);
    const lvHistory = await matchesStore.getTeamHistoryAndForm(chelseaFix.awayTeam, chelseaFix.kickoffTime);
    const e0Goals = cal.leagues.E0.goals;
    console.log('\n--- CHELSEA v LIVERPOOL LIVE DB VENUE SPLIT CHECK (up to 2026-12-05) ---');
    console.log('  Chelsea homeSplit (current DB window):', JSON.stringify(chHistory.homeSplit), 'awaySplit:', JSON.stringify(chHistory.awaySplit));
    console.log('  Liverpool homeSplit (current DB window):', JSON.stringify(lvHistory.homeSplit), 'awaySplit:', JSON.stringify(lvHistory.awaySplit));
    // Compute shrunk venue split ratings using homeSplit / awaySplit vs pooled
    const chH = chHistory.homeSplit, chA = chHistory.awaySplit;
    const lvH = lvHistory.homeSplit, lvA = lvHistory.awaySplit;
    const chPoolGF = chDb.attackRating, chPoolGA = chDb.defenseRating;
    const lvPoolGF = lvDb.attackRating, lvPoolGA = lvDb.defenseRating;
    const chVenAtk = ((chH.matchesCount * (chH.goalsFor / Math.max(1, chH.matchesCount) / e0Goals.avgHomeGoals)) + 16 * chPoolGF) / (chH.matchesCount + 16);
    const chVenDef = ((chH.matchesCount * (chH.goalsAgainst / Math.max(1, chH.matchesCount) / e0Goals.avgAwayGoals)) + 16 * chPoolGA) / (chH.matchesCount + 16);
    const lvVenAtk = ((lvA.matchesCount * (lvA.goalsFor / Math.max(1, lvA.matchesCount) / e0Goals.avgAwayGoals)) + 16 * lvPoolGF) / (lvA.matchesCount + 16);
    const lvVenDef = ((lvA.matchesCount * (lvA.goalsAgainst / Math.max(1, lvA.matchesCount) / e0Goals.avgHomeGoals)) + 16 * lvPoolGA) / (lvA.matchesCount + 16);
    const lamPooled = e0Goals.avgHomeGoals * chPoolGF * lvPoolGA;
    const muPooled = e0Goals.avgAwayGoals * lvPoolGF * chPoolGA;
    const lamVenue = e0Goals.avgHomeGoals * chVenAtk * lvVenDef;
    const muVenue = e0Goals.avgAwayGoals * lvVenAtk * chVenDef;
    const gP = scoreGrid(lamPooled, muPooled, e0Goals.dixonColesRho);
    const gV = scoreGrid(lamVenue, muVenue, e0Goals.dixonColesRho);
    console.log(`  Chelsea vs Liverpool (WITHOUT team-specific venue split): homeXg=${lamPooled.toFixed(3)}, awayXg=${muPooled.toFixed(3)}, P(Liv 0)=${(1 - gP.pAO05).toFixed(4)}, P(Liv 1+)=${gP.pAO05.toFixed(4)}`);
    console.log(`  Chelsea vs Liverpool (WITH team-specific venue split K=16): homeXg=${lamVenue.toFixed(3)}, awayXg=${muVenue.toFixed(3)}, P(Liv 0)=${(1 - gV.pAO05).toFixed(4)}, P(Liv 1+)=${gV.pAO05.toFixed(4)}`);
  }

  console.log('\n=== 5. BACKTEST SELECTION STRATEGY: OLD (RAW PROB) vs NEW (LIFT x CONF + REAL PRICE EDGE + DIVERSITY) ===');
  // Walk-forward across live-fetched matches with closing/pre-match odds (2021-2026)
  // Evaluate topPick per fixture from eligible markets clearing >= 70% threshold (or real +EV priced lines):
  // Candidate markets evaluated per match:
  //   1X2_HOME, 1X2_AWAY, DC_1X, DC_X2, DC_12,
  //   TOTAL_GOALS_O15, TOTAL_GOALS_O25, TOTAL_GOALS_U25, TOTAL_GOALS_U35,
  //   TEAM_GOALS_HOME_O05, TEAM_GOALS_HOME_O15, TEAM_GOALS_AWAY_O05, TEAM_GOALS_AWAY_O15,
  //   BTTS_YES, BTTS_NO, CORNERS_O85, CORNERS_O95, CORNERS_U105, CARDS_O25, CARDS_O35
  const recentMatches = allCsvMatches.filter((m) => m.ts >= Date.UTC(2020, 7, 1));
  const simTeam = new Map<string, TeamSplitState>();
  const simLeague = new Map<string, { n: number; hg: number; ag: number; hW: number; dW: number; aW: number; o15: number; o25: number; u35: number; btts: number; hc: number; ac: number; cN: number; cO85: number; cO95: number; cU105: number; kN: number; hk: number; ak: number; kO25: number; kO35: number }>();

  let oldN = 0, oldHits = 0, oldBrierSum = 0;
  let newN = 0, newHits = 0, newBrierSum = 0;
  const oldMix: Record<string, number> = {};
  const newMix: Record<string, number> = {};

  // Group into daily slates for diversity cap enforcement
  const byDay = new Map<string, CsvMatch[]>();
  for (const m of allCsvMatches) {
    const dayKey = new Date(m.ts).toISOString().slice(0, 10);
    if (!byDay.has(dayKey)) byDay.set(dayKey, []);
    byDay.get(dayKey)!.push(m);
  }
  const sortedDays = Array.from(byDay.keys()).sort();

  for (const day of sortedDays) {
    const dayMatches = byDay.get(day)!;
    const isEvalDay = day >= '2021-08-01';

    interface SimCand {
      code: string;
      prob: number;
      baseRate: number;
      lift: number;
      odds: number | null;
      ev: number | null;
      newScore: number;
      outcome: 0 | 1;
    }

    const oldSlate: Array<{ league: string; best: SimCand | null; cands: SimCand[] }> = [];
    const newSlate: Array<{ league: string; best: SimCand | null; cands: SimCand[] }> = [];

    for (const m of dayMatches) {
      let ls = simLeague.get(m.league);
      if (!ls) {
        ls = { n: 0, hg: 0, ag: 0, hW: 0, dW: 0, aW: 0, o15: 0, o25: 0, u35: 0, btts: 0, hc: 0, ac: 0, cN: 0, cO85: 0, cO95: 0, cU105: 0, kN: 0, hk: 0, ak: 0, kO25: 0, kO35: 0 };
        simLeague.set(m.league, ls);
      }
      const hKey = `${m.league}::${m.home}`, aKey = `${m.league}::${m.away}`;
      let hs = simTeam.get(hKey); if (!hs) { hs = initTeamState(); simTeam.set(hKey, hs); }
      let as = simTeam.get(aKey); if (!as) { as = initTeamState(); simTeam.set(aKey, as); }

      if (isEvalDay && ls.n >= 150 && hs.allN >= 10 && as.allN >= 10) {
        const dH = hs.lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - hs.lastTs) / 86400000)) : 1;
        const dA = as.lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - as.lastTs) / 86400000)) : 1;
        const wH = hs.allW * dH, wA = as.allW * dA;
        const hAtk = ((hs.allGfRatio * dH) + 14) / (wH + 14);
        const hDef = ((hs.allGaRatio * dH) + 14) / (wH + 14);
        const aAtk = ((as.allGfRatio * dA) + 14) / (wA + 14);
        const aDef = ((as.allGaRatio * dA) + 14) / (wA + 14);

        const avgH = ls.hg / ls.n, avgA = ls.ag / ls.n;
        const lam = clamp(avgH * Math.pow(hAtk, 0.85) * Math.pow(aDef, 0.85), 0.3, 4.5);
        const mu = clamp(avgA * Math.pow(aAtk, 0.85) * Math.pow(hDef, 0.85), 0.25, 4.0);
        const rho = cal.leagues[m.league]?.goals?.dixonColesRho ?? -0.05;

        // Compute probabilities across families
        let totP = 0; const mat: number[][] = [];
        for (let h = 0; h <= 8; h++) {
          mat[h] = [];
          for (let a = 0; a <= 8; a++) {
            const p = poissonProb(lam, h) * poissonProb(mu, a) * dixonColesTau(h, a, lam, mu, rho);
            mat[h][a] = p; totP += p;
          }
        }
        let pH = 0, pD = 0, pA = 0, pO15 = 0, pO25 = 0, pU25 = 0, pU35 = 0, pBtts = 0;
        let pHO05 = 0, pHO15 = 0, pAO05 = 0, pAO15 = 0, pMG24 = 0;
        for (let h = 0; h <= 8; h++) {
          for (let a = 0; a <= 8; a++) {
            const p = mat[h][a] / totP;
            if (h > a) pH += p; else if (h === a) pD += p; else pA += p;
            if (h + a > 1.5) pO15 += p;
            if (h + a > 2.5) pO25 += p; else pU25 += p;
            if (h + a < 3.5) pU35 += p;
            if (h + a >= 2 && h + a <= 4) pMG24 += p;
            if (h >= 1 && a >= 1) pBtts += p;
            if (h > 0.5) pHO05 += p;
            if (h > 1.5) pHO15 += p;
            if (a > 0.5) pAO05 += p;
            if (a > 1.5) pAO15 += p;
          }
        }
        // Apply simple calibration (mild shrinkage toward base rate)
        const plattShrink = (p: number) => DixonColesV25Engine.sigmoid(0.95 * DixonColesV25Engine.logit(clamp(p, 0.02, 0.98)));

        const baseH = ls.hW / ls.n, baseD = ls.dW / ls.n, baseA = ls.aW / ls.n;
        const baseO15 = ls.o15 / ls.n, baseO25 = ls.o25 / ls.n, baseU35 = ls.u35 / ls.n, baseBtts = ls.btts / ls.n;
        const baseHO05 = 1 - Math.exp(-avgH), baseHO15 = 1 - Math.exp(-avgH) * (1 + avgH);
        const baseAO05 = 1 - Math.exp(-avgA), baseAO15 = 1 - Math.exp(-avgA) * (1 + avgA);
        const baseMG24 = poissonProb(avgH + avgA, 2) + poissonProb(avgH + avgA, 3) + poissonProb(avgH + avgA, 4);

        const devig1x2 = (m.oddH && m.oddD && m.oddA && m.oddH > 1 && m.oddD > 1 && m.oddA > 1)
          ? (() => { const s = 1 / m.oddH + 1 / m.oddD + 1 / m.oddA; return [(1 / m.oddH) / s, (1 / m.oddD) / s, (1 / m.oddA) / s]; })()
          : null;
        const devigOU = (m.oddO25 && m.oddU25 && m.oddO25 > 1 && m.oddU25 > 1)
          ? (() => { const s = 1 / m.oddO25 + 1 / m.oddU25; return [(1 / m.oddO25) / s, (1 / m.oddU25) / s]; })()
          : null;

        const rawList: Array<{ code: string; rawP: number; base: number; odds: number | null; devig: number | null; y: 0 | 1; minProb?: number }> = [
          { code: '1X2_HOME', rawP: pH, base: baseH, odds: m.oddH, devig: devig1x2 ? devig1x2[0] : null, y: m.hg > m.ag ? 1 : 0 },
          { code: '1X2_AWAY', rawP: pA, base: baseA, odds: m.oddA, devig: devig1x2 ? devig1x2[2] : null, y: m.ag > m.hg ? 1 : 0 },
          { code: 'DC_1X', rawP: pH + pD, base: baseH + baseD, odds: null, devig: null, y: m.hg >= m.ag ? 1 : 0 },
          { code: 'DC_X2', rawP: pA + pD, base: baseA + baseD, odds: null, devig: null, y: m.ag >= m.hg ? 1 : 0 },
          { code: 'TOTAL_GOALS_O15', rawP: pO15, base: baseO15, odds: null, devig: null, y: m.hg + m.ag > 1.5 ? 1 : 0 },
          { code: 'TOTAL_GOALS_O25', rawP: pO25, base: baseO25, odds: m.oddO25, devig: devigOU ? devigOU[0] : null, y: m.hg + m.ag > 2.5 ? 1 : 0 },
          { code: 'TOTAL_GOALS_U25', rawP: pU25, base: 1 - baseO25, odds: m.oddU25, devig: devigOU ? devigOU[1] : null, y: m.hg + m.ag < 2.5 ? 1 : 0 },
          { code: 'TOTAL_GOALS_U35', rawP: pU35, base: baseU35, odds: null, devig: null, y: m.hg + m.ag < 3.5 ? 1 : 0 },
          { code: 'TEAM_GOALS_HOME_O05', rawP: pHO05, base: baseHO05, odds: null, devig: null, y: m.hg > 0 ? 1 : 0 },
          { code: 'TEAM_GOALS_HOME_O15', rawP: pHO15, base: baseHO15, odds: null, devig: null, y: m.hg > 1 ? 1 : 0 },
          { code: 'TEAM_GOALS_AWAY_O05', rawP: pAO05, base: baseAO05, odds: null, devig: null, y: m.ag > 0 ? 1 : 0 },
          { code: 'TEAM_GOALS_AWAY_O15', rawP: pAO15, base: baseAO15, odds: null, devig: null, y: m.ag > 1 ? 1 : 0 },
          { code: 'BTTS_YES', rawP: pBtts, base: baseBtts, odds: null, devig: null, y: m.hg > 0 && m.ag > 0 ? 1 : 0 },
          { code: 'MULTI_GOALS_2_4', rawP: pMG24, base: baseMG24, odds: null, devig: null, y: (m.hg + m.ag >= 2 && m.hg + m.ag <= 4) ? 1 : 0, minProb: 0.60 },
        ];

        if (m.hc !== null && m.ac !== null && ls.cN >= 100 && hs.cAllN >= 6 && as.cAllN >= 6) {
          const cHW = hs.cAllW * dH, cAW = as.cAllW * dA;
          const hCF = ((hs.cAllForRatio * dH) + 8) / (cHW + 8);
          const hCA = ((hs.cAllAgRatio * dH) + 8) / (cHW + 8);
          const aCF = ((as.cAllForRatio * dA) + 8) / (cAW + 8);
          const aCA = ((as.cAllAgRatio * dA) + 8) / (cAW + 8);
          const expC = (ls.hc / ls.cN) * hCF * aCA + (ls.ac / ls.cN) * aCF * hCA;
          const cAlpha = cal.leagues[m.league]?.corners?.overdispersionAlpha ?? 0.085;
          rawList.push({ code: 'CORNERS_O85', rawP: nbOver(expC, 8.5, cAlpha), base: ls.cO85 / ls.cN, odds: null, devig: null, y: (m.hc + m.ac) > 8.5 ? 1 : 0 });
          rawList.push({ code: 'CORNERS_O95', rawP: nbOver(expC, 9.5, cAlpha), base: ls.cO95 / ls.cN, odds: null, devig: null, y: (m.hc + m.ac) > 9.5 ? 1 : 0 });
        }

        const candsOld: SimCand[] = [];
        const candsNew: SimCand[] = [];
        for (const r of rawList) {
          const prob = plattShrink(r.rawP);
          const minP = r.minProb ?? 0.70;
          if (prob < minP) continue;
          const edgeBase = prob - r.base;
          if (edgeBase <= 0.02) continue;
          const ev = (r.odds && r.odds > 1 && r.devig) ? (prob * r.odds - 1) : null;
          if (r.odds && (ev === null || ev <= 0 || prob <= r.devig!)) continue;

          const lift = (prob - r.base) / Math.max(0.08, 1 - r.base); // normalized lift over base rate (bounded [0..1])
          const oddsEdgeBonus = ev !== null && ev > 0 ? Math.min(0.40, (prob - (r.devig ?? prob)) * 2.5 + ev * 0.8) : 0;
          const confWeight = prob; // calibrated confidence proxy
          const newScore = lift * confWeight + oddsEdgeBonus;
          const item: SimCand = { code: r.code, prob, baseRate: r.base, lift, odds: r.odds, ev, newScore, outcome: r.y };
          candsOld.push(item);
          candsNew.push(item);
        }

        candsOld.sort((a, b) => {
          const aEv = a.ev && a.ev > 0 ? 1 : 0;
          const bEv = b.ev && b.ev > 0 ? 1 : 0;
          if (bEv !== aEv) return bEv - aEv;
          if (aEv && bEv) return (b.ev ?? 0) - (a.ev ?? 0);
          return b.prob - a.prob;
        });

        candsNew.sort((a, b) => b.newScore - a.newScore);

        oldSlate.push({ league: m.league, best: candsOld[0] || null, cands: candsOld });
        newSlate.push({ league: m.league, best: candsNew[0] || null, cands: candsNew });
      }

      // Causal update
      const curH = ls.n > 0 ? Math.max(0.6, ls.hg / ls.n) : 1.5;
      const curA = ls.n > 0 ? Math.max(0.5, ls.ag / ls.n) : 1.2;
      const dH = hs.lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - hs.lastTs) / 86400000)) : 1;
      const dA = as.lastTs > 0 ? Math.exp(-DECAY_RATE * Math.max(0, (m.ts - as.lastTs) / 86400000)) : 1;
      hs.allN++; hs.allW = hs.allW * dH + 1; hs.allGfRatio = hs.allGfRatio * dH + m.hg / curH; hs.allGaRatio = hs.allGaRatio * dH + m.ag / curA; hs.lastTs = m.ts;
      as.allN++; as.allW = as.allW * dA + 1; as.allGfRatio = as.allGfRatio * dA + m.ag / curA; as.allGaRatio = as.allGaRatio * dA + m.hg / curH; as.lastTs = m.ts;
      ls.n++; ls.hg += m.hg; ls.ag += m.ag;
      if (m.hg > m.ag) ls.hW++; else if (m.hg === m.ag) ls.dW++; else ls.aW++;
      if (m.hg + m.ag > 1.5) ls.o15++;
      if (m.hg + m.ag > 2.5) ls.o25++;
      if (m.hg + m.ag < 3.5) ls.u35++;
      if (m.hg > 0 && m.ag > 0) ls.btts++;
      if (m.hc !== null && m.ac !== null) {
        const curCH = ls.cN > 0 ? Math.max(2, ls.hc / ls.cN) : 5.5;
        const curCA = ls.cN > 0 ? Math.max(2, ls.ac / ls.cN) : 4.5;
        hs.cAllN++; hs.cAllW = hs.cAllW * dH + 1; hs.cAllForRatio = hs.cAllForRatio * dH + m.hc / curCH; hs.cAllAgRatio = hs.cAllAgRatio * dH + m.ac / curCA;
        as.cAllN++; as.cAllW = as.cAllW * dA + 1; as.cAllForRatio = as.cAllForRatio * dA + m.ac / curCA; as.cAllAgRatio = as.cAllAgRatio * dA + m.hc / curCH;
        ls.cN++; ls.hc += m.hc; ls.ac += m.ac;
        if (m.hc + m.ac > 8.5) ls.cO85++;
        if (m.hc + m.ac > 9.5) ls.cO95++;
        if (m.hc + m.ac < 10.5) ls.cU105++;
      }
    }

    // Apply slate diversity rules on newSlate: <= 30% same market AND <= 2 identical picks per league
    if (isEvalDay && newSlate.length > 0) {
      for (const s of oldSlate) {
        if (!s.best) continue;
        oldN++; oldHits += s.best.outcome; oldBrierSum += brierBinary(s.best.prob, s.best.outcome);
        oldMix[s.best.code] = (oldMix[s.best.code] || 0) + 1;
      }

      // Enforce <= 30% market cap + <= 2 per league on newSlate
      const chosen = [...newSlate];
      for (let it = 0; it < 200; it++) {
        const active = chosen.filter((x) => x.best !== null);
        if (active.length <= 1) break;
        const mktCap = Math.max(1, Math.floor(active.length * 0.30));
        const mktCounts: Record<string, number> = {};
        const lgMktCounts: Record<string, number> = {};
        for (const a of active) {
          mktCounts[a.best!.code] = (mktCounts[a.best!.code] || 0) + 1;
          const lk = `${a.league}::${a.best!.code}`;
          lgMktCounts[lk] = (lgMktCounts[lk] || 0) + 1;
        }
        const badMkt = Object.entries(mktCounts).find(([, c]) => c > mktCap)?.[0];
        const badLgMkt = Object.entries(lgMktCounts).find(([, c]) => c > 2)?.[0];
        if (!badMkt && !badLgMkt) break;

        const targetHolders = active
          .filter((a) => (badLgMkt ? `${a.league}::${a.best!.code}` === badLgMkt : a.best!.code === badMkt))
          .sort((a, b) => a.best!.newScore - b.best!.newScore);
        let fixed = false;
        for (const h of targetHolders) {
          const alt = h.cands.find((c) => {
            if (c.code === h.best!.code) return false;
            if ((mktCounts[c.code] || 0) >= mktCap) return false;
            if ((lgMktCounts[`${h.league}::${c.code}`] || 0) >= 2) return false;
            return true;
          });
          if (alt) { h.best = alt; fixed = true; break; }
        }
        if (!fixed && targetHolders[0]) {
          targetHolders[0].best = null;
        }
      }

      for (const s of chosen) {
        if (!s.best) continue;
        newN++; newHits += s.best.outcome; newBrierSum += brierBinary(s.best.prob, s.best.outcome);
        newMix[s.best.code] = (newMix[s.best.code] || 0) + 1;
      }
    }
  }

  console.log(`Walk-Forward OLD Selection: N=${oldN}, HitRate=${((oldHits / Math.max(1, oldN)) * 100).toFixed(2)}%, Brier=${(oldBrierSum / Math.max(1, oldN)).toFixed(5)}`);
  console.log('OLD Market Mix:', oldMix);
  console.log(`Walk-Forward NEW Selection (Lift x Conf + Real Odds Edge + Diversity): N=${newN}, HitRate=${((newHits / Math.max(1, newN)) * 100).toFixed(2)}%, Brier=${(newBrierSum / Math.max(1, newN)).toFixed(5)}`);
  console.log('NEW Market Mix:', newMix);
}

main().catch((e) => { console.error(e); process.exit(1); });
