import { MAP_H, MAP_W } from './constants.ts';
import { Noise } from './noise.ts';
import { Rng } from './rng.ts';
import { clamp, clamp01, MinHeap, smoothstep } from './util.ts';

export const B = {
  Deep: 0,
  Shallow: 1,
  Lake: 2,
  River: 3,
  Beach: 4,
  Grass: 5,
  Meadow: 6,
  Forest: 7,
  Dense: 8,
  Taiga: 9,
  Marsh: 10,
  Steppe: 11,
  Desert: 12,
  Hills: 13,
  Mountain: 14,
  Peak: 15,
  Tundra: 16,
} as const;

export type Biome = (typeof B)[keyof typeof B];

export const BIOME_NAMES = [
  'Deep sea',
  'Shallows',
  'Lake',
  'River',
  'Beach',
  'Grassland',
  'Meadow',
  'Forest',
  'Deep forest',
  'Pine forest',
  'Marsh',
  'Steppe',
  'Desert',
  'Hills',
  'Mountain',
  'Snow peak',
  'Tundra',
];

export const M = {
  None: 0,
  Stone: 1,
  Flint: 2,
  Clay: 3,
  Copper: 4,
  Tin: 5,
  Iron: 6,
  Gold: 7,
  Coal: 8,
  Salt: 9,
} as const;

export type Mineral = (typeof M)[keyof typeof M];

export const MINERAL_NAMES = ['', 'Stone', 'Flint', 'Clay', 'Copper', 'Tin', 'Iron', 'Gold', 'Coal', 'Salt'];

/** Movement cost multiplier by biome; Infinity means impassable on foot. */
const COST = [Infinity, Infinity, Infinity, 3.2, 1.1, 1, 1, 1.35, 1.7, 1.35, 1.9, 1.05, 1.35, 1.6, 2.6, Infinity, 1.2];

const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];

export class World {
  w = MAP_W;
  h = MAP_H;
  size = MAP_W * MAP_H;
  elev = new Float32Array(MAP_W * MAP_H);
  moist = new Float32Array(MAP_W * MAP_H);
  /** Annual mean temperature in degrees Celsius. */
  temp = new Float32Array(MAP_W * MAP_H);
  biome = new Uint8Array(MAP_W * MAP_H);
  /** Drainage accumulation, used for river width. */
  flow = new Float32Array(MAP_W * MAP_H);
  /** Downstream neighbour index, -1 at outlets. */
  down = new Int32Array(MAP_W * MAP_H).fill(-1);
  fert = new Float32Array(MAP_W * MAP_H);
  fertBase = new Float32Array(MAP_W * MAP_H);
  wood = new Float32Array(MAP_W * MAP_H);
  woodMax = new Float32Array(MAP_W * MAP_H);
  forage = new Float32Array(MAP_W * MAP_H);
  forageMax = new Float32Array(MAP_W * MAP_H);
  fish = new Float32Array(MAP_W * MAP_H);
  cereal = new Uint8Array(MAP_W * MAP_H);
  mineral = new Uint8Array(MAP_W * MAP_H);
  ore = new Float32Array(MAP_W * MAP_H);
  wear = new Float32Array(MAP_W * MAP_H);
  building = new Int32Array(MAP_W * MAP_H).fill(-1);
  /** Connected walkable region id, -1 for impassable tiles. */
  region = new Int32Array(MAP_W * MAP_H).fill(-1);
  /** True for walkable tiles that touch water. */
  shore = new Uint8Array(MAP_W * MAP_H);

