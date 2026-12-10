// Recipes from Instagram and TikTok posts, without AI. Neither page publishes
// schema.org data; the recipe, when there is one, is in the caption the creator
// wrote under the video. This file finds the post, reads its caption out of the
// page and turns a caption laid out as a recipe (a list of ingredients, then
// steps) into the same shape as a JSON-LD import (jsonld.ts).
//
// Where the captions come from (no sign-in needed):
//   Instagram  https://www.instagram.com/p/<code>/embed/captioned/  (the embed page
//              carries the whole caption; the post page itself asks to sign in)
//   TikTok     the video page's __UNIVERSAL_DATA_FOR_REHYDRATION__ JSON (`desc`)

import { decodeEntities, type ExtractedRecipe } from './jsonld.ts';
import { parseIngredientLine } from './ingredients.ts';

export type SocialPlatform = 'instagram' | 'tiktok';

export interface SocialPost {
  caption: string;
  imageUrl: string | null;
  /** The account that posted it ("@name"), shown as the recipe's source. */
  author: string | null;
}

/** The hosts each app's pages are on: links and their redirects must stay on them. */
export function isSocialHost(platform: SocialPlatform, host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return platform === 'instagram'
    ? /(^|\.)instagram\.com$/.test(h) || h === 'instagr.am'
    : /(^|\.)tiktok\.com$/.test(h);
}

/** The CDNs the posts' pictures are on: the only picture hosts the import downloads from. */
export function isSocialImageHost(host: string): boolean {
  return /(^|\.)(cdninstagram\.com|fbcdn\.net|tiktokcdn(-[a-z]{2,3})?\.com|ibyteimg\.com|byteimg\.com)$/.test(host.toLowerCase());
}

/** Which app a link is from, or null for any other page. */
export function socialPlatform(url: string): SocialPlatform | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (isSocialHost('instagram', u.hostname)) return 'instagram';
  if (isSocialHost('tiktok', u.hostname)) return 'tiktok';
  return null;
}

export interface SocialRef {
  platform: SocialPlatform;
  /** The post's id (Instagram's shortcode, TikTok's number), or null when the link doesn't name one. */
  id: string | null;
  /** The post's own address, the same however it was shared (no tracking parameters). */
  canonical: string | null;
  /** Where its caption is read: Instagram's embed page, TikTok's video page. */
  page: string | null;
  /** A short or share link, which only names the post once followed. */
  redirects: boolean;
}

/**
 * What a link points to, from its path alone (never from its query: a login
 * page's "?next=/p/…" isn't the post). Null for other sites.
 */
export function socialRef(url: string): SocialRef | null {
  const platform = socialPlatform(url);
  if (!platform) return null;
  const u = new URL(url);
  const parts = u.pathname.split('/').filter(Boolean);
  const none = { platform, id: null, canonical: null, page: null };
  if (platform === 'instagram') {
    // /p/CODE, /reel/CODE, /reels/CODE, /tv/CODE, or the same after a username.
    // instagram.com/share/reel/TOKEN: the token is a share id, not the post's code.
    const shared = parts[0]?.toLowerCase() === 'share';
    const at = shared ? -1 : parts.findIndex((p) => /^(p|reels?|tv)$/i.test(p));
    const code = at >= 0 && at <= 1 ? parts[at + 1] : undefined;
    if (code && /^[A-Za-z0-9_-]{5,64}$/.test(code)) {
      const canonical = `https://www.instagram.com/p/${code}/`;
      return { platform, id: code, canonical, page: `${canonical}embed/captioned/`, redirects: false };
    }
    // instagram.com/share/…, instagr.am short links.
    return { ...none, redirects: shared || u.hostname.toLowerCase() === 'instagr.am' };
  }
  // /@user/video/ID, /@user/photo/ID, /v/ID.html, m.tiktok.com/v/ID.html
  const vid = parts.findIndex((p) => /^(video|photo)$/i.test(p));
  let id = vid >= 1 && parts[vid - 1].startsWith('@') ? parts[vid + 1] : undefined;
  if (!id && parts[0] === 'v') id = parts[1]?.replace(/\.html$/, '');
  if (id && /^\d{6,25}$/.test(id)) {
    const user = vid >= 1 ? parts[vid - 1] : '@_';
    const kind = vid >= 1 ? parts[vid].toLowerCase() : 'video';
    const canonical = `https://www.tiktok.com/${encodeURIComponent(user).replace('%40', '@')}/${kind}/${id}`;
    return { platform, id, canonical, page: canonical, redirects: false };
  }
  // vm.tiktok.com/CODE, vt.tiktok.com/CODE, tiktok.com/t/CODE
  const short = /^(vm|vt)\.tiktok\.com$/i.test(u.hostname) || parts[0] === 't';
  return { ...none, redirects: short && parts.length >= 1 };
}

