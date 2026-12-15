#!/usr/bin/env bash
# Compares the migrations applied on the Supabase project in mobile/.env with
# supabase/migrations/. Exits 1 when the database has a migration the repo
# doesn't (schema drift: applied from a branch or a laptop), and lists the
# repo's migrations not applied yet. Needs SUPABASE_ACCESS_TOKEN, as
# scripts/supabase-sql.sh does. Usage: scripts/check-migrations.sh
set -euo pipefail
cd "$(dirname "$0")/.."
applied=$(scripts/supabase-sql.sh "select version from supabase_migrations.schema_migrations order by version" | jq -r '.[].version' | sort)
repo=$(ls supabase/migrations | sed -E 's/^([0-9]+)_.*/\1/' | sort)
unknown=$(comm -23 <(echo "$applied") <(echo "$repo"))
pending=$(comm -13 <(echo "$applied") <(echo "$repo"))
if [ -n "$pending" ]; then
  echo "Not applied yet:"
  for v in $pending; do echo "  $(ls supabase/migrations | grep "^$v")"; done
fi
if [ -n "$unknown" ]; then
  echo "Applied on the database but not in supabase/migrations (drift):"
  for v in $unknown; do echo "  $v"; done
  exit 1
fi
[ -z "$pending" ] && echo "Database and repo agree ($(echo "$repo" | wc -l | tr -d ' ') migrations)."
exit 0
