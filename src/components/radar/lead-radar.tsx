'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ExternalLink, Plus, Search } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { todayISO } from '@/lib/campaigns/model';
import {
  LEAD_STATUSES,
  statusOfDeal,
  type LeadStatus,
  type StageLite,
} from '@/lib/api/v1/leads';
import { OPP_KINDS, type OppKind, type RadarSignal } from '@/lib/radar/feed';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  ChoiceSelect,
  DateField,
  formatLongDay,
} from '@/components/campaigns/controls';
import { useScreenAccess } from '@/hooks/use-screen-access';
import { BeeBirdPanel } from '@/components/beebird/beebird-panel';

interface Lead {
  key: string;
  company: string;
  score: number;
  level: 'hot' | 'warm' | 'watch';
  south: boolean;
  cities: string[];
  states: string[];
  signals: RadarSignal[];
  contacts: Contacts | null;
  latest: string | null;
  in_news: boolean;
  follow_up: string | null;
  kind: OppKind | null;
  org: string | null;
  starts_on: string | null;
  ends_on: string | null;
  added_by: string | null;
}
interface Deal {
  id: string;
  external_ref: string;
  stage_id: string;
  pipeline_id: string;
  status: string | null;
  value: number | null;
  notes: string | null;
  assigned_to: string | null;
}
interface Person {
  id: string | number;
  name?: string;
  title?: string;
  linkedin?: string | null;
  emails?: { email: string }[];
  revealed?: { emails?: { email: string }[]; phones?: { number: string }[] };
}
interface Contacts {
  company?: { website?: string; phone?: string; linkedin?: string };
  people?: Person[];
  general?: string[];
  site?: { emails?: string[]; phones?: string[] };
}
interface Profile {
  id: string;
  full_name: string | null;
  email: string;
}

const LEVEL_TONE = {
  hot: 'bg-signal text-signal-foreground',
  warm: 'bg-swatch-orange/15 text-swatch-orange',
  watch: 'bg-muted text-muted-foreground',
} as const;

