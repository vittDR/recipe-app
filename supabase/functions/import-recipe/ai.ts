// Optional and OFF by default: Claude reads a social-media caption that the
// plain parser (logic/social.ts) couldn't lay out as a recipe: ingredients run
// together in a sentence, amounts after the names, a method told as a story.
// It only restructures what the caption says; a caption without a recipe (one
// that is spoken in the video) still gives nothing.
//
// It runs only when BOTH function secrets are set: ANTHROPIC_API_KEY and
// AI_IMPORT_ENABLED=true. Otherwise a caption the parser can't read gives
// no_caption_recipe and the app falls back to typing the recipe in. When on,
// it costs money per call, so (index.ts): each person gets AI_IMPORT_DAILY_LIMIT
// reads a day (default 20, take_edge_quota()), results are cached per post
// (Instagram shortcode, TikTok video id), and a post known to hold no recipe
// is not read again for 24 h. Also set a monthly spend limit in the Anthropic
// console.

import Anthropic from 'npm:@anthropic-ai/sdk@^1.18.0';
import { totalMinutes, type ExtractedRecipe } from '../_shared/logic/jsonld.ts';

export const aiEnabled = () => !!Deno.env.get('ANTHROPIC_API_KEY') && Deno.env.get('AI_IMPORT_ENABLED') === 'true';

/** AI caption reads per person per day (UTC). */
export function aiDailyLimit(): number {
  const n = Number(Deno.env.get('AI_IMPORT_DAILY_LIMIT') ?? '');
  return Number.isInteger(n) && n >= 0 ? n : 20;
}

/** A small, fast model: the task is restructuring a caption, not reasoning. */
const MODEL = 'claude-haiku-5-5';
/** Room for a long recipe as JSON; a longer answer is cut off and dropped (stop_reason max_tokens). */
const MAX_TOKENS = 4000;
/** Caption characters sent (Instagram's own cap is 2,200; TikTok's 4,000). */
const MAX_CAPTION = 6000;
/** Lines kept from an answer, like a save (index.ts MAX_LINES / MAX_STEPS). */
const MAX_LINES = 150;
const MAX_STEPS = 60;

const SYSTEM = `You turn the caption of an Instagram or TikTok cooking video into a structured recipe for a meal-planning app.

Only use what the caption says. Never invent ingredients, amounts, steps or times; if the caption has no recipe (it points to a blog, says "recipe in comments", or the recipe is only spoken in the video), set is_recipe to false and leave the lists empty.

- title: the dish's name, short, in title case, without emoji, hashtags or hype ("Chicken Katsu Curry", not "BEST EVER katsu 🔥 you NEED this").
- ingredients: one line per ingredient, written as amount, unit, name, then any note after a comma ("200 g chicken thighs, diced"; "1 tbsp soy sauce"; "salt, to taste"). Keep the caption's language and units. Leave out sub-headings such as "For the sauce".
- steps: the method as short imperative steps in order, in the caption's language, without step numbers.
- servings, prep_min, cook_min, total_min: only when the caption states them, otherwise null.
- language: the caption's language as "en", "fr" or "it"; "en" for any other.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_recipe', 'title', 'ingredients', 'steps', 'servings', 'prep_min', 'cook_min', 'total_min', 'language'],
  properties: {
    is_recipe: { type: 'boolean' },
    title: { type: 'string' },
    ingredients: { type: 'array', items: { type: 'string' } },
    steps: { type: 'array', items: { type: 'string' } },
    servings: { type: ['integer', 'null'] },
    prep_min: { type: ['integer', 'null'] },
    cook_min: { type: ['integer', 'null'] },
    total_min: { type: ['integer', 'null'] },
    language: { type: 'string', enum: ['en', 'fr', 'it'] },
  },
} as const;

interface AiRecipe {
  is_recipe: boolean;
  title: string;
  ingredients: string[];
  steps: string[];
  servings: number | null;
  prep_min: number | null;
  cook_min: number | null;
  total_min: number | null;
  language: 'en' | 'fr' | 'it';
}

/**
 * What Claude made of a caption: a recipe, `none` when it says the caption
 * holds none (worth remembering), `failed` when the call didn't work (not).
 */
export type AiRead = { recipe: ExtractedRecipe } | { none: true } | { failed: true };

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 100_000 ? v : null);

/** The recipe in a caption, read by Claude. Never throws. */
export async function aiRecipeFromCaption(caption: string, imageUrl: string | null, tags: string[]): Promise<AiRead> {
  if (!aiEnabled()) return { failed: true };
  const client = new Anthropic({ timeout: 30_000, maxRetries: 1 });
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      // Extraction, not reasoning: no thinking, so the whole budget goes to the answer.
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `<caption>\n${caption.slice(0, MAX_CAPTION)}\n</caption>` }],
    });
    // Declined, or cut off (the JSON would be incomplete): nothing usable, and not "no recipe" either.
    if (response.stop_reason !== 'end_turn') {
      console.warn(`import-recipe: AI stopped with ${response.stop_reason}`);
      return { failed: true };
    }
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return { failed: true };
    const r = JSON.parse(text.text) as Partial<AiRecipe>;
    if (typeof r !== 'object' || r === null || typeof r.is_recipe !== 'boolean') return { failed: true };
    const ingredients = (isStrings(r.ingredients) ? r.ingredients : []).map((x) => x.trim()).filter(Boolean).slice(0, MAX_LINES);
    const title = typeof r.title === 'string' ? r.title.trim().slice(0, 200) : '';
    if (!r.is_recipe || ingredients.length < 2 || !title) return { none: true };
    const steps = (isStrings(r.steps) ? r.steps : []).map((x) => x.trim()).filter(Boolean).slice(0, MAX_STEPS);
    const prep = intOrNull(r.prep_min);
    const cook = intOrNull(r.cook_min);
    return {
      recipe: {
        title,
        ingredients,
        steps,
        servings: intOrNull(r.servings),
        prepMin: prep,
        cookMin: cook,
        totalMin: totalMinutes(intOrNull(r.total_min), prep, cook),
        imageUrl,
        tags,
        language: r.language === 'fr' || r.language === 'it' ? r.language : 'en',
      },
    };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) console.warn('import-recipe: AI rate limited');
    else if (e instanceof Anthropic.APIError) console.error(`import-recipe: AI error ${e.status}: ${e.message}`);
    else console.error('import-recipe: AI caption read failed', e);
    return { failed: true };
  }
}
