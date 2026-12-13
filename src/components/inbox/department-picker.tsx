'use client';

// Thread-header control that routes (hands over) a chat to a
// department. Hidden until the account has departments.
//
// Routing goes through the route_conversation() RPC (migration 071),
// not a plain UPDATE: a hand-over to a department the agent can't see
// is allowed, and Postgres would refuse an UPDATE whose result the
// agent can no longer read.

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Building2, Check, ChevronDown } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { sortDepartments, type Department } from '@/lib/departments/model';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export function DepartmentPicker({
  conversationId,
  departmentId,
  canEdit,
  onRouted,
}: {
  conversationId: string;
  departmentId: string | null;
  canEdit: boolean;
  /** `stillVisible` false = the chat just left this agent's inbox. */
  onRouted: (departmentId: string | null, stillVisible: boolean) => void;
}) {
  const t = useTranslations('Departments');
  const [departments, setDepartments] = useState<Department[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase
      .from('departments')
      .select('*')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('[DepartmentPicker] load error:', error);
          setDepartments([]);
          return;
        }
        setDepartments(sortDepartments((data ?? []) as Department[]));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!departments || departments.length === 0) return null;

  const current = departments.find((d) => d.id === departmentId) ?? null;
  const reception = departments.find((d) => d.is_reception) ?? null;
  const label = current?.name ?? (reception ? reception.name : t('unrouted'));

  const route = async (target: Department | null) => {
    if ((target?.id ?? null) === departmentId) return;
    setSaving(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('route_conversation', {
      p_conversation_id: conversationId,
      p_department_id: target?.id ?? null,
    });
    setSaving(false);
    if (error) {
      console.error('[DepartmentPicker] route error:', error);
      toast.error(t('routeFailed'));
      return;
    }
    const stillVisible = data !== false;
    const name = target?.name ?? reception?.name ?? t('unrouted');
    toast.success(
      stillVisible ? t('routed', { name }) : t('routedAway', { name })
    );
    onRouted(target?.id ?? null, stillVisible);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!canEdit || saving}
        title={t('routeTitle')}
        aria-label={`${t('routeTitle')}: ${label}`}
        className={cn(
          'touch-target hover:bg-muted inline-flex h-7 max-w-[10rem] items-center justify-center gap-1 rounded-md px-2 text-xs disabled:opacity-60',
          current ? 'text-primary' : 'text-muted-foreground'
        )}
      >
        <Building2 className="h-3 w-3 shrink-0" />
        <span className="truncate">{label}</span>
        <ChevronDown className="h-3 w-3 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="border-border bg-popover">
        {departments.map((d) => (
          <DropdownMenuItem
            key={d.id}
            onClick={() => void route(d)}
            className={cn(
              'text-sm',
              d.id === departmentId ? 'text-primary' : 'text-popover-foreground'
            )}
          >
            <span className="flex-1">{d.name}</span>
            {d.id === departmentId && <Check className="ml-2 h-3 w-3" />}
          </DropdownMenuItem>
        ))}
        {departmentId && (
          <>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              onClick={() => void route(null)}
              className="text-muted-foreground text-sm"
            >
              {t('backToReception')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
