// Style + taste (docs/taste-profiles.md): how often someone wants a dish,
// from what they said about others. Every answer is a frequency on one scale
// (FREQUENCY: not for me 0 … a favourite 4), and a dish's expected frequency
// is
//
//   F(r) = clamp( level + s(plate_r) + t(features_r), 0, 4 )
//
// fitted as one additive Gaussian process:
// - level: how often they want dinners in general, from a prior of 2 (between
//   now and then and regularly). Learned with the rest, so an answer about one
//   kind of plate moves that plate most and the level only a little.
// - s, style: how often they want a plate like this (plate.ts), whatever is
//   in it. A smooth function over plate space: a linear trend plus a
//   squared-exponential kernel, so a few answers give a broad trend and more
//   answers add detail.
// - t, taste: how much what's in the dish moves that. A sum of one effect per
//   feature (dish:curry, protein:fish, cuisine:thai, flavour:citrus,
//   family:mushrooms, an ingredient…), each with a prior by kind of feature,
//   so a dish family can matter a lot and a single ingredient only a little.
//   Each dish also has an effect of its own (recipe:<id>), which nothing
//   about other dishes explains; its prior mean can come from what other
//   households thought of it (population.ts), so a dish most people love
//   starts a little ahead.
// Fitting both at once (not one after the other) is what lets a pass on a cod
// curry be put down to fish or to richness by the other answers. The posterior
// variance says where the model is unsure, which is what the quiz asks about
// next. Contrast pairs ("which one on a weeknight?", two dishes with the same
// protein) are observations of the difference between two plates: they only
// teach s.
//
// Pure and deterministic, apart from the injected random of the quiz.

import { PLATE_AXES, type Plate, plateDistance } from './plate.ts';
import { dishFeature, PROFILE_HALF_LIFE_DAYS, type Signal, type StyleLevel } from './profile.ts';
import { DAY_MS, decay } from './time.ts';
import { clampFrequency, MAX_FREQUENCY } from './frequency.ts';

/** A quiz answer's frequency: not for me, now and then, regularly, a favourite. */
export const FREQUENCY = { pass: 0, sometimes: 1, yes: 3, must: 4 } as const;
export { clampFrequency, MAX_FREQUENCY };

/** One thing someone said about a dish, on the frequency scale. */
export interface Observation {
  plate: Plate;
  features: string[];
  /** 0..4 */
  y: number;
  /** Fades and signal kinds weigh observations; a quiz answer is 1. */
  weight?: number;
}

/** "On a normal weeknight, which one?": a is the first dish, b the second. */
export type PairChoice = 'a' | 'b' | 'either' | 'neither';
export interface PairObservation {
  a: Plate;
  b: Plate;
  choice: PairChoice;
  weight?: number;
}

/** Where the level starts before anything is said: between now and then (1) and regularly (3). */
export const PRIOR_LEVEL = 2;

export interface StyleOptions {
  /** Prior variance of the level. */
  levelVariance?: number;
  /** Width of the style kernel, in plate distance (plate.ts: far corners are 1 apart). */
  lengthscale?: number;
  /** Prior variance of the style's smooth part. */
  styleVariance?: number;
  /** Prior variance of the linear trend's slope along each axis (frequency points per unit). */
  trendVariance?: number;
  /** Multiplies every feature's prior variance (TASTE_VARIANCE). */
  tasteScale?: number;
  /** Noise variance of one answer: the four answers are coarse, and a dish is more than its features. */
  noise?: number;
  /** Frequency points between the chosen plate and the other in a pair. */
  pairStep?: number;
  /**
   * Prior mean of a feature's effect, 0 when absent: what other people's
   * answers say about a dish (recipe:<id>, population.ts).
   */
  featureMean?: (feature: string) => number;
  /** Prior variances by kind of feature, over TASTE_VARIANCE (tuning, scripts/taste-sim.ts). */
  variance?: Partial<Record<string, number>>;
}
export const STYLE_DEFAULTS: Required<StyleOptions> = {
  levelVariance: 1, lengthscale: 0.15, styleVariance: 1, trendVariance: 4, tasteScale: 1, noise: 1, pairStep: 1.5,
  featureMean: () => 0,
  variance: {},
};

/**
 * Prior variance of one feature's effect, by kind: how far one feature can
 * move a dish's frequency (√ of it, in frequency points). Plain features are
 * ingredients and tags, and a dish has many: each says little. A cuisine, the
 * cut of the protein (cut:chicken thigh), a family of ingredients
 * (family:mushrooms) or a flavour note (flavour:citrus) can say a lot more.
 * recipe: is the dish's own effect, about the sd of what's left once
 * everything else is known (docs/taste-profiles.md, simulation).
 */
