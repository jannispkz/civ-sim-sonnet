import { describe, expect, test } from 'bun:test';
import { ago, area, coordinates, count, list, money, percent, short } from '../src/app/format.ts';
import { Keyframes } from '../src/app/keyframes.ts';
import { cardSide, type CardSide } from '../src/app/powers.ts';
import { Series } from '../src/app/series.ts';
import { squeeze, unsqueeze } from '../src/app/squeeze.ts';
import { memoryVault, type SavedWorld } from '../src/app/storage.ts';
import { positionOf, secondsAt, ticks, yearAtPosition, yearAtSeconds } from '../src/app/timeline.ts';
import { readEarth } from '../src/earth/node.ts';
import { CELLS, cellAt } from '../src/shared/grid.ts';
import { START_YEAR, TODAY, ageOf } from '../src/shared/time.ts';
import type { Route, WorldSnapshot, WorldStats } from '../src/shared/world.ts';

const earth = readEarth();

const stats = (population: number): WorldStats => ({ population, urbanShare: 0.1, lifeExpectancy: 30, literacy: 0.05, incomePerHead: 600, states: 3, largestStateKm2: 4e5, farmingOrigins: 2, internetShare: 0, warming: 0 });

/** A small made-up world: people, a state and worked land round a few places. */
function world(year: number, routes: Route[] = []): WorldSnapshot {
  const cells = {
    population: new Float32Array(CELLS),
    polity: new Uint16Array(CELLS),
    culture: new Uint16Array(CELLS),
    faith: new Uint16Array(CELLS),
    farmed: new Uint8Array(CELLS),
    forest: new Uint8Array(CELLS),
    urban: new Uint8Array(CELLS),
    light: new Uint8Array(CELLS),
    wealth: new Uint8Array(CELLS),
    strife: new Uint8Array(CELLS),
  };
  const places: [number, number, number][] = [
    [31.2, 30.0, 400000],
    [44.4, 33.3, 90000],
    [116.4, 39.9, 1200],
    [-99.1, 19.4, 80],
  ];
  places.forEach(([lon, lat, people], i) => {
    const c = cellAt(lon, lat);
    cells.population[c] = people;
    cells.polity[c] = 300 + i;
    cells.culture[c] = 7 + i;
    cells.faith[c] = 2;
    cells.farmed[c] = 200;
    cells.forest[c] = 31;
    cells.urban[c] = 90 + i;
    cells.light[c] = 5;
    cells.wealth[c] = 77;
    cells.strife[c] = i;
  });
  const total = places.reduce((sum, p) => sum + p[2], 0);
  return { year, cells, polities: [], cities: [], cultures: [], faiths: [], routes, stats: stats(total) };
}

const road = (lon: number): Route => ({ kind: 'road', weight: 0.5, points: [lon, 30, lon + 2, 31.5] });

describe('the timeline', () => {
  test('gives every age the room it takes to watch', () => {
    expect(secondsAt(START_YEAR)).toBe(0);
    const whole = secondsAt(TODAY);
    expect(whole).toBeGreaterThan(30 * 60);
    expect(whole).toBeLessThan(50 * 60);
    // The last two centuries take more of the line than a thousand years of early farming.
    expect(positionOf(TODAY, TODAY) - positionOf(1800, TODAY)).toBeGreaterThan(positionOf(-6000, TODAY) - positionOf(-7000, TODAY));
  });

  test('turns years into places on the line and back', () => {
    for (const year of [-9999, -7000, -3999, -500, 1, 1066, 1500, 1789, 1914, 1969, 2026]) {
      expect(yearAtSeconds(secondsAt(year))).toBeCloseTo(year, 6);
      expect(yearAtPosition(positionOf(year, TODAY), TODAY)).toBeCloseTo(year, 5);
    }
    expect(positionOf(-20000, TODAY)).toBe(0);
    expect(positionOf(3000, TODAY)).toBe(1);
    let last = -1;
    for (let year = START_YEAR; year <= TODAY; year += 37) {
      const at = positionOf(year, TODAY);
      expect(at).toBeGreaterThan(last);
      last = at;
    }
  });

  test('marks round years that do not crowd each other', () => {
    const wide = ticks(TODAY, 0.05);
    const narrow = ticks(TODAY, 0.12);
    expect(wide.length).toBeGreaterThan(narrow.length);
    expect(narrow.length).toBeGreaterThan(3);
    for (let i = 1; i < narrow.length; i++) expect(positionOf(narrow[i], TODAY) - positionOf(narrow[i - 1], TODAY)).toBeGreaterThanOrEqual(0.12);
    // 8000 BCE is the astronomical year -7999, so that its label reads as a round number.
    expect(wide).toContain(-7999);
  });

  test('names the age a year falls in', () => {
    expect(ageOf(-9000)).toBe('After the ice');
    expect(ageOf(-2500)).toBe('The first cities');
    expect(ageOf(1600)).toBe('The age of sail');
    expect(ageOf(1850)).toBe('The age of steam');
    expect(ageOf(2020).length).toBeGreaterThan(3);
  });
});

