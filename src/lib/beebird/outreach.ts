// ============================================================
// BeeBird outreach: from "Hand to BeeBird" to a reply. Server only.
//
//   assign    a staff member hands a Lead Radar lead to BeeBird; it
//             researches in the background
//   research  one AI request writes the brief, three emails and a pitch
//             page, from public facts only (company, news, job titles) plus
//             the playbook. People's names never go to the AI: emails say
//             {first_name} until they are sent.
//   approve   a person checks and edits everything, then approves. Nothing
//             is sent before that. Their own Outlook mailbox sends it.
//   tick      sends what is due (first email at once, follow-ups on day 3
//             and 7 in the same thread), reads replies and stops the
//             sequence the moment anyone answers. `crm tick beebird`.
//
// Safety: office hours only (Mon–Sat 10–6 IST), at most BEEBIRD_DAILY_CAP
// (25) emails per mailbox a day, only checked addresses, never anyone who
// opted out, and a pause switch.
// ============================================================

import { supabaseAdmin } from '@/lib/automations/admin-client';
import { saveLeadDeal } from '@/lib/api/v1/lead-deal';
import type { LeadStatus } from '@/lib/api/v1/leads';
import { aiGenerate, aiStatus } from './ai';
import {
  sendMail,
  replyInThread,
  repliesIn,
  mailboxReady,
  esc,
  type MailFile,
  type Sent,
} from './outlook';
import { checkEmail, canSend, okEmail } from './verify';
import { readFile, okFileId, FILES_PER_EMAIL } from './files';
import {
  withLead,
  getLead,
  leadsInStages,
  logTo,
  newSlug,
  getPlaybook,
  playbookReady,
  DEFAULT_SIGNOFF,
  isOptedOut,
  optOut,
  isPaused,
  sentToday,
  countSent,
  dailyCap,
  inOfficeHours,
  type Playbook,
} from './store';
import type { Actor, BeeRecord, Step } from './types';

const DAY = 24 * 3600 * 1000;
export const STEP_DAYS = [0, 3, 7];
const REPLY_WATCH_MS = 30 * DAY; // keep reading replies this long after the last email
const SUBJECT_MAX = 150;
const BODY_MAX = 3000;
const PITCH_MAX = 1200;

const clip = (s: unknown, n: number) =>
  String(s ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, n);
