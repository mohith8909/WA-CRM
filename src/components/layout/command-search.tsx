'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Megaphone,
  Search,
  User,
  CornerDownLeft,
  LayoutGrid,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useScreenAccess } from '@/hooks/use-screen-access';
import { canOpen } from '@/lib/navigation/screens';
import { contactSearchFilter } from '@/lib/contacts/search-filter';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

/** Window event that opens search from anywhere (the phone tab bar uses it). */
export const OPEN_COMMAND_SEARCH = 'wacrm:open-search';

interface Result {
  id: string;
  kind: 'page' | 'campaign' | 'contact';
  label: string;
  hint?: string;
  href?: string;
  contactId?: string;
}

const PAGES: { href: string; key: string }[] = [
  { href: '/dashboard', key: 'dashboard' },
  { href: '/inbox', key: 'inbox' },
  { href: '/campaigns', key: 'campaigns' },
  { href: '/my-work', key: 'myWork' },
  { href: '/operations', key: 'operations' },
  { href: '/notifications', key: 'notifications' },
  { href: '/contacts', key: 'contacts' },
  { href: '/pipelines', key: 'pipelines' },
  { href: '/broadcasts', key: 'broadcasts' },
  { href: '/automations', key: 'automations' },
  { href: '/flows', key: 'flows' },
  { href: '/agents', key: 'aiAgents' },
  { href: '/settings', key: 'settings' },
];

/** Escapes `%`, `_` and `,` for a PostgREST ilike inside an or() filter. */
function likeTerm(q: string): string {
  return q.replace(/[%_,()*\\]/g, ' ').trim();
}

/**
 * Search everything from the top bar: pages, campaigns (by name or client)
 * and contacts (by name, phone or company). Ctrl+K or ⌘K opens it from
 * anywhere; arrows move, Enter opens. A contact opens its chat when it
 * has one, otherwise the contacts page.
 */
