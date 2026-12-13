// Campaigns: shared constants, ad-result maths and campaign health.
// Pure functions only, so the list, the campaign page, My work and the
// Operations board all judge "late" and "at risk" the same way.

export const CAMPAIGN_STATUSES = [
  'planning',
  'in_production',
  'client_review',
  'live',
  'completed',
  'on_hold',
  'cancelled',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/** Campaigns still being worked on. */
export const OPEN_CAMPAIGN_STATUSES: readonly CampaignStatus[] = [
  'planning',
  'in_production',
  'client_review',
  'live',
  'on_hold',
];

export const TASK_STATUSES = [
  'todo',
  'in_progress',
  'blocked',
  'done',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PLATFORMS = [
  'meta_ads',
  'google_ads',
  'instagram',
  'facebook',
  'whatsapp',
  'linkedin',
  'youtube',
  'email',
  'other',
] as const;
export type Platform = (typeof PLATFORMS)[number];

export const OBJECTIVES = [
  'awareness',
  'traffic',
  'engagement',
  'leads',
  'messages',
  'sales',
] as const;
export type Objective = (typeof OBJECTIVES)[number];

export const CHANNEL_STATUSES = ['planned', 'live', 'paused', 'ended'] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export const CREATIVE_FORMATS = [
  'static',
  'carousel',
  'video',
  'reel',
  'story',
  'banner',
  'print',
  'logo',
  'other',
] as const;
export type CreativeFormat = (typeof CREATIVE_FORMATS)[number];

export const CREATIVE_STATUSES = [
  'requested',
  'in_progress',
  'internal_review',
  'client_review',
  'changes_requested',
  'approved',
  'delivered',
] as const;
export type CreativeStatus = (typeof CREATIVE_STATUSES)[number];

/** Common deliverable sizes, offered as one-tap chips. Width x height in px. */
export const SIZE_PRESETS: ReadonlyArray<{ size: string; label: string }> = [
  { size: '1080x1080', label: 'Feed square' },
  { size: '1080x1350', label: 'Feed portrait' },
  { size: '1080x1920', label: 'Story / Reel' },
  { size: '1200x628', label: 'Link / LinkedIn' },
  { size: '1920x1080', label: 'Video 16:9' },
  { size: '1280x720', label: 'YouTube thumbnail' },
  { size: '300x250', label: 'Display' },
  { size: '728x90', label: 'Leaderboard' },
  { size: '320x50', label: 'Mobile banner' },
  { size: 'A4', label: 'Print A4' },
];

/**
 * Cleans a size someone typed: "1080 X 1350" → "1080x1350". Free text such
 * as "A4" or "6ft x 3ft standee" is kept as typed (trimmed, max 40 chars).
 * Returns null for an empty entry.
 */
export function normalizeSize(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  const m = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})(\s*px)?$/i.exec(s);
  if (m) return `${m[1]}x${m[2]}`;
  return s.slice(0, 40);
}

export function addSize(sizes: readonly string[], raw: string): string[] {
  const s = normalizeSize(raw);
  if (!s || sizes.some((x) => x.toLowerCase() === s.toLowerCase()))
    return [...sizes];
  return [...sizes, s].slice(0, 20);
}

// ---- dates ---------------------------------------------------------

/** Today's date as YYYY-MM-DD in the browser's (or given) time zone. */
export function todayISO(now: Date = new Date(), timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(
    +from.slice(0, 4),
    +from.slice(5, 7) - 1,
    +from.slice(8, 10)
  );
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

export function addDays(date: string, days: number): string {
  const d = new Date(
    Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))
  );
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isOverdue(
  due: string | null | undefined,
  done: boolean,
  today: string
): boolean {
  return !!due && !done && due < today;
}

// ---- ad results ----------------------------------------------------

export interface ResultNumbers {
  impressions?: number | null;
  reach?: number | null;
  clicks?: number | null;
  leads?: number | null;
  quality_leads?: number | null;
  conversions?: number | null;
  spend?: number | string | null;
}

export interface ResultTotals {
  impressions: number;
  reach: number;
  clicks: number;
  leads: number;
  qualityLeads: number;
  conversions: number;
  spend: number;
  /** How many reports were added up. */
  reports: number;
}

const num = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? Number(v) : (v ?? 0);
  return Number.isFinite(n) ? (n as number) : 0;
};