const firstName = (name: string | undefined) =>
  String(name || '')
    .trim()
    .split(/\s+/)[0]
    ?.replace(/[^\p{L}'-]/gu, '') || '';
const by = (a: Actor | null) => a?.name || a?.email || 'BeeBird';

export const pitchUrl = (slug: string) =>
  `${(process.env.PITCH_SITE_URL || 'https://brandtomandbrandter.com').replace(/\/+$/, '')}/for/${slug}`;

/* ---------- Lead Radar input ---------- */

export interface RadarLead {
  key: string;
  company: string;
  cities: string[];
  states: string[];
  signals: {
    label: string;
    title: string;
    source: string | null;
    date: string | null;
  }[];
  contacts: ContactRecord | null;
}
interface Person {
  name?: string;
  title?: string;
  revealed?: { name?: string; emails?: { email: string }[] };
}
export interface ContactRecord {
  company?: { industry?: string; employees?: number; domain?: string };
  people?: Person[];
  general?: string[];
  site?: { emails?: string[] };
}

/** The best person to write to: revealed work emails, marketing heads first */
export function pickContact(rec: ContactRecord | null) {
  const rank = (t: string) => {
    const s = t.toLowerCase();
    if (
      /chief marketing|cmo|head of marketing|marketing head|vp.?marketing|marketing director|director of marketing/.test(
        s
      )
    )
      return 0;
    if (/brand|growth|communications/.test(s)) return 1;
    if (/founder|ceo|managing director/.test(s)) return 2;
    return 3;
  };
  return (
    (rec?.people ?? [])
      .map((p) => ({
        name: p.revealed?.name || p.name || '',
        title: p.title || '',
        email: p.revealed?.emails?.find((e) => okEmail(e.email))?.email || '',
      }))
      .filter((p) => p.email)
      .sort((a, b) => rank(a.title) - rank(b.title))[0] ?? null
  );
}

/** Everyone at the company we have an email for, for the contact picker */
export function contactChoices(rec: ContactRecord | null) {
  const out: { name: string; title: string; email: string }[] = [];
  for (const p of rec?.people ?? []) {
    for (const e of p.revealed?.emails ?? []) {
      if (okEmail(e.email))
        out.push({
          name: p.revealed?.name || p.name || '',
          title: p.title || '',
          email: e.email.toLowerCase(),
        });
    }
  }
  for (const e of [...(rec?.general ?? []), ...(rec?.site?.emails ?? [])]) {
    if (okEmail(e) && !out.some((o) => o.email === e.toLowerCase()))
      out.push({ name: '', title: 'Company inbox', email: e.toLowerCase() });
  }
  return out.slice(0, 12);
}

/* ---------- the lead's deal ---------- */

/** Moves the lead's deal on (never back), keeping staff notes; failures only log */
async function moveDeal(
  accountId: string,
  rec: Pick<BeeRecord, 'key' | 'company' | 'owner'>,
  status: LeadStatus
) {
  await saveLeadDeal(
    supabaseAdmin(),
    accountId,
    {
      ref: rec.key,
      company: rec.company,
      status,
      contactName: null,
      email: null,
      phone: null,
      value: null,
      currency: null,
      ownerEmail: rec.owner || null,
      nextStep: null,
      notes: null,
      link: null,
      pipeline: null,
    },
    { keepNotes: true }
  ).catch((err) =>
    console.error(
      `[beebird] moving the deal for ${rec.key} failed:`,
      (err as Error).message
    )
  );
}

/** The lead gets a deal owned by the person who handed it over, unless it has an owner */
async function ensureDealOwner(
  accountId: string,
  key: string,
  company: string,
  me: Actor
) {
  const db = supabaseAdmin();
  const { data: deal } = await db
    .from('deals')
    .select('id, assigned_to')
    .eq('account_id', accountId)
    .eq('external_ref', key)
    .maybeSingle();
  if (deal?.assigned_to) return;
  if (deal) {
    if (me.profileId)
      await db
        .from('deals')
        .update({ assigned_to: me.profileId })
        .eq('id', deal.id);
    return;
  }
  await moveDeal(accountId, { key, company, owner: me.email }, 'new');
}

/* ---------- research: brief, emails and pitch page in one AI request ---------- */

const S = (props: Record<string, unknown>) => ({
  type: 'object',
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
});
const str = { type: 'string' };
const SCHEMA = S({
  brief: S({
    whyNow: str,
    decisionMaker: str,
    fit: str,
    offer: str,
    angle: str,
    risks: str,
    questions: { type: 'array', items: str },
  }),
  emails: { type: 'array', items: S({ subject: str, body: str }) },
  pitch: S({
    headline: str,
    intro: str,
    ideas: { type: 'array', items: S({ title: str, body: str }) },
    proof: str,
    closing: str,
  }),
});

const SYSTEM = `You are BeeBird, the sales assistant of Brandtom & Brandter, a full-spectrum marketing, branding and advertising agency in Chennai, India (strategy, brand identity, films and content, social media, performance ads, campaigns).
You help staff win new clients from public news about companies. You write for a busy Indian marketing head or founder: short, specific, warm, never pushy, Indian English.
Rules you never break:
- Use only the facts given. Never invent results, clients, numbers, awards or news. Claims about our work come only from "Our results"; if none fits, don't claim any.
- Prices come only from "What we sell". If it gives none, never mention a price.
- Never use the contact's real name: write {first_name} where the greeting goes.
- No buzzwords, no "hope this finds you well", no "I came across", no exclamation marks, no emojis.`;

export function leadFacts(
  lead: RadarLead,
  contact: BeeRecord['contact'] | undefined
): string {
  const c = lead.contacts?.company ?? {};
  const news = lead.signals
    .slice(0, 6)
    .map(
      (s) =>
        `- ${s.label}: "${s.title}" (${s.source ?? 'news'}${s.date ? `, ${new Date(s.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''})`
    )
    .join('\n');
  const titles = [
    ...new Set(
      (lead.contacts?.people ?? []).map((p) => p.title).filter(Boolean)
    ),
  ].slice(0, 8);
  return [
    `Company: ${lead.company}`,
    c.industry && `Industry: ${c.industry}`,
    c.employees && `Size: about ${c.employees} people`,
    c.domain && `Website: ${c.domain}`,
    (lead.cities.length || lead.states.length) &&
      `Where: ${[...lead.cities.slice(0, 3), ...lead.states.slice(0, 2)].join(', ')}`,
    `News (newest signs first):\n${news || '- none on file'}`,
    contact?.title
      ? `We will write to: their ${contact.title}`
      : 'We will write to: the marketing head (not chosen yet)',
    titles.length &&
      `Marketing people we know of there (titles only): ${titles.join('; ')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function researchPrompt(
  lead: RadarLead,
  contact: BeeRecord['contact'] | undefined,
  playbook: Playbook
) {
  return `${leadFacts(lead, contact)}

What we sell:
${playbook.services || '(not filled in yet: pitch our services in general terms and mention no prices)'}

Our results:
${playbook.proof || '(none given: make no claims about past results)'}

Our ideal client:
${playbook.ideal || '(not given)'}

How we sound:
${playbook.voice || 'Warm, direct, confident, never pushy.'}

Write:
1. brief: for our staff, plain and honest.
   - whyNow: why this company may need an agency now, from the news (2-3 sentences).
   - decisionMaker: who decides and who to write to, by title.
   - fit: how well they fit our ideal client, and any reason they don't.
   - offer: the one service (and package, if listed) to pitch first, and why.
   - angle: the opening idea for the first email, tied to their news.
   - risks: what could make this a waste of time.
   - questions: 3 questions to ask on a first call.
2. emails: exactly 3, plain text, signed by nobody (we add the sign-off).
   - Email 1 (day 0): subject under 8 words, no clickbait. Start "Hi {first_name}," then up to 110 words: their news, one sharp idea for them, and an easy ask for a 20-minute call. Put {pitch_link} on its own line, introduced as a page of ideas we made for them.
   - Email 2 (day 3, sent as a reply in the same thread, so subject ""): up to 70 words, one new useful thought, the same ask.
   - Email 3 (day 7, same thread, subject ""): up to 50 words, a polite last note that leaves the door open.
3. pitch: a short web page made for this company, linked from email 1.
   - headline: up to 12 words, about them, not us.
   - intro: 2 sentences tying their news to what we could do.
   - ideas: exactly 3, each a title (up to 8 words) and 2-3 specific sentences.
   - proof: the one most relevant result from "Our results", in 1-2 sentences, or "" if none fits.
   - closing: 1 sentence inviting a 20-minute call.`;
}

type J = Record<string, unknown>;
const arr = (v: unknown): J[] => (Array.isArray(v) ? (v as J[]) : []);

async function research(accountId: string, lead: RadarLead) {
  const playbook = await getPlaybook(accountId);
  const rec0 = await getLead(accountId, lead.key);
  let out;
  try {
    out = await aiGenerate(accountId, {
      system: SYSTEM,
      prompt: researchPrompt(lead, rec0?.contact, playbook),
      schema: SCHEMA,
      maxTokens: 4000,
    });
  } catch (err) {
    const message = (err as Error).message;
    await withLead(accountId, lead.key, (rec) => {
      if (!rec) return null;
      rec.stage = 'error';
      rec.error = message;
      logTo(rec, 'BeeBird', `Research failed: ${message}`);
      return rec;
    });
    console.error(`[beebird] research failed for ${lead.key}:`, message);
    return;
  }
  const j = out.json ?? {};
  const emails = arr(j.emails).slice(0, 3);
  while (emails.length < 3) emails.push({ subject: '', body: '' });
  const pitch = (j.pitch ?? {}) as J;
  const ideas = arr(pitch.ideas)
    .slice(0, 3)
    .map((i) => ({
      title: clip(i?.title, 120),
      body: clip(i?.body, PITCH_MAX),
    }));
  await withLead(accountId, lead.key, (rec) => {
    if (!rec) return null;
    const b = (j.brief ?? {}) as J;
    rec.brief = {
      whyNow: clip(b.whyNow, 1200),
      decisionMaker: clip(b.decisionMaker, 600),
      fit: clip(b.fit, 800),
      offer: clip(b.offer, 800),
      angle: clip(b.angle, 800),
      risks: clip(b.risks, 800),
      questions: (Array.isArray(b.questions) ? b.questions : [])
        .slice(0, 5)
        .map((q) => clip(q, 300)),
      at: Date.now(),
      model: out.model,
    };
    // files staff attached stay on the same email when BeeBird writes again
    const kept = Object.fromEntries(
      (rec.steps ?? []).map((s) => [s.n, s.attachments ?? []])
    );
    rec.steps = emails.map((e, i) => ({
      n: i + 1,
      day: STEP_DAYS[i],
      subject: i === 0 ? clip(e.subject, SUBJECT_MAX) : '',
      body: clip(e.body, BODY_MAX),
      status: 'draft',
      attachments: kept[i + 1] ?? [],
    }));
    rec.pitch = {
      ...(rec.pitch ?? {}),
      headline: clip(pitch.headline, 160),
      intro: clip(pitch.intro, PITCH_MAX),
      ideas,
      proof: clip(pitch.proof, PITCH_MAX),
      closing: clip(pitch.closing, 400),
      published: false,
    };
    rec.stage = 'review';
    rec.error = '';
    rec.playbookReady = playbookReady(playbook);
    logTo(
      rec,
      'BeeBird',
      `Wrote the brief, 3 emails and a pitch page (${out.model})`
    );
    return rec;
  });
}

/** Hands a lead to BeeBird (or has it research again). Research runs in the background. */
export async function assign(
  accountId: string,
  me: Actor,
  lead: RadarLead,
  again = false
) {
  let started = false;
  const slug =
    (await getLead(accountId, lead.key))?.pitch?.slug ||
    (await newSlug(lead.company));
  const rec = await withLead(accountId, lead.key, (cur) => {
    if (cur && !again && cur.stage !== 'error') return null; // already assigned
    if (cur && ['approved', 'running'].includes(cur.stage))
      throw new Error('busy');
    const next: BeeRecord = cur ?? {
      key: lead.key,
      company: lead.company,
      stage: 'researching',
      owner: me.email,
      ownerName: me.name,
      assignedBy: me.email,
      assignedAt: Date.now(),
      log: [],
    };
    next.company = lead.company;
    next.stage = 'researching';
    next.error = '';
    if (!next.contact) {
      const c = pickContact(lead.contacts);
      if (c) next.contact = { ...c, check: null };
    }
    if (!next.pitch?.slug)
      next.pitch = { ...(next.pitch ?? {}), slug, views: 0, viewLog: [] };
    if (next.reply && again) next.reply = null;
    logTo(
      next,
      by(me),
      again ? 'Asked BeeBird to research again' : 'Assigned to BeeBird'
    );
    started = true;
    return next;
  });
  if (!started || !rec) return rec;
  await ensureDealOwner(accountId, lead.key, lead.company, me).catch(() => {});
  // check the address while the AI writes (saved, so it costs nothing twice)
  if (rec.contact?.email && !rec.contact.check) {
    checkEmail(accountId, rec.contact.email)
      .then((check) =>
        withLead(accountId, lead.key, (r) => {
          if (!r?.contact || r.contact.email !== check.email) return null;
          r.contact.check = check;
          return r;
        })
      )
      .catch(() => {});
  }
  research(accountId, lead).catch((err) =>
    console.error('[beebird] research crashed:', err)
  );
  return rec;
}

/* ---------- edits while waiting for approval (or before a follow-up goes) ---------- */

const editable = (rec: BeeRecord | null): rec is BeeRecord =>
  !!rec && ['review', 'approved', 'running', 'error'].includes(rec.stage);
const stepOf = (rec: BeeRecord, n: unknown) => {
  const step = rec.steps?.find((s) => s.n === Number(n));
  if (!step) throw new Error('bad_step');
  return step;
};

export async function setContact(
  accountId: string,
  me: Actor,
  key: string,
  b: { email?: unknown; name?: unknown; title?: unknown }
) {
  const e = String(b.email ?? '')
    .trim()
    .toLowerCase();
  if (!okEmail(e)) throw new Error('bad_email');
  const check = await checkEmail(accountId, e);
  return withLead(accountId, key, (rec) => {
    if (!editable(rec)) throw new Error('not_editable');
    if (rec.steps?.some((s) => s.status === 'sent'))
      throw new Error('already_sent');
    rec.contact = {
      name: clip(b.name, 120),
      title: clip(b.title, 160),
      email: e,
      check,
    };
    logTo(
      rec,
      by(me),
      `Contact set to ${b.title ? `${clip(b.title, 60)}, ` : ''}${e} (${check.verdict})`
    );
    return rec;
  });
}

export async function recheckContact(
  accountId: string,
  me: Actor,
  key: string
) {
  const rec = await getLead(accountId, key);
  if (!rec?.contact?.email) throw new Error('no_contact');
  const check = await checkEmail(accountId, rec.contact.email, { fresh: true });
  return withLead(accountId, key, (r) => {
    if (!r?.contact || r.contact.email !== check.email) return null;
    r.contact.check = check;
    logTo(r, by(me), `Checked ${check.email}: ${check.verdict}`);
    return r;
  });
}

export async function editStep(
  accountId: string,
  me: Actor,
  key: string,
  n: unknown,
  b: { subject?: unknown; body?: unknown }
) {
  return withLead(accountId, key, (rec) => {
    if (!editable(rec)) throw new Error('not_editable');
    const step = stepOf(rec, n);
    if (step.status === 'sent') throw new Error('already_sent');
    if (b.subject !== undefined && step.n === 1)
      step.subject = clip(b.subject, SUBJECT_MAX);
    if (b.body !== undefined) step.body = clip(b.body, BODY_MAX);
    step.editedBy = by(me);
    return rec;
  });
}

export async function attachFile(
  accountId: string,
  me: Actor,
  key: string,
  n: unknown,
  fileId: unknown
) {
  const file = okFileId(fileId) ? await readFile(accountId, fileId) : null;
  if (!file) throw new Error('file_missing');
  return withLead(accountId, key, (rec) => {
    if (!editable(rec)) throw new Error('not_editable');
    const step = stepOf(rec, n);
    if (['sent', 'skipped', 'failed'].includes(step.status))
      throw new Error('already_sent');
    step.attachments ??= [];
    if (step.attachments.some((a) => a.id === file.id)) return null;
    if (step.attachments.length >= FILES_PER_EMAIL)
      throw new Error('too_many_files');
    step.attachments.push({
      id: file.id,
      name: file.name,
      type: file.type,
      size: file.size,
    });
    logTo(rec, by(me), `Attached ${file.name} to email ${step.n}`);
    return rec;
  });
}

export async function detachFile(
  accountId: string,
  me: Actor,
  key: string,
  n: unknown,
  fileId: unknown
) {
  return withLead(accountId, key, (rec) => {
    if (!editable(rec)) throw new Error('not_editable');
    const step = stepOf(rec, n);
    if (step.status === 'sent') throw new Error('already_sent');
    const gone = (step.attachments ?? []).find((a) => a.id === fileId);
    if (!gone) return null;
    step.attachments = step.attachments!.filter((a) => a.id !== fileId);
    logTo(rec, by(me), `Removed ${gone.name} from email ${step.n}`);
    return rec;
  });
}

export async function editPitch(accountId: string, key: string, p: J) {
  return withLead(accountId, key, (rec) => {
    if (!editable(rec)) throw new Error('not_editable');
    const cur = rec.pitch ?? {};
    if (p.headline !== undefined) cur.headline = clip(p.headline, 160);
    if (p.intro !== undefined) cur.intro = clip(p.intro, PITCH_MAX);
    if (p.proof !== undefined) cur.proof = clip(p.proof, PITCH_MAX);
    if (p.closing !== undefined) cur.closing = clip(p.closing, 400);
    if (Array.isArray(p.ideas))
      cur.ideas = arr(p.ideas)
        .slice(0, 3)
        .map((i) => ({
          title: clip(i?.title, 120),
          body: clip(i?.body, PITCH_MAX),
        }));
    rec.pitch = cur;
    return rec;
  });
}

/* ---------- approval ---------- */

/** Placeholders other than {first_name} and {pitch_link} left in the text */
export const hasStrayPlaceholder = (text: string) =>
  /\{(?!first_name\}|pitch_link\})[^}]*\}/.test(text);

/**
 * A person approves the whole sequence; it goes from their own mailbox
 * (whoever approves becomes the sender). Every check runs again before each send.
 */
export async function approve(accountId: string, me: Actor, key: string) {
  if (!(await mailboxReady(accountId, me.email))) throw new Error('mailbox');
  const rec = await getLead(accountId, key);
  if (!rec || rec.stage !== 'review') throw new Error('not_ready');
  if (!rec.contact?.email) throw new Error('no_contact');
  if (await isOptedOut(accountId, rec.contact.email))
    throw new Error('opted_out');
  let check = rec.contact.check;
  if (!check || check.verdict === 'unknown')
    check = await checkEmail(accountId, rec.contact.email, {
      fresh: check?.verdict === 'unknown',
    });
  if (!canSend(check)) throw new Error('bad_address');
  const steps = rec.steps ?? [];
  if (!steps[0]?.subject || steps.some((s) => !s.body.trim()))
    throw new Error('empty_email');
  if (hasStrayPlaceholder(steps.map((s) => s.subject + s.body).join(' ')))
    throw new Error('placeholder');
  for (const s of steps)
    for (const a of s.attachments ?? [])
      if (!(await readFile(accountId, a.id))) throw new Error('file_missing');
  const files = steps.reduce((n, s) => n + (s.attachments?.length ?? 0), 0);
  await withLead(accountId, key, (r) => {
    if (!r || r.stage !== 'review' || !r.contact) throw new Error('not_ready');
    r.contact.check = check;
    r.owner = me.email;
    r.ownerName = clip(me.name, 120);
    r.approvedBy = me.email;
    r.approvedAt = Date.now();
    r.stage = 'approved';
    r.pitch = { ...(r.pitch ?? {}), published: true };
    for (const s of r.steps ?? [])
      if (s.status === 'draft') s.status = 'approved';
    logTo(
      r,
      by(me),
      `Approved: 3 emails to ${r.contact.email} from ${me.email}${files ? ` with ${files} attachment${files > 1 ? 's' : ''}` : ''}, pitch page published`
    );
    return r;
  });
  // the first email goes now if it can (office hours, under the cap); otherwise at the next tick
  await sendDue(accountId, key).catch((err) =>
    console.error(
      '[beebird] send after approval failed:',
      (err as Error).message
    )
  );
  return getLead(accountId, key);
}

export async function stop(accountId: string, me: Actor, key: string) {
  return withLead(accountId, key, (rec) => {
    if (!rec) throw new Error('not_found');
    for (const s of rec.steps ?? [])
      if (s.status !== 'sent') s.status = 'skipped';
    if (rec.stage !== 'replied') rec.stage = 'stopped';
    logTo(rec, by(me), 'Stopped by staff');
    return rec;
  });
}

/** The contact asked not to be emailed: never again, by anyone, and the pitch page closes */
export async function optOutContact(accountId: string, me: Actor, key: string) {
  const rec = await getLead(accountId, key);
  if (!rec?.contact?.email) throw new Error('no_contact');
  await optOut(accountId, rec.contact.email, by(me), `Lead ${rec.company}`);
  return withLead(accountId, key, (r) => {
    if (!r) return null;
    for (const s of r.steps ?? [])
      if (s.status !== 'sent') s.status = 'skipped';
    if (r.pitch) r.pitch.published = false;
    if (r.stage !== 'replied') r.stage = 'stopped';
    logTo(r, by(me), `${r.contact?.email} won’t be emailed again`);
    return r;
  });
}

export async function markHandled(accountId: string, me: Actor, key: string) {
  return withLead(accountId, key, (rec) => {
    if (!rec?.reply) return null;
    rec.reply.handled = true;
    rec.reply.handledBy = by(me);
    logTo(rec, by(me), 'Took over the reply');
    return rec;
  });
}

/* ---------- sending ---------- */

const linkify = (s: string) =>
  s.replace(
    /https?:\/\/[^\s<]+[^\s<.,;:!?)]/g,
    (u) => `<a href="${u}">${u}</a>`
  );

/** The text staff approved, as the email that goes out */
export function renderEmail(
  rec: BeeRecord,
  step: Pick<Step, 'subject' | 'body'>,
  senderName: string,
  signoff: string
) {
  const fill = (t: string) =>
    t
      .replace(/\{first_name\}/g, firstName(rec.contact?.name) || 'there')
      .replace(
        /\{pitch_link\}/g,
        rec.pitch?.slug && rec.pitch.published ? pitchUrl(rec.pitch.slug) : ''
      );
  const sign = (signoff || DEFAULT_SIGNOFF).replace(
    /\{name\}/g,
    senderName || ''
  );
  const text = `${fill(step.body).trim()}\n\n${sign}`;
  const html = text
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p style="margin:0 0 14px">${linkify(esc(p)).replace(/\n/g, '<br>')}</p>`
    )
    .join('');
  const footer =
    '<p style="margin:18px 0 0;color:#8a8f99;font-size:12px">Not the right person, or not interested? Just reply and say so, and I won’t write again.</p>';
  return {
    subject: fill(step.subject || ''),
    text,
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.55;color:#0a0a0f">${html}${footer}</div>`,
  };
}

