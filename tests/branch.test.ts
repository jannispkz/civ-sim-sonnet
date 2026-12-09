/**
 * What rewind and branch keep and say: checkpoint records in the vault, how worlds and their
 * branches are listed, and the words of a comparison.
 */
import { describe, expect, test } from 'bun:test';
import { branchYears, inFamilies, worldTitle } from '../src/app/branches.ts';
import { Checkpoints } from '../src/app/checkpoints.ts';
import { actsIn, compare, commonYear, roughly, seriesAt, verdict, type Side } from '../src/app/compare.ts';
import type { Codec } from '../src/app/squeeze.ts';
import { Series, SERIES_KEYS, sampledAs, withSampleOf } from '../src/app/series.ts';
import { memoryVault, type CheckpointRef, type SavedWorld, type WorldMeta } from '../src/app/storage.ts';
import { TECHS } from '../src/history/techs.ts';
import { nextCheckpoint } from '../src/history/checkpoints.ts';
import { START_YEAR, TODAY } from '../src/shared/time.ts';
import { TECHNIQUES, type ActRecord } from '../src/shared/world.ts';

const ref = (blob: string, year: number): CheckpointRef => ({ blob, year, step: year, size: 3, bytes: new Uint8Array([year & 255, 1, 2]) });

const saved = (id: string, savedAt: number, checkpoints?: CheckpointRef[], parent?: { id: string; year: number }): SavedWorld => ({
  meta: { id, seed: 'test', year: -3000, population: 1e6, states: 4, finished: false, savedAt, ...(parent ? { parent } : {}) },
  data: { id, history: new Uint8Array([1, 2, 3]), register: '[]', series: new Series().data, view: { lon: 10, lat: 20, scale: 4 }, layer: 'faith', sawToday: false },
  frames: [],
  routes: new Map(),
  checkpoints,
});

describe('checkpoint spacing', () => {
  test('is finer where the world changes faster, and always moves forward', () => {
    expect(nextCheckpoint(START_YEAR)).toBeGreaterThan(START_YEAR);
    let year = START_YEAR;
    let count = 0;
    let last = 0;
    while (year < TODAY) {
      const next = nextCheckpoint(year);
      expect(next).toBeGreaterThan(year);
      if (year < -4000) last = Math.max(last, next - year);
      year = next;
      count++;
    }
    expect(count).toBeGreaterThan(20);
    expect(count).toBeLessThan(80);
    expect(nextCheckpoint(1900) - 1900).toBeLessThanOrEqual(40);
    expect(last).toBeGreaterThan(nextCheckpoint(1900) - 1900);
  });
});

describe('checkpoint records in the vault', () => {
  test('are stored with a world and come back without their bytes', async () => {
    const vault = memoryVault();
    await vault.save(saved('one', 1, [ref('a', 10), ref('b', 20)]));
    const loaded = await vault.load('one');
    expect(loaded?.checkpoints?.map((c) => [c.blob, c.year])).toEqual([['a', 10], ['b', 20]]);
    expect(loaded?.checkpoints?.every((c) => c.bytes === undefined)).toBe(true);
    expect([...(await vault.blob('a'))!]).toEqual([10, 1, 2]);
  });

  test('are left alone by a save that does not mention them', async () => {
    const vault = memoryVault();
    await vault.save(saved('one', 1, [ref('a', 10)]));
    await vault.save(saved('one', 2));
    expect((await vault.load('one'))?.checkpoints?.length).toBe(1);
    expect(await vault.blob('a')).not.toBeNull();
  });

  test('a branch shares its parent past, and each outlives the other', async () => {
    const vault = memoryVault();
    await vault.save(saved('parent', 1, [ref('a', 10), ref('b', 20), ref('c', 30)]));
    await vault.save(saved('branch', 2, [ref('a', 10), ref('b', 20), ref('d', 25)], { id: 'parent', year: 22 }));

    // Deleting the parent keeps the branch whole.
    await vault.remove('parent');
    expect(await vault.load('parent')).toBeNull();
    const branch = await vault.load('branch');
    expect(branch?.meta.parent).toEqual({ id: 'parent', year: 22 });
    expect(branch?.checkpoints?.map((c) => c.blob)).toEqual(['a', 'b', 'd']);
    for (const id of ['a', 'b', 'd']) expect(await vault.blob(id)).not.toBeNull();
    // What only the parent held is gone.
    expect(await vault.blob('c')).toBeNull();

    // And the other way round: deleting a branch leaves the parent as it was.
    await vault.save(saved('parent', 3, [ref('a', 10), ref('b', 20), ref('c', 30)]));
    await vault.remove('branch');
    expect((await vault.load('parent'))?.checkpoints?.map((c) => c.blob)).toEqual(['a', 'b', 'c']);
    expect(await vault.blob('d')).toBeNull();
    expect(await vault.blob('c')).not.toBeNull();
  });

  test('a save that drops checkpoints frees the ones nothing else holds', async () => {
    const vault = memoryVault();
    await vault.save(saved('one', 1, [ref('a', 10), ref('b', 20)]));
    await vault.save(saved('one', 2, [ref('b', 20)]));
    expect(await vault.blob('a')).toBeNull();
    expect(await vault.blob('b')).not.toBeNull();
  });
});

