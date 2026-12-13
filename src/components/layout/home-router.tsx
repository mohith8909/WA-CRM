"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { HOME_ROUTED_KEY, homeFor } from "@/lib/navigation/home";

/**
 * Sends someone to their start page the first time they reach the
 * Dashboard in a browser session (sign-in lands there). Their own choice
 * from Settings wins; otherwise their department decides. Later visits to
 * Dashboard in the same session stay on Dashboard. Renders nothing.
 */
export function HomeRouter() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, accountId, accountRole } = useAuth();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !user || !accountId || !accountRole) return;
    if (pathname !== "/dashboard") return;
    try {
      if (sessionStorage.getItem(HOME_ROUTED_KEY)) return;
      sessionStorage.setItem(HOME_ROUTED_KEY, "1");
    } catch {
      // No session storage (private mode): route once per page load.
    }
    done.current = true;
    const supabase = createClient();
    void (async () => {
      const [profile, memberships] = await Promise.all([
        supabase.from("profiles").select("home_page").eq("user_id", user.id).maybeSingle(),
        supabase.from("department_members").select("departments(name)").eq("user_id", user.id),
      ]);
      const departmentNames = ((memberships.data ?? []) as { departments: { name: string } | { name: string }[] | null }[])
        .flatMap((m) => (Array.isArray(m.departments) ? m.departments : m.departments ? [m.departments] : []))
        .map((d) => d.name);
      const home = homeFor({
        // Ignore a missing column on databases that haven't run 074 yet.
        chosen: profile.error ? null : (profile.data?.home_page as string | null | undefined),
        role: accountRole,
        departmentNames,
      });
      if (home !== "dashboard" && window.location.pathname === "/dashboard") {
        router.replace(`/${home}`);
      }
    })();
  }, [pathname, router, user, accountId, accountRole]);

  return null;
}
