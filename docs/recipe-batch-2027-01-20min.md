# Recipe batch brief: 20-minute dinners

About 400 high-protein dinners that are on the table **20 minutes after the cook walks
into the kitchen**, for the night nobody wants to cook.

**Status: first 200 written** (`supabase/seed/quick-20min.json`, December 2026), now in `recipes.json` with their photos. **Second 200 written** (`supabase/seed/quick-20min-2.json`, December 2026), not yet in `recipes.json`: they wait for their photos. The mix changed, see [Second 200](#second-200-different-mix). Some titles changed slightly while writing (e.g. a carb or protein added to meet the rules); the file has the final ones.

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

## Second 200: different mix

With the first 200 in, the library has 417 dinners of 24 minutes or less. Their
gaps set the mix for the second half, which changes the proportions above:

| Gap in the 20-minute library | Count | Second 200 |
| --- | ---: | --- |
| Soups | 23 | 20 soups (first plan: 17) |
| Tagged winter / spring | 39 / 49 | 105 winter or spring (64 / 41) |
| White fish | 30 | 30 (first half: 20) |
| Pulses with dairy or eggs | 22 | 28 (first half: 12) |
| Chicken | 85 | 30 (first half: 48) |
| Italian | 83 | 9 |
| East and South-East Asian | about 115 | 25 |

**Chicken cuts:** the 20-minute library cooks chicken breast 64 times and
thigh 4 times. Of these 30, 20 use boneless, skinless thigh (19 chicken, 1
turkey), cut in strips or 2 cm pieces or flattened so it cooks in 8 minutes;
8 use chicken breast, 1 turkey breast and 1 chicken mince. Thigh goes where the
dish is traditionally dark meat or simmers in a sauce (adobo, paprikash,
plov, kedjenou, groundnut soup); breast where it is poached, sliced or cooked
in a cream sauce (chikhirtma, Olivier, à la king, tarragon cream). The cut is
shown after each chicken title, and the recipe names it.

**Proteins:** 30 chicken or turkey, 30 oily fish, 30 white fish, 18 prawns or
shellfish, 22 eggs, 22 tofu or soy, 20 beef, pork or lamb, 28 pulses with dairy
or eggs.

**Formats:** 45 bowls and plates, 30 stir-fries and pans, 45 one-pan plates,
30 salads, 15 pasta, 20 soups, 15 wraps and sandwiches.

**Cuisines the library barely covers:** 71 titles. Latin America beyond Mexico
(Peru, Brazil, Argentina, Colombia, Cuba, Venezuela, Chile, Honduras,
Trinidad), West and East Africa, Georgia, Eastern Europe (Poland, Ukraine,
Hungary, Romania, Bulgaria, Serbia), the Nordics and the Levant. No other cuisine has more than
17 titles (Spanish).

**Pantry nights:** 35 titles, marked _pantry_, are built mostly from canned
fish, canned pulses, eggs, cheese and vegetables that keep (cabbage, kale,
onions, potatoes, carrots), for the night the fridge is nearly empty. They
follow the same rules: ingredients written raw.

**Checks:** each title was compared with the 1,139 library titles (the first
200 included); the 60-odd that came out as the same dish as a library recipe
(caldo verde, lomo saltado, kuku sabzi, tofu tikka masala…) were replaced. No title
needs an ingredient the catalogue flags `exotic` (tempeh, berbere, aji amarillo,
jerk seasoning, tamarind and Thai basil were avoided). Lemon is in 2 titles,
no yogurt sauce.

**As written:** all 200 pass `node scripts/build-seed-library.ts --file supabase/seed/quick-20min-2.json --rules=20`: 11–24 min (most 18–21), 30 g+ protein and 25 %+ of the calories from it, 450–750 kcal, at most 7 lines, every one healthy. Eight agents wrote 25 each; four reviewers read 50 each as cooks (timings, missing lines, near-copies, roles, translations) and cut the sauces back to the caps. Two titles changed: the okonomiyaki gained noodles (the checker counts no carb in flour) and the moussaka-style skillet lost the word moussaka (the classifier reads it as a gratin). Skyr and cottage cheese carry the protein share in the pulse, egg and cheese dishes (19 and 18 recipes), at most 16 as a sauce; rice, bulgur, couscous and quinoa are never under 70 g for two. 33 cuisines have no tag (Ukrainian, Nigerian, Colombian…) and carry their group's (`russian`, `african`, `caribbean`…).

The season after each title is the tag it gets; _pantry_ marks pantry nights; chicken titles show the cut.

**Rice, quinoa and grain bowls or plates (45)**

201. Peruvian-spiced chicken with rice, avocado and green chilli-coriander sauce · _spring, thigh_
202. Pabellón-style bowl with shredded chicken, black beans, rice and sweet potato · _spring, thigh_
203. Lebanese chicken with rice, spiced chickpeas and toum · _spring, thigh_
204. Quick chicken plov with carrot, cumin and chickpeas · _autumn, thigh_
205. Ginger-scallion chicken with rice and bok choy · _winter, thigh_
206. Xinxim-style chicken with peanut-coconut sauce and rice · _summer, thigh_
207. Chicken à la king with peppers, peas and rice · _autumn, breast_
208. Salmon with sorrel sauce, new potatoes and peas · _spring_
209. Mackerel with beetroot, horseradish cream and dill potatoes · _winter_
210. Tuna steak with chimichurri, quinoa and charred corn · _summer_
211. Smoked salmon, quinoa and asparagus bowl with Swedish mustard-dill sauce · _spring_
212. Miso-butter salmon with rice and charred cabbage · _winter_
213. Trout with brown butter, radishes, dill and new potatoes · _spring_
214. Mackerel with pipirrana (Andalusian tomato-pepper salad) and potatoes · _summer_
215. Sole dugléré (tomato-cream sauce) with rice and spinach · _spring_
216. Sea bream with Ligurian olive, tomato and pine nut sauce and couscous · _summer_
217. Peruvian-style cod with quinoa, sweet potato and salsa criolla · _autumn_
218. Thieboudienne-style cod with tomato rice, carrot and cabbage · _winter_
219. Smoked haddock kedgeree with soft eggs and peas · _winter_
220. Amritsari-style cod with jeera rice and cucumber-onion salad · _winter_
221. Hake with pisto manchego and crispy potatoes · _autumn_
222. Brazilian coconut-lime prawns with rice and coriander · _summer_
223. Prawn rougaille (Mauritian tomato-thyme-chilli sauce) with rice · _winter_
224. Garlic-chilli prawns with arroz de tomate · _summer_
225. Shrimp creole with peppers, celery and rice · _autumn_
226. Red lentil kitchari with fried eggs and spinach · _winter, pantry_
227. Huevos pericos with rice, black beans and avocado · _summer, pantry_
228. Khai jiao (Thai crispy omelette) over rice with cucumber and chilli sauce · _summer_
229. Makhlama (Iraqi eggs with tomato, onion and minced lamb) with rice · _spring_
230. Koshari-style rice and lentils with eggs and spiced tomato sauce · _autumn, pantry_
231. Smoked tofu with paprikás krumpli (Hungarian paprika potatoes) and cucumber salad · _autumn_
232. Tofu dengaku with rice and sesame spinach · _spring_
233. Soy mince picadillo with rice, olives and raisins · _autumn, pantry_
234. Black beans with kale, orange, smoked tofu and rice (feijoada-style) · _winter_
235. Soy mince with spiced rice, peas and toasted almonds (riz a djej-style) · _spring_
236. Kabuli-style lamb mince with carrot and raisin rice · _winter_
237. Loco moco (beef patty, rice, fried egg and mushroom gravy) · _autumn_
238. Vaca frita-style crispy beef with onions, lime, rice and black beans · _winter_
239. Pork tenderloin with mujdei (Romanian garlic sauce), polenta and cucumber salad · _summer_
240. Maharagwe (Swahili coconut kidney bean curry) with rice and fried eggs · _autumn, pantry_
241. Paneer bhurji with rice and spinach · _winter_
242. Mujaddara-style lentil rice with crispy onions, feta and cucumber · _autumn, pantry_
243. Halloumi and chickpeas with sumac onions, bulgur and parsley · _summer_
244. Mercimekli bulgur (Turkish lentil bulgur) with feta and tomato salad · _autumn_
245. Lobio (Georgian kidney beans with walnuts and coriander) with feta and bread · _winter, pantry_

**Stir-fries and pans (30)**

246. Thai cashew chicken with peppers and rice · _summer, breast_
247. Chicken yakisoba with cabbage and carrot · _autumn, thigh_
248. Pollo con rajas (chicken with roasted pepper strips and crème fraîche) with rice · _winter, breast_
249. Chettinad-style chicken pepper fry with rice · _summer, thigh_
250. Chicken adobo-style strips with garlic rice and green beans · _winter, thigh_
251. Salmon and asparagus soba with sesame-ginger dressing · _spring_
252. Nikkei-style tuna with soy-lime, quinoa and stir-fried greens · _summer_
253. Smoked mackerel, cabbage and caraway pan-fry with potatoes · _winter, pantry_
254. Cod in Thai red curry with green beans and rice noodles · _autumn_
255. Cod cafreal (Goan green masala) with rice and green beans · _winter_
256. Hake, chorizo and pepper sauté with rice · _autumn_
257. Prawn and broccoli lo mein · _summer_
258. Salt-and-pepper squid with rice and green beans · _summer_
259. Mie goreng with prawns, cabbage and fried shallots · _winter_
260. Pancit canton (Filipino prawn and vegetable noodles) · _spring_
261. Okonomiyaki (Japanese cabbage pancake) with prawns and spring onion · _winter_
262. Five-spice tofu and celery stir-fry with rice · _winter_
263. Smoked tofu fajita skillet with peppers, onions and rice · _summer_
264. Smoked tofu saag aloo with kale and spiced potatoes · _winter_
265. Lok lak-style tofu with lime-pepper sauce, tomato, lettuce and rice · _summer_
266. Tofu in Thai green curry with aubergine and rice noodles · _summer_
267. Butadon (Hokkaido-style glazed pork bowl) with rice and cabbage · _winter_
268. Beef tibs (Ethiopian sautéed beef with onion, rosemary and chilli) with rice and greens · _winter_
269. Pork tigania (Greek pan-fried pork with wine and mustard) with pitta and tomato · _summer_
270. Chakapuli-style lamb with tarragon, white wine and potatoes · _spring_
271. Halloumi, courgette and chickpea pan with harissa and couscous · _summer_
272. Sukuma wiki (Kenyan braised greens) with eggs and potatoes · _winter_
273. Paneer, pea and spinach stir-fry with cumin potatoes · _spring_
274. Samaki wa kupaka (Swahili coconut-lime fish) with rice and greens · _winter_
275. Trinidad curry fish with potatoes and rice · _winter_

**One-pan plates (45)**

276. Chicken paprikash with egg noodles and cucumber salad · _winter, thigh_
277. Chicken with tarragon cream, asparagus and new potatoes · _spring, breast_
278. Pollo al ajillo (Spanish garlic chicken) with potatoes and peppers · _autumn, thigh_
279. Kedjenou-style chicken with tomato, pepper and aubergine, with rice · _winter, thigh_
280. Turkey schnitzel with Austrian potato salad and cucumber · _spring, turkey breast_
281. Chicken with dill-cream sauce, new potatoes and mizeria (Polish cucumber salad) · _spring, breast_
282. Chicken with chestnuts, Brussels sprouts and bacon, with potatoes · _winter, thigh_
283. Mackerel with apple, cider, mustard and potatoes · _autumn_
284. Escabeche-style trout with potatoes and peppers · _summer_
285. Salmon in Bengali mustard sauce (shorshe) with rice · _autumn_
286. Tuna steak with ratatouille-style courgette and couscous · _summer_
287. Smoked mackerel and potato hash with fried eggs and kale · _winter, pantry_
288. Salmon with spring greens, broad beans, herb butter and new potatoes · _spring_
289. Sardine and white bean skillet with tomato, kale and toast · _winter, pantry_
290. Smoked haddock with leeks, mustard cream and potatoes · _winter_
291. Escovitch-style cod with pickled peppers, carrot and rice · _summer_
292. Cod a la vizcaína (Basque red pepper sauce) with potatoes · _autumn_
293. Cod in obe ata (Nigerian tomato-pepper stew) with rice · _summer_
294. Sea bass with tarator (tahini-walnut sauce) and herby bulgur · _spring_
295. Cod po polsku (with egg and dill butter), potatoes and green beans · _spring_
296. Gambas al pil-pil with potatoes and green beans · _summer_
297. Prawn étouffée with rice · _winter_
298. Mussels Bulhão Pato-style with garlic, coriander, white beans and bread · _spring_
299. Mish-mash (Bulgarian peppers, tomato, eggs and feta) with bread · _summer_
300. Frittata with asparagus, peas and ricotta, with potatoes · _spring_
301. Huevos rotos (eggs over potatoes with ham and peppers) · _spring_
302. Bayd bi banadoura (Lebanese eggs with tomato, garlic and mint) with chickpeas and pitta · _spring_
303. Akuri (Parsi spiced scrambled eggs) with toast and kachumber salad · _winter, pantry_
304. Bauernfrühstück (German potato, ham and egg pan) with gherkins · _spring_
305. Ojja (Tunisian eggs with merguez and peppers) with bread · _winter_
306. Eggs in horseradish sauce with potatoes and beetroot (Polish-style) · _winter, pantry_
307. Kuru fasulye (Turkish white bean and tomato stew) with rice and pickled peppers · _winter, pantry_
308. Enfrijoladas (tortillas in black bean sauce) with feta and avocado · _autumn, pantry_
309. Japanese-style tofu curry with carrot, potato and rice · _winter_
310. Patatas a la riojana (paprika potato stew) with smoked tofu · _winter, pantry_
311. Unstuffed golubtsy (cabbage, soy mince and rice skillet with tomato) · _autumn_
312. Pork tenderloin with apples, cider and mustard, and potatoes · _autumn_
313. Steak with salsa criolla, potatoes and green beans · _summer_
314. Lamb mince and aubergine skillet (moussaka-style) with bread · _summer_
315. Porotos granados (Chilean bean, squash and corn stew) with feta · _autumn_
316. Sausages with lentils, carrot and mustard · _winter, pantry_
317. Mavromatika (Greek black-eyed beans) with spinach, feta and bread · _spring_
318. Espinacas con garbanzos (Andalusian chickpeas and spinach) with fried eggs and bread · _winter, pantry_
319. Spanakorizo (Greek spinach rice) with feta and chickpeas · _spring_
320. Welsh rarebit butter beans with leeks on toast · _winter, pantry_

**Main-course salads (30)**

321. Chickpea horiatiki with feta and toasted pitta · _summer_
322. Olivier salad with chicken, potato, peas and gherkins · _winter, breast_
323. Larb gai (Thai minced chicken salad) with rice and herbs · _summer, mince_
324. Warm chicken, kale and apple salad with walnuts, blue cheese and bulgur · _autumn, breast_
325. Smoked mackerel, apple, fennel and potato salad with caper-chive dressing · _autumn, pantry_
326. Hot-smoked salmon, asparagus and new potato salad with egg and chives · _spring_
327. Peruvian quinoa salad with tuna, corn and avocado · _summer, pantry_
328. Seared salmon with fattoush · _summer_
329. Seared trout with vinegret (Ukrainian beetroot, potato and pickle salad) · _autumn_
330. Le grand aïoli (cod, eggs, potatoes and green beans with garlic mayonnaise) · _spring_
331. Sea bass with panzanella · _summer_
332. Seared cod with warm potato, radish and dill salad · _spring_
333. Sea bream with çoban salatası (Turkish shepherd's salad) and bulgur · _summer_
334. Bún tôm (Vietnamese prawn noodle salad with herbs) · _summer_
335. Squid, chickpea and rocket salad with chorizo · _summer_
336. Warm cod, white bean and roasted pepper salad with smoked paprika · _summer_
337. Salade lyonnaise (frisée with bacon, poached eggs and croutons) with potatoes · _autumn_
338. Salade piémontaise (potato, egg, ham, gherkin and tomato) · _summer_
339. Spring salad of soft eggs, radish, peas and new potatoes with mustard vinaigrette · _spring_
340. Smashed cucumber salad with crispy tofu and rice · _summer_
341. Smoked tofu Waldorf with celery, apple, walnuts and bulgur · _autumn_
342. Smoked tofu and cabbage slaw with sesame-orange dressing and quinoa · _winter_
343. Roast pepper salad with seared pork tenderloin and potatoes · _summer_
344. Yam nua (Thai beef salad) with rice · _summer_
345. Kısır-style bulgur salad with halloumi and roasted peppers · _summer, pantry_
346. Lentils with goat cheese, walnuts and pear · _autumn, pantry_
347. Balela (black bean and chickpea salad) with feta and pita · _summer_
348. Warm butter bean, kale and cheddar salad with mustard croutons · _winter_
349. Azifa (Ethiopian lentil salad with mustard and chilli) with feta and bread · _spring_
350. Broad bean, pea and feta salad with mint and bulgur · _spring_

**Pasta (15)**

351. Fideuà with prawns and squid, with alioli · _spring_
352. Prawn, asparagus and mint orzo · _spring_
353. Tuna, pea and mint orecchiette · _spring_
354. Mackerel, Brussels sprouts and chilli spaghetti · _winter_
355. Smoked mackerel, leek and crème fraîche fusilli · _winter_
356. Ragù di pesce (white fish and cherry tomato sauce) with linguine · _summer_
357. Cod, leek and saffron orzo · _autumn_
358. Napolitan (Japanese ketchup spaghetti) with chicken and peppers · _autumn, thigh_
359. Giouvetsi-style chicken orzo with tomato, feta and oregano · _winter, thigh_
360. Stovetop mac and cheese with peas and cottage cheese · _winter, pantry_
361. Soy mince and aubergine pasta alla Norma · _summer, pantry_
362. Łazanki with smoked tofu, cabbage and mushrooms · _winter_
363. Penne with pork, fennel and white wine ragù · _winter_
364. Macarrones con chorizo y tomate (Spanish chorizo and tomato pasta) · _autumn_
365. Túrós csusza (Hungarian noodles with cottage cheese, bacon and dill) · _winter_

**Quick soups and broths (20)**

366. Kapuśniak (Polish sauerkraut soup) with ham, potato and dill · _winter_
367. Chupe de camarones (Peruvian prawn chowder with corn, potato and egg) · _winter_
368. Fasolada (Greek white bean and tomato soup) with feta toasts · _winter, pantry_
369. Quick borscht with white beans, cabbage, dill and soft-boiled eggs · _winter, pantry_
370. Trout and sorrel soup with new potatoes · _spring_
371. Cullen skink (smoked haddock, leek and potato soup) · _winter_
372. Moqueca-style cod and pepper soup with coconut and rice · _summer_
373. West African groundnut soup with chicken, tomato and spinach over rice · _autumn, thigh_
374. Shorbat adas (Levantine red lentil soup) with crispy chickpeas and feta toasts · _winter, pantry_
375. Sopa de ajo (Castilian garlic soup) with poached eggs, ham and bread · _winter, pantry_
376. Avgolemono with orzo, white beans and spinach · _winter, pantry_
377. Canh đậu hũ (Vietnamese tofu and tomato soup) with rice noodles · _winter_
378. Ajiaco-style chicken, potato and corn soup with capers and avocado · _autumn, thigh_
379. Mussel, fennel and saffron soup with garlic toast · _spring_
380. Açorda (Portuguese garlic-coriander bread soup) with cod and poached eggs · _spring_
381. Chikhirtma (Georgian chicken and herb soup) with bread · _winter, breast_
382. Quick goulash soup with beef, peppers, potatoes and caraway · _autumn_
383. Coconut-lemongrass soup with smoked tofu, mushrooms and rice noodles · _autumn_
384. Smoked mackerel, sweetcorn and potato chowder · _autumn, pantry_
385. Marmitako (Basque tuna, pepper and potato stew) · _autumn_

**Wraps, sandwiches and tacos (15)**

386. Rolex (Ugandan egg and vegetable omelette rolled in a flatbread) · _summer, pantry_
387. Suya-spiced chicken wraps with tomato, onion and cabbage · _summer, thigh_
388. Bifanas (Portuguese garlic-wine pork sandwiches) · _summer_
389. Ćevapi with roasted pepper relish, onion and flatbread · _summer_
390. Smørrebrød with smoked mackerel, egg and radish · _spring_
391. Balık ekmek (Istanbul mackerel sandwich) with onion and lettuce · _summer_
392. Räksmörgås (Swedish prawn and egg open sandwich) · _spring_
393. Fish tostadas with avocado and pickled onion · _summer_
394. Cod po'boy with remoulade and lettuce · _autumn_
395. Turkey döner-style flatbreads with red cabbage · _winter, turkey thigh_
396. Chicken tikka kathi rolls with onion and green chutney · _autumn, thigh_
397. Breakfast burritos with eggs, black beans and peppers · _autumn, pantry_
398. Smoked tofu BLT with avocado · _winter, pantry_
399. Seitan gyros with tomato, onion and pitta · _autumn, pantry_
400. Baleadas (Honduran flour tortillas with refried beans, cheese and egg) · _autumn, pantry_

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
