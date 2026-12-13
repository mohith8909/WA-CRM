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
import { DepartmentOptions, Field, NativeSelect, PersonOptions } from './bits';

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

  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [department, setDepartment] = useState('');
  const [owner, setOwner] = useState('');
  const [status, setStatus] = useState<CampaignStatus>('planning');
  const [start, setStart] = useState('');
  const [launch, setLaunch] = useState('');
  const [end, setEnd] = useState('');
  const [budget, setBudget] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency || 'INR');
  const [brief, setBrief] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    const c = campaign;
    setName(c?.name ?? prefill?.name ?? '');
    setClient(c?.client_name ?? prefill?.client_name ?? '');
    setDepartment(c?.department_id ?? '');
    setOwner(c?.owner_id ?? user?.id ?? '');
    setStatus(c?.status ?? 'planning');
    setStart(c?.start_date ?? '');
    setLaunch(c?.launch_date ?? '');
    setEnd(c?.end_date ?? '');
    const b = c?.budget ?? prefill?.budget ?? null;
    setBudget(b === null || b === undefined ? '' : String(b));
    setCurrency(c?.currency ?? prefill?.currency ?? defaultCurrency ?? 'INR');
    setBrief(c?.brief ?? '');
    setError(null);
  }, [open, campaign, prefill, user, defaultCurrency]);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function save() {
    if (!name.trim()) return setError(t('form.nameRequired'));
    if (start && end && end < start) return setError(t('form.datesOrder'));
    if (!accountId) return;
    setSaving(true);
    const row = {
      name: name.trim(),
      client_name: blankToNull(client),
      department_id: department || null,
      owner_id: owner || null,
      status,
      start_date: start || null,
      launch_date: launch || null,
      end_date: end || null,
      budget: numOrNull(budget),
      currency,
      brief: blankToNull(brief),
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
            contact_id: prefill?.contact_id ?? null,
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
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            {campaign ? t('form.editTitle') : t('form.newTitle')}
          </SheetTitle>
        </SheetHeader>
        <form
          className="grid gap-4 px-4 pb-6"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label={t('form.name')}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('form.namePlaceholder')}
              maxLength={120}
              autoFocus
            />
          </Field>
          <Field label={t('form.client')}>
            <Input
              value={client}
              onChange={(e) => setClient(e.target.value)}
              placeholder={t('form.clientPlaceholder')}
              maxLength={120}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('form.department')}>
              <NativeSelect
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                <DepartmentOptions
                  departments={departments}
                  emptyLabel={t('common.noDepartment')}
                />
              </NativeSelect>
            </Field>
            <Field label={t('form.owner')}>
              <NativeSelect
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              >
                <PersonOptions
                  members={members}
                  emptyLabel={t('common.unassigned')}
                />
              </NativeSelect>
            </Field>
          </div>
          <Field label={t('form.status')}>
            <NativeSelect
              value={status}
              onChange={(e) => setStatus(e.target.value as CampaignStatus)}
            >
              {CAMPAIGN_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label={t('form.startDate')}>
              <Input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </Field>
            <Field label={t('form.launchDate')}>
              <Input
                type="date"
                value={launch}
                onChange={(e) => setLaunch(e.target.value)}
              />
            </Field>
            <Field label={t('form.endDate')}>
              <Input
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
          </div>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Field label={t('form.budget')}>
              <Input
                inputMode="decimal"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="tabular-nums"
              />
            </Field>
            <Field label={t('form.currency')}>
              <NativeSelect
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <Field label={t('form.brief')}>
            <Textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={t('form.briefPlaceholder')}
              rows={6}
              maxLength={10000}
            />
          </Field>
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
