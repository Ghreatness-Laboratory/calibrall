// CALIBRALL: Browser-Safe Basketball Written Explanation Generator
// Pure deterministic template logic; zero heavy football/database dependencies.

import {
  ConfidenceTier,
  ExplanationDriverTile,
  Fixture,
  MarketBoardEntry,
  MarketBoardReason,
  WrittenMatchAlternate,
  WrittenMatchExplanation,
} from '@/types';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import { resolveBasketballMarketLabelAndScope } from './marketCatalog';
import {
  resolveBasketballTargetScope,
  validateExplanationConsistency,
} from './explanationValidator';
import type { BasketballGameEvaluation, BasketballPickCandidate } from '@/lib/basketball/picker';

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function plural(n: number, singular: string, pluralWord: string): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

function tierToDisplayLabel(tier?: string | null): string {
  const upper = String(tier || '').toUpperCase();
  if (upper === 'HIGH' || upper === 'SAFE') return 'High';
  if (upper === 'MEDIUM' || upper === 'MODERATE') return 'Medium';
  return 'Low';
}

function pct(prob: number): string {
  return `${(prob * 100).toFixed(1)}%`;
}

function splitFirstSentence(fullSummary: string): string {
  const cleaned = cleanDisplayText(fullSummary).trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^(.+?[.!?])(?:\s+|$)/);
  return match ? match[1].trim() : cleaned;
}

function buildBasketballMarketBoard(params: {
  evaluation: BasketballGameEvaluation;
  topPick: BasketballPickCandidate | null;
  homeTeam?: string;
  awayTeam?: string;
}): MarketBoardEntry[] {
  const { evaluation, topPick, homeTeam, awayTeam } = params;
  const picks = evaluation.picks || [];
  const entries: MarketBoardEntry[] = [];
  const seenCodes = new Set<string>();

  const ordered = [...picks].sort((a, b) => {
    const aTop = topPick && a.marketCode === topPick.marketCode ? 1 : 0;
    const bTop = topPick && b.marketCode === topPick.marketCode ? 1 : 0;
    if (bTop !== aTop) return bTop - aTop;
    return b.calibratedProbability - a.calibratedProbability;
  });

  for (const p of ordered) {
    if (seenCodes.has(p.marketCode)) continue;
    seenCodes.add(p.marketCode);
    const isTop = Boolean(topPick && p.marketCode === topPick.marketCode);
    const isQual = p.tier !== 'ABSTAIN' && p.tier !== 'SPECULATIVE';
    const isRecommended = isTop || isQual;
    let reason: MarketBoardReason | undefined = undefined;
    if (!isRecommended) {
      if (evaluation.needsHistory) {
        reason = 'not enough history';
      } else {
        reason = 'below the confidence threshold';
      }
    }
    const scopedLabel = resolveBasketballMarketLabelAndScope({
      marketCategory: p.marketCategory,
      side: p.side,
      isOver: !/\bunder\b/i.test(p.selection),
      line: p.line,
      rawSelection: p.selection,
      homeTeam,
      awayTeam,
    });
    entries.push({
      marketCode: p.marketCode,
      marketName: scopedLabel.marketName,
      marketScope: p.marketScope || scopedLabel.marketScope,
      optionType: p.marketCategory,
      marketCategory: p.marketCategory,
      selection: scopedLabel.selection,
      calibratedProbability: isFiniteNum(p.calibratedProbability)
        ? Number(p.calibratedProbability.toFixed(4))
        : null,
      recommended: isRecommended,
      isTopPick: isTop,
      isExperimental: false,
      reasonNotRecommended: reason,
    });
  }

  return entries;
}

