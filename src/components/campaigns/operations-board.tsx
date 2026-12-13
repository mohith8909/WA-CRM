'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import {
  OPEN_CAMPAIGN_STATUSES,
  campaignHealth,
  healthRank,
  isOverdue,
  todayISO,
  type CampaignHealth,
  type HealthReason,
} from '@/lib/campaigns/model';
import { useCampaigns, useTeam } from '@/lib/campaigns/data';
import { HealthBadge, ProgressBar, formatDay } from './bits';

function reasonCount(h: CampaignHealth, r: HealthReason): number {
  return {
    overdueTasks: h.overdueTasks,
    blockedTasks: h.blockedTasks,
    overdueCreatives: h.overdueCreatives,
    changesRequested: h.creativesChangesRequested,
    awaitingClient: h.creativesAwaitingClient,
    staleResults: h.staleChannels,
    launchSoon: 0,
    launchPassed: 0,
  }[r];
}

export function OperationsBoard() {
  const t = useTranslations('Campaigns');
  const { campaigns, loading } = useCampaigns();
  const team = useTeam();
  const today = todayISO();

  const open = useMemo(
    () =>
      campaigns
        .filter((c) => OPEN_CAMPAIGN_STATUSES.includes(c.status))
        .map((c) => ({ c, h: campaignHealth(c, today) }))
        .sort(
          (a, b) =>
            healthRank(a.h.level) - healthRank(b.h.level) ||
            (a.c.launch_date ?? '9999').localeCompare(b.c.launch_date ?? '9999')
        ),
    [campaigns, today]
  );

  const kpis = useMemo(() => {
    const sum = (f: (h: CampaignHealth) => number) =>
      open.reduce((n, x) => n + f(x.h), 0);
    return [
      { label: t('ops.openCampaigns'), value: open.length, tone: '' },
      {
        label: t('ops.offTrack'),
        value: open.filter((x) => x.h.level === 'off_track').length,
        tone: 'text-destructive',
      },
      {
        label: t('ops.atRisk'),
        value: open.filter((x) => x.h.level === 'at_risk').length,
        tone: 'text-[var(--swatch-orange)]',
      },
      {
        label: t('ops.overdueTasks'),
        value: sum((h) => h.overdueTasks),
        tone: '',
      },
      {
        label: t('ops.withClient'),
        value: sum((h) => h.creativesAwaitingClient),
        tone: '',
      },
      {
        label: t('ops.staleChannels'),
        value: sum((h) => h.staleChannels),
        tone: '',
      },
    ];
  }, [open, t]);

  const byTeam = useMemo(() => {
    const rows = new Map<
      string,
      { name: string; open: number; overdue: number; blocked: number }
    >();
    for (const { c } of open) {
      for (const task of c.campaign_tasks) {
        if (task.status === 'done') continue;
        const key = task.department_id ?? '';
        const row = rows.get(key) ?? {
          name:
            team.departmentName(task.department_id) ?? t('ops.unassignedTeam'),
          open: 0,
          overdue: 0,
          blocked: 0,
        };
        row.open += 1;
        if (isOverdue(task.due_date, false, today)) row.overdue += 1;
        if (task.status === 'blocked') row.blocked += 1;
        rows.set(key, row);
      }
    }
    return [...rows.values()].sort(
      (a, b) => b.overdue - a.overdue || b.open - a.open
    );
  }, [open, team, t, today]);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-medium tracking-tight">
          {t('ops.title')}
        </h1>
        <p className="text-muted-foreground text-sm">{t('ops.subtitle')}</p>
      </header>

      {loading ? (
        <div className="motion-skeleton bg-muted h-64 rounded-xl" />
      ) : (
        <>
          <dl className="border-border bg-border grid grid-cols-2 gap-px overflow-hidden rounded-xl border sm:grid-cols-3 lg:grid-cols-6">
            {kpis.map((k) => (
              <div key={k.label} className="bg-card px-4 py-4">
                <dt className="text-muted-foreground text-sm">{k.label}</dt>
                <dd
                  className={cn(
                    'mt-1 font-mono text-2xl tabular-nums',
                    k.value > 0 && k.tone
                  )}
                >
                  {k.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
            <section className="border-border overflow-x-auto rounded-xl border">
              {open.length === 0 ? (
                <p className="text-muted-foreground p-6 text-sm">
                  {t('ops.nothingOpen')}
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-muted-foreground text-left text-xs">
                    <tr className="border-border border-b">
                      <th className="px-4 py-2.5 font-normal">
                        {t('ops.campaign')}
                      </th>
                      <th className="px-3 py-2.5 font-normal">
                        {t('list.colHealth')}
                      </th>
                      <th className="px-3 py-2.5 font-normal">
                        {t('ops.issues')}
                      </th>
                      <th className="px-3 py-2.5 font-normal">
                        {t('ops.launch')}
                      </th>
                      <th className="min-w-32 px-4 py-2.5 font-normal">
                        {t('list.colProgress')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {open.map(({ c, h }) => (
                      <tr
                        key={c.id}
                        className="motion-fade border-border border-b align-top last:border-0"
                      >
                        <td className="px-4 py-3">
                          <Link
                            href={`/campaigns/${c.id}`}
                            className="font-medium hover:underline"
                          >
                            {c.name}
                          </Link>
                          <div className="text-muted-foreground text-xs">
                            {[
                              c.client_name,
                              team.departmentName(c.department_id),
                              team.nameOf(c.owner_id),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <HealthBadge level={h.level} />
                        </td>
                        <td className="px-3 py-3">
                          {h.reasons.length === 0 ? (
                            <span className="text-muted-foreground">–</span>
                          ) : (
                            <ul className="grid gap-0.5">
                              {h.reasons.map((r) => (
                                <li key={r} className="text-sm">
                                  {t(`reason.${r}`, {
                                    count: reasonCount(h, r),
                                    days: h.launchInDays ?? 0,
                                  })}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                          {formatDay(c.launch_date)}
                        </td>
                        <td className="px-4 py-3">
                          <ProgressBar value={h.progress} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="border-border h-fit rounded-xl border">
              <h2 className="border-border border-b px-4 py-3 font-medium">
                {t('ops.byTeam')}
              </h2>
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-left text-xs">
                  <tr>
                    <th className="px-4 py-2 font-normal">{t('ops.team')}</th>
                    <th className="px-2 py-2 text-right font-normal">
                      {t('ops.open')}
                    </th>
                    <th className="px-2 py-2 text-right font-normal">
                      {t('ops.overdue')}
                    </th>
                    <th className="px-4 py-2 text-right font-normal">
                      {t('ops.blocked')}
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {byTeam.map((r) => (
                    <tr key={r.name} className="border-border border-t">
                      <td className="px-4 py-2 font-sans">{r.name}</td>
                      <td className="px-2 py-2 text-right">{r.open}</td>
                      <td
                        className={cn(
                          'px-2 py-2 text-right',
                          r.overdue > 0 && 'text-destructive'
                        )}
                      >
                        {r.overdue}
                      </td>
                      <td
                        className={cn(
                          'px-4 py-2 text-right',
                          r.blocked > 0 && 'text-[var(--swatch-orange)]'
                        )}
                      >
                        {r.blocked}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-border text-muted-foreground border-t px-4 py-3 text-xs">
                {t('ops.visibilityHint')}
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
