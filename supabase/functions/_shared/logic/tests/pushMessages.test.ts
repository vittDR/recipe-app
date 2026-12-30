import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evening, pushMessage } from '../../push-messages.ts';

// Thursday 10 December 2026.
const today = '2026-12-10';
const meal = { name: 'Lisa', recipe_en: 'Passatelli in broth', recipe_fr: 'Passatelli en bouillon', today };

test('an evening within the next 6 days is its weekday, later ones a short date', () => {
  assert.deepEqual(evening('2026-12-12', 'en', today), { text: 'Saturday', weekday: true });
  assert.deepEqual(evening('2026-12-16', 'fr', today), { text: 'mercredi', weekday: true });
  assert.deepEqual(evening('2026-12-17', 'en', today), { text: 'Thu 17 Dec', weekday: false });
  assert.equal(evening('2026-12-19', 'fr', today).text, 'sam. 19 déc.');
  assert.equal(evening('2026-12-09', 'en', today).weekday, false);
});

test('meal_planned names the person, the day and the dish, and opens the calendar on that day', () => {
  assert.deepEqual(pushMessage('meal_planned', 'en', { ...meal, date: '2026-12-12' }), {
    title: 'Lisa planned Saturday’s dinner', body: 'Passatelli in broth. Tap to see it.', url: '/calendar?date=2026-12-12',
  });
  assert.equal(pushMessage('meal_planned', 'fr', { ...meal, date: '2026-12-19' })?.title, 'Lisa a prévu le dîner du sam. 19 déc.');
});

test('meal_moved says where the dish went and opens that day', () => {
  const en = pushMessage('meal_moved', 'en', { ...meal, date: '2026-12-11', to_date: '2026-12-12' });
  assert.deepEqual(en, { title: 'Lisa moved Friday’s dinner', body: 'Passatelli in broth is now on Saturday.', url: '/calendar?date=2026-12-12' });
  const fr = pushMessage('meal_moved', 'fr', { ...meal, date: '2026-12-11', to_date: '2026-12-12' });
  assert.equal(fr?.title, 'Lisa a déplacé le dîner de vendredi');
  assert.equal(fr?.body, 'Passatelli en bouillon passe à samedi.');
});

test('meal_removed opens Tonight', () => {
  assert.deepEqual(pushMessage('meal_removed', 'fr', { ...meal, date: '2026-12-12' }), {
    title: 'Lisa a retiré le dîner de samedi', body: 'Rien de prévu pour l’instant.', url: '/',
  });
});

test('without a first name: the household, then someone in the household', () => {
  assert.equal(pushMessage('nudge', 'en', { deck_id: 'd', household: 'Chez Lisa' })?.title, 'Chez Lisa is waiting');
  assert.equal(pushMessage('nudge', 'en', { deck_id: 'd' })?.title, 'Someone in your household is waiting');
  assert.equal(pushMessage('deck_dealt', 'fr', { deck_id: 'd', name: '  ' })?.title, 'Quelqu’un du foyer a lancé le deck du soir');
});

test('a suggested dinner names both dishes and opens its evening', () => {
  const p = { ...meal, instead_en: 'Seared salmon bowl', instead_fr: 'Bowl au saumon', date: today, today };
  assert.deepEqual(pushMessage('dinner_suggested', 'en', p), {
    title: 'Lisa suggests another dish', body: 'Passatelli in broth instead of Seared salmon bowl. Tap to answer.', url: `/?date=${today}`,
  });
  assert.equal(pushMessage('dinner_countered', 'fr', { ...p, date: '2026-12-12' })?.body,
    'Passatelli en bouillon à la place de Bowl au saumon, samedi. Touchez pour répondre.');
});

test('the answer to a suggestion says what dinner is', () => {
  const p = { ...meal, date: today, today };
  assert.deepEqual(pushMessage('dinner_switched', 'en', p), {
    title: 'Lisa said yes', body: 'Tonight’s dinner is now Passatelli in broth.', url: `/?date=${today}`,
  });
  assert.equal(pushMessage('dinner_switched', 'en', { ...p, date: '2026-12-12' })?.body, 'Saturday’s dinner is now Passatelli in broth.');
  assert.equal(pushMessage('dinner_kept', 'en', p)?.body, 'It’s still Passatelli in broth tonight.');
  assert.equal(pushMessage('dinner_kept', 'fr', p)?.title, 'Lisa préfère garder le dîner prévu');
});
