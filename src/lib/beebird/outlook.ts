// ============================================================
// BeeBird ↔ Outlook: each staff member connects their own Microsoft 365
// mailbox once, and BeeBird sends (and reads replies) as them through
// Microsoft Graph.
//
// Settings: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (an Entra app
// registration with the return address
// <NEXT_PUBLIC_SITE_URL>/api/beebird/outlook/callback) and these
// *delegated* Graph permissions with admin consent: User.Read, Mail.Send,
// Mail.ReadWrite, offline_access. Delegated means BeeBird can only use the
// mailbox of someone who connected it themselves.
//
// Saved per person (beebird_kv "outlook:<email>"): the mailbox, when it was
// connected, the last problem, and Microsoft's refresh key encrypted with
// ENCRYPTION_KEY. Access keys live in memory only, for under an hour.
// ============================================================

import crypto from 'node:crypto';
import { encrypt, decrypt } from '@/lib/whatsapp/encryption';
import { kvJson, kvSet, kvDelete } from './store';

export const OUTLOOK_FLOW_COOKIE = 'bb_outlook_flow';
const SCOPES = [
  'offline_access',
  'https://graph.microsoft.com/User.Read',
  'https://graph.microsoft.com/Mail.Send',
  'https://graph.microsoft.com/Mail.ReadWrite',
].join(' ');
const GRAPH = 'https://graph.microsoft.com/v1.0';
const kvKey = (email: string) => `outlook:${email.toLowerCase()}`;

interface MailboxRecord {
  account: string;
  name: string;
  connectedAt: number;
  token: string;
  problem: string;
  lastSentAt?: number;
}

const g = globalThis as unknown as {
  __bbOutlook?: {
    tokens: Map<string, { access: string; exp: number }>;
    refreshing: Map<string, Promise<string>>;
  };
};
const mem = (g.__bbOutlook ??= { tokens: new Map(), refreshing: new Map() });

function config() {
  return {
    tenant: process.env.MS_TENANT_ID || '',
    clientId: process.env.MS_CLIENT_ID || '',
    clientSecret: process.env.MS_CLIENT_SECRET || '',
  };
}

export function callbackUrl(): string {
  return `${(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '')}/api/beebird/outlook/callback`;
}

/** Whether Outlook connections can work on this server at all, and why not */
export function outlookSetup(): { ready: boolean; reason: string } {
  const c = config();
  if (!c.tenant || !c.clientId || !c.clientSecret) {
    return {
      ready: false,
      reason:
        'Outlook isn’t set up on the server (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET).',
    };
  }
  if (!/^[0-9a-f]{64}$/i.test(process.env.ENCRYPTION_KEY || '')) {
    return {
      ready: false,
      reason: 'ENCRYPTION_KEY must be set to keep mailbox keys encrypted.',
    };
  }
  return { ready: true, reason: '' };
}

const readRecord = (accountId: string, email: string) =>
  kvJson<MailboxRecord>(accountId, kvKey(email));
const writeRecord = (
  accountId: string,
  email: string,
  rec: MailboxRecord | null
) =>
  rec
    ? kvSet(accountId, kvKey(email), JSON.stringify(rec))
    : kvDelete(accountId, kvKey(email));

const sealRefresh = (refresh: string) => encrypt(JSON.stringify({ refresh }));
function openRefresh(token: string | undefined): string | null {
  if (!token) return null;
  try {
    return (JSON.parse(decrypt(token)) as { refresh?: string }).refresh ?? null;
  } catch {
    return null;
  }
}

export async function outlookStatus(accountId: string, email: string) {
  const rec = await readRecord(accountId, email);
  if (!rec?.token) return { connected: false, problem: rec?.problem || '' };
  return {
    connected: true,
    account: rec.account,
    connectedAt: rec.connectedAt,
    lastSentAt: rec.lastSentAt ?? null,
    problem: rec.problem || '',
  };
}

/* ---------- connecting: the Microsoft round trip ---------- */

interface Flow {
  state: string;
  verifier: string;
  email: string;
  accountId: string;
  exp: number;
}

