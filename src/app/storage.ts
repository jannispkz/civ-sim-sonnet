/**
 * Saved worlds. A world is the engine's own save, the register of followed people, and what the
 * interface keeps for itself: the statistics so far and the keyframes for the timeline. Keyframes
 * are stored one by one, so that an autosave writes only the few that are new.
 */
import type { Layer } from '../atlas/layers.ts';
import type { Mode } from '../shared/world.ts';
import type { Keyframe } from './keyframes.ts';
import type { SeriesData } from './series.ts';

/** What the start screen lists. */
export interface WorldMeta {
  id: string;
  seed: string;
  /** Left out by worlds saved before there was a choice: those are like real history. */
  mode?: Mode;
  year: number;
  population: number;
  states: number;
  finished: boolean;
  savedAt: number;
}

export interface WorldData {
  id: string;
  history: Uint8Array;
  register: string;
  series: SeriesData;
  view: { lon: number; lat: number; scale: number };
  layer: Layer;
  /** Whether the "Today" screen has already been shown for this world. */
  sawToday: boolean;
}

export interface SavedWorld {
  meta: WorldMeta;
  data: WorldData;
  frames: Keyframe[];
  routes: Map<string, Uint8Array>;
}

export interface Vault {
  list(): Promise<WorldMeta[]>;
  load(id: string): Promise<SavedWorld | null>;
  /** Writes the world. Keyframes and routes already stored are left alone; ones no longer kept are removed. */
  save(world: SavedWorld): Promise<void>;
  remove(id: string): Promise<void>;
}

const newestFirst = (a: WorldMeta, b: WorldMeta): number => b.savedAt - a.savedAt;

/** Keeps worlds in memory: for tests, and for browsers that refuse a database. */
export function memoryVault(): Vault {
  const worlds = new Map<string, SavedWorld>();
  return {
    list: async () => [...worlds.values()].map((w) => w.meta).sort(newestFirst),
    load: async (id) => worlds.get(id) ?? null,
    save: async (world) => void worlds.set(world.meta.id, { ...world, frames: [...world.frames], routes: new Map(world.routes) }),
    remove: async (id) => void worlds.delete(id),
  };
}

const request = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

const done = (t: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = t.onabort = () => reject(t.error);
  });

const STORES = ['worlds', 'data', 'frames', 'routes'] as const;

function open(): Promise<IDBDatabase> {
  const opening = indexedDB.open('hearth-2', 1);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    db.createObjectStore('worlds', { keyPath: 'id' });
    db.createObjectStore('data', { keyPath: 'id' });
    // Keyed by world and then by year or fingerprint, so that one world's rows form a range.
    db.createObjectStore('frames');
    db.createObjectStore('routes');
  };
  return request(opening);
}

const ofWorld = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []]);

export function databaseVault(): Vault {
  let db: Promise<IDBDatabase> | undefined;
  const database = (): Promise<IDBDatabase> => (db ??= open());
  return {
    async list() {
      const t = (await database()).transaction('worlds');
      return ((await request(t.objectStore('worlds').getAll())) as WorldMeta[]).sort(newestFirst);
    },
    async load(id) {
      const t = (await database()).transaction(STORES);
      const [meta, data, frames, routeKeys, routeValues] = await Promise.all([
        request(t.objectStore('worlds').get(id)) as Promise<WorldMeta | undefined>,
        request(t.objectStore('data').get(id)) as Promise<WorldData | undefined>,
        request(t.objectStore('frames').getAll(ofWorld(id))) as Promise<Keyframe[]>,
        request(t.objectStore('routes').getAllKeys(ofWorld(id))) as Promise<[string, string][]>,
        request(t.objectStore('routes').getAll(ofWorld(id))) as Promise<Uint8Array[]>,
      ]);
      if (!meta || !data) return null;
      return { meta, data, frames, routes: new Map(routeKeys.map((key, i) => [key[1], routeValues[i]])) };
    },
    async save(world) {
      const id = world.meta.id;
      const base = await database();
      // What is already there is read first: a keyframe never changes once written.
      const reading = base.transaction(['frames', 'routes']);
      const [frameKeys, routeKeys] = await Promise.all([
        request(reading.objectStore('frames').getAllKeys(ofWorld(id))) as Promise<[string, number][]>,
        request(reading.objectStore('routes').getAllKeys(ofWorld(id))) as Promise<[string, string][]>,
      ]);
      const t = base.transaction(STORES, 'readwrite');
      t.objectStore('worlds').put(world.meta);
      t.objectStore('data').put(world.data);
      const haveFrames = new Set(frameKeys.map((k) => k[1]));
      const keepFrames = new Set(world.frames.map((f) => f.year));
      for (const frame of world.frames) if (!haveFrames.has(frame.year)) t.objectStore('frames').put(frame, [id, frame.year]);
      for (const year of haveFrames) if (!keepFrames.has(year)) t.objectStore('frames').delete([id, year]);
      const haveRoutes = new Set(routeKeys.map((k) => k[1]));
      for (const [key, bytes] of world.routes) if (!haveRoutes.has(key)) t.objectStore('routes').put(bytes, [id, key]);
      for (const key of haveRoutes) if (!world.routes.has(key)) t.objectStore('routes').delete([id, key]);
      await done(t);
    },
    async remove(id) {
      const t = (await database()).transaction(STORES, 'readwrite');
      t.objectStore('worlds').delete(id);
      t.objectStore('data').delete(id);
      t.objectStore('frames').delete(ofWorld(id));
      t.objectStore('routes').delete(ofWorld(id));
      await done(t);
    },
  };
}

export function openVault(): Vault {
  return typeof indexedDB === 'undefined' ? memoryVault() : databaseVault();
}
