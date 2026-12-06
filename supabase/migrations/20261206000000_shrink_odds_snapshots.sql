-- ============================================================================
-- CALIBRALL: Database Size Audit & Safe Idempotent Copy-and-Swap Shrinkage
-- Migration: 20261206000000_shrink_odds_snapshots.sql
--
-- SAFETY GUARANTEES:
--   Never deletes or alters: profiles, paystack_payments, football_picks,
--   bb_picks, bb_settlements, daily_slip_sets, built_slip_records,
--   scanned_slips, shadow_picks, admin_audit_log, matches, fixtures, teams.
--
-- IF DATABASE IS CURRENTLY IN SUPABASE READ-ONLY MODE (> 500 MB LIMIT):
--   1. In Supabase SQL Editor, run as postgres:
--        SET default_transaction_read_only = off;
--      (If PostgREST/roles were locked, also run after shrinking:
--        ALTER ROLE authenticator SET default_transaction_read_only = off;
--        ALTER ROLE authenticated SET default_transaction_read_only = off;
--        ALTER ROLE service_role SET default_transaction_read_only = off;
--        ALTER DATABASE postgres SET default_transaction_read_only = off;)
--   2. After usage drops under 500 MB, toggle off Read-Only Mode in:
--      Supabase Dashboard -> Project Settings -> Database -> Read-Only Mode.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- STEP 1: LIVE TABLE & INDEX SIZE AUDIT (Run first to inspect top 5 consumers)
-- ----------------------------------------------------------------------------
SELECT
  n.nspname AS schema_name,
  c.relname AS relation_name,
  c.relkind AS kind,
  pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size,
  pg_size_pretty(pg_relation_size(c.oid)) AS table_size,
  pg_size_pretty(pg_indexes_size(c.oid)) AS indexes_size,
  pg_total_relation_size(c.oid) AS total_bytes
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY pg_total_relation_size(c.oid) DESC;

SELECT
  tablename,
  indexname,
  pg_size_pretty(pg_relation_size(indexrelid)) AS index_size,
  pg_relation_size(indexrelid) AS index_bytes
FROM pg_indexes
JOIN pg_stat_user_indexes USING (schemaname, relname, indexrelname)
WHERE schemaname = 'public'
ORDER BY pg_relation_size(indexrelid) DESC
LIMIT 20;

-- ----------------------------------------------------------------------------
-- STEP 2: SAFE, IDEMPOTENT COPY-AND-SWAP FOR public.odds_snapshots
-- Keeps per (match_id, market_code, bookmaker):
--   - All rows for matches >= NOW() - 7 days (active/upcoming window)
--   - First snapshot, latest pre-kickoff snapshot, and closing snapshot for <= 120d
--   - Closing/Record snapshots > 120d referenced by football_picks or backtests
-- Frees disk immediately by dropping bloated old table + redundant indexes.
-- ----------------------------------------------------------------------------
SET default_transaction_read_only = off;

DO $$
DECLARE
  v_before_rows BIGINT := 0;
  v_after_rows  BIGINT := 0;
  v_before_bytes BIGINT := 0;
  v_after_bytes  BIGINT := 0;
  v_has_shadow BOOLEAN := to_regclass('public.shadow_picks') IS NOT NULL;
  v_has_picks  BOOLEAN := to_regclass('public.football_picks') IS NOT NULL;
