/**
 * Measures of one moment of a history by real region, taken from the snapshot the map draws:
 * how much land states hold, how many people live where, how rich and how brightly lit each
 * region is. The scorecard judges them. The boxes are for measuring only; the engine never
 * sees them.
 */
import { Biome, type Earth } from '../src/shared/earth.ts';
import { CELLS, cellAreaKm2, cellLat, cellLon } from '../src/shared/grid.ts';
import type { WorldSnapshot } from '../src/shared/world.ts';

/** Name, then south, north, west and east edges in degrees. */
export const REGIONS: [string, number, number, number, number][] = [
  ['europe', 36, 71, -10, 40],
  ['mideast', 12, 42, 34, 63],
  ['india', 8, 32, 68, 90],
  ['china', 20, 45, 100, 123],
  ['siberia', 52, 72, 60, 180],
  ['ssafrica', -35, 12, -18, 52],
  ['namerica', 25, 70, -170, -50],
  ['mesoam', 12, 24, -106, -83],
  ['samerica', -56, 12, -82, -34],
  ['australia', -44, -10, 112, 154],
];

export type RegionName = 'europe' | 'mideast' | 'india' | 'china' | 'siberia' | 'ssafrica' | 'namerica' | 'mesoam' | 'samerica' | 'australia';

export interface Atlas {
  /** Ice-free land cells north of Antarctica. */
  land: number[];
  landArea: number;
  regions: { name: string; cells: number[]; area: number }[];
}

export function atlasOf(earth: Earth): Atlas {
  const land: number[] = [];
  for (let c = 0; c < CELLS; c++) if (earth.biome[c] !== Biome.Ocean && earth.biome[c] !== Biome.Ice && cellLat(c) > -60) land.push(c);
  const areaOf = (cells: number[]) => cells.reduce((a, c) => a + cellAreaKm2(c), 0);
  const regions = REGIONS.map(([name, south, north, west, east]) => {
    const cells = land.filter((c) => cellLat(c) >= south && cellLat(c) < north && cellLon(c) >= west && cellLon(c) < east);
    return { name, cells, area: areaOf(cells) };
  });
  return { land, landArea: areaOf(land), regions };
}

export interface RegionMeasure {
  name: string;
  /** Share of the region's land inside a state, 0 to 1. */
  held: number;
  people: number;
  /** Income of the median person, in dollars: cells weighed by their people, so empty wilderness does not decide it. */
  income: number;
  /** Share of the region's land lit at night as the map shows it. */
  lit: number;
}

export interface Measure {
  /** Share of all ice-free land inside a state. */
  held: number;
  /** Share of all ice-free land visibly lit at night (light byte 64 or more). */
  lit: number;
  regions: Record<string, RegionMeasure>;
  /** Income of the richest region over that of the poorest. */
  incomeRatio: number;
  richest: string;
  poorest: string;
  /** Lit share of the poorest region over that of the richest. */
  litRatio: number;
  largestCity: number;
  citiesOver15M: number;
}

/** The dollars a wealth byte stands for (see `CellLayers.wealth`). */
export const dollars = (byte: number): number => 200 * Math.exp((byte / 255) * Math.log(500));

export function measure(atlas: Atlas, snapshot: WorldSnapshot): Measure {
  const { polity, population, wealth, light } = snapshot.cells;
  const share = (cells: number[], total: number, test: (c: number) => boolean) => {
    let sum = 0;
    for (const c of cells) if (test(c)) sum += cellAreaKm2(c);
    return total > 0 ? sum / total : 0;
  };
  const regions: Record<string, RegionMeasure> = {};
  for (const region of atlas.regions) {
    const byWealth = new Float64Array(256);
    let people = 0;
    for (const c of region.cells) {
      people += population[c];
      byWealth[wealth[c]] += population[c];
    }
    let byte = 0;
    for (let below = byWealth[0]; below < people / 2 && byte < 255; ) below += byWealth[++byte];
    regions[region.name] = {
      name: region.name,
      held: share(region.cells, region.area, (c) => polity[c] > 0),
      people,
      income: people > 0 ? dollars(byte) : 0,
      lit: share(region.cells, region.area, (c) => light[c] >= 64),
    };
  }
  const ranked = Object.values(regions)
    .filter((r) => r.income > 0)
    .sort((a, b) => a.income - b.income);
  const poorest = ranked[0];
  const richest = ranked[ranked.length - 1];
  const sizes = snapshot.cities.map((city) => city.population);
  return {
    held: share(atlas.land, atlas.landArea, (c) => polity[c] > 0),
    lit: share(atlas.land, atlas.landArea, (c) => light[c] >= 64),
    regions,
    incomeRatio: poorest ? richest.income / poorest.income : 1,
    richest: richest ? richest.name : '',
    poorest: poorest ? poorest.name : '',
    litRatio: richest && richest.lit > 0 ? poorest.lit / richest.lit : 0,
    largestCity: sizes.length ? Math.max(...sizes) : 0,
    citiesOver15M: sizes.filter((size) => size >= 15e6).length,
  };
}
