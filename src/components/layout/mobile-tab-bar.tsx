"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ClipboardCheck, Megaphone, MessageSquare, Menu, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMyWorkDue } from "@/hooks/use-my-work-due";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { OPEN_COMMAND_SEARCH } from "@/components/layout/command-search";
import { useScreenAccess } from "@/hooks/use-screen-access";
import { canOpen } from "@/lib/navigation/screens";

/**
 * Phones and tablets: the five places people go most, one tap away, with
 * the counts that matter. "More" opens the full menu. Hidden on desktop,
 * and inside an open chat so the message box has the whole bottom edge.
 */
export function MobileTabBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const t = useTranslations("Sidebar");
  const tTabs = useTranslations("TabBar");
  const pathname = usePathname();
  const params = useSearchParams();
  const unread = useTotalUnread();
  const due = useMyWorkDue();
  const { allowed } = useScreenAccess();

  if (pathname.startsWith("/inbox") && params.get("c")) return null;

  const tabs = [
    { href: "/inbox", label: t("inbox"), icon: MessageSquare, count: unread },
    { href: "/my-work", label: t("myWork"), icon: ClipboardCheck, count: due },
    { href: "/campaigns", label: t("campaigns"), icon: Megaphone, count: 0 },
  ].filter((tab) => canOpen(tab.href, allowed)); // only screens this person's departments can open

  const item =
    "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors";

  return (
    <nav
      aria-label={tTabs("label")}
      className="flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(item, active ? "text-primary" : "text-muted-foreground")}
          >
            <span className="relative">
              <tab.icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
              {tab.count > 0 ? (
                <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-signal px-1 font-mono text-[10px] leading-none text-signal-foreground tabular-nums">
                  {tab.count > 99 ? "99+" : tab.count}
                </span>
              ) : null}
            </span>
            {tab.label}
            {tab.count > 0 ? <span className="sr-only">{tTabs("count", { count: tab.count })}</span> : null}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_COMMAND_SEARCH))}
        className={cn(item, "text-muted-foreground")}
      >
        <Search className="h-5 w-5" strokeWidth={1.75} aria-hidden />
        {tTabs("search")}
      </button>
      <button type="button" onClick={onOpenMenu} className={cn(item, "text-muted-foreground")}>
        <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden />
        {tTabs("more")}
      </button>
    </nav>
  );
}
