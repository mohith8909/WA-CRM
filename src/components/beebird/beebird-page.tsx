'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Trash2, Upload } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import type { BeeRecord } from '@/lib/beebird/types';
import { Button, buttonVariants } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BeeBirdPanel } from './beebird-panel';

interface Setup {
  ai: {
    label: string;
    model: string;
    ready: boolean;
    reason: string;
    usedToday: number;
    limit: number;
  };
  outlook: {
    connected: boolean;
    account?: string;
    problem: string;
    setup: { ready: boolean; reason: string };
  };
  playbook: Record<string, string>;
  paused: boolean;
  files: { id: string; name: string; size: number; by: string }[];
  sending: {
    sentToday: number;
    cap: number;
    officeHours: boolean;
    checks: boolean;
  };
}

const PLAYBOOK = ['services', 'proof', 'ideal', 'voice', 'signoff'] as const;
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.docx,.pptx,.xlsx';

export function BeeBirdPage() {
  const t = useTranslations('BeeBird');
  const { account } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const openKey = params.get('key');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [leads, setLeads] = useState<BeeRecord[]>([]);
  // back from connecting Outlook: open on Setup
  const [tab, setTab] = useState<'leads' | 'setup'>(
    params.get('outlook') ? 'setup' : 'leads'
  );
  const accountId = account?.id;

  const loadSetup = useCallback(async () => {
    const body = await fetch('/api/beebird/setup')
      .then((r) => r.json())
      .catch(() => null);
    if (body?.ok) setSetup(body);
  }, []);
  const loadLeads = useCallback(async () => {
    if (!accountId) return;
    const { data } = await createClient()
      .from('beebird_leads')
      .select('record')
      .eq('account_id', accountId)
      .order('updated_at', { ascending: false })
      .limit(300);
    setLeads((data ?? []).map((r) => r.record as BeeRecord));
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the server; state is set after the fetch
    void loadSetup();
    void loadLeads();
  }, [loadSetup, loadLeads]);

  // back from Microsoft: say how connecting Outlook went
  const outlook = params.get('outlook');
  useEffect(() => {
    if (!outlook) return;
    if (outlook === 'connected') toast.success(t('outlook.result.connected'));
    else
      toast.error(
        t(
          `outlook.result.${['cancelled', 'expired', 'not_you', 'consent', 'setup'].includes(outlook) ? outlook : 'microsoft'}`
        )
      );
    router.replace('/beebird');
  }, [outlook, router, t]);

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    return res?.json().catch(() => null);
  };

  const needsYou = leads.filter(
    (r) =>
      r.stage === 'review' ||
      r.stage === 'error' ||
      (r.reply && !r.reply.handled)
  );

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-medium tracking-tight">{t('title')}</h1>
        <p className="text-muted-foreground text-sm">{t('subtitle')}</p>
      </header>

      {setup &&
        (!setup.outlook.connected || !setup.ai.ready || setup.paused) && (
          <p className="border-swatch-orange/40 bg-swatch-orange/10 rounded-lg border p-3 text-sm">
            {setup.paused
              ? t('pausedBanner')
              : !setup.outlook.connected
                ? t('outlook.notConnected')
                : setup.ai.reason}
          </p>
        )}

      <div
        role="tablist"
        className="bg-muted flex self-start rounded-lg p-1 text-sm"
      >
        {(['leads', 'setup'] as const).map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              'rounded-md px-3 py-1.5',
              tab === k
                ? 'bg-background shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t(`tabs.${k}`, { n: needsYou.length })}
          </button>
        ))}
      </div>

      {tab === 'leads' ? (
        <section className="flex flex-col gap-3">
          {leads.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
              {t('empty')}{' '}
              <Link href="/lead-radar" className="text-primary hover:underline">
                {t('openRadar')}
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col divide-y rounded-xl border">
              {leads.map((r) => {
                const open = openKey === r.key;
                return (
                  <li key={r.key}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        router.replace(
                          open
                            ? '/beebird'
                            : `/beebird?key=${encodeURIComponent(r.key)}`,
                          { scroll: false }
                        )
                      }
                      className="hover:bg-muted/50 flex w-full items-center gap-3 px-4 py-3 text-left"
                    >
                      <span className="flex-1 font-medium">{r.company}</span>
                      {r.reply && !r.reply.handled && (
                        <span className="bg-signal text-signal-foreground rounded px-1.5 text-[11px]">
                          {t(`reply.${r.reply.kind}`)}
                        </span>
                      )}
                      <span className="text-muted-foreground text-xs">
                        {t(`stage.${r.stage}`)}
                      </span>
                      <span className="text-muted-foreground hidden text-xs sm:inline">
                        {r.ownerName || r.owner}
                      </span>
                    </button>
                    {open && (
                      <div className="bg-muted/30 border-t px-4 py-4">
                        <BeeBirdPanel leadKey={r.key} files={setup?.files} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : setup ? (
        <SetupTab setup={setup} setSetup={setSetup} post={post} />
      ) : (
        <p className="text-muted-foreground text-sm">{t('loading')}</p>
      )}
    </div>
  );
}

function SetupTab({
  setup,
  setSetup,
  post,
}: {
  setup: Setup;
  setSetup: (s: Setup) => void;
  post: (url: string, body: unknown) => Promise<Record<string, unknown> | null>;
}) {
  const t = useTranslations('BeeBird');
  const [playbook, setPlaybook] = useState(setup.playbook);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = useMemo(
    () =>
      PLAYBOOK.some((k) => (playbook[k] ?? '') !== (setup.playbook[k] ?? '')),
    [playbook, setup.playbook]
  );

  const run = async (what: string, url: string, body: unknown, ok: string) => {
    setBusy(what);
    const out = await post(url, body);
    setBusy(null);
    if (!out?.ok) {
      toast.error(
        (out?.message as string) ||
          t(`errors.${out?.error === 'reconnect' ? 'reconnect' : 'failed'}`)
      );
      return null;
    }
    if (out.ai) setSetup(out as unknown as Setup);
    toast.success(ok);
    return out;
  };

  const upload = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    setBusy('upload');
    const out = await fetch('/api/beebird/files', {
      method: 'POST',
      body: form,
    })
      .then((r) => r.json())
      .catch(() => null);
    setBusy(null);
    if (!out?.ok)
      return toast.error(
        t(`files.errors.${out?.error ?? 'failed'}`, {
          company: out?.company ?? '',
        })
      );
    setSetup({ ...setup, files: out.files });
  };
  const remove = async (id: string) => {
    const out = await fetch(`/api/beebird/files?id=${id}`, { method: 'DELETE' })
      .then((r) => r.json())
      .catch(() => null);
    if (!out?.ok)
      return toast.error(
        t(`files.errors.${out?.error ?? 'failed'}`, {
          company: out?.company ?? '',
        })
      );
    setSetup({ ...setup, files: out.files });
  };

  const o = setup.outlook;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="flex flex-col gap-2 rounded-xl border p-4">
        <h2 className="font-medium">{t('outlook.title')}</h2>
        <p className="text-muted-foreground text-sm">
          {!o.setup.ready
            ? o.setup.reason
            : o.connected
              ? t('outlook.connectedAs', { account: o.account ?? '' })
              : t('outlook.explain')}
        </p>
        {o.problem && <p className="text-destructive text-sm">{o.problem}</p>}
        <div className="flex flex-wrap gap-2">
          {o.setup.ready && (
            <a href="/api/beebird/outlook" className={buttonVariants()}>
              {o.connected ? t('outlook.reconnect') : t('outlook.connect')}
            </a>
          )}
          {o.connected && (
            <>
              <Button
                variant="outline"
                disabled={busy !== null}
                onClick={() =>
                  run(
                    'test',
                    '/api/beebird/outlook',
                    { action: 'test' },
                    t('outlook.testSent')
                  )
                }
              >
                {t('outlook.test')}
              </Button>
              <Button
                variant="ghost"
                disabled={busy !== null}
                onClick={async () => {
                  const out = await run(
                    'disconnect',
                    '/api/beebird/outlook',
                    { action: 'disconnect' },
                    t('outlook.disconnected')
                  );
                  if (out)
                    setSetup({
                      ...setup,
                      outlook: { ...setup.outlook, ...(out.outlook as object) },
                    });
                }}
              >
                {t('outlook.disconnect')}
              </Button>
            </>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-xl border p-4">
        <h2 className="font-medium">{t('sending.title')}</h2>
        <p className="text-muted-foreground text-sm">
          {t('sending.ai', {
            label: setup.ai.label,
            model: setup.ai.model,
            used: setup.ai.usedToday,
            limit: setup.ai.limit,
          })}
        </p>
        <p className="text-muted-foreground text-sm">
          {t('sending.today', {
            sent: setup.sending.sentToday,
            cap: setup.sending.cap,
          })}{' '}
          ·{' '}
          {setup.sending.officeHours
            ? t('sending.inHours')
            : t('sending.outOfHours')}
        </p>
        {!setup.sending.checks && (
          <p className="text-swatch-orange text-sm">{t('sending.noChecks')}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy !== null || !setup.ai.ready}
            onClick={() =>
              run(
                'ai',
                '/api/beebird/setup',
                { action: 'aiTest' },
                t('sending.aiWorks')
              )
            }
          >
            {t('sending.testAi')}
          </Button>
          <Button
            variant={setup.paused ? 'default' : 'outline'}
            disabled={busy !== null}
            onClick={() =>
              run(
                'pause',
                '/api/beebird/setup',
                { paused: !setup.paused },
                setup.paused ? t('sending.restarted') : t('sending.pausedNow')
              )
            }
          >
            {setup.paused ? t('sending.restart') : t('sending.pause')}
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border p-4 lg:col-span-2">
        <h2 className="font-medium">{t('playbook.title')}</h2>
        <p className="text-muted-foreground text-sm">{t('playbook.explain')}</p>
        {PLAYBOOK.map((k) => (
          <label key={k} className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t(`playbook.${k}.label`)}</span>
            <span className="text-muted-foreground text-xs">
              {t(`playbook.${k}.hint`)}
            </span>
            <Textarea
              rows={k === 'services' || k === 'proof' ? 6 : 3}
              value={playbook[k] ?? ''}
              placeholder={t(`playbook.${k}.example`)}
              onChange={(e) =>
                setPlaybook({ ...playbook, [k]: e.target.value })
              }
            />
          </label>
        ))}
        <Button
          className="self-start"
          disabled={!dirty || busy !== null}
          onClick={() =>
            run(
              'playbook',
              '/api/beebird/setup',
              { playbook },
              t('playbook.saved')
            )
          }
        >
          {t('playbook.save')}
        </Button>
      </section>

      <section className="flex flex-col gap-2 rounded-xl border p-4 lg:col-span-2">
        <h2 className="font-medium">{t('files.title')}</h2>
        <p className="text-muted-foreground text-sm">{t('files.explain')}</p>
        <ul className="flex flex-col gap-1 text-sm">
          {setup.files.map((f) => (
            <li key={f.id} className="flex items-center gap-2">
              <a
                href={`/api/beebird/files/${f.id}`}
                className="flex-1 truncate hover:underline"
              >
                {f.name}
              </a>
              <span className="text-muted-foreground text-xs">
                {Math.ceil(f.size / 1024)} KB · {f.by}
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('files.remove', { name: f.name })}
                onClick={() => remove(f.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = '';
          }}
        />
        <Button
          variant="outline"
          className="self-start"
          disabled={busy !== null}
          onClick={() => fileRef.current?.click()}
        >
          <Upload className="mr-1 h-4 w-4" />
          {busy === 'upload' ? t('files.uploading') : t('files.upload')}
        </Button>
      </section>
    </div>
  );
}
