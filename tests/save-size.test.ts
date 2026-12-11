/**
 * What a saved world is packed into: it must give back exactly what went in, take less room, keep
 * no stored checkpoint in memory, and open what was written before any of this.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { deflateRawSync } from 'node:zlib';
import { branchFromHere } from '../src/app/branch.ts';
import { fromColumns, toColumns } from '../src/app/columns.ts';
import { Keyframes, type Keyframe } from '../src/app/keyframes.ts';
import { Session, Shell } from '../src/app/session.ts';
import { squeeze, unsqueeze } from '../src/app/squeeze.ts';
import { databaseVault, memoryVault, type SavedWorld, type Vault } from '../src/app/storage.ts';
import { readEarth } from '../src/earth/node.ts';
import { connect } from '../src/history/client.ts';
import { createEngine } from '../src/history/engine.ts';
import { CELLS } from '../src/shared/grid.ts';
import { START_YEAR } from '../src/shared/time.ts';
import type { WorldSnapshot } from '../src/shared/world.ts';
import { createRegister } from '../src/street/index.ts';
import { fakeIndexedDB } from './idb.ts';

const earth = readEarth();
const createHistoryClient = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const shellOver = (vault: Vault) => new Shell(earth, vault, { createHistoryClient, createRegister });

const open: Session[] = [];
let removeDatabase: (() => void) | undefined;
afterEach(() => {
  for (const session of open.splice(0)) session.close();
  removeDatabase?.();
  removeDatabase = undefined;
});

/** The same bytes, told shortly: comparing megabytes one by one makes a slow and unreadable failure. */
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.length).equals(Buffer.from(b.buffer, b.byteOffset, b.length));
/** What the app packed bytes as before: one byte to say deflated, then the deflated bytes. */
const oldSqueeze = (bytes: Uint8Array): Uint8Array => new Uint8Array(Buffer.concat([Buffer.from([1]), deflateRawSync(bytes)]));

describe('lists turned into columns', () => {
  test('come back exactly, whatever fields each record has and in whatever order', () => {
    const value = {
      towns: [
        { id: 1, name: 'a', walled: true },
        { id: 2, walled: false, name: 'b', at: null },
        { id: 3, name: 'c', served: { from: 3, cell: 4 } },
        { id: 4, name: 'd', served: { from: 5, cell: 6 }, drive: undefined },
        {},
      ],
      wars: [[1, 2], [], [{ a: 1 }, { a: 2 }, { b: 3 }, { a: 4 }]],
      short: [{ x: 1 }, { y: 2 }],
      mixed: [{ x: 1 }, null, 3, 'four', [5]],
      truces: { '3-4': 100, '1-2': 50 },
      nothing: undefined,
      none: [],
    };
    const stored = JSON.stringify(toColumns(value));
    expect(JSON.stringify(fromColumns(JSON.parse(stored)))).toBe(JSON.stringify(value));
    // JSON that was never turned reads as it is.
    expect(fromColumns(JSON.parse(JSON.stringify(value)))).toEqual(JSON.parse(JSON.stringify(value)));
  });
});

describe('an engine save packed for storing', () => {
  test('comes back to the very same bytes, and takes less room than deflated as it is', async () => {
    for (const mode of ['real', 'wild'] as const) {
      const engine = createEngine(earth, 'pack', undefined, mode);
      const fresh = engine.save();
      engine.advanceTo(-8800);
      expect(engine.act({ kind: 'meteor', cell: engine.somewhere(3), size: 'country' }).ok).toBe(true);
      engine.advanceTo(-8700);
      for (const save of [fresh, engine.save()]) {
        const packed = await squeeze(save);
        expect(packed.length).toBeLessThan(oldSqueeze(save).length * 0.95);
        expect(same(await unsqueeze(packed), save)).toBe(true);
        expect(same(await unsqueeze(await squeeze(save, true)), save)).toBe(true);
        // A checkpoint packed before this still unpacks.
        expect(same(await unsqueeze(oldSqueeze(save)), save)).toBe(true);
      }
    }
  }, 120_000);
});

