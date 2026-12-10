// Push notification copy, by outbox kind and profile locale.

type Locale = 'en' | 'fr';
type Payload = Record<string, unknown>;

interface Message {
  title: string;
  body: string;
  url: string;
}

const name = (p: Payload) => String(p.name ?? '').trim();
/** Who did it: their first name, else the household's name (before anyone has named themselves), never a relationship. */
const who = (p: Payload, l: Locale) =>
  name(p) || String(p.household ?? '').trim() || (l === 'fr' ? 'Quelqu’un du foyer' : 'Someone in your household');

/** The dish in the reader's language (the payload carries both). */
const recipe = (p: Payload, l: Locale) =>
  String((l === 'fr' ? p.recipe_fr || p.recipe_en : p.recipe_en || p.recipe_fr) ?? '').trim();

const DAY_MS = 86_400_000;
/**
 * An evening as people say it: the weekday within the next 6 days ("Saturday",
 * "samedi"), otherwise a short date ("Sat 19 Dec", "sam. 19 déc."). `today` is
 * the household's date when the push was queued (so a push sent just after
 * midnight UTC still counts from the right day); without it, today in UTC.
 */
export function evening(date: string, l: Locale, today?: string): { text: string; weekday: boolean } {
  const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const from = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
  const days = Math.round((at(date) - at(from)) / DAY_MS);
  const locale = l === 'fr' ? 'fr-FR' : 'en-GB';
  if (days >= 0 && days <= 6) {
    return { text: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(at(date)), weekday: true };
  }
  const parts = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .formatToParts(at(date));
  // "Sat 19 Dec" (en-GB puts a comma after the weekday).
  return { text: parts.filter((x) => x.type !== 'literal').map((x) => x.value).join(' '), weekday: false };
}
const day = (p: Payload, key: 'date' | 'to_date', l: Locale) => evening(String(p[key] ?? ''), l, p.today as string | undefined);
/** "de samedi" / "du sam. 19 déc." */
const deFr = (p: Payload, key: 'date' | 'to_date') => ((d) => (d.weekday ? `de ${d.text}` : `du ${d.text}`))(day(p, key, 'fr'));
/** "à samedi" / "au sam. 19 déc." */
const aFr = (p: Payload, key: 'date' | 'to_date') => ((d) => (d.weekday ? `à ${d.text}` : `au ${d.text}`))(day(p, key, 'fr'));
const calendarUrl = (p: Payload, key: 'date' | 'to_date') => `/calendar?date=${encodeURIComponent(String(p[key] ?? ''))}`;

const count = (p: Payload) => Number(p.count ?? 0);
const item = (p: Payload, key: 'item_fr' | 'item_en') => String(p[key] ?? '').trim().toLocaleLowerCase();

