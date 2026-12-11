/**
 * When a world is written to the vault, so that a reload loses little: when it is begun, after an
 * act, on a pause, and every few seconds while history runs.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { Session, Shell } from '../src/app/session.ts';
import { inPlace, type Codec } from '../src/app/squeeze.ts';
import { memoryVault, type SavedWorld, type Vault } from '../src/app/storage.ts';
import { readEarth } from '../src/earth/node.ts';
import { connect } from '../src/history/client.ts';
import { cellLat, cellLon } from '../src/shared/grid.ts';
import { START_YEAR, TODAY } from '../src/shared/time.ts';
import type { HistoryClient } from '../src/shared/world.ts';
import { createRegister } from '../src/street/index.ts';

const earth = readEarth();
// The real engine, run in a Bun worker behind the same client the page uses.
const createHistoryClient = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);

/** A vault that notes what it is given, and can be made to take its time or to refuse. */
function noting() {
  const inner = memoryVault();
  const writes: SavedWorld[] = [];
  const vault: Vault & { writes: SavedWorld[]; delay: number; refuse: boolean } = {
    ...inner,
    writes,
    delay: 0,
    refuse: false,
    save: async (world) => {
      writes.push(world);
      if (vault.delay) await Bun.sleep(vault.delay);
      if (vault.refuse) throw new Error('refused');
      await inner.save(world);
    },
  };
  return vault;
}

const open: Session[] = [];
afterEach(() => {
  for (const session of open.splice(0)) session.close();
});

const shellOver = (vault: Vault, codec?: Codec) => new Shell(earth, vault, { createHistoryClient, createRegister }, codec);

/** Packing that is still under way when the engine has answered a save. */
const slowPacking: Codec = { ...inPlace, squeeze: (bytes, quick) => Bun.sleep(500).then(() => inPlace.squeeze(bytes, quick)) };

const until = async (what: () => unknown) => {
  const start = Date.now();
  while (!what()) {
    if (Date.now() - start > 20_000) throw new Error('Waited too long');
    await Bun.sleep(5);
  }
};
const written = (session: Session, vault: ReturnType<typeof noting>, count: number) => until(() => vault.writes.length >= count && !session.saving);

/**
 * Leaves out the writes made by the clock, which come whenever a busy machine takes more than a few
 * seconds over the history, so that those counted are the ones asked for. The clock is tried further
 * down, with times of its own.
 */
const holdClock = (session: Session) => {
  session.autosaveIfDue = () => {};
};

async function begin(vault: ReturnType<typeof noting>, codec?: Codec) {
  const session = (await shellOver(vault, codec).begin('keep'))!;
  open.push(session);
  holdClock(session);
  await written(session, vault, 1);
  return session;
}

/** What a reload does: the page that was is gone, and another opens the world from the vault. */
async function reload(session: Session, vault: Vault) {
  session.close();
  const again = (await shellOver(vault).resume(session.id))!;
  open.push(again);
  return again;
}

describe('a world run by the engine', () => {
  test('is in the vault as soon as it is begun', async () => {
    const vault = noting();
    const session = await begin(vault);
    expect((await vault.list()).map((w) => [w.id, w.year])).toEqual([[session.id, START_YEAR]]);
    expect((await reload(session, vault)).status.year).toBe(START_YEAR);
  }, 60_000);

  test('keeps an act made just before a reload, and the moment before it', async () => {
    const vault = noting();
    const session = await begin(vault, slowPacking);
    await session.history.advanceTo(-9000);
    const cell = await session.history.somewhere(1);
    session.choose('meteor');
    session.aimAt({ cell, lon: cellLon(cell), lat: cellLat(cell), land: true });
    await session.doIt();
    expect(session.acts.length).toBe(1);
    await written(session, vault, 2);
    // The checkpoint taken for the act is part of that write, which leaves nothing for another.
    await session.save();
    expect(vault.writes.length).toBe(2);
    const again = await reload(session, vault);
    expect(again.acts.map((a) => a.step)).toEqual([session.acts[0].step]);
    expect(again.checkpoints.list.some((c) => c.step === session.acts[0].step)).toBe(true);
  }, 60_000);

  test('is written where it stands when paused', async () => {
    const vault = noting();
    const session = await begin(vault);
    session.setPace('max');
    await until(() => session.status.year > START_YEAR + 300);
    session.setPace('paused');
    await written(session, vault, 2);
    const { year } = await session.history.fingerprint();
    expect(vault.writes.length).toBe(2);
    expect((await reload(session, vault)).status.year).toBe(year);
  }, 60_000);

  test('is written once on the way out, however fast it was running', async () => {
    const vault = noting();
    const shell = shellOver(vault);
    const session = (await shell.begin('keep'))!;
    holdClock(session);
    await written(session, vault, 1);
    session.setPace('max');
    await until(() => session.status.year > START_YEAR + 300);
    await shell.leave();
    expect(vault.writes.length).toBe(2);
  }, 60_000);
});

