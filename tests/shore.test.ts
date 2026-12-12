/** Towns by the sea, by lakes and by rivers: what stands, rolls, grazes and walks there keeps dry. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { Flag } from '../src/shared/earth.ts';
import { fromArt, geographyOf, type Spot, toTown } from '../src/shared/geography.ts';
import { cellAt, cellLat, cellLon, CELLS } from '../src/shared/grid.ts';
import type { PlaceContext } from '../src/shared/world.ts';
import { Countryside } from '../src/street/countryside.ts';
import { position } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { EXTENT, layoutFor, type Point, riverWidth } from '../src/street/layout.ts';
import { herds, rigs } from '../src/street/moving.ts';
import { Ground } from '../src/street/place.ts';
import { StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth(), geography = geographyOf(earth);

/** How deep in the map's own water a step of a town's grid lies: above 0 in a river, 1 in a sea or a lake. */
function watered(spot: Spot) {
  const rivers = geography.riversNear(spot.lon, spot.lat, 0.07).map((s) => ({ a: toTown(spot, s.ax, s.ay), b: toTown(spot, s.bx, s.by), half: riverWidth(s.size) / 2 }));
  return ({ u, v }: Point) => {
    const at = fromArt(spot, (u - v) * 16, (u + v) * 8);
    if (!geography.onLand(at.lon, at.lat)) return 1;
    let deep = -99;
    for (const { a, b, half } of rivers) {
      const du = b.u - a.u, dv = b.v - a.v, t = Math.max(0, Math.min(1, ((u - a.u) * du + (v - a.v) * dv) / (du * du + dv * dv || 1)));
      deep = Math.max(deep, half - Math.hypot(a.u + du * t - u, a.v + dv * t - v));
    }
    return deep;
  };
}

/** What is meant to stand in or over the water. */
const AFLOAT = new Set(['dock', 'boat', 'ship', 'steamer', 'container', 'platform', 'seawall', 'maglev']);

// Fadolfel stands in the first of these: most of its cell is sea.
const famous = [277248, cellAt(-9.14, 38.7), cellAt(12.3, 45.5), cellAt(29, 41.05), cellAt(-74, 40.7), cellAt(139.7, 35.6), cellAt(103.8, 1.4), cellAt(3.4, 6.5), cellAt(31.2, 30.1), cellAt(83, 25.3), cellAt(114.3, 30.6), cellAt(-60, -3.1), cellAt(18, 59.3), cellAt(-87.7, 41.9), cellAt(33, 0.1), cellAt(44.4, 32.5)];
const wet: number[] = [];
for (let cell = 0; cell < CELLS; cell++) if (earth.flags[cell] & Flag.Land && (earth.river[cell] || earth.flags[cell] & Flag.Coast)) wet.push(cell);
const sample = (every: number) => [...famous, ...wet.filter((_, i) => i % every === 5)].map((cell, i) => ({ cell, id: 1 + i * 7 }));

/** The place in one of the ages, with people enough to fill its streets. */
function place(cell: number, index: number): PlaceContext {
  const base = examplePlace(index, undefined, cell), population = [94, 900, 12000, 40000, 260000, 1600000][index];
  return { ...base, population, settlement: { ...base.settlement!, population, founded: -4000, port: true }, transport: { ...base.transport, port: true } };
}

