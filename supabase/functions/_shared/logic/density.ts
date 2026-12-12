// Grams in one US cup (240 ml) of a solid ingredient, by catalogue name, so
// a cup of flour reads 125 g rather than 250 ml. Values are for the form a
// recipe usually means: flour spooned in, grains and pulses dry unless
// they're sold cooked or canned (drained), cheese grated or crumbled,
// vegetables and fruit chopped, meat cooked and diced or shredded, ground
// meat raw. Liquids and anything not listed stay in millilitres.
export const GRAMS_PER_CUP: Record<string, number> = {
  // Flours, starches, crumbs
  flour: 125, 'buckwheat flour': 120, 'gram flour': 90, cornstarch: 128, polenta: 160,
  breadcrumbs: 110, panko: 50,
  // Sugar and thick sweeteners
  sugar: 200, honey: 340, 'maple syrup': 315, 'rice syrup': 330, 'desiccated coconut': 85,
  // Grains, pasta, dried pulses
  rice: 185, quinoa: 170, couscous: 175, bulgur: 140, barley: 200, farro: 190, pasta: 100,
  'red lentils': 190, 'green lentils': 190, 'moong dal': 200, 'dried chickpeas': 200,
  // Canned or frozen pulses and vegetables, drained
  chickpeas: 165, 'black beans': 170, 'kidney beans': 175, 'white beans': 180, 'butter beans': 180,
  'black-eyed beans': 170, corn: 165, edamame: 155, 'frozen peas': 145, olives: 135, capers: 135,
  // Nuts, seeds, dried fruit
  almonds: 140, cashews: 135, peanuts: 145, walnuts: 100, pistachios: 125, 'pine nuts': 135,
  'sesame seeds': 145, raisins: 150, 'dried apricots': 130, prunes: 160,
  // Pastes and spreads
  'peanut butter': 260, tahini: 240, 'tomato paste': 260, pesto: 250, mayonnaise: 230,
  // Dairy and soy
  butter: 227, parmesan: 100, pecorino: 100, cheddar: 115, emmental: 110, mozzarella: 115, fontina: 110,
  feta: 150, 'goat cheese': 130, ricotta: 245, 'cottage cheese': 225, 'cream cheese': 230,
  'greek yogurt': 245, 'plain yogurt': 245, skyr: 245, 'fromage blanc': 240, paneer: 130, tofu: 250,
  // Vegetables, chopped
  onion: 160, shallot: 160, 'spring onion': 100, leek: 90, carrot: 128, celery: 100, 'bell pepper': 150,
  tomato: 180, 'cherry tomatoes': 150, cucumber: 120, zucchini: 125, eggplant: 82, mushrooms: 70,
  broccoli: 90, cauliflower: 105, cabbage: 90, kale: 67, spinach: 30, arugula: 20, lettuce: 50,
  'bok choy': 70, 'green beans': 110, 'snow peas': 65, 'bean sprouts': 105, asparagus: 134,
  'brussels sprouts': 88, potato: 150, 'sweet potato': 135, 'butternut squash': 140, pumpkin: 116,
  fennel: 87, beetroot: 136, parsnip: 133, radish: 116, turnip: 130, celeriac: 156, avocado: 150,
  kimchi: 150,
  // Herbs, leaves
  'fresh basil': 24, 'fresh coriander': 16, parsley: 60,
  // Fruit, chopped
  apple: 125, pear: 140, peach: 155, pineapple: 165,
  // Meat and fish: cooked and diced, ground raw
  chicken: 140, 'chicken breast': 140, 'chicken thigh': 140, 'turkey breast': 140, ham: 140, prawns: 145,
  'ground beef': 225, 'ground pork': 225, 'ground turkey': 225, 'ground chicken': 225,
};

/** Grams in a cup of this catalogue ingredient; undefined for liquids and anything not listed. */
export function gramsPerCup(name: string | null | undefined): number | undefined {
  return name ? GRAMS_PER_CUP[name] : undefined;
}

// Grams in a teaspoon of a dry spice or dried herb, by catalogue name: a
// spoon holds 5 ml, but ground cumin is light (about 2 g) and dried oregano
// lighter still (about 1 g), where water would be 5 g. A tablespoon is three
// teaspoons. Salt, sugar and anything not listed keep 5 g a teaspoon.
// Approximate: USDA FoodData Central household measures, rounded.
export const GRAMS_PER_TSP: Record<string, number> = {
  // Ground spices and blends
  allspice: 1.9, baharat: 2, berbere: 2, 'cajun seasoning': 2.5, cardamom: 2, 'chaat masala': 2.5,
  'chili powder': 2.7, cinnamon: 2.6, cloves: 2.1, cumin: 2.1, 'curry powder': 2, dukkah: 3,
  'five-spice': 2, 'garam masala': 2, gochugaru: 2, 'ground coriander': 1.8, 'ground ginger': 1.8,
  'jerk seasoning': 2.5, 'kashmiri chili powder': 2.5, 'khmeli suneli': 1.5, nutmeg: 2.2, paprika: 2.3,
  'ras el hanout': 2, shichimi: 2, sumac: 2.5, turmeric: 3, 'black pepper': 2.3, 'white pepper': 2.4,
  'aleppo pepper': 2, 'chili flakes': 1.8, "za'atar": 1.5,
  // Whole seeds
  ajwain: 2.5, 'caraway seeds': 2.1, 'coriander seeds': 1.8, 'fennel seeds': 2, 'mustard seeds': 3.3,
  'nigella seeds': 2.5, 'sichuan pepper': 1.5, 'star anise': 2,
  // Dried herbs and leaves
  'dried oregano': 1, 'dried mint': 1, 'herbes de provence': 1, 'dried fenugreek leaves': 0.7,
  // Crystals and small amounts of leavening
  msg: 4, 'baking powder': 4.6, 'baking soda': 4.6, 'dry yeast': 3,
};

/** Grams in a teaspoon of this catalogue ingredient; undefined where 5 g (a 5 ml spoon of water) is right. */
export function gramsPerTsp(name: string | null | undefined): number | undefined {
  return name ? GRAMS_PER_TSP[name] : undefined;
}

// Grams in a pinch where the usual 0.5 g is far off: a recipe's "pinch of
// saffron" is a dose of threads, about 0.1 g.
export const GRAMS_PER_PINCH: Record<string, number> = { saffron: 0.1 };

/** Grams in a pinch of this catalogue ingredient; undefined where 0.5 g is right. */
export function gramsPerPinch(name: string | null | undefined): number | undefined {
  return name ? GRAMS_PER_PINCH[name] : undefined;
}
