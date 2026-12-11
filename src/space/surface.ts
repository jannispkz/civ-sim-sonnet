/**
 * Draws the face of the Moon and of Mars from their feature lists: an equirectangular picture of
 * colour, with the height of the ground in the fourth channel for the light to model. Longitude
 * -180 is the left edge and latitude 90 the top row. The same body always comes out the same.
 */
import { mix } from '../shared/rng.ts';
import { BODIES, type Body, type Feature } from './bodies.ts';

export interface Surface {
  width: number;
  height: number;
  /** Red, green, blue and height, one byte each, row by row from the north. */
  pixels: Uint8Array;
}

export const SURFACE_WIDTH = 2048;

/** The byte that means ground level, and kilometres to one step of the height byte. */
export const SEA_BYTE = 100;
export const KM_PER_STEP = 0.2;

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- noise on the sphere

const LATTICE = 32;
const noiseTable = ((): Float32Array => {
  const table = new Float32Array(LATTICE ** 3);
  for (let i = 0; i < table.length; i++) table[i] = mix(i, 0x600d) / 4294967296;
  return table;
})();

/** Smooth noise in space, 0 to 1. Taken on the sphere itself, it has no seam and no pinched poles. */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const x0 = xi & 31;
  const x1 = (xi + 1) & 31;
  const y0 = (yi & 31) << 5;
  const y1 = ((yi + 1) & 31) << 5;
  const z0 = (zi & 31) << 10;
  const z1 = ((zi + 1) & 31) << 10;
  const t = noiseTable;
  const a = t[x0 + y0 + z0] + (t[x1 + y0 + z0] - t[x0 + y0 + z0]) * u;
  const b = t[x0 + y1 + z0] + (t[x1 + y1 + z0] - t[x0 + y1 + z0]) * u;
  const c = t[x0 + y0 + z1] + (t[x1 + y0 + z1] - t[x0 + y0 + z1]) * u;
  const d = t[x0 + y1 + z1] + (t[x1 + y1 + z1] - t[x0 + y1 + z1]) * u;
  const near = a + (b - a) * v;
  return near + (c + (d - c) * v - near) * w;
}

function unit(lat: number, lon: number): [number, number, number] {
  const a = lat * RAD;
  const b = lon * RAD;
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
}

// ---------------------------------------------------------------- the canvas

class Painter {
  readonly width: number;
  readonly rows: number;
  /** Kilometres above the middle ground. */
  readonly height: Float32Array;
  readonly red: Float32Array;
  readonly green: Float32Array;
  readonly blue: Float32Array;
  /** Where each pixel lies on the unit sphere: by row and by column. */
  readonly cosLat: Float32Array;
  readonly sinLat: Float32Array;
  readonly cosLon: Float32Array;
  readonly sinLon: Float32Array;

  constructor(
    width: number,
    readonly radius: number,
  ) {
    this.width = width;
    this.rows = width / 2;
    const n = this.width * this.rows;
    this.height = new Float32Array(n);
    this.red = new Float32Array(n);
    this.green = new Float32Array(n);
    this.blue = new Float32Array(n);
    this.cosLat = new Float32Array(this.rows);
    this.sinLat = new Float32Array(this.rows);
    this.cosLon = new Float32Array(this.width);
    this.sinLon = new Float32Array(this.width);
    for (let y = 0; y < this.rows; y++) {
      const lat = (90 - ((y + 0.5) / this.rows) * 180) * RAD;
      this.cosLat[y] = Math.cos(lat);
      this.sinLat[y] = Math.sin(lat);
    }
    for (let x = 0; x < this.width; x++) {
      const lon = (((x + 0.5) / this.width) * 360 - 180) * RAD;
      this.cosLon[x] = Math.cos(lon);
      this.sinLon[x] = Math.sin(lon);
    }
  }

