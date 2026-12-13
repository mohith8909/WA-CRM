'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Plus, Trash2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cn } from '@/lib/utils';
import {
  TASK_STATUSES,
  isOverdue,
  todayISO,
  type TaskStatus,
} from '@/lib/campaigns/model';
import type {
  CampaignTask,
  DepartmentLite,
  TeamMember,
} from '@/lib/campaigns/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DepartmentOptions,
  EmptyState,
  NativeSelect,
  PersonOptions,
  formatDay,
} from './bits';

interface Props {
  supabase: SupabaseClient;
  accountId: string;
  campaignId: string;
  tasks: CampaignTask[];
  members: TeamMember[];
  departments: DepartmentLite[];
  canEdit: boolean;
  onChange: () => void;
}

export function TasksPanel({
  supabase,
  accountId,
  campaignId,
  tasks,
  members,
  departments,
  canEdit,
  onChange,
}: Props) {
  const t = useTranslations('Campaigns');
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [department, setDepartment] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const today = todayISO();

  const open = tasks
    .filter((x) => x.status !== 'done')
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
  const done = tasks.filter((x) => x.status === 'done');

  async function add() {
    if (!title.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('campaign_tasks').insert({
      account_id: accountId,
      campaign_id: campaignId,
      title: title.trim(),
      assignee_id: assignee || null,
      department_id: department || null,
      due_date: due || null,
    });
    setBusy(false);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    setTitle('');
    setDue('');
    onChange();
  }

  async function update(id: string, patch: Partial<CampaignTask>) {
    const { error } = await supabase
      .from('campaign_tasks')
      .update(patch)
      .eq('id', id);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    onChange();
  }

  async function remove(id: string) {
    const { error } = await supabase
      .from('campaign_tasks')
      .delete()
      .eq('id', id);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    onChange();
  }

  const nameOf = (id: string | null) =>
    members.find((m) => m.user_id === id)?.full_name ?? null;
  const deptOf = (id: string | null) =>
    departments.find((d) => d.id === id)?.name ?? null;

  const row = (task: CampaignTask) => {
    const late = isOverdue(task.due_date, task.status === 'done', today);
    return (
      <li
        key={task.id}
        className="motion-fade border-border grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 border-b px-1 py-2.5 last:border-0 sm:grid-cols-[auto_1fr_9rem_8rem_6rem_8.5rem_auto]"
      >
        <button
          type="button"
          disabled={!canEdit}
          aria-label={
            task.status === 'done' ? t('tasks.reopen') : t('tasks.markDone')
          }
          onClick={() =>
            update(task.id, {
              status: task.status === 'done' ? 'todo' : 'done',
            })
          }
          className={cn(
            'flex size-5 items-center justify-center rounded-md border transition-colors',
            task.status === 'done'
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border hover:border-primary'
          )}
        >
          {task.status === 'done' ? <Check className="size-3.5" /> : null}
        </button>
        <span
          className={cn(
            'text-sm',
            task.status === 'done' && 'text-muted-foreground line-through'
          )}
        >
          {task.title}
        </span>
        <span className="text-muted-foreground col-start-2 text-sm sm:col-start-auto">
          {nameOf(task.assignee_id) ?? t('common.unassigned')}
        </span>
        <span className="text-muted-foreground hidden text-sm sm:block">
          {deptOf(task.department_id) ?? '–'}
        </span>
        <span
          className={cn(
            'col-start-2 text-sm tabular-nums sm:col-start-auto',
            late ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {task.due_date ? formatDay(task.due_date) : '–'}
        </span>
        <NativeSelect
          aria-label={t('list.colStatus')}
          className="col-start-2 h-8 sm:col-start-auto"
          value={task.status}
          disabled={!canEdit}
          onChange={(e) =>
            update(task.id, { status: e.target.value as TaskStatus })
          }
        >
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`taskStatus.${s}`)}
            </option>
          ))}
        </NativeSelect>
        {canEdit ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('common.delete')}
            className="text-muted-foreground hidden sm:inline-flex"
            onClick={() => remove(task.id)}
          >
            <Trash2 className="size-4" />
          </Button>
        ) : (
          <span />
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {canEdit ? (
        <form
          className="border-border grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_10rem_9rem_9rem_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('tasks.titlePlaceholder')}
            maxLength={200}
            aria-label={t('tasks.titlePlaceholder')}
          />
          <NativeSelect
            aria-label={t('tasks.assignee')}
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          >
            <PersonOptions members={members} emptyLabel={t('tasks.assignee')} />
          </NativeSelect>
          <NativeSelect
            aria-label={t('tasks.department')}
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <DepartmentOptions
              departments={departments}
              emptyLabel={t('tasks.department')}
            />
          </NativeSelect>
          <Input
            type="date"
            aria-label={t('tasks.dueDate')}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
          <Button type="submit" disabled={busy || !title.trim()}>
            <Plus className="size-4" />
            {t('tasks.add')}
          </Button>
        </form>
      ) : null}

      {tasks.length === 0 ? (
        <EmptyState title={t('tasks.empty')} hint={t('tasks.emptyHint')} />
      ) : (
        <>
          <ul className="border-border rounded-xl border px-3">
            {open.map(row)}
          </ul>
          {done.length > 0 ? (
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowDone((v) => !v)}
              >
                {showDone
                  ? t('tasks.hideDone')
                  : t('tasks.showDone', { count: done.length })}
              </Button>
              {showDone ? (
                <ul className="border-border mt-2 rounded-xl border px-3">
                  {done.map(row)}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