function deriveBasketballHeadlineReason(
  topPick: BasketballPickCandidate | null,
  picks: BasketballPickCandidate[],
  explicitReason?: string
): string | undefined {
  const direct = explicitReason || (topPick as any)?.headlineSelectionReason;
  if (typeof direct === 'string' && direct.trim().length > 0) {
    return cleanDisplayText(direct.trim());
  }
  if (!topPick) return undefined;
  const hasPricedEv = Boolean(
    !topPick.isModelLine &&
      isFiniteNum(topPick.marketOdds) &&
      topPick.marketOdds > 1.0 &&
      isFiniteNum(topPick.expectedValue) &&
      topPick.expectedValue > 0
  );
  if (hasPricedEv) {
    const higherProbAlt = picks.find(
      (p) =>
        p.marketCode !== topPick.marketCode &&
        p.tier !== 'ABSTAIN' &&
        isFiniteNum(p.calibratedProbability) &&
        p.calibratedProbability > topPick.calibratedProbability + 0.0025
    );
    if (higherProbAlt) {
      return cleanDisplayText(
        `Selected ahead of higher probability alternates because verified bookmaker odds (${topPick.marketOdds!.toFixed(
          2
        )}) generate +${(topPick.expectedValue! * 100).toFixed(1)}% expected value.`
      );
    }
  }
  return undefined;
}

export function selectTopBasketballAlternates(
  picks: BasketballPickCandidate[],
  topPick: BasketballPickCandidate | null,
  options?: { headlineSelectionReason?: string; homeTeam?: string; awayTeam?: string }
): WrittenMatchAlternate[] {
  const seenCodes = new Set<string>();
  const seenSelections = new Set<string>();
  if (topPick) {
    seenCodes.add(topPick.marketCode);
    seenSelections.add(cleanDisplayText(topPick.selection).toLowerCase());
  }

  const tierRank = (t: BasketballPickCandidate['tier']) =>
    t === 'HIGH' ? 3 : t === 'MEDIUM' ? 2 : t === 'SPECULATIVE' ? 1 : 0;

  const sorted = [...picks]
    .filter((p) => p.tier !== 'ABSTAIN')
    .sort((a, b) => {
      const tr = tierRank(b.tier) - tierRank(a.tier);
      if (tr !== 0) return tr;
      const evDiff = (b.expectedValue ?? -1) - (a.expectedValue ?? -1);
      if (b.expectedValue !== null && a.expectedValue !== null && Math.abs(evDiff) > 0.005) {
        return evDiff;
      }
      return b.calibratedProbability - a.calibratedProbability;
    });

  const hasReason = Boolean(options?.headlineSelectionReason);
  const topProb = topPick ? topPick.calibratedProbability : null;

  const out: WrittenMatchAlternate[] = [];
  for (const p of sorted) {
    if (out.length >= 2) break;
    if (seenCodes.has(p.marketCode)) continue;
    const scopedLabel = resolveBasketballMarketLabelAndScope({
      marketCategory: p.marketCategory,
      side: p.side,
      isOver: !/\bunder\b/i.test(p.selection),
      line: p.line,
      rawSelection: p.selection,
      homeTeam: options?.homeTeam,
      awayTeam: options?.awayTeam,
    });
    const selClean = scopedLabel.selection;
    if (seenSelections.has(selClean.toLowerCase())) continue;
    if (!isFiniteNum(p.calibratedProbability) || p.calibratedProbability <= 0) continue;
    if (!hasReason && topProb !== null && p.calibratedProbability - topProb > 0.0025) continue;

    seenCodes.add(p.marketCode);
    seenSelections.add(selClean.toLowerCase());
    out.push({
      marketCode: p.marketCode,
      marketName: scopedLabel.marketName,
      marketScope: p.marketScope || scopedLabel.marketScope,
      selection: selClean,
      probability: Number(p.calibratedProbability.toFixed(4)),
      confidenceTier: p.tier === 'HIGH' ? 'HIGH' : p.tier === 'MEDIUM' ? 'MEDIUM' : 'LOW',
    });
  }
  return out;
}

