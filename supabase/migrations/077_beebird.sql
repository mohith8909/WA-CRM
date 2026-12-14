-- ============================================================
-- 077: BeeBird in the CRM
--
-- BeeBird researches a Lead Radar lead with AI, writes a brief, three
-- emails and a pitch page, and after a person approves sends them from
-- that person's own Outlook (Microsoft Graph), follows up on day 3 and 7,
-- and stops when anyone replies. Ported from the agency website.
--
--   beebird_leads   one lead's outreach as one document (brief, contact,
--                   emails, pitch page, reply, history). Readable by people
--                   who can open the BeeBird screen; written only by the
--                   server (service role) after its own checks.
--   beebird_kv      small server-only values: the playbook, opt-outs, the
--                   pause switch, daily send counts, email checks, AI use,
--                   and each person's Outlook connection (refresh key
--                   encrypted with ENCRYPTION_KEY). No one reads it directly.
--   beebird_files   attachments (PDF, images, Office files, 3 MB each),
--                   server-only, served through /api/beebird/files/<id>.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.beebird_leads (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (char_length(key) BETWEEN 1 AND 100),
  record JSONB NOT NULL,
  stage TEXT NOT NULL,
  -- the pitch page address (brandtomandbrandter.com/for/<slug>)
  slug TEXT UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,60}$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, key)
);
CREATE INDEX IF NOT EXISTS idx_beebird_leads_stage
  ON public.beebird_leads (account_id, stage);

CREATE TABLE IF NOT EXISTS public.beebird_kv (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (char_length(key) BETWEEN 1 AND 300),
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, key)
);

CREATE TABLE IF NOT EXISTS public.beebird_files (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (id ~ '^[a-f0-9]{32}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  type TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 3145728),
  data_b64 TEXT NOT NULL,
  added_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, id)
);

ALTER TABLE public.beebird_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beebird_kv ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beebird_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS beebird_leads_select ON public.beebird_leads;
CREATE POLICY beebird_leads_select ON public.beebird_leads
  FOR SELECT USING (can_open_screen(account_id, 'beebird'));
-- beebird_kv and beebird_files: no policies, so only the service role reaches them.

REVOKE ALL ON TABLE public.beebird_leads, public.beebird_kv, public.beebird_files FROM anon, authenticated;
GRANT SELECT ON TABLE public.beebird_leads TO authenticated;
GRANT ALL ON TABLE public.beebird_leads, public.beebird_kv, public.beebird_files TO service_role;

-- BeeBird tells a lead's owner in the bell when the company replies or opens
-- the pitch page. Written by the server only; lead_key opens /beebird?key=.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS lead_key TEXT;
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'task_assigned', 'creative_assigned', 'creative_changes_requested', 'beebird'));
