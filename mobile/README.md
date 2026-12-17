# DINEAMITE for iOS and Android

The app: Expo (SDK 58) with Expo Router, for iOS, Android and the web (the web export is what Cloudflare Pages serves, see "On the web" below).

## Shared code

Code that isn't tied to React Native lives outside `mobile/`, and Metro bundles it from where it is:

| What | Alias | Where |
| --- | --- | --- |
| Deck, portions, products, groceries, classification, quiz… (also used by the edge functions) | `@logic/*` | `supabase/functions/_shared/logic` |
| Translations (`en.ts` is the source of truth, `fr.ts` must match) and the i18n core | `@shared/i18n/*` | `shared/i18n` |
| Platform-free libs: types, products, portion, plan, eaters, diet, tags, listQueue, units, facets, classes, dates, recipeText, invite, pantry, cache, deck options | `@shared/lib/*` | `shared/lib` |
| Screen logic (router, toasts, haptics and photos passed in): Ce soir (`tonight.ts`: `useTonight`), the deck's order and save/undo queue (`swipeQueue.ts`), card details and badges (`deckData.ts`), the taste quiz (`quizPool.ts`), the grocery list (`groceryList.ts`), recipe import (`recipeImport.ts`), the recipe page's data (`recipeView.ts`), the week strip's types (`weekStrip.ts`) | `@shared/lib/*` | `shared/lib` |
| Shared infrastructure behind `@platform/*`: data hooks (`live.ts`: `useLive`, one shared load, channel and copy per query key; `useSave`, catalogue), the session (`sessionCore.tsx`, `sessionContext.ts`), the onboarding gate (`gate.ts`), `callFunction`/`must`/`selectAll` (`api.ts`; `selectAll` pages past PostgREST's 1,000-row limit), safe storage (`storage.ts`), text helpers (`text.ts`) | `@shared/lib/*` | `shared/lib` |
| Icon artwork, deck and onboarding art, the app's name | `@shared/iconPaths.ts`, `@shared/assets/*`, `@shared/brand.ts` | `shared/` |
| Design tokens | `@design/*` | `design/tokens.json`, `design/tokens.app.json` |

The shared libs take five things from the platform through `@platform/*` (`metro.config.js`, `tsconfig.json`):

| Module | Where |
| --- | --- |
| `@platform/supabase` | `src/platform/supabase.ts` (the session in the phone's secure storage, chunked: `authStorage.ts`; localStorage on the web) |
| `@platform/hooks` | `src/platform/hooks.ts` (re-exports `live.ts`; its own toast and keep-awake) |
| `@platform/session` | `src/platform/session.tsx` (wraps `sessionCore.tsx`: dev sign-in, colours, push off on sign-out) |
| `@platform/i18n` | `src/platform/i18n.tsx` (phone language, expo-localization) |
| `@platform/env` | `src/platform/env.ts` (online state via expo-network, foreground via AppState) |

Keep `shared/` free of browser and React Native APIs: platform things come in through `@platform/*`. Every package resolves from `mobile/node_modules`, so a shared file never picks up another copy of React.

The theme (`src/theme`) reads the token files directly, so a new `design/tokens.json` restyles the app.

## Layout

```
src/app/            routes (Expo Router): (tabs)/ Ce soir, Recipes, Groceries, Us; deck/[id] swipes inside the tabs;
                    welcome, signin, join, onboarding/*, recipes/[id], recipes/new, us/*
src/features/       screens' parts by area: tonight, recipes, groceries, onboarding, us
src/components/     UI kit, Icon, toast and confirmation sheets
src/platform/       the @platform/* modules
src/lib/            gate.ts (re-exports the shared onboarding gate), push.ts (native push),
                    share.ts (a recipe shared from another app)
                    (the root layout also closes screens with Stack.Protected: signed in → member → onboarded)
src/theme/          tokens → colours (light/dark), spacing, radii, type, shadows
web/sw.ts          the web build's service worker
public/             the web build's static files: index.html, favicon.svg, icons/, _headers (caching and the
                    security headers; scripts/web-pwa.mjs fills the CSP's origins in from .env)
scripts/gen-icons.mjs  app and web icons from public/favicon.svg (npm run icons)
```

## Running it

```bash
cd mobile && npm install
npx expo start          # then press i (iOS simulator), a (Android) or scan the QR code with Expo Go
```

`mobile/.env` has the project's public URL and publishable key. It also sets `EXPO_PUBLIC_WEB_ORIGIN`, the web address (invite links, and old `/recipe-photos/…` paths). To open the app already signed in while developing, run `scripts/dev-account.sh`: it writes the dev account to `mobile/.env.development.local` (git ignores it):

```
DEV_EMAIL=...
DEV_PASSWORD=...
```

Not `EXPO_PUBLIC_` variables, which would be inlined into any bundle: `app.config.js` hands them to the app (`extra.devAccount`) only outside production builds, and the app reads them only in development.

Expo Go runs everything except push notifications and sharing a recipe to the app from another app. Those two need a development build (below).

Checks (CI runs them too):

```bash
npm run typecheck
npx expo lint
npx expo export --platform android --platform ios --output-dir /tmp/mobile-export   # Metro resolves every shared import
npm run export:web
```

## On your iPhone with a free Apple ID (a Mac with Xcode)

Without the Apple Developer account, Xcode can still install the app on your own iPhone:

1. Install Xcode from the Mac App Store, open it once, and sign in with your Apple ID (Xcode → Settings → Accounts).
2. Plug in the iPhone, unlock it and tap "Trust". On the iPhone, turn on Settings → Privacy & Security → Developer Mode (it restarts).
3. `cd mobile && npm install && npm run ios:free`, and pick the iPhone when asked. If Xcode reports a signing error, open `ios/DineamiteDev.xcworkspace`, select the DineamiteDev target → Signing & Capabilities → Team: your name (Personal Team), then run the command again.
4. The first time, the iPhone won't open it: Settings → General → VPN & Device Management → trust your Apple ID.

`app.config.js` builds this as "Dineamite Dev" (`app.dineamite.dev`), without push notifications and without the share extension, which a free Apple ID can't sign. Apple makes it stop opening after 7 days; run `npm run ios:free` again to renew it. It loads its JavaScript from your Mac while `npx expo start` runs, so the Mac and the iPhone need the same Wi-Fi.

## On the web

The same app builds for the browser: Cloudflare Pages runs `npm run export:web` and serves `dist/` (docs/SETUP.md, Step 6). Preview URLs (`*.expo.app`) can also go to EAS Hosting, never `--prod`:

```bash
EXPO_TOKEN=proxy-injected npm run deploy:web-preview   # in a cloud session; locally, after `eas login`, just npm run deploy:web-preview
```

`export:web` runs two scripts after the export:
- `scripts/fix-web-chunks.mjs`: EAS Hosting doesn't serve the dynamic routes' chunks (`[id]-….js`) under the `%5Bid%5D` spelling that browsers request, so they're renamed without brackets;
- `scripts/web-pwa.mjs`: makes it an installable PWA that works offline. It writes `manifest.webmanifest` (with the Android share target into `/recipes/new`) and bundles the service worker `web/sw.ts` with every exported file to precache. The icons and favicon come from `public/`, which the export copies as they are. `public/index.html` is the page (Expo's template, plus the manifest and home-screen tags); `src/lib/serviceWorker.web.ts` registers the worker, and a new version reloads the app only while it's in the background.

What else differs on the web, through files with a `.web.ts(x)` twin that Metro picks for the web build (import them without the extension):
- Push: `src/lib/push.web.ts` is Web Push (the same functions as `push.ts`), storing the browser's subscription in `push_subscriptions` for `push-dispatch`. It needs `EXPO_PUBLIC_VAPID_PUBLIC_KEY` in `.env`. Blocked in the browser, Us and Notifications say so with a "How to fix" sheet (`src/features/us/PushFix.web.tsx`); in a browser tab they say to install the app. The worker shows the push and opens its screen when tapped.
- Install: on an iPhone, "Get started" first shows the add-to-Home-Screen step (`src/app/install.tsx`, one variant per browser from the shared `shared/lib/install.ts`; `/install?v=safari18|chrome|other` previews one).

## Builds (EAS)

One-time setup, with an Expo account:

```bash
npx eas-cli@28 login
npx eas-cli@28 init        # done: the project is @vittodrs-team/dineamite, its ID is in app.json
```

In a cloud session, EAS signs in with an Expo access token that the environment's network secrets send to `api.expo.dev`: run the CLI with `EXPO_TOKEN=proxy-injected`.

| Profile | What for | Command |
| --- | --- | --- |
| `development` | A dev client on your phone, with push | `npx eas-cli@28 build --profile development --platform ios` (or `android`) |
| `development-simulator` | The same, for the iOS Simulator | `npx eas-cli@28 build --profile development-simulator --platform ios` |
| `preview` | An installable build for the household (Android: an APK) | `npx eas-cli@28 build --profile preview` |
| `production` | The stores | `npx eas-cli@28 build --profile production`, then `npx eas-cli@28 submit` |

iOS devices and TestFlight need an Apple Developer account ($99 a year). Android APKs can be installed without the Play Store.

### Updates without a new build (EAS Update)

Each build profile has a channel of the same name (`eas.json`), and builds made since `expo-updates` was added check it on launch. A JavaScript-only change reaches installed apps without going through TestFlight or the stores:

```bash
npx eas-cli@28 update --channel production --message "What changed"
```

The phone downloads the update in the background and runs it on the next launch. TestFlight builds use the `production` profile, so they follow the `production` channel; use `--channel preview` for the household APK.

An update only reaches builds with the same runtime version. `app.json` sets it from the project's fingerprint (`runtimeVersion.policy: fingerprint`): adding a native module, a config plugin or changing native settings in `app.json` gives a new fingerprint, so that change needs a new build. `npx expo-updates fingerprint:generate` prints the current one. Builds made before `expo-updates` was added (iOS build 2, the Android APK from Dec 8) never receive updates.

## Push notifications

Every push the server queues (`push_outbox`) goes to the person's Web Push subscriptions and their phones in `push_devices` (`supabase/migrations/20261219000001_native_push.sql`). `push-dispatch` sends to phones through the Expo push service, and deletes tokens the service reports as unregistered. The app registers its token through `claim_push_device()` when notifications are turned on, and refreshes it on each launch. A tapped notification opens its screen: the same paths as on the web (`/`, `/deck/<id>`, `/groceries`).

Setting it up:
1. Apply the migration: `supabase db push`.
2. Deploy the function: `supabase functions deploy push-dispatch`.
3. Run `eas init` (above) so the app has a project ID, and create the push credentials with `npx eas-cli@28 credentials`: an APNs key for iOS, an FCM V1 service account for Android.
4. Only if you turn on "enhanced push security" for the Expo project: set `EXPO_ACCESS_TOKEN` as a function secret.

## Invite links

`https://dineamite.pages.dev/join/CODE` opens the app on the Join screen with the code filled in, or the web build on a phone without the app. The domains are in `LINK_DOMAINS` (`app.config.js`: iOS `associatedDomains`, an Android `autoVerify` intent filter), and the site proves the app is ours with `public/.well-known/apple-app-site-association` (team `JJS55ARG75`, `app.dineamite`) and `public/.well-known/assetlinks.json` (the SHA-256 of EAS's Android signing key). That list is native: changing it needs a new build. The domain written into new invite links is `EXPO_PUBLIC_WEB_ORIGIN`, which an EAS Update can change (docs/PRODUCTION.md, "Move the app to the domain"). Builds made with a free Apple ID (`npm run ios:free`) have no universal links.

Apple's CDN caches the association file; after changing it, a reinstall can take a while to pick it up. To check Android: `adb shell pm get-app-links app.dineamite` should say `verified`.

## Sharing a recipe to the app

A link or text shared from another app (Safari, Chrome, Instagram, Messages…) opens the new-recipe screen with it filled in, like the web build's share target. `expo-share-intent` adds an iOS share extension (the `ShareExtension` target, sharing the `group.app.dineamite` App Group with the app) and an Android `SEND text/*` intent filter. `src/lib/share.ts` takes what was shared, and `src/app/+native-intent.tsx` keeps iOS's `dineamite://dataUrl=…` link off the router. On iOS, EAS asks for credentials for two bundle IDs: `app.dineamite` and `app.dineamite.share-extension` (listed under `extra.eas` in `app.json`).
