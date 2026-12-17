# Back office

A web page on your own computer to look through the database and change it carefully: a dashboard (system
health and usage), every table and view, the people who signed up (dev only), a read-only SQL console (dev only) and a log of every change made
from it, with undo.

It runs locally and talks straight to Postgres. Nothing is deployed, and the app and its users never see it.

## Start it

```bash
cd backoffice
npm install
cp .env.example .env   # then put the database password in DATABASE_URL
npm start
```

Open the address it prints (`http://localhost:4400/#token=…`). The token changes every start, so only a tab
opened from that address can use the API.

### Or as a Mac app

To open it like any other app, from the Dock, Launchpad or Spotlight, with no terminal, make the app once:

```bash
backoffice/mac/build-app.sh
```

This puts **Dineamite Back Office** in `~/Applications` (pass another folder to put it elsewhere). The first
time you open it, it asks for the connection string and the database password. The password goes to your
macOS Keychain, never to a file. After that, opening the app starts the back office and opens it in your
browser, clicking its Dock icon opens the browser again, and quitting the app stops the server. If it can't
connect, it offers to change the connection string or the password. The server's output goes to
`~/Library/Logs/Dineamite Back Office.log`.

Opening the app also brings the back office up to date: it fetches `main` from GitHub and fast-forwards
this checkout to it, then starts the new version (restarting the server if an old one was still running).
It only does this when the checkout is on `main` with no uncommitted changes to tracked files, and only as a
fast-forward, so work in progress, another branch or local commits are left alone (the app then starts what
you have). Offline, it starts what you have too. Each outcome is written to the log. To turn it off, put
`BACKOFFICE_AUTO_UPDATE=0` in `backoffice/.env`; `backoffice/mac/launch.sh update` runs it by hand.

It needs Node.js 22.18 or later (from nodejs.org, Homebrew, nvm, Volta or fnm: it finds them all), and runs
`npm ci` by itself on first launch and after a `git pull` that changed the dependencies. The app points at
this copy of the repository: if you move the folder, run `build-app.sh` again. `backoffice/mac/launch.sh`
does the work and can also be run by hand (`start`, `open`, `stop`, `status`, `update`).

`DATABASE_URL` comes from Supabase: **Dashboard › Connect › Session pooler**, with the database password
(**Project Settings › Database**, reset it there if you don't have it). For the local database that
`npm run test:sql` builds, use `postgresql://postgres:postgres@localhost/dineamite_test` (your user and password).

## Dev and prod

The back office decides from `DATABASE_URL` alone, so a `.env` copied from one project to another can't
switch it on by mistake:

| Database | Treated as | Tables | Edits | Accounts, SQL console |
| --- | --- | --- | --- | --- |
| On this computer (`localhost`) | dev | yes | yes, by the table rules | yes |
| A Supabase project listed as `dev` in `environments.json` (today `grvkstzctekisscvfroy`) | dev | yes | yes, by the table rules | yes |
| Any other project, including a new production one | prod | yes | only with `BACKOFFICE_PROD_WRITES=1` | never |

The header shows which one you're on: a green **DEV** or a red **PROD**, and in prod the buttons and links turn red too.

In prod the connection must be verified: set `BACKOFFICE_DB_CA` to the project's CA certificate (**Dashboard ›
Database › SSL configuration › Download certificate**). Without it the back office refuses to start, rather
than send the `postgres` password over a connection it can't verify. The dev project works without it
(encrypted, not verified), and a local database uses no TLS.

## What it shows

- **Tables**: every table and view of the `public` schema, plus `audit.content_changes`, grouped by what
  they're for, with a one-line description and row counts. In a table: search across all columns, filters
  per column, sorting, pages. Links between tables are clickable and show a name rather than an id (the
  household's name, the recipe's title…). **Structure** lists the columns, types, keys, what links here and
  the triggers.
