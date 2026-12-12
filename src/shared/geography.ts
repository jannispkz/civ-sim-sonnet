/**
 * The real water near a spot, and where a town stands in its cell. The map and the close view both
 * read these, so that a town's houses stand where its dot is and its river is the river of the map.
 */
import { type Earth, Flag } from './earth.ts';
import { cellLat, cellLon, CELL_DEGREES } from './grid.ts';
import { roll } from './rng.ts';

/** Pixels of the street's art in one degree of latitude: how large the houses stand on the map. */
export const ART_PER_DEGREE = 14000;

export interface Spot {
  lon: number;
  lat: number;
}

/** A straight piece of a shore or a river, in degrees. `size` is the river's, 0 for a shore. */
export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  size: number;
}

const RAD = Math.PI / 180;
const BUCKET = 0.5;
const ACROSS = 360 / BUCKET;

/** Degrees round a town that its streets and fields can reach. */
const AROUND = 0.07;
/** Steps of the town's grid that its square must lie from the sea. */
const SQUARE = 6;

/** How much narrower a degree of longitude is than one of latitude, as the map draws it close up. */
export const squash = (lat: number): number => Math.max(0.34, Math.cos(lat * RAD));

/**
 * Where a place lies in a town's own grid. One step of it is drawn (16, 8) art pixels from the
 * next, and the town's middle is its anchor.
 */
export function toTown(anchor: Spot, lon: number, lat: number): { u: number; v: number } {
  const x = (lon - anchor.lon) * squash(anchor.lat) * ART_PER_DEGREE;
  const y = (anchor.lat - lat) * ART_PER_DEGREE;
  return { u: x / 32 + y / 16, v: y / 16 - x / 32 };
}

/** The place an offset in art pixels from an anchor. */
export function fromArt(anchor: Spot, x: number, y: number): Spot {
  return { lon: anchor.lon + x / (ART_PER_DEGREE * squash(anchor.lat)), lat: anchor.lat - y / ART_PER_DEGREE };
}

class Index {
  private readonly buckets = new Map<number, number[]>();
  /** Segments of each half degree of latitude, for asking whether a point is inside the rings. */
  private readonly bands: number[][] = Array.from({ length: 180 / BUCKET }, () => []);
  readonly data: number[] = [];

  add(ax: number, ay: number, bx: number, by: number, size: number): void {
    // A piece that crosses the date line does not run round the world.
    if (Math.abs(bx - ax) > 180) return;
    const id = this.data.length;
    this.data.push(ax, ay, bx, by, size);
    const x0 = Math.floor((Math.min(ax, bx) + 180) / BUCKET);
    const x1 = Math.floor((Math.max(ax, bx) + 180) / BUCKET);
    const y0 = Math.max(0, Math.floor((Math.min(ay, by) + 90) / BUCKET));
    const y1 = Math.min(180 / BUCKET - 1, Math.floor((Math.max(ay, by) + 90) / BUCKET));
    for (let y = y0; y <= y1; y++) {
      this.bands[y].push(id);
      for (let x = x0; x <= x1; x++) {
        const key = y * ACROSS + (((x % ACROSS) + ACROSS) % ACROSS);
        const list = this.buckets.get(key);
        if (list) list.push(id);
        else this.buckets.set(key, [id]);
      }
    }
  }

  /** Whether a ray east from the point crosses an odd number of pieces. */
  inside(lon: number, lat: number): boolean {
    const d = this.data;
    let odd = false;
    for (const i of this.bands[Math.max(0, Math.min(180 / BUCKET - 1, Math.floor((lat + 90) / BUCKET)))]) {
      const ay = d[i + 1];
      const by = d[i + 3];
      if (ay > lat === by > lat) continue;
      if (d[i] + ((lat - ay) / (by - ay)) * (d[i + 2] - d[i]) > lon) odd = !odd;
    }
    return odd;
  }

