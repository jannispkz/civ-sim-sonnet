/**
 * Whether a world like real history grows into something that could have happened: one long run
 * of one seed, looked at on the way.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { EdgeKind } from '../src/history/geo.ts';
import { T } from '../src/history/techs.ts';
import { TODAY } from '../src/shared/time.ts';

const earth = readEarth();
const engine = createEngine(earth, 'hearth');
const w = engine.world;
const geo = w.geo;

const inAmericas = (p: number) => geo.pLon[p] < -32 && geo.pLon[p] > -170 && geo.pLat[p] < 72 && !(geo.pLat[p] > 58 && geo.pLon[p] > -75);

const within = (p: number, south: number, north: number, west: number, east: number) => geo.pLat[p] >= south && geo.pLat[p] < north && geo.pLon[p] >= west && geo.pLon[p] < east;

const seen = {
  /** At 1 CE: the middle year farming reached the farmable parts of a country, and who lived where. */
  france: 0,
  britain: 0,
  kyushu: 0,
  easternHonshu: 0,
  southAmerica: 0,
  /** North Africa west of Egypt, which the valley of the Nile would otherwise speak for. */
  westOfEgypt: 0,
  australianFarms: 0,
  /** The share of the people of the Americas who answer to a colony or to a capital across the ocean in 1500. */
  ruledFromAfar: 0,
  statesAt1500: 0,
  dictatorsAt1500: 0,
  /** The years in which a great war broke out. */
  greatWars: [] as number[],
  /** The most of mankind any one state held after 1000. */
  largestState: 0,
  /** The larger states that had townsfolk but no town for a capital, by the year they were seen. */
  withoutSeat: [] as string[],
};

function lookAtSeats(): void {
  for (const id of w.s.alive) {
    const state = w.s.polities[id - 1];
    if (state.pop > 0.01 * w.s.worldPop && state.townsfolk > 0 && !w.cityOf(state.capital)) seen.withoutSeat.push(`${state.name} in ${Math.round(w.s.year)}`);
  }
}

function watchStates(): void {
  for (const id of w.s.alive) seen.largestState = Math.max(seen.largestState, w.s.polities[id - 1].pop / w.s.worldPop);
}

function lookAbroad(): void {
  let all = 0;
  let theirs = 0;
  for (let p = 0; p < geo.P; p++) {
    if (!inAmericas(p)) continue;
    all += w.pPop[p];
    const state = w.polity(w.owner[p]);
    if (state && (state.government === 'colony' || !inAmericas(state.capital))) theirs += w.pPop[p];
  }
  seen.ruledFromAfar = theirs / all;
}

function farmedBy(south: number, north: number, west: number, east: number): number {
  const years: number[] = [];
  for (let p = 0; p < geo.P; p++) if (geo.pCropOk[p] && within(p, south, north, west, east)) years.push(w.farmSince[p]);
  return years.sort((a, b) => a - b)[years.length >> 1];
}

function people(south: number, north: number, west: number, east: number): number {
  let sum = 0;
  for (let p = 0; p < geo.P; p++) if (within(p, south, north, west, east)) sum += w.pPop[p];
  return sum;
}

beforeAll(() => {
  engine.advanceTo(1);
  seen.france = farmedBy(43, 51, -5, 8);
  seen.britain = farmedBy(50, 57, -8, 2);
  seen.kyushu = farmedBy(31, 34, 129.3, 132);
  seen.easternHonshu = farmedBy(35, 41.5, 138.3, 142.2);
  seen.southAmerica = people(-56, 12, -82, -34);
  seen.westOfEgypt = people(28, 37.5, -12, 12);
  for (let p = 0; p < geo.P; p++) if (within(p, -39, -11, 112, 154) && w.uses(p, T.farming)) seen.australianFarms++;
  engine.advanceTo(1500);
  lookAbroad();
  seen.statesAt1500 = w.s.alive.length;
  seen.dictatorsAt1500 = w.s.alive.filter((id) => ['dictatorship', 'one-party state'].includes(w.s.polities[id - 1].government)).length;
  let wars = w.s.greatWars;
  for (let year = 1500; year < TODAY; year += 5) {
    engine.advanceTo(Math.min(TODAY, year + 5));
    watchStates();
    if (year % 50 === 0) lookAtSeats();
    if (w.s.greatWars > wars) seen.greatWars.push(w.s.year);
    wars = w.s.greatWars;
  }
}, 900_000);

describe('the first farmers', () => {
  test('reach western Europe thousands of years before the common era', () => {
    expect(seen.france).toBeLessThan(-3500);
    expect(seen.britain).toBeLessThan(-2000);
  });

  test('reach Japan late, over the water and against rich shores, in the last two thousand years before the common era', () => {
    expect(seen.kyushu).toBeGreaterThan(-2500);
    expect(seen.kyushu).toBeLessThan(0);
    expect(seen.easternHonshu).toBeGreaterThan(-1500);
  });

  test('never reach Australia', () => {
    expect(seen.australianFarms).toBe(0);
  });

  test('leave people roughly where they were at 1 CE', () => {
    expect(seen.southAmerica).toBeLessThan(18e6);
    expect(seen.westOfEgypt).toBeGreaterThan(1e6);
  });
});

