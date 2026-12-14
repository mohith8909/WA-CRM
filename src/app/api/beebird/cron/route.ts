import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { tick } from '@/lib/beebird/outreach';

/** BeeBird's round: sends what's due and reads replies. `crm tick beebird` every 5 minutes. */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected)
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '');
  const want = Buffer.from(expected);
  if (supplied.length !== want.length || !timingSafeEqual(supplied, want)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json(await tick());
}
