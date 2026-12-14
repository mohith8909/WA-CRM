import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { ContactError } from '@/lib/api/v1/contacts';
import { parseLead } from '@/lib/api/v1/leads';
import { saveLeadDeal } from '@/lib/api/v1/lead-deal';

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A Lead Radar lead moves on: { key, status, assignedTo, value, notes, followUp }.
 * Status, owner, value and notes go on the lead's deal; the follow-up date on
 * the lead. Needs the agent role and the Lead Radar screen (checked by RLS
 * when reading the lead), then writes with the service role.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!b) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

    const { data: lead } = await ctx.supabase
      .from('radar_leads')
      .select('key, company')
      .eq('account_id', ctx.accountId)
      .eq('key', String(b.key ?? ''))
      .maybeSingle();
    if (!lead)
      return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const followUp =
      b.followUp === null || b.followUp === '' ? null : b.followUp;
    if (
      followUp !== undefined &&
      followUp !== null &&
      !(typeof followUp === 'string' && DAY.test(followUp))
    ) {
      return NextResponse.json({ error: 'bad_date' }, { status: 400 });
    }
    const assignedTo =
      b.assignedTo === undefined ? undefined : b.assignedTo || null;
    if (
      assignedTo &&
      !(typeof assignedTo === 'string' && UUID.test(assignedTo))
    ) {
      return NextResponse.json({ error: 'bad_owner' }, { status: 400 });
    }

    const admin = supabaseAdmin();
    if (assignedTo) {
      const { data: member } = await admin
        .from('profiles')
        .select('id')
        .eq('id', assignedTo)
        .eq('account_id', ctx.accountId)
        .maybeSingle();
      if (!member)
        return NextResponse.json({ error: 'bad_owner' }, { status: 400 });
    }

    let dealId: string | null = null;
    if (b.status !== undefined) {
      const parsed = parseLead({
        ref: lead.key,
        company: lead.company,
        status: b.status,
        value: b.value,
        notes: b.notes,
      });
      if (!parsed.ok)
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      dealId = (
        await saveLeadDeal(admin, ctx.accountId, parsed.lead, {
          assignedTo: assignedTo as string | null | undefined,
        })
      ).deal_id;
    }
    if (followUp !== undefined) {
      const { error } = await admin
        .from('radar_leads')
        .update({ follow_up: followUp })
        .eq('account_id', ctx.accountId)
        .eq('key', lead.key);
      if (error) throw new ContactError('Failed to save the follow-up', 500);
    }
    return NextResponse.json({ ok: true, deal_id: dealId });
  } catch (err) {
    if (err instanceof ContactError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return toErrorResponse(err);
  }
}
