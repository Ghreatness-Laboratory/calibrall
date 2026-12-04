import { CANONICAL_COMPETITIONS, getCanonicalCompetition } from '@/lib/data/canonicalCompetitions';
import { CANONICAL_TEAMS } from '@/lib/data/canonicalTeams';
import { hasFreeFixturesCoverage } from '@/lib/data/providerBudget';
import { TEAM_STRENGTH_DATABASE } from '@/lib/data/teamDatabase';
import manualOverrides from '@/lib/data/teamNameOverrides.json';
import { getFixturesFromDatabase } from '@/lib/data/fixturesDatabase';
import { Fixture } from '@/types';
import {
  FixtureMatchStatus,
  MatchedFixtureCandidate,
  RawExtractedLeg,
  ScannedSlipLeg,
} from './scannerTypes';
import { mapBookmakerMarketToCanonical } from './marketDictionary';

export interface MatchLegOptions {
  fixtures?: Fixture[];
  nowMs?: number;
}

interface AliasEntry {
  canonicalId: string | null;
  aliases: Set<string>;
}

let cachedAliasLookup: Map<string, Set<string>> | null = null;

function normalizeText(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(fc|afc|cf|sc|ac|as|us|ss|cd|ud|rc|rcd|fk|nk|bk|if|sk|sv|vfb|tsg|rb|club|deportivo|atletico)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTeamRaw(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMMON_BOOKMAKER_TEAM_EXPANSIONS: Record<string, string[]> = {
  'man utd': ['manchester united'],
  'man united': ['manchester united'],
  'man city': ['manchester city'],
  spurs: ['tottenham hotspur', 'tottenham'],
  wolves: ['wolverhampton wanderers', 'wolverhampton'],
  nottm: ['nottingham forest'],
  'nott m forest': ['nottingham forest'],
  'west brom': ['west bromwich albion'],
  sheff: ['sheffield'],
  'sheff utd': ['sheffield united'],
  'sheffield utd': ['sheffield united', 'sheffield united fc'],
  'sheffield united': ['sheffield united fc'],
  'west ham': ['west ham united', 'west ham united fc'],
  'sheff wed': ['sheffield wednesday'],
  psg: ['paris saint germain', 'paris sg'],
  om: ['olympique marseille', 'marseille'],
  ol: ['olympique lyonnais', 'lyon'],
  inter: ['inter milan', 'internazionale'],
  ac: ['ac milan'],
  milan: ['ac milan'],
  atleti: ['atletico madrid'],
  atletico: ['atletico madrid'],
  barca: ['fc barcelona', 'barcelona'],
  real: ['real madrid'],
  bayern: ['fc bayern munich', 'fc bayern munchen', 'bayern munchen'],
  paderborn: ['sc paderborn 07', 'sc paderborn'],
  bologna: ['bologna fc 1909', 'bologna fc'],
  roma: ['as roma'],
  toulouse: ['toulouse fc'],
  alaves: ['deportivo alaves'],
  espanyol: ['rcd espanyol de barcelona', 'rcd espanyol'],
  telstar: ['sc telstar', 'telstar'],
  groningen: ['fc groningen', 'groningen'],
  sporting: ['sporting clube de portugal', 'sporting cp'],
  'sporting cp': ['sporting clube de portugal', 'sporting'],
  'sporting lisbon': ['sporting clube de portugal', 'sporting cp'],
  maritimo: ['cs maritimo', 'maritimo', 'maritimo madeira'],
  'maritimo madeira': ['maritimo', 'cs maritimo'],
  'cs maritimo': ['maritimo'],
  dortmund: ['borussia dortmund'],
  bvb: ['borussia dortmund'],
  gladbach: ['borussia monchengladbach'],
  leverkusen: ['bayer leverkusen'],
  leipzig: ['rb leipzig'],
  athletic: ['athletic bilbao', 'athletic club'],
  betis: ['real betis'],
  sociedad: ['real sociedad'],
  villa: ['aston villa'],
  palace: ['crystal palace'],
  forest: ['nottingham forest'],
  brighton: ['brighton hove albion', 'brighton and hove albion'],
};

let cachedTeamCompLookup: Map<string, string> | null = null;

function getAliasLookup(): Map<string, Set<string>> {
  if (cachedAliasLookup) return cachedAliasLookup;
  const map = new Map<string, Set<string>>();

  const addGroup = (canonicalId: string, names: Array<string | undefined | null>) => {
    const existing = map.get(canonicalId) || new Set<string>();
    for (const n of names) {
      if (!n) continue;
      const rawNorm = normalizeTeamRaw(n);
      const strippedNorm = normalizeText(n);
      if (rawNorm) existing.add(rawNorm);
      if (strippedNorm) existing.add(strippedNorm);
    }
    map.set(canonicalId, existing);
  };

  for (const t of Object.values(CANONICAL_TEAMS)) {
    addGroup(t.canonicalId, [t.canonicalName, t.shortName, t.tla, ...t.aliases]);
  }
  for (const t of Object.values(TEAM_STRENGTH_DATABASE)) {
    addGroup(t.id, [t.name, t.shortName, t.tla, ...t.aliases]);
  }
  for (const [alias, cid] of Object.entries(manualOverrides as Record<string, string>)) {
    const cleanAlias = alias.includes('::') ? alias.split('::').slice(1).join('::') : alias;
    addGroup(cid, [cleanAlias]);
  }

  // Extra bookmaker / regional club name variants
  addGroup('team_maritimo', ['Maritimo', 'Marítimo', 'Maritimo Madeira', 'CS Marítimo', 'CS Maritimo']);
  addGroup('team_sportingcp', ['Sporting', 'Sporting CP', 'Sporting Lisbon', 'Sporting Clube de Portugal']);
  addGroup('team_telstar', ['Telstar', 'SC Telstar']);
  addGroup('team_groningen', ['Groningen', 'FC Groningen']);

  cachedAliasLookup = map;
  return map;
}

function getTeamCompetitionLookup(): Map<string, string> {
  if (cachedTeamCompLookup) return cachedTeamCompLookup;
  const compMap = new Map<string, string>();
  for (const t of Object.values(CANONICAL_TEAMS)) {
    if (t.canonicalId && t.competitionCode) {
      compMap.set(t.canonicalId, t.competitionCode);
    }
  }
  for (const t of Object.values(TEAM_STRENGTH_DATABASE)) {
    if (t.id && t.competitionCode && !compMap.has(t.id)) {
      compMap.set(t.id, t.competitionCode);
    }
  }
  cachedTeamCompLookup = compMap;
  return compMap;
}

export interface InferredTeamsLeagueContext {
  homeTeamId: string | null;
  awayTeamId: string | null;
  competitionCode: string | null;
  leagueName: string | null;
  isCoveredLeague: boolean;
}

function findKnownTeamIdByName(rawName: string): string | null {
  const variants = buildInputVariants(rawName);
  if (variants.length === 0) return null;
  const aliasLookup = getAliasLookup();

  for (const [teamId, aliases] of aliasLookup.entries()) {
    for (const v of variants) {
      if (aliases.has(v)) return teamId;
    }
  }

  let bestId: string | null = null;
  let bestScore = 0;
  for (const [teamId, aliases] of aliasLookup.entries()) {
    for (const v of variants) {
      for (const a of aliases) {
        const sim = stringSimilarity(v, a);
        if (sim > bestScore) {
          bestScore = sim;
          bestId = teamId;
        }
      }
    }
  }
  return bestScore >= 0.84 ? bestId : null;
}

export function resolveTeamsAndLeagueContext(params: {
  homeTeam?: string | null;
  awayTeam?: string | null;
  declaredLeague?: string | null;
  matchedCompetitionCode?: string | null;
}): InferredTeamsLeagueContext {
  const homeTeamId = params.homeTeam ? findKnownTeamIdByName(params.homeTeam) : null;
  const awayTeamId = params.awayTeam ? findKnownTeamIdByName(params.awayTeam) : null;
  const teamCompMap = getTeamCompetitionLookup();

  const homeRawCode = homeTeamId ? teamCompMap.get(homeTeamId) || null : null;
  const awayRawCode = awayTeamId ? teamCompMap.get(awayTeamId) || null : null;

  let resolvedComp =
    (params.matchedCompetitionCode ? getCanonicalCompetition(params.matchedCompetitionCode) : null) ||
    (params.declaredLeague ? getCanonicalCompetition(params.declaredLeague) : null);

  if (!resolvedComp && homeRawCode && awayRawCode) {
    const homeComp = getCanonicalCompetition(homeRawCode);
    const awayComp = getCanonicalCompetition(awayRawCode);
    if (homeComp && awayComp && homeComp.code === awayComp.code) {
      resolvedComp = homeComp;
    } else if (homeComp && !awayComp) {
      resolvedComp = homeComp;
    } else if (awayComp && !homeComp) {
      resolvedComp = awayComp;
    }
  } else if (!resolvedComp && (homeRawCode || awayRawCode)) {
    resolvedComp = getCanonicalCompetition((homeRawCode || awayRawCode)!);
  }

  const competitionCode = resolvedComp?.code || null;
  const leagueName = resolvedComp?.name || (params.declaredLeague?.trim() || null);
  const coverage = competitionCode ? hasFreeFixturesCoverage(competitionCode) : { hasFreeSource: false };

  return {
    homeTeamId,
    awayTeamId,
    competitionCode,
    leagueName,
    isCoveredLeague: Boolean(
      coverage.hasFreeSource || (resolvedComp && (resolvedComp.isActive || resolvedComp.tier === 1))
    ),
  };
}

function buildInputVariants(rawName: string): string[] {
  const variants = new Set<string>();
  const rawNorm = normalizeTeamRaw(rawName);
  const stripped = normalizeText(rawName);
  if (rawNorm) variants.add(rawNorm);
  if (stripped) variants.add(stripped);

  const expansions = COMMON_BOOKMAKER_TEAM_EXPANSIONS[rawNorm] || COMMON_BOOKMAKER_TEAM_EXPANSIONS[stripped];
  if (expansions) {
    for (const exp of expansions) {
      variants.add(exp);
      variants.add(normalizeText(exp));
    }
  }
  return Array.from(variants).filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = tmp;
    }
  }
  return dp[b.length];
}

