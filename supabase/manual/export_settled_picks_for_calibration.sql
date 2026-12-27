-- READ ONLY. Changes nothing. Run in the Supabase SQL editor.
-- Purpose: export Calibrall's recorded picks together with the real final scores,
-- so the model's real hit rate can be compared with its predicted probability.
-- Send me the result of QUERY 2 (export as CSV). QUERY 1 is a quick health check.

-- QUERY 1: how many picks can be matched to a finished game?
SELECT
  COUNT(*)                                                          AS picks_total,
  COUNT(*) FILTER (WHERE m.id IS NOT NULL)                          AS matched_to_finished_game,
  COUNT(*) FILTER (WHERE m.id IS NULL)                              AS no_result_found,
  MIN(p.recorded_at)                                                AS first_pick,
  MAX(p.recorded_at)                                                AS last_pick
FROM public.football_picks p
LEFT JOIN public.matches m
  ON (m.id = p.fixture_id
       OR m.provider_id = p.fixture_id
       OR m.provider_id = regexp_replace(p.fixture_id, '^fix_', '')
       OR m.id = regexp_replace(p.fixture_id, '^fix_', '')
       OR m.id = 'fd_' || regexp_replace(p.fixture_id, '^fix_', ''))
 AND m.status = 'FINISHED'
WHERE COALESCE(p.is_hidden, false) = false
  AND p.voided_reason IS NULL;

-- QUERY 2: the export (one row per recorded pick with a finished result)
SELECT
  p.fixture_id,
  p.competition_code,
  p.kickoff_time,
  p.recorded_at,
  p.market_code,
  p.selection,
  p.calibrated_probability,
  p.confidence_tier,
  p.model_version,
  m.home_team_name,
  m.away_team_name,
  m.home_score,
  m.away_score,
  m.home_half_time_score,
  m.away_half_time_score,
  m.home_corners,
  m.away_corners,
  m.home_yellow_cards,
  m.away_yellow_cards,
  m.home_red_cards,
  m.away_red_cards
FROM public.football_picks p
JOIN public.matches m
  ON (m.id = p.fixture_id
       OR m.provider_id = p.fixture_id
       OR m.provider_id = regexp_replace(p.fixture_id, '^fix_', '')
       OR m.id = regexp_replace(p.fixture_id, '^fix_', '')
       OR m.id = 'fd_' || regexp_replace(p.fixture_id, '^fix_', ''))
 AND m.status = 'FINISHED'
WHERE COALESCE(p.is_hidden, false) = false
  AND p.voided_reason IS NULL
ORDER BY p.recorded_at;
