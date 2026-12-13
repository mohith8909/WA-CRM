"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { House } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { HOME_PAGES, isHomePage } from "@/lib/navigation/home";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChoiceSelect } from "@/components/campaigns/controls";

const PAGE_LABEL: Record<(typeof HOME_PAGES)[number], string> = {
  dashboard: "dashboard",
  inbox: "inbox",
  campaigns: "campaigns",
  "my-work": "myWork",
  operations: "operations",
  pipelines: "pipelines",
  contacts: "contacts",
};

/** Settings › Your profile: where you land after signing in. Saves on change. */
export function StartPageCard({ className }: { className?: string }) {
  const t = useTranslations("StartPage");
  const tNav = useTranslations("Sidebar");
  const supabase = useMemo(() => createClient(), []);
  const { user } = useAuth();
  const [value, setValue] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void supabase
      .from("profiles")
      .select("home_page")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => setValue(error ? "" : ((data?.home_page as string | null) ?? "")));
  }, [supabase, user]);

  async function save(next: string) {
    if (!user) return;
    const before = value;
    setValue(next);
    const { error } = await supabase
      .from("profiles")
      .update({ home_page: isHomePage(next) ? next : null })
      .eq("user_id", user.id);
    if (error) {
      setValue(before);
      toast.error(t("failed"));
      return;
    }
    toast.success(t("saved"));
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <House className="size-4" aria-hidden />
          {t("title")}
        </CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ChoiceSelect
          ariaLabel={t("title")}
          className="sm:max-w-xs"
          value={value ?? ""}
          disabled={value === null}
          onChange={(v) => void save(v)}
          emptyLabel={t("automatic")}
          choices={HOME_PAGES.map((p) => ({ value: p, label: tNav(PAGE_LABEL[p]) }))}
        />
      </CardContent>
    </Card>
  );
}
