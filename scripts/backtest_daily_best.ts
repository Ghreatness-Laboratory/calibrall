import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parse } from 'csv-parse/sync';
import { parseLondonCsvDateTime, parseBrazilCsvDate } from '../src/lib/data/backfillCatalog';
import { getLeagueCalibratedConfig, getLeagueCapabilities } from '../src/lib/prediction/calibratedParams';
import { getMarketBaseline } from '../src/lib/prediction/baselines';
import { checkMarketGating } from '../src/lib/prediction/marketGating';
import { getMarketFamily, evaluateFixtureMarkets } from '../src/lib/prediction/marketSelection';
import { isDisabledRecommendationMarket } from '../src/lib/markets';
import { settleSingleLeg } from '../src/lib/slips/dailySlipRecord';
import type { FixtureContext, MarketPrediction, VerifiedMatchOdds } from '../src/types';

const CACHE_DIR = path.join('/tmp', 'fdco_cache');
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

const DIVISIONS: Array<{ div: string; compCode: string }> = [
  { div: 'E0', compCode: 'PL' },
  { div: 'E1', compCode: 'ELC' },
  { div: 'SP1', compCode: 'PD' },
  { div: 'D1', compCode: 'BL1' },
  { div: 'I1', compCode: 'SA' },
  { div: 'F1', compCode: 'FL1' },
];

const SEASONS = ['2324', '2425', '2526'];
const OOS_START_DATE = '2024-08-01';
const N_VALUES = [3, 4, 5, 6, 7, 8, 10] as const;
const Z_90 = 1.6448536269514722;

interface ParsedMatch {
  id: string;
  compCode: string;
  season: string;
  kickoffTime: string;
  kickoffDate: string;
  homeTeam: string;
  awayTeam: string;
  fthg: number;
  ftag: number;
  hthg: number | null;
  htag: number | null;
  hc: number | null;
  ac: number | null;
  hy: number | null;
  ay: number | null;
  hr: number | null;
  ar: number | null;
  referee: string | null;
  odds: VerifiedMatchOdds;
}

interface DailyPickOutcome {
  dateKey: string;
  compCode: string;
  season: string;
  calibratedProbability: number;
  liftOverBaseRate: number;
  status: 'WON' | 'LOST' | 'PUSH' | 'VOID';
}

async function fetchCsvWithCache(division: string, season: string): Promise<string | null> {
  const candidates = [
    path.join(CACHE_DIR, `${season}_${division}.csv`),
    path.join(CACHE_DIR, `${division}_${season}.csv`),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf-8');
  }
  const url = `https://football-data.co.uk/mmz4281/${season}/${division}.csv`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Calibrall/1.0 (Walk-Forward Backtest)' },
  });
  if (!res.ok) return null;
  const text = await res.text();
  fs.writeFileSync(candidates[0], text, 'utf-8');
  return text;
}

function parseOdd(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const v = parseFloat(raw);
  return Number.isFinite(v) && v >= 1.02 ? v : undefined;
}

function parseIntOrNull(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return null;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? v : null;
}