export const TASTE_VARIANCE: Record<string, number> = {
  dish: 1, protein: 1, sauce: 0.5, starch: 0.4, heat: 0.8, method: 0.15, plain: 0.08,
  // Tuned in the simulation (docs/taste-profiles.md §7): larger, with a quiz's worth of answers, they
  // spread what was said too thin and did worse than without them.
  cuisine: 0.08, cut: 0.08, family: 0.1, flavour: 0.06, effort: 0.05, recipe: 0.1,
  // Hands-on work, graded like heat (classify.ts effortLevelOf): "almost no effort" is a taste that matters.
  work: 0.4,
};
/**
 * Features that describe the plate rather than what's in it: style already
 * says them, so taste leaves them out and they don't count twice.
 */
export const PLATE_FEATURE = /^(goal:|intent:|texture:|sauce:(cream|cheese|mayonnaise)$|method:deep_fried$)/;

const groupOf = (f: string) => {
  const i = f.indexOf(':');
  return i < 0 ? 'plain' : f.slice(0, i);
};
/** Namespaced features that stand for a plain one: "cuisine:thai" is "thai", "cut:prawns" is "prawns". */
const TWIN = /^(cuisine|cut):(.+)$/;
/** The features taste is learned on, deduplicated; a plain feature with a namespaced twin is learned once, as the twin. */
export const tasteFeatures = (features: string[]) => {
  const all = new Set(features);
  const twins = new Set(features.flatMap((f) => TWIN.exec(f)?.[2] ?? []));
  return [...all].filter((f) => !PLATE_FEATURE.test(f) && groupOf(f) in TASTE_VARIANCE && !twins.has(f));
};
export { dishFeature };

const clampF = clampFrequency;

/** Where the linear trend is centred: about the library's middle plate. */
const MIDDLE: Plate = { protein: 0.4, rich: 0.3, veg: 0.55, carb: 0.6 };

// ---------------------------------------------------------------------------
// Linear algebra: Cholesky of a small symmetric positive-definite matrix
// ---------------------------------------------------------------------------

function cholesky(A: number[][]): number[][] {
  const n = A.length;
  const L = A.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(sum, 1e-9)) : sum / L[j][j];
    }
  }
  return L;
}
/** L⁻¹ b (forward substitution). */
function forward(L: number[][], b: number[]): number[] {
  const x = new Array<number>(b.length);
  for (let i = 0; i < b.length; i++) {
    let sum = b[i];
    for (let k = 0; k < i; k++) sum -= L[i][k] * x[k];
    x[i] = sum / L[i][i];
  }
  return x;
}
/** L⁻ᵀ b (back substitution). */
function backward(L: number[][], b: number[]): number[] {
  const n = b.length;
  const x = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let k = i + 1; k < n; k++) sum -= L[k][i] * x[k];
    x[i] = sum / L[i][i];
  }
  return x;
}

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

export interface StyleModel {
  /** Style: how often they want a plate like this, mean included, 0..4 (not clamped). */
  style(p: Plate): number;
  /** Posterior variance of the style at this plate: high where little was said near it. */
  styleVariance(p: Plate): number;
  /** Taste: frequency points the dish's contents add or take away. */
  taste(features: string[]): number;
  /** Posterior variance of the taste of these contents. */
  tasteVariance(features: string[]): number;
  /** Each feature's learned effect, with how many answers it rests on. */
  tasteWeights: Map<string, { t: number; n: number }>;
  /** Expected frequency of a dish, 0..4: its best plate (as written, or without optional lines). */
  frequency(plates: Plate[], features: string[]): number;
  /** The same before clamping to 0..4: still ranks dishes that are all "a favourite". */
  rawFrequency(plates: Plate[], features: string[]): number;
  /** Posterior variance of a dish's frequency, before clamping. */
  variance(plate: Plate, features: string[]): number;
  /** 0..1: how much of the prior uncertainty about a dish is left (1 = nothing said about anything like it). */
  uncertainty(plate: Plate, features: string[]): number;
  /** A dish, prepared for posterior covariances between many dishes (dishCovariance). */
  dish(plate: Plate, features: string[]): ModelDish;
  /**
   * Part of a dish: a plate alone (its style, level included) when features is
   * empty, or what features add (taste only) when plate is null. What the
   * quiz checks its beliefs on: "light plates: regularly?", "spicy: liked?".
   */
  probe(plate: Plate | null, features: string[]): ModelDish;
  /** Posterior mean of a dish or a probe. */
  predict(d: ModelDish): number;
  /** Posterior covariance of two dishes' frequencies: how much an answer on one says about the other. */
  dishCovariance(a: ModelDish, b: ModelDish): number;
  /** The learned level: how often they want an average dinner, what style and taste are measured from. */
  mean: number;
}

/** A dish as dishCovariance reads it. */
export interface ModelDish {
  plate: Plate | null;
  feats: Set<string>;
  v: number[];
  /** Variance before any answer. */
  prior: number;
}

/** One training point of the process: a dish (plate and features), or a pair's difference. */
type Point = { kind: 'dish'; plate: Plate; features: string[] } | { kind: 'pair'; a: Plate; b: Plate };

