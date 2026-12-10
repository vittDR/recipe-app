// Reading what a link points to, for import-recipe: a recipe site's page, an
// Instagram or TikTok post's caption, and the post's picture. Every fetch goes
// through logic/safeFetch.ts (public hosts only, checked on each redirect,
// size and time limits); posts and their pictures only from the apps' own
// hosts. Failures come back as one of a few codes the app explains.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { decodeText, FetchError, resolveRedirects, safeFetch, type SafeFetchOptions } from '../_shared/logic/safeFetch.ts';
import {
  instagramPostFromEmbed, isSocialHost, isSocialImageHost, socialRef, tiktokPostFromPage,
  type SocialPost, type SocialRef,
} from '../_shared/logic/social.ts';

const PAGE_TIMEOUT_MS = 12_000;
const MAX_HTML_BYTES = 3_000_000;
const IMAGE_TIMEOUT_MS = 8_000;
/** The recipe-photos bucket's own limit. */
const MAX_IMAGE_BYTES = 1_048_576;
const HTML_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain)/;

const BROWSER_HEADERS = {
  // Some recipe sites serve JSON-LD only to browser-like agents, and TikTok's mobile page carries the caption.
  'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
};

/** What a host name resolves to, to refuse names that point inside a network. Best effort: none if DNS isn't available. */
async function resolveHost(host: string): Promise<string[]> {
  const lookups = await Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')]);
  return lookups.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/**
 * Why a link couldn't be read, as the app shows it:
 *   bad_url          not a public web address
 *   not_a_post       an Instagram / TikTok link that isn't a post (a profile, a story)
 *   post_unavailable the post is private, deleted, behind a login, or the app blocked us
 *   fetch_failed     the site didn't answer in time, or sent something that isn't a page
 */
export type ReadError = 'bad_url' | 'not_a_post' | 'post_unavailable' | 'fetch_failed';

export class ReadFailure extends Error {
  readonly code: ReadError;
  constructor(code: ReadError, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

function asReadFailure(e: unknown, social: boolean): ReadFailure {
  if (e instanceof ReadFailure) return e;
  if (e instanceof FetchError) {
    if (e.code === 'blocked_url') return new ReadFailure('bad_url', e.message);
    // Gone, private, rate-limited or refused: for a post, all mean we can't read it.
    if (social && e.code === 'http_error' && e.status && [401, 403, 404, 410, 429, 451].includes(e.status)) {
      return new ReadFailure('post_unavailable', e.message);
    }
  }
  return new ReadFailure('fetch_failed', e instanceof Error ? e.message : String(e));
}

/** A recipe site's page, as text. */
export async function readPage(url: string): Promise<string> {
  try {
    const res = await safeFetch(url, {
      timeoutMs: PAGE_TIMEOUT_MS, maxBytes: MAX_HTML_BYTES, truncate: true,
      accept: HTML_TYPES, allowMissingType: true, headers: BROWSER_HEADERS, resolve: resolveHost,
    });
    return decodeText(res);
  } catch (e) {
    throw asReadFailure(e, false);
  }
}

/** The post a social link names, following a short or share link (on the app's own hosts only). */
export async function resolvePost(url: string): Promise<SocialRef> {
  let ref = socialRef(url);
  if (!ref) throw new ReadFailure('bad_url');
  if (!ref.id && ref.redirects) {
    const platform = ref.platform;
    let final: string;
    try {
      final = await resolveRedirects(url, {
        timeoutMs: PAGE_TIMEOUT_MS, headers: BROWSER_HEADERS, allowHost: (h) => isSocialHost(platform, h),
      });
    } catch (e) {
      throw asReadFailure(e, true);
    }
    ref = socialRef(final);
    // A share link that lands on a login or home page instead of the post.
    if (!ref?.id) throw new ReadFailure('post_unavailable', `share link led to ${final}`);
  }
  if (!ref.id || !ref.page) throw new ReadFailure('not_a_post');
  return ref;
}

/** A post's caption, picture and author. */
export async function readPost(ref: SocialRef): Promise<SocialPost> {
  const opts: SafeFetchOptions = {
    timeoutMs: PAGE_TIMEOUT_MS, maxBytes: MAX_HTML_BYTES, truncate: true, accept: HTML_TYPES, allowMissingType: true,
    headers: BROWSER_HEADERS, allowHost: (h) => isSocialHost(ref.platform, h),
  };
  let html: string;
  try {
    html = decodeText(await safeFetch(ref.page!, opts));
  } catch (e) {
    throw asReadFailure(e, true);
  }
  const post = ref.platform === 'instagram' ? instagramPostFromEmbed(html) : tiktokPostFromPage(html);
  // No caption on the page: private, deleted, a login wall, or a post without one.
  if (!post) throw new ReadFailure('post_unavailable', 'no caption on the page');
  // Only pictures from the apps' own CDNs are kept (and later downloaded).
  if (post.imageUrl && !isSocialImageUrl(post.imageUrl)) post.imageUrl = null;
  return post;
}

export function isSocialImageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && isSocialImageHost(u.hostname);
  } catch {
    return false;
  }
}

/**
 * A post's picture, copied into the household's recipe photos. Instagram and
 * TikTok picture links are signed and expire within days, so saving the link
 * would leave the recipe without its photo. Null if it can't be copied: the
 * recipe is saved without one.
 */
export async function keepSocialImage(admin: SupabaseClient, householdId: string, url: string): Promise<string | null> {
  if (!isSocialImageUrl(url)) return null;
  try {
    const res = await safeFetch(url, {
      timeoutMs: IMAGE_TIMEOUT_MS, maxBytes: MAX_IMAGE_BYTES, accept: /^image\/(jpeg|webp)/,
      allowHost: isSocialImageHost, headers: { 'User-Agent': BROWSER_HEADERS['User-Agent'], 'Accept': 'image/webp,image/jpeg' },
    });
    const type = res.contentType.startsWith('image/webp') ? 'image/webp' : 'image/jpeg';
    const path = `${householdId}/import-${crypto.randomUUID()}.${type === 'image/webp' ? 'webp' : 'jpg'}`;
    const { error } = await admin.storage.from('recipe-photos').upload(path, res.bytes, { contentType: type, cacheControl: '31536000' });
    if (error) throw error;
    return admin.storage.from('recipe-photos').getPublicUrl(path).data.publicUrl;
  } catch (e) {
    console.warn('import-recipe: post picture not kept', e instanceof Error ? e.message : e);
    return null;
  }
}
