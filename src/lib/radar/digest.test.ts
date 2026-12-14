import { describe, expect, it } from 'vitest';
import { isEmpty, pickFor, render, type DigestLead } from './digest';

const since = Date.parse('2026-12-13T03:30:00Z');
const fresh = '2026-12-14T02:00:00Z';
const old = '2026-12-10T02:00:00Z';
const lead = (over: Partial<DigestLead>): DigestLead => ({
  key: 'k',
  company: 'Co',
  level: 'hot',
  kind: null,
  org: null,
  south: false,
  signals: [],
  latest: fresh,
  follow_up: null,
  starts_on: null,
  ends_on: null,
  score: 1,
  ...over,
});

describe('pickFor', () => {
  const leads = [
    lead({ key: 'newhot', company: 'New Hot' }),
    lead({ key: 'watch', level: 'watch' }),
    lead({ key: 'stale', latest: old }),
    lead({ key: 'taken', company: 'Taken' }),
    lead({ key: 'mine', company: 'Mine', follow_up: '2026-12-14' }),
    lead({ key: 'mywon', follow_up: '2026-12-01' }),
    lead({ key: 'oppnew', kind: 'brief', company: 'Tender', score: 9 }),
    lead({ key: 'opppast', kind: 'event', ends_on: '2026-12-01' }),
  ];
  const deals = {
    taken: { owner: 'u2', status: 'talks' as const },
    mine: { owner: 'u1', status: 'contacted' as const },
    mywon: { owner: 'u1', status: 'won' as const },
  };
  const p = pickFor('u1', leads, deals, since, '2026-12-14');

  it('finds follow-ups due on open leads they own', () => {
    expect(p.due.map((l) => l.key)).toEqual(['mine']);
  });
  it('finds news on their leads', () => {
    expect(p.mine.map((l) => l.key)).toEqual(['mine', 'mywon']);
  });
  it('lists new hot and warm leads nobody has picked up', () => {
    expect(p.fresh.map((l) => l.key)).toEqual(['newhot']);
  });
  it('lists new opportunities that have not passed', () => {
    expect(p.opps.map((l) => l.key)).toEqual(['oppnew']);
  });
  it('is empty for someone with nothing new', () => {
    expect(
      isEmpty(pickFor('u3', [lead({ latest: old })], {}, since, '2026-12-14'))
    ).toBe(true);
  });
  it('writes a subject and escapes company names', () => {
    const m = render(
      'Asha Rao',
      { ...p, fresh: [lead({ company: '<b>Evil</b>' })] },
      'https://crm.x/lead-radar',
      since
    );
    expect(m.subject).toBe(
      'Lead Radar: 1 follow-up due, 1 hot, news on 2 of your leads, 1 opportunity'
    );
    expect(m.html).toContain('Good morning, Asha');
    expect(m.html).toContain('&lt;b&gt;Evil&lt;/b&gt;');
    expect(m.html).not.toContain('<b>Evil</b>');
  });
});
