'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Plus, Search } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { useCan } from '@/hooks/use-can';
import { cn } from '@/lib/utils';
import {
  OPEN_CAMPAIGN_STATUSES,
  campaignHealth,
  healthRank,
  sumResults,
  todayISO,
} from '@/lib/campaigns/model';
import { useCampaigns, useTeam } from '@/lib/campaigns/data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CampaignForm, type CampaignPrefill } from './campaign-form';
import {
  CAMPAIGN_STATUS_TONE,
  EmptyState,
  HealthBadge,
  ProgressBar,
  StatusDot,
  formatDay,
  formatNumber,
} from './bits';

type Filter = 'open' | 'mine' | 'all';
const FILTER_KEY = {
  open: 'list.filterOpen',
  mine: 'list.filterMine',
  all: 'list.filterAll',
} as const;

export function CampaignsList() {
  const t = useTranslations('Campaigns');
  const router = useRouter();
  const { user } = useAuth();
  const canEdit = useCan('send-messages');
  const { campaigns, loading, reload } = useCampaigns();
  const team = useTeam();
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [prefill, setPrefill] = useState<CampaignPrefill | null>(null);
  const today = todayISO();

  // "Start campaign" from a won deal lands here as ?fromDeal=<id>: open the
  // new-campaign form filled from the deal (name, client, contact, value).
  useEffect(() => {
    const dealId = new URLSearchParams(window.location.search).get('fromDeal');
    if (!dealId) return;
    window.history.replaceState(null, '', '/campaigns');
    void fromDeal(dealId).then((p) => {
      if (!p) return;
      setPrefill(p);
      setFormOpen(true);
    });
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return campaigns
      .filter((c) => {
        if (filter === 'open' && !OPEN_CAMPAIGN_STATUSES.includes(c.status))
          return false;
        if (filter === 'mine') {
          const me = user?.id;
          const mine =
            c.owner_id === me ||
            c.campaign_tasks.some((x) => x.assignee_id === me) ||
            c.campaign_creatives.some((x) => x.assignee_id === me) ||
            c.campaign_channels.some((x) => x.owner_id === me);
          if (!mine) return false;
        }
        if (q && !`${c.name} ${c.client_name ?? ''}`.toLowerCase().includes(q))
          return false;
        return true;
      })
      .map((c) => ({
        c,
        health: campaignHealth(c, today),
        leads: sumResults(
          c.campaign_channels.flatMap((h) => h.channel_results ?? [])
        ),
      }))
      .sort(
        (a, b) =>
          healthRank(a.health.level) - healthRank(b.health.level) ||
          (a.c.launch_date ?? '9999').localeCompare(b.c.launch_date ?? '9999')
      );
  }, [campaigns, filter, query, user, today]);

  const launchHint = (h: (typeof rows)[number]) =>
    h.health.launchInDays !== null &&
    h.health.launchInDays >= 0 &&
    h.health.launchInDays <= 14 &&
    h.c.status !== 'live' &&
    h.health.level !== 'closed'
      ? t('common.daysLeft', { days: h.health.launchInDays })
      : null;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">
            {t('list.title')}
          </h1>
          <p className="text-muted-foreground text-sm">{t('list.subtitle')}</p>
        </div>
        {canEdit ? (
          <Button onClick={() => setFormOpen(true)}>
            <Plus className="size-4" />
            {t('list.new')}
          </Button>
        ) : null}
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label={t('list.colStatus')}
          className="bg-muted inline-flex rounded-lg p-[3px]"
        >
          {(['open', 'mine', 'all'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors pointer-coarse:py-2.5',
                filter === f
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(FILTER_KEY[f])}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('list.search')}
            aria-label={t('list.search')}
            className="pl-8 pointer-coarse:h-11"
          />
        </div>
      </div>

      {loading ? (
        <div className="motion-skeleton bg-muted h-48 rounded-xl" />
      ) : campaigns.length === 0 ? (
        <EmptyState
          title={t('list.empty')}
          hint={t('list.emptyHint')}
          action={
            canEdit ? (
              <Button onClick={() => setFormOpen(true)}>
                <Plus className="size-4" />
                {t('list.new')}
              </Button>
            ) : null
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState title={t('list.emptyFiltered')} />
      ) : (
        <>
          {/* Phones: one card per campaign, the whole card is the link. */}
          <ul className="grid gap-3 md:hidden">
            {rows.map((r) => (
              <li key={r.c.id}>
                <Link
                  href={`/campaigns/${r.c.id}`}
                  className="motion-fade border-border active:bg-muted flex flex-col gap-3 rounded-xl border p-4 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="leading-snug font-medium">{r.c.name}</p>
                      {r.c.client_name ? (
                        <p className="text-muted-foreground text-sm">
                          {r.c.client_name}
                        </p>
                      ) : null}
                    </div>
                    <HealthBadge level={r.health.level} />
                  </div>
                  <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <StatusDot tone={CAMPAIGN_STATUS_TONE[r.c.status]}>
                      {t(`status.${r.c.status}`)}
                    </StatusDot>
                    <span>
                      {t('list.colLaunch')} {formatDay(r.c.launch_date)}
                      {launchHint(r) ? ` · ${launchHint(r)}` : ''}
                    </span>
                    {r.leads.reports ? (
                      <span className="tabular-nums">
                        {formatNumber(r.leads.leads)}{' '}
                        {t('list.colLeads').toLowerCase()}
                      </span>
                    ) : null}
                  </div>
                  <ProgressBar value={r.health.progress} />
                  <p className="text-muted-foreground text-xs">
                    {[
                      team.departmentName(r.c.department_id),
                      team.nameOf(r.c.owner_id),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          {/* Tablets and up: the table. */}
          <div className="border-border hidden overflow-x-auto rounded-xl border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-56">
                    {t('list.colCampaign')}
                  </TableHead>
                  <TableHead>{t('list.colStatus')}</TableHead>
                  <TableHead>{t('list.colHealth')}</TableHead>
                  <TableHead className="hidden lg:table-cell">
                    {t('list.colLead')}
                  </TableHead>
                  <TableHead className="hidden lg:table-cell">
                    {t('list.colOwner')}
                  </TableHead>
                  <TableHead>{t('list.colLaunch')}</TableHead>
                  <TableHead className="min-w-36">
                    {t('list.colProgress')}
                  </TableHead>
                  <TableHead className="text-right">
                    {t('list.colLeads')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow
                    key={r.c.id}
                    className="motion-fade cursor-pointer"
                    onClick={() => router.push(`/campaigns/${r.c.id}`)}
                  >
                    <TableCell>
                      <Link
                        href={`/campaigns/${r.c.id}`}
                        className="font-medium hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {r.c.name}
                      </Link>
                      {r.c.client_name ? (
                        <div className="text-muted-foreground text-xs">
                          {r.c.client_name}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <StatusDot tone={CAMPAIGN_STATUS_TONE[r.c.status]}>
                        {t(`status.${r.c.status}`)}
                      </StatusDot>
                    </TableCell>
                    <TableCell>
                      <HealthBadge level={r.health.level} />
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden lg:table-cell">
                      {team.departmentName(r.c.department_id) ??
                        t('common.noDepartment')}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden lg:table-cell">
                      {team.nameOf(r.c.owner_id) ?? t('common.unassigned')}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDay(r.c.launch_date)}
                      {launchHint(r) ? (
                        <span className="text-muted-foreground ml-1.5 text-xs">
                          {launchHint(r)}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <ProgressBar value={r.health.progress} />
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.leads.reports ? formatNumber(r.leads.leads) : '–'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <CampaignForm
        open={formOpen}
        onOpenChange={(o) => {
          setFormOpen(o);
          if (!o) setPrefill(null);
        }}
        prefill={prefill}
        members={team.members}
        departments={team.departments}
        onSaved={(id) => {
          void reload();
          router.push(`/campaigns/${id}`);
        }}
      />
    </div>
  );
}

async function fromDeal(dealId: string): Promise<CampaignPrefill | null> {
  const { data } = await createClient()
    .from('deals')
    .select('id, title, value, currency, contact_id, contact:contacts(name, company)')
    .eq('id', dealId)
    .maybeSingle();
  if (!data) return null;
  const contact = (Array.isArray(data.contact) ? data.contact[0] : data.contact) as
    | { name: string | null; company: string | null }
    | null;
  return {
    name: data.title as string,
    client_name: contact?.company || contact?.name || undefined,
    contact_id: (data.contact_id as string | null) ?? null,
    deal_id: data.id as string,
    budget: data.value === null ? null : Number(data.value),
    currency: (data.currency as string | null) ?? undefined,
  };
}