  /**
   * Visits every pixel within a distance of a place. `east` and `north` are kilometres from its
   * middle on the ground, `far` the distance, and x, y, z the pixel on the unit sphere.
   */
  stamp(lat: number, lon: number, reach: number, paint: (i: number, far: number, east: number, north: number, x: number, y: number, z: number) => void): void {
    const angle = Math.min(Math.PI, reach / this.radius);
    const [cx, cy, cz] = unit(lat, lon);
    const [ex, ey] = [-Math.sin(lon * RAD), Math.cos(lon * RAD)];
    const sinLat = Math.sin(lat * RAD);
    const nx = -sinLat * Math.cos(lon * RAD);
    const ny = -sinLat * Math.sin(lon * RAD);
    const nz = Math.cos(lat * RAD);
    const top = Math.max(0, Math.floor(((90 - lat - angle / RAD) / 180) * this.rows));
    const bottom = Math.min(this.rows - 1, Math.ceil(((90 - lat + angle / RAD) / 180) * this.rows));
    const cosReach = Math.cos(angle);
    // A circle that holds a pole spans every longitude.
    const overPole = Math.abs(lat) * RAD + angle >= Math.PI / 2;
    const half = overPole ? 180 : Math.asin(Math.min(1, Math.sin(angle) / Math.cos(lat * RAD))) / RAD;
    const first = Math.floor(((lon - half + 180) / 360) * this.width);
    const count = overPole ? this.width : Math.min(this.width, Math.ceil((half / 180) * this.width) + 2);
    for (let row = top; row <= bottom; row++) {
      const c = this.cosLat[row];
      const z = this.sinLat[row];
      for (let k = 0; k < count; k++) {
        const col = (((first + k) % this.width) + this.width) % this.width;
        const x = c * this.cosLon[col];
        const y = c * this.sinLon[col];
        const dot = x * cx + y * cy + z * cz;
        if (dot < cosReach) continue;
        const far = Math.acos(Math.min(1, dot)) * this.radius;
        const east = x * ex + y * ey;
        const north = x * nx + y * ny + z * nz;
        const across = Math.hypot(east, north) || 1;
        paint(row * this.width + col, far, (east / across) * far, (north / across) * far, x, y, z);
      }
    }
  }

  tint(i: number, r: number, g: number, b: number, by: number): void {
    const t = clamp(by, 0, 1);
    this.red[i] += (r - this.red[i]) * t;
    this.green[i] += (g - this.green[i]) * t;
    this.blue[i] += (b - this.blue[i]) * t;
  }

  /** Brighter above zero, darker below, keeping the hue. */
  shade(i: number, by: number): void {
    const k = 1 + by;
    this.red[i] *= k;
    this.green[i] *= k;
    this.blue[i] *= k;
  }

  /** The ground everywhere, with its own unevenness. */
  ground(paint: (x: number, y: number, z: number, i: number) => void): void {
    for (let row = 0; row < this.rows; row++) {
      const c = this.cosLat[row];
      const z = this.sinLat[row];
      for (let col = 0; col < this.width; col++) paint(c * this.cosLon[col], c * this.sinLon[col], z, row * this.width + col);
    }
  }

  finish(): Surface {
    const pixels = new Uint8Array(this.width * this.rows * 4);
    for (let i = 0, n = this.width * this.rows; i < n; i++) {
      pixels[i * 4] = clamp(this.red[i], 0, 255);
      pixels[i * 4 + 1] = clamp(this.green[i], 0, 255);
      pixels[i * 4 + 2] = clamp(this.blue[i], 0, 255);
      pixels[i * 4 + 3] = clamp(Math.round(SEA_BYTE + this.height[i] / KM_PER_STEP), 0, 255);
    }
    return { width: this.width, height: this.rows, pixels };
  }
}

// ---------------------------------------------------------------- shapes

/** One impact: a floor, a rim, a skirt of thrown out ground, and a peak in the larger ones. */
function crater(p: Painter, lat: number, lon: number, size: number, depth: number, fresh: number, peak: boolean, seed: number): void {
  const r = size / 2;
  p.stamp(lat, lon, r * 1.9, (i, far, _e, _n, x, y, z) => {
    // Rims are ragged, not drawn with compasses.
    const t = far / (r * (1 + (noise3(x * 90 + seed, y * 90, z * 90) - 0.5) * 0.22));
    if (t < 1) {
      const bowl = t < 0.62 ? -depth : -depth + (depth * 1.45) * smooth(0.62, 1, t);
      p.height[i] += bowl + (peak && t < 0.2 ? depth * 0.55 * (1 - t / 0.2) : 0);
      p.shade(i, fresh * (0.1 + 0.25 * smooth(0.55, 1, t)) - (t < 0.6 ? 0.03 : 0));
    } else if (t < 1.9) {
      const skirt = (1.9 - t) / 0.9;
      p.height[i] += depth * 0.45 * skirt * skirt;
      p.shade(i, fresh * 0.22 * skirt * skirt);
    }
  });
}

