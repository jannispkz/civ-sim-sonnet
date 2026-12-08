import { BT } from '../sim/buildings.ts';
import { hash2 } from '../sim/rng.ts';
import type { Sim } from '../sim/sim.ts';
import type { Building } from '../sim/types.ts';
import { B, M, type World } from '../sim/world.ts';
import { css, mix, scale, type RGB } from './color.ts';
import {
  DEEP_WATER,
  FOAM,
  groundColor,
  LAKE_WATER,
  leafColors,
  PINE,
  RIVER,
  RIVER_BANK,
  SHALLOW_WATER,
  SNOW,
  SUMMER,
  type Look,
} from './palette.ts';

export type MakeCanvas = (w: number, h: number) => HTMLCanvasElement;

/** Tiles along one side of a cached terrain chunk. */
export const CHUNK = 16;
/** Pixels per tile of the whole-map bitmap. */
export const OVERVIEW_PPT = 3;

const NEAR = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
const DETAIL = [12, 32];
const SAMPLES = [2, 6];
const LIMIT = [220, 60];

const lookKey = (l: Look) => `${l.season}${l.snow}`;

export interface Chunk {
  canvas: HTMLCanvasElement;
  /** Season and snow it was painted for. */
  look: string;
  /** Set when something on it has changed. */
  stale: boolean;
}

