import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  instagramPostFromEmbed, isSocialHost, isSocialImageHost, MAX_LINES, recipeFromCaption, socialPlatform, socialRef, tiktokPostFromPage,
} from '../social.ts';
import { extractJsonLdRecipe } from '../jsonld.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('tells Instagram and TikTok links from other pages', () => {
  assert.equal(socialPlatform('https://www.instagram.com/reel/C9abc_12/?igsh=xyz'), 'instagram');
  assert.equal(socialPlatform('https://instagr.am/p/abc/'), 'instagram');
  assert.equal(socialPlatform('https://vm.tiktok.com/ZMh123/'), 'tiktok');
  assert.equal(socialPlatform('https://www.tiktok.com/@cook/video/123'), 'tiktok');
  assert.equal(socialPlatform('https://www.bbcgoodfood.com/recipes/x'), null);
  assert.equal(socialPlatform('https://notinstagram.com.evil.io/p/x'), null);
  assert.equal(socialPlatform('not a url'), null);
  assert.equal(socialPlatform('https://instagram.com.evil.io/p/abc'), null);
  assert.equal(socialPlatform('https://evil.io/?u=instagram.com/p/abc'), null);
  assert.equal(socialPlatform('javascript://instagram.com/%0aalert(1)'), null);
  assert.equal(socialPlatform('ftp://www.instagram.com/p/abc/'), null);
});

test('only the apps\' own hosts and CDNs are allowed', () => {
  assert.ok(isSocialHost('instagram', 'www.instagram.com'));
  assert.ok(isSocialHost('instagram', 'instagr.am'));
  assert.ok(!isSocialHost('instagram', 'www.tiktok.com'));
  assert.ok(!isSocialHost('instagram', 'evilinstagram.com'));
  assert.ok(isSocialHost('tiktok', 'vm.tiktok.com'));
  assert.ok(!isSocialHost('tiktok', 'tiktok.com.evil.io'));
  assert.ok(isSocialImageHost('scontent-iad3-1.cdninstagram.com'));
  assert.ok(isSocialImageHost('p16-common-sign.tiktokcdn-us.com'));
  assert.ok(isSocialImageHost('p77-sign-va.tiktokcdn.com'));
  assert.ok(!isSocialImageHost('cdninstagram.com.evil.io'));
  assert.ok(!isSocialImageHost('example.com'));
});

test('finds the post a link names, from its path only', () => {
  assert.deepEqual(socialRef('https://www.instagram.com/reel/C9abc_12/?igsh=xyz'), {
    platform: 'instagram', id: 'C9abc_12', canonical: 'https://www.instagram.com/p/C9abc_12/',
    page: 'https://www.instagram.com/p/C9abc_12/embed/captioned/', redirects: false,
  });
  assert.equal(socialRef('https://www.instagram.com/p/BsOGulcndj-/')!.id, 'BsOGulcndj-');
  assert.equal(socialRef('https://www.instagram.com/some.cook/reel/XYZab/')!.id, 'XYZab');
  assert.equal(socialRef('https://www.instagram.com/tv/XYZab')!.id, 'XYZab');
  // Not posts: a profile, a story, a login page whose query names a post.
  for (const url of [
    'https://www.instagram.com/some.cook/',
    'https://www.instagram.com/stories/some.cook/123/',
    'https://www.instagram.com/accounts/login/?next=/p/BsOGulcndj-/',
    'https://www.instagram.com/p/../../etc/',
  ]) {
    const ref = socialRef(url)!;
    assert.equal(ref.id, null, url);
    assert.equal(ref.redirects, false, url);
  }
  assert.equal(socialRef('https://www.instagram.com/share/reel/BAabc123/')!.redirects, true);

  assert.deepEqual(socialRef('https://www.tiktok.com/@chef.anna/video/7301234567890123456?is_from_webapp=1&_r=1'), {
    platform: 'tiktok', id: '7301234567890123456', canonical: 'https://www.tiktok.com/@chef.anna/video/7301234567890123456',
    page: 'https://www.tiktok.com/@chef.anna/video/7301234567890123456', redirects: false,
  });
  assert.equal(socialRef('https://www.tiktok.com/@chef/photo/7301234567890123456')!.canonical, 'https://www.tiktok.com/@chef/photo/7301234567890123456');
  assert.equal(socialRef('https://m.tiktok.com/v/7301234567890123456.html')!.id, '7301234567890123456');
  assert.equal(socialRef('https://vm.tiktok.com/ZMh7aBc/')!.redirects, true);
  assert.equal(socialRef('https://www.tiktok.com/t/ZTabc/')!.redirects, true);
  assert.equal(socialRef('https://www.tiktok.com/@chef.anna')!.id, null);
  assert.equal(socialRef('https://www.tiktok.com/@chef/video/notanumber')!.id, null);
  assert.equal(socialRef('https://www.bbcgoodfood.com/recipes/x'), null);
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

test('hostile pages and captions are read in linear time and bounded', () => {
  const N = 1_000_000;
  const pages = [
    '<a '.repeat(N / 3),
    '<script type="application/ld+json">{'.repeat(N / 40),
    '<div class="Caption">' + '<a class="CaptionUsername" '.repeat(N / 30),
    '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">' + '{'.repeat(N),
    '<meta property="og:description" '.repeat(N / 33),
  ];
  for (const page of pages) {
    const t = Date.now();
    extractJsonLdRecipe(page);
    instagramPostFromEmbed('<div class="Caption">' + page);
    tiktokPostFromPage(page);
    assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
  }
  const captions = ['#a' + '. '.repeat(N / 2) + '!', ('1 g x\n').repeat(N / 6), '1 ' + 'a'.repeat(N)];
  for (const caption of captions) {
    const t = Date.now();
    const r = recipeFromCaption(caption);
    assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
    if (r) assert.ok(r.ingredients.length <= MAX_LINES && r.steps.length <= MAX_LINES);
  }
});

test('broken entities and deep JSON don\'t throw', () => {
  assert.doesNotThrow(() => extractJsonLdRecipe('<script type="application/ld+json">{"@type":"Recipe","name":"&#99999999999; &#xD800;","recipeIngredient":["a","b"]}</script>'));
  const deep = '['.repeat(5000) + ']'.repeat(5000);
  assert.equal(extractJsonLdRecipe(`<script type="application/ld+json">${deep}</script>`), null);
});
