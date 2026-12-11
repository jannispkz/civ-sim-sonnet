import { describe, expect, test } from 'bun:test';
import { Camera } from '../src/atlas/camera.ts';
import { MARK_LIFT, Quad, SPRITES, WAR_FADE_TO, WAR_STRIDE, WarMemory, armsLike, battleMarks, frontStations, hostFor, markAt, quietWars, warAlpha, warQuads, warSize, thinFronts, type FrontStation, type Ground } from '../src/atlas/war.ts';
import { CELLS, cellAt, cellLat, cellLon } from '../src/shared/grid.ts';
import type { Battle, PolityInfo } from '../src/shared/world.ts';

const polity = (id: number, atWarWith: number[] = [], hue = id * 90, overlord = 0): PolityInfo => ({ id, name: `State ${id}`, hue, government: 'kingdom', capital: 0, ruler: 'Ada', founded: 0, population: 1000, areaKm2: 1000, overlord, atWarWith });

const battle = (year: number, from: number, cell: number, winner = 1, loser = 2): Battle => ({ year, from, cell, winner, loser, dead: 0.03 });

const ground: Ground = { spot: (cell) => ({ lon: cellLon(cell), lat: cellLat(cell) }), onLand: () => true };

/** Two states side by side: 1 west of 10 degrees east, 2 east of it, from 40 to 44 degrees north. */
function twoStates(): { owner: Uint16Array; land: number[] } {
  const owner = new Uint16Array(CELLS);
  const land: number[] = [];
  for (let lat = 40.125; lat < 44; lat += 0.25) {
    for (let lon = 8.125; lon < 12; lon += 0.25) {
      const c = cellAt(lon, lat);
      owner[c] = lon < 10 ? 1 : 2;
      land.push(c);
    }
  }
  return { owner, land };
}

const here = cellAt(10, 42);
const there = cellAt(11.2, 42);

describe('battles on show', () => {
  test('are the fresh ones, and linger long enough to be seen when the years race by', () => {
    const memory = new WarMemory();
    const battles = [battle(100, here, there), battle(90, there, here)];
    const first = memory.update({ battles, year: 101 }, 10);
    expect(first.map((b) => b.battle.year)).toEqual([100]);
    expect(first[0]).toMatchObject({ born: 10, until: Infinity });
    // A fraction of a second later the years have moved on: it stays, with an end.
    const later = memory.update({ battles, year: 104 }, 10.3);
    expect(later).toHaveLength(1);
    expect(later[0].until).toBe(15);
    expect(memory.update({ battles, year: 106 }, 15.1)).toHaveLength(0);
  });

  test('are forgotten when the view jumps to another time', () => {
    const memory = new WarMemory();
    const battles = [battle(100, here, there)];
    memory.update({ battles, year: 100 }, 1);
    expect(memory.update({ battles, year: 50 }, 1.1)).toHaveLength(0);
    memory.update({ battles, year: 100 }, 2);
    expect(memory.update({ battles, year: 600 }, 2.1)).toHaveLength(0);
  });
});

