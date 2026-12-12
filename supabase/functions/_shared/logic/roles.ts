import type { CatalogEntry } from './ingredients.ts';
import { isVegetable, traitsOf } from './classify.ts';

// What each ingredient line does in its dish (docs: "Ingredient roles: design
// and Italian trial"). Draft rules: they fill roles for imported recipes, and
// make the first draft for our own library, where a person confirms every line.
// Not wired into the plate sizer yet.

export const ROLES = ['main', 'starch', 'veg', 'sauce', 'topping', 'structure', 'fat', 'seasoning'] as const;
export type Role = (typeof ROLES)[number];
/** What a sauce, topping or seasoning follows; a structure line follows another line (its id). */
export type Follows = 'main' | 'starch' | 'veg' | 'plate' | { line: string };

export interface RoleLine {
  id: string;
  /** The line as written ("50 g parmesan, finely grated"). */
  raw: string;
  catalog: CatalogEntry | null;
  /** Weight as bought per serving; null when it can't be weighed. */
  gramsPerServing: number | null;
  /** Which dish of the recipe it belongs to (a frittata and its bread are two). */
  component?: number | null;
}

export interface RoleDraft {
  id: string;
  role: Role;
  follows?: Follows;
  /** Why the rules aren't sure: the line goes on the open list for a person. */
  unsure?: string;
  /** Which rule decided, for review. */
  rule: string;
}

