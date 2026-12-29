// Web Push subscriptions left out next to a native device (pushTargets.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phonePlatform, webSubsToSend } from '../pushTargets.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';

test('phonePlatform tells phones from computers', () => {
  assert.equal(phonePlatform(IPHONE), 'ios');
  assert.equal(phonePlatform(IPAD), 'ios');
  assert.equal(phonePlatform(ANDROID), 'android');
  assert.equal(phonePlatform(MAC), null);
  assert.equal(phonePlatform(LINUX), null);
  assert.equal(phonePlatform(null), null);
  assert.equal(phonePlatform(''), null);
});

const sub = (endpoint: string, user_id: string, user_agent: string | null) => ({ endpoint, user_id, user_agent });

test('the iPhone web app is left out next to the iOS app, a computer is not', () => {
  const subs = [sub('a', 'u1', IPHONE), sub('b', 'u1', MAC), sub('c', 'u1', null)];
  assert.deepEqual(webSubsToSend(subs, [{ user_id: 'u1', platform: 'ios' }]).map((s) => s.endpoint), ['b', 'c']);
});

test('only the same person and the same platform count', () => {
  const subs = [sub('a', 'u1', IPHONE), sub('b', 'u2', IPHONE), sub('c', 'u1', ANDROID)];
  assert.deepEqual(webSubsToSend(subs, [{ user_id: 'u1', platform: 'ios' }]).map((s) => s.endpoint), ['b', 'c']);
  assert.deepEqual(webSubsToSend(subs, [{ user_id: 'u1', platform: 'android' }]).map((s) => s.endpoint), ['a', 'b']);
});

test('without native devices every subscription is kept', () => {
  const subs = [sub('a', 'u1', IPHONE), sub('b', 'u1', ANDROID)];
  assert.deepEqual(webSubsToSend(subs, []), subs);
});