/** Fits style and taste to what someone said. */
export function fitStyle(obs: Observation[], pairs: PairObservation[] = [], options: StyleOptions = {}): StyleModel {
  const o = { ...STYLE_DEFAULTS, ...options };
  const wOf = (x: { weight?: number }) => x.weight ?? 1;

  // The level is part of the style kernel (a constant), so pairs, which compare two plates, leave it alone.
  const kPlate = (a: Plate, b: Plate) => {
    const d = plateDistance(a, b);
    let lin = 0;
    for (const axis of PLATE_AXES) lin += (a[axis] - MIDDLE[axis]) * (b[axis] - MIDDLE[axis]);
    return o.levelVariance + o.trendVariance * lin + o.styleVariance * Math.exp(-(d * d) / (2 * o.lengthscale * o.lengthscale));
  };
  const fv = (f: string) => o.tasteScale * (o.variance[groupOf(f)] ?? TASTE_VARIANCE[groupOf(f)]);
  const fm = (fs: Set<string>) => {
    let s = 0;
    for (const f of fs) s += o.featureMean(f);
    return s;
  };
  const kTaste = (a: Set<string>, b: Set<string>) => {
    let s = 0;
    for (const f of a) if (b.has(f)) s += fv(f);
    return s;
  };

  const points: (Point & { y: number; noise: number; feats?: Set<string> })[] = [
    ...obs.map((x) => ({
      kind: 'dish' as const, plate: x.plate, features: x.features, feats: new Set(tasteFeatures(x.features)),
      y: x.y - PRIOR_LEVEL, noise: o.noise / wOf(x),
    })).map((p) => ({ ...p, y: p.y - fm(p.feats) })),
    ...pairs.flatMap((pr) => {
      const step = pr.choice === 'a' ? o.pairStep : pr.choice === 'b' ? -o.pairStep : 0;
      const out: (Point & { y: number; noise: number; feats?: Set<string> })[] = [
        { kind: 'pair', a: pr.a, b: pr.b, y: step, noise: o.noise / wOf(pr) },
      ];
      // "Neither" also says both are now and then at most: style only, as the dishes' contents were matched.
      if (pr.choice === 'neither') {
        const y = FREQUENCY.sometimes - PRIOR_LEVEL;
        out.push({ kind: 'dish', plate: pr.a, features: [], feats: new Set(), y, noise: (2 * o.noise) / wOf(pr) },
          { kind: 'dish', plate: pr.b, features: [], feats: new Set(), y, noise: (2 * o.noise) / wOf(pr) });
      }
      return out;
    }),
  ];
  const n = points.length;

  /** Covariance of the style part between a plate and a training point. */
  const sCov = (p: Plate, q: (typeof points)[number]) =>
    q.kind === 'dish' ? kPlate(p, q.plate) : kPlate(p, q.a) - kPlate(p, q.b);
  /** Covariance of the taste part between features and a training point (pairs have none). */
  const tCov = (fs: Set<string>, q: (typeof points)[number]) => (q.kind === 'dish' ? kTaste(fs, q.feats!) : 0);
  const pointCov = (p: (typeof points)[number], q: (typeof points)[number]) => {
    if (p.kind === 'dish') return sCov(p.plate, q) + tCov(p.feats!, q);
    return sCov(p.a, q) - sCov(p.b, q);
  };

  const K = points.map((p, i) => points.map((q, j) => (j <= i ? pointCov(p, q) : 0)));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) K[j][i] = K[i][j];
    K[i][i] += points[i].noise;
  }
  const L = n ? cholesky(K) : [];
  const z = n ? forward(L, points.map((p) => p.y)) : [];
  const alpha = n ? backward(L, z) : [];

  const sVec = (p: Plate) => points.map((q) => sCov(p, q));
  const tVec = (fs: Set<string>) => points.map((q) => tCov(fs, q));
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
  const explained = (k: number[]) => {
    if (!n) return 0;
    const v = forward(L, k);
    return dot(v, v);
  };
  const priorTaste = (fs: Set<string>) => [...fs].reduce((s, f) => s + fv(f), 0);
  const probe = (plate: Plate | null, features: string[]): ModelDish => {
    const feats = new Set(tasteFeatures(features));
    const k = points.map((q) => (plate ? sCov(plate, q) : 0) + tCov(feats, q));
    return { plate, feats, v: n ? forward(L, k) : [], prior: (plate ? kPlate(plate, plate) : 0) + priorTaste(feats) };
  };

  const style = (p: Plate) => PRIOR_LEVEL + dot(sVec(p), alpha);
  const mean = PRIOR_LEVEL + points.reduce((sum, q, i) => sum + (q.kind === 'dish' ? o.levelVariance * alpha[i] : 0), 0);
  const tasteOf = (fs: Set<string>) => fm(fs) + dot(tVec(fs), alpha);
  const taste = (features: string[]) => tasteOf(new Set(tasteFeatures(features)));
  const raw = (plates: Plate[], features: string[]) =>
    (plates.length ? Math.max(...plates.map(style)) : mean) + taste(features);

  const tasteWeights = new Map<string, { t: number; n: number }>();
  for (const q of points) {
    for (const f of q.feats ?? []) if (!tasteWeights.has(f)) tasteWeights.set(f, { t: o.featureMean(f), n: 0 });
  }
  points.forEach((q, i) => {
    if (q.kind !== 'dish') return;
    for (const f of q.feats!) {
      const e = tasteWeights.get(f) ?? { t: 0, n: 0 };
      e.t += fv(f) * alpha[i];
      e.n += 1;
      tasteWeights.set(f, e);
    }
  });

  return {
    style,
    styleVariance: (p) => Math.max(0, kPlate(p, p) - explained(sVec(p))),
    taste,
    tasteVariance: (features) => {
      const fs = new Set(tasteFeatures(features));
      return Math.max(0, priorTaste(fs) - explained(tVec(fs)));
    },
    tasteWeights,
    frequency: (plates, features) => clampF(raw(plates, features)),
    rawFrequency: raw,
    variance: (plate, features) => {
      const fs = new Set(tasteFeatures(features));
      const k = sVec(plate).map((v, i) => v + tCov(fs, points[i]));
      return Math.max(0, kPlate(plate, plate) + priorTaste(fs) - explained(k));
    },
    uncertainty: (plate, features) => {
      const fs = new Set(tasteFeatures(features));
      const prior = kPlate(plate, plate) + priorTaste(fs);
      const k = sVec(plate).map((v, i) => v + tCov(fs, points[i]));
      return prior > 0 ? Math.sqrt(Math.max(0, prior - explained(k)) / prior) : 0;
    },
    dish: (plate, features) => probe(plate, features),
    probe: (plate, features) => probe(plate, features),
    predict: (d) => (d.plate ? PRIOR_LEVEL : 0) + fm(d.feats) + (n ? dot(d.v, z) : 0),
    dishCovariance: (a, b) => (a.plate && b.plate ? kPlate(a.plate, b.plate) : 0) + kTaste(a.feats, b.feats) - dot(a.v, b.v),
    mean,
  };
}