/** Microsoft's consent page, plus the short-lived encrypted cookie tying the return to it */
export function startConnect(
  accountId: string,
  email: string
): { url: string; flow: string } {
  const { tenant, clientId } = config();
  const b64 = (b: Buffer) => b.toString('base64url');
  const state = b64(crypto.randomBytes(18));
  const verifier = b64(crypto.randomBytes(32));
  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');
  const url = new URL(
    `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`
  );
  url.search = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: callbackUrl(),
    response_mode: 'query',
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    login_hint: email,
  }).toString();
  const flow: Flow = {
    state,
    verifier,
    email: email.toLowerCase(),
    accountId,
    exp: Date.now() + 10 * 60 * 1000,
  };
  return { url: url.toString(), flow: encrypt(JSON.stringify(flow)) };
}

class OutlookError extends Error {
  detail = '';
}

async function tokenRequest(params: Record<string, string>) {
  const { tenant, clientId, clientSecret } = config();
  const res = await fetch(
    `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: SCOPES,
        ...params,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    }
  );
  const data = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok || !data.access_token) {
    const e = new OutlookError(
      data.error === 'invalid_grant'
        ? 'reconnect'
        : data.error === 'consent_required' || data.error === 'invalid_scope'
          ? 'consent'
          : 'microsoft'
    );
    e.detail =
      data.error_description?.split('\n')[0] ||
      data.error ||
      `HTTP ${res.status}`;
    throw e;
  }
  return data;
}

/**
 * Finishes connecting: swaps the code for keys, checks the mailbox belongs to
 * the signed-in person, and saves the refresh key encrypted. Throws a short
 * code: cancelled, expired, not_you, consent, microsoft.
 */
export async function finishConnect(
  params: URLSearchParams,
  flowCookie: string | undefined,
  me: { email: string; accountId: string }
) {
  if (params.get('error')) {
    const err = params.get('error');
    throw new Error(
      err === 'access_denied'
        ? 'cancelled'
        : err === 'consent_required' || err === 'invalid_scope'
          ? 'consent'
          : 'microsoft'
    );
  }
  let flow: Flow | null = null;
  try {
    flow = flowCookie ? (JSON.parse(decrypt(flowCookie)) as Flow) : null;
  } catch {
    flow = null;
  }
  if (!flow || flow.exp < Date.now() || flow.state !== params.get('state'))
    throw new Error('expired');
  if (me.email.toLowerCase() !== flow.email || me.accountId !== flow.accountId)
    throw new Error('not_you');

  const tokens = await tokenRequest({
    grant_type: 'authorization_code',
    code: params.get('code') || '',
    redirect_uri: callbackUrl(),
    code_verifier: flow.verifier,
  });
  if (!tokens.refresh_token) throw new Error('consent');

  // the mailbox must be this person's own
  const who = (await graphFetch(
    tokens.access_token,
    '/me?$select=mail,userPrincipalName,displayName'
  )) as Record<string, string>;
  const account = String(who.mail || who.userPrincipalName || '').toLowerCase();
  if (account !== flow.email) throw new Error('not_you');

  await writeRecord(flow.accountId, flow.email, {
    account,
    name: who.displayName || '',
    connectedAt: Date.now(),
    token: sealRefresh(tokens.refresh_token),
    problem: '',
  });
  mem.tokens.set(`${flow.accountId}:${flow.email}`, {
    access: tokens.access_token,
    exp: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 - 120_000,
  });
  console.info(`[beebird] Outlook connected: ${flow.email}`);
  return { account };
}

export async function disconnect(accountId: string, email: string) {
  mem.tokens.delete(`${accountId}:${email.toLowerCase()}`);
  await writeRecord(accountId, email, null);
}

/* ---------- using the mailbox ---------- */

async function accessToken(accountId: string, email: string): Promise<string> {
  const who = email.toLowerCase();
  const memKey = `${accountId}:${who}`;
  const cached = mem.tokens.get(memKey);
  if (cached && cached.exp > Date.now()) return cached.access;
  const running = mem.refreshing.get(memKey);
  if (running) return running;
  const job = (async () => {
    const rec = await readRecord(accountId, who);
    const refresh = openRefresh(rec?.token);
    if (!rec || !refresh) throw new Error('not_connected');
    try {
      const t = await tokenRequest({
        grant_type: 'refresh_token',
        refresh_token: refresh,
      });
      mem.tokens.set(memKey, {
        access: t.access_token,
        exp: Date.now() + (Number(t.expires_in) || 3600) * 1000 - 120_000,
      });
      // Microsoft hands out a new refresh key each time; keep the newest
      if (t.refresh_token && t.refresh_token !== refresh)
        await writeRecord(accountId, who, {
          ...rec,
          token: sealRefresh(t.refresh_token),
          problem: '',
        });
      else if (rec.problem)
        await writeRecord(accountId, who, { ...rec, problem: '' });
      return t.access_token;
    } catch (err) {
      const m = (err as Error).message;
      if (m === 'reconnect' || m === 'consent') {
        await writeRecord(accountId, who, {
          ...rec,
          problem: 'Microsoft asked for this mailbox to be connected again.',
        });
      }
      throw err;
    }
  })();
  mem.refreshing.set(memKey, job);
  try {
    return await job;
  } finally {
    mem.refreshing.delete(memKey);
  }
}

class GraphError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string | undefined
  ) {
    super(
      `Outlook ${status}${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`
    );
  }
}

async function graphFetch(
  access: string,
  path: string,
  { method = 'GET', body }: { method?: string; body?: unknown } = {}
): Promise<Record<string, unknown>> {
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${access}`,
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 202 || res.status === 204) return {};
  const data = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  > & { error?: { code?: string; message?: string } };
  if (!res.ok)
    throw new GraphError(res.status, data?.error?.code, data?.error?.message);
  return data;
}

const graph = async (
  accountId: string,
  email: string,
  path: string,
  opts?: { method?: string; body?: unknown }
) => graphFetch(await accessToken(accountId, email), path, opts);

type Recipient = string | { email: string; name?: string };
const recipients = (list: Recipient | Recipient[] | undefined) =>
  ([] as Recipient[])
    .concat(list ?? [])
    .filter(Boolean)
    .map((a) =>
      typeof a === 'string'
        ? { emailAddress: { address: a } }
        : { emailAddress: { address: a.email, name: a.name } }
    );

export interface MailFile {
  name: string;
  type: string;
  data: Buffer;
}

// Files go onto the draft one at a time before it's sent (each under 3 MB)
async function attachAll(
  accountId: string,
  who: string,
  messageId: string,
  files: MailFile[] = []
) {
  for (const f of files) {
    await graph(
      accountId,
      who,
      `/me/messages/${encodeURIComponent(messageId)}/attachments`,
      {
        method: 'POST',
        body: {
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: f.name,
          contentType: f.type,
          contentBytes: f.data.toString('base64'),
        },
      }
    ).catch(async (err) => {
      // don't leave a half-made draft in their Drafts folder; the send is tried again later
      await graph(
        accountId,
        who,
        `/me/messages/${encodeURIComponent(messageId)}`,
        { method: 'DELETE' }
      ).catch(() => {});
      throw err;
    });
  }
}

async function noteSent(accountId: string, who: string) {
  const rec = await readRecord(accountId, who);
  if (rec)
    await writeRecord(accountId, who, { ...rec, lastSentAt: Date.now() });
}

export interface Sent {
  conversationId: string;
  internetMessageId: string;
  sentAt: number;
}

/** Sends from a staff member's own mailbox (as a draft first, so its ids are known) */
export async function sendMail(
  accountId: string,
  email: string,
  {
    to,
    subject,
    html,
    files,
  }: {
    to: Recipient | Recipient[];
    subject: string;
    html: string;
    files?: MailFile[];
  }
): Promise<Sent> {
  const who = email.toLowerCase();
  const draft = await graph(accountId, who, '/me/messages', {
    method: 'POST',
    body: {
      subject: String(subject || '').slice(0, 250),
      body: { contentType: 'HTML', content: html },
      toRecipients: recipients(to),
    },
  });
  await attachAll(accountId, who, draft.id as string, files);
  await graph(
    accountId,
    who,
    `/me/messages/${encodeURIComponent(draft.id as string)}/send`,
    { method: 'POST' }
  );
  await noteSent(accountId, who);
  return {
    conversationId: draft.conversationId as string,
    internetMessageId: draft.internetMessageId as string,
    sentAt: Date.now(),
  };
}

export async function sendTest(
  accountId: string,
  me: { email: string; name: string }
) {
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0a0a0f">
<p>Hi ${esc(String(me.name || '').split(' ')[0] || 'there')},</p>
<p>BeeBird is connected to your Outlook. When you approve an email in the CRM, it will go out from this mailbox, and replies will come back here as usual.</p>
<p style="color:#5b616d;font-size:13px">You can disconnect any time from BeeBird in the CRM.</p>
</div>`;
  return sendMail(accountId, me.email, {
    to: me.email,
    subject: 'BeeBird is connected to your Outlook',
    html,
  });
}

export const esc = (s: string) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const quoteFilter = (v: string) => String(v).replace(/'/g, "''");

/** Replies in the same Outlook thread as an earlier email, found in Sent Items */
export async function replyInThread(
  accountId: string,
  email: string,
  internetMessageId: string,
  { html, files }: { html: string; files?: MailFile[] }
): Promise<Sent> {
  const who = email.toLowerCase();
  const found = await graph(
    accountId,
    who,
    `/me/mailFolders/sentitems/messages?$filter=${encodeURIComponent(`internetMessageId eq '${quoteFilter(internetMessageId)}'`)}&$select=id,conversationId&$top=1`
  );
  const original = (
    found.value as { id: string; conversationId: string }[] | undefined
  )?.[0];
  if (!original) throw new Error('thread_gone');
  const draft = await graph(
    accountId,
    who,
    `/me/messages/${encodeURIComponent(original.id)}/createReply`,
    { method: 'POST', body: {} }
  );
  const quoted =
    (draft.body as { content?: string } | undefined)?.content ?? '';
  await graph(
    accountId,
    who,
    `/me/messages/${encodeURIComponent(draft.id as string)}`,
    {
      method: 'PATCH',
      body: { body: { contentType: 'HTML', content: `${html}<br>${quoted}` } },
    }
  );
  await attachAll(accountId, who, draft.id as string, files);
  await graph(
    accountId,
    who,
    `/me/messages/${encodeURIComponent(draft.id as string)}/send`,
    { method: 'POST' }
  );
  await noteSent(accountId, who);
  return {
    conversationId: (draft.conversationId as string) || original.conversationId,
    internetMessageId: draft.internetMessageId as string,
    sentAt: Date.now(),
  };
}

export interface FoundReply {
  id: string;
  from: string;
  fromName: string;
  at: number;
  subject: string;
  preview: string;
  webLink: string;
  auto: boolean;
}

/** Messages in a conversation from someone else since a time, oldest first; "auto" marks out-of-office and the like */
export async function repliesIn(
  accountId: string,
  email: string,
  conversationId: string,
  since = 0
): Promise<FoundReply[]> {
  const who = email.toLowerCase();
  const q = `$filter=${encodeURIComponent(`conversationId eq '${quoteFilter(conversationId)}'`)}&$select=id,from,receivedDateTime,subject,bodyPreview,isDraft,webLink,internetMessageHeaders&$top=25`;
  const data = await graph(accountId, who, `/me/messages?${q}`);
  type Msg = {
    id: string;
    isDraft?: boolean;
    from?: { emailAddress?: { address?: string; name?: string } };
    receivedDateTime?: string;
    subject?: string;
    bodyPreview?: string;
    webLink?: string;
    internetMessageHeaders?: { name: string; value: string }[];
  };
  return ((data.value as Msg[] | undefined) ?? [])
    .filter((m) => !m.isDraft)
    .map((m) => {
      const headers = Object.fromEntries(
        (m.internetMessageHeaders ?? []).map((h) => [
          String(h.name).toLowerCase(),
          String(h.value),
        ])
      );
      const submitted = (headers['auto-submitted'] || '').trim().toLowerCase();
      const auto =
        (Boolean(submitted) && submitted !== 'no') ||
        Boolean(headers['x-autoreply']) ||
        /^(automatic reply|auto.?reply|out of (the )?office)/i.test(
          m.subject || ''
        );
      return {
        id: m.id,
        from: String(m.from?.emailAddress?.address || '').toLowerCase(),
        fromName: m.from?.emailAddress?.name || '',
        at: Date.parse(m.receivedDateTime || '') || 0,
        subject: m.subject || '',
        preview: String(m.bodyPreview || '').slice(0, 1000),
        webLink:
          typeof m.webLink === 'string' && m.webLink.startsWith('https://')
            ? m.webLink
            : '',
        auto,
      };
    })
    .filter((m) => m.from && m.from !== who && m.at > since)
    .sort((a, b) => a.at - b.at);
}

/** Has this person connected their mailbox, with nothing wrong? */
export async function mailboxReady(
  accountId: string,
  email: string | undefined
): Promise<boolean> {
  if (!email) return false;
  const rec = await readRecord(accountId, email.toLowerCase());
  return Boolean(rec?.token && !rec.problem);
}
