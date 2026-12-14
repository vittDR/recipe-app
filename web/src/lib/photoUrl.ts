// Where a recipe's photo is, shared by both apps (web components/ui.tsx,
// mobile components/ui.tsx). Platform-free: each app passes its own addresses.
//
// recipes.image_path holds one of:
// - a key in the photo bucket (Cloudflare R2): "seed/<name>.<hash>.webp" for
//   the seed library (scripts/upload-photos.ts), "u/<household>/<id>.webp" for
//   photos people add (the photo-upload function). Keys never change content,
//   so photos are cached for good; the bucket's address is one setting
//   (VITE_PHOTOS_URL, EXPO_PUBLIC_PHOTOS_URL), so moving it is a config change;
// - an absolute URL: a photo on the site a recipe was imported from, or (until
//   they're moved) an upload in the old Supabase bucket;
// - "/recipe-photos/…": the seed photos as the web app used to serve them,
//   until every row is a key.

export interface PhotoOrigins {
  /** The photo bucket's public address, without a trailing slash. */
  photos: string;
  /** Where "/recipe-photos/…" is served: '' for the app's own address. */
  legacy: string;
}

const isKey = (path: string) => /^(seed|u)\//.test(path);

/** The photo's URL when it can be shown, else null (the recipe's emoji shows instead). */
export function resolvePhoto(path: string | null | undefined, origins: PhotoOrigins): string | null {
  if (!path) return null;
  if (/^(https?:\/\/|blob:|file:|data:)/.test(path)) return path;
  if (isKey(path)) return origins.photos ? `${origins.photos}/${path}` : null;
  if (/^\/(?!\/)/.test(path)) return `${origins.legacy}${path}`;
  return null;
}

/** The small copy of a seed photo (scripts/make_thumbnails.py), else the photo itself. */
export function resolveThumb(path: string | null | undefined, origins: PhotoOrigins): string | null {
  // Only seed photos have a thumb/ copy. Uploaded photos in the old bucket are full
  // URLs that also contain "/recipe-photos/" (the bucket's name), so look at the stored path.
  const thumb = path
    ?.replace(/^seed\/(?!thumb\/)/, 'seed/thumb/')
    .replace(/^\/recipe-photos\/(?!thumb\/)/, '/recipe-photos/thumb/');
  return resolvePhoto(thumb, origins);
}
