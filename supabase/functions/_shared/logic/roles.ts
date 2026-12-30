import { gramsOf, type CatalogEntry } from './ingredients.ts';
import { isVegetable, traitsOf } from './classify.ts';

// What each ingredient line does in its dish (design doc: "Ingredient roles:
// design and Italian trial"). Five roles, one per line, chosen by how the line
// scales on a plate:
// - main: the protein the dish is built around; scaled to the protein goal;
// - starch: the carb base; scaled to the calorie goal;
// - veg: vegetables eaten in pieces; scaled to fibre, and fills a lighter plate;
// - fat: cooking oil and butter, even as a dressing; cut for the whole pot only;
// - flavour: everything else (sauce, seasoning, toppings, stock, yogurt, herbs);
//   follows the plate at a reduced rate.
// A line that is part of something takes its role: the egg in pasta dough is
// starch, the breadcrumbs in meatballs are main, the flour in a roux flavour.
// A dish that is one unit (a quiche, a lasagne, a pie) scales whole: every line
// with the servings, nothing fitted part by part (RoleDraftResult.whole).
//
// Draft rules: they fill roles for imported recipes (role_source 'rule') and
// made the first draft for our own library, where every line was reviewed
// against the steps (role_source 'confirmed'). Stored on recipe_ingredients.role
// and recipes.whole. The plate sizer reads them: each line is in its role's
// part of the plate (classify.ts ROLE_PART, linePart), and a whole dish is
// shared out in one piece (portions.ts WHOLE_LIMITS). A flavour line goes
// with the lead of its part of the dish (recipe_ingredients.component, classify.ts
// servedParts): the sauce with the meat it's cooked with.
//
// Safe fallback: rules can't read a recipe the way a cook does, so a rule that
// is unsure picks the role that moves the plate least (SCALES_LEAST_FIRST) and
// says why. A wrong `main` is the costly mistake: it is the role pushed to the
// protein goal, so the rules only call a line main when it is clearly the dish's
// protein.

export const ROLES = ['main', 'starch', 'veg', 'fat', 'flavour'] as const;
export type Role = (typeof ROLES)[number];
/** Roles from the one that moves a plate least to the one that moves it most. */
export const SCALES_LEAST_FIRST: readonly Role[] = ['fat', 'flavour', 'veg', 'starch', 'main'];
/** Of two roles a rule hesitates between, the one that moves the plate least. */
export const safest = (a: Role, b: Role): Role => (SCALES_LEAST_FIRST.indexOf(a) <= SCALES_LEAST_FIRST.indexOf(b) ? a : b);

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
  /** Why the rules aren't sure: the line goes on the open list for a person. */
  unsure?: string;
  /** Which rule decided, for review. */
  rule: string;
}

export interface RoleDraftResult {
  /** The dish is one unit (quiche, lasagne, pie): every line scales with the servings. */
  whole: boolean;
  wholeUnsure?: string;
  lines: RoleDraft[];
}

