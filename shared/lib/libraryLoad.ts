// How the recipe library loads, apart from where its rows come from
// (library.ts), so it can be tested: what can be shown is shown first.

export interface LibrarySource<Row extends { id: string }> {
  /** The device's copy from an earlier load; null when there is none. */
  stored: () => Promise<Row[] | null>;
  /** Every row, slim (without the recipes' text). */
  rows: () => Promise<Row[]>;
  /** Keeps the slim rows on the device for next time. */
  store: (rows: Row[]) => void;
  /** The rows among these that need their text, to be classified on the device. */
  needText: (rows: Row[]) => Promise<Row[]>;
  /** The text of these recipes. */
  text: (ids: string[]) => Promise<(Partial<Row> & { id: string })[]>;
}

/** Ids per request for the rows that need their text: short enough for a URL. */
const TEXT_BATCH = 150;
/** Text requests in flight at once. */
const TEXT_AT_ONCE = 3;

/**
 * Loads the library. `show`, given while nothing is on screen, gets the
 * device's copy, or the slim rows if they come first; the rows it resolves
 * with also have their text where it's needed (only the filters read it, so
 * the list doesn't wait for it).
 */
export async function loadInSteps<Row extends { id: string }>(source: LibrarySource<Row>, show: ((rows: Row[]) => void) | null): Promise<Row[]> {
  const stored = show
    ? source.stored().then((rows) => { if (rows) show(rows); }).catch(() => undefined)
    : Promise.resolve();
  let rows: Row[];
  try {
    rows = await source.rows();
  } catch (e) {
    // Offline: the copy is shown before the failure is reported.
    await stored;
    throw e;
  }
  show?.(rows);
  source.store(rows);

  const ids = (await source.needText(rows)).map((r) => r.id);
  if (!ids.length) return rows;
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += TEXT_BATCH) batches.push(ids.slice(i, i + TEXT_BATCH));
  const texts = new Map<string, Partial<Row>>();
  for (let i = 0; i < batches.length; i += TEXT_AT_ONCE) {
    const got = await Promise.all(batches.slice(i, i + TEXT_AT_ONCE).map(source.text));
    for (const t of got.flat()) texts.set(t.id, t);
  }
  // New objects, not changed ones: what was read of a row without its text is cached by row (library.ts).
  return rows.map((r) => (texts.has(r.id) ? { ...r, ...texts.get(r.id) } : r));
}