/** A world with something in every layer of the picture, a little different for each `n`. */
function picture(keyframes: Keyframes, n: number, ahead = false): WorldSnapshot {
  const layer = <T extends Uint8Array | Uint16Array | Float32Array>(into: T, f: (i: number) => number): T => {
    keyframes.land.forEach((c, i) => (into[c] = f(i)));
    return into;
  };
  // Much the same noise in every picture, as most of the world stays as it was, with a few cells that differ.
  const noise = (i: number, k: number) => Math.imul(i + 1, 2654435761 + 2 * k) >>> 23;
  const changed = (i: number) => i % 5000 === n;
  const byte = (k: number) => layer(new Uint8Array(CELLS), (i) => (changed(i) ? 200 : noise(i, k) & 255));
  const ids = (k: number) => layer(new Uint16Array(CELLS), (i) => (changed(i) ? 999 : noise(i, k)));
  return {
    year: -9000 + n * 400,
    cells: {
      population: layer(new Float32Array(CELLS), (i) => 1 + (changed(i) ? 950 : noise(i, 11))),
      polity: ids(1),
      culture: ids(2),
      faith: ids(3),
      farmed: byte(4),
      forest: byte(5),
      urban: byte(6),
      light: byte(7),
      wealth: byte(8),
      strife: byte(9),
      ...(ahead ? { flood: byte(10), advanced: byte(12) } : null),
    },
    polities: [],
    cities: [0, 1, 2, 3, 4].map((id) => ({ id, name: `town ${id}`, cell: keyframes.land[id], population: 1000 * n + id, kind: 'town', polity: 0, founded: -9500, capital: false, port: false, walled: false, ruined: false })),
    cultures: [],
    faiths: [],
    routes: [],
    stats: { population: n },
  } as unknown as WorldSnapshot;
}

describe('timeline pictures kept as steps', () => {
  /** What a picture holds, as the map is given it. */
  const shown = async (keyframes: Keyframes, frame: Keyframe) => {
    const world = await keyframes.decode(frame);
    return { year: world.year, cities: world.cities, hash: Object.values(world.cells).map((layer) => Bun.hash(layer as Uint8Array)) };
  };
  /** The same picture decoded from a whole frame of its own. */
  const alone = async (snapshot: WorldSnapshot) => {
    const keyframes = new Keyframes(earth);
    return shown(keyframes, (await keyframes.add(snapshot))!);
  };

  test('show just what a whole picture would, after loading too, and take less room', async () => {
    const keyframes = new Keyframes(earth);
    const worlds = [0, 1, 2, 3, 4, 5].map((n) => picture(keyframes, n));
    for (const world of worlds) await keyframes.add(world);
    expect(keyframes.frames.map((f) => f.from)).toEqual([undefined, -9000, -9000, -9000, undefined, -7400]);
    expect(keyframes.frames[1].bytes.length).toBeLessThan(keyframes.frames[0].bytes.length / 2);
    const again = new Keyframes(earth);
    again.frames = structuredClone(keyframes.frames);
    // Out of order, as dragging the timeline asks for them.
    for (const n of [5, 1, 4, 0, 3, 2]) expect(await shown(again, again.frames[n])).toEqual(await alone(worlds[n]));
    expect((await again.summary(again.frames[2])).cities).toEqual(worlds[2].cities);
  }, 60_000);

  test('are thinned once there are more than are kept, however small they are', async () => {
    const keyframes = new Keyframes(earth);
    keyframes.most = 10;
    for (let n = 0; n < 11; n++) await keyframes.add(picture(keyframes, n));
    expect(keyframes.bytes).toBeLessThan(keyframes.budget);
    expect(keyframes.frames.length).toBeLessThanOrEqual(10);
    expect(keyframes.frames.at(-1)!.year).toBe(-5000);
  }, 60_000);

  test('start afresh when a cell holds more than before', async () => {
    const keyframes = new Keyframes(earth);
    await keyframes.add(picture(keyframes, 0));
    const ahead = picture(keyframes, 1, true);
    await keyframes.add(ahead);
    await keyframes.add(picture(keyframes, 2, true));
    expect(keyframes.frames.map((f) => f.from)).toEqual([undefined, undefined, -8600]);
    expect(await shown(keyframes, keyframes.frames[2])).toEqual(await alone(picture(keyframes, 2, true)));
  }, 60_000);

  test('are thinned without losing what a step is taken from', async () => {
    const keyframes = new Keyframes(earth);
    for (let n = 0; n < 24; n++) await keyframes.add(picture(keyframes, n));
    const stands = () => keyframes.frames.every((f) => f.from === undefined || keyframes.frames.some((w) => w.year === f.from && w.from === undefined));
    for (let room = 0.8; room > 0.05; room -= 0.15) {
      const before = keyframes.frames.length;
      keyframes.budget = keyframes.bytes * 0.8;
      keyframes.thin();
      expect(stands()).toBe(true);
      expect(keyframes.frames[0].year).toBe(-9000);
      if (before > 8) expect(keyframes.frames.length).toBeLessThan(before);
    }
    for (const frame of keyframes.frames) expect((await shown(keyframes, frame)).hash).toEqual((await alone(picture(keyframes, (frame.year + 9000) / 400))).hash);
    // One thinned away while it was waiting to be shown still gives a picture.
    const gone: Keyframe = { year: -8000, bytes: new Uint8Array(), routes: '', from: -8123 };
    expect((await keyframes.decode(gone)).year).toBe(-9000);
  }, 60_000);
});