function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  const levScore = 1 - levenshtein(a, b) / maxLen;

  const tokensA = new Set(a.split(' ').filter((t) => t.length >= 2));
  const tokensB = new Set(b.split(' ').filter((t) => t.length >= 2));
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? overlap / union : 0;

  let prefixBonus = 0;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) {
    prefixBonus = Math.min(a.length, b.length) / maxLen;
  }

  return Math.max(levScore, jaccard * 0.94, prefixBonus * 0.92);
}

function computeTeamMatchScore(
  queryName: string,
  teamId: string,
  teamDisplayNames: string[]
): { score: number; reason: string } {
  const queryVariants = buildInputVariants(queryName);
  if (queryVariants.length === 0) return { score: 0, reason: '' };

  const aliasLookup = getAliasLookup();
  const teamAliases = new Set<string>();
  const canonicalSet = aliasLookup.get(teamId);
  if (canonicalSet) {
    for (const a of canonicalSet) teamAliases.add(a);
  }
  for (const dn of teamDisplayNames) {
    if (!dn) continue;
    const rn = normalizeTeamRaw(dn);
    const sn = normalizeText(dn);
    if (rn) teamAliases.add(rn);
    if (sn) teamAliases.add(sn);
  }

  for (const qv of queryVariants) {
    if (teamAliases.has(qv)) {
      return { score: 1.0, reason: 'Exact canonical/alias match' };
    }
  }

  let best = 0;
  for (const qv of queryVariants) {
    for (const ta of teamAliases) {
      const sim = stringSimilarity(qv, ta);
      if (sim > best) best = sim;
    }
  }

  return {
    score: best,
    reason: best >= 0.78 ? `Fuzzy alias match (${Math.round(best * 100)}%)` : '',
  };
}

