#!/usr/bin/env bash
# Compares the migrations applied on the Supabase project in mobile/.env (or
# SUPABASE_PROJECT_REF) with supabase/migrations/. Exits 1 when the database has a migration the repo
# doesn't (schema drift: applied from a branch or a laptop), and lists the
# repo's migrations not applied yet. Needs SUPABASE_ACCESS_TOKEN, as
# scripts/supabase-sql.sh does, and like it refuses a project not listed as dev
# in backoffice/environments.json unless ALLOW_NON_DEV=<that ref> (it only
# reads, but the same rule everywhere is easier to trust). Also fails when two
# files share a version.
# Usage: scripts/check-migrations.sh
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib/project.sh
require_dev_project "$(project_ref)"
# Version and name: a migration renamed or renumbered on one side shows as both.
applied=$(scripts/supabase-sql.sh "select version || '_' || coalesce(name, '') as v from supabase_migrations.schema_migrations" | jq -r '.[].v' | sort)
repo=$(ls supabase/migrations | sed -E 's/\.sql$//' | sort)
dupes=$(echo "$repo" | sed -E 's/_.*//' | uniq -d)
if [ -n "$dupes" ]; then
  echo "Two migrations share a version (rename the newer one):"
  for v in $dupes; do ls supabase/migrations | grep "^${v}_" | sed 's/^/  /'; done
  exit 1
fi
unknown=$(comm -23 <(echo "$applied") <(echo "$repo"))
pending=$(comm -13 <(echo "$applied") <(echo "$repo"))
if [ -n "$pending" ]; then
  echo "Not applied yet:"
  for v in $pending; do echo "  $v.sql"; done
fi
if [ -n "$unknown" ]; then
  echo "Applied on the database but not in supabase/migrations (drift):"
  for v in $unknown; do echo "  $v"; done
  exit 1
fi
[ -z "$pending" ] && echo "Database and repo agree ($(echo "$repo" | wc -l | tr -d ' ') migrations)."
exit 0
