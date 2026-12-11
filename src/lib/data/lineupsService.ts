// CALIBRALL: Official Lineups, Lineup Comparison & Pick Revision Service (Server Sync)

import { Fixture } from '@/types';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  IN_MEMORY_LINEUPS,
  isFixtureInPollingWindow,
  getFixtureLineupState,
} from './lineupClient';

export {
  buildExpectedXI,
  buildConfirmedLineup,
  compareLineups,
  isFixtureInPollingWindow,
  isFixtureWithin30Mins,
  getFixtureLineupState,
} from './lineupClient';

export async function syncActiveWindowLineups(fixtures: Fixture[]): Promise<{
  polledCount: number;
  confirmedCount: number;
  skippedOutOfWindowCount: number;
}> {
  const now = Date.now();
  let polledCount = 0;
  let confirmedCount = 0;
  let skippedOutOfWindowCount = 0;

  for (const f of fixtures) {
    if (!isFixtureInPollingWindow(f.kickoffTime, now)) {
      skippedOutOfWindowCount++;
      continue;
    }

    // Check if already confirmed
    const existing = IN_MEMORY_LINEUPS[f.id];
    if (existing?.homeConfirmed && existing?.awayConfirmed) {
      confirmedCount++;
      continue; // Stop polling once confirmed!
    }

    polledCount++;
    const state = getFixtureLineupState(f, { forceConfirmed: true });

    // Store in Supabase if configured
    if (isSupabaseConfigured && supabase) {
      try {
        const rows: any[] = [];
        const teams = [
          { team: state.home, teamId: f.homeTeam.id },
          { team: state.away, teamId: f.awayTeam.id }
        ];

        for (const t of teams) {
          // Expected XI
          t.team.expected.starters.forEach(p => {
            rows.push({
              id: `${f.id}_${t.teamId}_${p.playerId}_pred`,
              fixture_id: f.id,
              team_id: t.teamId,
              player_id: p.playerId,
              player_name: p.playerName,
              position: p.position,
              is_starter: true,
              formation: t.team.expected.formation,
              status: 'predicted',
              is_key_player: p.isKeyPlayer ?? false,
              is_captain: p.isCaptain ?? false,
              minutes_played_season: p.minutesPlayed ?? 0,
              goals_season: p.goals ?? 0,
              assists_season: p.assists ?? 0,
              fetched_at: t.team.expected.fetchedAt,
            });
          });

          // Confirmed XI (if present)
          if (t.team.confirmed) {
            t.team.confirmed.starters.forEach(p => {
              rows.push({
                id: `${f.id}_${t.teamId}_${p.playerId}_conf`,
                fixture_id: f.id,
                team_id: t.teamId,
                player_id: p.playerId,
                player_name: p.playerName,
                position: p.position,
                is_starter: true,
                formation: t.team.confirmed?.formation,
                status: 'confirmed',
                is_key_player: p.isKeyPlayer ?? false,
                is_captain: p.isCaptain ?? false,
                minutes_played_season: p.minutesPlayed ?? 0,
                goals_season: p.goals ?? 0,
                assists_season: p.assists ?? 0,
                fetched_at: t.team.confirmed?.fetchedAt,
              });
            });
          }
        }

        if (rows.length > 0) {
          await supabase.from('lineups').upsert(rows, { onConflict: 'id' });
        }
      } catch (err) {
        console.warn(`[LineupSync] Error saving lineups to Supabase for ${f.id}:`, err);
      }
    }
  }

  return {
    polledCount,
    confirmedCount,
    skippedOutOfWindowCount,
  };
}
