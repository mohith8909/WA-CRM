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
import { ContactError } from '@/lib/api/v1/contacts';
import { parseLead } from '@/lib/api/v1/leads';
import { saveLeadDeal } from '@/lib/api/v1/lead-deal';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'deals:write');
    const parsed = parseLead(await request.json().catch(() => null));
    if (!parsed.ok) return fail('bad_request', parsed.error, 400);
    const saved = await saveLeadDeal(ctx.supabase, ctx.accountId, parsed.lead);
    return ok(saved, saved.created ? 201 : 200);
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
