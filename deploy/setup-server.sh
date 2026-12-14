#!/usr/bin/env bash
# ------------------------------------------------------------------
# One-time setup of the agency CRM on a fresh Ubuntu 24.04 server
# (built for an Oracle Cloud Always Free Ampere A1 VM, works on any
# Ubuntu 24.04 machine with 4 GB+ of memory).
#
#   curl -fsSL https://raw.githubusercontent.com/mohith8909/WA-CRM/agency-crm/deploy/setup-server.sh -o setup.sh
#   sudo bash setup.sh
#
# It installs Docker, Caddy (automatic HTTPS) and the Postgres client,
# opens ports 80/443, downloads the CRM, asks for your Supabase
# details, applies the database migrations, builds and starts the app,
# and schedules the background jobs and nightly backups.
# Safe to run again: it keeps answers it already has.
# ------------------------------------------------------------------
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/mohith8909/WA-CRM.git}"
BRANCH="${BRANCH:-agency-crm}"
APP_DIR="${APP_DIR:-/opt/agency-crm}"

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31mStopped: %s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || fail "run it with sudo:  sudo bash setup.sh"
. /etc/os-release
[[ "${ID:-}" == "ubuntu" ]] || fail "this script expects Ubuntu (found ${PRETTY_NAME:-unknown})"

mem_kb=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
if (( mem_kb < 3500000 )); then
  fail "this server has $((mem_kb / 1024)) MB of memory; building the app needs about 4 GB. Use the Ampere A1 shape with 2 OCPUs and 12 GB."
fi

say "1/6  Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git openssl cron jq \
  docker.io docker-compose-v2 caddy postgresql-common iptables-persistent >/dev/null
# Postgres 17 client from the PostgreSQL project's own apt repository,
# so pg_dump can back up Supabase's Postgres 17.
if ! command -v pg_dump >/dev/null || ! pg_dump --version | grep -qE ' (1[7-9]|[2-9][0-9])\.'; then
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  apt-get install -y -qq postgresql-client-17 >/dev/null
fi
systemctl enable --now docker >/dev/null
systemctl enable --now cron >/dev/null

say "2/6  Opening ports 80 and 443 on this server"
# Oracle's Ubuntu images ship iptables rules that reject everything
# except SSH. Insert ACCEPT rules ahead of the final REJECT.
for port in 80 443; do
  if ! iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    iptables -I INPUT 5 -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null \
      || iptables -I INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT
  fi
done
netfilter-persistent save >/dev/null 2>&1 || true

say "3/6  Downloading the CRM ($BRANCH)"
if [[ -d "$APP_DIR/.git" ]]; then
  git -C "$APP_DIR" fetch -q origin "$BRANCH"
  git -C "$APP_DIR" checkout -q "$BRANCH"
  git -C "$APP_DIR" reset -q --hard "origin/$BRANCH"
else
  git clone -q --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
ln -sf "$APP_DIR/deploy/crm.sh" /usr/local/bin/crm
chmod +x "$APP_DIR/deploy/"*.sh

say "4/6  Your settings"
ENV_FILE="$APP_DIR/.env.local"
SECRETS_FILE="$APP_DIR/.deploy.env"
touch "$ENV_FILE" "$SECRETS_FILE"
chmod 600 "$ENV_FILE" "$SECRETS_FILE"

get()  { grep -E "^$2=" "$1" 2>/dev/null | tail -n1 | cut -d= -f2- || true; }
put()  { # put FILE KEY VALUE  (replaces or appends, value kept literal)
  local f=$1 k=$2 v=$3 tmp
  tmp=$(mktemp)
  grep -vE "^$k=" "$f" > "$tmp" || true
  printf '%s=%s\n' "$k" "$v" >> "$tmp"
  cat "$tmp" > "$f"; rm -f "$tmp"
}
ask() { # ask FILE KEY "Question" [default] [secret]
  local f=$1 k=$2 q=$3 def=${4:-} secret=${5:-} cur val
  cur=$(get "$f" "$k")
  [[ -n "$cur" ]] && { echo "  $q: already set"; return; }
  while true; do
    if [[ -n "$secret" ]]; then
      read -r -s -p "  $q${def:+ [$def]}: " val; echo
    else
      read -r -p "  $q${def:+ [$def]}: " val
    fi
    val=${val:-$def}
    val=$(printf '%s' "$val" | tr -d '[:space:]')
    [[ -n "$val" || "$k" == META_APP_SECRET || "$k" == ALLOWED_EMAIL_DOMAINS ]] && break
    echo "  This one is needed."
  done
  put "$f" "$k" "$val"
}