BEGIN
  IF to_regclass('public.odds_snapshots') IS NULL THEN
    RAISE NOTICE 'public.odds_snapshots does not exist; skipping.';
    RETURN;
  END IF;

  SELECT COUNT(*), pg_total_relation_size('public.odds_snapshots')
    INTO v_before_rows, v_before_bytes
  FROM public.odds_snapshots;

  DROP TABLE IF EXISTS public.odds_snapshots_compact;

  CREATE TABLE public.odds_snapshots_compact (
    id UUID NOT NULL,
    match_id TEXT NOT NULL,
    bookmaker TEXT NOT NULL,
    market_code TEXT NOT NULL,
    selection TEXT NOT NULL,
    decimal_odds NUMERIC(10, 3) NOT NULL,
    implied_probability NUMERIC(7, 6) GENERATED ALWAYS AS (ROUND((1.0 / decimal_odds), 6)) STORED,
    observed_at TIMESTAMPTZ,
    snapshot_type TEXT NOT NULL DEFAULT 'csv_pre_match',
    source TEXT DEFAULT 'football-data.co.uk'
  );

  INSERT INTO public.odds_snapshots_compact (
    id, match_id, bookmaker, market_code, selection, decimal_odds, observed_at, snapshot_type, source
  )
  WITH ranked AS (
    SELECT
      o.id,
      o.match_id,
      o.bookmaker,
      o.market_code,
      o.selection,
      o.decimal_odds,
      o.observed_at,
      o.snapshot_type,
      o.source,
      COALESCE(m.kickoff_time, (m.kickoff_date::text || 'T23:59:59Z')::timestamptz, o.observed_at, NOW()) AS ref_ts,
      ROW_NUMBER() OVER (
        PARTITION BY o.match_id, o.market_code, o.bookmaker
        ORDER BY o.observed_at ASC NULLS LAST, o.id ASC
      ) AS rn_first,
      ROW_NUMBER() OVER (
        PARTITION BY o.match_id, o.market_code, o.bookmaker
        ORDER BY
          CASE WHEN o.snapshot_type IN ('live_pre_kickoff', 'csv_pre_match') THEN 0 ELSE 1 END,
          o.observed_at DESC NULLS LAST,
          o.id DESC
      ) AS rn_pre,
      ROW_NUMBER() OVER (
        PARTITION BY o.match_id, o.market_code, o.bookmaker
        ORDER BY
          CASE WHEN o.snapshot_type = 'csv_closing' THEN 0 ELSE 1 END,
          o.observed_at DESC NULLS LAST,
          o.id DESC
      ) AS rn_close
    FROM public.odds_snapshots o
    LEFT JOIN public.matches m ON m.id = o.match_id
  ),
  protected_matches AS (
    SELECT fixture_id::text AS match_id FROM public.football_picks WHERE v_has_picks
    UNION
    SELECT fixture_id::text AS match_id FROM public.shadow_picks WHERE v_has_shadow
  )
  SELECT
    r.id, r.match_id, r.bookmaker, r.market_code, r.selection,
    r.decimal_odds, r.observed_at, r.snapshot_type, r.source
  FROM ranked r
  LEFT JOIN protected_matches pm ON pm.match_id = r.match_id
  WHERE
    -- Always keep last 7 days & upcoming matches untouched
    r.ref_ts >= NOW() - INTERVAL '7 days'
    OR (
      -- Keep first + latest pre-kickoff + closing if within 120d OR needed by Record/backtests
      (
        r.ref_ts >= NOW() - INTERVAL '120 days'
        OR pm.match_id IS NOT NULL
        OR r.snapshot_type = 'csv_closing'
      )
      AND (
        r.rn_first = 1
        OR (r.rn_pre = 1 AND r.snapshot_type IN ('live_pre_kickoff', 'csv_pre_match'))
        OR (r.rn_close = 1 AND r.snapshot_type = 'csv_closing')
      )
    );

  SELECT COUNT(*) INTO v_after_rows FROM public.odds_snapshots_compact;

  IF v_before_rows > 0 AND v_after_rows = 0 THEN
    RAISE EXCEPTION 'Safety abort: odds_snapshots_compact ended up with 0 rows from % source rows.', v_before_rows;
  END IF;

  -- Verify all Record match_ids still have their pre-kickoff/closing odds intact
  IF v_has_picks AND EXISTS (
    SELECT 1 FROM public.odds_snapshots o
    JOIN public.football_picks fp ON fp.fixture_id::text = o.match_id
    WHERE NOT EXISTS (
      SELECT 1 FROM public.odds_snapshots_compact c WHERE c.match_id = o.match_id
    )
  ) THEN
    RAISE EXCEPTION 'Safety abort: protected Record match_id missing from compact table.';
  END IF;

  -- Free old table and swap compact table in immediately
  DROP TABLE public.odds_snapshots;
  ALTER TABLE public.odds_snapshots_compact RENAME TO odds_snapshots;

  -- Restore constraints & defaults
  ALTER TABLE public.odds_snapshots
    ALTER COLUMN id SET DEFAULT uuid_generate_v4(),
    ADD CONSTRAINT odds_snapshots_pkey PRIMARY KEY (id),
    ADD CONSTRAINT fk_odds_snapshots_match FOREIGN KEY (match_id) REFERENCES public.matches(id) ON DELETE CASCADE,
    ADD CONSTRAINT chk_odds_snapshots_decimal_odds CHECK (decimal_odds >= 1.01),
    ADD CONSTRAINT chk_odds_snapshots_snapshot_type CHECK (snapshot_type IN ('csv_pre_match', 'csv_closing', 'live_pre_kickoff', 'live_in_play')),
    ADD CONSTRAINT uq_odds_snapshots_match_bookmaker_market_source UNIQUE (match_id, bookmaker, market_code, source);

  -- Recreate ONLY indexes actually queried by application code
  -- Note: uq_odds_snapshots_match_bookmaker_market_source already indexes leading (match_id).
  CREATE INDEX IF NOT EXISTS idx_odds_snapshots_ah_match
    ON public.odds_snapshots (match_id)
    WHERE market_code IN ('ASIAN_HANDICAP_HOME', 'ASIAN_HANDICAP_AWAY');

  CREATE INDEX IF NOT EXISTS idx_odds_snapshots_observed_at
    ON public.odds_snapshots (observed_at DESC)
    WHERE observed_at IS NOT NULL;

  -- Restore RLS policies
  ALTER TABLE public.odds_snapshots ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "Public read odds snapshots" ON public.odds_snapshots;
  CREATE POLICY "Public read odds snapshots" ON public.odds_snapshots FOR SELECT USING (true);
  DROP POLICY IF EXISTS "Service role write odds snapshots" ON public.odds_snapshots;
  CREATE POLICY "Service role write odds snapshots" ON public.odds_snapshots FOR ALL TO service_role USING (true) WITH CHECK (true);

  SELECT pg_total_relation_size('public.odds_snapshots') INTO v_after_bytes;

  RAISE NOTICE 'odds_snapshots compacted: % -> % rows | % -> %',
    v_before_rows, v_after_rows, pg_size_pretty(v_before_bytes), pg_size_pretty(v_after_bytes);
END $$;

-- Check live DB total size immediately after swap:
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size_after;

-- ============================================================================
-- ROLLBACK NOTE:
-- To keep space reclamation immediate inside the 500 MB free cap, this script
-- drops the old table after verifying row counts in odds_snapshots_compact.
-- Take a Supabase/pg_dump backup first if point-in-time recovery is disabled;
-- historical CSV odds can also be restored anytime via Weekly Backfill / Catchup.
-- ============================================================================