describe('where a battle is drawn', () => {
  test('goes from the town the army left to the town it fights for', () => {
    const [mark] = battleMarks([{ battle: battle(1, here, there), born: 0, until: Infinity }], ground);
    expect([mark.lon, mark.lat]).toEqual([cellLon(there), cellLat(there)]);
    expect([mark.fromLon, mark.fromLat]).toEqual([cellLon(here), cellLat(here)]);
    expect(mark.sea).toBe(false);
    expect(mark.minPx).toBe(0);
  });

  test('comes by ship when the way lies over water, and by a way of its own when it starts in the town', () => {
    const shown = [{ battle: battle(1, here, there), born: 0, until: Infinity }];
    expect(battleMarks(shown, { ...ground, onLand: () => false })[0].sea).toBe(true);
    const [own] = battleMarks([{ battle: battle(1, there, there), born: 0, until: Infinity }], ground);
    expect(own.fromLon).not.toBe(own.lon);
  });

  test('lets one mark stand for a crowd from far off, and shows the rest closer in', () => {
    const near = [cellAt(10, 42), cellAt(10.5, 42), cellAt(11, 42), cellAt(60, 20)];
    const marks = battleMarks(near.map((cell, i) => ({ battle: battle(10 - i, here, cell), born: 0, until: Infinity })), ground);
    // The newest of the crowd, and the one far away, show over the whole world.
    expect(marks.map((m) => m.minPx === 0)).toEqual([true, false, false, true]);
    for (const m of marks) expect(Number.isFinite(m.minPx)).toBe(true);
  });

  test('draws one army whole where fights crowd, and the rest as the zoom makes room', () => {
    const cells = [cellAt(10, 42), cellAt(10.5, 42), cellAt(60, 20)];
    const marks = battleMarks(cells.map((cell, i) => ({ battle: { ...battle(10 - i, cellAt(9, 42), cell), men: 100_000 }, born: 0, until: Infinity })), ground);
    // The newest of the crowd, and the one with the ground to itself, are whole as soon as they show.
    expect(marks[0].fullPx).toBe(marks[0].minPx);
    expect(marks[2].fullPx).toBeLessThan(4);
    expect(marks[1].fullPx).toBeGreaterThan(marks[1].minPx);
    expect(marks[1].arrowPx).toBeGreaterThanOrEqual(marks[1].minPx);
    expect(marks[1].fullPx).toBeGreaterThan(marks[1].arrowPx);
    expect(marks[1].fullPx).toBeLessThanOrEqual(600);
    const { data, count } = warQuads([marks[1]], [], { polities: [polity(1), polity(2)] }, 'iron');
    const quads = Array.from({ length: count }, (_, i) => data.subarray(i * WAR_STRIDE, (i + 1) * WAR_STRIDE));
    // Its mark shows first, then its arrow and its leader; the others wait.
    const least = (kind: number) => quads.filter((q) => q[4] === kind).map((q) => q[11]);
    for (const px of least(Quad.Mark)) expect(px).toBeCloseTo(marks[1].minPx, 3);
    for (const px of least(Quad.Arrow)) expect(px).toBeCloseTo(marks[1].arrowPx, 3);
    const column = least(Quad.March);
    expect(column[0]).toBeCloseTo(marks[1].arrowPx, 3);
    for (const px of [...column.slice(1), ...least(Quad.Stand)]) expect(px).toBeGreaterThanOrEqual(marks[1].fullPx - 0.001);
  });

  test('keeps what was shown in its place when a newer fight breaks out beside it', () => {
    const old = { battle: battle(10, here, there), born: 0, until: Infinity };
    const [alone] = battleMarks([old], ground);
    const newer = { battle: battle(12, here, cellAt(11.5, 42)), born: 1, until: Infinity };
    const [first, second] = battleMarks([newer, old], ground);
    const kept = [first, second].find((m) => m.battle.year === 10)!;
    const waiting = [first, second].find((m) => m.battle.year === 12)!;
    expect([kept.minPx, kept.arrowPx, kept.fullPx]).toEqual([alone.minPx, alone.arrowPx, alone.fullPx]);
    expect(waiting.minPx).toBeGreaterThan(kept.minPx);
  });

  test('draws no arrow across a continent while its way is still being searched', () => {
    const searching: Ground = { ...ground, way: () => undefined };
    const [far] = battleMarks([{ battle: battle(1, here, cellAt(60, 42)), born: 0, until: Infinity }], searching);
    const [close] = battleMarks([{ battle: battle(1, here, there), born: 0, until: Infinity }], searching);
    expect(far.way).toBeNull();
    expect(close.way).not.toBeNull();
  });

  test('keeps the way short across the date line', () => {
    const [mark] = battleMarks([{ battle: battle(1, cellAt(179.9, 0), cellAt(-179.9, 0)), born: 0, until: Infinity }], ground);
    const quads = warQuads([mark], [], { polities: [polity(1), polity(2)] }, 'iron');
    // The first point of the way, in degrees east of its end.
    expect(Math.abs(quads.ways[0])).toBeLessThan(1);
  });
});

