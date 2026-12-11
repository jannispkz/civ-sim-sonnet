import { describe, expect, test } from 'bun:test';
import { createCanvas } from '@napi-rs/canvas';
import { ATLAS_SCALE, Camera, MAX_SCALE } from '../src/atlas/camera.ts';
import { plots } from '../src/atlas/ground.ts';
import { Labels } from '../src/atlas/labels.ts';
import { RAMPS, densityToUnit, incomeToUnit, rampColor, tint, unitToIncome } from '../src/atlas/layers.ts';
import { geographyOf } from '../src/shared/geography.ts';
import { buildRoutes, placeCities, routeSignature, segmentRuns, sortSegments, stateShapes, townReach } from '../src/atlas/scene.ts';
import { readEarth } from '../src/earth/node.ts';
import { Flag } from '../src/shared/earth.ts';
import { cellAt, cellLat, cellLon } from '../src/shared/grid.ts';
import { Rng } from '../src/shared/rng.ts';
import type { CityInfo, Route, WorldSnapshot } from '../src/shared/world.ts';

const earth = await readEarth();
const onLand = (lon: number, lat: number): boolean => (earth.flags[cellAt(lon, lat)] & Flag.Land) !== 0;

function camera(width = 1280, height = 720): Camera {
  const c = new Camera();
  c.resize(width, height);
  return c;
}

/** Lets a camera's easing run out. */
function settle(c: Camera, seconds = 3): void {
  for (let i = 0; i < seconds * 60; i++) c.update(1 / 60);
}

describe('the camera', () => {
  test('turns places into screen points and back', () => {
    const c = camera();
    for (const view of [
      { lon: 0, lat: 0, scale: c.minScale },
      { lon: 12, lat: 45, scale: 40 },
      { lon: -122, lat: 37, scale: 600 },
    ]) {
      c.view = view;
      const [x, y] = c.toScreen(view.lon + 1 / view.scale, view.lat - 2 / view.scale);
      const [lon, lat] = c.toWorld(x, y);
      expect(lon).toBeCloseTo(view.lon + 1 / view.scale, 5);
      expect(lat).toBeCloseTo(view.lat - 2 / view.scale, 5);
    }
  });

  test('zooms about the pointer', () => {
    const c = camera();
    c.view = { lon: 10, lat: 40, scale: 20 };
    const before = c.toWorld(900, 200);
    c.zoomAt(900, 200, 4);
    settle(c);
    const after = c.toWorld(900, 200);
    expect(c.scale).toBeCloseTo(80, 0);
    expect(after[0]).toBeCloseTo(before[0], 2);
    expect(after[1]).toBeCloseTo(before[1], 2);
  });

  test('stops at the whole planet and at the closest view', () => {
    const c = camera();
    c.zoomAt(640, 360, 1e-9);
    settle(c);
    expect(c.scale).toBeCloseTo(c.outerScale, 5);
    expect(c.curl).toBe(1);
    c.zoomAt(640, 360, 1e9);
    settle(c);
    expect(c.scale).toBeCloseTo(MAX_SCALE, 3);
  });

  test('flies from the whole world to a doorstep without losing the way', () => {
    const c = camera();
    c.view = { lon: -100, lat: 40, scale: c.minScale };
    c.flyTo(27.53, 44.32, MAX_SCALE * 0.7);
    let last = c.scale;
    let away = Infinity;
    for (let i = 0; i < 400 && c.moving; i++) {
      c.update(1 / 60);
      // The goal never runs off the screen again once the view has come close.
      if (c.scale > 2000) {
        const [x, y] = c.toScreen(27.53, 44.32);
        away = Math.hypot(x - 640, y - 360);
        expect(away).toBeLessThan(1600);
      }
      expect(c.scale).toBeGreaterThan(last * 0.8);
      last = c.scale;
    }
    expect(away).toBeLessThan(1);
    expect(c.scale).toBeCloseTo(MAX_SCALE * 0.7, 0);
  });

  test('comes up to a ceiling while one is set, and follows a moving place', () => {
    const c = camera();
    c.view = { lon: 12, lat: 45, scale: 30000 };
    c.limit(ATLAS_SCALE);
    settle(c, 5);
    expect(c.scale).toBeCloseTo(ATLAS_SCALE, 0);
    c.zoomAt(640, 360, 50);
    settle(c);
    expect(c.scale).toBeCloseTo(ATLAS_SCALE, 0);
    c.limit(MAX_SCALE);
    c.view = { lon: 12, lat: 45, scale: 30000 };
    for (let i = 0; i < 120; i++) c.track(12.001, 45.001, 1 / 60);
    const [x, y] = c.toScreen(12.001, 45.001);
    expect(Math.hypot(x - 640, y - 360)).toBeLessThan(1);
    // A drag lets go of it.
    c.grab(100, 100);
    c.drag(160, 100, 0.02);
    expect(c.tracked).toBeNull();
    c.release();
  });

  test('flies to a place and brings it to the middle of the free space', () => {
    const c = camera();
    c.inset = { top: 0, right: 372, bottom: 92, left: 0 };
    c.flyTo(100, 30, 50, 1);
    expect(c.moving).toBe(true);
    settle(c, 2);
    expect(c.moving).toBe(false);
    const [lon, lat] = c.toWorld(...c.focus);
    expect(lon).toBeCloseTo(100, 3);
    expect(lat).toBeCloseTo(30, 3);
    expect(c.scale).toBeCloseTo(50, 3);
  });
});

