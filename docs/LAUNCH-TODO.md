# Launch to-do

Everything to get clean before Dineamite goes to real users. Written in December 2026 from a pass over the repo; tick items off as they land and add new ones as they come up.

**Legend:** 🔴 **Critical**: don't launch without it · 🟠 **Important**: before launch or right after · 🟡 Worth doing

Items marked *(check)* are suspicions from a read of the code, not confirmed problems: look first, then fix or strike out.

---

## 1. Supabase project and infrastructure

- [ ] 🔴 **Separate production project.** Today one project (`grvkstzctekisscvfroy`) holds test accounts, dev data and the dev scripts. Keep it as staging; apply all migrations to a fresh production project.
- [ ] 🔴 **Paid plan for production.** `.github/workflows/keep-alive.yml` exists because free projects pause after a week idle; paused = app down. Free projects also have no daily backups.
- [ ] 🔴 **Backups** on, point-in-time recovery if the budget allows. Do one test restore.
- [ ] 🟠 EU region for production (French users; simpler GDPR).
- [ ] 🟠 Migrations reach production from CI (`supabase db push`, triggered by hand like `deploy.yml`), never from a laptop.
- [ ] 🟠 Run the dashboard's **Security Advisor** and **Performance Advisor** on production; fix what they flag.
- [ ] 🟡 Squash the migrations into one baseline for the new project (L11 in [AUDIT-2026-10.md](AUDIT-2026-10.md)).
- [ ] 🟠 **Seed recipe photos in Supabase Storage, not only in the web bundle.** Today the 1248 photos and their thumbnails (`supabase/seed/recipe-photos/`, about 165 MB) ship with the web app, and the mobile app loads them from the web address (`EXPO_PUBLIC_WEB_ORIGIN`), so a new photo needs a web deploy before any phone sees it. Upload them to the public `recipe-photos` bucket under the same names (one-year cache header), keep `image_path` as `/recipe-photos/<name>.webp` and resolve it to the bucket's public URL in `photoUrl` (web and mobile); load photos with `seed_library.sql`. Then drop them from the web bundle. Mind the egress: the free plan's 5 GB a month is about 50,000 full photos (Pro, or Cloudflare R2 with free egress, beyond that).

## 2. Database security

Starting point is good: all 43 tables have row-level security on, most `security definer` functions set `search_path`, internal functions are revoked from `anon`.

- [ ] 🔴 **Revoke the remaining `security definer` functions from `anon` / `public`.** Postgres lets everyone run a new function by default, and these are never revoked, so the publishable key alone can call them: `add_grocery_items`, `add_store`, `catalog_version`, `choose_match`, `clear_checked_items`, `clear_recipe_classification`, `close_deck`, `copy_recipe`, `create_household`, `create_household_product`, `create_invite`, `deck_matches`, `is_catalog_admin`, `is_member`, `is_owner`, `leave_household`, `member_fits`, `my_household_id`, `my_portion`, `narrow_staples`, `nudge`, `on_grocery_item_added`, `on_swipe`, `on_tiebreak_pick`, `plate_value`, `population_answers`, `preview_invite`, `product_keys`, `put_grocery_item`, `recipe_ingredient_product`, `record_list_choices`, `redeem_invite`, `remove_member`, `set_frequent`, `set_product_section`, `shares_household`, `starter_staples`, `tiebreak_options`. Many likely check `auth.uid()` inside, but that is a single check between strangers and the data. One migration: revoke from `anon, public`, grant `authenticated` only where the app calls it.
- [ ] 🔴 **Guard test:** a SQL test that fails when any `security definer` function in `public` can be run by `anon`, so new ones can't slip through.
- [ ] 🔴 **Isolation test for every RPC.** Extend `supabase/tests/households_isolation_test.sql`: a member of household A cannot read or change household B by passing B's IDs (`remove_member`, `nudge`, `close_deck`, `choose_match`, `copy_recipe`, `put_grocery_item`, …).
- [ ] 🔴 **`test_accounts` and `app_admins` in production.** A test account's household is wiped on every sign-in. Carry no dev rows over; check which migration seeds `app_admins` and make sure only your real production user ID ends up there.
- [ ] 🟠 **Invite codes:** `preview_invite` / `redeem_invite` can be called repeatedly to guess codes. Check the length of `random_invite_code()` codes; add an attempts limit per user per hour, or longer codes.
- [ ] 🟠 **Storage:** `recipe-photos` is public, so confirm only admins / the server can write to it and nothing private lands there. `recipe-images` (private, policy by household folder) has no `file_size_limit` or `allowed_mime_types`: add both.
- [ ] 🟠 Vault secrets `cron_secret` and `push_dispatch_url` set in production; `cron_secret` long and random.
- [ ] 🟠 Retention for tables that grow without bound: `ai_cache`, `push_outbox`, `taste_signals`, `grocery_presence` (some already have purge jobs).
- [ ] 🟡 Indexes on the columns the row-level security rules filter by (`household_id`, `user_id`); the Performance Advisor lists the missing ones.
- [ ] 🟡 pgAudit or at least log monitoring on the database.

