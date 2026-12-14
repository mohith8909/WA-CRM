import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({}),
}));

import {
  contactChoices,
  hasStrayPlaceholder,
  nextDue,
  pickContact,
  renderEmail,
  replyKindByRules,
} from './outreach';
import { inOfficeHours } from './store';
import { cleanName, sniff } from './files';
import type { BeeRecord } from './types';

const rec = (over: Partial<BeeRecord> = {}): BeeRecord => ({
  key: 'acme',
  company: 'Acme',
  stage: 'approved',
  owner: 'asha@agency.in',
  contact: {
    name: 'Ravi Kumar',
    title: 'CMO',
    email: 'ravi@acme.in',
    check: null,
  },
  pitch: { slug: 'acme-abc12', published: true },
  approvedAt: 1000,
  steps: [
    {
      n: 1,
      day: 0,
      subject: 'Ideas for {first_name}',
      body: 'Hi {first_name},\n\nSee {pitch_link}',
      status: 'approved',
    },
    { n: 2, day: 3, subject: '', body: 'Following up', status: 'approved' },
    { n: 3, day: 7, subject: '', body: 'Last note', status: 'approved' },
  ],
  ...over,
});

describe('renderEmail', () => {
  it('fills the first name, pitch link and sign-off, and escapes html', () => {
    const r = rec();
    r.steps![0].body = 'Hi {first_name}, <b>\n\n{pitch_link}';
    const m = renderEmail(r, r.steps![0], 'Asha', '{name}\nAgency');
    expect(m.subject).toBe('Ideas for Ravi');
    expect(m.text).toContain('Hi Ravi, <b>');
    expect(m.text).toContain('https://brandtomandbrandter.com/for/acme-abc12');
    expect(m.text.endsWith('Asha\nAgency')).toBe(true);
    expect(m.html).toContain('&lt;b&gt;');
    expect(m.html).toContain(
      '<a href="https://brandtomandbrandter.com/for/acme-abc12">'
    );
  });
  it('leaves the link out while the page is unpublished', () => {
    const r = rec({ pitch: { slug: 'acme-abc12', published: false } });
    expect(renderEmail(r, r.steps![0], 'A', '').text).not.toContain('/for/');
  });
});

describe('nextDue', () => {
  it('sends the first email on approval and follow-ups by day after the first send', () => {
    expect(nextDue(rec())).toMatchObject({ due: 1000, step: { n: 1 } });
    const r = rec();
    Object.assign(r.steps![0], { status: 'sent', sentAt: 5000 });
    expect(nextDue(r)).toMatchObject({
      due: 5000 + 3 * 86400000,
      step: { n: 2 },
    });
    for (const s of r.steps!) s.status = 'sent';
    expect(nextDue(r)).toBeNull();
  });
});

describe('replyKindByRules', () => {
  it('reads opt-outs before interest', () => {
    expect(replyKindByRules('Not interested, thanks')).toBe('opt_out');
    expect(replyKindByRules('Sounds interesting, call me Tuesday')).toBe(
      'interested'
    );
    expect(replyKindByRules('Maybe after Diwali')).toBe('not_now');
    expect(replyKindByRules('Who are you?')).toBe('reply');
  });
});

describe('approval checks', () => {
  it('finds placeholders the AI left behind', () => {
    expect(hasStrayPlaceholder('Hi {first_name} see {pitch_link}')).toBe(false);
    expect(hasStrayPlaceholder('Hi {company_name}')).toBe(true);
  });
});

describe('contacts', () => {
  const record = {
    people: [
      {
        name: 'A',
        title: 'Founder',
        revealed: { emails: [{ email: 'a@x.in' }] },
      },
      {
        name: 'B',
        title: 'Head of Marketing',
        revealed: { emails: [{ email: 'b@x.in' }] },
      },
      { name: 'C', title: 'CMO' },
    ],
    general: ['info@x.in', 'A@X.in'],
  };
  it('picks the marketing head with an email', () => {
    expect(pickContact(record)?.email).toBe('b@x.in');
    expect(pickContact(null)).toBeNull();
  });
  it('lists every address once', () => {
    expect(contactChoices(record).map((c) => c.email)).toEqual([
      'a@x.in',
      'b@x.in',
      'info@x.in',
    ]);
  });
});

describe('files', () => {
  it('trusts contents, not names', () => {
    expect(sniff(Buffer.from('%PDF-1.7'), 'x.exe')).toEqual({
      ext: 'pdf',
      type: 'application/pdf',
    });
    expect(sniff(Buffer.from([0x50, 0x4b, 3, 4]), 'deck.pptx')?.ext).toBe(
      'pptx'
    );
    expect(sniff(Buffer.from([0x50, 0x4b, 3, 4]), 'macro.pptm')).toBeNull();
    expect(sniff(Buffer.from('MZ'), 'a.pdf')).toBeNull();
    expect(cleanName('../../Rate card<1>.PDF', 'pdf')).toBe('Rate card1.pdf');
  });
});

describe('office hours (India)', () => {
  it('sends Monday to Saturday, 10 to 6', () => {
    expect(inOfficeHours(Date.parse('2026-12-14T05:00:00Z'))).toBe(true); // Mon 10:30 IST
    expect(inOfficeHours(Date.parse('2026-12-14T13:00:00Z'))).toBe(false); // Mon 18:30 IST
    expect(inOfficeHours(Date.parse('2026-12-13T06:00:00Z'))).toBe(false); // Sunday
  });
});
