import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  captionTags, instagramEmbedUrl, instagramPostFromEmbed, linkedPagesFromCaption, recipeFromCaption, socialPlatform,
  tiktokPostFromPage,
} from '../social.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('tells Instagram and TikTok links from other pages', () => {
  assert.equal(socialPlatform('https://www.instagram.com/reel/C9abc_12/?igsh=xyz'), 'instagram');
  assert.equal(socialPlatform('https://instagr.am/p/abc/'), 'instagram');
  assert.equal(socialPlatform('https://vm.tiktok.com/ZMh123/'), 'tiktok');
  assert.equal(socialPlatform('https://www.tiktok.com/@cook/video/123'), 'tiktok');
  assert.equal(socialPlatform('https://www.bbcgoodfood.com/recipes/x'), null);
  assert.equal(socialPlatform('https://notinstagram.com.evil.io/p/x'), null);
  assert.equal(socialPlatform('not a url'), null);
});

test('finds the embed page of posts, reels and posts under a username', () => {
  assert.equal(instagramEmbedUrl('https://www.instagram.com/reel/C9abc_12/?igsh=xyz'), 'https://www.instagram.com/p/C9abc_12/embed/captioned/');
  assert.equal(instagramEmbedUrl('https://www.instagram.com/p/BsOGulcndj-/'), 'https://www.instagram.com/p/BsOGulcndj-/embed/captioned/');
  assert.equal(instagramEmbedUrl('https://www.instagram.com/some.cook/reel/XYZ/'), 'https://www.instagram.com/p/XYZ/embed/captioned/');
  assert.equal(instagramEmbedUrl('https://www.instagram.com/some.cook/'), null);
});

