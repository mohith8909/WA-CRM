-- ============================================================
-- 072 — Campaigns: the work the agency delivers for a client
--
-- A campaign is one client job (a Diwali launch, a lead-gen push).
-- Every department works inside it:
--
--   campaign_tasks     — who does what by when, any department
--   campaign_channels  — Digital: each ad platform the campaign runs on
--                        (Meta Ads, Google Ads, Instagram, WhatsApp, ...)
--   channel_results    — Digital: the numbers the channel owner reports
--                        for a period (impressions, leads, quality leads,
--                        spend, ...)
--   campaign_creatives — Graphic Design: each deliverable, with its
--                        requirements, sizes, approval status and the
--                        link to the files
--
-- Who sees a campaign (public.can_view_campaign):
--   1. Owner and admin see every campaign.
--   2. An account with no departments: everyone sees everything.
--   3. A campaign with no lead department: everyone in the account.
--   4. Members of the lead department, and of any department ticked
--      as able to see it (the same Settings > Departments ticks that
--      govern chats — tick every department for Operations).
--   5. Its owner and its creator.
--   6. Anyone with a task, channel or creative in it.
-- Child rows follow their campaign; a person also always sees a row
-- assigned to them.
--
-- Agents and above create and edit. Deleting a campaign needs admin.
--
-- Also: deals.external_ref, so a lead pushed in from Lead Radar
-- (POST /api/v1/leads) is updated, not duplicated, on the next push.
-- ============================================================

