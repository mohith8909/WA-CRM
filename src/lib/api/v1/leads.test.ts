import { describe, expect, it } from 'vitest';
import {
  dealNotes,
  dealStatusFor,
  parseLead,
  shouldMoveStage,
  stageForStatus,
} from './leads';

const STAGES = [
  { id: 'a', name: 'New lead', position: 0 },
  { id: 'b', name: 'Qualified', position: 1 },
  { id: 'c', name: 'Proposal sent', position: 2 },
  { id: 'd', name: 'Negotiation', position: 3 },
  { id: 'e', name: 'Won', position: 4 },
];

describe('parseLead', () => {
  it('accepts a Lead Radar push', () => {
    const r = parseLead({
      ref: 'tatamotors',
      company: '  Tata   Motors ',
      status: 'talks',
      value: '450000',
      ownerEmail: 'Asha@Brandtomandbrandter.com',
      email: 'cmo@tata.com',
      link: 'https://brandtomandbrandter.com/for/tata',
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.lead.company).toBe('Tata Motors');
      expect(r.lead.value).toBe(450000);
      expect(r.lead.ownerEmail).toBe('asha@brandtomandbrandter.com');
    }
  });
  it('rejects bad input with a clear reason', () => {
    expect(parseLead({ company: 'X' })).toMatchObject({ ok: false });
    expect(parseLead({ ref: 'x' })).toMatchObject({ ok: false });
    expect(
      parseLead({ ref: 'x', company: 'X', status: 'maybe' })
    ).toMatchObject({ ok: false });
    expect(parseLead({ ref: 'x', company: 'X', value: -1 })).toMatchObject({
      ok: false,
    });
    expect(
      parseLead({ ref: 'x', company: 'X', link: 'http://x' })
    ).toMatchObject({ ok: false });
    expect(parseLead([])).toMatchObject({ ok: false });
  });
});

describe('stageForStatus', () => {
  it('maps statuses onto open stages and won onto the won stage', () => {
    expect(stageForStatus(STAGES, 'new')?.id).toBe('a');
    expect(stageForStatus(STAGES, 'contacted')?.id).toBe('b');
    expect(stageForStatus(STAGES, 'talks')?.id).toBe('c');
    expect(stageForStatus(STAGES, 'won')?.id).toBe('e');
    expect(stageForStatus(STAGES, 'nofit')).toBeNull();
  });
  it('copes with short pipelines', () => {
    const two = [
      { id: 'x', name: 'Open', position: 0 },
      { id: 'y', name: 'Done', position: 1 },
    ];
    expect(stageForStatus(two, 'talks')?.id).toBe('y');
    expect(stageForStatus(two, 'won')?.id).toBe('y');
    expect(stageForStatus([], 'talks')).toBeNull();
  });
});

describe('deal updates', () => {
  it('never moves a deal backwards', () => {
    expect(shouldMoveStage(STAGES[3], STAGES[1])).toBe(false);
    expect(shouldMoveStage(STAGES[1], STAGES[3])).toBe(true);
    expect(shouldMoveStage(undefined, STAGES[0])).toBe(true);
  });
  it('maps status and writes notes', () => {
    expect(dealStatusFor('won')).toBe('won');
    expect(dealStatusFor('nofit')).toBe('lost');
    expect(dealStatusFor('talks')).toBe('open');
    const p = parseLead({
      ref: 'r',
      company: 'C',
      contactName: 'Asha',
      email: 'a@c.in',
      nextStep: 'Send deck',
    });
    expect(p.ok && dealNotes(p.lead)).toBe(
      'Contact: Asha, a@c.in\nNext step: Send deck'
    );
  });
});
