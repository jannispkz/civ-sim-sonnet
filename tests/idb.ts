/**
 * Just enough of IndexedDB, held in memory, for `databaseVault` to work in a test: the calls it
 * makes and no more. Values are copied in and out as a database would. No transaction rolls back.
 */
type Key = number | string | Key[];
interface Range {
  lower: Key;
  upper: Key;
}

/** Keys in the order a database keeps them: numbers, then strings, then lists, item by item. */
function compare(a: Key, b: Key): number {
  const rank = (k: Key): number => (Array.isArray(k) ? 2 : typeof k === 'string' ? 1 : 0);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (!Array.isArray(a) || !Array.isArray(b)) return a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const d = compare(a[i], b[i]);
    if (d) return d;
  }
  return a.length - b.length;
}

const answer = <T>(result: T) => {
  const request = { result, onsuccess: null as null | (() => void), onerror: null };
  setTimeout(() => request.onsuccess?.(), 0);
  return request;
};

class Store {
  readonly rows = new Map<string, { key: Key; value: unknown }>();
  constructor(private readonly keyPath?: string) {}
  private in(query?: Key | Range) {
    const rows = [...this.rows.values()].sort((a, b) => compare(a.key, b.key));
    if (query === undefined) return rows;
    const { lower, upper } = typeof query === 'object' && !Array.isArray(query) ? query : { lower: query, upper: query };
    return rows.filter((r) => compare(r.key, lower) >= 0 && compare(r.key, upper) <= 0);
  }
  get = (query: Key) => answer(structuredClone(this.in(query)[0]?.value));
  getAll = (query?: Key | Range) => answer(this.in(query).map((r) => structuredClone(r.value)));
  getAllKeys = (query?: Key | Range) => answer(this.in(query).map((r) => structuredClone(r.key)));
  count = (query: Key) => answer(this.in(query).length);
  put = (value: unknown, key?: Key) => {
    const at = key ?? (value as Record<string, Key>)[this.keyPath!];
    this.rows.set(JSON.stringify(at), { key: at, value: structuredClone(value) });
    return answer(at);
  };
  delete = (query: Key | Range) => {
    for (const row of this.in(query)) this.rows.delete(JSON.stringify(row.key));
    return answer(undefined);
  };
}

/** Puts a fresh, empty database in place of the browser's. Gives back its stores and how to take it away again. */
export function fakeIndexedDB(): { stores: Map<string, Store>; remove(): void } {
  const stores = new Map<string, Store>();
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string, options?: { keyPath?: string }) => stores.set(name, new Store(options?.keyPath)),
    transaction: () => ({
      objectStore: (name: string) => stores.get(name)!,
      set oncomplete(done: () => void) {
        setTimeout(done, 0);
      },
    }),
  };
  const global = globalThis as unknown as Record<string, unknown>;
  const before = { indexedDB: global.indexedDB, IDBKeyRange: global.IDBKeyRange };
  global.indexedDB = {
    open: () => {
      const request = { result: db, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void), onerror: null };
      setTimeout(() => {
        if (stores.size === 0) request.onupgradeneeded?.();
        request.onsuccess?.();
      }, 0);
      return request;
    },
  };
  global.IDBKeyRange = { bound: (lower: Key, upper: Key): Range => ({ lower, upper }) };
  return { stores, remove: () => void Object.assign(global, before) };
}
