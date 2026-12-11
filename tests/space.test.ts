/**
 * The Moon and Mars: their features and pictures, where history puts people there, and what a
 * settlement looks like close up.
 */
import { describe, expect, test } from 'bun:test';
import { createCanvas } from '@napi-rs/canvas';
import { BODIES } from '../src/space/bodies.ts';
import { OrbitCamera } from '../src/space/camera.ts';
import { along, isPolar, outpost, spiral, type Outpost, type Part } from '../src/space/outpost.ts';
import { drawOutpost, pickAt, sunFor, toGround, toScreen, type GroundView } from '../src/space/outpostArt.ts';
import { constraints, homeGrown, launchWindow, powerOf, settlements, ships, supplied, WINDOW_YEARS, type Settlement } from '../src/space/settlements.ts';
import { drawSurface, sample } from '../src/space/surface.ts';
import type { FutureInfo, SpaceInfo } from '../src/shared/world.ts';

const space = (more: Partial<SpaceInfo> = {}): SpaceInfo => ({ ports: 3, colonies: true, fusion: 0, moon: { name: 'Tycho Base', landed: 2071, since: 2080 }, mars: { name: 'Ares', landed: 2120, since: 2140 }, ...more });
const future = (moon: number, mars: number, more: Partial<SpaceInfo> = {}): FutureInfo => ({ moon, mars, space: space(more) }) as FutureInfo;
const total = (list: Settlement[]) => list.reduce((sum, s) => sum + s.population, 0);

describe('the two worlds', () => {
  const moon = drawSurface('moon', 512);
  const mars = drawSurface('mars', 512);
  const named = (body: 'moon' | 'mars', name: string) => BODIES[body].features.find((f) => f.name === name)!;

  test('have their great features in their real places', () => {
    expect(named('moon', 'Tycho').lat).toBeCloseTo(-43.3, 0);
    expect(named('moon', 'Copernicus').lon).toBeCloseTo(-20.1, 0);
    expect(named('mars', 'Olympus Mons').lat).toBeCloseTo(18.7, 0);
    expect(named('mars', 'Olympus Mons').lon).toBeCloseTo(-133.8, 0);
    expect(named('mars', 'Hellas Planitia').lat).toBeLessThan(-30);
    expect(named('mars', 'Valles Marineris').size).toBeGreaterThan(3000);
    for (const body of ['moon', 'mars'] as const) {
      for (const f of BODIES[body].features) {
        expect(Math.abs(f.lat)).toBeLessThanOrEqual(90);
        expect(Math.abs(f.lon)).toBeLessThanOrEqual(180);
      }
    }
  });

  test('are drawn with dark seas, high volcanoes and deep basins where those are', () => {
    // Mare Imbrium is far darker than the southern highlands.
    expect(sample(moon, 34, -17).r).toBeLessThan(sample(moon, -30, 10).r - 25);
    expect(sample(mars, 18.7, -133.8).km).toBeGreaterThan(sample(mars, 0, -20).km + 8);
    expect(sample(mars, -42, 70).km).toBeLessThan(sample(mars, -42, 20).km - 3);
    expect(sample(mars, -11, -70).km).toBeLessThan(sample(mars, -20, -70).km - 6);
  });

  test('are drawn the same every time', () => {
    expect(drawSurface('moon', 256).pixels).toEqual(drawSurface('moon', 256).pixels);
  });

  test('turn under the pointer and give back the place that is seen', () => {
    const camera = new OrbitCamera();
    camera.resize(1200, 800);
    camera.flyTo(20, -70, camera.whole, 0);
    const middle = camera.see(600, 400)!;
    expect(middle[0]).toBeCloseTo(20, 4);
    expect(middle[1]).toBeCloseTo(-70, 4);
    const there = camera.locate(35, -50);
    const back = camera.see(there.x, there.y)!;
    expect(back[0]).toBeCloseTo(35, 3);
    expect(back[1]).toBeCloseTo(-50, 3);
    expect(camera.see(5, 5)).toBeNull();
  });
});