export const WAIT_TEXT: Record<string, string> = {
  paused: 'BeeBird is paused',
  hours: 'waiting for office hours (Mon–Sat, 10 am–6 pm)',
  mailbox: 'the sender’s Outlook needs connecting again',
  cap: 'today’s limit for this mailbox is reached',
  opted_out: 'this person asked not to be emailed',
  bad_address: 'the address didn’t pass its check',
};

/** Why a send can't happen right now, or '' when it can */
async function blocker(accountId: string, rec: BeeRecord): Promise<string> {
  if (await isPaused(accountId)) return 'paused';
  if (!inOfficeHours()) return 'hours';
  if (!(await mailboxReady(accountId, rec.owner))) return 'mailbox';
  if ((await sentToday(accountId, rec.owner)) >= dailyCap()) return 'cap';
  if (await isOptedOut(accountId, rec.contact?.email)) return 'opted_out';
  if (!canSend(rec.contact?.check)) return 'bad_address';
  return '';
}

/** The next approved email and when it's due (first: on approval; follow-ups: days after the first) */
export function nextDue(rec: BeeRecord): { step: Step; due: number } | null {
  const first = rec.steps?.[0];
  const step = rec.steps?.find((s) => s.status === 'approved');
  if (!first || !step) return null;
  return {
    step,
    due:
      step.n === 1
        ? (rec.approvedAt ?? 0)
        : (first.sentAt ?? Infinity) + step.day * DAY,
  };
}

