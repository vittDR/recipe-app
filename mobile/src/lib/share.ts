// Recipes shared to DINEAMITE from another app (a browser, Instagram,
// Messages…): a link or some text opens the new-recipe screen with it filled
// in, as the web app's share target does (/recipes/new?url=&text=).
// expo-share-intent adds the iOS share extension and the Android intent
// filters; its native module exists only in a development or store build, so
// in Expo Go this does nothing.
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { ShareIntentModule, useShareIntent } from 'expo-share-intent';

const AVAILABLE = !!ShareIntentModule;

/** iOS opens the app on dineamite://dataUrl=<key>: no screen of ours. */
export const isShareLink = (path: string) => path.includes('dataUrl=');

/** Opens what was shared on the new-recipe screen, once `ready` (signed in and onboarded). */
export function useSharedRecipe(ready: boolean) {
  const router = useRouter();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ disabled: !AVAILABLE, scheme: 'dineamite' });
  useEffect(() => {
    if (!ready || !hasShareIntent) return;
    const url = shareIntent.webUrl ?? '';
    const text = shareIntent.text ?? '';
    if (url || text) router.push({ pathname: '/recipes/new', params: { url: url || text } });
    resetShareIntent();
  }, [ready, hasShareIntent, shareIntent, resetShareIntent, router]);
}
