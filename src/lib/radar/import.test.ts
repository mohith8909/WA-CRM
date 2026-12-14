import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({}),
}));

import { indiaDay, notesText, planImport } from './import';

const pdf = Buffer.from('%PDF-1.7 hello').toString('base64');

describe('planImport', () => {
  const plan = planImport({
    states: [
      {
        key: 'acmefoods',
        company: 'Acme Foods',
        status: 'talks',
        owner: 'Asha@Agency.in',
        value: 450000,
        followUp: Date.parse('2026-12-20T20:00:00Z'),
        nextStep: 'Send deck',
      },
      { key: 'quietco', company: 'Quiet Co', status: 'new' },
      { key: 'bad key', company: 'X' },
      {
        key: 'odd',
        company: 'Odd',
        status: 'boiling',
        owner: 'not-an-email',
        value: -5,
      },
    ],
    notes: {
      acmefoods: [
        { authorName: 'Ravi', body: 'Second', at: 2000 },
        { author: 'a@b.in', body: 'First', at: 1000 },
      ],
    },
    beebird: [
      {
        key: 'acmefoods',
        company: 'Acme Foods',
        stage: 'running',
        owner: 'asha@agency.in',
        pitch: { slug: 'acme-foods-k3x9q' },
      },
      {
        key: 'evil',
        company: 'Evil',
        stage: 'review',
        owner: 'x@y.in',
        pitch: { slug: 'Bad Slug!' },
      },
    ],
    playbook: { services: 'Brand identity' },
    optouts: { 'No@Thanks.in': { at: 1 }, junk: {} },
    checks: { 'ravi@acme.in': { verdict: 'ok' } },
    files: [
      {
        id: 'a'.repeat(32),
        name: 'Deck.pdf',
        type: 'application/pdf',
        size: 14,
        by: 'Asha',
        data: pdf,
      },
      {
        id: 'b'.repeat(32),
        name: 'virus.pdf',
        type: 'application/pdf',
        size: 2,
        data: Buffer.from('MZ').toString('base64'),
      },
    ],
  });

  it('turns worked leads into deals and leaves untouched ones alone', () => {
    expect(plan.deals.map((d) => d.ref)).toEqual(['acmefoods']);
    expect(plan.deals[0]).toMatchObject({
      status: 'talks',
      ownerEmail: 'asha@agency.in',
      value: 450000,
      nextStep: 'Send deck',
    });
    expect(plan.deals[0].notes?.split('\n')).toHaveLength(2);
    expect(plan.deals[0].notes).toMatch(/a@b\.in: First\n.*Ravi: Second$/);
  });
  it('cleans what it cannot trust', () => {
    // an unknown status, a bad owner and a negative value leave nothing worth a deal
    expect(plan.deals.some((d) => d.ref === 'odd')).toBe(false);
    expect(plan.skipped).toEqual([
      'lead bad key',
      'BeeBird evil',
      'file virus.pdf',
    ]);
  });
  it('keeps every lead, with the follow-up as an India date', () => {
    expect(plan.leads.map((l) => l.key)).toEqual([
      'acmefoods',
      'quietco',
      'odd',
    ]);
    expect(plan.leads[0].followUp).toBe('2026-12-21');
  });
  it('copies BeeBird records, settings and files', () => {
    expect(plan.bee.map((r) => r.key)).toEqual(['acmefoods']);
    expect(plan.kv.map((k) => k.key)).toEqual([
      'playbook',
      'optout:no@thanks.in',
      'check:ravi@acme.in',
    ]);
    expect(plan.files).toEqual([
      expect.objectContaining({
        name: 'Deck.pdf',
        type: 'application/pdf',
        size: 14,
        added_by: 'Asha',
      }),
    ]);
  });
  it('survives an empty export', () => {
    expect(planImport({})).toMatchObject({
      deals: [],
      leads: [],
      added: [],
      bee: [],
      kv: [],
      files: [],
      skipped: [],
    });
  });
  it('copies opportunity links staff added, and marks old opportunities as events', () => {
    const p = planImport({
      states: [
        { key: 'oppab12cd34', company: 'Chennai Marathon', status: 'talks' },
      ],
      oppsAdded: [
        {
          key: 'oppm0123456789',
          kind: 'brief',
          url: 'https://tenders.gov.in/x',
          title: 'Tourism campaign tender',
          addedBy: 'asha@bb.in',
          addedByName: 'Asha',
          addedAt: Date.parse('2026-12-01T05:00:00Z'),
          date: Date.parse('2027-01-05T05:00:00Z'),
        },
        {
          key: 'oppm9999999999',
          kind: 'brief',
          url: 'https://x.in',
          title: 'Taken off',
          removed: true,
        },
        {
          key: 'oppmbadbadbad1',
          kind: 'brief',
          url: 'javascript:alert(1)',
          title: 'Bad link',
        },
      ],
    });
    expect(p.leads[0]).toMatchObject({ key: 'oppab12cd34', kind: 'event' });
    expect(p.added).toEqual([
      expect.objectContaining({
        key: 'oppm0123456789',
        kind: 'brief',
        starts_on: '2027-01-05',
        added_by: 'Asha <asha@bb.in>',
        score: 8,
      }),
    ]);
    expect(p.skipped).toEqual(['opportunity oppmbadbadbad1']);
  });
});

describe('helpers', () => {
  it('reads dates in India time', () => {
    expect(indiaDay(Date.parse('2026-12-14T19:00:00Z'))).toBe('2026-12-15');
  });
  it('has no notes text for no notes', () => {
    expect(notesText([])).toBeNull();
  });
});