describe('the ground close up', () => {
  const farmed = { year: 1200, cells: { farmed: new Uint8Array(earth.biome.length).fill(180), forest: new Uint8Array(earth.biome.length), urban: new Uint8Array(earth.biome.length) } } as unknown as WorldSnapshot;

  test('has fields that are fixed to the Earth, whichever window asks for them', () => {
    const small = plots(earth, farmed, 2, 47, 2.1, 47.1);
    const large = plots(earth, farmed, 1.9, 46.9, 2.2, 47.2);
    expect(small.length).toBeGreaterThan(0);
    for (const plot of small) expect(large.find((p) => p.id[0] === plot.id[0] && p.id[1] === plot.id[1])).toEqual(plot);
  });

  test('is built up further round more people, and further again once towns spread out', () => {
    expect(townReach(1_000_000, 1200)).toBeGreaterThan(townReach(10_000, 1200));
    expect(townReach(1_000_000, 2000)).toBeGreaterThan(townReach(1_000_000, 1200));
  });
});

describe('lines', () => {
  const rng = new Rng('lines');
  const count = 4000;
  const data = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) {
    const lon = rng.next() * 360 - 180;
    const lat = rng.next() * 160 - 80;
    data.set([lon, lat, lon + (rng.next() - 0.5) * 6, lat + (rng.next() - 0.5) * 4, 0, rng.next(), 0, 0], i * 8);
  }
  const sorted = sortSegments(data, [0.6, 0.25]);

  test('are kept, every one, when sorted', () => {
    expect(sorted.data.length).toBe(data.length);
    const sum = (a: Float32Array): number => a.reduce((s, v) => s + v, 0);
    expect(sum(sorted.data)).toBeCloseTo(sum(data), 0);
  });

  test('a view draws all the lines it can see and heavy enough, and each once', () => {
    for (const [west, east, least] of [
      [-180, 180, 0],
      [5, 20, 0],
      [5, 20, 0.6],
      [100, 140, 0.25],
      [-185, -170, 0.4],
    ]) {
      const runs = segmentRuns(sorted, west, east, least);
      const drawn = new Set<number>();
      for (let r = 0; r < runs.length; r += 2) {
        for (let i = runs[r]; i < runs[r] + runs[r + 1]; i++) {
          expect(drawn.has(i)).toBe(false);
          drawn.add(i);
        }
      }
      for (let i = 0; i < count; i++) {
        const a = sorted.data[i * 8];
        const b = sorted.data[i * 8 + 2];
        const visible = Math.max(a, b) >= west && Math.min(a, b) <= east && sorted.data[i * 8 + 5] >= least;
        if (visible) expect(drawn.has(i)).toBe(true);
      }
      // A narrow view leaves most of the world out.
      if (east - west < 60) expect(drawn.size).toBeLessThan(count / 2);
    }
  });
});

describe('routes and settlements', () => {
  const rng = new Rng('routes');
  const routes: Route[] = Array.from({ length: 600 }, (_, i) => {
    const lon = rng.next() * 300 - 150;
    const lat = rng.next() * 100 - 50;
    return { kind: (['track', 'road', 'rail', 'sea', 'air'] as const)[i % 5], weight: rng.next(), points: [lon, lat, lon + 4, lat + 2, lon + 9, lat + 1] };
  });

  test('never carry more markers than asked for', () => {
    const scene = buildRoutes(routes, { samples: 24, maxRows: 400, maxMarkers: 500 });
    expect(scene.markerCount).toBeGreaterThan(100);
    expect(scene.markerCount).toBeLessThanOrEqual(500);
    expect(scene.rows).toBeLessThanOrEqual(400);
    expect(scene.segments.road.length).toBe(120 * 2 * 8);
    const crowd = buildRoutes(routes, { samples: 24, maxRows: 400, maxMarkers: 30000, exact: true });
    expect(crowd.markerCount).toBe(30000);
  });

  test('have a fingerprint that changes when they do', () => {
    const before = routeSignature(routes);
    expect(routeSignature(routes.slice())).toBe(before);
    expect(routeSignature(routes.slice(1))).not.toBe(before);
  });

  test('show the great cities first as the map closes in', () => {
    const cities: CityInfo[] = Array.from({ length: 400 }, (_, i) => ({
      id: i + 1,
      name: `Town ${i}`,
      cell: cellAt(10 + (i % 20) * 0.5, 45 + Math.floor(i / 20) * 0.5),
      population: Math.round(2_000_000 / (i + 1)),
      kind: i < 3 ? 'metropolis' : i < 40 ? 'city' : i < 150 ? 'town' : 'village',
      polity: 1,
      founded: -500,
      capital: i === 0,
      port: false,
      walled: false,
      ruined: false,
    }));
    const placed = placeCities(cities, 1500, geographyOf(earth));
    expect(placed.length).toBe(400);
    const least = (from: number, to: number): number => Math.min(...placed.slice(from, to).map((p) => p.minPx));
    const largest = placed.find((p) => p.city.id === 1)!;
    expect(largest.minPx).toBeLessThanOrEqual(least(0, 400));
    const shownAt = (px: number): number => placed.filter((p) => p.minPx <= px).length;
    expect(shownAt(4)).toBeLessThan(shownAt(40));
    expect(shownAt(40)).toBeLessThan(shownAt(400));
    expect(shownAt(MAX_SCALE)).toBe(400);
  });
});

