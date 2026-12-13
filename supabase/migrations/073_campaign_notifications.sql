-- ============================================================
-- 073 — Notifications for campaign work
--
-- Someone is told when:
--   * a task is assigned to them             (task_assigned)
--   * a creative is assigned to them         (creative_assigned)
--   * their creative comes back with changes (creative_changes_requested)
--
-- Like conversation assignment (027), rows are written only by these
-- SECURITY DEFINER triggers, never by clients, and nobody is notified
-- about something they did themselves. `title` holds the task or
-- creative title and `body` the campaign name; the app words the rest
-- in the reader's language.
-- ============================================================

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'task_assigned', 'creative_assigned', 'creative_changes_requested'));

CREATE OR REPLACE FUNCTION public.notify_campaign_work()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type TEXT;
  v_campaign_name TEXT;
BEGIN
  IF TG_TABLE_NAME = 'campaign_tasks' THEN
    IF NEW.assignee_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id)
       AND NEW.status <> 'done' THEN
      v_type := 'task_assigned';
    END IF;
  ELSE
    IF NEW.assignee_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id) THEN
      v_type := 'creative_assigned';
    ELSIF TG_OP = 'UPDATE' AND NEW.assignee_id IS NOT NULL
       AND NEW.status = 'changes_requested'
       AND OLD.status IS DISTINCT FROM 'changes_requested' THEN
      v_type := 'creative_changes_requested';
    END IF;
  END IF;

  IF v_type IS NULL THEN
    RETURN NEW;
  END IF;
  -- Nothing to tell someone about their own action.
  IF auth.uid() IS NOT NULL AND auth.uid() = NEW.assignee_id THEN
    RETURN NEW;
  END IF;

  SELECT name INTO v_campaign_name FROM campaigns WHERE id = NEW.campaign_id;

  INSERT INTO notifications (account_id, user_id, type, campaign_id, actor_user_id, title, body)
  VALUES (NEW.account_id, NEW.assignee_id, v_type, NEW.campaign_id, auth.uid(),
          left(NEW.title, 200), left(coalesce(v_campaign_name, ''), 200));
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.notify_campaign_work() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.notify_campaign_work() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_campaign_task ON public.campaign_tasks;
CREATE TRIGGER notify_campaign_task
  AFTER INSERT OR UPDATE OF assignee_id ON public.campaign_tasks
  FOR EACH ROW EXECUTE FUNCTION public.notify_campaign_work();

DROP TRIGGER IF EXISTS notify_campaign_creative ON public.campaign_creatives;
CREATE TRIGGER notify_campaign_creative
  AFTER INSERT OR UPDATE OF assignee_id, status ON public.campaign_creatives
  FOR EACH ROW EXECUTE FUNCTION public.notify_campaign_work();
