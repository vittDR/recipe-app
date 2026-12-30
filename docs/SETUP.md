# DINEAMITE: set up your own copy

This guide takes you from nothing to your own DINEAMITE running on your own
Supabase project and your own Cloudflare Pages address. Do the steps in order;
plan for about an hour. Everything fits in the free tiers, and there are no AI
or paid API calls (unless you set the optional `ANTHROPIC_API_KEY`, step 5b).

The second half of the guide is a reference: how the database is laid out, and
how to add recipes and ingredients.

**Contents**

- [What you need](#what-you-need)
- [Step 0: Fork and clone the repository](#step-0-fork-and-clone-the-repository)
- [Step 1: Create the Supabase project](#step-1-create-the-supabase-project)
- [Step 2: Point the code at your project](#step-2-point-the-code-at-your-project)
- [Step 3: Create the database](#step-3-create-the-database)
- [Step 4: Sign-in with email + password](#step-4-sign-in-with-email--password)
- [Step 5: Server functions and notifications](#step-5-server-functions-and-notifications)
- [Step 6: Put the app online with Cloudflare Pages](#step-6-put-the-app-online-with-cloudflare-pages)
- [Step 7: Install it on your phones and try it](#step-7-install-it-on-your-phones-and-try-it)
- [Step 8: Keep the free project awake](#step-8-keep-the-free-project-awake)
- [Reference: database structure](#reference-database-structure)
- [Reference: adding recipes](#reference-adding-recipes)
- [Reference: adding ingredients to the catalogue](#reference-adding-ingredients-to-the-catalogue)
- [Local development and tests](#local-development-and-tests)
- [If something goes wrong](#if-something-goes-wrong)

Supabase and Cloudflare rename menus from time to time. If a label below
doesn't match exactly, look for the closest one.

---

## What you need

- A **GitHub** account (to fork the code, and for the free keep-alive job).
- A **Supabase** account: https://supabase.com. The free plan is enough.
- A **Cloudflare** account: https://dash.cloudflare.com. The free plan is enough.
- A computer with:
  - **Node.js 22**: check with `node -v`. If you don't have it, install the LTS from nodejs.org.
  - **git**: check with `git --version`.
- Phones to install the app on. iPhones need iOS 16.4 or later for notifications, and the app must be installed from Safari.

Throughout this guide, replace these placeholders with your own values:

| Placeholder | What it is | Where you find it |
| --- | --- | --- |
| `<you>` | Your GitHub user or organisation | GitHub |
| `<project-ref>` | Your Supabase project's ID, about 20 lowercase letters | Supabase **Project Settings → General**, or the `https://<project-ref>.supabase.co` URL |
| `<publishable-key>` | Public API key, starts with `sb_publishable_` | Supabase **Project Settings → API Keys** |
| `<secret-key>` | Server-only API key, starts with `sb_secret_` | Supabase **Project Settings → API Keys** |
| `<db-password>` | The database password | You choose it in Step 1 |

---

## Step 0: Fork and clone the repository

1. Open the repository on GitHub and click **Fork**. Keep the default branch (`main`).
2. Clone your fork:
   ```bash
   git clone https://github.com/<you>/recipe-app.git
   cd recipe-app
   ```

All commands in this guide run from the `recipe-app` folder unless they say otherwise.

---

## Step 1: Create the Supabase project

1. In the Supabase dashboard, click **New project**.
2. Fill in:
   - **Name**: anything, for example `dineamite`.
   - **Database password**: generate a strong one and **save it somewhere safe**. You need it in Step 3. (If you lose it: **Project Settings → Database → Reset database password**.)
   - **Region**: the one closest to you.
3. Click **Create new project** and wait a minute or two until it's ready.
4. Note the `<project-ref>` (it's in the project URL) and, from **Project Settings → API Keys**, the **publishable key**.

   If your project only shows the older **anon** and **service_role** keys, those work too: use `anon` wherever this guide says publishable key and `service_role` wherever it says secret key.

5. Enable two extensions before creating the database, so the scheduled jobs get set up: open **Database → Extensions**, search for **pg_cron** and turn it on, then do the same for **pg_net**.

---

## Step 2: Point the code at your project

Three files in the repository name the original project. Change them to yours.

1. **`mobile/.env`**: the app's settings, for the phone apps and for the web build that Cloudflare serves (Step 6). Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to your `<project-ref>` URL (`https://<project-ref>.supabase.co`) and `<publishable-key>`, `EXPO_PUBLIC_WEB_ORIGIN` to your Pages address once you have it, and leave `EXPO_PUBLIC_VAPID_PUBLIC_KEY` for Step 5. `EXPO_PUBLIC_PHOTOS_URL` is the photo bucket's public address (see [Recipe photos](#recipe-photos-cloudflare-r2) below).

   Everything in this file is public by design: it ends up in the app that every visitor downloads. **Never put the secret key here.**

2. **`.github/workflows/keep-alive.yml`**: add the repository variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (GitHub → Settings → Secrets and variables → Actions → Variables) with your project URL and `<publishable-key>`. Both are public values.

3. **`supabase/config.toml`**: set `project_id = "<project-ref>"`. (This is only a label for the Supabase CLI; `supabase link` in Step 3 is what actually connects the folder.)

Commit and push:

```bash
git add mobile/.env supabase/config.toml
git commit -m "Point the app at my Supabase project"
git push
```

---

## Step 3: Create the database

`npx supabase` downloads the Supabase CLI the first time you use it.

1. **Log the CLI in to your Supabase account:**
   ```bash
   npx supabase login
   ```
   A browser tab opens. Approve it, then go back to the terminal.

2. **Link this folder to your project:**
   ```bash
   npx supabase link --project-ref <project-ref>
   ```
   Enter the database password when asked.

3. **Create all the tables, rules and scheduled jobs:**
   ```bash
   npx supabase db push
   ```
   It lists every file in `supabase/migrations/` (schema, functions, RLS, platform, and the later changes) and asks you to confirm. Type `Y`.

   - If it fails on the `…_platform` migration with a permissions error about `pg_cron`, `pg_net` or `storage`, check that both extensions are enabled (Step 1.5) and run `npx supabase db push` again. Migrations that already applied are skipped.
   - If you forgot Step 1.5 and the push succeeded anyway, the scheduled jobs were silently skipped. See [Scheduled jobs are missing](#if-something-goes-wrong) at the end.

4. **Load the ingredient catalogue and the recipe library.** The migrations create empty tables; these two files fill them.

   - `supabase/seed.sql`: the ingredient catalogue (about 190 ingredients with EN/FR/IT names, aisles and nutrition).
   - `supabase/seed_library.sql`: the 903 seed recipes. Load it **after** `seed.sql`.

   Either paste them into the dashboard:
   1. Open **SQL Editor → New query**.
   2. Open `supabase/seed.sql` in a text editor, copy everything, paste it into the editor and click **Run**. It should say *Success. No rows returned*.
   3. Open a new query and do the same with `supabase/seed_library.sql`. It's about 400 KB, so give the editor a few seconds after pasting.

   Or, if you have `psql` installed, run them from the terminal with the connection string from the dashboard's **Connect** button (use the *Session pooler* string and put your database password in it):
   ```bash
   psql "<connection string>" -f supabase/seed.sql
   ```
   ```bash
   psql "<connection string>" -f supabase/seed_library.sql
   ```

   Both files are safe to run again: they skip whatever is already loaded.

5. **Check it worked:**
   - **Table Editor** lists `households`, `recipes`, `grocery_items` and the other tables (the full list is in the [database reference](#reference-database-structure)).
   - `recipes` has 903 rows and `ingredient_catalog` has about 344.
   - **Integrations → Cron** (or **Database → Cron Jobs**) shows three jobs: `dineamite-prompts`, `dineamite-purge-invites` and `dineamite-push-dispatch`.
   - **Storage** may show an empty `recipe-images` bucket left by an early migration; the app doesn't use it (photos ship with the app).

---

## Step 4: Sign-in with email + password

DINEAMITE signs people in with an email and a password. Supabase never sends any email, so you don't need a mail service or SMTP.

1. In the dashboard, open **Authentication → Sign In / Providers**.
2. Under **User Signups**, keep **Allow new users to sign up** **on** for now.
3. Click **Email** in the provider list and set:
   - **Enable Email provider**: on
   - **Confirm email**: **off**. This is the important one: with it on, Supabase would try to send a confirmation email and sign-up would stall.
   - **Minimum password length**: `8`, if the field is there.
4. Click **Save**.
5. *Optional: Apple and Google.* The account screen of onboarding also offers "Continuer avec Apple" and "Continuer avec Google". They only show once you set them up: turn on the **Apple** and/or **Google** provider here (each needs credentials from Apple's or Google's developer console, as the provider page explains), add your site's address (`https://<your-project>.pages.dev`) under **Authentication → URL Configuration → Redirect URLs**, then list them in `PROVIDERS` in `mobile/src/features/onboarding/auth.ts` (and fill in `signInWithProvider` there) and redeploy. People who sign in this way and whose name doesn't come with the account are asked for a first name.

**Test it locally:**

```bash
cd mobile
npm install
npx expo start --web
```

1. Open the address it prints (http://localhost:8081).
2. Click **Get started**, then enter an email and a password of 8 or more characters.
3. You should land straight on the "About you" screen. **Authentication → Users** now lists the account.
4. Press `Ctrl+C` in the terminal to stop, and `cd ..` back to the repository folder.

**Once everyone in your household has an account** (Step 7), come back here and turn **Allow new users to sign up** **off**. Nobody else can then create an account on your project. Strangers couldn't see your data anyway (row-level security keeps every household separate), but this keeps the project to just you.

**Forgotten password.** There's no reset email, so set a new password from the dashboard:
1. Open **SQL Editor** and run this, with the person's email and a new password:
   ```sql
   update auth.users
   set encrypted_password = extensions.crypt('NewPassword123', extensions.gen_salt('bf'))
   where email = 'someone@example.com';
   ```
2. They sign in with that password.
3. They change it in the app under **Us → Change password**.

---

## Step 5: Server functions and notifications

The app has three edge functions (Deno, in `supabase/functions/`):

| Function | What it does | Called by |
| --- | --- | --- |
| `deal-deck` | Scores the recipe library and deals tonight's 15 cards | The app |
| `import-recipe` | Reads schema.org recipe data from a link, and saves recipes (works out ingredients and macros) | The app |
| `push-dispatch` | Sends queued notifications as Web Push | `pg_cron`, every minute |

### 5a. Generate notification keys and a cron secret

```bash
npx web-push generate-vapid-keys
```

It prints a **Public Key** and a **Private Key**. Keep both for the next few minutes.

Then generate a random secret that lets the cron job call `push-dispatch`:

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

This guide calls that value `<cron-secret>`.

### 5b. Store the secrets for the functions

Copy the **secret key** from **Project Settings → API Keys** (click to reveal it). **Never put it in the app, in git, or in a chat.** Then run one command with your real values:

```bash
npx supabase secrets set \
  VAPID_PUBLIC_KEY=<public key from 5a> \
  VAPID_PRIVATE_KEY=<private key from 5a> \
  VAPID_SUBJECT=mailto:<your email> \
  CRON_SECRET=<cron-secret> \
  PUBLISHABLE_KEY=<publishable-key> \
  SECRET_KEY=<secret-key>
```

| Secret | Used for |
| --- | --- |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Signing Web Push messages |
| `VAPID_SUBJECT` | A contact address push services can reach if something goes wrong. A `mailto:` link. |
| `CRON_SECRET` | `push-dispatch` and `health-check` only run when called with it |
| `PUBLISHABLE_KEY` | The functions check who's calling with it. Falls back to the built-in `SUPABASE_ANON_KEY` if unset. |
| `SECRET_KEY` | Server-side writes (dealing decks, saving imports). Falls back to the built-in `SUPABASE_SERVICE_ROLE_KEY` if unset. |
| `ANTHROPIC_API_KEY`, `AI_IMPORT_ENABLED` (optional, off) | Leave them out to keep the app free. With both set (`AI_IMPORT_ENABLED=true`), `import-recipe` asks Claude to read an Instagram or TikTok caption that the built-in parser couldn't lay out as a recipe: a small model, at most `AI_IMPORT_DAILY_LIMIT` (default 20) reads per person a day, results and "no recipe" answers cached by post. Only the caption's text is sent, never the video. Set a monthly spend limit in the Anthropic console before turning it on. |
| `ALLOWED_ORIGINS` (optional) | The web addresses allowed to call the functions from a browser, comma separated (`https://*.example.com` allowed). Defaults to `https://dineamite.pages.dev` and the local Expo web ports. The phone apps send no origin and aren't affected. |
| `PHOTOS_URL`, `WEB_ORIGIN` (optional) | For `health-check`, the scheduled check of every service the app depends on (the back office's Dashboard): the photo bucket's public address (as `EXPO_PUBLIC_PHOTOS_URL`) and the web app's address (default `https://dineamite.pages.dev`). Without `PHOTOS_URL` the photo check is skipped. |
| `IMPORT_ALLOW_UNCHECKED_DNS` (avoid) | `import-recipe` refuses to fetch a page when it can't check where its name points (`dns_unavailable`). Set to `true` only if `Deno.resolveDns` turns out to be unavailable on your project, and know that it reopens a path to internal addresses. |

Check with `npx supabase secrets list`. It shows the names, not the values.

### 5c. Deploy the functions

```bash
npx supabase functions deploy deal-deck
```
```bash
npx supabase functions deploy import-recipe
```
```bash
npx supabase functions deploy push-dispatch
```
```bash
npx supabase functions deploy delete-account
```
```bash
npx supabase functions deploy photo-upload
```
```bash
npx supabase functions deploy price-sightings
```
```bash
npx supabase functions deploy health-check
```

Once a project is set up, later deploys go through GitHub Actions instead (**Deploy Supabase**, `.github/workflows/deploy-supabase.yml`): it checks that CI passed on `main`, then applies the migrations and deploys the functions. It needs the repository secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF`.

If the CLI complains that Docker isn't running, add `--use-api` to each command, for example `npx supabase functions deploy deal-deck --use-api`.

They now appear under **Edge Functions** in the dashboard. `supabase/config.toml` turns off the platform's JWT check for them (`verify_jwt = false`) because each function checks the caller itself.

### 5d. Tell the cron job where to send notifications

The `dineamite-push-dispatch` cron job reads the function's address and the cron secret from Supabase Vault. In **SQL Editor → New query**, run:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/push-dispatch', 'push_dispatch_url');
select vault.create_secret('<cron-secret>', 'cron_secret');
```

Use the same `<cron-secret>` as in 5b. The `dineamite-health-check` job (once a day) uses the same two secrets: it calls the address in `push_dispatch_url` with `push-dispatch` replaced by `health-check`, unless a `health_check_url` secret says otherwise. To change one of these later, delete it under **Project Settings → Vault** and create it again.

### 5e. Put the public notification key in the app

1. Put the **public** key from 5a in `mobile/.env`:
   ```
   EXPO_PUBLIC_VAPID_PUBLIC_KEY=<public key>
   ```
   Only the public key goes here. It's safe to commit.
2. Commit and push:
   ```bash
   git add mobile/.env
   git commit -m "Set Web Push public key"
   git push
   ```

---

## Step 6: Put the app online with Cloudflare Pages

1. **Start the import:** in the Cloudflare dashboard go to **Workers & Pages → Create**, choose the **Pages** tab, then **Import an existing Git repository**.
2. **Pick the repository:** connect your GitHub account. When GitHub asks, allow access to `<you>/recipe-app` only, then select it.
3. **Fill in the build settings:**

   | Setting | Value |
   | --- | --- |
   | Project name | Anything, for example `dineamite`. It becomes your address: `https://<name>.pages.dev`. |
   | Production branch | `main` |
   | Framework preset | **None** |
   | Build command | `npm run export:web` |
   | Build output directory | `dist` |
   | Root directory (under *Advanced*) | `mobile` |
   | Environment variable | `NODE_VERSION` = `22` |

   This builds the web version of the Expo app in `mobile/`. The Supabase URL, publishable key, VAPID public key and photo address come from `mobile/.env` in the repository, so you don't add them here. (If you'd rather keep them out of git, add the `EXPO_PUBLIC_…` variables from that file as environment variables here instead.)
4. **Deploy:** click **Save and Deploy**. The first build takes 2–3 minutes.
5. **Deploy only when you say so:** by default Cloudflare redeploys on every push. To trigger deploys yourself instead:
   1. In your Pages project open **Settings → Build → Branch control**. Turn off **Enable automatic production branch deployments**, set **Preview branch** to **None**, and click **Save**.
   2. On the same page, under **Deploy hooks**, click **Add deploy hook**. Name it `github-manual`, choose branch `main`, and click **Save**. Copy the URL it shows; treat it as a secret, since anyone with it can start a deploy.
   3. In GitHub open your repository's **Settings → Secrets and variables → Actions → New repository secret**. Name it `CLOUDFLARE_PAGES_DEPLOY_HOOK` and paste the URL.
   4. To deploy, open the **Actions** tab, choose **Deploy to Cloudflare Pages**, and click **Run workflow**. It builds the latest commit on `main`. You can also click **Retry deployment** on any deployment in the Cloudflare dashboard.
6. **Optional:** back in Supabase, open **Authentication → URL Configuration**, set **Site URL** to your Pages address and click **Save**. Password sign-in doesn't depend on it.
7. **Optional, custom domain:** in your Pages project, open **Custom domains → Set up a custom domain**. Web Push and installing to the home screen need HTTPS, which Cloudflare provides.

`mobile/public/_headers` tells Cloudflare not to cache the service worker and manifest, so a new deploy reaches phones on the next launch.

### Recipe photos (Cloudflare R2)

1. In Cloudflare open **R2 Object Storage**, create a bucket (for example `dineamite-photos`), and under its **Settings** turn on **Public Development URL** (`https://pub-….r2.dev`). Under **CORS policy** allow `GET` and `HEAD` from your site. Put that address in `EXPO_PUBLIC_PHOTOS_URL` (`mobile/.env`).
2. Upload the catalogue photos with a Cloudflare API token that has **Workers R2 Storage: Edit**:
   ```bash
   CLOUDFLARE_API_TOKEN=<token> CLOUDFLARE_ACCOUNT_ID=<account-id> node scripts/upload-photos.ts
   ```
3. For uploads from the app, create an R2 API token under **R2 → Manage API tokens** with **Object Read & Write** on that bucket only. In Supabase, add these function secrets under **Edge Functions → Secrets**: `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. Until they're set, adding a photo to a recipe fails and the rest of the app works.

Before launch, move the bucket to your own domain: see `docs/PRODUCTION.md`.

---

## Step 7: Install it on your phones and try it

Each person does this.

1. **Install the app:**
   - **iPhone**: open your Pages address in **Safari** (it has to be Safari), tap **Share → Add to Home Screen → Add**, then open DINEAMITE **from the Home Screen icon**. Do everything from here on inside that app, not in Safari: the installed app keeps its own sign-in.
   - **Android**: open the address in Chrome and tap **Install app** (or **⋮ → Add to Home screen**).
2. **First person:**
   1. Tap **Get started** (or **I already have an account** if you made one in Step 4) and enter an email and password.
   2. Enter a first name and choose a colour and language.
   3. Create the household, for example "Chez nous".
   4. On the invite screen, tap **Share invite** and send it to your partner, or read them the 10-character code (shown as ABCDE-FGHJK). It's valid for 48 hours.
3. **Second person:**
   1. Install the app first, as in item 1.
   2. Open it, tap **I have an invite code**, and create an account.
   3. After the name step, enter the code and tap **Join**.

   The invite link works too, but on iPhone it opens in Safari, so entering the code inside the installed app is simpler.
4. **Everyone:** set goals and tastes.
5. **Notifications:** open the **Us** tab, tap **Turn on notifications**, and allow them.
6. **Test the Tonight flow:**
   1. One person deals a deck from **Tonight**.
   2. The other gets a notification within about a minute and joins.
   3. Both swipe and get a match, or no match and a new deck.
   4. Tap **Add to list** and check that the items appear on the other phone's **Groceries** tab.

Then turn off sign-ups (end of Step 4).

---

## Step 8: Keep the free project awake

Free Supabase projects pause after 7 days without traffic. `.github/workflows/keep-alive.yml` pings yours once a day on GitHub Actions, for free, using the repository variables you set in Step 2.

GitHub turns off scheduled workflows on forks until you enable them:

1. In your fork on GitHub, open **Actions** and click **I understand my workflows, go ahead and enable them**.
2. Open **Keep Supabase awake → Run workflow** and wait for a green tick.

If the project ever does pause, click **Restore project** on the Supabase dashboard. Your data is kept.

---

## Reference: database structure

Everything lives in the `public` schema, created by the files in
`supabase/migrations/` (applied in filename order). The rules both phones must
agree on (matching, no match, grocery merging, scheduled prompts) are SQL
functions, so they run in one place.

### The shape of it

```
auth.users ──1:1── profiles ──1:1── member_goals            (household reads)
                      │      ──1:n── taste_rules            (private)
                      │      ──1:n── push_subscriptions     (private)
                      │
                household_members (one household per user)
                      │
                  households ──1:n── invites
                      │      ──1:n── recipes ──1:n── recipe_ingredients
                      │      ──1:n── decks ──1:n── deck_cards
                      │      │              ──1:n── deck_members
                      │      │              ──1:n── member_portions (household reads)
                      │      │              ──1:n── swipes
                      │      │              ──1:n── tiebreak_picks
                      │      ──1:n── meals
                      │      ──1:7── plan_days
                      │      ──1:n── plan_dates
                      │      ──1:n── grocery_items
                      │      ──1:n── household_staples
                      │      ──1:n── household_aisle_order
                      │      ──1:n── household_stores
                      │      ──1:n── household_products ──n:1── products
                      │      ──1:n── products (the household's own items)

ingredient_catalog   (shared by everyone; recipe_ingredients.name points at it by name)
products with household_id = null   (the shared shopping catalogue; one per catalogue ingredient)
recipes with household_id = null   (the seed library, readable by everyone)
tag_catalog with household_id = null   (the shared tags)
app_admins   (who edits the shared catalogue)
push_outbox, ai_cache   (server only)
```

**Shared and private data.** Every household sees the shared rows (the
catalogue, the seed library, shared tags: `household_id` is null) and its own
rows, never another household's. A household changes shared data only through
its own layer on top: `household_products` (where an item goes, how often it's
bought), its own items, tags and recipes. A household's rows can only point at shared rows or at its own
(a trigger checks list lines, meals, plan days, item history and taste rules);
`supabase/tests/households_isolation_test.sql` checks all of it with two
households. Each person belongs to one household.

### Enums

| Type | Values |
| --- | --- |
| `goal_kind` | `lean`, `maintain`, `build` |
| `taste_kind` | `never`, `love`, `diet` |
| `rule_source` | `manual`, `learned` |
| `pattern_status` | `suggested`, `accepted`, `dismissed` |
| `recipe_source` | `web`, `instagram`, `photo`, `typed`, `ai`, `seed` |
| `deck_status` | `open`, `matched`, `no_match`, `closed` (`tiebreak` is left over from before and no longer used) |
| `deck_mood` | `any`, `comfort`, `light`, `quick`, `fancy` |
| `verdict` | `pass`, `yes`, `must` |
| `meal_status` | `planned`, `cooked`, `skipped` |
| `aisle` | `produce`, `meat_fish`, `dairy_eggs`, `bakery`, `pantry`, `spices`, `frozen`, `drinks`, `hygiene`, `household`, `other` |

### People and households

| Table | Key | What it holds |
| --- | --- | --- |
| `profiles` | `id` = `auth.users.id` | First name, colour, locale (`en`/`fr`). Created automatically by a trigger on sign-up. |
| `households` | `id` | Name, `owner_id` (the one place ownership is stored), IANA `timezone`, `prompt_time` (17:30) and `reminder_time` (18:30), plus `last_prompt_on`/`last_reminder_on` so each prompt goes out once per local day. `deck_defaults`: the weeknight defaults from onboarding. `equipment`: the keys of the `appliances` it has (null = never asked, all assumed). |
| `appliances` | `key` | The twelve kitchen appliances onboarding asks about (`name_fr`, `name_en`, `position`), as `logic/facets.ts` lists them. A recipe needing one a household lacks (its oven, or one of `equipment.special`) is never dealt; today recipes only need the oven, air fryer and blender. |
| `household_members` | `(household_id, user_id)` | Who belongs where. The schema allows several households per user (`profiles.current_household_id`, read by `my_household_id()`), but `create_household` and `redeem_invite` still allow one, under a per-user lock; switching households isn't built. |
| `app_admins` | `user_id` | Who edits the shared catalogue (Us > Edit the catalog, shown only to them). No policies: add someone in the SQL editor with `insert into public.app_admins (user_id) values ('<profile id>');`. |
| `invites` | `code` | 10-character codes (no `I`, `L`, `O`, `0`, `1`), valid 48 hours, single use. Expired ones are purged nightly. `invite_attempts` counts wrong codes: 10 an hour per person, then `too_many_attempts`. |

### Per-person data

Only the person themselves can write these rows. Goals are read by the whole
household (the recipe page splits the pot between everyone's plates); the rest
only by the person.

| Table | What it holds |
| --- | --- |
| `member_goals` | `goal`, `dinner_kcal` (200–3000), `dinner_protein_g` (0–300), `servings` per plate (0.25–4, default 1). Household members can read them. |
| `taste_rules` | `kind` + `value`: `never`/`love` a tag or ingredient, or one `diet` rule (`everything`, `pescatarian`, `vegetarian`) |
| `push_subscriptions` | One row per installed device (Web Push endpoint and keys) |

### Recipes

| Table | What it holds |
| --- | --- |
| `ingredient_catalog` | Canonical ingredients. `name` (lowercase English, primary key), `id` (fixed uuid from `seed.sql`, the same in every environment; the ingredient's shared product has the same id), `name_fr`, `name_it`, `aliases[]`, `default_aisle`, `is_staple`, `kcal_100g`, `protein_100g`, `fat_100g`, `carbs_100g`, `fiber_100g`, `sodium_mg_100g` and `sat_fat_100g` (approximate, reference only: not counted in the macros), `grams_per_unit`, `diet_class` (`veg`/`fish`/`meat`), `exotic`, `seasons[]` (spring/summer/autumn/winter it's in season in France, null = all year), `traits[]` (what the ingredient tells about a dish: `protein:fish`, `starch:rice`, `sauce:coconut`, `heat:0.9`, `liquid`; see [recipe-classification.md](recipe-classification.md)). Readable by every signed-in user. |
| `recipes` | `household_id` (**null = seed library**, shared by everyone), `copied_from`, `title`, `source_type`, `source_url`, `source_name`, `image_path`, `image_source_url`, `servings`, `original_servings`, `total_min` (start to plate, waiting included), `prep_min`, `cook_min`, `steps` (JSON array of strings), `tags[]`, `cuisine`, `language` (`en`/`fr`/`it`), `kcal_per_serving`, `protein_g_per_serving`, `macros_estimated`, `difficulty` (`easy`/`medium`/`hard`), `equipment` (JSON, e.g. `{"pots":2,"oven":true,"special":["blender"]}`), `ai_generated_recipe` (written by an AI, not taken from a source; never shown), `translations` (title and steps in the other languages: `{"fr": {"title": …, "steps": […]}}`; the app shows the reader's language), `collection` (generated from `source_type` and `ai_generated_recipe`: `original` = seed recipes written for the app, `web` = seed recipes from recipe sites, `our_import` = imported by the household, `our_recipe` = typed in by the household; a copy of a seed recipe keeps the seed's). `source_url` is unique per household. |
| `tag_catalog` | Recipe tags. `name` (what `recipes.tags` stores: lowercase English for shared tags), `household_id` (null = shared, else a household's own tag), `kind` (`tag`, or `ingredient`/`noise` for words imports drop), `name_en`, `name_fr`, `aliases[]` (any language). |
| `recipe_ingredients` | One row per line: `position`, `name` (the catalogue name when matched), `product_id`, `quantity`, `unit`, `aisle`, `is_staple`, `guessed`, `optional` (the dish works without it; a "never" rule doesn't rule the recipe out for it), `raw_text` (the line as written), `original_text` (the source's unscaled line). A trigger sets `product_id` on save: the catalogue ingredient's product, else a product whose name or alias matches (the household's own first), else a new household item. Seed recipes only use shared products. |
| `library_recipes` (view) | What a household sees on the Recipes tab: its own recipes plus the seed library, minus seed recipes it has already copied. |

Households never edit seed recipes (recipe editing isn't built yet).

Macros are worked out from the ingredients (catalogue values × quantity,
divided by `servings`), never copied from the source site. A recipe's diet
(veg/fish/meat) isn't stored: it's worked out from its ingredients' `diet_class`
each time a deck is dealt.

### Tonight: decks, swipes, meals

| Table | What it holds |
| --- | --- |
| `decks` | One deal: `for_date`, `started_by`, `who_eating[]`, `max_minutes`, `mood`, `status`, `matched_recipe_id`. Written by `deal-deck`. |
| `deck_cards` | The 15 cards in order, with `score`, `match_score` (how well it suits everyone eating, taste and goals only: the best of the dishes everyone liked is dinner), `fit_score` (0..1), `fits_all` and an optional `reason`. |
| `member_portions` | Each person's plate for each card: `kcal`, `protein_g`, `servings`, `fits`. Only that person can read their row. |
| `deck_members` | Progress the household can see: `swiped_count`, `finished_at`, `nudged_at`. Counts only, no verdicts. |
| `swipes` | `verdict` per person per card. Hidden from the partner until you've finished the deck too. A trigger (`on_swipe`) resolves the deck when everyone's done. |
| `meals` | What's planned or cooked per day (one per household per date). `listed_at`: when its ingredients went to the list; cleared when the dish changes. |
| `dinner_suggestions` | Another match someone eating suggests for a decided evening: `recipe_id`, `suggested_by`, `status`, `agreed[]`. One open per deck. Dinner changes once everyone else eating says yes; cooking, moving or removing the dinner cancels it. The grocery list isn't touched. |
| `taste_signals` | One person's choices beyond deck swipes, private to them: `starter` (taste quiz answer: yes / must / pass), `reason` (why a deck card was passed on: not tonight, too long, had recently, not for me) and `rating` (after a meal: loved / fine / not again / not eaten). One per recipe, deck card or meal (`key`); saving again replaces it. Read by `logic/profile.ts`. |
| `plan_days` | The usual week, per weekday (1 = Monday): `cook_at_home`, plus an optional pre-picked recipe. |
| `plan_dates` | This week: `cook_at_home` for one date, switched in This week (the calendar button on Ce soir). Wins over `plan_days`; `is_cook_day()` combines the two and drives the 17:30 prompt. |

### Groceries

| Table | What it holds |
| --- | --- |
| `products` | The real items behind list lines: `name_fr` (French first), `name_en`, `aliases[]` (other words and brands: *sopalin*, *pq*), `ingredient` (the catalogue ingredient it is, so recipe lines land on it), `default_aisle`. `household_id` null = the shared catalogue (catalogue ingredients plus everyday non-food items), with fixed ids from `seed.sql` so they are the same rows in every environment; otherwise an item a household created by typing it, with a random id. Shared items added later from the app also get a random id until they are written into `seed.sql`. |
| `grocery_items` | The shared list: `product_id`, `name` (the product's French name when added), `quantity`, `unit`, `aisle`, `store_id`, `recipe_id`, who added/checked it, `sort_key`. Cleared items keep a `cleared_at` and stay a year for usuals and "probably at home" hints. |
| `household_stores` | Stores like Picard. Each is a section of the list, ordered among the aisles (same `position` space as `household_aisle_order`). |
| `household_products` | Per household and product: remembered `aisle` or `store_id`, `add_count`, `last_added_at`, and `pinned` / `hidden` for "Frequently bought" (shown when pinned or added at least twice, unless hidden). |
| `household_staples` | Names the household always has at home. |
| `household_aisle_order` | The household's aisle order for their store. |

### Server-only tables

| Table | What it holds |
| --- | --- |
| `push_outbox` | Notifications waiting to be sent: `user_id`, `kind` (`prompt`, `reminder`, `deck_dealt`, `partner_finished`, `match`, `nudge`, `tiebreak`, `partner_joined`, `groceries_added`), `payload`, `sent_at`, `error`. Written by triggers and functions, sent by `push-dispatch`. |
| `ai_cache` | Cached link imports, so the same page is never fetched twice. |

### Functions the app calls (RPC)

| Function | What it does |
| --- | --- |
| `create_household(name, timezone)` | Creates the household and makes the caller its owner |
| `create_invite()`, `redeem_invite(code)` | Invites (`redeem_invite` returns null for a wrong or expired code) |
| `leave_household()`, `remove_member(user)` | Leaving, and the owner removing someone |
| `my_portion(recipe, eaters)` | The caller's plate and whether it fits their goals. No longer called: the app sizes plates itself (`shared/lib/portion.ts` `tableFor()`); kept, unchanged, for app versions released before, until it's dropped |
| `member_fits(deck)` | Per card, whether each person fits, without revealing their numbers |
| `deck_matches(deck)`, `pick_dinner(deck, recipe)`, `suggest_dinner(deck, recipe, replaces)`, `answer_dinner(suggestion, yes)`, `cancel_suggestion(suggestion)`, `tiebreak_options(deck)`, `close_deck(deck)`, `nudge(deck)` | The Tonight flow |
| `put_grocery_item(id, item)`, `create_household_product(id, name, aisle, unit, store)` | The list, with ids made on the phone so a retried save lands once. Items are `{product_id}` or `{name}` (any language or alias; unknown names become a household item). Every list change goes through the app's queue (`shared/lib/listQueue.ts`); adding a recipe adds to a line of the same item and unit (`mergeTarget()`). |
| `set_product_section(product, aisle, store)`, `add_store(name)` | Where a product goes for the household (remembered), a new store. |
| `is_catalog_admin()` | Whether the caller is in `app_admins`. |

`enqueue_due_prompts()`, `enqueue_grocery_pushes()`, `purge_expired_invites()` and `purge_old_grocery_items()` are run by `pg_cron`, not by the app.

### Security, live updates, storage and scheduled jobs

- **Row-level security** is on for every table. The rule of thumb: household data is readable by its members (policies compare with `my_household_id()`), personal data only by its owner, the catalogue and seed library by everyone signed in, the shared catalogue is written only by `app_admins`, and server tables by nobody but the functions.
- **On the phone**, the app keeps a copy of the shared catalogues (`ingredient_catalog`, shared `products` and shared tags) and of the household's grocery setup (own items, stores, aisle order, frequents) in local storage. Each launch it asks `catalog_version()` for a fingerprint of the shared catalogues and downloads one again only when it changed, e.g. after a `seed.sql` run. The household's copy is shown while the live one loads and is cleared on sign-out.
- **Realtime** is enabled for `grocery_items`, `household_products`, `household_stores`, `products`, `tag_catalog`, `decks`, `deck_members`, `tiebreak_picks`, `dinner_suggestions` and `meals`, so both phones update live.
- **Photos** live in a Cloudflare R2 bucket. `recipes.image_path` stores a key (`seed/…` for the catalogue, `u/<household>/…` for uploads), and the apps add the bucket's address (`shared/lib/photoUrl.ts`). Uploads go through the `photo-upload` function; deleting the last account of a household removes its photos.
- **pg_cron jobs**: `dineamite-prompts` (every 5 minutes, queues the evening prompt and reminder), `dineamite-grocery-pushes` (every minute, "<name> added N items"), `dineamite-push-dispatch` (every minute, only does anything when `push_outbox` has unsent rows), `dineamite-purge-invites` (nightly), `dineamite-purge-list-history` (weekly).

### Test accounts (going through onboarding again)

An account listed in `public.test_accounts` starts over every time it signs in: the households it made (if only test accounts are in them) are deleted with everything in them, it leaves any real household it joined, its goals, tastes and notifications go, and it lands on onboarding again with its first name kept. Nobody else's data is touched. A token refresh isn't a sign-in, so a session in progress is never reset. Sign out and sign in again ("J'ai déjà un compte") to start over.

Make an account a test account in **SQL Editor** (create it first by signing up in the app):

```sql
insert into public.test_accounts (user_id)
select id from auth.users where email = 'the-account@example.com';
```

Delete its row from `public.test_accounts` to make it an ordinary account again.

### Changing the schema

Never edit a migration that has already been applied. Add a new file named
`supabase/migrations/<YYYYMMDDHHMMSS>_<what>.sql`, run `npm run test:sql`
locally, then `npx supabase db push`.

---

## Reference: adding recipes

There are three ways, from easiest to most hands-on.

### 1. From the app (one household)

In the **Recipes** tab, tap **Add recipe**:

- **Link.** Paste a recipe link. `import-recipe` reads the page's schema.org recipe data (most big recipe sites publish it) and shows it for review, each ingredient already matched to an item: exact matches, likely ones flagged « à vérifier » (kept unless you change them), and new items, some with a « C'est … ? » guess you can accept in one tap. Pages without that data fall back to typing.
- **Type it.** Add ingredients the way you add to the groceries list: type `300 g blanc de poulet`, pick a suggestion or add it as a new item.

Either way, the app sends the item it picked for each line (`product_id`, or
`new_item` for a new household item), and the server works out the macros,
aisles and diet from the catalogue. The recipe belongs to your household only.

### 2. Into the seed library (every household, the recommended bulk route)

The seed library is the set of recipes with `household_id = null` that every
household sees. Its source of truth is `supabase/seed/recipes.json`; the SQL is
generated from it.

1. Add your recipes to `supabase/seed/recipes.json`, one object per recipe. The full field list, ingredient-line format, tags and image specs are in [recipe-template.md](recipe-template.md); collection rules are in [recipe-collection-guidelines.md](recipe-collection-guidelines.md). The short version:
   ```json
   {
     "title": "Chicken coconut rice bowl",
     "language": "en",
     "servings": 2,
     "prep_min": 10,
     "cook_min": 25,
     "source_type": "seed",
     "source_name": "My kitchen",
     "source_url": "https://example.com/chicken-coconut-rice-bowl",
     "image_url": "/recipe-photos/chicken-coconut-rice-bowl.webp",
     "cuisine": "thai",
     "tags": ["bowl", "asian", "thai"],
     "difficulty": "easy",
     "equipment": { "pots": 2, "oven": false, "special": [] },
     "ingredients": [
       { "text": "350 g chicken thigh, diced" },
       { "text": "400 ml coconut milk" },
       { "text": "100 g spinach" },
       { "text": "150 g rice" },
       { "text": "1 lime" },
       { "text": "olive oil" },
       { "text": "salt" }
     ],
     "steps": [
       "Cook the rice.",
       "Brown the chicken in a little oil, 5 min.",
       "Add the coconut milk and simmer 15 min, then stir in the spinach.",
       "Serve over the rice with lime wedges."
     ]
   }
   ```
   Give each seed recipe a unique `source_url`: it's how reloading the file skips recipes that are already in.
2. Optional photo: put a 4:3 WebP (900 × 675, under 200 KB) in `supabase/seed/recipe-photos/`, run `python3 scripts/make_thumbnails.py supabase/seed/recipe-photos`, then upload it to the bucket with `scripts/upload-photos.ts` (see [Recipe photos](#recipe-photos-cloudflare-r2)). That records its key in `supabase/seed/photos.json`; regenerating the SQL fails for a photo that isn't uploaded yet.
3. Regenerate the SQL. This needs a local Postgres (see [Local development](#local-development-and-tests)):
   ```bash
   npm run test:sql
   ```
   ```bash
   node scripts/build-seed-library.ts
   ```
   The script runs every line through the same parser and catalogue as the app, prints each recipe's macros, and **stops on any ingredient the catalogue doesn't know**. Add those first (next section).
4. Load the regenerated `supabase/seed_library.sql` into your project as in Step 3.4. Recipes already loaded are skipped; new ones are added.
5. Commit `recipes.json`, `seed_library.sql` and any photos. CI checks that `seed_library.sql` matches `recipes.json`.

To **change** a seed recipe that's already loaded, delete it in SQL first
(`delete from public.recipes where household_id is null and source_url = '…';`)
and reload: the loader only adds missing recipes. Deleting a seed recipe also
deletes the decks and swipes that used it; households' own copies stay.

### 3. Straight into the database with SQL

Use this for a quick one-off, for example a household recipe without going
through the app. Run it in **SQL Editor**, which bypasses row-level security.
Nothing is computed for you here, so you fill in everything the server would
normally work out:

- Each ingredient's `name` must be an exact `ingredient_catalog.name` (lowercase English), or it adds no macros, falls under the **Other** aisle and counts as vegetarian.
- `kcal_per_serving` and `protein_g_per_serving` are yours to work out. Without them the recipe can't say whether it fits anyone's goals.

```sql
-- household_id: null for the seed library, or a household's id
-- (select id, name from public.households;)
with r as (
  insert into public.recipes (household_id, title, source_type, source_url, source_name,
    image_path, servings, total_min, prep_min, cook_min, steps, tags, cuisine, language,
    kcal_per_serving, protein_g_per_serving, macros_estimated, difficulty, equipment)
  values (null, 'Chicken coconut rice bowl', 'seed', 'https://example.com/chicken-coconut-rice-bowl', 'My kitchen',
    null, 2, 35, 10, 25,
    '["Cook the rice.", "Brown the chicken in a little oil, 5 min.", "Add the coconut milk and simmer 15 min, then stir in the spinach.", "Serve over the rice with lime wedges."]'::jsonb,
    array['chicken', 'bowl', 'asian', 'thai'], 'thai', 'en',
    994, 43, true, 'easy', '{"pots": 2, "oven": false, "special": []}'::jsonb)
  returning id
)
insert into public.recipe_ingredients (recipe_id, position, name, quantity, unit, aisle, is_staple, raw_text)
select r.id, v.* from r, (values
  (0, 'chicken thigh', 350::real, 'g', 'meat_fish'::public.aisle, false, '350 g chicken thigh, diced'),
  (1, 'coconut milk', 400::real, 'ml', 'pantry'::public.aisle, false, '400 ml coconut milk'),
  (2, 'spinach', 100::real, 'g', 'produce'::public.aisle, false, '100 g spinach'),
  (3, 'rice', 150::real, 'g', 'pantry'::public.aisle, false, '150 g rice'),
  (4, 'lime', 1::real, 'piece', 'produce'::public.aisle, false, '1 lime'),
  (5, 'olive oil', null::real, null, 'pantry'::public.aisle, true, 'olive oil'),
  (6, 'salt', null::real, null, 'spices'::public.aisle, true, 'salt')
) as v(position, name, quantity, unit, aisle, is_staple, raw_text);
```

To look up the values you need for the macros and aisles:

```sql
select name, default_aisle, is_staple, kcal_100g, protein_100g, grams_per_unit, diet_class
from public.ingredient_catalog
where name in ('chicken thigh', 'coconut milk', 'spinach', 'rice', 'lime');
```

(For the example: 350 g × 177 + 400 ml × 197 + 100 g × 23 + 150 g × 360 + 60 g × 30, all ÷ 100, is about 1,990 kcal for the pot, so 994 per serving.)

If you add seed recipes this way, also add them to `recipes.json` so they
survive a rebuild.

---

## Reference: adding ingredients to the catalogue

Recipes can only be understood in terms of the catalogue, so add an ingredient
before using it. Add it to `supabase/seed.sql` (so it's part of the repository
and every new setup) and run the same statement on your project:

```sql
insert into public.ingredient_catalog
  (name, name_fr, name_it, aliases, default_aisle, is_staple, kcal_100g, protein_100g, grams_per_unit, diet_class, exotic)
values
  ('chorizo', 'chorizo', 'chorizo', '{chorizo sausage}', 'meat_fish', false, 455, 24, 60, 'meat', false)
on conflict (name) do nothing;
```

| Column | Rules |
| --- | --- |
| `name` | Lowercase English, the canonical name |
| `name_fr`, `name_it` | Names in French and Italian; ingredient lines in those languages match on them |
| `aliases` | Other spellings, any language, lowercase |
| `default_aisle` | One of the `aisle` values |
| `is_staple` | `true` for oil, salt, spices and the like: they go on the list unchecked and don't need amounts |
| `kcal_100g`, `protein_100g` | Per 100 g raw, edible weight |
| `grams_per_unit` | Grams in one piece, clove, can… Needed if recipes count it rather than weigh it |
| `diet_class` | `veg`, `fish` or `meat`. **This drives the diet filters**, so get it right. |
| `exotic` | `true` if most French supermarkets don't sell it. Drives the "Everyday ingredients" filter. |
| `seasons` | The seasons it's in season in France, from `spring`, `summer`, `autumn`, `winter`; null = all year. Set only for produce people think of as seasonal (asparagus, broad beans, peaches, pumpkin…), in the season block of `seed.sql`; peppers, courgettes, tomatoes and the like stay all year. A recipe's season comes from its own season tags first: see [recipe-classification.md](recipe-classification.md#season). |
| `fat_100g`, `carbs_100g`, `fiber_100g` | Per 100 g, like kcal. Without fat a recipe that's mostly this ingredient can't be called lean. |
| `traits` | What it says about a dish, for the classification: `protein:<group>`, `starch:<base>`, `sauce:<family>` (optionally `@<grams per serving>` when the default amount is wrong, e.g. `sauce:cream@60` for milk), `heat:<points per gram>` for chilli, `liquid`. Set them in the `update … set fat_100g …` block at the end of `seed.sql`. See [recipe-classification.md](recipe-classification.md). |

Re-running `seed.sql` also gives each new ingredient its grocery product
(`sync_products_from_catalog()`), taking over a shared product that already
has its name (so a new `green lentils` becomes the existing *Lentilles*).

To split an ingredient that covers two things you'd buy separately (vegetable
stock was once an alias of chicken stock), add the new row, remove its names
from the old one's `aliases` with an `update` (for databases seeded before),
point the seed lines at it in `recipes.json` and regenerate
`seed_library.sql`. Reloading `seed_library.sql` renames the lines of seed
recipes already loaded, and of households' copies, and refreshes their macros.

`supabase/reports/unmatched_ingredients.sql` lists the recipe lines (from
imported recipes) the catalogue doesn't know yet, most used first: the
candidates to add. Everyday items that aren't recipe
ingredients (shampoo, sopalin…) are rows in `products` with `household_id`
null and no `ingredient`; add them to a new migration.

---

## Local development and tests

```bash
cd mobile && npm install && npx expo start
```

That starts the app (press `w` for the browser, `i` or `a` for a simulator), talking to the Supabase project in `mobile/.env`. [mobile/README.md](../mobile/README.md) has the rest.

From the repository folder:

```bash
npm run test:logic
```
```bash
npm run test:sql
```

- `test:logic` runs the shared TypeScript logic tests (deck dealing, portions, ingredient parsing, groceries…) with Node 22.
- `test:sql` applies every migration plus both seed files to a throwaway local database called `dineamite_test`, then runs the SQL tests. It needs a local Postgres 16 and `psql`; set `PGHOST`, `PGUSER` and `PGPASSWORD` if yours isn't the default. It leaves `dineamite_test` behind for `build-seed-library.ts`.

GitHub Actions (`.github/workflows/ci.yml`) runs both, checks that `seed_library.sql` is up to date, and typechecks, lints and builds the app on every push to `main` and every pull request.

---

## If something goes wrong

| Symptom | Likely cause / fix |
| --- | --- |
| The app shows a blank page or "Invalid API key" | `mobile/.env` still has another project's values, or a typo. Fix it (Step 2), push, and run the **Deploy to Cloudflare Pages** workflow (Step 6). |
| "Account created, but email confirmation is still on" | Turn off **Confirm email** (Step 4). Then delete the half-created user in **Authentication → Users** and sign up again. |
| "Wrong email or password" | Check for a typo. Forgotten password: see the end of Step 4. |
| "Deal the deck" fails | Open **Edge Functions → deal-deck → Logs**. A missing key error means Step 5b is incomplete. `no_recipes` means the seed files weren't loaded (Step 3.4), or the filters are too strict. |
| Scheduled jobs are missing from **Cron** | `pg_cron`/`pg_net` weren't enabled when the platform migration ran. Enable them, then run the second `do $$ … $$;` block of `supabase/migrations/20261027000004_platform.sql` in **SQL Editor**. |
| No notifications | The app isn't installed to the home screen, notifications are off in **Us**, the Vault secrets are missing (Step 5d), or the VAPID key in `mobile/.env` differs from the one in the function secrets. Check **Edge Functions → push-dispatch → Logs** and the `push_outbox` table: its `error` column says why a send failed. |
| Link import says "no recipe data" | That site doesn't publish structured recipe data. Type the recipe in; the link is kept. |
| `build-seed-library.ts` stops on an ingredient | It isn't in the catalogue. Add it to `seed.sql` ([see above](#reference-adding-ingredients-to-the-catalogue)), re-run `npm run test:sql`, then the script. |
| The project stopped responding after a quiet week | It paused. Click **Restore project** in Supabase, then check the keep-alive workflow is enabled (Step 8). |
| Blank page after a deploy | Pull to refresh, or close and reopen the app, so the new version loads. |
