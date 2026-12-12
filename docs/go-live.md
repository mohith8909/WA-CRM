# Go live for free: Supabase + Oracle Cloud

This puts the CRM online at your own web address, with every feature
working: Microsoft 365 sign-in, WhatsApp, departments, automations and
nightly backups. Everything here is free. You only pay Meta for
WhatsApp messages.

| Part | Free service | What it does |
| --- | --- | --- |
| Database, sign-in, file storage | Supabase Free | Stores chats, contacts, deals; handles Microsoft sign-in |
| App server | Oracle Cloud Always Free (Ampere A1, 2 CPUs, 12 GB) | Runs the CRM, HTTPS, background jobs, backups |
| Staff sign-in | Microsoft 365 (you already pay for it) | Staff use their work accounts |
| WhatsApp | Meta WhatsApp Cloud API | Charged per message by Meta |

Time: about 1 to 2 hours. Keep a notes file open to paste values into.

---

## 1. Create the Supabase project (10 min)

1. Sign up at **supabase.com** (you can use your GitHub account).
2. **New project**: name `agency-crm`, region **Mumbai (ap-south-1)**,
   and set a strong **database password**. Save the password in your
   notes now; Supabase won't show it again.
3. When it's ready, copy into your notes:
   - **Project URL**: Project Settings → Data API, like
     `https://abcd1234.supabase.co`.
   - **Publishable key** and **Secret key**: Project Settings → API Keys.
   - **Session pooler connection string**: the **Connect** button at the
     top → Connection string → **Session pooler**. Replace
     `[YOUR-PASSWORD]` with your database password.

The setup script creates all the tables for you. You don't need to run
anything in Supabase yourself.

## 2. Create the Oracle server (20 min)

1. Sign up at **cloud.oracle.com/free**. Pick **India South
   (Hyderabad)** or **India West (Mumbai)** as your home region; it can't
   be changed later. Oracle asks for a card to verify you but doesn't
   charge Always Free resources.
2. Menu → **Compute → Instances → Create instance**.
   - Name: `agency-crm`.
   - Image: **Canonical Ubuntu 24.04** (not "Minimal").
   - Shape: **Ampere → VM.Standard.A1.Flex**, **2 OCPUs, 12 GB memory**.
     Stay at or under this so it stays free.
   - Networking: keep "Assign a public IPv4 address" on.
   - SSH keys: **Generate a key pair for me** and **download the private
     key**. Move it to `C:\Users\<you>\.ssh\agency-crm.key`.
   - Create. If Oracle says **"Out of capacity"**, try another
     availability domain or try again later; free Arm servers are popular.
3. Copy the instance's **Public IP address** into your notes.
4. Open the web ports: on the instance page click the **subnet** →
   **Security** (or Security Lists) → the default security list → **Add
   Ingress Rules**, twice:
   - Source `0.0.0.0/0`, TCP, destination port **80**
   - Source `0.0.0.0/0`, TCP, destination port **443**

## 3. Pick the web address (5 min, optional)

- **Your own address (recommended)**: in your domain's DNS, add an
  **A record** `crm` → the server's public IP. The CRM will be at
  `https://crm.youragency.in`.
- **No domain?** Skip this. The setup gives you a free address like
  `https://152-67-10-20.sslip.io`. You can switch later.

## 4. Run the setup (15 min, mostly waiting)

On Windows, open **Terminal** and connect to the server:

```powershell
icacls $HOME\.ssh\agency-crm.key /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i $HOME\.ssh\agency-crm.key ubuntu@<public-ip>
```

Type `yes` the first time. Then, on the server:

```bash
curl -fsSL https://raw.githubusercontent.com/mohith8909/WA-CRM/agency-crm/deploy/setup-server.sh -o setup.sh
sudo bash setup.sh
```

It asks for:

| Question | Answer |
| --- | --- |
| CRM web address | Your address from step 3, or press Enter for the free one |
| Supabase project URL | From step 1 |
| Supabase publishable (anon) key | From step 1 |
| Supabase secret (service_role) key | From step 1 (typing is hidden) |
| Session pooler connection string | From step 1, with your password in it (hidden) |
| Company email domain(s) | e.g. `youragency.in`. Only these emails can sign in |
| Meta App Secret | Press Enter for now; you add it in step 7 |