/** Bright streaks flung far out from a young crater. */
function rays(p: Painter, feature: Feature, seed: number): void {
  const r = feature.size / 2;
  const reach = r * (feature.rays ?? 0);
  const spokes: number[] = [];
  for (let k = 0; k < 17; k++) spokes.push((mix(seed, k, 1) / 4294967296) * Math.PI * 2, 0.35 + (mix(seed, k, 2) / 4294967296) * 0.65);
  p.stamp(feature.lat, feature.lon, reach, (i, far, east, north, x, y, z) => {
    if (far < r) return;
    const bearing = Math.atan2(north, east);
    let light = 0;
    for (let k = 0; k < spokes.length; k += 2) {
      let off = Math.abs(bearing - spokes[k]) % (Math.PI * 2);
      if (off > Math.PI) off = Math.PI * 2 - off;
      const long = reach * spokes[k + 1];
      if (far < long && off < 0.2) light = Math.max(light, (1 - off / 0.2) ** 2 * (1 - far / long));
    }
    light += Math.max(0, 1 - far / (r * 3.5)) * 0.8;
    p.shade(i, light * (0.35 + 0.65 * noise3(x * 140, y * 140, z * 140)) * 0.55);
  });
}

/** A ragged oval: how far inside it a point is, 1 in the middle, 0 at the edge. */
function oval(feature: Feature, east: number, north: number, x: number, y: number, z: number, ragged: number): number {
  const turn = (feature.turn ?? 0) * RAD;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const along = east * c + north * s;
  const across = (north * c - east * s) / (feature.narrow ?? 1);
  const wobble = (noise3(x * 5, y * 5, z * 5) - 0.5) * 0.9 + (noise3(x * 13, y * 13, z * 13) - 0.5) * 0.65 + (noise3(x * 37, y * 37, z * 37) - 0.5) * 0.4;
  return 1 - Math.hypot(along, across) / (feature.size / 2) + wobble * ragged;
}

/** A long gash with walls, following a course of points. */
function canyon(p: Painter, feature: Feature): void {
  const path = feature.path!;
  const depth = feature.height ?? 3;
  for (let k = 0; k + 3 < path.length; k += 2) {
    const [lon0, lat0, lon1, lat1] = [path[k], path[k + 1], path[k + 2], path[k + 3]];
    const length = Math.hypot((lon1 - lon0) * Math.cos(((lat0 + lat1) / 2) * RAD), lat1 - lat0) * RAD * p.radius;
    const steps = Math.max(1, Math.ceil(length / 12));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const lat = lat0 + (lat1 - lat0) * t;
      const lon = lon0 + (lon1 - lon0) * t;
      // Wider in the middle of the course than at its ends.
      const along = (k / 2 + t) / (path.length / 2 - 1);
      const half = (feature.size > 2000 ? 95 : 40) * (0.45 + 0.55 * Math.sin(Math.PI * along));
      p.stamp(lat, lon, half * 1.7, (i, far, _e, _n, x, y, z) => {
        const edge = far / (half * (0.55 + noise3(x * 38, y * 38, z * 38) * 1.1));
        if (edge >= 1) return;
        // Overlapping stamps along the course take the deepest, not the sum.
        const cut = -depth * (1 - smooth(0.3, 1, edge));
        if (cut < p.height[i]) {
          p.tint(i, 112, 62, 42, 0.1 * (1 - smooth(0.3, 1, edge)));
          p.height[i] = cut;
        }
      });
    }
  }
}

function volcano(p: Painter, feature: Feature): void {
  const r = feature.size / 2;
  const height = feature.height ?? 8;
  p.stamp(feature.lat, feature.lon, r * 1.35, (i, far, _e, _n, x, y, z) => {
    const t = far / (r * (1 + (noise3(x * 25, y * 25, z * 25) - 0.5) * 0.45));
    if (t < 1) {
      // A broad shield: steep at the foot, flat on top.
      p.height[i] += height * (0.12 + 0.88 * (1 - t ** 1.7));
      p.shade(i, (-0.03 - 0.09 * (1 - t)) * smooth(1, 0.7, t) + (noise3(x * 90, y * 90, z * 90) - 0.5) * 0.18);
      if (t < 0.13) {
        p.height[i] -= height * 0.3 * (1 - smooth(0.08, 0.13, t));
        p.shade(i, -0.18);
      }
    } else if (t < 1.35) p.shade(i, 0.07 * (1.35 - t));
  });
}