function parseDivisionSeason(div: string, compCode: string, season: string, csvText: string): ParsedMatch[] {
  const clean = csvText.replace(/^\uFEFF/, '').trim();
  const rows: Record<string, string>[] = parse(clean, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    quote: '"',
    trim: true,
    relax_column_count: true,
  });

  const out: ParsedMatch[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const homeTeam = r['HomeTeam']?.trim();
    const awayTeam = r['AwayTeam']?.trim();
    const rawDate = r['Date']?.trim();
    if (!homeTeam || !awayTeam || !rawDate) continue;

    const fthg = parseInt(r['FTHG'], 10);
    const ftag = parseInt(r['FTAG'], 10);
    if (!Number.isFinite(fthg) || !Number.isFinite(ftag)) continue;

    const kickoffTime =
      parseLondonCsvDateTime(rawDate, r['Time']?.trim() || null) || parseBrazilCsvDate(rawDate);
    if (!kickoffTime) continue;

    const h = parseOdd(r['AvgH']) ?? parseOdd(r['B365H']) ?? parseOdd(r['PSH']);
    const d = parseOdd(r['AvgD']) ?? parseOdd(r['B365D']) ?? parseOdd(r['PSD']);
    const a = parseOdd(r['AvgA']) ?? parseOdd(r['B365A']) ?? parseOdd(r['PSA']);
    const o25 = parseOdd(r['Avg>2.5']) ?? parseOdd(r['B365>2.5']) ?? parseOdd(r['P>2.5']);
    const u25 = parseOdd(r['Avg<2.5']) ?? parseOdd(r['B365<2.5']) ?? parseOdd(r['P<2.5']);

    const odds: VerifiedMatchOdds = {
      provider: 'football-data.co.uk',
      bookmakerName: r['AvgH'] ? 'MarketAvg' : 'Bet365',
      homeWin: h,
      draw: d,
      awayWin: a,
      over25Goals: o25,
      under25Goals: u25,
      isFresh: true,
    };

    out.push({
      id: `wf_${compCode}_${season}_${i}_${homeTeam}_${awayTeam}`,
      compCode,
      season,
      kickoffTime,
      kickoffDate: kickoffTime.slice(0, 10),
      homeTeam,
      awayTeam,
      fthg,
      ftag,
      hthg: parseIntOrNull(r['HTHG']),
      htag: parseIntOrNull(r['HTAG']),
      hc: parseIntOrNull(r['HC']),
      ac: parseIntOrNull(r['AC']),
      hy: parseIntOrNull(r['HY']),
      ay: parseIntOrNull(r['AY']),
      hr: parseIntOrNull(r['HR']),
      ar: parseIntOrNull(r['AR']),
      referee: r['Referee']?.trim() || null,
      odds,
    });
  }
  return out;
}

interface TeamHistoryEntry {
  date: string;
  isHome: boolean;
  gf: number;
  ga: number;
  cornersFor: number | null;
  cards: number | null;
  points: number;
}

interface TeamCausalState {
  matches: TeamHistoryEntry[];
  gfEwma: number;
  gaEwma: number;
  hgfEwma: number;
  hgaEwma: number;
  agfEwma: number;
  agaEwma: number;
}