/** Sends the next email that's due for one lead, if any. One email per lead per call. */
export async function sendDue(
  accountId: string,
  key: string
): Promise<BeeRecord | { waiting: string } | null> {
  const rec = await getLead(accountId, key);
  if (!rec || !['approved', 'running'].includes(rec.stage)) return null;
  const next = nextDue(rec);
  if (!next || Date.now() < next.due) return null;
  const step = next.step;
  const first = rec.steps![0];
  // a follow-up waits for a fresh look at the inbox: anyone who answered gets no more
  if (step.n > 1 && (await checkReplies(accountId, key))?.stage === 'replied')
    return null;
  const why = await blocker(accountId, rec);
  if (why) {
    if (rec.waiting !== why)
      await withLead(accountId, key, (r) => {
        if (!r) return null;
        r.waiting = why;
        return r;
      });
    return { waiting: WAIT_TEXT[why] };
  }
  const playbook = await getPlaybook(accountId);
  const senderName =
    rec.ownerName ||
    rec.owner
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  const mail = renderEmail(rec, step, senderName, playbook.signoff);
  let sent: Sent;
  try {
    // the attached files, read fresh; one that was removed stops the send and asks a person
    const files: MailFile[] = [];
    for (const a of step.attachments ?? []) {
      const f = await readFile(accountId, a.id);
      if (!f) throw new Error(`the attachment ${a.name} was removed`);
      files.push({ name: a.name, type: f.type, data: f.data });
    }
    const fresh = () =>
      sendMail(accountId, rec.owner, {
        to: { email: rec.contact!.email, name: rec.contact!.name || undefined },
        subject:
          step.n === 1
            ? mail.subject
            : `Re: ${renderEmail(rec, first, senderName, playbook.signoff).subject}`,
        html: mail.html,
        files,
      });
    if (step.n === 1 || !first.internetMessageId) sent = await fresh();
    else {
      // the first email was deleted from Sent Items: the follow-up goes as a new email with "Re:"
      try {
        sent = await replyInThread(
          accountId,
          rec.owner,
          first.internetMessageId,
          { html: mail.html, files }
        );
      } catch (err) {
        if ((err as Error).message !== 'thread_gone') throw err;
        sent = await fresh();
      }
    }
  } catch (err) {
    const message = (err as Error).message;
    await withLead(accountId, key, (r) => {
      const s = r?.steps?.find((x) => x.n === step.n);
      if (!r || !s) return null;
      s.error = message;
      s.tries = (s.tries ?? 0) + 1;
      // three failures in a row: stop and ask a person
      if (s.tries >= 3) {
        s.status = 'failed';
        r.stage = 'error';
        r.error = `Email ${s.n} couldn’t be sent: ${s.error}`;
      }
      logTo(r, 'BeeBird', `Email ${s.n} didn’t send: ${s.error}`);
      return r;
    });
    throw err;
  }
  await countSent(accountId, rec.owner);
  const saved = await withLead(accountId, key, (r) => {
    const s = r?.steps?.find((x) => x.n === step.n);
    if (!r || !s) return null;
    Object.assign(s, {
      status: 'sent',
      sentAt: sent.sentAt,
      conversationId: sent.conversationId,
      internetMessageId: sent.internetMessageId,
      error: '',
    });
    if (s.n === 1) r.conversationId = sent.conversationId;
    r.waiting = '';
    r.stage = r.steps!.some((x) => x.status === 'approved')
      ? 'running'
      : 'finished';
    r.lastSentAt = sent.sentAt;
    logTo(r, 'BeeBird', `Sent email ${s.n} to ${r.contact?.email}`);
    return r;
  });
  if (step.n === 1) await moveDeal(accountId, rec, 'contacted');
  console.info(`[beebird] sent email ${step.n} for ${key} from ${rec.owner}`);
  return saved;
}

