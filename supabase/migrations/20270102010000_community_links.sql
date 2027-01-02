-- Community links shown on /community. Edited by admins in the admin console.
-- Rows are created empty and disabled; nothing is shown until an admin saves a real link.
-- Only the server (service role) can read or write this table.

CREATE TABLE IF NOT EXISTS public.community_links (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by TEXT
);

INSERT INTO public.community_links (key, label, sort_order) VALUES
    ('whatsapp_group', 'WhatsApp group chat', 1),
    ('telegram_channel', 'Telegram channel', 2),
    ('whatsapp_channel', 'WhatsApp channel', 3),
    ('x_account', 'X (Twitter)', 4)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.community_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access community_links" ON public.community_links;

REVOKE ALL ON TABLE public.community_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.community_links TO service_role;

CREATE POLICY "Service role full access community_links"
    ON public.community_links
    FOR ALL
    TO service_role
    USING (TRUE)
    WITH CHECK (TRUE);
