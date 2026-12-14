// ============================================================
// Lead Radar's morning email, moved from the website (lib/staff/digest.js).
//
// Every morning except Sunday, from 9 am India time, each person who can open
// Lead Radar (and hasn't switched the email off) gets: follow-ups due on their
// leads, news on leads assigned to them, new hot and warm leads nobody has
// picked up, and new opportunities. Nothing new, no email.
//
// It goes from their own Outlook to themselves (the one BeeBird connects).
// Without Outlook connected, they get the same summary in the bell instead.
// Runs from `crm tick radar`; the first run after 9 claims the day.
//
// Settings: RADAR_DIGEST=off stops it; RADAR_DIGEST_HOUR (default 9).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  statusOfDeal,
  type LeadStatus,
  type StageLite,
} from '@/lib/api/v1/leads';
import { allowedScreens } from '@/lib/navigation/screens';
import { kvGet, kvSet } from '@/lib/beebird/store';
import { esc, mailboxReady, sendMail } from '@/lib/beebird/outlook';
import { KIND_LABEL, type OppKind, type RadarSignal } from '@/lib/radar/feed';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_NEW = 12;
const MAX_OPPS = 8;

export interface DigestLead {
  key: string;
  company: string;
  level: 'hot' | 'warm' | 'watch';
  kind: OppKind | null;
  org: string | null;
  south: boolean;
  signals: RadarSignal[];
  latest: string | null;
  follow_up: string | null;
  starts_on: string | null;
  ends_on: string | null;
  score: number;
}
/** a lead's deal, reduced to what the email needs */
export interface DigestDeal {
  owner: string | null;
  status: LeadStatus;
}
export interface Picked {
  due: DigestLead[];
  mine: DigestLead[];
  fresh: DigestLead[];
  opps: DigestLead[];
}

const istParts = (ms: number) => {
  const d = new Date(ms + 5.5 * 3600 * 1000); // India time, no daylight saving
  return {
    day: d.toISOString().slice(0, 10),
    hour: d.getUTCHours(),
    weekday: d.getUTCDay(),
  };
};
const after = (iso: string | null, since: number) =>
  !!iso && Date.parse(iso) > since;

/** What one person's email holds. `today` is India's date (YYYY-MM-DD). */
export function pickFor(
  userId: string,
  leads: DigestLead[],
  deals: Record<string, DigestDeal>,
  since: number,
  today: string
): Picked {
  const free = (l: DigestLead) => {
    const d = deals[l.key];
    return !d || (d.status === 'new' && !d.owner);
  };
  const mineAll = leads.filter((l) => deals[l.key]?.owner === userId);
  return {
    due: mineAll.filter((l) => {
      const s = deals[l.key].status;
      return (
        !!l.follow_up && l.follow_up <= today && s !== 'won' && s !== 'nofit'
      );
    }),
    mine: mineAll.filter((l) => !l.kind && after(l.latest, since)),
    fresh: leads
      .filter(
        (l) =>
          !l.kind && l.level !== 'watch' && after(l.latest, since) && free(l)
      )
      .slice(0, MAX_NEW),
    opps: leads
      .filter(
        (l) =>
          l.kind &&
          after(l.latest, since) &&
          free(l) &&
          (!l.ends_on || l.ends_on >= today)
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_OPPS),
  };
}

export const isEmpty = (p: Picked) =>
  !p.due.length && !p.mine.length && !p.fresh.length && !p.opps.length;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** Subject line, plain summary (for the bell) and the email itself */
