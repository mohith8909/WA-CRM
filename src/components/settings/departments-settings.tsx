'use client';

// ============================================================
// Settings → Departments
//
// Owner and admins:
//   1. create, rename and delete departments, and pick the reception
//      department (gets new, unrouted client chats);
//   2. put staff into departments (a person can be in several);
//   3. tick which departments can see which other departments' chats.
//
// Everything is read and written straight through Supabase with the
// signed-in user's session. Row-level security (migration 071) only
// lets owner/admin write and enforces the rules on every chat read,
// so this screen is a convenience, not the security boundary.
// Agents and viewers see the setup read-only.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Building2, Eye, Inbox, Loader2, Plus, Trash2, X } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  sortDepartments,
  validateDepartmentName,
  visibilityKey,
  visibilitySet,
  type Department,
  type DepartmentMember,
  type DepartmentVisibility,
} from '@/lib/departments/model';
import { SCREENS, screensOfDepartment, type Screen } from '@/lib/navigation/screens';
import { SettingsPanelHead } from './settings-panel-head';

export interface TeamMember {
  user_id: string;
  full_name: string;
  email: string | null;
  role: string;
}

// The screens column order and their names in the menu (Sidebar messages)
const SCREEN_LABEL: Record<Screen, string> = {
  dashboard: 'dashboard',
  inbox: 'inbox',
  campaigns: 'campaigns',
  'my-work': 'myWork',
  operations: 'operations',
  contacts: 'contacts',
  pipelines: 'pipelines',
  broadcasts: 'broadcasts',
  automations: 'automations',
  flows: 'flows',
  agents: 'aiAgents',
  'lead-radar': 'leadRadar',
  beebird: 'beebird',
};