function leagueMatchBonus(legLeague: string | null | undefined, fixture: Fixture): { score: number; matched: boolean } {
  if (!legLeague || !legLeague.trim()) return { score: 0, matched: false };
  const q = normalizeTeamRaw(legLeague);
  if (!q) return { score: 0, matched: false };

  const comp = fixture.competition;
  const canonical = CANONICAL_COMPETITIONS[fixture.competitionId] || comp;
  const candidates = [
    comp?.code,
    comp?.name,
    comp?.country ? `${comp.country} ${comp.name}` : '',
    ...(canonical?.aliases || []),
  ]
    .filter(Boolean)
    .map((s) => normalizeTeamRaw(String(s)));

  for (const c of candidates) {
    if (c === q || (q.length >= 4 && (c.includes(q) || q.includes(c)))) {
      return { score: 0.08, matched: true };
    }
  }
  return { score: -0.06, matched: false };
}

function parseDateFlexible(raw: string | null | undefined): number | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const direct = Date.parse(trimmed);
  if (Number.isFinite(direct)) return direct;

  // Try DD/MM/YYYY HH:mm or DD-MM HH:mm
  const dmy = trimmed.match(/^(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?(?:\s+(\d{1,2}):(\d{2}))?/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]) - 1;
    const yearRaw = dmy[3] ? Number(dmy[3]) : new Date().getUTCFullYear();
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    const hour = dmy[4] ? Number(dmy[4]) : 12;
    const min = dmy[5] ? Number(dmy[5]) : 0;
    const ms = Date.UTC(year, month, day, hour, min);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function dateProximityAdjustment(legDateStr: string | null | undefined, fixtureKickoffIso: string): { adj: number; matched: boolean } {
  const legMs = parseDateFlexible(legDateStr);
  const fixMs = Date.parse(fixtureKickoffIso);
  if (legMs === null || !Number.isFinite(fixMs)) return { adj: 0, matched: false };

  const diffHours = Math.abs(legMs - fixMs) / 3_600_000;
  if (diffHours <= 6) return { adj: 0.07, matched: true };
  if (diffHours <= 30) return { adj: 0.03, matched: true };
  if (diffHours <= 72) return { adj: -0.04, matched: false };
  return { adj: -0.22, matched: false };
}

