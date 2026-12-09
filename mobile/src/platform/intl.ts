// What Hermes leaves out of Intl on iOS (Android and browsers have it all):
// PluralRules (plural strings, units) and RelativeTimeFormat ("yesterday",
// "in 3 days"), both used by the shared i18n core (web/src/i18n/core.ts) and
// web/src/lib/units.ts. Each polyfill installs itself only where it's
// missing, with the app's two languages. Imported first by the root layout.
import '@formatjs/intl-getcanonicallocales/polyfill.js';
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-pluralrules/locale-data/fr.js';
import '@formatjs/intl-relativetimeformat/polyfill.js';
import '@formatjs/intl-relativetimeformat/locale-data/en.js';
import '@formatjs/intl-relativetimeformat/locale-data/fr.js';
