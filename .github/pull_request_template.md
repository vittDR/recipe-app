What this changes and why, in a sentence or two.

## What it does
-

## Where it lands
- [ ] App (`mobile/`)
- [ ] Shared logic or translations (`shared/`, `supabase/functions/_shared/`)
- [ ] Database, edge functions or seed data (`supabase/`): fill in "Database changes" below
- [ ] Back office (`backoffice/`)
- [ ] Tooling, CI or scripts (`scripts/`, `.github/`)
- [ ] Docs or design only

## Checks
<!-- What you ran and what you looked at. Say what you did not run. CI runs the tests, the seed check, the amounts check and the app build. -->
- [ ] `npm run test:logic`
- [ ] `npm run test:sql`
- [ ] `cd mobile && npm run typecheck && npx expo lint`
- [ ] Tried on a device or simulator (which one):
- [ ] Light and dark mode, French and English, where it shows on screen

Not checked:

## Screenshots
<!-- Before / after for anything on screen. Delete if none. -->

## Database changes
<!-- Delete this whole section if nothing under supabase/ changed. Steps follow docs/SETUP.md ("Changing the schema"). -->

### Migrations
<!-- One line each: file and what it does. -->
- `supabase/migrations/YYYYMMDDHHMMSS_<what>.sql`:

### Edge functions to deploy
- [ ] None
- [ ] `deal-deck`  [ ] `import-recipe`  [ ] `photo-upload`  [ ] `push-dispatch`  [ ] `delete-account`

### Seed data
- [ ] None
- [ ] `supabase/seed.sql` (catalogue: `catalog_version()` changes, so phones download it again)
- [ ] `supabase/seed/recipes.json`, with `supabase/seed_library.sql` rebuilt by `node scripts/build-seed-library.ts`

### Migration checklist
- [ ] A new file only: no migration already applied was edited
- [ ] Its version is newer than every file in `supabase/migrations/` and shared with none
- [ ] Runs twice without failing (`if not exists`, `create or replace`, `drop … if exists`)
- [ ] New tables: RLS on, with policies for each operation the app uses
- [ ] New functions: `set search_path = ''`; `security definer` only where needed, with `revoke execute … from public, anon` and a grant to `authenticated` only if the app calls it
- [ ] Added to the `supabase_realtime` publication if both phones must see it live
- [ ] Ingredient key renames say so with `set local app.rename_ingredient = 'on'`
- [ ] Back office rules (`backoffice/lib/policy.ts`) still name columns that exist
- [ ] A test in `supabase/tests/<what>_test.sql` covers the new rule
- [ ] `cd supabase/functions && deno check --node-modules-dir=auto */index.ts`

### Compatibility
<!-- App builds already on phones keep calling the old shape until they update. -->
- [ ] Builds already installed keep working against the new database
- [ ] Nothing a current build reads or writes is dropped or renamed (or it is done in two steps, later)
- [ ] Data rewritten by this migration (which tables, about how many rows):
- Order: [ ] database first, then app  [ ] app first  [ ] either

### Rollout
<!-- Tick as you go after merging and CI passing on main. -->
1. [ ] Actions › "Deploy Supabase (migrations and functions)" (runs the drift check, `db push`, then deploys the functions), or by hand: `scripts/check-migrations.sh`, `npx supabase db push`, `npx supabase functions deploy <name>`
2. [ ] Seed reloaded (SQL Editor or `psql`), `seed.sql` before `seed_library.sql`
3. [ ] `scripts/check-migrations.sh`: "Database and repo agree"
4. [ ] App release, if it depends on this
5. [ ] Spot check in the app:

### Undo
<!-- How to back out if it goes wrong: a follow-up migration, a redeploy, or "data can't be restored". -->

## Follow-ups
<!-- Left out on purpose, or found on the way. -->