function mountains(p: Painter, feature: Feature, seed: number): void {
  const height = feature.height ?? 3;
  p.stamp(feature.lat, feature.lon, (feature.size / 2) * 1.25, (i, _far, east, north, x, y, z) => {
    const inside = oval(feature, east, north, x, y, z, 0.35);
    if (inside <= 0) return;
    const peaks = noise3(x * 150 + seed, y * 150, z * 150) * 0.7 + noise3(x * 330, y * 330, z * 330) * 0.3;
    p.height[i] += height * smooth(0, 0.7, inside) * peaks * 1.6;
    p.shade(i, 0.16 * smooth(0, 0.5, inside) * peaks);
  });
}

// ---------------------------------------------------------------- the two worlds

/** Craters nobody has named: very many small ones and a few large. */
function speckle(p: Painter, body: Body, count: number, keep: (lat: number, lon: number) => number): void {
  for (let k = 0; k < count; k++) {
    const u = (n: number) => mix(body === 'moon' ? 7001 : 9001, k, n) / 4294967296;
    const lat = Math.asin(2 * u(1) - 1) / RAD;
    const lon = u(2) * 360 - 180;
    const here = keep(lat, lon);
    if (u(3) > here) continue;
    // Each doubling in size is about four times rarer.
    const size = Math.min(240, (body === 'moon' ? 11 : 22) / Math.sqrt(1 - u(4) * 0.995));
    const fresh = u(5) < 0.12 ? 0.8 : u(5) < 0.4 ? 0.3 : 0.05;
    crater(p, lat, lon, size, Math.min(3, size * 0.028) * (0.5 + here * 0.5) * (body === 'mars' ? 0.6 : 1), body === 'mars' ? fresh * 0.35 : fresh * 0.7, size > 45, k);
  }
}

function paintMoon(p: Painter): void {
  const features = BODIES.moon.features;
  p.ground((x, y, z, i) => {
    const broad = noise3(x * 3, y * 3, z * 3);
    const mid = noise3(x * 11, y * 11, z * 11);
    const fine = noise3(x * 45, y * 45, z * 45);
    const grain = noise3(x * 160, y * 160, z * 160);
    const tone = 148 + (broad - 0.5) * 34 + (mid - 0.5) * 24 + (fine - 0.5) * 18 + (grain - 0.5) * 12;
    p.red[i] = tone;
    p.green[i] = tone * 0.985;
    p.blue[i] = tone * 0.955;
    p.height[i] = (broad - 0.5) * 2.4 + (mid - 0.5) * 1.6 + (fine - 0.5) * 0.7 + (grain - 0.5) * 0.35;
  });
  for (const feature of features) {
    if (feature.kind !== 'basin') continue;
    const r = feature.size / 2;
    p.stamp(feature.lat, feature.lon, r * 1.2, (i, far, _e, _n, x, y, z) => {
      const t = far / (r * (1 + (noise3(x * 6, y * 6, z * 6) - 0.5) * 0.35));
      if (feature.quiet) {
        // The rings of a great bull's eye.
        const ring = Math.max(0, 1 - Math.abs(t - 0.64) / 0.06) + Math.max(0, 1 - Math.abs(t - 0.97) / 0.06);
        p.height[i] += ring * 2.2;
        p.shade(i, ring * 0.1);
        return;
      }
      if (t < 1) p.height[i] -= (r > 800 ? 4 : 2.2) * (1 - t ** 4);
      p.height[i] += Math.max(0, 1 - Math.abs(t - 1) / 0.2) * 0.8;
      p.shade(i, (feature.tone ?? 0) * 0.4 * (1 - smooth(0.5, 1.1, t)));
    });
  }
  // The highlands are saturated with craters; the seas that came later have far fewer.
  const seas = features.filter((x) => x.kind === 'mare');
  const inSea = (lat: number, lon: number): boolean => {
    const [x, y, z] = unit(lat, lon);
    return seas.some((sea) => {
      const [a, b, c] = unit(sea.lat, sea.lon);
      return Math.acos(clamp(x * a + y * b + z * c, -1, 1)) * p.radius < (sea.size / 2) * 0.8;
    });
  };
  speckle(p, 'moon', 5200, (lat, lon) => (inSea(lat, lon) ? 0.06 : 1));
  for (const sea of seas) {
    const pale = sea.tone ?? 0;
    p.stamp(sea.lat, sea.lon, (sea.size / 2) * 1.5, (i, _far, east, north, x, y, z) => {
      const inside = oval(sea, east, north, x, y, z, 0.7);
      if (inside <= -0.14) return;
      const patchy = noise3(x * 9 + 3, y * 9, z * 9);
      const cover = smooth(-0.14, 0.2, inside) * (1 - pale * 0.5) * (0.82 + patchy * 0.3);
      // Lava flows of different ages and different metals lie side by side.
      const mottle = (patchy - 0.5) * 34 + (noise3(x * 25, y * 25, z * 25) - 0.5) * 20 + (noise3(x * 90, y * 90, z * 90) - 0.5) * 10;
      const blue = (noise3(x * 6, y * 6 + 9, z * 6) - 0.5) * 9;
      p.tint(i, 84 + mottle - blue, 84 + mottle, 87 + mottle + blue, cover * 0.92);
      p.height[i] += (-1.8 + (noise3(x * 40, y * 40, z * 40) - 0.5) * 0.25 - p.height[i]) * cover * 0.9;
    });
  }
  features.forEach((feature, n) => {
    if (feature.kind === 'crater') {
      crater(p, feature.lat, feature.lon, feature.size, Math.min(4, 0.8 + feature.size * 0.018), feature.rays ? 0.9 : 0.18, feature.size > 60 && !feature.dark, n);
      if (feature.dark) p.stamp(feature.lat, feature.lon, feature.size * 0.42, (i, far) => p.tint(i, 76, 76, 80, 0.85 * (1 - smooth(0.34, 0.42, far / feature.size))));
      if (feature.tone) p.stamp(feature.lat, feature.lon, feature.size * 0.8, (i, far) => p.shade(i, (feature.tone! * 0.5 * Math.max(0, 1 - far / (feature.size * 0.8)))));
    } else if (feature.kind === 'mountains') mountains(p, feature, n);
    else if (feature.kind === 'region' && feature.tone) {
      p.stamp(feature.lat, feature.lon, feature.size, (i, far, east, north, x, y, z) => {
        const swirl = noise3(x * 90, y * 90, z * 90) + Math.sin(east * 0.09 + north * 0.14) * 0.3;
        p.shade(i, feature.tone! * Math.max(0, 1 - far / feature.size) * (swirl > 0.55 ? 0.6 : 0.1));
      });
    } else if (feature.kind === 'region') {
      // Domes and wrinkles where lava once welled up.
      p.stamp(feature.lat, feature.lon, feature.size, (i, far, _e, _n, x, y, z) => {
        const dome = smooth(0.62, 0.85, noise3(x * 120, y * 120, z * 120)) * Math.max(0, 1 - far / feature.size);
        p.height[i] += dome * 1.4;
        p.shade(i, dome * 0.12);
      });
    }
  });
  features.forEach((feature, n) => {
    if (feature.rays) rays(p, feature, n + 101);
  });
}

