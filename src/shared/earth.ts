/**
 * The real planet, baked by `scripts/earth/bake.ts`. Every layer has one value per grid cell
 * (see grid.ts). It never changes during a run: what people do to the land lives in the history.
 */

export const Biome = {
  Ocean: 0,
  Lake: 1,
  Ice: 2,
  Tundra: 3,
  Taiga: 4,
  Forest: 5,
  Grassland: 6,
  Mediterranean: 7,
  Steppe: 8,
  Desert: 9,
  Savanna: 10,
  Jungle: 11,
  Alpine: 12,
} as const;
export type Biome = (typeof Biome)[keyof typeof Biome];

export const BIOME_NAMES = ['sea', 'lake', 'ice', 'tundra', 'northern forest', 'forest', 'grassland', 'dry-summer scrub', 'steppe', 'desert', 'savanna', 'rainforest', 'high mountains'] as const;

export const Flag = {
  Land: 1,
  /** Land with sea next to it. */
  Coast: 2,
  /** People already live on this landmass when history starts. Others must be sailed to. */
  Peopled: 4,
} as const;

/** Where the wild ancestors of crops grow. Farming can only be invented where a bit is set. */
export const CROPS = ['wheat', 'rice', 'millet', 'maize', 'potato', 'sorghum', 'yam', 'squash'] as const;
export type Crop = (typeof CROPS)[number];
export const cropBit = (crop: Crop): number => 1 << CROPS.indexOf(crop);

/** Wild animals worth taming. */
export const BEASTS = ['sheep', 'cattle', 'pig', 'horse', 'camel', 'llama', 'chicken', 'donkey'] as const;
export type Beast = (typeof BEASTS)[number];
export const beastBit = (beast: Beast): number => 1 << BEASTS.indexOf(beast);

export const RESOURCES = ['flint', 'clay', 'stone', 'copper', 'tin', 'iron', 'coal', 'oil', 'gold', 'silver', 'salt', 'uranium'] as const;
export type Resource = (typeof RESOURCES)[number];
export const resourceBit = (resource: Resource): number => 1 << RESOURCES.indexOf(resource);

export type FeatureKind = 'ocean' | 'sea' | 'river' | 'lake' | 'mountains' | 'desert' | 'plain' | 'plateau' | 'peninsula' | 'island' | 'region';

/** A real geographic name and where to write it. */
export interface Feature {
  name: string;
  kind: FeatureKind;
  lon: number;
  lat: number;
  /** 0 is the most prominent, 6 the least. */
  rank: number;
}

export interface River {
  /** Index into `features`, 0 if unnamed. */
  feature: number;
  /** 1 minor, 2 major, 3 great. */
  size: number;
  /** Longitude, latitude pairs. */
  points: Float32Array;
}

export interface Earth {
  /** Metres; negative below sea level, also under the sea. */
  elevation: Int16Array;
  /** `Flag` bits. */
  flags: Uint8Array;
  /** `Biome` before anyone cleared anything. */
  biome: Uint8Array;
  /** Koppen-Geiger class 1 to 30, 0 on water. */
  climate: Uint8Array;
  /** Degrees Celsius: annual mean, coldest month, warmest month. */
  tempMean: Int8Array;
  tempCold: Int8Array;
  tempWarm: Int8Array;
  /** Millimetres of rain a year. */
  rain: Uint16Array;
  /** 0 flat to 255 very mountainous. */
  rugged: Uint8Array;
  /** 0 none, 1 minor, 2 major, 3 great river. */
  river: Uint8Array;
  /** 0 to 255: how well simple farming does here. */
  fertility: Uint8Array;
  /** 0 to 255: how hard endemic disease presses. */
  disease: Uint8Array;
  /** Wild crop ancestors (`cropBit`). */
  crops: Uint8Array;
  /** Wild animals (`beastBit`). */
  beasts: Uint8Array;
  /** Ores and fuels (`resourceBit`). */
  resources: Uint16Array;
  /** Index into `features` of the named region or sea, 0 if none. */
  region: Uint16Array;
  /** Index into `features` of the river in this cell, 0 if none. */
  riverName: Uint16Array;
  /** Connected land, numbered from 1 (the largest); 0 on water. */
  landmass: Uint16Array;
  /** Entry 0 is blank. */
  features: Feature[];
  /** Coastline rings as longitude, latitude pairs. */
  coasts: Float32Array[];
  lakes: Float32Array[];
  rivers: River[];
}
