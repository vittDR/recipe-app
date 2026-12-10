# Recipe batch brief: 20-minute dinners

About 400 high-protein dinners that are on the table **20 minutes after the cook walks
into the kitchen**, for the night nobody wants to cook.

**Status: first 200 written** (`supabase/seed/quick-20min.json`, December 2026), now in `recipes.json` with their photos. Some titles changed slightly while writing (e.g. a carb or protein added to meet the rules); the file has the final ones.

## Why

Of the 914 recipes the app shows, 33 take 20 minutes or less, and 16 of those
are classic Italian pastas that were never written to the weeknight rules.
That leaves about 17 real 20-minute weeknight dinners. The median recipe takes
30 minutes. "What are we eating tonight?" is asked most often on exactly the
nights the library serves worst.

## Rules (every recipe)

The [weeknight rules](recipe-library-plan.md#weeknight-rules), tightened for speed:

- **Time:** about 20 minutes from start to plate, honestly counted (up to 24 is accepted)
  (chopping, boiling the kettle, resting). Aim for 15. `prep_min` at most 8.
  No marinating, no oven preheat, nothing that rests. `difficulty: "easy"`.
- **The clock dictates the protein cut:** strips, thin fillets (cod, salmon,
  trout under 2.5 cm), mince, prawns, eggs, canned or smoked fish, tofu, canned
  pulses. Nothing that needs more than 8 minutes of cooking.
- **The clock dictates the carb:** rice and quinoa (on first, cooking on their
  own while the rest is made, in a pan or a rice cooker), couscous, bulgur,
  quick noodles (egg, rice, udon, soba), gnocchi, pasta that cooks in 11
  minutes or less, potatoes cut small, bread, tortillas, canned pulses.
- **Steps run in parallel and say so:** "while the couscous soaks…". Each step
  must still fit the clock when a reviewer times it.
- **Short:** at most 7 ingredient lines that aren't staples (salt, pepper, oil,
  dried spices) or optional garnishes. Ingredients are written as the raw
  ingredient (spinach, green beans, carrot), never as a ready-to-use product;
  households use frozen or prepared ones if they want. The time includes
  preparing them raw.
- **Equipment:** 1 pan, plus a pot or kettle for the carb (or a rice cooker).
  At most a quarter use the air fryer: the library already leans on it (27 %).
- **Plate:** a protein, a carb, at least 100 g of vegetables a serving (150 g
  for main-course salads), and a sauce or condiment that carries the dish.
- **Numbers:** at least 30 g of protein and 25 % of the calories from it;
  450–750 kcal a serving; 2 servings.
- **Ingredients:** only what the catalogue has and doesn't flag `exotic`.
- **A dish, not a template:** most titles are dishes people recognise
  (oyakodon, chicken Milanese, merluza en salsa verde, steak au poivre…), not
  "protein with carb and vegetables".
- **Sauces:** lemon in at most 5 % of titles and yogurt-based sauces in at
  most 8 %, both overused in the library (63 and 78 titles). Prefer sauces the
  library rarely uses (gremolata, romesco, sauce vierge, salmoriglio, gribiche)
  and original ones that aren't complex but aren't the obvious choice either
  (pea and mint pesto, caper-raisin dressing, coriander-peanut pesto,
  tomato-chilli jam, anchovy-garlic sauce, tahini-orange).
- **Cuisines:** East and South-East Asian at most 20 %: the library is already
  at 25 % Asian or Indian.
- **No near-copies** of the library, especially the 17 existing 20-minute
  dinners (prawn pittas, tuna-chickpea pittas, bulgogi wraps…). Each condiment
  at most 3 times in the batch, never twice with the same protein and cuisine.
- **Format:** [recipe-template.md](recipe-template.md), English steps with
  French and Italian translations, `ai_generated_recipe: true`, no source.
  Tag `quick`, plus `salad`, `soup`, `wrap`, `bowl` or `stir-fry` where it fits.

## Mix

Proportions for the full 400; the first 200 titles below follow them at half scale.

By protein. Oily fish is weighted up because the library has only about 55
recipes built on it (about 6 %):

| Protein | Recipes |
| --- | ---: |
| Chicken / turkey (strips, mince, thin escalopes) | 95 |
| Oily fish (salmon, trout, mackerel, sardines, smoked mackerel, tuna) | 65 |
| White fish (cod, hake, pollock) | 40 |
| Prawns | 40 |
| Eggs (with cottage cheese, skyr or feta to reach 30 g) | 45 |
| Tofu, smoked tofu, tempeh, soy mince, edamame | 55 |
| Lean beef or pork (steak strips, mince, tenderloin) | 35 |
| Pulses with dairy or soy (to reach 30 g) | 25 |
| **Total** | **400** |

By format (each format spread across the proteins):

