// Grams in one US cup (240 ml) of a solid ingredient, by catalogue name, so
// a cup of flour reads 125 g rather than 250 ml. Values are for the form a
// recipe usually means: flour spooned in, grains and pulses dry unless
// they're sold cooked or canned (drained), cheese grated or crumbled,
// vegetables and fruit chopped, meat cooked and diced or shredded, ground
// meat raw. Liquids and anything not listed stay in millilitres.
// Under half an ounce, any of these reads in spoons for a US cook.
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
  // Small amounts, measured by the spoon in the US (48 tsp to the cup). Fresh
  // herbs chopped, ginger grated, garlic minced, spices ground unless named as seeds.
  'fresh mint': 48, dill: 48, chives: 48, tarragon: 48, thyme: 48, sage: 30, rosemary: 30, 'thai basil': 24,
  ginger: 95, garlic: 135,
  salt: 290, 'black pepper': 110, 'white pepper': 115, cumin: 95, paprika: 110, 'chili flakes': 85, 'chili powder': 130,
  'kashmiri chili powder': 130, turmeric: 145, 'dried oregano': 48, 'dried mint': 48, 'herbes de provence': 48,
  'garam masala': 95, 'ground coriander': 85, cinnamon: 125, 'curry powder': 95, allspice: 90, sumac: 120,
  nutmeg: 105, 'mustard seeds': 160, 'caraway seeds': 100, 'fennel seeds': 95, 'coriander seeds': 85,
  'ground ginger': 85, cardamom: 95, 'sichuan pepper': 70, 'five-spice': 95, 'ras el hanout': 95,
  'cajun seasoning': 120, "za'atar": 70, gochugaru: 85, 'aleppo pepper': 85,
  'baking powder': 190, 'baking soda': 220, dashi: 145,
};

/** Grams in a cup of this catalogue ingredient; undefined for liquids and anything not listed. */
export function gramsPerCup(name: string | null | undefined): number | undefined {
  return name ? GRAMS_PER_CUP[name] : undefined;
}
