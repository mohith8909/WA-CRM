'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowLeft, Handshake, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import {
  CAMPAIGN_STATUSES,
  campaignHealth,
  resultRates,
  sumResults,
  todayISO,
  type CampaignStatus,
} from '@/lib/campaigns/model';
import { useCampaigns, useTeam } from '@/lib/campaigns/data';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { CampaignForm } from './campaign-form';
import { TasksPanel } from './tasks-panel';
import { ChannelsPanel } from './channels-panel';
import { CreativesPanel } from './creatives-panel';
import {
  HealthBadge,
  ProgressBar,
  formatDay,
  formatMoney,
  formatNumber,
} from './bits';
import { ChoiceSelect } from './controls';

const TABS = ['overview', 'tasks', 'ads', 'creatives'] as const;
type Tab = (typeof TABS)[number];

export function CampaignDetail({ id }: { id: string }) {
  const t = useTranslations('Campaigns');
  const tLinks = useTranslations('Links');
  const router = useRouter();
  const { accountId, isOwner, isAdmin } = useAuth();
  const canEdit = useCan('send-messages');
  const canDelete = isOwner || isAdmin;
  const { campaigns, loading, reload, supabase, ops } = useCampaigns({ id });
  const team = useTeam();
  const [tab, setTab] = useState<Tab>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);

  const c = campaigns[0];

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.replace('#', '') as Tab;
      if (TABS.includes(h)) setTab(h);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);
  useEffect(() => {
    if (!c?.contact_id) return setConversationId(null);
    void supabase
      .from('conversations')
      .select('id')
      .eq('contact_id', c.contact_id)
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setConversationId((data?.id as string) ?? null));
  }, [c?.contact_id, supabase]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1400px] p-6">
        <div className="motion-skeleton bg-muted h-64 rounded-xl" />
      </div>
    );
  }
  if (!c || !accountId) {
    return (
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 p-6">
        <Link
          href="/campaigns"
          className="touch-target text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        >
          <ArrowLeft className="size-4" />
          {t('detail.back')}
        </Link>
        <p className="text-muted-foreground text-sm">{t('detail.notFound')}</p>
      </div>
    );
  }

  const today = todayISO();
  const health = campaignHealth(c, today);
  const totals = sumResults(
    c.campaign_channels.flatMap((h) => h.channel_results ?? [])
  );
  const rates = resultRates(totals);
  const approved = c.campaign_creatives.filter(
    (x) => x.status === 'approved' || x.status === 'delivered'
  ).length;

  async function setStatus(status: CampaignStatus) {
    const { error } = await supabase
      .from('campaigns')
      .update({ status })
      .eq('id', c.id);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    void reload();
  }
  async function remove() {
    const { error } = await supabase.from('campaigns').delete().eq('id', c.id);
    if (error)
      return toast.error(t('common.saveFailed', { message: error.message }));
    toast.success(t('common.deleted'));
    router.push('/campaigns');
  }

  const people = Array.from(
    new Set(
      [
        c.owner_id,
        ...c.campaign_tasks.map((x) => x.assignee_id),
        ...c.campaign_creatives.map((x) => x.assignee_id),
        ...c.campaign_channels.map((x) => x.owner_id),
      ].filter((x): x is string => !!x)
    )
  );

  const changeTab = (v: string) => {
    setTab(v as Tab);
    history.replaceState(null, '', `#${v}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6">
      <div className="flex flex-col gap-3">
        <Link
          href="/campaigns"
          className="touch-target text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1.5 text-sm"
        >
          <ArrowLeft className="size-4" />
          {t('detail.back')}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-medium tracking-tight">{c.name}</h1>
            <p className="text-muted-foreground text-sm">
              {[
                c.client_name,
                team.departmentName(c.department_id),
                team.nameOf(c.owner_id),
                c.launch_date
                  ? `${t('form.launchDate')} ${formatDay(c.launch_date)}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <HealthBadge level={health.level} className="mr-2" />
            <ChoiceSelect
              ariaLabel={t('form.status')}
              size="sm"
              className="w-40"
              value={c.status}
              disabled={!canEdit}
              choices={CAMPAIGN_STATUSES.map((s) => ({
                value: s,
                label: t(`status.${s}`),
              }))}
              onChange={(v) => void setStatus(v as CampaignStatus)}
            />
            {c.deal_id ? (
              <Button variant="outline" size="sm" onClick={() => router.push(`/pipelines?deal=${c.deal_id}`)}>
                <Handshake className="size-4" />
                {tLinks('openDeal')}
              </Button>
            ) : null}
            {conversationId ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push(`/inbox?c=${conversationId}`)}
              >
                <MessageSquare className="size-4" />
                {t('detail.openChat')}
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
              >
                <Pencil className="size-4" />
                {t('common.edit')}
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('common.delete')}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Tabs value={tab} onValueChange={changeTab}>
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList>
            <TabsTrigger value="overview">
              {t('detail.tabOverview')}
            </TabsTrigger>
            <TabsTrigger value="tasks">
              {t('detail.tabTasks')}
              <span className="text-muted-foreground ml-1 font-mono text-xs">
                {c.campaign_tasks.length - health.tasksDone}
              </span>
            </TabsTrigger>
            <TabsTrigger value="ads">{t('detail.tabAds')}</TabsTrigger>
            <TabsTrigger value="creatives">
              {t('detail.tabCreatives')}
              <span className="text-muted-foreground ml-1 font-mono text-xs">
                {c.campaign_creatives.length}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="flex flex-col gap-4 lg:col-span-2">
              <dl className="border-border bg-border grid grid-cols-2 gap-px overflow-hidden rounded-xl border sm:grid-cols-4">
                {[
                  [
                    t('detail.kpiLeads'),
                    totals.reports ? formatNumber(totals.leads) : '–',
                  ],
                  [
                    t('detail.kpiQuality'),
                    totals.reports ? formatNumber(totals.qualityLeads) : '–',
                  ],
                  [
                    t('detail.kpiCpl'),
                    rates.cpl === null
                      ? '–'
                      : formatMoney(rates.cpl, c.currency),
                  ],
                  [
                    t('detail.kpiCreatives'),
                    `${approved}/${c.campaign_creatives.length}`,
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="bg-card px-4 py-4">
                    <dt className="text-muted-foreground text-sm">{label}</dt>
                    <dd className="mt-1 font-mono text-2xl tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <section className="border-border rounded-xl border p-4">
                <h2 className="mb-2 font-medium">{t('detail.brief')}</h2>
                {c.brief ? (
                  <p className="text-sm leading-relaxed whitespace-pre-line">
                    {c.brief}
                  </p>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    {t('detail.noBrief')}
                  </p>
                )}
              </section>
            </div>
            <div className="flex flex-col gap-4">
              <section className="border-border rounded-xl border p-4">
                <h2 className="mb-3 font-medium">
                  {t('detail.needsAttention')}
                </h2>
                {health.reasons.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {t('detail.allClear')}
                  </p>
                ) : (
                  <ul className="grid gap-1.5 text-sm">
                    {health.reasons.map((r) => (
                      <li key={r} className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="size-1.5 rounded-full bg-[var(--swatch-orange)]"
                        />
                        {t(`reason.${r}`, {
                          count: {
                            overdueTasks: health.overdueTasks,
                            blockedTasks: health.blockedTasks,
                            overdueCreatives: health.overdueCreatives,
                            changesRequested: health.creativesChangesRequested,
                            awaitingClient: health.creativesAwaitingClient,
                            staleResults: health.staleChannels,
                            launchSoon: 0,
                            launchPassed: 0,
                          }[r],
                          days: health.launchInDays ?? 0,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="border-border rounded-xl border p-4">
                <h2 className="mb-3 font-medium">{t('detail.progress')}</h2>
                <ProgressBar value={health.progress} />
                <p className="text-muted-foreground mt-2 text-sm">
                  {t('detail.tasksDone', {
                    done: health.tasksDone,
                    total: health.tasksTotal,
                  })}
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">
                    {t('detail.budget')}
                  </dt>
                  <dd className="text-right font-mono tabular-nums">
                    {c.budget === null
                      ? '–'
                      : formatMoney(Number(c.budget), c.currency)}
                  </dd>
                  <dt className="text-muted-foreground">{t('detail.spent')}</dt>
                  <dd className="text-right font-mono tabular-nums">
                    {totals.reports
                      ? formatMoney(totals.spend, c.currency)
                      : '–'}
                  </dd>
                  <dt className="text-muted-foreground">
                    {t('detail.timeline')}
                  </dt>
                  <dd className="text-right tabular-nums">
                    {formatDay(c.start_date)} – {formatDay(c.end_date)}
                  </dd>
                </dl>
              </section>
              <section className="border-border rounded-xl border p-4">
                <h2 className="mb-2 font-medium">{t('detail.people')}</h2>
                <ul className="grid gap-1 text-sm">
                  {people.map((p) => (
                    <li key={p}>{team.nameOf(p) ?? '–'}</li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="tasks" className="mt-4">
          <TasksPanel
            supabase={supabase}
            ops={ops}
            accountId={accountId}
            campaignId={c.id}
            tasks={c.campaign_tasks}
            members={team.members}
            departments={team.departments}
            canEdit={canEdit}
            onCreated={() => void reload()}
          />
        </TabsContent>
        <TabsContent value="ads" className="mt-4">
          <ChannelsPanel
            supabase={supabase}
            ops={ops}
            accountId={accountId}
            campaignId={c.id}
            currency={c.currency}
            channels={c.campaign_channels}
            members={team.members}
            canEdit={canEdit}
            onChange={() => void reload()}
          />
        </TabsContent>
        <TabsContent value="creatives" className="mt-4">
          <CreativesPanel
            supabase={supabase}
            ops={ops}
            accountId={accountId}
            campaignId={c.id}
            creatives={c.campaign_creatives}
            members={team.members}
            canEdit={canEdit}
            onChange={() => void reload()}
          />
        </TabsContent>
      </Tabs>

      <CampaignForm
        open={editOpen}
        onOpenChange={setEditOpen}
        campaign={c}
        members={team.members}
        departments={team.departments}
        onSaved={() => void reload()}
      />
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('form.deleteConfirm')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void remove()}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