| Format | Recipes |
| --- | ---: |
| Rice, quinoa and grain bowls or plates | 95 |
| Stir-fries and noodle pans | 70 |
| One-pan plates with a carb | 70 |
| Main-course salads (warm or cold, with a carb) | 60 |
| Pasta and gnocchi | 45 |
| Quick soups and broths (with a protein, not a starter) | 35 |
| Wraps, pittas and tacos | 25 |
| **Total** | **400** |

**Cuisines:** spread across the library's groups, at most 20 % from any one
(Mediterranean, Middle Eastern, Asian, Latin American, French and European,
Indian, African).

**Seasons:** at least 50 each tagged `spring` and `autumn`, where the library
is thinnest (21 and 23 recipes today). Summer gets most of the salads; winter
gets most of the soups.

## Shortlist: 200 titles (first half of the 400)

Checked against the library for near-copies (titles too close to an existing
recipe were replaced) and against the catalogue's `exotic` flags. Protein mix:
48 chicken or turkey, 32 oily fish, 20 white fish, 20 prawns, 22 eggs, 28 tofu
or soy, 18 beef or pork, 12 pulses. Lemon is in 9 titles and a yogurt sauce in
11; about 40 titles lean East or South-East Asian.

**Rice, quinoa and grain bowls (48)**

1. Chicken, chickpea and spinach pilaf with toasted almond and herb sauce
2. Turkey and courgette rice bowls with tahini-orange sauce
3. Smoky chicken, black bean and pepper rice bowls with charred corn salsa
4. Chicken with pea and mint pesto, quinoa and feta
5. Chicken satay rice bowls with cucumber and peanut sauce
6. Caribbean-spiced turkey with rice, kidney beans and pineapple salsa
7. Madras-spiced chicken with spinach rice and cucumber yogurt
8. Chicken with Greek lemon rice, courgette and olive-oregano salsa
9. Honey-mustard chicken with quinoa, green beans and carrot
10. Turkey, sweet potato and kale quinoa bowl with tahini-maple dressing
11. Chicken with green coriander-feta sauce, rice and corn
12. Oregano chicken with tomato bulgur and roasted pepper-feta sauce
13. Sticky ginger trout with rice, edamame and carrot ribbons
14. Smoked mackerel bulgur bowl with apple, celery and dill yogurt
15. Seared salmon rice bowls with cucumber, edamame, avocado and soy-sesame dressing
16. Harissa salmon with couscous, courgette and mint yogurt
17. Tuna steak with salmoriglio, cannellini and green beans
18. Sardine and tomato couscous with caper-raisin dressing
19. Trout with dill quinoa, cucumber and beetroot relish
20. Mackerel with tomato-cumin rice and coriander-peanut pesto
21. Cod with green olive and parsley salsa, quinoa and courgette
22. Blackened hake with rice, black beans and lime
23. Ginger-soy cod with rice and stir-fried cabbage
24. Ras el hanout cod with couscous, carrot and chickpeas
25. Hake with saffron rice, peas and peppers
26. Cajun prawns with black bean rice and charred corn
27. Garlic prawn and egg fried rice with peas
28. Chilli-basil prawns with rice and green beans
29. Chilli-lime prawns with quinoa, avocado and tomato
30. Spiced prawn pilaf with peas and cucumber raita
31. Soy-glazed eggs with sesame rice, spinach and edamame
32. Masala egg curry with rice and spinach
33. Soft eggs with quinoa, avocado, black beans and salsa
34. Japanese-style omelette rice with peas and edamame
35. Smoked paprika eggs with white bean and tomato bulgur
36. Sweet and sour tofu with peppers, pineapple and rice
37. Tofu with smoked paprika-honey glaze, quinoa and asparagus
38. Smoked tofu jambalaya-style rice with peppers
39. Soy mince chilli with rice and pickled red onion
40. Tofu and pea korma-style curry with rice
41. Tofu and broccoli quinoa bowl with miso-ginger dressing
42. Hoisin tofu rice bowls with cucumber and spring onion
43. Spiced beef mince with herby bulgur, tomato and yogurt
44. Pork and pineapple fried rice with peas
45. Five-spice pork with rice, cucumber and spring onion
46. Sticky chilli beef with rice and edamame
47. Spiced chickpeas and paneer with cumin rice
48. White bean and cottage cheese bowl with herby bulgur and tomatoes

**Stir-fries and noodle pans (35)**

