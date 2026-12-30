// Where big copies (the recipe library, about 5 MB) are kept on a phone: a
// SQLite key-value file of their own, read and written off the JS thread, so
// startup's synchronous localStorage stays small. The web build uses the
// browser's Cache storage (deviceStore.web.ts).
import { SQLiteStorage } from 'expo-sqlite/kv-store';

const store = new SQLiteStorage('dineamite-copies');

export const deviceStore = {
  get: (key: string): Promise<string | null> => store.getItemAsync(key),
  set: (key: string, value: string): Promise<void> => store.setItemAsync(key, value),
  clear: async (): Promise<void> => void (await store.clearAsync()),
};
