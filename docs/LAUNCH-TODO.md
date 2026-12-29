# Launch to-do

Everything to get clean before Dineamite goes to real users. Written in December 2026 from a pass over the repo, and brought up to date on 17 December 2026 after the production-readiness audit ([AUDIT-2026-12-production.md](AUDIT-2026-12-production.md)) and its fixes, and on 18 December 2026 for push (§4). Tick items off as they land and add new ones as they come up.

**Legend:** 🔴 **Critical**: don't launch without it · 🟠 **Important**: before launch or right after · 🟡 Worth doing

What's left here is mostly what code can't do: accounts, consoles, secrets, store forms, legal, and a few product decisions (§11).

---

## 1. Supabase projects: production and staging

- [ ] 🔴 **A production project and a staging project, built together.** Today one project (`grvkstzctekisscvfroy`) holds test accounts, dev data and the dev scripts, and every EAS profile talks to it. When production is created:
  - create a **staging** project alongside it (the current one can become staging, or a fresh one);
  - give each EAS profile its own environment (`development` and `preview` → staging, `production` → production) with that project's public variables, instead of the committed `mobile/.env`;
  - list both in `backoffice/environments.json`: staging as `dev`, production as `prod`. The shell scripts and the back office then refuse production unless told otherwise (`ALLOW_NON_DEV=<ref>`, `scripts/lib/project.sh`);
  - point `mobile/.env` (what `scripts/dev-account.sh` and the other scripts read) at staging; they refuse anything not listed as dev;
  - set the repository variables `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` (keep-alive) to whichever project still needs it.
- [ ] 🔴 **Paid plan for production.** `.github/workflows/keep-alive.yml` exists because free projects pause after a week idle; paused = app down. Free projects also have no daily backups.
- [ ] 🔴 **Backups** on, point-in-time recovery if the budget allows. Do one test restore.
- [ ] 🟠 EU region for production (French users; simpler GDPR).
- [ ] 🟠 **Migrations and functions from CI only.** The workflow exists (`deploy-supabase.yml`: CI must have passed on `main`, then drift check, `db push`, the five functions). Add the secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`, and required reviewers on the `production` environment.
- [ ] 🟠 Run the dashboard's **Security Advisor** and **Performance Advisor** on production; fix what they flag.
- [ ] 🟠 API **Max Rows** stays at 1000 or more (`config.toml` pins 1000; the app and deal-deck page past it).
- [ ] 🟡 Squash the migrations into one baseline for the new project, with content imported separately (M6 in [archive/DB-AUDIT-2026-12.md](archive/DB-AUDIT-2026-12.md)).
- [ ] 🟠 **Take the seed photos out of git** (150 MB, most of the repository) once their originals are kept elsewhere (see [PRODUCTION.md](PRODUCTION.md)). Consider rewriting history before the repository is ever made public.

## 2. Database security

All tables have row-level security, no security-definer function is callable by `anon`, and new functions are no longer executable by PUBLIC by default. `function_privileges_test.sql` fails if that changes. Isolation tests cover every household RPC.

- [x] Security-definer functions revoked from `anon` / `public`; a guard test with an allowlist (adding an app RPC means adding it to that list).
- [x] Isolation test for every RPC.
- [x] Invite codes: 10 characters, 10 wrong tries an hour per person.
- [ ] 🔴 **`test_accounts` and `app_admins` in production.** A test account's household is wiped on every sign-in. Carry no dev rows over. `app_admins` gets nobody on a new database: add your real production user by hand.
- [ ] 🟠 Vault secrets `cron_secret` and `push_dispatch_url` set in production; `cron_secret` long and random. (Both set on the current project `grvkstzctekisscvfroy`, `cron_secret` 48 characters; do it again on the new production project.)
- [ ] 🟠 **Retention for swipes and taste signals** (the learning history). Sent pushes, AI cache, deck cards and portions, cron history and failed invite tries are purged already. Decide how long to keep swipes, or roll them up per person and recipe.
- [ ] 🟡 pgAudit or at least log monitoring on the database.
- [ ] 🟡 Turn on leaked-password protection and move `pg_net` out of `public` (dashboard steps).

## 3. Auth

Today sign-in is email + password with no emails sent (see [SETUP.md](SETUP.md)). That's fine for testing, not for launch.

- [ ] 🔴 **Redirect URLs.** `supabase/config.toml` has `site_url = "http://localhost:5173"` and only localhost redirects. In production: the real web domain, plus `dineamite://**` for the app.
- [ ] 🔴 **Custom email server** (Resend, Postmark, SES, …). Supabase's built-in email is limited to a few per hour and not meant for production.
- [ ] 🔴 **Email confirmation** turned on in Auth, with the app handling the confirmation link (web and `dineamite://`).
- [ ] 🔴 **Password reset.** Nothing in the app can recover an account today (`mobile/src/app/signin.tsx` only has `signInWithPassword` and `signUp`):
  - a "Forgot password?" link on sign-in calling `resetPasswordForEmail` with the app's redirect;
  - a screen that opens from the email link (deep link and web route), reads the recovery session and sets a new password;
  - the reset and confirmation email templates (below).
