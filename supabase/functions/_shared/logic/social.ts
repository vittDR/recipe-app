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
//
// A caption that only points elsewhere ("full recipe on myblog.com/pasta") gives
// its links (linkedPagesFromCaption), which import-recipe reads like any recipe page.

import { decodeEntities, type ExtractedRecipe } from './jsonld.ts';
import { parseIngredientLine } from './ingredients.ts';

export type SocialPlatform = 'instagram' | 'tiktok';

export interface SocialPost {
  caption: string;
  imageUrl: string | null;
  /** The account that posted it ("@name"), shown as the recipe's source. */
  author: string | null;
}

/** Which app a link is from, or null for any other page. */
export function socialPlatform(url: string): SocialPlatform | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (/(^|\.)(instagram\.com|instagr\.am)$/.test(host)) return 'instagram';
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  return null;
}

/** The embed page of an Instagram post or reel, which shows its caption without signing in. */
export function instagramEmbedUrl(url: string): string | null {
  const m = url.match(/instagr(?:am\.com|\.am)\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)/i);
  return m ? `https://www.instagram.com/p/${m[1]}/embed/captioned/` : null;
}

// ---------------------------------------------------------------------------
// Links in a caption

/** Pages a caption can link to that never hold the recipe: the apps themselves, link hubs, shops. */
const NOT_RECIPE_HOSTS = /(^|\.)(instagram\.com|instagr\.am|tiktok\.com|facebook\.com|fb\.watch|youtube\.com|youtu\.be|pinterest\.[a-z.]+|pin\.it|threads\.net|x\.com|twitter\.com|snapchat\.com|whatsapp\.com|wa\.me|t\.me|spotify\.com|linktr\.ee|beacons\.ai|lnk\.bio|linkin\.bio|campsite\.bio|stan\.store|bio\.link|msha\.ke|amazon\.[a-z.]+|amzn\.to|amzn\.eu|liketoknow\.it|ltk\.app|shopltk\.com|shopmy\.us|patreon\.com|substack\.com|apple\.co|apps\.apple\.com|play\.google\.com)$/i;

/** An address written in full, or one written without https:// that has a path ("myblog.com/pasta"). */
const CAPTION_LINK = /\bhttps?:\/\/[^\s<>"'“”‘’]+|(?<![@\w.\/-])(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\/[^\s<>"'“”‘’]*/gi;

/**
 * The pages a caption sends you to for the recipe ("Full recipe: myblog.com/pasta"),
 * in the order written, at most `max`: other apps, link-in-bio pages and shops
 * left out, as are bare domains (a home page has no recipe data). These are
 * only candidates: the caller fetches each and keeps one with schema.org Recipe data.
 */
export function linkedPagesFromCaption(caption: string, max = 2): string[] {
  const found: string[] = [];
  for (const m of caption.matchAll(CAPTION_LINK)) {
    // A sentence's full stop or closing bracket isn't part of the address.
    let raw = m[0].replace(/[.,;:!?…)\]}»>]+$/, '');
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    if (NOT_RECIPE_HOSTS.test(url.hostname)) continue;
    if (url.pathname === '/' && !url.search) continue;
    url.hash = '';
    const href = url.href;
    if (!found.includes(href)) found.push(href);
    if (found.length >= max) break;
  }
  return found;
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  ).replace(/[ \t]+\n/g, '\n').trim();
}

/** The caption, picture and author of an Instagram embed page. */
export function instagramPostFromEmbed(html: string): SocialPost | null {
  const start = html.search(/class="Caption"/);
  if (start < 0) return null;
  let body = html.slice(html.indexOf('>', start) + 1);
  const end = body.search(/<div class="CaptionComments"|<\/div>/);
  if (end >= 0) body = body.slice(0, end);
  const user = body.match(/class="CaptionUsername"[^>]*>([^<]+)<\/a>/);
  body = body.replace(/<a class="CaptionUsername"[^>]*>[^<]*<\/a>/, '');
  const caption = htmlToText(body);
  if (!caption) return null;
  const img = html.match(/class="EmbeddedMediaImage"[^>]*?src="([^"]+)"/);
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
            caption: item.desc.trim(),
            imageUrl: item.video?.cover || item.video?.originCover || null,
            author: item.author?.uniqueId ? `@${item.author.uniqueId}` : null,
          };
        }
      }
    } catch { /* fall through to the meta tag */ }
  }
  const meta = html.match(/<meta[^>]+(?:property|name)="(?:og:)?description"[^>]+content="([^"]*)"/i);
  if (meta && meta[1].trim()) return { caption: decodeEntities(meta[1]).trim(), imageUrl: null, author: null };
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

function isHashtagLine(line: string): boolean {
  return /^(?:[#@][\p{L}\p{N}_.]+[\s,.]*)+$/u.test(line);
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

export interface CaptionRecipe extends ExtractedRecipe {
  /** True when the steps were the caption's prose rather than a list (worth a look). */
  loose: boolean;
}

/** The caption's hashtags as tags, lower case, without the ones every post carries (#fyp, #recipe…). */
export function captionTags(caption: string): string[] {
  return [...new Set((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((h) => h.slice(1).toLowerCase()))]
    .filter((t) => !/^(fyp|foryou|foryoupage|viral|reels?|explore|tiktok\w*|instagood|recipe|recipes|recette|ricetta)$/.test(t));
}

/**
 * The recipe a caption spells out, or null when it doesn't list at least two
 * ingredients (a caption that only says "recipe on my blog", or one with the
 * recipe spoken in the video).
 */
export function recipeFromCaption(caption: string, imageUrl: string | null = null): CaptionRecipe | null {
  const tags = captionTags(caption);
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

  const cleanIngredients = ingredients.map((i) => i.trim()).filter((i) => i.length > 1 && i.length < 160);
  if (cleanIngredients.length < 2) return null;
  // Without any header, two amount-looking lines in a story caption aren't enough.
  if (!sawHeader && cleanIngredients.length < 3) return null;

  let loose = false;
  let cleanSteps = steps.filter((s) => s.length > 2);
  if (cleanSteps.length === 0) {
    // No method list: the prose after the opening line, if it reads like instructions.
    const prose = intro.slice(1).join(' ');
    cleanSteps = prose.split(/(?<=[.!])\s+(?=\p{Lu})/u).map((s) => s.trim()).filter((s) => s.length > 15);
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
