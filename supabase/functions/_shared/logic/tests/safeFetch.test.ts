import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeText, FetchError, isPrivateAddress, isPublicHttpUrl, resolveRedirects, safeFetch, type SafeFetchOptions } from '../safeFetch.ts';

/** A fake web: each address answers with a response built on the spot, and the addresses asked are recorded. */
function web(routes: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    assert.equal(init?.redirect, 'manual', 'redirects are followed by hand');
    const route = routes[url];
    if (!route) throw new TypeError(`no route for ${url}`);
    return route();
  }) as typeof fetch;
  return { fetchImpl, asked };
}

const redirect = (to: string, status = 302) => () => new Response(null, { status, headers: { location: to } });
const html = (body: string, type = 'text/html; charset=utf-8') => () => new Response(body, { headers: { 'content-type': type } });
const base: SafeFetchOptions = { timeoutMs: 2000, maxBytes: 1000, accept: /^text\/html/ };

async function fails(p: Promise<unknown>, code: string, status?: number) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof FetchError, String(e));
    assert.equal(e.code, code);
    if (status) assert.equal(e.status, status);
    return true;
  });
}

test('public http(s) addresses only', () => {
  for (const ok of ['https://www.bbcgoodfood.com/recipes/x', 'http://example.com/', 'https://example.com:443/a']) assert.ok(isPublicHttpUrl(ok), ok);
  for (const bad of [
    'http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://127.1/', 'http://10.0.0.5/',
    'http://172.20.1.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.100.0.1/',
    'http://0.0.0.0/', 'http://[::1]/', 'http://[fd00::1]/', 'http://router.local/', 'http://db.internal/', 'http://intranet/',
    'https://user:pass@example.com/', 'https://example.com:8080/', 'file:///etc/passwd', 'javascript:alert(1)',
    'ftp://example.com/', 'not a url', 42, null,
  ]) assert.ok(!isPublicHttpUrl(bad), String(bad));
});

test('private addresses as DNS returns them', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1', '::']) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ['93.184.216.34', '2606:2800:220:1::1', '::ffff:93.184.216.34']) assert.ok(!isPrivateAddress(ip), ip);
});

test('follows redirects by hand and ends where they lead', async () => {
  const { fetchImpl, asked } = web({
    'https://vm.tiktok.com/ZM1/': redirect('https://www.tiktok.com/@a/video/123?x=1', 301),
    'https://www.tiktok.com/@a/video/123?x=1': redirect('/@a/video/123'),
    'https://www.tiktok.com/@a/video/123': html('<p>ok</p>'),
  });
  const res = await safeFetch('https://vm.tiktok.com/ZM1/', { ...base, fetchImpl });
  assert.equal(res.url, 'https://www.tiktok.com/@a/video/123');
  assert.equal(decodeText(res), '<p>ok</p>');
  assert.equal(asked.length, 3);
});

test('a redirect to a private address is refused before it is fetched', async () => {
  const { fetchImpl, asked } = web({
    'https://evil.example/r': redirect('http://169.254.169.254/latest/meta-data/'),
  });
  await fails(safeFetch('https://evil.example/r', { ...base, fetchImpl }), 'blocked_url');
  assert.deepEqual(asked, ['https://evil.example/r']);
});

test('a redirect off the allowed hosts is refused', async () => {
  const { fetchImpl, asked } = web({
    'https://l.instagram.com/?u=x': redirect('https://evil.example/phish'),
  });
  const allowHost = (h: string) => /(^|\.)instagram\.com$/.test(h);
  await fails(safeFetch('https://l.instagram.com/?u=x', { ...base, fetchImpl, allowHost }), 'blocked_url');
  assert.equal(asked.length, 1);
  await fails(safeFetch('https://evil.example/', { ...base, fetchImpl, allowHost }), 'blocked_url');
});

test('a host that resolves to a private address is refused; a failed lookup is not', async () => {
  const { fetchImpl } = web({ 'https://sneaky.example/': html('x'), 'https://fine.example/': html('x') });
  await fails(safeFetch('https://sneaky.example/', { ...base, fetchImpl, resolve: async () => ['10.0.0.1'] }), 'blocked_url');
  const ok = await safeFetch('https://fine.example/', { ...base, fetchImpl, resolve: () => Promise.reject(new Error('no dns')) });
  assert.equal(decodeText(ok), 'x');
});