describe('the timeline past today', () => {
  test('gives the future room of its own and still turns places back into years', () => {
    for (const end of [TODAY + 5, 2100, 2500]) {
      let last = -1;
      for (const year of [-9999, 1, 1969, TODAY, TODAY + 3, end]) {
        const at = positionOf(year, end);
        expect(at).toBeGreaterThan(last);
        expect(yearAtPosition(at, end)).toBeCloseTo(year, 4);
        last = at;
      }
      expect(positionOf(end, end)).toBe(1);
    }
    expect(1 - positionOf(TODAY, 2100)).toBeGreaterThan(0.15);
    expect(ticks(2500, 0.04)).toContain(2200);
    expect(ageOf(2200, 'The linked age')).toBe('The linked age');
    expect(ageOf(1850, 'The linked age')).toBe('The age of steam');
  });

  test('keeps pictures often, with the drowned coasts in them', async () => {
    const keyframes = new Keyframes(earth);
    const later = world(2100);
    const land = keyframes.land;
    later.cells.flood = new Uint8Array(CELLS);
    later.cells.advanced = new Uint8Array(CELLS);
    for (let i = 0; i < land.length; i += 97) {
      later.cells.flood[land[i]] = i % 256;
      later.cells.advanced[land[i]] = 255 - (i % 256);
    }
    later.future = { age: 'The rising seas', seaRise: 1.2, displaced: 5e6, orbit: 100, moon: 50, mars: 0 };
    const frame = await keyframes.add(later);
    expect(keyframes.due(2104)).toBe(false);
    expect(keyframes.due(2108)).toBe(true);
    const back = await keyframes.decode(frame!);
    expect(back.cells.flood).toEqual(later.cells.flood);
    expect(back.cells.advanced).toEqual(later.cells.advanced);
    expect(back.future).toEqual(later.future);
  });
});

describe('statistics over time', () => {
  test('keep one sample a year, in the order of the years', () => {
    const series = new Series();
    for (let year = -9999; year < -8999; year += 5) series.put(year, stats(year + 20000));
    expect(series.years.length).toBe(200);
    expect(series.values.population.length).toBe(200);
    const i = series.indexAt(-9500);
    expect(series.years[i]).toBeLessThanOrEqual(-9500);
    expect(series.years[i + 1]).toBeGreaterThan(-9500);
    expect(series.indexAt(-20000)).toBe(0);
    expect(series.indexAt(5000)).toBe(199);
    // A year sampled again gives way (an act changes the world without a step), and one between two goes there.
    series.put(-9499, stats(7));
    series.put(-9497, stats(8));
    expect(series.years.length).toBe(201);
    expect(series.values.population[series.indexAt(-9499)]).toBe(7);
    expect(series.values.population[series.indexAt(-9497)]).toBe(8);
    expect([...series.years].sort((a, b) => a - b)).toEqual(series.years);
    series.cutAfter(-9497);
    expect(series.years.at(-1)).toBe(-9497);
    expect(series.values.warming.length).toBe(series.years.length);
  });

  test('carry on from saved data, without writing into it', () => {
    const first = new Series();
    first.put(-9999, stats(1));
    first.put(-9000, stats(2));
    const saved = first.copy();
    const again = new Series(saved);
    again.put(-8000, stats(4));
    expect(again.values.population).toEqual([1, 2, 4]);
    expect(saved.years).toEqual([-9999, -9000]);
    expect(first.years).toEqual([-9999, -9000]);
  });
});