async function runSingleLeague(compCode: string, targetSeasons?: Set<string>): Promise<{
  compCode: string;
  oosFixtures: number;
  oosQualified: number;
  oosDates: string[];
  picks: DailyPickOutcome[];
}> {
  const divEntry = DIVISIONS.find((d) => d.compCode === compCode);
  if (!divEntry) throw new Error(`Unknown league: ${compCode}`);

  const matches: ParsedMatch[] = [];
  for (const season of SEASONS) {
    const csv = await fetchCsvWithCache(divEntry.div, season);
    if (!csv) continue;
    matches.push(...parseDivisionSeason(divEntry.div, compCode, season, csv));
  }
  matches.sort((a, b) => a.kickoffTime.localeCompare(b.kickoffTime) || a.id.localeCompare(b.id));

  const teamMap = new Map<string, TeamCausalState>();
  const h2hMap = new Map<string, Array<{ home: string; hg: number; ag: number; date: string }>>();
  let lgHGoals = 1.48;
  let lgAGoals = 1.18;
  let lgN = 0;

  const getTeam = (name: string): TeamCausalState => {
    let t = teamMap.get(name);
    if (!t) {
      t = {
        matches: [],
        gfEwma: 1.35,
        gaEwma: 1.35,
        hgfEwma: 1.48,
        hgaEwma: 1.18,
        agfEwma: 1.18,
        agaEwma: 1.48,
      };
      teamMap.set(name, t);
    }
    return t;
  };

  const byDate = new Map<string, ParsedMatch[]>();
  for (const m of matches) {
    const arr = byDate.get(m.kickoffDate) ?? [];
    arr.push(m);
    byDate.set(m.kickoffDate, arr);
  }

  let oosFixtures = 0;
  let oosQualified = 0;
  const oosDatesSet = new Set<string>();
  const picks: DailyPickOutcome[] = [];

  for (const dateKey of Array.from(byDate.keys()).sort()) {
    const dayMatches = byDate.get(dateKey) || [];
    const isOos = dateKey >= OOS_START_DATE;

    if (isOos) {
      for (const m of dayMatches) {
        const shouldEval = !targetSeasons || targetSeasons.has(m.season);
        if (!shouldEval) continue;

        oosDatesSet.add(dateKey);
        oosFixtures++;

        const hState = getTeam(m.homeTeam);
        const aState = getTeam(m.awayTeam);
        if (hState.matches.length < 10 || aState.matches.length < 10) continue;

        const lgHomeMean = Math.max(0.9, lgN >= 20 ? lgHGoals : 1.48);
        const lgAwayMean = Math.max(0.75, lgN >= 20 ? lgAGoals : 1.18);

        const homeAttack = Math.max(0.55, Math.min(1.85, hState.hgfEwma / lgHomeMean));
        const homeDefense = Math.max(0.55, Math.min(1.85, hState.hgaEwma / lgAwayMean));
        const awayAttack = Math.max(0.55, Math.min(1.85, aState.agfEwma / lgAwayMean));
        const awayDefense = Math.max(0.55, Math.min(1.85, aState.agaEwma / lgHomeMean));

        const homeXg = Number(Math.max(0.35, Math.min(3.5, lgHomeMean * homeAttack * awayDefense)).toFixed(3));
        const awayXg = Number(Math.max(0.25, Math.min(3.2, lgAwayMean * awayAttack * homeDefense)).toFixed(3));

        const homeLast10 = hState.matches.slice(-10);
        const awayLast10 = aState.matches.slice(-10);
        const homeCorners = homeLast10.filter((x) => x.cornersFor !== null);
        const awayCorners = awayLast10.filter((x) => x.cornersFor !== null);
        const expCornersH =
          homeCorners.length >= 6
            ? homeCorners.reduce((s, x) => s + (x.cornersFor || 0), 0) / homeCorners.length
            : 5.1;
        const expCornersA =
          awayCorners.length >= 6
            ? awayCorners.reduce((s, x) => s + (x.cornersFor || 0), 0) / awayCorners.length
            : 4.5;
        const homeCards = homeLast10.filter((x) => x.cards !== null);
        const awayCards = awayLast10.filter((x) => x.cards !== null);
        const expCards =
          homeCards.length >= 6 && awayCards.length >= 6
            ? homeCards.reduce((s, x) => s + (x.cards || 0), 0) / homeCards.length +
              awayCards.reduce((s, x) => s + (x.cards || 0), 0) / awayCards.length
            : 3.9;

        const pairKey = [m.homeTeam, m.awayTeam].sort().join('||');
        const h2hHist = h2hMap.get(pairKey) || [];
        const homeLast5Ppg =
          hState.matches.slice(-5).reduce((s, x) => s + x.points, 0) / Math.min(5, hState.matches.length);
        const awayLast5Ppg =
          aState.matches.slice(-5).reduce((s, x) => s + x.points, 0) / Math.min(5, aState.matches.length);

        const cap = getLeagueCapabilities(compCode);
        const calCfg = getLeagueCalibratedConfig(compCode);
        const ctx: FixtureContext = {
          fixtureId: m.id,
          homeTeamName: m.homeTeam,
          awayTeamName: m.awayTeam,
          competitionCode: compCode,
          competitionName: compCode,
          kickoffTime: m.kickoffTime,
          homeAttackRating: homeAttack,
          homeDefenseRating: homeDefense,
          awayAttackRating: awayAttack,
          awayDefenseRating: awayDefense,
          homeXg,
          awayXg,
          expectedCornersHome: Number(expCornersH.toFixed(2)),
          expectedCornersAway: Number(expCornersA.toFixed(2)),
          expectedCards: Number(expCards.toFixed(2)),
          sampleSizeMatches: Math.min(hState.matches.length, aState.matches.length),
          homeSampleMatches: hState.matches.length,
          awaySampleMatches: aState.matches.length,
          hasRealTeamStrength: true,
          insufficientData: false,
          verifiedOdds: m.odds,
          homeAvgScored: homeLast10.reduce((s, x) => s + x.gf, 0) / homeLast10.length,
          homeAvgConceded: homeLast10.reduce((s, x) => s + x.ga, 0) / homeLast10.length,
          awayAvgScored: awayLast10.reduce((s, x) => s + x.gf, 0) / awayLast10.length,
          awayAvgConceded: awayLast10.reduce((s, x) => s + x.ga, 0) / awayLast10.length,
          homeRecentTotals: homeLast10.map((x) => x.gf + x.ga),
          awayRecentTotals: awayLast10.map((x) => x.gf + x.ga),
          h2hMeetingsCount: h2hHist.length,
          h2hAvgTotalGoals:
            h2hHist.length > 0
              ? h2hHist.reduce((s, x) => s + x.hg + x.ag, 0) / h2hHist.length
              : undefined,
          homeCornerSampleCount: homeCorners.length,
          awayCornerSampleCount: awayCorners.length,
          homeCardSampleCount: homeCards.length,
          awayCardSampleCount: awayCards.length,
          leagueCapabilities: cap,
          referee: m.referee ?? undefined,
          refereeAnnounced: Boolean(m.referee),
          refereeLeagueBaseline: calCfg?.cards?.avgTotalCards,
          dataCoverageScore: 0.9,
          standingsContext: {
            shadowMetrics: {
              homeLast5Ppg,
              awayLast5Ppg,
              homePpg: hState.matches.reduce((s, x) => s + x.points, 0) / hState.matches.length,
              awayPpg: aState.matches.reduce((s, x) => s + x.points, 0) / aState.matches.length,
              homeOnlyPpg:
                hState.matches.filter((x) => x.isHome).slice(-10).reduce((s, x) => s + x.points, 0) /
                Math.max(1, hState.matches.filter((x) => x.isHome).slice(-10).length),
              awayOnlyPpg:
                aState.matches.filter((x) => !x.isHome).slice(-10).reduce((s, x) => s + x.points, 0) /
                Math.max(1, aState.matches.filter((x) => !x.isHome).slice(-10).length),
            },
          },
        };

        const evalRes = evaluateFixtureMarkets(ctx, 8, undefined, { persistShadow: false });
        if (!evalRes || !evalRes.topPick || evalRes.predictions.length === 0) continue;

        const eligible: Array<{ pred: MarketPrediction; prob: number; lift: number }> = [];
        for (const pred of evalRes.predictions) {
          if (isDisabledRecommendationMarket(pred)) continue;
          if (pred.abstainReason || pred.sanityTripwire) continue;
          if (
            pred.qualificationStatus !== 'QUALIFIED_PROBABILITY' &&
            pred.qualificationStatus !== 'QUALIFIED_VALUE'
          ) {
            continue;
          }
          if (pred.confidenceTier !== 'HIGH' && pred.confidenceTier !== 'MEDIUM') continue;
          if (pred.isSpeculative) continue;
          if (pred.optionType === 'goal_runs' || pred.marketCategory === 'goal_runs') continue;

          const fam = getMarketFamily(pred.optionType, pred.marketCode, pred.marketCategory);
          const gate = checkMarketGating(fam, compCode, 30, pred.multiGoalsMeta?.scope as any);
          if (!gate.isAllowed || gate.tierMode === 'DISABLED' || gate.tierMode === 'SPECULATIVE_ONLY') {
            continue;
          }
          if ((pred.rankingScore ?? 0) <= 0) continue;

          const prob = Number(pred.calibratedProbability ?? pred.modelProbability);
          if (!Number.isFinite(prob) || prob <= 0 || prob >= 1) continue;
          const baseRate = getMarketBaseline(pred.marketCode, compCode, pred.line).baseRate;
          const lift = Number((prob - baseRate).toFixed(4));
          eligible.push({ pred, prob, lift });
        }

        if (eligible.length === 0) continue;

        eligible.sort((a, b) => b.prob - a.prob || b.lift - a.lift);
        const best = eligible[0];

        const settled = settleSingleLeg(
          {
            matchId: m.id,
            sport: 'football',
            matchLabel: `${m.homeTeam} vs ${m.awayTeam}`,
            competitionId: compCode,
            competitionCode: compCode,
            competitionName: compCode,
            kickoffTime: m.kickoffTime,
            marketCode: best.pred.marketCode,
            marketName: best.pred.marketName,
            selection: best.pred.selection,
            line: best.pred.line ?? null,
            decimalOdds: best.pred.marketOdds ?? 1.5,
            oddsSourceType: best.pred.marketOdds ? 'real_bookmaker' : 'model_fair',
            bookmakerName: 'Backtest',
            priceAgeLabel: 'pre match',
            calibratedProbability: best.prob,
            confidenceTier: best.pred.confidenceTier as 'HIGH' | 'MEDIUM',
            oneLineWhy: '',
            legStatus: 'PENDING',
          },
          {
            id: m.id,
            sport: 'football',
            status: 'FINISHED',
            homeScore: m.fthg,
            awayScore: m.ftag,
            homeHtScore: m.hthg,
            awayHtScore: m.htag,
            homeCorners: m.hc,
            awayCorners: m.ac,
            homeYellowCards: m.hy,
            awayYellowCards: m.ay,
            homeRedCards: m.hr,
            awayRedCards: m.ar,
          }
        );
        if (settled.legStatus === 'PENDING') continue;
        oosQualified++;

        picks.push({
          dateKey,
          compCode,
          season: m.season,
          calibratedProbability: best.prob,
          liftOverBaseRate: best.lift,
          status: settled.legStatus as 'WON' | 'LOST' | 'PUSH' | 'VOID',
        });
      }
    }

    for (const m of dayMatches) {
      const hState = getTeam(m.homeTeam);
      const aState = getTeam(m.awayTeam);
      const hPts = m.fthg > m.ftag ? 3 : m.fthg === m.ftag ? 1 : 0;
      const aPts = m.ftag > m.fthg ? 3 : m.fthg === m.ftag ? 1 : 0;
      const totalCards =
        m.hy !== null && m.ay !== null
          ? m.hy + m.ay + (m.hr ?? 0) * 2 + (m.ar ?? 0) * 2
          : null;

      hState.matches.push({
        date: m.kickoffDate,
        isHome: true,
        gf: m.fthg,
        ga: m.ftag,
        cornersFor: m.hc,
        cards: totalCards,
        points: hPts,
      });
      aState.matches.push({
        date: m.kickoffDate,
        isHome: false,
        gf: m.ftag,
        ga: m.fthg,
        cornersFor: m.ac,
        cards: totalCards,
        points: aPts,
      });

      const alphaAll = 0.085;
      const alphaVenue = 0.11;
      hState.gfEwma = (1 - alphaAll) * hState.gfEwma + alphaAll * m.fthg;
      hState.gaEwma = (1 - alphaAll) * hState.gaEwma + alphaAll * m.ftag;
      hState.hgfEwma = (1 - alphaVenue) * hState.hgfEwma + alphaVenue * m.fthg;
      hState.hgaEwma = (1 - alphaVenue) * hState.hgaEwma + alphaVenue * m.ftag;

      aState.gfEwma = (1 - alphaAll) * aState.gfEwma + alphaAll * m.ftag;
      aState.gaEwma = (1 - alphaAll) * aState.gaEwma + alphaAll * m.fthg;
      aState.agfEwma = (1 - alphaVenue) * aState.agfEwma + alphaVenue * m.ftag;
      aState.agaEwma = (1 - alphaVenue) * aState.agaEwma + alphaVenue * m.fthg;

      lgHGoals = (lgHGoals * lgN + m.fthg) / (lgN + 1);
      lgAGoals = (lgAGoals * lgN + m.ftag) / (lgN + 1);
      lgN += 1;

      const pairKey = [m.homeTeam, m.awayTeam].sort().join('||');
      const h2hArr = h2hMap.get(pairKey) ?? [];
      h2hArr.push({ home: m.homeTeam, hg: m.fthg, ag: m.ftag, date: m.kickoffDate });
      h2hMap.set(pairKey, h2hArr);
    }
  }

  return {
    compCode,
    oosFixtures,
    oosQualified,
    oosDates: Array.from(oosDatesSet),
    picks,
  };
}