describe('the page store of checkpoints', () => {
  const plain = { squeeze: async (bytes: Uint8Array) => bytes, unsqueeze: async (bytes: Uint8Array) => bytes } as Codec;

  test('answers with the latest one at or before a year, and cuts after one', async () => {
    const store = new Checkpoints(plain);
    for (const year of [-9999, -9000, -8000, -5000]) store.add({ year, step: year + 10000, bytes: new Uint8Array(100).fill(7) });
    await store.settled();
    expect(store.at(-8500)?.year).toBe(-9000);
    expect(store.at(-9999)?.year).toBe(-9999);
    expect(store.upTo(-8000).map((c) => c.year)).toEqual([-9999, -9000, -8000]);
    store.cutAfter(-8000);
    expect(store.list.map((c) => c.year)).toEqual([-9999, -9000, -8000]);
  });

  test('trims the oldest quarter but always keeps the start', async () => {
    const store = new Checkpoints(plain);
    for (let i = 0; i < 8; i++) store.add({ year: -9999 + i * 100, step: i, bytes: new Uint8Array(100).fill(i) });
    await store.settled();
    const before = store.list.length;
    store.trim();
    expect(store.list.length).toBeLessThan(before);
    expect(store.list[0].year).toBe(-9999);
    expect(store.trimmed).toBe(true);
  });
});

describe('listing a world with its branches', () => {
  const meta = (id: string, savedAt: number, parent?: WorldMeta['parent']): WorldMeta => ({ id, seed: 'hearth', year: 1000, population: 1, states: 1, finished: false, savedAt, ...(parent ? { parent } : {}) });

  test('puts each branch under its parent, deepest last', () => {
    const worlds = [meta('a', 10), meta('a2', 50, { id: 'a', year: 900 }), meta('a1', 40, { id: 'a', year: 300 }), meta('a1x', 45, { id: 'a1', year: 400 }), meta('b', 20)];
    expect(inFamilies(worlds).map((f) => [f.world.id, f.depth])).toEqual([
      ['a', 0],
      ['a1', 1],
      ['a1x', 2],
      ['a2', 1],
      ['b', 0],
    ]);
  });

  test('lets a branch stand alone when its original has been deleted', () => {
    const worlds = [meta('x', 5, { id: 'gone', year: 100 }), meta('y', 3)];
    expect(inFamilies(worlds).map((f) => [f.world.id, f.depth])).toEqual([
      ['x', 0],
      ['y', 0],
    ]);
  });

  test('names a branch by the year it was made at', () => {
    expect(worldTitle(meta('a', 1))).toBe('hearth');
    expect(worldTitle(meta('a', 1, { id: 'p', year: 1348 }))).toBe('hearth, branch from 1348');
  });

  test('tells a branch of a branch from the world that was first', () => {
    expect(worldTitle(meta('a', 1, { id: 'p', year: 1500, line: [1348] }))).toBe('hearth, branch from 1348, then 1500');
    // A branch made before the line was kept is told by the worlds it came from, while they are there.
    const old = [meta('a', 1), meta('b', 2, { id: 'a', year: 1348 }), meta('c', 3, { id: 'b', year: 1500 })];
    expect(worldTitle(old[2], old)).toBe('hearth, branch from 1348, then 1500');
    expect(worldTitle(old[2])).toBe('hearth, branch from 1500');
    expect(branchYears(old[0].parent, old)).toEqual([]);
    // One made since, from such a branch, keeps the line even when the worlds above are deleted.
    expect(worldTitle(meta('d', 4, { id: 'c', year: 1600, line: branchYears(old[2].parent, old) }))).toBe('hearth, branch from 1348, then 1500, then 1600');
  });
});

