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
import { blankToNull } from '@/lib/campaigns/data';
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
  NativeSelect,
  PersonOptions,
  StatusDot,
  formatDay,
} from './bits';

interface Props {
  supabase: SupabaseClient;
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

  async function setStatus(c: CampaignCreative, status: CreativeStatus) {
    const { error } = await supabase
      .from('campaign_creatives')
      .update({ status })
      .eq('id', c.id);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    onChange();
  }
  async function remove(id: string) {
    const { error } = await supabase
      .from('campaign_creatives')
      .delete()
      .eq('id', id);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    onChange();
  }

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
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {sorted.map((c) => {
            const done = c.status === 'approved' || c.status === 'delivered';
            const late = isOverdue(c.due_date, done, today);
            return (
              <article
                key={c.id}
                className="motion-fade border-border flex flex-col gap-3 rounded-xl border p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="leading-snug font-medium">{c.title}</h3>
                    <p className="text-muted-foreground text-sm">
                      {[t(`format.${c.format}`), c.platform]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {canEdit ? (
                    <div className="flex shrink-0">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t('common.edit')}
                        onClick={() => setEditing(c)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t('common.delete')}
                        onClick={() => remove(c.id)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {c.sizes.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {c.sizes.map((s) => (
                      <span
                        key={s}
                        className="bg-muted rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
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
                      <NativeSelect
                        aria-label={t('creatives.status')}
                        className="h-8 w-44"
                        value={c.status}
                        onChange={(e) =>
                          setStatus(c, e.target.value as CreativeStatus)
                        }
                      >
                        {CREATIVE_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {t(`creativeStatus.${s}`)}
                          </option>
                        ))}
                      </NativeSelect>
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
                      className="text-primary inline-flex items-center gap-1.5 hover:underline"
                    >
                      <ExternalLink className="size-3.5" />
                      {t('creatives.openLink')}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">
                      {t('creatives.noLink')}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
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
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<CreativeFormat>('static');
  const [platform, setPlatform] = useState('');
  const [sizes, setSizes] = useState<string[]>([]);
  const [sizeInput, setSizeInput] = useState('');
  const [requirements, setRequirements] = useState('');
  const [copy, setCopy] = useState('');
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState('');
  const [status, setStatus] = useState<CreativeStatus>('requested');
  const [link, setLink] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const key = target === null ? null : target === 'new' ? 'new' : target.id;
  if (key !== loadedFor) {
    setLoadedFor(key);
    const c = target && target !== 'new' ? target : null;
    setTitle(c?.title ?? '');
    setFormat(c?.format ?? 'static');
    setPlatform(c?.platform ?? '');
    setSizes(c?.sizes ?? []);
    setSizeInput('');
    setRequirements(c?.requirements ?? '');
    setCopy(c?.copy_text ?? '');
    setAssignee(c?.assignee_id ?? '');
    setDue(c?.due_date ?? '');
    setStatus(c?.status ?? 'requested');
    setLink(c?.share_link ?? '');
    setFeedback(c?.client_feedback ?? '');
    setError(null);
  }

  async function save() {
    if (!title.trim()) return setError(t('form.nameRequired'));
    const url = link.trim();
    if (url && !/^https:\/\/\S+$/i.test(url))
      return setError(t('creatives.linkInvalid'));
    const finalSizes = sizeInput.trim() ? addSize(sizes, sizeInput) : sizes;
    setBusy(true);
    const row = {
      title: title.trim(),
      format,
      platform: blankToNull(platform),
      sizes: finalSizes,
      requirements: blankToNull(requirements),
      copy_text: blankToNull(copy),
      assignee_id: assignee || null,
      due_date: due || null,
      status,
      share_link: url || null,
      client_feedback: blankToNull(feedback),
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
    <Sheet
      open={target !== null}
      onOpenChange={(v) => (!v ? onClose() : undefined)}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            {target === 'new' ? t('creatives.add') : t('common.edit')}
          </SheetTitle>
        </SheetHeader>
        <form
          className="grid gap-4 px-4 pb-6"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label={t('creatives.title')}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('creatives.titlePlaceholder')}
              maxLength={200}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('creatives.format')}>
              <NativeSelect
                value={format}
                onChange={(e) => setFormat(e.target.value as CreativeFormat)}
              >
                {CREATIVE_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {t(`format.${f}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t('creatives.platform')}>
              <Input
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                placeholder={t('creatives.platformPlaceholder')}
                maxLength={60}
              />
            </Field>
          </div>

          <div className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">
              {t('creatives.sizes')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {sizes.map((s) => (
                <span
                  key={s}
                  className="bg-muted inline-flex items-center gap-1 rounded-md py-0.5 pr-1 pl-2 font-mono text-xs"
                >
                  {s}
                  <button
                    type="button"
                    aria-label={t('creatives.removeSize', { size: s })}
                    onClick={() => setSizes(sizes.filter((x) => x !== s))}
                    className="text-muted-foreground hover:text-foreground rounded p-0.5"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
            <Input
              value={sizeInput}
              onChange={(e) => setSizeInput(e.target.value)}
              placeholder={t('creatives.sizesPlaceholder')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  setSizes(addSize(sizes, sizeInput));
                  setSizeInput('');
                }
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              {SIZE_PRESETS.filter((p) => !sizes.includes(p.size)).map((p) => (
                <button
                  key={p.size}
                  type="button"
                  onClick={() => setSizes(addSize(sizes, p.size))}
                  className="border-border text-muted-foreground hover:border-primary hover:text-foreground rounded-md border px-2 py-0.5 text-xs transition-colors"
                  title={p.size}
                >
                  {p.label}
                  {p.size !== p.label.split(' ').pop() ? (
                    <span className="ml-1 font-mono">{p.size}</span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>

          <Field label={t('creatives.requirements')}>
            <Textarea
              rows={4}
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
              placeholder={t('creatives.requirementsPlaceholder')}
              maxLength={4000}
            />
          </Field>
          <Field label={t('creatives.copy')}>
            <Textarea
              rows={2}
              value={copy}
              onChange={(e) => setCopy(e.target.value)}
              maxLength={4000}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('creatives.assignee')}>
              <NativeSelect
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
              >
                <PersonOptions
                  members={members}
                  emptyLabel={t('common.unassigned')}
                />
              </NativeSelect>
            </Field>
            <Field label={t('creatives.dueDate')}>
              <Input
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </Field>
          </div>
          <Field label={t('creatives.status')}>
            <NativeSelect
              value={status}
              onChange={(e) => setStatus(e.target.value as CreativeStatus)}
            >
              {CREATIVE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`creativeStatus.${s}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t('creatives.link')}>
            <Input
              type="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder={t('creatives.linkPlaceholder')}
            />
          </Field>
          <Field label={t('creatives.feedback')}>
            <Textarea
              rows={2}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder={t('creatives.feedbackPlaceholder')}
              maxLength={4000}
            />
          </Field>
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
