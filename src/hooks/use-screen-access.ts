"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { allowedScreens, type Screen } from "@/lib/navigation/screens";
import { homeFor } from "@/lib/navigation/home";

type Dept = { id: string; name: string; screens?: string[] | null };
type Loaded = { departments: Dept[]; mine: string[] };

// One load per signed-in person and account, shared by the sidebar, tab bar,
// search and page guard (they all mount together). A reload picks up changes.
let cache: { key: string; promise: Promise<Loaded> } | null = null;

function load(accountId: string, userId: string): Promise<Loaded> {
  const key = `${accountId}:${userId}`;
  if (cache?.key === key) return cache.promise;
  const supabase = createClient();
  const promise = (async () => {
    const withScreens = await supabase.from("departments").select("id, name, screens").eq("account_id", accountId);
    // A database that hasn't run migration 075 yet: fall back to the starting sets.
    const d = withScreens.error
      ? await supabase.from("departments").select("id, name").eq("account_id", accountId)
      : withScreens;
    const m = await supabase.from("department_members").select("department_id").eq("user_id", userId);
    return {
      departments: (d.data ?? []) as Dept[],
      mine: ((m.data ?? []) as { department_id: string }[]).map((r) => r.department_id),
    };
  })();
  cache = { key, promise };
  promise.catch(() => { if (cache?.promise === promise) cache = null; });
  return promise;
}

/**
 * The screens the signed-in person can open (null = every screen), and whether
 * that's known yet. Until it's known, callers show everything and block nothing.
 */
export function useScreenAccess(): { allowed: Set<Screen> | null; ready: boolean; home: string } {
  const { user, accountId, accountRole } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const isAdmin = accountRole === "owner" || accountRole === "admin";

  useEffect(() => {
    if (!user || !accountId || isAdmin) return;
    let cancelled = false;
    load(accountId, user.id).then((l) => { if (!cancelled) setLoaded(l); }, () => {});
    return () => { cancelled = true; };
  }, [user, accountId, isAdmin]);

  // (kept the same between renders, so effects that depend on it don't re-run)
  const allowed = useMemo(
    () =>
      loaded && !isAdmin
        ? allowedScreens({
            role: accountRole,
            accountHasDepartments: loaded.departments.length > 0,
            myDepartments: loaded.departments.filter((d) => loaded.mine.includes(d.id)),
          })
        : null,
    [loaded, isAdmin, accountRole],
  );

  // their department's start page (as at sign-in), where a blocked page sends them
  const home = useMemo(
    () =>
      homeFor({
        role: accountRole,
        departmentNames: (loaded?.departments ?? []).filter((d) => loaded?.mine.includes(d.id)).map((d) => d.name),
      }),
    [loaded, accountRole],
  );

  if (!accountRole) return { allowed: null, ready: false, home };
  if (isAdmin) return { allowed: null, ready: true, home };
  return { allowed, ready: !!loaded, home };
}
