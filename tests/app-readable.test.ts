/** That the maps can be read: colours that tell neighbours apart, names where things are, and words under the pointer. */
import { describe, expect, test } from 'bun:test';
import { createCanvas } from '@napi-rs/canvas';
import { heightOf, nearestSample, valueAxis } from '../src/app/chart.ts';
import { Camera } from '../src/atlas/camera.ts';
import { ColourBook, SWATCHES, mapColours, swatchDistance, tooAlike } from '../src/atlas/colours.ts';
import { LABEL_STRIDE, Labels } from '../src/atlas/labels.ts';
import { patches } from '../src/atlas/scene.ts';
import { MARK_LIFT, MARK_RADIUS, armyColor, warSize, type BattleMark } from '../src/atlas/war.ts';
import { whereabouts } from '../src/app/Chrome.tsx';
import { whatIsThere } from '../src/app/hover.ts';
import type { Session } from '../src/app/session.ts';
import { readEarth } from '../src/earth/node.ts';
import { CELLS, WIDTH, cellAt } from '../src/shared/grid.ts';
import type { WorldSnapshot } from '../src/shared/world.ts';

/** A world of states in a row of squares, each as many people as asked for, all of one hue. */
function row(sizes: number[], order = sizes.map((_, i) => i + 1)) {
  const polity = new Uint16Array(CELLS);
  const population = new Float32Array(CELLS);
  const land: number[] = [];
  order.forEach((id, i) => {
    const c = 200 * WIDTH + 100 + i;
    land.push(c);
    polity[c] = id;
    population[c] = sizes[id - 1];
  });
  const polities = sizes.map((_, i) => ({ id: i + 1, name: `State ${i + 1}`, hue: 120 }));
  const world = { cells: { polity, population }, polities, faiths: [], cultures: [] } as unknown as WorldSnapshot;
  return { world, land: Int32Array.from(land), polities };
}

const slotOf = (rgb: readonly number[]) => SWATCHES.findIndex((s) => s.every((v, i) => v === rgb[i]));

