-- ============================================================
-- 074 — Each person's start page
--
-- Where someone lands after signing in. NULL means "automatic": the
-- app picks from their department (Graphic Design and Digital → My
-- work, Operations → Operations, Business development → Pipelines,
-- everyone else → Dashboard). People set their own in Settings › Your
-- profile; it isn't a privilege column, so the 034 trigger lets them.
-- ============================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS home_page TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_home_page_valid') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_home_page_valid CHECK (
      home_page IS NULL OR home_page IN
        ('dashboard', 'inbox', 'campaigns', 'my-work', 'operations', 'pipelines', 'contacts')
    );
  END IF;
END $$;
