import { describe, expect, test } from 'bun:test';
import { openCanals } from '../src/atlas/canal.ts';
import { Router, type Place, type Way } from '../src/atlas/route.ts';
import { MarkLook, Quad, Ribbon, SPRITES, WAR_STRIDE, WAY_SAMPLES, battleMarks, battleWords, columnLength, fleetAt, hostScale, refugeCell, sampleWay, standoffs, straightWay, warQuads, type Ground } from '../src/atlas/war.ts';
import { readEarth } from '../src/earth/node.ts';
import { Flag } from '../src/shared/earth.ts';
import { CELLS, cellAt, cellLat, cellLon, distanceKm } from '../src/shared/grid.ts';
import type { Battle, CityInfo, PolityInfo, Route, WarRecord } from '../src/shared/world.ts';

const earth = await readEarth();
const dry = (lon: number, lat: number): boolean => (earth.flags[cellAt(lon, lat)] & Flag.Land) !== 0;
const place = (lon: number, lat: number): Place => ({ cell: cellAt(lon, lat), lon, lat });

function find(router: Router, stops: Place[], afoot = false): Way {
  expect(router.way(stops, '', afoot)).toBeUndefined();
  while (router.busy) router.work(5);
  return router.way(stops, '', afoot)!;
}

const points = (way: Way) => Array.from({ length: way.length / 3 }, (_, i) => ({ lon: way[i * 3], lat: way[i * 3 + 1], wet: way[i * 3 + 2] }));
const wetShare = (way: Way): number => points(way).filter((p) => p.wet).length / (way.length / 3);

describe('the way an army takes', () => {
  const router = new Router(earth, dry);

  test('goes round water where there is a way round, and by sea where there is none', () => {
    // From Genoa to Split the straight line is half Adriatic; the road is round its head.
    const round = find(router, [place(8.9, 44.45), place(16.45, 43.55)]);
    expect(wetShare(straightWay([place(8.9, 44.45), place(16.45, 43.55)], dry))).toBeGreaterThan(0);
    expect(wetShare(round)).toBeLessThan(0.1);
    expect(Math.max(...points(round).map((p) => p.lat))).toBeGreaterThan(44.6);
    // From Tunisia to Sicily there is only the sea.
    const across = find(router, [place(10.2, 36.8), place(13.4, 38.1)]);
    expect(wetShare(across)).toBeGreaterThan(0.3);
    // It starts and ends where it was told to.
    expect(points(across)[0]).toMatchObject({ lon: 10.2, lat: 36.8 });
    expect(points(across).at(-1)!.lon).toBeCloseTo(13.4, 6);
    expect(points(across).at(-1)!.lat).toBeCloseTo(38.1, 6);
  });

  test('passes through where the armies met', () => {
    const met = place(12, 37.5);
    const way = find(router, [place(10.2, 36.8), met, place(13.4, 38.1)]);
    expect(Math.min(...points(way).map((p) => Math.hypot(p.lon - met.lon, p.lat - met.lat)))).toBeLessThan(0.2);
  });

  test('does not jump at the date line', () => {
    const way = find(router, [place(178.9, 66), place(-178.9, 66)]);
    const lons = points(way).map((p) => p.lon);
    for (let i = 1; i < lons.length; i++) expect(Math.abs(lons[i] - lons[i - 1])).toBeLessThan(1);
  });

  test('is found a little at a time, however far it is', () => {
    const far = [place(-5.9, 35.8), place(-74, 40.7)];
    router.way(far);
    let turns = 0;
    let clock = 0;
    while (router.busy) {
      // A clock that runs out after one slice of the search.
      router.work(1, () => (clock += 1));
      turns++;
    }
    expect(turns).toBeGreaterThan(5);
    expect(wetShare(router.way(far)!)).toBeGreaterThan(0.6);
  });
});