function isFixtureStartedOrFinished(fixture: Fixture, nowMs: number): boolean {
  const status = String(fixture.status || '').toUpperCase();
  if (
    status === 'IN_PLAY' ||
    status === 'PAUSED' ||
    status === 'FINISHED' ||
    status === 'POSTPONED' ||
    status === 'CANCELED'
  ) {
    return true;
  }
  const koMs = Date.parse(fixture.kickoffTime);
  return Number.isFinite(koMs) && koMs <= nowMs;
}

export function matchSingleLegToFixtures(
  leg: RawExtractedLeg,
  fixtures: Fixture[],
  nowMs: number = Date.now()
): {
  matchStatus: FixtureMatchStatus;
  matchConfidence: number;
  matchedFixture: MatchedFixtureCandidate | null;
  candidateFixtures: MatchedFixtureCandidate[];
} {
  const homeQuery = (leg.homeTeam || '').trim();
  const awayQuery = (leg.awayTeam || '').trim();

  if (!homeQuery || !awayQuery) {
    return {
      matchStatus: 'no_data',
      matchConfidence: 0,
      matchedFixture: null,
      candidateFixtures: [],
    };
  }

  const scoredCandidates: MatchedFixtureCandidate[] = [];

  for (const fixture of fixtures) {
    if (fixture.sport === 'basketball') continue;

    const homeNames = [
      fixture.homeTeam?.name,
      fixture.homeTeam?.shortName,
      fixture.homeTeam?.tla,
    ].filter(Boolean) as string[];
    const awayNames = [
      fixture.awayTeam?.name,
      fixture.awayTeam?.shortName,
      fixture.awayTeam?.tla,
    ].filter(Boolean) as string[];

    // Normal orientation
    const hNormal = computeTeamMatchScore(homeQuery, fixture.homeTeam.id, homeNames);
    const aNormal = computeTeamMatchScore(awayQuery, fixture.awayTeam.id, awayNames);
    const normalAvg = (hNormal.score + aNormal.score) / 2;
    const normalMin = Math.min(hNormal.score, aNormal.score);

    // Swapped orientation
    const hSwapped = computeTeamMatchScore(homeQuery, fixture.awayTeam.id, awayNames);
    const aSwapped = computeTeamMatchScore(awayQuery, fixture.homeTeam.id, homeNames);
    const swappedAvg = (hSwapped.score + aSwapped.score) / 2;
    const swappedMin = Math.min(hSwapped.score, aSwapped.score);

    const useSwapped = swappedMin >= 0.72 && swappedAvg > normalAvg + 0.08;
    const teamAvg = useSwapped ? swappedAvg - 0.03 : normalAvg;
    const teamMin = useSwapped ? swappedMin : normalMin;

    // Both teams must plausibly match so Arsenal vs Chelsea never false-matches Arsenal vs Fulham
    if (teamMin < 0.62 || teamAvg < 0.7) continue;

    const lBonus = leagueMatchBonus(leg.league, fixture);
    const dAdj = dateProximityAdjustment(leg.kickoffDateTime, fixture.kickoffTime);
    const totalScore = Math.max(0, Math.min(1, Number((teamAvg + lBonus.score + dAdj.adj).toFixed(3))));

    if (totalScore < 0.64) continue;

    const reasons: string[] = [];
    if (useSwapped) {
      reasons.push('Matched with swapped home/away order');
    } else if (hNormal.score >= 0.99 && aNormal.score >= 0.99) {
      reasons.push('Canonical team names matched');
    } else {
      reasons.push(`Team similarity ${Math.round(teamAvg * 100)}%`);
    }
    if (lBonus.matched) reasons.push(`League matched (${fixture.competition.code})`);
    if (dAdj.matched) reasons.push('Kickoff date matched');

    scoredCandidates.push({
      fixtureId: fixture.id,
      homeTeamName: fixture.homeTeam.name,
      awayTeamName: fixture.awayTeam.name,
      competitionId: fixture.competitionId,
      competitionCode: fixture.competition.code,
      competitionName: fixture.competition.name,
      kickoffTime: fixture.kickoffTime,
      status: fixture.status,
      confidence: totalScore,
      matchReasons: reasons,
      swappedHomeAway: useSwapped,
      alreadyStartedOrFinished: isFixtureStartedOrFinished(fixture, nowMs),
    });
  }

  if (scoredCandidates.length === 0) {
    return {
      matchStatus: 'no_data',
      matchConfidence: 0,
      matchedFixture: null,
      candidateFixtures: [],
    };
  }

  scoredCandidates.sort((a, b) => b.confidence - a.confidence);
  const top = scoredCandidates[0];
  const topCandidates = scoredCandidates.slice(0, 5);

  // Ambiguous when 2+ plausible fixtures exist with close confidence (e.g. same pair in league + cup, or no date separating them)
  if (topCandidates.length >= 2) {
    const second = topCandidates[1];
    const closeConfidence = top.confidence - second.confidence < 0.08;
    const sameClubPair =
      normalizeText(top.homeTeamName) === normalizeText(second.homeTeamName) &&
      normalizeText(top.awayTeamName) === normalizeText(second.awayTeamName);
    if (closeConfidence || (sameClubPair && second.confidence >= 0.72)) {
      return {
        matchStatus: 'ambiguous',
        matchConfidence: top.confidence,
        matchedFixture: null,
        candidateFixtures: topCandidates.filter((c) => top.confidence - c.confidence <= 0.14 || c.confidence >= 0.75),
      };
    }
  }

  if (top.alreadyStartedOrFinished) {
    return {
      matchStatus: 'already_started_or_finished',
      matchConfidence: top.confidence,
      matchedFixture: top,
      candidateFixtures: topCandidates,
    };
  }

  return {
    matchStatus: 'matched',
    matchConfidence: top.confidence,
    matchedFixture: top,
    candidateFixtures: topCandidates,
  };
}

