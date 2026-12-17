# Which Supabase project a shell script talks to, and whether it may.
# Source it from a script that has cd'ed to the repo root:
#   . scripts/lib/project.sh
#   REF=$(project_ref)
#   require_dev_project "$REF"
#
# The project is SUPABASE_PROJECT_REF when set, else the one in mobile/.env.
# Whether it is dev comes from backoffice/environments.json, the one list of
# dev projects (the back office reads the same file). Any project not listed
# as "dev" is treated as prod, so a new production project is protected from
# its first use, even with a .env copied from dev.
#
# To run against a project not listed as dev, repeat its ref on purpose:
#   ALLOW_NON_DEV=<ref> scripts/supabase-sql.sh "select 1"

project_ref() {
  if [ -n "${SUPABASE_PROJECT_REF:-}" ]; then
    echo "$SUPABASE_PROJECT_REF"
    return
  fi
  local ref
  ref=$(grep '^EXPO_PUBLIC_SUPABASE_URL=' mobile/.env | sed -E 's#.*https://([^.]+)\.supabase\.co.*#\1#')
  if ! [[ "$ref" =~ ^[a-z0-9]{20}$ ]]; then
    echo "Couldn't read a Supabase project ref from mobile/.env (EXPO_PUBLIC_SUPABASE_URL); set SUPABASE_PROJECT_REF." >&2
    return 1
  fi
  echo "$ref"
}

require_dev_project() {
  local ref=$1 kind
  kind=$(jq -r --arg r "$ref" '.projects[$r] // "prod"' backoffice/environments.json)
  [ "$kind" = dev ] && return 0
  if [ "${ALLOW_NON_DEV:-}" = "$ref" ]; then
    echo "Warning: $ref is not listed as dev in backoffice/environments.json; going ahead because ALLOW_NON_DEV=$ref." >&2
    return 0
  fi
  echo "Refusing: $ref is not listed as dev in backoffice/environments.json, so it is treated as prod." >&2
  echo "If you really mean this project, run again with ALLOW_NON_DEV=$ref." >&2
  return 1
}
