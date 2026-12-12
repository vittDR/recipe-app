# Recipes from the video, not just the caption (plan)

Status: step 3 (link in the caption) is built; the rest is a sketch.

## Where we are

Sharing an Instagram or TikTok post already works end to end when the recipe is
written in the caption (`import-recipe` → `previewSocial()`):

```
share sheet / pasted link
  → import-recipe { action: 'preview', url }
      → ai_cache hit?                         → done
      → readSocialPost(): caption, cover, @author
      → recipeFromCaption()        (no AI)    → recipe, maybe `loose`
      → aiRecipeFromCaption()      (Claude, only with ANTHROPIC_API_KEY, only if the parser failed or was loose)
      → nothing                               → 422 no_caption_recipe → type it in
  → review screen → { action: 'save' }
```

What it can't do is the case these apps are known for: **the recipe is only spoken
or shown in the video**, or the caption just says "recipe on my blog". Today
both of those end at `no_caption_recipe`.

## Target pipeline

Each step runs only if the steps before it found nothing. The cheap steps that
don't use AI come first. Everything new that costs money sits behind its own
secret, so the app still runs at €0 without it.

```
previewSocial(url)
  0. ai_cache (by canonical post id, not the share link)
  1. caption parser                                   free, exists
  3. link in the caption → JSON-LD page                free, built (runs before 2: free and exact)
  2. Claude on caption                                 exists, ANTHROPIC_API_KEY
  4. transcript
       4a. TikTok's own subtitles (WebVTT in page data) free, NEW
       4b. speech-to-text on the audio                  NEW, TRANSCRIBE_API_KEY
  5. Claude on caption + transcript + cover            NEW, ANTHROPIC_API_KEY
  6. nothing → 422 no_video_recipe → type it in
```

### 3. Link in the caption (free, built)

Lots of creators write "full recipe on my site: example.com/…" or put the link in
their bio. When the caption has a URL that isn't a social link, run it through
the existing `fetchFinal()` + `extractJsonLdRecipe()` path. Keep `source_type`
as the platform and `source_name` as the @handle, and take everything else from
the page. No AI, the most accurate source there is, and about 30 lines of code.

As built: `linkedPagesFromCaption()` in `logic/social.ts` finds up to two links
(written in full, or without `https://` but with a path), leaving out the apps
themselves, link-in-bio pages and shops. `recipeFromLinkedPage()` in
`import-recipe` tries them in order. It runs when the caption parser finds
nothing or only a loose reading, before Claude. `source_url` stays the post, the
response's `linked_url` names the page, and the review screen says which site it
was read from. Cached as `ai_cache` kind `social_link`.

A "link in bio" without a URL would mean reading the profile page, which needs a
sign-in on Instagram. Skip it.

### 4a. TikTok's own subtitles (free)

The TikTok video page JSON that `tiktokPostFromPage()` already parses usually
lists automatic captions under `itemStruct.video.subtitleInfos[]`
(`{ LanguageCodeName, Url, Format: 'webvtt', Source: 'ASR' | 'MT' }`). Pick the
`ASR` track in the video's own language, fetch it through `fetchFinal()` (add
`text/vtt` to the content types it accepts), and remove the timestamps. That gives
a transcript without downloading the video or running speech-to-text. Extend
`SocialPost` with `subtitleUrls` and `durationSec` (`video.duration`) so the
parsing stays in `logic/social.ts` and can be tested.

Instagram has nothing like this in public, so it always goes to 4b.

### 4b. Speech-to-text (opt-in, paid)

The Claude API reads text and images, not audio, so a speech-to-text service
goes in front of it. Good fits for an edge function, since all of them are just
an HTTP call:

| Service | Why |
| --- | --- |
| Groq (Whisper large v3 turbo) | Very cheap and fast, has a free tier, can take a URL instead of a file upload |
| OpenAI `gpt-4o-mini-transcribe` | Cheap, good with food words and mixed EN/FR/IT |
| Deepgram | Fast, takes a URL |

Put it in `import-recipe/transcribe.ts`, next to `ai.ts`, with the same rules:
off unless `TRANSCRIBE_API_KEY` is set, return `null` on any failure, never throw.

**Getting the audio is the fragile part:**

- TikTok: `itemStruct.video.playAddr` / `downloadAddr`. Those addresses expire and
  often need the cookies the page set, so a transcription service that only gets
  the URL may get a 403. You'll probably need to download the video in the function
  (pass the cookies along) and upload the bytes.
- Instagram: the logged-out embed page sometimes includes a `video_url`, often not.
  When it doesn't, there's no way in without signing in. Accept that and fall
  through to step 6.
