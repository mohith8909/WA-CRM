-- ============================================================
-- 078: Opportunities and the morning email in Lead Radar.
--
-- Opportunities (open briefs and tenders, event sponsors, events coming up,
-- openings) sit in radar_leads next to companies, with `kind` set. The
-- website's news finds most of them (`crm tick radar`); staff add others as
-- links (`added_by` set, so the sync never marks them stale). Status, owner,
-- value and notes live on the deal, as for companies.
--
-- The morning email and its per-person switch live in beebird_kv (server only).
-- Its bell notification uses type 'radar'.
-- ============================================================

ALTER TABLE public.radar_leads
  ADD COLUMN IF NOT EXISTS kind TEXT
    CHECK (kind IS NULL OR kind IN ('brief', 'sponsor', 'event', 'opening')),
  ADD COLUMN IF NOT EXISTS org TEXT CHECK (org IS NULL OR char_length(org) <= 200),
  ADD COLUMN IF NOT EXISTS starts_on DATE,
  ADD COLUMN IF NOT EXISTS ends_on DATE,
  -- the person who added it as a link, as "Name <email>"; null when the news found it
  ADD COLUMN IF NOT EXISTS added_by TEXT;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'task_assigned', 'creative_assigned', 'creative_changes_requested', 'beebird', 'radar'));
