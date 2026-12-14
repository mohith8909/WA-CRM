"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useScreenAccess } from "@/hooks/use-screen-access";
import { canOpen, fallbackPath } from "@/lib/navigation/screens";

/**
 * Keeps people out of screens their department can't open (Settings ›
 * Departments), even from a direct link or bookmark: the page isn't shown,
 * a short note explains, and they go to their start page. Until their access
 * has loaded, pages show as normal.
 */
export function ScreenGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("DashboardShell");
  const { allowed, ready, home } = useScreenAccess();
  const blocked = ready && !canOpen(pathname, allowed);

  useEffect(() => {
    if (!blocked) return;
    toast.info(t("screenHidden"));
    router.replace(fallbackPath(home, allowed));
  }, [blocked, home, allowed, router, t]);

  return blocked ? null : <>{children}</>;
}