export function generateBasketballExplanation(params: {
  fixture: Fixture;
  evaluation: BasketballGameEvaluation;
  activePickOverride?: BasketballPickCandidate | null;
}): WrittenMatchExplanation {
  const { fixture, evaluation, activePickOverride } = params;
  const home = cleanDisplayText(displayName(fixture.homeTeam) || fixture.homeTeam.name);
  const away = cleanDisplayText(displayName(fixture.awayTeam) || fixture.awayTeam.name);
  const proj = evaluation.projection;

  const homeGames = isFiniteNum(proj?.homeGamesPlayed) ? proj.homeGamesPlayed : null;
  const awayGames = isFiniteNum(proj?.awayGamesPlayed) ? proj.awayGamesPlayed : null;

  const rawBbReason = cleanDisplayText(evaluation.abstentionReason || '');
  const isBbStale = /\bout of date\b|\bstale\b|\bdays? ago\b/i.test(rawBbReason);
  if (evaluation.needsHistory) {
    if (isBbStale) {
      const s1 = cleanDisplayText(
        `Abstained for ${home} vs ${away}: ${rawBbReason.replace(/\.$/, '')}.`
      );
      const s2 = cleanDisplayText(
        'Recent game recency validation failed, so calibrated totals and team projections are withheld.'
      );
      return {
        oneLineSummary: s1,
        fullSummary: `${s1} ${s2}`,
        driverTiles: [{ label: 'Data recency', value: rawBbReason }],
        marketBoard: buildBasketballMarketBoard({ evaluation, topPick: null, homeTeam: home, awayTeam: away }),
        validationPassed: true,
        fallbackApplied: false,
        reasoning: {
          sport: 'basketball',
          status: 'abstain',
          abstainCategory: 'stale_data',
          league: evaluation.league,
          homeTeam: home,
          awayTeam: away,
          homeGamesPlayed: homeGames,
          awayGamesPlayed: awayGames,
          reason: rawBbReason,
        },
        alternates: [],
        generatedAt: new Date().toISOString(),
      };
    }
    const gamesClause =
      homeGames !== null && awayGames !== null
        ? `: ${home} has ${plural(homeGames, 'stored game', 'stored games')} and ${away} has ${plural(
            awayGames,
            'stored game',
            'stored games'
          )}`
        : '';
    const s1 = cleanDisplayText(
      `Not enough history to recommend a pick for ${home} vs ${away}${gamesClause}.`
    );
    let s2 =
      rawBbReason ||
      'Additional verified season games are needed before publishing calibrated totals.';
    if (s2 && !/[.!?]$/.test(s2)) s2 += '.';
    const thinTiles: ExplanationDriverTile[] = [];
    if (homeGames !== null && awayGames !== null) {
      thinTiles.push({ label: 'Sample depth', value: `${homeGames}H / ${awayGames}A games` });
    }
    return {
      oneLineSummary: s1,
      fullSummary: `${s1} ${s2}`,
      driverTiles: thinTiles,
      marketBoard: buildBasketballMarketBoard({ evaluation, topPick: null, homeTeam: home, awayTeam: away }),
      validationPassed: true,
      fallbackApplied: false,
      reasoning: {
        sport: 'basketball',
        status: 'thin_history',
        league: evaluation.league,
        homeTeam: home,
        awayTeam: away,
        homeGamesPlayed: homeGames,
        awayGamesPlayed: awayGames,
        reason: s2,
      },
      alternates: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const topPick = activePickOverride !== undefined ? activePickOverride : evaluation.topPick;
  const bbScope = resolveBasketballTargetScope(topPick, home, away);
  const scopedTopBb = topPick
    ? resolveBasketballMarketLabelAndScope({
        marketCategory: topPick.marketCategory,
        side: topPick.side,
        isOver: !/\bunder\b/i.test(topPick.selection),
        line: topPick.line,
        rawSelection: topPick.selection,
        homeTeam: home,
        awayTeam: away,
      })
    : null;
  const topBbMarketScope = topPick
    ? topPick.marketScope || scopedTopBb?.marketScope
    : undefined;

  const bbHeadlineReason = deriveBasketballHeadlineReason(topPick, evaluation.picks || []);
  const alternates = selectTopBasketballAlternates(evaluation.picks || [], topPick, {
    headlineSelectionReason: bbHeadlineReason,
    homeTeam: home,
    awayTeam: away,
  });

  const cleanTopSel = scopedTopBb
    ? scopedTopBb.selection
    : topPick
    ? cleanDisplayText(topPick.selection)
    : '';
  const sentence1 =
    topPick && isFiniteNum(topPick.calibratedProbability)
      ? cleanDisplayText(
          `Model recommends ${cleanTopSel} at ${pct(topPick.calibratedProbability)} (${tierToDisplayLabel(
            topPick.tier
          )} confidence).`
        )
      : cleanDisplayText(
          `No qualified pick for ${home} vs ${away}: calibrated totals sit too close to available lines.`
        );

  const hasMeans =
    isFiniteNum(proj?.homeMean) &&
    isFiniteNum(proj?.awayMean) &&
    isFiniteNum(proj?.gameTotalMean);
  const hasStd = isFiniteNum(proj?.gameTotalStd);

  let sentence2 = '';
  if (bbScope.isTeamScoped) {
    const isHomeTarget = bbScope.scopeKind === 'home';
    const targetTeam = isHomeTarget ? home : away;
    const oppTeam = isHomeTarget ? away : home;
    const targetScored = isHomeTarget ? proj?.homeAvgScored : proj?.awayAvgScored;
    const oppAllowed = isHomeTarget ? proj?.awayAvgAllowed : proj?.homeAvgAllowed;
    const hasScopedScoring = isFiniteNum(targetScored) && isFiniteNum(oppAllowed);

    if (bbScope.isFirstHalf) {
      const h1TargetMean = isFiniteNum(topPick?.projectedMean)
        ? topPick.projectedMean
        : isHomeTarget
        ? proj?.h1HomeMean
        : proj?.h1AwayMean;
      const shareClause = isFiniteNum(proj?.h1ShareApplied)
        ? ` (${(proj.h1ShareApplied * 100).toFixed(1)}% 1st half share)`
        : '';
      const avgClause =
        isFiniteNum(targetScored) && isFiniteNum(oppAllowed)
          ? `, with ${targetTeam} averaging ${targetScored.toFixed(1)} full game pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts`
          : '';
      if (isFiniteNum(h1TargetMean)) {
        sentence2 = cleanDisplayText(
          `Model projects ${targetTeam} 1st half at ${h1TargetMean.toFixed(1)} pts${shareClause}${avgClause}.`
        );
      } else if (hasScopedScoring && isFiniteNum(targetScored) && isFiniteNum(oppAllowed)) {
        sentence2 = cleanDisplayText(
          `${targetTeam} averages ${targetScored.toFixed(1)} pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts.`
        );
      }
    } else {
      const targetMean = isFiniteNum(topPick?.projectedMean)
        ? topPick.projectedMean
        : isHomeTarget
        ? proj?.homeMean
        : proj?.awayMean;
      const targetStd = topPick?.projectedStd;
      const stdClause = isFiniteNum(targetStd) ? ` (std ${targetStd.toFixed(1)} pts)` : '';
      const avgClause =
        isFiniteNum(targetScored) && isFiniteNum(oppAllowed)
          ? `, with ${targetTeam} averaging ${targetScored.toFixed(1)} pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts`
          : '';
      if (isFiniteNum(targetMean)) {
        sentence2 = cleanDisplayText(
          `Model projects ${targetTeam} at ${targetMean.toFixed(1)} pts${stdClause}${avgClause}.`
        );
      } else if (hasScopedScoring && isFiniteNum(targetScored) && isFiniteNum(oppAllowed)) {
        sentence2 = cleanDisplayText(
          `${targetTeam} averages ${targetScored.toFixed(1)} pts scored vs ${oppTeam} allowing ${oppAllowed.toFixed(1)} pts.`
        );
      }
    }
  } else if (bbScope.isFirstHalf) {
    const h1Home = proj?.h1HomeMean;
    const h1Away = proj?.h1AwayMean;
    const h1Total = isFiniteNum(proj?.h1TotalMean) ? proj.h1TotalMean : topPick?.projectedMean;
    const h1Std = isFiniteNum(proj?.h1TotalStd) ? proj.h1TotalStd : topPick?.projectedStd;
    const stdClause = isFiniteNum(h1Std) ? `, std ${h1Std.toFixed(1)} pts` : '';
    const hScored = proj?.homeAvgScored;
    const aAllowed = proj?.awayAvgAllowed;
    const avgClause =
      isFiniteNum(hScored) && isFiniteNum(aAllowed)
        ? `, with ${home} averaging ${hScored.toFixed(1)} pts scored vs ${away} allowing ${aAllowed.toFixed(1)} pts`
        : '';
    if (
      isFiniteNum(h1Home) &&
      isFiniteNum(h1Away) &&
      isFiniteNum(h1Total) &&
      Math.abs(h1Home + h1Away - h1Total) <= 3.0
    ) {
      sentence2 = cleanDisplayText(
        `Model projects 1st half scoring at ${h1Home.toFixed(1)} for ${home} and ${h1Away.toFixed(
          1
        )} for ${away} (${h1Total.toFixed(1)} 1st half pts${stdClause})${avgClause}.`
      );
    } else if (isFiniteNum(h1Total)) {
      sentence2 = cleanDisplayText(
        `Model projects 1st half scoring at ${h1Total.toFixed(1)} pts${stdClause}${avgClause}.`
      );
    }
  } else {
    const hScored = proj?.homeAvgScored;
    const aAllowed = proj?.awayAvgAllowed;
    const hasTeamScoring = isFiniteNum(hScored) && isFiniteNum(aAllowed);
    if (hasMeans) {
      const stdClause = hasStd ? `, std ${proj.gameTotalStd.toFixed(1)} pts` : '';
      const avgClause =
        isFiniteNum(hScored) && isFiniteNum(aAllowed)
          ? `, with ${home} averaging ${hScored.toFixed(1)} pts scored vs ${away} allowing ${aAllowed.toFixed(
              1
            )} pts`
          : '';
      sentence2 = cleanDisplayText(
        `Model projects ${home} ${proj.homeMean.toFixed(1)} pts and ${away} ${proj.awayMean.toFixed(
          1
        )} pts (${proj.gameTotalMean.toFixed(1)} total pts${stdClause})${avgClause}.`
      );
    } else if (hasTeamScoring && isFiniteNum(hScored) && isFiniteNum(aAllowed)) {
      sentence2 = cleanDisplayText(
        `${home} averages ${hScored.toFixed(1)} points scored vs ${away} allowing ${aAllowed.toFixed(
          1
        )} points.`
      );
    }
  }

  const contextParts: string[] = [];
  if (isFiniteNum(proj?.paceAdjustment)) {
    const paceDeltaStr =
      proj.paceAdjustment >= 0
        ? `+${proj.paceAdjustment.toFixed(1)}`
        : `\u2212${Math.abs(proj.paceAdjustment).toFixed(1)}`;
    contextParts.push(
      Math.abs(proj.paceAdjustment) >= 0.3
        ? bbScope.isTeamScoped
          ? `pace matchup shifts team scoring by ${paceDeltaStr} pts`
          : `pace matchup shifts total by ${paceDeltaStr} pts`
        : `neutral pace matchup (${paceDeltaStr} pts)`
    );
  }

  const hasBothRest = isFiniteNum(proj?.homeRestDays) && isFiniteNum(proj?.awayRestDays);
  if (proj?.homeIsB2B && proj?.awayIsB2B) {
    contextParts.push(`both teams play on zero days rest in a back to back spot`);
  } else if (proj?.homeIsB2B) {
    const detail = hasBothRest ? ` (${proj.homeRestDays}d rest vs ${proj.awayRestDays}d for ${away})` : '';
    contextParts.push(`${home} plays on a back to back${detail}`);
  } else if (proj?.awayIsB2B) {
    const detail = hasBothRest ? ` (${proj.awayRestDays}d rest vs ${proj.homeRestDays}d for ${home})` : '';
    contextParts.push(`${away} plays on a back to back${detail}`);
  } else if (hasBothRest) {
    contextParts.push(
      `rest stands at ${plural(proj.homeRestDays!, 'day', 'days')} for ${home} and ${plural(
        proj.awayRestDays!,
        'day',
        'days'
      )} for ${away}`
    );
  }

  if (homeGames !== null && awayGames !== null && (homeGames < 10 || awayGames < 10)) {
    contextParts.push(`early sample risk (${homeGames} vs ${awayGames} games)`);
  }

  let contextSentence = '';
  if (contextParts.length > 0) {
    const joined = contextParts.join('; ');
    contextSentence = cleanDisplayText(`${joined.charAt(0).toUpperCase() + joined.slice(1)}.`);
  }

  let marketNote = '';
  const hasSportsbookTotal = isFiniteNum(fixture.basketballStats?.sportsbookTotal);
  const isFullGameTotal = !bbScope.isTeamScoped && !bbScope.isFirstHalf;
  const gameTotalStr =
    isFullGameTotal && isFiniteNum(proj?.gameTotalMean)
      ? ` (game total ${proj.gameTotalMean.toFixed(1)} pts)`
      : '';

  if (
    topPick &&
    !topPick.isModelLine &&
    isFiniteNum(topPick.marketOdds) &&
    isFiniteNum(topPick.projectedMean) &&
    isFiniteNum(topPick.line)
  ) {
    const evPart = isFiniteNum(topPick.expectedValue)
      ? ` (${topPick.expectedValue >= 0 ? '+' : '\u2212'}${Math.abs(topPick.expectedValue * 100).toFixed(1)}% EV)`
      : '';
    marketNote = `Model projects ${topPick.projectedMean.toFixed(1)} pts vs ${cleanDisplayText(
      topPick.priceSource
    )} line ${topPick.line.toFixed(1)} pts${gameTotalStr} at ${topPick.marketOdds.toFixed(2)} odds${evPart}.`;
  } else if (isFullGameTotal && hasSportsbookTotal && isFiniteNum(proj?.gameTotalMean)) {
    marketNote = `Model total ${proj.gameTotalMean.toFixed(1)} pts vs ${fixture.basketballStats!.sportsbookTotal!.toFixed(
      1
    )} pts posted total; no bookmaker price is available, so this is a model line only.`;
  } else if (topPick && isFiniteNum(topPick.projectedMean) && isFiniteNum(topPick.line)) {
    marketNote = `Model projects ${topPick.projectedMean.toFixed(1)} pts vs ${topPick.line.toFixed(
      1
    )} pts line${gameTotalStr}; no bookmaker price is available, so this is a model line only.`;
  } else if (evaluation.abstentionReason) {
    marketNote = cleanDisplayText(evaluation.abstentionReason);
    if (marketNote && !/[.!?]$/.test(marketNote)) marketNote += '.';
  }

  const fullSummary = [sentence1, sentence2, contextSentence, cleanDisplayText(marketNote)]
    .filter(Boolean)
    .slice(0, 4)
    .join(' ');

  const bbConfidenceTier: ConfidenceTier | undefined = topPick
    ? topPick.tier === 'HIGH'
      ? 'HIGH'
      : topPick.tier === 'MEDIUM'
      ? 'MEDIUM'
      : 'LOW'
    : undefined;
  const bbConfidenceReason =
    topPick && bbConfidenceTier === 'LOW'
      ? homeGames !== null && homeGames < 10
        ? cleanDisplayText(`only ${plural(homeGames, 'recent game', 'recent games')} for ${home}`)
        : awayGames !== null && awayGames < 10
        ? cleanDisplayText(`only ${plural(awayGames, 'recent game', 'recent games')} for ${away}`)
        : cleanDisplayText('small lift or elevated total variance')
      : undefined;

  const bbTiles: ExplanationDriverTile[] = [];
  if (bbScope.isTeamScoped) {
    const isHomeTarget = bbScope.scopeKind === 'home';
    const targetTeam = isHomeTarget ? home : away;
    const oppTeam = isHomeTarget ? away : home;
    const targetMean = bbScope.isFirstHalf
      ? isFiniteNum(topPick?.projectedMean)
        ? topPick.projectedMean
        : isHomeTarget
        ? proj?.h1HomeMean
        : proj?.h1AwayMean
      : isFiniteNum(topPick?.projectedMean)
      ? topPick.projectedMean
      : isHomeTarget
      ? proj?.homeMean
      : proj?.awayMean;
    const targetScored = isHomeTarget ? proj?.homeAvgScored : proj?.awayAvgScored;
    const oppAllowed = isHomeTarget ? proj?.awayAvgAllowed : proj?.homeAvgAllowed;

    if (isFiniteNum(targetMean)) {
      bbTiles.push({
        label: bbScope.isFirstHalf ? `${targetTeam} 1H proj` : `${targetTeam} proj`,
        value: `${targetMean.toFixed(1)} pts`,
      });
    }
    if (isFiniteNum(targetScored) && isFiniteNum(oppAllowed)) {
      bbTiles.push({
        label: `${targetTeam} vs ${oppTeam}`,
        value: `${targetScored.toFixed(1)} for / ${oppAllowed.toFixed(1)} allowed`,
      });
    }
  } else if (bbScope.isFirstHalf) {
    const h1Total = isFiniteNum(proj?.h1TotalMean) ? proj.h1TotalMean : topPick?.projectedMean;
    if (isFiniteNum(h1Total)) {
      bbTiles.push({ label: '1st half proj', value: `${h1Total.toFixed(1)} pts` });
    }
    if (isFiniteNum(proj?.h1HomeMean) && isFiniteNum(proj?.h1AwayMean)) {
      bbTiles.push({
        label: '1st half split',
        value: `${proj.h1HomeMean.toFixed(1)} / ${proj.h1AwayMean.toFixed(1)}`,
      });
    }
  } else {
    if (isFiniteNum(proj?.gameTotalMean)) {
      bbTiles.push({ label: 'Projected total', value: `${proj.gameTotalMean.toFixed(1)} pts` });
    }
    if (isFiniteNum(proj?.homeMean) && isFiniteNum(proj?.awayMean)) {
      bbTiles.push({
        label: 'Split projection',
        value: `${proj.homeMean.toFixed(1)} / ${proj.awayMean.toFixed(1)}`,
      });
    }
  }
  if (isFiniteNum(proj?.paceAdjustment)) {
    const sign = proj.paceAdjustment >= 0 ? '+' : '\u2212';
    bbTiles.push({
      label: 'Pace shift',
      value: `${sign}${Math.abs(proj.paceAdjustment).toFixed(1)} pts`,
    });
  }
  if (homeGames !== null && awayGames !== null) {
    bbTiles.push({ label: 'Sample depth', value: `${homeGames}H / ${awayGames}A games` });
  }

  let output: WrittenMatchExplanation = {
    oneLineSummary: splitFirstSentence(sentence1) || sentence1,
    fullSummary,
    driverTiles: bbTiles.slice(0, 4),
    marketBoard: buildBasketballMarketBoard({ evaluation, topPick, homeTeam: home, awayTeam: away }),
    headlineSelectionReason: bbHeadlineReason,
    activePickMarketCode: topPick?.marketCode,
    activePickMarketScope: topBbMarketScope,
    activePickSelection: cleanTopSel || undefined,
    activePickProbability:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? Number(topPick.calibratedProbability.toFixed(4))
        : undefined,
    activePickTier: bbConfidenceTier,
    confidenceTier: bbConfidenceTier,
    confidenceReason: bbConfidenceReason,
    rawProbability:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? Number(topPick.calibratedProbability.toFixed(4))
        : undefined,
    calibratedProbability:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? Number(topPick.calibratedProbability.toFixed(4))
        : undefined,
    reasoning: {
      sport: 'basketball',
      marketEvidenceFamily: 'basketball',
      marketScope: topBbMarketScope || null,
      status: topPick ? 'recommended' : 'abstain',
      league: evaluation.league,
      homeTeam: home,
      awayTeam: away,
      homeGamesPlayed: homeGames,
      awayGamesPlayed: awayGames,
      ...(bbScope.isTeamScoped
        ? {
            targetTeam: bbScope.scopeKind === 'away' ? away : home,
            targetProjected: isFiniteNum(topPick?.projectedMean)
              ? Number(topPick.projectedMean.toFixed(1))
              : null,
            targetAvgScored:
              bbScope.scopeKind === 'away'
                ? (isFiniteNum(proj?.awayAvgScored) ? Number(proj.awayAvgScored.toFixed(1)) : null)
                : (isFiniteNum(proj?.homeAvgScored) ? Number(proj.homeAvgScored.toFixed(1)) : null),
            opponentAvgAllowed:
              bbScope.scopeKind === 'away'
                ? (isFiniteNum(proj?.homeAvgAllowed) ? Number(proj.homeAvgAllowed.toFixed(1)) : null)
                : (isFiniteNum(proj?.awayAvgAllowed) ? Number(proj.awayAvgAllowed.toFixed(1)) : null),
          }
        : bbScope.isFirstHalf
        ? {
            h1HomeProjected: isFiniteNum(proj?.h1HomeMean) ? Number(proj.h1HomeMean.toFixed(1)) : null,
            h1AwayProjected: isFiniteNum(proj?.h1AwayMean) ? Number(proj.h1AwayMean.toFixed(1)) : null,
            h1ProjectedTotal: isFiniteNum(proj?.h1TotalMean) ? Number(proj.h1TotalMean.toFixed(1)) : null,
            h1ProjectedTotalStd: isFiniteNum(proj?.h1TotalStd) ? Number(proj.h1TotalStd.toFixed(1)) : null,
          }
        : {
            homeProjected: isFiniteNum(proj?.homeMean) ? Number(proj.homeMean.toFixed(1)) : null,
            awayProjected: isFiniteNum(proj?.awayMean) ? Number(proj.awayMean.toFixed(1)) : null,
            projectedTotal: isFiniteNum(proj?.gameTotalMean) ? Number(proj.gameTotalMean.toFixed(1)) : null,
            projectedTotalStd: isFiniteNum(proj?.gameTotalStd) ? Number(proj.gameTotalStd.toFixed(1)) : null,
            homeAvgScored: isFiniteNum(proj?.homeAvgScored) ? Number(proj.homeAvgScored.toFixed(1)) : null,
            awayAvgAllowed: isFiniteNum(proj?.awayAvgAllowed) ? Number(proj.awayAvgAllowed.toFixed(1)) : null,
            sportsbookTotal: hasSportsbookTotal ? fixture.basketballStats!.sportsbookTotal! : null,
          }),
      homePaceDelta: isFiniteNum(proj?.homePaceDelta) ? Number(proj.homePaceDelta.toFixed(2)) : null,
      awayPaceDelta: isFiniteNum(proj?.awayPaceDelta) ? Number(proj.awayPaceDelta.toFixed(2)) : null,
      paceAdjustment: isFiniteNum(proj?.paceAdjustment) ? Number(proj.paceAdjustment.toFixed(2)) : null,
      homeRestDays: isFiniteNum(proj?.homeRestDays) ? proj.homeRestDays : null,
      awayRestDays: isFiniteNum(proj?.awayRestDays) ? proj.awayRestDays : null,
      homeIsB2B: Boolean(proj?.homeIsB2B),
      awayIsB2B: Boolean(proj?.awayIsB2B),
      topPick: topPick
        ? {
            marketCode: topPick.marketCode,
            marketScope: topBbMarketScope || null,
            selection: cleanTopSel,
            line: topPick.line,
            probability: isFiniteNum(topPick.calibratedProbability)
              ? Number(topPick.calibratedProbability.toFixed(4))
              : null,
            tier: topPick.tier,
            isModelLine: topPick.isModelLine,
            priceSource: cleanDisplayText(topPick.priceSource),
            marketOdds: topPick.marketOdds,
            expectedValue: topPick.expectedValue,
          }
        : null,
    },
    alternates,
    generatedAt: new Date().toISOString(),
  };

  const validation = validateExplanationConsistency({
    sport: 'basketball',
    homeTeam: home,
    awayTeam: away,
    activePick:
      topPick && isFiniteNum(topPick.calibratedProbability)
        ? {
            marketCode: topPick.marketCode,
            selection: cleanTopSel,
            probability: topPick.calibratedProbability,
            confidenceTier: bbConfidenceTier,
            marketCategory: topPick.marketCategory,
            side: topPick.side,
          }
        : null,
    explanation: output,
    isThinHistory: false,
  });

  if (!validation.valid && validation.safeFallbackOneLine && validation.safeFallbackFull) {
    output = {
      ...output,
      oneLineSummary: validation.safeFallbackOneLine,
      fullSummary: validation.safeFallbackFull,
      validationPassed: false,
      validationIssues: validation.issues.map((i) => i.code),
      fallbackApplied: true,
    };
  } else {
    output.validationPassed = true;
    output.fallbackApplied = false;
  }

  return output;
}

export function generateBasketballExplanationForPick(params: {
  fixture: Fixture;
  evaluation?: BasketballGameEvaluation;
  activePick: BasketballPickCandidate | null;
}): WrittenMatchExplanation | undefined {
  if (!params.evaluation) return params.fixture.writtenExplanation;
  return generateBasketballExplanation({
    fixture: params.fixture,
    evaluation: params.evaluation,
    activePickOverride: params.activePick,
  });
}