// ---------------------------------------------------------------------------
// The quiz: which card next
// ---------------------------------------------------------------------------

export interface QuizCandidate {
  id: string;
  plate: Plate;
  features: string[];
  /** What the card should vary on for taste (profile.ts quizFacets). */
  facets: string[];
  hasPhoto?: boolean;
  /**
   * How likely the dish is to be dealt to this person, 0..1 (1 when nothing
   * says otherwise): from what they said in onboarding (quizRelevance). The
   * quiz asks about, and learns for, the dishes they'll actually see.
   */
  relevance?: number;
}

export const QUIZ_CARDS = 26;
/** Cards answered before the person may stop. */
export const QUIZ_MIN = 20;
/** Library dishes the information of a card is measured on (a random sample, for speed). */
export const QUIZ_REFERENCE = 150;

export interface QuizOptions extends StyleOptions {
  /** How many first cards only map plate space (farthest plate first); 0 to go by information from the start. */
  anchors?: number;
  /**
   * How the next card is picked. 'beliefs' (the default): the card that best
   * confirms or overturns what the answers so far suggest (quizBeliefs).
   * 'variance': the card that most reduces uncertainty over the whole library.
   */
  picker?: 'beliefs' | 'variance';
  /** Beliefs picker: FOLLOW_UP and STYLE_SHARE, for tuning (scripts/taste-sim.ts). */
  followUp?: number;
  followUpStyle?: number;
  styleShare?: number;
  /**
   * What onboarding said, as soft answers on plates (a comfort mood: hearty
   * plates regularly). They steer the picker only, at a fraction of an
   * answer's weight (QUIZ_PRIOR_WEIGHT); the profile is learned from answers.
   */
  prior?: Observation[];
}

function facetGain(c: QuizCandidate, seen: Map<string, number>) {
  return c.facets.reduce((s, f) => s + 1 / (1 + 2 * (seen.get(f) ?? 0)), 0);
}

// ---------------------------------------------------------------------------
// What the quiz believes so far
// ---------------------------------------------------------------------------

/**
 * Kinds of feature the quiz forms beliefs on: what a person can say they like
 * or not at a glance (a curry, fish, spicy, creamy, rice, Indian, mushrooms).
 * Single ingredients, methods and flavour notes are learned along the way.
 */
const BELIEF_KINDS = /^(dish|protein|sauce|starch|family|cuisine):|^heat:2\+$|^work:[12]\+$/;
/** Broad cuisines only, as on the cards (profile.ts quizFacets). */
const BELIEF_CUISINES = new Set(['asian', 'mediterranean', 'middle eastern', 'african', 'french', 'italian', 'indian', 'mexican', 'american', 'british']);
/** A taste is a belief worth checking when this share of the dishes (by relevance) have it. */
const BELIEF_MIN_SHARE = 0.04;
/** A taste counts as liked (or disliked) past this many frequency points; under it, it doesn't matter much. */
export const TASTE_CLEAR = 0.5;
/** Weight of the style beliefs (the six kinds of plate) against the taste ones, in total. */
export const STYLE_SHARE = 0.5;
/**
 * How much more a belief the answers have moved counts than an untouched one,
 * per prior sd it moved: a lead is followed up (confirmed or overturned)
 * before new ground is broken. 0: every doubt counts the same.
 */