function wilsonCi90(hits: number, n: number): [number, number] {
  if (n <= 0) return [0, 0];
  const p = hits / n;
  const denom = 1 + (Z_90 * Z_90) / n;
  const center = (p + (Z_90 * Z_90) / (2 * n)) / denom;
  const half =
    (Z_90 * Math.sqrt((p * (1 - p)) / n + (Z_90 * Z_90) / (4 * n * n))) / denom;
  return [
    Math.round(Math.max(0, center - half) * 1000) / 10,
    Math.round(Math.min(1, center + half) * 1000) / 10,
  ];
}

function twoProportionSameAt90(hitsA: number, nA: number, hitsB: number, nB: number): boolean {
  if (nA <= 0 || nB <= 0) return false;
  const pA = hitsA / nA;
  const pB = hitsB / nB;
  const se = Math.sqrt((pA * (1 - pA)) / nA + (pB * (1 - pB)) / nB);
  return Math.abs(pA - pB) <= Z_90 * se + 1e-12;
}

function runWorkerSubprocess(compCode: string, seasonArg?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const outFile = path.join(CACHE_DIR, `wf_${compCode}_${seasonArg || 'all'}.json`);
    const args = ['tsx', 'scripts/backtest_daily_best.ts', `--worker=${compCode}`, `--out=${outFile}`];
    if (seasonArg) args.push(`--seasons=${seasonArg}`);
    const child = spawn('npx', args, { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stdout.on('data', (chunk) => process.stdout.write(`[${compCode}] ${chunk}`));
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('close', (code) => {
      if (code === 0) resolve(outFile);
      else reject(new Error(`Worker ${compCode} exited ${code}: ${stderr.slice(-500)}`));
    });
  });
}