test('reads the caption, picture and author of an Instagram embed page', () => {
  const post = instagramPostFromEmbed(fixture('instagram-embed.html'))!;
  assert.equal(post.author, '@world_record_egg');
  assert.match(post.caption, /^Let’s set a world record together/);
  assert.match(post.caption, /#LikeTheEgg #EggSoldiers #EggGang$/);
  assert.ok(!post.caption.includes('View all'), 'comment link left out');
  assert.match(post.imageUrl!, /^https:\/\/scontent[^ ]+\.jpg\?.*&_nc_cat=/);
});

test('reads the caption of a TikTok page', () => {
  const post = tiktokPostFromPage(fixture('tiktok-page.html'))!;
  assert.match(post.caption, /^Scramble up ur name/);
  assert.equal(post.author, '@scout2015');
  assert.match(post.imageUrl!, /^https:\/\//);
  assert.equal(tiktokPostFromPage('<html></html>'), null);
});

test('a caption that is not a recipe gives nothing', () => {
  assert.equal(recipeFromCaption(instagramPostFromEmbed(fixture('instagram-embed.html'))!.caption), null);
  assert.equal(recipeFromCaption('Full recipe on my blog, link in bio! 🍝 #pasta #dinner'), null);
  assert.equal(recipeFromCaption('Spent 2 days in Rome and ate 3 pizzas a day 😅'), null);
});

test('an English caption with headers, emoji bullets and numbered steps', () => {
  const caption = `HIGH PROTEIN CHICKEN KATSU CURRY 🍛 (only 550 kcal!)

Serves 2 · Prep: 10 min · Cook: 25 mins

Ingredients:
🍗 2 chicken breasts
🥚 1 egg, beaten
▪️ 60g panko breadcrumbs
- 1 onion, diced
• 2 tbsp curry powder
For the sauce:
* 300ml chicken stock
* 1 tsp honey
Salt to taste

Method:
1. Flatten the chicken and dip in egg, then panko.
2) Air fry at 200°C for 15 minutes.
Step 3: Fry the onion, add curry powder, stock and honey; simmer 10 min.

Follow @highproteinkitchen for more!
#katsu #highprotein #fyp #mealprep`;
  const r = recipeFromCaption(caption, 'https://img/x.jpg')!;
  assert.equal(r.title, 'High Protein Chicken Katsu Curry');
  assert.deepEqual(r.ingredients, [
    '2 chicken breasts', '1 egg, beaten', '60g panko breadcrumbs', '1 onion, diced', '2 tbsp curry powder',
    '300ml chicken stock', '1 tsp honey', 'Salt to taste',
  ]);
  assert.deepEqual(r.steps, [
    'Flatten the chicken and dip in egg, then panko.',
    'Air fry at 200°C for 15 minutes.',
    'Fry the onion, add curry powder, stock and honey; simmer 10 min.',
  ]);
  assert.equal(r.servings, 2);
  assert.equal(r.language, 'en');
  assert.deepEqual(r.tags, ['katsu', 'highprotein', 'mealprep']);
  assert.equal(r.imageUrl, 'https://img/x.jpg');
  assert.equal(r.loose, false);
});

test('prep and cook times on their own lines add up to the total', () => {
  const r = recipeFromCaption(`Quick pasta\nPrep time: 5 min\nCook time: 1 h 10\nIngredients\n200 g pasta\n2 garlic cloves\nMethod\nBoil the pasta.`)!;
  assert.equal(r.prepMin, 5);
  assert.equal(r.cookMin, 60);
  assert.equal(r.totalMin, 65);
});

test('a French caption without headers: the amount lines are the ingredients', () => {
  const caption = `Gratin dauphinois de mamie 🥔 pour 4 personnes

1 kg de pommes de terre
50 cl de crème entière
2 gousses d'ail
Une pincée de muscade

Préparation :
Éplucher et couper les pommes de terre en fines rondelles.
Frotter le plat avec l'ail, ajouter les pommes de terre et la crème.
Cuire 1 h à 160°C.

#gratin #recettefacile`;
  const r = recipeFromCaption(caption)!;
  assert.equal(r.title, 'Gratin dauphinois de mamie pour 4 personnes');
  assert.deepEqual(r.ingredients, ['1 kg de pommes de terre', '50 cl de crème entière', "2 gousses d'ail", 'Une pincée de muscade']);
  assert.equal(r.steps.length, 3);
  assert.equal(r.servings, 4);
  assert.equal(r.language, 'fr');
});

test('an Italian caption with keycap steps and an inline ingredient list', () => {
  const caption = `Pasta al limone 🍋 pronta in 15 minuti!

Ingredienti: 320 g di spaghetti, 1 limone, 40 g di burro, 50 g di parmigiano

1️⃣ Cuocere la pasta in acqua salata.
2️⃣ Sciogliere il burro con la scorza del limone.
3️⃣ Mantecare con il parmigiano e un po' di acqua di cottura.`;
  const r = recipeFromCaption(caption)!;
  assert.equal(r.title, 'Pasta al limone pronta in 15 minuti');
  assert.deepEqual(r.ingredients, ['320 g di spaghetti', '1 limone', '40 g di burro', '50 g di parmigiano']);
  assert.deepEqual(r.steps, [
    'Cuocere la pasta in acqua salata.',
    'Sciogliere il burro con la scorza del limone.',
    "Mantecare con il parmigiano e un po' di acqua di cottura.",
  ]);
  assert.equal(r.language, 'it');
});

test('without a method list, the prose becomes loose steps', () => {
  const r = recipeFromCaption(`Easy shakshuka for a lazy Sunday.
Fry the onion and pepper until soft. Add the tomatoes and simmer, then crack in the eggs and cover.
Ingredients:
1 onion
1 red pepper
1 tin chopped tomatoes
4 eggs`)!;
  assert.equal(r.title, 'Easy shakshuka for a lazy Sunday');
  assert.equal(r.ingredients.length, 4);
  assert.equal(r.loose, true);
  assert.deepEqual(r.steps, ['Fry the onion and pepper until soft.', 'Add the tomatoes and simmer, then crack in the eggs and cover.']);
});

test('"for 2 hours" is not two servings', () => {
  const r = recipeFromCaption(`Slow beef ragù\nIngredients:\n500 g beef shin\n1 onion\nMethod:\nSimmer for 2 hours.`)!;
  assert.equal(r.servings, null);
});

test('finds the recipe page a caption links to', () => {
  assert.deepEqual(linkedPagesFromCaption('Full recipe: https://www.myblog.com/creamy-pasta/ 🍝'), ['https://www.myblog.com/creamy-pasta/']);
  // Written without https://, ending a sentence or in brackets.
  assert.deepEqual(linkedPagesFromCaption('Recipe on myblog.com/pasta-alla-norma.'), ['https://myblog.com/pasta-alla-norma']);
  assert.deepEqual(linkedPagesFromCaption('(recette ici : https://cuisine.fr/r/123?ref=ig)'), ['https://cuisine.fr/r/123?ref=ig']);
  // Short links are kept: the function follows them.
  assert.deepEqual(linkedPagesFromCaption('👉 bit.ly/3xYz'), ['https://bit.ly/3xYz']);
});

test('leaves out links that never hold the recipe', () => {
  assert.deepEqual(linkedPagesFromCaption('Full recipe in bio 👉 linktr.ee/cook and on youtu.be/abc'), []);
  assert.deepEqual(linkedPagesFromCaption('Follow @cook and https://www.instagram.com/cook/ 🔥'), []);
  assert.deepEqual(linkedPagesFromCaption('My pan: https://amzn.to/3abc #ad'), []);
  // A home page has no recipe data; an e-mail address isn't a link.
  assert.deepEqual(linkedPagesFromCaption('More on myblog.com! hello@myblog.com/x'), []);
  assert.deepEqual(linkedPagesFromCaption('Spent 2 days in Rome 😅 #pasta'), []);
  assert.deepEqual(linkedPagesFromCaption('javascript:alert(1)/x'), []);
});

test('at most two links, each once, in the order written', () => {
  const caption = 'https://a.com/x https://a.com/x#comments b.fr/y c.it/z';
  assert.deepEqual(linkedPagesFromCaption(caption), ['https://a.com/x', 'https://b.fr/y']);
  assert.deepEqual(linkedPagesFromCaption(caption, 5), ['https://a.com/x', 'https://b.fr/y', 'https://c.it/z']);
});

test('a caption\'s hashtags as tags, without the ones every post carries', () => {
  assert.deepEqual(captionTags('So good #Pasta #fyp #pasta #recipe #weeknight_dinner'), ['pasta', 'weeknight_dinner']);
  assert.deepEqual(captionTags('No tags here'), []);
});
