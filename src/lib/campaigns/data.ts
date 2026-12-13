'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { patchWork, type WorkTable } from './model';
import type { CampaignWithWork, DepartmentLite, TeamMember } from './types';

/** Everything a campaign row needs for health, progress and lead totals. */
export const CAMPAIGN_WITH_WORK_SELECT =
  '*, campaign_tasks(*), campaign_creatives(*), campaign_channels(*, channel_results(*))';

/** Postgres's unique-violation code, used to explain a duplicate report. */
export const UNIQUE_VIOLATION = '23505';

/** Loads the campaigns this person can see (row-level security decides). */
export function useCampaigns(opts: { id?: string } = {}) {
  const supabase = useMemo(() => createClient(), []);
  const { accountId } = useAuth();
  const [campaigns, setCampaigns] = useState<CampaignWithWork[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!accountId) return;
    let q = supabase
      .from('campaigns')
      .select(CAMPAIGN_WITH_WORK_SELECT)
      .eq('account_id', accountId);
    if (opts.id) q = q.eq('id', opts.id);
    const { data, error: err } = await q.order('created_at', {
      ascending: false,
    });
    if (err) {
      setError(err.message);
    } else {
      setError(null);
      setCampaigns((data ?? []) as unknown as CampaignWithWork[]);
    }
    setLoading(false);
  }, [supabase, accountId, opts.id]);

  useEffect(() => {
    // Runs once the account is known, and again when asked to reload.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  const ops = useWorkOps(supabase, campaigns, setCampaigns, reload);
  return { campaigns, loading, error, reload, supabase, ops };
}

export interface WorkOps {
  /** Changes a row on screen at once, then saves; puts it back if saving fails. */
  update: (table: WorkTable, id: string, patch: Record<string, unknown>) => Promise<boolean>;
  /** Removes a row at once and offers Undo for a few seconds. */
  remove: (table: WorkTable, id: string) => Promise<void>;
}

/** How long the Undo button stays up after a delete. */
export const UNDO_MS = 6000;

function findRow(campaigns: readonly CampaignWithWork[], table: WorkTable, id: string) {
  for (const c of campaigns) {
    if (table === "channel_results") {
      for (const h of c.campaign_channels) {
        const r = (h.channel_results ?? []).find((x) => x.id === id);
        if (r) return r as unknown as Record<string, unknown>;
      }
    } else {
      const r = (c[table as Exclude<WorkTable, 'channel_results'>] as { id: string }[]).find(
        (x) => x.id === id
      );
      if (r) return r as unknown as Record<string, unknown>;
    }
  }
  return null;
}

function useWorkOps(
  supabase: ReturnType<typeof createClient>,
  campaigns: CampaignWithWork[],
  setCampaigns: React.Dispatch<React.SetStateAction<CampaignWithWork[]>>,
  reload: () => Promise<void>
): WorkOps {
  const t = useTranslations("Campaigns.common");
  const latest = useRef(campaigns);
  useEffect(() => {
    latest.current = campaigns;
  }, [campaigns]);

  const update = useCallback<WorkOps["update"]>(
    async (table, id, patch) => {
      const before = latest.current;
      setCampaigns((cs) => patchWork(cs, table, id, patch));
      const { error } = await supabase.from(table).update(patch).eq("id", id);
      if (error) {
        setCampaigns(before);
        toast.error(t("saveFailed", { message: error.message }));
        return false;
      }
      void reload(); // picks up anything the database stamped (dates, counts)
      return true;
    },
    [supabase, setCampaigns, reload, t]
  );

  const remove = useCallback<WorkOps["remove"]>(
    async (table, id) => {
      const row = findRow(latest.current, table, id);
      if (!row) return;
      const before = latest.current;
      setCampaigns((cs) => patchWork(cs, table, id, null));
      const { error } = await supabase.from(table).delete().eq("id", id);
      if (error) {
        setCampaigns(before);
        toast.error(t("saveFailed", { message: error.message }));
        return;
      }
      toast(t("deleted"), {
        duration: UNDO_MS,
        action: {
          label: t("undo"),
          onClick: async () => {
            // Put back exactly what was there, same id, then its results.
            const { channel_results: results, ...plain } = row as Record<string, unknown> & {
              channel_results?: Record<string, unknown>[];
            };
            const { error: e1 } = await supabase.from(table).insert(plain);
            if (!e1 && results?.length) {
              await supabase.from("channel_results").insert(results);
            }
            if (e1) toast.error(t("saveFailed", { message: e1.message }));
            else toast.success(t("restored"));
            void reload();
          },
        },
      });
    },
    [supabase, setCampaigns, reload, t]
  );

  return useMemo(() => ({ update, remove }), [update, remove]);
}

/** Account members and departments, for pickers and names. */
export function useTeam() {
  const supabase = useMemo(() => createClient(), []);
  const { accountId } = useAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [departments, setDepartments] = useState<DepartmentLite[]>([]);
  const [myDepartmentIds, setMyDepartmentIds] = useState<string[]>([]);
  const { user } = useAuth();

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    (async () => {
      const [p, d, m] = await Promise.all([
        supabase
          .from('profiles')
          .select('user_id, full_name, email, avatar_url')
          .eq('account_id', accountId)
          .order('full_name'),
        supabase
          .from('departments')
          .select('id, name')
          .eq('account_id', accountId)
          .order('name'),
        user
          ? supabase
              .from('department_members')
              .select('department_id')
              .eq('user_id', user.id)
          : Promise.resolve({ data: [] as { department_id: string }[] }),
      ]);
      if (cancelled) return;
      setMembers((p.data ?? []) as TeamMember[]);
      setDepartments((d.data ?? []) as DepartmentLite[]);
      setMyDepartmentIds(
        ((m.data ?? []) as { department_id: string }[]).map(
          (r) => r.department_id
        )
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, accountId, user]);

  const nameOf = useCallback(
    (userId: string | null | undefined) => {
      if (!userId) return null;
      const m = members.find((x) => x.user_id === userId);
      return m ? m.full_name || m.email : null;
    },
    [members]
  );
  const departmentName = useCallback(
    (id: string | null | undefined) =>
      id ? (departments.find((d) => d.id === id)?.name ?? null) : null,
    [departments]
  );

  return { members, departments, myDepartmentIds, nameOf, departmentName };
}

/** Turns an empty input into null and a number-ish string into a number. */
export function numOrNull(v: string): number | null {
  const s = v.replace(/,/g, '').trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const blankToNull = (v: string): string | null =>
  v.trim() === '' ? null : v.trim();
