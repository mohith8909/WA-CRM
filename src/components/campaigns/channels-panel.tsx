'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cn } from '@/lib/utils';
import {
  CHANNEL_STATUSES,
  OBJECTIVES,
  PLATFORMS,
  RESULTS_STALE_DAYS,
  addDays,
  resultRates,
  sumResults,
  todayISO,
  validateResult,
  type ChannelStatus,
  type Objective,
  type Platform,
} from '@/lib/campaigns/model';
import type {
  CampaignChannel,
  ChannelResult,
  TeamMember,
} from '@/lib/campaigns/types';
import {
  UNIQUE_VIOLATION,
  blankToNull,
  numOrNull,
  type WorkOps,
} from '@/lib/campaigns/data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  CHANNEL_STATUS_TONE,
  EmptyState,
  Field,
  StatusDot,
  formatDay,
  formatMoney,
  formatNumber,
  formatPercent,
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
  currency: string;
  channels: CampaignChannel[];
  members: TeamMember[];
  canEdit: boolean;
  onChange: () => void;
}

export function ChannelsPanel({
  supabase,
  ops,
  accountId,
  campaignId,
  currency,
  channels,
  members,
  canEdit,
  onChange,
}: Props) {
  const t = useTranslations('Campaigns');
  const [adding, setAdding] = useState(false);
  const [reporting, setReporting] = useState<{
    channel: CampaignChannel;
    result?: ChannelResult;
  } | null>(null);

  const nameOf = (id: string | null) =>
    members.find((m) => m.user_id === id)?.full_name ?? null;
  const today = todayISO();
  const staleSince = addDays(today, -RESULTS_STALE_DAYS);
  const statusChoices = CHANNEL_STATUSES.map((s) => ({
    value: s,
    label: t(`channelStatus.${s}`),
  }));

  return (
    <div className="flex flex-col gap-4">
      {canEdit ? (
        <div className="flex justify-end">
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            {t('channels.add')}
          </Button>
        </div>
      ) : null}

      {channels.length === 0 ? (
        <EmptyState
          title={t('channels.empty')}
          hint={t('channels.emptyHint')}
        />
      ) : (
        channels.map((ch) => {
          const results = [...(ch.channel_results ?? [])].sort((a, b) =>
            b.period_end.localeCompare(a.period_end)
          );
          const totals = sumResults(results);
          const rates = resultRates(totals);
          const stale =
            ch.status === 'live' &&
            !results.some((r) => r.period_end >= staleSince);
          const channelName = `${t(`platform.${ch.platform}`)}${ch.label ? ` · ${ch.label}` : ''}`;
          return (
            <section
              key={ch.id}
              aria-label={channelName}
              className="motion-fade border-border rounded-xl border"
            >
              <header className="border-border flex flex-wrap items-center justify-between gap-3 border-b p-4">
                <div className="min-w-0">
                  <h2 className="font-medium">
                    {t(`platform.${ch.platform}`)}
                    {ch.label ? (
                      <span className="text-muted-foreground">
                        {' '}
                        · {ch.label}
                      </span>
                    ) : null}
                  </h2>
                  <p className="text-muted-foreground text-sm">
                    {[
                      nameOf(ch.owner_id) ?? t('common.unassigned'),
                      ch.objective ? t(`objective.${ch.objective}`) : null,
                      ch.budget !== null
                        ? formatMoney(Number(ch.budget), currency)
                        : null,
                      ch.start_date
                        ? ch.end_date
                          ? `${formatDay(ch.start_date)} – ${formatDay(ch.end_date)}`
                          : formatDay(ch.start_date)
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canEdit ? (
                    <ChoiceSelect
                      ariaLabel={`${t('channels.status')}: ${channelName}`}
                      size="sm"
                      className="w-28"
                      value={ch.status}
                      choices={statusChoices}
                      onChange={(v) =>
                        void ops.update('campaign_channels', ch.id, {
                          status: v as ChannelStatus,
                        })
                      }
                    />
                  ) : (
                    <StatusDot tone={CHANNEL_STATUS_TONE[ch.status]}>
                      {t(`channelStatus.${ch.status}`)}
                    </StatusDot>
                  )}
                  {canEdit ? (
                    <Button
                      size="sm"
                      onClick={() => setReporting({ channel: ch })}
                    >
                      {t('channels.addResults')}
                    </Button>
                  ) : null}
                  {canEdit ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t('common.delete')}: ${channelName}`}
                      className="text-muted-foreground"
                      onClick={() =>
                        void ops.remove('campaign_channels', ch.id)
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : null}
                </div>
              </header>

              <dl className="bg-border grid grid-cols-2 gap-px sm:grid-cols-4 lg:grid-cols-8">
                {[
                  [
                    t('results.impressions'),
                    formatNumber(totals.reports ? totals.impressions : null),
                  ],
                  [
                    t('results.clicks'),
                    formatNumber(totals.reports ? totals.clicks : null),
                  ],
                  [t('results.ctr'), formatPercent(rates.ctr)],
                  [
                    t('results.leads'),
                    formatNumber(totals.reports ? totals.leads : null),
                  ],
                  [
                    t('results.qualityLeads'),
                    formatNumber(totals.reports ? totals.qualityLeads : null),
                  ],
                  [t('results.qualityRate'), formatPercent(rates.qualityRate)],
                  [
                    t('results.spend'),
                    totals.reports ? formatMoney(totals.spend, currency) : '–',
                  ],
                  [
                    t('results.cpl'),
                    rates.cpl === null ? '–' : formatMoney(rates.cpl, currency),
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="bg-card px-4 py-3">
                    <dt className="text-muted-foreground text-xs">{label}</dt>
                    <dd className="font-mono text-base tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="p-4">
                <p
                  className={cn(
                    'mb-2 text-sm',
                    stale ? 'text-status-warning' : 'text-muted-foreground'
                  )}
                >
                  {stale
                    ? t('channels.stale')
                    : results[0]
                      ? t('channels.lastReport', {
                          date: formatDay(results[0].period_end),
                        })
                      : t('channels.noReports')}
                </p>
                {results.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <caption className="sr-only">
                        {t('channels.history')}
                      </caption>
                      <thead className="text-muted-foreground text-left text-xs">
                        <tr>
                          <th scope="col" className="py-1.5 pr-3 font-normal">
                            {t('results.period')}
                          </th>
                          <th
                            scope="col"
                            className="py-1.5 pr-3 text-right font-normal"
                          >
                            {t('results.impressions')}
                          </th>
                          <th
                            scope="col"
                            className="py-1.5 pr-3 text-right font-normal"
                          >
                            {t('results.clicks')}
                          </th>
                          <th
                            scope="col"
                            className="py-1.5 pr-3 text-right font-normal"
                          >
                            {t('results.leads')}
                          </th>
                          <th
                            scope="col"
                            className="py-1.5 pr-3 text-right font-normal"
                          >
                            {t('results.qualityLeads')}
                          </th>
                          <th
                            scope="col"
                            className="py-1.5 pr-3 text-right font-normal"
                          >
                            {t('results.spend')}
                          </th>
                          <th scope="col" className="py-1.5 pr-3 font-normal">
                            {t('results.notes')}
                          </th>
                          <th scope="col">
                            <span className="sr-only">{t('common.edit')}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {results.map((r) => {
                          const period = `${formatDay(r.period_start)} – ${formatDay(r.period_end)}`;
                          return (
                            <tr key={r.id} className="border-border border-t">
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {period}
                                <div className="text-muted-foreground text-xs">
                                  {nameOf(r.entered_by)
                                    ? t('results.enteredBy', {
                                        name: nameOf(r.entered_by)!,
                                      })
                                    : null}
                                </div>
                              </td>
                              <td className="py-2 pr-3 text-right font-mono">
                                {formatNumber(r.impressions)}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono">
                                {formatNumber(r.clicks)}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono">
                                {formatNumber(r.leads)}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono">
                                {formatNumber(r.quality_leads)}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono">
                                {r.spend === null
                                  ? '–'
                                  : formatMoney(Number(r.spend), currency)}
                              </td>
                              <td
                                className="text-muted-foreground max-w-64 truncate py-2 pr-3"
                                title={r.notes ?? ''}
                              >
                                {r.notes ?? ''}
                              </td>
                              <td className="py-2 text-right whitespace-nowrap">
                                {canEdit ? (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`${t('common.edit')}: ${period}`}
                                      onClick={() =>
                                        setReporting({ channel: ch, result: r })
                                      }
                                    >
                                      <Pencil />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`${t('common.delete')}: ${period}`}
                                      onClick={() =>
                                        void ops.remove('channel_results', r.id)
                                      }
                                    >
                                      <Trash2 />
                                    </Button>
                                  </>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            </section>
          );
        })
      )}

      <ChannelDialog
        open={adding}
        onOpenChange={setAdding}
        supabase={supabase}
        accountId={accountId}
        campaignId={campaignId}
        members={members}
        onSaved={onChange}
      />
      <ResultsDialog
        target={reporting}
        onClose={() => setReporting(null)}
        supabase={supabase}
        accountId={accountId}
        currency={currency}
        onSaved={onChange}
      />
    </div>
  );
}

function ChannelDialog({
  open,
  onOpenChange,
  supabase,
  accountId,
  campaignId,
  members,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  supabase: SupabaseClient;
  accountId: string;
  campaignId: string;
  members: TeamMember[];
  onSaved: () => void;
}) {
  const t = useTranslations('Campaigns');
  const [platform, setPlatform] = useState<Platform>('meta_ads');
  const [label, setLabel] = useState('');
  const [objective, setObjective] = useState<Objective | ''>('leads');
  const [owner, setOwner] = useState('');
  const [status, setStatus] = useState<ChannelStatus>('planned');
  const [budget, setBudget] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = !!(label || budget || start || end || owner);
  const guard = useDiscardGuard(dirty, () => onOpenChange(false));

  async function save() {
    setBusy(true);
    const { error } = await supabase.from('campaign_channels').insert({
      account_id: accountId,
      campaign_id: campaignId,
      platform,
      label: blankToNull(label),
      objective: objective || null,
      owner_id: owner || null,
      status,
      budget: numOrNull(budget),
      start_date: start || null,
      end_date: end || null,
    });
    setBusy(false);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    setLabel('');
    setBudget('');
    setStart('');
    setEnd('');
    setOwner('');
    onOpenChange(false);
    onSaved();
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => (o ? onOpenChange(true) : guard.request())}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('channels.add')}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('channels.platform')}>
                <ChoiceSelect
                  ariaLabel={t('channels.platform')}
                  value={platform}
                  onChange={(v) => setPlatform(v as Platform)}
                  choices={PLATFORMS.map((p) => ({
                    value: p,
                    label: t(`platform.${p}`),
                  }))}
                />
              </Field>
              <Field label={t('channels.objective')}>
                <ChoiceSelect
                  ariaLabel={t('channels.objective')}
                  value={objective}
                  onChange={(v) => setObjective(v as Objective | '')}
                  choices={OBJECTIVES.map((o) => ({
                    value: o,
                    label: t(`objective.${o}`),
                  }))}
                  emptyLabel={t('common.none')}
                />
              </Field>
            </div>
            <Field label={t('channels.label')}>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('channels.labelPlaceholder')}
                maxLength={120}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('channels.owner')}>
                <ChoiceSelect
                  ariaLabel={t('channels.owner')}
                  value={owner}
                  onChange={setOwner}
                  choices={personChoices(members)}
                  emptyLabel={t('common.unassigned')}
                />
              </Field>
              <Field label={t('channels.status')}>
                <ChoiceSelect
                  ariaLabel={t('channels.status')}
                  value={status}
                  onChange={(v) => setStatus(v as ChannelStatus)}
                  choices={CHANNEL_STATUSES.map((s) => ({
                    value: s,
                    label: t(`channelStatus.${s}`),
                  }))}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={t('channels.budget')}>
                <Input
                  inputMode="decimal"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </Field>
              <Field label={t('channels.start')}>
                <DateField
                  value={start}
                  onChange={setStart}
                  ariaLabel={t('channels.start')}
                />
              </Field>
              <Field label={t('channels.end')}>
                <DateField
                  value={end}
                  onChange={setEnd}
                  ariaLabel={t('channels.end')}
                />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={guard.request}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? t('common.saving') : t('common.add')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {guard.dialog}
    </>
  );
}

const RESULT_FIELDS = [
  'impressions',
  'reach',
  'clicks',
  'leads',
  'quality_leads',
  'conversions',
  'spend',
] as const;
type ResultField = (typeof RESULT_FIELDS)[number];
const FIELD_LABEL: Record<ResultField, string> = {
  impressions: 'impressions',
  reach: 'reach',
  clicks: 'clicks',
  leads: 'leads',
  quality_leads: 'qualityLeads',
  conversions: 'conversions',
  spend: 'spend',
};

function ResultsDialog({
  target,
  onClose,
  supabase,
  accountId,
  currency,
  onSaved,
}: {
  target: { channel: CampaignChannel; result?: ChannelResult } | null;
  onClose: () => void;
  supabase: SupabaseClient;
  accountId: string;
  currency: string;
  onSaved: () => void;
}) {
  const t = useTranslations('Campaigns');
  const today = todayISO();
  const [values, setValues] = useState<Record<string, string>>({});
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [initial, setInitial] = useState('');

  // Reset the form whenever a different channel or report is opened.
  const key = target
    ? `${target.channel.id}:${target.result?.id ?? 'new'}`
    : null;
  if (key !== loadedFor) {
    setLoadedFor(key);
    const r = target?.result;
    const vals = Object.fromEntries(
      RESULT_FIELDS.map((f) => [
        f,
        r && r[f] !== null && r[f] !== undefined ? String(r[f]) : '',
      ])
    );
    setValues(vals);
    setFrom(r?.period_start ?? addDays(today, -7));
    setTo(r?.period_end ?? addDays(today, -1));
    setNotes(r?.notes ?? '');
    setInitial(JSON.stringify([vals, r?.notes ?? '']));
    setError(null);
  }
  const dirty = !!target && JSON.stringify([values, notes]) !== initial;
  const guard = useDiscardGuard(dirty, onClose);

  async function save() {
    if (!target) return;
    const nums = Object.fromEntries(
      RESULT_FIELDS.map((f) => [f, numOrNull(values[f] ?? '')])
    ) as Record<ResultField, number | null>;
    const problem = validateResult({
      ...nums,
      period_start: from,
      period_end: to,
    });
    if (problem) return setError(t(`results.errors.${problem}`));
    setBusy(true);
    const row = {
      ...nums,
      period_start: from,
      period_end: to,
      notes: blankToNull(notes),
    };
    const { error: err } = target.result
      ? await supabase
          .from('channel_results')
          .update(row)
          .eq('id', target.result.id)
      : await supabase
          .from('channel_results')
          .insert({
            ...row,
            account_id: accountId,
            channel_id: target.channel.id,
          });
    setBusy(false);
    if (err) {
      setError(
        err.code === UNIQUE_VIOLATION ? t('results.duplicate') : err.message
      );
      return;
    }
    toast.success(t('common.saved'));
    onClose();
    onSaved();
  }

  return (
    <>
      <Dialog
        open={!!target}
        onOpenChange={(v) => (!v ? guard.request() : undefined)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t('results.title')}
              {target ? (
                <span className="text-muted-foreground">
                  {' '}
                  · {t(`platform.${target.channel.platform}`)}
                </span>
              ) : null}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label={t('results.from')}>
                <DateField
                  value={from}
                  onChange={setFrom}
                  ariaLabel={t('results.from')}
                />
              </Field>
              <Field label={t('results.to')}>
                <DateField
                  value={to}
                  onChange={setTo}
                  ariaLabel={t('results.to')}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => {
                  setFrom(addDays(today, -7));
                  setTo(addDays(today, -1));
                }}
              >
                {t('results.thisWeek')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => {
                  setFrom(addDays(today, -1));
                  setTo(addDays(today, -1));
                }}
              >
                {t('results.yesterday')}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {RESULT_FIELDS.map((f) => (
                <Field
                  key={f}
                  label={
                    f === 'spend'
                      ? `${t('results.spend')} (${currency})`
                      : t(`results.${FIELD_LABEL[f]}` as 'results.leads')
                  }
                >
                  <Input
                    inputMode={f === 'spend' ? 'decimal' : 'numeric'}
                    className="font-mono tabular-nums"
                    value={values[f] ?? ''}
                    onChange={(e) =>
                      setValues((v) => ({ ...v, [f]: e.target.value }))
                    }
                  />
                </Field>
              ))}
            </div>
            <p className="text-muted-foreground -mt-1 text-xs">
              {t('results.qualityLeads')}: {t('results.qualityHint')}
            </p>
            <Field label={t('results.notes')}>
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('results.notesPlaceholder')}
                maxLength={2000}
              />
            </Field>
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={guard.request}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {guard.dialog}
    </>
  );
}