async function aggregateAndSave(files: string[]) {
  const allPicksByDate = new Map<string, DailyPickOutcome[]>();
  const allOosDates = new Set<string>();
  let oosFixtures = 0;
  let oosQualified = 0;

  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(f, 'utf-8')) as Awaited<ReturnType<typeof runSingleLeague>>;
    oosFixtures += data.oosFixtures;
    oosQualified += data.oosQualified;
    for (const d of data.oosDates) allOosDates.add(d);
    for (const p of data.picks) {
      const arr = allPicksByDate.get(p.dateKey) ?? [];
      arr.push(p);
      allPicksByDate.set(p.dateKey, arr);
    }
  }

  const oosDays = allOosDates.size;
  const statsByN = new Map<number, {
    n: number;
    picksTotal: number;
    settledPicks: number;
    wonPicks: number;
    lostPicks: number;
    activeDays: number;
  }>();
  for (const nVal of N_VALUES) {
    statsByN.set(nVal, {
      n: nVal,
      picksTotal: 0,
      settledPicks: 0,
      wonPicks: 0,
      lostPicks: 0,
      activeDays: 0,
    });
  }

  for (const dateKey of Array.from(allPicksByDate.keys()).sort()) {
    const dayPicks = allPicksByDate.get(dateKey) || [];
    dayPicks.sort(
      (a, b) =>
        b.calibratedProbability - a.calibratedProbability ||
        b.liftOverBaseRate - a.liftOverBaseRate
    );
    for (const nVal of N_VALUES) {
      const topList = dayPicks.slice(0, nVal); // Never pad
      const st = statsByN.get(nVal)!;
      if (topList.length > 0) st.activeDays++;
      for (const item of topList) {
        st.picksTotal++;
        if (item.status === 'WON') {
          st.settledPicks++;
          st.wonPicks++;
        } else if (item.status === 'LOST') {
          st.settledPicks++;
          st.lostPicks++;
        }
      }
    }
  }

  const rows = N_VALUES.map((nVal) => {
    const st = statsByN.get(nVal)!;
    const hiddenSmallSample = st.settledPicks < 30;
    const hitRatePct =
      st.settledPicks > 0 ? Math.round((st.wonPicks / st.settledPicks) * 1000) / 10 : null;
    const [ci90LowerPct, ci90UpperPct] = wilsonCi90(st.wonPicks, st.settledPicks);
    const picksPerDay = oosDays > 0 ? Math.round((st.settledPicks / oosDays) * 100) / 100 : 0;
    return {
      n: nVal,
      settledPicks: st.settledPicks,
      wonPicks: st.wonPicks,
      lostPicks: st.lostPicks,
      picksTotal: st.picksTotal,
      activeDays: st.activeDays,
      totalMatchdays: oosDays,
      picksPerDay,
      hitRatePct,
      ci90LowerPct: st.settledPicks > 0 ? ci90LowerPct : null,
      ci90UpperPct: st.settledPicks > 0 ? ci90UpperPct : null,
      hiddenSmallSample,
    };
  });

  const visibleRows = rows.filter((r) => !r.hiddenSmallSample && r.hitRatePct !== null);
  let bestRow = visibleRows[0] ?? rows[0];
  for (const r of visibleRows) {
    if ((r.hitRatePct ?? 0) > (bestRow.hitRatePct ?? 0)) {
      bestRow = r;
    }
  }

  let defaultN = bestRow.n;
  for (const r of visibleRows) {
    const sameAsBest = twoProportionSameAt90(
      bestRow.wonPicks,
      bestRow.settledPicks,
      r.wonPicks,
      r.settledPicks
    );
    if (sameAsBest && r.n > defaultN) {
      defaultN = r.n;
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    oosStartDate: OOS_START_DATE,
    leagues: DIVISIONS.map((d) => d.compCode),
    seasons: SEASONS,
    oosMatchdays: oosDays,
    oosFixturesEvaluated: oosFixtures,
    oosQualifiedFixtures: oosQualified,
    bestN: bestRow.n,
    defaultN,
    rows,
  };

  const outPath = path.join(process.cwd(), 'src/lib/slips/dailyBestBacktest.json');
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf-8');

  console.log('\n=== WALK-FORWARD DAILY BEST BACKTEST SUMMARY ===');
  console.log(`OOS Window: ${OOS_START_DATE}+ | Matchdays: ${oosDays} | Qualified fixtures: ${oosQualified}/${oosFixtures}`);
  console.log('N  | Settled | Won  | Hit Rate | 90% Wilson CI   | Picks/Day | Stat Same As Best | Hidden');
  for (const r of rows) {
    const same = twoProportionSameAt90(bestRow.wonPicks, bestRow.settledPicks, r.wonPicks, r.settledPicks);
    console.log(
      `${String(r.n).padEnd(2)} | ${String(r.settledPicks).padStart(7)} | ${String(r.wonPicks).padStart(4)} | ${String(r.hitRatePct?.toFixed(1) + '%').padStart(8)} | [${String(r.ci90LowerPct?.toFixed(1)).padStart(5)}%, ${String(r.ci90UpperPct?.toFixed(1)).padStart(5)}%] | ${String(r.picksPerDay.toFixed(2)).padStart(9)} | ${String(same).padEnd(17)} | ${r.hiddenSmallSample}`
    );
  }
  console.log(`Best N: ${bestRow.n} (${bestRow.hitRatePct}%) -> Selected Default N: ${defaultN}`);
  console.log(`Saved to ${outPath}`);
}

