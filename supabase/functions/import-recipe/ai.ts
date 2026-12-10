// Optional: Claude reads a social-media caption that the plain parser
// (logic/social.ts) couldn't lay out as a recipe: ingredients run together in
// a sentence, amounts after the names, a method told as a story. It is off
// unless the ANTHROPIC_API_KEY secret is set, so the app keeps running at €0
// by default. It only restructures what the caption says; a caption without a
// recipe (one that is spoken in the video) still gives nothing.

import Anthropic from 'npm:@anthropic-ai/sdk@^1.18.0';
import type { ExtractedRecipe } from '../_shared/logic/jsonld.ts';

export const aiEnabled = () => !!Deno.env.get('ANTHROPIC_API_KEY');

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

/** The recipe in a caption, read by Claude; null when there is none or the call fails. */
export async function aiRecipeFromCaption(caption: string, imageUrl: string | null, tags: string[]): Promise<ExtractedRecipe | null> {
  if (!aiEnabled()) return null;
  const client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      // Re-runs a declined request on a model the API picks, inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `<caption>\n${caption.slice(0, 8000)}\n</caption>` }],
    });
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return null;
    const r = JSON.parse(text.text) as AiRecipe;
    const ingredients = r.ingredients.map((s) => s.trim()).filter(Boolean);
    if (!r.is_recipe || ingredients.length < 2 || !r.title.trim()) return null;
    const positive = (n: number | null) => (typeof n === 'number' && n > 0 ? n : null);
    return {
      title: r.title.trim(),
      ingredients,
      steps: r.steps.map((s) => s.trim()).filter(Boolean),
      servings: positive(r.servings),
      prepMin: positive(r.prep_min),
      cookMin: positive(r.cook_min),
      totalMin: positive(r.total_min) ?? (positive(r.prep_min) || positive(r.cook_min) ? (r.prep_min ?? 0) + (r.cook_min ?? 0) : null),
      imageUrl,
      tags,
      language: r.language,
    };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) console.warn('import-recipe: AI rate limited');
    else if (e instanceof Anthropic.APIError) console.error(`import-recipe: AI error ${e.status}: ${e.message}`);
    else console.error('import-recipe: AI caption read failed', e);
    return null;
  }
}
