// A household's region: how its kitchen measures (metric, or US cups, ounces
// and °F), which allergens come first, and what its shops sell in (pack
// sizes). Separate from the language: English is spoken in both.
// More regions can be added here; anything not set for one falls back to 'eu'.

export type Region = 'eu' | 'us';
export const REGIONS: readonly Region[] = ['eu', 'us'];
export const DEFAULT_REGION: Region = 'eu';

export const isRegion = (x: unknown): x is Region => typeof x === 'string' && (REGIONS as readonly string[]).includes(x);

/** How amounts are written: the metric system, or US customary units. */
export type MeasureSystem = 'metric' | 'us';
export const measureSystemOf = (region: Region | null | undefined): MeasureSystem => (region === 'us' ? 'us' : 'metric');

// Time zones of the United States (and its territories that measure the US way).
const US_ZONE = /^(US\/|America\/(New_York|Detroit|Kentucky\/|Indiana\/|Indianapolis|Louisville|Fort_Wayne|Chicago|Menominee|North_Dakota\/|Knox_IN|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Atka|Shiprock|Puerto_Rico)|Pacific\/(Honolulu|Johnston|Guam|Saipan|Pago_Pago|Samoa)$)/;

/**
 * A new household's region, guessed from the device: its time zone first
 * (many people outside the US keep their phone or browser in en-US), else the
 * region of its first language that names one.
 */
export function detectRegion(timeZone: string | null | undefined, localeTags: readonly (string | null | undefined)[] = []): Region {
  if (timeZone) return US_ZONE.test(timeZone) ? 'us' : 'eu';
  for (const tag of localeTags) {
    const region = tag?.split(/[-_]/)[1];
    if (region && /^[a-z]{2}$/i.test(region)) return region.toUpperCase() === 'US' ? 'us' : 'eu';
  }
  return DEFAULT_REGION;
}

/** An allergen as a region's screens list it (public.allergens, allergen_regions). */
export interface Allergen {
  key: string;
  /** In the region's words where they differ (the US says milk, not lactose). */
  name_fr: string;
  name_en: string;
  /** One of the region's major allergens (the EU's 14, the US's 9), listed first. */
  major: boolean;
}

/** A region's major allergen, its place and its own words (public.allergen_regions). */
export interface AllergenRegionRow {
  allergen: string;
  position: number;
  name_fr: string | null;
  name_en: string | null;
}

/**
 * The allergen list as a region has it: its major allergens first, in its
 * order and words, then the others in their own order. Without the region's
 * list (an older server), all of them as they come.
 */
export function regionalAllergens(all: Omit<Allergen, 'major'>[], regional: AllergenRegionRow[]): Allergen[] {
  const of = new Map(regional.map((r) => [r.allergen, r]));
  const major = all.filter((a) => of.has(a.key)).sort((a, b) => of.get(a.key)!.position - of.get(b.key)!.position);
  const rest = all.filter((a) => !of.has(a.key));
  return [
    ...major.map((a) => ({ ...a, name_fr: of.get(a.key)!.name_fr ?? a.name_fr, name_en: of.get(a.key)!.name_en ?? a.name_en, major: true })),
    ...rest.map((a) => ({ ...a, major: regional.length === 0 })),
  ];
}