## 3. Auth

Today sign-in is email + password with no emails sent (see [SETUP.md](SETUP.md)). That's fine for testing, not for launch.

- [ ] 🔴 **Redirect URLs.** `supabase/config.toml` has `site_url = "http://localhost:5173"` and only localhost redirects. In production: the real web domain, plus `dineamite://**` for the app.
- [ ] 🔴 **Custom email server** (Resend, Postmark, SES, …). Supabase's built-in email is limited to a few per hour and not meant for production.
- [ ] 🔴 **Email confirmation** on, and a **password-reset flow** in the app (`mobile/src/app/signin.tsx` only has `signInWithPassword` and `signUp`).
- [ ] 🟠 **Leaked-password protection** and a minimum password strength.
- [ ] 🟠 **CAPTCHA** (Turnstile or hCaptcha) on sign-up and sign-in; review Auth's rate limits.
- [ ] 🟠 Email templates (confirmation, reset, email change) in FR and EN, branded.
- [ ] 🟠 **Apple / Google sign-in:** `mobile/src/features/onboarding/auth.ts` has stubs. Shipping Google sign-in on iOS also requires Sign in with Apple (App Store guideline 4.8): both or neither.
- [ ] 🟡 Review token lifetime and session refresh; consider "sign out on all devices".

## 4. Push notifications (Firebase, APNs, Expo)

The server sends through **Expo's push service** (`supabase/functions/push-dispatch/expo.ts`), which needs FCM credentials for Android and APNs for iOS. Neither appears to be set up in the repo yet.

**Android (Firebase Cloud Messaging)**
- [ ] 🔴 Firebase project for production, with an Android app for package `app.dineamite`.
- [ ] 🔴 `google-services.json` downloaded and referenced in `mobile/app.json` (`"android": { "googleServicesFile": "./google-services.json" }`). Without it `getExpoPushTokenAsync` fails on Android builds. It holds only public identifiers: committing it is acceptable, or supply it as an EAS file variable.
- [ ] 🔴 **FCM V1 service account key** (Firebase console › Project settings › Service accounts), uploaded with `eas credentials` › Android › Push Notifications (FCM V1). The legacy server key no longer works.
- [ ] 🟠 Lock that service account down: only the "Firebase Cloud Messaging API Admin" role, never in git (add a pattern to `.gitignore`). Restrict the Android API key in Google Cloud to the package name and SHA-1.

**iOS**
- [ ] 🔴 **APNs key (.p8)** created in the Apple Developer account and uploaded with `eas credentials` (or let EAS create it). App ID `app.dineamite` has the Push capability.
- [ ] 🔴 App Group `group.app.dineamite` and the share extension's bundle ID `app.dineamite.share-extension` registered; EAS needs both to sign.

**Expo and the server**
- [ ] 🟠 **Enhanced Push Security** on for the Expo project, access token set as the `EXPO_ACCESS_TOKEN` function secret. Without it anyone holding a push token can notify that device.
- [ ] 🟠 **Read Expo push receipts.** `sendExpo` reads only the immediate tickets; `DeviceNotRegistered` and credential errors usually arrive later in receipts (`/--/api/v2/push/getReceipts`, ~15 minutes on). Store the ticket IDs and check them in a second job, or dead tokens pile up and credential failures go unseen.
- [ ] 🟠 `VAPID_SUBJECT` set to a real `mailto:` (the code falls back to `mailto:admin@example.com`). **New VAPID key pair** for production (the current public key is in `mobile/.env`).
- [ ] 🟠 All function secrets set in production: `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SECRET_KEY`, `PUBLISHABLE_KEY`, `EXPO_ACCESS_TOKEN`, `ANTHROPIC_API_KEY`.
- [ ] 🟠 Test on real devices: app closed, app in background, permission revoked, reinstall (stale token), two phones on one account, a tap opening the right screen.
- [ ] 🟡 Android notification channels per kind (e.g. groceries separate from meal prompts) so people can mute one.

## 5. Edge functions

All four run with `verify_jwt = false` and check callers themselves.

- [ ] 🔴 **`import-recipe` authenticates the caller** *(check)*. `deal-deck` uses `requireMember`, `delete-account` calls `getUser`, `push-dispatch` checks `CRON_SECRET`. If `import-recipe` doesn't, anyone can run the scraping and the Anthropic bill.
- [ ] 🔴 **Cap AI costs on `import-recipe`:** imports per user / household per day, a monthly spend limit and alerts in the Anthropic console. It calls `claude-opus-5-5` on every fallback: check whether a smaller model is good enough.
- [ ] 🟠 **SSRF:** `isPublicHttpUrl` checks only the first URL, then `fetch` follows redirects, so a public URL can bounce to `169.254.169.254` or another internal address. Use `redirect: 'manual'` and check each hop; also block `0.0.0.0`, `100.64.0.0/10` and IPv6 literals; cap the size while streaming rather than after `res.text()`.
- [ ] 🟠 CORS from `*` to the web origin (`supabase/functions/_shared/http.ts`).
- [ ] 🟡 Structured logs and an alert on 5xx rates (log drains, or Sentry for Deno).

