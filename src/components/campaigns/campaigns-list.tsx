'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Plus, Search } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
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
import { CampaignForm } from './campaign-form';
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
  const today = todayISO();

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
        <div className="bg-muted inline-flex rounded-lg p-[3px]">
          {(['open', 'mine', 'all'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors',
                filter === f
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(
                `list.filter${f[0].toUpperCase()}${f.slice(1)}` as 'list.filterOpen'
              )}
            </button>
          ))}
        </div>
        <div className="relative w-full max-w-xs">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('list.search')}
            className="pl-8"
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
        <div className="border-border overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">
                  {t('list.colCampaign')}
                </TableHead>
                <TableHead>{t('list.colStatus')}</TableHead>
                <TableHead>{t('list.colHealth')}</TableHead>
                <TableHead>{t('list.colLead')}</TableHead>
                <TableHead>{t('list.colOwner')}</TableHead>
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
              {rows.map(({ c, health, leads }) => (
                <TableRow
                  key={c.id}
                  className="motion-fade cursor-pointer"
                  onClick={() => router.push(`/campaigns/${c.id}`)}
                >
                  <TableCell>
                    <Link
                      href={`/campaigns/${c.id}`}
                      className="font-medium hover:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {c.name}
                    </Link>
                    {c.client_name ? (
                      <div className="text-muted-foreground text-xs">
                        {c.client_name}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <StatusDot tone={CAMPAIGN_STATUS_TONE[c.status]}>
                      {t(`status.${c.status}`)}
                    </StatusDot>
                  </TableCell>
                  <TableCell>
                    <HealthBadge level={health.level} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {team.departmentName(c.department_id) ??
                      t('common.noDepartment')}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {team.nameOf(c.owner_id) ?? t('common.unassigned')}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDay(c.launch_date)}
                    {health.launchInDays !== null &&
                    health.launchInDays >= 0 &&
                    health.launchInDays <= 14 &&
                    c.status !== 'live' &&
                    health.level !== 'closed' ? (
                      <span className="text-muted-foreground ml-1.5 text-xs">
                        {t('common.daysLeft', { days: health.launchInDays })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <ProgressBar value={health.progress} />
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {leads.reports ? formatNumber(leads.leads) : '–'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <CampaignForm
        open={formOpen}
        onOpenChange={setFormOpen}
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