const MESSAGES: Record<string, Record<Locale, (p: Payload) => Message>> = {
  prompt: {
    en: () => ({ title: 'Eating in tonight?', body: 'Deal a deck and pick dinner together.', url: '/' }),
    fr: () => ({ title: 'On mange à la maison ce soir ?', body: 'Lancez un deck et choisissez le dîner ensemble.', url: '/' }),
  },
  reminder: {
    en: () => ({ title: 'Dinner still undecided', body: 'Two minutes and it’s sorted.', url: '/' }),
    fr: () => ({ title: 'Toujours pas de dîner ?', body: 'Deux minutes et c’est réglé.', url: '/' }),
  },
  deck_dealt: {
    en: (p) => ({ title: `${who(p, 'en')} dealt tonight’s deck`, body: 'Join and swipe.', url: `/deck/${p.deck_id}` }),
    fr: (p) => ({ title: `${who(p, 'fr')} a lancé le deck du soir`, body: 'Rejoignez et swipez.', url: `/deck/${p.deck_id}` }),
  },
  partner_finished: {
    en: (p) => ({ title: `${who(p, 'en')} finished swiping`, body: 'Your turn to finish the deck.', url: `/deck/${p.deck_id}` }),
    fr: (p) => ({ title: `${who(p, 'fr')} a fini de swiper`, body: 'À vous de finir le deck.', url: `/deck/${p.deck_id}` }),
  },
  nudge: {
    en: (p) => ({ title: `${who(p, 'en')} is waiting`, body: 'Finish the deck to see tonight’s dinner.', url: `/deck/${p.deck_id}` }),
    fr: (p) => ({ title: `${who(p, 'fr')} vous attend`, body: 'Finissez le deck pour voir le dîner.', url: `/deck/${p.deck_id}` }),
  },
  match: {
    en: (p) => ({ title: 'It’s a match!', body: 'Tonight’s dinner is decided.', url: `/deck/${p.deck_id}` }),
    fr: (p) => ({ title: 'C’est un match !', body: 'Le dîner de ce soir est choisi.', url: `/deck/${p.deck_id}` }),
  },
  no_match: {
    en: () => ({ title: 'No match this time', body: 'Deal a new deck to find tonight’s dinner.', url: '/' }),
    fr: () => ({ title: 'Pas de match cette fois', body: 'Relancez un deck pour trouver le dîner.', url: '/' }),
  },
  partner_joined: {
    en: (p) => ({ title: `${who(p, 'en')} joined your household`, body: 'You can now decide dinner together.', url: '/' }),
    fr: (p) => ({ title: `${who(p, 'fr')} a rejoint le foyer`, body: 'Vous pouvez choisir le dîner ensemble.', url: '/' }),
  },
  groceries_added: {
    en: (p) => ({
      title: 'Groceries',
      body: count(p) === 1 && item(p, 'item_en')
        ? `${who(p, 'en')} added ${item(p, 'item_en')} to the list`
        : `${who(p, 'en')} added ${count(p)} items to the list`,
      url: '/groceries',
    }),
    fr: (p) => ({
      title: 'Courses',
      body: count(p) === 1 && item(p, 'item_fr')
        ? `${who(p, 'fr')} a ajouté ${item(p, 'item_fr')} à la liste`
        : `${who(p, 'fr')} a ajouté ${count(p)} articles à la liste`,
      url: '/groceries',
    }),
  },
  meal_planned: {
    en: (p) => ({ title: `${who(p, 'en')} planned ${day(p, 'date', 'en').text}’s dinner`, body: `${recipe(p, 'en')}. Tap to see it.`, url: calendarUrl(p, 'date') }),
    fr: (p) => ({ title: `${who(p, 'fr')} a prévu le dîner ${deFr(p, 'date')}`, body: `${recipe(p, 'fr')}. Touchez pour voir.`, url: calendarUrl(p, 'date') }),
  },
  meal_moved: {
    en: (p) => ({
      title: `${who(p, 'en')} moved ${day(p, 'date', 'en').text}’s dinner`,
      body: `${recipe(p, 'en')} is now on ${day(p, 'to_date', 'en').text}.`,
      url: calendarUrl(p, 'to_date'),
    }),
    fr: (p) => ({
      title: `${who(p, 'fr')} a déplacé le dîner ${deFr(p, 'date')}`,
      body: `${recipe(p, 'fr')} passe ${aFr(p, 'to_date')}.`,
      url: calendarUrl(p, 'to_date'),
    }),
  },
  meal_removed: {
    en: (p) => ({ title: `${who(p, 'en')} cleared ${day(p, 'date', 'en').text}’s dinner`, body: 'Nothing planned for now.', url: '/' }),
    fr: (p) => ({ title: `${who(p, 'fr')} a retiré le dîner ${deFr(p, 'date')}`, body: 'Rien de prévu pour l’instant.', url: '/' }),
  },
};

export function pushMessage(kind: string, locale: string, payload: Payload): Message | null {
  const byLocale = MESSAGES[kind];
  if (!byLocale) return null;
  return byLocale[locale === 'fr' ? 'fr' : 'en'](payload);
}
