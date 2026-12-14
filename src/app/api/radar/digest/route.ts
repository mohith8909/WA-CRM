import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { kvDelete, kvSet } from '@/lib/beebird/store';
import { digestOn } from '@/lib/radar/digest';
import { mailboxReady } from '@/lib/beebird/outlook';

async function myEmail(userId: string) {
  const { data } = await supabaseAdmin()
    .from('profiles')
    .select('email')
    .eq('id', userId)
    .maybeSingle();
  return String(data?.email ?? '').toLowerCase();
}

/** The signed-in person's morning email: { on, outlook } (outlook false = it comes to the bell) */
export async function GET() {
  try {
    const ctx = await requireRole('agent');
    const email = await myEmail(ctx.userId);
    if (!email)
      return NextResponse.json({ error: 'no_email' }, { status: 400 });
    const [on, outlook] = await Promise.all([
      digestOn(ctx.accountId, email),
      mailboxReady(ctx.accountId, email),
    ]);
    return NextResponse.json({ on, outlook });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** Switch it: { on: boolean } */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const b = (await request.json().catch(() => null)) as {
      on?: unknown;
    } | null;
    if (typeof b?.on !== 'boolean')
      return NextResponse.json({ error: 'bad_request' }, { status: 400 });
    const email = await myEmail(ctx.userId);
    if (!email)
      return NextResponse.json({ error: 'no_email' }, { status: 400 });
    if (b.on) await kvDelete(ctx.accountId, `digest:off:${email}`);
    else await kvSet(ctx.accountId, `digest:off:${email}`, String(Date.now()));
    return NextResponse.json({ ok: true, on: b.on });
  } catch (err) {
    return toErrorResponse(err);
  }
}