-- ---- campaigns ------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  client_name TEXT,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  department_id UUID,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planning',
  brief TEXT,
  start_date DATE,
  launch_date DATE,
  end_date DATE,
  budget NUMERIC(14,2),
  currency TEXT NOT NULL DEFAULT 'INR',
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT campaigns_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT campaigns_name_valid CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT campaigns_client_name_len CHECK (client_name IS NULL OR char_length(client_name) <= 120),
  CONSTRAINT campaigns_brief_len CHECK (brief IS NULL OR char_length(brief) <= 10000),
  CONSTRAINT campaigns_status_valid CHECK (status IN
    ('planning', 'in_production', 'client_review', 'live', 'completed', 'on_hold', 'cancelled')),
  CONSTRAINT campaigns_dates_order CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT campaigns_budget_valid CHECK (budget IS NULL OR budget >= 0),
  CONSTRAINT campaigns_currency_valid CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT campaigns_department_fkey FOREIGN KEY (account_id, department_id)
    REFERENCES public.departments (account_id, id) ON DELETE SET NULL (department_id)
);
CREATE INDEX IF NOT EXISTS idx_campaigns_account_status ON public.campaigns (account_id, status);
CREATE INDEX IF NOT EXISTS idx_campaigns_owner ON public.campaigns (owner_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_deal ON public.campaigns (deal_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_contact ON public.campaigns (contact_id);

-- ---- tasks ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaign_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL,
  campaign_id UUID NOT NULL,
  title TEXT NOT NULL,
  notes TEXT,
  department_id UUID,
  assignee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'todo',
  completed_at TIMESTAMPTZ,
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT campaign_tasks_title_valid CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  CONSTRAINT campaign_tasks_notes_len CHECK (notes IS NULL OR char_length(notes) <= 4000),
  CONSTRAINT campaign_tasks_status_valid CHECK (status IN ('todo', 'in_progress', 'blocked', 'done')),
  FOREIGN KEY (account_id, campaign_id) REFERENCES public.campaigns (account_id, id) ON DELETE CASCADE,
  CONSTRAINT campaign_tasks_department_fkey FOREIGN KEY (account_id, department_id)
    REFERENCES public.departments (account_id, id) ON DELETE SET NULL (department_id)
);
CREATE INDEX IF NOT EXISTS idx_campaign_tasks_campaign ON public.campaign_tasks (campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_tasks_assignee ON public.campaign_tasks (assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_campaign_tasks_due ON public.campaign_tasks (account_id, due_date) WHERE status <> 'done';

-- ---- Digital: channels and their reported results -------------
CREATE TABLE IF NOT EXISTS public.campaign_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL,
  campaign_id UUID NOT NULL,
  platform TEXT NOT NULL,
  label TEXT,
  objective TEXT,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planned',
  start_date DATE,
  end_date DATE,
  budget NUMERIC(14,2),
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT campaign_channels_account_id_id_key UNIQUE (account_id, id),
  CONSTRAINT campaign_channels_platform_valid CHECK (platform IN
    ('meta_ads', 'google_ads', 'instagram', 'facebook', 'whatsapp', 'linkedin', 'youtube', 'email', 'other')),
  CONSTRAINT campaign_channels_objective_valid CHECK (objective IS NULL OR objective IN
    ('awareness', 'traffic', 'engagement', 'leads', 'messages', 'sales')),
  CONSTRAINT campaign_channels_status_valid CHECK (status IN ('planned', 'live', 'paused', 'ended')),
  CONSTRAINT campaign_channels_label_len CHECK (label IS NULL OR char_length(label) <= 120),
  CONSTRAINT campaign_channels_dates_order CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT campaign_channels_budget_valid CHECK (budget IS NULL OR budget >= 0),
  FOREIGN KEY (account_id, campaign_id) REFERENCES public.campaigns (account_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_campaign_channels_campaign ON public.campaign_channels (campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_channels_owner ON public.campaign_channels (owner_id);

CREATE TABLE IF NOT EXISTS public.channel_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL,
  channel_id UUID NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  impressions BIGINT,
  reach BIGINT,
  clicks BIGINT,
  leads INTEGER,
  quality_leads INTEGER,
  conversions INTEGER,
  spend NUMERIC(14,2),
  notes TEXT,
  entered_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT channel_results_period_order CHECK (period_end >= period_start),
  CONSTRAINT channel_results_nonnegative CHECK (
    coalesce(impressions, 0) >= 0 AND coalesce(reach, 0) >= 0 AND coalesce(clicks, 0) >= 0
    AND coalesce(leads, 0) >= 0 AND coalesce(quality_leads, 0) >= 0
    AND coalesce(conversions, 0) >= 0 AND coalesce(spend, 0) >= 0),
  CONSTRAINT channel_results_quality_le_leads CHECK (
    quality_leads IS NULL OR leads IS NULL OR quality_leads <= leads),
  CONSTRAINT channel_results_notes_len CHECK (notes IS NULL OR char_length(notes) <= 2000),
  CONSTRAINT channel_results_one_per_period UNIQUE (channel_id, period_start, period_end),
  FOREIGN KEY (account_id, channel_id) REFERENCES public.campaign_channels (account_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_channel_results_channel ON public.channel_results (channel_id, period_start);

-- ---- Graphic Design: creatives --------------------------------
CREATE TABLE IF NOT EXISTS public.campaign_creatives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL,
  campaign_id UUID NOT NULL,
  title TEXT NOT NULL,
  requirements TEXT,
  format TEXT NOT NULL DEFAULT 'static',
  platform TEXT,
  sizes TEXT[] NOT NULL DEFAULT '{}',
  copy_text TEXT,
  assignee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'requested',
  share_link TEXT,
  revisions INTEGER NOT NULL DEFAULT 0,
  client_feedback TEXT,
  approved_at TIMESTAMPTZ,
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT campaign_creatives_title_valid CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  CONSTRAINT campaign_creatives_requirements_len CHECK (requirements IS NULL OR char_length(requirements) <= 4000),
  CONSTRAINT campaign_creatives_copy_len CHECK (copy_text IS NULL OR char_length(copy_text) <= 4000),
  CONSTRAINT campaign_creatives_feedback_len CHECK (client_feedback IS NULL OR char_length(client_feedback) <= 4000),
  CONSTRAINT campaign_creatives_format_valid CHECK (format IN
    ('static', 'carousel', 'video', 'reel', 'story', 'banner', 'print', 'logo', 'other')),
  CONSTRAINT campaign_creatives_platform_len CHECK (platform IS NULL OR char_length(platform) <= 60),
  CONSTRAINT campaign_creatives_sizes_valid CHECK (cardinality(sizes) <= 20),
  CONSTRAINT campaign_creatives_status_valid CHECK (status IN
    ('requested', 'in_progress', 'internal_review', 'client_review', 'changes_requested', 'approved', 'delivered')),
  CONSTRAINT campaign_creatives_link_valid CHECK (
    share_link IS NULL OR (share_link ~* '^https://' AND char_length(share_link) <= 2000)),
  CONSTRAINT campaign_creatives_revisions_valid CHECK (revisions >= 0),
  FOREIGN KEY (account_id, campaign_id) REFERENCES public.campaigns (account_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_campaign_creatives_campaign ON public.campaign_creatives (campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_creatives_assignee ON public.campaign_creatives (assignee_id, status);

-- ---- deals.external_ref (Lead Radar sync) ---------------------
ALTER TABLE public.deals ADD COLUMN IF NOT EXISTS external_ref TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_external_ref_len') THEN
    ALTER TABLE public.deals ADD CONSTRAINT deals_external_ref_len
      CHECK (external_ref IS NULL OR char_length(external_ref) <= 200);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_deals_account_external_ref
  ON public.deals (account_id, external_ref) WHERE external_ref IS NOT NULL;

-- ---- integrity: people and records must be in the same account -
CREATE OR REPLACE FUNCTION public.campaign_user_in_account(p_account_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NULL OR EXISTS (
    SELECT 1 FROM profiles p WHERE p.user_id = p_user_id AND p.account_id = p_account_id
  );
$$;
ALTER FUNCTION public.campaign_user_in_account(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.campaign_user_in_account(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.campaign_user_in_account(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.campaigns_enforce_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM contacts c WHERE c.id = NEW.contact_id AND c.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'contact belongs to another account' USING ERRCODE = '23514';
  END IF;
  IF NEW.deal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM deals d WHERE d.id = NEW.deal_id AND d.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'deal belongs to another account' USING ERRCODE = '23514';
  END IF;
  IF NOT campaign_user_in_account(NEW.account_id, NEW.owner_id) THEN
    RAISE EXCEPTION 'owner is not a member of this account' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.campaigns_enforce_account() OWNER TO postgres;
DROP TRIGGER IF EXISTS campaigns_enforce_account ON public.campaigns;
CREATE TRIGGER campaigns_enforce_account
  BEFORE INSERT OR UPDATE OF contact_id, deal_id, owner_id, account_id ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.campaigns_enforce_account();

-- One trigger for the three child tables: checks the person column
-- (assignee_id or owner_id), stamps completion / approval / revision
-- rounds, and keeps updated_at fresh.
CREATE OR REPLACE FUNCTION public.campaign_children_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_person UUID;
BEGIN
  IF TG_TABLE_NAME = 'campaign_channels' THEN
    v_person := NEW.owner_id;
  ELSE
    v_person := NEW.assignee_id;
  END IF;
  IF NOT campaign_user_in_account(NEW.account_id, v_person) THEN
    RAISE EXCEPTION 'person is not a member of this account' USING ERRCODE = '23514';
  END IF;

  IF TG_TABLE_NAME = 'campaign_tasks' THEN
    IF NEW.status = 'done' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done') THEN
      NEW.completed_at := NOW();
    ELSIF NEW.status <> 'done' THEN
      NEW.completed_at := NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'campaign_creatives' THEN
    IF TG_OP = 'UPDATE' AND NEW.status = 'changes_requested'
       AND OLD.status IS DISTINCT FROM 'changes_requested' THEN
      NEW.revisions := OLD.revisions + 1;
    END IF;
    IF NEW.status IN ('approved', 'delivered') THEN
      IF TG_OP = 'INSERT' OR OLD.status NOT IN ('approved', 'delivered') THEN
        NEW.approved_at := NOW();
      END IF;
    ELSE
      NEW.approved_at := NULL;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.campaign_children_before_write() OWNER TO postgres;

DROP TRIGGER IF EXISTS campaign_tasks_before_write ON public.campaign_tasks;
CREATE TRIGGER campaign_tasks_before_write
  BEFORE INSERT OR UPDATE ON public.campaign_tasks
  FOR EACH ROW EXECUTE FUNCTION public.campaign_children_before_write();
DROP TRIGGER IF EXISTS campaign_channels_before_write ON public.campaign_channels;
CREATE TRIGGER campaign_channels_before_write
  BEFORE INSERT OR UPDATE ON public.campaign_channels
  FOR EACH ROW EXECUTE FUNCTION public.campaign_children_before_write();
DROP TRIGGER IF EXISTS campaign_creatives_before_write ON public.campaign_creatives;
CREATE TRIGGER campaign_creatives_before_write
  BEFORE INSERT OR UPDATE ON public.campaign_creatives
  FOR EACH ROW EXECUTE FUNCTION public.campaign_children_before_write();

DROP TRIGGER IF EXISTS set_updated_at ON public.campaigns;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.channel_results;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.channel_results
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ---- visibility -----------------------------------------------
CREATE OR REPLACE FUNCTION public.can_view_campaign(p_campaign_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM campaigns c
    WHERE c.id = p_campaign_id
      AND auth.uid() IS NOT NULL
      AND is_account_member(c.account_id)
      AND (
        is_account_member(c.account_id, 'admin')
        OR c.department_id IS NULL
        OR c.owner_id = auth.uid()
        OR c.created_by = auth.uid()
        OR can_view_department(c.account_id, c.department_id)
        OR EXISTS (SELECT 1 FROM campaign_tasks t
                   WHERE t.campaign_id = c.id AND t.assignee_id = auth.uid())
        OR EXISTS (SELECT 1 FROM campaign_creatives r
                   WHERE r.campaign_id = c.id AND r.assignee_id = auth.uid())
        OR EXISTS (SELECT 1 FROM campaign_channels h
                   WHERE h.campaign_id = c.id AND h.owner_id = auth.uid())
      )
  );
$$;
ALTER FUNCTION public.can_view_campaign(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_view_campaign(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_campaign(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_view_channel(p_channel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM campaign_channels h
    WHERE h.id = p_channel_id
      AND ((h.owner_id = auth.uid() AND is_account_member(h.account_id))
           OR can_view_campaign(h.campaign_id))
  );
$$;
ALTER FUNCTION public.can_view_channel(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_view_channel(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_channel(UUID) TO authenticated, service_role;

-- ---- row-level security ---------------------------------------
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_creatives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS campaigns_select ON public.campaigns;
CREATE POLICY campaigns_select ON public.campaigns
  FOR SELECT TO authenticated USING (can_view_campaign(id));
DROP POLICY IF EXISTS campaigns_insert ON public.campaigns;
CREATE POLICY campaigns_insert ON public.campaigns
  FOR INSERT TO authenticated
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS campaigns_update ON public.campaigns;
CREATE POLICY campaigns_update ON public.campaigns
  FOR UPDATE TO authenticated
  USING (is_account_member(account_id, 'agent') AND can_view_campaign(id))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS campaigns_delete ON public.campaigns;
CREATE POLICY campaigns_delete ON public.campaigns
  FOR DELETE TO authenticated USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS campaign_tasks_select ON public.campaign_tasks;
CREATE POLICY campaign_tasks_select ON public.campaign_tasks
  FOR SELECT TO authenticated
  USING ((assignee_id = auth.uid() AND is_account_member(account_id)) OR can_view_campaign(campaign_id));
DROP POLICY IF EXISTS campaign_tasks_write ON public.campaign_tasks;
CREATE POLICY campaign_tasks_write ON public.campaign_tasks
  FOR ALL TO authenticated
  USING (is_account_member(account_id, 'agent')
         AND (assignee_id = auth.uid() OR can_view_campaign(campaign_id)))
  WITH CHECK (is_account_member(account_id, 'agent')
              AND (assignee_id = auth.uid() OR can_view_campaign(campaign_id)));

DROP POLICY IF EXISTS campaign_channels_select ON public.campaign_channels;
CREATE POLICY campaign_channels_select ON public.campaign_channels
  FOR SELECT TO authenticated USING (can_view_channel(id));
DROP POLICY IF EXISTS campaign_channels_write ON public.campaign_channels;
CREATE POLICY campaign_channels_write ON public.campaign_channels
  FOR ALL TO authenticated
  USING (is_account_member(account_id, 'agent')
         AND (owner_id = auth.uid() OR can_view_campaign(campaign_id)))
  WITH CHECK (is_account_member(account_id, 'agent')
              AND (owner_id = auth.uid() OR can_view_campaign(campaign_id)));

DROP POLICY IF EXISTS channel_results_select ON public.channel_results;
CREATE POLICY channel_results_select ON public.channel_results
  FOR SELECT TO authenticated USING (can_view_channel(channel_id));
DROP POLICY IF EXISTS channel_results_write ON public.channel_results;
CREATE POLICY channel_results_write ON public.channel_results
  FOR ALL TO authenticated
  USING (is_account_member(account_id, 'agent') AND can_view_channel(channel_id))
  WITH CHECK (is_account_member(account_id, 'agent') AND can_view_channel(channel_id));

DROP POLICY IF EXISTS campaign_creatives_select ON public.campaign_creatives;
CREATE POLICY campaign_creatives_select ON public.campaign_creatives
  FOR SELECT TO authenticated
  USING ((assignee_id = auth.uid() AND is_account_member(account_id)) OR can_view_campaign(campaign_id));
DROP POLICY IF EXISTS campaign_creatives_write ON public.campaign_creatives;
CREATE POLICY campaign_creatives_write ON public.campaign_creatives
  FOR ALL TO authenticated
  USING (is_account_member(account_id, 'agent')
         AND (assignee_id = auth.uid() OR can_view_campaign(campaign_id)))
  WITH CHECK (is_account_member(account_id, 'agent')
              AND (assignee_id = auth.uid() OR can_view_campaign(campaign_id)));

-- ---- grants (new projects get no default table privileges) -----
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.campaigns, public.campaign_tasks, public.campaign_channels,
  public.channel_results, public.campaign_creatives
  TO authenticated, service_role;
REVOKE ALL ON
  public.campaigns, public.campaign_tasks, public.campaign_channels,
  public.channel_results, public.campaign_creatives
  FROM anon;

-- ---- redeem_invitation: same as 071, plus campaigns in the
-- "old account has data" check, so someone who has started campaigns
-- can't lose them by joining another account.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM sso_auto_join WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM departments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM campaigns WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
