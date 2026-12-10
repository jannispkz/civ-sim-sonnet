/**
 * Turns the baked planet into the pictures the map shader reads. Everything here is plain
 * arithmetic on arrays, so it runs under Bun as well as in the page.
 */
import { Biome, Flag, type Earth } from '../shared/earth.ts';
import { AROUND, CELLS, HEIGHT, WIDTH, cellIndex } from '../shared/grid.ts';

type Rgb = readonly [number, number, number];

/** Land colours of the natural layer, by `Biome`. Water entries are never used on land. */
export const BIOME_COLORS: readonly Rgb[] = [
  [38, 70, 92],
  [72, 122, 148],
  [232, 237, 238],
  [178, 182, 158],
  [108, 138, 106],
  [124, 156, 104],
  [176, 190, 124],
  [190, 180, 120],
  [204, 192, 138],
  [226, 213, 176],
  [196, 186, 118],
  [92, 142, 94],
  [176, 168, 154],
];

/** How much of a biome is trees before anyone clears it. */
export const WOODED = [0, 0, 0, 0.05, 0.85, 1, 0.12, 0.3, 0.02, 0, 0.25, 1, 0.05];

export interface ShoreFill {
  /** Water cells within a few cells of land. */
  cells: Int32Array;
  /** For each, the nearest land cell: its values are copied out so that the coast never fades. */
  from: Int32Array;
}

/** Finds the nearest land cell for every water cell close to a coast. */
export function shoreFill(earth: Earth, reach = 3): ShoreFill {
  const source = new Int32Array(CELLS).fill(-1);
  let frontier: number[] = [];
  for (let c = 0; c < CELLS; c++) {
    if (earth.flags[c] & Flag.Land) source[c] = c;
  }
  // Every land cell with water beside it, lakes included (the Coast flag only knows the sea).
  for (let c = 0; c < CELLS; c++) {
    if (source[c] < 0) continue;
    const x = c % WIDTH;
    const y = (c / WIDTH) | 0;
    for (let k = 0; k < 4; k++) {
      const n = cellIndex(x + AROUND[k][0], y + AROUND[k][1]);
      if (n >= 0 && source[n] < 0) {
        frontier.push(c);
        break;
      }
    }
  }
  const cells: number[] = [];
  const from: number[] = [];
  for (let step = 0; step < reach; step++) {
    const next: number[] = [];
    for (const c of frontier) {
      const x = c % WIDTH;
      const y = (c / WIDTH) | 0;
      for (const [dx, dy] of AROUND) {
        const n = cellIndex(x + dx, y + dy);
        if (n < 0 || source[n] >= 0) continue;
        source[n] = source[c];
        cells.push(n);
        from.push(source[c]);
        next.push(n);
      }
    }
    frontier = next;
  }
  return { cells: Int32Array.from(cells), from: Int32Array.from(from) };
}

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

export interface StaticLayers {
  /** RGBA per cell: natural land colour, and how wooded the land is by nature. */
  base: Uint8Array;
  /** RGBA per cell: hillshade (128 is flat), land height, sea depth, ruggedness. */
  terrain: Uint8Array;
  shore: ShoreFill;
  /** Every land cell, in grid order. */
  land: Int32Array;
}

const baked = new WeakMap<Earth, StaticLayers>();

/** `bakeStatic`, done once for a planet. */
export function staticsOf(earth: Earth): StaticLayers {
  let layers = baked.get(earth);
  if (!layers) baked.set(earth, (layers = bakeStatic(earth)));
  return layers;
}

