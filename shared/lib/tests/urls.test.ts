// Links and photos from shared data open only as web addresses; notification
// taps only as paths in the app (audit 3.7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePhoto, resolveThumb } from '../photoUrl.ts';
import { appPath, webUrl } from '../text.ts';

const origins = { photos: 'https://photos.example', legacy: 'https://site.example' };

test('webUrl keeps http(s) only', () => {
  assert.equal(webUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(webUrl('HTTP://example.com'), 'HTTP://example.com');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'blob:https://x/y', 'file:///etc/passwd', 'intent://x', '//example.com', '', null, undefined, 'https://']) {
    assert.equal(webUrl(bad), null, String(bad));
  }
});

test('appPath takes a single leading slash only', () => {
  assert.equal(appPath('/deck/123'), '/deck/123');
  assert.equal(appPath('/'), '/');
  for (const bad of ['//evil.example/x', '/\\evil.example', 'https://evil.example', 'deck/1', '', 42, null]) {
    assert.equal(appPath(bad), null, String(bad));
  }
});

test('resolvePhoto: keys, web URLs and old paths; never data:, blob: or file:', () => {
  assert.equal(resolvePhoto('seed/a.webp', origins), 'https://photos.example/seed/a.webp');
  assert.equal(resolvePhoto('u/h/1.webp', origins), 'https://photos.example/u/h/1.webp');
  assert.equal(resolvePhoto('https://cdn.example/p.jpg', origins), 'https://cdn.example/p.jpg');
  assert.equal(resolvePhoto('/recipe-photos/a.jpg', origins), 'https://site.example/recipe-photos/a.jpg');
  assert.equal(resolvePhoto('/recipe-photos/a.jpg', { ...origins, legacy: '' }), null);
  assert.equal(resolveThumb('seed/a.webp', origins), 'https://photos.example/seed/thumb/a.webp');
  for (const bad of ['data:image/png;base64,AAAA', 'blob:https://x/y', 'file:///tmp/a.jpg', 'javascript:x', '//evil.example/a.jpg', 'other/a.jpg']) {
    assert.equal(resolvePhoto(bad, origins), null, bad);
  }
});