- **A row** opens on the right: every field, the editable ones as inputs, and "Linked from": how many rows in
  other tables point at it, each a link to those rows.
- **Dashboard**, on dev and prod alike (statistics and counts only, no personal data):
  - **System health** refreshes itself every minute.
    - *External services*: the latest result of the scheduled checks of every service the app depends on:
      Supabase (database API, Auth, each edge function), Cloudflare (the web app on Pages, the public photo
      address, R2 uploads), Open Prices, Open Food Facts, the weekly price dump, OpenStreetMap (Overpass,
      Nominatim), Expo push and, when AI import is on, Anthropic. Each check shows up, slow (over 3 s), down
      (with the error) or skipped (its secret isn't set), its history (hour by hour over 24 hours when the
      checks run often, day by day over 14 days when they run daily), uptime over two windows to match, and
      its response time. **Check now** runs them at once.
    - *Supabase*: the database's size against the plan's limit, connections, cache hit rate, rollbacks,
      deadlocks, queries running for over 30 seconds, the scheduled jobs (pg_cron) and their failures, failed
      calls out (pg_net), the heaviest queries (pg_stat_statements) and the largest tables. With
      a Supabase access token (Settings), also Supabase's own view of its services and the errors logged in the last 24 hours
      (database errors, 5xx answers from the API and the functions, Auth errors).
    - *Cloudflare* (with a Cloudflare token and account ID in Settings): the photo bucket's size and this
      month's operations against R2's free allowance, failed requests and requests per day, and the latest
      Pages deployments with their status.
  - **Usage**: accounts and households, all time and new over any period (7 days, 30 days, 90 days, 12 months,
    all time, or your own dates), per day, week or month, compared with the period just before, in your
    browser's time zone. Dev accounts are left out: test accounts, catalogue admins, and the emails or `@domains`
    listed under Settings. So are the households they own.
  - **Settings**: the tokens and the rest the dashboard needs (below).
- **Accounts** (dev only): everyone in `auth.users`, with their name, household, sign-up and last sign-in,
  onboarding and activity. An account's page shows its goals, tastes, allergies, household, recent decks and
  meals. From there you can make it a test account (reset at every sign-in), reset a test account to a fresh
  onboarding now, or make it a catalogue admin.
- **SQL** (dev only): one query at a time, in a read-only transaction, 15 seconds at most, 1,000 rows shown.
  It can read anything (`auth.users` included) and change nothing.
- **Changes**: every change made from the back office to this database, newest first, with an **Undo** for
  updates. Kept in `backoffice/audit.jsonl` on your computer (git-ignored).

## The scheduled checks

The checks behind System health run in Supabase, not on your computer, so they keep running when the back
office is closed. The `health-check` edge function (`supabase/functions/health-check`, the checks in
`supabase/functions/_shared/logic/health.ts`) makes one small request to each service and stores the results in
`public.health_checks` (kept 30 days). pg_cron calls it once a day (06:17 UTC; enough while in development,
to be made more frequent for production: the page adapts to the schedule) through pg_net, with the same Vault
secrets as `push-dispatch` (`cron_secret`, and `push_dispatch_url` with `push-dispatch` replaced by
`health-check`). To set it up on a project:

1. Apply the migrations (`20270114000001_health_checks.sql` schedules the job).
2. Deploy the function: `npx supabase functions deploy health-check` (or the **Deploy Supabase** workflow).
3. Optionally, `npx supabase secrets set PHOTOS_URL=<EXPO_PUBLIC_PHOTOS_URL>` so the photo address is checked too.

If the checks stop, the page says so (a run overdue, or the cron job missing, paused or failing).

## The dashboard's settings

Set them in the page, under **Dashboard › Settings**; each section of the dashboard says what it's missing.
Tokens are kept in your macOS Keychain (elsewhere than on a Mac, in `backoffice/secrets.local.json`, readable
by you only), never in the repository or the database, and never sent back to the page: it only shows whether
one is saved and its last four characters. The other settings go to `backoffice/settings.local.json`. Both
files are git-ignored. The same settings can also come from `.env` (below); a value set in the page wins, and
removing it there falls back to `.env`.

