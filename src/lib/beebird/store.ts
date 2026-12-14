// ============================================================
// What BeeBird keeps (migration 077). Server only; every call is
// scoped to one account and uses the service role.
//
//   beebird_leads  one lead's outreach: brief, contact, emails, pitch, reply
//   beebird_kv     playbook · optout:<email> · paused · sent:<mailbox>:<day>
//                  · check:<email> · ai:<day> · outlook:<email>
// ============================================================

import crypto from 'node:crypto';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import type { BeeRecord } from './types';

const db = () => supabaseAdmin();

/* ---------- key-value ---------- */

export async function kvGet(
  accountId: string,
  key: string
): Promise<string | null> {
  const { data, error } = await db()
    .from('beebird_kv')
    .select('value')
    .eq('account_id', accountId)
    .eq('key', key)
    .maybeSingle();
  if (error) throw new Error(`beebird_kv read: ${error.message}`);
  return (data?.value as string | undefined) ?? null;
}

export async function kvSet(
  accountId: string,
  key: string,
  value: string
): Promise<void> {
  const { error } = await db()
    .from('beebird_kv')
    .upsert({
      account_id: accountId,
      key,
      value,
      updated_at: new Date().toISOString(),
    });
  if (error) throw new Error(`beebird_kv write: ${error.message}`);
}

export async function kvDelete(accountId: string, key: string): Promise<void> {
  await db()
    .from('beebird_kv')
    .delete()
    .eq('account_id', accountId)
    .eq('key', key);
}

export const kvJson = async <T>(
  accountId: string,
  key: string
): Promise<T | null> => {
  try {
    const v = await kvGet(accountId, key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
};

/* ---------- one lead at a time ---------- */

// shortcut: in-memory locks hold because the CRM runs as one Node process on
// the VM; with several app servers, move this to a row lock or version check.
const g = globalThis as unknown as {
  __bbLocks?: Map<string, Promise<unknown>>;
};
const locks = (g.__bbLocks ??= new Map());

export async function getLead(
  accountId: string,
  key: string
): Promise<BeeRecord | null> {
  const { data } = await db()
    .from('beebird_leads')
    .select('record')
    .eq('account_id', accountId)
    .eq('key', key)
    .maybeSingle();
  return (data?.record as BeeRecord | undefined) ?? null;
}

async function saveLead(accountId: string, rec: BeeRecord): Promise<void> {
  const { error } = await db()
    .from('beebird_leads')
    .upsert({
      account_id: accountId,
      key: rec.key,
      record: rec,
      stage: rec.stage,
      slug: rec.pitch?.slug || null,
      updated_at: new Date().toISOString(),
    });
  if (error) throw new Error(`beebird_leads write: ${error.message}`);
}

/**
 * Reads a lead's record, lets fn change it, saves it. Changes to one lead run
 * one after another, so staff clicks and the tick never overwrite each other.
 * fn returns the record to save, or nothing to leave it as it was.
 */
export function withLead(
  accountId: string,
  key: string,
  fn: (
    rec: BeeRecord | null
  ) => BeeRecord | null | undefined | Promise<BeeRecord | null | undefined>
): Promise<BeeRecord | null> {
  const lockKey = `${accountId}:${key}`;
  const prev = locks.get(lockKey) ?? Promise.resolve();
  const job = prev
    .catch(() => {})
    .then(async () => {
      const rec = await getLead(accountId, key);
      const out = await fn(rec ? structuredClone(rec) : null);
      if (!out) return rec;
      out.updatedAt = Date.now();
      await saveLead(accountId, out);
      return out;
    });
  locks.set(lockKey, job);
  job
    .finally(() => {
      if (locks.get(lockKey) === job) locks.delete(lockKey);
    })
    .catch(() => {});
  return job;
}

export async function leadsInStages(
  accountId: string | null,
  stages: string[]
): Promise<{ accountId: string; rec: BeeRecord }[]> {
  let q = db()
    .from('beebird_leads')
    .select('account_id, record')
    .in('stage', stages);
  if (accountId) q = q.eq('account_id', accountId);
  const { data, error } = await q;
  if (error) throw new Error(`beebird_leads read: ${error.message}`);
  return (data ?? []).map((r) => ({
    accountId: r.account_id as string,
    rec: r.record as BeeRecord,
  }));
}

export async function leadForSlug(
  slug: string
): Promise<{ accountId: string; rec: BeeRecord } | null> {
  if (!okSlug(slug)) return null;
  const { data } = await db()
    .from('beebird_leads')
    .select('account_id, record')
    .eq('slug', slug)
    .maybeSingle();
  return data
    ? { accountId: data.account_id as string, rec: data.record as BeeRecord }
    : null;
}

/** A short line in the lead's history, newest last (kept to the last 60) */
export function logTo(rec: BeeRecord, by: string, what: string): void {
  rec.log ??= [];
  rec.log.push({ at: Date.now(), by, what: String(what).slice(0, 300) });
  if (rec.log.length > 60) rec.log.splice(0, rec.log.length - 60);
}

/* ---------- pitch page addresses ---------- */

const slugBase = (company: string) =>
  String(company || 'for-you')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '') || 'for-you';

export const okSlug = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-z0-9-]{3,60}$/.test(s);