  near(lon: number, lat: number, reach: number): Segment[] {
    const wide = reach / squash(lat);
    const found: Segment[] = [];
    const seen = new Set<number>();
    for (let y = Math.floor((lat - reach + 90) / BUCKET); y <= Math.floor((lat + reach + 90) / BUCKET); y++) {
      for (let x = Math.floor((lon - wide + 180) / BUCKET); x <= Math.floor((lon + wide + 180) / BUCKET); x++) {
        for (const i of this.buckets.get(y * ACROSS + (((x % ACROSS) + ACROSS) % ACROSS)) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const [ax, ay, bx, by, size] = this.data.slice(i, i + 5);
          if (Math.max(ax, bx) < lon - wide || Math.min(ax, bx) > lon + wide || Math.max(ay, by) < lat - reach || Math.min(ay, by) > lat + reach) continue;
          found.push({ ax, ay, bx, by, size });
        }
      }
    }
    return found;
  }
}

export class Geography {
  private readonly coasts = new Index();
  private readonly lakes = new Index();
  private readonly rivers = new Index();
  private readonly spots = new Map<string, Spot>();

  constructor(private readonly earth: Earth) {
    for (const [index, rings] of [
      [this.coasts, earth.coasts],
      [this.lakes, earth.lakes],
    ] as const) {
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          index.add(ring[i], ring[i + 1], ring[j], ring[j + 1], 0);
        }
      }
    }
    for (const river of earth.rivers) {
      const p = river.points;
      for (let i = 0; i + 3 < p.length; i += 2) this.rivers.add(p[i], p[i + 1], p[i + 2], p[i + 3], river.size);
    }
  }

  onLand(lon: number, lat: number): boolean {
    return this.coasts.inside(lon, lat) && !this.lakes.inside(lon, lat);
  }

  /** The shores of seas and lakes within `reach` degrees of latitude. */
  shores(lon: number, lat: number, reach: number): Segment[] {
    return [...this.coasts.near(lon, lat, reach), ...this.lakes.near(lon, lat, reach)];
  }

  riversNear(lon: number, lat: number, reach: number): Segment[] {
    return this.rivers.near(lon, lat, reach);
  }

  /**
   * Where the town of a cell stands: a little off the middle, on dry land, and beside the water
   * where the cell has a river or a coast. It depends only on the land and the town's number, so a
   * town never moves.
   */
  townSpot(cell: number, id: number): Spot {
    const key = `${cell}:${id}`;
    let spot = this.spots.get(key);
    if (!spot) {
      spot = this.settle(cell, id);
      this.spots.set(key, spot);
    }
    return spot;
  }

  private settle(cell: number, id: number): Spot {
    const spot = this.beside(cell, id);
    return this.roomy(spot) ? spot : this.ashore(cell, id, spot);
  }

  /** Whether a town has dry ground to stand on: its square well out of the water, and land about it. */
  private roomy(spot: Spot): boolean {
    if (!this.onLand(spot.lon, spot.lat)) return false;
    const near = this.shores(spot.lon, spot.lat, AROUND);
    if (!near.length) return true;
    if (this.steps(spot, near) < SQUARE) return false;
    let dry = 0;
    for (let i = 0; i < 24; i++) {
      const r = (i % 2 ? 17 : 10) * 16, angle = (i / 24) * Math.PI * 2;
      const at = fromArt(spot, Math.cos(angle) * r * Math.SQRT2, (Math.sin(angle) * r) / Math.SQRT2);
      if (this.onLand(at.lon, at.lat)) dry++;
    }
    return dry >= 11;
  }

  /** How many steps of the town's grid the nearest of some pieces of shore is from its middle. */
  private steps(spot: Spot, pieces: readonly Segment[]): number {
    let best = Infinity;
    for (const s of pieces) {
      const a = toTown(spot, s.ax, s.ay), b = toTown(spot, s.bx, s.by);
      const du = b.u - a.u, dv = b.v - a.v;
      const t = Math.max(0, Math.min(1, -(a.u * du + a.v * dv) / (du * du + dv * dv || 1)));
      best = Math.min(best, Math.hypot(a.u + du * t, a.v + dv * t));
    }
    return best;
  }

  /**
   * The best dry ground of a cell that is mostly water: with the most land about it, a short walk
   * from the shore, and as near as may be to where the town would have stood.
   */
  private ashore(cell: number, id: number, from: Spot): Spot {
    const lon0 = cellLon(cell), lat0 = cellLat(cell), n = 25, step = CELL_DEGREES / n, rim = 5;
    const wide = n + rim * 2;
    const land = new Uint8Array(wide * wide);
    const at = (i: number, j: number): Spot => ({ lon: lon0 + (i - rim + 0.5) * step - CELL_DEGREES / 2, lat: lat0 + CELL_DEGREES / 2 - (j - rim + 0.5) * step });
    for (let j = 0; j < wide; j++) {
      for (let i = 0; i < wide; i++) {
        const p = at(i, j);
        land[j * wide + i] = this.onLand(p.lon, p.lat) ? 1 : 0;
      }
    }
    const shores = this.shores(lon0, lat0, CELL_DEGREES);
    const rivers = this.riversNear(lon0, lat0, CELL_DEGREES);
    let best = from, score = -Infinity;
    for (let j = rim; j < rim + n; j++) {
      for (let i = rim; i < rim + n; i++) {
        if (!land[j * wide + i]) continue;
        let dry = 0;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) dry += land[(j + b) * wide + i + a];
        const p = at(i, j);
        const away = Math.hypot((p.lon - from.lon) * squash(p.lat), p.lat - from.lat) / CELL_DEGREES;
        if (dry - away * 6 + 12 <= score) continue;
        const clear = Math.min(this.steps(p, shores), rivers.length ? this.steps(p, rivers) : Infinity);
        const value = dry - away * 6 + Math.min(12, clear) - (clear < SQUARE ? 20 : 0) + roll(id, i, j) * 0.5;
        if (value <= score) continue;
        score = value;
        best = p;
      }
    }
    return best;
  }

  /** A little off the middle of the cell, and beside its water if it has any. */
  private beside(cell: number, id: number): Spot {
    const lon0 = cellLon(cell);
    const lat0 = cellLat(cell);
    let spot = { lon: lon0, lat: lat0 };
    for (let attempt = 0; attempt < 5; attempt++) {
      const lon = lon0 + (roll(id, 11, attempt) - 0.5) * 0.19;
      const lat = lat0 + (roll(id, 12, attempt) - 0.5) * 0.19;
      if (this.onLand(lon, lat)) {
        spot = { lon, lat };
        break;
      }
    }
    const river = this.earth.river[cell] > 0;
    if (!river && !(this.earth.flags[cell] & Flag.Coast)) return spot;
    const water = nearest(spot, river ? this.riversNear(spot.lon, spot.lat, 0.2) : this.shores(spot.lon, spot.lat, 0.2));
    if (!water) return spot;
    // Stand a short walk from the water's edge: so many steps of the town's grid.
    const steps = river ? 11 : 12;
    const x = (water.lon - spot.lon) * squash(spot.lat);
    const y = spot.lat - water.lat;
    const far = Math.hypot(x, y);
    if (far < 1e-9) return spot;
    const perDegree = Math.hypot(x / far / Math.sqrt(512), y / far / Math.sqrt(128)) * ART_PER_DEGREE;
    const share = 1 - steps / perDegree / far;
    const moved = { lon: spot.lon + (water.lon - spot.lon) * share, lat: spot.lat + (water.lat - spot.lat) * share };
    // Never out of its own cell, and never into the water on the other side of a spit.
    const home = Math.abs(moved.lon - lon0) < CELL_DEGREES / 2 && Math.abs(moved.lat - lat0) < CELL_DEGREES / 2;
    return home && this.onLand(moved.lon, moved.lat) ? moved : spot;
  }
}

/** The closest point of any of the pieces to a spot, as the map draws them. */
export function nearest(spot: Spot, segments: readonly Segment[]): (Spot & { distance: number; segment: Segment }) | null {
  const k = squash(spot.lat);
  let best: (Spot & { distance: number; segment: Segment }) | null = null;
  for (const segment of segments) {
    const ax = (segment.ax - spot.lon) * k;
    const ay = segment.ay - spot.lat;
    const dx = (segment.bx - segment.ax) * k;
    const dy = segment.by - segment.ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const distance = Math.hypot(ax + dx * t, ay + dy * t);
    if (best && distance >= best.distance) continue;
    best = { lon: segment.ax + (segment.bx - segment.ax) * t, lat: segment.ay + dy * t, distance, segment };
  }
  return best;
}

const known = new WeakMap<Earth, Geography>();

export function geographyOf(earth: Earth): Geography {
  let geography = known.get(earth);
  if (!geography) {
    geography = new Geography(earth);
    known.set(earth, geography);
  }
  return geography;
}
