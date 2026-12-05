-- Idempotent migration: compact persistent shadow_picks ledger for staged per-family promotion
-- and automatic rolling-50 rollback on serverless deployments.
-- Row footprint ~110 bytes + ~90 bytes index overhead (~200 bytes/row).
-- At ~1,500 fixtures/month x 2 engines (~3,000 rows/mo) => ~0.6 MB/month (~2.4 MB over 120-day retention).

CREATE TABLE IF NOT EXISTS public.shadow_picks (
  id BIGSERIAL PRIMARY KEY,
  fixture_id TEXT NOT NULL,
  league TEXT NOT NULL DEFAULT '',
  market TEXT NOT NULL,
  family TEXT NOT NULL DEFAULT 'result',
  engine_version TEXT NOT NULL, -- 'v2.5' | 'stacked'
  probability REAL NOT NULL,
  is_pick BOOLEAN NOT NULL DEFAULT TRUE,
  tier TEXT NOT NULL DEFAULT 'LOW',
  checks_passed SMALLINT,
  market_probability REAL,
  price REAL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  outcome REAL, -- 1 = won, 0 = lost, 0.75 / 0.5 / 0.25 for AH split
  settled_at TIMESTAMPTZ,
  CONSTRAINT shadow_picks_fixture_market_engine_uq UNIQUE (fixture_id, market, engine_version)
);

CREATE INDEX IF NOT EXISTS idx_shadow_picks_fixture_id
  ON public.shadow_picks (fixture_id);

CREATE INDEX IF NOT EXISTS idx_shadow_picks_created_at
  ON public.shadow_picks (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shadow_picks_family_settled
  ON public.shadow_picks (family, settled_at DESC)
  WHERE settled_at IS NOT NULL;

ALTER TABLE public.shadow_picks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shadow_picks_service_role_all ON public.shadow_picks;
CREATE POLICY shadow_picks_service_role_all
  ON public.shadow_picks
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS shadow_picks_admin_read ON public.shadow_picks;
CREATE POLICY shadow_picks_admin_read
  ON public.shadow_picks
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS shadow_picks_admin_write ON public.shadow_picks;
CREATE POLICY shadow_picks_admin_write
  ON public.shadow_picks
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

-- Prune rows older than 120 days to stay well under the 500 MB free-tier database limit
CREATE OR REPLACE FUNCTION public.prune_old_shadow_picks(retention_days INTEGER DEFAULT 120)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM public.shadow_picks
  WHERE created_at < NOW() - make_interval(days => GREATEST(1, retention_days));
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
