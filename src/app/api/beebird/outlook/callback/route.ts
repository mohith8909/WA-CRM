import { NextResponse, type NextRequest } from 'next/server';
import { beebirdCaller } from '@/lib/beebird/request';
import { OUTLOOK_FLOW_COOKIE, finishConnect } from '@/lib/beebird/outlook';

// Microsoft sends the person back here after they allowed (or refused) BeeBird
export async function GET(request: NextRequest) {
  let result = 'connected';
  try {
    const { ctx, me } = await beebirdCaller();
    await finishConnect(
      request.nextUrl.searchParams,
      request.cookies.get(OUTLOOK_FLOW_COOKIE)?.value,
      {
        email: me.email,
        accountId: ctx.accountId,
      }
    );
  } catch (err) {
    const m = (err as Error).message;
    result = ['cancelled', 'expired', 'not_you', 'consent'].includes(m)
      ? m
      : 'microsoft';
    if (result === 'microsoft')
      console.error(
        '[beebird] Outlook connect failed:',
        m,
        (err as { detail?: string }).detail ?? ''
      );
  }
  const res = NextResponse.redirect(
    new URL(`/beebird?outlook=${result}`, request.url),
    303
  );
  res.cookies.set(OUTLOOK_FLOW_COOKIE, '', {
    path: '/api/beebird/outlook',
    maxAge: 0,
  });
  return res;
}