describe('colours on the map', () => {
  test('tell neighbours apart, though the world gave them one hue', () => {
    const { world, land, polities } = row(Array.from({ length: 20 }, (_, i) => 1000 - i));
    const book = new ColourBook();
    book.settle(world, 'political', land, 0);
    const slots = polities.map((p) => slotOf(book.rgb('political', p)));
    for (let i = 1; i < slots.length; i++) expect(swatchDistance(slots[i - 1], slots[i])).toBeGreaterThan(14);
  });

  test('never repeat among the largest, which the legend lists', () => {
    // Far apart on the map, so only their size keeps them apart.
    const { world, land, polities } = row([900, 800, 700, 600, 500], [1, 0, 2, 0, 3, 0, 4, 0, 5]);
    const book = new ColourBook();
    book.settle(world, 'political', land, 0);
    expect(new Set(polities.map((p) => slotOf(book.rgb('political', p)))).size).toBe(5);
  });

  test('stay with their owner whatever becomes of its rank, its name and its borders', () => {
    const first = row([900, 800, 700, 600]);
    const book = new ColourBook();
    book.settle(first.world, 'political', first.land, 0);
    const before = first.polities.map((p) => book.rgb('political', p));
    const later = row([100, 200, 300, 400], [1, 1, 2, 4, 4]);
    later.polities[0].name = 'Free State';
    book.settle(later.world, 'political', later.land, 5000);
    expect(later.polities.map((p) => book.rgb('political', p))).toEqual(before);
  });

  const states = (founded: number[]) => founded.map((year, i) => ({ id: i + 1, name: `State ${i + 1}`, hue: 120, founded: year }));
  const holding = (ids: number[]) => new Map(ids.map((id) => [id, 1000 - id]));
  const pair = (a: number, b: number) => a * 65536 + b;
  /** States far apart, so many that some must share a colour, and two of those that do. */
  function twins(book: ColourBook) {
    const all = states(Array.from({ length: 30 }, (_, i) => 100 + i));
    const sizes = holding(all.map((p) => p.id));
    book.arrange('political', 200, all, sizes, []);
    const colours = all.map((p) => book.rgb('political', p));
    const young = all.findIndex((_, i) => colours.indexOf(colours[i]) < i);
    return { all, sizes, colours, old: colours.indexOf(colours[young]), young };
  }

  test('change only when two of the very same one touch, and then for the one that has had it for less long', () => {
    const book = new ColourBook();
    const { all, sizes, colours, old, young } = twins(book);
    // Size gives no right to a colour: the younger is the larger here.
    sizes.set(all[young].id, 1e6);
    book.arrange('political', 210, all, sizes, [pair(all[old].id, all[young].id)]);
    const now = all.map((p) => book.rgb('political', p));
    expect(now[young]).not.toEqual(colours[young]);
    now.splice(young, 1);
    expect(now).toEqual(colours.filter((_, i) => i !== young));
  });

  test('are chosen from those that neither neighbours nor their neighbours have', () => {
    const book = new ColourBook();
    const all = states([1, 1, 1, 1, 1, 1]);
    const chain = [1, 2, 3, 4, 5].map((id) => pair(id, id + 1));
    book.arrange('political', 10, all, holding([1, 2, 3, 4, 5, 6]), chain);
    const slots = all.map((p) => slotOf(book.rgb('political', p)));
    for (let i = 2; i < slots.length; i++) expect(slots[i]).not.toBe(slots[i - 2]);
  });

  test('never meet their like, even round one hemmed in by every colour there is', () => {
    const book = new ColourBook();
    const all = states(Array.from({ length: 40 }, (_, i) => i));
    const sizes = holding(all.map((p) => p.id));
    book.arrange('political', 100, all, sizes, []);
    const hub = all[39];
    const pairs = all.slice(0, 39).map((p) => pair(p.id, hub.id));
    book.arrange('political', 110, all, sizes, pairs);
    for (const p of all.slice(0, 39)) expect(book.rgb('political', p)).not.toEqual(book.rgb('political', hub));
  });

  test('are the same after a look at the past, which is shown in the ones it had', () => {
    const book = new ColourBook();
    book.write(200);
    const { all, sizes, colours, old, young } = twins(book);
    const touching = [pair(all[old].id, all[young].id)];
    book.write(210);
    book.arrange('political', 210, all, sizes, touching);
    const present = all.map((p) => book.rgb('political', p));
    book.arrange('political', 200, all, sizes, []);
    expect(all.map((p) => book.rgb('political', p))).toEqual(colours);
    // A clash nobody saw at the time is put right for that time only.
    const other = all.findIndex((_, i) => i !== old && i !== young && present.indexOf(present[i]) < i);
    const its = present.indexOf(present[other]);
    book.arrange('political', 190, all, sizes, [pair(all[its].id, all[other].id)]);
    expect(book.rgb('political', all[its])).not.toEqual(book.rgb('political', all[other]));
    book.arrange('political', 210, all, sizes, touching);
    expect(all.map((p) => book.rgb('political', p))).toEqual(present);
  });

  test('are kept with a saved world, and a branch forgets the ones of the years after it', () => {
    const book = new ColourBook();
    const { all, sizes, colours, old, young } = twins(book);
    book.arrange('political', 210, all, sizes, [pair(all[old].id, all[young].id)]);
    const present = all.map((p) => book.rgb('political', p));
    const notes = structuredClone(book.notes());
    const opened = (year: number) => {
      const again = new ColourBook();
      again.open(structuredClone(notes));
      again.write(year);
      return again;
    };
    const resumed = opened(210);
    resumed.arrange('political', 210, all, sizes, []);
    expect(all.map((p) => resumed.rgb('political', p))).toEqual(present);
    const branch = opened(205);
    branch.write(220);
    branch.arrange('political', 220, all, sizes, []);
    expect(all.map((p) => branch.rgb('political', p))).toEqual(colours);
  });

  test('that are alike in the legend come with the name of a town', () => {
    const { all } = twins(mapColours);
    const cells = { polity: new Uint16Array(CELLS) };
    const cities = all.flatMap((p) => [
      { cell: p.id * 2, name: `Great ${p.id}`, population: 900 },
      { cell: p.id * 2 + 1, name: `Small ${p.id}`, population: 90 },
    ]);
    for (const city of cities) cells.polity[city.cell] = city.cell >> 1;
    const session = { shown: { cells, cities } } as unknown as Session;
    const rgb = all.map((p) => mapColours.rgb('political', p));
    const same = all.filter((_, i) => rgb.filter((other) => other === rgb[i]).length > 1).slice(0, 1);
    const twin = all.find((p, i) => p !== same[0] && rgb[i] === rgb[same[0].id - 1])!;
    const clear = all.find((p, i) => !tooAlike(rgb[i], rgb[same[0].id - 1]))!;
    expect([...whereabouts(session, 'political', [same[0], twin, clear])]).toEqual([[same[0].id, `Great ${same[0].id}`], [twin.id, `Great ${twin.id}`]]);
    expect(whereabouts(session, 'political', [same[0], clear]).size).toBe(0);
    mapColours.open();
  });

  test('are worn by the armies of a state too', () => {
    for (const swatch of SWATCHES) expect(armyColor(swatch)).toEqual(swatch);
    for (const swatch of SWATCHES) expect(tooAlike(armyColor(swatch), armyColor(swatch, true))).toBe(false);
  });
});

