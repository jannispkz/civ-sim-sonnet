/**
 * Saved worlds. A world is the engine's own save, the register of followed people, and what the
 * interface keeps for itself: the statistics so far and the keyframes for the timeline. Keyframes
 * are stored one by one, so that an autosave writes only the few that are new. The engine's save is
 * written with every autosave, so the database keeps it packed.
 */
import type { ColourNotes } from '../atlas/colours.ts';
import type { Layer } from '../atlas/layers.ts';
import type { Mode } from '../shared/world.ts';
import type { Keyframe } from './keyframes.ts';
import type { SeriesData } from './series.ts';
import { inPlace, type Codec } from './squeeze.ts';
import type { RootingData } from './tale.ts';

/**
 * An exact moment of a world kept for going back (see `checkpoints.ts`). The engine save is a
 * "blob" of its own, shared by every world that has it, so that a branch costs nothing for the past it
 * shares with the world it came from. A blob goes when the last world that refers to it does.
 */
export interface CheckpointRef {
  blob: string;
  year: number;
  step: number;
  /** Bytes of the packed engine save. */
  size: number;
  /** Present while the bytes are in memory; absent for one that only the vault holds. */
  bytes?: Uint8Array;
}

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
  /** Set on a branch: the world it was made from, and the year it was made at. */
  parent?: Parent;
  /** What the user calls it, in place of its seed. */
  name?: string;
  /** The name of its age, its largest state and a small map of it (see `miniature.ts`). Worlds saved before these were kept get them on the start screen. */
  age?: string;
  largest?: string;
  picture?: string;
  /** When it was deleted. It can be had back for a moment, and is then removed for good. */
  discarded?: number;
}

export interface Parent {
  id: string;
  year: number;
  /**
   * The years the world it was made from had itself been branched at, the first branch first. Left
   * out where that world is no branch, and by branches made before this was kept.
   */
  line?: number[];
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
  /** Whom the viewer follows through history, and the wagers made. Absent from worlds saved before there was such a thing. */
  rooting?: RootingData;
  /** Which colour everything had on the map, and since when. Left out by worlds saved before it was kept. */
  colours?: ColourNotes;
}

export interface SavedWorld {
  meta: WorldMeta;
  data: WorldData;
  frames: Keyframe[];
  routes: Map<string, Uint8Array>;
  /** Left out by a caller that does not deal in checkpoints: saving leaves the stored ones alone. Loading gives references without bytes. */
  checkpoints?: CheckpointRef[];
}

export interface Vault {
  list(): Promise<WorldMeta[]>;
  load(id: string): Promise<SavedWorld | null>;
  /** The timeline of a world, without the world itself. */
  past(id: string): Promise<(Pick<SavedWorld, 'frames' | 'routes'> & Pick<WorldData, 'colours'>) | null>;
  /** Changes what the list says of a world, and leaves the world alone. A field set to undefined goes. */
  amend(id: string, changes: Partial<Omit<WorldMeta, 'id'>>): Promise<void>;
  /**
   * Writes the world. Keyframes and routes already stored are left alone; ones no longer kept are
   * removed. May give back the milliseconds of it spent packing, which do not hold up the page.
   */
  save(world: SavedWorld): Promise<number | void>;
  /** Removes one world and what only it holds. Branches of it, and what they share with it, stay. */
  remove(id: string): Promise<void>;
  /** The packed engine save of a checkpoint. */
  blob(id: string): Promise<Uint8Array | null>;
}

const newestFirst = (a: WorldMeta, b: WorldMeta): number => b.savedAt - a.savedAt;

const amended = (meta: WorldMeta, changes: Partial<WorldMeta>): WorldMeta => Object.fromEntries(Object.entries({ ...meta, ...changes }).filter(([, value]) => value !== undefined)) as unknown as WorldMeta;