export async function loadMatchableFootballFixtures(): Promise<Fixture[]> {
  try {
    const fixtures = await getFixturesFromDatabase({ sport: 'football' });
    return Array.isArray(fixtures) ? fixtures : [];
  } catch {
    return [];
  }
}

export async function matchAndMapSlipLegs(
  rawLegs: RawExtractedLeg[],
  options?: MatchLegOptions
): Promise<ScannedSlipLeg[]> {
  const nowMs = options?.nowMs ?? Date.now();
  const fixtures = options?.fixtures ?? (await loadMatchableFootballFixtures());

  return rawLegs.map((leg, idx) => {
    const homeTeam = (leg.homeTeam || '').trim();
    const awayTeam = (leg.awayTeam || '').trim();
    const league = (leg.league || '').trim();
    const kickoffDateTime = (leg.kickoffDateTime || '').trim();
    const rawMarketText = (leg.rawMarketText || '').trim();
    const selection = (leg.selection || '').trim();
    const line = typeof leg.line === 'number' && Number.isFinite(leg.line) ? leg.line : null;
    const odds =
      typeof leg.odds === 'number' && Number.isFinite(leg.odds) && leg.odds > 1
        ? Math.round(leg.odds * 1000) / 1000
        : null;

    const marketMapping = mapBookmakerMarketToCanonical({
      rawMarketText,
      selection,
      line,
      homeTeam,
      awayTeam,
      league,
    });

    const isUnreadable = Boolean(
      leg.unreadableReason || !homeTeam || !awayTeam || (!selection && !rawMarketText)
    );

    const fixtureMatch =
      marketMapping.status === 'unsupported'
        ? {
            matchStatus: 'no_data' as FixtureMatchStatus,
            matchConfidence: 0,
            matchedFixture: null,
            candidateFixtures: [],
          }
        : matchSingleLegToFixtures(leg, fixtures, nowMs);

    const leagueCtx = resolveTeamsAndLeagueContext({
      homeTeam,
      awayTeam,
      declaredLeague: league || null,
      matchedCompetitionCode: fixtureMatch.matchedFixture?.competitionCode || null,
    });
    const resolvedLeagueName =
      fixtureMatch.matchedFixture?.competitionName ||
      league ||
      leagueCtx.leagueName ||
      '';

    return {
      id: `leg_${idx + 1}_${Date.now().toString(36)}`,
      index: idx,
      homeTeam,
      awayTeam,
      league: resolvedLeagueName,
      kickoffDateTime,
      rawMarketText,
      selection,
      line: marketMapping.line ?? line,
      odds,
      isUnreadable,
      unreadableReason: leg.unreadableReason || null,
      confidence: leg.confidence,
      marketMapping,
      matchStatus: fixtureMatch.matchStatus,
      matchConfidence: fixtureMatch.matchConfidence,
      matchedFixture: fixtureMatch.matchedFixture,
      candidateFixtures: fixtureMatch.candidateFixtures,
      includedForAnalysis: marketMapping.status !== 'unsupported',
      inferredLeague: resolvedLeagueName || null,
      inferredCompetitionCode:
        fixtureMatch.matchedFixture?.competitionCode || leagueCtx.competitionCode || null,
      inferredLeagueCovered: fixtureMatch.matchedFixture ? true : leagueCtx.isCoveredLeague,
    };
  });
}

export function computeRecomputedTotalOdds(legs: Array<{ odds: number | null; includedForAnalysis?: boolean }>): number | null {
  const validOdds = legs
    .filter((l) => l.includedForAnalysis !== false && typeof l.odds === 'number' && Number.isFinite(l.odds) && l.odds > 1)
    .map((l) => Number(l.odds));
  if (validOdds.length === 0) return null;
  const prod = validOdds.reduce((acc, val) => acc * val, 1);
  return Math.round(prod * 100) / 100;
}