describe('settlements', () => {
  test('are nowhere until history gets there', () => {
    expect(settlements('moon', 'a', undefined)).toEqual([]);
    expect(settlements('moon', 'a', { moon: 0, mars: 0 } as FutureInfo)).toEqual([]);
  });

  test('show a landing, and a ruin once everyone has gone', () => {
    const landed = settlements('moon', 'a', future(0, 0, { moon: { name: '', landed: 2071 } }));
    expect(landed.map((s) => s.stage)).toEqual(['landing']);
    const left = settlements('moon', 'a', future(0, 0, { moon: { name: '', landed: 2071, since: 2080 } }));
    expect(left.map((s) => s.stage)).toEqual(['ruin']);
  });

  test('start at one named place and spread as people grow, holding everyone the history counts', () => {
    const small = settlements('moon', 'a', future(60, 0));
    expect(small).toHaveLength(1);
    expect(small[0]).toMatchObject({ name: 'Tycho Base', stage: 'outpost', first: true });
    expect(small[0].site.ice).toBe(true);
    let count = 1;
    for (const people of [1000, 20_000, 500_000]) {
      const list = settlements('moon', 'a', future(people, 0));
      expect(list.length).toBeGreaterThanOrEqual(count);
      expect(total(list)).toBe(people);
      expect(list[0].site.id).toBe(small[0].site.id);
      count = list.length;
    }
    expect(count).toBeGreaterThan(5);
    expect(total(settlements('mars', 'a', future(0, 3_000_000)))).toBe(3_000_000);
  });

  test('differ from one world to another and stay put within one', () => {
    const plan = (seed: string) => settlements('mars', seed, future(0, 40_000)).map((s) => `${s.site.id}:${s.population}`).join();
    expect(plan('a')).toBe(plan('a'));
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f'].map(plan)).size).toBeGreaterThan(3);
  });

  test('live by what is there: light, ice, shelter, ships and what Earth still sends', () => {
    const polar = settlements('moon', 'a', future(100, 0))[0];
    expect(powerOf(polar, future(100, 0))).toBe('sunlight');
    const mars = settlements('mars', 'a', future(0, 100))[0];
    expect(powerOf(mars, future(0, 100))).toBe('fission');
    expect(powerOf({ ...mars, population: 5000 }, future(0, 5000, { fusion: 0.6 }))).toBe('fusion');
    expect(homeGrown(100, future(0, 100))).toBeLessThan(homeGrown(50_000, future(0, 50_000)));
    expect(supplied(future(0, 100, { ports: 0 }))).toBe(false);
    expect(ships('moon', 2200, future(100, 0, { closed: true }))).toContain('wreckage');
    const lines = constraints(mars, 2150, future(0, 100)).map((c) => c.label);
    expect(lines).toEqual(['Power', 'Water', 'Shelter', 'Earth', 'Ships']);
  });

  test('wait for Mars and Earth to stand right', () => {
    // A real window opened late in 2026, and one every 26 months after.
    expect(launchWindow(2026.88).state).toBe('open');
    expect(launchWindow(2026.88 + WINDOW_YEARS * 40).state).toBe('open');
    expect(launchWindow(2027.2).state).toBe('transit');
    expect(launchWindow(2028).state).toBe('waiting');
  });
});

