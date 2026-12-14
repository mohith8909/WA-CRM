// ============================================================
// Lead Radar → CRM: turning a lead pushed from the agency website's
// staff area (Lead Radar / BeeBird) into a deal.
//
// Pure parsing and stage choice live here so they can be unit tested;
// the route does the I/O.
// ============================================================

export const LEAD_STATUSES = [
  'new',
  'contacted',
  'talks',
  'won',
  'nofit',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface LeadInput {
  /** Lead Radar's own key for the company; repeated pushes update one deal. */
  ref: string;
  company: string;
  status: LeadStatus;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  /** Whole rupees (or the account currency's units). */
  value: number | null;
  currency: string | null;
  ownerEmail: string | null;
  nextStep: string | null;
  notes: string | null;
  link: string | null;
  pipeline: string | null;
}

export type LeadParse =
  { ok: true; lead: LeadInput } | { ok: false; error: string };

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

export function parseLead(body: unknown): LeadParse {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  const b = body as Record<string, unknown>;
  const ref = str(b.ref, 200);
  if (!ref)
    return {
      ok: false,
      error: "'ref' is required: the lead's key in Lead Radar",
    };
  const company = str(b.company, 200);
  if (!company) return { ok: false, error: "'company' is required" };
  const status = (b.status ?? 'talks') as LeadStatus;
  if (!LEAD_STATUSES.includes(status)) {
    return {
      ok: false,
      error: `'status' must be one of ${LEAD_STATUSES.join(', ')}`,
    };
  }
  let value: number | null = null;
  if (b.value !== undefined && b.value !== null && b.value !== '') {
    const n = Number(b.value);
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000_000) {
      return { ok: false, error: "'value' must be a number of 0 or more" };
    }
    value = Math.round(n * 100) / 100;
  }
  const currency = str(b.currency, 3)?.toUpperCase() ?? null;
  if (currency && !/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "'currency' must be a 3-letter code like INR" };
  }
  const email = str(b.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "'email' is not a valid address" };
  }
  const ownerEmail =
    str(b.ownerEmail ?? b.owner_email, 200)?.toLowerCase() ?? null;
  const link = str(b.link, 2000);
  if (link && !/^https:\/\//i.test(link))
    return { ok: false, error: "'link' must start with https://" };
  // Notes keep their line breaks.
  const notes =
    typeof b.notes === 'string' && b.notes.trim()
      ? b.notes.trim().slice(0, 4000)
      : null;
  return {
    ok: true,
    lead: {
      ref,
      company,
      status,
      contactName: str(b.contactName ?? b.contact_name, 200),
      email,
      phone: str(b.phone, 40),
      value,
      currency,
      ownerEmail,
      nextStep: str(b.nextStep ?? b.next_step, 200),
      notes,
      link,
      pipeline: str(b.pipeline, 120),
    },
  };
}

export interface StageLite {
  id: string;
  name: string;
  position: number;
}

/**
 * Picks the pipeline stage for a Lead Radar status. Stages are ordered
 * by position; "won" prefers a stage named like "won", otherwise the last.
 * Returns null for "nofit" (the deal is marked lost where it stands).
 */
export function stageForStatus(
  stages: readonly StageLite[],
  status: LeadStatus
): StageLite | null {
  const sorted = [...stages].sort((a, b) => a.position - b.position);
  if (sorted.length === 0 || status === 'nofit') return null;
  if (status === 'won')
    return (
      sorted.find((s) => /won|closed/i.test(s.name)) ??
      sorted[sorted.length - 1]
    );
  // Open stages exclude a "won" stage at the end.
  const open = sorted.filter((s) => !/won|closed|lost/i.test(s.name));
  const list = open.length > 0 ? open : sorted;
  const index = { new: 0, contacted: 1, talks: 2 }[status];
  return list[Math.min(index, list.length - 1)];
}

/** Deal status for a Lead Radar status. */
export function dealStatusFor(status: LeadStatus): 'open' | 'won' | 'lost' {
  return status === 'won' ? 'won' : status === 'nofit' ? 'lost' : 'open';
}

/** Never move a deal backwards when Lead Radar re-sends an older status. */
export function shouldMoveStage(
  current: StageLite | undefined,
  next: StageLite | null
): boolean {
  if (!next) return false;
  if (!current) return true;
  return next.position > current.position;
}

export function dealNotes(lead: LeadInput): string | null {
  const lines = [
    lead.contactName || lead.email || lead.phone
      ? `Contact: ${[lead.contactName, lead.email, lead.phone].filter(Boolean).join(', ')}`
      : null,
    lead.nextStep ? `Next step: ${lead.nextStep}` : null,
    lead.link ? `Lead Radar: ${lead.link}` : null,
    lead.notes,
  ].filter(Boolean);
  return lines.length ? lines.join('\n').slice(0, 5000) : null;
}

/** Lead Radar status of a deal: the reverse of stageForStatus. */
export function statusOfDeal(
  stages: readonly StageLite[],
  deal: { status: string | null; stage_id: string }
): LeadStatus {
  if (deal.status === 'won') return 'won';
  if (deal.status === 'lost') return 'nofit';
  const sorted = [...stages].sort((a, b) => a.position - b.position);
  const open = sorted.filter((s) => !/won|closed|lost/i.test(s.name));
  const list = open.length > 0 ? open : sorted;
  const i = list.findIndex((s) => s.id === deal.stage_id);
  // later stages (proposal, negotiation…) and other pipelines read as in talks
  return i === 0 ? 'new' : i === 1 ? 'contacted' : 'talks';
}