describe('saving as history goes', () => {
  /** A session over a history that goes wherever the test says. */
  async function standing() {
    const real = await createHistoryClient({ seed: 'keep' });
    const base = real.snapshot;
    real.dispose();
    const vault = noting();
    let listener: Parameters<HistoryClient['subscribe']>[0] = () => {};
    const client: { -readonly [K in keyof HistoryClient]: HistoryClient[K] } = {
      seed: 'keep',
      status: { year: base.year, pace: 'paused', finished: false },
      snapshot: base,
      events: [],
      subscribe: (f) => ((listener = f), () => {}),
      setPace(pace) {
        client.status = { ...client.status, pace };
      },
      advanceTo: async () => {},
      act: async () => ({ ok: false, reason: 'not here' }),
      preview: async () => ({ reason: 'not here', where: '', people: 0, states: [], notes: [] }),
      teachable: async () => [],
      place: async () => {
        throw new Error('not here');
      },
      somewhere: async () => 0,
      save: async () => new Uint8Array(),
      fingerprint: async () => ({ year: client.status.year, hash: 0 }),
      checkpoints: () => () => {},
      dispose() {},
    };
    const register = createRegister('keep');
    const session = new Session(shellOver(vault), client, register, null);
    open.push(session);
    const move = (year: number, pace = client.status.pace) => {
      client.status = { year, pace, finished: year >= TODAY };
      client.snapshot = { ...base, year };
      listener({ status: client.status, snapshot: client.snapshot });
    };
    await session.save();
    return { session, vault, client, move, year: base.year };
  }

  /** Whether the autosave writes when it is looked at this many seconds after the last write. */
  const writesAfter = async (session: Session, vault: ReturnType<typeof noting>, seconds: number) => {
    const before = vault.writes.length;
    session.autosaveIfDue(performance.now() + seconds * 1000);
    await until(() => !session.saving);
    return vault.writes.length > before;
  };

  test('writes every few seconds while the date moves, and not at all while nothing changes', async () => {
    const { session, vault, move, year } = await standing();
    expect(await writesAfter(session, vault, 120)).toBe(false);
    move(year + 100, 'max');
    expect(await writesAfter(session, vault, 4)).toBe(false);
    expect(await writesAfter(session, vault, 6)).toBe(true);
  });

  test('waits longer after a save that took long', async () => {
    const { session, vault, move, year } = await standing();
    move(year + 100, 'max');
    vault.delay = 200;
    await session.save();
    vault.delay = 0;
    move(year + 200);
    expect(await writesAfter(session, vault, 6)).toBe(false);
    expect(await writesAfter(session, vault, 41)).toBe(true);
  });

  test('does not try again at once after a refusal', async () => {
    const { session, vault, move, year } = await standing();
    const warn = console.warn;
    console.warn = () => {};
    move(year + 100, 'max');
    vault.refuse = true;
    expect(await session.save()).toBe(false);
    console.warn = warn;
    vault.refuse = false;
    expect(await writesAfter(session, vault, 1)).toBe(false);
    expect(await writesAfter(session, vault, 41)).toBe(true);
  });

  test('is written when history stops by itself', async () => {
    const { session, vault, move, year } = await standing();
    session.setPace('watch');
    move(year + 100);
    move(year + 200, 'paused');
    await written(session, vault, 2);
    expect(vault.writes.at(-1)!.meta.year).toBe(year + 200);
  });

  test('writes a change made while a save was under way, and all who asked meanwhile share one write', async () => {
    const { session, vault } = await standing();
    vault.delay = 50;
    const first = session.save(true);
    const rest = [session.save(true), session.save(true), session.save(true)];
    expect(await Promise.all([first, ...rest])).toEqual([true, true, true, true]);
    expect(vault.writes.length).toBe(3);
  });

  test('does not take a save asked for outright as done when it was refused', async () => {
    const { session, vault } = await standing();
    const warn = console.warn;
    console.warn = () => {};
    vault.refuse = true;
    expect(await session.save(true)).toBe(false);
    console.warn = warn;
    vault.refuse = false;
    expect(await writesAfter(session, vault, 41)).toBe(true);
    expect(await writesAfter(session, vault, 120)).toBe(false);
  });

  test('writes after a blessing or a curse', async () => {
    const { session, vault } = await standing();
    session.near.lay = async () => ({ ok: true }) as Awaited<ReturnType<Session['near']['lay']>>;
    await session.lay({} as Parameters<Session['lay']>[0], 'long-life');
    await written(session, vault, 2);
    expect(vault.writes.length).toBe(2);
  });
});
