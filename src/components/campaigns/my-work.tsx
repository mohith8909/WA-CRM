'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import {
  RESULTS_STALE_DAYS,
  addDays,
  isOverdue,
  todayISO,
} from '@/lib/campaigns/model';
import { useCampaigns } from '@/lib/campaigns/data';
import {
  CREATIVE_STATUS_TONE,
  CHANNEL_STATUS_TONE,
  StatusDot,
  TASK_STATUS_TONE,
  formatDay,
} from './bits';

export function MyWork() {
  const t = useTranslations('Campaigns');
  const { user } = useAuth();
  const { campaigns, loading, ops } = useCampaigns();
  const me = user?.id;
  const today = todayISO();
  const since = addDays(today, -RESULTS_STALE_DAYS);

  const tasks = campaigns
    .flatMap((c) =>
      c.campaign_tasks
        .filter((x) => x.assignee_id === me && x.status !== 'done')
        .map((x) => ({ x, c }))
    )
    .sort((a, b) =>
      (a.x.due_date ?? '9999').localeCompare(b.x.due_date ?? '9999')
    );
  const creatives = campaigns
    .flatMap((c) =>
      c.campaign_creatives
        .filter(
          (x) =>
            x.assignee_id === me &&
            x.status !== 'approved' &&
            x.status !== 'delivered'
        )
        .map((x) => ({ x, c }))
    )
    .sort((a, b) =>
      (a.x.due_date ?? '9999').localeCompare(b.x.due_date ?? '9999')
    );
  const channels = campaigns
    .flatMap((c) =>
      c.campaign_channels
        .filter(
          (x) =>
            x.owner_id === me && (x.status === 'live' || x.status === 'paused')
        )
        .map((x) => ({
          x,
          c,
          due: !(x.channel_results ?? []).some((r) => r.period_end >= since),
        }))
    )
    .sort((a, b) => Number(b.due) - Number(a.due));

  const markDone = (id: string) =>
    ops.update('campaign_tasks', id, { status: 'done' });

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-medium tracking-tight">
          {t('myWork.title')}
        </h1>
        <p className="text-muted-foreground text-sm">{t('myWork.subtitle')}</p>
      </header>

      {loading ? (
        <div className="motion-skeleton bg-muted h-48 rounded-xl" />
      ) : (
        <>
          <Section title={t('myWork.tasks')} count={tasks.length}>
            {tasks.length === 0 ? (
              <Empty text={t('myWork.noTasks')} />
            ) : (
              <ul className="border-border rounded-xl border px-3">
                {tasks.map(({ x, c }) => {
                  const late = isOverdue(x.due_date, false, today);
                  return (
                    <li
                      key={x.id}
                      className="motion-fade border-border flex items-center gap-3 border-b py-2.5 last:border-0"
                    >
                      <button
                        type="button"
                        aria-label={t('tasks.markDone')}
                        onClick={() => void markDone(x.id)}
                        role="checkbox"
                        aria-checked={false}
                        className="touch-target border-border hover:border-primary flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors"
                      >
                        <Check className="size-3.5 opacity-0 transition-opacity hover:opacity-60" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm sm:truncate">{x.title}</p>
                        <Link
                          href={`/campaigns/${c.id}#tasks`}
                          className="text-muted-foreground text-xs hover:underline"
                        >
                          {c.name}
                          {c.client_name ? ` · ${c.client_name}` : ''}
                        </Link>
                      </div>
                      <span className="hidden sm:inline-flex"><StatusDot tone={TASK_STATUS_TONE[x.status]}>
                        {t(`taskStatus.${x.status}`)}
                      </StatusDot></span>
                      <span
                        className={cn(
                          'w-16 shrink-0 text-right text-sm tabular-nums sm:w-20',
                          late ? 'text-destructive' : 'text-muted-foreground'
                        )}
                      >
                        {x.due_date ? formatDay(x.due_date) : '–'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title={t('myWork.creatives')} count={creatives.length}>
            {creatives.length === 0 ? (
              <Empty text={t('myWork.noCreatives')} />
            ) : (
              <ul className="border-border rounded-xl border px-3">
                {creatives.map(({ x, c }) => {
                  const late = isOverdue(x.due_date, false, today);
                  return (
                    <li
                      key={x.id}
                      className="motion-fade border-border flex items-center gap-3 border-b py-2.5 last:border-0"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/campaigns/${c.id}#creatives`}
                          className="truncate text-sm hover:underline"
                        >
                          {x.title}
                        </Link>
                        <p className="text-muted-foreground truncate text-xs">
                          {c.name}
                          {x.sizes.length ? ` · ${x.sizes.join(', ')}` : ''}
                        </p>
                      </div>
                      <span className="hidden sm:inline-flex"><StatusDot tone={CREATIVE_STATUS_TONE[x.status]}>
                        {t(`creativeStatus.${x.status}`)}
                      </StatusDot></span>
                      <span
                        className={cn(
                          'w-16 shrink-0 text-right text-sm tabular-nums sm:w-20',
                          late ? 'text-destructive' : 'text-muted-foreground'
                        )}
                      >
                        {x.due_date ? formatDay(x.due_date) : '–'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title={t('myWork.channels')} count={channels.length}>
            {channels.length === 0 ? (
              <Empty text={t('myWork.noChannels')} />
            ) : (
              <ul className="border-border rounded-xl border px-3">
                {channels.map(({ x, c, due }) => (
                  <li
                    key={x.id}
                    className="motion-fade border-border flex items-center gap-3 border-b py-2.5 last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/campaigns/${c.id}#ads`}
                        className="text-sm hover:underline"
                      >
                        {t(`platform.${x.platform}`)}
                        {x.label ? ` · ${x.label}` : ''}
                      </Link>
                      <p className="text-muted-foreground truncate text-xs">
                        {c.name}
                      </p>
                    </div>
                    <span className="hidden sm:inline-flex"><StatusDot tone={CHANNEL_STATUS_TONE[x.status]}>
                      {t(`channelStatus.${x.status}`)}
                    </StatusDot></span>
                    <Link
                      href={`/campaigns/${c.id}#ads`}
                      className={cn(
                        'w-28 text-right text-sm',
                        due
                          ? 'text-status-warning hover:underline'
                          : 'text-muted-foreground'
                      )}
                    >
                      {due ? t('myWork.reportDue') : t('myWork.upToDate')}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline gap-2 font-medium">
        {title}
        <span className="text-muted-foreground font-mono text-sm">{count}</span>
      </h2>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="border-border text-muted-foreground rounded-xl border border-dashed px-4 py-6 text-center text-sm">
      {text}
    </p>
  );
}