export const FOLLOW_UP = 30;
/** The same for kinds of plate, measured against the overall level (which every answer moves). */
export const FOLLOW_UP_STYLE = 10;

/** One thing the quiz is finding out: how often a kind of plate, or how much a taste moves a dish. */
export interface Belief {
  id: string;
  kind: 'style' | 'taste';
  /** Posterior mean: a frequency (style) or frequency points (taste). */
  mean: number;
  sd: number;
  /** 0..1: how likely the answers so far put it on the wrong side of a line (regularly / now and then / rarely; liked / neutral / disliked). */
  doubt: number;
  /** How much of the library it is about. */
  weight: number;
  /**
   * How far onboarding and the answers moved it, in prior sds: from where it
   * stands before anything is said (`base`), a kind of plate against the
   * overall level. 0 without a base.
   */
  moved: number;
  probe: ModelDish;
}

/** Standard normal cdf (Abramowitz & Stegun 7.1.26). */
function phi(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
/** How likely a value is on the wrong side of the nearest line. */
const doubtOf = (mean: number, sd: number, lines: number[]) =>
  sd <= 0 ? 0 : Math.min(1, 2 * Math.min(...lines.map((l) => phi(-Math.abs(mean - l) / sd))));

/**
 * What the model believes about this person: the style of each kind of plate
 * (STYLE_REGIONS, the summary they'll see), and the effect of each common
 * taste in the pool (BELIEF_KINDS), each with how sure it is.
 */
export function quizBeliefs(model: StyleModel, pool: QuizCandidate[], styleShare = STYLE_SHARE, base?: StyleModel): Belief[] {
  const moved = (d: ModelDish, mean: number, style: boolean) => {
    if (!base || d.prior <= 0) return 0;
    const before = base.predict(base.probe(d.plate, [...d.feats]));
    const shift = style ? (mean - model.mean) - (before - base.mean) : mean - before;
    return Math.abs(shift) / Math.sqrt(d.prior);
  };
  const rel = (c: QuizCandidate) => c.relevance ?? 1;
  const total = pool.reduce((s, c) => s + rel(c), 0) || 1;
  const share = new Map<string, number>();
  for (const c of pool) {
    for (const f of new Set(tasteFeatures(c.features))) {
      if (!BELIEF_KINDS.test(f)) continue;
      if (f.startsWith('cuisine:') && !BELIEF_CUISINES.has(f.slice(8))) continue;
      share.set(f, (share.get(f) ?? 0) + rel(c) / total);
    }
  }
  const tastes = [...share].filter(([, x]) => x >= BELIEF_MIN_SHARE);
  const tasteTotal = tastes.reduce((s, [, x]) => s + Math.sqrt(x), 0) || 1;
  const beliefs: Belief[] = STYLE_REGIONS.map((r) => {
    const probe = model.probe(r.plate, []);
    const mean = model.predict(probe);
    const sd = Math.sqrt(Math.max(0, model.dishCovariance(probe, probe)));
    return {
      id: r.id, kind: 'style', mean, sd, doubt: doubtOf(mean, sd, [0.5, 2]), weight: styleShare / STYLE_REGIONS.length,
      moved: moved(probe, mean, true), probe,
    };
  });
  for (const [f, x] of tastes) {
    const probe = model.probe(null, [f]);
    const mean = model.predict(probe);
    const sd = Math.sqrt(Math.max(0, model.dishCovariance(probe, probe)));
    beliefs.push({
      id: f, kind: 'taste', mean, sd, doubt: doubtOf(mean, sd, [-TASTE_CLEAR, TASTE_CLEAR]),
      weight: ((1 - styleShare) * Math.sqrt(x)) / tasteTotal, moved: moved(probe, mean, false), probe,
    });
  }
  return beliefs;
}

/** An onboarding prior counts this much of an answer. */
export const QUIZ_PRIOR_WEIGHT = 0.3;

/**
 * The next quiz card.
 *
 * 'beliefs' (default): after each answer the model is refitted and reads
 * what it now believes (quizBeliefs): how often each kind of plate, and
 * whether each common taste is liked. The next card is the one whose answer
 * would settle most doubt about those beliefs: Σ over beliefs of weight ×
 * doubt × the share of the belief's variance the answer removes
 * (cov(card, belief)² / ((var(card) + noise) · var(belief))). A "yes" to a
 * spicy chicken curry leaves "spicy" and "curry" half-believed, so a spicy
 * dish that isn't a curry, or a mild curry, comes next to tell them apart;
 * what's already clear isn't asked again. Dishes the person is likely to be
 * dealt (relevance) count more.
 *
 * 'variance': the one whose answer would most reduce what the model doesn't
 * know about the rest of the library (integrated variance reduction).
 *
 * Optionally, the first `anchors` cards just spread over plate space.
 */
export function nextQuizCard(
  pool: QuizCandidate[],
  shown: { candidate: QuizCandidate; y: number }[],
  pairs: PairObservation[] = [],
  random: () => number = Math.random,
  options: QuizOptions = {},
): QuizCandidate | null {
  const seenIds = new Set(shown.map((s) => s.candidate.id));
  const left = pool.filter((c) => !seenIds.has(c.id));
  if (left.length === 0) return null;
  const photo = left.some((c) => c.hasPhoto) ? left.filter((c) => c.hasPhoto) : left;
  const seen = new Map<string, number>();
  for (const s of shown) for (const f of s.candidate.facets) seen.set(f, (seen.get(f) ?? 0) + 1);

  let best: QuizCandidate | null = null;
  let bestScore = -Infinity;
  if (shown.length < (options.anchors ?? 0)) {
    for (const c of photo) {
      const far = shown.length ? Math.min(...shown.map((s) => plateDistance(c.plate, s.candidate.plate))) : 1;
      const score = far + 0.03 * facetGain(c, seen) + 0.02 * random();
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  const prior = (options.prior ?? []).map((o) => ({ ...o, weight: (o.weight ?? 1) * QUIZ_PRIOR_WEIGHT }));
  const model = fitStyle([...prior, ...shown.map((s) => ({ plate: s.candidate.plate, features: s.candidate.features, y: s.y }))], pairs, options);
  const noise = options.noise ?? STYLE_DEFAULTS.noise;
  // A dish unlikely to be dealt still teaches something, but is asked about less.
  const relevance = (c: QuizCandidate) => 0.25 + 0.75 * (c.relevance ?? 1);

  if ((options.picker ?? 'beliefs') === 'beliefs') {
    const follow = options.followUp ?? FOLLOW_UP;
    const followStyle = options.followUpStyle ?? FOLLOW_UP_STYLE;
    // Where things stand before anything is said: what moved since, from onboarding or answers, is a lead.
    const base = fitStyle([], [], { ...options, featureMean: () => 0 });
    const beliefs = quizBeliefs(model, pool, options.styleShare, base).filter((b) => b.doubt > 0.01 && b.sd > 0)
      .map((b) => ({ ...b, w: b.weight * b.doubt * (1 + (b.kind === 'taste' ? follow : followStyle) * b.moved) / (b.sd * b.sd) }));
    for (const c of photo) {
      const d = model.dish(c.plate, c.features);
      const v = model.dishCovariance(d, d) + noise;
      let gain = 0;
      for (const b of beliefs) gain += (b.w * model.dishCovariance(d, b.probe) ** 2) / v;
      const score = gain * relevance(c) * (1 + 0.02 * random());
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  const reference = sampleWeighted(left, QUIZ_REFERENCE, random).map((c) => model.dish(c.plate, c.features));
  for (const c of photo) {
    const d = model.dish(c.plate, c.features);
    const v = model.dishCovariance(d, d);
    const gain = reference.reduce((sum, r) => sum + model.dishCovariance(d, r) ** 2, 0) / (v + noise);
    const score = (gain / reference.length) * relevance(c) + 0.01 * random();
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

/** Up to n candidates, at random, the more relevant more likely. */
function sampleWeighted(items: QuizCandidate[], n: number, random: () => number): QuizCandidate[] {
  if (items.every((c) => (c.relevance ?? 1) === 1)) return sample(items, n, random);
  if (items.length <= n) return items;
  // Efraimidis–Spirakis: the n largest u^(1/w).
  return items.map((c) => ({ c, k: random() ** (1 / Math.max(0.05, c.relevance ?? 1)) }))
    .sort((a, b) => b.k - a.k).slice(0, n).map((x) => x.c);
}

/** Up to n items, at random. */
function sample<T>(items: T[], n: number, random: () => number): T[] {
  if (items.length <= n) return items;
  const copy = [...items];
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(random() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

/** Two dishes make a pair when they share a protein and differ in plate at least this much. */
export const PAIR_MIN_DISTANCE = 0.2;

/**
 * The next contrast pair: two dishes with the same protein (and cuisine when
 * possible) on different plates, where style is least certain between them.
 * Neither was shown before, as a card or in a pair.
 */
export function nextQuizPair(
  pool: QuizCandidate[],
  used: Set<string>,
  model: StyleModel,
  random: () => number = Math.random,
): [QuizCandidate, QuizCandidate] | null {
  const left = pool.filter((c) => !used.has(c.id) && c.hasPhoto !== false);
  const proteins = (c: QuizCandidate) => c.features.filter((f) => f.startsWith('protein:'));
  const cuisines = (c: QuizCandidate) => new Set(c.facets.filter((f) => f.startsWith('cuisine:')));
  let best: [QuizCandidate, QuizCandidate] | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < left.length; i++) {
    const a = left[i];
    const pa = new Set(proteins(a));
    if (pa.size === 0) continue;
    const ca = cuisines(a);
    for (let j = i + 1; j < left.length; j++) {
      const b = left[j];
      const pb = proteins(b);
      if (pb.length !== pa.size || !pb.every((p) => pa.has(p))) continue;
      const d = plateDistance(a.plate, b.plate);
      if (d < PAIR_MIN_DISTANCE) continue;
      const sameCuisine = [...cuisines(b)].some((x) => ca.has(x)) ? 0.3 : 0;
      const unsure = Math.sqrt(model.styleVariance(a.plate) + model.styleVariance(b.plate));
      // Where style can't yet tell the two plates apart.
      const close = Math.exp(-((model.style(a.plate) - model.style(b.plate)) ** 2));
      const score = unsure + 0.5 * close + Math.min(d, 0.5) + sameCuisine + 0.02 * random();
      if (score > bestScore) { bestScore = score; best = [a, b]; }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// From recorded signals (profile.ts signalsFor)
// ---------------------------------------------------------------------------

/**
 * What each signal says on the frequency scale, and how much it weighs
 * against a quiz answer (docs/taste-profiles.md §2). Signals not listed say
 * nothing about how often: a plain deck pass is mostly "not tonight", a pass
 * for tonight's reasons and "not eaten" say nothing at all.
 */
export const SIGNAL_WEIGHT = {
  starter: 1,
  swipe: 0.5,
  rating: 1,
  /** Cooked without a rating: they made it, so they want it about regularly. */
  cooked: 0.25,
  pair: 1,
} as const;
export const SWIPE_FREQUENCY = { yes: 3, must: 4, not_for_me: 0 } as const;
export const RATING_FREQUENCY = { loved: 4, fine: 2.5, not_again: 0 } as const;
/** The household's stars on the frequency scale: 1 not for us … 3 fine … 5 a favourite. */
export const STARS_FREQUENCY = [0, 1, 2.5, 3.25, 4] as const;
export const COOKED_FREQUENCY = 3;
/** Older signals fade, as in the taste profile. */
export const STYLE_HALF_LIFE_DAYS = PROFILE_HALF_LIFE_DAYS;
/** The model's cost grows with the cube of its observations: past this, the weakest go. */
export const MAX_OBSERVATIONS = 600;

/**
 * A person's signals as style observations and pairs. `platesOf` gives a
 * recipe's plates (plate.ts platesOf); a dish without one says nothing here.
 * A dish is judged as written, on its first plate.
 */
export function observationsFor(
  signals: Signal[],
  platesOf: (recipeId: string) => Plate[] | undefined,
  now: number = Date.now(),
): { observations: Observation[]; pairs: PairObservation[]; edits: StyleEdit[] } {
  const fade = (at: string) => decay((now - Date.parse(at)) / DAY_MS, STYLE_HALF_LIFE_DAYS);
  const plate = (id: string | undefined) => (id ? platesOf(id)?.[0] : undefined);
  // A rating says more than having cooked it.
  const rated = new Set(signals.flatMap((s) => (s.kind === 'rating' && s.mealId ? [s.mealId] : [])));
  // The household's stars are about the dish: every meal of it.
  const starred = new Set(signals.flatMap((s) => (s.kind === 'rating' && s.stars && s.recipeId ? [s.recipeId] : [])));
  const observations: Observation[] = [];
  const pairs: PairObservation[] = [];
  const edits: StyleEdit[] = [];
  for (const s of signals) {
    if (s.kind === 'style') {
      // Not an answer: a correction on top of the model (withStyleEdits). One per region, the newest.
      const region = STYLE_REGIONS.find((r) => r.id === s.region);
      const newer = edits.find((e) => e.region === s.region);
      if (region && (!newer || Date.parse(s.at) > Date.parse(newer.at!))) {
        if (newer) edits.splice(edits.indexOf(newer), 1);
        edits.push({ region: region.id, level: s.level, weight: fade(s.at), at: s.at });
      }
      continue;
    }
    if (s.kind === 'pair') {
      const a = plate(s.recipeId);
      const b = plate(s.otherRecipeId);
      if (a && b) pairs.push({ a, b, choice: s.choice, weight: SIGNAL_WEIGHT.pair * fade(s.at) });
      continue;
    }
    const p = plate(s.recipeId);
    if (!p) continue;
    let y: number | null = null;
    let w = 0;
    switch (s.kind) {
      case 'starter':
        y = FREQUENCY[s.verdict];
        w = SIGNAL_WEIGHT.starter;
        break;
      case 'swipe':
        if (s.verdict !== 'pass') y = SWIPE_FREQUENCY[s.verdict];
        else if (s.reason === 'not_for_me') y = SWIPE_FREQUENCY.not_for_me;
        w = SIGNAL_WEIGHT.swipe;
        break;
      case 'rating':
        if (s.stars) y = STARS_FREQUENCY[Math.min(5, Math.max(1, Math.round(s.stars))) - 1];
        else if (s.rating !== 'not_eaten') y = RATING_FREQUENCY[s.rating];
        w = SIGNAL_WEIGHT.rating;
        break;
      case 'cooked':
        if ((!s.mealId || !rated.has(s.mealId)) && !(s.recipeId && starred.has(s.recipeId))) y = COOKED_FREQUENCY;
        w = SIGNAL_WEIGHT.cooked;
        break;
    }
    if (y !== null) {
      observations.push({ plate: p, features: [...s.features, dishFeature(s.recipeId!)], y, weight: w * fade(s.at) });
    }
  }
  // Pairs are observations of the model too: the cap is on both together, the weakest of either going first.
  if (observations.length + pairs.length > MAX_OBSERVATIONS) {
    const byWeight = (a: { weight?: number }, b: { weight?: number }) => (b.weight ?? 1) - (a.weight ?? 1);
    observations.sort(byWeight);
    pairs.sort(byWeight);
    let o = 0;
    let p = 0;
    while (o + p < MAX_OBSERVATIONS) {
      if (p >= pairs.length || (o < observations.length && (observations[o].weight ?? 1) >= (pairs[p].weight ?? 1))) o += 1;
      else p += 1;
    }
    observations.length = o;
    pairs.length = p;
  }
  return { observations, pairs, edits };
}

// ---------------------------------------------------------------------------
// The style summary: kinds of plate, in words
// ---------------------------------------------------------------------------

/**
 * Kinds of plate the summary reads the style at, by their typical plate. Labels
 * only: scores never use them. Ids are stored in style edits (taste_signals
 * kind 'style'), so they don't change; the database checks them.
 */
export const STYLE_REGIONS = [
  { id: 'balanced', plate: { protein: 0.65, rich: 0.1, veg: 0.6, carb: 0.65 } },
  { id: 'light', plate: { protein: 0.5, rich: 0.15, veg: 0.95, carb: 0.25 } },
  { id: 'hearty', plate: { protein: 0.7, rich: 0.45, veg: 0.35, carb: 0.6 } },
  { id: 'carb', plate: { protein: 0.2, rich: 0.3, veg: 0.3, carb: 0.95 } },
  { id: 'rich', plate: { protein: 0.25, rich: 0.85, veg: 0.3, carb: 0.55 } },
  { id: 'fried', plate: { protein: 0.45, rich: 1, veg: 0.05, carb: 0.55 } },
] as const satisfies readonly { id: string; plate: Plate }[];
export type StyleRegion = (typeof STYLE_REGIONS)[number]['id'];

/** What someone set on the summary: how often they want this kind of plate. */
export interface StyleEdit {
  region: StyleRegion;
  level: StyleLevel;
  /** 1 when just set; fades like every signal. */
  weight?: number;
  at?: string;
}
/** Where a stated level puts its kind of plate: inside its band (levelOf), not at its edge. */
export const LEVEL_TARGET: Record<StyleLevel, number> = { regularly: 3, sometimes: 1.25, rarely: 0.25 };
/**
 * How far over plate space an edit reaches: dishes of that kind follow it,
 * other kinds barely (balanced and light, the closest regions, get about a
 * tenth of an edit on the other).
 */
export const EDIT_LENGTHSCALE = 0.12;

/**
 * The model with the person's summary edits on top. An edit isn't an answer:
 * answered like one, strong enough to win, it bent the whole smooth style
 * around it ("light: rarely" took "lean & balanced" from regularly to now and
 * then). It's a local correction instead. Where the model already reads the
 * region as stated, nothing changes; otherwise the region is moved to its
 * level's target, and plates nearby by less the farther they are.
 */
export function withStyleEdits(model: StyleModel, edits: StyleEdit[]): StyleModel {
  const shifts = edits.flatMap((e) => {
    const centre = STYLE_REGIONS.find((r) => r.id === e.region)?.plate;
    if (!centre) return [];
    const now = model.style(centre);
    if (levelOf(now) === e.level) return [];
    return [{ centre, delta: (LEVEL_TARGET[e.level] - now) * (e.weight ?? 1) }];
  });
  if (shifts.length === 0) return model;
  const style = (p: Plate) => model.style(p) + shifts.reduce((sum, x) => {
    const d = plateDistance(p, x.centre);
    return sum + x.delta * Math.exp(-(d * d) / (2 * EDIT_LENGTHSCALE * EDIT_LENGTHSCALE));
  }, 0);
  const raw = (plates: Plate[], features: string[]) =>
    (plates.length ? Math.max(...plates.map(style)) : model.mean) + model.taste(features);
  return {
    ...model,
    style,
    frequency: (plates, features) => clampF(raw(plates, features)),
    rawFrequency: raw,
  };
}

/** How often a style (0..4) reads in words. */
export const levelOf = (f: number): StyleLevel => (f >= 2 ? 'regularly' : f >= 0.5 ? 'sometimes' : 'rarely');

/** The model's style at each kind of plate, in words. */
export function styleSummary(model: StyleModel): { region: StyleRegion; level: StyleLevel; value: number }[] {
  return STYLE_REGIONS.map((r) => {
    const value = model.style(r.plate);
    return { region: r.id, level: levelOf(value), value };
  });
}

/** A person's style + taste model, from everything they chose. */
export function styleModelFor(
  signals: Signal[],
  platesOf: (recipeId: string) => Plate[] | undefined,
  now: number = Date.now(),
  options: StyleOptions = {},
): StyleModel {
  const { observations, pairs, edits } = observationsFor(signals, platesOf, now);
  return withStyleEdits(fitStyle(observations, pairs, options), edits);
}
