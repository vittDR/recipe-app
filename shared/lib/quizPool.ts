// The taste quiz's logic (the app's features/onboarding/TasteQuiz.tsx draws
// it): the dishes this person could be offered, earlier answers, the next dish
// (seeded, so the same answers pick the same one), and this visit's answers
// with undo, saved one after another. The screens draw the cards and route.
// Platform-free.
import { useMemo, useState } from 'react';
import { classifyColumns, classifyRow, type ClassifiableRow, type RecipeClassification } from '@logic/classify.ts';
import { fitsDiet } from '@logic/deck.ts';
import { missingAppliances, normaliseEquipment } from '@logic/facets.ts';
import { dietClassOf } from '@logic/ingredients.ts';
import { rowPlates } from '@logic/plate.ts';
import { recipeFeatures } from '@logic/preferences.ts';
import { ruleProductIds } from '@logic/products.ts';
import { quizFacets, type PairValue, type StarterVerdict } from '@logic/profile.ts';
import { quizPrior, quizRelevance } from '@logic/quiz.ts';
import {
  FREQUENCY, nextQuizCard, type PairObservation, QUIZ_CARDS, type QuizCandidate,
} from '@logic/style.ts';
import { useCatalog, useLive, useSave } from '@platform/hooks';
import { useSession } from '@platform/session';
import { must, supabase } from '@platform/supabase';
import { selectAll } from './api.ts';
import { householdDefaults } from './deckSettings.ts';
import { useGroceryCatalog, useIngredientGroups } from './products.ts';
import { useCardFlight, useSerial } from './swipeQueue.ts';
import type { Recipe, TasteRule, Verdict } from './types.ts';
import { dietOf } from './diet.ts';
import { mulberry32 } from '@logic/random.ts';

export type QuizRow = Omit<ClassifiableRow, 'recipe_ingredients' | 'steps'> & Pick<Recipe, 'id' | 'image_path' | 'language' | 'translations' | 'title' | 'tags' | 'steps' | 'kcal_per_serving' | 'protein_g_per_serving'> & {
  recipe_ingredients: (ClassifiableRow['recipe_ingredients'][number] & { product_id: string | null })[];
};
/** A dish the quiz can show: the picker's candidate, and what the card displays. */
export type QuizDish = QuizCandidate & { row: QuizRow; classification: RecipeClassification };
type SignalRow = { recipe_id: string | null; other_recipe_id: string | null; kind: 'starter' | 'pair' | 'style'; value: string };

/** One answer this visit: the deck's verdicts (no "sometimes" any more). */
type Decision = { dish: QuizDish; value: Verdict };

/** The library's dishes, this person's rules and their earlier quiz answers. */
export async function loadQuiz(userId: string) {
  const [r, rules, signals] = await Promise.all([
    selectAll<QuizRow>((from, to) => supabase.from('library_recipes')
      .select(`id, image_path, language, kcal_per_serving, protein_g_per_serving, ${classifyColumns('product_id')}`)
      .order('id').range(from, to)),
    supabase.from('taste_rules').select('*').eq('user_id', userId),
    supabase.from('taste_signals').select('recipe_id, other_recipe_id, kind, value').eq('user_id', userId).in('kind', ['starter', 'pair', 'style']),
  ]);
  return { recipes: r, rules: must(rules) as TasteRule[], signals: must(signals) as SignalRow[] };
}

export interface QuizOptions {
  /** An answer was kept (a haptic, a vibration). */
  onAnswer?: () => void;
  /** Undo was pressed. */
  onUndo?: () => void;
}

