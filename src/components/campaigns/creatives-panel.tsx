'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cn } from '@/lib/utils';
import {
  CREATIVE_FORMATS,
  CREATIVE_STATUSES,
  SIZE_PRESETS,
  addSize,
  isOverdue,
  todayISO,
  type CreativeFormat,
  type CreativeStatus,
} from '@/lib/campaigns/model';
import type { CampaignCreative, TeamMember } from '@/lib/campaigns/types';
import { blankToNull, type WorkOps } from '@/lib/campaigns/data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  CREATIVE_STATUS_TONE,
  EmptyState,
  Field,
  StatusDot,
  formatDay,
} from './bits';
import {
  ChoiceSelect,
  DateField,
  personChoices,
  useDiscardGuard,
} from './controls';

interface Props {
  supabase: SupabaseClient;
  ops: WorkOps;
  accountId: string;
  campaignId: string;
  creatives: CampaignCreative[];
  members: TeamMember[];
  canEdit: boolean;
  onChange: () => void;
}

const ORDER: Record<CreativeStatus, number> = {
  changes_requested: 0,
  requested: 1,
  in_progress: 2,
  internal_review: 3,
  client_review: 4,
  approved: 5,
  delivered: 6,
};

export function CreativesPanel({
  supabase,
  ops,
  accountId,
  campaignId,
  creatives,
  members,
  canEdit,
  onChange,
}: Props) {
  const t = useTranslations('Campaigns');
  const [editing, setEditing] = useState<CampaignCreative | 'new' | null>(null);
  const today = todayISO();
  const nameOf = (id: string | null) =>
    members.find((m) => m.user_id === id)?.full_name ?? null;
  const statusChoices = CREATIVE_STATUSES.map((s) => ({
    value: s,
    label: t(`creativeStatus.${s}`),
  }));

  const sorted = [...creatives].sort(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')
  );

  return (
    <div className="flex flex-col gap-4">
      {canEdit ? (
        <div className="flex justify-end">
          <Button onClick={() => setEditing('new')}>
            <Plus className="size-4" />
            {t('creatives.add')}
          </Button>
        </div>
      ) : null}

      {creatives.length === 0 ? (
        <EmptyState
          title={t('creatives.empty')}
          hint={t('creatives.emptyHint')}
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {sorted.map((c) => {
            const done = c.status === 'approved' || c.status === 'delivered';
            const late = isOverdue(c.due_date, done, today);
            return (
              <li
                key={c.id}
                className="motion-fade border-border flex flex-col gap-3 rounded-xl border p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="leading-snug font-medium">{c.title}</h2>
                    <p className="text-muted-foreground text-sm">
                      {[t(`format.${c.format}`), c.platform]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {canEdit ? (
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${t('common.edit')}: ${c.title}`}
                        onClick={() => setEditing(c)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${t('common.delete')}: ${c.title}`}
                        onClick={() =>
                          void ops.remove('campaign_creatives', c.id)
                        }
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {c.sizes.length > 0 ? (
                  <ul
                    className="flex flex-wrap gap-1.5"
                    aria-label={t('creatives.sizes')}
                  >
                    {c.sizes.map((s) => (
                      <li
                        key={s}
                        className="bg-muted rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums"
                      >
                        {s}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {c.requirements ? (
                  <p className="text-muted-foreground line-clamp-3 text-sm whitespace-pre-line">
                    {c.requirements}
                  </p>
                ) : null}

                {c.status === 'changes_requested' && c.client_feedback ? (
                  <p className="bg-muted rounded-lg px-3 py-2 text-sm">
                    <span className="text-muted-foreground">
                      {t('creatives.feedback')}:{' '}
                    </span>
                    {c.client_feedback}
                  </p>
                ) : null}

                <div className="border-border mt-auto grid gap-2 border-t pt-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    {canEdit ? (
                      <ChoiceSelect
                        ariaLabel={`${t('creatives.status')}: ${c.title}`}
                        size="sm"
                        className="w-44"
                        value={c.status}
                        choices={statusChoices}
                        onChange={(v) =>
                          void ops.update('campaign_creatives', c.id, {
                            status: v as CreativeStatus,
                          })
                        }
                      />
                    ) : (
                      <StatusDot tone={CREATIVE_STATUS_TONE[c.status]}>
                        {t(`creativeStatus.${c.status}`)}
                      </StatusDot>
                    )}
                    <span className="text-muted-foreground text-xs">
                      {t('creatives.revisions', { count: c.revisions })}
                    </span>
                  </div>
                  <div className="text-muted-foreground flex items-center justify-between gap-2">
                    <span>
                      {nameOf(c.assignee_id) ?? t('common.unassigned')}
                    </span>
                    <span
                      className={cn('tabular-nums', late && 'text-destructive')}
                    >
                      {c.approved_at
                        ? t('creatives.approvedOn', {
                            date: formatDay(c.approved_at.slice(0, 10)),
                          })
                        : c.due_date
                          ? t('common.due', { date: formatDay(c.due_date) })
                          : null}
                    </span>
                  </div>
                  {c.share_link ? (
                    <a
                      href={c.share_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="touch-target text-primary inline-flex w-fit items-center gap-1.5 hover:underline"
                    >
                      <ExternalLink className="size-3.5" aria-hidden />
                      {t('creatives.openLink')}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">
                      {t('creatives.noLink')}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <CreativeSheet
        target={editing}
        onClose={() => setEditing(null)}
        supabase={supabase}
        accountId={accountId}
        campaignId={campaignId}
        members={members}
        onSaved={onChange}
      />
    </div>
  );
}

interface CreativeValues {
  title: string;
  format: CreativeFormat;
  platform: string;
  sizes: string[];
  requirements: string;
  copy: string;
  assignee: string;
  due: string;
  status: CreativeStatus;
  link: string;
  feedback: string;
}

function CreativeSheet({
  target,
  onClose,
  supabase,
  accountId,
  campaignId,
  members,
  onSaved,
}: {
  target: CampaignCreative | 'new' | null;
  onClose: () => void;
  supabase: SupabaseClient;
  accountId: string;
  campaignId: string;
  members: TeamMember[];
  onSaved: () => void;
}) {
  const t = useTranslations('Campaigns');
  const [v, setV] = useState<CreativeValues | null>(null);
  const [initial, setInitial] = useState('');
  const [sizeInput, setSizeInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const key = target === null ? null : target === 'new' ? 'new' : target.id;
  if (key !== loadedFor) {
    setLoadedFor(key);
    const c = target && target !== 'new' ? target : null;
    const start: CreativeValues = {
      title: c?.title ?? '',
      format: c?.format ?? 'static',
      platform: c?.platform ?? '',
      sizes: c?.sizes ?? [],
      requirements: c?.requirements ?? '',
      copy: c?.copy_text ?? '',
      assignee: c?.assignee_id ?? '',
      due: c?.due_date ?? '',
      status: c?.status ?? 'requested',
      link: c?.share_link ?? '',
      feedback: c?.client_feedback ?? '',
    };
    setV(start);
    setInitial(JSON.stringify(start));
    setSizeInput('');
    setError(null);
  }
  const dirty =
    !!v &&
    target !== null &&
    (JSON.stringify(v) !== initial || sizeInput.trim() !== '');
  const guard = useDiscardGuard(dirty, onClose);
  const set = <K extends keyof CreativeValues>(
    k: K,
    value: CreativeValues[K]
  ) => setV((x) => (x ? { ...x, [k]: value } : x));

  async function save() {
    if (!v) return;
    if (!v.title.trim()) return setError(t('form.nameRequired'));
    const url = v.link.trim();
    if (url && !/^https:\/\/\S+$/i.test(url))
      return setError(t('creatives.linkInvalid'));
    const finalSizes = sizeInput.trim() ? addSize(v.sizes, sizeInput) : v.sizes;
    setBusy(true);
    const row = {
      title: v.title.trim(),
      format: v.format,
      platform: blankToNull(v.platform),
      sizes: finalSizes,
      requirements: blankToNull(v.requirements),
      copy_text: blankToNull(v.copy),
      assignee_id: v.assignee || null,
      due_date: v.due || null,
      status: v.status,
      share_link: url || null,
      client_feedback: blankToNull(v.feedback),
    };
    const { error: err } =
      target && target !== 'new'
        ? await supabase
            .from('campaign_creatives')
            .update(row)
            .eq('id', target.id)
        : await supabase
            .from('campaign_creatives')
            .insert({ ...row, account_id: accountId, campaign_id: campaignId });
    setBusy(false);
    if (err) return setError(err.message);
    toast.success(t('common.saved'));
    onClose();
    onSaved();
  }

  return (
    <>
      <Sheet
        open={target !== null}
        onOpenChange={(o) => (!o ? guard.request() : undefined)}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>
              {target === 'new' ? t('creatives.add') : t('common.edit')}
            </SheetTitle>
          </SheetHeader>
          {v ? (
            <form
              className="grid gap-4 px-4 pb-6"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <Field label={t('creatives.title')}>
                <Input
                  value={v.title}
                  onChange={(e) => set('title', e.target.value)}
                  placeholder={t('creatives.titlePlaceholder')}
                  maxLength={200}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('creatives.format')}>
                  <ChoiceSelect
                    ariaLabel={t('creatives.format')}
                    value={v.format}
                    onChange={(x) => set('format', x as CreativeFormat)}
                    choices={CREATIVE_FORMATS.map((f) => ({
                      value: f,
                      label: t(`format.${f}`),
                    }))}
                  />
                </Field>
                <Field label={t('creatives.platform')}>
                  <Input
                    value={v.platform}
                    onChange={(e) => set('platform', e.target.value)}
                    placeholder={t('creatives.platformPlaceholder')}
                    maxLength={60}
                  />
                </Field>
              </div>

              <fieldset className="grid gap-1.5 text-sm">
                <legend className="text-muted-foreground mb-1.5">
                  {t('creatives.sizes')}
                </legend>
                {v.sizes.length > 0 ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {v.sizes.map((s) => (
                      <li
                        key={s}
                        className="bg-muted inline-flex items-center gap-1 rounded-md py-0.5 pr-1 pl-2 font-mono text-xs"
                      >
                        {s}
                        <button
                          type="button"
                          aria-label={t('creatives.removeSize', { size: s })}
                          onClick={() =>
                            set(
                              'sizes',
                              v.sizes.filter((x) => x !== s)
                            )
                          }
                          className="touch-target text-muted-foreground hover:text-foreground rounded p-0.5"
                        >
                          <X className="size-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Input
                  value={sizeInput}
                  aria-label={t('creatives.sizes')}
                  onChange={(e) => setSizeInput(e.target.value)}
                  placeholder={t('creatives.sizesPlaceholder')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      set('sizes', addSize(v.sizes, sizeInput));
                      setSizeInput('');
                    }
                  }}
                />
                <div className="flex flex-wrap gap-1.5">
                  {SIZE_PRESETS.filter((p) => !v.sizes.includes(p.size)).map(
                    (p) => (
                      <button
                        key={p.size}
                        type="button"
                        onClick={() => set('sizes', addSize(v.sizes, p.size))}
                        className="border-border text-muted-foreground hover:border-primary hover:text-foreground rounded-md border px-2 py-1 text-xs transition-colors pointer-coarse:py-2"
                      >
                        {p.label}
                        {p.size !== p.label.split(' ').pop() ? (
                          <span className="ml-1 font-mono">{p.size}</span>
                        ) : null}
                      </button>
                    )
                  )}
                </div>
              </fieldset>

              <Field label={t('creatives.requirements')}>
                <Textarea
                  rows={4}
                  value={v.requirements}
                  onChange={(e) => set('requirements', e.target.value)}
                  placeholder={t('creatives.requirementsPlaceholder')}
                  maxLength={4000}
                />
              </Field>
              <Field label={t('creatives.copy')}>
                <Textarea
                  rows={2}
                  value={v.copy}
                  onChange={(e) => set('copy', e.target.value)}
                  maxLength={4000}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('creatives.assignee')}>
                  <ChoiceSelect
                    ariaLabel={t('creatives.assignee')}
                    value={v.assignee}
                    onChange={(x) => set('assignee', x)}
                    choices={personChoices(members)}
                    emptyLabel={t('common.unassigned')}
                  />
                </Field>
                <Field label={t('creatives.dueDate')}>
                  <DateField
                    value={v.due}
                    onChange={(x) => set('due', x)}
                    ariaLabel={t('creatives.dueDate')}
                  />
                </Field>
              </div>
              <Field label={t('creatives.status')}>
                <ChoiceSelect
                  ariaLabel={t('creatives.status')}
                  value={v.status}
                  onChange={(x) => set('status', x as CreativeStatus)}
                  choices={CREATIVE_STATUSES.map((s) => ({
                    value: s,
                    label: t(`creativeStatus.${s}`),
                  }))}
                />
              </Field>
              <Field label={t('creatives.link')}>
                <Input
                  type="url"
                  value={v.link}
                  onChange={(e) => set('link', e.target.value)}
                  placeholder={t('creatives.linkPlaceholder')}
                />
              </Field>
              <Field label={t('creatives.feedback')}>
                <Textarea
                  rows={2}
                  value={v.feedback}
                  onChange={(e) => set('feedback', e.target.value)}
                  placeholder={t('creatives.feedbackPlaceholder')}
                  maxLength={4000}
                />
              </Field>
              {error ? (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={guard.request}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </form>
          ) : null}
        </SheetContent>
      </Sheet>
      {guard.dialog}
    </>
  );
}