describe('troops along a border', () => {
  test('gather only for wars that have taken nothing lately', () => {
    const world = { polities: [polity(1, [2]), polity(2, [1])], year: 50, battles: undefined as Battle[] | undefined };
    expect(quietWars(world).size).toBe(1);
    expect(quietWars({ ...world, battles: [battle(49, here, there)] }).size).toBe(0);
    expect(quietWars({ ...world, battles: [battle(20, here, there)] }).size).toBe(1);
    // A colony takes the land, but it is its motherland's war.
    expect(quietWars({ ...world, polities: [...world.polities, polity(3, [], 0, 1)], battles: [battle(49, here, there, 3, 2)] }).size).toBe(0);
    expect(quietWars({ ...world, polities: [polity(1), polity(2)] }).size).toBe(0);
  });

  test('stand spread along it, each facing the other side', () => {
    const { owner, land } = twoStates();
    const quiet = quietWars({ polities: [polity(1, [2]), polity(2, [1])], year: 0 });
    const stations = frontStations(owner, land, quiet);
    expect(stations.length).toBeGreaterThan(2);
    // One shows from any height, in the middle; the others as there comes to be room.
    expect(stations.filter((s) => s.minPx === 0)).toHaveLength(1);
    expect(stations[0].lat).toBeCloseTo(42, 0);
    for (const s of stations) {
      expect(s.a).toBe(1);
      expect(s.lon).toBeCloseTo(10, 5);
      // From state 1 in the west into state 2 in the east.
      expect(s.dx).toBeCloseTo(1, 5);
      expect(s.dy).toBeCloseTo(0, 5);
    }
    for (let i = 1; i < stations.length; i++) {
      expect(stations[i].minPx).toBeGreaterThan(0);
      expect(stations[i].minPx).toBeGreaterThanOrEqual(stations[i - 1].minPx);
    }
  });

  test('stay where they stood while the border runs there', () => {
    const { owner, land } = twoStates();
    const quiet = new Set([1 * 65536 + 2]);
    const first = frontStations(owner, land, quiet);
    // The border moves east in the far south, which shifts its middle.
    for (const c of land) if (cellLat(c) < 41 && cellLon(c) < 11) owner[c] = 1;
    const next = frontStations(owner, land, quiet, first);
    const stood = first.filter((s) => s.lat > 41.5);
    expect(stood.length).toBeGreaterThan(0);
    for (const s of stood) expect(next.some((n) => n.lon === s.lon && n.lat === s.lat)).toBe(true);
  });

  test('do not gather where the two do not touch, or are at peace', () => {
    const { owner, land } = twoStates();
    expect(frontStations(owner, land, new Set())).toHaveLength(0);
    for (const c of land) if (Math.abs(cellLon(c) - 10) < 0.5) owner[c] = 0;
    expect(frontStations(owner, land, quietWars({ polities: [polity(1, [2]), polity(2, [1])], year: 0 }))).toHaveLength(0);
  });
});

describe('border troops in a crowd', () => {
  const station = (a: number, b: number, lon: number): FrontStation => ({ a, b, lon, lat: 42, dx: 1, dy: 0, minPx: 0 });

  test('stand aside from afar for a fight and for another border, and come back', () => {
    const marks = battleMarks([{ battle: battle(1, here, there), born: 0, until: Infinity }], ground);
    const thinned = thinFronts([station(3, 4, cellLon(there) + 1.5), station(5, 6, 100), station(7, 8, 101), station(7, 8, 102)], marks);
    const [byFight, alone, second, third] = thinned.map((f) => f.minPx);
    expect(byFight).toBeGreaterThan(0);
    expect(byFight).toBeLessThanOrEqual(90);
    // Far from everything, it makes way only over the whole world.
    expect(alone).toBeLessThan(4);
    expect(second).toBeGreaterThan(0);
    // One border's own were spaced when they were placed.
    expect(third).toBeLessThan(second);
  });
});

