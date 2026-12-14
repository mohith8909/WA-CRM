#!/usr/bin/env bash
# ------------------------------------------------------------------
# Day-to-day commands for the agency CRM server. Installed as `crm`
# by deploy/setup-server.sh. Run `crm help` for the list.
# ------------------------------------------------------------------
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/agency-crm}"
ENV_FILE="$APP_DIR/.env.local"
SECRETS_FILE="$APP_DIR/.deploy.env"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
BRANCH="${BRANCH:-agency-crm}"

fail() { printf 'crm: %s\n' "$*" >&2; exit 1; }
need_root() { [[ $EUID -eq 0 ]] || fail "run it with sudo:  sudo crm $*"; }
get() { grep -E "^$2=" "$1" 2>/dev/null | tail -n1 | cut -d= -f2- || true; }
put() {
  local f=$1 k=$2 v=$3 tmp
  tmp=$(mktemp)
  grep -vE "^$k=" "$f" > "$tmp" || true
  printf '%s=%s\n' "$k" "$v" >> "$tmp"
  cat "$tmp" > "$f"; rm -f "$tmp"
}
db_url() {
  local u; u=$(get "$SECRETS_FILE" DATABASE_URL)
  [[ -n "$u" ]] || fail "no database connection string yet. Set it with: sudo crm set-db 'postgresql://...'"
  printf '%s' "$u"
}
psql_db() { psql "$(db_url)" -X -q -v ON_ERROR_STOP=1 "$@"; }
compose() { (cd "$APP_DIR" && docker compose --env-file .env.local "$@"); }

