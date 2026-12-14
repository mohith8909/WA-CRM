# Departments and department access

The owner and admins decide which departments can see which other
departments' client chats. It's enforced in the database (row-level
security, migration `071_departments.sql`), so a hidden chat can't be
opened from the inbox, search, realtime updates, a direct link, or the
dashboard.

## The rules

1. **Owner and admins see every chat.**
2. **A department always sees its own chats.**
3. **Ticked departments see more.** In the grid, tick "Operations can see
   Business Development" and everyone in Operations also sees BD's chats.
   It's one-way: BD doesn't see Operations unless you tick that too.
4. **People can be in several departments** and see everything any of
   their departments can see.
5. **New client chats go to the reception department** until someone
   routes them. With no reception set, unrouted chats are visible to
   everyone (Settings shows a warning).
6. **Whoever a chat is assigned to always sees it**, even outside their
   department.
7. **Before you create the first department, nothing changes:** everyone
   sees every chat, exactly as before.

## Setting it up (owner or admin)

Settings → **Departments**:

1. Add the departments, e.g. Business Development, Digital, Graphic
   Design, Operations. The first one you add becomes reception; change it
   with **Make reception**.
2. Add people to each department with **+ Add person**. The owner and
   admins aren't listed because they already see everything.
3. In **Who can see whose chats**, tick the access you want. Each row is
   the department that gets to look; each column is the department being
   looked at.

## Which screens each department sees

Settings → Departments → **Which screens each department sees** (migration
`075_department_screens.sql`). Tick, per department, the screens its people
can open: Dashboard, Inbox, Campaigns, My work, Operations, Contacts,
Pipelines, Broadcasts, Automations, Flows, AI agents, and the website's Lead
Radar and BeeBird. A hidden screen leaves the menu, the phone tab bar and
Ctrl+K search, and opening its link sends the person to their start page.

- Owners and admins see every screen.
- Someone in several departments sees every screen any of them has.
- Until you change a department's row it uses a starting set from its name
  (Business Development: Dashboard, Inbox, Campaigns, My work, Contacts,
  Pipelines, Lead Radar, BeeBird; see `src/lib/navigation/screens.ts`).
- Before any department exists, everyone sees every screen.
- Notifications and personal Settings are always open.

This hides screens; it doesn't lock the data behind them. Chats are locked
(above); deals, contacts and campaigns stay account-wide (below).

## Routing chats (agents)

In the inbox, the department button in the chat header shows where a
chat lives. Pick another department to hand it over. If you hand it to a
department you can't see, it leaves your inbox straight away (you'll see
a message saying so). **Back to reception** returns it to the unrouted
queue.

A chat an agent starts themselves goes to that agent's first department,
so it doesn't disappear from their own inbox.

Deleting a department sends its chats back to reception.

## What department access does not cover

These stay account-wide:

- **Contacts and contact notes.** Everyone can see the contact list and
  notes on a contact; only the conversation and its messages are locked.
  Don't put confidential details in contact notes.
- **Deals and pipelines.**
- **API keys (`/api/v1`) and the MCP server.** An API key acts for the
  whole account. Only owners and admins can create keys.
- **Automations, flows and the WhatsApp webhook**, which run on the
  server as the account.
- **Dashboard totals** (message volume, reply times). The dashboard's
  lists of waiting chats and failed messages only show chats you can see.
- **Chat media files.** Their links are long random addresses that only
  appear inside messages, and messages are locked, but a link someone
  copies and shares still opens for any member of the account.

## Database objects (migration 071)

| Object | Purpose |
| --- | --- |
| `departments` | Name and `is_reception` (at most one per account) |
| `department_members` | Who is in which department |
| `department_visibility` | One row per ticked cell: viewer department → target department |
| `conversations.department_id` | Which department owns the chat; NULL = reception |
| `can_view_department()`, `can_view_conversation()` | The rules above, used by every policy |
| `route_conversation()` | Hand a chat to any department, including one the caller can't see |