## 6. Secrets and repository hygiene

- [ ] 🔴 **Scan git history** (`gitleaks detect` or `trufflehog git file://.`) and rotate anything found. Publishable keys in `mobile/.env` and `keep-alive.yml` are fine; `sb_secret_…`, `service_role` JWTs, `.p8` files and FCM JSON keys are not.
- [ ] 🟠 Separate keys per environment (staging / production). Production public config in EAS environment variables for the `production` profile, not the committed `.env`.
- [ ] 🟠 GitHub secret scanning, push protection and Dependabot on; `main` protected (PR review, CI passing).
- [ ] 🟡 Pin GitHub Actions to commit SHAs.

## 7. Mobile release (EAS and the stores)

- [ ] 🔴 `mobile/eas.json` production profile with `"environment": "production"` and production Supabase variables; check end to end that a production build talks to the production project.
- [ ] 🔴 **Account deletion:** `delete-account` exists. Google Play also needs a **web URL** where people can ask for deletion.
- [ ] 🔴 **Privacy disclosures:** privacy policy URL, App Store privacy labels, Play Data Safety form, iOS privacy manifest (`PrivacyInfo.xcprivacy` and the required-reason APIs the SDKs use; Expo covers most, but check).
- [ ] 🔴 **App Review demo account** in production (a test account that resets on sign-in fits well).
- [ ] 🟠 **EAS Update** configured (`runtimeVersion` policy, channels) to fix JavaScript bugs without a store release.
- [ ] 🟠 Crash and error reporting: none today. Sentry, or `expo-observe` since the app is on EAS.
- [x] **Universal links / app links** on `dineamite.pages.dev`: invite links (`/join/CODE`) open the app from the first build made after Dec 15, 2026 (`LINK_DOMAINS` in `mobile/app.config.js`, files in `mobile/public/.well-known/`).
- [ ] 🟠 **Android on the Play Store:** Google re-signs the app there. Add Play Console's *app signing key* SHA-256 (Setup → App signing) to `mobile/public/.well-known/assetlinks.json`, next to the EAS key already listed, or App Links stop opening the Play Store version.
- [ ] 🟠 Store listings in FR and EN: screenshots, description, keywords, age rating, support URL.
- [ ] 🟡 Internal testing first (TestFlight, Play internal track), then a closed beta.

## 8. Web (Cloudflare Pages)

- [ ] 🟠 Security headers in `mobile/public/_headers`: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`.
- [ ] 🟠 **Custom domain** instead of `dineamite.pages.dev`, for email links and branding. Steps in [PRODUCTION.md](PRODUCTION.md), "Move the app to the domain".
- [ ] 🟡 Check the service worker's update path (`sw.js` is already `no-cache`).

## 9. Legal and GDPR

- [ ] 🔴 **Allergies, goals and macros are likely health data** (special category, GDPR Article 9): explicit consent during onboarding, a lawful basis, a stated retention period.
- [ ] 🔴 Privacy policy and terms of service published. Data processing agreements with Supabase, Expo, Anthropic and Cloudflare (mostly click-through), listed as sub-processors.
- [ ] 🟠 **Data export** for each person (right of access and portability), not only account deletion.
- [ ] 🟠 **Instagram / TikTok import:** scraping their pages goes against their terms and can break or get blocked. Keep imported content per household, never republish it. Check the rights to recipe photos served from `recipe-photos`.

## 10. Operations and monitoring

- [ ] 🟠 Watch `pg_cron`: failures in `cron.job_run_details`, and an alert when `push_outbox` items pile up unsent or with errors.
- [ ] 🟠 Uptime checks on the API and edge functions; billing alerts for Supabase, Anthropic and EAS.
- [ ] 🟠 Short **incident runbook**: rotate keys, restore a backup, turn off AI import, pause push.
- [ ] 🟡 Load-test the deck / swipe paths and grocery real-time sync with a few hundred simulated households.

---

## Suggested order

1. Production project on a paid plan, with backups (§1).
2. Revoke the functions from `anon`, guard test, RPC isolation tests (§2).
3. Redirect URLs, email server, confirmation and password reset (§3).
4. FCM (`google-services.json`, V1 key in EAS) and the APNs key (§4).
5. Auth on `import-recipe` and an AI spending cap (§5).
6. Secret scan of git history (§6).
7. Production variables in EAS (§7).
8. Clean `test_accounts` and `app_admins` in production (§2).
9. GDPR consent for health data, privacy policy (§9).
10. Store requirements: deletion URL, privacy labels, demo account (§7).
