-- "Active now" counter for the admin console.
-- Each open browser tab sends a small heartbeat with a random anonymous id. No names, emails,
-- IP addresses or pages are stored. Only the server (service role) can read or write it.

CREATE TABLE IF NOT EXISTS public.site_presence (
    visitor_id UUID PRIMARY KEY,
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    signed_in BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS site_presence_last_seen_idx ON public.site_presence (last_seen DESC);

ALTER TABLE public.site_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access site_presence" ON public.site_presence;

REVOKE ALL ON TABLE public.site_presence FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.site_presence TO service_role;

CREATE POLICY "Service role full access site_presence"
    ON public.site_presence
    FOR ALL
    TO service_role
    USING (TRUE)
    WITH CHECK (TRUE);
