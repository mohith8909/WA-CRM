# Campaigns, My work and Operations

Every client job is a **campaign**. Each department works inside it, so the CEO and Operations can see who is doing what, what's late and what the client has signed off.

| Page | Who uses it | What it's for |
| --- | --- | --- |
| **Campaigns** | Everyone | Every campaign you can see, worst health first. Filter to Open, Mine or All |
| **Campaign › Overview** | Owner, CEO | Brief, leads and cost per lead so far, what needs attention, budget against reported spend |
| **Campaign › Tasks** | All departments | Tasks with a person, a team and a due date. Overdue dates show in red |
| **Campaign › Ads and results** | Digital | One card per platform (Meta Ads, Google Ads, Instagram, Facebook, WhatsApp, LinkedIn, YouTube, Email). The person who handles it reports impressions, reach, clicks, leads, quality leads, conversions and spend for a period. CTR, quality rate and cost per lead are worked out for you |
| **Campaign › Creatives** | Graphic Design | Each deliverable with its requirements, format, sizes (one-tap presets or typed), copy, designer, due date, approval status, client feedback and the link to the files. Moving to *Changes requested* counts a revision; *Approved* records the date |
| **My work** | Everyone | Your open tasks and creatives, soonest first, and your live ad channels with a *Results due* flag when nothing was reported in the last 7 days |
| **Operations** | Operations, CEO | Every open campaign worst first, with the reasons (overdue tasks, blocked tasks, creatives with the client or needing changes, live channels without results, launch close or passed), plus open and overdue work per team |

## Health

| Health | When |
| --- | --- |
| Off track | The launch date has passed and it isn't live, or 3 or more tasks and creatives are overdue |
| At risk | Anything overdue or blocked, a live channel with no results for 7 days, or launch within 3 days with less than 80% of the work done |
| On track | None of the above |
| Closed | Completed or cancelled |

## Who sees what

Campaigns follow the same department ticks as chats (Settings › Departments):

- The owner and admins see every campaign.
- A campaign with no lead team is visible to everyone.
- Members of the lead team, and of any department ticked to see it, see it.
- The campaign's owner and anyone with a task, ad channel or creative in it always see it.

**Operations:** tick every department under Operations in Settings › Departments, so Operations sees every team's campaigns and chats.

Agents and above create and edit. Viewers can look. Only the owner and admins can delete a campaign.

## Business development: Lead Radar and BeeBird

The sidebar shows **Lead Radar** and **BeeBird** (on the agency website's staff area) to the owner, admins and members of a department named like *Business development*, *BD* or *Sales*. Set `NEXT_PUBLIC_STAFF_SITE_URL` if the website isn't at `https://brandtomandbrandter.com`.

When a lead on the Lead Radar moves to Contacted, In talks, Won or Not a fit, the website can send it to the CRM as a deal:

1. In the CRM: **Settings › API keys › New key** with the **deals:write** scope.
2. Make sure there's a pipeline called **New business** (otherwise the oldest pipeline is used).
3. On the website, set `CRM_URL` and `CRM_API_KEY` (see section 9 of the website's `BEEBIRD-SETUP.md`, on its `crm-sync` branch).

One deal per lead, updated on every push. Won goes to the pipeline's *Won* stage, Not a fit marks the deal lost, and a deal never moves back a stage. When a won deal becomes work, create its campaign from **Campaigns › New campaign**.

`POST /api/v1/leads` takes `ref` and `company` (required), and optionally `status` (`new`, `contacted`, `talks`, `won`, `nofit`), `value`, `currency`, `ownerEmail`, `contactName`, `email`, `phone` (with +country code; also creates the WhatsApp contact), `nextStep`, `notes`, `link` and `pipeline`.
