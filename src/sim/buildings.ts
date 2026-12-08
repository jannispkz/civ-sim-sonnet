import { G, type Good } from './goods.ts';
import { T } from './tech.ts';

export const BT = {
  Fire: 0,
  Tent: 1,
  Hut: 2,
  House: 3,
  StoneHouse: 4,
  Townhouse: 5,
  Apartment: 6,
  Field: 7,
  Granary: 8,
  Well: 9,
  Kiln: 10,
  Forge: 11,
  Pen: 12,
  Shrine: 13,
  Temple: 14,
  Market: 15,
  School: 16,
  Library: 17,
  Mill: 18,
  Monument: 19,
  Workshop: 20,
  Hospital: 21,
  Factory: 22,
} as const;

export type BuildingType = (typeof BT)[keyof typeof BT];

export interface BuildingInfo {
  name: string;
  w: number;
  h: number;
  /** Materials consumed when construction starts. */
  cost: [Good, number][];
  /** Hours of work to finish. */
  labor: number;
  tech: number;
  /** People who can sleep here; zero for non-dwellings. */
  beds: number;
}

const info = (
  name: string,
  w: number,
  h: number,
  cost: [Good, number][],
  labor: number,
  tech: number,
  beds = 0,
): BuildingInfo => ({ name, w, h, cost, labor, tech, beds });

export const BUILDINGS: BuildingInfo[] = [
  info('Hearth', 1, 1, [], 0, T.fire),
  info('Hide tent', 1, 1, [[G.Wood, 4]], 6, T.shelter, 5),
  info('Timber hut', 1, 1, [[G.Wood, 14]], 24, T.shelter, 6),
  info('Mud brick house', 1, 1, [[G.Clay, 18], [G.Wood, 8]], 55, T.mudbrick, 7),
  info('Stone house', 1, 1, [[G.Stone, 28], [G.Wood, 12]], 90, T.masonry, 8),
  info('Town house', 2, 1, [[G.Stone, 45], [G.Wood, 35], [G.Metal, 2]], 160, T.engineering, 16),
  info('Apartment block', 2, 2, [[G.Stone, 90], [G.Metal, 14], [G.Wood, 20]], 320, T.electricity, 48),
  info('Field', 2, 2, [], 10, T.agriculture),
  info('Granary', 1, 1, [[G.Wood, 20], [G.Clay, 8]], 40, T.granary),
  info('Well', 1, 1, [[G.Stone, 8], [G.Wood, 4]], 36, T.well),
  info('Kiln', 1, 1, [[G.Clay, 12], [G.Stone, 4]], 18, T.pottery),
  info('Forge', 1, 1, [[G.Stone, 20], [G.Clay, 8]], 40, T.copper),
  info('Animal pen', 2, 2, [[G.Wood, 22]], 24, T.husbandry),
  info('Shrine', 1, 1, [[G.Stone, 8]], 20, T.ritual),
  info('Temple', 3, 2, [[G.Stone, 110], [G.Wood, 35]], 600, T.masonry),
  info('Marketplace', 2, 2, [[G.Wood, 40], [G.Stone, 15]], 80, T.currency),
  info('School', 2, 1, [[G.Wood, 28], [G.Stone, 24]], 100, T.writing),
  info('Library', 2, 2, [[G.Stone, 60], [G.Wood, 30]], 220, T.paper),
  info('Water mill', 1, 1, [[G.Wood, 35], [G.Stone, 12]], 80, T.watermill),
  info('Great monument', 3, 3, [[G.Stone, 180]], 900, T.engineering),
  info('Workshop', 1, 1, [[G.Wood, 20], [G.Stone, 8]], 40, T.wheel),
  info('Hospital', 2, 2, [[G.Stone, 70], [G.Wood, 40]], 240, T.medicine),
  info('Factory', 3, 2, [[G.Stone, 100], [G.Metal, 30]], 420, T.steam),
];

export function isDwelling(type: number): boolean {
  return BUILDINGS[type].beds > 0;
}

/** How many households fit under one roof: one in a hut, a dozen in a block of flats. */
export function homesIn(type: number): number {
  return isDwelling(type) ? Math.max(1, Math.floor(BUILDINGS[type].beds / 4)) : 0;
}
