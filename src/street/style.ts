/** How a town looks: the buildings of its land and age (see ways.ts) in the colours of its people. */
import type { Earth } from '../shared/earth.ts';
import { cellLat, cellLon } from '../shared/grid.ts';
import { hashString, mix } from '../shared/rng.ts';
import type { CultureInfo, PlaceContext } from '../shared/world.ts';
import { type Climate, climateOf, type Cover, type Craft, craftOf, type Make, type Manner, mannerOf, type Walls, type Way, wayOf } from './ways.ts';

export interface Tone {
  front: string;
  side: string;
  top: string;
}
export interface Style extends Manner {
  climate: Climate;
  way: Way;
  craft: Craft;
  wall: Tone;
  roof: Tone;
  /** The roof of anything that matters, in the people's own colour once they can burn and glaze tiles. */
  crown: Tone;
  /** Beams, sills and edges. */
  trim: string;
  accent: string;
  /** A second strong colour, for banners and awnings. */
  second: string;
  road: string;
  edge: string;
  plaza: string;
  /** By the great river of the old kingdoms, whose temples have gates of their own. */
  nile: boolean;
  /** The other kind of house that stands among them (see `houseStyle`). */
  beside: Style | null;
  /** All of the above that shows, for telling one painted thing from another. */
  look: string;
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

const STUFF: Record<Walls, readonly [string, number]> = {
  reed: ['#c2a566', 0.8],
  wattle: ['#b3926a', 0.7],
  mud: ['#cda06a', 0.72],
  brick: ['#b4704f', 0.7],
  stone: ['#a9a18b', 0.72],
  timber: ['#8f6a46', 0.72],
  plaster: ['#efe5cf', 0.62],
  log: ['#805f40', 0.8],
  felt: ['#e6dcc6', 0.8],
  board: ['#ddd6c4', 0.6],
};
const COVERS: Record<Cover, readonly [string, number]> = {
  reed: ['#c0a868', 0.85],
  thatch: ['#b39552', 0.84],
  earth: ['#c9a674', 0.72],
  felt: ['#d9cfb8', 0.8],
  bark: ['#84694a', 0.84],
  shingle: ['#77654f', 0.76],
  tile: ['#b4603d', 0.74],
  grey: ['#5f686b', 0.68],
  slate: ['#5f6874', 0.7],
};

/** Kin share their mother tongue's endings of syllables, and with them their colours. */
export function styleFor(place: Pick<PlaceContext, 'cell' | 'techniques'> & { culture: Pick<CultureInfo, 'codas' | 'hue'> }, earth: Earth): Style {
  const { cell, culture } = place;
  const climate = climateOf(earth, cell), way = wayOf(earth, cell), craft = craftOf(place.techniques);
  const manner = mannerOf(earth, cell, craft);
  const sounds = hashString([...culture.codas].sort().join(''));
  const hue = ((culture.hue % 360) + 360) % 360;
  const own = ROOFS[Math.floor(hue / 45)], clay = WALLS[mix(sounds, 11) % WALLS.length];
  const [cover, dull] = COVERS[manner.cover];
  const wall = blend(clay, ...STUFF[manner.walls]), roof = blend(own, cover, dull);
  const glazed = craft === 'middle' || craft === 'late' || (craft === 'iron' && manner.cover === 'grey');
  const accent = ROOFS[(Math.floor(hue / 45) + 3 + (sounds % 3)) % ROOFS.length];
  const second = ['#e0a83c', '#c8483c', '#2f7a8e', '#efe3b8', '#4d7a4a', '#7a4a86'][mix(sounds, 13) % 6];
  const road = blend(['#d8c397', '#c9bfa6', '#d9a77c', '#aeb2a8', '#e2d3ae'][mix(sounds, 17) % 5], '#c8b58c', 0.2);
  const style: Style = {
    ...manner,
    climate,
    way,
    craft,
    wall: tone(wall),
    roof: tone(roof),
    crown: tone(glazed ? blend(own, cover, dull * 0.55) : roof),
    trim: blend(wall, '#3d2f24', manner.frame ? 0.78 : climate === 'desert' ? 0.35 : 0.55),
    accent,
    second,
    road,
    edge: blend(road, '#5a4c36', 0.35),
    plaza: blend(road, mix(sounds, 19) % 2 ? own : '#f3e9c9', 0.24),
    nile: way === 'dry' && cellLon(cell) > 23 && cellLon(cell) < 34.5 && cellLat(cell) > 8 && cellLat(cell) < 32,
    beside: null,
    look: '',
  };
  const other: Make | null = manner.other;
  if (other) {
    const front = blend(clay, ...STUFF[other.walls]);
    style.beside = { ...style, ...other, wall: tone(front), roof: tone(blend(own, ...COVERS[other.cover])), trim: blend(front, '#3d2f24', 0.5), frame: false };
  }
  style.look = [way, craft, climate, manner.family, manner.walls, manner.cover, Object.values(other ?? {}).join('.'), wall, roof, accent, second].join();
  return style;
}

/** The style of one of a town's houses: most are alike, and some are of the other kind that is built there. */
export const houseStyle = (style: Style, pick: number): Style => (style.beside && pick < style.share ? style.beside : style);