describe('close up', () => {
  const at = (people: number, year = 2150, more: Partial<SpaceInfo> = {}) => {
    const f = future(0, people, more);
    return outpost(settlements('mars', 'a', f)[0], 'a', f, year, []);
  };
  const kinds = (plan: Outpost) => new Set(plan.parts.map((p) => p.kind));
  const place = (p: Part) => `${p.kind}@${p.x.toFixed(2)},${p.y.toFixed(2)}`;

  test('has habitats, farms, power, a landing field, vehicles and people at work', () => {
    const plan = at(120);
    for (const kind of ['habitat', 'greenhouse', 'reactor', 'pad', 'drill', 'tank', 'dish'] as const) expect(kinds(plan)).toContain(kind);
    expect(plan.movers.length).toBeGreaterThan(1);
    expect(new Set(plan.workers.map((w) => w.task)).size).toBeGreaterThan(3);
    expect(plan.places.map((p) => p.name)).toEqual(['Homes', 'Farms', 'Power', 'Landing field', 'Ice works']);
  });

  test('adds to itself as it grows, and moves nothing already built', () => {
    const small = at(60);
    const big = at(140);
    const standing = new Set(big.parts.map(place));
    const lost = small.parts.filter((p) => p.kind !== 'printer' && !standing.has(place(p)));
    expect(lost).toEqual([]);
    expect(big.parts.length).toBeGreaterThan(small.parts.length);
    expect(big.workers.length).toBeGreaterThan(small.workers.length);
  });

  test('is dome cities when it is large', () => {
    expect(kinds(at(2_000_000))).toContain('dome');
    expect(kinds(at(120))).not.toContain('dome');
  });

  test('has ships waiting only between windows, and none when none can come', () => {
    expect(kinds(at(500, 2028))).toContain('ship');
    expect(kinds(at(500, 2028, { ports: 0 }))).not.toContain('ship');
    expect(kinds(at(500, 2028, { ports: 0 }))).not.toContain('printer');
  });

  test('is a lander and a flag after a first visit, and still after everyone has gone', () => {
    const visit = future(0, 0, { mars: { name: '', landed: 2120 } });
    const first = outpost(settlements('mars', 'a', visit)[0], 'a', visit, 2121, []);
    expect([...kinds(first)]).toEqual(['lander', 'flag']);
    expect(first.workers.length).toBe(2);
    const left = future(0, 0, { mars: { name: '', landed: 2120, since: 2140 } });
    const ruin = outpost(settlements('mars', 'a', left)[0], 'a', left, 2200, []);
    expect(ruin.workers).toEqual([]);
    expect(ruin.parts.length).toBeGreaterThan(5);
  });

  test('moves its vehicles out and back along their road', () => {
    const path = [0, 0, 100, 0];
    expect(along(path, 10, 0, 5)).toMatchObject({ x: 50, y: 0, going: true });
    expect(along(path, 10, 0, 11).going).toBe(false);
    expect(along(path, 10, 0, 18).x).toBeCloseTo(50);
    expect(new Set(Array.from({ length: 37 }, (_, i) => spiral(i).map((v) => v.toFixed(2)).join())).size).toBe(37);
  });
});

describe('the drawing of a settlement', () => {
  test('draws every kind of place, by day, by night, in a storm and abandoned', () => {
    const canvas = createCanvas(640, 400);
    const g = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    const grown = future(3_000_000, 3_000_000, { fusion: 0.6 });
    const small = future(900, 900);
    const drawn = new Set<string>();
    for (const f of [grown, small]) {
      for (const body of ['moon', 'mars'] as const) {
        for (const settlement of settlements(body, 'a', f)) {
          const plan = outpost(settlement, 'a', f, 2150, []);
          for (const part of plan.parts) drawn.add(part.kind);
          const view: GroundView = { x: 0, y: 0, scale: 0.6, width: 640, height: 400 };
          for (const seconds of [0, 90, 160]) drawOutpost(g, view, plan, body, seconds, { ...sunFor(body, isPolar(settlement), seconds), dust: seconds ? 0.5 : 0 }, settlement.stage === 'ruin');
        }
      }
    }
    for (const kind of ['habitat', 'dome', 'greenhouse', 'mast', 'array', 'reactor', 'fusion', 'pad', 'drill', 'tank', 'printer', 'dish', 'antenna', 'pit', 'workshop']) expect(drawn).toContain(kind);
  });

  test('finds what is under the pointer', () => {
    const f = future(0, 200);
    const plan = outpost(settlements('mars', 'a', f)[0], 'a', f, 2150, []);
    const view: GroundView = { x: 0, y: 0, scale: 4, width: 800, height: 600 };
    const [gx, gy] = toGround(view, ...toScreen(view, 12, -7));
    expect(gx).toBeCloseTo(12);
    expect(gy).toBeCloseTo(-7);
    const pad = plan.parts.find((p) => p.kind === 'pad')!;
    const there = { ...view, x: pad.x + 14, y: pad.y };
    expect(pickAt(plan, there, ...toScreen(there, pad.x + 14, pad.y), 0)).not.toBeNull();
    expect(pickAt(plan, { ...view, x: 5000 }, 400, 300, 0)).toBeNull();
  });
});