describe('names of faiths and cultures', () => {
  test('are written on each large piece, and inside it', () => {
    const ids = new Uint16Array(CELLS);
    const land: number[] = [];
    const fill = (lon: number, lat: number, w: number, h: number) => {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const c = cellAt(lon + x * 0.25, lat + y * 0.25);
          ids[c] = 7;
          land.push(c);
        }
      }
    };
    // Two squares a continent apart, and a speck that is not worth a name.
    fill(10, 20, 12, 12);
    fill(60, 20, 10, 10);
    fill(100, 20, 2, 2);
    const found = patches(ids, Int32Array.from(land));
    expect(found.map((p) => p.cells).sort((a, b) => b - a)).toEqual([144, 100]);
    for (const p of found) expect(ids[cellAt(p.lon, p.lat)]).toBe(7);
  });

  test('stay on a crescent, whose middle lies off it', () => {
    const ids = new Uint16Array(CELLS);
    const land: number[] = [];
    for (let i = 0; i < 40; i++) {
      for (const c of [cellAt(10 + i * 0.25, 20), cellAt(10, 20 + i * 0.25), cellAt(19.75, 20 + i * 0.25)]) {
        if (ids[c]) continue;
        ids[c] = 3;
        land.push(c);
      }
    }
    const [p] = patches(ids, Int32Array.from(land));
    expect(ids[cellAt(p.lon, p.lat)]).toBe(3);
  });
});

const earth = readEarth();

