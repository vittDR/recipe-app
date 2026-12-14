// Stores a photo someone adds to a recipe in the photo bucket (Cloudflare R2),
// under their household: u/<household>/<random id>.<webp|jpg>. Both apps shrink
// it first to 900x675 (web/src/lib/photo.ts, mobile/src/features/recipes/photo.ts),
// so a real photo is well under the limit. The file itself is checked here, not
// what the request says it is: only a WebP or JPEG, at most 2 MB.
// Body: the image's bytes. Answers { key } (what recipes.image_path stores).

import { json, requireMember, serve } from '../_shared/http.ts';
import { putPhoto, r2Configured } from '../_shared/r2.ts';

const MAX_BYTES = 2 * 1024 * 1024;

/** WebP ("RIFF....WEBP") or JPEG (FF D8 FF), from the file's first bytes. */
function kindOf(b: Uint8Array): { ext: string; type: string } | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  return null;
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const caller = await requireMember(req);
  if (caller instanceof Response) return caller;
  if (!r2Configured()) {
    console.error('photo-upload: R2 secrets are not set');
    return json({ error: 'unavailable' }, 503);
  }
  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BYTES) return json({ error: 'too_large' }, 413);
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.length > MAX_BYTES) return json({ error: 'too_large' }, 413);
  const kind = kindOf(body);
  if (!kind) return json({ error: 'not_a_photo' }, 415);

  const key = `u/${caller.householdId}/${crypto.randomUUID()}.${kind.ext}`;
  await putPhoto(key, body, kind.type);
  return json({ key });
});