export function bakeStatic(earth: Earth): StaticLayers {
  const base = new Uint8Array(CELLS * 4);
  const terrain = new Uint8Array(CELLS * 4);
  const shore = shoreFill(earth);
  const land: number[] = [];
  const rad = Math.PI / 180;

  for (let y = 0; y < HEIGHT; y++) {
    const lat = 90 - (y + 0.5) * 0.25;
    const metresX = 27830 * Math.max(0.2, Math.cos(lat * rad));
    for (let x = 0; x < WIDTH; x++) {
      const c = y * WIDTH + x;
      const o = c * 4;
      const isLand = (earth.flags[c] & Flag.Land) !== 0;
      const e = earth.elevation[c];
      // Sea floor relief is drawn much flatter than the land, so that the land stands out.
      const height = (i: number): number => {
        const v = earth.elevation[i];
        return v < 0 ? v * 0.2 : v;
      };
      const west = height(cellIndex(x - 1, y));
      const east = height(cellIndex(x + 1, y));
      const north = height(y > 0 ? c - WIDTH : c);
      const south = height(y < HEIGHT - 1 ? c + WIDTH : c);
      const exaggeration = 9;
      const sx = ((east - west) / (2 * metresX)) * exaggeration;
      const sy = ((north - south) / (2 * 27830)) * exaggeration;
      const length = Math.hypot(sx, sy, 1);
      // Lit from the north west, as on a printed relief map.
      const lit = (sx * 0.5 - sy * 0.5 + 0.7071) / length - 0.7071;
      terrain[o] = clampByte(128 + lit * 330);
      terrain[o + 1] = isLand ? clampByte(Math.sqrt(Math.max(0, e) / 6000) * 255) : 0;
      terrain[o + 2] = isLand ? 0 : clampByte(Math.sqrt(Math.max(0, -e) / 7000) * 255);
      terrain[o + 3] = earth.rugged[c];

      if (!isLand) continue;
      land.push(c);
      const biome = earth.biome[c];
      let [r, g, b] = BIOME_COLORS[biome];
      if (biome !== Biome.Ice) {
        // Classes alone make flat blobs. Rain and warmth shift the colour inside each class.
        const wet = Math.min(1, earth.rain[c] / 1800);
        const warm = Math.min(1, Math.max(0, (earth.tempMean[c] + 5) / 32));
        r += (0.5 - wet) * 26 + (warm - 0.5) * 14;
        g += (wet - 0.5) * 12 + (warm - 0.5) * 4;
        b += (0.5 - wet) * 10 - (warm - 0.5) * 16;
        // High ground pales towards bare rock, and cold high ground towards snow.
        const high = Math.min(1, Math.max(0, (e - 1800) / 3200));
        const snow = Math.min(1, Math.max(0, (e - 3600 + earth.tempMean[c] * -40) / 1500)) * (earth.tempMean[c] < 4 ? 1 : 0.4);
        r += (182 - r) * high * 0.55 + (238 - r) * snow * 0.7;
        g += (172 - g) * high * 0.55 + (240 - g) * snow * 0.7;
        b += (158 - b) * high * 0.55 + (242 - b) * snow * 0.7;
      }
      base[o] = clampByte(r);
      base[o + 1] = clampByte(g);
      base[o + 2] = clampByte(b);
      base[o + 3] = WOODED[biome] * 255;
    }
  }
  // Blur the land colours a little: neighbouring classes should meet, not butt.
  const sharp = base.slice();
  for (const c of land) {
    const x = c % WIDTH;
    const y = (c / WIDTH) | 0;
    let r = sharp[c * 4] * 4;
    let g = sharp[c * 4 + 1] * 4;
    let b = sharp[c * 4 + 2] * 4;
    let w = 4;
    for (const [dx, dy] of AROUND) {
      const n = cellIndex(x + dx, y + dy);
      if (n < 0 || !(earth.flags[n] & Flag.Land) || (earth.biome[n] === Biome.Ice) !== (earth.biome[c] === Biome.Ice)) continue;
      const k = dx !== 0 && dy !== 0 ? 1 : 2;
      r += sharp[n * 4] * k;
      g += sharp[n * 4 + 1] * k;
      b += sharp[n * 4 + 2] * k;
      w += k;
    }
    base[c * 4] = r / w;
    base[c * 4 + 1] = g / w;
    base[c * 4 + 2] = b / w;
  }
  for (let i = 0; i < shore.cells.length; i++) {
    const to = shore.cells[i] * 4;
    const src = shore.from[i] * 4;
    base[to] = base[src];
    base[to + 1] = base[src + 1];
    base[to + 2] = base[src + 2];
    base[to + 3] = base[src + 3];
    terrain[to + 1] = terrain[src + 1];
  }
  return { base, terrain, shore, land: Int32Array.from(land) };
}

/**
 * A tiling noise picture. Red and green hold the slope of a rough surface (for fine relief), blue
 * its height (for ragged edges), alpha a second, unrelated surface.
 */
export function bakeNoise(size = 256): Uint8Array {
  const lattice = (seed: number, period: number) => {
    const values = new Float32Array(period * period);
    let s = seed >>> 0;
    for (let i = 0; i < values.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      values[i] = s / 4294967296;
    }
    return (x: number, y: number): number => {
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const at = (ix: number, iy: number) => values[(((iy % period) + period) % period) * period + (((ix % period) + period) % period)];
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * ux;
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * ux;
      return top + (bottom - top) * uy;
    };
  };
  const octaves = [8, 16, 32, 64].map((period, i) => ({ period, sample: lattice(977 + i * 131, period), second: lattice(4409 + i * 71, period) }));
  const field = new Float32Array(size * size);
  const other = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let a = 0;
      let b = 0;
      let amplitude = 0.5;
      for (const o of octaves) {
        a += o.sample((x / size) * o.period, (y / size) * o.period) * amplitude;
        b += o.second((x / size) * o.period, (y / size) * o.period) * amplitude;
        amplitude *= 0.5;
      }
      field[y * size + x] = a / 0.9375;
      other[y * size + x] = b / 0.9375;
    }
  }
  const out = new Uint8Array(size * size * 4);
  const wrap = (v: number) => (v + size) % size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = field[y * size + wrap(x + 1)] - field[y * size + wrap(x - 1)];
      const dy = field[wrap(y + 1) * size + x] - field[wrap(y - 1) * size + x];
      out[i * 4] = clampByte(128 + dx * 900);
      out[i * 4 + 1] = clampByte(128 + dy * 900);
      out[i * 4 + 2] = clampByte((field[i] - 0.5) * 2.2 * 128 + 128);
      out[i * 4 + 3] = clampByte((other[i] - 0.5) * 2.2 * 128 + 128);
    }
  }
  return out;
}
