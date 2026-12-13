// ============================================================
// POST /api/v1/leads — Lead Radar / BeeBird → CRM deal (scope: deals:write)
//
// The agency website's staff area calls this when a lead moves on
// (contacted, in talks, won, not a fit). One deal per Lead Radar lead:
// `ref` is stored as deals.external_ref, so repeated pushes update the
// same deal. A deal never moves back to an earlier stage.
//
// Pipeline: the one named in `pipeline`, else "New business", else the
// account's oldest pipeline. A phone number (with +country code) also
// finds or creates the WhatsApp contact.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import {
  ContactError,
  findOrCreateContact,
  resolveAuditUserId,
} from '@/lib/api/v1/contacts';
import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';
import {
  dealNotes,
  dealStatusFor,
  parseLead,
  shouldMoveStage,
  stageForStatus,
  type StageLite,
} from '@/lib/api/v1/leads';

const DEFAULT_PIPELINE = 'New business';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'deals:write');
    const parsed = parseLead(await request.json().catch(() => null));
    if (!parsed.ok) return fail('bad_request', parsed.error, 400);
    const lead = parsed.lead;
    const db = ctx.supabase;

    // ---- pipeline and stages
    const { data: pipelines, error: pErr } = await db
      .from('pipelines')
      .select('id, name, created_at')
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: true });
    if (pErr) return fail('internal', 'Failed to read pipelines', 500);
    const wanted = (lead.pipeline ?? DEFAULT_PIPELINE).toLowerCase();
    const pipeline =
      pipelines?.find((p) => String(p.name).toLowerCase() === wanted) ??
      pipelines?.[0];
    if (!pipeline) {
      return fail(
        'bad_request',
        'The CRM has no pipeline yet. Create one in Pipelines first.',
        400
      );
    }
    const { data: stageRows } = await db
      .from('pipeline_stages')
      .select('id, name, position')
      .eq('pipeline_id', pipeline.id);
    const stages = (stageRows ?? []) as StageLite[];
    const target = stageForStatus(stages, lead.status);

    // ---- people
    const auditUserId = await resolveAuditUserId(db, ctx.accountId);
    let assignedTo: string | null = null;
    if (lead.ownerEmail) {
      const { data: owner } = await db
        .from('profiles')
        .select('id')
        .eq('account_id', ctx.accountId)
        .ilike('email', lead.ownerEmail)
        .maybeSingle();
      assignedTo = (owner?.id as string | undefined) ?? null;
    }
    let contactId: string | null = null;
    if (lead.phone && parseInternationalPhone(lead.phone)) {
      const c = await findOrCreateContact(db, ctx.accountId, auditUserId, {
        phone: lead.phone,
        name: lead.contactName ?? lead.company,
        email: lead.email,
        company: lead.company,
      });
      contactId = c.id;
    }

    // ---- account currency
    let currency = lead.currency;
    if (!currency) {
      const { data: acct } = await db
        .from('accounts')
        .select('default_currency')
        .eq('id', ctx.accountId)
        .maybeSingle();
      currency = (acct?.default_currency as string | undefined) ?? 'INR';
    }

    const { data: existing } = await db
      .from('deals')
      .select('id, stage_id, pipeline_id, contact_id, assigned_to')
      .eq('account_id', ctx.accountId)
      .eq('external_ref', lead.ref)
      .maybeSingle();

    const notes = dealNotes(lead);
    if (existing) {
      const currentStage = stages.find((s) => s.id === existing.stage_id);
      const patch: Record<string, unknown> = {
        title: lead.company,
        status: dealStatusFor(lead.status),
        notes,
      };
      if (lead.value !== null) patch.value = lead.value;
      if (contactId && !existing.contact_id) patch.contact_id = contactId;
      if (assignedTo) patch.assigned_to = assignedTo;
      if (
        existing.pipeline_id === pipeline.id &&
        shouldMoveStage(currentStage, target)
      ) {
        patch.stage_id = target!.id;
      }
      const { error } = await db
        .from('deals')
        .update(patch)
        .eq('id', existing.id);
      if (error) {
        console.error('[api/v1/leads] update error:', error);
        return fail('internal', 'Failed to update the deal', 500);
      }
      return ok({
        deal_id: existing.id,
        created: false,
        pipeline: pipeline.name,
      });
    }

    const firstStage =
      target ?? [...stages].sort((a, b) => a.position - b.position)[0];
    if (!firstStage) {
      return fail(
        'bad_request',
        `The pipeline "${pipeline.name}" has no stages.`,
        400
      );
    }
    const { data: created, error } = await db
      .from('deals')
      .insert({
        account_id: ctx.accountId,
        user_id: auditUserId,
        pipeline_id: pipeline.id,
        stage_id: firstStage.id,
        contact_id: contactId,
        title: lead.company,
        value: lead.value ?? 0,
        currency,
        notes,
        status: dealStatusFor(lead.status),
        assigned_to: assignedTo,
        external_ref: lead.ref,
      })
      .select('id')
      .single();
    if (error || !created) {
      console.error('[api/v1/leads] insert error:', error);
      return fail('internal', 'Failed to create the deal', 500);
    }
    return ok(
      { deal_id: created.id, created: true, pipeline: pipeline.name },
      201
    );
  } catch (err) {
    if (err instanceof ContactError) {
      return fail(
        err.status === 400 ? 'bad_request' : 'internal',
        err.message,
        err.status
      );
    }
    return toApiErrorResponse(err);
  }
}
