import { describe, expect, it } from 'vitest';
import { toRows } from './feed';

describe('toRows', () => {
  const now = new Date('2026-12-14T00:00:00Z');
  it('maps leads, labels signals and attaches contacts', () => {
    const rows = toRows(
      {
        leads: [
          {
            key: 'acmefoods',
            company: 'Acme Foods',
            score: 5.123,
            level: 'hot',
            south: true,
            cities: ['Chennai'],
            states: ['Tamil Nadu'],
            types: ['funding'],
            topics: ['food'],
            latest: 1765670400000,
            signals: [
              {
                type: 'funding',
                title: 'Acme raises',
                link: 'https://x.in/a',
                source: 'ET',
                date: 1765670400000,
              },
              {
                type: 'funding',
                title: 'bad link',
                link: 'javascript:alert(1)',
              },
            ],
          },
        ],
        contacts: { acmefoods: { people: [] } },
        signals: { funding: 'Raised money' },
      },
      'acc',
      now
    );
    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r).toMatchObject({
      account_id: 'acc',
      key: 'acmefoods',
      score: 5.12,
      level: 'hot',
      south: true,
      in_news: true,
      contacts: { people: [] },
    });
    expect(r.signals[0]).toMatchObject({
      label: 'Raised money',
      link: 'https://x.in/a',
    });
    expect(r.signals[1].link).toBe('');
    expect(r.latest).toBe(new Date(1765670400000).toISOString());
  });
  it('skips bad entries and duplicates', () => {
    const rows = toRows(
      {
        leads: [
          { key: 'a b', company: 'X' },
          { key: 'ok', company: '' },
          { key: 'ok', company: 'Ok', level: 'boiling' },
          { key: 'ok', company: 'Ok 2' },
          null,
        ],
      },
      'acc',
      now
    );
    expect(rows.map((r) => [r.key, r.company, r.level])).toEqual([
      ['ok', 'Ok 2', 'watch'],
    ]);
  });
  it('survives junk', () => {
    expect(toRows(null, 'acc')).toEqual([]);
    expect(toRows({ leads: 'x' }, 'acc')).toEqual([]);
  });
  it('maps opportunities and skips bad ones', () => {
    const rows = toRows(
      {
        opportunities: [
          {
            key: 'oppab12cd',
            kind: 'sponsor',
            name: ' Chennai  Marathon ',
            org: 'Acme Foods',
            date: {
              start: Date.parse('2027-01-10T00:00:00Z'),
              end: Date.parse('2027-01-11T00:00:00Z'),
            },
            score: 6.04,
            sources: [
              {
                title: 'Acme sponsors marathon',
                link: 'https://x.in/m',
                source: 'The Hindu',
                date: 1765670400000,
              },
            ],
          },
          { key: 'acme', kind: 'event', name: 'Not an opp key' },
          { key: 'oppzz', kind: 'party', name: 'Unknown kind' },
          { key: 'oppyy', kind: 'event', name: '' },
        ],
      },
      'acc',
      now
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 'oppab12cd',
      company: 'Chennai Marathon',
      kind: 'sponsor',
      org: 'Acme Foods',
      starts_on: '2027-01-10',
      ends_on: '2027-01-11',
      level: 'watch',
    });
    expect(rows[0].signals[0]).toMatchObject({
      label: 'Event sponsor',
      link: 'https://x.in/m',
    });
  });
});
