// import-recipe's address, decoding and cache-key checks (functions/import-recipe/web.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeHtml, ipv4, isPrivateIpv4, isPrivateIpv6, isPublicHttpUrl, looksLikeHtml, photoPathAllowed, postKey,
} from '../../../import-recipe/web.ts';

const v4 = (s: string) => isPrivateIpv4(ipv4(s)!);

test('reserved IPv4 ranges are not public', () => {
  for (const ip of [
    '0.1.2.3', '10.0.0.1', '127.0.0.1', '100.64.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1',
    '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '192.88.99.1',
    '224.0.0.1', '240.0.0.1', '255.255.255.255',
  ]) assert.equal(v4(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '192.0.1.1', '198.20.0.1', '203.0.114.1', '172.32.0.1']) assert.equal(v4(ip), false, ip);
});

test('reserved IPv6 ranges are not public, mapped addresses by their IPv4', () => {
  for (const ip of [
    '::', '::1', '::ffff:10.0.0.1', '::ffff:a00:1', '64:ff9b::a00:1', '64:ff9b:1::1', 'fc00::1', 'fd12:3456::1',
    'fe80::1', 'fec0::1', 'ff02::1', '2002:c000:0204::1', '2001:0:4136:e378::1', '2001:db8::1', '100::1', 'nonsense', '1:2:3',
  ]) assert.equal(isPrivateIpv6(ip), true, ip);
  for (const ip of ['2606:4700:4700::1111', '2a00:1450:4007:80f::200e', '::ffff:8.8.8.8', '64:ff9b::808:808']) {
    assert.equal(isPrivateIpv6(ip), false, ip);
  }
});

test('only public http(s) addresses are fetched', () => {
  assert.equal(isPublicHttpUrl('https://www.example.com/recipe'), true);
  for (const u of ['ftp://example.com', 'http://localhost/', 'http://198.18.0.1/', 'http://[::1]/', 'https://user:pw@example.com',
    'http://intranet/', 'http://printer.local/', 'http://0x7f.1/']) assert.equal(isPublicHttpUrl(u), false, u);
});

test('pages are decoded in the charset they declare', () => {
  const latin1 = Uint8Array.from([...'<p>cr'].map((c) => c.charCodeAt(0)).concat([0xe8, 0x6d, 0x65]));
  assert.equal(decodeHtml(latin1, 'text/html; charset=ISO-8859-1'), '<p>crème');
  const meta = Uint8Array.from([...'<meta charset="windows-1252"><p>'].map((c) => c.charCodeAt(0)).concat([0xe9]));
  assert.equal(decodeHtml(meta, 'text/html'), '<meta charset="windows-1252"><p>é');
  const utf8 = new TextEncoder().encode('<p>crème');
  assert.equal(decodeHtml(utf8, null), '<p>crème', 'UTF-8 when nothing is declared');
  assert.equal(decodeHtml(utf8, 'text/html; charset=bogus'), '<p>crème', 'an unknown charset falls back to UTF-8');
});

test('a body without a Content-Type is read only if it looks like HTML', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  assert.equal(looksLikeHtml(enc('\n<!DOCTYPE html><html>')), true);
  assert.equal(looksLikeHtml(enc('<!-- hi --><html lang="fr">')), true);
  assert.equal(looksLikeHtml(enc('{"json": true}')), false);
  assert.equal(looksLikeHtml(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), false);
});

test('a social post is cached by its id, whatever the link adds', () => {
  assert.equal(postKey('instagram', 'https://www.instagram.com/reel/AbC_12/?igsh=x'), 'instagram:AbC_12');
  assert.equal(postKey('instagram', 'https://instagram.com/chef/p/AbC_12'), 'instagram:AbC_12');
  assert.equal(postKey('tiktok', 'https://www.tiktok.com/@chef/video/7312345?is_from_webapp=1'), 'tiktok:7312345');
  assert.equal(postKey('tiktok', 'https://vm.tiktok.com/ZMabc/?x=1#y'), postKey('tiktok', 'https://vm.tiktok.com/ZMabc'));
  assert.notEqual(postKey('instagram', 'https://www.instagram.com/share/one'), postKey('instagram', 'https://www.instagram.com/share/two'));
});

test("a recipe photo is a link, a seed key or this household's own upload", () => {
  const mine = '0b9a1c2d-0000-4000-8000-00000000aaaa';
  const theirs = '0b9a1c2d-0000-4000-8000-00000000bbbb';
  const file = '1f2e3d4c-1111-4111-8111-111111111111';
  assert.equal(photoPathAllowed(null, mine), true);
  assert.equal(photoPathAllowed('https://cdn.example.com/a.jpg', mine), true);
  assert.equal(photoPathAllowed('seed/pasta.ab12.webp', mine), true);
  assert.equal(photoPathAllowed(`u/${mine}/${file}.webp`, mine), true);
  assert.equal(photoPathAllowed(`u/${theirs}/${file}.webp`, mine), false);
  assert.equal(photoPathAllowed(`u/${mine}/../${theirs}/${file}.webp`, mine), false);
  assert.equal(photoPathAllowed(`u/${mine}/${file}.svg`, mine), false);
  assert.equal(photoPathAllowed('seed/../u/x.webp', mine), false);
  assert.equal(photoPathAllowed('data:image/png;base64,AAAA', mine), false);
  assert.equal(photoPathAllowed('javascript:alert(1)', mine), false);
});