function htmlToText(html: string): string {
  // [^<>] keeps each tag match to one tag: linear even on "<a <a <a…" with no ">".
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<[^<>]*>/g, ''),
  ).replace(/[ \t]+\n/g, '\n').trim();
}

/** The longest caption read: Instagram allows 2,200 characters, TikTok 4,000. */
export const MAX_CAPTION = 10_000;

/** The caption, picture and author of an Instagram embed page. */
export function instagramPostFromEmbed(html: string): SocialPost | null {
  const start = html.indexOf('class="Caption"');
  if (start < 0) return null;
  let body = html.slice(html.indexOf('>', start) + 1);
  const end = body.search(/<div class="CaptionComments"|<\/div>/);
  body = (end >= 0 ? body.slice(0, end) : body).slice(0, MAX_CAPTION * 4);
  const user = body.match(/class="CaptionUsername"[^<>]*>([^<]{1,60})<\/a>/);
  body = body.replace(/<a class="CaptionUsername"[^<>]*>[^<]*<\/a>/, '');
  const caption = htmlToText(body).slice(0, MAX_CAPTION);
  if (!caption) return null;
  const img = html.match(/class="EmbeddedMediaImage"[^<>]*?src="([^"<>]+)"/);
  return {
    caption,
    imageUrl: img ? decodeEntities(img[1]) : null,
    author: user ? `@${decodeEntities(user[1]).trim()}` : null,
  };
}

/** The caption, cover and author of a TikTok video page. */
export function tiktokPostFromPage(html: string): SocialPost | null {
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (m) {
    try {
      const scope = JSON.parse(m[1])?.__DEFAULT_SCOPE__ ?? {};
      // The key differs between the desktop and the mobile ("reflow") page.
      for (const key of ['webapp.video-detail', 'webapp.reflow.video.detail']) {
        const item = scope[key]?.itemInfo?.itemStruct;
        if (item && typeof item.desc === 'string' && item.desc.trim()) {
          return {
            caption: item.desc.trim().slice(0, MAX_CAPTION),
            imageUrl: typeof item.video?.cover === 'string' ? item.video.cover
              : typeof item.video?.originCover === 'string' ? item.video.originCover : null,
            author: typeof item.author?.uniqueId === 'string' ? `@${item.author.uniqueId.slice(0, 60)}` : null,
          };
        }
      }
    } catch { /* fall through to the meta tag */ }
  }
  const meta = html.match(/<meta[^<>]+(?:property|name)="(?:og:)?description"[^<>]+content="([^"<>]*)"/i);
  if (meta && meta[1].trim()) return { caption: decodeEntities(meta[1]).trim().slice(0, MAX_CAPTION), imageUrl: null, author: null };
  return null;
}

// ---------------------------------------------------------------------------
// Caption → recipe

const INGREDIENT_HEADER = /^(?:ingredients?|ingrédients?|ingredienti|zutaten|ingredientes|you(?:'|’)?ll need|what you(?:'|’)?ll need|what you need|shopping list|liste de courses|il vous faut|occorrente)\b/i;
const STEP_HEADER = /^(?:method|methods|instructions?|directions?|steps?|preparation|how to(?: make(?: it)?)?|préparation|étapes|procédure|procedimento|preparazione|zubereitung|preparación|elaboración)\b/i;
/** "For the sauce:", "Pour la pâte :", "Per il condimento:" – a group inside the ingredients. */
const SUB_HEADER = /^(?:for|pour|per|para|für)\b.{0,40}:\s*$/i;
const NUMBERED = /^(?:(?:step|étape|passo|paso)\s*)?(\d{1,2})\s*(?:[.):\-–]|️⃣|⃣)\s*/i;
const KEYCAP = /^(\d)️?⃣\s*/;

/** Leading bullets, emoji and arrows: "🍗 200 g chicken", "▪️ 1 onion", "✅ Step". */
function stripDecoration(line: string): string {
  return line
    .replace(/^[\s\p{Extended_Pictographic}‍️⃣•▪-◿←-⇿☀-➿*•·\-–—>|]+(?=\S)/u, '')
    .trim();
}

