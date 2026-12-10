/**
 * What the natural map paints on open land, worked out here as well as in the ground shader, so
 * that the houses and people which show close up stand on the very same ground. The numbers are
 * those of `GROUND_FRAGMENT`; a change there belongs here too.
 */
import { Biome, Flag, type Earth } from '../shared/earth.ts';
import { cellIndex, CELL_DEGREES } from '../shared/grid.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import { bakeNoise, staticsOf } from './bake.ts';
import type { Rgb } from './layers.ts';
import { eraOf, lookYear } from './scene.ts';

const NOISE = 256;
let noise: Uint8Array | null = null;

/** One channel of the map's tiling noise at texture coordinates, 0 to 1. */
function sample(u: number, v: number, channel: number): number {
  const data = (noise ??= bakeNoise(NOISE));
  const x = u * NOISE - 0.5;
  const y = v * NOISE - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (ix: number, iy: number) => data[(((iy % NOISE) + NOISE) % NOISE) * NOISE * 4 + (((ix % NOISE) + NOISE) % NOISE) * 4 + channel];
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
  return (top + (bottom - top) * fy) / 255;
}

const f = Math.fround;
const part = (v: number) => f(v - Math.floor(v));
/** The shader's `hash`, in the same single precision. */
function hash(x: number, y: number): number {
  let a = part(f(x * 0.1031));
  let b = part(f(y * 0.1031));
  let c = a;
  const dot = f(f(a * f(b + 33.33)) + f(b * f(c + 33.33)) + f(c * f(a + 33.33)));
  a = f(a + dot);
  b = f(b + dot);
  c = f(c + dot);
  return part(f(f(a + b) * c));
}

export interface Land {
  /** Unfarmed ground, hills shaded. */
  colour: Rgb;
  /** Shares from 0 to 1. */
  farmed: number;
  forest: number;
}

/** The ground at a place, blended between the cells round it as the map blends them. */
export function landAt(earth: Earth, world: WorldSnapshot, lon: number, lat: number): Land {
  const { base, terrain } = staticsOf(earth);
  const x = (lon + 180) / CELL_DEGREES - 0.5;
  const y = (90 - lat) / CELL_DEGREES - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  let r = 0, g = 0, b = 0, wooded = 0, farmed = 0, forest = 0, built = 0, shade = 0, total = 0;
  for (let k = 0; k < 4; k++) {
    const dx = k & 1;
    const dy = k >> 1;
    const cell = Math.max(0, cellIndex(x0 + dx, y0 + dy));
    // The sea has no ground of its own: a shore takes the land's.
    const dry = earth.flags[cell] & Flag.Land ? 1 : 0.001;
    const share = (dx ? x - x0 : 1 - (x - x0)) * (dy ? y - y0 : 1 - (y - y0)) * dry;
    r += base[cell * 4] * share;
    g += base[cell * 4 + 1] * share;
    b += base[cell * 4 + 2] * share;
    wooded += (base[cell * 4 + 3] / 255) * share;
    farmed += (world.cells.farmed[cell] / 255) * share;
    forest += (world.cells.forest[cell] / 255) * share;
    built += (world.cells.urban[cell] / 255) * share;
    shade += (terrain[cell * 4] / 255 - 0.502) * 2 * share;
    total += share;
  }
  total ||= 1;
  const colour: Rgb = [r / total, g / total, b / total];
  const mixTo = (to: Rgb, by: number) => {
    for (let i = 0; i < 3; i++) colour[i] += (to[i] - colour[i]) * by;
  };
  mixTo([189, 186, 130], Math.max(0, wooded / total - forest / total) * 0.7);
  const era = eraOf(lookYear(world));
  mixTo([176 + 2 * era, 153 + 23 * era, 128 + 45 * era], Math.min(0.85, (built / total) * 1.8));
  shade /= total;
  if (shade > 0) mixTo([255, 250, 235], Math.min(1, shade) * 0.38);
  else for (let i = 0; i < 3; i++) colour[i] *= 1 + Math.max(-1, shade) * 0.62;
  return { colour, farmed: farmed / total, forest: forest / total };
}