export function render(
  name: string,
  p: Picked,
  radarUrl: string,
  since: number
) {
  const hot = p.fresh.filter((l) => l.level === 'hot').length;
  const warm = p.fresh.length - hot;
  const parts = [
    p.due.length ? plural(p.due.length, 'follow-up due', 'follow-ups due') : '',
    hot ? `${hot} hot` : '',
    warm ? `${warm} warm` : '',
    p.mine.length ? `news on ${p.mine.length} of your leads` : '',
    p.opps.length ? plural(p.opps.length, 'opportunity', 'opportunities') : '',
  ].filter(Boolean);
  const summary = parts.join(', ');
  const subject = `Lead Radar: ${summary}`;
  const link = (l: DigestLead) =>
    `${radarUrl}?q=${encodeURIComponent(l.company)}`;
  const story = (l: DigestLead) => {
    const s = l.signals.find((x) => after(x.date, since)) ?? l.signals[0];
    return s?.link
      ? `<br><a href="${esc(s.link)}" style="color:#4b505b;font-size:13px">${esc(s.title)}</a>${s.source ? ` <span style="color:#8a8f99;font-size:12px">· ${esc(s.source)}</span>` : ''}`
      : '';
  };
  const row = (l: DigestLead, extra = '') =>
    `<li style="margin:0 0 10px"><a href="${esc(link(l))}" style="color:#0a0a0f;font-weight:600">${esc(l.company)}</a>${extra}${story(l)}</li>`;
  const section = (title: string, items: string[]) =>
    items.length
      ? `<h2 style="font-size:13px;letter-spacing:.04em;color:#8a8f99;margin:22px 0 8px">${title}</h2><ul style="padding-left:18px;margin:0">${items.join('')}</ul>`
      : '';
  const first = name.split(' ')[0];
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0a0a0f;max-width:600px">
<p>Good morning${first ? `, ${esc(first)}` : ''}. ${esc(summary[0]?.toUpperCase() + summary.slice(1))}.</p>
${section(
  'FOLLOW-UPS DUE',
  p.due.map((l) =>
    row(
      l,
      ` <span style="color:#b3261e;font-size:13px">· ${esc(l.follow_up ?? '')}</span>`
    )
  )
)}
${section(
  'YOUR LEADS WITH NEWS',
  p.mine.map((l) => row(l))
)}
${section(
  'NEW LEADS',
  p.fresh.map((l) =>
    row(
      l,
      ` <span style="font-size:12px;color:${l.level === 'hot' ? '#b3261e' : '#9a5a00'}">${l.level.toUpperCase()}</span>${l.south ? ' <span style="font-size:12px;color:#006c9c">South India</span>' : ''}`
    )
  )
)}
${section(
  'OPPORTUNITIES',
  p.opps.map((l) =>
    row(
      l,
      ` <span style="font-size:12px;color:#8a8f99">· ${esc([KIND_LABEL[l.kind as OppKind], l.org, l.starts_on].filter(Boolean).join(' · '))}</span>`
    )
  )
)}
<p style="margin-top:22px"><a href="${esc(radarUrl)}" style="display:inline-block;background:#0a0a0f;color:#fff;padding:11px 20px;border-radius:100px;font-weight:600;text-decoration:none">Open Lead Radar</a></p>
<p style="font-size:12px;color:#8a8f99">Leads are read from news headlines, so check the story before reaching out. Switch this email off at the top of Lead Radar.</p>
</div>`;
  return { subject, summary, html };
}

export interface DigestReport {
  ran: boolean;
  why?: string;
  emailed: number;
  belled: number;
  empty: number;
  failed: string[];
}

/** Sends the morning email if it's time and nobody has yet today. `force` skips the clock. */
export async function runDigest(
  db: SupabaseClient,
  accountId: string,
  { now = Date.now(), force = false }: { now?: number; force?: boolean } = {}
): Promise<DigestReport> {
  const report: DigestReport = {
    ran: false,
    emailed: 0,
    belled: 0,
    empty: 0,
    failed: [],
  };
  if (process.env.RADAR_DIGEST === 'off') return { ...report, why: 'off' };
  const t = istParts(now);
  if (!force) {
    if (
      t.weekday === 0 ||
      t.hour < (Number(process.env.RADAR_DIGEST_HOUR) || 9)
    )
      return { ...report, why: 'not yet' };
    // the first run after 9 claims the day; a second copy of the server finds it taken
    const { error } = await db
      .from('beebird_kv')
      .insert({
        account_id: accountId,
        key: `digest:day:${t.day}`,
        value: String(now),
      });
    if (error) return { ...report, why: 'already sent' };
  }
  report.ran = true;
  const since = Number(await kvGet(accountId, 'digest:last')) || now - DAY_MS;

  const [l, d, people, depts, members] = await Promise.all([
    db
      .from('radar_leads')
      .select(
        'key, company, level, kind, org, south, signals, latest, follow_up, starts_on, ends_on, score'
      )
      .eq('account_id', accountId)
      .order('score', { ascending: false })
      .limit(2000),
    db
      .from('deals')
      .select('external_ref, assigned_to, status, stage_id, pipeline_id')
      .eq('account_id', accountId)
      .not('external_ref', 'is', null),
    db
      .from('profiles')
      .select('id, email, full_name, account_role')
      .eq('account_id', accountId),
    db
      .from('departments')
      .select('id, name, screens')
      .eq('account_id', accountId),
    db.from('department_members').select('department_id, user_id'),
  ]);
  if (l.error || d.error || people.error)
    throw new Error(
      `reading leads failed: ${(l.error ?? d.error ?? people.error)?.message}`
    );

  const dealRows = (d.data ?? []) as {
    external_ref: string;
    assigned_to: string | null;
    status: string | null;
    stage_id: string;
    pipeline_id: string;
  }[];
  const pipelineIds = [...new Set(dealRows.map((x) => x.pipeline_id))];
  const { data: stageRows } = pipelineIds.length
    ? await db
        .from('pipeline_stages')
        .select('id, name, position, pipeline_id')
        .in('pipeline_id', pipelineIds)
    : { data: [] };
  const stages: Record<string, StageLite[]> = {};
  for (const s of (stageRows ?? []) as (StageLite & { pipeline_id: string })[])
    (stages[s.pipeline_id] ??= []).push(s);
  const deals: Record<string, DigestDeal> = Object.fromEntries(
    dealRows.map((x) => [
      x.external_ref,
      {
        owner: x.assigned_to,
        status: statusOfDeal(stages[x.pipeline_id] ?? [], x),
      },
    ])
  );

  const departments = (depts.data ?? []) as {
    id: string;
    name: string;
    screens: string[] | null;
  }[];
  const deptIds = new Set(departments.map((x) => x.id));
  const memberRows = (
    (members.data ?? []) as { department_id: string; user_id: string }[]
  ).filter((m) => deptIds.has(m.department_id));
  const canOpenRadar = (p: { id: string; account_role: string | null }) => {
    const mine = new Set(
      memberRows.filter((m) => m.user_id === p.id).map((m) => m.department_id)
    );
    const allowed = allowedScreens({
      role: p.account_role,
      accountHasDepartments: departments.length > 0,
      myDepartments: departments.filter((x) => mine.has(x.id)),
    });
    return !allowed || allowed.has('lead-radar');
  };

  const radarUrl = `${(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '')}/lead-radar`;
  const today = t.day;
  const leads = (l.data ?? []) as DigestLead[];
  for (const p of (people.data ?? []) as {
    id: string;
    email: string;
    full_name: string | null;
    account_role: string | null;
  }[]) {
    if (!p.email || !canOpenRadar(p)) continue;
    if (await kvGet(accountId, `digest:off:${p.email.toLowerCase()}`)) continue;
    const picked = pickFor(p.id, leads, deals, since, today);
    if (isEmpty(picked)) {
      report.empty++;
      continue;
    }
    const msg = render(p.full_name ?? '', picked, radarUrl, since);
    try {
      if (await mailboxReady(accountId, p.email)) {
        await sendMail(accountId, p.email, {
          to: p.email,
          subject: msg.subject,
          html: msg.html,
        });
        report.emailed++;
        continue;
      }
    } catch (err) {
      report.failed.push(`${p.email}: ${(err as Error).message}`);
    }
    // no Outlook connected (or it failed): the bell
    const { error } = await db.from('notifications').insert({
      account_id: accountId,
      user_id: p.id,
      type: 'radar',
      title: 'Lead Radar this morning',
      body: msg.summary.slice(0, 500),
    });
    if (error) report.failed.push(`${p.email} bell: ${error.message}`);
    else report.belled++;
  }
  await kvSet(accountId, 'digest:last', String(now));
  return report;
}

/** The person's own switch, kept with BeeBird's server-only settings */
export async function digestOn(
  accountId: string,
  email: string
): Promise<boolean> {
  return !(await kvGet(accountId, `digest:off:${email.toLowerCase()}`));
}