/** Hard cheeses that are grated over or stirred in. */
const GRATED_CHEESE = /^(parmesan|pecorino|kefalotyri|grana padano)$/;
const CURED = /^(bacon|pancetta|guanciale|prosciutto|speck|chorizo|salt pork|salami|nduja|'nduja|lardo|ham)$/;
const SALTED_FISH = /^(anchovies|salt cod|bottarga)$/;
/** Onion and its family, roots for a base: flavour, or veg when there is a lot of it in pieces. */
const BASE_VEG = /^(onion|red onion|shallot|shallots|celery|carrot|spring onion)$/;
const AROMATIC = /^(garlic|chilli|fresh chilli|ginger|lemongrass|kaffir lime leaves|preserved lemon)$/;
const HERB = /^(sage|fresh basil|thai basil|basil|fresh coriander|parsley|flat-leaf parsley|chives|curry leaves|fresh mint|mint|rosemary|tarragon|thyme|dill|marjoram|oregano|bay leaf)$/;
const BINDER = /^(flour|semolina|cornstarch|breadcrumbs|panko|gram flour|dry yeast|baking powder|baking soda)$/;
const PASTRY = /^(puff pastry|shortcrust pastry|filo pastry|filo|pastry)$/;
const PEAS = /^(frozen peas|peas|broad beans)$/;
/** Dairy that melts or blends into a sauce, or is the sauce itself (yogurt, raita): flavour, never main. */
const SAUCE_DAIRY = /^(blue cheese|fontina|emmental|provolone|cottage cheese|cream cheese|reblochon|greek yogurt|plain yogurt|skyr|fromage blanc)$/;
/** A legume line this heavy, as dry weight, is a main beside another main; lighter, it is veg. */
const LEGUME_MAIN_G = 100;
/** Canned or cooked legumes weigh about this much more than dry ones (told apart by protein). */
const LEGUME_COOKED_X = 2.5;
/** A vegetable pickled in the recipe is a condiment: flavour. */
const PICKLED = /pickl|escovitch/;
/** Cured meat up to this much a serving is the flavour base; more is a main. */
const CURED_BASE_G = 20;
/** Sauce dairy this heavy is the main when nothing else is (kadhi, a fromage blanc dip). */
const DAIRY_MAIN_G = 100;
/** Onion family from this much a serving, cut in pieces, is a vegetable of the dish. */
const BASE_VEG_G = 100;
/** Titles of dishes that are one unit and scale whole. */
const WHOLE = /quiche|\btartes?\b|\btarts?\b|\bpies?\b|lasagn|gratin|moussaka|parmigiana|pastilla|calzone|\bpizzas?\b|frittata|strata|\btian\b|pasta bake|\bbaked (pasta|gnocchi|ziti|rigatoni|penne|macaroni)|\bstuffed\b|ravioli|tortell|culurgion|agnolott|cappellett|cannelloni|pithivier|en croûte|wellington|galette|\bwraps?\b|burrito|\brolls?\b|enchilad|quesadill|gözleme|gozleme|arayes|hawawshi|\bpide\b|lahmacun|empanad|pajeon|\bjeon\b|potato omelet|egg cake|\bkuku\b|potsticker|gyoza|\bbake\b|cauliflower cheese/i;
/** Titles that match WHOLE but are eaten in parts: each fills their own, or a bowl. */
const NOT_WHOLE = /lettuce (wraps?|cups?)|\bbowls?\b|-wrapped|bread rolls?|beef rolls?/i;
/** Steps that say a line is cut into pieces (and eaten as one), against chopped fine or blended into a base. */
const IN_PIECES = /\b(slice|sliced|wedge|chunk|petal|ring|quarter|halve|roast|roasted|grill|griddle|skewer)/;
const FINE = /(finely|blend|purée|puree|grate|grated|mince|paste)/;
/** Tomatoes that come as a sauce: flavour. */
const SAUCE_TOMATO = /^(canned tomatoes|canned cherry tomatoes|crushed tomatoes|passata|tomato paste|tomato purée|sun-dried tomato paste)$/;
const TOMATO = /^(tomato|tomatoes|cherry tomatoes|plum tomatoes|vine tomatoes)$/;
/** Steps that cook a vegetable down into the sauce. */
const COOKED_DOWN = /(break|broken|collaps|burst|cook down|cooked down|simmer|sauce|gravy|masala|jammy|squash|crush)/;

const hasTrait = (e: CatalogEntry | null, kind: string, value?: string) =>
  traitsOf(e ?? undefined).some((t) => t.kind === kind && (value === undefined || t.value === value));
/** A legume line's weight a serving as dry legumes. */
const legumeDryG = (l: RoleLine) => {
  const g = l.gramsPerServing ?? 0;
  return (l.catalog?.protein_100g ?? 0) >= 15 ? g : g / LEGUME_COOKED_X;
};
const proteinOf = (l: RoleLine) => ((l.catalog?.protein_100g ?? 0) * (l.gramsPerServing ?? 0)) / 100;

/**
 * Draft roles for a recipe's lines. `title` and `steps` are read for a few
 * signals (a dough, a coating, an egg-and-cheese sauce, a dish that is one unit).
 */
export function draftRoles(lines: RoleLine[], opts: { title: string; steps: string[]; starchIsDish: boolean }): RoleDraftResult {
  const text = `${opts.title}\n${opts.steps.join('\n')}`.toLowerCase();
  const title = opts.title.toLowerCase();
  const name = (l: RoleLine) => l.catalog?.name ?? '';
  /** What the steps say about this line: the sentences that name it. */
  const about = (l: RoleLine) => {
    const w = (name(l).split(' ').at(-1) ?? '').slice(0, 6);
    return w ? opts.steps.filter((s) => s.toLowerCase().includes(w)).join(' ').toLowerCase() : '';
  };
  /** Pickled in this recipe: said on the line, or a step that pickles it. */
  const pickled = (l: RoleLine) => {
    if (PICKLED.test(l.raw.toLowerCase())) return true;
    const w = (name(l).split(' ').at(-1) ?? '').slice(0, 6).replace(/[^a-z]/g, '');
    if (!w) return false;
    // "pickled red cabbage", "cucumber pickle", or tossed with vinegar and sugar (a quick pickle).
    const near = new RegExp(`(pickl|escovitch)\\w* +(\\w+ +)?\\w*${w}|${w}\\w* +pickle`);
    return opts.steps.some((s) => {
      const t = s.toLowerCase();
      if (near.test(t)) return true;
      if (!t.includes(w) || !/vinegar/.test(t) || /\b(oil|yogurt|mayo|mustard|salad|sauce|ketchup|glaze)\b/.test(t)) return false;
      return /pickl/.test(t) || (/sugar/.test(t) && !/\b(fry|fried|simmer|boil|bake|roast|stir-fry|sauté)\b/.test(t));
    });
  };
  const isWhole = WHOLE.test(title) && !NOT_WHOLE.test(title);
  const out = new Map<string, RoleDraft>();
  const set = (l: RoleLine, d: Omit<RoleDraft, 'id'>) => out.set(l.id, { id: l.id, ...d });

  const hasStarch = lines.some((l) => hasTrait(l.catalog, 'starch') || PASTRY.test(name(l)));
  const hasEgg = lines.some((l) => name(l) === 'eggs');
  const isDough = /dough|knead|roll out|impasto|pastry sheet/.test(text);
  const isCoating = /coat|dredge|dust|dip in|crumb the|bread the|batter/.test(text);
  const isPatty = /meatball|polpett|patt(y|ies)|burger|kofta|kebab|croquette|rissole|stuffing/.test(text);

  // 1. Lines that aren't protein, each on its own.
  for (const l of lines) {
    const e = l.catalog;
    const n = name(l);
    const g = l.gramsPerServing;
    if (!e) { set(l, { role: 'flavour', rule: 'not in catalogue', unsure: 'ingredient not recognised' }); continue; }
    if (hasTrait(e, 'protein')) continue;
    if (hasTrait(e, 'starch') || PASTRY.test(n)) { set(l, { role: 'starch', rule: 'starch or pastry' }); continue; }
    if ((e.fat_100g ?? 0) >= 80 && !hasTrait(e, 'sauce')) { set(l, { role: 'fat', rule: 'oil or butter' }); continue; }
    if (BINDER.test(n)) {
      // Part of something: takes its role.
      if (/^(flour|semolina)$/.test(n) && (isDough || !hasStarch) && hasEgg) set(l, { role: 'starch', rule: 'flour in a dough' });
      else if (/^(breadcrumbs|panko)$/.test(n) && isPatty) set(l, { role: 'main', rule: 'breadcrumbs in meatballs or a patty' });
      else if (isCoating || (n === 'cornstarch' && /marinat|velvet/.test(about(l)))) set(l, { role: 'main', rule: 'flour or starch coating', unsure: 'coating: part of the main, or flavour?' });
      else set(l, { role: 'flavour', rule: 'thickener, raising agent or crumbs' });
      continue;
    }
    if ((isVegetable(e) || BASE_VEG.test(n) || TOMATO.test(n)) && pickled(l)) {
      set(l, { role: 'flavour', rule: 'pickled vegetable' }); continue;
    }
    if (SAUCE_TOMATO.test(n)) { set(l, { role: 'flavour', rule: 'tomatoes that come as a sauce' }); continue; }
    if (TOMATO.test(n)) {
      // Veg only while it stays in pieces; cooked down into the sauce it is flavour.
      const s = about(l);
      if (FINE.test(l.raw.toLowerCase()) || COOKED_DOWN.test(s)) set(l, { role: 'flavour', rule: 'tomatoes cooked down or chopped fine', unsure: IN_PIECES.test(`${l.raw} ${s}`.toLowerCase()) ? 'tomatoes in pieces or cooked into the sauce?' : undefined });
      else set(l, { role: 'veg', rule: 'tomatoes in pieces' });
      continue;
    }
    if (BASE_VEG.test(n)) {
      const s = about(l);
      // Carrot is mostly eaten as a vegetable, grated raw too; it is the base only in a soffritto or blended.
      if (n === 'carrot' && !/finely (dice|chop)/.test(l.raw.toLowerCase()) && !(lines.some((x) => name(x) === 'celery') && /dice|chop/.test(l.raw.toLowerCase())) && !/blend|purée|puree/.test(s)) {
        set(l, { role: 'veg', rule: 'carrot in pieces' }); continue;
      }
      // Onion in wedges or petals is eaten as a vegetable whatever the amount.
      if (/onion/.test(n) && /wedge|petal|\bring|chunk|quarter/.test(l.raw.toLowerCase())) { set(l, { role: 'veg', rule: 'onion in wedges' }); continue; }
      // Sliced and not cooked down (raw on a salad, or roasted in strips): a vegetable.
      if (/onion/.test(n) && /red/.test(l.raw.toLowerCase()) && /slice/.test(l.raw.toLowerCase()) && !/soft|golden|caramel|sweat|translucent|brown|wilt|melt|jammy/.test(s)) { set(l, { role: 'veg', rule: 'sliced onion, not cooked down' }); continue; }
      if (g !== null && g >= BASE_VEG_G && IN_PIECES.test(s) && !FINE.test(s)) set(l, { role: 'veg', rule: `${n} in pieces, ${BASE_VEG_G} g or more a serving` });
      else set(l, { role: 'flavour', rule: 'base vegetable', unsure: g !== null && g >= 60 && IN_PIECES.test(s) ? `${Math.round(g)} g of ${n} in pieces: a vegetable of the dish?` : undefined });
      continue;
    }
    if (HERB.test(n) || AROMATIC.test(n) || hasTrait(e, 'sauce', 'citrus')) { set(l, { role: 'flavour', rule: 'herb, aromatic or citrus' }); continue; }
    if (isVegetable(e) || /^(edamame|avocado)$/.test(n)) { set(l, { role: 'veg', rule: 'vegetable' }); continue; }
    set(l, { role: 'flavour', rule: 'sauce, seasoning, liquid or condiment' });
  }

  // 2. Eggs that are part of something.
  for (const l of lines) {
    if (out.has(l.id) || name(l) !== 'eggs') continue;
    const g = l.gramsPerServing ?? 0;
    if (lines.some((x) => /^(flour|semolina)$/.test(name(x)) && out.get(x.id)?.role === 'starch')) {
      set(l, { role: 'starch', rule: 'egg in a dough' });
    } else if ((isPatty || isCoating) && g <= 30) {
      set(l, { role: 'main', rule: 'egg binding or coating the main' });
    } else if (opts.starchIsDish && !isWhole && !/soup|stracciatella|brodo|noodle|fried rice|omelet/.test(title)
      && /carbonara|yolk|egg mixture|pour in the eggs|(beat|whisk)[^.]*(egg|yolk)[^.]*(cheese|parm|pecorino)/.test(text)
      && !/fried egg|poach|soft[- ]boiled|boiled egg|halved egg|fry the egg|scramble|crack|wells?\b/.test(text)) {
      set(l, { role: 'flavour', rule: 'eggs that make the pasta sauce' });
    }
  }

  // 3. The other protein lines: the main, and what only flavours it.
  const proteins = lines.filter((l) => !out.has(l.id));
  for (const l of proteins) {
    const n = name(l);
    const g = l.gramsPerServing ?? 0;
    if (GRATED_CHEESE.test(n) || /grated|salata|crumbled|to serve/.test(l.raw.toLowerCase()) && hasTrait(l.catalog, 'protein', 'dairy') && n !== 'paneer') set(l, { role: 'flavour', rule: 'grated or crumbled cheese' });
    else if (SAUCE_DAIRY.test(n)) set(l, { role: 'flavour', rule: 'yogurt or a cheese that makes the sauce' });
    else if (SALTED_FISH.test(n) && g <= 30) set(l, { role: 'flavour', rule: 'salted fish as seasoning' });
    else if (CURED.test(n) && g <= CURED_BASE_G) set(l, { role: 'flavour', rule: `cured meat up to ${CURED_BASE_G} g a serving` });
    else if (PEAS.test(n)) set(l, { role: 'veg', rule: 'peas or broad beans' });
    else if (n === 'edamame' && proteins.some((x) => x !== l && !PEAS.test(name(x)) && name(x) !== 'edamame' && name(x) !== 'eggs' && !hasTrait(x.catalog, 'protein', 'dairy'))) set(l, { role: 'veg', rule: 'edamame beside a main' });
  }
  const mains = proteins.filter((l) => !out.has(l.id));
  const top = Math.max(0, ...mains.map(proteinOf));
  for (const l of mains) {
    const p = proteinOf(l);
    if (hasTrait(l.catalog, 'protein', 'legumes') && p < top) {
      // A legume beside another main: a main of its own only at a real portion.
      if (legumeDryG(l) >= LEGUME_MAIN_G) set(l, { role: 'main', rule: `legumes of ${LEGUME_MAIN_G} g or more dry a serving` });
      else set(l, { role: 'veg', rule: `legumes under ${LEGUME_MAIN_G} g dry beside a main` });
      continue;
    }
    if (p >= 0.3 * top || name(l) === 'eggs' || CURED.test(name(l))) {
      set(l, { role: 'main', rule: p === top ? 'most protein' : 'a second main' });
    } else {
      set(l, { role: 'flavour', rule: 'small protein beside the main', unsure: `${name(l)}: flavour or a second main?` });
    }
  }

  // Dairy that is the dish's protein: main when there is no other main and it is a real portion.
  if (![...out.values()].some((d) => d.role === 'main')) {
    const dairy = lines.filter((l) => SAUCE_DAIRY.test(name(l)) && (l.gramsPerServing ?? 0) >= DAIRY_MAIN_G)
      .sort((a, b) => proteinOf(b) - proteinOf(a))[0];
    if (dairy) set(dairy, { role: 'main', rule: `dairy of ${DAIRY_MAIN_G} g or more with no other main`, unsure: 'is the dairy the dish\'s protein?' });
  }

  const whole = isWhole;
  return {
    whole,
    wholeUnsure: whole ? 'is the dish one unit that scales whole?' : undefined,
    lines: lines.map((l) => out.get(l.id)!),
  };
}

/** Where a stored role came from: a reviewed line of our library, the rules, or a person's own edit. */
export const ROLE_SOURCES = ['confirmed', 'rule', 'user'] as const;
export type RoleSource = (typeof ROLE_SOURCES)[number];
export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);

/** An ingredient line as the import function and the seed build hold it. */
export interface RecipeRoleLine {
  quantity: number | null;
  unit: string | null;
  raw_text?: string | null;
  name?: string;
  catalog?: CatalogEntry | null;
}

/**
 * Roles for a whole recipe, one per line in order, from the rules. `starchIsDish`
 * is the classification's (parts.starch_is_dish); absent reads as the dish.
 */
export function rolesOfRecipe(input: {
  title: string; steps: string[]; servings: number; starchIsDish?: boolean; ingredients: RecipeRoleLine[];
}): { whole: boolean; roles: Role[] } {
  const servings = input.servings > 0 ? input.servings : 1;
  const lines: RoleLine[] = input.ingredients.map((i, k) => {
    const entry = i.catalog ?? null;
    const g = entry ? gramsOf(i, entry) : null;
    return { id: String(k), raw: i.raw_text ?? i.name ?? '', catalog: entry, gramsPerServing: g === null ? null : g / servings };
  });
  const d = draftRoles(lines, { title: input.title, steps: input.steps, starchIsDish: input.starchIsDish !== false });
  return { whole: d.whole, roles: d.lines.map((l) => l.role) };
}
