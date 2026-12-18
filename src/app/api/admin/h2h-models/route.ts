import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import h2hCalibratedConfigJson from '@/lib/prediction/h2hCalibratedConfig.json';
import {
  listAllLeagueH2HModesSync,
  setLeagueH2HModeSync,
  type H2HCalibratedConfigFile,
  type H2HLeagueMode,
} from '@/lib/prediction/h2hConfigStore';
import { getCanonicalLeagueKey } from '@/lib/prediction/calibratedParams';
import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';
import { getFootballDataProvider } from '@/lib/data/provider';
import { DixonColesV25Evaluator } from '@/lib/prediction/v25/v25Evaluator';
import { computeForwardH2HComparison } from '@/lib/prediction/h2hForwardEval';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const rl = checkRateLimit({
    key: `admin:h2h:read:${auth.session.user.id}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) return rl.errorResponse!;

  try {
    const cfg = h2hCalibratedConfigJson as unknown as H2HCalibratedConfigFile;
    const modes = listAllLeagueH2HModesSync();
    const leagues = Object.values(cfg.leagueResults || {}).map(lr => ({
      competitionCode: lr.competitionCode,
      leagueGroup: lr.leagueGroup,
      heldOutMatches: lr.heldOutMatches,
      promotedMarkets: lr.promotedMarkets,
      keptBaselineMarkets: lr.keptBaselineMarkets,
      markets: lr.markets,
      activeMode: modes[lr.competitionCode]?.mode ?? 'baseline',
      updatedAt: modes[lr.competitionCode]?.updatedAt ?? null,
      updatedBy: modes[lr.competitionCode]?.updatedBy ?? null,
    }));

    // Optional shadow comparison preview across upcoming slate fixtures
    const shadowPreview: Array<{
      fixtureId: string;
      competitionCode: string;
      matchTitle: string;
      kickoffTime: string;
      meetingsCount: number;
      baselinePick: string | null;
      baselineProb: number | null;
      h2hShadowPick: string | null;
      h2hShadowProb: number | null;
      changedByH2H: boolean;
      conflictDetected: boolean;
      conflictReason?: string;
    }> = [];

    try {
      const provider = getFootballDataProvider();
      const fixtures = await provider.getFixtures();
      const upcoming = fixtures.filter(f => f.status !== 'FINISHED').slice(0, 40);
      for (const f of upcoming) {
        const ctx = await provider.getFixtureContext(f.id);
        if (!ctx || ctx.insufficientData || ctx.hasRealTeamStrength === false) continue;
        const baseRes = DixonColesV25Evaluator.evaluateFixture({ ...ctx, h2hModeOverride: 'baseline' });
        const h2hRes = DixonColesV25Evaluator.evaluateFixture({ ...ctx, h2hModeOverride: 'h2h' });
        const baseTop = baseRes.topPick;
        const h2hTop = h2hRes.topPick;
        const baseCode = baseTop?.marketCode ?? null;
        const h2hCode = h2hTop?.marketCode ?? null;
        const changed = baseCode !== h2hCode;
        const conflictOnBase = baseTop
          ? Boolean(h2hRes.predictions.find(p => p.marketCode === baseTop.marketCode)?.h2hConflictDetected)
          : false;
        const conflictReason = baseTop
          ? h2hRes.predictions.find(p => p.marketCode === baseTop.marketCode)?.h2hConflictReason
          : undefined;
        shadowPreview.push({
          fixtureId: f.id,
          competitionCode: ctx.competitionCode,
          matchTitle: `${f.homeTeam.name} vs ${f.awayTeam.name}`,
          kickoffTime: f.kickoffTime,
          meetingsCount: baseRes.features.h2hContext?.bundle.meetingsCount ?? baseRes.h2hPanel?.meetingsCount ?? 0,
          baselinePick: baseTop ? baseTop.selection : null,
          baselineProb: baseTop ? Number((baseTop.calibratedProbability ?? baseTop.modelProbability).toFixed(4)) : null,
          h2hShadowPick: h2hTop ? h2hTop.selection : null,
          h2hShadowProb: h2hTop ? Number((h2hTop.calibratedProbability ?? h2hTop.modelProbability).toFixed(4)) : null,
          changedByH2H: changed,
          conflictDetected: conflictOnBase,
          conflictReason,
        });
      }
    } catch {
      // Non-fatal if fixture preview unavailable
    }

    const forwardComparison = await computeForwardH2HComparison();

    return NextResponse.json(
      {
        version: cfg.version,
        generatedAt: cfg.generatedAt,
        defaultMode: cfg.defaultMode,
        minMeetings: cfg.minMeetings,
        maxMeetings: cfg.maxMeetings,
        lookbackYears: cfg.lookbackYears,
        maxProbShiftCap: cfg.maxProbShiftCap,
        familyWeightsByGroup: cfg.familyWeightsByGroup,
        overallMarketSummary: cfg.overallMarketSummary,
        groupMarketPromotions: cfg.groupMarketPromotions || {},
        rerank: cfg.rerank || null,
        forwardComparison,
        leagues,
        shadowPreview,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load H2H model configuration.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const rl = checkRateLimit({
    key: `admin:h2h:update:${auth.session.user.id}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) return rl.errorResponse!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Invalid H2H toggle payload.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const rawCode = typeof body.competitionCode === 'string' ? body.competitionCode.trim() : '';
    const mode: H2HLeagueMode | null =
      body.mode === 'h2h' ? 'h2h' : body.mode === 'baseline' ? 'baseline' : null;

    if (!rawCode || !mode) {
      return NextResponse.json(
        { error: 'competitionCode and mode (baseline or h2h) are required.' },
        { status: 400, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const canon = getCanonicalLeagueKey(rawCode);
    const updated = setLeagueH2HModeSync(canon, mode, auth.session.user.email || auth.session.user.id);

    // Clear pre-kickoff cached picks for this league so next request reflects the active model mode
    if (!isProductionRuntime()) {
      try {
        const db = getLocalDatabase();
        if (db) {
          db.prepare(
            `DELETE FROM football_picks WHERE competition_code = ? OR competition_code = ?`
          ).run(canon, rawCode.toUpperCase());

          db.prepare(
            `INSERT INTO admin_audit_log (
              id, admin_id, admin_email, target_user_id, action, entity_type, entity_id,
              before_state, after_state, note, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            crypto.randomUUID(),
            auth.session.user.id,
            auth.session.user.email,
            null,
            'h2h_league_mode_switch',
            'model_config',
            canon,
            JSON.stringify({ mode: updated.previousMode }),
            JSON.stringify({ mode: updated.mode }),
            `Switched ${canon} H2H model from ${updated.previousMode} to ${updated.mode}`,
            updated.updatedAt
          );
        }
      } catch {
        // Non-fatal audit/cache error
      }
    }

    return NextResponse.json(updated, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update league H2H mode.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
