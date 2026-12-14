import { NextResponse } from 'next/server';
import { beebirdCaller, beebirdError } from '@/lib/beebird/request';
import {
  OUTLOOK_FLOW_COOKIE,
  disconnect,
  outlookSetup,
  outlookStatus,
  sendTest,
  startConnect,
} from '@/lib/beebird/outlook';

// "Connect Outlook": sends the browser to Microsoft to let BeeBird use the person's own mailbox
export async function GET(request: Request) {
  const back = (q: string) =>
    NextResponse.redirect(new URL(`/beebird?outlook=${q}`, request.url), 303);
  try {
    const { ctx, me } = await beebirdCaller();
    if (!outlookSetup().ready) return back('setup');
    const { url, flow } = startConnect(ctx.accountId, me.email);
    const res = NextResponse.redirect(url, 303);
    res.cookies.set(OUTLOOK_FLOW_COOKIE, flow, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/beebird/outlook',
      maxAge: 600,
    });
    return res;
  } catch {
    return back('denied');
  }
}

// { action: 'test' | 'disconnect' }
export async function POST(request: Request) {
  try {
    const { ctx, me } = await beebirdCaller();
    const b = (await request.json().catch(() => ({}))) as { action?: string };
    if (b.action === 'disconnect') await disconnect(ctx.accountId, me.email);
    else if (b.action === 'test') await sendTest(ctx.accountId, me);
    else
      return NextResponse.json(
        { ok: false, error: 'bad_request' },
        { status: 400 }
      );
    return NextResponse.json({
      ok: true,
      outlook: await outlookStatus(ctx.accountId, me.email),
    });
  } catch (err) {
    const m = (err as Error).message;
    if (m === 'reconnect' || m === 'consent')
      return NextResponse.json(
        { ok: false, error: 'reconnect' },
        { status: 409 }
      );
    return beebirdError(err, ['not_connected'], 'an Outlook action');
  }
}