export function useTasteQuiz({ onAnswer, onUndo }: QuizOptions = {}) {
  const { userId, household, goals } = useSession();
  const catalog = useCatalog();
  const { data: grocery } = useGroceryCatalog(household!.id);
  const { data: groups } = useIngredientGroups();
  const save = useSave();

  const { data } = useLive(`quiz:${userId}`, () => loadQuiz(userId!));

  // What onboarding said about the usual weeknight and this person's goal.
  const context = useMemo(() => {
    const d = householdDefaults(household);
    return { maxMinutes: d.maxMinutes, mood: d.mood, filters: d.filters, goal: goals?.goal ?? null };
  }, [household, goals?.goal]);
  const prior = useMemo(() => quizPrior(context), [context]);

  // Dishes the person could actually be offered (diet and never rules), with their plates and features.
  const equipment = household?.equipment;
  const pool = useMemo(() => {
    if (!data || !catalog) return null;
    const diet = dietOf(data.rules);
    // A rule on a group ("Pork (all)") rules out every item of it.
    const never = new Set(ruleProductIds(data.rules.filter((x) => x.kind === 'never'), groups ?? [],
      (i) => grocery?.index.ofIngredient(i)?.id));
    const dishes: QuizDish[] = [];
    for (const r of data.recipes) {
      if (!fitsDiet(dietClassOf(r.recipe_ingredients.map((i) => catalog.find(i.name))), diet, r.tags ?? [])) continue;
      if (r.recipe_ingredients.some((i) => !i.optional && i.product_id && never.has(i.product_id))) continue;
      // Not a dish this kitchen can make (no oven, no air fryer…): never dealt, so not asked about.
      if (missingAppliances(normaliseEquipment(r.equipment), equipment).length) continue;
      const classification = classifyRow(r, catalog);
      const plates = rowPlates(r, catalog, classification);
      if (!plates.length) continue;
      dishes.push({
        id: r.id, row: r, classification, plate: plates[0], hasPhoto: !!r.image_path,
        features: recipeFeatures(r.tags ?? [], r.recipe_ingredients, classification), facets: quizFacets(classification),
        relevance: quizRelevance(classification, r, context),
      });
    }
    return dishes;
  }, [data, catalog, groups, grocery, equipment, context]);
  const byId = useMemo(() => new Map((pool ?? []).map((d) => [d.id, d])), [pool]);

  const [seed] = useState(() => Math.floor(Math.random() * 1e9));
  // The intro shows first.
  const [started, setStarted] = useState(false);
  // The card flying out after a choice, or back in on undo, as on a deck.
  const { leaving, returning, setReturning, send, landed } = useCardFlight();
  const [history, setHistory] = useState<Decision[]>([]);
  // Answer writes, one after another, so an undo lands after the answer it takes back.
  const serial = useSerial();
  // The card opened into its recipe page.
  const [expanded, setExpanded] = useState(false);

  // Earlier answers (a retaken quiz builds on them), as this visit leaves them.
  const earlier = useMemo(() => {
    const cards = new Map<string, string>();
    const pairs = new Map<string, { a: string; b: string; value: string }>();
    for (const s of data?.signals ?? []) {
      if (s.kind === 'starter' && s.recipe_id) cards.set(s.recipe_id, s.value);
      if (s.kind === 'pair' && s.recipe_id && s.other_recipe_id) pairs.set(`${s.recipe_id}:${s.other_recipe_id}`, { a: s.recipe_id, b: s.other_recipe_id, value: s.value });
    }
    return { cards, pairs };
  }, [data]);

  /** Every quiz answer so far, earlier ones and this visit's, as the model reads them. */
  const answers = useMemo(() => {
    const cards = new Map([...earlier.cards].map(([id, v]) => [id, v as StarterVerdict]));
    const pairs = new Map([...earlier.pairs].map(([k, p]) => [k, { ...p, value: p.value as PairValue }]));
    for (const d of history) cards.set(d.dish.id, d.value);
    const shown = [...cards].flatMap(([id, v]) => {
      const dish = byId.get(id);
      return dish ? [{ candidate: dish as QuizCandidate, y: FREQUENCY[v] }] : [];
    });
    const pairObs: PairObservation[] = [...pairs.values()].flatMap((p) => {
      const a = byId.get(p.a);
      const b = byId.get(p.b);
      return a && b ? [{ a: a.plate, b: b.plate, choice: p.value }] : [];
    });
    return { cards, pairs, shown, pairObs };
  }, [earlier, history, byId]);

  const step = history.length;

  // What to ask next: a dish, or nothing left.
  const next = useMemo((): { kind: 'card'; dish: QuizDish } | null => {
    if (!pool) return null;
    const random = mulberry32(seed + history.length);
    const options = { prior: prior.prior, featureMean: prior.featureMean };
    if (history.length < QUIZ_CARDS) {
      // Dishes not answered before first; on a quiz retaken many times, earlier ones again.
      const thisVisit = new Set(history.map((d) => d.dish.id));
      const fresh = nextQuizCard(pool, answers.shown, answers.pairObs, random, options);
      const again = fresh ?? nextQuizCard(pool.filter((d) => !thisVisit.has(d.id)),
        answers.shown.filter((s) => thisVisit.has(s.candidate.id)), answers.pairObs, random, options);
      if (again) return { kind: 'card', dish: again as QuizDish };
    }
    return null;
  }, [pool, seed, history, answers, prior]);

  // The last card answered: on to the next step (or back to the profile).
  const ended = !!pool && !next && history.length > 0;

  // Saves this visit's answers in one go (each was also saved as it was given): what the loader waits for.
  const saveAll = async () => {
    await serial.idle();
    if (!history.length) return;
    const { error } = await supabase.from('taste_signals').upsert(
      history.map((d) => ({ user_id: userId, recipe_id: d.dish.id, kind: 'starter', value: d.value })),
      { onConflict: 'user_id,key' },
    );
    if (error) throw error;
  };

  const write = (run: () => PromiseLike<unknown>) => void serial.run(run);
  const keep = (dish: QuizDish, value: Verdict) => {
    setExpanded(false);
    onAnswer?.();
    setHistory((h) => [...h, { dish, value }]);
    // In the background: a lost answer only makes the profile a little thinner (the loader saves them all again).
    write(() => save(supabase.from('taste_signals').upsert(
      { user_id: userId, recipe_id: dish.id, kind: 'starter', value },
      { onConflict: 'user_id,key' },
    )));
  };

  /**
   * As on a deck: the card is thrown off the way it was sent (a favourite lifts, glows and flies up),
   * then the answer is kept. False when there is no card (or one is still leaving).
   */
  const answer = (verdict: Verdict): boolean => {
    if (!next || leaving) return false;
    const card = next.dish;
    if (expanded) {
      // From the recipe page: straight to the next card.
      keep(card, verdict);
      return true;
    }
    send({ id: card.id, verdict }, () => keep(card, verdict));
    return true;
  };
  // The deck's undo: the last answer comes back, flying in from where it went, and is taken back.
  const undo = () => {
    const last = history.at(-1);
    if (!last || leaving) return;
    setExpanded(false);
    onUndo?.();
    setHistory((h) => h.slice(0, -1));
    setReturning({ id: last.dish.id, verdict: last.value });
    const before = earlier.cards.get(last.dish.id);
    write(() => save(before
      ? supabase.from('taste_signals').upsert({ user_id: userId, recipe_id: last.dish.id, kind: 'starter', value: before }, { onConflict: 'user_id,key' })
      : supabase.from('taste_signals').delete().eq('user_id', userId!).eq('kind', 'starter').eq('recipe_id', last.dish.id)));
  };
  const canUndo = history.length > 0 && !leaving;

  return { pool, next, ended, step, started, setStarted, expanded, setExpanded, leaving, returning, landed, answer, undo, canUndo, saveAll };
}
