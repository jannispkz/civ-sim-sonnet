/** How a people builds: their forms and colours, bent by the climate they live in. */
import { Biome, type Earth } from '../shared/earth.ts';
import { hashString, mix } from '../shared/rng.ts';
import type { CultureInfo } from '../shared/world.ts';

export type Family = 'gable' | 'eaves' | 'dome' | 'flat' | 'round' | 'vault' | 'hip' | 'step';
export const FAMILIES: readonly Family[] = ['gable', 'eaves', 'dome', 'flat', 'round', 'vault', 'hip', 'step'];
export type Climate = 'desert' | 'rainforest' | 'snow' | 'sunny' | 'mild';

export interface Tone {
  front: string;
  side: string;
  top: string;
}
export interface Style {
  family: Family;
  climate: Climate;
  wall: Tone;
  roof: Tone;
  /** Beams, sills and edges. */
  trim: string;
  accent: string;
  /** A second strong colour, for banners and awnings. */
  second: string;
  road: string;
  edge: string;
  plaza: string;
  stilts: boolean;
  /** Houses turned inwards round a yard. */
  courtyard: boolean;
  pitch: number;
}

export function blend(a: string, b: string, t: number) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const one = (shift: number) => Math.round(((x >> shift) & 255) * (1 - t) + ((y >> shift) & 255) * t);
  return '#' + ((1 << 24) | (one(16) << 16) | (one(8) << 8) | one(0)).toString(16).slice(1);
}
/** A hue as a hex colour, so it can be shaded like any other. */
export function hue(h: number, s: number, l: number) {
  const one = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return '#' + ((1 << 24) | (one(0) << 16) | (one(8) << 8) | one(4)).toString(16).slice(1);
}
export const tone = (base: string): Tone => ({ front: base, side: blend(base, '#2c2a35', 0.26), top: blend(base, '#fff6dd', 0.24) });

const ROOFS = ['#b3502f', '#c0953f', '#6f8a3c', '#2f8a6c', '#2f7893', '#47598c', '#7d4a78', '#a73640'];
const WALLS = ['#e2cc9c', '#f0ebdc', '#d39a52', '#c0755a', '#a7a596', '#946f49', '#b4c4c4', '#dcb163', '#d79c8c', '#9fb08a'];

/**
 * Daughter peoples keep their mother tongue's endings of syllables, so the family of building is
 * read from those: kin build alike, strangers do not.
 */
export function familyOf(culture: CultureInfo): Family {
  return FAMILIES[mix(hashString([...culture.codas].sort().join(',')), 5) % FAMILIES.length];
}

export function climateOf(earth: Earth, cell: number): Climate {
  const biome = earth.biome[cell];
  if (biome === Biome.Desert || (biome === Biome.Steppe && earth.tempMean[cell] > 15)) return 'desert';
  if (biome === Biome.Jungle || (earth.rain[cell] > 1700 && earth.tempCold[cell] > 18)) return 'rainforest';
  if (earth.tempCold[cell] < -8 || biome === Biome.Tundra || biome === Biome.Taiga || biome === Biome.Alpine) return 'snow';
  if (biome === Biome.Mediterranean || biome === Biome.Savanna || biome === Biome.Steppe) return 'sunny';
  return 'mild';
}

export function styleFor(culture: CultureInfo, earth: Earth, cell: number): Style {
  const family = familyOf(culture);
  const climate = climateOf(earth, cell);
  const sounds = hashString([...culture.codas].sort().join(''));
  let wall = WALLS[mix(sounds, 11) % WALLS.length];
  let roof = ROOFS[Math.floor((((culture.hue % 360) + 360) % 360) / 45)];
  if (climate === 'desert') {
    wall = blend(wall, '#dcb27a', 0.45);
    if (family !== 'dome' && family !== 'eaves') roof = blend(roof, '#d9b988', 0.55);
  } else if (climate === 'rainforest') {
    wall = blend(wall, '#9a7348', 0.3);
    roof = blend(roof, '#a58a45', 0.3);
  } else if (climate === 'snow') wall = blend(wall, '#6e5440', 0.25);
  else if (climate === 'sunny') wall = blend(wall, '#f5ecd6', 0.2);
  const accent = ROOFS[(Math.floor(culture.hue / 45) + 3 + (sounds % 3)) % ROOFS.length];
  const second = ['#e0a83c', '#c8483c', '#2f7a8e', '#efe3b8', '#4d7a4a', '#7a4a86'][mix(sounds, 13) % 6];
  const road = blend(['#d8c397', '#c9bfa6', '#d9a77c', '#aeb2a8', '#e2d3ae'][mix(sounds, 17) % 5], '#c8b58c', 0.2);
  return {
    family,
    climate,
    wall: tone(wall),
    roof: tone(roof),
    trim: blend(wall, '#3d2f24', climate === 'desert' ? 0.35 : 0.55),
    accent,
    second,
    road,
    edge: blend(road, '#5a4c36', 0.35),
    plaza: blend(road, mix(sounds, 19) % 2 ? roof : '#f3e9c9', 0.28),
    stilts: climate === 'rainforest',
    courtyard: climate === 'desert',
    pitch: climate === 'snow' ? 1.9 : climate === 'rainforest' ? 1.5 : climate === 'desert' ? 0.5 : climate === 'sunny' ? 0.7 : 1,
  };
}