- [x] Changing the password asks for the current one first.
- [ ] 🟠 **Leaked-password protection** and a minimum password strength.
- [ ] 🟠 **CAPTCHA** (Turnstile or hCaptcha) on sign-up and sign-in; review Auth's rate limits.
- [ ] 🟠 Email templates (confirmation, reset, email change) in FR and EN, branded.
- [ ] 🟠 **Apple / Google sign-in:** `mobile/src/features/onboarding/auth.ts` has stubs. Shipping Google sign-in on iOS also requires Sign in with Apple (App Store guideline 4.8): both or neither.
- [ ] 🟡 Review token lifetime and session refresh; consider "sign out on all devices".

## 4. Push notifications (Firebase, APNs, Expo)

The server sends through **Expo's push service** (`supabase/functions/push-dispatch/expo.ts`), which needs FCM credentials for Android and APNs for iOS. iOS works (checked on 18 December 2026 on build 11: a test push reached an iPhone and Apple accepted it); Android isn't set up yet.

**Android (Firebase Cloud Messaging)**
- [ ] 🔴 Firebase project for production, with an Android app for package `app.dineamite`.
- [ ] 🔴 `google-services.json` downloaded and referenced in `mobile/app.json` (`"android": { "googleServicesFile": "./google-services.json" }`). Without it `getExpoPushTokenAsync` fails on Android builds. It holds only public identifiers: committing it is acceptable, or supply it as an EAS file variable.
- [ ] 🔴 **FCM V1 service account key** (Firebase console › Project settings › Service accounts), uploaded with `eas credentials` › Android › Push Notifications (FCM V1).
- [ ] 🟠 Lock that service account down: only the "Firebase Cloud Messaging API Admin" role, never in git. Restrict the Android API key in Google Cloud to the package name and SHA-1.

**iOS**
- [x] **APNs key (.p8)** on Expo (key `MNJJSNQ6XS`, team `JJS55ARG75`, since 15 December 2026); App ID `app.dineamite` has the Push capability. Store build 11 carries `aps-environment: production` (checked in its IPA).
- [x] App Group `group.app.dineamite` and the share extension's bundle ID `app.dineamite.share-extension` registered; EAS signs both (App Store profiles valid until December 2027).
- [ ] 🟠 **A phone that allowed notifications can stay unregistered without anyone knowing.** On 18 December 2026 an iPhone with notifications allowed had no row in `push_devices`: the registration retried at each launch (`refreshPushToken` in `_layout.tsx`) kept failing, and turning notifications off and on in the app fixed it. The failure now shows: `pushError()` in `lib/push.ts` keeps why the last registration failed (`token: …` or `save: …`), and Us › Notifications shows it with a tap to try again (EAS Update on the production channel, 28 December 2026). Still to do: find the cause once someone sees the message, and ask people who turned notifications on before then to turn them off and on.
- [x] **One notification arrived twice** on a phone with both the app and the home-screen web app subscribed. `push-dispatch` now skips a person's Web Push subscription from the same kind of phone as one of their native devices (`_shared/logic/pushTargets.ts`); computers' browsers still get it. Live since 28 December 2026 (`push-dispatch` version 25 on `grvkstzctekisscvfroy`).

