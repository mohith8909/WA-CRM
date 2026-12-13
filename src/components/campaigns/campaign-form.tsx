'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { CURRENCIES } from '@/lib/currency';
import { CAMPAIGN_STATUSES, type CampaignStatus } from '@/lib/campaigns/model';
import type {
  Campaign,
  DepartmentLite,
  TeamMember,
} from '@/lib/campaigns/types';
import { blankToNull, numOrNull } from '@/lib/campaigns/data';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from './bits';
import {
  ChoiceSelect,
  DateField,
  departmentChoices,
  personChoices,
  useDiscardGuard,
} from './controls';

export interface CampaignPrefill {
  name?: string;
  client_name?: string;
  contact_id?: string | null;
  deal_id?: string | null;
  budget?: number | null;
  currency?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaign?: Campaign | null;
  prefill?: CampaignPrefill | null;
  members: TeamMember[];
  departments: DepartmentLite[];
  onSaved: (id: string) => void;
}

interface FormValues {
  name: string;
  client: string;
  contact: string;
  department: string;
  owner: string;
  status: CampaignStatus;
  start: string;
  launch: string;
  end: string;
  budget: string;
  currency: string;
  brief: string;
}

export function CampaignForm({
  open,
  onOpenChange,
  campaign,
  prefill,
  members,
  departments,
  onSaved,
}: Props) {
  const t = useTranslations('Campaigns');
  const supabase = useMemo(() => createClient(), []);
  const { accountId, user, defaultCurrency } = useAuth();
  // Client contacts for the picker: links the campaign to the client's
  // WhatsApp chat and shows it in that chat's side panel.
  const [contacts, setContacts] = useState<{ id: string; name: string; company: string | null; phone: string }[]>([]);
  useEffect(() => {
    if (!open || !accountId) return;
    let cancelled = false;
    void supabase
      .from('contacts')
      .select('id, name, company, phone')
      .eq('account_id', accountId)
      .order('name')
      .limit(1000)
      .then(({ data }) => {
        if (!cancelled) setContacts((data ?? []) as typeof contacts);
      });
    return () => {
      cancelled = true;
    };
  }, [open, accountId, supabase]);

  const [v, setV] = useState<FormValues | null>(null);
  const [initial, setInitial] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    const c = campaign;
    const b = c?.budget ?? prefill?.budget ?? null;
    const start: FormValues = {
      name: c?.name ?? prefill?.name ?? '',
      client: c?.client_name ?? prefill?.client_name ?? '',
      contact: c?.contact_id ?? prefill?.contact_id ?? '',
      department: c?.department_id ?? '',
      owner: c?.owner_id ?? user?.id ?? '',
      status: c?.status ?? 'planning',
      start: c?.start_date ?? '',
      launch: c?.launch_date ?? '',
      end: c?.end_date ?? '',
      budget: b === null || b === undefined ? '' : String(b),
      currency: c?.currency ?? prefill?.currency ?? defaultCurrency ?? 'INR',
      brief: c?.brief ?? '',
    };
    setV(start);
    setInitial(JSON.stringify(start));
    setError(null);
  }, [open, campaign, prefill, user, defaultCurrency]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const dirty = !!v && JSON.stringify(v) !== initial;
  const guard = useDiscardGuard(dirty, () => onOpenChange(false));
  const set = <K extends keyof FormValues>(k: K, value: FormValues[K]) =>
    setV((x) => (x ? { ...x, [k]: value } : x));

  async function save() {
    if (!v || !accountId) return;
    if (!v.name.trim()) return setError(t('form.nameRequired'));
    if (v.start && v.end && v.end < v.start)
      return setError(t('form.datesOrder'));
    setSaving(true);
    const row = {
      name: v.name.trim(),
      client_name: blankToNull(v.client),
      contact_id: v.contact || null,
      department_id: v.department || null,
      owner_id: v.owner || null,
      status: v.status,
      start_date: v.start || null,
      launch_date: v.launch || null,
      end_date: v.end || null,
      budget: numOrNull(v.budget),
      currency: v.currency,
      brief: blankToNull(v.brief),
    };
    const res = campaign
      ? await supabase
          .from('campaigns')
          .update(row)
          .eq('id', campaign.id)
          .select('id')
          .single()
      : await supabase
          .from('campaigns')
          .insert({
            ...row,
            account_id: accountId,
            deal_id: prefill?.deal_id ?? null,
          })
          .select('id')
          .single();
    setSaving(false);
    if (res.error) {
      toast.error(t('common.saveFailed', { message: res.error.message }));
      return;
    }
    toast.success(t('common.saved'));
    onOpenChange(false);
    onSaved(res.data.id as string);
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(o) => (o ? onOpenChange(true) : guard.request())}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>
              {campaign ? t('form.editTitle') : t('form.newTitle')}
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
              <Field label={t('form.name')}>
                <Input
                  value={v.name}
                  onChange={(e) => set('name', e.target.value)}
                  placeholder={t('form.namePlaceholder')}
                  maxLength={120}
                  autoFocus
                />
              </Field>
              <Field label={t('form.contact')} hint={t('form.contactHint')}>
                <ChoiceSelect
                  ariaLabel={t('form.contact')}
                  value={v.contact}
                  onChange={(x) => {
                    set('contact', x);
                    const picked = contacts.find((c) => c.id === x);
                    if (picked && !v.client.trim()) set('client', picked.company || picked.name);
                  }}
                  choices={contacts.map((c) => ({
                    value: c.id,
                    label: [c.name || c.phone, c.company].filter(Boolean).join(' · '),
                  }))}
                  emptyLabel={t('common.none')}
                />
              </Field>
              <Field label={t('form.client')}>
                <Input
                  value={v.client}
                  onChange={(e) => set('client', e.target.value)}
                  placeholder={t('form.clientPlaceholder')}
                  maxLength={120}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('form.department')}>
                  <ChoiceSelect
                    ariaLabel={t('form.department')}
                    value={v.department}
                    onChange={(x) => set('department', x)}
                    choices={departmentChoices(departments)}
                    emptyLabel={t('common.noDepartment')}
                  />
                </Field>
                <Field label={t('form.owner')}>
                  <ChoiceSelect
                    ariaLabel={t('form.owner')}
                    value={v.owner}
                    onChange={(x) => set('owner', x)}
                    choices={personChoices(members)}
                    emptyLabel={t('common.unassigned')}
                  />
                </Field>
              </div>
              <Field label={t('form.status')}>
                <ChoiceSelect
                  ariaLabel={t('form.status')}
                  value={v.status}
                  onChange={(x) => set('status', x as CampaignStatus)}
                  choices={CAMPAIGN_STATUSES.map((s) => ({
                    value: s,
                    label: t(`status.${s}`),
                  }))}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={t('form.startDate')}>
                  <DateField
                    value={v.start}
                    onChange={(x) => set('start', x)}
                    ariaLabel={t('form.startDate')}
                  />
                </Field>
                <Field label={t('form.launchDate')}>
                  <DateField
                    value={v.launch}
                    onChange={(x) => set('launch', x)}
                    ariaLabel={t('form.launchDate')}
                  />
                </Field>
                <Field label={t('form.endDate')}>
                  <DateField
                    value={v.end}
                    onChange={(x) => set('end', x)}
                    ariaLabel={t('form.endDate')}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-[1fr_7rem] gap-3">
                <Field label={t('form.budget')}>
                  <Input
                    inputMode="decimal"
                    value={v.budget}
                    onChange={(e) => set('budget', e.target.value)}
                    className="tabular-nums"
                  />
                </Field>
                <Field label={t('form.currency')}>
                  <ChoiceSelect
                    ariaLabel={t('form.currency')}
                    value={v.currency}
                    onChange={(x) => set('currency', x)}
                    choices={CURRENCIES.map((c) => ({
                      value: c.code,
                      label: c.code,
                    }))}
                  />
                </Field>
              </div>
              <Field label={t('form.brief')}>
                <Textarea
                  value={v.brief}
                  onChange={(e) => set('brief', e.target.value)}
                  placeholder={t('form.briefPlaceholder')}
                  rows={6}
                  maxLength={10000}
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
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                  {saving ? t('common.saving') : t('common.save')}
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
