// Uploads the seed photos (supabase/seed/recipe-photos and their thumb/ copies)
// to the photo bucket on Cloudflare R2, under keys that carry a hash of the
// photo: seed/<name>.<hash>.webp and seed/thumb/<name>.<hash>.webp. A changed
// photo gets a new key, so every copy can be cached for good (Cache-Control:
// immutable). Each upload is recorded in supabase/seed/photos.json (file name
// → hash), which build-seed-library.ts reads to store keys in seed_library.sql.
// Safe to run again: photos already in photos.json with the same hash are skipped.
//
// Needs a Cloudflare API token with Workers R2 Storage: Edit (sent as a bearer
// token to api.cloudflare.com) and the account ID:
//   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/upload-photos.ts
// R2_BUCKET picks the bucket (default dineamite-photos). Behind an HTTPS proxy, add
// NODE_USE_ENV_PROXY=1 so fetch goes through it.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { wait } from '../supabase/functions/_shared/logic/time.ts';

const root = new URL('..', import.meta.url).pathname;
const dir = `${root}supabase/seed/recipe-photos`;
const manifestFile = `${root}supabase/seed/photos.json`;
const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const bucket = process.env.R2_BUCKET ?? 'dineamite-photos';
if (!token || !account) {
  console.error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.');
  process.exit(1);
}

const manifest: Record<string, string> = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};
const save = () => {
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(manifestFile, `${JSON.stringify(sorted, null, 2)}\n`);
};

async function put(key: string, body: Buffer): Promise<void> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects/${key}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
      body,
    });
    if (res.ok) return;
    const text = await res.text();
    if (attempt >= 4 || (res.status < 500 && res.status !== 429)) throw new Error(`${key}: ${res.status} ${text.slice(0, 200)}`);
    await wait(1000 * 2 ** attempt);
  }
}

const names = readdirSync(dir).filter((n) => n.endsWith('.webp') && statSync(`${dir}/${n}`).isFile()).sort();
const todo = names.flatMap((name) => {
  const full = readFileSync(`${dir}/${name}`);
  const hash = createHash('sha256').update(full).digest('hex').slice(0, 10);
  return manifest[name] === hash ? [] : [{ name, hash, full }];
});
console.log(`${names.length} photos, ${todo.length} to upload to ${bucket}`);

let done = 0;
const failed: string[] = [];
const worker = async () => {
  for (let job = todo.shift(); job; job = todo.shift()) {
    const stem = job.name.replace(/\.webp$/, '');
    const thumbFile = `${dir}/thumb/${job.name}`;
    try {
      if (!existsSync(thumbFile)) throw new Error(`no thumbnail: run python3 scripts/make_thumbnails.py supabase/seed/recipe-photos`);
      await put(`seed/${stem}.${job.hash}.webp`, job.full);
      await put(`seed/thumb/${stem}.${job.hash}.webp`, readFileSync(thumbFile));
      manifest[job.name] = job.hash;
    } catch (e) {
      failed.push(`${job.name}: ${(e as Error).message}`);
    }
    if (++done % 50 === 0) {
      save();
      console.log(`  ${done} done`);
    }
  }
};
await Promise.all(Array.from({ length: 8 }, worker));
save();
console.log(`Uploaded ${done - failed.length}; photos.json updated.`);
if (failed.length) {
  console.error(`${failed.length} failed:\n${failed.slice(0, 20).join('\n')}`);
  process.exit(1);
}