49. Sesame chicken udon with broccoli and spring onion
50. Oyakodon (Japanese chicken and egg rice bowl)
51. Pollo alla diavola with rocket and crushed potatoes
52. Chilli-garlic chicken with courgette and rice noodles
53. Chicken Milanese with rocket, tomato and new potatoes
54. Chicken and asparagus stir-fry with black pepper and rice
55. Turkey steaks with charred broccoli, anchovy-garlic sauce and potatoes
56. Turkey steaks alla pizzaiola with green beans and bread
57. Chicken alla cacciatora with peppers, olives and soft polenta
58. Honey-soy salmon and broccoli stir-fry with rice noodles
59. Trout with crushed peas, crispy bacon and new potatoes
60. Tuna tataki with sesame rice and cucumber
61. Salmon fried rice with peas and spring onion
62. Cod with mojo rojo, rice and green beans
63. Merluza en salsa verde (Basque hake in parsley sauce) with potatoes
64. Cod with sauce vierge, courgette and couscous
65. Prawn and green bean noodles with tomato-chilli jam
66. Prawn pad thai-style rice noodles with egg and bean sprouts
67. Prawn and chorizo rice with peas
68. Singapore-style prawn noodles with curry powder and peppers
69. Camarones a la diabla (spicy Mexican prawns) with rice
70. Egg foo yong with mushrooms and rice
71. Gallo pinto (rice and black beans) with fried eggs and charred peppers
72. Eggs and peppers piperade with smoked tofu and bread
73. Smoked tofu and white bean cassoulet-style skillet with bread
74. Garlic tofu and aubergine stir-fry with rice
75. Smoked tofu and green bean noodles with peanut sauce
76. Tofu and mushroom udon with black pepper sauce
77. Seitan with chimichurri, rice and black beans
78. Edamame, tofu and cabbage fried rice
79. Pork tenderloin with paprika onions and rice
80. Bistec a la mexicana with rice and black beans
81. Pork and spinach udon with sesame-ginger sauce
82. Gyudon (Japanese beef and onion rice bowl)
83. Edamame and white bean stir-fry with egg noodles and chilli

**One-pan plates (35)**

84. Chicken piccata with lemon-caper sauce, green beans and new potatoes
85. Turkey and chickpea skillet with harissa tomatoes and herb couscous
86. Chicken with tarragon-yogurt sauce, peas and new potatoes
87. Chicken Diane with mushrooms, mustard and green beans
88. Turkey with Tuscan white beans, tomatoes and rosemary
89. Chicken saltimbocca with sage, ham and green beans
90. Spiced chicken with carrots, apricots and couscous
91. One-pan chicken, courgette and dill rice with feta
92. Pan-fried mackerel with almond green beans and orange couscous
93. Saumon à l'unilatérale with sauce vierge and crushed potatoes
94. Trout grenobloise with capers, croutons and crushed potatoes
95. Sardines with garlic tomatoes, white beans and sourdough
96. Salmon puttanesca with olives, capers and couscous
97. Tuna steak with tomato-olive salsa, green beans and potatoes
98. Cod with leeks, mustard and new potatoes
99. Hake with lemon-garlic green beans and crushed potatoes
100. Basque-style cod with peppers and rice
101. Sea bass with pistachio gremolata, green beans and rice
102. Prawns with tomato, peas and herby bulgur
103. Prawn and cherry tomato curry with rice
104. Prawn and courgette orzotto with lemon
105. Turkish-style eggs on garlic skyr with spinach and sourdough
106. Pea, mint and cottage cheese frittata with new potatoes
107. Huevos rancheros with black beans and tortillas
108. Omelette aux fines herbes with cottage cheese, salad and sourdough
109. Asparagus with soft eggs, parmesan and herby quinoa
110. Smoked tofu, potato and cabbage skillet with mustard
111. Tofu and spinach curry with rice and tomato-coconut chutney
112. Seitan with paprika peppers, rice and parsley-garlic oil
113. Provençal tofu with tomato, olives and couscous
114. Steak au poivre with green beans and new potatoes
115. Pork medallions with apple, mustard, cabbage and new potatoes
116. Steak with red pepper-walnut sauce, bulgur and rocket
117. Smoky butter beans with feta, spinach and sourdough
118. Spiced black bean and cottage cheese skillet with tortillas

**Main-course salads (30)**

