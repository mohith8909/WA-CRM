import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { agencyAccountId, feedHeaders, feedUrl } from '@/lib/radar/feed';
import {
  applyImport,
  planImport,
  type WebsiteExport,
} from '@/lib/radar/import';

export const maxDuration = 300;

/**
 * Phase 3: copies the website's staff area into the CRM, once, at the switch-over.
 * Run by `sudo crm import-website` (same x-cron-secret as the jobs). It pauses
 * BeeBird on the website first (?freeze=1) so nothing is sent twice.
 */
export async function POST(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected)
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '');
  const want = Buffer.from(expected);
  if (supplied.length !== want.length || !timingSafeEqual(supplied, want)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = supabaseAdmin();
  const accountId = await agencyAccountId(admin);
  if (!accountId)
    return NextResponse.json({ error: 'no account' }, { status: 503 });

  let data: WebsiteExport & { ok?: boolean };
  try {
    const url = `${feedUrl().replace(/\/feed\/?$/, '/export')}?freeze=1`;
    const res = await fetch(url, {
      headers: feedHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`website answered ${res.status}`);
    data = await res.json();
    if (!data.ok) throw new Error('website export failed');
  } catch (err) {
    return NextResponse.json(
      { error: `export failed: ${(err as Error).message}` },
      { status: 502 }
    );
  }

  try {
    const report = await applyImport(admin, accountId, planImport(data));
    console.info(
      '[radar import]',
      JSON.stringify({
        ...report,
        skipped: report.skipped.length,
        failed: report.failed.length,
      })
    );
    return NextResponse.json(report);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
