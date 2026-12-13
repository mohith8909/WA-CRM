import { describe, expect, it } from 'vitest';
import {
  addDays,
  addSize,
  campaignHealth,
  daysBetween,
  normalizeSize,
  patchWork,
  resultRates,
  sumResults,
  todayISO,
  validateResult,
} from './model';

const TODAY = '2026-12-13';

describe('sizes', () => {
  it('normalises pixel sizes and keeps free text', () => {
    expect(normalizeSize(' 1080 X 1350 ')).toBe('1080x1350');
    expect(normalizeSize('1920×1080px')).toBe('1920x1080');
    expect(normalizeSize('6ft x 3ft standee')).toBe('6ft x 3ft standee');
    expect(normalizeSize('   ')).toBeNull();
  });
  it('adds without duplicates', () => {
    expect(addSize(['1080x1080'], '1080 x 1080')).toEqual(['1080x1080']);
    expect(addSize(['1080x1080'], 'A4')).toEqual(['1080x1080', 'A4']);
  });
});

describe('dates', () => {
  it('counts days and adds days across months', () => {
    expect(daysBetween('2026-12-13', '2026-12-20')).toBe(7);
    expect(daysBetween('2026-12-13', '2026-12-10')).toBe(-3);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it("gives today's date in a time zone", () => {
    // 20:00 UTC on the 12th is already the 13th in India
    expect(todayISO(new Date('2026-12-12T20:00:00Z'), 'Asia/Kolkata')).toBe(
      '2026-12-13'
    );
  });
});

describe('ad results', () => {
  const totals = sumResults([
    {
      impressions: 120000,
      clicks: 2400,
      leads: 180,
      quality_leads: 62,
      spend: '18500.00',
    },
    {
      impressions: 80000,
      clicks: 1600,
      leads: 120,
      quality_leads: 38,
      spend: 11500,
    },
  ]);
  it('adds up reports, including spend sent as text', () => {
    expect(totals).toMatchObject({
      impressions: 200000,
      clicks: 4000,
      leads: 300,
      qualityLeads: 100,
      spend: 30000,
      reports: 2,
    });
  });
  it('works out CTR, cost per lead and quality rate', () => {
    const r = resultRates(totals);
    expect(r.ctr).toBeCloseTo(0.02);
    expect(r.cpl).toBeCloseTo(100);
    expect(r.cpql).toBeCloseTo(300);
    expect(r.qualityRate).toBeCloseTo(1 / 3);
    expect(r.cpm).toBeCloseTo(150);
  });
  it('leaves rates empty rather than dividing by zero', () => {
    expect(resultRates(sumResults([]))).toEqual({
      ctr: null,
      cpl: null,
      cpql: null,
      qualityRate: null,
      cpm: null,
    });
  });
  it('validates a report', () => {
    const base = { period_start: '2026-12-01', period_end: '2026-12-07' };
    expect(validateResult({ ...base, leads: 10, quality_leads: 4 })).toBeNull();
    expect(validateResult({ ...base, leads: 4, quality_leads: 10 })).toBe(
      'qualityOverLeads'
    );
    expect(
      validateResult({ ...base, period_end: '2026-11-30', leads: 1 })
    ).toBe('periodOrder');
    expect(validateResult({ ...base })).toBe('empty');
    expect(validateResult({ ...base, spend: -5 })).toBe('negative');
  });
});

describe('campaign health', () => {
  it('is on track with nothing late', () => {
    const h = campaignHealth(
      {
        status: 'in_production',
        launch_date: '2026-12-30',
        campaign_tasks: [
          { status: 'done', due_date: '2026-12-10' },
          { status: 'todo', due_date: '2026-12-20' },
        ],
      },
      TODAY
    );
    expect(h.level).toBe('on_track');
    expect(h.progress).toBe(0.5);
    expect(h.launchInDays).toBe(17);
  });

  it('is at risk with an overdue task or a live channel without recent results', () => {
    expect(
      campaignHealth(
        {
          status: 'in_production',
          launch_date: null,
          campaign_tasks: [{ status: 'todo', due_date: '2026-12-12' }],
        },
        TODAY
      ).level
    ).toBe('at_risk');
    const stale = campaignHealth(
      {
        status: 'live',
        launch_date: '2026-11-01',
        campaign_channels: [
          { status: 'live', channel_results: [{ period_end: '2026-12-01' }] },
          { status: 'live', channel_results: [{ period_end: '2026-12-12' }] },
        ],
      },
      TODAY
    );
    expect(stale.level).toBe('at_risk');
    expect(stale.staleChannels).toBe(1);
    expect(stale.reasons).toContain('staleResults');
  });

  it('is off track once launch has passed without going live', () => {
    const h = campaignHealth(
      { status: 'client_review', launch_date: '2026-12-10' },
      TODAY
    );
    expect(h.level).toBe('off_track');
    expect(h.reasons).toContain('launchPassed');
  });

  it('flags a launch within 3 days with most work open', () => {
    const h = campaignHealth(
      {
        status: 'in_production',
        launch_date: '2026-12-15',
        campaign_creatives: [
          { status: 'in_progress', due_date: null },
          { status: 'approved', due_date: null },
        ],
      },
      TODAY
    );
    expect(h.reasons).toContain('launchSoon');
    expect(h.level).toBe('at_risk');
  });

  it('counts creatives waiting on the client and revision requests', () => {
    const h = campaignHealth(
      {
        status: 'client_review',
        launch_date: null,
        campaign_creatives: [
          { status: 'client_review', due_date: null },
          { status: 'changes_requested', due_date: null },
        ],
      },
      TODAY
    );
    expect(h.creativesAwaitingClient).toBe(1);
    expect(h.creativesChangesRequested).toBe(1);
    expect(h.level).toBe('on_track');
  });

  it('closes finished campaigns', () => {
    expect(
      campaignHealth({ status: 'completed', launch_date: '2026-01-01' }, TODAY)
        .level
    ).toBe('closed');
  });
});


describe("patchWork", () => {
  const base = [
    {
      id: "c1",
      campaign_tasks: [{ id: "t1", status: "todo" }, { id: "t2", status: "todo" }],
      campaign_creatives: [],
      campaign_channels: [{ id: "h1", channel_results: [{ id: "r1", leads: 4 }] }],
    },
  ];
  it("updates one task and leaves the rest untouched", () => {
    const next = patchWork(base, "campaign_tasks", "t1", { status: "done" });
    expect(next[0].campaign_tasks[0]).toEqual({ id: "t1", status: "done" });
    expect(next[0].campaign_tasks[1]).toBe(base[0].campaign_tasks[1]);
    expect(next[0].campaign_channels).toBe(base[0].campaign_channels);
  });
  it("removes rows, including nested results", () => {
    expect(patchWork(base, "campaign_tasks", "t2", null)[0].campaign_tasks).toHaveLength(1);
    expect(patchWork(base, "channel_results", "r1", null)[0].campaign_channels[0].channel_results).toEqual([]);
  });
  it("returns the same campaign when the id isn't there", () => {
    expect(patchWork(base, "campaign_tasks", "nope", { status: "done" })[0]).toBe(base[0]);
  });
});
