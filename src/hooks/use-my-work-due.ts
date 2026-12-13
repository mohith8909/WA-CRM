"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { todayISO } from "@/lib/campaigns/model";

/**
 * How many of my tasks and creatives are overdue or due today. Drives the
 * badge on My work in the sidebar and the phone tab bar. Refreshes every
 * minute and when the tab comes back into view; 0 while loading or on error.
 */
export function useMyWorkDue(): number {
  const supabase = useMemo(() => createClient(), []);
  const { user, accountId } = useAuth();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!user || !accountId) return;
    let cancelled = false;
    const load = async () => {
      const today = todayISO();
      const [tasks, creatives] = await Promise.all([
        supabase
          .from("campaign_tasks")
          .select("id", { count: "exact", head: true })
          .eq("account_id", accountId)
          .eq("assignee_id", user.id)
          .neq("status", "done")
          .lte("due_date", today),
        supabase
          .from("campaign_creatives")
          .select("id", { count: "exact", head: true })
          .eq("account_id", accountId)
          .eq("assignee_id", user.id)
          .not("status", "in", "(approved,delivered)")
          .lte("due_date", today),
      ]);
      if (!cancelled) setCount((tasks.count ?? 0) + (creatives.count ?? 0));
    };
    void load();
    const timer = setInterval(load, 60_000);
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [supabase, user, accountId]);

  return count;
}
