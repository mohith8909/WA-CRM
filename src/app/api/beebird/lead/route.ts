import { NextResponse, type NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { beebirdCaller, beebirdError } from '@/lib/beebird/request';
import { getLead, getPlaybook, playbookReady } from '@/lib/beebird/store';
import { mailboxReady } from '@/lib/beebird/outlook';
import {
  assign,
  setContact,
  recheckContact,
  editStep,
  editPitch,
  approve,
  stop,
  optOutContact,
  markHandled,
  attachFile,
  detachFile,
  contactChoices,
  pitchUrl,
  type RadarLead,
} from '@/lib/beebird/outreach';

const KNOWN = [
  'busy',
  'mailbox',
  'not_ready',
  'no_contact',
  'opted_out',
  'bad_address',
  'empty_email',
  'placeholder',
  'bad_email',
  'not_editable',
  'already_sent',
  'bad_step',
  'not_found',
  'file_missing',
  'too_many_files',
] as const;
const okKey = (k: unknown): k is string =>
  typeof k === 'string' && /^[\p{L}\p{N}]{1,100}$/u.test(k);

async function radarLead(
  accountId: string,
  key: string
): Promise<RadarLead | null> {
  const { data } = await supabaseAdmin()
    .from('radar_leads')
    .select('key, company, cities, states, signals, contacts')
    .eq('account_id', accountId)
    .eq('key', key)
    .maybeSingle();
  return (data as RadarLead | null) ?? null;
}

async function view(accountId: string, email: string, key: string) {
  const [record, lead, mailbox, playbook] = await Promise.all([
    getLead(accountId, key),
    radarLead(accountId, key),
    mailboxReady(accountId, email).catch(() => false),
    getPlaybook(accountId),
  ]);
  return {
    record,
    choices: contactChoices(lead?.contacts ?? null),
    mailbox,
    playbookReady: playbookReady(playbook),
    pitchUrl: record?.pitch?.slug ? pitchUrl(record.pitch.slug) : null,
  };
}

// GET ?key=: one lead's BeeBird record, with the people we could write to
export async function GET(request: NextRequest) {
  try {
    const { ctx, me } = await beebirdCaller();
    const key = request.nextUrl.searchParams.get('key');
    if (!okKey(key))
      return NextResponse.json(
        { ok: false, error: 'bad_key' },
        { status: 400 }
      );
    return NextResponse.json({
      ok: true,
      ...(await view(ctx.accountId, me.email, key)),
    });
  } catch (err) {
    return beebirdError(err, KNOWN, 'reading a lead');
  }
}

// { action, key, ... }: assign | again | contact | recheck | step | attach | detach | pitch | approve | stop | optout | handled
export async function POST(request: Request) {
  let action = '';
  try {
    const { ctx, me } = await beebirdCaller();
    const a = ctx.accountId;
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const key = body?.key;
    action = String(body?.action ?? '');
    if (!body || !okKey(key))
      return NextResponse.json(
        { ok: false, error: 'bad_key' },
        { status: 400 }
      );
    if (action === 'assign' || action === 'again') {
      const lead = await radarLead(a, key);
      if (!lead)
        return NextResponse.json(
          { ok: false, error: 'not_found' },
          { status: 404 }
        );
      await assign(a, me, lead, action === 'again');
    } else if (action === 'contact') await setContact(a, me, key, body);
    else if (action === 'recheck') await recheckContact(a, me, key);
    else if (action === 'step') await editStep(a, me, key, body.n, body);
    else if (action === 'attach')
      await attachFile(a, me, key, body.n, body.fileId);
    else if (action === 'detach')
      await detachFile(a, me, key, body.n, body.fileId);
    else if (action === 'pitch')
      await editPitch(a, key, (body.pitch ?? {}) as Record<string, unknown>);
    else if (action === 'approve') await approve(a, me, key);
    else if (action === 'stop') await stop(a, me, key);
    else if (action === 'optout') await optOutContact(a, me, key);
    else if (action === 'handled') await markHandled(a, me, key);
    else
      return NextResponse.json(
        { ok: false, error: 'bad_request' },
        { status: 400 }
      );
    return NextResponse.json({ ok: true, ...(await view(a, me.email, key)) });
  } catch (err) {
    return beebirdError(err, KNOWN, action || 'a lead action');
  }
}