public_ip=$(curl -fsS --max-time 5 https://api.ipify.org || true)
default_host=""
[[ -n "$public_ip" ]] && default_host="${public_ip//./-}.sslip.io"
echo "  Web address for the CRM. Use your own, like crm.youragency.in (point its DNS A record"
echo "  at ${public_ip:-the public IP of this server} first), or press Enter for a free address."
ask "$SECRETS_FILE" CRM_HOST "CRM web address" "$default_host"
CRM_HOST=$(get "$SECRETS_FILE" CRM_HOST); CRM_HOST=${CRM_HOST#https://}; CRM_HOST=${CRM_HOST#http://}; CRM_HOST=${CRM_HOST%%/*}
put "$SECRETS_FILE" CRM_HOST "$CRM_HOST"

echo
echo "  From Supabase: Project Settings > API Keys, and Connect > Session pooler."
ask "$ENV_FILE" NEXT_PUBLIC_SUPABASE_URL "Supabase project URL (https://xxxx.supabase.co)"
ask "$ENV_FILE" NEXT_PUBLIC_SUPABASE_ANON_KEY "Supabase publishable (anon) key"
ask "$ENV_FILE" SUPABASE_SERVICE_ROLE_KEY "Supabase secret (service_role) key" "" secret
ask "$SECRETS_FILE" DATABASE_URL "Session pooler connection string, with your database password in it" "" secret
echo
ask "$ENV_FILE" ALLOWED_EMAIL_DOMAINS "Company email domain(s) allowed to sign in, comma separated (Enter to skip)"
ask "$ENV_FILE" META_APP_SECRET "Meta App Secret (Enter to add later)" "" secret

[[ -n "$(get "$ENV_FILE" ENCRYPTION_KEY)" ]]          || put "$ENV_FILE" ENCRYPTION_KEY "$(openssl rand -hex 32)"
[[ -n "$(get "$ENV_FILE" AUTOMATION_CRON_SECRET)" ]]  || put "$ENV_FILE" AUTOMATION_CRON_SECRET "$(openssl rand -hex 32)"
[[ -n "$(get "$ENV_FILE" NEXT_PUBLIC_AUTH_PROVIDERS)" ]] || put "$ENV_FILE" NEXT_PUBLIC_AUTH_PROVIDERS "password,microsoft"
put "$ENV_FILE" NEXT_PUBLIC_SITE_URL "https://$CRM_HOST"
put "$ENV_FILE" NEXT_PUBLIC_APP_LOCALE "en"
put "$ENV_FILE" HOST_PORT "127.0.0.1:3000"

url=$(get "$ENV_FILE" NEXT_PUBLIC_SUPABASE_URL)
[[ "$url" =~ ^https://[a-z0-9.-]+$ ]] || fail "the Supabase URL should look like https://abcd1234.supabase.co (got: $url). Run setup again after: crm set NEXT_PUBLIC_SUPABASE_URL https://..."
db=$(get "$SECRETS_FILE" DATABASE_URL)
[[ "$db" == postgres* ]] || fail "the connection string should start with postgresql://"
[[ "$db" == *"[YOUR-PASSWORD]"* ]] && fail "replace [YOUR-PASSWORD] in the connection string with your database password. Fix it with: crm set-db 'postgresql://...'"

say "5/6  Setting up the database"
"$APP_DIR/deploy/crm.sh" migrate

say "6/6  Building and starting the CRM (first build takes 5 to 10 minutes)"
cat > /etc/caddy/Caddyfile <<EOF
$CRM_HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
EOF
systemctl enable caddy >/dev/null
systemctl restart caddy

"$APP_DIR/deploy/crm.sh" rebuild

cat > /etc/cron.d/agency-crm <<'EOF'
# Agency CRM background jobs (installed by deploy/setup-server.sh)
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * *    root  /usr/local/bin/crm tick automations >/dev/null 2>&1
*/15 * * * * root  /usr/local/bin/crm tick flows >/dev/null 2>&1
*/10 * * * * root  /usr/local/bin/crm tick radar >/dev/null 2>&1
*/5 * * * *  root  /usr/local/bin/crm tick beebird >/dev/null 2>&1
30 21 * * *  root  /usr/local/bin/crm backup >>/var/log/agency-crm-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/agency-crm

echo
for _ in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$CRM_HOST/login" || true)
  [[ "$code" == "200" ]] && break
  sleep 5
done
if [[ "${code:-}" == "200" ]]; then
  say "Done. Open https://$CRM_HOST"
else
  say "The app is running, but https://$CRM_HOST did not answer yet."
  echo "  Check that ports 80 and 443 are open in Oracle's security list and that the"
  echo "  address points at ${public_ip:-this server}. Then run: crm status"
fi
echo
echo "  Next: Supabase > Authentication > URL Configuration"
echo "    Site URL:       https://$CRM_HOST"
echo "    Redirect URLs:  https://$CRM_HOST/**"
echo "  WhatsApp webhook URL for Meta: https://$CRM_HOST/api/whatsapp/webhook"
echo "  Useful commands: crm status | crm logs | crm update | crm help"
