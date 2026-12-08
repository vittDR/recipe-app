// Links the system opens the app with. A share from another app arrives on
// iOS as dineamite://dataUrl=…, which is no screen: open Ce soir and let
// useSharedRecipe (lib/share.ts) take it to the new-recipe screen.
import { isShareLink } from '@/lib/share.ts';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return isShareLink(path) ? '/' : path;
}
