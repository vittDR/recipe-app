// A price check for one item of the shared catalogue, opened from its sheet
// on Groceries (features/groceries/sighting/SightingFlow.tsx). Rises as a
// sheet over the list; closing it goes back to the list, where the item's
// sheet opens again.
import { useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useSession } from '@platform/session';
import { usePrices } from '@shared/lib/prices.ts';
import { useGroceryCatalog } from '@shared/lib/products.ts';
import { Spinner, useBack } from '@/components/ui.tsx';
import { SightingFlow } from '@/features/groceries/sighting/SightingFlow.tsx';

export default function SightingScreen() {
  const { product: id, name } = useLocalSearchParams<{ product: string; name: string }>();
  const hid = useSession().household!.id;
  const { data: catalog } = useGroceryCatalog(hid);
  const prices = usePrices();
  const back = useBack('/groceries');
  const product = id ? catalog?.index.get(id) : undefined;
  // Nothing to price (the item went, or a link without one): back to the list.
  const gone = !!catalog && !product;
  useEffect(() => {
    if (gone) back();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!catalog || !prices || !product) return <Spinner full />;
  return <SightingFlow product={product} name={name ?? ''} prices={prices} onDone={back} />;
}