/** "#pasta #dinner", "@chef, @friend": tags and mentions only (word by word: no regex backtracking). */
function isHashtagLine(line: string): boolean {
  const words = line.split(/[\s,]+/).filter(Boolean);
  return words.length > 0 && words.every((w) => /^[#@][\p{L}\p{N}_.]+$/u.test(w));
}

const QUANTITY_START = /^(?:\d|[½¼¾⅓⅔⅛]|a\s+(?:pinch|handful|splash|dash|few|knob|clove|bunch)\b|une?\s+(?:pincée|poignée|filet|gousse|botte)\b|un\s+pizzico\b|q\.?b\.?\b)/i;

/** A line that reads like an ingredient: it starts with an amount, or is short and has no verb-like length. */
function looksLikeIngredient(line: string): boolean {
  if (QUANTITY_START.test(line)) return parseIngredientLine(line).name.length > 0;
  return /\b(?:to taste|q\.?b\.?|au goût|a piacere)\b/i.test(line);
}

/** The part of a header line after its colon: "Ingredients: rice, peas" -> "rice, peas". */
function afterColon(line: string): string {
  const i = line.search(/[:：]/);
  return i >= 0 ? line.slice(i + 1).trim() : '';
}

function minutesIn(s: string): number | null {
  const h = s.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hours?|heures?|ore|ora)\b/i);
  const m = s.match(/(\d+)\s*(?:m|min|mins|minutes?|minuti)\b/i);
  const total = (h ? Math.round(Number(h[1].replace(',', '.')) * 60) : 0) + (m ? Number(m[1]) : 0);
  return total > 0 ? total : null;
}

function detectLanguage(text: string): 'en' | 'fr' | 'it' {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const score = { en: 0, fr: 0, it: 0 };
  const EN = new Set(['the', 'and', 'with', 'of', 'to', 'tbsp', 'tsp', 'cup', 'cups', 'until', 'add', 'minutes', 'for']);
  const FR = new Set(['de', 'la', 'le', 'les', 'et', 'des', 'du', 'pour', 'avec', 'cuillère', 'càs', 'càc', 'ajouter', 'jusqu', 'pendant']);
  const IT = new Set(['di', 'il', 'e', 'la', 'per', 'con', 'cucchiaio', 'cucchiai', 'aggiungere', 'fino', 'minuti', 'della', 'del']);
  for (const w of words) {
    if (EN.has(w)) score.en++;
    if (FR.has(w)) score.fr++;
    if (IT.has(w)) score.it++;
  }
  if (score.fr > score.en && score.fr >= score.it) return 'fr';
  if (score.it > score.en && score.it > score.fr) return 'it';
  return 'en';
}

/** A short title from the caption's opening line: "EASY Chicken Katsu 🍛 (high protein!)" -> "Easy Chicken Katsu". */
function titleFrom(line: string): string {
  let t = line
    .replace(/[\p{Extended_Pictographic}‍️]/gu, ' ')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  t = t.split(/(?<=[a-zà-ÿ])[.!?](?:\s|$)|\s[|–—]\s|:\s/i)[0].trim().replace(/[.!:,\-–—]+$/, '');
  if (t.length > 80) t = t.slice(0, 80).replace(/\s+\S*$/, '');
  // Captions shout; titles don't.
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) t = t.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
  return t;
}

/** At most this many ingredients or steps, each step at most MAX_STEP characters. */
export const MAX_LINES = 60;
export const MAX_STEP = 1000;

export interface CaptionRecipe extends ExtractedRecipe {
  /** True when the steps were the caption's prose rather than a list (worth a look). */
  loose: boolean;
}

/**
 * The recipe a caption spells out, or null when it doesn't list at least two
 * ingredients (a caption that only says "recipe on my blog", or one with the
 * recipe spoken in the video).
 */
