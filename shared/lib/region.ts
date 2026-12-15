// The household's region (logic/region.ts) for the screens: how amounts and
// temperatures read, which allergens come first, pack sizes. Before there is
// a household (signed out, onboarding), the device's guess. Shared with the
// native app.
import { useContext } from 'react';
import { detectRegion, measureSystemOf, type MeasureSystem, type Region } from '@logic/region.ts';
import { SessionContext } from './sessionContext.ts';

/** The region this device is probably in: its time zone, else its languages. */
export function deviceRegion(): Region {
  let zone: string | undefined;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    zone = undefined;
  }
  const languages = typeof navigator !== 'undefined' && Array.isArray(navigator.languages) ? navigator.languages : [];
  return detectRegion(zone, languages);
}

/** The household's region, else the device's. Works outside the session too. */
export function useRegion(): Region {
  const session = useContext(SessionContext);
  return session?.household?.region ?? deviceRegion();
}

/** Metric, or US cups, ounces and °F. */
export function useMeasureSystem(): MeasureSystem {
  return measureSystemOf(useRegion());
}
