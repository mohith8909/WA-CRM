'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ExternalLink, Paperclip, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BeeRecord, Step } from '@/lib/beebird/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ChoiceSelect, formatLongDay } from '@/components/campaigns/controls';

interface View {
  record: BeeRecord | null;
  choices: { name: string; title: string; email: string }[];
  mailbox: boolean;
  playbookReady: boolean;
  pitchUrl: string | null;
}
interface FileMeta {
  id: string;
  name: string;
}

const day = (ms?: number) =>
  ms ? formatLongDay(new Date(ms).toISOString().slice(0, 10)) : '';
const KNOWN_ERRORS = [
  'busy',
  'mailbox',
  'not_ready',
  'no_contact',
  'opted_out',
  'bad_address',
  'empty_email',
  'placeholder',
  'bad_email',
  'not_editable',
  'already_sent',
  'bad_step',
  'not_found',
  'file_missing',
  'too_many_files',
];

/** BeeBird for one Lead Radar lead: hand it over, check and approve, follow what happens */
export function BeeBirdPanel({
  leadKey,
  files: given,
}: {
  leadKey: string;
  files?: FileMeta[];
}) {
  const t = useTranslations('BeeBird');
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // the team's attachments: passed in by the BeeBird page, fetched here elsewhere
  const [fetched, setFetched] = useState<FileMeta[]>([]);
  const files = given ?? fetched;
  useEffect(() => {
    if (given) return;
    fetch('/api/beebird/files')
      .then((r) => r.json())
      .then((b) => b?.ok && setFetched(b.files))
      .catch(() => {});
  }, [given]);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/beebird/lead?key=${encodeURIComponent(leadKey)}`
    ).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (body?.ok) setView(body);
  }, [leadKey]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the server; state is set after the fetch
    void load();
  }, [load]);

  // the AI writes in the background: look again until it's done
  const stage = view?.record?.stage;
  useEffect(() => {
    if (stage !== 'researching') return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [stage, load]);

  const act = async (
    action: string,
    extra: Record<string, unknown> = {},
    quiet = false
  ) => {
    setBusy(action);
    const res = await fetch('/api/beebird/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, key: leadKey, ...extra }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(null);
    if (!body?.ok) {
      toast.error(
        KNOWN_ERRORS.includes(body?.error)
          ? t(`errors.${body.error}`)
          : body?.message || t('errors.failed')
      );
      return false;
    }
    setView(body);
    if (!quiet) toast.success(t(`done.${action}`));
    return true;
  };

  if (!view)
    return <p className="text-muted-foreground text-xs">{t('loading')}</p>;
  const rec = view.record;

  if (!rec) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-muted-foreground text-xs">{t('intro')}</p>
        {!view.playbookReady && (
          <p className="text-swatch-orange text-xs">{t('playbookMissing')}</p>
        )}
        <Button
          size="sm"
          onClick={() => act('assign')}
          disabled={busy !== null}
        >
          {t('assign')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="bg-muted rounded px-2 py-0.5 text-xs">
          {t(`stage.${rec.stage}`)}
        </span>
        {rec.waiting && (
          <span className="text-muted-foreground text-xs">
            {t(`waiting.${rec.waiting}`)}
          </span>
        )}
        {(rec.pitch?.views ?? 0) > 0 && (
          <span className="text-muted-foreground text-xs">
            {t('views', {
              n: rec.pitch!.views!,
              when: day(rec.pitch!.lastViewAt),
            })}
          </span>
        )}
      </div>

      {rec.stage === 'researching' && (
        <p className="text-muted-foreground">{t('researching')}</p>
      )}
      {rec.stage === 'error' && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-destructive">{rec.error}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => act('again')}
            disabled={busy !== null}
          >
            {t('tryAgain')}
          </Button>
        </div>
      )}

      {rec.reply && (
        <ReplyBox rec={rec} busy={busy} onHandled={() => act('handled')} />
      )}

      {rec.brief && (
        <details
          className="rounded-lg border p-3"
          open={rec.stage === 'review'}
        >
          <summary className="cursor-pointer font-medium">
            {t('brief.title')}
          </summary>
          <dl className="mt-2 grid gap-2">
            {(
              [
                'whyNow',
                'decisionMaker',
                'fit',
                'offer',
                'angle',
                'risks',
              ] as const
            ).map((k) =>
              rec.brief![k] ? (
                <div key={k}>
                  <dt className="text-muted-foreground text-xs">
                    {t(`brief.${k}`)}
                  </dt>
                  <dd>{rec.brief![k]}</dd>
                </div>
              ) : null
            )}
            {rec.brief.questions.length > 0 && (
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t('brief.questions')}
                </dt>
                <dd>
                  <ul className="list-disc pl-5">
                    {rec.brief.questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        </details>
      )}

      {rec.stage === 'review' || rec.steps?.length ? (
        <ContactBox
          key={rec.contact?.email ?? ''}
          rec={rec}
          choices={view.choices}
          busy={busy}
          act={act}
        />
      ) : null}

      {(rec.steps ?? []).map((s) => (
        <StepBox
          key={`${s.n}|${s.subject}|${s.body}`}
          rec={rec}
          step={s}
          files={files}
          busy={busy}
          act={act}
        />
      ))}

      {rec.pitch?.headline !== undefined && rec.pitch && (
        <PitchBox
          key={JSON.stringify([
            rec.pitch.headline,
            rec.pitch.intro,
            rec.pitch.ideas,
            rec.pitch.proof,
            rec.pitch.closing,
          ])}
          rec={rec}
          url={view.pitchUrl}
          busy={busy}
          act={act}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {rec.stage === 'review' && (
          <>
            <Button
              onClick={() => act('approve')}
              disabled={busy !== null || !view.mailbox}
            >
              {busy === 'approve' ? t('approving') : t('approve')}
            </Button>
            <Button
              variant="outline"
              onClick={() => act('again')}
              disabled={busy !== null}
            >
              {t('writeAgain')}
            </Button>
          </>
        )}
        {['approved', 'running', 'review', 'error'].includes(rec.stage) && (
          <Button
            variant="outline"
            onClick={() => act('stop')}
            disabled={busy !== null}
          >
            {t('stop')}
          </Button>
        )}
        {rec.contact?.email && rec.stage !== 'researching' && (
          <Button
            variant="ghost"
            onClick={() => act('optout')}
            disabled={busy !== null}
          >
            {t('optOut')}
          </Button>
        )}
      </div>
      {rec.stage === 'review' && !view.mailbox && (
        <p className="text-swatch-orange text-xs">{t('connectFirst')}</p>
      )}

      {(rec.log ?? []).length > 0 && (
        <details>
          <summary className="text-muted-foreground cursor-pointer text-xs">
            {t('history')}
          </summary>
          <ul className="text-muted-foreground mt-2 flex flex-col gap-1 text-xs">
            {[...rec.log!].reverse().map((l, i) => (
              <li key={i}>
                {day(l.at)} · {l.by}: {l.what}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type Act = (
  action: string,
  extra?: Record<string, unknown>,
  quiet?: boolean
) => Promise<boolean>;

function ReplyBox({
  rec,
  busy,
  onHandled,
}: {
  rec: BeeRecord;
  busy: string | null;
  onHandled: () => void;
}) {
  const t = useTranslations('BeeBird');
  const r = rec.reply!;
  return (
    <div className="border-primary/40 bg-primary/5 flex flex-col gap-2 rounded-lg border p-3">
      <p className="font-medium">
        {t(`reply.${r.kind}`)} · {r.fromName || r.from} · {day(r.at)}
      </p>
      {r.summary && <p>{r.summary}</p>}
      <p className="text-muted-foreground text-xs whitespace-pre-line">
        {r.preview}
      </p>
      <div className="flex gap-3">
        {r.webLink && (
          <a
            href={r.webLink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
          >
            {t('reply.open')} <ExternalLink className="h-3 w-3" />
          </a>
        )}
        {!r.handled && (
          <Button
            size="sm"
            variant="outline"
            onClick={onHandled}
            disabled={busy !== null}
          >
            {t('reply.handled')}
          </Button>
        )}
      </div>
    </div>
  );
}

function ContactBox({
  rec,
  choices,
  busy,
  act,
}: {
  rec: BeeRecord;
  choices: View['choices'];
  busy: string | null;
  act: Act;
}) {
  const t = useTranslations('BeeBird');
  const c = rec.contact;
  const locked =
    (rec.steps ?? []).some((s) => s.status === 'sent') ||
    !['review', 'error'].includes(rec.stage);
  const [email, setEmail] = useState(c?.email ?? '');
  const [name, setName] = useState(c?.name ?? '');
  const [title, setTitle] = useState(c?.title ?? '');
  const pick = (e: string) => {
    const ch = choices.find((x) => x.email === e);
    setEmail(e);
    setName(ch?.name ?? '');
    setTitle(ch?.title ?? '');
  };
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3">
      <h3 className="font-medium">{t('contact.title')}</h3>
      {c?.check && (
        <p
          className={cn(
            'text-xs',
            c.check.verdict === 'bad'
              ? 'text-destructive'
              : 'text-muted-foreground'
          )}
        >
          {c.email}: {c.check.text}
        </p>
      )}
      {!locked && (
        <>
          {choices.length > 0 && (
            <ChoiceSelect
              value={choices.some((x) => x.email === email) ? email : ''}
              onChange={pick}
              emptyLabel={t('contact.pick')}
              choices={choices.map((x) => ({
                value: x.email,
                label: [x.name, x.title, x.email].filter(Boolean).join(' · '),
              }))}
              ariaLabel={t('contact.pick')}
            />
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('contact.email')}
              aria-label={t('contact.email')}
            />
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('contact.name')}
              aria-label={t('contact.name')}
            />
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('contact.jobTitle')}
              aria-label={t('contact.jobTitle')}
            />
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => act('contact', { email, name, title })}
              disabled={busy !== null || !email}
            >
              {t('contact.save')}
            </Button>
            {c?.email && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => act('recheck')}
                disabled={busy !== null}
              >
                {t('contact.recheck')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function StepBox({
  rec,
  step,
  files,
  busy,
  act,
}: {
  rec: BeeRecord;
  step: Step;
  files: FileMeta[];
  busy: string | null;
  act: Act;
}) {
  const t = useTranslations('BeeBird');
  const editable =
    ['draft', 'approved'].includes(step.status) &&
    ['review', 'approved', 'running', 'error'].includes(rec.stage);
  const [subject, setSubject] = useState(step.subject);
  const [body, setBody] = useState(step.body);
  const dirty = subject !== step.subject || body !== step.body;
  const attached = step.attachments ?? [];
  const free = files.filter((f) => !attached.some((a) => a.id === f.id));
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3">
      <h3 className="flex items-center justify-between font-medium">
        <span>{t('email.title', { n: step.n, day: step.day })}</span>
        <span className="text-muted-foreground text-xs font-normal">
          {t(`email.status.${step.status}`)}
          {step.sentAt ? ` · ${day(step.sentAt)}` : ''}
        </span>
      </h3>
      {step.error && step.status !== 'sent' && (
        <p className="text-destructive text-xs">{step.error}</p>
      )}
      {step.n === 1 &&
        (editable ? (
          <Input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            aria-label={t('email.subject')}
            placeholder={t('email.subject')}
          />
        ) : (
          <p className="font-medium">{step.subject}</p>
        ))}
      {editable ? (
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={7}
          maxLength={3000}
          aria-label={t('email.body')}
        />
      ) : (
        <p className="whitespace-pre-line">{step.body}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {attached.map((a) => (
          <span
            key={a.id}
            className="bg-muted inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs"
          >
            <Paperclip className="h-3 w-3" />
            <a href={`/api/beebird/files/${a.id}`} className="hover:underline">
              {a.name}
            </a>
            {editable && (
              <button
                type="button"
                aria-label={t('email.detach', { name: a.name })}
                onClick={() => act('detach', { n: step.n, fileId: a.id }, true)}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
        {editable && free.length > 0 && attached.length < 3 && (
          <ChoiceSelect
            size="sm"
            className="w-auto"
            value=""
            onChange={(id) =>
              id && act('attach', { n: step.n, fileId: id }, true)
            }
            emptyLabel={t('email.attach')}
            choices={free.map((f) => ({ value: f.id, label: f.name }))}
            ariaLabel={t('email.attach')}
          />
        )}
        {editable && dirty && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => act('step', { n: step.n, subject, body })}
            disabled={busy !== null}
          >
            {t('email.save')}
          </Button>
        )}
      </div>
    </section>
  );
}

function PitchBox({
  rec,
  url,
  busy,
  act,
}: {
  rec: BeeRecord;
  url: string | null;
  busy: string | null;
  act: Act;
}) {
  const t = useTranslations('BeeBird');
  const p = rec.pitch!;
  const editable = ['review', 'approved', 'running', 'error'].includes(
    rec.stage
  );
  const [draft, setDraft] = useState({
    headline: p.headline ?? '',
    intro: p.intro ?? '',
    proof: p.proof ?? '',
    closing: p.closing ?? '',
    ideas: (p.ideas ?? []).map((i) => ({ ...i })),
  });
  const set = (k: 'headline' | 'intro' | 'proof' | 'closing', v: string) =>
    setDraft((d) => ({ ...d, [k]: v }));
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">
        {t('pitch.title')}{' '}
        {p.published ? `· ${t('pitch.live')}` : `· ${t('pitch.notLive')}`}
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        {url && p.published && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
          >
            {url} <ExternalLink className="h-3 w-3" />
          </a>
        )}
        <Input
          value={draft.headline}
          onChange={(e) => set('headline', e.target.value)}
          disabled={!editable}
          aria-label={t('pitch.headline')}
        />
        <Textarea
          value={draft.intro}
          onChange={(e) => set('intro', e.target.value)}
          rows={3}
          disabled={!editable}
          aria-label={t('pitch.intro')}
        />
        {draft.ideas.map((idea, i) => (
          <div key={i} className="flex flex-col gap-1">
            <Input
              value={idea.title}
              disabled={!editable}
              aria-label={t('pitch.ideaTitle', { n: i + 1 })}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  ideas: d.ideas.map((x, j) =>
                    j === i ? { ...x, title: e.target.value } : x
                  ),
                }))
              }
            />
            <Textarea
              value={idea.body}
              rows={3}
              disabled={!editable}
              aria-label={t('pitch.ideaBody', { n: i + 1 })}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  ideas: d.ideas.map((x, j) =>
                    j === i ? { ...x, body: e.target.value } : x
                  ),
                }))
              }
            />
          </div>
        ))}
        <Textarea
          value={draft.proof}
          onChange={(e) => set('proof', e.target.value)}
          rows={2}
          disabled={!editable}
          aria-label={t('pitch.proof')}
          placeholder={t('pitch.proof')}
        />
        <Input
          value={draft.closing}
          onChange={(e) => set('closing', e.target.value)}
          disabled={!editable}
          aria-label={t('pitch.closing')}
        />
        {editable && (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => act('pitch', { pitch: draft })}
            disabled={busy !== null}
          >
            {t('pitch.save')}
          </Button>
        )}
      </div>
    </details>
  );
}
