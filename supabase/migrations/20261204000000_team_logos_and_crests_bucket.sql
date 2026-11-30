-- ====================================================================
-- CALIBRALL: Team Logos (logo_url, logo_source) & Public 'crests' Storage Bucket
-- Migration: 20261204000000_team_logos_and_crests_bucket.sql
--
-- Idempotent migration for production Supabase Postgres:
-- 1. Adds logo_url and logo_source columns to public.teams.
-- 2. Adds helpful index for querying teams missing logos per league.
-- 3. Ensures public.teams RLS permits public read and service_role write.
-- 4. Creates the public Supabase Storage bucket "crests" (<= 512 KB, image/webp, image/png, image/jpeg)
--    with public read & service_role upload/update/delete policies.
-- ====================================================================

BEGIN;

-- 1. Add logo_url and logo_source columns to public.teams
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS logo_source TEXT;

CREATE INDEX IF NOT EXISTS idx_teams_competition_logo
  ON public.teams (competition_code, logo_url);

-- 2. Ensure public.teams RLS policies allow read & service_role write
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read teams" ON public.teams;
DROP POLICY IF EXISTS "Public read access for teams" ON public.teams;
CREATE POLICY "Public read teams"
  ON public.teams
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Service role full access teams" ON public.teams;
CREATE POLICY "Service role full access teams"
  ON public.teams
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. Create public "crests" Storage bucket (512 KB max per resized 128px file)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'crests',
  'crests',
  true,
  524288,
  ARRAY['image/webp', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 4. Storage RLS policies for "crests" bucket
DROP POLICY IF EXISTS "Public read crests bucket" ON storage.objects;
CREATE POLICY "Public read crests bucket"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'crests');

DROP POLICY IF EXISTS "Service role write crests bucket" ON storage.objects;
CREATE POLICY "Service role write crests bucket"
  ON storage.objects
  FOR ALL
  TO service_role
  USING (bucket_id = 'crests')
  WITH CHECK (bucket_id = 'crests');

COMMIT;