- Cap it: skip videos over about 3 minutes (`durationSec`) and downloads over
  about 25 MB. Edge functions have limited memory, and a 10-minute vlog isn't a
  recipe card anyway.
- Edge functions can't run ffmpeg, so send the MP4 as it is. All three services
  accept video containers and only read the audio track.

### 5. Claude on everything

A second prompt in `ai.ts` (`aiRecipeFromVideo`), with the same JSON schema plus
one field per ingredient:

```ts
ingredients: { text: string; amount_stated: boolean }[]
```

Spoken recipes often leave out amounts ("a splash of soy, some garlic"). The
prompt should allow sensible amounts for a home cook, but mark each one it made
up with `amount_stated: false`. That maps straight onto the `guessed` flag that
`SaveBody.ingredients` and the review screen already have, so the person sees
exactly which amounts to check. Everything else stays as in `SYSTEM`: never
invent ingredients or steps, and set `is_recipe: false` when the video isn't a
recipe.

Input: the caption, the transcript (cut to about 15k characters) and the cover
image (`imageUrl`, as an image block; it often shows the dish and sometimes
on-screen text). Sending a few frames as well would catch on-screen amounts, but
it needs frame extraction, which edge functions can't do. Leave it for later.

## Sync or background job

A video import takes about 10–40 s (download, transcription, then Claude),
compared with about 1 s for a caption. Two options:

**A. Keep `preview` synchronous** and have the loader on the import screen show
what's happening ("Reading the caption…", "Listening to the video…"). The
smallest change. Free-tier edge functions allow about 150 s, which is enough. The
downside: the person has to wait on that screen.

**B. A background job (recommended once 4b is live).** This is the flow people
know from other apps: share and go back to scrolling, then get "Your recipe from
@creator is ready" a bit later.

```
preview → steps 0–3 succeed?  → return the recipe as today
        → otherwise           → insert import_jobs row (status 'working'), return { job_id }
                                 EdgeRuntime.waitUntil(runVideoImport(job))
runVideoImport → steps 4–5 → update import_jobs (status 'ready' | 'failed', result)
                           → queue a push "Recipe from @x is ready" (push-dispatch already does this)
app → subscribes to its import_jobs row (Realtime) or polls; tapping the push
      opens the review screen with job.result
```

```sql
create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households,
  created_by uuid not null references auth.users,
  url text not null,
  status text not null default 'working' check (status in ('working','ready','failed')),
  error text,
  result jsonb,
  created_at timestamptz not null default now()
);
-- RLS: members read their household's rows; only the service role writes.
```

The review step still always happens before saving, as it does now.

## Cost control

- **Cache by post, not by link.** `vm.tiktok.com/abc`, `tiktok.com/@x/video/123?…`
  and an Instagram `/share/` link should all hit the same `ai_cache` row. Hash the
  canonical id (`tiktok:123`, `instagram:<code>`) after resolving it. A cached
  video costs nothing the second time, for every household (posts are public).
- **Per-household daily limit** on steps 4b and 5 only (for example 20 a day),
  counted from `import_jobs` or a small `import_usage` table. Steps 0–4a stay
  unlimited.
- Caption imports stay on `effort: 'low'`. Video imports have more to untangle,
  so `medium` may be worth it. Compare both on a handful of real posts first.

## Order of work

1. ~~Step 3 (link in caption → JSON-LD).~~ Done.
2. Cache by canonical post id.
3. Step 4a + step 5 for TikTok only, synchronous (option A). Free apart from the Claude call.
4. Step 4b behind `TRANSCRIBE_API_KEY`, then move to background jobs (option B)
   with the push notification.
5. Later, maybe: frames from the video for on-screen amounts (would need a
   worker that can run ffmpeg, outside Supabase edge functions).

## Tests

- `logic/social.ts`: subtitle tracks, duration and caption URLs from saved
  TikTok/Instagram page fixtures; WebVTT → plain text.
- `ai.ts`: `amount_stated: false` → `guessed: true` mapping; `is_recipe: false` → null.
- A small fixed set of real posts (recipe in caption, on a blog, spoken only, not
  a recipe), run by hand before each prompt change, to compare what comes out.

## Risks

- Neither platform has an official API for this. Page JSON keys and video URLs
  change without notice, so expect to fix `social.ts` now and then, and make sure
  every step fails into the next one instead of erroring.
- Downloading videos may go against TikTok's and Instagram's terms of service
  even though the caption reading already in place is lighter. Only keep the
  structured recipe and the link to the post, never the video or audio.
