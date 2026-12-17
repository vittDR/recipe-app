// Where the price was seen (handoff screens 13–15): a list to pick from,
// never filled in silently. Stores come from OpenStreetMap through the
// price-sightings function: around the phone when location is allowed (the
// system asks the first time), else by name or town. The last store used
// comes first. Typing filters the list; searching (the keyboard's search key)
// asks OpenStreetMap, once per search, as its usage policy wants.
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import * as Location from 'expo-location';
import { formatDistance, type Store } from '@logic/sightings.ts';
import { useI18n } from '@platform/i18n';
import { lastStore, nearbyStores, searchStores } from '@shared/lib/householdPrices.ts';
import { List, ListRow, SearchField, Section, Spinner, T } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

type Where = { lat: number; lon: number } | 'denied' | null;

async function locate(): Promise<Where> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status === 'undetermined' && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return 'denied';
    const pos = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000, requiredAccuracy: 500 })
      ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lon: pos.coords.longitude };
  } catch {
    return 'denied';
  }
}

export function StorePicker({ onPick }: { onPick: (s: Store) => void }) {
  const { t, locale } = useI18n();
  const [where, setWhere] = useState<Where>(null);
  const [nearby, setNearby] = useState<Store[] | null>(null);
  const [found, setFound] = useState<Store[] | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const last = useMemo(() => lastStore(), []);

  useEffect(() => {
    let alive = true;
    void locate().then(async (w) => {
      if (!alive) return;
      setWhere(w);
      if (w === 'denied' || !w) return;
      try {
        const stores = await nearbyStores(w.lat, w.lon);
        if (alive) setNearby(stores);
      } catch {
        if (alive) {
          setNearby([]);
          setFailed(true);
        }
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setFailed(false);
    try {
      setFound(await searchStores(q, where && where !== 'denied' ? where : null));
    } catch {
      setFound([]);
      setFailed(true);
    } finally {
      setSearching(false);
    }
  };

  const located = where !== null && where !== 'denied';
  const q = query.trim().toLowerCase();
  // While typing: the nearby stores that match; after a search, what it found.
  const shown = found ?? (nearby ?? []).filter((s) => !q || s.name.toLowerCase().includes(q));
  const withLast = last && !q && !found ? [last, ...shown.filter((s) => s.osm_id !== last.osm_id || s.osm_type !== last.osm_type)] : shown;

  return (
    <View style={{ gap: space(4) }}>
      <SearchField value={query} placeholder={t(located ? 'sighting.storeSearch' : 'sighting.storeSearchCity')}
        label={t('sighting.storeSearch')} onFocus={() => undefined}
        onChange={(v) => {
          setQuery(v);
          setFound(null);
        }}
        onEnter={() => void search()} />
      {(where === null || (located && nearby === null) || searching) ? <Spinner /> : (
        <Section label={t(located && !found ? 'sighting.nearby' : 'sighting.stores')} flush>
          {withLast.length > 0 ? (
            <List>
              {withLast.map((s, i) => (
                <ListRow key={`${s.osm_type}${s.osm_id}`} icon="pin" tile="plain" title={s.name}
                  meta={[i === 0 && last && s.osm_id === last.osm_id && !q && !found ? t('sighting.lastUsed') : null, s.address].filter(Boolean).join(' · ') || undefined}
                  value={s.distance !== null ? formatDistance(s.distance, locale) : undefined}
                  onPress={() => onPick(s)} />
              ))}
            </List>
          ) : (
            <T v="callout" color="muted" style={{ marginHorizontal: space(1) }}>
              {t(found || failed ? 'sighting.noStores' : 'sighting.searchHint')}
            </T>
          )}
        </Section>
      )}
      <T v="footnote" color="muted" style={{ marginHorizontal: space(1) }}>
        {t(where === 'denied' ? 'sighting.noLocation' : 'sighting.storeSource')}
      </T>
    </View>
  );
}
