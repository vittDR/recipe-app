// The grocery list's write queue: every change shows at once and is saved in
// the background, in order. Kept in storage so it survives the app closing.
// A failed save is retried after 1 s, 3 s and 10 s (time offline doesn't
// count), then shown as not saved, then tried once more after 10 minutes;
// after that it waits for the person to tap retry. Coming back online or to
// the foreground tries again straight away.

import { useSyncExternalStore } from 'react';
import { applyQueue, enqueue, retryDelay, SHOW_ERROR_AFTER, type ListOp, type QueuedOp } from '@logic/listsync.ts';
import { isOnline, onForeground, onOnline } from '@platform/env';
import { supabase } from '@platform/supabase';
import { readLocalJson, removeLocal, removeLocalPrefix, writeLocalJson } from './storage.ts';
import type { GroceryRow } from './types.ts';
import { createHouseholdProduct } from './products.ts';

export type SyncStatus = 'idle' | 'syncing' | 'error';

export interface QueueSnapshot {
  /** Waiting to be saved, oldest first. */
  ops: ListOp[];
  /** Saved recently, with when: shown until a list load that started after them lands. */
  recent: { op: ListOp; at: number }[];
  status: SyncStatus;
}

const STORAGE_PREFIX = 'dineamite.listQueue.v1:';
const RECENT_MS = 30_000;

async function send(op: ListOp): Promise<void> {
  let error: { message: string } | null = null;
  if (op.kind === 'product') {
    ({ error } = await createHouseholdProduct({ id: op.id, name: op.name, aisle: op.aisle, unit: op.unit, store: op.store_id }));
  } else if (op.kind === 'add') {
    ({ error } = await supabase.rpc('put_grocery_item', {
      p_id: op.id,
      p_item: { product_id: op.product_id, name: op.name, quantity: op.quantity, unit: op.unit, aisle: op.aisle, recipe_id: op.recipe_id ?? null },
    }));
  } else if (op.kind === 'patch') {
    ({ error } = await supabase.from('grocery_items').update(op.fields).eq('id', op.id));
  } else {
    // Removed, not deleted: a cleared row that was never ticked, so it isn't a
    // purchase (usuals) and the server purges it with the list's history. An
    // update, unlike a delete, reaches the other phones through a realtime
    // filter on the household (groceryList.ts).
    ({ error } = await supabase.from('grocery_items')
      .update({ cleared_at: new Date().toISOString(), checked_at: null, checked_by: null }).eq('id', op.id));
  }
  if (error) throw new SendError(error.message, PERMANENT.has((error as { code?: string }).code ?? ''));
}

/**
 * Errors the server will give again however often the op is retried: refused
 * by a rule (42501), a check (23514), a missing row it points at (23503) or a
 * malformed value (22P02). Such an op is dropped, so it can't hold up the
 * changes queued behind it; the list then reloads and shows what is stored.
 */
const PERMANENT = new Set(['42501', '23514', '23503', '22P02']);

class SendError extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
  }
}

class ListQueue {
  private queue: QueuedOp[];
  private recent: QueueSnapshot['recent'] = [];
  private failures = 0;
  private seq = 0;
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private snapshot: QueueSnapshot;
  private key: string;
  private disposed = false;
  private stop: (() => void)[];

  constructor(key: string) {
    this.key = key;
    this.queue = this.read();
    this.seq = Math.max(0, ...this.queue.map((q) => q.seq)) + 1;
    this.snapshot = this.build();
    this.stop = [onOnline(() => this.kick()), onForeground(() => this.kick())];
    this.kick();
  }

  /** Stops for good (sign-out): no more sends, retries or writes to storage. */
  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.stop.forEach((off) => off());
    this.listeners.clear();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snapshot;

  push(op: ListOp) {
    this.queue = enqueue(this.queue, op, this.seq++);
    this.changed();
    this.kick();
  }