describe('marks of battle', () => {
  test('do not lie on a name', () => {
    const camera = new Camera();
    camera.resize(1000, 700);
    camera.view = { lon: 20, lat: 15, scale: 20 };
    const labels = new Labels(earth, 2048, 1, () => true, (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement);
    const country = { key: 'x', text: 'Overthere', kind: 'state' as const, lon: 20, lat: 15, width: 20, height: 15, cells: 500, color: [100, 100, 100] as [number, number, number] };
    labels.setTerritories([country]);
    const place = (at: number): { top: number; bottom: number; left: number; right: number } => {
      for (let i = 0; i < 60; i++) labels.update(camera, at + i * 100, 0.1, true);
      for (let i = 0; i < labels.count; i++) {
        const d = labels.data.subarray(i * LABEL_STRIDE, (i + 1) * LABEL_STRIDE);
        if (d[0] !== 20 || d[1] !== 15) continue;
        const [x, y] = camera.toScreen(d[0], d[1]);
        return { left: x + d[2] - d[6] / 2, right: x + d[2] + d[6] / 2, top: y - d[3] - d[7] / 2, bottom: y - d[3] + d[7] / 2 };
      }
      throw new Error('the country has no name');
    };
    const size = warSize(camera.px);
    const [, middle] = camera.toScreen(20, 15);
    expect(place(0).top).toBeLessThan(middle);
    expect(place(0).bottom).toBeGreaterThan(middle);

    // A fight just south of the middle, whose mark would stand right on the name.
    const lat = 15 - (MARK_LIFT * size) / camera.px;
    labels.setPins([{ lon: 20, lat, minPx: 0, scale: 1, covered: false } as BattleMark]);
    const box = place(100_000);
    const up = camera.toScreen(20, lat)[1] - MARK_LIFT * size;
    const pin = MARK_RADIUS * size;
    // The halo round the letters may touch the mark; the letters may not.
    expect(box.bottom - 4 <= up - pin || box.top + 4 >= up + pin).toBe(true);
  });
});

describe('what the pointer rests on', () => {
  const cell = cellAt(10, 45);
  const cells = { polity: new Uint16Array(CELLS), faith: new Uint16Array(CELLS), culture: new Uint16Array(CELLS), population: new Float32Array(CELLS) };
  cells.polity[cell] = 1;
  cells.faith[cell] = 2;
  cells.population[cell] = 500;
  const session = {
    shown: { cells },
    polity: (id: number) => (id === 1 ? { id, name: 'Wofa', hue: 10, government: 'kingdom', overlord: 0 } : undefined),
    faith: (id: number) => (id === 2 ? { id, name: 'Temple of Rivi', hue: 10, kind: 'temple' } : undefined),
    culture: () => undefined,
  } as unknown as Session;

  test('is named after the map being looked at', () => {
    const town = { name: 'Riti', capital: true, ruined: false } as never;
    expect(whatIsThere(session, 'political', cell, town)).toMatchObject({ title: 'Wofa', lines: ['Kingdom', 'Capital: Riti'] });
    expect(whatIsThere(session, 'faith', cell, null)).toMatchObject({ title: 'Temple of Rivi', lines: ['Temple faith'] });
    expect(whatIsThere(session, 'culture', cell, null)).toMatchObject({ title: 'Nobody lives here' });
    expect(whatIsThere(session, 'political', cell + 5, null)).toMatchObject({ title: 'No state' });
  });

  test('is left unsaid on the other maps', () => {
    expect(whatIsThere(session, 'natural', cell, null)).toBeNull();
    expect(whatIsThere(session, 'wealth', cell, null)).toBeNull();
  });
});

describe('the scales of the charts', () => {
  test('marks round values from nought to above the highest', () => {
    const axis = valueAxis([3, 47, NaN, 112], false);
    expect(axis.ticks).toEqual([0, 50, 100, 150]);
    expect(heightOf(axis, 0)).toBe(0);
    expect(heightOf(axis, 150)).toBe(1);
  });

  test('keeps counts whole, and starts below nought where the values do', () => {
    expect(valueAxis([0, 2], false, true).ticks).toEqual([0, 1, 2]);
    const cold = valueAxis([-0.4, 1.8], false);
    expect(cold.low).toBeLessThanOrEqual(-0.4);
    expect(cold.ticks).toContain(0);
  });

  test('runs a logarithmic axis between powers of ten', () => {
    const axis = valueAxis([4_000_000, 8_100_000_000], true);
    expect(axis.low).toBe(1e6);
    expect(axis.high).toBe(1e10);
    expect(axis.ticks).toEqual([1e6, 1e8, 1e10]);
    expect(heightOf(axis, 1e8)).toBeCloseTo(0.5);
  });

  test('has an axis even with nothing to show', () => {
    expect(valueAxis([NaN], false).high).toBeGreaterThan(0);
    expect(valueAxis([], true).high).toBeGreaterThan(1);
  });

  test('reads the sample nearest to the year pointed at', () => {
    const years = [-9999, -5000, 1, 1500];
    expect(nearestSample(years, -9000)).toBe(0);
    expect(nearestSample(years, -100)).toBe(2);
    expect(nearestSample(years, 9999)).toBe(3);
  });
});
