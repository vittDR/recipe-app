import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntities, durationToMinutes, extractJsonLdRecipe, totalMinutes } from '../jsonld.ts';

const page = `<html lang="fr"><head>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"WebSite","name":"Site"},
 {"@type":["Recipe"],"name":"Poulet au citron &amp; épinards","recipeYield":["4","4 portions"],
  "totalTime":"PT1H5M","prepTime":"PT15M","cookTime":"PT40M","image":[{"@type":"ImageObject","url":"https://x/img.jpg"}],
  "recipeIngredient":["600 g de blanc de poulet","200 g d&#39;épinards"],
  "recipeInstructions":[{"@type":"HowToSection","name":"Prep","itemListElement":[{"@type":"HowToStep","text":"Couper le poulet."}]},
                        {"@type":"HowToStep","text":"Cuire <b>10 min</b>."}],
  "keywords":"rapide, poulet","recipeCategory":"Plat"}]}
</script></head><body><nav>menu</nav><p>Hello</p><p>World</p></body></html>`;

test('extracts a recipe from @graph JSON-LD', () => {
  const r = extractJsonLdRecipe(page)!;
  assert.equal(r.title, 'Poulet au citron & épinards');
  assert.deepEqual(r.ingredients, ['600 g de blanc de poulet', "200 g d'épinards"]);
  assert.deepEqual(r.steps, ['Couper le poulet.', 'Cuire 10 min .']);
  assert.equal(r.servings, 4);
  assert.equal(r.totalMin, 65);
  assert.equal(r.prepMin, 15);
  assert.equal(r.cookMin, 40);
  assert.equal(r.imageUrl, 'https://x/img.jpg');
  assert.deepEqual(r.tags, ['plat', 'rapide', 'poulet']);
  assert.equal(r.language, 'fr');
});

test('no recipe -> null', () => {
  assert.equal(extractJsonLdRecipe('<html><script type="application/ld+json">{"@type":"Article"}</script></html>'), null);
});

test('total falls back to prep + cook', () => {
  const r = extractJsonLdRecipe(page.replace('"totalTime":"PT1H5M",', ''))!;
  assert.equal(r.totalMin, 55);
  const none = extractJsonLdRecipe(page.replace(/"(total|prep|cook)Time":"[^"]+",/g, ''))!;
  assert.deepEqual([none.totalMin, none.prepMin, none.cookMin], [null, null, null]);
});

test('durations', () => {
  assert.equal(durationToMinutes('PT45M'), 45);
  assert.equal(durationToMinutes('PT2H'), 120);
  assert.equal(durationToMinutes('nonsense'), null);
});

test('numeric entities past Unicode or lone surrogates do not throw', () => {
  assert.equal(decodeEntities('a&#99999999;b&#xD800;c&#233;'), 'a�b�cé');
});

test('a relative image is made absolute against the page', () => {
  const html = '<script type="application/ld+json">{"@type":"Recipe","name":"X","recipeIngredient":["1 egg"],"image":"/img/x.jpg"}</script>';
  assert.equal(extractJsonLdRecipe(html, 'https://site.example/recettes/x')!.imageUrl, 'https://site.example/img/x.jpg');
  assert.equal(extractJsonLdRecipe(html)!.imageUrl, '/img/x.jpg');
});

test('total time falls back to preparation plus cooking', () => {
  assert.equal(totalMinutes(null, 10, 20), 30);
  assert.equal(totalMinutes(45, 10, 20), 45);
  assert.equal(totalMinutes(0, null, null), null);
});
