-- ============================================================
-- 076: Lead Radar in the CRM
--
-- The agency website keeps reading the news and scoring leads; every
-- 10 minutes `crm tick radar` copies them here (GET /api/radar/cron,
-- service role). What staff do with a lead lives on its deal
-- (deals.external_ref = radar_leads.key): stage, owner, value, notes.
-- Only the follow-up date is kept on the lead itself.
--
-- Who can see it: people who can open the "lead-radar" screen
-- (owners, admins, and departments ticked for it, or named like
-- business development / sales until an admin ticks screens).
-- That is enforced here, not only by hiding the menu item.
-- ============================================================

-- A department's starting screens by name. Mirrors DEFAULTS in
-- src/lib/navigation/screens.ts: keep the two in step.
CREATE OR REPLACE FUNCTION public.department_default_screens(p_name TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_name ~* 'operation|\yops\y|account manag|project manag'
      THEN ARRAY['dashboard','inbox','campaigns','my-work','operations','contacts','pipelines']
    WHEN p_name ~* 'design|creative|graphic|studio|video|content'
      THEN ARRAY['campaigns','my-work']
    WHEN p_name ~* 'digital|perform|media|social|\yads?\y|seo'
      THEN ARRAY['inbox','campaigns','my-work','contacts','broadcasts','automations','flows','agents']
    WHEN p_name ~* 'business|\ybd\y|sales|growth'
      THEN ARRAY['dashboard','inbox','campaigns','my-work','contacts','pipelines','lead-radar','beebird']
    WHEN p_name ~* 'reception|support|front'
      THEN ARRAY['inbox','my-work','contacts']
    ELSE ARRAY['dashboard','inbox','campaigns','my-work','contacts']
  END;
$$;

-- Can the caller open this screen? Same rules as allowedScreens() in screens.ts.
CREATE OR REPLACE FUNCTION public.can_open_screen(p_account_id UUID, p_screen TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN FALSE
    WHEN NOT is_account_member(p_account_id) THEN FALSE
    WHEN is_account_member(p_account_id, 'admin') THEN TRUE
    WHEN NOT EXISTS (SELECT 1 FROM departments d WHERE d.account_id = p_account_id) THEN TRUE
    ELSE EXISTS (
      SELECT 1 FROM department_members m
      JOIN departments d ON d.id = m.department_id
      WHERE m.user_id = auth.uid()
        AND d.account_id = p_account_id
        AND p_screen = ANY (COALESCE(d.screens, department_default_screens(d.name)))
    )
  END;
$$;
ALTER FUNCTION public.can_open_screen(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_open_screen(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_open_screen(UUID, TEXT) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.radar_leads (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- Lead Radar's company key (letters and digits), also deals.external_ref
  key TEXT NOT NULL CHECK (char_length(key) BETWEEN 1 AND 100),
  company TEXT NOT NULL CHECK (char_length(company) BETWEEN 1 AND 200),
  score NUMERIC NOT NULL DEFAULT 0,
  level TEXT NOT NULL DEFAULT 'watch' CHECK (level IN ('hot', 'warm', 'watch')),
  south BOOLEAN NOT NULL DEFAULT FALSE,
  cities TEXT[] NOT NULL DEFAULT '{}',
  states TEXT[] NOT NULL DEFAULT '{}',
  types TEXT[] NOT NULL DEFAULT '{}',
  topics TEXT[] NOT NULL DEFAULT '{}',
  -- [{ type, label, title, link, source, date }], newest first, at most 8
  signals JSONB NOT NULL DEFAULT '[]',
  -- the website's saved contact lookup for the company (people, emails, phones)
  contacts JSONB,
  latest TIMESTAMPTZ,
  -- false once the company drops out of the last 30 days of news
  in_news BOOLEAN NOT NULL DEFAULT TRUE,
  follow_up DATE,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, key)
);
CREATE INDEX IF NOT EXISTS idx_radar_leads_account_score
  ON public.radar_leads (account_id, in_news, score DESC);

ALTER TABLE public.radar_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS radar_leads_select ON public.radar_leads;
CREATE POLICY radar_leads_select ON public.radar_leads
  FOR SELECT USING (can_open_screen(account_id, 'lead-radar'));
DROP POLICY IF EXISTS radar_leads_update ON public.radar_leads;
CREATE POLICY radar_leads_update ON public.radar_leads
  FOR UPDATE USING (can_open_screen(account_id, 'lead-radar'))
  WITH CHECK (can_open_screen(account_id, 'lead-radar'));

-- Staff change only the follow-up date; the sync (service role) writes the rest.
REVOKE ALL ON TABLE public.radar_leads FROM anon, authenticated;
GRANT SELECT ON TABLE public.radar_leads TO authenticated;
GRANT UPDATE (follow_up) ON TABLE public.radar_leads TO authenticated;
GRANT ALL ON TABLE public.radar_leads TO service_role;
