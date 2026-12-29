// The household's region (logic/region.ts) for the screens: how amounts and
// temperatures read, which allergens come first, pack sizes. Before there is
// a household (signed out, onboarding), the device's guess. Shared with the
// native app.
import { useContext, useEffect, useRef } from 'react';
import { onForeground } from '@platform/env';
import { supabase } from '@platform/supabase';
import { detectRegion, measureSystemOf, type MeasureSystem, type Region } from '@logic/region.ts';
import { SessionContext } from './sessionContext.ts';

/** This device's time zone, when it says. */
export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** The region this device is probably in: its time zone, else its languages. */
export function deviceRegion(): Region {
  const zone = deviceTimeZone();
  const languages = typeof navigator !== 'undefined' && Array.isArray(navigator.languages) ? navigator.languages : [];
  return detectRegion(zone, languages);
}

/**
 * Keeps the household's time zone and region those of its owner's device:
 * there is no setting for them. Only the owner's, so two members in different
 * places don't keep changing it on each other. Checked when the app opens and
 * comes back; a change that can't be saved waits for the next time.
 */
export function useDevicePlace(): void {
  const session = useContext(SessionContext);
  const household = session?.household;
  const mine = !!household && household.owner_id === session?.userId;
  const latest = useRef({ mine, household, refresh: session?.refresh });
  useEffect(() => {
    latest.current = { mine, household, refresh: session?.refresh };
  });
  const id = mine ? household.id : null;
  useEffect(() => {
    if (!id) return;
    const check = async () => {
      const now = latest.current;
      const timezone = deviceTimeZone();
      if (!now.mine || !now.household || !timezone) return;
      const region = deviceRegion();
      if (timezone === now.household.timezone && region === (now.household.region ?? 'eu')) return;
      const { error } = await supabase.from('households').update({ timezone, region }).eq('id', id);
      if (!error) await now.refresh?.();
    };
    const run = () => void check().catch(() => undefined);
    run();
    return onForeground(run);
  }, [id]);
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
