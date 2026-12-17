# Back office

A web page on your own computer to look through the database and change it carefully: every table and
view, the people who signed up (dev only), a read-only SQL console (dev only) and a log of every change made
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

It needs Node.js 22.18 or later (from nodejs.org, Homebrew, nvm, Volta or fnm: it finds them all), and runs
`npm ci` by itself on first launch and after a `git pull` that changed the dependencies. The app points at
this copy of the repository: if you move the folder, run `build-app.sh` again. `backoffice/mac/launch.sh`
does the work and can also be run by hand (`start`, `open`, `stop`, `status`).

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
- **Accounts** (dev only): everyone in `auth.users`, with their name, household, sign-up and last sign-in,
  onboarding and activity. An account's page shows its goals, tastes, allergies, household, recent decks and
  meals. From there you can make it a test account (reset at every sign-in), reset a test account to a fresh
  onboarding now, or make it a catalogue admin.
- **SQL** (dev only): one query at a time, in a read-only transaction, 15 seconds at most, 1,000 rows shown.
  It can read anything (`auth.users` included) and change nothing.
- **Changes**: every change made from the back office to this database, newest first, with an **Undo** for
  updates. Kept in `backoffice/audit.jsonl` on your computer (git-ignored).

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
