# Microsoft 365 login

Staff sign in to the CRM with their Microsoft 365 work account. No
separate CRM passwords, and only accounts from your company's Microsoft
tenant can get in.

How it works: the login page sends the user to Microsoft through
Supabase Auth's built-in `azure` provider. Microsoft sends them back to
Supabase, and Supabase back to `/auth/callback`, which creates the
session. The first sign-in creates the CRM user; with the auto-join
rule (step 6) they land straight in the agency account.

Nothing here costs money: Entra ID app registrations and sign-ins are
included in Microsoft 365.

You need:

- A Microsoft 365 admin (Global Administrator or Application Administrator)
- Your CRM URL, e.g. `https://crm.youragency.in`
- Your Supabase API URL, e.g. `https://api.crm.youragency.in` for
  self-hosted Supabase, or `https://<project-ref>.supabase.co`

---

## 1. Register the app in Microsoft Entra ID

1. Go to **entra.microsoft.com → Identity → Applications → App
   registrations → New registration**.
2. Name: `Agency CRM`.
3. Supported account types: **Accounts in this organizational
   directory only (single tenant)**. This is what keeps outsiders out.
4. Redirect URI: platform **Web**, value
   `https://<your-supabase-api-url>/auth/v1/callback`
   (this is Supabase's callback, not the CRM's).
5. Register. On the overview page, copy the **Application (client) ID**
   and the **Directory (tenant) ID**.
6. **Certificates & secrets → New client secret**. Pick 24 months, then
   copy the secret's **Value** (not the Secret ID). Put a reminder in
   your calendar to renew it before it expires, or sign-in stops working
   that day.
7. **Manifest** (recommended by Supabase): back it up, then under
   `optionalClaims` add `email` and `xms_edov` to `idToken`, and
   `xms_edov` to `accessToken`. Save.
8. **API permissions**: keep Microsoft Graph `User.Read`, add the
   delegated permissions `openid`, `profile` and `email`, then click
   **Grant admin consent** so staff don't see a consent prompt.
9. Optional, stronger: **Enterprise applications → Agency CRM →
   Properties → Assignment required = Yes**, then under **Users and
   groups** add only the people or groups who should use the CRM.

## 2. Turn on the Azure provider in Supabase

**Self-hosted Supabase** (the free Oracle setup). Add these to the
`auth` service's `environment` in Supabase's `docker-compose.yml` (and
the values to its `.env`), then `docker compose up -d auth`:

```env
GOTRUE_EXTERNAL_AZURE_ENABLED=true
GOTRUE_EXTERNAL_AZURE_CLIENT_ID=<application-client-id>
GOTRUE_EXTERNAL_AZURE_SECRET=<client-secret-value>
GOTRUE_EXTERNAL_AZURE_REDIRECT_URI=https://<your-supabase-api-url>/auth/v1/callback
GOTRUE_EXTERNAL_AZURE_URL=https://login.microsoftonline.com/<directory-tenant-id>
```

Also make sure the CRM's callback is an allowed redirect:

```env
GOTRUE_SITE_URL=https://crm.youragency.in
GOTRUE_URI_ALLOW_LIST=https://crm.youragency.in/auth/callback**
```

**Hosted Supabase**: Dashboard → Authentication → Sign In / Providers →
**Azure**: enable, paste the client ID and secret, and set **Azure
Tenant URL** to `https://login.microsoftonline.com/<directory-tenant-id>`.
Then Authentication → URL Configuration → add
`https://crm.youragency.in/auth/callback**` to Redirect URLs.

Always use the tenant URL with your tenant ID. The default (`common`)
lets any Microsoft account in the world sign in.

## 3. Configure the CRM

In the CRM's `.env.local` (or your host's env settings):

```env
# Show only the Microsoft button. Use "password,microsoft" to keep both
# while you migrate existing users.
NEXT_PUBLIC_AUTH_PROVIDERS=microsoft

# Refuse any sign-in whose email is outside these domains.
ALLOWED_EMAIL_DOMAINS=youragency.in
```

`NEXT_PUBLIC_*` values are built into the app, so rebuild after
changing it (`docker compose up -d --build`).

## 4. Apply the database migration

Run `supabase/migrations/070_microsoft_sso_auto_join.sql` like the other
migrations. It only adds the auto-join rule table and updates the
signup trigger; nothing changes until you add a rule in step 6.

## 5. First sign-in: the owner

The CEO (or whoever should own the CRM) signs in first with Microsoft.
That creates their user and a new agency account, with them as
**owner**. Connect WhatsApp and set up the account as usual.

If the owner already had an email/password user with the same address,
Supabase links the Microsoft identity to it automatically, so they keep
their account.

## 6. Let everyone else join automatically

In the Supabase SQL editor, run once (replace the domain, the owner's
email and your tenant ID):

```sql
INSERT INTO public.sso_auto_join (account_id, email_domain, default_role, azure_tenant_id)
SELECT account_id, 'youragency.in', 'agent', '<directory-tenant-id>'
FROM public.profiles
WHERE email = 'ceo@youragency.in';
```

From now on, anyone from `youragency.in` who signs in with Microsoft
for the first time joins the agency account as **agent**. Use
`'viewer'` instead if you'd rather approve people before they can reply
to clients. The rule can't hand out owner or admin.

If people land in an empty personal account instead, Microsoft isn't
sending the tenant claim in the form expected. Check one user's
`raw_user_meta_data` in `auth.users`; if there's no `tid`, set
`azure_tenant_id` to NULL on the rule. The single-tenant provider from
step 2 already limits sign-ins to your company.

Invite links still work too, and someone who already has a personal
account can be invited from Settings → Team.

## 7. Give each team its role

Settings → Team, per the blueprint:

| Team | Role |
| --- | --- |
| CEO | Owner |
| Admin | Admin |
| Operations lead | Admin |
| Business Development, Digital, Graphic Design, Operations | Agent |

## When someone leaves

1. Disable or delete them in Microsoft 365. They can't sign in again.
2. Also remove them in **Settings → Team**. A session that's already
   open stays valid until it expires, because the CRM doesn't re-check
   Microsoft on every page load.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| "Microsoft sign-in is not set up yet" on the button | Azure provider not enabled in Supabase, or the auth service wasn't restarted |
| Microsoft says the redirect URI doesn't match | The redirect URI in Entra must be Supabase's `/auth/v1/callback`, exactly |
| Back on /login with "not from an allowed company domain" | The email isn't in `ALLOWED_EMAIL_DOMAINS` |
| Error about a missing email | The user has no email in Microsoft 365, or the `email` scope or claim is missing (step 1.7–1.8) |
| Lands on `localhost:3000` | `GOTRUE_SITE_URL` / Redirect URLs still point at localhost (see docs/auth-emails.md) |
| Signed in but sees an empty CRM | No auto-join rule matched, so a personal account was created; see step 6 |
