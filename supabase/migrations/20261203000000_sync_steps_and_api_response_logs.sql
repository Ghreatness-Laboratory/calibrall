-- ====================================================================
-- CALIBRALL: Resumable Sync Step State, API Response Logs & Query Indexes
-- Migration: 20261203000000_sync_steps_and_api_response_logs.sql
-- ====================================================================

BEGIN;

-- 1. API Response Time Telemetry Logs (read in /admin)
CREATE TABLE IF NOT EXISTS public.api_response_logs (
    id TEXT PRIMARY KEY,
    route TEXT NOT NULL,
    method TEXT NOT NULL DEFAULT 'GET',
    status_code INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    sport TEXT,
    meta_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_response_logs_created_at
    ON public.api_response_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_response_logs_route_created
    ON public.api_response_logs (route, created_at DESC);

ALTER TABLE public.api_response_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read api_response_logs" ON public.api_response_logs;
DROP POLICY IF EXISTS "Service role full access api_response_logs" ON public.api_response_logs;

REVOKE ALL ON TABLE public.api_response_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.api_response_logs TO authenticated;
GRANT ALL ON TABLE public.api_response_logs TO service_role;

CREATE POLICY "Admins read api_response_logs"
    ON public.api_response_logs
    FOR SELECT
    TO authenticated
    USING (public.is_current_user_admin());

CREATE POLICY "Service role full access api_response_logs"
    ON public.api_response_logs
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

-- 2. Resumable Sync Pipeline Step State (fixtures, results, recompute, settlement)
CREATE TABLE IF NOT EXISTS public.sync_step_state (
    step_name TEXT PRIMARY KEY CHECK (step_name IN ('fixtures', 'results', 'recompute', 'settlement')),
    status TEXT NOT NULL DEFAULT 'IDLE',
    sport TEXT NOT NULL DEFAULT 'all',
    cursor TEXT,
    total_items INTEGER NOT NULL DEFAULT 0,
    processed_items INTEGER NOT NULL DEFAULT 0,
    last_started_at TIMESTAMPTZ,
    last_finished_at TIMESTAMPTZ,
    duration_ms INTEGER,
    last_error TEXT,
    details_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.sync_step_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read sync_step_state" ON public.sync_step_state;
DROP POLICY IF EXISTS "Service role full access sync_step_state" ON public.sync_step_state;

REVOKE ALL ON TABLE public.sync_step_state FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sync_step_state TO authenticated;
GRANT ALL ON TABLE public.sync_step_state TO service_role;

CREATE POLICY "Admins read sync_step_state"
    ON public.sync_step_state
    FOR SELECT
    TO authenticated
    USING (public.is_current_user_admin());

CREATE POLICY "Service role full access sync_step_state"
    ON public.sync_step_state
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

INSERT INTO public.sync_step_state (step_name, status)
VALUES
    ('fixtures', 'IDLE'),
    ('results', 'IDLE'),
    ('recompute', 'IDLE'),
    ('settlement', 'IDLE')
ON CONFLICT (step_name) DO NOTHING;

-- 3. Performance indexes for <1s paginated DB reads on /api/v1/fixtures
CREATE INDEX IF NOT EXISTS idx_fixtures_comp_kickoff
    ON public.fixtures (competition_id, kickoff_time ASC);
CREATE INDEX IF NOT EXISTS idx_fixtures_status_kickoff
    ON public.fixtures (status, kickoff_time ASC);
CREATE INDEX IF NOT EXISTS idx_fixtures_kickoff_id
    ON public.fixtures (kickoff_time ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_fixtures_updated_at
    ON public.fixtures (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_football_picks_kickoff
    ON public.football_picks (kickoff_time);
CREATE INDEX IF NOT EXISTS idx_bb_games_date_status
    ON public.bb_games (game_date, status);
CREATE INDEX IF NOT EXISTS idx_bb_picks_game_top
    ON public.bb_picks (game_id, is_top_pick);
CREATE INDEX IF NOT EXISTS idx_bb_picks_kickoff
    ON public.bb_picks (kickoff_utc);

COMMIT;