export function recipeFromCaption(caption: string, imageUrl: string | null = null): CaptionRecipe | null {
  caption = caption.slice(0, MAX_CAPTION);
  const tags = [...new Set((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((h) => h.slice(1).toLowerCase()))]
    .filter((t) => !/^(fyp|foryou|foryoupage|viral|reels?|explore|tiktok\w*|instagood|recipe|recipes|recette|ricetta)$/.test(t));
  const lines = caption.split(/\r?\n/).map((l) => l.trim());

  const ingredients: string[] = [];
  const steps: string[] = [];
  const intro: string[] = [];
  let section: 'intro' | 'ingredients' | 'steps' | 'after' = 'intro';
  let sawHeader = false;
  let servings: number | null = null;
  let prepMin: number | null = null;
  let cookMin: number | null = null;
  let totalMin: number | null = null;

  for (const rawLine of lines) {
    const keycap = rawLine.match(KEYCAP);
    const line = keycap ? `${keycap[1]}. ${rawLine.slice(keycap[0].length)}` : stripDecoration(rawLine);
    if (!line || isHashtagLine(line)) continue;
    const plain = line.replace(/[*_]/g, '');

    // Facts anywhere in the caption.
    const serves = plain.match(/\b(?:serves|servings?|portions?|for|pour|per|makes|yield)\s*:?\s*(\d{1,2})\b(?!\s*(?:g\b|ml|min|°|h\b|hours?|hrs?|heures?|ore\b))/i)
      ?? plain.match(/\b(\d{1,2})\s*(?:servings|portions|people|persons|personnes|persone|parts)\b/i);
    if (serves && !servings && Number(serves[1]) > 0 && Number(serves[1]) <= 20) servings = Number(serves[1]);
    if (/^(?:prep(?:aration)?(?:\s*time)?|temps de préparation|préparation|preparazione)\s*[:：-]/i.test(plain) && minutesIn(plain)) {
      prepMin = minutesIn(plain);
      continue;
    }
    if (/^(?:cook(?:ing)?(?:\s*time)?|temps de cuisson|cuisson|cottura|bake)\s*[:：-]/i.test(plain) && minutesIn(plain)) {
      cookMin = minutesIn(plain);
      continue;
    }
    if (/^(?:total(?:\s*time)?|temps total|ready in|prêt en|pronto in)\s*[:：-]?/i.test(plain) && minutesIn(plain)) {
      totalMin = minutesIn(plain);
      continue;
    }

    const head = plain.split(/[:：]/)[0];
    if (INGREDIENT_HEADER.test(plain) && head.length < 40) {
      section = 'ingredients';
      sawHeader = true;
      // "Ingredients: rice, peas, 2 eggs" on one line.
      const rest = afterColon(plain).replace(/^\(.*\)$/, '');
      if (rest) ingredients.push(...rest.split(/\s*[,;]\s*/).filter(Boolean));
      continue;
    }
    if (STEP_HEADER.test(plain) && head.length < 40 && (/[:：]/.test(plain) || plain.split(/\s+/).length <= 4)) {
      section = 'steps';
      sawHeader = true;
      const rest = afterColon(plain);
      if (rest.length > 12) steps.push(rest);
      continue;
    }

    if (section === 'ingredients') {
      if (SUB_HEADER.test(plain)) continue;
      // A numbered line after ingredients is the method starting without a header.
      if (NUMBERED.test(plain) && !looksLikeIngredient(plain.replace(NUMBERED, ''))) {
        section = 'steps';
      } else {
        ingredients.push(plain.replace(/\s*[,;.]$/, ''));
        continue;
      }
    }
    if (section === 'steps') {
      // Credits and calls to action end the method: "Follow @me for more", "Save this!".
      if (/^(?:follow|save|share|tag|comment|like|abonne|suivez|enregistre|segui|salva)\b/i.test(plain)) {
        section = 'after';
        continue;
      }
      steps.push(plain.replace(NUMBERED, '').trim());
      continue;
    }
    if (section === 'intro') {
      // No header: a run of amount lines is the ingredient list.
      if (looksLikeIngredient(plain)) {
        section = 'ingredients';
        ingredients.push(plain.replace(/\s*[,;.]$/, ''));
        continue;
      }
      intro.push(plain);
    }
  }

  const cleanIngredients = ingredients.map((i) => i.trim()).filter((i) => i.length > 1 && i.length < 160).slice(0, MAX_LINES);
  if (cleanIngredients.length < 2) return null;
  // Without any header, two amount-looking lines in a story caption aren't enough.
  if (!sawHeader && cleanIngredients.length < 3) return null;

  let loose = false;
  let cleanSteps = steps.filter((s) => s.length > 2).map((s) => s.slice(0, MAX_STEP)).slice(0, MAX_LINES);
  if (cleanSteps.length === 0) {
    // No method list: the prose after the opening line, if it reads like instructions.
    const prose = intro.slice(1).join(' ');
    cleanSteps = prose.split(/(?<=[.!])\s+(?=\p{Lu})/u).map((s) => s.trim()).filter((s) => s.length > 15)
      .map((s) => s.slice(0, MAX_STEP)).slice(0, MAX_LINES);
    loose = true;
  }

  const title = titleFrom(intro.find((l) => titleFrom(l).length >= 3) ?? '') || 'Recipe';
  return {
    title,
    ingredients: cleanIngredients,
    steps: cleanSteps,
    servings,
    totalMin: totalMin ?? (prepMin || cookMin ? (prepMin ?? 0) + (cookMin ?? 0) : null),
    prepMin,
    cookMin,
    imageUrl,
    tags,
    language: detectLanguage(caption),
    loose,
  };
}