export function sumResults(rows: readonly ResultNumbers[]): ResultTotals {
  const t: ResultTotals = {
    impressions: 0,
    reach: 0,
    clicks: 0,
    leads: 0,
    qualityLeads: 0,
    conversions: 0,
    spend: 0,
    reports: rows.length,
  };
  for (const r of rows) {
    t.impressions += num(r.impressions);
    t.reach += num(r.reach);
    t.clicks += num(r.clicks);
    t.leads += num(r.leads);
    t.qualityLeads += num(r.quality_leads);
    t.conversions += num(r.conversions);
    t.spend += num(r.spend);
  }
  t.spend = Math.round(t.spend * 100) / 100;
  return t;
}

export interface ResultRates {
  /** Clicks ÷ impressions, 0–1. */
  ctr: number | null;
  /** Spend per lead. */
  cpl: number | null;
  /** Spend per quality lead. */
  cpql: number | null;
  /** Quality leads ÷ leads, 0–1. */
  qualityRate: number | null;
  /** Spend per 1,000 impressions. */
  cpm: number | null;
}

const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export function resultRates(t: ResultTotals): ResultRates {
  return {
    ctr: ratio(t.clicks, t.impressions),
    cpl: t.spend > 0 ? ratio(t.spend, t.leads) : null,
    cpql: t.spend > 0 ? ratio(t.spend, t.qualityLeads) : null,
    qualityRate: ratio(t.qualityLeads, t.leads),
    cpm:
      t.spend > 0 && t.impressions > 0
        ? (t.spend / t.impressions) * 1000
        : null,
  };
}

/**
 * Checks a results form before saving. Returns a message key under
 * `Campaigns.results.errors`, or null when it's fine.
 */
export function validateResult(
  r: ResultNumbers & { period_start: string; period_end: string }
): 'periodOrder' | 'qualityOverLeads' | 'negative' | 'empty' | null {
  if (!r.period_start || !r.period_end || r.period_end < r.period_start)
    return 'periodOrder';
  const values = [
    r.impressions,
    r.reach,
    r.clicks,
    r.leads,
    r.quality_leads,
    r.conversions,
    r.spend,
  ];
  if (
    values.some((v) => v !== null && v !== undefined && v !== '' && num(v) < 0)
  )
    return 'negative';
  if (values.every((v) => v === null || v === undefined || v === ''))
    return 'empty';
  if (
    r.quality_leads != null &&
    r.leads != null &&
    num(r.quality_leads) > num(r.leads)
  ) {
    return 'qualityOverLeads';
  }
  return null;
}

// ---- health --------------------------------------------------------

export interface HealthTask {
  status: string;
  due_date: string | null;
}
export interface HealthCreative {
  status: string;
  due_date: string | null;
}
export interface HealthChannel {
  status: string;
  channel_results?: ReadonlyArray<{ period_end: string }> | null;
}
export interface HealthCampaign {
  status: string;
  launch_date: string | null;
  end_date?: string | null;
  campaign_tasks?: readonly HealthTask[] | null;
  campaign_creatives?: readonly HealthCreative[] | null;
  campaign_channels?: readonly HealthChannel[] | null;
}

export type HealthLevel = 'on_track' | 'at_risk' | 'off_track' | 'closed';

export type HealthReason =
  | 'overdueTasks'
  | 'blockedTasks'
  | 'overdueCreatives'
  | 'changesRequested'
  | 'awaitingClient'
  | 'staleResults'
  | 'launchSoon'
  | 'launchPassed';

export interface CampaignHealth {
  level: HealthLevel;
  reasons: HealthReason[];
  tasksDone: number;
  tasksTotal: number;
  /** 0–1 share of tasks and creatives finished, or null with none. */
  progress: number | null;
  overdueTasks: number;
  blockedTasks: number;
  overdueCreatives: number;
  creativesAwaitingClient: number;
  creativesChangesRequested: number;
  liveChannels: number;
  /** Live channels with no results reported for the last 7 days. */
  staleChannels: number;
  /** Days until launch (negative once passed), or null without a date. */
  launchInDays: number | null;
}

/** A live channel should have a report covering the last 7 days. */
export const RESULTS_STALE_DAYS = 7;

const CREATIVE_DONE = new Set(['approved', 'delivered']);