describe('comparing two worlds', () => {
  const sampled = (people: (year: number) => number, from: number, to: number, step: number, states: (year: number) => number = () => 10) => {
    const series = new Series();
    for (let year = from; year <= to; year += step) series.put(year, { population: people(year), urbanShare: 0.1, lifeExpectancy: 30, literacy: 0.1, incomePerHead: 800, states: states(year), largestStateKm2: 1e6, farmingOrigins: 2, internetShare: 0, warming: 0 });
    return series.data;
  };
  const side = (name: string, present: number, people: (y: number) => number, techFirst: (number | null)[] = [], states?: (y: number) => number): Side => ({
    name,
    present,
    series: sampled(people, 0, present, 50, states),
    techFirst: TECHNIQUES.map((_, i) => techFirst[i] ?? null),
    millionCities: async () => ({ count: 0, year: present }),
  });
  const major = TECHS.find((t) => t.importance === 3)!.index;

  test('reads a statistic between two samples', () => {
    const data = sampled((y) => y * 1000, 0, 100, 50);
    expect(seriesAt(data, 'population', 25)).toBe(25_000);
    expect(seriesAt(data, 'population', -10)).toBe(0);
    expect(seriesAt(data, 'population', 500)).toBe(100_000);
    expect(SERIES_KEYS.length).toBeGreaterThan(5);
  });

  test('gives the original the sample taken where the branch left it', () => {
    const original = sampled(() => 100, 0, 200, 100);
    const branch = sampled(() => 700, 130, 130, 1);
    const both = withSampleOf(original, branch, 130);
    expect(both.years).toEqual([0, 100, 130, 200]);
    expect(seriesAt(both, 'population', 130)).toBe(700);
    expect(both.values.states.length).toBe(4);
    // Nothing is put over a sample it has, or made up where the other has none.
    expect(withSampleOf(both, branch, 130)).toBe(both);
    expect(withSampleOf(original, branch, 150)).toBe(original);
  });

  test('reads an original saved with the old samples as it reads the branch, where the two are the same', async () => {
    // States that come and go every few years: the old samples, years apart, miss what the new ones see.
    const states = (y: number) => 200 + (y % 7) * 9;
    const old: Side = { ...side('original', 495, () => 5e6), series: sampled(() => 5e6, 3, 495, 12, states) };
    const stepped: Side = { ...side('branch', 600, () => 5e6), series: sampled(() => 5e6, 0, 600, 1, states) };
    for (const year of [100, 251, 380, 495]) {
      const c = await compare(old, stepped, year);
      expect(c.states[1]).toBe(c.states[0]);
      expect((await compare(stepped, old, year)).states[0]).toBe(c.states[1]);
    }
    // A branch that has not got as far as the original's next sample is read where it stands, as it is.
    const behind: Side = { ...stepped, present: 250, series: sampled(() => 5e6, 0, 250, 1, states) };
    expect((await compare(old, behind, 250)).states[1]).toBe(states(250));
    // Two old series with years of their own are each read from their own samples, as before.
    const other = sampled(() => 5e6, 8, 495, 12, states);
    expect(sampledAs(other, old.series)).toBe(other);
  });

  test('counts the great towns from the samples, and from a picture where a world was saved without the count', async () => {
    const counted = new Series();
    for (let year = 0; year <= 100; year++) counted.put(year, { population: 5e6, urbanShare: 0.1, lifeExpectancy: 30, literacy: 0.1, incomePerHead: 800, states: 10, largestStateKm2: 1e6, farmingOrigins: 2, internetShare: 0, warming: 0, millionCities: year });
    const old = side('original', 100, () => 5e6);
    const before = JSON.parse(JSON.stringify(old.series));
    delete before.values.millionCities;
    // Saved before the count was kept: it loads, and reads as not a number.
    const loaded = new Series(before).data;
    expect(loaded.values.millionCities.length).toBe(loaded.years.length);
    const pictured: Side = { ...old, series: loaded, millionCities: async () => ({ count: 7, year: 90 }) };
    const c = await compare(pictured, { ...side('branch', 100, () => 5e6), series: counted.data }, 100);
    expect(c.cities).toEqual({ original: { count: 7, year: 90 }, branch: { count: 100, year: 100 } });
  });

  test('compares at the latest year both have reached', async () => {
    const a = side('original', 700, (y) => 1e6 + y);
    const b = side('branch', 400, (y) => 1e6 + y);
    expect(commonYear(a, b)).toBe(400);
    const c = await compare(a, b, 400);
    expect(c.people[0]).toBe(c.people[1]);
  });

  test('says that two worlds still alike are the same', async () => {
    const a = side('original', 500, (y) => 5e6 + y * 1000);
    const c = await compare(a, side('branch', 500, (y) => 5e6 + y * 1000), 500);
    expect(verdict(c)).toContain('still the same');
  });

  test('says who has more people, in a few words', async () => {
    const c = await compare(side('o', 500, () => 100e6), side('b', 500, () => 140e6), 500);
    expect(verdict(c)).toBe('The branch has 40 million more people in 500 CE.');
    const d = await compare(side('o', 500, () => 100e6), side('b', 500, () => 60e6), 500);
    expect(verdict(d)).toBe('The branch has 40 million fewer people in 500 CE.');
  });

  test('does not call a few states more or fewer a difference', async () => {
    // Samples of two alike worlds are taken at different moments, so the state counts they read can differ by a few, even by a fraction.
    const a = side('original', 500, () => 5e6, [], () => 40);
    const noisy = await compare(a, side('branch', 500, () => 5e6, [], () => 44.846153), 500);
    expect(verdict(noisy)).toBe('The two worlds are still the same in 500 CE.');
    expect(verdict(noisy)).not.toContain('states');
  });

  test('says which world has far more or fewer states', async () => {
    const more = await compare(side('o', 500, () => 5e6, [], () => 30), side('b', 500, () => 5e6, [], () => 42), 500);
    expect(verdict(more)).toBe('The branch has 12 more states in 500 CE.');
    const fewer = await compare(side('o', 500, () => 5e6, [], () => 30), side('b', 500, () => 5e6, [], () => 12.4), 500);
    expect(verdict(fewer)).toBe('The branch has 18 fewer states in 500 CE.');
  });

  test('says when one has a great technique the other lacks', async () => {
    const c = await compare(side('o', 500, () => 100e6, []), side('b', 500, () => 101e6, Object.assign([], { [major]: 200 })), 500);
    expect(c.lacks.map((r) => r.index)).toEqual([major]);
    expect(verdict(c)).toContain('The branch has');
    expect(verdict(c)).toContain('still lacks it');
  });

  const record = (step: number, year: number, title: string): ActRecord => ({ act: { kind: 'meteor', cell: step, size: 'city' }, year, step, title, result: 'x', event: step });

  test('names what the user did in each world, and when only one world had it', async () => {
    const meteor = record(100, 300, 'A falling mountain on Fichurshik');
    const a = { ...side('original', 500, () => 100e6), acts: [meteor] };
    const b = { ...side('branch', 500, () => 60e6), acts: [] };
    const c = await compare(a, b, 500);
    expect(c.acts.map((l) => l.length)).toEqual([1, 0]);
    expect(actsIn(c.acts[0])).toBe('one: a falling mountain on Fichurshik');
    expect(actsIn(c.acts[1])).toBe('none');
    expect(verdict(c)).toBe('Only the original had a falling mountain on Fichurshik (300 CE), and in 500 CE the branch has 40 million fewer people.');
    // The same act in both is no difference between them, and an act after the year compared is not yet done.
    const shared = await compare({ ...a, acts: [meteor] }, { ...b, acts: [meteor] }, 500);
    expect(verdict(shared)).toContain('The branch has 40 million fewer people');
    const later = await compare({ ...a, acts: [record(900, 700, 'An earthquake')] }, b, 500);
    expect(later.acts[0]).toEqual([]);
    // A second act is counted, with the first named.
    expect(actsIn([meteor, record(200, 400, 'An earthquake at Weto')])).toBe('2, the first a falling mountain on Fichurshik');
  });

  test('says an act is not what set two close worlds apart', async () => {
    const meteor = record(100, 300, 'A smaller meteor');
    const c = await compare({ ...side('o', 500, () => 100e6), acts: [meteor] }, side('b', 500, () => 100e6), 500);
    expect(verdict(c)).toBe('Only the original had a smaller meteor (300 CE), but in 500 CE the two worlds are still close.');
  });

  test('does not call two worlds close that differ in more than people', async () => {
    const meteor = record(100, 300, 'A smaller meteor');
    const c = await compare({ ...side('o', 500, () => 100e6), acts: [meteor] }, side('b', 500, () => 100e6), 500);
    expect(verdict({ ...c, states: [205, 143] })).toBe('Only the original had a smaller meteor (300 CE). The branch has 62 fewer states in 500 CE.');
    const printing = TECHNIQUES.indexOf('printing');
    expect(verdict({ ...c, lacks: [{ index: printing, name: 'Printing', original: 400, branch: null }] })).toBe('Only the original had a smaller meteor (300 CE). The original has printing by 400 CE and the branch still lacks it in 500 CE.');
  });

  test('words gifts and meddling from their own titles, keeping the names of states', async () => {
    const merge: ActRecord = { act: { kind: 'merge', cell: 1, other: 2 }, year: 300, step: 100, title: 'Riru joined to Reda', result: 'x', event: 1 };
    const teach: ActRecord = { act: { kind: 'teach', cell: 1, tech: 'printing' }, year: 300, step: 100, title: 'Printing given to Divul', result: 'x', event: 1 };
    const war: ActRecord = { act: { kind: 'war', cell: 1, other: 2 }, year: 300, step: 100, title: 'Reda set against Kagon', result: 'x', event: 1 };
    expect(actsIn([merge])).toBe('one: Riru joined to Reda');
    expect(actsIn([teach, war])).toBe('2, the first printing given to Divul');
    const c = await compare({ ...side('o', 500, () => 100e6), acts: [teach] }, { ...side('b', 500, () => 100e6), acts: [teach, war] }, 500);
    expect(verdict(c)).toBe('Only the branch had Reda set against Kagon (300 CE), but in 500 CE the two worlds are still close.');
    // The same two-state act aimed at other places is not the same act.
    const elsewhere = await compare({ ...side('o', 500, () => 100e6), acts: [war] }, { ...side('b', 500, () => 100e6), acts: [{ ...war, act: { kind: 'war', cell: 1, other: 3 } }] }, 500);
    expect(verdict(elsewhere)).toContain('Only the original had Reda set against Kagon');
  });

  test('words fates by what was done to whom, and says a fate on one person changed one life', async () => {
    const person = { origin: 1, line: 2, generation: 3, member: 0 };
    const bless: ActRecord = { act: { kind: 'fate', cell: 1, person, fate: 'long-life', name: 'Diro Thave', place: 'Divul' }, year: 1200, step: 100, title: 'Diro Thave blessed with a long life', result: 'x', event: 1 };
    const curse: ActRecord = { act: { kind: 'fate', cell: 1, person, fate: 'early-death', name: 'Thothen', place: '', notable: 7 }, year: 1201, step: 101, title: 'Thothen cursed with an early death', result: 'x', event: 2 };
    expect(actsIn([bless])).toBe('one: a long life given to Diro Thave');
    expect(actsIn([curse, bless])).toBe('2, the first an early death laid on Thothen');
    const close = await compare({ ...side('o', 1300, () => 100e6), acts: [bless] }, side('b', 1300, () => 100e6), 1300);
    expect(verdict(close)).toBe('Only the original had a long life given to Diro Thave (1200). That changed one life; in 1300 the two worlds are otherwise close.');
    // A notable's fate is part of history, and is said like any other act.
    const ruler = await compare(side('o', 1300, () => 100e6), { ...side('b', 1300, () => 100e6), acts: [curse] }, 1300);
    expect(verdict(ruler)).toBe('Only the branch had an early death laid on Thothen (1201), but in 1300 the two worlds are still close.');
  });

  test('says how many other acts differ, when more than one does', async () => {
    const meteor = record(100, 300, 'A smaller meteor');
    const quake = record(120, 320, 'An earthquake at Weto');
    const plague = record(140, 340, 'A plague at Reda');
    const original = { ...side('o', 500, () => 100e6), acts: [meteor, plague] };
    const two = await compare(original, { ...side('b', 500, () => 60e6), acts: [quake] }, 500);
    expect(verdict(two)).toBe('Only the original had a smaller meteor (300 CE), and two other acts differ too. In 500 CE the branch has 40 million fewer people.');
    const one = await compare(original, side('b', 500, () => 100e6), 500);
    expect(verdict(one)).toBe('Only the original had a smaller meteor (300 CE), and one other act differs too. In 500 CE the two worlds are still close.');
    expect(verdict({ ...one, states: [205, 143] })).toBe('Only the original had a smaller meteor (300 CE), and one other act differs too. The branch has 62 fewer states in 500 CE.');
    // An act both did is not counted among those that differ.
    const shared = await compare(original, { ...side('b', 500, () => 100e6), acts: [meteor] }, 500);
    expect(verdict(shared)).toBe('Only the original had a plague at Reda (340 CE), but in 500 CE the two worlds are still close.');
    const many = await compare({ ...side('o', 500, () => 100e6), acts: Array.from({ length: 13 }, (_, i) => record(100 + i, 300 + i, 'A smaller meteor')) }, side('b', 500, () => 100e6), 500);
    expect(verdict(many)).toContain('and 12 other acts differ too.');
  });

  test('puts numbers in words', () => {
    expect(roughly(2e9)).toBe('two billion');
    expect(roughly(1.4e9)).toBe('1.4 billion');
    expect(roughly(40e6)).toBe('40 million');
    expect(roughly(300_000)).toBe('300,000');
  });
});