function vnoise(x: number, y: number, salt: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const a = hash2(xi, yi, salt);
  const b = hash2(xi + 1, yi, salt);
  const c = hash2(xi, yi + 1, salt);
  const d = hash2(xi + 1, yi + 1, salt);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

interface Palette {
  key: string;
  /** Red, green and blue of every tile. */
  tiles: Float32Array;
}

export class Terrain {
  private sim: Sim;
  private world: World;
  private make: MakeCanvas;
  private palettes = new Map<string, Palette>();
  private overviews = new Map<string, HTMLCanvasElement>();
  private chunks: Map<number, Chunk>[] = [new Map(), new Map()];

  constructor(sim: Sim, make: MakeCanvas) {
    this.sim = sim;
    this.world = sim.world;
    this.make = make;
  }

  /** Mark cached pictures of tiles that have changed for repainting. */
  invalidate(tiles: Iterable<number>): void {
    const stale = new Set<number>();
    const w = this.world.w;
    for (const i of tiles) {
      const x = i % w;
      const y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy += 2) {
        for (let dx = -1; dx <= 1; dx += 2) stale.add(this.key(Math.floor((x + dx) / CHUNK), Math.floor((y + dy) / CHUNK)));
      }
    }
    for (const level of this.chunks) {
      for (const [key, chunk] of level) if (stale.has(key)) chunk.stale = true;
    }
  }

  /** Repaint the distant view next time it is needed. */
  clearOverview(): void {
    this.overviews.clear();
  }

  private key(cx: number, cy: number): number {
    return (cy + 1) * 4096 + cx + 1;
  }

  private palette(look: Look): Palette {
    const key = lookKey(look);
    const cached = this.palettes.get(key);
    if (cached) return cached;
    const world = this.world;
    const tiles = new Float32Array(world.size * 3);
    for (let i = 0; i < world.size; i++) {
      const biome = world.biome[i];
      let color = groundColor(biome, look);
      if (look.snow > 0 && biome > B.River) {
        const cover = Math.max(0, Math.min(1, (1.5 - (world.temp[i] - look.snow * 1.5)) / 4));
        color = mix(color, SNOW, cover * 0.88);
      }
      tiles[i * 3] = color[0];
      tiles[i * 3 + 1] = color[1];
      tiles[i * 3 + 2] = color[2];
    }
    const made = { key, tiles };
    this.palettes.set(key, made);
    return made;
  }

  private elevation(u: number, v: number): number {
    const { w, h, elev } = this.world;
    const x = Math.max(0, Math.min(w - 1.001, u - 0.5));
    const y = Math.max(0, Math.min(h - 1.001, v - 0.5));
    const xi = x | 0;
    const yi = y | 0;
    const fx = x - xi;
    const fy = y - yi;
    const i = yi * w + xi;
    const top = elev[i] + (elev[i + 1] - elev[i]) * fx;
    const bottom = elev[i + w] + (elev[i + w + 1] - elev[i + w]) * fx;
    return top + (bottom - top) * fy;
  }

  /** Paint one ground sample, with soft organic borders between kinds of land. */
  private ground(u: number, v: number, palette: Palette, out: Uint8ClampedArray, o: number): void {
    const { w, h, biome } = this.world;
    // Wavy borders: a broad wander plus a finer ripple.
    const wx = (vnoise(u * 1.1, v * 1.1, 11) - 0.5) * 0.7 + (vnoise(u * 3.4, v * 3.4, 13) - 0.5) * 0.26;
    const wy = (vnoise(u * 1.1, v * 1.1, 23) - 0.5) * 0.7 + (vnoise(u * 3.4, v * 3.4, 29) - 0.5) * 0.26;
    const x = Math.max(0, Math.min(w - 1.001, u + wx - 0.5));
    const y = Math.max(0, Math.min(h - 1.001, v + wy - 0.5));
    const xi = x | 0;
    const yi = y | 0;
    const fx = x - xi;
    const fy = y - yi;
    const i = yi * w + xi;
    const corners = [i, i + 1, i + w, i + w + 1];
    const weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    let water = 0;
    for (let k = 0; k < 4; k++) if (biome[corners[k]] <= B.Lake) water += weights[k];
    // A narrow band of blending keeps shorelines crisp without stair steps.
    const sea = Math.max(0, Math.min(1, (water - 0.45) / 0.1));
    let r = 0;
    let g = 0;
    let b = 0;
    if (sea < 1) {
      let total = 0;
      for (let k = 0; k < 4; k++) {
        const c = corners[k];
        if (biome[c] <= B.Lake) continue;
        const weight = weights[k];
        r += palette.tiles[c * 3] * weight;
        g += palette.tiles[c * 3 + 1] * weight;
        b += palette.tiles[c * 3 + 2] * weight;
        total += weight;
      }
      r /= total;
      g /= total;
      b /= total;
    }
    if (sea > 0) {
      // Colour by depth, which changes smoothly, rather than tile by tile.
      const e = this.elevation(u, v);
      let wr = LAKE_WATER[0];
      let wg = LAKE_WATER[1];
      let wb = LAKE_WATER[2];
      if (e <= 0.004) {
        const t = Math.max(0, Math.min(1, -e / 0.2));
        wr = SHALLOW_WATER[0] + (DEEP_WATER[0] - SHALLOW_WATER[0]) * t;
        wg = SHALLOW_WATER[1] + (DEEP_WATER[1] - SHALLOW_WATER[1]) * t;
        wb = SHALLOW_WATER[2] + (DEEP_WATER[2] - SHALLOW_WATER[2]) * t;
      }
      r += (wr - r) * sea;
      g += (wg - g) * sea;
      b += (wb - b) * sea;
    }
    // A pale line along every shore.
    const edge = Math.max(0, 1 - Math.abs(water - 0.48) / 0.17);
    if (edge > 0) {
      const t = edge * 0.55;
      r += (FOAM[0] - r) * t;
      g += (FOAM[1] - g) * t;
      b += (FOAM[2] - b) * t;
    }
    const wet = water > 0.5;
    // Light falls from the north west.
    const slope = this.elevation(u - 0.7, v - 0.7) - this.elevation(u + 0.7, v + 0.7);
    const lit = 1 + Math.max(-0.24, Math.min(0.24, -slope * (wet ? 0.3 : 1.7)));
    const grain = 0.955 + vnoise(u * 3.1, v * 3.1, 5) * 0.09;
    out[o] = r * lit * grain;
    out[o + 1] = g * lit * grain;
    out[o + 2] = b * lit * grain;
    out[o + 3] = 255;
  }

  /** The whole map in one picture, for distant views and the minimap. */
  overview(look: Look = SUMMER): HTMLCanvasElement {
    const palette = this.palette(look);
    const cached = this.overviews.get(palette.key);
    if (cached) return cached;
    const world = this.world;
    const k = OVERVIEW_PPT;
    const canvas = this.make(world.w * k, world.h * k);
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(canvas.width, canvas.height);
    const data = image.data;
    const leaves = leafColors(look.season)[0];
    for (let py = 0; py < canvas.height; py++) {
      const v = (py + 0.5) / k;
      for (let px = 0; px < canvas.width; px++) {
        const u = (px + 0.5) / k;
        const o = (py * canvas.width + px) * 4;
        this.ground(u, v, palette, data, o);
        const i = (v | 0) * world.w + (u | 0);
        const wood = world.wood[i];
        if (wood > 10 && hash2(px, py, 7) < Math.min(0.75, wood / 120)) {
          const canopy = world.biome[i] === B.Taiga ? PINE[0] : leaves;
          data[o] += (canopy[0] - data[o]) * 0.62;
          data[o + 1] += (canopy[1] - data[o + 1]) * 0.62;
          data[o + 2] += (canopy[2] - data[o + 2]) * 0.62;
        }
      }
    }
    ctx.putImageData(image, 0, 0);
    ctx.save();
    ctx.scale(k, k);
    this.rivers(ctx, 0, 0, world.w, world.h, look);
    ctx.restore();
    if (this.overviews.size >= 4) this.overviews.delete(this.overviews.keys().next().value!);
    this.overviews.set(palette.key, canvas);
    return canvas;
  }

  /** The cached square of terrain at level 0 (12 px per tile) or 1 (32 px per tile), if any. */
  peek(cx: number, cy: number, level: number): Chunk | undefined {
    const cache = this.chunks[level];
    const key = this.key(cx, cy);
    const hit = cache.get(key);
    if (hit) {
      // Move to the back of the eviction queue.
      cache.delete(key);
      cache.set(key, hit);
    }
    return hit;
  }

  outdated(chunk: Chunk, look: Look): boolean {
    return chunk.stale || chunk.look !== lookKey(look);
  }

  /** Paint (or repaint) a square of terrain. */
  build(cx: number, cy: number, level: number, look: Look): Chunk {
    const cache = this.chunks[level];
    const key = this.key(cx, cy);
    const made = { canvas: this.paintChunk(cx, cy, level, look), look: lookKey(look), stale: false };
    cache.delete(key);
    cache.set(key, made);
    while (cache.size > LIMIT[level]) cache.delete(cache.keys().next().value!);
    return made;
  }

  private paintChunk(cx: number, cy: number, level: number, look: Look): HTMLCanvasElement {
    const ppt = DETAIL[level];
    const k = SAMPLES[level];
    const world = this.world;
    const canvas = this.make(CHUNK * ppt, CHUNK * ppt);
    const ctx = canvas.getContext('2d')!;
    const palette = this.palette(look);

    const side = CHUNK * k + 2;
    const small = this.make(side, side);
    const sctx = small.getContext('2d')!;
    const image = sctx.createImageData(side, side);
    for (let sy = 0; sy < side; sy++) {
      for (let sx = 0; sx < side; sx++) {
        this.ground(cx * CHUNK + (sx - 0.5) / k, cy * CHUNK + (sy - 0.5) / k, palette, image.data, (sy * side + sx) * 4);
      }
    }
    sctx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 1, 1, CHUNK * k, CHUNK * k, 0, 0, canvas.width, canvas.height);

    const x0 = Math.max(0, cx * CHUNK - 1);
    const y0 = Math.max(0, cy * CHUNK - 1);
    const x1 = Math.min(world.w, (cx + 1) * CHUNK + 1);
    const y1 = Math.min(world.h, (cy + 1) * CHUNK + 1);
    ctx.save();
    ctx.scale(ppt, ppt);
    ctx.translate(-cx * CHUNK, -cy * CHUNK);
    this.rivers(ctx, x0, y0, x1, y1, look);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * world.w + x;
        const b = this.sim.buildings.get(world.building[i]);
        if (b?.type === BT.Field) this.field(ctx, x, y, b, look);
        else {
          if (level === 1) this.detail(ctx, x, y, i, look);
          const kind = world.biome[i];
          if (kind === B.Mountain || kind === B.Peak) this.mountain(ctx, x, y, kind, look);
          if (world.wear[i] > 0.35) this.trail(ctx, x, y, i);
          if (world.mineral[i]) this.mineral(ctx, x, y, world.mineral[i]);
        }
      }
    }
    this.trees(ctx, x0, y0, x1, y1, look);
    ctx.restore();
    return canvas;
  }

  private rivers(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, look: Look): void {
    const world = this.world;
    const { w, biome, flow, down } = world;
    const frozen = look.snow >= 5;
    const wet = (j: number) => biome[j] === B.Deep || biome[j] === B.Shallow || biome[j] === B.Lake;
    // Rivers, and the narrow pools and inlets they pass through.
    const stream = (i: number) => {
      if (biome[i] === B.River) return true;
      if (flow[i] <= 170 || !wet(i)) return false;
      const x = i % w;
      const y = (i / w) | 0;
      let open = 0;
      for (const [dx, dy] of NEAR) if (world.inBounds(x + dx, y + dy) && wet((y + dy) * w + x + dx)) open++;
      return open < 6;
    };
    const at = (i: number): [number, number] => {
      const x = i % w;
      const y = (i / w) | 0;
      const d = down[i];
      if (d < 0 || !stream(i)) return [x + 0.5, y + 0.5];
      // Swing from side to side across the direction of flow, so even a straight reach meanders.
      const dx = (d % w) - x;
      const dy = ((d / w) | 0) - y;
      const length = Math.hypot(dx, dy) || 1;
      const swing = (hash2(x, y, 3) - 0.5) * 0.85;
      return [x + 0.5 - (dy / length) * swing, y + 0.5 + (dx / length) * swing];
    };
    /** Curves as [width, x0, y0, cx, cy, x1, y1, has banks]. */
    const curves: number[][] = [];
    for (let y = Math.max(0, y0 - 1); y < Math.min(world.h, y1 + 1); y++) {
      for (let x = Math.max(0, x0 - 1); x < Math.min(w, x1 + 1); x++) {
        const i = y * w + x;
        const d = down[i];
        if (!stream(i) || d < 0) continue;
        const width = Math.max(0.4, Math.min(1.4, 0.2 + Math.sqrt(flow[i]) / 52));
        const bank = biome[i] === B.River ? 1 : 0;
        const upstream: number[] = [];
        for (const [dx, dy] of NEAR) {
          if (!world.inBounds(x + dx, y + dy)) continue;
          const n = (y + dy) * w + x + dx;
          if (down[n] === i && (stream(n) || biome[n] === B.Lake)) upstream.push(n);
        }
        upstream.sort((a, b) => flow[b] - flow[a]);
        const here = at(i);
        const next = at(d);
        const out = [(here[0] + next[0]) / 2, (here[1] + next[1]) / 2];
        if (upstream.length) {
          const from = at(upstream[0]);
          curves.push([width, (from[0] + here[0]) / 2, (from[1] + here[1]) / 2, here[0], here[1], out[0], out[1], bank]);
          for (const u of upstream.slice(1)) {
            const side = at(u);
            curves.push([width * 0.75, (side[0] + here[0]) / 2, (side[1] + here[1]) / 2, here[0], here[1], here[0], here[1], bank]);
          }
        } else curves.push([width * 0.8, here[0], here[1], here[0], here[1], out[0], out[1], bank]);
        // The last step into a lake or the sea, fading in just past the shore.
        if (!stream(d)) {
          const end = [(out[0] + next[0]) / 2, (out[1] + next[1]) / 2];
          curves.push([width * 0.8, out[0], out[1], end[0], end[1], end[0], end[1], 0]);
        }
      }
    }
    ctx.lineCap = 'round';
    for (const [color, extra, alpha] of [
      [RIVER_BANK, 0.24, 0.55],
      [frozen ? mix(RIVER, SNOW, 0.55) : RIVER, 0, 1],
    ] as [RGB, number, number][]) {
      ctx.strokeStyle = css(color, alpha);
      for (const [width, ax, ay, cx, cy, bx, by, bank] of curves) {
        if (extra && !bank) continue;
        ctx.lineWidth = width + extra;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(cx, cy, bx, by);
        ctx.stroke();
      }
    }
  }

  private detail(ctx: CanvasRenderingContext2D, x: number, y: number, i: number, look: Look): void {
    const world = this.world;
    const biome = world.biome[i];
    const r = (salt: number) => hash2(x, y, salt);
    const snowy = look.snow >= 3 && world.temp[i] - look.snow * 1.5 < 0;
    ctx.lineCap = 'round';

    if (biome <= B.Lake) {
      if (r(81) < 0.16) {
        ctx.strokeStyle = 'rgba(220,240,250,0.28)';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.arc(x + r(82), y + r(83), 0.18 + r(84) * 0.12, 1.15 * Math.PI, 1.85 * Math.PI);
        ctx.stroke();
      }
      return;
    }
    if (biome === B.River) return;

    if (biome === B.Grass || biome === B.Meadow || biome === B.Steppe || biome === B.Tundra) {
      const dry = biome === B.Steppe || look.season === 'Autumn';
      const color: RGB = snowy ? [190, 196, 190] : dry ? [150, 130, 72] : biome === B.Tundra ? [122, 128, 100] : [96, 130, 58];
      const tufts = Math.floor(r(1) * (biome === B.Meadow ? 3.4 : 2.4));
      ctx.strokeStyle = css(color, 0.75);
      ctx.lineWidth = 0.045;
      for (let k = 0; k < tufts; k++) {
        const tx = x + r(2 + k);
        const ty = y + r(9 + k);
        ctx.beginPath();
        ctx.moveTo(tx - 0.07, ty);
        ctx.lineTo(tx - 0.1, ty - 0.12);
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx, ty - 0.17);
        ctx.moveTo(tx + 0.07, ty);
        ctx.lineTo(tx + 0.1, ty - 0.12);
        ctx.stroke();
      }
      if (biome === B.Meadow && (look.season === 'Spring' || look.season === 'Summer') && r(30) < 0.45) {
        const petals = ['#f2efe4', '#f0d35a', '#c58fd0', '#e8866a'];
        ctx.fillStyle = petals[Math.floor(r(31) * petals.length)];
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.arc(x + r(32) * 0.6 + r(33 + k) * 0.4, y + r(38) * 0.6 + r(39 + k) * 0.4, 0.04, 0, 7);
          ctx.fill();
        }
      }
    }
    if (world.cereal[i] && !snowy) {
      ctx.strokeStyle = look.season === 'Spring' ? '#9db556' : '#d9b457';
      ctx.fillStyle = look.season === 'Spring' ? '#b7c970' : '#e6c56a';
      ctx.lineWidth = 0.04;
      for (let k = 0; k < 5; k++) {
        const tx = x + r(60 + k);
        const ty = y + r(66 + k);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + 0.03, ty - 0.22);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(tx + 0.03, ty - 0.24, 0.032, 0.07, 0.15, 0, 7);
        ctx.fill();
      }
    }
    if (biome === B.Marsh) {
      ctx.fillStyle = 'rgba(74,112,120,0.55)';
      ctx.beginPath();
      ctx.ellipse(x + r(40), y + r(41), 0.28, 0.14, 0, 0, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,90,44,0.85)';
      ctx.lineWidth = 0.04;
      for (let k = 0; k < 4; k++) {
        const tx = x + r(42 + k);
        const ty = y + r(47 + k);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + 0.04, ty - 0.26);
        ctx.stroke();
      }
    }
    if (biome === B.Desert && r(50) < 0.35) {
      ctx.strokeStyle = 'rgba(150,120,76,0.45)';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(x + 0.1, y + r(51));
      ctx.quadraticCurveTo(x + 0.5, y + r(51) - 0.18, x + 0.9, y + r(51));
      ctx.stroke();
    }
    if (biome === B.Hills && r(52) < 0.42) {
      const cx = x + 0.2 + r(53) * 0.6;
      const cy = y + 0.45 + r(54) * 0.5;
      const rx = 0.3 + r(55) * 0.28;
      ctx.fillStyle = snowy ? 'rgba(225,230,236,0.8)' : 'rgba(170,168,122,0.75)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, rx * 0.6, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(70,66,44,0.22)';
      ctx.beginPath();
      ctx.ellipse(cx + rx * 0.25, cy, rx * 0.7, rx * 0.42, 0, Math.PI, 0);
      ctx.fill();
    }
    if (biome === B.Beach && r(70) < 0.3) {
      ctx.fillStyle = 'rgba(150,128,96,0.6)';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(x + r(71 + k), y + r(74 + k), 0.035, 0, 7);
        ctx.fill();
      }
    }
  }

  private mountain(ctx: CanvasRenderingContext2D, x: number, y: number, biome: number, look: Look): void {
    const r = (salt: number) => hash2(x, y, salt);
    if (r(55) > (biome === B.Peak ? 0.55 : 0.34)) return;
    const cx = x + r(56);
    const cy = y + 0.6 + r(57) * 0.6;
    const half = 0.45 + r(58) * r(58) * 0.75 + (biome === B.Peak ? 0.2 : 0);
    const rise = half * (0.85 + r(61) * 0.45);
    const lean = (r(62) - 0.5) * half * 0.6;
    const rock: RGB = r(63) < 0.5 ? [154, 145, 132] : [144, 137, 128];
    ctx.fillStyle = css(rock);
    ctx.beginPath();
    ctx.moveTo(cx - half, cy);
    ctx.lineTo(cx - half * 0.45 + lean * 0.5, cy - rise * 0.62);
    ctx.lineTo(cx + lean, cy - rise);
    ctx.lineTo(cx + half * 0.55 + lean * 0.4, cy - rise * 0.5);
    ctx.lineTo(cx + half, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = css(scale(rock, 0.72));
    ctx.beginPath();
    ctx.moveTo(cx + lean, cy - rise);
    ctx.lineTo(cx + half * 0.55 + lean * 0.4, cy - rise * 0.5);
    ctx.lineTo(cx + half, cy);
    ctx.lineTo(cx + half * 0.18, cy);
    ctx.lineTo(cx + lean * 0.6 + half * 0.06, cy - rise * 0.5);
    ctx.closePath();
    ctx.fill();
    if (biome === B.Peak || look.snow >= 2) {
      ctx.fillStyle = css(SNOW);
      ctx.beginPath();
      ctx.moveTo(cx - half * 0.3 + lean * 0.7, cy - rise * 0.73);
      ctx.lineTo(cx + lean, cy - rise);
      ctx.lineTo(cx + half * 0.3 + lean * 0.7, cy - rise * 0.74);
      ctx.lineTo(cx + lean + half * 0.06, cy - rise * 0.7);
      ctx.lineTo(cx + lean - half * 0.08, cy - rise * 0.8);
      ctx.closePath();
      ctx.fill();
    }
  }

  private mineral(ctx: CanvasRenderingContext2D, x: number, y: number, kind: number): void {
    const color =
      kind === M.Stone
        ? '#b9b4ab'
        : kind === M.Flint
          ? '#4d525c'
          : kind === M.Clay
            ? '#b0694a'
            : kind === M.Copper
              ? '#3fa98a'
              : kind === M.Tin
                ? '#cfd6de'
                : kind === M.Iron
                  ? '#9a4c30'
                  : kind === M.Gold
                    ? '#f2c94c'
                    : kind === M.Coal
                      ? '#2a2a2e'
                      : '#f4f1ea';
    const r = (salt: number) => hash2(x, y, salt);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(30,24,18,0.35)';
    ctx.lineWidth = 0.025;
    const count = kind === M.Stone || kind === M.Clay ? 2 : 3;
    for (let k = 0; k < count; k++) {
      const cx = x + 0.18 + r(90 + k) * 0.64;
      const cy = y + 0.25 + r(94 + k) * 0.6;
      const s = 0.07 + r(98 + k) * 0.07;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy);
      ctx.lineTo(cx - s * 0.4, cy - s * 0.9);
      ctx.lineTo(cx + s * 0.6, cy - s * 0.7);
      ctx.lineTo(cx + s, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private trail(ctx: CanvasRenderingContext2D, x: number, y: number, i: number): void {
    const world = this.world;
    const wear = world.wear[i];
    ctx.strokeStyle = css([164, 134, 94], Math.min(0.8, wear * 0.62));
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.min(0.42, 0.14 + wear * 0.18);
    const cx = x + 0.5;
    const cy = y + 0.5;
    let joined = false;
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [-1, 1],
    ]) {
      if (!world.inBounds(x + dx, y + dy) || world.wear[world.idx(x + dx, y + dy)] <= 0.35) continue;
      joined = true;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx, cy + dy);
      ctx.stroke();
    }
    if (!joined) {
      ctx.beginPath();
      ctx.moveTo(cx - 0.12, cy);
      ctx.lineTo(cx + 0.12, cy);
      ctx.stroke();
    }
  }

  private field(ctx: CanvasRenderingContext2D, x: number, y: number, b: Building, look: Look): void {
    const built = b.progress >= 1;
    // Each plot has its own soil, crop shade and furrow direction, like real farmland.
    const own = hash2(b.x, b.y, 12);
    const across = hash2(b.x, b.y, 31) < 0.5;
    const soil: RGB = look.snow >= 3 ? [188, 188, 188] : mix([116, 86, 56], [154, 120, 78], own);
    // A grassy margin separates neighbouring plots.
    const left = x === b.x ? 0.11 : 0;
    const top = y === b.y ? 0.11 : 0;
    const right = x === b.x + 1 ? 0.11 : -0.02;
    const bottom = y === b.y + 1 ? 0.11 : -0.02;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + left, y + top, 1 - left - right, 1 - top - bottom);
    ctx.fillStyle = css(soil, built ? 1 : 0.55);
    ctx.fill();
    ctx.clip();
    // Work in a frame where the furrows always run left to right.
    if (!across) {
      ctx.translate(x + 0.5, y + 0.5);
      ctx.rotate(Math.PI / 2);
      ctx.translate(-x - 0.5, -y - 0.5);
    }
    ctx.strokeStyle = 'rgba(70,48,30,0.38)';
    ctx.lineWidth = 0.06;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(x, y + 0.14 + k * 0.25);
      ctx.lineTo(x + 1, y + 0.14 + k * 0.25);
      ctx.stroke();
    }
    if (built && b.sown) {
      const g = b.ripe ? 1 : b.growth;
      const color: RGB = b.ripe
        ? mix([232, 196, 84], [204, 158, 70], own)
        : mix(mix([98, 150, 60], [138, 172, 70], own), [172, 170, 68], Math.max(0, g - 0.6) * 2.5);
      ctx.strokeStyle = css(color);
      ctx.lineWidth = 0.05 + g * 0.06;
      ctx.lineCap = 'round';
      const height = 0.05 + g * 0.2;
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 6; col++) {
          const px = x + 0.08 + col * 0.17 + (hash2(x + col, y + row, 15) - 0.5) * 0.06;
          const py = y + 0.2 + row * 0.25;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + 0.02, py - height);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private trees(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, look: Look): void {
    const world = this.world;
    const leaves = leafColors(look.season);
    // Row by row, so that nearer trees overlap farther ones.
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * world.w + x;
        const wood = world.wood[i];
        if (wood <= 3 || world.building[i] >= 0) continue;
        const biome = world.biome[i];
        const thin = hash2(x, y, 46);
        const count = wood > 78 ? (thin < 0.45 ? 3 : 2) : wood > 36 ? (thin < 0.4 ? 2 : 1) : wood > 11 && thin < 0.7 ? 1 : 0;
        if (!count) {
          if (hash2(x, y, 41) < 0.3) this.bush(ctx, x + 0.2 + hash2(x, y, 42) * 0.6, y + 0.3 + hash2(x, y, 43) * 0.6, leaves);
          continue;
        }
        for (let k = 0; k < count; k++) {
          const tx = x + 0.14 + hash2(x, y, 50 + k) * 0.72;
          const ty = y + (k + 0.5) / count + (hash2(x, y, 60 + k) - 0.5) * 0.3;
          const size = 0.34 + hash2(x, y, 70 + k) * 0.2;
          const pine = biome === B.Taiga || biome === B.Mountain || (biome === B.Hills && hash2(x, y, 44) < 0.6) || hash2(x, y, 45 + k) < 0.1;
          if (pine) this.pine(ctx, tx, ty, size, look, k);
          else this.broadleaf(ctx, tx, ty, size, leaves[Math.floor(hash2(x, y, 80 + k) * leaves.length)], look);
        }
      }
    }
  }

  private shadow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.fillStyle = 'rgba(24,32,12,0.24)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.35, y + r * 0.1, r * 0.95, r * 0.42, 0, 0, 7);
    ctx.fill();
  }

  private bush(ctx: CanvasRenderingContext2D, x: number, y: number, leaves: RGB[]): void {
    this.shadow(ctx, x, y, 0.16);
    ctx.fillStyle = css(scale(leaves[0], 0.92));
    ctx.beginPath();
    ctx.arc(x - 0.07, y - 0.07, 0.1, 0, 7);
    ctx.arc(x + 0.07, y - 0.08, 0.12, 0, 7);
    ctx.fill();
  }

  private pine(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, look: Look, k: number): void {
    this.shadow(ctx, x, y, size * 0.8);
    ctx.fillStyle = '#6a4a30';
    ctx.fillRect(x - 0.04, y - size * 0.35, 0.08, size * 0.35);
    const color = PINE[k % PINE.length];
    for (let tier = 0; tier < 3; tier++) {
      const base = y - size * (0.25 + tier * 0.52);
      const half = size * (0.68 - tier * 0.16);
      ctx.fillStyle = css(scale(color, 1 + tier * 0.09));
      ctx.beginPath();
      ctx.moveTo(x - half, base);
      ctx.lineTo(x, base - size * 0.85);
      ctx.lineTo(x + half, base);
      ctx.closePath();
      ctx.fill();
      if (look.snow >= 3) {
        ctx.fillStyle = 'rgba(236,242,248,0.85)';
        ctx.beginPath();
        ctx.moveTo(x - half * 0.4, base - size * 0.5);
        ctx.lineTo(x, base - size * 0.85);
        ctx.lineTo(x + half * 0.4, base - size * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private broadleaf(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: RGB, look: Look): void {
    this.shadow(ctx, x, y, size);
    ctx.strokeStyle = '#6e4d31';
    ctx.lineWidth = size * 0.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - size * 0.8);
    ctx.stroke();
    if (look.season === 'Winter') {
      ctx.lineWidth = size * 0.09;
      ctx.beginPath();
      for (const [dx, dy] of [
        [-0.55, -1.35],
        [0.5, -1.45],
        [-0.2, -1.7],
        [0.25, -1.1],
      ]) {
        ctx.moveTo(x, y - size * 0.72);
        ctx.lineTo(x + dx * size, y + dy * size);
      }
      ctx.stroke();
      if (look.snow >= 3) {
        ctx.fillStyle = 'rgba(236,242,248,0.8)';
        ctx.beginPath();
        ctx.arc(x - size * 0.5, y - size * 1.36, size * 0.13, 0, 7);
        ctx.arc(x + size * 0.46, y - size * 1.46, size * 0.12, 0, 7);
        ctx.fill();
      }
      return;
    }
    const cy = y - size * 1.12;
    ctx.fillStyle = css(scale(color, 0.82));
    ctx.beginPath();
    ctx.arc(x + size * 0.12, cy + size * 0.12, size * 0.68, 0, 7);
    ctx.fill();
    ctx.fillStyle = css(color);
    ctx.beginPath();
    ctx.arc(x - size * 0.14, cy - size * 0.04, size * 0.6, 0, 7);
    ctx.arc(x + size * 0.26, cy - size * 0.14, size * 0.46, 0, 7);
    ctx.fill();
    ctx.fillStyle = css(scale(color, 1.2), 0.85);
    ctx.beginPath();
    ctx.arc(x - size * 0.24, cy - size * 0.24, size * 0.27, 0, 7);
    ctx.fill();
  }
}
