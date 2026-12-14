@AGENTS.md

# Agency CRM (Brandtom & Brandter)

A WhatsApp CRM for a branding, marketing and advertising agency in India, built on the open-source wacrm (github.com/ArnasDon/wacrm). Work happens on the `agency-crm` branch; `main` is the untouched upstream copy, so never push to it.

## Stack

- Next.js 16 app router, mostly client pages (`src/app/(dashboard)/…`)
- Supabase: Postgres with row-level security, SECURITY DEFINER helpers, realtime channels
- Tailwind v4, base-ui (Select, Popover, Dialog, Tabs), sonner toasts, dnd-kit, lucide icons
- next-intl with `messages/en.json`, `es.json`, `pt.json`, `ko.json`. A parity test needs every key in all four files; new keys can reuse the English text in the other three
- Hosting plan: Supabase Free plus an Oracle Always Free VM. `deploy/setup-server.sh` sets up the VM, `deploy/crm.sh` (installed as `crm`) runs `crm update`, `crm migrate`, logs and backups. See `docs/go-live.md`

## Commands

```
npm run typecheck   # tsc --noEmit
npm run lint
npm test            # vitest, about 1,950 tests
npm run build
```

Prettier uses single quotes, so match the current formatting when patching strings.

## What the agency added (migrations 070–078)

- 070 Microsoft 365 sign-in, auto-joining the workspace (`docs/microsoft-365-login.md`)
- 071 Departments with hard-locked visibility: owners and admins decide which department sees which group chats (`docs/departments.md`)
- 072 Campaigns: tasks, ad channel results typed in by the Digital team (impressions, leads, quality leads, spend), Design creatives (sizes, approval, share link), My work, Operations board (`docs/campaigns.md`, `src/components/campaigns/`)
- 073 Notifications for assignments, the bell in the top bar
- 074 `profiles.home_page`: start page per person (`src/lib/navigation/home.ts`, `src/components/layout/home-router.tsx`)
- 075 `departments.screens`: which screens each department sees, ticked in Settings › Departments (`src/lib/navigation/screens.ts`, `src/hooks/use-screen-access.ts`, `src/components/layout/screen-guard.tsx`). Hides screens only; data stays account-wide except chats
- 076 `radar_leads`: Lead Radar in the CRM at `/lead-radar`, readable only by people who can open that screen (`can_open_screen`). The website still reads the news; `crm tick radar` (every 10 min, `src/app/api/radar/cron`) copies its `/api/radar/feed`. Status, owner, value and notes live on the lead's deal (`external_ref`); contact lookups go through the website (`/api/radar/contacts`)
- 077 BeeBird at `/beebird` and inside each Lead Radar lead (`src/lib/beebird/`, `src/components/beebird/`): AI brief, 3 emails and a pitch page, approved by a person, sent from their own Outlook (Graph, refresh key encrypted with ENCRYPTION_KEY), follow-ups day 3 and 7, stops on reply. `crm tick beebird` every 5 min. Pitch pages show on the website's `/for/<slug>`, which reads `GET /api/beebird/pitch/<slug>` (published pages only). Records are the website's document shape
- 078 Opportunities in Lead Radar (`radar_leads.kind`; news ones come in the feed, staff add links through `/api/radar/opportunity`, `added_by` set) and the 9 am morning email (`src/lib/radar/digest.ts`, run inside `crm tick radar`, sent from the person's own Outlook or to the bell as type `radar`; switch at `/api/radar/digest`)
- Switch-over from the website's staff area: `sudo crm import-website` (`src/lib/radar/import.ts`, `POST /api/radar/import`), then `STAFF_MOVED_TO` on the website. Steps in `docs/lead-radar-move.md`
- `POST /api/v1/leads` takes leads from the company website's Lead Radar (branch `crm-sync` of mohith8909/brandtom-brandter-website, not merged)
- UI: graphite neutrals with blue, orange, purple and green accents, light/dark switch, phone tab bar, Ctrl+K search, undo after deletes, `ChoiceSelect` and `DateField` in `src/components/campaigns/controls.tsx`

Departments in use: Business Development, Digital, Graphic Design, Operations, Reception, plus CEO and Admin roles.

## Rules

- Every new table gets row-level security in its migration. Department visibility is enforced in the database, not only in the UI
- New migrations are numbered after the last one in `supabase/migrations/`
- Realtime channel names must be unique per component instance (`useId()`); two hooks on one name crash the page
- Never put real keys, tokens or passwords in the repo; `.env.example` lists the names only

## Next ideas (not started)

Navigation: Back returns where you came from and list filters live in the URL; highlight the exact item opened from a link or notification; search actions, recent items and keyboard shortcuts with a `?` help sheet; pinned campaigns; collapsible sidebar; notification preview panel; off-track count on Operations.

Product: approve-or-change buttons sent to clients on WhatsApp, an audit log, opt-out handling.