**Expo and the server**
- [ ] 🟠 **Enhanced Push Security** on for the Expo project, access token set as the `EXPO_ACCESS_TOKEN` function secret. Without it anyone holding a push token can notify that device. Still off as of 18 December 2026. Set the secret first, then turn the setting on: the setting without the secret stops every native push.
- [x] Expo push receipts are read (dead devices removed); transient failures are retried.
- [ ] 🟠 `VAPID_SUBJECT` set to a real `mailto:` (without it Web Push is skipped). **New VAPID key pair** for production.
- [ ] 🟠 All function secrets set in production: `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SECRET_KEY`, `PUBLISHABLE_KEY`, `EXPO_ACCESS_TOKEN`, `ALLOWED_ORIGINS`, the R2 keys. On the current project (18 December 2026) all are set except `EXPO_ACCESS_TOKEN` and `ALLOWED_ORIGINS`; without `ALLOWED_ORIGINS` the functions also accept the localhost dev origins. `ANTHROPIC_API_KEY` and `AI_IMPORT_ENABLED` only when AI import is turned back on (§5).
- [ ] 🟠 Test on real devices: app closed, app in background, permission revoked, reinstall (stale token), two phones on one account, a tap opening the right screen. Done so far: one test push to an iPhone (build 11), delivered.
- [ ] 🟡 Remove the test row in `push_subscriptions` (endpoint on `push.example.invalid`, 14 December 2026): every dispatch tries it.
- [ ] 🟡 Android notification channels per kind (e.g. groceries separate from meal prompts) so people can mute one.
- [ ] 🟡 `claim_push_device` hands a token to whoever registers it last. Fine while tokens stay on the device; revisit if that changes.

## 5. Edge functions

