-- ============================================================
-- 070 — Microsoft 365 sign-in: auto-join the company account
--
-- Without this, every first sign-in (Microsoft or email) creates a
-- brand-new personal account owned by that user (handle_new_user,
-- migration 017), and an admin has to send each colleague an invite
-- link. For an agency that signs everyone in with Microsoft 365, that
-- is one invite per employee.
--
-- This migration adds an opt-in rule table. When a user is created
-- through the `azure` provider and their email domain matches a rule,
-- they join that rule's account directly with its default role
-- (agent or viewer) instead of getting a personal account. Owners and
-- admins then promote people from Settings → Team as usual.
--
-- Nothing changes until a rule row exists, so upstream behaviour
-- (personal account per signup, invite links) is untouched.
--
-- Safety:
--   * Only the `azure` provider qualifies. An email/password signup
--     with a matching address still gets a personal account, because
--     anyone can type any email into a signup form.
--   * Set `azure_tenant_id` on the rule to require the Entra ID tenant
--     claim to match as well. If the claim is absent the user simply
--     gets a personal account (fails closed, never joins).
--   * Rules can't hand out `owner` or `admin`.
--   * The table is readable by the account's owner/admin only and
--     writable only by the service role / SQL editor.
--
-- Add a rule (SQL editor, once, after the owner has signed in):
--
--   INSERT INTO public.sso_auto_join (account_id, email_domain, default_role, azure_tenant_id)
--   SELECT account_id, 'youragency.in', 'agent', '<your-entra-tenant-id>'
--   FROM public.profiles WHERE email = 'ceo@youragency.in';
--
-- See docs/microsoft-365-login.md.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.sso_auto_join (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  email_domain TEXT NOT NULL,
  default_role account_role_enum NOT NULL DEFAULT 'agent',
  azure_tenant_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sso_auto_join_domain_lowercase
    CHECK (email_domain = lower(btrim(email_domain)) AND email_domain <> '' AND position('@' in email_domain) = 0),
  CONSTRAINT sso_auto_join_role_not_privileged
    CHECK (default_role IN ('agent', 'viewer'))
);

-- One account per domain: a user can only land in one place.
CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_auto_join_domain
  ON public.sso_auto_join (email_domain);

ALTER TABLE public.sso_auto_join ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sso_auto_join_select_admin ON public.sso_auto_join;
CREATE POLICY sso_auto_join_select_admin ON public.sso_auto_join
  FOR SELECT TO authenticated
  USING (is_account_member(account_id, 'admin'));

REVOKE ALL ON public.sso_auto_join FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.sso_auto_join FROM authenticated;
GRANT SELECT ON public.sso_auto_join TO authenticated;
GRANT ALL ON public.sso_auto_join TO service_role;

-- ------------------------------------------------------------
-- Signup trigger: same as 017, plus the Microsoft auto-join branch.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_account_id UUID;
  v_provider TEXT;
  v_domain TEXT;
  v_tenant TEXT;
  v_rule public.sso_auto_join%ROWTYPE;
BEGIN
  -- Microsoft returns `name`; email signups send `full_name`.
  v_full_name := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'name', ''),
    ''
  );

  v_provider := NEW.raw_app_meta_data->>'provider';

  IF v_provider = 'azure' AND NEW.email IS NOT NULL AND position('@' in NEW.email) > 1 THEN
    v_domain := lower(btrim(split_part(NEW.email, '@', 2)));
    v_tenant := COALESCE(
      NEW.raw_user_meta_data->'custom_claims'->>'tid',
      NEW.raw_user_meta_data->>'tid'
    );

    SELECT * INTO v_rule
    FROM public.sso_auto_join r
    WHERE r.email_domain = v_domain
      AND (r.azure_tenant_id IS NULL OR r.azure_tenant_id = v_tenant)
    LIMIT 1;

    IF FOUND THEN
      INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
      VALUES (NEW.id, v_full_name, NEW.email, v_rule.account_id, v_rule.default_role);
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.accounts (name, owner_user_id)
  VALUES (COALESCE(NULLIF(v_full_name, ''), NEW.email, 'My account'), NEW.id)
  RETURNING id INTO v_account_id;

  INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
  VALUES (NEW.id, v_full_name, NEW.email, v_account_id, 'owner');

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to bootstrap account/profile for user %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

-- The trigger itself (017) already points at public.handle_new_user();
-- CREATE OR REPLACE swaps the body in place, so it is not recreated.

-- ------------------------------------------------------------
-- redeem_invitation: same as 047, plus sso_auto_join in the "does the
-- old personal account hold data?" check. Without it, an owner whose
-- account carries an auto-join rule could redeem an invite elsewhere
-- and the rule would be deleted along with the account (ON DELETE
-- CASCADE). redeem-invitation-migration.test.ts enforces this list.
-- ------------------------------------------------------------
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