export function CommandSearch() {
  const t = useTranslations('Header');
  const tNav = useTranslations('Sidebar');
  const router = useRouter();
  const { accountId } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Result[]>([]);
  const [active, setActive] = useState(0);
  const [isMac, setIsMac] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_COMMAND_SEARCH, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_COMMAND_SEARCH, onOpen);
    };
  }, []);

  const pages = useMemo<Result[]>(() => {
    const q = query.trim().toLowerCase();
    return PAGES.map((p) => ({
      id: p.href,
      kind: 'page' as const,
      label: tNav(p.key),
      href: p.href,
    })).filter((p) => !q || p.label.toLowerCase().includes(q));
  }, [query, tNav]);

  useEffect(() => {
    const q = query.trim();
    const mine = ++seq.current;
    if (!open || !accountId || q.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFound([]);
      return;
    }
    const timer = setTimeout(async () => {
      const term = likeTerm(q);
      const contactFilter = contactSearchFilter(q, { includeEmail: true });
      const [camps, contacts] = await Promise.all([
        term
          ? supabase
              .from('campaigns')
              .select('id, name, client_name')
              .eq('account_id', accountId)
              .or(`name.ilike.*${term}*,client_name.ilike.*${term}*`)
              .limit(5)
          : Promise.resolve({ data: [] }),
        contactFilter
          ? supabase
              .from('contacts')
              .select('id, name, phone, company')
              .eq('account_id', accountId)
              .or(`${contactFilter},company.ilike.*${term}*`)
              .limit(5)
          : Promise.resolve({ data: [] }),
      ]);
      if (mine !== seq.current) return;
      setFound([
        ...(
          (camps.data ?? []) as {
            id: string;
            name: string;
            client_name: string | null;
          }[]
        ).map((c) => ({
          id: `c:${c.id}`,
          kind: 'campaign' as const,
          label: c.name,
          hint: c.client_name ?? undefined,
          href: `/campaigns/${c.id}`,
        })),
        ...(
          (contacts.data ?? []) as {
            id: string;
            name: string;
            phone: string;
            company: string | null;
          }[]
        ).map((c) => ({
          id: `p:${c.id}`,
          kind: 'contact' as const,
          label: c.name,
          hint: [c.company, c.phone].filter(Boolean).join(' · '),
          contactId: c.id,
        })),
      ]);
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open, accountId, supabase]);

  // only what this person's departments can open (contacts open in the inbox or Contacts)
  const { allowed } = useScreenAccess();
  const results = useMemo(
    () =>
      [...found, ...pages].filter((r) =>
        r.href ? canOpen(r.href, allowed) : canOpen('/inbox', allowed) || canOpen('/contacts', allowed),
      ),
    [found, pages, allowed],
  );

  const go = useCallback(
    async (r: Result) => {
      setOpen(false);
      setQuery('');
      if (r.href) return router.push(r.href);
      if (r.contactId) {
        const { data } = await supabase
          .from('conversations')
          .select('id')
          .eq('contact_id', r.contactId)
          .order('last_message_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        router.push(data?.id ? `/inbox?c=${data.id}` : '/contacts');
      }
    },
    [router, supabase]
  );

  const groups: { key: Result['kind']; label: string; icon: typeof Search }[] =
    [
      { key: 'campaign', label: t('searchCampaigns'), icon: Megaphone },
      { key: 'contact', label: t('searchContacts'), icon: User },
      { key: 'page', label: t('searchPages'), icon: LayoutGrid },
    ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('search')}
        aria-keyshortcuts="Control+K Meta+K"
        className="text-muted-foreground hover:text-foreground sm:border-border sm:bg-muted/60 max-sm:hover:bg-muted flex h-10 items-center gap-2 rounded-lg text-sm transition-colors max-sm:w-10 max-sm:justify-center sm:h-9 sm:w-44 sm:border sm:px-3"
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 text-left sm:inline">
          {t('search')}
        </span>
        <kbd className="border-border bg-background hidden rounded border px-1.5 font-mono text-[11px] sm:inline">
          {isMac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </button>

      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setQuery('');
        }}
      >
        <DialogContent
          className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
          showCloseButton={false}
        >
          <DialogTitle className="sr-only">{t('search')}</DialogTitle>
          <div className="border-border flex items-center gap-2 border-b px-3">
            <Search className="text-muted-foreground size-4 shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, results.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === 'Enter' && results[active]) {
                  e.preventDefault();
                  void go(results[active]);
                }
              }}
              placeholder={t('searchPlaceholder')}
              aria-label={t('search')}
              role="combobox"
              aria-expanded
              aria-controls="command-search-results"
              aria-activedescendant={
                results[active] ? `cs-${results[active].id}` : undefined
              }
              className="placeholder:text-muted-foreground h-12 w-full bg-transparent text-base outline-none sm:text-sm"
            />
          </div>
          <div
            id="command-search-results"
            role="listbox"
            aria-label={t('search')}
            className="max-h-[60vh] overflow-y-auto p-2"
          >
            {results.length === 0 ? (
              <p className="text-muted-foreground px-3 py-6 text-center text-sm">
                {t('searchEmpty')}
              </p>
            ) : (
              groups.map((g) => {
                const items = results.filter((r) => r.kind === g.key);
                if (items.length === 0) return null;
                return (
                  <div
                    key={g.key}
                    role="group"
                    aria-label={g.label}
                    className="mb-1"
                  >
                    <p className="text-muted-foreground px-2 pt-2 pb-1 text-xs">
                      {g.label}
                    </p>
                    {items.map((r) => {
                      const i = results.indexOf(r);
                      return (
                        <div
                          key={r.id}
                          id={`cs-${r.id}`}
                          role="option"
                          aria-selected={i === active}
                          onMouseMove={() => setActive(i)}
                          onClick={() => void go(r)}
                          className={cn(
                            'flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm',
                            i === active && 'bg-muted'
                          )}
                        >
                          <g.icon
                            className="text-muted-foreground size-4 shrink-0"
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {r.label}
                            {r.hint ? (
                              <span className="text-muted-foreground">
                                {' '}
                                · {r.hint}
                              </span>
                            ) : null}
                          </span>
                          {i === active ? (
                            <CornerDownLeft
                              className="text-muted-foreground size-3.5"
                              aria-hidden
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
