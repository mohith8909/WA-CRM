// ============================================================
// Phase 3: the one-time copy of the website's staff area into the CRM
// (`crm import-website`). Reads the website's /api/radar/export and:
//
//   lead status, owner, value, next step, notes  → the lead's deal
//   follow-up date                               → radar_leads.follow_up
//   leads no longer in the news                  → radar_leads (in_news false)
//   BeeBird records, playbook, opt-outs, checks  → beebird_leads / beebird_kv
//   attachments                                  → beebird_files
//   opportunity links staff added                → radar_leads (added_by set)
//
// Safe to run again: everything is an upsert keyed the same way. But a
// second run rewrites deal notes from the website, so run it before staff
// start working leads in the CRM.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import { saveLeadDeal } from '@/lib/api/v1/lead-deal';
import {
  LEAD_STATUSES,
  type LeadInput,
  type LeadStatus,
} from '@/lib/api/v1/leads';
import type { BeeRecord } from '@/lib/beebird/types';
import { okFileId, sniff, cleanName, FILE_MAX } from '@/lib/beebird/files';
import { KIND_LABEL, OPP_KINDS, type OppKind } from '@/lib/radar/feed';

const KEY = /^[\p{L}\p{N}]{1,100}$/u;
const SLUG = /^[a-z0-9-]{3,60}$/;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;

interface WebsiteState {
  key: string;
  company: string;
  status?: string;
  owner?: string | null;
  followUp?: number | null;
  value?: number | null;
  nextStep?: string | null;
}
interface WebsiteNote {
  author?: string;
  authorName?: string;
  body: string;
  at: number;
}
export interface WebsiteExport {
  states?: WebsiteState[];
  notes?: Record<string, WebsiteNote[]>;
  beebird?: BeeRecord[];
  playbook?: Record<string, unknown> | null;
  optouts?: Record<string, unknown>;
  checks?: Record<string, unknown>;
  files?: {
    id: string;
    name: string;
    type: string;
    size: number;
    by?: string;
    at?: number;
    data: string;
  }[];
  /** opportunity links staff added on the website's Opportunities page */
  oppsAdded?: {
    key: string;
    kind?: string;
    url?: string;
    title?: string;
    org?: string | null;
    date?: number | null;
    dateEnd?: number | null;
    addedBy?: string;
    addedByName?: string;
    addedAt?: number;
    removed?: boolean;
  }[];
}

const OPP_WEIGHT: Record<OppKind, number> = {
  brief: 5,
  sponsor: 4,
  event: 3,
  opening: 3,
};

/** A date in India from the website's milliseconds */
export const indiaDay = (ms: number) =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** "12 Dec 2026, Asha: called, they want a deck" lines, oldest first */
export function notesText(notes: WebsiteNote[] = []): string | null {
  const lines = [...notes]
    .sort((a, b) => a.at - b.at)
    .map(
      (n) =>
        `${new Date(n.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}, ${n.authorName || n.author || 'staff'}: ${String(n.body).trim()}`
    );
  return lines.length ? lines.join('\n').slice(-4000) : null;
}

export interface ImportPlan {
  deals: LeadInput[];
  leads: {
    key: string;
    company: string;
    followUp: string | null;
    kind: OppKind | null;
  }[];
  /** whole radar_leads rows for links staff added (account_id filled in on apply) */
  added: Record<string, unknown>[];
  bee: BeeRecord[];
  kv: { key: string; value: string }[];
  files: {
    id: string;
    name: string;
    type: string;
    size: number;
    data_b64: string;
    added_by: string;
  }[];
  skipped: string[];
}

