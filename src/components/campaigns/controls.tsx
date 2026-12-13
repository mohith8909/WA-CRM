'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { addDays, todayISO } from '@/lib/campaigns/model';
import type { DepartmentLite, TeamMember } from '@/lib/campaigns/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// ---- choice select: the app's own dropdown -------------------------

export interface Choice {
  value: string;
  label: string;
}

/** Base UI can't hold "" as a value, so "nothing picked" travels as this. */
const NONE = '__none__';

export function ChoiceSelect({
  value,
  onChange,
  choices,
  emptyLabel,
  ariaLabel,
  disabled,
  className,
  size = 'default',
}: {
  value: string;
  onChange: (value: string) => void;
  choices: Choice[];
  /** When set, adds a first option that means "none" and returns "". */
  emptyLabel?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'default';
}) {
  const items = emptyLabel
    ? [{ value: NONE, label: emptyLabel }, ...choices]
    : choices;
  return (
    <Select
      value={value === '' && emptyLabel ? NONE : value}
      onValueChange={(v) => onChange(v === NONE || v === null ? '' : String(v))}
      disabled={disabled}
    >
      <SelectTrigger
        size={size}
        aria-label={ariaLabel}
        className={cn('bg-muted w-full pointer-coarse:h-11', className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((c) => (
          <SelectItem key={c.value} value={c.value}>
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const personChoices = (members: TeamMember[]): Choice[] =>
  members.map((m) => ({ value: m.user_id, label: m.full_name || m.email }));

export const departmentChoices = (departments: DepartmentLite[]): Choice[] =>
  departments.map((d) => ({ value: d.id, label: d.name }));

// ---- date field: shows "13 Dec 2026", picks from a calendar ---------

const LOCALE = 'en-IN';

export function formatLongDay(date: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${date}T00:00:00`));
}

/** The 6×7 grid of dates for the month containing `month` (YYYY-MM-01), weeks start Monday. */
export function monthGrid(month: string): string[] {
  const first = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7; // Monday = 0
  const start = addDays(first.toISOString().slice(0, 10), -offset);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

function shiftMonth(month: string, by: number): string {
  const d = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}

export function DateField({
  value,
  onChange,
  ariaLabel,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
}) {
  const t = useTranslations('Campaigns.date');
  const today = todayISO();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((value || today).slice(0, 7) + '-01');
  const days = useMemo(() => monthGrid(month), [month]);
  const weekdays = useMemo(
    () =>
      // 2024-01-01 was a Monday
      Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat(LOCALE, { weekday: 'narrow' }).format(
          new Date(Date.UTC(2024, 0, 1 + i))
        )
      ),
    []
  );
  const title = new Intl.DateTimeFormat(LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}T00:00:00Z`));

  const pick = (d: string) => {
    onChange(d);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setMonth((value || today).slice(0, 7) + '-01');
      }}
    >
      <PopoverTrigger
        aria-label={value ? `${ariaLabel}: ${formatLongDay(value)}` : ariaLabel}
        className={cn(
          'border-border bg-muted focus-visible:border-primary flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-left text-sm transition-colors outline-none pointer-coarse:h-11',
          !value && 'text-muted-foreground',
          className
        )}
      >
        <CalendarDays className="text-muted-foreground size-4 shrink-0" />
        <span className="flex-1 truncate tabular-nums">
          {value ? formatLongDay(value) : (placeholder ?? t('pick'))}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-3">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            aria-label={t('previous')}
            onClick={() => setMonth(shiftMonth(month, -1))}
            className="text-muted-foreground hover:bg-muted hover:text-foreground flex size-8 items-center justify-center rounded-md"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-sm font-medium" aria-live="polite">
            {title}
          </span>
          <button
            type="button"
            aria-label={t('next')}
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="text-muted-foreground hover:bg-muted hover:text-foreground flex size-8 items-center justify-center rounded-md"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div
          role="grid"
          aria-label={title}
          className="grid grid-cols-7 gap-0.5 text-center"
        >
          {weekdays.map((w, i) => (
            <span
              key={i}
              aria-hidden
              className="text-muted-foreground pb-1 text-xs"
            >
              {w}
            </span>
          ))}
          {days.map((d) => {
            const inMonth = d.slice(0, 7) === month.slice(0, 7);
            const selected = d === value;
            return (
              <button
                key={d}
                type="button"
                onClick={() => pick(d)}
                aria-label={formatLongDay(d)}
                aria-pressed={selected}
                className={cn(
                  'flex size-9 items-center justify-center rounded-md text-sm tabular-nums transition-colors',
                  selected
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-muted',
                  !inMonth && !selected && 'text-muted-foreground/50',
                  d === today && !selected && 'text-primary font-medium'
                )}
              >
                {Number(d.slice(8))}
              </button>
            );
          })}
        </div>
        <div className="border-border mt-2 flex items-center justify-between gap-2 border-t pt-2">
          <div className="flex gap-1">
            <QuickPick onClick={() => pick(today)}>{t('today')}</QuickPick>
            <QuickPick onClick={() => pick(addDays(today, 1))}>
              {t('tomorrow')}
            </QuickPick>
            <QuickPick onClick={() => pick(addDays(today, 7))}>
              {t('nextWeek')}
            </QuickPick>
          </div>
          {value ? (
            <button
              type="button"
              onClick={() => pick('')}
              className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs"
            >
              <X className="size-3" />
              {t('clear')}
            </button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function QuickPick({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="border-border hover:border-primary rounded-md border px-2 py-1 text-xs transition-colors"
    >
      {children}
    </button>
  );
}

// ---- unsaved changes guard -----------------------------------------

/**
 * Wraps a sheet or dialog's onOpenChange: closing with unsaved edits asks
 * first. Returns the guarded handler and the confirm dialog to render.
 */
export function useDiscardGuard(dirty: boolean, close: () => void) {
  const t = useTranslations('Campaigns.common');
  const [asking, setAsking] = useState(false);
  const request = () => (dirty ? setAsking(true) : close());
  const dialog = (
    <AlertDialog open={asking} onOpenChange={setAsking}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('discardTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('discardBody')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('keepEditing')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              setAsking(false);
              close();
            }}
          >
            {t('discard')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { request, dialog };
}