const polity = (id: number, atWarWith: number[] = [], overlord = 0): PolityInfo => ({ id, name: ['', 'Chixi', 'Xitsoth', 'Third'][id] ?? `State ${id}`, hue: id * 90, government: 'kingdom', capital: 0, ruler: 'Ada', founded: 0, population: 1000, areaKm2: 1000, overlord, atWarWith });
const here = cellAt(10, 42);
const there = cellAt(11.2, 42);
const between = cellAt(10.8, 42);
const battle = (more: Partial<Battle> = {}): Battle => ({ year: 1, from: here, cell: there, winner: 1, loser: 2, dead: 0.03, ...more });
const ground: Ground = { spot: (cell) => ({ lon: cellLon(cell), lat: cellLat(cell) }), onLand: () => true };
const flight = () => ({ way: straightWay([{ lon: 12, lat: 42 }, { lon: 11.2, lat: 42 }], () => true), people: 40_000 });
const marksOf = (battles: Battle[], on: Ground = ground) => battleMarks(battles.map((b) => ({ battle: b, born: 0, until: Infinity })), on);
const built = (battles: Battle[], on: Ground = ground) => {
  const marks = marksOf(battles, on);
  const quads = warQuads(marks, [], { polities: [polity(1), polity(2)] }, 'iron');
  const rows = Array.from({ length: quads.count }, (_, i) => quads.data.subarray(i * WAR_STRIDE, (i + 1) * WAR_STRIDE));
  return { marks, quads, rows };
};

