// ============================================================
// Saves a Lead Radar lead as a deal: one deal per lead, found by
// deals.external_ref = lead.ref. Used by POST /api/v1/leads (the
// website, API key) and POST /api/radar/lead (CRM staff, session).
//
// Failures throw ContactError(message, 400 | 500).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ContactError,
  findOrCreateContact,
  resolveAuditUserId,
} from '@/lib/api/v1/contacts';
import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';
import {
  dealNotes,
  dealStatusFor,
  shouldMoveStage,
  stageForStatus,
  type LeadInput,
  type StageLite,
} from '@/lib/api/v1/leads';

const DEFAULT_PIPELINE = 'New business';

export interface SavedLeadDeal {
  deal_id: string;
  created: boolean;
  pipeline: string;
}

/**
 * `assignedTo` (a profile id) wins over lead.ownerEmail when given;
 * null clears the owner. Notes are rebuilt from the lead each time,
 * unless `keepNotes` (BeeBird moving a deal on leaves staff notes alone).
 */
export async function saveLeadDeal(
  db: SupabaseClient,
  accountId: string,
  lead: LeadInput,
  opts: { assignedTo?: string | null; keepNotes?: boolean } = {}
): Promise<SavedLeadDeal> {
  // ---- pipeline and stages
  const { data: pipelines, error: pErr } = await db
    .from('pipelines')
    .select('id, name, created_at')
    .eq('account_id', accountId)
    .order('created_at', { ascending: true });
  if (pErr) throw new ContactError('Failed to read pipelines', 500);
  const wanted = (lead.pipeline ?? DEFAULT_PIPELINE).toLowerCase();
  const pipeline =
    pipelines?.find((p) => String(p.name).toLowerCase() === wanted) ??
    pipelines?.[0];
  if (!pipeline) {
    throw new ContactError(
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
  const auditUserId = await resolveAuditUserId(db, accountId);
  let assignedTo: string | null | undefined = opts.assignedTo;
  if (assignedTo === undefined && lead.ownerEmail) {
    const { data: owner } = await db
      .from('profiles')
      .select('id')
      .eq('account_id', accountId)
      .ilike('email', lead.ownerEmail)
      .maybeSingle();
    assignedTo = (owner?.id as string | undefined) ?? undefined;
  }
  let contactId: string | null = null;
  if (lead.phone && parseInternationalPhone(lead.phone)) {
    const c = await findOrCreateContact(db, accountId, auditUserId, {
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
      .eq('id', accountId)
      .maybeSingle();
    currency = (acct?.default_currency as string | undefined) ?? 'INR';
  }

  const { data: existing } = await db
    .from('deals')
    .select('id, stage_id, pipeline_id, contact_id, assigned_to')
    .eq('account_id', accountId)
    .eq('external_ref', lead.ref)
    .maybeSingle();

  const notes = dealNotes(lead);
  if (existing) {
    const currentStage = stages.find((s) => s.id === existing.stage_id);
    const patch: Record<string, unknown> = {
      title: lead.company,
      status: dealStatusFor(lead.status),
    };
    if (!opts.keepNotes) patch.notes = notes;
    if (lead.value !== null) patch.value = lead.value;
    if (contactId && !existing.contact_id) patch.contact_id = contactId;
    if (assignedTo !== undefined) patch.assigned_to = assignedTo;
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
      console.error('[lead-deal] update error:', error);
      throw new ContactError('Failed to update the deal', 500);
    }
    return { deal_id: existing.id, created: false, pipeline: pipeline.name };
  }

  const firstStage =
    target ?? [...stages].sort((a, b) => a.position - b.position)[0];
  if (!firstStage) {
    throw new ContactError(
      `The pipeline "${pipeline.name}" has no stages.`,
      400
    );
  }
  const { data: created, error } = await db
    .from('deals')
    .insert({
      account_id: accountId,
      user_id: auditUserId,
      pipeline_id: pipeline.id,
      stage_id: firstStage.id,
      contact_id: contactId,
      title: lead.company,
      value: lead.value ?? 0,
      currency,
      notes,
      status: dealStatusFor(lead.status),
      assigned_to: assignedTo ?? null,
      external_ref: lead.ref,
    })
    .select('id')
    .single();
  if (error || !created) {
    console.error('[lead-deal] insert error:', error);
    throw new ContactError('Failed to create the deal', 500);
  }
  return { deal_id: created.id, created: true, pipeline: pipeline.name };
}
