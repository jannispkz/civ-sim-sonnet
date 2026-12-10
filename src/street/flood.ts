/**
 * Water lying in the streets of a town, as far up them as it is told to come. History says how much
 * of a place is under (`cells.flood`), and so it is drawn there for as long as history says so; while
 * a deluge is being watched the level is only made to climb to that mark.
 */
import { roll } from '../shared/rng.ts';
import { type Brush, line, poly } from './draw.ts';
import type { Ground, Prop } from './place.ts';
import { canvas } from './terrain.ts';

/** Street units the water comes up from where it stood, for a share of the place under. */
export const floodReach = (share: number) => (share < 0.04 ? 0 : Math.min(22, 3 + share * 18));

const STEP = 0.5;

interface Tile {
  /** The level at which it goes under. */
  at: number;
  u: number;
  v: number;
}

export class Flood {
  private readonly tiles: Tile[];
  private readonly x0: number;
  private readonly y0: number;
  private image: HTMLCanvasElement | null = null;
  private drawnTo = 0;
  private painted = 0;
  private level = 0;
  private time = 0;
  private readonly dist: (u: number, v: number) => number;
  /** What stands in each row of the town, for the water to lap round. */
  private readonly standing = new Map<number, { x: number; y: number; at: number; wide: number; prop: Prop }[]>();

  constructor(private readonly ground: Ground, bucket: (depth: number) => number) {
    const layout = ground.layout;
    const reach = Math.min(34, Math.max(14, ground.radius + 8));
    // With no water of its own, the flood comes over the country from one side.
    const from = roll(ground.key, 77) * Math.PI * 2;
    this.dist = layout.water ? (u, v) => -layout.depth(u, v) : (u, v) => reach + u * Math.cos(from) + v * Math.sin(from);
    this.tiles = [];
    let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    for (let u = -reach; u < reach; u += STEP) {
      for (let v = -reach; v < reach; v += STEP) {
        if (u * u + v * v > reach * reach) continue;
        const d = this.dist(u + STEP / 2, v + STEP / 2);
        if (d < -0.3) continue;
        // A little unevenness, so that the edge is not ruled; the far rim of what is drawn comes last and ragged.
        const rim = Math.max(0, Math.hypot(u, v) - reach + 5);
        this.tiles.push({ at: d + (roll(Math.round(u * 2), Math.round(v * 2), 71) - 0.5) * 0.9 + rim * rim * 0.5, u, v });
        const p = ground.project(u, v);
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
      }
    }
    this.tiles.sort((a, b) => a.at - b.at);
    this.x0 = Math.floor(x0) - 20;
    this.y0 = Math.floor(y0) - 20;
    this.size = [Math.ceil(x1) - this.x0 + 20, Math.ceil(y1) - this.y0 + 20];
    for (const p of ground.props) {
      if (p.drowned || !WETTED.has(p.kind)) continue;
      const at = this.dist(p.u, p.v);
      if (at < -0.3) continue;
      const spot = ground.project(p.u, p.v);
      const b = bucket(p.u + p.v);
      let row = this.standing.get(b);
      if (!row) this.standing.set(b, (row = []));
      row.push({ x: spot.x, y: spot.y, at, wide: wideOf(p), prop: p });
    }
  }

  private readonly size: [number, number];

  /** How high the water has come at this moment. */
  set(level: number, time: number) {
    this.time = time;
    this.level = level;
  }

  /** Whether the water has reached a point of the town. */
  covers(u: number, v: number) {
    return this.level > 0 && this.dist(u, v) < this.level;
  }

  /** The level at which a point goes under. */
  levelAt(u: number, v: number) {
    return this.dist(u, v);
  }

  private tile(c: Brush, t: Tile, color: string) {
    const a = this.ground.project(t.u - 0.04, t.v - 0.04), b = this.ground.project(t.u + STEP + 0.04, t.v - 0.04);
    const d = this.ground.project(t.u + STEP + 0.04, t.v + STEP + 0.04), e = this.ground.project(t.u - 0.04, t.v + STEP + 0.04);
    poly(c, color, a.x - this.x0, a.y - this.y0, b.x - this.x0, b.y - this.y0, d.x - this.x0, d.y - this.y0, e.x - this.x0, e.y - this.y0);
  }