  idx(x: number, y: number): number {
    return y * this.w + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  at(x: number, y: number): number {
    const xi = clamp(Math.floor(x), 0, this.w - 1);
    const yi = clamp(Math.floor(y), 0, this.h - 1);
    return yi * this.w + xi;
  }

  isWater(i: number): boolean {
    return this.biome[i] <= B.River;
  }

  isFreshWater(i: number): boolean {
    const b = this.biome[i];
    return b === B.River || b === B.Lake;
  }

  walkable(i: number): boolean {
    return COST[this.biome[i]] !== Infinity;
  }

  moveCost(i: number): number {
    const c = COST[this.biome[i]];
    const w = this.wear[i];
    return w > 0 ? c / (1 + Math.min(1, w) * 0.45) : c;
  }

  /** Nearest tile (spiral search) satisfying a predicate, or -1. */
  findNear(x: number, y: number, radius: number, ok: (i: number) => boolean): number {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    if (this.inBounds(cx, cy) && ok(this.idx(cx, cy))) return this.idx(cx, cy);
    for (let r = 1; r <= radius; r++) {
      for (let d = -r; d <= r; d++) {
        const cands = [
          [cx + d, cy - r],
          [cx + d, cy + r],
          [cx - r, cy + d],
          [cx + r, cy + d],
        ];
        for (const [px, py] of cands) {
          if (this.inBounds(px, py) && ok(this.idx(px, py))) return this.idx(px, py);
        }
      }
    }
    return -1;
  }

  static generate(seed: string): World {
    const world = new World();
    const rng = new Rng(`${seed}:world`);
    world.shape(seed);
    world.drain();
    world.climate(seed);
    world.resources(rng);
    world.regions();
    return world;
  }

  private shape(seed: string): void {
    const base = new Noise(`${seed}:elev`);
    const warp = new Noise(`${seed}:warp`);
    const ridge = new Noise(`${seed}:ridge`);
    const { w, h, elev } = this;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const wx = x + warp.fbm(x * 0.02, y * 0.02, 3) * 14;
        const wy = y + warp.fbm(x * 0.02 + 31, y * 0.02 + 17, 3) * 14;
        const ex = Math.abs((2 * x) / (w - 1) - 1);
        const ey = Math.abs((2 * y) / (h - 1) - 1);
        const edge = Math.max(Math.pow(ex, 3), Math.pow(ey, 3.2));
        let e = base.fbm(wx * 0.011, wy * 0.011, 6) * 0.85 + 0.16;
        e -= smoothstep(0.55, 1, edge) * 0.75;
        const mask = smoothstep(-0.05, 0.4, ridge.fbm(wx * 0.007 + 9, wy * 0.007 + 4, 3));
        const r = ridge.ridged(wx * 0.017, wy * 0.017, 4);
        e += mask * Math.max(0, r - 0.52) * 1.35;
        elev[this.idx(x, y)] = e;
      }
    }
    // Place the sea level so that a fixed share of the map is water.
    const sorted = Float32Array.from(elev).sort();
    const sea = sorted[Math.floor(sorted.length * 0.24)];
    for (let i = 0; i < elev.length; i++) elev[i] -= sea;
  }

  /** Priority flood drainage, so every land tile has a route to the sea. */
  private drain(): void {
    const { w, h, elev, down, flow } = this;
    const filled = new Float32Array(this.size);
    const seen = new Uint8Array(this.size);
    const order: number[] = [];
    const heap = new MinHeap();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          const i = this.idx(x, y);
          seen[i] = 1;
          filled[i] = elev[i];
          heap.push(i, elev[i]);
        }
      }
    }
    while (heap.size > 0) {
      const c = heap.pop();
      order.push(c);
      const cx = c % w;
      const cy = (c / w) | 0;
      for (const [dx, dy] of NEIGHBORS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!this.inBounds(nx, ny)) continue;
        const n = this.idx(nx, ny);
        if (seen[n]) continue;
        seen[n] = 1;
        filled[n] = Math.max(elev[n], filled[c] + 0.00001);
        down[n] = c;
        heap.push(n, filled[n]);
      }
    }
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      flow[i] += 1;
      if (down[i] >= 0) flow[down[i]] += flow[i];
    }
    for (let i = 0; i < this.size; i++) {
      const e = elev[i];
      if (e <= 0) this.biome[i] = e < -0.07 ? B.Deep : B.Shallow;
      else if (filled[i] - e > 0.055) this.biome[i] = B.Lake;
      else if (flow[i] > 170) this.biome[i] = B.River;
      else this.biome[i] = B.Grass;
    }
  }

  private distanceFrom(isSource: (i: number) => boolean): Float32Array {
    const out = new Float32Array(this.size).fill(1e9);
    let frontier: number[] = [];
    for (let i = 0; i < this.size; i++) {
      if (isSource(i)) {
        out[i] = 0;
        frontier.push(i);
      }
    }
    let d = 0;
    while (frontier.length && d < 60) {
      d++;
      const next: number[] = [];
      for (const c of frontier) {
        const cx = c % this.w;
        const cy = (c / this.w) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = cx + NEIGHBORS[k][0];
          const ny = cy + NEIGHBORS[k][1];
          if (!this.inBounds(nx, ny)) continue;
          const n = this.idx(nx, ny);
          if (out[n] <= d) continue;
          out[n] = d;
          next.push(n);
        }
      }
      frontier = next;
    }
    return out;
  }

  private climate(seed: string): void {
    const noise = new Noise(`${seed}:climate`);
    const wetNoise = new Noise(`${seed}:wet`);
    const fresh = this.distanceFrom((i) => this.biome[i] === B.River || this.biome[i] === B.Lake);
    const sea = this.distanceFrom((i) => this.biome[i] === B.Deep || this.biome[i] === B.Shallow);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = this.idx(x, y);
        const e = this.elev[i];
        const t = 5 + 15 * (y / this.h) - Math.max(0, e - 0.28) * 18 + noise.fbm(x * 0.02, y * 0.02, 3) * 2.5;
        this.temp[i] = t;
        let m = 0.46 + wetNoise.fbm(x * 0.016, y * 0.016, 4) * 0.75;
        m += Math.exp(-fresh[i] / 6) * 0.2 + Math.exp(-sea[i] / 18) * 0.1;
        m -= Math.max(0, t - 17) * 0.025;
        m = clamp01(m);
        this.moist[i] = m;
        if (this.biome[i] !== B.Grass) continue;
        let b: Biome = B.Grass;
        const nearSea = sea[i] <= 1;
        if (e > 0.84) b = B.Peak;
        else if (e > 0.62) b = B.Mountain;
        else if (e > 0.43) b = B.Hills;
        else if (nearSea && e < 0.05) b = B.Beach;
        else if (t < 5.5) b = m > 0.55 ? B.Taiga : B.Tundra;
        else if (m > 0.68 && e < 0.07 && (fresh[i] <= 3 || sea[i] <= 3)) b = B.Marsh;
        else if (m > 0.72) b = t < 9 ? B.Taiga : B.Dense;
        else if (m > 0.56) b = t < 9 ? B.Taiga : B.Forest;
        else if (m > 0.44) b = B.Meadow;
        else if (m > 0.24) b = B.Grass;
        else if (m > 0.12 || t < 14) b = B.Steppe;
        else b = B.Desert;
        this.biome[i] = b;
      }
    }
    for (let i = 0; i < this.size; i++) {
      const b = this.biome[i];
      let f = [0, 0, 0, 0, 0.15, 0.65, 0.75, 0.55, 0.5, 0.35, 0.5, 0.35, 0.08, 0.28, 0.05, 0, 0.15][b];
      if (!this.isWater(i) && fresh[i] <= 3) f += 0.3 * (1 - (fresh[i] - 1) / 3);
      f *= 0.8 + this.moist[i] * 0.35;
      this.fertBase[i] = clamp(f, 0, 1.15);
      this.fert[i] = this.fertBase[i];
    }
    for (let i = 0; i < this.size; i++) {
      if (this.isWater(i)) continue;
      const x = i % this.w;
      const y = (i / this.w) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + NEIGHBORS[k][0];
        const ny = y + NEIGHBORS[k][1];
        if (this.inBounds(nx, ny) && this.isWater(this.idx(nx, ny))) {
          this.shore[i] = 1;
          break;
        }
      }
    }
  }

  private resources(rng: Rng): void {
    const woodByBiome = [0, 0, 0, 0, 0, 4, 8, 70, 110, 80, 18, 0, 0, 20, 4, 0, 3];
    const forageByBiome = [0, 0, 0, 0, 2, 7, 9, 8, 6, 3.5, 9, 3, 0.8, 3.5, 0.8, 0, 1.2];
    for (let i = 0; i < this.size; i++) {
      const b = this.biome[i];
      const rich = 0.6 + rng.next() * 0.8;
      this.woodMax[i] = woodByBiome[b] * rich;
      this.wood[i] = this.woodMax[i];
      let f = forageByBiome[b] * rich;
      if (this.shore[i]) f *= 1.25;
      this.forageMax[i] = f;
      this.forage[i] = f * 0.7;
      if (this.isWater(i)) this.fish[i] = b === B.Deep ? 14 : b === B.River ? 6 : 10;
    }

    const cluster = (
      count: number,
      radius: number,
      density: number,
      fits: (i: number) => boolean,
      place: (i: number) => void,
    ) => {
      let placed = 0;
      for (let tries = 0; placed < count && tries < 6000; tries++) {
        const x = rng.int(this.w);
        const y = rng.int(this.h);
        if (!fits(this.idx(x, y))) continue;
        placed++;
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy > radius * radius) continue;
            if (!this.inBounds(x + dx, y + dy) || !rng.chance(density)) continue;
            const j = this.idx(x + dx, y + dy);
            if (fits(j)) place(j);
          }
        }
      }
    };

    const isOpen = (i: number) => {
      const b = this.biome[i];
      return b === B.Grass || b === B.Meadow || b === B.Steppe;
    };
    // Wild cereals: agriculture can only be invented where these grow.
    cluster(22, 7, 0.55, isOpen, (i) => (this.cereal[i] = 1));

    const rocky = (i: number) => this.biome[i] === B.Hills || this.biome[i] === B.Mountain;
    const set = (m: Mineral, amount: number) => (i: number) => {
      this.mineral[i] = m;
      this.ore[i] = amount * (0.6 + rng.next() * 0.8);
    };
    for (let i = 0; i < this.size; i++) {
      if (rocky(i) && rng.chance(0.22)) set(M.Stone, 4000)(i);
      const bank = this.shore[i] && (this.biome[i] === B.Grass || this.biome[i] === B.Meadow || this.biome[i] === B.Marsh);
      if (bank && rng.chance(0.2)) set(M.Clay, 2500)(i);
    }
    cluster(55, 2, 0.4, (i) => rocky(i) || (this.shore[i] === 1 && isOpen(i)), set(M.Flint, 900));
    cluster(14, 3, 0.45, rocky, set(M.Copper, 1400));
    cluster(5, 2, 0.5, rocky, set(M.Tin, 800));
    cluster(16, 3, 0.5, (i) => rocky(i) || this.biome[i] === B.Marsh, set(M.Iron, 3000));
    cluster(4, 2, 0.3, rocky, set(M.Gold, 200));
    cluster(10, 3, 0.45, (i) => rocky(i) || this.biome[i] === B.Dense || this.biome[i] === B.Tundra, set(M.Coal, 5000));
    cluster(9, 2, 0.5, (i) => this.biome[i] === B.Beach || this.biome[i] === B.Steppe || this.biome[i] === B.Desert, set(M.Salt, 2000));
  }

  private regions(): void {
    let next = 0;
    const stack: number[] = [];
    for (let start = 0; start < this.size; start++) {
      if (this.region[start] >= 0 || !this.walkable(start)) continue;
      this.region[start] = next;
      stack.push(start);
      while (stack.length) {
        const c = stack.pop()!;
        const cx = c % this.w;
        const cy = (c / this.w) | 0;
        for (const [dx, dy] of NEIGHBORS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!this.inBounds(nx, ny)) continue;
          const n = this.idx(nx, ny);
          if (this.region[n] < 0 && this.walkable(n)) {
            this.region[n] = next;
            stack.push(n);
          }
        }
      }
      next++;
    }
  }
}
