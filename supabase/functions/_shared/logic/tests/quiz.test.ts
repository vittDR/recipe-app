import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { RecipeClassification } from '../classify.ts';
import { platesOf } from '../plate.ts';
import { OFF_WEEKNIGHT, quizPrior, quizRelevance } from '../quiz.ts';
import { fitStyle, nextQuizCard, quizBeliefs, type QuizCandidate, STYLE_REGIONS } from '../style.ts';

interface Row {
  id: string; title: string; hasPhoto: boolean; features: string[]; facets: string[];
  classification: RecipeClassification; withoutOptional: RecipeClassification | null;
}
const library = (JSON.parse(readFileSync(new URL('./fixtures/library.json', import.meta.url), 'utf8')) as Row[])
  .map((r) => ({ ...r, plates: platesOf(r.classification, r.withoutOptional) }))
  .filter((r) => r.plates.length > 0);
const pool: QuizCandidate[] = library.map((r) => ({ id: r.id, plate: r.plates[0], features: r.features, facets: r.facets, hasPhoto: r.hasPhoto }));
const byId = new Map(library.map((r) => [r.id, r]));

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// What the deck filters read of a classification.
const cls = (heat: number) => ({
  cuisines: ['thai'], protein_groups: ['poultry'], protein_items: ['chicken thigh'], starch_bases: ['rice'], heat_level: heat,
}) as unknown as RecipeClassification;
const spicy = { classification: cls(2) };
const mild = { classification: cls(0) };

test('relevance: a dish over the usual time, or outside the usual filters, is less likely dealt', () => {
  const ctx = { maxMinutes: 30, filters: { spice: 'spicy' as const } };
  assert.equal(quizRelevance(spicy.classification, { total_min: 25 }, ctx), 1);
  assert.equal(quizRelevance(spicy.classification, { total_min: 50 }, ctx), OFF_WEEKNIGHT);
  assert.equal(quizRelevance(mild.classification, { total_min: 25 }, ctx), OFF_WEEKNIGHT);
  assert.equal(quizRelevance(mild.classification, { total_min: 50 }, ctx), OFF_WEEKNIGHT * OFF_WEEKNIGHT);
  // Nothing said: everything as likely.
  assert.equal(quizRelevance(mild.classification, { total_min: 90 }, {}), 1);
});

test('prior: a comfort mood and a lean goal are soft answers on kinds of plate; spice moves heat', () => {
  const hearty = STYLE_REGIONS.find((r) => r.id === 'hearty')!.plate;
  const light = STYLE_REGIONS.find((r) => r.id === 'light')!.plate;
  const comfort = quizPrior({ mood: 'comfort' });
  assert.ok(comfort.prior.some((o) => o.plate === hearty && o.y === 3));
  const lean = quizPrior({ goal: 'lean' });
  assert.ok(lean.prior.some((o) => o.plate === light && o.y === 3));
  assert.equal(quizPrior({ mood: 'any', goal: 'maintain' }).prior.length, 0);
  assert.ok(quizPrior({ filters: { spice: 'spicy' } }).featureMean('heat:2+') > 0);
  assert.ok(quizPrior({ filters: { spice: 'mild' } }).featureMean('heat:2+') < 0);
  assert.ok(quizPrior({ filters: { cuisines: ['middle_eastern'] } }).featureMean('cuisine:middle eastern') > 0);
});

test('the quiz starts out believing what onboarding said, and asks about it', () => {
  const { prior, featureMean } = quizPrior({ filters: { spice: 'spicy' } });
  const model = fitStyle(prior, [], { featureMean });
  const heat = quizBeliefs(model, pool).find((b) => b.id === 'heat:2+')!;
  assert.ok(heat.mean > 0);
  // Spicy dishes come up early, to confirm it (or not).
  const r = rng(3);
  const shown: { candidate: QuizCandidate; y: number }[] = [];
  for (let i = 0; i < 6; i++) shown.push({ candidate: nextQuizCard(pool, shown, [], r, { prior, featureMean })!, y: 3 });
  assert.ok(shown.some((s) => s.candidate.features.includes('heat:2+')), shown.map((s) => byId.get(s.candidate.id)!.title).join(', '));
});

test('dishes likely to be dealt are asked about first', () => {
  // Only dishes without spice are on the usual weeknight.
  const weighted = pool.map((c) => ({ ...c, relevance: c.features.includes('heat:0') ? 1 : OFF_WEEKNIGHT }));
  const r = rng(5);
  const shown: { candidate: QuizCandidate; y: number }[] = [];
  for (let i = 0; i < 10; i++) shown.push({ candidate: nextQuizCard(weighted, shown, [], r)!, y: 3 });
  const usual = shown.filter((s) => s.candidate.relevance === 1).length;
  assert.ok(usual >= 7, `${usual} of 10`);
});

test('a lead is followed up: after "not for me" on a fish dish, what it might be about is tested next', () => {
  const fish = library.find((r) => r.features.includes('protein:fish') && r.hasPhoto)!;
  const first = { candidate: pool.find((c) => c.id === fish.id)!, y: 0 };
  const r = rng(11);
  const shown = [first];
  for (let i = 0; i < 6; i++) {
    const c = nextQuizCard(pool, shown, [], r)!;
    // Whatever else: they like everything but fish.
    shown.push({ candidate: c, y: c.features.includes('protein:fish') ? 0 : 3 });
  }
  const titles = shown.map((s) => byId.get(s.candidate.id)!.title).join(', ');
  // The next cards often share a protein, dish, sauce, starch or cuisine with the dish turned down: one of them is the reason.
  const suspects = new Set(quizBeliefs(fitStyle([]), pool).map((b) => b.id).filter((f) => fish.features.includes(f)));
  const related = shown.slice(1).filter((s) => s.candidate.features.some((f) => suspects.has(f))).length;
  assert.ok(related >= 3, `${related} of 6: ${titles}`);
  // Fish itself comes back within a few cards.
  assert.ok(shown.slice(1, 5).some((s) => s.candidate.features.includes('protein:fish')), titles);
  // And once said twice, fish reads as disliked.
  const model = fitStyle(shown.map((s) => ({ plate: s.candidate.plate, features: s.candidate.features, y: s.y })));
  assert.ok(quizBeliefs(model, pool).find((b) => b.id === 'protein:fish')!.mean < 0);
});

test('beliefs: the six kinds of plate and common tastes, each with its doubt', () => {
  const beliefs = quizBeliefs(fitStyle([]), pool);
  assert.equal(beliefs.filter((b) => b.kind === 'style').length, STYLE_REGIONS.length);
  assert.ok(beliefs.some((b) => b.id === 'protein:poultry'));
  assert.ok(!beliefs.some((b) => b.id === 'garlic'), 'single ingredients are not beliefs');
  for (const b of beliefs) {
    assert.ok(b.doubt >= 0 && b.doubt <= 1);
    assert.equal(b.moved, 0);
  }
  const total = beliefs.reduce((s, b) => s + b.weight, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});