describe('a long journey', () => {
  const router = new Router(earth, dry);
  const london = place(0.3, 51.4);
  const bombay = place(72.9, 19);
  const go = (stops: Place[], age: Parameters<Router['way']>[1], abroad = false): Way => {
    router.way(stops, age, false, abroad);
    while (router.busy) router.work(5);
    return router.way(stops, age, false, abroad)!;
  };

  const colombo = place(80, 7);
  const onNeck = (p: { lon: number; lat: number }) => p.lon > 31.5 && p.lon < 33.5 && p.lat > 29.9 && p.lat < 31.2;

  test('is a voyage once there are ships for it, and goes round Africa while there is no canal', () => {
    expect(wetShare(go([london, bombay], 'bronze'))).toBeLessThan(0.5);
    const voyage = points(go([london, colombo], 'rifle'));
    expect(voyage.filter((p) => p.wet).length / voyage.length).toBeGreaterThan(0.9);
    expect(Math.min(...voyage.map((p) => p.lat))).toBeLessThan(-30);
    expect(voyage.some(onNeck)).toBe(false);
    // It takes ship at home, not after a march to some far cape.
    expect(voyage.find((p) => p.wet)!.lon).toBeLessThan(3);
  });

  test('goes by sea as far as the sea goes, rather than marching across the middle of the world', () => {
    for (const from of [london, place(12.3, 45.4)]) {
      const round = go([from, bombay], 'rifle');
      expect(wetShare(round)).toBeGreaterThan(0.9);
      expect(Math.min(...points(round).map((p) => p.lat))).toBeLessThan(-30);
    }
    // Round the Horn to Peru, not over the neck of land from the Caribbean.
    expect(Math.min(...points(go([london, place(-77, -12)], 'rifle')).map((p) => p.lat))).toBeLessThan(-50);
    // Round Africa even to the far side of the Red Sea.
    expect(Math.min(...points(go([london, place(45, 12.8)], 'rifle')).map((p) => p.lat))).toBeLessThan(-30);
    // But a port beside the isthmus is walked to, and an army far from any coast marches.
    expect(points(go([place(29.9, 31.2), bombay], 'rifle')).some((p) => p.lat > 29 && p.lat < 32 && !p.wet)).toBe(true);
    expect(Math.min(...points(go([place(29.9, 31.2), bombay], 'rifle')).map((p) => p.lat))).toBeGreaterThan(0);
    expect(wetShare(go([place(37.6, 55.7), place(131.9, 43.1)], 'rifle'))).toBeLessThan(0.1);
  });

  test('goes through Suez once a canal is dug there, and stays on the water in it', () => {
    router.setCanals(['suez']);
    const voyage = points(go([london, colombo], 'rifle'));
    expect(Math.min(...voyage.map((p) => p.lat))).toBeGreaterThan(0);
    const through = voyage.filter(onNeck);
    expect(through.length).toBeGreaterThan(3);
    expect(through.every((p) => p.wet)).toBe(true);
    // The line the shader draws keeps to the canal too.
    const out: number[] = [];
    const end = sampleWay(router.way([london, colombo], 'rifle')!, out);
    const drawn = Array.from({ length: WAY_SAMPLES }, (_, i) => ({ lon: out[i * 4] + end.lon, lat: out[i * 4 + 1] })).filter(onNeck);
    expect(drawn.length).toBeGreaterThan(2);
    for (const p of drawn) expect(p.lon).toBeGreaterThan(32.2);
    for (const p of drawn) expect(p.lon).toBeLessThan(32.7);
    router.setCanals([]);
  });

  test('goes through Panama once that is dug too', () => {
    const stops = [place(-74, 40.7), place(-122.4, 37.8)];
    expect(wetShare(go(stops, 'rifle'))).toBeLessThan(0.1);
    router.setCanals(['suez', 'panama']);
    const voyage = points(go(stops, 'rifle'));
    expect(voyage.filter((p) => p.wet).length / voyage.length).toBeGreaterThan(0.9);
    expect(voyage.some((p) => Math.abs(p.lon + 79.8) < 0.2 && Math.abs(p.lat - 9.19) < 0.1)).toBe(true);
    router.setCanals([]);
  });

  test('digs the canals when the world has the works to', () => {
    const rail = (lon: number, lat: number): Route => ({ kind: 'rail', weight: 1, points: [lon, lat, lon + 1, lat] });
    expect(openCanals([])).toEqual([]);
    expect(openCanals([rail(2, 48), { kind: 'road', weight: 1, points: [31, 30, 32, 30] }])).toEqual([]);
    expect(openCanals([rail(31, 30)])).toEqual(['suez']);
    expect(openCanals([{ kind: 'air', weight: 1, points: [0, 0, 10, 10] }])).toEqual(['suez', 'panama']);
  });

  test('stays overland where the sea is no sensible way, and a short one is no boat trip', () => {
    expect(wetShare(go([place(37.6, 55.7), place(131.9, 43.1)], 'rifle'))).toBeLessThan(0.1);
    expect(wetShare(go([place(8.9, 44.45), place(16.45, 43.55)], 'motor'))).toBeLessThan(0.1);
    expect(wetShare(go([place(-9.1, 38.7), place(2.17, 41.4)], 'motor'))).toBeLessThan(0.1);
  });

  test('over other people\'s countries goes round by sea rather than across them', () => {
    const rangoon = place(97.6, 16.6);
    const shanghai = place(121.1, 30.6);
    expect(wetShare(go([rangoon, shanghai], 'rifle', true))).toBeGreaterThan(0.8);
    // A short one is still marched.
    expect(wetShare(go([rangoon, place(105.6, 18.6)], 'rifle', true))).toBeLessThan(0.1);
  });
});

