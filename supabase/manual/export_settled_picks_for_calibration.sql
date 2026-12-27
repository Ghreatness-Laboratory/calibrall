-- READ ONLY. Changes nothing. Run in the Supabase SQL editor.
-- Purpose: export Calibrall's recorded picks together with the real final scores,
-- so the model's real hit rate can be compared with its predicted probability.
--
-- ID note: picks store fixture_id like 'fix_558827' / 'fix_sm_19713835', while the
-- matches table stores 'fdorg:558827' / 'sm:19713835' (and some duplicate 'fdco:' rows).

-- QUERY 1: how many picks can be matched to a finished game?
WITH mapped AS (
  SELECT p.fixture_id,
         CASE
           WHEN p.fixture_id LIKE 'fix\_sm\_%' THEN 'sm:' || substring(p.fixture_id from 8)
           WHEN p.fixture_id LIKE 'fix\_%'     THEN 'fdorg:' || substring(p.fixture_id from 5)
           ELSE p.fixture_id
         END AS match_key
  FROM public.football_picks p
  WHERE COALESCE(p.is_hidden,false) = false AND p.voided_reason IS NULL
)
SELECT COUNT(*) AS picks_total,
       COUNT(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM public.matches m
         WHERE (m.id = mapped.match_key OR m.id = mapped.fixture_id)
           AND m.status = 'FINISHED')) AS matched_to_finished_game
FROM mapped;

-- QUERY 2: the export (one row per pick that has a finished result)
SELECT DISTINCT ON (p.fixture_id)
  p.fixture_id, p.competition_code, p.kickoff_time, p.recorded_at,
  p.market_code, p.selection, p.calibrated_probability,
  p.confidence_tier, p.model_version,
  m.home_team_name, m.away_team_name,
  m.home_score, m.away_score,
  m.home_half_time_score, m.away_half_time_score,
  m.home_corners, m.away_corners,
  m.home_yellow_cards, m.away_yellow_cards,
  m.home_red_cards, m.away_red_cards
FROM public.football_picks p
JOIN public.matches m
  ON m.status = 'FINISHED'
 AND (m.id = p.fixture_id
      OR m.id = CASE
           WHEN p.fixture_id LIKE 'fix\_sm\_%' THEN 'sm:' || substring(p.fixture_id from 8)
           WHEN p.fixture_id LIKE 'fix\_%'     THEN 'fdorg:' || substring(p.fixture_id from 5)
         END)
WHERE COALESCE(p.is_hidden,false) = false
  AND p.voided_reason IS NULL
ORDER BY p.fixture_id, p.recorded_at;
