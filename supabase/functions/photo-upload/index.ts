// Stores a photo someone adds to a recipe in the photo bucket (Cloudflare R2),
// under their household: u/<household>/<random id>.<webp|jpg>. The app shrinks
// it first to 900x675 (mobile/src/features/recipes/photo.ts), so a real photo
// is well under the limit. The file itself is checked here, not what the
// request says it is: only a WebP or JPEG, at most 2 MB (read up to that and
// no further). Each household can store DAILY_LIMIT photos a day
// (take_edge_quota(), migrations/20270112000003_edge_quotas.sql).
// The key is made here, never taken from the request; a recipe can only point
// at one under its own household (import-recipe's photoPathAllowed, and the
// database's own check on recipes.image_path).
// Body: the image's bytes. Answers { key } (what recipes.image_path stores).

import { json, requireMember, serve, serviceClient } from '../_shared/http.ts';
import { putPhoto, r2Configured } from '../_shared/r2.ts';

const MAX_BYTES = 2 * 1024 * 1024;
/** Photos a household can upload per day (UTC). */
const DAILY_LIMIT = 50;

/** The body's bytes, or null as soon as it passes `max` (the rest is never read). */
async function readCapped(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return all;
}

/** WebP ("RIFF....WEBP") or JPEG (FF D8 FF), from the file's first bytes. */
function kindOf(b: Uint8Array): { ext: string; type: string } | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  return null;
}

serve(async (req) => {
  const caller = await requireMember(req);
  if (caller instanceof Response) return caller;
  if (!r2Configured()) {
    console.error('photo-upload: R2 secrets are not set');
    return json({ error: 'unavailable' }, 503);
  }
  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BYTES) return json({ error: 'too_large' }, 413);
  const body = await readCapped(req, MAX_BYTES);
  if (!body) return json({ error: 'too_large' }, 413);
  const kind = kindOf(body);
  if (!kind) return json({ error: 'not_a_photo' }, 415);

  const { data: allowed, error: quotaErr } = await serviceClient().rpc('take_edge_quota', {
    p_subject: caller.householdId, p_kind: 'photo_upload', p_limit: DAILY_LIMIT,
  });
  if (quotaErr) {
    console.error('take_edge_quota', quotaErr.message);
    return json({ error: 'unavailable' }, 503);
  }
  if (allowed !== true) return json({ error: 'daily_limit' }, 429);

  const key = `u/${caller.householdId}/${crypto.randomUUID()}.${kind.ext}`;
  await putPhoto(key, body, kind.type);
  return json({ key });
}, { methods: ['POST'] });