async function main() {
  const workerArg = process.argv.find((a) => a.startsWith('--worker='));
  const seasonsArg = process.argv.find((a) => a.startsWith('--seasons='));
  const outArg = process.argv.find((a) => a.startsWith('--out='));
  const targetSeasons = seasonsArg
    ? new Set(seasonsArg.slice('--seasons='.length).split(',').map((s) => s.trim()).filter(Boolean))
    : undefined;

  if (workerArg) {
    const comp = workerArg.slice('--worker='.length).trim();
    const t0 = Date.now();
    const res = await runSingleLeague(comp, targetSeasons);
    if (outArg) {
      fs.writeFileSync(outArg.slice('--out='.length), JSON.stringify(res), 'utf-8');
    }
    console.log(`Done ${comp}: ${res.oosQualified}/${res.oosFixtures} qualified in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return;
  }

  if (process.argv.includes('--aggregate-cached')) {
    const allFiles = DIVISIONS.map((d) => path.join(CACHE_DIR, `wf_${d.compCode}_all.json`)).filter((f) =>
      fs.existsSync(f)
    );
    await aggregateAndSave(allFiles);
    return;
  }

  // Ensure CSVs cached once before launching parallel workers
  for (const { div } of DIVISIONS) {
    for (const season of SEASONS) {
      await fetchCsvWithCache(div, season);
    }
  }

  const seasonLabel = targetSeasons ? Array.from(targetSeasons).join('_') : 'all';
  // Run 4 leagues at a time across our 4 CPUs
  const batch1 = DIVISIONS.slice(0, 4).map((d) => runWorkerSubprocess(d.compCode, seasonLabel === 'all' ? undefined : seasonLabel));
  const files1 = await Promise.all(batch1);
  const batch2 = DIVISIONS.slice(4).map((d) => runWorkerSubprocess(d.compCode, seasonLabel === 'all' ? undefined : seasonLabel));
  const files2 = await Promise.all(batch2);

  if (process.argv.includes('--no-aggregate')) {
    console.log('Batch files written:', [...files1, ...files2]);
    return;
  }

  if (process.argv.includes('--merge-all-seasons')) {
    const allFiles = [
      ...DIVISIONS.map((d) => path.join(CACHE_DIR, `wf_${d.compCode}_2425.json`)),
      ...DIVISIONS.map((d) => path.join(CACHE_DIR, `wf_${d.compCode}_2526.json`)),
    ].filter((f) => fs.existsSync(f));
    await aggregateAndSave(allFiles);
    return;
  }

  await aggregateAndSave([...files1, ...files2]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
