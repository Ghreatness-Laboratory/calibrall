-- Basketball calibrator params and the calibration summary were written to
-- public.sync_step_state using columns that table does not have (step_key, metadata),
-- so the weekly backfill failed with "Could not find the 'metadata' column".
-- They now live in their own table. Also lets sync_step_state hold the 'catchup' step the
-- code already writes (it was rejected by the old CHECK on step_name).

CREATE TABLE IF NOT EXISTS public.calibration_state (
    step_key TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'COMPLETED',
    sport TEXT NOT NULL DEFAULT 'basketball',
    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.calibration_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read calibration_state" ON public.calibration_state;
DROP POLICY IF EXISTS "Service role full access calibration_state" ON public.calibration_state;

REVOKE ALL ON TABLE public.calibration_state FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.calibration_state TO authenticated;
GRANT ALL ON TABLE public.calibration_state TO service_role;

CREATE POLICY "Admins read calibration_state"
    ON public.calibration_state
    FOR SELECT
    TO authenticated
    USING (public.is_current_user_admin());

CREATE POLICY "Service role full access calibration_state"
    ON public.calibration_state
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

ALTER TABLE public.sync_step_state
    DROP CONSTRAINT IF EXISTS sync_step_state_step_name_check;
ALTER TABLE public.sync_step_state
    ADD CONSTRAINT sync_step_state_step_name_check
    CHECK (step_name IN ('fixtures', 'results', 'recompute', 'settlement', 'catchup'));
