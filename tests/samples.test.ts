/**
 * The statistics Compare reads: the worker takes them at the engine's own years, so the same
 * history has the same numbers in the same years however it was run, and taking them changes
 * nothing in it.
 */
import { expect, test } from 'bun:test';
import { Series, SERIES_KEYS } from '../src/app/series.ts';
import { readEarth } from '../src/earth/node.ts';
import { connect } from '../src/history/client.ts';
import { createEngine } from '../src/history/engine.ts';
import type { WorkerLike } from '../src/history/protocol.ts';
import type { Checkpoint, HistoryClient } from '../src/shared/world.ts';

const liveWorker = () => new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url).href) as unknown as WorkerLike;
const SEED = 'hearth';

/** A world and everything it has sampled, from its start. */
async function watched(saved?: Uint8Array): Promise<{ client: HistoryClient; series: Series; taken: Checkpoint[] }> {
  const client = await connect(liveWorker(), { seed: SEED, mode: 'wild', saved });
  const series = new Series();
  const taken: Checkpoint[] = [];
  client.samples!((sample) => series.put(sample.year, sample.stats));
  client.checkpoints((checkpoint) => taken.push(checkpoint));
  return { client, series, taken };
}

/** The sample of every key at a year. */
const at = (series: Series, year: number) => {
  const i = series.indexAt(year);
  return [series.years[i], ...SERIES_KEYS.map((key) => series.values[key][i])];
};

/** Every sample of one is, to the last digit, the other's of that year. */
function expectSame(some: Series, all: Series): void {
  expect(some.years.length).toBeGreaterThan(0);
  for (const year of some.years) expect(at(some, year)).toEqual(at(all, year));
}

test('the same history has the same numbers in the same years: flat out, in jumps, after a reload and in a branch', async () => {
  const fast = await watched();
  // Flat out, stopped wherever it happens to be.
  await new Promise<void>((done) => {
    const stop = fast.client.subscribe((update) => {
      if (update.status.year < -2500) return;
      stop();
      done();
    });
    fast.client.setPace('max');
  });
  fast.client.setPace('paused');
  const target = (await fast.client.fingerprint()).year + 40;
  await fast.client.advanceTo(target);
  const end = (await fast.client.fingerprint()).year;
  expect(fast.series.years.at(-1)).toBe(end);

  // In jumps of uneven length, saved and opened again halfway.
  const jumps = await watched();
  for (let year = -9990; year < -5000; year += 777) await jumps.client.advanceTo(year);
  const reloaded = await watched(await jumps.client.save());
  for (let year = -5000; year < end; year += 333) await reloaded.client.advanceTo(year);
  await reloaded.client.advanceTo(end);

  // A branch from a checkpoint.
  const from = fast.taken.filter((c) => c.year <= -4000).at(-1)!;
  const branch = await watched(from.bytes.slice());
  await branch.client.advanceTo(end);

  // One sample for every step of the engine, none missing.
  const engine = createEngine(readEarth(), SEED, undefined, 'wild');
  const years = [engine.year];
  while (engine.year < end) {
    engine.step();
    years.push(engine.year);
  }
  expect(fast.series.years).toEqual(years);
  expectSame(jumps.series, fast.series);
  expectSame(reloaded.series, fast.series);
  expectSame(branch.series, fast.series);
  expect(reloaded.series.years.at(-1)).toBe(end);
  expect(branch.series.years[0]).toBe(from.year);

  // The towns counted in a sample are the ones the picture of that moment has.
  expect(at(fast.series, end).at(-1)).toBe(fast.client.snapshot.cities.filter((c) => !c.ruined && c.population >= 1e6).length);

  // And the history is the one that nobody sampled.
  expect((await fast.client.fingerprint()).hash).toBe(engine.hash());

  // An act changes the numbers without a step: the sample of that year is the world with it done.
  const before = at(fast.series, end);
  const city = fast.client.snapshot.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
  const done = await fast.client.act({ kind: 'meteor', cell: city.cell, size: 'country' });
  expect(done.ok).toBe(true);
  expect(fast.series.years.length).toBe(years.length);
  expect(at(fast.series, end)[1]).toBeLessThan(before[1]);
  expect(at(fast.series, end)[1]).toBe(fast.client.snapshot.stats.population);

  for (const one of [fast, jumps, reloaded, branch]) one.client.dispose();
}, 300_000);