export function DepartmentsSettings() {
  const t = useTranslations('Departments');
  const { accountId } = useAuth();
  const canManage = useCan('manage-members');
  const supabase = createClient();

  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [members, setMembers] = useState<DepartmentMember[]>([]);
  const [visibility, setVisibility] = useState<DepartmentVisibility[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    try {
      const [d, m, v, teamRes] = await Promise.all([
        supabase.from('departments').select('*').eq('account_id', accountId),
        supabase
          .from('department_members')
          .select('account_id, department_id, user_id')
          .eq('account_id', accountId),
        supabase
          .from('department_visibility')
          .select('account_id, viewer_department_id, target_department_id')
          .eq('account_id', accountId),
        fetch('/api/account/members', { cache: 'no-store' }),
      ]);
      if (d.error || m.error || v.error) throw d.error ?? m.error ?? v.error;
      setDepartments((d.data ?? []) as Department[]);
      setMembers((m.data ?? []) as DepartmentMember[]);
      setVisibility((v.data ?? []) as DepartmentVisibility[]);
      if (teamRes.ok) {
        const payload = (await teamRes.json()) as { members: TeamMember[] };
        setTeam(payload.members);
      }
    } catch (err) {
      console.error('[DepartmentsSettings] load error:', err);
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [accountId, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // ---- mutations ---------------------------------------------------
  const run = async (
    key: string,
    fn: () => Promise<{ error: unknown }>,
    okMsg?: string
  ) => {
    setBusy(key);
    try {
      const { error } = await fn();
      if (error) throw error;
      if (okMsg) toast.success(okMsg);
      await load();
    } catch (err) {
      console.error('[DepartmentsSettings] save error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  const addDepartment = async () => {
    if (!accountId) return;
    const v = validateDepartmentName(newName, departments);
    if (!v.ok) {
      toast.error(t(`nameError.${v.error}`));
      return;
    }
    await run(
      'add',
      async () =>
        supabase.from('departments').insert({
          account_id: accountId,
          name: v.name,
          // The first department becomes reception so new chats always land somewhere.
          is_reception: departments.length === 0,
        }),
      t('created', { name: v.name })
    );
    setNewName('');
  };

  const renameDepartment = async (dept: Department, raw: string) => {
    if (raw.trim() === dept.name) return;
    const v = validateDepartmentName(raw, departments, dept.id);
    if (!v.ok) {
      toast.error(t(`nameError.${v.error}`));
      return;
    }
    await run(`rename-${dept.id}`, async () =>
      supabase.from('departments').update({ name: v.name }).eq('id', dept.id)
    );
  };

  const makeReception = async (dept: Department) => {
    if (!accountId) return;
    // Clear the old reception first: only one is allowed per account.
    await run(
      `reception-${dept.id}`,
      async () => {
        const clear = await supabase
          .from('departments')
          .update({ is_reception: false })
          .eq('account_id', accountId)
          .eq('is_reception', true);
        if (clear.error) return clear;
        return supabase
          .from('departments')
          .update({ is_reception: true })
          .eq('id', dept.id);
      },
      t('receptionSet', { name: dept.name })
    );
  };

  const deleteDepartment = async (dept: Department) => {
    if (!window.confirm(t('confirmDelete', { name: dept.name }))) return;
    await run(
      `delete-${dept.id}`,
      async () => supabase.from('departments').delete().eq('id', dept.id),
      t('deleted', { name: dept.name })
    );
  };

  const addMember = async (dept: Department, userId: string) => {
    if (!userId) return;
    await run(`member-${dept.id}`, async () =>
      supabase.from('department_members').insert({
        account_id: dept.account_id,
        department_id: dept.id,
        user_id: userId,
      })
    );
  };

  const removeMember = async (dept: Department, userId: string) => {
    await run(`member-${dept.id}-${userId}`, async () =>
      supabase
        .from('department_members')
        .delete()
        .eq('department_id', dept.id)
        .eq('user_id', userId)
    );
  };

  const toggleVisibility = async (
    viewer: Department,
    target: Department,
    on: boolean
  ) => {
    if (!accountId) return;
    const key = visibilityKey(viewer.id, target.id);
    await run(`grid-${key}`, async () =>
      on
        ? supabase.from('department_visibility').insert({
            account_id: accountId,
            viewer_department_id: viewer.id,
            target_department_id: target.id,
          })
        : supabase
            .from('department_visibility')
            .delete()
            .eq('viewer_department_id', viewer.id)
            .eq('target_department_id', target.id)
    );
  };

  // Which screens a department sees: saving the first tick writes out its whole
  // starting set with that change, so nothing else shifts under the admin
  const toggleScreen = async (dept: Department, screen: Screen, on: boolean) => {
    const current = new Set(screensOfDepartment(dept));
    if (on) current.add(screen);
    else current.delete(screen);
    await run(`screen-${dept.id}-${screen}`, async () =>
      supabase
        .from('departments')
        .update({ screens: SCREENS.filter((s) => current.has(s)) })
        .eq('id', dept.id)
    );
  };

  // ---- render ------------------------------------------------------
  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="text-muted-foreground h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <DepartmentsSettingsView
      departments={departments}
      members={members}
      visibility={visibility}
      team={team}
      canManage={canManage}
      busy={busy}
      newName={newName}
      onNewNameChange={setNewName}
      onAdd={addDepartment}
      onRename={renameDepartment}
      onMakeReception={makeReception}
      onDelete={deleteDepartment}
      onAddMember={addMember}
      onRemoveMember={removeMember}
      onToggleVisibility={toggleVisibility}
      onToggleScreen={toggleScreen}
    />
  );
}

export interface DepartmentsSettingsViewProps {
  departments: Department[];
  members: DepartmentMember[];
  visibility: DepartmentVisibility[];
  team: TeamMember[];
  canManage: boolean;
  busy: string | null;
  newName: string;
  onNewNameChange: (value: string) => void;
  onAdd: () => void | Promise<void>;
  onRename: (dept: Department, name: string) => void | Promise<void>;
  onMakeReception: (dept: Department) => void | Promise<void>;
  onDelete: (dept: Department) => void | Promise<void>;
  onAddMember: (dept: Department, userId: string) => void | Promise<void>;
  onRemoveMember: (dept: Department, userId: string) => void | Promise<void>;
  onToggleVisibility: (
    viewer: Department,
    target: Department,
    on: boolean
  ) => void | Promise<void>;
  onToggleScreen?: (
    dept: Department,
    screen: Screen,
    on: boolean
  ) => void | Promise<void>;
}

/** Presentational part of Settings → Departments (no data access). */
export function DepartmentsSettingsView({
  departments,
  members,
  visibility,
  team,
  canManage,
  busy,
  newName,
  onNewNameChange,
  onAdd,
  onRename,
  onMakeReception,
  onDelete,
  onAddMember,
  onRemoveMember,
  onToggleVisibility,
  onToggleScreen,
}: DepartmentsSettingsViewProps) {
  const t = useTranslations('Departments');
  const tNav = useTranslations('Sidebar');
  const sorted = useMemo(() => sortDepartments(departments), [departments]);
  const grid = useMemo(() => visibilitySet(visibility), [visibility]);
  const teamById = useMemo(
    () => new Map(team.map((m) => [m.user_id, m])),
    [team]
  );

  const hasReception = departments.some((d) => d.is_reception);

  return (
    <div className="flex flex-col gap-6">
      <SettingsPanelHead title={t('title')} description={t('description')} />

      <Card>
        <CardContent className="text-muted-foreground flex flex-col gap-2 p-4 text-sm">
          <p className="flex items-start gap-2">
            <Eye className="text-primary mt-0.5 h-4 w-4 shrink-0" />
            {t('ruleAdmins')}
          </p>
          <p className="flex items-start gap-2">
            <Inbox className="text-primary mt-0.5 h-4 w-4 shrink-0" />
            {t('ruleReception')}
          </p>
          <p className="flex items-start gap-2">
            <Building2 className="text-primary mt-0.5 h-4 w-4 shrink-0" />
            {t('ruleAssigned')}
          </p>
          {departments.length > 0 && !hasReception && (
            <p className="rounded-md border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-amber-500">
              {t('noReceptionWarning')}
            </p>
          )}
        </CardContent>
      </Card>

      {/* 1. Departments and their people */}
      <section className="flex flex-col gap-3">
        <h3 className="text-foreground text-sm font-semibold">
          {t('listTitle')}
        </h3>

        {canManage && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void onAdd();
            }}
          >
            <Input
              value={newName}
              onChange={(e) => onNewNameChange(e.target.value)}
              placeholder={t('newPlaceholder')}
              maxLength={60}
              aria-label={t('newPlaceholder')}
            />
            <Button
              type="submit"
              disabled={busy === 'add' || !newName.trim()}
              className="gap-1"
            >
              <Plus className="h-4 w-4" />
              {t('add')}
            </Button>
          </form>
        )}

        {sorted.length === 0 ? (
          <Card>
            <CardContent className="text-muted-foreground py-8 text-center text-sm">
              {t('empty')}
            </CardContent>
          </Card>
        ) : (
          sorted.map((dept) => {
            const inDept = members.filter((m) => m.department_id === dept.id);
            const addable = team.filter(
              (p) =>
                !inDept.some((m) => m.user_id === p.user_id) &&
                p.role !== 'owner' &&
                p.role !== 'admin'
            );
            return (
              <Card key={dept.id}>
                <CardContent className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage ? (
                      <Input
                        defaultValue={dept.name}
                        onBlur={(e) => void onRename(dept, e.target.value)}
                        maxLength={60}
                        aria-label={t('renameLabel', { name: dept.name })}
                        className="h-8 max-w-xs font-medium"
                      />
                    ) : (
                      <span className="text-foreground font-medium">
                        {dept.name}
                      </span>
                    )}
                    {dept.is_reception ? (
                      <Badge className="gap-1">
                        <Inbox className="h-3 w-3" />
                        {t('reception')}
                      </Badge>
                    ) : (
                      canManage && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy === `reception-${dept.id}`}
                          onClick={() => void onMakeReception(dept)}
                        >
                          {t('makeReception')}
                        </Button>
                      )
                    )}
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground ml-auto hover:text-red-400"
                        disabled={busy === `delete-${dept.id}`}
                        onClick={() => void onDelete(dept)}
                        aria-label={t('deleteLabel', { name: dept.name })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {inDept.length === 0 && (
                      <span className="text-muted-foreground text-xs">
                        {t('noMembers')}
                      </span>
                    )}
                    {inDept.map((m) => {
                      const person = teamById.get(m.user_id);
                      return (
                        <span
                          key={m.user_id}
                          className="border-border bg-muted text-foreground inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs"
                        >
                          {person?.full_name ||
                            person?.email ||
                            t('unknownPerson')}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() =>
                                void onRemoveMember(dept, m.user_id)
                              }
                              aria-label={t('removeMember', {
                                name: person?.full_name ?? '',
                              })}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                    {canManage && addable.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => void onAddMember(dept, e.target.value)}
                        aria-label={t('addMember', { name: dept.name })}
                        className="border-border bg-muted text-foreground h-7 rounded-md border px-2 text-xs"
                      >
                        <option value="">{t('addMemberOption')}</option>
                        {addable.map((p) => (
                          <option key={p.user_id} value={p.user_id}>
                            {p.full_name || p.email}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
        {canManage && sorted.length > 0 && (
          <p className="text-muted-foreground text-xs">{t('adminsNote')}</p>
        )}
      </section>

      {/* 2. Who can see whom */}
      {sorted.length > 1 && (
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-foreground text-sm font-semibold">
              {t('gridTitle')}
            </h3>
            <p className="text-muted-foreground mt-1 text-xs">
              {t('gridHelp')}
            </p>
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-border border-b">
                    <th className="text-muted-foreground p-3 text-left text-xs font-medium">
                      {t('gridCorner')}
                    </th>
                    {sorted.map((target) => (
                      <th
                        key={target.id}
                        className="text-muted-foreground p-3 text-center text-xs font-medium"
                      >
                        {target.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((viewer) => (
                    <tr
                      key={viewer.id}
                      className="border-border border-b last:border-0"
                    >
                      <th
                        scope="row"
                        className="text-foreground p-3 text-left font-medium"
                      >
                        {viewer.name}
                      </th>
                      {sorted.map((target) => {
                        if (viewer.id === target.id) {
                          return (
                            <td
                              key={target.id}
                              className="text-muted-foreground p-3 text-center text-xs"
                            >
                              {t('own')}
                            </td>
                          );
                        }
                        const key = visibilityKey(viewer.id, target.id);
                        return (
                          <td key={target.id} className="p-3 text-center">
                            <Checkbox
                              checked={grid.has(key)}
                              disabled={!canManage || busy === `grid-${key}`}
                              onCheckedChange={(checked) =>
                                void onToggleVisibility(
                                  viewer,
                                  target,
                                  checked === true
                                )
                              }
                              aria-label={t('gridCell', {
                                viewer: viewer.name,
                                target: target.name,
                              })}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </section>
      )}

      {/* 3. Which screens each department sees */}
      {sorted.length > 0 && onToggleScreen && (
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-foreground text-sm font-semibold">
              {t('screensTitle')}
            </h3>
            <p className="text-muted-foreground mt-1 text-xs">
              {t('screensHelp')}
            </p>
          </div>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-border border-b">
                    <th className="text-muted-foreground p-3 text-left text-xs font-medium">
                      {t('screensCorner')}
                    </th>
                    {SCREENS.map((screen) => (
                      <th
                        key={screen}
                        className="text-muted-foreground p-2 text-center text-xs font-medium whitespace-nowrap"
                      >
                        {tNav(SCREEN_LABEL[screen])}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((dept) => {
                    const on = new Set(screensOfDepartment(dept));
                    return (
                      <tr
                        key={dept.id}
                        className="border-border border-b last:border-0"
                      >
                        <th
                          scope="row"
                          className="text-foreground p-3 text-left font-medium whitespace-nowrap"
                        >
                          {dept.name}
                        </th>
                        {SCREENS.map((screen) => (
                          <td key={screen} className="p-2 text-center">
                            <Checkbox
                              checked={on.has(screen)}
                              disabled={!canManage || busy === `screen-${dept.id}-${screen}`}
                              onCheckedChange={(checked) =>
                                void onToggleScreen(dept, screen, checked === true)
                              }
                              aria-label={t('screensCell', {
                                department: dept.name,
                                screen: tNav(SCREEN_LABEL[screen]),
                              })}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
}