describe('a short crossing', () => {
  const router = new Router(earth, dry);
  const go = (stops: Place[], age: Parameters<Router['way']>[1]): Way => {
    router.way(stops, age);
    while (router.busy) router.work(5);
    return router.way(stops, age)!;
  };

  test('is made from port to port by those with the ships, not from a far cape', () => {
    // Taranto and Athens are on one landmass, Tunis and Palermo are not.
    for (const [from, to] of [[place(17.2, 40.5), place(23.7, 38)], [place(10.2, 36.8), place(13.4, 38.1)], [place(12.5, 41.9), place(23.7, 38)]]) {
      const way = points(go([from, to], 'rifle'));
      const first = way.find((p) => p.wet)!;
      expect(Math.hypot(first.lon - from.lon, first.lat - from.lat)).toBeLessThan(0.6);
      expect(way.filter((p) => p.wet).length / way.length).toBeGreaterThan(0.8);
    }
    // In the bronze age they still walk the heel of Italy first.
    expect(wetShare(go([place(12.5, 41.9), place(23.7, 38)], 'bronze'))).toBeLessThan(0.4);
  });

  test('is shown by the way found before while another is searched', () => {
    const stops = [place(10.2, 36.8), place(13.4, 38.1)];
    expect(router.before(stops)).toBeDefined();
    const moved = [{ ...stops[0], lat: 36.82 }, stops[1]];
    expect(router.way(moved, 'rifle')).toBeUndefined();
    expect(router.before(moved)).toBeDefined();
    expect(router.before([stops[1], stops[0]])).toBeUndefined();
  });
});

describe('how large an army is drawn', () => {
  test('goes by the log of its men, so that a war band and a host differ', () => {
    expect(hostScale(200)).toBeLessThan(hostScale(20_000));
    expect(hostScale(20_000)).toBeLessThan(hostScale(2_000_000));
    expect(columnLength(200)).toBe(2);
    expect(columnLength(2_000_000)).toBe(8);
    expect(hostScale(undefined)).toBe(1);
    const column = (men: number) => built([battle({ men })]).rows.filter((q) => q[4] === Quad.March);
    expect(column(300).length).toBeLessThan(column(300_000).length);
    expect(column(300)[0][6]).toBeLessThan(column(300_000)[0][6]);
    expect(marksOf([battle({ men: 300 })])[0].scale).toBeLessThan(marksOf([battle({ men: 300_000 })])[0].scale);
  });
});

describe('an attack that failed', () => {
  test('turns back from the town, under a mark of its own', () => {
    const { rows, marks } = built([battle({ repelled: true, dead: 0 })], { ...ground, flight });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ held: true, where: 'town', flight: null });
    expect(rows.some((q) => q[4] === Quad.March)).toBe(false);
    expect(rows.some((q) => q[4] === Quad.Return)).toBe(true);
    expect(rows.filter((q) => q[4] === Quad.Arrow).every((q) => q[5] === Ribbon.Beaten)).toBe(true);
    expect(rows.at(-1)![5]).toBe(MarkLook.Held);
  });

  test('never reached the town if it was beaten on the way', () => {
    const [mark, ...more] = marksOf([battle({ repelled: true, met: between })]);
    expect(more).toHaveLength(0);
    expect(mark).toMatchObject({ held: true, where: 'field', cell: between, lon: cellLon(between), lat: cellLat(between) });
    expect(mark.way!.at(-3)).toBeCloseTo(cellLon(between), 5);
  });
});

describe('a fight on the way', () => {
  test('has a mark where it was fought, on land or on water, beside the town it won', () => {
    const marks = marksOf([battle({ met: between })]);
    expect(marks.map((m) => [m.where, m.cell])).toEqual([
      ['town', there],
      ['field', between],
    ]);
    // One army, on one way, through the one to the other.
    expect(marks[1].way).toBeNull();
    expect(marks[0].through).toEqual({ lon: cellLon(between), lat: cellLat(between) });
    expect(marks[1].minPx).toBeGreaterThan(0);
    expect(marksOf([battle({ met: between })], { ...ground, water: () => true })[1].where).toBe('sea');
    const { rows } = built([battle({ met: between })], { ...ground, water: () => true });
    expect(rows.slice(-2).map((q) => q[5])).toEqual([MarkLook.Town, MarkLook.Sea]);
  });

  test('of two fights at one spot, the later has the mark', () => {
    const marks = marksOf([battle({ repelled: true, dead: 0 }), battle({ year: 2 })]);
    expect(marks.map((m) => m.covered)).toEqual([true, false]);
    expect(built([battle({ repelled: true, dead: 0 }), battle({ year: 2 })]).rows.filter((q) => q[4] === Quad.Mark)).toHaveLength(1);
  });
});