/** Keeps worlds in memory: for tests, and for browsers that refuse a database. */
export function memoryVault(): Vault {
  const worlds = new Map<string, SavedWorld>();
  const blobs = new Map<string, Uint8Array>();
  /** Drops the blobs no world refers to any more. */
  const sweep = (): void => {
    const used = new Set<string>();
    for (const w of worlds.values()) for (const c of w.checkpoints ?? []) used.add(c.blob);
    for (const id of blobs.keys()) if (!used.has(id)) blobs.delete(id);
  };
  return {
    list: async () => [...worlds.values()].map((w) => w.meta).sort(newestFirst),
    load: async (id) => {
      const w = worlds.get(id);
      return w ? { ...w, checkpoints: (w.checkpoints ?? []).map(({ bytes: _, ...ref }) => ref) } : null;
    },
    past: async (id) => {
      const w = worlds.get(id);
      return w ? { frames: [...w.frames], routes: new Map(w.routes), colours: w.data.colours } : null;
    },
    amend: async (id, changes) => {
      const w = worlds.get(id);
      if (w) worlds.set(id, { ...w, meta: amended(w.meta, changes) });
    },
    save: async (world) => {
      const before = worlds.get(world.meta.id);
      const refs = (world.checkpoints ?? before?.checkpoints ?? []).filter((c) => blobs.has(c.blob) || c.bytes);
      for (const c of refs) if (c.bytes && !blobs.has(c.blob)) blobs.set(c.blob, c.bytes);
      worlds.set(world.meta.id, { ...world, frames: [...world.frames], routes: new Map(world.routes), checkpoints: refs.map(({ bytes: _, ...ref }) => ref) });
      sweep();
    },
    remove: async (id) => {
      worlds.delete(id);
      sweep();
    },
    blob: async (id) => blobs.get(id) ?? null,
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
    // A refusal for lack of room comes with the abort, so that is the error to report.
    t.onerror = (event) => reject((event.target as IDBRequest | null)?.error ?? t.error);
    t.onabort = () => reject(t.error);
  });

/** Whether the browser has no room for what was being written. */
export const noRoom = (error: unknown): boolean => error instanceof Error && error.name === 'QuotaExceededError';

const STORES = ['worlds', 'data', 'frames', 'routes', 'checkpoints', 'blobs'] as const;

/** What a checkpoint row holds: where its bytes are, and enough to choose one without reading them. */
type CheckpointRow = Omit<CheckpointRef, 'bytes'>;

function open(): Promise<IDBDatabase> {
  const opening = indexedDB.open('hearth-2', 2);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    const make = (name: string, options?: IDBObjectStoreParameters) => {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, options);
    };
    make('worlds', { keyPath: 'id' });
    make('data', { keyPath: 'id' });
    // Keyed by world and then by year or fingerprint, so that one world's rows form a range.
    make('frames');
    make('routes');
    // Version 2: the rows of a world's checkpoints (world, year), and their bytes by id.
    make('checkpoints');
    make('blobs');
  };
  return request(opening).then((db) => {
    db.onversionchange = () => db.close();
    return db;
  });
}

const ofWorld = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []]);

/**
 * Makes the stored checkpoints of a world those in the list: new rows and blobs are written, rows
 * no longer wanted go, and so does every blob that nothing refers to afterwards.
 */
async function writeCheckpoints(t: IDBTransaction, id: string, wanted: CheckpointRef[]): Promise<void> {
  const rows = t.objectStore('checkpoints');
  const blobs = t.objectStore('blobs');
  const have = new Map(((await request(rows.getAll(ofWorld(id)))) as CheckpointRow[]).map((row) => [row.year, row]));
  const loose = new Set<string>();
  const keep = new Set<number>();
  for (const ref of wanted) {
    const before = have.get(ref.year);
    if (before?.blob === ref.blob) {
      keep.add(ref.year);
      continue;
    }
    const stored = (await request(blobs.count(ref.blob))) > 0;
    // A reference to bytes that are neither in memory nor in the vault is no use to anyone.
    if (!stored && !ref.bytes) continue;
    if (!stored) blobs.put(ref.bytes!, ref.blob);
    rows.put({ blob: ref.blob, year: ref.year, step: ref.step, size: ref.size } satisfies CheckpointRow, [id, ref.year]);
    keep.add(ref.year);
    if (before) loose.add(before.blob);
  }
  for (const [year, row] of have) {
    if (keep.has(year)) continue;
    rows.delete([id, year]);
    loose.add(row.blob);
  }
  if (loose.size === 0) return;
  // Whatever is left after the changes above still refers to its blobs; the rest are let go.
  const used = new Set(((await request(rows.getAll())) as CheckpointRow[]).map((row) => row.blob));
  for (const blob of loose) if (!used.has(blob)) blobs.delete(blob);
}

/** The engine's save as it was given. Worlds written before it was packed hold it as it is, which starts with an "H". */
const unpacked = async (codec: Codec, history: Uint8Array): Promise<Uint8Array> => (history[0] === 0x48 ? history : codec.unsqueeze(history));

