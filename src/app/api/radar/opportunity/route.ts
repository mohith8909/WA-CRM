import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { KIND_LABEL, OPP_KINDS, type OppKind } from '@/lib/radar/feed';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WEIGHT: Record<OppKind, number> = {
  brief: 5,
  sponsor: 4,
  event: 3,
  opening: 3,
};
const clip = (v: unknown, n: number) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

async function allowed(ctx: Awaited<ReturnType<typeof requireRole>>) {
  const { data } = await ctx.supabase.rpc('can_open_screen', {
    p_account_id: ctx.accountId,
    p_screen: 'lead-radar',
  });
  return data === true;
}

/**
 * Someone adds an opportunity the news didn't find, such as a tender on a
 * government portal or an event page: { url, title, kind, org?, startsOn?, endsOn? }.
 * It sits in Lead Radar's Opportunities with the person's name on it.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    if (!(await allowed(ctx)))
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    let url: URL;
    try {
      url = new URL(String(b?.url ?? '').trim());
    } catch {
      return NextResponse.json({ error: 'bad_url' }, { status: 400 });
    }
    if (!/^https?:$/.test(url.protocol))
      return NextResponse.json({ error: 'bad_url' }, { status: 400 });
    const title = clip(b?.title, 200);
    if (title.length < 4)
      return NextResponse.json({ error: 'bad_title' }, { status: 400 });
    const kind = b?.kind as OppKind;
    if (!OPP_KINDS.includes(kind))
      return NextResponse.json({ error: 'bad_kind' }, { status: 400 });
    const startsOn = b?.startsOn ? String(b.startsOn) : null;
    const endsOn = b?.endsOn ? String(b.endsOn) : startsOn;
    if (
      (startsOn && !DAY.test(startsOn)) ||
      (endsOn && !DAY.test(endsOn)) ||
      (startsOn && endsOn && endsOn < startsOn)
    ) {
      return NextResponse.json({ error: 'bad_date' }, { status: 400 });
    }

    const admin = supabaseAdmin();
    // same key the website used for the same link, so a link can't be added twice
    const key = `oppm${createHash('sha1').update(url.href).digest('hex').slice(0, 14)}`;
    const { data: existing } = await admin
      .from('radar_leads')
      .select('key')
      .eq('account_id', ctx.accountId)
      .eq('key', key)
      .maybeSingle();
    if (existing)
      return NextResponse.json({ error: 'exists' }, { status: 409 });

    const { data: me } = await admin
      .from('profiles')
      .select('full_name, email')
      .eq('id', ctx.userId)
      .maybeSingle();
    const now = new Date().toISOString();
    const { error } = await admin.from('radar_leads').insert({
      account_id: ctx.accountId,
      key,
      company: title,
      kind,
      org: clip(b?.org, 200) || null,
      starts_on: startsOn,
      ends_on: endsOn,
      // added by a person, so it's worth more than a headline
      score: WEIGHT[kind] + 3,
      level: 'watch',
      types: [kind],
      signals: [
        {
          type: kind,
          label: KIND_LABEL[kind],
          title,
          link: url.href,
          source: url.hostname.replace(/^www\./, ''),
          date: now,
        },
      ],
      latest: now,
      in_news: true,
      added_by: `${me?.full_name ?? ''} <${me?.email ?? ''}>`.trim(),
    });
    if (error) {
      console.error('[radar] adding an opportunity failed:', error.message);
      return NextResponse.json({ error: 'save_failed' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, key });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** Takes a link someone added off the list: ?key=. Opportunities from the news can't be removed. */
export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('agent');
    if (!(await allowed(ctx)))
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    const key = new URL(request.url).searchParams.get('key') ?? '';
    if (!/^oppm[a-f0-9]{14}$/.test(key))
      return NextResponse.json({ error: 'bad_key' }, { status: 400 });
    const { error, count } = await supabaseAdmin()
      .from('radar_leads')
      .delete({ count: 'exact' })
      .eq('account_id', ctx.accountId)
      .eq('key', key)
      .not('added_by', 'is', null);
    if (error)
      return NextResponse.json({ error: 'delete_failed' }, { status: 500 });
    if (!count)
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
