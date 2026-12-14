# Moving Lead Radar and BeeBird from the website to the CRM

The CRM now has Lead Radar (`/lead-radar`, migration 076) and BeeBird
(`/beebird`, migration 077). The website keeps reading the news and scoring
leads; the CRM copies them every 10 minutes. This is the one-time switch-over
that moves the staff area's work across and turns the website's staff area off.

Do it on a quiet morning, after 6 pm or on a Sunday (BeeBird doesn't send then).

## Before the day

1. The CRM is live at `https://crm.brandtomandbrandter.com` with migrations
   076, 077 and 078 applied (`sudo crm update` does this).
2. Settings, typed in by you on each server (never pasted into chat or the repo):
   - Both: the same `RADAR_FEED_KEY` (24+ random characters).
   - CRM (`sudo crm set NAME VALUE`, then `sudo crm rebuild`): `MS_TENANT_ID`,
     `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`,
     `REOON_API_KEY`. See `.env.example`.
   - Website: `CRM_URL=https://crm.brandtomandbrandter.com`.
3. In Microsoft Entra, add the return address
   `https://crm.brandtomandbrandter.com/api/beebird/outlook/callback` to the app,
   with admin consent for Mail.Send, Mail.ReadWrite, User.Read, offline_access.
4. Servers set up before these phases need two lines in `/etc/cron.d/agency-crm`:
   ```
   */10 * * * * root  /usr/local/bin/crm tick radar >/dev/null 2>&1
   */5 * * * *  root  /usr/local/bin/crm tick beebird >/dev/null 2>&1
   ```
5. Everyone in Business Development signs in to the CRM once, so their leads
   find them (a lead's owner is matched by email).

## On the day

1. `sudo crm tick radar`: the leads arrive. Open `/lead-radar` and check.
2. `sudo crm import-website`. It backs up the CRM, pauses BeeBird on the
   website, then copies:
   - each lead's status, owner, value, next step and notes onto its deal
     ("New business" pipeline), and the follow-up date onto the lead;
   - leads that dropped out of the news but were being worked;
   - BeeBird's records, playbook, opt-outs, address checks and attachments;
   - the Opportunities list: links people added, and opportunities being
     worked (status, owner and notes, as for companies).

   It prints a report. `ownersMissing` lists owners with no CRM account yet:
   ask them to sign in, then assign their deals. `failed` lists anything that
   didn't copy. Running it again is safe until people start working leads in
   the CRM; after that it would rewrite deal notes from the website.
3. On the website, set `STAFF_MOVED_TO=https://crm.brandtomandbrandter.com`
   and redeploy. Its staff pages now forward to the CRM, its staff API refuses
   changes, its BeeBird never sends, and the 9 am email stops. The public site,
   the news pages, the CRM's lead feed and pitch pages (`/for/…`) keep working.
4. Everyone who sends with BeeBird opens `/beebird` › Setup › Connect Outlook.
   Outlook connections aren't copied (they were encrypted with the website's
   key). Sequences already running wait ("the sender's Outlook needs connecting
   again") and carry on by themselves once their sender connects.

## What changes for staff

- **Opportunities** (briefs and tenders, event sponsors, events, openings) are
  the second tab of Lead Radar. The news finds them as before; "Add a link"
  adds one the news missed. Work them like companies: status, owner, notes and
  follow-up go on a deal.
- **The morning email** comes from the CRM at 9 am, Monday to Saturday, from
  each person's own Outlook to themselves (the connection BeeBird uses). Until
  someone connects Outlook it arrives in the bell instead. Each person can
  switch it off at the top of Lead Radar. `RADAR_DIGEST=off` stops it for
  everyone; `RADAR_DIGEST_HOUR` changes the hour. It runs inside
  `crm tick radar`, so it needs no new cron line.
- **Staff chat** isn't moved. Talk about a lead in its deal notes, or in
  Teams or WhatsApp as usual. Old chat messages stay in the website's database
  until its staff tables are dropped.

## Not copied

- Outlook connections (connect again, above).
- Staff chat (above).

## Afterwards: removing the website's staff area

Once the CRM has run for a week or two, the website's staff code can go:
`app/staff/`, `app/api/staff/`, `components/Staff/`, `lib/beebird/` (except
what `/for/[slug]` needs, which then only reads from the CRM) and the staff parts
of `lib/staff/`. Keep `lib/news/`, `lib/staff/contacts.js`, `lib/staff/website.js`
and `app/api/radar/` (the CRM's feed and contact lookups).
