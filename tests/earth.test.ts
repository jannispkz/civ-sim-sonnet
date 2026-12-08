import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { Biome, CROPS, Flag, cropBit, resourceBit } from '../src/shared/earth.ts';
import { CELLS, cellAreaKm2, cellAt, cellLat, cellLon, distanceKm } from '../src/shared/grid.ts';
import { roll } from '../src/shared/rng.ts';
import { formatYear, START_YEAR } from '../src/shared/time.ts';

const earth = readEarth();
const at = (lon: number, lat: number) => cellAt(lon, lat);
const isLand = (c: number) => (earth.flags[c] & Flag.Land) !== 0;

describe('the baked Earth', () => {
  test('has land and sea in the right places', () => {
    expect(isLand(at(2.35, 48.85))).toBe(true); // Paris
    expect(isLand(at(-30, 30))).toBe(false); // mid Atlantic
    expect(earth.biome[at(15, 23)]).toBe(Biome.Desert); // Sahara
    expect(earth.biome[at(-65, -4)]).toBe(Biome.Jungle); // Amazon
    expect(earth.elevation[at(86.9, 27.99)]).toBeGreaterThan(4500); // Everest
    expect(earth.elevation[at(-140, 0)]).toBeLessThan(-3000); // Pacific
  });

  test('keeps the great rivers, and their valleys farm well in the desert', () => {
    const thebes = at(32.6, 25.7);
    expect(earth.river[thebes]).toBe(3);
    expect(earth.fertility[thebes]).toBeGreaterThan(earth.fertility[at(28, 25.7)] + 60);
    expect(earth.features[earth.riverName[thebes]].name).toBe('Nile');
  });

  test('every crop ancestor grows somewhere, and fuels are where they were found', () => {
    const seen = new Set<number>();
    for (let c = 0; c < CELLS; c++) if (earth.crops[c]) for (let bit = 0; bit < 8; bit++) if (earth.crops[c] & (1 << bit)) seen.add(bit);
    expect(seen.size).toBe(CROPS.length);
    const near = (lon: number, lat: number, mask: number) => {
      for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) if (earth.resources[at(lon + x * 0.25, lat + y * 0.25)] & mask) return true;
      return false;
    };
    expect(near(-1.5, 53.5, resourceBit('coal'))).toBe(true); // Yorkshire
    expect(near(48, 30, resourceBit('oil'))).toBe(true); // Persian Gulf
    expect(earth.crops[at(36, 33.5)] & cropBit('wheat')).toBeTruthy(); // Levant
  });

  test('leaves the unreached islands empty at the start', () => {
    const peopled = (c: number) => (earth.flags[c] & Flag.Peopled) !== 0;
    expect(peopled(at(2.35, 48.85))).toBe(true);
    expect(peopled(at(134, -25))).toBe(true); // Australia
    expect(peopled(at(47, -19))).toBe(false); // Madagascar
    expect(peopled(at(175.5, -39))).toBe(false); // New Zealand
    expect(peopled(at(-19, 65))).toBe(false); // Iceland
  });
});

describe('grid, time and chance', () => {
  test('cells round trip and wrap', () => {
    const c = at(179.9, 10);
    expect(Math.abs(cellLon(c) - 179.875)).toBeLessThan(0.001);
    expect(at(180.1, 10)).toBe(at(-179.9, 10));
    expect(at(cellLon(c), cellLat(c))).toBe(c);
    expect(cellAreaKm2(at(0, 0))).toBeGreaterThan(cellAreaKm2(at(0, 60)) * 1.9);
    expect(distanceKm(at(0, 0), at(0, 1))).toBeCloseTo(111, -1);
  });

  test('years read as people write them', () => {
    expect(formatYear(START_YEAR)).toBe('10,000 BCE');
    expect(formatYear(0)).toBe('1 BCE');
    expect(formatYear(1)).toBe('1 CE');
    expect(formatYear(1969.5)).toBe('1969');
  });

  test('keyed chance is stable and spread out', () => {
    expect(roll(1, 2, 3)).toBe(roll(1, 2, 3));
    let sum = 0;
    for (let i = 0; i < 4000; i++) sum += roll(7, i);
    expect(sum / 4000).toBeGreaterThan(0.47);
    expect(sum / 4000).toBeLessThan(0.53);
  });
});