cmd_migrate() {
  need_root migrate
  local mark_only=${1:-}
  psql_db -c "SET client_min_messages TO warning;
    CREATE SCHEMA IF NOT EXISTS deploy_meta;
    REVOKE ALL ON SCHEMA deploy_meta FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS deploy_meta.applied_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"

  local applied count has_schema
  applied=$(psql_db -At -c "SELECT name FROM deploy_meta.applied_migrations")
  count=$(printf '%s' "$applied" | grep -c . || true)
  has_schema=$(psql_db -At -c "SELECT to_regclass('public.profiles') IS NOT NULL")
  if [[ "$count" == 0 && "$has_schema" == "t" && "$mark_only" != "--mark-applied" ]]; then
    fail "this database already has CRM tables but no record of which migrations ran.
If you applied every file in supabase/migrations by hand, record that with:
  sudo crm migrate --mark-applied"
  fi

  local f name n=0
  for f in "$APP_DIR"/supabase/migrations/*.sql; do
    name=$(basename "$f")
    grep -qxF "$name" <<<"$applied" && continue
    if [[ "$mark_only" == "--mark-applied" ]]; then
      psql_db -c "INSERT INTO deploy_meta.applied_migrations(name) VALUES ('$name') ON CONFLICT DO NOTHING"
    else
      printf '  applying %s\n' "$name"
      psql_db --single-transaction -c "SET client_min_messages TO warning" -f "$f" \
        -c "INSERT INTO deploy_meta.applied_migrations(name) VALUES ('$name')" >/dev/null \
        || fail "migration $name failed; nothing from that file was kept. Fix the cause and run: sudo crm migrate"
    fi
    n=$((n + 1))
  done
  if [[ "$mark_only" == "--mark-applied" ]]; then echo "Recorded $n migrations as applied."
  elif (( n == 0 )); then echo "Database is up to date."
  else echo "Applied $n migration(s)."
  fi
}

cmd_rebuild() {
  need_root rebuild
  compose up -d --build --remove-orphans
  docker image prune -f >/dev/null 2>&1 || true
  echo "CRM rebuilt and running."
}

cmd_update() {
  need_root update
  git -C "$APP_DIR" fetch -q origin "$BRANCH"
  local before after
  before=$(git -C "$APP_DIR" rev-parse HEAD)
  git -C "$APP_DIR" reset -q --hard "origin/$BRANCH"
  after=$(git -C "$APP_DIR" rev-parse HEAD)
  chmod +x "$APP_DIR/deploy/"*.sh
  if [[ "$before" == "$after" ]]; then echo "Already on the latest version."; else
    echo "Updated $(git -C "$APP_DIR" log --oneline "$before..$after" | wc -l) commit(s):"
    git -C "$APP_DIR" log --format='  %s' "$before..$after"
  fi
  cmd_backup
  cmd_migrate
  cmd_rebuild
}

cmd_backup() {
  need_root backup
  mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
  local out
  out="$BACKUP_DIR/crm-$(date -u +%Y%m%d-%H%M%S).dump"
  # Users (auth) and file records (storage) are included so a restore
  # keeps everyone's sign-in. If Supabase refuses one of those schemas,
  # fall back to the CRM's own data rather than skipping the backup.
  if ! pg_dump "$(db_url)" -Fc --no-owner --no-privileges \
      --schema=public --schema=auth --schema=storage --schema=deploy_meta -f "$out" 2>/tmp/crm-backup.err; then
    echo "Full backup refused ($(tail -n1 /tmp/crm-backup.err)); backing up CRM data only."
    pg_dump "$(db_url)" -Fc --no-owner --no-privileges \
      --schema=public --schema=deploy_meta -f "$out"
  fi
  chmod 600 "$out"
  find "$BACKUP_DIR" -name 'crm-*.dump' -mtime +14 -delete
  echo "Backup saved: $out ($(du -h "$out" | cut -f1)). Backups older than 14 days are removed."
}

cmd_tick() {
  local job=${1:-}
  [[ "$job" =~ ^(automations|flows|radar|beebird)$ ]] || fail "usage: crm tick automations|flows|radar|beebird"
  local secret; secret=$(get "$ENV_FILE" AUTOMATION_CRON_SECRET)
  curl -fsS --max-time 55 -H "x-cron-secret: $secret" "http://127.0.0.1:3000/api/$job/cron"
}

# Phase 3: copy the website's staff area (Lead Radar work, BeeBird) into the CRM, once.
# Pauses BeeBird on the website first. Prints what was copied.
cmd_import_website() {
  need_root import-website
  cmd_backup
  local secret; secret=$(get "$ENV_FILE" AUTOMATION_CRON_SECRET)
  curl -fsS --max-time 300 -X POST -H "x-cron-secret: $secret" "http://127.0.0.1:3000/api/radar/import"
  echo
}

cmd_set() {
  need_root set
  [[ $# -eq 2 ]] || fail "usage: sudo crm set NAME VALUE   (then: sudo crm rebuild)"
  [[ "$1" =~ ^[A-Z][A-Z0-9_]*$ ]] || fail "setting names are like META_APP_SECRET"
  put "$ENV_FILE" "$1" "$2"
  echo "Saved $1. Run 'sudo crm rebuild' to apply it."
}

cmd_set_db() {
  need_root set-db
  [[ $# -eq 1 && "$1" == postgres* ]] || fail "usage: sudo crm set-db 'postgresql://...'"
  put "$SECRETS_FILE" DATABASE_URL "$1"
  psql_db -c "SELECT 1" >/dev/null && echo "Connected to the database. Saved."
}

cmd_auto_join() {
  need_root auto-join
  [[ $# -ge 2 ]] || fail "usage: sudo crm auto-join company-domain.in owner@company-domain.in [directory-tenant-id] [agent|viewer]"
  local domain=${1,,} owner=${2,,} tenant=${3:-} role=${4:-agent}
  [[ "$role" == agent || "$role" == viewer ]] || fail "role must be agent or viewer"
  local n
  n=$(psql_db -At -v domain="$domain" -v owner="$owner" -v tenant="$tenant" -v role="$role" <<'SQL'
WITH acc AS (
  SELECT account_id FROM public.profiles WHERE lower(email) = :'owner' AND account_id IS NOT NULL LIMIT 1
), ins AS (
  INSERT INTO public.sso_auto_join (account_id, email_domain, default_role, azure_tenant_id)
  SELECT account_id, :'domain', :'role', NULLIF(:'tenant', '') FROM acc
  ON CONFLICT (email_domain) DO UPDATE
    SET account_id = EXCLUDED.account_id,
        default_role = EXCLUDED.default_role,
        azure_tenant_id = EXCLUDED.azure_tenant_id
  RETURNING 1
)
SELECT count(*) FROM ins;
SQL
)
  [[ "$n" == 1 ]] || fail "no CRM user with the email $owner yet. They need to sign in once first."
  echo "Done: anyone from $domain who signs in with Microsoft joins $owner's account as $role."
}

cmd_status() {
  local host; host=$(get "$SECRETS_FILE" CRM_HOST)
  echo "Address:   https://$host"
  echo "Version:   $(git -C "$APP_DIR" log -1 --format='%h %s (%cr)')"
  printf 'App:       '; compose ps --format '{{.State}} ({{.Status}})' app 2>/dev/null || echo "not running"
  printf 'HTTPS:     '; systemctl is-active caddy
  printf 'Website:   '; curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 "https://$host/login" || echo "no answer"
  printf 'Database:  '; psql_db -At -c "SELECT 'reachable, ' || count(*) || ' migrations applied' FROM deploy_meta.applied_migrations" 2>/dev/null || echo "not reachable"
  printf 'Backups:   '; ls -1t "$BACKUP_DIR"/crm-*.dump 2>/dev/null | head -n1 || echo "none yet"
}

cmd_help() {
  cat <<'EOF'
crm status                      what is running, and whether the site answers
crm logs                        follow the app's logs (Ctrl+C to stop)
sudo crm update                 get the latest version: backup, migrate, rebuild
sudo crm rebuild                rebuild and restart (after changing a setting)
sudo crm restart                restart without rebuilding
sudo crm set NAME VALUE         change a setting, e.g. META_APP_SECRET
sudo crm set-db 'postgresql://...'   change the database connection string
sudo crm migrate                apply new database migrations
sudo crm backup                 back up the database now (also runs nightly)
sudo crm auto-join DOMAIN OWNER_EMAIL [TENANT_ID] [agent|viewer]
                                let colleagues join automatically on Microsoft sign-in
sudo crm import-website         copy the website's Lead Radar and BeeBird work in (once, at the switch-over)
EOF
}

case "${1:-help}" in
  status)    shift; cmd_status "$@" ;;
  logs)      shift; compose logs -f --tail=200 app ;;
  update)    shift; cmd_update "$@" ;;
  rebuild)   shift; cmd_rebuild "$@" ;;
  restart)   shift; need_root restart; compose restart app ;;
  set)       shift; cmd_set "$@" ;;
  set-db)    shift; cmd_set_db "$@" ;;
  migrate)   shift; cmd_migrate "$@" ;;
  backup)    shift; cmd_backup "$@" ;;
  tick)      shift; cmd_tick "$@" ;;
  import-website) shift; cmd_import_website "$@" ;;
  auto-join) shift; cmd_auto_join "$@" ;;
  help|-h|--help) cmd_help ;;
  *) fail "unknown command '$1'. Try: crm help" ;;
esac