const until = async (what: () => unknown) => {
  const start = Date.now();
  while (!what()) {
    if (Date.now() - start > 30_000) throw new Error('Waited too long');
    await Bun.sleep(5);
  }
};

/** Runs on to a year and keeps a picture of it, whether or not one was due. */
async function runTo(session: Session, year: number) {
  await session.history.advanceTo(year);
  while (!(await session.keyframes.add(session.live))) await Bun.sleep(5);
}

/** A world of the real engine run a little way, with checkpoints and pictures. */
async function ran(vault: Vault) {
  const shell = shellOver(vault);
  const session = (await shell.begin('pack', 'real'))!;
  open.push(session);
  for (const year of [-9700, -9200, -8600, -8000]) await runTo(session, year);
  await until(() => session.checkpoints.list.length >= 3 && !session.checkpoints.busy);
  return { shell, session };
}

/** Goes back and branches, and says where the branch stands. */
async function rewind(shell: Shell, year: number) {
  shell.session!.scrub(year);
  const branch = (await branchFromHere(shell))!;
  open.push(branch);
  return branch.history.fingerprint();
}

describe('stored checkpoints', () => {
  test('leave memory once saved, and going back still works', async () => {
    const vault = memoryVault();
    const { shell, session } = await ran(vault);
    expect(await session.save(true)).toBe(true);
    expect(session.checkpoints.size.memory).toBe(0);
    expect(session.checkpoints.size.all).toBeGreaterThan(1e6);
    const straight = createEngine(earth, 'pack');
    straight.advanceTo(-8400);
    expect(await rewind(shell, -8400)).toEqual({ year: straight.year, hash: straight.hash() });
    // The branch shares those moments without having been handed their bytes.
    for (const ref of shell.session!.checkpoints.list) expect(await vault.blob(ref.blob)).not.toBeNull();
  }, 120_000);

  test('stay in memory while the vault refuses', async () => {
    const warn = console.warn;
    console.warn = () => {};
    const { shell, session } = await ran({ ...memoryVault(), save: async () => Promise.reject(new Error('refused')) });
    expect(await session.save(true)).toBe(false);
    // Nothing is made from a world that could not be saved first.
    session.scrub(-8400);
    expect(await branchFromHere(shell)).toBeNull();
    expect(shell.session).toBe(session);
    expect(shell.progress?.text).toContain('could not be saved first');
    console.warn = warn;
    expect(session.checkpoints.size.memory).toBeGreaterThan(1e6);
    expect(session.checkpoints.size.memory).toBe(session.checkpoints.size.all);
  }, 120_000);
});