- [x] Every function checks its caller; SSRF closed (each redirect checked, private and reserved ranges, IPv6, DNS); body caps; CORS limited to `ALLOWED_ORIGINS`.
- [ ] 🔴 **After the first production deploy, import one website recipe.** `import-recipe` refuses to fetch when it can't resolve a name (`dns_unavailable`). If hosted Supabase doesn't allow `Deno.resolveDns`, every link import fails. Then decide: an egress proxy, or `IMPORT_ALLOW_UNCHECKED_DNS=true` (reopens a path to internal addresses).
- [ ] 🟠 **AI import is switched off** (`AI_IMPORT_ENABLED` unset). Before turning it on: a monthly spend limit and alerts in the Anthropic console, `ANTHROPIC_API_KEY`, then `AI_IMPORT_ENABLED=true` (optional `AI_IMPORT_DAILY_LIMIT`, default 20 per person a day). It uses a small model and caches by post.
- [ ] 🟠 **Orphaned photos sweeper**: a recipe deleted or a photo replaced leaves its file in R2 (only account deletion removes a household's folder). A scheduled job that deletes `u/` keys no recipe uses and that are older than a day (`listKeys` in `_shared/r2.ts` is ready for it). Uploads are capped at 50 per household a day.
- [ ] 🟡 Reclassify recipes in a scheduled job after catalogue changes rather than on users' deals (a deal now reclassifies at most 200).
- [ ] 🟡 Structured logs and an alert on 5xx rates (log drains, or Sentry for Deno).

## 6. Secrets and repository hygiene

- [x] Git history scanned (every branch): no secret, only the public publishable and VAPID keys.
- [x] Claude Code no longer has pre-approved SQL on the live project; shell scripts refuse non-dev projects.
- [ ] 🟠 Separate keys per environment (staging / production), see §1.
- [ ] 🟠 GitHub secret scanning, push protection and Dependabot on; `main` protected (PR review, CI passing).
- [ ] 🟡 Pin GitHub Actions to commit SHAs (they're on version tags, with `permissions: contents: read` and timeouts).

## 7. Mobile release (EAS and the stores)

- [ ] 🔴 `mobile/eas.json` production profile with `"environment": "production"` and production Supabase variables; check end to end that a production build talks to the production project (§1).
- [ ] 🔴 **New native builds before the next OTA update.** `expo-secure-store` (the phone session now lives in the Keychain / Keystore) is a native module, so older binaries can't take this JavaScript. Check on a signed-in phone that the update keeps you signed in.
- [ ] 🔴 **Invite codes went from 6 to 10 characters**: ship the database migration and the app together. An older app can't type a new code for the two days old codes live.
- [ ] 🔴 **Account deletion:** `delete-account` exists. Google Play also needs a **web URL** where people can ask for deletion.
- [ ] 🔴 **Privacy disclosures:** privacy policy URL, App Store privacy labels, Play Data Safety form, iOS privacy manifest (`PrivacyInfo.xcprivacy` and the required-reason APIs the SDKs use; Expo covers most, but check).
- [ ] 🔴 **App Review demo account** in production (a test account that resets on sign-in fits well).
- [ ] 🟠 **EAS Update** configured (`runtimeVersion` policy, channels) to fix JavaScript bugs without a store release.
- [ ] 🟠 **Crash reporting.** Screens now fall back to a retry screen (`ErrorBoundary`), but nothing reports the error. Sentry, or `expo-observe` since the app is on EAS; hook it into `mobile/src/components/ErrorScreen.tsx`.
- [x] **Universal links / app links** on `dineamite.pages.dev`.
- [ ] 🟠 **Android on the Play Store:** add Play Console's *app signing key* SHA-256 to `mobile/public/.well-known/assetlinks.json`, next to the EAS key already listed, or App Links stop opening the Play Store version.
- [ ] 🟠 Store listings in FR and EN: screenshots, description, keywords, age rating, support URL.
- [ ] 🟡 Internal testing first (TestFlight, Play internal track), then a closed beta.

## 8. Web (Cloudflare Pages)

- [x] Security headers (CSP, HSTS, frame-ancestors, nosniff, Referrer-Policy, Permissions-Policy), written into `_headers` by the web build.
- [ ] 🟠 **Check the CSP on the deployed site**: sign in, swipe, groceries live, a photo upload, a recipe photo from another site, Web Push. The browser console lists anything blocked.
- [ ] 🟠 **Custom domain** instead of `dineamite.pages.dev`, for email links and branding. Steps in [PRODUCTION.md](PRODUCTION.md), "Move the app to the domain"; add the domain to `ALLOWED_ORIGINS`.

## 9. Legal and GDPR

- [ ] 🔴 **Allergies, goals and macros are likely health data** (special category, GDPR Article 9): explicit consent during onboarding, a lawful basis, a stated retention period.
- [ ] 🔴 Privacy policy and terms of service published. Data processing agreements with Supabase, Expo, Anthropic and Cloudflare (mostly click-through), listed as sub-processors.
- [ ] 🔴 **Price checks in the privacy policy and terms.** A price check's shelf-tag photo, price, store and date are published on Open Prices under Dineamite's Open Food Facts account: the photo under CC BY-SA, the price under ODbL ([terms](https://world.openfoodfacts.org/terms-of-use)). The app says so at the camera and when sending; the policy and terms must say it too. List Open Food Facts as a recipient, and state that Dineamite keeps no copy of the photo, and that the location is used only to find nearby stores and isn't stored. See [PRICES.md](PRICES.md).
- [ ] 🟠 **Data export** for each person (right of access and portability), not only account deletion.
- [ ] 🟠 **Instagram / TikTok import:** scraping their pages goes against their terms and can break or get blocked. Keep imported content per household, never republish it. Check the rights to recipe photos.
- [ ] 🟠 `supabase/personal/` holds one real household's shopping list: move it out of the repository before it's shared further.

## 10. Operations and monitoring

- [x] Deploys (web and Supabase) only run once CI passed on `main`'s latest commit.
- [ ] 🟠 Watch `pg_cron`: failures in `cron.job_run_details`, and an alert when `push_outbox` items pile up unsent or with errors.
- [ ] 🟠 Uptime checks on the API and edge functions; billing alerts for Supabase, Anthropic and EAS.
- [ ] 🟠 Short **incident runbook**: rotate keys, restore a backup, turn off AI import (unset `AI_IMPORT_ENABLED`), pause push.
- [ ] 🟡 Load-test the deck / swipe paths and grocery real-time sync with a few hundred simulated households. Measure deal-deck's CPU for a household with months of history.

## 11. Product decisions and work before growth

- [ ] 🟠 **Multi-household: finish it or take it out.** The schema supports several households per person (`current_household_id`, `set_current_household`), but nothing in the app switches, and creating or joining a second one is refused. Either build the switcher, or restore one household per person with its unique index.
- [ ] 🟡 Tonight in one request (`tonight_view(date)` RPC, and a batched `my_portions`) instead of ~5 rounds of queries.
- [ ] 🟡 Keep the recipe library on the device, versioned like the catalogues, and fetch only what changed (it already loads a slim row, once per session, shared by every screen).
- [ ] 🟡 Meals and grocery lines can still be written directly (RLS allows it) rather than only through `plan_meal` / `put_grocery_item`; route every write through the RPCs, then narrow the policies.
- [ ] 🟡 `settings`: any member, not only the owner, can change the household's region, market, time zone and deck defaults. Decide whether that's the rule.

---

## Suggested order

1. Production and staging projects on a paid plan, with backups and per-environment EAS variables (§1).
2. Redirect URLs, email server, confirmation and password reset (§3).
3. FCM (`google-services.json`, V1 key in EAS) and the APNs key (§4).
4. New native builds; ship the invite and session changes together (§7).
5. Clean `test_accounts` and `app_admins` in production (§2); import a recipe to check DNS (§5).
6. GDPR consent for health data, privacy policy (§9).
7. Store requirements: deletion URL, privacy labels, demo account (§7).
8. Crash reporting, monitoring and the runbook (§7, §10).