test('redirect loops stop', async () => {
  const { fetchImpl } = web({ 'https://a.example/': redirect('https://b.example/'), 'https://b.example/': redirect('https://a.example/') });
  await fails(safeFetch('https://a.example/', { ...base, fetchImpl, maxRedirects: 4 }), 'too_many_redirects');
});

test('error statuses and a redirect without a location fail with their status', async () => {
  const { fetchImpl } = web({
    'https://x.example/404': () => new Response('gone', { status: 404 }),
    'https://x.example/429': () => new Response('slow down', { status: 429 }),
    'https://x.example/302': () => new Response(null, { status: 302 }),
  });
  await fails(safeFetch('https://x.example/404', { ...base, fetchImpl }), 'http_error', 404);
  await fails(safeFetch('https://x.example/429', { ...base, fetchImpl }), 'http_error', 429);
  await fails(safeFetch('https://x.example/302', { ...base, fetchImpl }), 'http_error', 302);
});

test('a page over the limit is cut; a picture over it fails, even without a length header', async () => {
  const big = 'a'.repeat(5000);
  const { fetchImpl } = web({
    'https://x.example/page': html(big),
    'https://x.example/img': () => new Response(new Uint8Array(5000), { headers: { 'content-type': 'image/jpeg' } }),
    'https://x.example/img-declared': () => new Response(new Uint8Array(10), { headers: { 'content-type': 'image/jpeg', 'content-length': '99999999' } }),
    'https://x.example/stream': () => new Response(new ReadableStream({
      pull(c) { c.enqueue(new Uint8Array(400)); }, // never ends
    }), { headers: { 'content-type': 'image/jpeg' } }),
  });
  const page = await safeFetch('https://x.example/page', { ...base, fetchImpl, truncate: true });
  assert.equal(page.bytes.byteLength, 1000);
  assert.equal(page.truncated, true);
  const img = { ...base, fetchImpl, accept: /^image\// };
  await fails(safeFetch('https://x.example/img', img), 'too_large');
  await fails(safeFetch('https://x.example/img-declared', img), 'too_large');
  await fails(safeFetch('https://x.example/stream', img), 'too_large');
});

test('only the content types asked for', async () => {
  const { fetchImpl } = web({
    'https://x.example/pdf': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    'https://x.example/none': () => new Response(new Uint8Array([60, 112, 62])),
  });
  await fails(safeFetch('https://x.example/pdf', { ...base, fetchImpl }), 'bad_type');
  await fails(safeFetch('https://x.example/none', { ...base, fetchImpl }), 'bad_type');
  const res = await safeFetch('https://x.example/none', { ...base, fetchImpl, allowMissingType: true });
  assert.equal(decodeText(res), '<p>');
});

test('one deadline for the whole chain', async () => {
  // A server that never answers. (Node's AbortSignal.timeout doesn't keep the process alive: this timer does.)
  const fetchImpl = ((_u: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    const alive = setTimeout(() => undefined, 5000);
    init?.signal?.addEventListener('abort', () => {
      clearTimeout(alive);
      reject(new DOMException('aborted', 'AbortError'));
    });
  })) as typeof fetch;
  const t = Date.now();
  await fails(safeFetch('https://slow.example/', { ...base, timeoutMs: 150, fetchImpl }), 'timeout');
  assert.ok(Date.now() - t < 1000);
});

test('network failures are reported as such', async () => {
  const fetchImpl = (() => Promise.reject(new TypeError('connection reset'))) as typeof fetch;
  await fails(safeFetch('https://x.example/', { ...base, fetchImpl }), 'network');
});

test('decodes the charset a page declares', () => {
  const latin1 = new Uint8Array([0x63, 0x72, 0xe8, 0x6d, 0x65]); // "crème" in ISO-8859-1
  assert.equal(decodeText({ url: '', bytes: latin1, contentType: 'text/html; charset=ISO-8859-1', truncated: false }), 'crème');
  assert.equal(decodeText({ url: '', bytes: new TextEncoder().encode('é'), contentType: 'text/html; charset=bogus', truncated: false }), 'é');
});

test('resolveRedirects gives the last address', async () => {
  const { fetchImpl } = web({
    'https://www.instagram.com/share/reel/BA1/': redirect('https://www.instagram.com/reel/C9abc/'),
    'https://www.instagram.com/reel/C9abc/': html('a'.repeat(100000)),
  });
  const url = await resolveRedirects('https://www.instagram.com/share/reel/BA1/', { timeoutMs: 1000, fetchImpl });
  assert.equal(url, 'https://www.instagram.com/reel/C9abc/');
});