describe('where the confirm card stands', () => {
  const covers = (side: CardSide, x: number, view: number, card: number, chronicle: boolean) => {
    const left = side === 'right' ? view - 14 - card : side === 'beside' && chronicle ? 364 : 14;
    return x > left - 20 && x < left + card + 20;
  };

  test('is off the chosen spot, wherever that is in the window', () => {
    for (const [view, card] of [[1280, 440], [900, 406], [820, 366]]) {
      for (const chronicle of [false, true]) {
        // The chronicle itself covers the map up to 350, so no spot is chosen there.
        for (let x = chronicle ? 356 : 0; x <= view; x += 4) expect(covers(cardSide('right', [x], view, card, chronicle), x, view, card, chronicle)).toBe(false);
      }
    }
  });

  test('stays where it is while that is clear, and beside the chronicle rather than over it', () => {
    expect(cardSide('left', [900], 1280, 440, false)).toBe('left');
    expect(cardSide('right', [300], 1280, 440, false)).toBe('right');
    expect(cardSide('right', [1000], 1280, 440, true)).toBe('beside');
    expect(cardSide('right', [700], 900, 406, true)).toBe('left');
    // With no spot, as for the sea, it stands at the right.
    expect(cardSide('left', [], 1280, 440, false)).toBe('right');
    // Two spots that no side clears: the side that lies on the fewer of them.
    expect(cardSide('right', [100, 800, 1100], 1280, 440, false)).toBe('right');
    expect(cardSide('right', [900, 1100, 100], 1280, 440, false)).not.toBe('right');
  });
});

describe('keyframes', () => {
  test('pack bytes smaller and give the same bytes back', async () => {
    const bytes = new Uint8Array(50000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i >> 6) & 255;
    const packed = await squeeze(bytes);
    expect(packed.length).toBeLessThan(bytes.length / 4);
    expect(await unsqueeze(packed)).toEqual(bytes);
  });

  test('bring back a world that looks the same', async () => {
    const keyframes = new Keyframes(earth);
    expect(keyframes.land.length).toBeGreaterThan(300000);
    const before = world(-3000, [road(30)]);
    const frame = await keyframes.add(before);
    expect(frame).not.toBeNull();
    // An almost empty world packs to next to nothing.
    expect(frame!.bytes.length).toBeLessThan(40000);
    const after = await keyframes.decode(frame!);
    expect(after.year).toBe(-3000);
    expect(after.stats).toEqual(before.stats);
    for (const key of ['polity', 'culture', 'faith', 'farmed', 'forest', 'urban', 'light', 'wealth', 'strife'] as const) expect(after.cells[key]).toEqual(before.cells[key]);
    // People are kept as a density byte with twelve steps to a doubling: within three percent,
    // for anything denser than one person to 16 km2.
    let most = 0;
    for (let c = 0; c < CELLS; c++) {
      const was = before.cells.population[c];
      const is = after.cells.population[c];
      if (was === 0) expect(is).toBe(0);
      else most = Math.max(most, Math.abs(is / was - 1));
    }
    expect(most).toBeLessThan(0.031);
    expect(after.routes.length).toBe(1);
    expect(after.routes[0].kind).toBe('road');
    expect(after.routes[0].points).toEqual([30, 30, 32, 31.5]);
  });

  test('are taken about every ten seconds of watching, and found by year', async () => {
    const keyframes = new Keyframes(earth);
    expect(keyframes.due(-9999)).toBe(true);
    await keyframes.add(world(-9999));
    expect(keyframes.due(-9990)).toBe(false);
    const next = yearAtSeconds(secondsAt(-9999) + 10);
    expect(keyframes.due(next)).toBe(true);
    await keyframes.add(world(next));
    await keyframes.add(world(-2000));
    expect(keyframes.nearest(-9999)?.year).toBe(-9999);
    expect(keyframes.nearest(-5000)?.year).toBe(next);
    expect(keyframes.nearest(1500)?.year).toBe(-2000);
    expect(keyframes.nearest(-20000)?.year).toBe(-9999);
    // Running again from an earlier year replaces what was kept from there on.
    await keyframes.add(world(-6000));
    expect(keyframes.frames.map((f) => f.year)).toEqual([-9999, next, -6000]);
  });

  test('share routes between frames, and store a changed set only now and then', async () => {
    const keyframes = new Keyframes(earth);
    await keyframes.add(world(-3000, [road(30)]));
    await keyframes.add(world(-2900, [road(30)]));
    expect(keyframes.routes.size).toBe(1);
    for (let i = 1; i <= 7; i++) await keyframes.add(world(-2900 + i * 100, [road(30 + i)]));
    expect(keyframes.routes.size).toBe(1);
    await keyframes.add(world(-2100, [road(60)]));
    expect(keyframes.routes.size).toBe(2);
    const last = await keyframes.decode(keyframes.frames[keyframes.frames.length - 1]);
    expect(last.routes[0].points[0]).toBe(60);
  });

  test('thin the older ones when they outgrow their room', async () => {
    const keyframes = new Keyframes(earth);
    for (let i = 0; i < 24; i++) await keyframes.add(world(-9000 + i * 300, [road(i)]));
    expect(keyframes.frames.length).toBe(24);
    const before = keyframes.bytes;
    keyframes.budget = before * 0.7;
    keyframes.thin();
    expect(keyframes.bytes).toBeLessThanOrEqual(keyframes.budget);
    const years = keyframes.frames.map((f) => f.year);
    // The newest quarter is untouched and the first frame stays.
    expect(years[0]).toBe(-9000);
    expect(years.slice(-6)).toEqual([18, 19, 20, 21, 22, 23].map((i) => -9000 + i * 300));
    for (const frame of keyframes.frames) expect(keyframes.routes.has(frame.routes)).toBe(true);
    expect(keyframes.routes.size).toBe(new Set(keyframes.frames.map((f) => f.routes)).size);
  });
});

