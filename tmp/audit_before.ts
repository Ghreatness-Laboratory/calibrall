import { getFootballDataProvider } from '/app/applet/src/lib/data/provider';
import { matchesStore } from '/app/applet/src/lib/data/matchesStore';
import { getFixtureStatistics, buildFixtureContextFromStats } from '/app/applet/src/lib/data/fixtureStatistics';
import { DixonColesV25Evaluator } from '/app/applet/src/lib/prediction/v25/v25Evaluator';

async function main() {
  const prov = getFootballDataProvider();
  const live = await prov.getLiveFixtures();
  await matchesStore.preloadForFixtures(live.fixtures.filter(f => f.sport !== 'basketball'));

  const reasons: Record<string, number> = {};
  const todayDec05: any[] = [];

  for (const f of live.fixtures) {
    if (f.sport === 'basketball') continue;
    const s = getFixtureStatistics(f);
    const ctx = buildFixtureContextFromStats(f, s);
    const ev = DixonColesV25Evaluator.evaluateFixture(ctx);

    const key = ev.topPick
      ? 'PICK:' + ev.topPick.marketCode
      : 'ABSTAIN:' + String(ev.noRecommendationReason || '').slice(0, 75);
    reasons[key] = (reasons[key] || 0) + 1;

    if (f.kickoffTime.startsWith('2026-12-05')) {
      todayDec05.push({
        id: f.id,
        comp: f.competition.code,
        home: f.homeTeam.name,
        away: f.awayTeam.name,
        top: ev.topPick ? `${ev.topPick.marketCode} (${( (ev.topPick.calibratedProbability ?? ev.topPick.modelProbability) * 100).toFixed(1)}%)` : null,
        noRec: ev.noRecommendationReason,
        hs: s.homeSampleMatches,
        as: s.awaySampleMatches,
      });
    }

    if (/chelsea/i.test(f.homeTeam.name) && /liverpool/i.test(f.awayTeam.name)) {
      console.log('CHELSEA DETAIL:', JSON.stringify({
        id: f.id,
        comp: f.competition.code,
        insufficientData: s.insufficientData,
        homeSamples: s.homeSampleMatches,
        awaySamples: s.awaySampleMatches,
        noRec: ev.noRecommendationReason,
        ctxXg: [ctx.homeXg, ctx.awayXg],
        predsCount: ev.predictions.length,
        topPreds: ev.predictions.slice(0, 8).map(p => ({
          mc: p.marketCode,
          raw: p.rawModelProbability,
          cal: p.calibratedProbability,
          base: p.baselineProbability,
          edge: p.edgeOverBaseline,
          val: p.isValidated,
          qual: p.qualificationStatus,
        })),
      }, null, 2));
    }
  }

  console.log('SLATE BREAKDOWN:', JSON.stringify(reasons, null, 2));
  console.log('TODAY 2026-12-05 COUNT:', todayDec05.length);
  console.log('TODAY 2026-12-05 PICKS:', JSON.stringify(todayDec05.filter(x => x.top), null, 2));
  console.log('TODAY 2026-12-05 ABSTAIN SAMPLE:', JSON.stringify(todayDec05.filter(x => !x.top).slice(0, 10), null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
