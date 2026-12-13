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
import type { WorkOps } from '@/lib/campaigns/data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, formatDay } from './bits';
import {
  ChoiceSelect,
  DateField,
  departmentChoices,
  personChoices,
} from './controls';

interface Props {
  supabase: SupabaseClient;
  ops: WorkOps;
  accountId: string;
  campaignId: string;
  tasks: CampaignTask[];
  members: TeamMember[];
  departments: DepartmentLite[];
  canEdit: boolean;
  onCreated: () => void;
}

export function TasksPanel({
  supabase,
  ops,
  accountId,
  campaignId,
  tasks,
  members,
  departments,
  canEdit,
  onCreated,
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
  const statusChoices = TASK_STATUSES.map((s) => ({
    value: s,
    label: t(`taskStatus.${s}`),
  }));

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
    onCreated();
  }

  const nameOf = (id: string | null) =>
    members.find((m) => m.user_id === id)?.full_name ?? null;
  const deptOf = (id: string | null) =>
    departments.find((d) => d.id === id)?.name ?? null;

  const row = (task: CampaignTask) => {
    const isDone = task.status === 'done';
    const late = isOverdue(task.due_date, isDone, today);
    return (
      <li
        key={task.id}
        className="motion-fade border-border grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 border-b px-1 py-3 last:border-0 md:grid-cols-[auto_1fr_9rem_8rem_6rem_9.5rem_auto] md:py-2.5"
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          disabled={!canEdit}
          aria-label={isDone ? t('tasks.reopen') : t('tasks.markDone')}
          onClick={() =>
            void ops.update('campaign_tasks', task.id, {
              status: isDone ? 'todo' : 'done',
            })
          }
          className={cn(
            'touch-target flex size-5 items-center justify-center rounded-md border transition-colors',
            isDone
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border hover:border-primary'
          )}
        >
          {isDone ? <Check className="size-3.5" /> : null}
        </button>
        <span
          className={cn(
            'text-sm',
            isDone && 'text-muted-foreground line-through'
          )}
        >
          {task.title}
        </span>
        <span className="text-muted-foreground col-start-2 text-sm md:col-start-auto">
          {nameOf(task.assignee_id) ?? t('common.unassigned')}
          <span className="md:hidden">
            {deptOf(task.department_id)
              ? ` · ${deptOf(task.department_id)}`
              : ''}
            {task.due_date ? ' · ' : ''}
            {task.due_date ? (
              <span className={cn('tabular-nums', late && 'text-destructive')}>
                {formatDay(task.due_date)}
              </span>
            ) : null}
          </span>
        </span>
        <span className="text-muted-foreground hidden text-sm md:block">
          {deptOf(task.department_id) ?? '–'}
        </span>
        <span
          className={cn(
            'hidden text-sm tabular-nums md:block',
            late ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {task.due_date ? formatDay(task.due_date) : '–'}
        </span>
        <div className="col-start-2 flex items-center gap-2 md:col-start-auto md:contents">
          <ChoiceSelect
            ariaLabel={t('list.colStatus')}
            size="sm"
            className="w-36 md:w-full"
            value={task.status}
            disabled={!canEdit}
            choices={statusChoices}
            onChange={(v) =>
              void ops.update('campaign_tasks', task.id, {
                status: v as TaskStatus,
              })
            }
          />
          {canEdit ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`${t('common.delete')}: ${task.title}`}
              className="text-muted-foreground"
              onClick={() => void ops.remove('campaign_tasks', task.id)}
            >
              <Trash2 className="size-4" />
            </Button>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {canEdit ? (
        <form
          className="border-border grid gap-2 rounded-xl border p-3 md:grid-cols-[1fr_10rem_9rem_10rem_auto]"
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
            className="pointer-coarse:h-11"
          />
          <div className="grid grid-cols-2 gap-2 md:contents">
            <ChoiceSelect
              ariaLabel={t('tasks.assignee')}
              value={assignee}
              onChange={setAssignee}
              choices={personChoices(members)}
              emptyLabel={t('tasks.assignee')}
            />
            <ChoiceSelect
              ariaLabel={t('tasks.department')}
              value={department}
              onChange={setDepartment}
              choices={departmentChoices(departments)}
              emptyLabel={t('tasks.department')}
            />
          </div>
          <DateField
            value={due}
            onChange={setDue}
            ariaLabel={t('tasks.dueDate')}
            placeholder={t('tasks.dueDate')}
          />
          <Button
            type="submit"
            disabled={busy || !title.trim()}
            className="pointer-coarse:h-11"
          >
            <Plus className="size-4" />
            {t('tasks.add')}
          </Button>
        </form>
      ) : null}

      {tasks.length === 0 ? (
        <EmptyState title={t('tasks.empty')} hint={t('tasks.emptyHint')} />
      ) : (
        <>
          {open.length > 0 ? (
            <ul className="border-border rounded-xl border px-3">
              {open.map(row)}
            </ul>
          ) : null}
          {done.length > 0 ? (
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowDone((v) => !v)}
                aria-expanded={showDone}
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