function paintMars(p: Painter): void {
  const features = BODIES.mars.features;
  p.ground((x, y, z, i) => {
    const lat = Math.asin(clamp(z, -1, 1)) / RAD;
    const lon = Math.atan2(y, x) / RAD;
    const broad = noise3(x * 3, y * 3, z * 3);
    const mid = noise3(x * 10, y * 10, z * 10);
    const fine = noise3(x * 40, y * 40, z * 40);
    const grain = noise3(x * 150, y * 150, z * 150);
    const tone = (broad - 0.5) * 0.2 + (mid - 0.5) * 0.15 + (fine - 0.5) * 0.12 + (grain - 0.5) * 0.08;
    // A broken belt of darker ground circles the south.
    const warped = noise3(x * 5 + 11, y * 5, z * 5) * 0.65 + noise3(x * 14, y * 14 + 5, z * 14) * 0.35;
    const belt = smooth(0.46, 0.68, warped) * Math.max(0, 1 - Math.abs(lat + 24 + (mid - 0.5) * 30) / 30) * 0.7;
    p.red[i] = 188 * (1 + tone) * (1 - belt * 0.34);
    p.green[i] = 111 * (1 + tone * 1.15) * (1 - belt * 0.3);
    p.blue[i] = 70 * (1 + tone * 1.2) * (1 - belt * 0.16);
    // The north is a smooth low plain and the south an old high one; between them runs a broken step.
    const border = lat - 14 * Math.cos((lon - 30) * RAD) - 6 + (broad - 0.5) * 30 + (mid - 0.5) * 14;
    const south = 1 - smooth(-8, 8, border);
    p.height[i] = south * 2.2 - 2 + (mid - 0.5) * (0.5 + south) + (fine - 0.5) * (0.2 + south * 0.7) + (grain - 0.5) * 0.25 * (0.4 + south);
  });
  // The swell that carries the great volcanoes.
  const swell = (lat: number, lon: number, across: number, up: number) =>
    p.stamp(lat, lon, across / 2, (i, far) => {
      p.height[i] += up * (1 - smooth(0.2, 1, far / (across / 2)));
    });
  swell(-3, -103, 5200, 7);
  swell(25, 147, 2000, 2.5);

  for (const feature of features) {
    if (feature.kind !== 'basin') continue;
    const r = feature.size / 2;
    p.stamp(feature.lat, feature.lon, r * 1.3, (i, far, _e, _n, x, y, z) => {
      const t = far / (r * (1 + (noise3(x * 8, y * 8, z * 8) - 0.5) * 0.35));
      const depth = feature.height ?? 3;
      if (t < 1) {
        p.height[i] += (-depth - p.height[i]) * (1 - smooth(0.6, 1, t));
        p.tint(i, 218, 150, 102, (feature.tone ?? 0) * (1 - smooth(0.55, 1, t)));
      }
      p.height[i] += Math.max(0, 1 - Math.abs(t - 1) / 0.3) * depth * 0.18;
    });
  }
  speckle(p, 'mars', 3600, (lat, lon) => {
    const border = lat - 14 * Math.cos((lon - 30) * RAD) - 6;
    return border > 0 ? 0.1 : 0.85;
  });
  // Markings are colour only: dust blown off or on to the rock.
  for (const feature of features) {
    if (feature.kind !== 'albedo' && !(feature.kind === 'region' && feature.tone)) continue;
    const tone = feature.tone!;
    p.stamp(feature.lat, feature.lon, (feature.size / 2) * 1.5, (i, _far, east, north, x, y, z) => {
      const inside = oval(feature, east, north, x, y, z, 1);
      if (inside <= -0.1) return;
      const cover = smooth(-0.1, 0.45, inside) * Math.abs(tone) * (0.45 + noise3(x * 19, y * 19, z * 19) * 0.7 + noise3(x * 60, y * 60, z * 60) * 0.4);
      if (tone < 0) p.tint(i, 96, 70, 60, cover);
      else p.tint(i, 220, 148, 95, cover);
    });
  }
  features.forEach((feature, n) => {
    if (feature.kind === 'crater') {
      crater(p, feature.lat, feature.lon, feature.size, Math.min(3, 0.6 + feature.size * 0.008), 0.2, feature.size > 60, n);
      // Korolev is full of water ice the year round.
      if (feature.tone) p.stamp(feature.lat, feature.lon, feature.size * 0.45, (i, far) => p.tint(i, 232, 236, 240, 1 - smooth(0.32, 0.45, far / feature.size)));
    } else if (feature.kind === 'volcano') volcano(p, feature);
    else if (feature.kind === 'canyon') canyon(p, feature);
  });
  for (const feature of features) {
    if (feature.kind !== 'cap') continue;
    const r = feature.size / 2;
    p.stamp(feature.lat, feature.lon, r * 1.5, (i, far, east, north, x, y, z) => {
      const wobble = (noise3(x * 14, y * 14, z * 14) - 0.5) * 0.5 + (noise3(x * 50, y * 50, z * 50) - 0.5) * 0.25;
      const t = far / r + wobble;
      // Dark troughs spiral through the ice.
      const spiral = Math.sin(Math.atan2(north, east) * 3 + far / 55) > 0.82 ? 0.35 : 0;
      const ice = 1 - smooth(0.8, 1.05, t);
      p.tint(i, 238, 232, 228, ice * (1 - spiral * smooth(0.1, 0.4, t)));
      p.tint(i, 214, 188, 172, (1 - smooth(1, 1.4, t)) * 0.25 * (1 - ice));
      p.height[i] += ice * 1.2;
    });
  }
}

export function drawSurface(body: Body, width = SURFACE_WIDTH): Surface {
  const p = new Painter(width, BODIES[body].radius);
  if (body === 'moon') paintMoon(p);
  else paintMars(p);
  return p.finish();
}

/** The pixel at a place: for tests and for the colour of the ground under a settlement. */
export function sample(surface: Surface, lat: number, lon: number): { r: number; g: number; b: number; km: number } {
  const x = Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * surface.width) % surface.width;
  const y = clamp(Math.floor(((90 - lat) / 180) * surface.height), 0, surface.height - 1);
  const i = (y * surface.width + x) * 4;
  return { r: surface.pixels[i], g: surface.pixels[i + 1], b: surface.pixels[i + 2], km: (surface.pixels[i + 3] - SEA_BYTE) * KM_PER_STEP };
}
