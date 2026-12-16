# Before real production

What's left to do before the app is open to many households, and why. Tick
items off here as they're done.

## Domain and photos

- [ ] **Buy a domain** (Cloudflare Registrar sells at cost) and add it to the Cloudflare account.
- [ ] **Serve the photo bucket from `img.<domain>`**: R2 → `dineamite-photos` → Settings → Custom Domains. Then:
  - set `EXPO_PUBLIC_PHOTOS_URL` to `https://img.<domain>`, in mobile/.env and in the EAS `production`
    environment (`eas env:set production --name EXPO_PUBLIC_PHOTOS_URL --value https://img.<domain>`; see
    "App settings in two places" at the end);
  - turn off the bucket's `r2.dev` address (Settings → Public Development URL). Cloudflare rate-limits it and
    doesn't cache it, so it's for development only. Until then, it's what serves the photos;
  - set the CORS rule's allowed origins to the app's addresses instead of `*`, if you want to keep other sites
    from using the photos.
  Nothing in the database changes: recipes store keys (`seed/…`, `u/…`), not addresses (shared/lib/photoUrl.ts).
- [ ] **Move the app to the domain** (`<domain>` or `app.<domain>`). Invite links open the app only on the
  domains the installed build lists, and that list is native, so in this order:
  1. Add the domain to the Pages project (Custom domains). The same `.well-known/` files then serve on both
     addresses, nothing to change in them.
  2. Add it to `LINK_DOMAINS` in `mobile/app.config.js`, keeping `dineamite.pages.dev`, and make a new
     build of each app (EAS Build, then TestFlight / the stores).
  3. Once most phones run that build: set `EXPO_PUBLIC_WEB_ORIGIN` to the new address, in mobile/.env and in
     the EAS `production` environment (`eas env:set production --name EXPO_PUBLIC_WEB_ORIGIN --value
     https://<new address>`), and send it with `eas update --channel production --environment production`.
     Changing only mobile/.env is not enough: see "App settings in two places" at the end. New invite links
     use the new domain from then on; links already sent on `pages.dev` keep opening the app. Also change `APP_HOST` (shared/lib/setup.ts), the
     fallback and the address shown to people. Phones still on an older build open new links in the browser,
     where the code still works.
  4. Supabase: Authentication → URL Configuration, the new Site URL and redirect URL.
  Installed home-screen apps (the web build) and Web Push subscriptions belong to an address: people who
  installed it from `dineamite.pages.dev` need to install it again from the new one, so do this before many
  people have. Keep `dineamite.pages.dev` up afterwards, for the links already sent.
- [ ] **Take the seed photos out of git** (`supabase/seed/recipe-photos`, 150 MB, most of the repository). They're
  in the bucket, and `supabase/seed/photos.json` records them. Keep the originals somewhere else (a second
  bucket, or a drive), so `scripts/upload-photos.ts` can read them, and stop checking for them in
  `build-seed-library.ts` (it already skips files that photos.json lists).
- [ ] **Photos of imported recipes**: a recipe imported from a website shows the site's own photo, loaded from
  that site (`image_path` is its URL). It can break or change at any time, and it's someone else's photo:
  decide whether to keep linking, or store a copy (check the rights first).
- [ ] **Clean up orphaned photos**: a photo replaced on a recipe, or a recipe deleted, leaves its file in the
  bucket (only a household's deletion removes its folder). A weekly job that deletes `u/` keys no recipe uses.
- [ ] **Delete the old Supabase bucket** (`recipe-photos`) once nothing points at it (it's empty today).

## Accounts and data

- [ ] **Supabase Pro plan**: the free plan pauses a project after a week without activity (keep-alive.yml
  works around it) and has no backups.
- [ ] **Backups**: daily database backups (Pro), and an R2 copy of the bucket, or versioning, if photos matter.
- [ ] **Apple and Google sign-in** (`PROVIDERS` in
  mobile/src/features/onboarding/auth.ts, with `detectSessionInUrl` for the web build).
- [ ] **Email**: sign-up sends no emails today. Set up an SMTP provider for password resets and confirmations.
- [ ] **Privacy policy and terms**: needed for the App Store and Play Store, and for GDPR.

## Apps

- [ ] **App Store and Play Store**: store listings, `eas build --profile production`, `eas submit`
  (mobile/README.md, Builds).
- [ ] **Push on real devices**: native push through Expo, Web Push on an installed home-screen app (iOS) and in
  Chrome (Android, desktop).
- [ ] **Error reporting** for the apps and the edge functions.

## Costs to watch

- Photos: R2 storage is ~$0.015 per GB-month after 10 GB; downloads are free.
- Supabase: database size, edge function calls (photo-upload, deal-deck), and egress on the Pro plan.
- EAS: builds and updates on the free plan's limits.

## App settings in two places

The app's `EXPO_PUBLIC_…` settings live in mobile/.env (what builds, the web deploy and local runs use) and
in the EAS `production` environment. `eas update --environment production` ignores mobile/.env and reads
only the EAS environment, so the two must hold the same values: change one, change the other
(`eas env:set production --name … --value …`; `eas env:list production` shows what EAS has). An update
published without them builds a bundle with no Supabase address, which crashes on launch: phones reject it
and stay on the version they had.