describe('those who flee', () => {
  test('leave a town taken, and only the latest taking of it', () => {
    const marks = marksOf([battle(), battle({ year: 2, from: between })], { ...ground, flight });
    expect(marks.map((m) => m.flight !== null)).toEqual([false, true]);
    const { rows } = built([battle()], { ...ground, flight });
    expect(rows.some((q) => q[4] === Quad.Return && SPRITES[q[5]] === 'walker')).toBe(true);
    expect(rows.some((q) => q[4] === Quad.Arrow && q[5] === Ribbon.Flight)).toBe(true);
  });

  test('go on from where the army came, over land, towards their own', () => {
    const home = cellAt(2.35, 48.85);
    const owner = new Uint16Array(CELLS);
    const east = battle({ from: cellAt(0.5, 48.85), cell: home });
    const to = refugeCell(east, earth, owner)!;
    expect(cellLon(to)).toBeGreaterThan(cellLon(home));
    expect(earth.flags[to] & Flag.Land).toBeTruthy();
    // Their own state to the south draws them there.
    for (let lat = 44; lat < 48; lat += 0.25) for (let lon = -2; lon < 6; lon += 0.25) owner[cellAt(lon, lat)] = 2;
    expect(cellLat(refugeCell(east, earth, owner)!)).toBeLessThan(48);
    expect(distanceKm(home, to)).toBeLessThan(300);
  });
});

describe('a war with no front', () => {
  // Tunisia is one state and Sicily the other.
  const owner = new Uint16Array(CELLS);
  const land: number[] = [];
  for (let c = 0; c < CELLS; c++) {
    const lon = cellLon(c);
    const lat = cellLat(c);
    if (!(earth.flags[c] & Flag.Land) || lon < 8 || lon > 15.2 || lat < 34 || lat > 38.3) continue;
    land.push(c);
    owner[c] = lat > 36.4 && lon > 12 ? 2 : lon < 11.2 ? 1 : 0;
  }
  const war: WarRecord = { id: 1, sides: [2, 1], names: ['Xitsoth', 'Chixi'], hues: [0, 0], began: 0, cell: 0, taken: [0, 0], held: [0, 0], dead: [0, 0] };
  const world = { polities: [polity(1, [2]), polity(2, [1])], warLog: [war] };

  test('is shown from the nearest coast of the one to the nearest of the other', () => {
    const { apart, touching } = standoffs(world, owner, land, earth.flags, new Set([65536 + 2]), []);
    expect(touching).toHaveLength(0);
    expect(apart).toHaveLength(1);
    // The one that began it comes to the other.
    expect(apart[0]).toMatchObject({ a: 2, b: 1 });
    expect(cellLon(apart[0].from)).toBeGreaterThan(11.9);
    expect(cellLon(apart[0].to)).toBeLessThan(11.3);
    const router = new Router(earth, dry);
    const at = (cell: number) => ({ cell, lon: cellLon(cell), lat: cellLat(cell) });
    const way = find(router, [at(apart[0].from), at(apart[0].to)]);
    const off = fleetAt(way);
    expect(off.wet).toBe(true);
    const { rows } = { rows: warQuads([], [], world, 'iron', [{ ...apart[0], way }]) };
    const quads = Array.from({ length: rows.count }, (_, i) => rows.data.subarray(i * WAR_STRIDE, (i + 1) * WAR_STRIDE));
    expect(quads.filter((q) => q[4] === Quad.Stand && SPRITES[q[5]] === 'ship')).toHaveLength(3);
    expect(quads.filter((q) => q[4] === Quad.Arrow).every((q) => q[5] === Ribbon.War)).toBe(true);
  });

  test('starts from a coast the enemy can be reached from, not from one on a closed sea', () => {
    // State 1 holds shores of the Black Sea and of the Mediterranean; state 2 lies in Vietnam.
    const held = new Uint16Array(CELLS);
    const theirs: number[] = [];
    for (let c = 0; c < CELLS; c++) {
      const lon = cellLon(c);
      const lat = cellLat(c);
      const of = lon > 37 && lon < 42 && lat > 41 && lat < 45 ? 1 : lon > 33 && lon < 36.5 && lat > 31 && lat < 34 ? 1 : lon > 105 && lon < 110 && lat > 10 && lat < 20 ? 2 : 0;
      if (!of || !(earth.flags[c] & Flag.Land)) continue;
      held[c] = of;
      theirs.push(c);
    }
    const [far] = standoffs(world, held, theirs, earth.flags, new Set([65536 + 2]), []).apart;
    const mine = far.a === 1 ? far.from : far.to;
    expect(cellLat(mine)).toBeLessThan(35);
  });

  test('is left to the troops on the border where there is one', () => {
    const border = [{ a: 1, b: 2, lon: 0, lat: 0, dx: 1, dy: 0, minPx: 0 }];
    expect(standoffs(world, owner, land, earth.flags, new Set([65536 + 2]), border).apart).toHaveLength(0);
  });
});