export function LeadRadar() {
  const t = useTranslations('LeadRadar');
  const { account, profile } = useAuth();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [deals, setDeals] = useState<Record<string, Deal>>({});
  const [stages, setStages] = useState<Record<string, StageLite[]>>({});
  const [people, setPeople] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'open' | 'mine' | 'due' | 'all'>('open');
  const [view, setView] = useState<'leads' | 'opps'>('leads');
  const [adding, setAdding] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!account?.id) return;
    const db = createClient();
    const [l, d, p] = await Promise.all([
      db
        .from('radar_leads')
        .select(
          'key, company, score, level, south, cities, states, signals, contacts, latest, in_news, follow_up, kind, org, starts_on, ends_on, added_by'
        )
        .eq('account_id', account.id)
        .order('score', { ascending: false })
        .limit(1000),
      db
        .from('deals')
        .select(
          'id, external_ref, stage_id, pipeline_id, status, value, notes, assigned_to'
        )
        .eq('account_id', account.id)
        .not('external_ref', 'is', null),
      db.from('profiles').select('id, full_name, email').order('full_name'),
    ]);
    if (l.error) toast.error(t('loadFailed'));
    const byRef = Object.fromEntries(
      ((d.data ?? []) as Deal[]).map((x) => [x.external_ref, x])
    );
    const pipelineIds = [
      ...new Set(Object.values(byRef).map((x) => x.pipeline_id)),
    ];
    const s = pipelineIds.length
      ? await db
          .from('pipeline_stages')
          .select('id, name, position, pipeline_id')
          .in('pipeline_id', pipelineIds)
      : { data: [] };
    const byPipeline: Record<string, StageLite[]> = {};
    for (const row of (s.data ?? []) as (StageLite & { pipeline_id: string })[])
      (byPipeline[row.pipeline_id] ??= []).push(row);
    setLeads((l.data ?? []) as Lead[]);
    setDeals(byRef);
    setStages(byPipeline);
    setPeople((p.data ?? []) as Profile[]);
    setLoading(false);
  }, [account?.id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const today = todayISO();
  const statusOf = useCallback(
    (key: string): LeadStatus => {
      const d = deals[key];
      return d ? statusOfDeal(stages[d.pipeline_id] ?? [], d) : 'new';
    },
    [deals, stages]
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return leads.filter((l) => {
      if (!!l.kind !== (view === 'opps')) return false;
      const d = deals[l.key];
      const status = statusOf(l.key);
      // dropped out of the news and nobody worked it: gone
      if (!l.in_news && !d && !l.follow_up) return false;
      if (
        needle &&
        !`${l.company} ${l.org ?? ''} ${l.cities.join(' ')} ${l.states.join(' ')}`
          .toLowerCase()
          .includes(needle)
      )
        return false;
      if (show === 'open') return status !== 'won' && status !== 'nofit';
      if (show === 'mine') return !!d && d.assigned_to === profile?.id;
      if (show === 'due') return !!l.follow_up && l.follow_up <= today;
      return true;
    });
  }, [leads, deals, q, show, view, statusOf, profile?.id, today]);

  const counts = useMemo(
    () => ({
      hot: leads.filter((l) => l.in_news && l.level === 'hot').length,
      due: leads.filter((l) => l.follow_up && l.follow_up <= today).length,
    }),
    [leads, today]
  );

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-medium tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground text-sm">
            {t('subtitle', { hot: counts.hot, due: counts.due })}
          </p>
        </div>
        <DigestSwitch />
      </header>

      <div
        role="tablist"
        aria-label={t('title')}
        className="flex gap-4 border-b text-sm"
      >
        {(['leads', 'opps'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={view === k}
            onClick={() => {
              setView(k);
              setOpenKey(null);
            }}
            className={cn(
              '-mb-px border-b-2 px-1 pb-2 transition-colors',
              view === k
                ? 'border-foreground text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent'
            )}
          >
            {t(`view.${k}`)}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="pl-9"
          />
        </div>
        <div
          role="group"
          aria-label={t('show')}
          className="bg-muted flex rounded-lg p-1 text-sm"
        >
          {(['open', 'mine', 'due', 'all'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={show === k}
              onClick={() => setShow(k)}
              className={cn(
                'rounded-md px-3 py-1.5 transition-colors',
                show === k
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(`filter.${k}`)}
            </button>
          ))}
        </div>
        {view === 'opps' && (
          <Button
            variant="outline"
            onClick={() => setAdding((v) => !v)}
            aria-expanded={adding}
          >
            <Plus className="h-4 w-4" />
            {t('opp.add')}
          </Button>
        )}
      </div>

      {view === 'opps' && adding && (
        <AddOpportunity
          onAdded={async () => {
            setAdding(false);
            await load();
          }}
        />
      )}

      {loading ? (
        <p className="text-muted-foreground text-sm">{t('loading')}</p>
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
          {leads.length === 0 ? t('emptyNoSync') : t('empty')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border">
          {shown.map((l) => {
            const d = deals[l.key];
            const owner = people.find((p) => p.id === d?.assigned_to);
            const due = l.follow_up && l.follow_up <= today;
            const open = openKey === l.key;
            return (
              <li key={l.key}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenKey(open ? null : l.key)}
                  className="hover:bg-muted/50 flex w-full flex-col gap-1 px-4 py-3 text-left sm:flex-row sm:items-center sm:gap-4"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{l.company}</span>
                      {l.kind ? (
                        <span className="bg-muted text-muted-foreground rounded px-1.5 text-[11px]">
                          {t(`kind.${l.kind}`)}
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'rounded px-1.5 text-[11px]',
                            LEVEL_TONE[l.level]
                          )}
                        >
                          {t(`level.${l.level}`)}
                        </span>
                      )}
                      {!l.in_news && (
                        <span className="text-muted-foreground text-[11px]">
                          {t('quiet')}
                        </span>
                      )}
                    </span>
                    <span className="text-muted-foreground truncate text-xs">
                      {l.kind
                        ? [
                            l.org,
                            l.starts_on && formatLongDay(l.starts_on),
                            l.added_by &&
                              t('opp.addedBy', {
                                name: l.added_by.replace(/\s*<.*>$/, ''),
                              }),
                          ]
                            .filter(Boolean)
                            .join(' · ') || l.signals[0]?.title
                        : (l.signals[0]?.title ?? '')}
                    </span>
                  </span>
                  <span className="text-muted-foreground flex shrink-0 items-center gap-3 text-xs">
                    {[...l.cities, ...l.states].slice(0, 2).join(', ')}
                    <span className="text-foreground">
                      {t(`status.${statusOf(l.key)}`)}
                    </span>
                    {owner && <span>{owner.full_name || owner.email}</span>}
                    {l.follow_up && (
                      <span
                        className={cn(
                          due &&
                            'bg-signal text-signal-foreground rounded px-1.5'
                        )}
                      >
                        {formatLongDay(l.follow_up)}
                      </span>
                    )}
                  </span>
                </button>
                {open && (
                  <LeadPanel
                    lead={l}
                    deal={d}
                    status={statusOf(l.key)}
                    people={people}
                    onSaved={load}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function LeadPanel({
  lead,
  deal,
  status: initialStatus,
  people,
  onSaved,
}: {
  lead: Lead;
  deal: Deal | undefined;
  status: LeadStatus;
  people: Profile[];
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations('LeadRadar');
  const [status, setStatus] = useState<LeadStatus>(initialStatus);
  const [owner, setOwner] = useState(deal?.assigned_to ?? '');
  const [value, setValue] = useState(deal?.value ? String(deal.value) : '');
  const [notes, setNotes] = useState(deal?.notes ?? '');
  const [followUp, setFollowUp] = useState(lead.follow_up ?? '');
  const [saving, setSaving] = useState(false);
  const [contacts, setContacts] = useState(lead.contacts);
  const [looking, setLooking] = useState<string | null>(null);
  const { allowed } = useScreenAccess();
  const canBeeBird = !allowed || allowed.has('beebird');

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/radar/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        key: lead.key,
        status,
        assignedTo: owner || null,
        value: value === '' ? undefined : value,
        notes,
        followUp: followUp || null,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      toast.error(
        body?.error && !/^[a-z_]+$/.test(body.error)
          ? body.error
          : t('saveFailed')
      );
      return;
    }
    toast.success(t('saved'));
    await onSaved();
  };

  const lookup = async (reveal?: string | number) => {
    setLooking(reveal != null ? String(reveal) : 'company');
    const res = await fetch('/api/radar/contacts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: lead.key, reveal }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setLooking(null);
    if (!res?.ok || !body?.ok) {
      toast.error(
        body?.error === 'not_configured'
          ? t('contacts.notConfigured')
          : body?.message || t('contacts.failed')
      );
      return;
    }
    setContacts(body.contacts);
  };

  const site = contacts?.company;
  const emails = [
    ...new Set([
      ...(contacts?.general ?? []),
      ...(contacts?.site?.emails ?? []),
    ]),
  ];
  const phones = [
    ...new Set(
      [site?.phone, ...(contacts?.site?.phones ?? [])].filter(Boolean)
    ),
  ] as string[];

  return (
    <div className="bg-muted/30 grid gap-6 border-t px-4 py-4 lg:grid-cols-2">
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">{t('work')}</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            {t('fields.status')}
            <ChoiceSelect
              value={status}
              onChange={(v) => setStatus(v as LeadStatus)}
              choices={LEAD_STATUSES.map((s) => ({
                value: s,
                label: t(`status.${s}`),
              }))}
              ariaLabel={t('fields.status')}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            {t('fields.owner')}
            <ChoiceSelect
              value={owner}
              onChange={setOwner}
              emptyLabel={t('nobody')}
              choices={people.map((p) => ({
                value: p.id,
                label: p.full_name || p.email,
              }))}
              ariaLabel={t('fields.owner')}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            {t('fields.value')}
            <Input
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
              placeholder="0"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            {t('fields.followUp')}
            <DateField
              value={followUp}
              onChange={setFollowUp}
              ariaLabel={t('fields.followUp')}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs">
          {t('fields.notes')}
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            maxLength={4000}
          />
        </label>
        <div className="flex items-center gap-3">
          <Button onClick={save} disabled={saving}>
            {saving ? t('saving') : t('save')}
          </Button>
          {deal && (
            <Link
              href={`/pipelines?deal=${deal.id}`}
              className="text-primary text-sm hover:underline"
            >
              {t('openDeal')}
            </Link>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">
          {lead.kind ? t('opp.sources') : t('news')}
        </h2>
        <ul className="flex flex-col gap-2 text-sm">
          {lead.signals.map((s, i) => (
            <li key={i} className="flex flex-col">
              <span className="text-muted-foreground text-xs">
                {s.label}
                {s.source ? ` · ${s.source}` : ''}
                {s.date ? ` · ${formatLongDay(s.date.slice(0, 10))}` : ''}
              </span>
              {s.link ? (
                <a
                  href={s.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  {s.title}
                </a>
              ) : (
                <span>{s.title}</span>
              )}
            </li>
          ))}
        </ul>

        {lead.added_by && (
          <RemoveOpportunity leadKey={lead.key} onRemoved={onSaved} />
        )}

        {!lead.kind && (
          <>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium">{t('contacts.title')}</h2>
              <Button
                size="sm"
                variant="outline"
                onClick={() => lookup()}
                disabled={looking !== null}
              >
                {looking === 'company'
                  ? t('contacts.looking')
                  : contacts
                    ? t('contacts.refresh')
                    : t('contacts.find')}
              </Button>
            </div>
            {!contacts ? (
              <p className="text-muted-foreground text-xs">
                {t('contacts.none')}
              </p>
            ) : (
              <div className="flex flex-col gap-2 text-sm">
                {site?.website && (
                  <a
                    href={site.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary inline-flex items-center gap-1 hover:underline"
                  >
                    {site.website.replace(/^https?:\/\//, '')}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {(emails.length > 0 || phones.length > 0) && (
                  <p className="text-xs">
                    {[...emails, ...phones].join(' · ')}
                  </p>
                )}
                <ul className="flex flex-col gap-1.5">
                  {(contacts.people ?? []).slice(0, 12).map((p) => {
                    const mail =
                      p.revealed?.emails?.[0]?.email ?? p.emails?.[0]?.email;
                    return (
                      <li
                        key={String(p.id)}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="min-w-0">
                          <span className="block truncate">
                            {p.name || t('contacts.unnamed')}
                          </span>
                          <span className="text-muted-foreground block truncate text-xs">
                            {[p.title, mail].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {!mail && !p.revealed && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => lookup(p.id)}
                            disabled={looking !== null}
                          >
                            {looking === String(p.id)
                              ? t('contacts.looking')
                              : t('contacts.getEmail')}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      {canBeeBird && !lead.kind && (
        <section className="flex flex-col gap-3 lg:col-span-2">
          <h2 className="text-sm font-medium">BeeBird</h2>
          <BeeBirdPanel leadKey={lead.key} />
        </section>
      )}
    </div>
  );
}

function DigestSwitch() {
  const t = useTranslations('LeadRadar');
  const [state, setState] = useState<{ on: boolean; outlook: boolean } | null>(
    null
  );
  useEffect(() => {
    let live = true;
    fetch('/api/radar/digest')
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => live && b && setState(b))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!state) return null;
  const flip = async () => {
    const on = !state.on;
    setState({ ...state, on });
    const res = await fetch('/api/radar/digest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on }),
    }).catch(() => null);
    if (!res?.ok) {
      setState({ ...state });
      toast.error(t('saveFailed'));
    }
  };
  return (
    <label className="text-muted-foreground flex items-center gap-2 text-xs">
      <input
        type="checkbox"
        checked={state.on}
        onChange={flip}
        className="accent-foreground h-4 w-4"
      />
      <span>
        {t('digest.label')}
        <span className="block">
          {state.outlook ? t('digest.outlook') : t('digest.bell')}
        </span>
      </span>
    </label>
  );
}

function AddOpportunity({ onAdded }: { onAdded: () => Promise<void> }) {
  const t = useTranslations('LeadRadar');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<OppKind>('brief');
  const [org, setOrg] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await fetch('/api/radar/opportunity', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url,
        title,
        kind,
        org,
        startsOn: startsOn || null,
      }),
    }).catch(() => null);
    setSaving(false);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      const key = ['bad_url', 'bad_title', 'exists', 'bad_date'].includes(
        body?.error
      )
        ? body.error
        : 'failed';
      toast.error(t(`opp.error.${key}`));
      return;
    }
    toast.success(t('opp.added'));
    await onAdded();
  };
  return (
    <form
      onSubmit={save}
      className="bg-muted/30 grid gap-3 rounded-xl border p-4 sm:grid-cols-2"
    >
      <label className="flex flex-col gap-1 text-xs sm:col-span-2">
        {t('opp.url')}
        <Input
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs sm:col-span-2">
        {t('opp.title')}
        <Input
          required
          minLength={4}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t('opp.kind')}
        <ChoiceSelect
          value={kind}
          onChange={(v) => setKind(v as OppKind)}
          choices={OPP_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
          ariaLabel={t('opp.kind')}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t('opp.org')}
        <Input
          maxLength={200}
          value={org}
          onChange={(e) => setOrg(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t('opp.date')}
        <DateField
          value={startsOn}
          onChange={setStartsOn}
          ariaLabel={t('opp.date')}
        />
      </label>
      <div className="flex items-end">
        <Button type="submit" disabled={saving}>
          {saving ? t('saving') : t('opp.save')}
        </Button>
      </div>
    </form>
  );
}

function RemoveOpportunity({
  leadKey,
  onRemoved,
}: {
  leadKey: string;
  onRemoved: () => Promise<void>;
}) {
  const t = useTranslations('LeadRadar');
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!window.confirm(t('opp.removeConfirm'))) return;
    setBusy(true);
    const res = await fetch(
      `/api/radar/opportunity?key=${encodeURIComponent(leadKey)}`,
      { method: 'DELETE' }
    ).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast.error(t('opp.error.failed'));
      return;
    }
    await onRemoved();
  };
  return (
    <Button
      size="sm"
      variant="ghost"
      className="self-start"
      onClick={remove}
      disabled={busy}
    >
      {t('opp.remove')}
    </Button>
  );
}
