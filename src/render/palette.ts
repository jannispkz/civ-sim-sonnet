import type { Season } from '../sim/sim.ts';
import { B } from '../sim/world.ts';
import { mix, ramp, type RGB } from './color.ts';

/** How the land looks right now. */
export interface Look {
  season: Season;
  /** Snow line step from 0 (none) to 6 (deep winter). */
  snow: number;
}

export const SUMMER: Look = { season: 'Summer', snow: 0 };

const GROUND: RGB[] = [
  [36, 74, 105], // deep sea
  [66, 122, 146], // shallows
  [68, 120, 150], // lake
  [120, 150, 95], // river (drawn as a line over the ground)
  [214, 197, 152], // beach
  [138, 164, 86], // grass
  [146, 174, 90], // meadow
  [104, 136, 72], // forest
  [84, 116, 62], // deep forest
  [104, 126, 90], // pine forest
  [112, 132, 90], // marsh
  [176, 163, 102], // steppe
  [213, 186, 126], // desert
  [146, 143, 100], // hills
  [140, 130, 116], // mountain
  [206, 208, 212], // snow peak
  [158, 158, 138], // tundra
];

const VEGETATED = new Set<number>([B.Grass, B.Meadow, B.Forest, B.Dense, B.Marsh, B.River, B.Hills]);

export function groundColor(biome: number, look: Look): RGB {
  const base = GROUND[biome];
  if (biome <= B.Lake) return base;
  if (!VEGETATED.has(biome)) return look.season === 'Winter' ? mix(base, [170, 165, 155], 0.18) : base;
  if (look.season === 'Spring') return mix(base, [142, 188, 88], 0.22);
  if (look.season === 'Autumn') return mix(base, [170, 140, 76], 0.34);
  if (look.season === 'Winter') return mix(base, [142, 134, 108], 0.46);
  return base;
}

export const DEEP_WATER: RGB = GROUND[0];
export const SHALLOW_WATER: RGB = GROUND[1];
export const LAKE_WATER: RGB = GROUND[2];
export const SNOW: RGB = [232, 237, 243];
export const FOAM: RGB = [196, 206, 190];
export const RIVER: RGB = [78, 134, 163];
export const RIVER_BANK: RGB = [150, 150, 110];

/** Canopy colours of broad-leaved trees through the year. */
export function leafColors(season: Season): RGB[] {
  if (season === 'Spring') return [[96, 148, 66], [118, 164, 74], [84, 134, 62]];
  if (season === 'Autumn') return [[188, 122, 46], [166, 84, 40], [196, 158, 54]];
  if (season === 'Winter') return [[110, 92, 72], [98, 84, 66], [118, 100, 78]];
  return [[66, 112, 52], [80, 126, 56], [58, 100, 50]];
}

export const PINE: RGB[] = [[46, 84, 58], [54, 94, 62], [40, 74, 54]];

const SKIN: RGB[] = [
  [244, 208, 177],
  [225, 175, 135],
  [188, 134, 94],
  [146, 98, 66],
  [96, 62, 44],
];

const HAIR: RGB[] = [
  [28, 20, 16],
  [58, 38, 24],
  [100, 66, 38],
  [140, 76, 38],
  [196, 160, 96],
];

export const skinColor = (t: number): RGB => ramp(SKIN, t);
export const hairColor = (t: number): RGB => ramp(HAIR, t);
export const GREY_HAIR: RGB = [196, 194, 190];
export const HIDE: RGB = [146, 108, 72];

/** Colour of a bundle carried home, by good. */
export const GOOD_COLORS: Record<number, RGB> = {
  0: [112, 150, 64],
  1: [160, 72, 60],
  2: [148, 172, 186],
  3: [214, 180, 86],
  5: [150, 104, 70],
  6: [128, 92, 58],
  7: [150, 150, 150],
  8: [92, 94, 100],
  9: [176, 104, 74],
  17: [90, 160, 130],
  18: [180, 184, 190],
  19: [150, 86, 60],
  21: [50, 50, 54],
};