/** Turns the website's export into rows. Bad entries are listed in `skipped`, not fatal. */
export function planImport(x: WebsiteExport): ImportPlan {
  const plan: ImportPlan = {
    deals: [],
    leads: [],
    added: [],
    bee: [],
    kv: [],
    files: [],
    skipped: [],
  };
  for (const s of x.states ?? []) {
    if (!s || !KEY.test(String(s.key)) || !String(s.company ?? '').trim()) {
      plan.skipped.push(`lead ${String(s?.key)}`);
      continue;
    }
    const company = String(s.company).trim().slice(0, 200);
    const status = (LEAD_STATUSES as readonly string[]).includes(
      String(s.status)
    )
      ? (s.status as LeadStatus)
      : 'new';
    const notes = notesText(x.notes?.[s.key]);
    const value =
      typeof s.value === 'number' && s.value >= 0 && s.value <= 10_000_000_000
        ? s.value
        : null;
    const owner = s.owner && EMAIL.test(s.owner) ? s.owner.toLowerCase() : null;
    plan.leads.push({
      key: s.key,
      company,
      followUp:
        typeof s.followUp === 'number' && s.followUp > 0
          ? indiaDay(s.followUp)
          : null,
      // an opportunity no longer in the news: its kind is lost, as on the website
      kind: s.key.startsWith('opp') ? 'event' : null,
    });
    // an untouched "new" lead needs no deal
    if (status === 'new' && !owner && value === null && !notes && !s.nextStep)
      continue;
    plan.deals.push({
      ref: s.key,
      company,
      status,
      contactName: null,
      email: null,
      phone: null,
      value,
      currency: null,
      ownerEmail: owner,
      nextStep: s.nextStep ? String(s.nextStep).slice(0, 200) : null,
      notes,
      link: null,
      pipeline: null,
    });
  }
  for (const a of x.oppsAdded ?? []) {
    if (a?.removed) continue;
    const kind = a?.kind as OppKind;
    const title = String(a?.title ?? '')
      .trim()
      .slice(0, 200);
    if (
      !a ||
      !/^opp[a-z0-9]{6,40}$/.test(String(a.key)) ||
      !OPP_KINDS.includes(kind) ||
      !title ||
      !/^https?:\/\//i.test(String(a.url))
    ) {
      plan.skipped.push(`opportunity ${String(a?.key)}`);
      continue;
    }
    let host = 'Link';
    try {
      host = new URL(String(a.url)).hostname.replace(/^www\./, '');
    } catch {
      /* kept as Link */
    }
    const at =
      typeof a.addedAt === 'number' ? new Date(a.addedAt).toISOString() : null;
    const day = (ms: unknown) =>
      typeof ms === 'number' && ms > 0 ? indiaDay(ms) : null;
    plan.added.push({
      key: a.key,
      company: title,
      kind,
      org: a.org ? String(a.org).slice(0, 200) : null,
      starts_on: day(a.date),
      ends_on: day(a.dateEnd ?? a.date),
      score: OPP_WEIGHT[kind] + 3,
      level: 'watch',
      types: [kind],
      signals: [
        {
          type: kind,
          label: KIND_LABEL[kind],
          title,
          link: String(a.url),
          source: host,
          date: at,
        },
      ],
      latest: at,
      in_news: true,
      added_by:
        `${String(a.addedByName || '').slice(0, 80)} <${String(a.addedBy || '').slice(0, 120)}>`.trim(),
    });
  }
  for (const r of x.beebird ?? []) {
    if (
      !r ||
      !KEY.test(String(r.key)) ||
      !r.company ||
      !r.stage ||
      (r.pitch?.slug && !SLUG.test(r.pitch.slug))
    ) {
      plan.skipped.push(`BeeBird ${String(r?.key)}`);
      continue;
    }
    plan.bee.push(r);
  }
  if (x.playbook && typeof x.playbook === 'object')
    plan.kv.push({ key: 'playbook', value: JSON.stringify(x.playbook) });
  for (const [email, v] of Object.entries(x.optouts ?? {})) {
    if (EMAIL.test(email))
      plan.kv.push({
        key: `optout:${email.toLowerCase()}`,
        value: JSON.stringify(v ?? {}),
      });
  }
  for (const [email, v] of Object.entries(x.checks ?? {})) {
    if (EMAIL.test(email) && v)
      plan.kv.push({
        key: `check:${email.toLowerCase()}`,
        value: JSON.stringify(v),
      });
  }
  for (const f of x.files ?? []) {
    const data =
      typeof f?.data === 'string'
        ? Buffer.from(f.data, 'base64')
        : Buffer.alloc(0);
    const kind =
      data.length && data.length <= FILE_MAX ? sniff(data, f.name) : null;
    if (!okFileId(f?.id) || !kind) {
      plan.skipped.push(`file ${String(f?.name)}`);
      continue;
    }
    plan.files.push({
      id: f.id,
      name: cleanName(f.name, kind.ext),
      type: kind.type,
      size: data.length,
      data_b64: data.toString('base64'),
      added_by: String(f.by ?? '').slice(0, 120),
    });
  }
  return plan;
}