/** Snow over a colour, where the winter lies deep. */
export function snowOver(colour: Rgb, earth: Earth, cell: number, season: string): Rgb {
  if (season !== 'Winter' || !(earth.tempCold[cell] < -4 || earth.biome[cell] === Biome.Ice)) return colour;
  return [colour[0] + (214 - colour[0]) * 0.82, colour[1] + (220 - colour[1]) * 0.82, colour[2] + (212 - colour[2]) * 0.82];
}

export interface Plot {
  /** Which plot of the patchwork, for seeding what grows on it. */
  id: [number, number];
  /** Its outline as lon, lat pairs. */
  ring: number[];
  /** The middle. */
  lon: number;
  lat: number;
  colour: Rgb;
  /** The furrows run north to south rather than east to west. */
  upright: boolean;
}

const wobble = (lon: number, lat: number): [number, number] => [(sample(lon / 1.2, lat / 1.2, 0) - 0.5) * 0.03, (sample(lon / 1.2, lat / 1.2, 1) - 0.5) * 0.03];

/** From the patchwork's own coordinates to a place. */
function place(px: number, py: number): [number, number] {
  const a = px / 40;
  const b = py / 56;
  const x = (0.94 * a - 0.34 * b) / 0.9992;
  const y = (0.34 * a + 0.94 * b) / 0.9992;
  const [wx, wy] = wobble(x, y);
  return [x - wx, y - wy];
}

/** The fields of the map's patchwork that are sown and reach into a box of degrees. */
export function plots(earth: Earth, world: WorldSnapshot, west: number, south: number, east: number, north: number): Plot[] {
  const out: Plot[] = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [lon, lat] of [[west, south], [east, south], [west, north], [east, north]]) {
    const [wx, wy] = wobble(lon, lat);
    const x = (0.94 * (lon + wx) + 0.34 * (lat + wy)) * 40;
    const y = (-0.34 * (lon + wx) + 0.94 * (lat + wy)) * 56;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  for (let j = Math.floor(y0) - 1; j <= Math.floor(y1) + 1; j++) {
    for (let i = Math.floor(x0) - 1; i <= Math.floor(x1) + 1; i++) {
      const [lon, lat] = place(i + 0.5, j + 0.5);
      const reach = 0.03;
      if (lon < west - reach || lon > east + reach || lat < south - reach || lat > north + reach) continue;
      const clump = sample((i + 0.5) / 40 / 0.22, (j + 0.5) / 56 / 0.22, 3);
      const pick = Math.min(1, Math.max(0, (hash(i, j) * 0.3 + clump * 0.7) * 1.25 - 0.125));
      const land = landAt(earth, world, lon, lat);
      if (pick > land.farmed * 1.08) continue;
      const kind = hash(i + 91.7, j + 91.7);
      const plot: Rgb = kind < 0.4 ? [204, 191, 122] : kind < 0.7 ? [173, 189, 115] : kind < 0.88 ? [189, 173, 125] : [212, 204, 148];
      const green = sample(lon / 6, lat / 6, 3);
      const tone: Rgb = [204 - 31 * green, 191 - 2 * green, 122 - 10 * green];
      const colour = [0, 1, 2].map((k) => land.colour[k] + (tone[k] + (plot[k] - tone[k]) * 0.6 - land.colour[k]) * 0.9) as unknown as Rgb;
      const ring: number[] = [];
      const steps = 3;
      for (const [fx, fy, dx, dy] of [[0, 0, 1, 0], [1, 0, 0, 1], [1, 1, -1, 0], [0, 1, 0, -1]]) {
        for (let s = 0; s < steps; s++) ring.push(...place(i + fx + (dx * s) / steps, j + fy + (dy * s) / steps));
      }
      out.push({ id: [i, j], ring, lon, lat, colour, upright: kind < 0.5 });
    }
  }
  return out;
}
