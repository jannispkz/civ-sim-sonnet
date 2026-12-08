import { deserialize, serialize, type SaveData } from '../sim/serialize.ts';
import type { Sim } from '../sim/sim.ts';

const DB = 'hearth';
const STORE = 'worlds';
const SLOT = 'autosave';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

/** The database copies the world in one go, between two steps of the simulation. */
export function saveWorld(sim: Sim): Promise<unknown> {
  return run('readwrite', (store) => store.put(serialize(sim), SLOT));
}

export async function loadWorld(): Promise<Sim | null> {
  try {
    const data = (await run('readonly', (store) => store.get(SLOT))) as SaveData | undefined;
    return data ? deserialize(data) : null;
  } catch (error) {
    console.warn('Could not load the saved world.', error);
    return null;
  }
}
