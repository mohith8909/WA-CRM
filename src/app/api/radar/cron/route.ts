import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import {
  agencyAccountId,
  feedHeaders,
  feedUrl,
  toRows,
} from '@/lib/radar/feed';
import { runDigest, type DigestReport } from '@/lib/radar/digest';

/**
 * Copies the website's Lead Radar into radar_leads, then sends the morning
 * email once it's 9 am (src/lib/radar/digest.ts). Run every 10 minutes by
 * `crm tick radar`; same `x-cron-secret` as the automations job.
 *
 * Account: RADAR_ACCOUNT_ID, else the oldest account (this CRM is one agency).
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  }
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '');
  const want = Buffer.from(expected);
  if (supplied.length !== want.length || !timingSafeEqual(supplied, want)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = supabaseAdmin();
  const accountId = await agencyAccountId(admin);
  if (!accountId) {
    return NextResponse.json({ error: 'no account' }, { status: 503 });
  }

  const synced = await sync(admin, accountId);
  let digest: DigestReport | { error: string };
  try {
    digest = await runDigest(admin, accountId);
  } catch (err) {
    console.error('[radar] morning email failed:', (err as Error).message);
    digest = { error: 'failed' };
  }
  return NextResponse.json(
    { ...synced.body, digest },
    { status: synced.status }
  );
}

async function sync(
  admin: ReturnType<typeof supabaseAdmin>,
  accountId: string
) {
  let feed: unknown;
  try {
    const res = await fetch(feedUrl(), {
      headers: feedHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`website answered ${res.status}`);
    feed = await res.json();
  } catch (err) {
    console.error('[radar] feed failed:', (err as Error).message);
    return { body: { error: 'feed failed' }, status: 502 };
  }

  const rows = toRows(feed, accountId);
  // An empty feed is more likely a website hiccup than no news at all.
  if (rows.length === 0) return { body: { synced: 0 }, status: 200 };

  // upsert leaves follow_up alone: it isn't in the rows
  const { error } = await admin
    .from('radar_leads')
    .upsert(rows, { onConflict: 'account_id,key' });
  if (error) {
    console.error('[radar] saving failed:', error.message);
    return { body: { error: 'save failed' }, status: 500 };
  }
  const { error: oldErr } = await admin
    .from('radar_leads')
    .update({ in_news: false })
    .eq('account_id', accountId)
    .eq('in_news', true)
    .lt('synced_at', rows[0].synced_at)
    .is('added_by', null); // links staff added aren't in the news feed
  if (oldErr)
    console.error('[radar] marking old leads failed:', oldErr.message);
  return { body: { synced: rows.length }, status: 200 };
}