describe('the war art', () => {
  test('arms the armies after their age', () => {
    expect([-3000, 1, 1600, 1860, 1942, 2100].map(armsLike)).toEqual(['bronze', 'iron', 'powder', 'rifle', 'motor', 'drone']);
    expect(hostFor('iron').troops).toContain('rider');
    expect(hostFor('motor').sky).toBe('plane');
  });

  test('draws the winner marching and the mark last, over the names', () => {
    const marks = battleMarks([{ battle: battle(1, here, there), born: 3, until: Infinity }], ground);
    const { data, under, count } = warQuads(marks, [], { polities: [polity(1, [], 0), polity(2, [], 180)] }, 'iron');
    expect(data.length).toBe(count * WAR_STRIDE);
    expect(count - under).toBe(1);
    const kinds = Array.from({ length: count }, (_, i) => data[i * WAR_STRIDE + 4]);
    expect(kinds.at(-1)).toBe(Quad.Mark);
    expect(kinds).toContain(Quad.Arrow);
    const marcher = kinds.indexOf(Quad.March) * WAR_STRIDE;
    // Red marches.
    expect(data[marcher + 8]).toBeGreaterThan(data[marcher + 10]);
    expect(SPRITES[data[marcher + 5]]).toBe('standard');
    for (const value of data) expect(Number.isFinite(value)).toBe(true);
  });

  test('arms a battle as the history fought it, whatever the year suggests', () => {
    const marks = battleMarks([{ battle: { ...battle(1, here, there), arms: 'powder' }, born: 3, until: Infinity }], ground);
    const { data, count } = warQuads(marks, [], { polities: [polity(1), polity(2)] }, 'iron');
    const marching = Array.from({ length: count }, (_, i) => i * WAR_STRIDE).filter((o) => data[o + 4] === Quad.March);
    expect(marching.map((o) => SPRITES[data[o + 5]])).toEqual(['flag', 'musketeer', 'musketeer', 'cannon']);
  });

  test('gives way to the houses close up', () => {
    expect(warAlpha(4)).toBe(1);
    expect(warAlpha(1000)).toBe(1);
    expect(warAlpha(2400)).toBeGreaterThan(0);
    expect(warAlpha(2400)).toBeLessThan(1);
    expect(warAlpha(WAR_FADE_TO)).toBe(0);
    expect(warSize(4)).toBeLessThan(warSize(400));
  });

  test('is clicked on its mark, and leaves the town under it to be clicked', () => {
    const camera = new Camera();
    camera.resize(1280, 720);
    camera.view = { lon: cellLon(there), lat: cellLat(there), scale: 100 };
    const marks = battleMarks([{ battle: battle(1, here, there), born: 0, until: Infinity }], ground);
    const [x, y] = camera.toScreen(marks[0].lon, marks[0].lat);
    expect(markAt(camera, marks, x, y - MARK_LIFT * warSize(camera.px), 1)).toBe(marks[0]);
    expect(markAt(camera, marks, x, y, 1)).toBeNull();
    // Nothing to click once it has gone, or once the houses have taken over.
    expect(markAt(camera, [{ ...marks[0], until: 5 }], x, y - MARK_LIFT * warSize(camera.px), 6)).toBeNull();
    camera.view = { lon: cellLon(there), lat: cellLat(there), scale: 9000 };
    const [cx, cy] = camera.toScreen(marks[0].lon, marks[0].lat);
    expect(markAt(camera, marks, cx, cy - MARK_LIFT * warSize(camera.px), 1)).toBeNull();
  });
});