describe('the database', () => {
  test('keeps the engine save packed, and writes again a picture made anew for a stored year', async () => {
    const database = fakeIndexedDB();
    removeDatabase = database.remove;
    const vault = databaseVault();
    const engine = createEngine(earth, 'pack');
    const history = engine.save();
    const frame = (from?: number): Keyframe => ({ year: -9000, bytes: new Uint8Array([from ? 2 : 1]), routes: '', ...(from ? { from } : null) });
    const world: SavedWorld = {
      meta: { id: 'one', seed: 'pack', year: engine.year, population: 1, states: 0, finished: false, savedAt: 1 },
      data: { id: 'one', history, register: '[]', series: { years: [], values: {} } as never, view: { lon: 0, lat: 0, scale: 1 }, layer: 'natural', sawToday: false },
      frames: [frame()],
      routes: new Map(),
      checkpoints: [],
    };
    await vault.save(world);
    const stored = database.stores.get('data')!.rows.values().next().value!.value as { history: Uint8Array };
    expect(stored.history.length).toBeLessThan(history.length / 2);
    expect(same((await vault.load('one'))!.data.history, history)).toBe(true);
    await vault.save({ ...world, frames: [frame(-9500)] });
    expect((await vault.load('one'))!.frames.map((f) => f.from)).toEqual([-9500]);
  }, 60_000);

  test('opens a world saved before any of this, and goes on from it', async () => {
    const database = fakeIndexedDB();
    removeDatabase = database.remove;
    // The world is made by today's code and then put into the shape it used to have.
    const { shell, session } = await ran(databaseVault());
    expect(await session.save(true)).toBe(true);
    const years = session.keyframes.frames.map((f) => f.year);
    const pictures = await Promise.all(session.keyframes.frames.map(async (f) => (await session.keyframes.decode(f)).cells.population.reduce((a, b) => a + b, 0)));
    const present = await session.history.fingerprint();
    const rows = (name: string) => [...database.stores.get(name)!.rows.values()];
    // The engine save as it is.
    const data = rows('data')[0].value as { history: Uint8Array };
    data.history = await unsqueeze(data.history);
    // Every picture whole, its lists plain JSON, and deflated.
    for (const row of rows('frames')) {
      const stored = row.value as Keyframe;
      const whole = await rawPicture(session.keyframes, stored);
      row.value = { year: stored.year, bytes: oldSqueeze(whole), routes: stored.routes };
    }
    // And the checkpoints deflated as they were.
    for (const row of rows('blobs')) row.value = oldSqueeze(await unsqueeze(row.value as Uint8Array));
    session.close();

    const again = (await shellOver(databaseVault()).resume(session.id))!;
    open.push(again);
    expect(await again.history.fingerprint()).toEqual(present);
    expect(again.keyframes.frames.map((f) => [f.year, f.from])).toEqual(years.map((y) => [y, undefined]));
    for (let i = 0; i < years.length; i++) expect((await again.keyframes.decode(again.keyframes.frames[i])).cells.population.reduce((a, b) => a + b, 0)).toBe(pictures[i]);

    // It runs on, keeps new pictures as steps from old ones, and is saved the new way.
    await runTo(again, -7400);
    expect(again.keyframes.frames[years.length].from).toBe(years.at(-1));
    expect(await again.save(true)).toBe(true);
    expect((rows('data')[0].value as { history: Uint8Array }).history[0]).not.toBe(0x48);

    // Going back from an old checkpoint gives the history it was.
    const straight = createEngine(earth, 'pack');
    straight.advanceTo(-9100);
    expect(await rewind(again.shell, -9100)).toEqual({ year: straight.year, hash: straight.hash() });
    expect(again.year).toBeGreaterThan(START_YEAR);
    expect(shell.session).toBe(session);
  }, 180_000);
});

/** The bytes of a stored picture as they were before steps and columns: whole, with the lists as plain JSON. */
async function rawPicture(keyframes: Keyframes, frame: Keyframe): Promise<Uint8Array> {
  const raw = await unsqueeze(frame.bytes);
  const cellsFrom = (bytes: Uint8Array) => 4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const cells = raw.slice(cellsFrom(raw));
  if (frame.from !== undefined) {
    const base = await unsqueeze(keyframes.frames.find((f) => f.year === frame.from)!.bytes);
    base.subarray(cellsFrom(base)).forEach((v, i) => (cells[i] += v));
  }
  const lists = new TextEncoder().encode(JSON.stringify(await keyframes.summary(frame)));
  const out = new Uint8Array(4 + lists.length + cells.length);
  new DataView(out.buffer).setUint32(0, lists.length, true);
  out.set(lists, 4);
  out.set(cells, 4 + lists.length);
  return out;
}