describe('saved worlds', () => {
  const saved = (id: string, savedAt: number): SavedWorld => ({
    meta: { id, seed: 'test', year: -3000, population: 1e6, states: 4, finished: false, savedAt },
    data: { id, history: new Uint8Array([1, 2, 3]), register: '[]', series: new Series().data, view: { lon: 10, lat: 20, scale: 4 }, layer: 'faith', sawToday: false },
    frames: [{ year: -3000, bytes: new Uint8Array([9]), routes: 'a' }],
    routes: new Map([['a', new Uint8Array([7])]]),
  });

  test('are listed newest first, loaded and removed', async () => {
    const vault = memoryVault();
    expect(await vault.list()).toEqual([]);
    await vault.save(saved('one', 100));
    await vault.save(saved('two', 300));
    await vault.save(saved('one', 200));
    expect((await vault.list()).map((w) => [w.id, w.savedAt])).toEqual([
      ['two', 300],
      ['one', 200],
    ]);
    const one = await vault.load('one');
    expect(one?.data.layer).toBe('faith');
    expect(one?.frames.length).toBe(1);
    expect(one?.routes.get('a')).toEqual(new Uint8Array([7]));
    await vault.remove('one');
    expect(await vault.load('one')).toBeNull();
    expect((await vault.list()).length).toBe(1);
  });
});

describe('numbers in words', () => {
  test('are round and readable', () => {
    expect(count(812)).toBe('812');
    expect(count(14321)).toBe('14,300');
    expect(count(2_440_000)).toBe('2.4 million');
    expect(count(7_810_000_000)).toBe('7.81 billion');
    expect(short(14321)).toBe('14k');
    expect(short(2_440_000)).toBe('2.4M');
    expect(short(7.8e9)).toBe('7.8B');
    expect(percent(0.004)).toBe('under 1%');
    expect(percent(0.537)).toBe('54%');
    expect(money(612)).toBe('$610');
    expect(money(48260)).toBe('$48,300');
    expect(area(412_300)).toBe('412,000 km²');
    expect(area(9_600_000)).toBe('9.6 million km²');
    expect(coordinates(12.5, 41.9)).toBe('41.9° N, 12.5° E');
    expect(coordinates(-58.4, -34.6)).toBe('34.6° S, 58.4° W');
    expect(list(['a'])).toBe('a');
    expect(list(['a', 'b', 'c'])).toBe('a, b and c');
    expect(ago(0, 20_000)).toBe('just now');
    expect(ago(0, 5 * 60_000)).toBe('5 minutes ago');
    expect(ago(0, 26 * 3600_000)).toBe('1 day ago');
  });
});
