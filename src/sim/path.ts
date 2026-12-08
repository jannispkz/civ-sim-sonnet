import { MinHeap } from './util.ts';
import type { World } from './world.ts';

const DX = [1, -1, 0, 0, 1, -1, 1, -1];
const DY = [0, 0, 1, -1, 1, -1, -1, 1];

export class Pathfinder {
  private g: Float32Array;
  private from: Int32Array;
  private stamp: Int32Array;
  private done: Int32Array;
  private gen = 0;
  private heap = new MinHeap();

  constructor(private world: World) {
    this.g = new Float32Array(world.size);
    this.from = new Int32Array(world.size);
    this.stamp = new Int32Array(world.size);
    this.done = new Int32Array(world.size);
  }

  /** True when a straight walk crosses only easy ground. */
  private clear(sx: number, sy: number, tx: number, ty: number): boolean {
    const w = this.world;
    const len = Math.hypot(tx - sx, ty - sy);
    const steps = Math.ceil(len / 0.7);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const i = w.at(sx + (tx - sx) * t, sy + (ty - sy) * t);
      if (w.moveCost(i) > 2) return false;
    }
    return true;
  }

  /** Waypoints as a flat [x0, y0, x1, y1, ...] list ending at the target. */
  find(sx: number, sy: number, tx: number, ty: number): number[] {
    const w = this.world;
    if (this.clear(sx, sy, tx, ty)) return [tx, ty];
    const start = w.at(sx, sy);
    const goal = w.at(tx, ty);
    if (start === goal) return [tx, ty];
    const gen = ++this.gen;
    const heap = this.heap;
    heap.clear();
    this.g[start] = 0;
    this.stamp[start] = gen;
    this.from[start] = -1;
    heap.push(start, 0);
    const gx = goal % w.w;
    const gy = (goal / w.w) | 0;
    let best = start;
    let bestH = Infinity;
    let expanded = 0;
    while (heap.size > 0 && expanded < 7000) {
      const c = heap.pop();
      if (this.done[c] === gen) continue;
      this.done[c] = gen;
      expanded++;
      if (c === goal) {
        best = c;
        break;
      }
      const cx = c % w.w;
      const cy = (c / w.w) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k];
        const ny = cy + DY[k];
        if (!w.inBounds(nx, ny)) continue;
        const n = ny * w.w + nx;
        if (this.done[n] === gen) continue;
        const cost = w.moveCost(n);
        if (cost === Infinity) continue;
        const g = this.g[c] + cost * (k < 4 ? 1 : 1.414);
        if (this.stamp[n] === gen && g >= this.g[n]) continue;
        this.stamp[n] = gen;
        this.g[n] = g;
        this.from[n] = c;
        const dx = Math.abs(nx - gx);
        const dy = Math.abs(ny - gy);
        const h = (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * 0.95;
        if (h < bestH) {
          bestH = h;
          best = n;
        }
        heap.push(n, g + h);
      }
    }
    const cells: number[] = [];
    for (let c = best; c >= 0 && c !== start; c = this.from[c]) cells.push(c);
    cells.reverse();
    const out: number[] = [];
    // Keep only the corners.
    for (let k = 0; k < cells.length; k++) {
      const prev = k === 0 ? start : cells[k - 1];
      const next = cells[k + 1];
      if (next !== undefined && next - cells[k] === cells[k] - prev) continue;
      out.push((cells[k] % w.w) + 0.5, ((cells[k] / w.w) | 0) + 0.5);
    }
    if (best === goal) {
      if (out.length) {
        out[out.length - 2] = tx;
        out[out.length - 1] = ty;
      } else out.push(tx, ty);
    }
    return out;
  }
}
