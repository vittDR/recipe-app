// Images the shared web libs import (shared/lib/deckArt.ts): Metro bundles
// them as assets, which expo-image takes as a source.
declare module '*.webp' {
  const src: string;
  export default src;
}