/** A pitch page address nobody can guess: "navi-k3x9q" (unique by the column) */
export async function newSlug(company: string): Promise<string> {
  for (let n = 0; n < 5; n++) {
    const slug = `${slugBase(company)}-${crypto
      .randomBytes(6)
      .toString('base64url')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
      .slice(0, 5)}`;
    const { data } = await db()
      .from('beebird_leads')
      .select('key')
      .eq('slug', slug)
      .maybeSingle();
    if (!data && okSlug(slug)) return slug;
  }
  throw new Error('slug');
}

/* ---------- the playbook ---------- */

export const PLAYBOOK_FIELDS = [
  { id: 'services', max: 4000 },
  { id: 'proof', max: 5000 },
  { id: 'ideal', max: 2000 },
  { id: 'voice', max: 1000 },
  { id: 'signoff', max: 400 },
] as const;
export type PlaybookField = (typeof PLAYBOOK_FIELDS)[number]['id'];
export type Playbook = Record<PlaybookField, string> & {
  updatedAt: number;
  updatedBy: string;
};

export const DEFAULT_SIGNOFF =
  '{name}\nBrandtom & Brandter · Chennai\n+91 95850 50047 · brandtomandbrandter.com';

export async function getPlaybook(accountId: string): Promise<Playbook> {
  const p =
    (await kvJson<Record<string, unknown>>(accountId, 'playbook')) ?? {};
  const out = {
    updatedAt: Number(p.updatedAt) || 0,
    updatedBy: String(p.updatedBy ?? ''),
  } as Playbook;
  for (const f of PLAYBOOK_FIELDS) out[f.id] = String(p[f.id] ?? '');
  return out;
}

export async function savePlaybook(
  accountId: string,
  by: string,
  values: Record<string, unknown>
): Promise<Playbook> {
  const out = { updatedAt: Date.now(), updatedBy: by } as Playbook;
  for (const f of PLAYBOOK_FIELDS)
    out[f.id] = String(values?.[f.id] ?? '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, f.max);
  await kvSet(accountId, 'playbook', JSON.stringify(out));
  return out;
}

/** True once the parts BeeBird can't sell without are filled in */
export const playbookReady = (p: Partial<Playbook> | null) =>
  Boolean(p?.services?.trim() && p?.proof?.trim());

/* ---------- opt-outs, pause, daily count ---------- */

const emailKey = (e: unknown) =>
  String(e ?? '')
    .trim()
    .toLowerCase();

export async function isOptedOut(
  accountId: string,
  email: string | undefined
): Promise<boolean> {
  return Boolean(
    email && (await kvGet(accountId, `optout:${emailKey(email)}`))
  );
}
export async function optOut(
  accountId: string,
  email: string,
  by: string,
  why: string
): Promise<void> {
  await kvSet(
    accountId,
    `optout:${emailKey(email)}`,
    JSON.stringify({ at: Date.now(), by, why: String(why || '').slice(0, 200) })
  );
}

export async function isPaused(accountId: string): Promise<boolean> {
  return (await kvGet(accountId, 'paused')) === '1';
}
export async function setPaused(accountId: string, on: boolean): Promise<void> {
  await kvSet(accountId, 'paused', on ? '1' : '0');
}

export const today = (at = Date.now()) =>
  new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const dailyCap = () =>
  Math.max(1, Number(process.env.BEEBIRD_DAILY_CAP) || 25);
const sentKey = (mailbox: string) => `sent:${emailKey(mailbox)}:${today()}`;
export async function sentToday(
  accountId: string,
  mailbox: string
): Promise<number> {
  return Number(await kvGet(accountId, sentKey(mailbox))) || 0;
}
export async function countSent(
  accountId: string,
  mailbox: string
): Promise<void> {
  await kvSet(
    accountId,
    sentKey(mailbox),
    String((await sentToday(accountId, mailbox)) + 1)
  );
}

/**
 * Indian office hours, when BeeBird sends: Monday to Saturday, 10 am to 6 pm.
 * BEEBIRD_ANY_HOUR=1 lifts this (for testing only).
 */
export function inOfficeHours(at = Date.now()): boolean {
  if (process.env.BEEBIRD_ANY_HOUR === '1') return true;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      hour: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value])
  );
  const h = Number(parts.hour);
  return parts.weekday !== 'Sun' && h >= 10 && h < 18;
}