describe('what the pointer is told', () => {
  const city = { id: 1, name: 'Yotso', cell: there, population: 5000 } as CityInfo;
  const world = { polities: [polity(1), polity(2)], cities: [city] };
  const words = (b: Battle, water = false) => marksOf([b], { ...ground, water: () => water }).map((m) => battleWords(world, m));

  test('says who is fighting where', () => {
    expect(words(battle())).toEqual(['Chixi attacks Yotso']);
    expect(words(battle({ repelled: true }))).toEqual(['Xitsoth drove off Chixi at Yotso']);
    expect(words(battle({ repelled: true, met: between }))).toEqual(['Xitsoth drove off Chixi in the open near Yotso']);
    expect(words(battle({ met: between }), true)).toEqual(['Chixi attacks Yotso', 'Chixi beat the fleet of Xitsoth at sea off Yotso']);
  });

  test('names a state that is gone from the record of its war', () => {
    const log: WarRecord = { id: 7, sides: [1, 9], names: ['Chixi', 'Old Realm'], hues: [0, 0], began: 0, cell: there, taken: [0, 0], held: [0, 0], dead: [0, 0] };
    const [mark] = marksOf([battle({ loser: 9, war: 7, repelled: true })]);
    expect(battleWords({ ...world, warLog: [log] }, mark)).toBe('Old Realm drove off Chixi at Yotso');
    expect(battleWords(world, mark)).toBe('a lost state drove off Chixi at Yotso');
  });
});

describe('the ways as the shader reads them', () => {
  test('are cut into even steps that end at nought, with what must be seen of them', () => {
    const out: number[] = [];
    const end = sampleWay([179.5, 0, 0, 180.5, 0, 1], out, { lon: 179.75, lat: 0 });
    expect(out).toHaveLength(WAY_SAMPLES * 4);
    expect(end.lon).toBeCloseTo(-179.5, 5);
    expect(end.length).toBeCloseTo(1, 5);
    expect(out[0]).toBeCloseTo(-1, 5);
    expect(out[(WAY_SAMPLES - 1) * 4]).toBeCloseTo(0, 5);
    expect(out[3]).toBeGreaterThan(0.5);
  });

  test('one to each army, flight and war, and every number is a number', () => {
    const { quads } = built([battle({ met: between, men: 5000 }), battle({ cell: between, repelled: true })], { ...ground, flight });
    expect(quads.rows).toBe(3);
    expect(quads.ways).toHaveLength(quads.rows * WAY_SAMPLES * 4);
    for (const value of quads.data) expect(Number.isFinite(value)).toBe(true);
    for (const value of quads.ways) expect(Number.isFinite(value)).toBe(true);
  });
});
