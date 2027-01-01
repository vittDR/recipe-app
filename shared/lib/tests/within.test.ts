import { test } from 'node:test';
import assert from 'node:assert/strict';
import { within } from '../within.ts';

test('an answer in time goes through, and so does a failure', async () => {
  assert.equal(await within(1000, Promise.resolve('data')), 'data');
  await assert.rejects(within(1000, Promise.reject(new Error('offline'))), /offline/);
});

test('a request that never answers is given up on', async () => {
  await assert.rejects(within(10, new Promise(() => undefined)), /timeout/);
});