describe('names on the map', () => {
  test('writes the name of a state whose middle lies outside it by its capital', () => {
    // Two lands with a gap between them, and the capital in the western one.
    const land = Int32Array.from([cellAt(10, 45), cellAt(30, 45)]);
    const polity = new Uint16Array(earth.flags.length);
    for (const c of land) polity[c] = 1;
    const world = { cells: { polity }, polities: [{ id: 1, capital: land[0] }], cities: [] } as unknown as WorldSnapshot;
    const [shape] = stateShapes(world, land);
    expect(shape.lon).toBe(cellLon(land[0]));
    expect(shape.lat).toBe(cellLat(land[0]) + 0.6);
  });

  const labels = new Labels(earth, 2048, 1, onLand, (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement);

  const boxes = (c: Camera): { text: number; left: number; right: number; top: number; bottom: number }[] => {
    const out = [];
    for (let i = 0; i < labels.count; i++) {
      const d = labels.data.subarray(i * 10, i * 10 + 10);
      // Names that run along a river are slanted; their boxes say little.
      if (d[9] !== 0) continue;
      const [x, y] = c.toScreen(d[0], d[1]);
      const cx = x + d[2];
      const cy = y - d[3];
      out.push({ text: i, left: cx - d[6] / 2, right: cx + d[6] / 2, top: cy - d[7] / 2, bottom: cy + d[7] / 2 });
    }
    return out;
  };

  test('show the oceans from afar and more as the map closes in', () => {
    const c = camera();
    c.view = { lon: 10, lat: 20, scale: c.minScale };
    for (let i = 0; i < 40; i++) labels.update(c, i * 100, 0.1, true);
    const far = labels.visible();
    expect(far).toContain('Pacific Ocean');
    expect(far).toContain('Atlantic Ocean');
    c.view = { lon: 12, lat: 44, scale: 60 };
    for (let i = 40; i < 80; i++) labels.update(c, i * 100, 0.1, true);
    const near = labels.visible();
    expect(near.length).toBeGreaterThan(5);
    expect(near).not.toContain('Pacific Ocean');
    expect(near.some((name) => !far.includes(name))).toBe(true);
  });

  test('never lie on top of one another', () => {
    const c = camera();
    for (const view of [
      { lon: 10, lat: 20, scale: c.minScale },
      { lon: 12, lat: 44, scale: 30 },
      { lon: 100, lat: 15, scale: 90 },
    ]) {
      c.view = view;
      for (let i = 0; i < 40; i++) labels.update(c, 1e6 + view.scale * 1e4 + i * 100, 0.1, true);
      const all = boxes(c);
      expect(all.length).toBeGreaterThan(3);
      // The pictures of the names carry a soft halo; it is the letters that must not touch.
      const pad = 4;
      for (let a = 0; a < all.length; a++) {
        for (let b = a + 1; b < all.length; b++) {
          const apart = all[a].right - pad <= all[b].left + pad || all[b].right - pad <= all[a].left + pad || all[a].bottom - pad <= all[b].top + pad || all[b].bottom - pad <= all[a].top + pad;
          expect(apart).toBe(true);
        }
      }
    }
  });
});

describe('colour scales', () => {
  test('rise with what they measure', () => {
    expect(densityToUnit(0.01)).toBeLessThan(densityToUnit(1));
    expect(densityToUnit(1)).toBeLessThan(densityToUnit(1000));
    expect(densityToUnit(1e9)).toBe(1);
    expect(unitToIncome(incomeToUnit(4200))).toBeCloseTo(4200, 0);
    expect(incomeToUnit(100000)).toBe(1);
  });

  test('run from the first stop to the last', () => {
    expect(rampColor(RAMPS.population, 0)).toEqual(RAMPS.population[0]);
    const end = rampColor(RAMPS.population, 1);
    for (let k = 0; k < 3; k++) expect(end[k]).toBeCloseTo(RAMPS.population[4][k], 0);
    for (const hue of [0, 62, 200, 310]) for (const channel of tint(hue)) expect(channel).toBeGreaterThan(60);
  });
});
