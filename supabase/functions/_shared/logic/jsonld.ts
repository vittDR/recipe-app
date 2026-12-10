// Reads a schema.org Recipe from a web page's JSON-LD. Most recipe sites
// publish one; when absent the import function falls back to AI extraction.

export interface ExtractedRecipe {
  title: string;
  ingredients: string[];
  steps: string[];
  servings: number | null;
  totalMin: number | null;
  /** Hands-on preparation (schema.org prepTime). */
  prepMin: number | null;
  /** On the heat or in the oven (schema.org cookTime). */
  cookMin: number | null;
  imageUrl: string | null;
  tags: string[];
  language: string | null;
}

type Json = unknown;

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

function isRecipe(node: Json): node is Record<string, Json> {
  if (!node || typeof node !== 'object') return false;
  const t = (node as Record<string, Json>)['@type'];
  return asArray(t as string | string[]).some((x) => typeof x === 'string' && x.toLowerCase() === 'recipe');
}

function findRecipe(node: Json, depth = 0): Record<string, Json> | null {
  // Real pages nest a few levels; a deeper tree is not worth the stack.
  if (depth > 12) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (!node || typeof node !== 'object') return null;
  if (isRecipe(node)) return node;
  const obj = node as Record<string, Json>;
  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
    if (obj[key]) {
      const r = findRecipe(obj[key], depth + 1);
      if (r) return r;
    }
  }
  return null;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ',
  '&eacute;': 'é', '&egrave;': 'è', '&agrave;': 'à', '&ccedil;': 'ç', '&ocirc;': 'ô', '&icirc;': 'î',
  '&ecirc;': 'ê', '&ucirc;': 'û', '&oelig;': 'œ', '&frac12;': '½', '&frac14;': '¼', '&frac34;': '¾',
};

/** The character for a numeric entity, or null for a number that isn't one (it would throw). */
function codePoint(n: number): string | null {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : null;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d{1,7});/g, (m, d) => codePoint(Number(d)) ?? m)
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => codePoint(parseInt(h, 16)) ?? m)
    .replace(/&[a-z]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);
}

function clean(s: string): string {
  // [^<>]: one tag per match, linear even on a page full of unclosed "<".
  return decodeEntities(s.replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** ISO 8601 duration ("PT1H15M") to minutes. */
export function durationToMinutes(d: Json): number | null {
  if (typeof d !== 'string') return null;
  const m = d.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const mins = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Math.round(Number(m[4] ?? 0) / 60);
  return mins > 0 ? mins : null;
}

function parseServings(y: Json): number | null {
  for (const v of asArray(y as Json[])) {
    if (typeof v === 'number' && v > 0) return v;
    if (typeof v === 'string') {
      const m = v.match(/\d+/);
      if (m) return Number(m[0]);
    }
  }
  return null;
}

function parseSteps(instr: Json): string[] {
  const out: string[] = [];
  const walk = (n: Json) => {
    if (typeof n === 'string') {
      // Some sites put all steps in one HTML string.
      for (const part of n.split(/<\/?(?:p|li|br)\s*\/?>|\n+/i)) {
        const t = clean(part);
        if (t) out.push(t);
      }
    } else if (Array.isArray(n)) {
      n.forEach(walk);
    } else if (n && typeof n === 'object') {
      const o = n as Record<string, Json>;
      if (o.itemListElement) walk(o.itemListElement);
      else if (typeof o.text === 'string') walk(o.text);
      else if (typeof o.name === 'string') walk(o.name);
    }
  };
  walk(instr);
  return out;
}

function parseImage(img: Json): string | null {
  for (const v of asArray(img as Json[])) {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object' && typeof (v as Record<string, Json>).url === 'string') {
      return (v as Record<string, string>).url;
    }
  }
  return null;
}

function parseTags(r: Record<string, Json>): string[] {
  const raw = [r.recipeCategory, r.recipeCuisine, r.keywords]
    .flatMap((v) => asArray(v as Json[]))
    .flatMap((v) => (typeof v === 'string' ? v.split(',') : []))
    .map((t) => clean(t).toLowerCase())
    .filter((t) => t.length > 1 && t.length < 30);
  return [...new Set(raw)].slice(0, 12);
}

/** The JSON-LD blocks of a page, found with indexOf: linear, whatever the page (a
 *  lazy regex per "<script" goes quadratic on a page of unclosed tags). */
function jsonLdBlocks(html: string): string[] {
  const lower = html.toLowerCase();
  const blocks: string[] = [];
  for (let at = lower.indexOf('<script'); at >= 0 && blocks.length < 50; at = lower.indexOf('<script', at + 7)) {
    const tagEnd = lower.indexOf('>', at);
    if (tagEnd < 0) break;
    const close = lower.indexOf('</script', tagEnd);
    if (close < 0) break; // nothing further can close either
    if (/type=["']application\/ld\+json["']/.test(lower.slice(at, tagEnd))) blocks.push(html.slice(tagEnd + 1, close));
    at = close;
  }
  return blocks;
}

export function extractJsonLdRecipe(html: string): ExtractedRecipe | null {
  for (const body of jsonLdBlocks(html)) {
    let data: Json;
    try {
      data = JSON.parse(body.trim());
    } catch {
      continue;
    }
    const r = findRecipe(data);
    if (!r) continue;
    const ingredients = asArray(r.recipeIngredient as Json[] ?? r.ingredients as Json[])
      .filter((x): x is string => typeof x === 'string')
      .map(clean)
      .filter(Boolean);
    if (ingredients.length === 0) continue;
    const prepMin = durationToMinutes(r.prepTime);
    const cookMin = durationToMinutes(r.cookTime);
    const lang = html.match(/<html[^>]*\blang=["']([a-z]{2})/i)?.[1]?.toLowerCase() ?? null;
    return {
      title: clean(String(r.name ?? r.headline ?? '')),
      ingredients,
      steps: parseSteps(r.recipeInstructions),
      servings: parseServings(r.recipeYield),
      totalMin: durationToMinutes(r.totalTime) ?? ((prepMin ?? 0) + (cookMin ?? 0) || null),
      prepMin,
      cookMin,
      imageUrl: parseImage(r.image),
      tags: parseTags(r),
      language: (typeof r.inLanguage === 'string' ? r.inLanguage.slice(0, 2).toLowerCase() : null) ?? lang,
    };
  }
  return null;
}