/** Hard cheeses that are grated over or stirred in: a topping unless there is a lot of it. */
const GRATED_CHEESE = (e: CatalogEntry) => traitsOf(e).some((t) => t.kind === 'sauce' && t.value === 'cheese') && /parmesan|pecorino|kefalotyri|grana/.test(e.name);
const CURED = /^(bacon|pancetta|guanciale|prosciutto|speck|chorizo|salt pork|salami|nduja|'nduja|lardo)$/;
const SALTED_FISH = /^(anchovies|salt cod|bottarga)$/;
const AROMATIC = /^(onion|red onion|shallot|shallots|garlic|celery|carrot|leek|spring onion|chilli|fresh chilli|ginger|lemon|lemon zest|lime)$/;
const HERB = /^(basil|parsley|flat-leaf parsley|mint|sage|rosemary|thyme|oregano|dill|chives|marjoram|bay leaf|coriander)$/;
const STRUCTURE = /^(flour|semolina|cornstarch|breadcrumbs|dry yeast|baking powder|baking soda)$/;
const PEAS = /^(frozen peas|peas|broad beans)$/;
const NUTS = /^(pine nuts|walnuts|almonds|hazelnuts|pistachios|raisins|sultanas)$/;
/** Briny flavourings: they season the dish rather than bulk it. */
const BRINY = /^(olives|capers|caperberries|anchovy paste)$/;

const hasTrait = (e: CatalogEntry | null, kind: string, value?: string) =>
  traitsOf(e ?? undefined).some((t) => t.kind === kind && (value === undefined || t.value === value));
const proteinOf = (l: RoleLine) => ((l.catalog?.protein_100g ?? 0) * (l.gramsPerServing ?? 0)) / 100;

/**
 * Draft roles for a recipe's lines. `title` and `steps` are read for a few
 * signals (butter that is the sauce, a breaded coating, a pesto).
 */
export function draftRoles(lines: RoleLine[], opts: { title: string; steps: string[]; starchIsDish: boolean }): RoleDraft[] {
  const text = `${opts.title}\n${opts.steps.join('\n')}`.toLowerCase();
  const title = opts.title.toLowerCase();
  const name = (l: RoleLine) => l.catalog?.name ?? '';
  const sauceFollows: Follows = opts.starchIsDish ? 'starch' : 'plate';
  const out = new Map<string, RoleDraft>();
  const set = (l: RoleLine, d: Omit<RoleDraft, 'id'>) => out.set(l.id, { id: l.id, ...d });

  const starchLine = lines.find((l) => hasTrait(l.catalog, 'starch'));
  const hasFlour = lines.some((l) => /^(flour|semolina)$/.test(name(l)));
  const hasCrumbs = lines.some((l) => name(l) === 'breadcrumbs');

  // 1. Lines that aren't protein: decided on their own.
  for (const l of lines) {
    const e = l.catalog;
    const n = name(l);
    const g = l.gramsPerServing;
    if (!e) { set(l, { role: 'seasoning', follows: 'plate', rule: 'not in catalogue', unsure: 'ingredient not recognised' }); continue; }
    if (hasTrait(e, 'protein')) continue;
    if (hasTrait(e, 'starch')) { set(l, { role: 'starch', rule: 'starch trait' }); continue; }
    if (STRUCTURE.test(n)) {
      const follows: Follows = n === 'breadcrumbs' ? 'plate' : starchLine ? { line: starchLine.id } : 'plate';
      // Toasted breadcrumbs scattered over pasta are a topping.
      if (n === 'breadcrumbs' && /toast|pangrattato|sprinkle|scatter/.test(text) && !/meatball|polpett|coat|crumb the|dredge/.test(text)) {
        set(l, { role: 'topping', follows: 'plate', rule: 'toasted breadcrumbs' });
      } else set(l, { role: 'structure', follows, rule: 'structure ingredient', unsure: n === 'breadcrumbs' ? 'breadcrumbs: which line do they belong to?' : undefined });
      continue;
    }
    if ((e.fat_100g ?? 0) >= 80) {
      // Butter that the dish is named after is its sauce (pasta with butter and parmesan, butter and sage).
      if (n === 'butter' && /butter|burro|beurre/.test(title)) set(l, { role: 'sauce', follows: sauceFollows, rule: 'butter named in the title' });
      else set(l, { role: 'fat', rule: 'cooking fat' });
      continue;
    }
    if (hasTrait(e, 'sauce')) { set(l, { role: 'sauce', follows: sauceFollows, rule: 'sauce trait' }); continue; }
    if (HERB.test(n)) {
      if (g !== null && g >= 15) set(l, { role: 'sauce', follows: sauceFollows, rule: 'a lot of herbs: a pesto or salsa', unsure: 'herbs in quantity: sauce or vegetable?' });
      else set(l, { role: 'seasoning', follows: 'plate', rule: 'herb' });
      continue;
    }
    if (AROMATIC.test(n)) {
      if (g !== null && g >= 100) set(l, { role: 'veg', rule: 'aromatic in quantity' });
      else if (g !== null && g >= 60) set(l, { role: 'veg', rule: 'aromatic in quantity', unsure: `${Math.round(g)} g of ${n} a serving: vegetable or base?` });
      else set(l, { role: 'seasoning', follows: 'plate', rule: 'aromatic' });
      continue;
    }
    if (NUTS.test(n)) { set(l, { role: 'topping', follows: 'plate', rule: 'nuts or dried fruit' }); continue; }
    if (BRINY.test(n)) { set(l, { role: 'seasoning', follows: 'plate', rule: 'briny flavouring' }); continue; }
    if (isVegetable(e)) { set(l, { role: 'veg', rule: 'vegetable' }); continue; }
    if (e.seasoning || hasTrait(e, 'liquid') || (e.kcal_100g ?? 0) < 40 || g === null || g < 10) {
      set(l, { role: 'seasoning', follows: 'plate', rule: 'seasoning, liquid or small amount' });
      continue;
    }
    set(l, { role: 'seasoning', follows: 'plate', rule: 'fallback', unsure: `no rule for ${n}` });
  }

  // 2. Protein-tagged lines: the main, toppings around it, and dough or coating eggs.
  const proteins = lines.filter((l) => !out.has(l.id));
  const isTopping = (l: RoleLine) => {
    const e = l.catalog!;
    const g = l.gramsPerServing ?? 0;
    if (GRATED_CHEESE(e)) return true;
    if (SALTED_FISH.test(name(l)) && g <= 30) return true;
    return false;
  };
  const candidates = proteins.filter((l) => !isTopping(l) && !PEAS.test(name(l)));
  // Eggs that hold a dough or a coating together.
  for (const l of proteins) {
    if (name(l) !== 'eggs') continue;
    const g = l.gramsPerServing ?? 0;
    if (hasFlour && /dough|knead|roll out|impasto|sheet|gnocchi/.test(text)) {
      set(l, { role: 'structure', follows: starchLine ? { line: starchLine.id } : 'plate', rule: 'egg in a dough', unsure: g > 40 ? 'a lot of egg for a dough' : undefined });
    } else if (hasCrumbs && g <= 30 && /coat|dip|bread(ed)?|crumb/.test(text)) {
      set(l, { role: 'structure', follows: 'main', rule: 'egg in a coating or binder' });
    }
  }
  const mains = candidates.filter((l) => !out.has(l.id));
  const top = Math.max(0, ...mains.map(proteinOf));
  for (const l of mains) {
    const n = name(l);
    const p = proteinOf(l);
    if (CURED.test(n) && mains.length > 1 && p < top) {
      set(l, { role: 'topping', follows: 'plate', rule: 'cured meat beside another main', unsure: 'cured meat: main or topping?' });
    } else if (p >= 0.3 * top) {
      set(l, { role: 'main', rule: p === top ? 'most protein' : 'a second main (30% of the top protein or more)' });
    } else {
      set(l, { role: 'topping', follows: 'plate', rule: 'small protein beside the main', unsure: `${n}: topping or second main?` });
    }
  }
  for (const l of proteins) {
    if (out.has(l.id)) continue;
    const n = name(l);
    const g = l.gramsPerServing ?? 0;
    if (PEAS.test(n)) {
      set(l, { role: mains.length ? 'veg' : 'main', rule: 'peas or broad beans', unsure: mains.length ? undefined : `${n} with no other protein: main or vegetable?` });
    } else if (GRATED_CHEESE(l.catalog!)) {
      // No other main, a lot of cheese: it is the sauce (cacio e pepe), a person checks.
      if (!mains.length && g >= 30) set(l, { role: 'sauce', follows: sauceFollows, rule: 'grated cheese as the sauce', unsure: `${Math.round(g)} g of grated cheese a serving: sauce or topping?` });
      else set(l, { role: 'topping', follows: 'plate', rule: 'grated cheese' });
    } else {
      set(l, { role: 'seasoning', follows: 'plate', rule: 'salted fish as seasoning' });
    }
  }
  return lines.map((l) => out.get(l.id)!);
}