| Setting | `.env` name | For |
| --- | --- | --- |
| Supabase access token | `SUPABASE_ACCESS_TOKEN` | Supabase's view of its services and the error logs. Create it under **supabase.com › Account › Access Tokens**, limited to this project, with only **Project settings: Read only** and **Logs: Read only**, and an expiry date. |
| Plan | `SUPABASE_PLAN` | `free` (default) or `pro`: the limits the database and file storage sizes are measured against. |
| Cloudflare API token | `CLOUDFLARE_API_TOKEN` | The Cloudflare section. **My Profile › API Tokens › Create Custom Token**, with only **Account Analytics: Read** and **Cloudflare Pages: Read**, for your account only. |
| Cloudflare account ID | `CLOUDFLARE_ACCOUNT_ID` | The same; on the Cloudflare dashboard's account home. |
| Pages project, photo bucket | `CLOUDFLARE_PAGES_PROJECT`, `R2_BUCKET` | If they aren't `dineamite` and `dineamite-photos`. |
| Dev accounts | `BACKOFFICE_DEV_EMAILS` | Your own accounts, left out of Usage: `me@example.com, @mycompany.com`. |

## How editing is kept safe

What may change is written down per table in [`lib/policy.ts`](lib/policy.ts). The rules:

- **Read-only unless listed.** A table only allows updates, new rows or deletes if its rule says so, so a
  table added by a later migration is readable but can't be changed until someone adds a rule. Engine state
  (decks, cards, swipes, portions, popularity, membership) is read-only.
- **Columns that tie data together never change**: primary keys, `id`, `household_id`, `user_id`,
  `owner_id`, `created_by`, `created_at`, `updated_at`, every foreign key (unless the rule names it), and the
  caches the database computes (`classification`, `search_key`, `match_keys`…). Most rules list the few columns
  that may change.
- **Row rules**: seed library recipes and their lines can't be changed here, because every seed run rewrites
  them from `supabase/seed/recipes.json`; the editor says so and points there. Shared catalogue tables carry a
  reminder that a change made here isn't in `seed.sql`.
- **Preview first.** Review runs the change for real inside a transaction, with the table's triggers and the
  database's cascades, then rolls it back. You see before → after, and every other row it touched in any
  table (from Postgres's own counters). A change that touches other rows, and every delete, needs `confirm`
  typed.
- **No lost updates.** A change applies only if the row is still exactly the version you loaded (an md5 of
  the whole row). If the app changed it meanwhile, you're asked to reload.
- **Postgres checks the values**: each value is cast to the column's type (enums, arrays, JSON, dates), and
  the table's constraints and triggers run as for the app. A refused value saves nothing.
- **Short timeouts**: 10 s per change, 3 s waiting for a lock, so the back office never holds the app up.
- **One row at a time**, by primary key. If a change would hit any other number of rows than 1, it is
  rolled back.

The back office listens on `127.0.0.1` only, answers only requests addressed to `localhost`, and needs the
token for every API call, so another site open in your browser can't reach it.

It connects as the database owner (`postgres`), so row-level security doesn't apply: the table rules above
are what keep it in line. Don't give the `DATABASE_URL` to anyone you wouldn't give the database password.

## Changing the rules

Add or change an entry in `RULES` (`lib/policy.ts`): `update`, `insert`, `delete`, the `columns` that may
change, an optional `rows` condition with `rowsWhy`, and a `note` shown above the table. Then run the tests:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost/dineamite_test npm test
```

They check, against the database `npm run test:sql` builds, that every rule names columns that still exist,
that no ownership column or foreign key became editable, and that previews, version checks, refusals and
the read-only console behave. CI runs them on every push.
