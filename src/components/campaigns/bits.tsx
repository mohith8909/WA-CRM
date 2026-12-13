'use client';

import type { ReactNode, SelectHTMLAttributes } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { HealthLevel } from '@/lib/campaigns/model';
import type { TeamMember, DepartmentLite } from '@/lib/campaigns/types';

/** The native select used across the app's forms, styled to match. */
export function NativeSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        'border-border bg-muted text-foreground focus:border-primary h-9 w-full rounded-lg border px-2.5 text-sm transition-colors outline-none disabled:opacity-60',
        className
      )}
    >
      {children}
    </select>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('grid gap-1.5 text-sm', className)}>
      <span className="text-muted-foreground">{label}</span>
      {children}
      {hint ? (
        <span className="text-muted-foreground text-xs">{hint}</span>
      ) : null}
    </label>
  );
}

export function PersonOptions({
  members,
  emptyLabel,
}: {
  members: TeamMember[];
  emptyLabel: string;
}) {
  return (
    <>
      <option value="">{emptyLabel}</option>
      {members.map((m) => (
        <option key={m.user_id} value={m.user_id}>
          {m.full_name || m.email}
        </option>
      ))}
    </>
  );
}

export function DepartmentOptions({
  departments,
  emptyLabel,
}: {
  departments: DepartmentLite[];
  emptyLabel: string;
}) {
  return (
    <>
      <option value="">{emptyLabel}</option>
      {departments.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </>
  );
}

const HEALTH_DOT: Record<HealthLevel, string> = {
  on_track: 'bg-[var(--swatch-green)]',
  at_risk: 'bg-[var(--swatch-orange)]',
  off_track: 'bg-destructive',
  closed: 'bg-muted-foreground/50',
};

export function HealthBadge({
  level,
  className,
}: {
  level: HealthLevel;
  className?: string;
}) {
  const t = useTranslations('Campaigns.health');
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-sm whitespace-nowrap',
        className
      )}
    >
      <span
        aria-hidden
        className={cn('size-2 rounded-full', HEALTH_DOT[level])}
      />
      {t(level)}
    </span>
  );
}

/** Quiet status text with a dot; `tone` picks the dot colour. */
export function StatusDot({
  tone,
  children,
}: {
  tone: 'blue' | 'orange' | 'purple' | 'green' | 'red' | 'muted';
  children: ReactNode;
}) {
  const dot = {
    blue: 'bg-[var(--swatch-blue)]',
    orange: 'bg-[var(--swatch-orange)]',
    purple: 'bg-[var(--swatch-purple)]',
    green: 'bg-[var(--swatch-green)]',
    red: 'bg-destructive',
    muted: 'bg-muted-foreground/50',
  }[tone];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <span aria-hidden className={cn('size-1.5 rounded-full', dot)} />
      {children}
    </span>
  );
}

export const CAMPAIGN_STATUS_TONE = {
  planning: 'muted',
  in_production: 'blue',
  client_review: 'purple',
  live: 'green',
  completed: 'muted',
  on_hold: 'orange',
  cancelled: 'muted',
} as const;

export const CREATIVE_STATUS_TONE = {
  requested: 'muted',
  in_progress: 'blue',
  internal_review: 'purple',
  client_review: 'purple',
  changes_requested: 'orange',
  approved: 'green',
  delivered: 'green',
} as const;

export const TASK_STATUS_TONE = {
  todo: 'muted',
  in_progress: 'blue',
  blocked: 'red',
  done: 'green',
} as const;

export const CHANNEL_STATUS_TONE = {
  planned: 'muted',
  live: 'green',
  paused: 'orange',
  ended: 'muted',
} as const;

export function ProgressBar({
  value,
  className,
}: {
  value: number | null;
  className?: string;
}) {
  const pct = Math.round((value ?? 0) * 100);
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="bg-muted h-1.5 w-full min-w-16 overflow-hidden rounded-full">
        <div
          className="bg-primary h-full rounded-full transition-[width] duration-500 ease-[var(--ease-studio)]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-muted-foreground w-9 shrink-0 text-right font-mono text-xs tabular-nums">
        {value === null ? '–' : `${pct}%`}
      </span>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="border-border flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {hint ? (
        <p className="text-muted-foreground max-w-md text-sm">{hint}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Formats a date-only string (YYYY-MM-DD) without shifting it a day. */
export function formatDay(
  date: string | null | undefined,
  locale = 'en-IN'
): string {
  if (!date) return '–';
  const d = new Date(`${date}T00:00:00`);
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function formatNumber(
  n: number | null | undefined,
  locale = 'en-IN'
): string {
  if (n === null || n === undefined) return '–';
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
}

export function formatPercent(
  n: number | null | undefined,
  locale = 'en-IN'
): string {
  if (n === null || n === undefined) return '–';
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(n);
}

export function formatMoney(
  n: number | null | undefined,
  currency: string,
  locale = 'en-IN'
): string {
  if (n === null || n === undefined) return '–';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: n < 100 ? 2 : 0,
    }).format(n);
  } catch {
    return `${currency} ${formatNumber(n, locale)}`;
  }
}