/* ---------- replies ---------- */

const RULES: [string, RegExp][] = [
  [
    'opt_out',
    /\b(unsubscribe|remove me|take me off|stop (emailing|writing|contacting)|do not (contact|email|write)|don'?t (contact|email|write)|not interested|no,? thanks?|no thank you|please stop)\b/i,
  ],
  [
    'not_now',
    /\b(not (right )?now|maybe later|next (quarter|year|month)|in a few (weeks|months)|after (diwali|pongal|the (launch|quarter|festive))|circle back|reach out (later|again)|not at the moment|no budget)\b/i,
  ],
  [
    'interested',
    /\b(interested|let'?s (talk|connect|discuss|meet|chat|speak)|call me|give me a call|schedule|set up (a )?(call|meeting)|book (a )?(call|slot)|send (me |us )?(the |your )?(details|proposal|deck|credentials|portfolio|pricing|rates|quote)|what (are|is|would be) your (rates|pricing|cost|fees?)|sounds (good|interesting)|happy to (talk|chat|connect|meet)|when are you (free|available))\b/i,
  ],
];
export const REPLY_LABEL: Record<string, string> = {
  interested: 'Interested',
  question: 'Has a question',
  not_now: 'Not now',
  opt_out: 'Don’t contact again',
  reply: 'Replied',
  auto: 'Automatic reply',
};

/** What a reply says by the rules alone (opt-outs first, so "not interested" never reads as interested) */
export function replyKindByRules(text: string): string {
  for (const [k, re] of RULES) if (re.test(text)) return k;
  return 'reply';
}

/** What a reply means. Rules only, unless BeeBird runs on Claude (Gemini's free tier must not see client emails). */
async function readReply(accountId: string, text: string) {
  let kind = replyKindByRules(text);
  let summary = '';
  const ai = await aiStatus(accountId).catch(() => null);
  if (ai?.ready && ai.provider === 'claude') {
    try {
      const out = await aiGenerate(accountId, {
        system:
          'You sort replies to an agency’s sales emails. Be literal: if unsure, say "reply".',
        prompt: `A company replied to our email:\n"""\n${text.slice(0, 3000)}\n"""\nSay what they mean: kind is one of interested, question, not_now, opt_out, reply. summary: one plain sentence for our staff.`,
        schema: S({
          kind: {
            type: 'string',
            enum: ['interested', 'question', 'not_now', 'opt_out', 'reply'],
          },
          summary: str,
        }),
        maxTokens: 400,
      });
      const k = String(out.json?.kind ?? '');
      if (REPLY_LABEL[k]) kind = k;
      summary = clip(out.json?.summary, 300);
    } catch {
      /* the rules' answer stands */
    }
  }
  return { kind, summary };
}

/** Looks for replies in a lead's thread; the first real reply stops the sequence */
export async function checkReplies(
  accountId: string,
  key: string
): Promise<BeeRecord | null> {
  const rec = await getLead(accountId, key);
  if (
    !rec?.conversationId ||
    !['running', 'finished', 'approved'].includes(rec.stage)
  )
    return rec;
  if (Date.now() - (rec.lastSentAt ?? 0) > REPLY_WATCH_MS) return rec;
  const since = rec.steps?.[0]?.sentAt ?? 0;
  let found;
  try {
    found = await repliesIn(accountId, rec.owner, rec.conversationId, since);
  } catch (err) {
    console.error(
      `[beebird] reading replies for ${key} failed:`,
      (err as Error).message
    );
    return rec;
  }
  const seen = new Set(rec.seenReplies ?? []);
  const fresh = found.filter((m) => !seen.has(m.id));
  if (!fresh.length) return rec;
  const real = fresh.find((m) => !m.auto);
  const meaning = real
    ? await readReply(accountId, `${real.subject}\n${real.preview}`)
    : null;
  const out = await withLead(accountId, key, (r) => {
    if (!r) return null;
    r.seenReplies = [...(r.seenReplies ?? []), ...fresh.map((m) => m.id)].slice(
      -50
    );
    for (const m of fresh.filter((x) => x.auto))
      logTo(
        r,
        'BeeBird',
        `Automatic reply from ${m.from} (${clip(m.subject, 80)}); follow-ups carry on`
      );
    if (real && meaning) {
      for (const s of r.steps ?? [])
        if (s.status === 'approved') s.status = 'skipped';
      r.stage = 'replied';
      r.reply = {
        id: real.id,
        at: real.at,
        from: real.from,
        fromName: real.fromName,
        subject: clip(real.subject, 200),
        preview: clip(real.preview, 1000),
        webLink: real.webLink,
        kind: meaning.kind,
        summary: meaning.summary,
        handled: false,
      };
      logTo(
        r,
        'BeeBird',
        `${REPLY_LABEL[meaning.kind]}: reply from ${real.from}. Follow-ups stopped.`
      );
    }
    return r;
  });
  if (real && meaning) {
    if (meaning.kind === 'opt_out')
      await optOut(
        accountId,
        real.from,
        'BeeBird',
        `Replied to ${rec.company}: ${clip(real.preview, 120)}`
      ).catch(() => {});
    if (meaning.kind === 'interested') await moveDeal(accountId, rec, 'talks');
    await notifyOwner(
      accountId,
      rec.owner,
      `${rec.company} replied: ${REPLY_LABEL[meaning.kind]}`,
      meaning.summary || clip(real.preview, 200),
      key
    );
  }
  return out;
}

/** A bell notification for the lead's owner (best effort) */
async function notifyOwner(
  accountId: string,
  ownerEmail: string,
  title: string,
  body: string,
  key: string
) {
  const db = supabaseAdmin();
  const { data: p } = await db
    .from('profiles')
    .select('user_id')
    .eq('account_id', accountId)
    .ilike('email', ownerEmail)
    .maybeSingle();
  if (!p?.user_id) return;
  const { error } = await db.from('notifications').insert({
    account_id: accountId,
    user_id: p.user_id,
    type: 'beebird',
    title: clip(title, 200),
    body: clip(body, 500),
    lead_key: key,
  });
  if (error) console.warn('[beebird] notification failed:', error.message);
}

/* ---------- the tick ---------- */

const t = globalThis as unknown as {
  __bbTick?: { running: Promise<TickReport> | null };
};
const tickState = (t.__bbTick ??= { running: null });

export interface TickReport {
  at: number;
  checked: number;
  sent: number;
  replies: number;
  waiting: number;
  errors: number;
}

/** One round over every account's active leads: replies first, then what's due */
export async function tick(): Promise<TickReport> {
  if (tickState.running) return tickState.running;
  tickState.running = (async () => {
    const report: TickReport = {
      at: Date.now(),
      checked: 0,
      sent: 0,
      replies: 0,
      waiting: 0,
      errors: 0,
    };
    for (const { accountId, rec } of await leadsInStages(null, [
      'approved',
      'running',
      'finished',
    ])) {
      try {
        report.checked++;
        if (rec.stage !== 'approved') {
          const after = await checkReplies(accountId, rec.key);
          if (after?.stage === 'replied') {
            report.replies++;
            continue;
          }
        }
        const res = await sendDue(accountId, rec.key);
        if (res && 'waiting' in res) report.waiting++;
        else if (res) report.sent++;
      } catch (err) {
        report.errors++;
        console.error(
          `[beebird] tick failed for ${rec.key}:`,
          (err as Error).message
        );
      }
    }
    return report;
  })();
  try {
    return await tickState.running;
  } finally {
    tickState.running = null;
  }
}

/* ---------- pitch page visits ---------- */

/** A visit to a pitch page (not by staff). The owner hears about it, at most twice a day. */
export async function pitchViewed(accountId: string, key: string) {
  let alert: BeeRecord | null = null;
  await withLead(accountId, key, (rec) => {
    if (!rec?.pitch?.published) return null;
    const p = rec.pitch;
    p.views = (p.views ?? 0) + 1;
    p.lastViewAt = Date.now();
    p.viewLog = [...(p.viewLog ?? []), Date.now()].slice(-30);
    if (!p.alertedAt || Date.now() - p.alertedAt > 12 * 3600 * 1000) {
      p.alertedAt = Date.now();
      alert = rec;
    }
    return rec;
  });
  const a = alert as BeeRecord | null;
  if (a?.owner) {
    await notifyOwner(
      accountId,
      a.owner,
      `${a.company} is looking at your pitch page`,
      `${a.pitch?.views ?? 1} ${a.pitch?.views === 1 ? 'visit' : 'visits'} so far. A good moment for a call or a short note.`,
      key
    );
  }
}