export function databaseVault(codec: Codec = inPlace): Vault {
  let db: Promise<IDBDatabase> | undefined;
  // The keyframes known to be stored as they are. One made again for a year already stored is a
  // step from another whole frame than the stored one may be, so it must be written over it.
  const written = new WeakSet<Keyframe>();
  const database = (): Promise<IDBDatabase> => (db ??= open());
  return {
    async list() {
      const t = (await database()).transaction('worlds');
      return ((await request(t.objectStore('worlds').getAll())) as WorldMeta[]).sort(newestFirst);
    },
    async load(id) {
      const t = (await database()).transaction(STORES);
      const [meta, data, frames, routeKeys, routeValues, rows] = await Promise.all([
        request(t.objectStore('worlds').get(id)) as Promise<WorldMeta | undefined>,
        request(t.objectStore('data').get(id)) as Promise<WorldData | undefined>,
        request(t.objectStore('frames').getAll(ofWorld(id))) as Promise<Keyframe[]>,
        request(t.objectStore('routes').getAllKeys(ofWorld(id))) as Promise<[string, string][]>,
        request(t.objectStore('routes').getAll(ofWorld(id))) as Promise<Uint8Array[]>,
        request(t.objectStore('checkpoints').getAll(ofWorld(id))) as Promise<CheckpointRow[]>,
      ]);
      if (!meta || !data) return null;
      for (const frame of frames) written.add(frame);
      return { meta, data: { ...data, history: await unpacked(codec, data.history) }, frames, routes: new Map(routeKeys.map((key, i) => [key[1], routeValues[i]])), checkpoints: rows };
    },
    async past(id) {
      const t = (await database()).transaction(['data', 'frames', 'routes']);
      const [data, frames, routeKeys, routeValues] = await Promise.all([
        request(t.objectStore('data').get(id)) as Promise<WorldData | undefined>,
        request(t.objectStore('frames').getAll(ofWorld(id))) as Promise<Keyframe[]>,
        request(t.objectStore('routes').getAllKeys(ofWorld(id))) as Promise<[string, string][]>,
        request(t.objectStore('routes').getAll(ofWorld(id))) as Promise<Uint8Array[]>,
      ]);
      return frames.length > 0 ? { frames, routes: new Map(routeKeys.map((key, i) => [key[1], routeValues[i]])), colours: data?.colours } : null;
    },
    async amend(id, changes) {
      const t = (await database()).transaction('worlds', 'readwrite');
      const store = t.objectStore('worlds');
      const meta = (await request(store.get(id))) as WorldMeta | undefined;
      if (!meta) return;
      store.put(amended(meta, changes));
      await done(t);
    },
    async save(world) {
      const id = world.meta.id;
      // The lists are taken as they stand now: packing takes a moment, and the world moves on.
      const frames = world.frames.slice();
      const routes = new Map(world.routes);
      const checkpoints = world.checkpoints?.slice();
      // Packed before any transaction is open, since one closes as soon as there is nothing to do.
      const began = performance.now();
      const history = await codec.squeeze(world.data.history, true);
      const packing = performance.now() - began;
      const base = await database();
      // What is already there is read first: a keyframe never changes once written.
      const reading = base.transaction(['frames', 'routes']);
      const [frameKeys, routeKeys] = await Promise.all([
        request(reading.objectStore('frames').getAllKeys(ofWorld(id))) as Promise<[string, number][]>,
        request(reading.objectStore('routes').getAllKeys(ofWorld(id))) as Promise<[string, string][]>,
      ]);
      const t = base.transaction(STORES, 'readwrite');
      t.objectStore('worlds').put(world.meta);
      t.objectStore('data').put({ ...world.data, history });
      const haveFrames = new Set(frameKeys.map((k) => k[1]));
      const keepFrames = new Set(frames.map((f) => f.year));
      for (const frame of frames) if (!haveFrames.has(frame.year) || !written.has(frame)) t.objectStore('frames').put(frame, [id, frame.year]);
      for (const year of haveFrames) if (!keepFrames.has(year)) t.objectStore('frames').delete([id, year]);
      const haveRoutes = new Set(routeKeys.map((k) => k[1]));
      for (const [key, bytes] of routes) if (!haveRoutes.has(key)) t.objectStore('routes').put(bytes, [id, key]);
      for (const key of haveRoutes) if (!routes.has(key)) t.objectStore('routes').delete([id, key]);
      if (checkpoints) await writeCheckpoints(t, id, checkpoints);
      await done(t);
      for (const frame of frames) written.add(frame);
      return packing;
    },
    async remove(id) {
      const t = (await database()).transaction(STORES, 'readwrite');
      t.objectStore('worlds').delete(id);
      t.objectStore('data').delete(id);
      t.objectStore('frames').delete(ofWorld(id));
      t.objectStore('routes').delete(ofWorld(id));
      await writeCheckpoints(t, id, []);
      await done(t);
    },
    async blob(id) {
      const t = (await database()).transaction('blobs');
      return ((await request(t.objectStore('blobs').get(id))) as Uint8Array | undefined) ?? null;
    },
  };
}

export function openVault(codec?: Codec): Vault {
  return typeof indexedDB === 'undefined' ? memoryVault() : databaseVault(codec);
}
