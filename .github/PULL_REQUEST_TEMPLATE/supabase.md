<!--
Supabase update: a migration, an edge function, or seed data.
Open with ?template=supabase.md on the "Open a pull request" URL.
Steps follow docs/SETUP.md ("Changing the schema").
-->

What changes in the database and why, in a sentence or two.

## Changes
### Migrations
<!-- One line each: file and what it does. -->
- `supabase/migrations/YYYYMMDDHHMMSS_<what>.sql`:

### Edge functions
- [ ] None
- [ ] `deal-deck`  [ ] `import-recipe`  [ ] `photo-upload`  [ ] `push-dispatch`  [ ] `delete-account`

### Seed data
- [ ] None
- [ ] `supabase/seed.sql` (catalogue: `catalog_version()` changes, so phones download it again)
- [ ] `supabase/seed/recipes.json`, with `supabase/seed_library.sql` rebuilt by `node scripts/build-seed-library.ts`

## Migration checklist
- [ ] A new file only: no migration already applied was edited
- [ ] Its version is newer than every file in `supabase/migrations/` and shared with none
- [ ] Runs twice without failing (`if not exists`, `create or replace`, `drop … if exists`)
- [ ] New tables: RLS on, with policies for each operation the app uses
- [ ] New functions: `set search_path = ''`; `security definer` only where needed, with `revoke execute … from public, anon` and a grant to `authenticated` only if the app calls it
- [ ] Added to the `supabase_realtime` publication if both phones must see it live
- [ ] Ingredient key renames say so with `set local app.rename_ingredient = 'on'`
- [ ] Back office rules (`backoffice/lib/policy.ts`) still name columns that exist
- [ ] A test in `supabase/tests/<what>_test.sql` covers the new rule

## Compatibility
<!-- App builds already on phones keep calling the old shape until they update. -->
- [ ] Builds already installed keep working against the new database
- [ ] Nothing a current build reads or writes is dropped or renamed (or it is done in two steps, later)
- [ ] Data rewritten by this migration (which tables, about how many rows):

## Checks
- [ ] `npm run test:sql`
- [ ] `npm run test:logic`
- [ ] `cd supabase/functions && deno check --node-modules-dir=auto */index.ts`
- [ ] CI's "Seed library is up to date" step passes
- [ ] `scripts/check-migrations.sh` on staging shows only this PR's migrations pending

Not checked:

## Rollout
<!-- Tick as you go after merging. -->
1. [ ] `scripts/check-migrations.sh`: no drift
2. [ ] `npx supabase db push`
3. [ ] `npx supabase functions deploy <name>` for each function above
4. [ ] Seed reloaded (SQL Editor or `psql`), `seed.sql` before `seed_library.sql`
5. [ ] `scripts/check-migrations.sh`: "Database and repo agree"
6. [ ] App release, if it depends on this
7. [ ] Spot check in the app:

## Undo
<!-- How to back out if it goes wrong: a follow-up migration, a redeploy, or "data can't be restored". -->