It then installs everything, creates the database tables, builds the app
(5 to 10 minutes the first time) and prints **Done. Open https://…**.

## 5. Tell Supabase your address (2 min)

Supabase → **Authentication → URL Configuration**:

- **Site URL**: `https://<your CRM address>`
- **Redirect URLs**: add `https://<your CRM address>/**`

## 6. Microsoft 365 sign-in (20 min)

Follow steps 1 and 2 of [microsoft-365-login.md](./microsoft-365-login.md),
using the **Hosted Supabase** part. The redirect URI to register in
Microsoft Entra is `https://<project-ref>.supabase.co/auth/v1/callback`.

Then:

1. The **CEO signs in first** with **Sign in with Microsoft**. This
   creates the agency account with the CEO as owner.
2. Let everyone else join automatically. On the server:
   ```bash
   sudo crm auto-join youragency.in ceo@youragency.in <directory-tenant-id>
   ```
   Staff who sign in with Microsoft now land in the agency account as
   **agents**. Use `... <tenant-id> viewer` instead if you'd rather
   approve people first.
3. Optional: show only the Microsoft button:
   ```bash
   sudo crm set NEXT_PUBLIC_AUTH_PROVIDERS microsoft
   sudo crm rebuild
   ```
4. In the CRM: **Settings → Team** to set Admin roles, and **Settings →
   Departments** to create Business Development, Digital, Graphic
   Design, Operations and Reception and decide who sees what
   ([departments.md](./departments.md)).

## 7. Connect WhatsApp (30 min)

1. At **developers.facebook.com**, create a **Business** app and add the
   **WhatsApp** product. **App Settings → Basic → App Secret**: copy it,
   then on the server:
   ```bash
   sudo crm set META_APP_SECRET <app-secret>
   sudo crm rebuild
   ```
2. In the CRM, open **Settings → WhatsApp**. It lists each Meta step and
   shows your **Webhook callback URL**
   (`https://<your CRM address>/api/whatsapp/webhook`). Paste in the
   Phone Number ID, WhatsApp Business Account ID and a **permanent
   access token** from a System User, and choose a verify token.
3. In Meta → WhatsApp → **Configuration → Webhook**, paste the callback
   URL and the same verify token, then subscribe to **messages**.
4. Send a WhatsApp message to your business number. It should appear in
   the inbox within a second or two.

---

## Running it

| Command | What it does |
| --- | --- |
| `crm status` | Address, version, app, HTTPS, database and last backup |
| `crm logs` | Live app logs (Ctrl+C to stop) |
| `sudo crm update` | Get the latest version from GitHub: backup, migrate, rebuild |
| `sudo crm backup` | Back up the database now |
| `sudo crm set NAME VALUE` then `sudo crm rebuild` | Change a setting |
| `crm help` | Every command |

Set up for you automatically:

- **HTTPS** certificates from Let's Encrypt, renewed by Caddy.
- **Automations and flows** run on schedule (every minute, and every 15
  minutes for the flow timeout sweep).
- **Nightly database backup** at 03:00 India time, kept 14 days, in
  `/opt/agency-crm/backups`. Supabase Free has no backups of its own.
  Copy one off the server now and then.
- Because the automation job queries the database every minute, the
  Supabase project never counts as inactive, so it isn't paused.

## Limits to watch

- **Supabase Free**: 500 MB database and 1 GB file storage. Received
  WhatsApp photos and files are stored there, and they fill it fastest.
  Check **Settings → WhatsApp → Attachment storage** and the Supabase
  usage page monthly. When you outgrow it, Supabase Pro is $25 a month,
  or move the database onto the Oracle server.
- **Oracle**: keep A1 at 2 OCPUs and 12 GB in total, or Oracle may stop
  the server.
- **Microsoft client secret** expires (24 months at most). Put the
  renewal date in your calendar.
