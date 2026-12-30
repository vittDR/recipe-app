import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type LibrarySource, loadInSteps } from '../libraryLoad.ts';

type Row = { id: string; steps?: string[] };
const ids = (rows: Row[]) => rows.map((r) => r.id);

function source(over: Partial<LibrarySource<Row>> = {}): LibrarySource<Row> {
  return {
    stored: async () => null, rows: async () => [{ id: 'a' }, { id: 'b' }], store: () => undefined,
    needText: async () => [], text: async () => [], ...over,
  };
}

test('the copy on the device shows before the server answers', async () => {
  const shown: string[][] = [];
  let answer: (rows: Row[]) => void = () => undefined;
  const loading = loadInSteps(source({
    stored: async () => [{ id: 'old' }],
    rows: () => new Promise((resolve) => { answer = resolve; }),
  }), (r) => shown.push(ids(r)));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(shown, [['old']]);
  answer([{ id: 'new' }]);
  assert.deepEqual(ids(await loading), ['new']);
});

test('the list shows, and is stored, without waiting for the text; rows then get it as new objects', async () => {
  const events: string[] = [];
  const slim: Row[] = [{ id: 'a' }, { id: 'b' }];
  const done = await loadInSteps(source({
    rows: async () => slim,
    store: (r) => { assert.equal(r[1].steps, undefined); events.push('store'); },
    needText: async (rows) => [rows[1]],
    text: async (wanted) => { events.push(`text ${wanted}`); return [{ id: 'b', steps: ['Cook'] }]; },
  }), () => events.push('show'));
  assert.deepEqual(events, ['show', 'store', 'text b']);
  assert.deepEqual(done, [{ id: 'a' }, { id: 'b', steps: ['Cook'] }]);
  assert.equal(done[0], slim[0]);
  assert.notEqual(done[1], slim[1]);
  assert.equal(slim[1].steps, undefined);
});

test('text comes in batches, a few at once, and every row gets its own', async () => {
  const rows: Row[] = Array.from({ length: 1000 }, (_, i) => ({ id: String(i) }));
  let flying = 0;
  let most = 0;
  const done = await loadInSteps(source({
    rows: async () => rows,
    needText: async (r) => r,
    text: async (wanted) => {
      assert.ok(wanted.length <= 150);
      most = Math.max(most, ++flying);
      await new Promise((r) => setTimeout(r, 1));
      flying--;
      return wanted.map((id) => ({ id, steps: [id] }));
    },
  }), null);
  assert.equal(most, 3);
  assert.ok(done.every((r, i) => r.id === String(i) && r.steps?.[0] === r.id));
});

test('offline: the copy shows, then the load fails; an unreadable copy is no copy', async () => {
  const shown: string[][] = [];
  const offline = async () => { throw new Error('offline'); };
  await assert.rejects(loadInSteps(source({
    stored: () => new Promise((r) => setTimeout(() => r([{ id: 'old' }]), 5)), rows: offline,
  }), (r) => shown.push(ids(r))), /offline/);
  assert.deepEqual(shown, [['old']]);
  assert.deepEqual(ids(await loadInSteps(source({ stored: offline }), () => undefined)), ['a', 'b']);
});

test('with something on screen already, the copy is not read', async () => {
  await loadInSteps(source({ stored: () => assert.fail('read') }), null);
});