describe('towns by the water', () => {
  test('stand on dry land, with room for their streets', () => {
    for (const { cell, id } of sample(60)) {
      const spot = geography.townSpot(cell, id);
      expect([cell, geography.onLand(spot.lon, spot.lat)]).toEqual([cell, true]);
      // Still in their own part of the map.
      expect(Math.abs(spot.lon - cellLon(cell))).toBeLessThan(0.126);
      expect(Math.abs(spot.lat - cellLat(cell))).toBeLessThan(0.126);
      expect(geography.townSpot(cell, id)).toEqual(spot);
    }
    // All the tries of this town fell in the sea, and it once stood there with land and water the wrong way round.
    for (let id = 0; id < 60; id++) {
      const spot = geography.townSpot(277248, id);
      expect([id, geography.onLand(spot.lon, spot.lat)]).toEqual([id, true]);
      expect(layoutFor('hearth', 277248, earth, -4000, true, spot).plots.length).toBeGreaterThan(150);
    }
  });

  test('no plot and no road lies in the sea, a lake or a river', () => {
    let plots = 0, bridges = 0, real = 0;
    const towns = sample(90);
    for (const { cell, id } of towns) {
      const spot = geography.townSpot(cell, id), deep = watered(spot), layout = layoutFor('hearth', cell, earth, -4000, false, spot);
      const found = (points: Point[]) => points.filter((p) => deep(p) > 0).length;
      const roads = layout.streets.filter((s) => !s.bridge).flatMap((s) => s.points);
      expect([cell, id, found(layout.plots), found(roads)]).toEqual([cell, id, 0, 0]);
      // Every bridge starts and ends on a bank.
      for (const s of layout.streets) {
        if (!s.bridge) continue;
        bridges++;
        expect([cell, id, found([s.points[0], s.points[s.points.length - 1]])]).toEqual([cell, id, 0]);
      }
      plots += layout.plots.length;
      if (layout.real) real++;
    }
    expect(towns.length).toBeGreaterThan(400);
    expect(plots / towns.length).toBeGreaterThan(250);
    expect(bridges).toBeGreaterThan(200);
    // Most shores are plain enough to be told by a line; the rest are read from the map.
    expect(real).toBeGreaterThan(20);
    expect(real).toBeLessThan(towns.length / 3);
  }, 60_000);

  test('nothing is built, driven or grazed in the water in any age', () => {
    let props = 0, carts = 0, beasts = 0;
    for (const { cell, id } of sample(900)) {
      const spot = geography.townSpot(cell, id), deep = watered(spot);
      let founded: Point | null = null;
      for (let age = 0; age < 6; age++) {
        const ground = new Ground(place(cell, age), earth, undefined, spot);
        const bridges = ground.layout.streets.filter((s) => s.bridge).flatMap((s) => s.points);
        const dry = (p: Point) => (deep(p) <= 0 && ground.depth(p.u, p.v) <= 0) || bridges.some((b) => Math.hypot(b.u - p.u, b.v - p.v) < 1.5);
        const sunk = ground.props.filter((p) => !AFLOAT.has(p.kind) && p.label !== 'ground' && !dry(p)).map((p) => p.kind);
        expect([cell, age, sunk]).toEqual([cell, age, []]);
        props += ground.props.length;
        // The same town all the way through.
        founded ??= ground.layout.landmark;
        expect(ground.layout.landmark).toEqual(founded);
        const weather = { season: 'Summer', sky: 'Clear', temperature: 18, day: 1, when: 0 } as never;
        for (const minute of [500, 720, 1000]) {
          const at = (p: { x: number; depth: number }): Point => ({ u: (p.depth + p.x / 16) / 2, v: (p.depth - p.x / 16) / 2 });
          const rolling = rigs(ground, weather, minute), grazing = herds(ground, weather, minute);
          expect([cell, age, rolling.filter((p) => !dry(at(p))).length, grazing.filter((p) => !dry(at(p))).length]).toEqual([cell, age, 0, 0]);
          carts += rolling.length;
          beasts += grazing.length;
        }
      }
    }
    expect(props).toBeGreaterThan(50_000);
    expect(carts).toBeGreaterThan(300);
    expect(beasts).toBeGreaterThan(300);
  }, 120_000);

  test('railways end at the shore and bridge only what has a far bank', () => {
    let tracks = 0, cut = 0;
    for (const { cell, id } of sample(40)) {
      const spot = geography.townSpot(cell, id), ground = new Ground(place(cell, 5), earth, undefined, spot);
      if (!ground.track) continue;
      const deep = watered(spot), [from, to] = ground.track;
      const wetAt = (t: number) => deep(ground.rail(t)) > 0;
      expect([cell, wetAt(from), wetAt(to)]).toEqual([cell, false, false]);
      let gap = 0, widest = 0;
      for (let t = from; t <= to; t += 0.25) widest = Math.max(widest, gap = wetAt(t) ? gap + 0.25 : 0);
      expect([cell, widest <= 12]).toEqual([cell, true]);
      expect(ground.stops.every((s) => s >= from && s <= to)).toBe(true);
      tracks++;
      if (from > -EXTENT || to < EXTENT) cut++;
    }
    expect(tracks).toBeGreaterThan(300);
    expect(cut).toBeGreaterThan(5);
  }, 120_000);

  test('roads and railways between towns stop at the shore', () => {
    const country = new Countryside(earth);
    const at = (points: number[]) => {
      const lon = (points[0] + points[2]) / 2, lat = (points[1] + points[3]) / 2;
      const camera = { lon, lat, width: 1200, height: 800, scale: 1000, scaleX: 1000, px: 1000, toWorld: (x: number, y: number) => [lon + (x - 600) / 1000, lat - (y - 400) / 1000] };
      const drawn: [number, number][] = [];
      let from = [0, 0];
      const c = new Proxy({}, {
        get: (_, key) => (x: number, y: number) => {
          if (key === 'lineTo') for (let i = 0; i <= 50; i++) drawn.push([lon + (from[0] + (x - from[0]) * i / 50 - 600) / 1000, lat - (from[1] + (y - from[1]) * i / 50 - 400) / 1000]);
          if (key === 'lineTo' || key === 'moveTo') from = [x, y];
        },
        set: () => true,
      });
      country.drawRoutes(c as never, camera as never, [{ kind: 'road', points, weight: 1 }] as never, 1);
      return drawn;
    };
    // Across the mouth of the Tiber's bay, across Lake Geneva, and over dry land.
    const coast = at([12.1, 41.95, 11.9, 41.6]), lake = at([6.5, 46.6, 6.55, 46.3]), dry = at([12.6, 42.2, 12.9, 42.5]);
    // A point may stand a hair off the line it was cut at.
    const sunk = (points: [number, number][]) => points.filter(([lon, lat]) => ![[0, 0], [0.003, 0], [-0.003, 0], [0, 0.003], [0, -0.003]].some(([x, y]) => geography.onLand(lon + x, lat + y))).length;
    expect([sunk(coast), sunk(lake), sunk(dry)]).toEqual([0, 0, 0]);
    expect(coast.length).toBeGreaterThan(0);
    expect(lake.length).toBeGreaterThan(51);
    expect(dry.length).toBe(51);
    expect(Math.min(...coast.map((p) => p[1]))).toBeGreaterThan(41.65);
  });

  test('nobody walks into the water of the map', () => {
    for (const cell of famous.slice(0, 8)) {
      for (const age of [2, 5]) {
        const spot = geography.townSpot(cell, 1), deep = watered(spot), where = place(cell, age);
        const stage = new Stage(where, earth, new StreetRegister(where.seed), undefined, { spot });
        const bridges = stage.ground.layout.streets.filter((s) => s.bridge).flatMap((s) => s.points);
        let seen = 0, wading = 0;
        for (let minute = 300; minute < 1440; minute += 15) {
          for (let i = 0; i < stage.walkers.length; i += 5) {
            const w = stage.walkers[i];
            position(w, minute, stage.ground);
            if (w.indoors || w.ride === 'rail') continue;
            seen++;
            if (deep(w) > 0.2 && !bridges.some((p) => Math.hypot(p.u - w.u, p.v - w.v) < 1.4)) wading++;
          }
        }
        expect(seen).toBeGreaterThan(200);
        expect([cell, age, wading]).toEqual([cell, age, 0]);
      }
    }
  }, 120_000);
});