export interface ImportReport {
  deals: number;
  leads: number;
  beebird: number;
  settings: number;
  files: number;
  skipped: string[];
  failed: string[];
  /** lead owners with no CRM account yet: their deals have no owner until they sign in and are assigned */
  ownersMissing: string[];
}

/** Writes the plan with the service role. One bad deal doesn't stop the rest. */
export async function applyImport(
  db: SupabaseClient,
  accountId: string,
  plan: ImportPlan
): Promise<ImportReport> {
  const report: ImportReport = {
    deals: 0,
    leads: 0,
    beebird: 0,
    settings: 0,
    files: 0,
    skipped: plan.skipped,
    failed: [],
    ownersMissing: [],
  };
  const { data: people } = await db
    .from('profiles')
    .select('email')
    .eq('account_id', accountId);
  const known = new Set(
    (people ?? []).map((p) => String(p.email).toLowerCase())
  );
  report.ownersMissing = [
    ...new Set(
      plan.deals
        .map((d) => d.ownerEmail)
        .filter((e): e is string => !!e && !known.has(e))
    ),
  ];
  const must = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };

  if (plan.added.length) {
    const { error } = await db.from('radar_leads').upsert(
      plan.added.map((r) => ({ account_id: accountId, ...r })),
      { onConflict: 'account_id,key' }
    );
    must('opportunity links', error);
  }

  // leads that dropped out of the news stay listed; the feed fills in the rest
  if (plan.leads.length) {
    const { error } = await db.from('radar_leads').upsert(
      plan.leads.map((l) => ({
        account_id: accountId,
        key: l.key,
        company: l.company,
        kind: l.kind,
        in_news: false,
      })),
      { onConflict: 'account_id,key', ignoreDuplicates: true }
    );
    must('radar leads', error);
    for (const l of plan.leads.filter((x) => x.followUp)) {
      const { error: e } = await db
        .from('radar_leads')
        .update({ follow_up: l.followUp })
        .eq('account_id', accountId)
        .eq('key', l.key);
      if (e) report.failed.push(`follow-up ${l.key}: ${e.message}`);
    }
    report.leads = plan.leads.length;
  }

  for (const d of plan.deals) {
    try {
      await saveLeadDeal(db, accountId, d);
      report.deals++;
    } catch (err) {
      report.failed.push(`deal ${d.ref}: ${(err as Error).message}`);
    }
  }

  if (plan.bee.length) {
    const { error } = await db.from('beebird_leads').upsert(
      plan.bee.map((r) => ({
        account_id: accountId,
        key: r.key,
        record: r,
        stage: r.stage,
        slug: r.pitch?.slug || null,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'account_id,key' }
    );
    must('BeeBird records', error);
    report.beebird = plan.bee.length;
  }
  if (plan.kv.length) {
    const { error } = await db
      .from('beebird_kv')
      .upsert(
        plan.kv.map((r) => ({
          account_id: accountId,
          ...r,
          updated_at: new Date().toISOString(),
        }))
      );
    must('BeeBird settings', error);
    report.settings = plan.kv.length;
  }
  for (const f of plan.files) {
    const { error } = await db
      .from('beebird_files')
      .upsert(
        { account_id: accountId, ...f },
        { onConflict: 'account_id,id', ignoreDuplicates: true }
      );
    if (error) report.failed.push(`file ${f.name}: ${error.message}`);
    else report.files++;
  }
  return report;
}