describe('the two halves of the world', () => {
  test('ships can cross the ocean from many shores', () => {
    let lanes = 0;
    for (let p = 0; p < geo.P; p++) {
      if (geo.pGroup[p] !== geo.mainland) continue;
      for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (geo.edgeKind[e] === EdgeKind.Ocean && inAmericas(geo.edgeTo[e])) lanes++;
    }
    expect(lanes).toBeGreaterThan(20);
  });

  test('the old world takes land in the Americas and ships captives there', () => {
    expect(seen.ruledFromAfar).toBeGreaterThan(0.1);
    expect(w.s.shipped).toBeGreaterThan(500_000);
  });

  test('a crop from across the ocean lands on a continent, not on an offshore island', () => {
    const news = w.s.events.find((event) => event.text.includes('far side of the ocean'))!;
    expect(news).toBeDefined();
    expect(geo.pGroup[geo.prov[geo.landOf[news.cell]]]).toBeGreaterThan(0);
  });
});

describe('states', () => {
  test('stay few and without strongmen before people follow politics', () => {
    expect(seen.statesAt1500).toBeLessThan(300);
    expect(seen.dictatorsAt1500).toBe(0);
  });

  test('are ruled from a town wherever they have one', () => {
    expect(seen.withoutSeat).toEqual([]);
  });

  test('fight no great war before the age of engines is old', () => {
    for (const year of seen.greatWars) expect(year).toBeGreaterThan(1880);
  });

  test('never gather most of mankind under one government', () => {
    expect(seen.largestState).toBeLessThan(0.4);
  });
});

describe('the world today', () => {
  test('is as many, as rich and as long lived as the real one, within a fifth or so', () => {
    const today = engine.stats();
    expect(today.population).toBeGreaterThan(7.6e9);
    expect(today.population).toBeLessThan(8.8e9);
    expect(today.incomePerHead).toBeGreaterThan(14_000);
    expect(today.incomePerHead).toBeLessThan(23_000);
    expect(today.lifeExpectancy).toBeGreaterThan(69);
    expect(today.lifeExpectancy).toBeLessThan(76);
  });

  test('has no state much larger than the largest real one', () => {
    const areas = w.s.alive.map((id) => w.s.polities[id - 1].area);
    expect(Math.max(...areas)).toBeLessThan(21e6);
  });

  test('has seen one to three great wars', () => {
    expect(seen.greatWars.length).toBeGreaterThanOrEqual(1);
    expect(seen.greatWars.length).toBeLessThanOrEqual(3);
  });
});

describe('faiths', () => {
  test('a few of them grow into faiths of the whole world', () => {
    const sizes = w.s.faiths.map((faith) => faith.followers / w.s.worldPop).sort((a, b) => b - a);
    expect(sizes[0]).toBeGreaterThan(0.15);
    expect(sizes[0] + sizes[1] + sizes[2]).toBeGreaterThan(0.35);
  });
});

describe('a world saved by an older version', () => {
  test('with fewer ways across the water, still loads and goes on', () => {
    const young = createEngine(earth, 'hearth');
    young.advanceTo(-9000);
    const old = shorten(young.save(), ['edgeDays', 'contact'], 400);
    const back = createEngine(earth, 'hearth', old);
    expect(back.world.s.year).toBe(young.world.s.year);
    back.advanceTo(-8900);
    expect(back.world.s.worldPop).toBeGreaterThan(0);
  }, 60_000);
});

/** The same save as an engine with a smaller map of routes would have written it. */
function shorten(bytes: Uint8Array, names: string[], by: number): Uint8Array {
  const pad = (n: number) => Math.ceil(n / 8) * 8;
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length))) as { state: unknown; arrays: [string, number][] };
  const parts: Uint8Array[] = [];
  let at = 12 + pad(length);
  for (const entry of head.arrays) {
    const size = entry[1];
    if (names.includes(entry[0])) entry[1] = size - by;
    const part = new Uint8Array(pad(entry[1]));
    part.set(bytes.subarray(at, at + entry[1]));
    parts.push(part);
    at += pad(size);
  }
  const text = new TextEncoder().encode(JSON.stringify(head));
  const out = new Uint8Array(12 + pad(text.length) + parts.reduce((sum, part) => sum + part.length, 0));
  out.set(bytes.subarray(0, 8));
  new DataView(out.buffer).setUint32(8, text.length, true);
  out.set(text, 12);
  let to = 12 + pad(text.length);
  for (const part of parts) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}
