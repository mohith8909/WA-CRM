'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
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

  return { campaigns, loading, error, reload, supabase };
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
