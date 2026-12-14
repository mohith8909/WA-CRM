import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { feedHeaders, feedUrl } from '@/lib/radar/feed';

/**
 * Contact lookups stay on the website (it holds the Apollo and Hunter keys
 * and saves results for everyone). { key } looks the company up now (may use
 * credits); { key, reveal: personId } gets one person's email (1 credit).
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const b = (await request.json().catch(() => ({}))) as {
      key?: unknown;
      reveal?: unknown;
    };
    const { data: lead } = await ctx.supabase
      .from('radar_leads')
      .select('key, company')
      .eq('account_id', ctx.accountId)
      .eq('key', String(b.key ?? ''))
      .maybeSingle();
    if (!lead)
      return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const { data: me } = await ctx.supabase
      .from('profiles')
      .select('full_name, email')
      .eq('user_id', ctx.userId)
      .maybeSingle();
    const res = await fetch(feedUrl(), {
      method: 'POST',
      headers: feedHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(58_000),
      body: JSON.stringify(
        b.reveal != null
          ? {
              key: lead.key,
              reveal: String(b.reveal),
              by: me?.full_name || me?.email || 'CRM',
            }
          : { key: lead.key, company: lead.company }
      ),
    });
    const out = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      message?: string;
      contacts?: unknown;
    };
    if (!out.ok) {
      return NextResponse.json(
        { error: out.error ?? 'failed', message: out.message ?? null },
        { status: res.ok ? 400 : 502 }
      );
    }
    await supabaseAdmin()
      .from('radar_leads')
      .update({ contacts: out.contacts ?? null })
      .eq('account_id', ctx.accountId)
      .eq('key', lead.key);
    return NextResponse.json({ ok: true, contacts: out.contacts ?? null });
  } catch (err) {
    if (err instanceof Error && err.message === 'RADAR_FEED_KEY is not set') {
      return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    }
    return toErrorResponse(err);
  }
}