119. Chicken, orzo, cucumber and feta salad with lemon-oregano dressing
120. Chicken Caesar-style salad with yogurt dressing and sourdough croutons
121. Cobb salad with chicken, eggs and avocado
122. Coronation-style chicken rice salad with apple and yogurt
123. Chicken, avocado and black bean quinoa salad with lime
124. Turkey tabbouleh with mint, cucumber and lemon
125. Vietnamese-style chicken rice noodle salad with herbs
126. Warm salmon, new potato and asparagus salad with dill dressing
127. Tuna, white bean and charred pepper salad with rocket
128. Smoked mackerel and quinoa salad with orange and fennel
129. Seared salmon salad with rice noodles, cucumber and ginger dressing
130. Sardine panzanella with tomato and cucumber
131. Trout, asparagus and quinoa salad with chive-mustard dressing
132. Warm cod salad with chickpeas, peppers and paprika
133. Hake and couscous salad with orange, olives and mint
134. Prawn, avocado and corn rice salad with smoked paprika-lime dressing
135. Prawn and rice noodle salad with lime and peanuts
136. Prawn, white bean and rocket salad with basil-almond dressing
137. Egg, asparagus and new potato salad with gribiche dressing
138. Egg and black bean taco salad with avocado-lime dressing
139. Chopped Greek salad with eggs, feta and bulgur
140. Curried egg and rice salad with peas and apple-raisin chutney
141. Smoked tofu and potato salad with gherkins and dill
142. Crispy tofu rice noodle salad with peanuts and herbs
143. Thai-style tofu salad with cucumber, carrot, rice and lime-chilli dressing
144. Edamame, smoked tofu and couscous salad with carrot-ginger dressing
145. Nam tok (Thai beef salad) with rice noodles and mint
146. Seared steak, potato and green bean salad with anchovy-herb dressing
147. Chickpea, edamame and feta salad with sumac onions and herbs
148. Lentil, beetroot and feta salad with walnut-mustard dressing

**Pasta and gnocchi (22)**

149. Chicken and broccoli penne with garlic, chilli and parmesan
150. Chicken, mushroom and thyme orzotto with parmesan
151. Turkey, fennel and tomato rigatoni
152. Penne alla boscaiola with chicken, mushrooms and peas
153. Cajun chicken pasta with peppers and charred corn
154. Tuna, cherry tomato and courgette penne with basil
155. Salmon and asparagus orzo with lemon and dill
156. Sardine and fennel pasta with toasted breadcrumbs
157. Tuna and olive spaghetti puttanesca
158. Cod and cherry tomato spaghetti with saffron and fennel
159. Smoky cod and pepper fusilli
160. Prawn, lemon and rocket spaghetti
161. Prawn arrabbiata with penne
162. Prawn and broccoli orecchiette with chilli
163. Gnocchi with spinach, soft eggs and parmesan
164. Spring greens pasta with soft eggs and pecorino
165. Pan-fried gnocchi with smoked tofu, peas and spinach
166. Soy mince bolognese with spaghetti
167. Beef, mushroom and spinach penne with tomato
168. Pork mince, kale and chilli orecchiette
169. White bean, spinach and parmesan fusilli
170. Red lentil and ricotta penne with tomato

**Quick soups and broths (18)**

171. Avgolemono (Greek chicken, egg and lemon soup) with orzo
172. Chicken tortilla soup with black beans and corn
173. Sopa de lima (Yucatán chicken and lime soup)
174. Turkey, white bean and kale soup
175. Miso salmon broth with udon and spinach
176. Salmon, leek and potato soup with dill
177. Cod, tomato and saffron soup with bread
178. Thai-style cod and coconut noodle soup
179. Tom yum-style prawn noodle soup
180. Egg drop soup with tofu, corn and noodles
181. Stracciatella-style egg and spinach soup with parmesan and pasta
182. Laksa-style tofu noodle soup
183. Smoked tofu and vegetable minestrone with pasta
184. Edamame and pea soup with crispy tofu
185. Beef, tomato and egg noodle soup
186. Harira-style chickpea and lentil soup with eggs
187. Black bean soup with feta and pickled onions
188. Tuscan white bean soup with parmesan and toast

**Wraps, pittas and tacos (12)**

189. Harissa chicken flatbreads with cucumber, tomato and whipped feta
190. Smoky turkey soft tacos with charred corn and pickled cabbage
191. Peri-peri chicken wraps with slaw
192. Spiced salmon tacos with avocado and lime slaw
193. Smoked mackerel pittas with beetroot and horseradish yogurt
194. Cajun cod tacos with corn salsa
195. Hake gyros-style flatbreads with tzatziki and tomato
196. Masala omelette wraps with tomato and coriander
197. Tofu banh mi-style baguettes with pickled carrot
198. Soy mince tacos with salsa and cabbage
199. Steak sandwiches with rocket and charred spring onion sauce
200. Cuban-style pork sandwiches with pickles and mustard

## How it is written and checked

1. The 200 titles above, then the other 200 to the same proportions, each
   approved before any recipe is written.
2. Written in parallel batches, each checked with
   `node scripts/build-seed-library.ts --file … --rules`. `BATCH_RULES` needs a
   20-minute variant: `maxMin: 20`, `maxLines: 7`, `kcal: [450, 750]`,
   and 150 g of vegetables for salads.
3. One reviewer reads all 120 as a cook. Can every step be done in the time
   given, in a normal kitchen, by someone tired? The reviewer also checks for
   missing lines, near-copies, condiment repeats and translations.

## Open questions

- **Size of each writing round:** 400 recipes is more than three times the
  December batch. Writing and reviewing them in rounds of about 100 keeps the
  review honest.