  /** The sheet of water, over the ground and under everything that stands. */
  under(c: Brush) {
    if (this.level <= 0 && !this.painted) return;
    this.image ??= canvas(this.size[0], this.size[1]);
    const brush = this.image.getContext('2d')!;
    // Gone down again: it has to be painted afresh.
    if (this.level < this.drawnTo - 0.01) {
      brush.clearRect(0, 0, this.size[0], this.size[1]);
      this.painted = 0;
    }
    this.drawnTo = this.level;
    // Only what has newly gone under is painted.
    while (this.painted < this.tiles.length && this.tiles[this.painted].at < this.level) {
      const t = this.tiles[this.painted++];
      this.tile(brush, t, roll(Math.round(t.u * 2), Math.round(t.v * 2), 73) < 0.18 ? '#5d8890' : '#557f89');
    }
    if (!this.painted) return;
    const alpha = c.globalAlpha;
    c.globalAlpha = alpha * 0.82;
    c.drawImage(this.image, this.x0, this.y0);
    // Foam along the advancing edge, and light moving on what lies still.
    c.globalAlpha = alpha;
    c.fillStyle = '#e6f2ee';
    for (let i = this.painted - 1; i >= 0 && this.tiles[i].at > this.level - 0.55; i--) {
      const t = this.tiles[i];
      if (t.at < 0.4 || t.at > 25) continue;
      const flick = Math.sin(this.time * 5 + t.u * 3 + t.v * 2);
      if (flick < -0.3) continue;
      const p = this.ground.project(t.u + STEP / 2, t.v + STEP / 2);
      c.fillRect(Math.round(p.x - 5 + flick * 2), Math.round(p.y - 1), 6 + (i % 3) * 2, 2);
    }
    c.globalAlpha = alpha * 0.55;
    for (let i = 3; i < this.painted; i += 23) {
      const t = this.tiles[i];
      const wave = (this.time * 0.35 + (i % 17) / 17) % 1;
      if (wave > 0.6) continue;
      const p = this.ground.project(t.u + wave, t.v);
      c.fillRect(Math.round(p.x), Math.round(p.y), 7, 1);
    }
    c.globalAlpha = alpha;
  }

  /** Water up the walls of whatever stands in one row. What has already `gone` under is left out. */
  row(c: Brush, bucket: number, gone?: (prop: Prop) => boolean) {
    const row = this.standing.get(bucket);
    if (!row || this.level <= 0) return;
    for (const s of row) {
      const deep = Math.min(1, (this.level - s.at) / 6);
      if (deep <= 0 || gone?.(s.prop)) continue;
      const rise = 2 + deep * 6, w = s.wide, half = w / 2;
      const y = s.y - rise + Math.sin(this.time * 2 + s.prop.key) * 0.6;
      // A band round the foot of it, seen through a little, with the light catching the line of it.
      poly(c, '#517f8ab4', s.x - w, y - half, s.x, y, s.x + w, y - half, s.x + w, s.y - half + 2, s.x, s.y + 3, s.x - w, s.y - half + 2);
      line(c, '#cfe7e29c', 1, s.x - w, y - half, s.x - w * 0.45, y - half * 0.45);
      line(c, '#cfe7e29c', 1, s.x - w * 0.15, y - half * 0.15, s.x + w * 0.3, y - half * 0.3);
      line(c, '#cfe7e29c', 1, s.x + w * 0.65, y - half * 0.65, s.x + w, y - half);
    }
  }
}

const WETTED = new Set<Prop['kind']>(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'tower', 'office', 'school', 'hospital', 'factory', 'hall', 'palace', 'temple', 'shrine', 'civic', 'market', 'kiln', 'store', 'well', 'station', 'ruin', 'landmark', 'tree', 'mine', 'wall', 'gate', 'pen', 'cart']);

function wideOf(p: Prop): number {
  switch (p.kind) {
    case 'tree':
      return 6;
    case 'well':
    case 'cart':
      return 9;
    case 'wall':
    case 'gate':
      return 11;
    case 'landmark':
    case 'temple':
    case 'palace':
      return 34;
    case 'ruin':
    case 'store':
      return 17;
    default:
      return 22;
  }
}
