import { NextResponse } from 'next/server';
import { beebirdCaller, beebirdError } from '@/lib/beebird/request';
import { aiStatus, aiTest } from '@/lib/beebird/ai';
import { outlookSetup, outlookStatus } from '@/lib/beebird/outlook';
import { listFiles } from '@/lib/beebird/files';
import { reoonReady } from '@/lib/beebird/verify';
import {
  dailyCap,
  getPlaybook,
  inOfficeHours,
  isPaused,
  savePlaybook,
  sentToday,
  setPaused,
} from '@/lib/beebird/store';

async function status(accountId: string, email: string) {
  const [ai, outlook, playbook, paused, files, sent] = await Promise.all([
    aiStatus(accountId),
    outlookStatus(accountId, email),
    getPlaybook(accountId),
    isPaused(accountId),
    listFiles(accountId),
    sentToday(accountId, email),
  ]);
  return {
    ai,
    outlook: { ...outlook, setup: outlookSetup() },
    playbook,
    paused,
    files,
    sending: {
      sentToday: sent,
      cap: dailyCap(),
      officeHours: inOfficeHours(),
      checks: reoonReady(),
    },
  };
}

// GET: everything the BeeBird page shows about the setup
export async function GET() {
  try {
    const { ctx, me } = await beebirdCaller();
    return NextResponse.json({
      ok: true,
      ...(await status(ctx.accountId, me.email)),
    });
  } catch (err) {
    return beebirdError(err, [], 'reading the setup');
  }
}

// { playbook } saves it · { paused } stops or restarts all sending · { action: 'aiTest' }
export async function POST(request: Request) {
  try {
    const { ctx, me } = await beebirdCaller();
    const b = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (b.playbook && typeof b.playbook === 'object') {
      await savePlaybook(
        ctx.accountId,
        me.name,
        b.playbook as Record<string, unknown>
      );
    } else if (typeof b.paused === 'boolean') {
      await setPaused(ctx.accountId, b.paused);
      console.info(
        `[beebird] sending ${b.paused ? 'paused' : 'restarted'} by ${me.email}`
      );
    } else if (b.action === 'aiTest') {
      try {
        const result = await aiTest(ctx.accountId);
        return NextResponse.json({
          ok: true,
          result,
          ...(await status(ctx.accountId, me.email)),
        });
      } catch (err) {
        return NextResponse.json(
          {
            ok: false,
            error: 'provider',
            message: String((err as Error).message).slice(0, 300),
          },
          { status: 502 }
        );
      }
    } else
      return NextResponse.json(
        { ok: false, error: 'bad_request' },
        { status: 400 }
      );
    return NextResponse.json({
      ok: true,
      ...(await status(ctx.accountId, me.email)),
    });
  } catch (err) {
    return beebirdError(err, [], 'saving the setup');
  }
}