  /** Takes back a change that hasn't been sent yet. True when there was one. */
  cancel(match: (op: ListOp) => boolean): boolean {
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.sending || !match(q.op));
    if (this.queue.length === before) return false;
    this.changed();
    return true;
  }

  /** Resolves once everything waiting is saved, or after `timeout` ms (offline, failing). */
  settled(timeout: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.queue.length === 0) return resolve();
      const timer = setTimeout(done, timeout);
      const off = this.subscribe(() => this.queue.length === 0 && done());
      function done() {
        clearTimeout(timer);
        off();
        resolve();
      }
    });
  }

  /** "Try again": a fresh round of retries, now. */
  retry() {
    this.failures = 0;
    this.changed();
    this.kick();
  }

  private kick() {
    if (this.disposed) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    void this.run();
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        if (this.disposed || !isOnline()) return; // the 'online' event picks it up
        const head = { ...this.queue[0], sending: true };
        this.queue = [head, ...this.queue.slice(1)];
        this.persist();
        try {
          await send(head.op);
        } catch (e) {
          if (this.disposed) return;
          if (e instanceof SendError && e.permanent) {
            console.warn('list change refused, dropped:', head.op.kind, e.message);
            this.queue = this.queue.filter((q) => q.seq !== head.seq);
            this.failures = 0;
            this.changed();
            continue;
          }
          this.queue = this.queue.map((q) => (q.seq === head.seq ? { ...q, sending: false } : q));
          if (isOnline()) this.failures += 1;
          this.changed();
          const delay = isOnline() ? retryDelay(this.failures) : null;
          if (delay !== null) this.timer = setTimeout(() => this.kick(), delay);
          return;
        }
        this.queue = this.queue.filter((q) => q.seq !== head.seq);
        this.recent = [...this.recent.filter((r) => Date.now() - r.at < RECENT_MS), { op: head.op, at: Date.now() }];
        this.failures = 0;
        this.changed();
      }
    } finally {
      this.running = false;
    }
  }

  private build(): QueueSnapshot {
    return {
      ops: this.queue.map((q) => q.op),
      recent: this.recent,
      status: this.queue.length === 0 ? 'idle' : this.failures >= SHOW_ERROR_AFTER ? 'error' : 'syncing',
    };
  }

  private changed() {
    if (this.disposed) return;
    this.persist();
    this.snapshot = this.build();
    for (const fn of this.listeners) fn();
  }

  private read(): QueuedOp[] {
    const stored = readLocalJson<QueuedOp[]>(this.key);
    return Array.isArray(stored) ? stored.map((q) => ({ ...q, sending: false })) : [];
  }

  private persist() {
    if (this.disposed) return;
    // Storage full or unavailable: the queue still runs in memory.
    if (this.queue.length) writeLocalJson(this.key, this.queue);
    else removeLocal(this.key);
  }
}

const queues = new Map<string, ListQueue>();

/** The household's queue (one per household, shared by every screen). */
export function listQueue(householdId: string): ListQueue {
  let q = queues.get(householdId);
  if (!q) {
    q = new ListQueue(STORAGE_PREFIX + householdId);
    queues.set(householdId, q);
  }
  return q;
}

/**
 * Drops every household's queue, in memory and in storage (sign-out: the
 * next account on this device must not send the last one's changes).
 */
export function clearListQueues(): void {
  for (const q of queues.values()) q.dispose();
  queues.clear();
  removeLocalPrefix(STORAGE_PREFIX);
}

/** A list row for an item the server doesn't have yet. */
export function rowFromAdd(op: Extract<ListOp, { kind: 'add' }>, householdId: string): GroceryRow {
  return {
    id: op.id,
    household_id: householdId,
    product_id: op.product_id,
    name: op.name,
    quantity: op.quantity,
    unit: op.unit,
    aisle: op.aisle,
    store_id: op.store_id,
    recipe_id: op.recipe_id ?? null,
    added_by: op.added_by,
    checked_by: null,
    checked_at: null,
    cleared_at: null,
    sort_key: Date.parse(op.at) / 1000,
    created_at: op.at,
  };
}

/** The list as this phone shows it: the server's rows with the waiting changes on top. */
export function withQueue(rows: GroceryRow[], ops: ListOp[], householdId: string) {
  return applyQueue(rows, ops, (op) => rowFromAdd(op, householdId));
}

export function useListQueue(householdId: string): QueueSnapshot {
  const q = listQueue(householdId);
  return useSyncExternalStore(q.subscribe, q.getSnapshot);
}
