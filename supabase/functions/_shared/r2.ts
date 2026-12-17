// The photo bucket on Cloudflare R2, through its S3 API (shared/lib/photoUrl.ts
// has the key layout). Function secrets: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and
// R2_SECRET_ACCESS_KEY (an R2 API token with Object Read & Write on the bucket),
// and R2_BUCKET (default dineamite-photos).
import { AwsClient } from 'npm:aws4fetch@1.0.20';

const bucket = () => Deno.env.get('R2_BUCKET') ?? 'dineamite-photos';
const endpoint = () => `https://${Deno.env.get('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com/${bucket()}`;

/** Whether the bucket's secrets are set. */
export function r2Configured(): boolean {
  return !!(Deno.env.get('R2_ACCOUNT_ID') && Deno.env.get('R2_ACCESS_KEY_ID') && Deno.env.get('R2_SECRET_ACCESS_KEY'));
}

let client: AwsClient | null = null;
function r2(): AwsClient {
  client ??= new AwsClient({
    accessKeyId: Deno.env.get('R2_ACCESS_KEY_ID')!,
    secretAccessKey: Deno.env.get('R2_SECRET_ACCESS_KEY')!,
    service: 's3',
    region: 'auto',
  });
  return client;
}

/** A HEAD of the bucket: whether the S3 API answers and the keys still work (the health check). */
export function headBucket(signal?: AbortSignal): Promise<Response> {
  return r2().fetch(endpoint(), { method: 'HEAD', signal });
}

const path = (key: string) => key.split('/').map(encodeURIComponent).join('/');

/** Stores a photo for good: keys are never reused, so it's cached as immutable. */
export async function putPhoto(key: string, body: Uint8Array<ArrayBuffer>, contentType: string): Promise<void> {
  const res = await r2().fetch(`${endpoint()}/${path(key)}`, {
    method: 'PUT',
    body,
    headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
  if (!res.ok) throw new Error(`r2 put ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Every key under a prefix ("u/<household>/"). */
async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | null = null;
  do {
    const q = new URLSearchParams({ 'list-type': '2', prefix });
    if (token) q.set('continuation-token', token);
    const res = await r2().fetch(`${endpoint()}?${q}`);
    if (!res.ok) throw new Error(`r2 list ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(unescapeXml(m[1]));
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? unescapeXml(/<NextContinuationToken>([^<]+)</.exec(xml)?.[1] ?? '') || null : null;
  } while (token);
  return keys;
}

/** Deletes every photo under a prefix; resolves to how many. */
export async function deletePrefix(prefix: string): Promise<number> {
  const keys = await listKeys(prefix);
  for (const key of keys) {
    const res = await r2().fetch(`${endpoint()}/${path(key)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`r2 delete ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return keys.length;
}

const unescapeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
