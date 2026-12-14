// ============================================================
// Lead Radar feed: the agency website reads the news and scores
// leads; the CRM copies them into radar_leads (migration 076).
//
// Settings: RADAR_FEED_URL (default the website's /api/radar/feed)
// and RADAR_FEED_KEY (same value as the website's setting).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

export const RADAR_FEED_URL_DEFAULT =
  'https://brandtomandbrandter.com/api/radar/feed';

/** The agency's account: RADAR_ACCOUNT_ID, else the oldest account (this CRM is one agency) */
export async function agencyAccountId(db: SupabaseClient): Promise<string> {
  if (process.env.RADAR_ACCOUNT_ID) return process.env.RADAR_ACCOUNT_ID;
  const { data } = await db
    .from('accounts')
    .select('id')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data?.id as string | undefined) ?? '';
}

export function feedUrl(): string {
  return process.env.RADAR_FEED_URL || RADAR_FEED_URL_DEFAULT;
}

export function feedHeaders(): Record<string, string> {
  const key = process.env.RADAR_FEED_KEY;
  if (!key) throw new Error('RADAR_FEED_KEY is not set');
  return {
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
  };
}

export interface RadarSignal {
  type: string;
  label: string;
  title: string;
  link: string;
  source: string | null;
  date: string | null;
}

export const OPP_KINDS = ['brief', 'sponsor', 'event', 'opening'] as const;
export type OppKind = (typeof OPP_KINDS)[number];
export const KIND_LABEL: Record<OppKind, string> = {
  brief: 'Open brief or tender',
  sponsor: 'Event sponsor',
  event: 'Event coming up',
  opening: 'Opening or launch',
};

export interface RadarRow {
  account_id: string;
  key: string;
  company: string;
  score: number;
  level: 'hot' | 'warm' | 'watch';
  south: boolean;
  cities: string[];
  states: string[];
  types: string[];
  topics: string[];
  signals: RadarSignal[];
  contacts: unknown;
  latest: string | null;
  in_news: boolean;
  synced_at: string;
  /** set for opportunities, null for companies */
  kind: OppKind | null;
  org: string | null;
  starts_on: string | null;
  ends_on: string | null;
}

const strings = (v: unknown, max = 20): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .slice(0, max)
        .map((x) => x.slice(0, 120))
    : [];

const isoDate = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const KEY = /^[\p{L}\p{N}]{1,100}$/u;
const day = (v: unknown) => isoDate(v)?.slice(0, 10) ?? null;
const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Turns the website's feed into rows. Bad entries are skipped, not fatal. */
export function toRows(
  feed: unknown,
  accountId: string,
  now = new Date()
): RadarRow[] {
  const f = (feed ?? {}) as {
    leads?: unknown;
    opportunities?: unknown;
    contacts?: Record<string, unknown>;
    signals?: Record<string, string>;
  };
  const labels = f.signals ?? {};
  const contacts = f.contacts ?? {};
  const out = new Map<string, RadarRow>();
  for (const raw of Array.isArray(f.leads) ? f.leads : []) {
    if (!raw || typeof raw !== 'object') continue;
    const l = raw as Record<string, unknown>;
    const key = typeof l.key === 'string' ? l.key : '';
    const company =
      typeof l.company === 'string' ? l.company.trim().slice(0, 200) : '';
    if (!KEY.test(key) || !company) continue;
    const level = ['hot', 'warm', 'watch'].includes(l.level as string)
      ? (l.level as RadarRow['level'])
      : 'watch';
    const score = Number(l.score);
    const signals = (Array.isArray(l.signals) ? l.signals : [])
      .slice(0, 8)
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .map((s) => ({
        type: String(s.type ?? ''),
        label: labels[String(s.type)] ?? String(s.type ?? ''),
        title: String(s.title ?? '').slice(0, 300),
        // links open in staff browsers: only http(s)
        link: /^https?:\/\//i.test(String(s.link)) ? String(s.link) : '',
        source: typeof s.source === 'string' ? s.source.slice(0, 120) : null,
        date: isoDate(s.date),
      }));
    out.set(key, {
      account_id: accountId,
      key,
      company,
      score: Number.isFinite(score) ? Math.round(score * 100) / 100 : 0,
      level,
      south: l.south === true,
      cities: strings(l.cities),
      states: strings(l.states),
      types: strings(l.types),
      topics: strings(l.topics),
      signals,
      contacts: contacts[key] ?? null,
      latest: isoDate(l.latest),
      in_news: true,
      synced_at: now.toISOString(),
      kind: null,
      org: null,
      starts_on: null,
      ends_on: null,
    });
  }
  // Opportunities: keys start with "opp", so they never clash with a company's
  for (const raw of Array.isArray(f.opportunities) ? f.opportunities : []) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    const key = typeof o.key === 'string' ? o.key : '';
    const kind = o.kind as OppKind;
    const name = text(o.name, 200);
    if (
      !KEY.test(key) ||
      !key.startsWith('opp') ||
      !OPP_KINDS.includes(kind) ||
      !name ||
      out.has(key)
    )
      continue;
    const score = Number(o.score);
    const date = (o.date ?? null) as { start?: unknown; end?: unknown } | null;
    out.set(key, {
      account_id: accountId,
      key,
      company: name,
      score: Number.isFinite(score) ? Math.round(score * 100) / 100 : 0,
      level: 'watch',
      south: o.south === true,
      cities: strings(o.cities),
      states: strings(o.states),
      types: [kind],
      topics: [],
      signals: (Array.isArray(o.sources) ? o.sources : [])
        .slice(0, 8)
        .filter(
          (s): s is Record<string, unknown> => !!s && typeof s === 'object'
        )
        .map((s) => ({
          type: kind,
          label: KIND_LABEL[kind],
          title: String(s.title ?? '').slice(0, 300),
          link: /^https?:\/\//i.test(String(s.link)) ? String(s.link) : '',
          source: typeof s.source === 'string' ? s.source.slice(0, 120) : null,
          date: isoDate(s.date),
        })),
      contacts: null,
      latest: isoDate(o.latest),
      in_news: true,
      synced_at: now.toISOString(),
      kind,
      org: text(o.org, 200) || null,
      starts_on: day(date?.start),
      ends_on: day(date?.end ?? date?.start),
    });
  }
  return [...out.values()];
}
