// Where big copies are kept in a browser: Cache storage, since localStorage
// holds about 5 MB in all. It is missing outside https and in some private
// windows: every call then rejects, and callers do without (shared/lib/cache.ts).
const NAME = 'dineamite-copies';
const urlOf = (key: string) => `/__copies/${encodeURIComponent(key)}`;

export const deviceStore = {
  async get(key: string): Promise<string | null> {
    const hit = await (await caches.open(NAME)).match(urlOf(key));
    return hit ? hit.text() : null;
  },
  async set(key: string, value: string): Promise<void> {
    await (await caches.open(NAME)).put(urlOf(key), new Response(value));
  },
  async clear(): Promise<void> {
    await caches.delete(NAME);
  },
};
