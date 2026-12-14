-- ============================================================
-- 075 — Which screens each department sees
--
-- Owners and admins tick, per department, which screens (menu items) its
-- people can open. NULL means "not set yet": the app uses a starting set
-- picked from the department's name (src/lib/navigation/screens.ts), e.g.
-- Business Development gets Dashboard, Inbox, Campaigns, My work, Contacts,
-- Pipelines, Lead Radar and BeeBird. Owners and admins always see every
-- screen; someone in several departments sees every screen any of them has.
--
-- This hides screens in the app. It does not lock the data behind them:
-- chats stay locked by department in the database (071); other tables stay
-- account-wide. Reads and writes use the existing departments policies
-- (members read, admins write), so no new policy is needed.
-- ============================================================

ALTER TABLE public.departments ADD COLUMN IF NOT EXISTS screens TEXT[];

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'departments_screens_valid') THEN
    ALTER TABLE public.departments ADD CONSTRAINT departments_screens_valid CHECK (
      screens IS NULL OR screens <@ ARRAY[
        'dashboard', 'inbox', 'campaigns', 'my-work', 'operations', 'contacts',
        'pipelines', 'broadcasts', 'automations', 'flows', 'agents',
        'lead-radar', 'beebird'
      ]::TEXT[]
    );
  END IF;
END $$;
