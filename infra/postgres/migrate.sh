#!/usr/bin/env bash
# Apply PostgreSQL migrations in filename order and record them in public.schema_migrations.
#
# Usage:
#   DATABASE_URL=postgresql://... ./migrate.sh            # apply pending migrations
#   DATABASE_URL=postgresql://... ./migrate.sh status     # show applied / pending
#   DATABASE_URL=postgresql://... ./migrate.sh baseline   # mark existing files as applied, run nothing
#
# The baseline mode is for databases that were migrated by hand before this
# ledger existed: it records the current files without executing them.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$ROOT/migrations}"
DB="${DATABASE_URL:-${SUPABASE_DB_URL:-}}"
MODE="${1:-apply}"
LEDGER="public.schema_migrations"

usage() {
  sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

if [[ "$MODE" == "-h" || "$MODE" == "--help" ]]; then usage; exit 0; fi
if [[ -z "$DB" ]]; then
  echo "ERROR: не задана строка подключения. Установи DATABASE_URL (или SUPABASE_DB_URL)." >&2
  exit 1
fi
command -v psql >/dev/null || { echo "ERROR: нужен psql" >&2; exit 1; }
[[ -d "$MIGRATIONS_DIR" ]] || { echo "ERROR: нет каталога миграций: $MIGRATIONS_DIR" >&2; exit 1; }

sql() { psql "$DB" -v ON_ERROR_STOP=1 -qtAX -c "$1"; }

ensure_ledger() {
  sql "create table if not exists $LEDGER (
        version     text primary key,
        name        text not null,
        checksum    text not null,
        applied_at  timestamptz not null default now(),
        applied_by  text not null default current_user
      );
      comment on table $LEDGER is 'Applied database migrations: one row per file in infra/postgres/migrations';"
}

migrations() {
  # run find inside the migrations directory so it never tries to restore an
  # inaccessible working directory (e.g. /root when called via su postgres)
  ( cd "$MIGRATIONS_DIR" && find . -maxdepth 1 -type f -name '[0-9]*_*.sql' | sed "s|^\./|$MIGRATIONS_DIR/|" ) | sort
}

version_of() { basename "$1" | sed -E 's/^([0-9]+).*/\1/'; }
checksum_of() { sha256sum "$1" | cut -d' ' -f1; }
recorded_checksum() { sql "select coalesce((select checksum from $LEDGER where version = '$(version_of "$1")'), '')"; }

apply_all() {
  ensure_ledger
  local applied=0 skipped=0
  while IFS= read -r file; do
    local version name checksum recorded
    version="$(version_of "$file")"
    name="$(basename "$file")"
    checksum="$(checksum_of "$file")"
    recorded="$(recorded_checksum "$file")"

    if [[ -n "$recorded" ]]; then
      if [[ "$recorded" != "$checksum" && "${ALLOW_DRIFT:-0}" != "1" ]]; then
        echo "ОШИБКА: $name уже применена, но файл изменён после применения ($recorded -> $checksum)." >&2
        echo "Откати последствия вручную или задай ALLOW_DRIFT=1, если изменение осознанное." >&2
        exit 3
      fi
      echo "=  $name — уже применена"
      skipped=$((skipped + 1))
      continue
    fi

    echo ">  $name — применяю"
    local tmp
    tmp="$(mktemp)"
    {
      echo "begin;"
      echo "\\i '$file'"
      echo "insert into $LEDGER (version, name, checksum) values ('$version', '$name', '$checksum');"
      echo "commit;"
    } >"$tmp"
    psql "$DB" -v ON_ERROR_STOP=1 -q -f "$tmp"
    rm -f "$tmp"
    applied=$((applied + 1))
  done < <(migrations)

  echo "Готово: применено $applied, уже было $skipped."
}

baseline_all() {
  ensure_ledger
  local count=0
  while IFS= read -r file; do
    local version name checksum
    version="$(version_of "$file")"
    name="$(basename "$file")"
    checksum="$(checksum_of "$file")"
    sql "insert into $LEDGER (version, name, checksum)
         values ('$version', '$name', '$checksum')
         on conflict (version) do nothing" >/dev/null
    count=$((count + 1))
  done < <(migrations)
  echo "Отмечено как применённые: $count файл(ов). SQL не выполнялся."
}

show_status() {
  ensure_ledger
  echo "Применены:"
  psql "$DB" -qtAX -F ' | ' -c "select version, name, to_char(applied_at, 'YYYY-MM-DD HH24:MI') as applied_at, applied_by from $LEDGER order by version"
  echo
  echo "Ожидают применения:"
  local pending=0
  while IFS= read -r file; do
    [[ -n "$(recorded_checksum "$file")" ]] || { echo "  $(basename "$file")"; pending=$((pending + 1)); }
  done < <(migrations)
  [[ "$pending" -eq 0 ]] && echo "  (нет)"
}

case "$MODE" in
  apply)    apply_all ;;
  baseline) baseline_all ;;
  status)   show_status ;;
  *)        echo "Неизвестный режим: $MODE" >&2; usage; exit 1 ;;
esac