export function campaignHealth(
  c: HealthCampaign,
  today: string
): CampaignHealth {
  const tasks = c.campaign_tasks ?? [];
  const creatives = c.campaign_creatives ?? [];
  const channels = c.campaign_channels ?? [];

  const tasksDone = tasks.filter((t) => t.status === 'done').length;
  const overdueTasks = tasks.filter((t) =>
    isOverdue(t.due_date, t.status === 'done', today)
  ).length;
  const blockedTasks = tasks.filter((t) => t.status === 'blocked').length;
  const creativesDone = creatives.filter((r) =>
    CREATIVE_DONE.has(r.status)
  ).length;
  const overdueCreatives = creatives.filter((r) =>
    isOverdue(r.due_date, CREATIVE_DONE.has(r.status), today)
  ).length;
  const creativesAwaitingClient = creatives.filter(
    (r) => r.status === 'client_review'
  ).length;
  const creativesChangesRequested = creatives.filter(
    (r) => r.status === 'changes_requested'
  ).length;
  const live = channels.filter((h) => h.status === 'live');
  const since = addDays(today, -RESULTS_STALE_DAYS);
  const staleChannels = live.filter(
    (h) => !(h.channel_results ?? []).some((r) => r.period_end >= since)
  ).length;

  const items = tasks.length + creatives.length;
  const progress = items > 0 ? (tasksDone + creativesDone) / items : null;
  const launchInDays = c.launch_date ? daysBetween(today, c.launch_date) : null;

  const base = {
    tasksDone,
    tasksTotal: tasks.length,
    progress,
    overdueTasks,
    blockedTasks,
    overdueCreatives,
    creativesAwaitingClient,
    creativesChangesRequested,
    liveChannels: live.length,
    staleChannels,
    launchInDays,
  };

  if (c.status === 'completed' || c.status === 'cancelled') {
    return { level: 'closed', reasons: [], ...base };
  }

  const reasons: HealthReason[] = [];
  if (overdueTasks > 0) reasons.push('overdueTasks');
  if (blockedTasks > 0) reasons.push('blockedTasks');
  if (overdueCreatives > 0) reasons.push('overdueCreatives');
  if (creativesChangesRequested > 0) reasons.push('changesRequested');
  if (creativesAwaitingClient > 0) reasons.push('awaitingClient');
  if (staleChannels > 0) reasons.push('staleResults');

  const notLaunched = c.status !== 'live';
  const launchPassed = notLaunched && launchInDays !== null && launchInDays < 0;
  const launchSoon =
    notLaunched &&
    launchInDays !== null &&
    launchInDays >= 0 &&
    launchInDays <= 3 &&
    (progress ?? 0) < 0.8;
  if (launchPassed) reasons.push('launchPassed');
  if (launchSoon) reasons.push('launchSoon');

  let level: HealthLevel = 'on_track';
  if (launchPassed || overdueTasks + overdueCreatives >= 3) level = 'off_track';
  else if (
    overdueTasks > 0 ||
    overdueCreatives > 0 ||
    blockedTasks > 0 ||
    staleChannels > 0 ||
    launchSoon
  )
    level = 'at_risk';

  return { level, reasons, ...base };
}

/** Sort order for boards: worst first, then soonest launch. */
export function healthRank(level: HealthLevel): number {
  return { off_track: 0, at_risk: 1, on_track: 2, closed: 3 }[level];
}

// ---- local edits (instant updates before the server answers) --------

export type WorkTable = "campaign_tasks" | "campaign_creatives" | "campaign_channels" | "channel_results";

interface WithId {
  id: string;
}
interface WorkShape {
  campaign_tasks: WithId[];
  campaign_creatives: WithId[];
  campaign_channels: (WithId & { channel_results?: WithId[] })[];
}

/**
 * Applies one change to the loaded campaigns: `patch` merges into the row
 * with `id`, `null` removes it. Returns new arrays only where something
 * changed, so React re-renders just what moved.
 */
export function patchWork<C extends WorkShape>(
  campaigns: readonly C[],
  table: WorkTable,
  id: string,
  patch: Record<string, unknown> | null
): C[] {
  const edit = <R extends WithId>(rows: R[]): R[] => {
    if (!rows.some((r) => r.id === id)) return rows;
    return patch === null
      ? rows.filter((r) => r.id !== id)
      : rows.map((r) => (r.id === id ? ({ ...r, ...patch } as R) : r));
  };
  return campaigns.map((c) => {
    if (table === "channel_results") {
      const channels = c.campaign_channels.map((h) => {
        const results = h.channel_results ?? [];
        const next = edit(results);
        return next === results ? h : { ...h, channel_results: next };
      });
      return channels.some((h, i) => h !== c.campaign_channels[i])
        ? { ...c, campaign_channels: channels }
        : c;
    }
    const rows = c[table] as WithId[];
    const next = edit(rows);
    return next === rows ? c : { ...c, [table]: next };
  });
}
