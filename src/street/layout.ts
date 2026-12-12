/**
 * The bones of one place: where the water lies, how the streets run and where things can be built.
 * It depends only on the seed, the cell, the real land and the year the settlement was founded, none
 * of which ever change, so a city keeps its plan through every era. History only decides how much of
 * the plan is built and what stands on it.
 */
import { Biome, type Earth, Flag } from '../shared/earth.ts';
import { fromArt, type Geography, geographyOf, type Segment, type Spot, toTown } from '../shared/geography.ts';
import { cellIndex, cellLat, cellLon, cellX, cellY } from '../shared/grid.ts';
import { hashString, mix, Rng, roll } from '../shared/rng.ts';

export interface Point {
  u: number;
  v: number;
}
export type PlanKind = 'lanes' | 'grid' | 'rings' | 'riverside' | 'harbour' | 'terraces';
export const PLAN_NAMES: Record<PlanKind, string> = {
  lanes: 'crooked lanes',
  grid: 'planned grid',
  rings: 'rings and spokes',
  riverside: 'river street',
  harbour: 'harbour town',
  terraces: 'hill terraces',
};
export interface Street {
  points: Point[];
  major: boolean;
  bridge?: boolean;
}
export type Quarter = 'rich' | 'poor' | 'plain';
export interface Plot extends Point {
  key: number;
  /** Distance from the centre, bent so that towns do not grow as perfect circles. */
  dist: number;
  quarter: Quarter;
  /** Where the tall buildings of a later age gather, away from the old quarter. */
  downtown: boolean;
  /** Behind the street front. */
  back: boolean;
}
export interface Coast {
  nu: number;
  nv: number;
  dist: number;
  phase: number;
  bay: number;
  /** Set where the real shore is known: how far out it lies, at steps along it. */
  line?: Float32Array;
}
export interface Stream {
  nu: number;
  nv: number;
  offset: number;
  width: number;
  phase: number;
  amp: number;
  /** Set where the real river is known: how far off its middle runs, at steps along it. */
  line?: Float32Array;
}
export interface WallPiece {
  a: Point;
  b: Point;
  gate: boolean;
}

export const EXTENT = 31;
/** The radius of the walled old quarter. */
export const OLD_QUARTER = 10;
const ROOT = Math.SQRT1_2;

/** A direction on the map (east, south) in street coordinates, where north is up the screen. */
export const compass = (east: number, south: number): Point => ({ u: (east + south) * ROOT, v: (south - east) * ROOT });

/** Points kept in buckets, for asking what is near. */
class Hash {
  private cells = new Map<number, number[]>();
  readonly us: number[] = [];
  readonly vs: number[] = [];
  constructor(private size: number) {}
  private key(i: number, j: number) {
    return (i + 512) * 1024 + (j + 512);
  }
  add(u: number, v: number) {
    const id = this.us.length;
    this.us.push(u);
    this.vs.push(v);
    const k = this.key(Math.floor(u / this.size), Math.floor(v / this.size));
    const list = this.cells.get(k);
    if (list) list.push(id);
    else this.cells.set(k, [id]);
    return id;
  }
  /** The closest point within `reach`, or -1. */
  nearest(u: number, v: number, reach: number) {
    let best = -1, bestD = reach * reach;
    const i0 = Math.floor((u - reach) / this.size), i1 = Math.floor((u + reach) / this.size);
    const j0 = Math.floor((v - reach) / this.size), j1 = Math.floor((v + reach) / this.size);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = this.cells.get(this.key(i, j));
        if (!list) continue;
        for (const id of list) {
          const d = (this.us[id] - u) ** 2 + (this.vs[id] - v) ** 2;
          if (d <= bestD) {
            bestD = d;
            best = id;
          }
        }
      }
    }
    return best;
  }
  clear(u: number, v: number, reach: number) {
    return this.nearest(u, v, reach) < 0;
  }
  /** Everything within `reach`, closest first. */
  around(u: number, v: number, reach: number) {
    const found: [number, number][] = [];
    const i0 = Math.floor((u - reach) / this.size), i1 = Math.floor((u + reach) / this.size);
    const j0 = Math.floor((v - reach) / this.size), j1 = Math.floor((v + reach) / this.size);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        for (const id of this.cells.get(this.key(i, j)) ?? []) {
          const d = (this.us[id] - u) ** 2 + (this.vs[id] - v) ** 2;
          if (d <= reach * reach) found.push([d, id]);
        }
      }
    }
    return found.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((f) => f[1]);
  }
}

type Depth = (u: number, v: number) => number;

/** A measured shore or river runs this far either way, in steps of this length. */
const SPAN = 48, STEP = 2;

function along(line: Float32Array, s: number) {
  const at = Math.max(0, Math.min(line.length - 1.001, (s + SPAN) / STEP));
  const i = Math.floor(at);
  return line[i] + (line[i + 1] - line[i]) * (at - i);
}

/** The nearest point of the pieces to the town's middle, in its own grid, of those `want` accepts. */
function closest(pieces: [Point, Point, number][], want: (p: Point) => boolean = () => true) {
  let best: { at: Point; distance: number; from: Point; to: Point; size: number } | null = null;
  for (const [from, to, size] of pieces) {
    const du = to.u - from.u, dv = to.v - from.v;
    const t = Math.max(0, Math.min(1, -(from.u * du + from.v * dv) / (du * du + dv * dv || 1)));
    const at = { u: from.u + du * t, v: from.v + dv * t };
    const distance = Math.hypot(at.u, at.v);
    if ((!best || distance < best.distance) && want(at)) best = { at, distance, from, to, size };
  }
  return best;
}

/** How far out along `n` the pieces are met, at each step to the side. Where they are not met: `none`. */
function measure(pieces: [Point, Point, number][], n: Point, least: number, none: number) {
  const line = new Float32Array(SPAN * 2 / STEP + 1);
  for (let k = 0; k < line.length; k++) {
    const s = -SPAN + k * STEP;
    let best = Infinity;
    for (const [a, b] of pieces) {
      const sa = a.v * n.u - a.u * n.v, sb = b.v * n.u - b.u * n.v;
      if ((sa - s) * (sb - s) > 0 || sa === sb) continue;
      const da = a.u * n.u + a.v * n.v, db = b.u * n.u + b.v * n.v;
      const d = da + (db - da) * (s - sa) / (sb - sa);
      if (d > -4 && d < best) best = d;
    }
    line[k] = best === Infinity ? none : Math.max(least, Math.min(none, best));
  }
  return line;
}

/** The real water round a town that stands at a known spot. */
function surveyed(geography: Geography, earth: Earth, cell: number, spot: Spot) {
  const local = (list: Segment[]): [Point, Point, number][] =>
    list.map((s) => [toTown(spot, s.ax, s.ay), toTown(spot, s.bx, s.by), s.size]);
  const coasts: Coast[] = [];
  let stream: Stream | null = null;
  const shores = local(geography.shores(spot.lon, spot.lat, 0.07));
  let first: Point | null = null;
  for (let k = 0; k < 2; k++) {
    // A peninsula or a strait has a second shore, on another side.
    const hit = closest(shores, first ? (p) => (p.u * first!.u + p.v * first!.v) / (Math.hypot(p.u, p.v) || 1) < -0.2 : undefined);
    if (!hit || hit.distance > 38 || hit.distance < 0.01) break;
    const n = { u: hit.at.u / hit.distance, v: hit.at.v / hit.distance };
    const line = measure(shores, n, 5, 90);
    coasts.push({ nu: n.u, nv: n.v, dist: along(line, 0), phase: 0, bay: 0, line });
    first = n;
  }
  const rivers = local(geography.riversNear(spot.lon, spot.lat, 0.07));
  const hit = closest(rivers);
  if (hit && hit.distance < 36) {
    const width = riverWidth(Math.max(earth.river[cell], hit.size));
    const du = hit.to.u - hit.from.u, dv = hit.to.v - hit.from.v, long = Math.hypot(du, dv) || 1;
    const n = hit.distance > 0.5 ? { u: hit.at.u / hit.distance, v: hit.at.v / hit.distance } : { u: -dv / long, v: du / long };
    const line = measure(rivers, n, width / 2 + 3.5, 90);
    stream = { nu: n.u, nv: n.v, offset: along(line, 0), width, phase: 0, amp: 0, line };
  }
  return { coasts, stream, island: 0, shores, rivers };
}

type Pieces = [Point, Point, number][];

/** How far the ground of a town reaches, and with it what must be known of the water there. */
const GROUND = 46;

/** How wide a river of some size is, in steps of the town's grid. */
export const riverWidth = (size: number) => 1.8 + size * 1.15;

/**
 * The real water round a town where one line of shore or river does not tell it all: an inlet, a
 * spit, an island, a second river. How deep into it each point of the ground is, measured once.
 */
export class Waters {
  private sea: Float32Array;
  private river: Float32Array;
  private readonly wide = GROUND * 2 + 1;

  constructor(geography: Geography, readonly spot: Spot, shores: Pieces, readonly rivers: Pieces) {
    const n = this.wide;
    this.sea = new Float32Array(n * n);
    this.river = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u = i - GROUND, v = j - GROUND;
        const at = fromArt(spot, (u - v) * 16, (u + v) * 8);
        const far = -into(shores, u, v, () => 0);
        this.sea[j * n + i] = geography.onLand(at.lon, at.lat) ? -far : far;
        this.river[j * n + i] = into(rivers, u, v, (size) => riverWidth(size) / 2);
      }
    }
  }

  private read(field: Float32Array, u: number, v: number) {
    const n = this.wide;
    const x = Math.max(0, Math.min(n - 1.001, u + GROUND)), y = Math.max(0, Math.min(n - 1.001, v + GROUND));
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, at = j * n + i;
    return (field[at] * (1 - a) + field[at + 1] * a) * (1 - b) + (field[at + n] * (1 - a) + field[at + n + 1] * a) * b;
  }
  seaDepth(u: number, v: number) {
    return this.read(this.sea, u, v);
  }
  riverDepth(u: number, v: number) {
    return this.read(this.river, u, v);
  }

  /** Whether water is somewhere on the ground where `depth` has none, or none where it has. */
  differs(depth: Depth) {
    for (let v = -GROUND + 2; v <= GROUND - 2; v++) {
      for (let u = -GROUND + 2; u <= GROUND - 2; u++) {
        if (u * u + v * v > 44 * 44) continue;
        const real = Math.max(this.seaDepth(u, v), this.riverDepth(u, v)), told = depth(u, v);
        if ((real > -0.4 && real - told > 0.45) || (real < -0.9 && told > 0.9)) return true;
      }
    }
    return false;
  }
}

/** How far a point lies within `half` of the nearest piece. */
function into(pieces: Pieces, u: number, v: number, half: (size: number) => number) {
  let deep = -99;
  for (const [a, b, size] of pieces) {
    const du = b.u - a.u, dv = b.v - a.v;
    const t = Math.max(0, Math.min(1, ((u - a.u) * du + (v - a.v) * dv) / (du * du + dv * dv || 1)));
    const d = half(size) - Math.hypot(a.u + du * t - u, a.v + dv * t - v);
    if (d > deep) deep = d;
  }
  return deep;
}

/** Whether the straight way between two points stays out of the water. The start may touch it. */
export function dryLine(depth: Depth, a: Point, b: Point) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.u - a.u, b.v - a.v) / 0.35));
  for (let k = 1; k <= steps; k++) {
    if (depth(a.u + (b.u - a.u) * k / steps, a.v + (b.v - a.v) * k / steps) > -0.05) return false;
  }
  return true;
}

/** The ways people can walk: the streets that hang together, crossing water only on bridges. */
export class Paths {
  private live: boolean[];
  private trees = new Map<number, Int32Array>();

  constructor(
    readonly nodes: Point[],
    private links: number[][],
    private index: Hash,
    private depth: Depth,
  ) {
    const group = new Int32Array(nodes.length).fill(-1);
    let largest: number[] = [];
    for (let start = 0; start < nodes.length; start++) {
      if (group[start] >= 0) continue;
      const list = [start];
      group[start] = start;
      for (let n = 0; n < list.length; n++) {
        for (const next of links[list[n]]) {
          if (group[next] >= 0) continue;
          group[next] = start;
          list.push(next);
        }
      }
      if (list.length > largest.length) largest = list;
    }
    this.live = new Array(nodes.length).fill(false);
    for (const id of largest) this.live[id] = true;
  }

  /** Whether a node stands out over the water, on a bridge. */
  over(id: number) {
    return this.depth(this.nodes[id].u, this.nodes[id].v) > -0.45;
  }

  /** The nearest way that can be reached from a point without getting wet, or -1. */
  node(p: Point, limit = 24): number {
    for (const reach of [2, 5, 11, 24]) {
      for (const id of this.index.around(p.u, p.v, Math.min(reach, limit))) {
        if (this.live[id] && !this.over(id) && dryLine(this.depth, p, this.nodes[id])) return id;
      }
      if (reach >= limit) break;
    }
    return -1;
  }

  /** The nodes to walk along from one point to another, or none if there is no dry way. */
  route(from: Point, to: Point): number[] {
    const a = this.node(from), b = this.node(to);
    const path: number[] = [];
    if (a < 0 || b < 0) return path;
    let toward = this.trees.get(b);
    if (!toward) {
      toward = new Int32Array(this.nodes.length).fill(-1);
      toward[b] = b;
      const queue = [b];
      for (let n = 0; n < queue.length; n++) {
        for (const next of this.links[queue[n]]) {
          if (toward[next] >= 0) continue;
          toward[next] = queue[n];
          queue.push(next);
        }
      }
      this.trees.set(b, toward);
    }
    if (toward[a] < 0) return path;
    for (let at = a; at !== b; at = toward[at]) path.push(at);
    path.push(b);
    return path;
  }
}

/** Which way the sea, lakes and river lie, read from the neighbouring cells of the real grid. */
function waters(earth: Earth, cell: number, key: number, port: boolean) {
  const coasts: Coast[] = [];
  let stream: Stream | null = null;
  let island = 0;
  const ring: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const open = (reach: number) =>
    ring.map(([dx, dy]) => {
      const c = cellIndex(cellX(cell) + dx * reach, cellY(cell) + dy * reach);
      return c >= 0 && (!(earth.flags[c] & Flag.Land) || earth.biome[c] === Biome.Lake);
    });
  let sides = open(1);
  const river = earth.river[cell];
  if (!sides.some(Boolean) && port && !river) sides = open(2).some(Boolean) ? open(2) : open(3);
  if (!(earth.flags[cell] & Flag.Land) || sides.every(Boolean)) island = 15;
  else if (sides.some(Boolean)) {
    // Runs of neighbouring water are one shore. A peninsula or an isthmus has two.
    const start = sides.findIndex((s) => !s);
    const arcs: number[][] = [];
    for (let i = 1; i <= 8; i++) {
      const at = (start + i) % 8;
      if (!sides[at]) continue;
      if (sides[(at + 7) % 8] && arcs.length) arcs[arcs.length - 1].push(at);
      else arcs.push([at]);
    }
    arcs.sort((a, b) => b.length - a.length);
    for (const [n, arc] of arcs.slice(0, 2).entries()) {
      let east = 0, south = 0;
      for (const at of arc) {
        const [x, y] = ring[at], long = Math.hypot(x, y);
        east += x / long;
        south += y / long;
      }
      const long = Math.hypot(east, south) || 1;
      const d = compass(east / long, south / long);
      coasts.push({ nu: d.u, nv: d.v, dist: n ? 18 + roll(key, 12) * 4 : 8.5 + roll(key, 11) * 4, phase: roll(key, 13, n) * 6.28, bay: 0 });
    }
  } else if (port && !river) {
    const angle = roll(key, 14) * 6.28;
    coasts.push({ nu: Math.cos(angle), nv: Math.sin(angle), dist: 12, phase: roll(key, 13) * 6.28, bay: 0 });
  }
  if (river && !island) {
    // The bearing comes from the stretch of the real river closest to this cell.
    const lon = cellLon(cell), lat = cellLat(cell), squash = Math.cos(lat * Math.PI / 180);
    let best = Infinity, east = 1, south = 0;
    for (const r of earth.rivers) {
      const p = r.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = ((p[i] + p[i + 2]) / 2 - lon) * squash, dy = (p[i + 1] + p[i + 3]) / 2 - lat;
        const d = dx * dx + dy * dy;
        if (d >= best) continue;
        best = d;
        east = (p[i + 2] - p[i]) * squash;
        south = p[i + 1] - p[i + 3];
      }
    }
    const long = Math.hypot(east, south) || 1;
    let along = compass(east / long, south / long);
    // A river that reaches the sea here runs towards it.
    if (coasts.length) along = { u: coasts[0].nu, v: coasts[0].nv };
    const side = roll(key, 15) < 0.5 ? -1 : 1;
    stream = { nu: -along.v * side, nv: along.u * side, offset: 5 + roll(key, 16) * 3, width: riverWidth(river), phase: roll(key, 17) * 6.28, amp: 1 + roll(key, 18) * 2 };
  }
  return { coasts, stream, island, shores: [] as Pieces, rivers: [] as Pieces };
}

function choosePlan(earth: Earth, cell: number, key: number, seed: number, founded: number, sea: boolean, river: boolean): PlanKind {
  const rugged = earth.rugged[cell] / 255;
  if (rugged > 0.2 && roll(key, 21) < (rugged > 0.34 ? 0.9 : 0.55)) return 'terraces';
  if (sea && roll(key, 22) < 0.66) return 'harbour';
  if (river && roll(key, 23) < 0.66) return 'riverside';
  if (founded > 1650 && roll(key, 24) < 0.8) return 'grid';
  // Neighbouring towns learn from each other: a stretch of country leans to one way of laying out.
  const region = earth.region[cell] || (cellX(cell) >> 5) + (cellY(cell) >> 5) * 64;
  const tradition = (['lanes', 'grid', 'rings'] as const)[mix(seed, region, 25) % 3];
  if (founded < -1500 && roll(key, 26) < 0.55) return 'lanes';
  return roll(key, 27) < 0.62 ? tradition : (['lanes', 'grid', 'rings'] as const)[mix(key, 28) % 3];
}

export class Layout {
  readonly kind: PlanKind;
  readonly key: number;
  readonly coasts: Coast[];
  readonly stream: Stream | null;
  readonly island: number;
  /** The water as the map has it, where the lines of `coasts` and `stream` fall short of it. */
  readonly real: Waters | null = null;
  readonly streets: Street[] = [];
  readonly nodes: Point[] = [];
  readonly links: number[][] = [];
  readonly plots: Plot[] = [];
  readonly wall: WallPiece[] = [];
  /** Corners of the central square. */
  readonly plaza: Point[] = [];
  readonly landmark: Point;
  readonly sacred: Point;
  readonly hall: Point;
  /** Stable places for the very large works of a later age. */
  readonly mega: Point[] = [];
  /** The hills: pixels one terrace step rises, and how bumpy the land is. */
  readonly step: number;
  readonly rugged: number;
  /** The terrace level that lies at the water, or at the foot of the slope. */
  private lowest: number;
  /** How far the water lies from the centre, against the way the town climbs. */
  private edge: number;
  /** Town frame: `a` runs along the shore or valley, `i` leads inland and uphill. */
  readonly a: Point;
  readonly i: Point;
  /** The walkable ways while the sea is where it has always been. */
  paths!: Paths;
  private index = new Hash(2);
  private near = new Hash(1.5);
  private crossed = new Set<string>();
  private risen = new Map<number, Paths>();

  /** `spot` is where the town stands on the map; with it the water is the real water round there. */
  constructor(seed: string, readonly cell: number, readonly earth: Earth, founded: number, port: boolean, spot?: Spot) {
    const world = hashString(seed);
    const key = this.key = mix(world, cell, 4177);
    const found = spot ? surveyed(geographyOf(earth), earth, cell, spot) : waters(earth, cell, key, port);
    const { coasts, stream, island } = found;
    this.coasts = coasts;
    this.stream = stream;
    this.island = island;
    if (spot && (found.shores.length || found.rivers.length)) {
      const real = new Waters(geographyOf(earth), spot, found.shores, found.rivers);
      if (real.differs((u, v) => this.depth(u, v))) this.real = real;
    }
    this.rugged = earth.rugged[cell] / 255;
    this.kind = choosePlan(earth, cell, key, world, founded, coasts.length > 0 && coasts[0].dist < EXTENT, Boolean(stream));
    this.step = this.kind === 'terraces' ? 8 + this.rugged * 7 : 0;
    if (this.kind === 'harbour' && coasts[0] && !coasts[0].line) coasts[0].bay = 3.5 + roll(key, 31) * 2.5;
    let i: Point;
    if (this.kind === 'riverside' && stream) i = { u: -stream.nu, v: -stream.nv };
    else if (coasts[0]) i = { u: -coasts[0].nu, v: -coasts[0].nv };
    else if (stream) i = { u: -stream.nu, v: -stream.nv };
    else {
      const angle = this.kind === 'terraces'
        ? Math.PI * 1.25 + (roll(key, 32) - 0.5)
        : this.kind === 'grid'
        ? [0, Math.PI / 4, Math.PI / 8, -Math.PI / 8][mix(key, 33) % 4]
        : roll(key, 34) * 6.28;
      i = { u: Math.cos(angle), v: Math.sin(angle) };
    }
    this.i = i;
    this.a = { u: -i.v, v: i.u };
    const edge = this.edge = coasts[0] ? coasts[0].dist : stream ? stream.offset : 8;
    this.lowest = Math.floor((-edge + 1.9) / 3.8);
    this.draw(new Rng(mix(key, 40)));
    if (this.kind !== 'riverside') this.crossings();
    this.connect();
    const taken: Point[] = [{ u: 0, v: 0 }];
    this.landmark = this.clearing(taken, 4, 9, mix(key, 51));
    this.sacred = this.clearing(taken, 3.5, 11, mix(key, 52));
    this.hall = this.clearing(taken, 4, 12, mix(key, 53));
    for (let n = 0; n < 5; n++) this.mega.push(this.clearing(taken, 13, 25, mix(key, 54, n), 6));
    this.fill(taken);
    this.enclose();
    this.square();
  }

  /** Distance along and inland from the centre. */
  frame(u: number, v: number) {
    return { s: u * this.a.u + v * this.a.v, d: u * this.i.u + v * this.i.v };
  }
  at(s: number, d: number): Point {
    return { u: s * this.a.u + d * this.i.u, v: s * this.a.v + d * this.i.v };
  }
  private shore(c: Coast, s: number) {
    if (c.line) return along(c.line, s);
    return c.dist + Math.sin(s * 0.17 + c.phase) * 1.3 + Math.sin(s * 0.43 + c.phase * 2) * 0.5 - c.bay * Math.exp(-((s / 6.5) ** 2));
  }
  /** A point on a shore, `s` along it and `out` further into the sea. */
  shoreline(c: Coast, s: number, out: number): Point {
    const d = this.shore(c, s) + out;
    return { u: c.nu * d - c.nv * s, v: c.nv * d + c.nu * s };
  }
  /** A point beside the river, `s` along it and `off` across from its middle. */
  bank(s: number, off: number): Point {
    const r = this.stream!, d = this.course(s) + off;
    return { u: r.nu * d - r.nv * s, v: r.nv * d + r.nu * s };
  }
  /** Where the middle of the river runs, at a distance `s` along it. */
  course(s: number) {
    const r = this.stream!;
    if (r.line) return along(r.line, s);
    return r.offset + Math.sin(s * 0.15 + r.phase) * r.amp + Math.sin(s * 0.37) * 0.5;
  }
  riverDepth(u: number, v: number): number {
    if (this.real) return this.real.riverDepth(u, v);
    const r = this.stream;
    if (!r) return -99;
    return r.width / 2 - Math.abs(u * r.nu + v * r.nv - this.course(v * r.nu - u * r.nv));
  }
  seaDepth(u: number, v: number): number {
    if (this.real) return this.real.seaDepth(u, v);
    let deep = this.island ? Math.hypot(u, v) - this.island - Math.sin(Math.atan2(v, u) * 5) * 1.4 : -99;
    for (const c of this.coasts) deep = Math.max(deep, u * c.nu + v * c.nv - this.shore(c, v * c.nu - u * c.nv));
    return deep;
  }
  /** How far into water a point is; negative on dry land. */
  depth(u: number, v: number) {
    return Math.max(this.seaDepth(u, v), this.riverDepth(u, v));
  }
  get water() {
    return Boolean(this.island || this.stream || this.coasts.length);
  }
  /** Pixels the ground is raised at a point. */
  height(u: number, v: number) {
    if (this.step) {
      const { s, d } = this.frame(u, v);
      // Across the water the land is flat.
      if (this.water && !this.island && d < -this.edge) return 0;
      const level = (d - this.wave(s) + 1.9) / 3.8;
      const floor = Math.floor(level), rise = Math.max(0, level - floor - 0.88) / 0.12;
      return Math.max(0, Math.min(9, floor + rise - this.lowest)) * this.step;
    }
    const hill = this.rugged * (14 * Math.sin(u * 0.19 + v * 0.13) + 8 * Math.cos(v * 0.22));
    // The land comes down to meet the water.
    return this.water ? hill * Math.max(0, Math.min(1, -this.depth(u, v) / 4)) : hill;
  }
  /** Whether a point is on the climbing side of the water. */
  uphill(u: number, v: number) {
    return !this.water || Boolean(this.island) || this.frame(u, v).d > 1.5 - this.edge;
  }
  wave(s: number) {
    return Math.sin(s * 0.14 + (this.key % 7)) * 2.6 + Math.sin(s * 0.052) * 2;
  }

  private street(points: Point[], major = false, bridge = false) {
    // A street stops at the water and starts again on the far side.
    let run: Point[] = [];
    const end = () => {
      if (run.length > 1) {
        this.streets.push({ points: run, major, bridge });
        for (let n = 1; n < run.length; n++) {
          const from = run[n - 1], to = run[n], long = Math.hypot(to.u - from.u, to.v - from.v);
          for (let t = 0; t <= long; t += 0.5) this.near.add(from.u + (to.u - from.u) * (t / long || 0), from.v + (to.v - from.v) * (t / long || 0));
        }
      }
      run = [];
    };
    const dry = (p: Point) => this.depth(p.u, p.v) <= -0.45;
    // No bridge leads out to sea, or stops short of the bank.
    if (bridge && !(dry(points[0]) && dry(points[points.length - 1]))) return;
    const spans: Point[][] = [];
    let left = -1;
    for (const [n, p] of points.entries()) {
      if (Math.hypot(p.u, p.v) > EXTENT || (!bridge && !dry(p))) {
        if (run.length) left = n - 1;
        end();
        continue;
      }
      if (this.real && major && !bridge && !run.length && left >= 0 && this.narrow(points, left, n)) spans.push(points.slice(left, n + 1));
      run.push(p);
    }
    end();
    for (const span of spans) this.street(span, true, true);
  }
  /** Whether only a narrow river parts two points of a street. */
  private narrow(points: Point[], from: number, to: number) {
    const a = points[from], b = points[to];
    if (Math.hypot(a.u - b.u, a.v - b.v) > 8) return false;
    return points.slice(from + 1, to).every((p) => Math.hypot(p.u, p.v) <= EXTENT && this.seaDepth(p.u, p.v) < -0.8);
  }
  private line(from: [number, number], to: [number, number], major = false, bridge = false, bend: (s: number, d: number) => number = () => 0) {
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]), n = Math.max(2, Math.ceil(long / 1.1));
    const points: Point[] = [];
    for (let k = 0; k <= n; k++) {
      const s = from[0] + (to[0] - from[0]) * k / n, d = from[1] + (to[1] - from[1]) * k / n;
      points.push(this.at(s, d + bend(s, d)));
    }
    this.street(points, major, bridge);
  }

  private draw(rng: Rng) {
    switch (this.kind) {
      case 'grid':
        return this.grid(rng);
      case 'rings':
        return this.rings(rng);
      case 'riverside':
        return this.riverside(rng);
      case 'harbour':
        return this.harbour(rng);
      case 'terraces':
        return this.terraces(rng);
      default:
        return this.lanes(rng);
    }
  }
  private grid(rng: Rng) {
    const wide = rng.range(4.1, 5.4), deep = rng.range(4.1, 5.4), avenue = 2 + rng.int(2);
    for (let k = -8; k <= 8; k++) {
      const s = (k + 0.5) * wide, d = (k + 0.5) * deep;
      if (Math.abs(s) < EXTENT) this.line([s, -EXTENT], [s, EXTENT], (k + 8) % avenue === 0);
      if (Math.abs(d) < EXTENT) this.line([-EXTENT, d], [EXTENT, d], (k + 8) % avenue === 0);
    }
    if (rng.chance(0.45)) this.line([-22, -22], [22, 22], true);
  }
  private rings(rng: Rng) {
    const spokes = 5 + rng.int(4), turn = rng.range(0, 6.28);
    let r = 4.2;
    for (let ring = 0; r < EXTENT; ring++, r += rng.range(4, 4.9)) {
      const n = Math.max(16, Math.round(r * 5)), points: Point[] = [];
      for (let k = 0; k <= n; k++) points.push({ u: Math.cos(k / n * 6.2832) * r, v: Math.sin(k / n * 6.2832) * r });
      this.street(points, ring === 0 || ring === 2);
    }
    const ray = (angle: number, from: number, major: boolean) => {
      const points: Point[] = [];
      for (let t = from; t <= EXTENT; t += 1.1) points.push({ u: Math.cos(angle) * t, v: Math.sin(angle) * t });
      this.street(points, major);
    };
    for (let k = 0; k < spokes; k++) ray(turn + k * 6.2832 / spokes, 2.4, true);
    for (let k = 0; k < spokes; k++) ray(turn + (k + 0.5) * 6.2832 / spokes, 13, false);
  }
  private lanes(rng: Rng) {
    const paths: Point[][] = [];
    const walk = (from: Point, heading: number, long: number, stop: boolean) => {
      const points = [from];
      let { u, v } = from, h = heading;
      for (let t = 0; t < long; t += 1.1) {
        h += rng.range(-0.42, 0.42) + Math.sin(heading - h) * 0.25;
        u += Math.cos(h) * 1.1;
        v += Math.sin(h) * 1.1;
        if (Math.hypot(u, v) > EXTENT || this.depth(u, v) > -0.6) break;
        const meet = stop && t > 2 ? this.near.nearest(u, v, 1.7) : -1;
        if (meet >= 0) {
          points.push({ u: this.near.us[meet], v: this.near.vs[meet] });
          break;
        }
        points.push({ u, v });
      }
      return points;
    };
    const mains = 4 + rng.int(3), turn = rng.range(0, 6.28);
    for (let k = 0; k < mains; k++) {
      const points = walk({ u: 0, v: 0 }, turn + k * 6.2832 / mains + rng.range(-0.25, 0.25), 42, false);
      paths.push(points);
      this.street(points, true);
    }
    for (let attempt = 0; attempt < 900 && paths.length < 230; attempt++) {
      const parent = paths[Math.floor(rng.next() ** 1.25 * paths.length)];
      if (parent.length < 3) continue;
      const k = 1 + rng.int(parent.length - 2), p = parent[k];
      const heading = Math.atan2(parent[k + 1].v - parent[k - 1].v, parent[k + 1].u - parent[k - 1].u) + (rng.chance(0.5) ? 1 : -1) * rng.range(1.1, 1.9);
      if (!this.near.clear(p.u + Math.cos(heading) * 3.1, p.v + Math.sin(heading) * 3.1, 2.1)) continue;
      const points = walk(p, heading, rng.range(4, 11), true);
      if (points.length < 3) continue;
      paths.push(points);
      this.street(points);
    }
  }
  private riverside(rng: Rng) {
    // The frame runs along the river: `d` grows away from it on the town side.
    const r = this.stream!;
    const flow = this.a.u * -r.nv + this.a.v * r.nu;
    const bank = (s: number, out: number) => -this.course(s * flow) + r.width / 2 + out;
    const along = (out: number, major: boolean, follow: number) => {
      const points: Point[] = [];
      for (let s = -EXTENT; s <= EXTENT; s += 1) points.push(this.at(s, bank(s, out) * follow + (-r.offset + r.width / 2 + out) * (1 - follow)));
      this.street(points, major);
    };
    along(1.7, true, 1);
    for (let k = 1; k <= 5; k++) along(1.7 + k * 5.1, false, Math.max(0, 1 - k * 0.3));
    for (let s = -28 + rng.range(0, 2); s < 28; s += rng.range(3.6, 5.2)) {
      const reach = 6 + rng.range(0, 22) * Math.exp(-((s / 22) ** 2));
      this.line([s, bank(s, 1.7)], [s + rng.range(-1.6, 1.6), bank(s, 1.7) + reach], rng.chance(0.18));
    }
    const far = (s: number, out: number) => -this.course(s * flow) - r.width / 2 - out;
    const quay: Point[] = [];
    for (let s = -18; s <= 18; s += 1) quay.push(this.at(s, far(s, 1.7)));
    this.street(quay, false);
    for (let s = -16; s <= 16; s += rng.range(4.5, 6.5)) this.line([s, far(s, 1.7)], [s + rng.range(-1, 1), far(s, 1.7 + rng.range(4, 12))]);
    for (const s of [0.5, -12 - rng.range(0, 3), 12 + rng.range(0, 3)]) this.line([s, far(s, 1.8)], [s, bank(s, 1.8)], true, true);
  }
  private harbour(rng: Rng) {
    // The coast frame: `d` grows inland, and the water starts at the shore distance.
    const c = this.coasts[0];
    const shore = (s: number) => {
      let d = -this.shore(c, s * (this.a.u * -c.nv + this.a.v * c.nu)) + 1.5;
      while (this.depth(this.at(s, d).u, this.at(s, d).v) > -1.1 && d < 12) d += 0.5;
      return d;
    };
    const quay: Point[] = [];
    for (let s = -EXTENT; s <= EXTENT; s += 1) quay.push(this.at(s, shore(s)));
    this.street(quay, true);
    const head = shore(0), fan = 6 + rng.int(3);
    for (let k = 0; k < fan; k++) {
      const angle = -1.42 + k / (fan - 1) * 2.84 + rng.range(-0.08, 0.08);
      this.line([0, head], [Math.sin(angle) * 44, head + Math.cos(angle) * 44], k % 2 === 0);
    }
    for (let radius = 4.6; radius < 36; radius += rng.range(4.1, 5.2)) {
      const points: Point[] = [];
      for (let k = 0; k <= radius * 4; k++) {
        const angle = -1.62 + k / (radius * 4) * 3.24;
        points.push(this.at(Math.sin(angle) * radius, head + Math.cos(angle) * radius * 0.86));
      }
      this.street(points);
    }
  }
  private terraces(rng: Rng) {
    for (let k = -7; k <= 8; k++) this.line([-EXTENT, k * 3.8], [EXTENT, k * 3.8], k === 0 || k === 3, false, (s) => this.wave(s));
    for (let k = -7; k < 8; k++) {
      for (let s = -26 + ((k * 5 + 40) % 9) + rng.range(0, 2); s < 28; s += rng.range(8.5, 11.5)) {
        this.line([s, k * 3.8], [s + 1.2, (k + 1) * 3.8], false, false, (at) => this.wave(at));
      }
    }
  }

  /** Every town on a river gets bridges, and a way up to each end of them. */
  private crossings() {
    const r = this.stream;
    if (!r) return;
    const dry: Depth = (u, v) => this.depth(u, v);
    const land = this.streets.flatMap((street) => street.points);
    for (const s of [0.5, -9, 10, -19, 20]) {
      const out = r.width / 2 + 1.5;
      const ends = [this.bank(s, -out), this.bank(s, out)];
      if (ends.some((p) => this.depth(p.u, p.v) > -0.45)) continue;
      if (ends.some((p) => Math.hypot(p.u, p.v) > EXTENT - 1 || this.seaDepth(p.u, p.v) > -0.8)) continue;
      const span: Point[] = [];
      for (let k = 0; k <= 8; k++) span.push(this.bank(s, -out + 2 * out * k / 8));
      this.street(span, true, true);
      for (const end of ends) {
        let best = 14, to: Point | null = null;
        for (const p of land) {
          const d = Math.hypot(p.u - end.u, p.v - end.v);
          if (d < best && dryLine(dry, end, p)) {
            best = d;
            to = p;
          }
        }
        if (!to) {
          // Nothing built over there yet: the road leads on into the country.
          const away = this.bank(s, end === ends[0] ? -out - 7 : out + 7);
          if (!dryLine(dry, end, away)) continue;
          to = away;
        }
        const steps = Math.max(2, Math.ceil(Math.hypot(to.u - end.u, to.v - end.v) / 1.1));
        const road: Point[] = [];
        for (let k = 0; k <= steps; k++) road.push({ u: end.u + (to.u - end.u) * k / steps, v: end.v + (to.v - end.v) * k / steps });
        this.street(road, true);
      }
    }
  }

  private link(a: number, b: number) {
    if (this.links[a].includes(b)) return;
    this.links[a].push(b);
    this.links[b].push(a);
  }

  /** Turns the drawn streets into a graph that people can walk. */
  private connect() {
    for (const street of this.streets) {
      let last = -1;
      for (let n = 1; n < street.points.length; n++) {
        const from = street.points[n - 1], to = street.points[n];
        const long = Math.hypot(to.u - from.u, to.v - from.v), steps = Math.max(1, Math.ceil(long / 0.95));
        for (let k = n === 1 ? 0 : 1; k <= steps; k++) {
          const u = from.u + (to.u - from.u) * k / steps, v = from.v + (to.v - from.v) * k / steps;
          let id = this.index.nearest(u, v, 0.68);
          if (id < 0) {
            id = this.index.add(u, v);
            this.nodes.push({ u, v });
            this.links.push([]);
          }
          if (last >= 0 && last !== id) {
            const dry = dryLine((x, y) => this.depth(x, y), this.nodes[last], this.nodes[id]) && this.depth(this.nodes[last].u, this.nodes[last].v) < -0.05;
            // Water is crossed on bridges and nowhere else.
            if (dry || street.bridge) {
              this.link(last, id);
              if (!dry) this.crossed.add(Math.min(last, id) + ',' + Math.max(last, id));
            }
          }
          last = id;
        }
      }
    }
    if (!this.nodes.length) {
      this.nodes.push({ u: 0, v: 0 });
      this.links.push([]);
      this.index.add(0, 0);
    }
    // Join what chance left apart, where a short path over dry ground would do it.
    const depth: Depth = (u, v) => this.depth(u, v);
    const group = new Int32Array(this.nodes.length).fill(-1);
    const groups: number[][] = [];
    for (let start = 0; start < this.nodes.length; start++) {
      if (group[start] >= 0) continue;
      const list = [start];
      group[start] = groups.length;
      for (let n = 0; n < list.length; n++) {
        for (const next of this.links[list[n]]) {
          if (group[next] >= 0) continue;
          group[next] = groups.length;
          list.push(next);
        }
      }
      groups.push(list);
    }
    const main = groups.reduce((a, b) => b.length > a.length ? b : a);
    const joined = new Set(main);
    const rest = groups.filter((g) => g !== main);
    for (let pass = 0; pass < 3; pass++) {
      for (const list of rest) {
        if (joined.has(list[0])) continue;
        let best = 6, a = -1, b = -1;
        for (const id of list) {
          const p = this.nodes[id];
          if (depth(p.u, p.v) > -0.05) continue;
          for (const other of this.index.around(p.u, p.v, best)) {
            if (!joined.has(other) || !dryLine(depth, p, this.nodes[other])) continue;
            best = Math.hypot(p.u - this.nodes[other].u, p.v - this.nodes[other].v);
            a = id;
            b = other;
            break;
          }
        }
        if (a < 0) continue;
        this.link(a, b);
        for (const id of list) joined.add(id);
      }
    }
    this.paths = new Paths(this.nodes, this.links, this.index, depth);
  }

  /** How far into water a point is once the sea has come `rise` further in. */
  flooded(u: number, v: number, rise: number) {
    if (!rise) return this.depth(u, v);
    const sea = this.coasts.length || this.island;
    return sea ? Math.max(this.depth(u, v), this.seaDepth(u, v) + rise) : Math.max(this.depth(u, v), this.riverDepth(u, v) + rise * 0.4);
  }

  /** The walkable ways once the sea has come in. Drowned streets are no longer part of them. */
  pathsAt(rise: number): Paths {
    if (!rise) return this.paths;
    let found = this.risen.get(rise);
    if (!found) {
      const depth: Depth = (u, v) => this.flooded(u, v, rise);
      // A bridge stands while the sea has not reached it.
      const sunk = (id: number) => (this.coasts.length || this.island) && this.seaDepth(this.nodes[id].u, this.nodes[id].v) + rise > -0.3;
      const links = this.links.map((list, a) =>
        list.filter((b) => this.crossed.has(Math.min(a, b) + ',' + Math.max(a, b)) ? !sunk(a) && !sunk(b) : dryLine(depth, this.nodes[a], this.nodes[b]) && depth(this.nodes[a].u, this.nodes[a].v) < -0.05)
      );
      found = new Paths(this.nodes, links, this.index, depth);
      this.risen.set(rise, found);
    }
    return found;
  }

  /** Open ground for something large, between `from` and `to` of the centre. */
  private clearing(taken: Point[], from: number, to: number, key: number, apart = 4.6): Point {
    let best: Point = { u: from, v: 0 }, score = -Infinity;
    for (let n = 0; n < 90; n++) {
      const angle = roll(key, n, 1) * 6.2832, r = from + (to - from) * roll(key, n, 2) * Math.min(1, 0.3 + n / 40);
      const u = Math.cos(angle) * r, v = Math.sin(angle) * r;
      const gap = Math.min(...taken.map((p) => Math.hypot(p.u - u, p.v - v)));
      const street = this.near.nearest(u, v, 2.4);
      const room = street < 0 ? 2.4 : Math.hypot(this.near.us[street] - u, this.near.vs[street] - v);
      const dry = -this.depth(u, v);
      const value = room + Math.min(0, gap - apart) * 3 + Math.min(0, dry - 3) * 4 - n * 0.004;
      if (value > score) {
        score = value;
        best = { u, v };
      }
    }
    taken.push(best);
    return best;
  }

  private fill(taken: Point[]) {
    const used = new Hash(2.4);
    const rich = roll(this.key, 61) * 6.2832, poor = rich + Math.PI + (roll(this.key, 62) - 0.5) * 1.6;
    let core: Point = { u: 0, v: 0 };
    for (let n = 0; n < 12; n++) {
      const angle = rich + 1.6 + n * 0.55;
      core = { u: Math.cos(angle) * 13, v: Math.sin(angle) * 13 };
      if (this.depth(core.u, core.v) < -3) break;
    }
    const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const add = (u: number, v: number, back: boolean) => {
      if (this.depth(u, v) > -0.85 || Math.hypot(u, v) < 2.7) return;
      if (!used.clear(u, v, 1.85)) return;
      const street = this.near.nearest(u, v, 0.95);
      if (street >= 0) return;
      for (let n = 1; n < taken.length; n++) if (Math.hypot(taken[n].u - u, taken[n].v - v) < (n > 3 ? 1.5 : 3.1)) return;
      // A door must open onto a way that leads to the rest of the town.
      if (this.paths.node({ u, v }, 5) < 0) return;
      used.add(u, v);
      const key = mix(this.key, Math.round(u * 17), Math.round(v * 17));
      const angle = Math.atan2(v, u), r = Math.hypot(u, v);
      const dist = r * (1 + 0.16 * Math.sin(angle * 3 + (this.key % 11)) + 0.09 * Math.sin(angle * 7)) + (roll(key, 3) - 0.5) * 1.6;
      const quarter: Quarter = turn(angle, rich) < 0.7 && r > 4 && r < 21
        ? 'rich'
        : (turn(angle, poor) < 0.8 && r > 9) || (r > 14 && roll(key, 4) < 0.09)
        ? 'poor'
        : 'plain';
      this.plots.push({ u, v, key, dist, quarter, downtown: Math.hypot(u - core.u, v - core.v) < 7, back });
    };
    for (const street of this.streets) {
      if (street.bridge) continue;
      let carry = 0.6;
      for (let n = 1; n < street.points.length; n++) {
        const from = street.points[n - 1], to = street.points[n];
        const long = Math.hypot(to.u - from.u, to.v - from.v);
        if (!long) continue;
        const du = (to.u - from.u) / long, dv = (to.v - from.v) / long;
        for (; carry < long; carry += 1.95) {
          for (const side of [-1, 1]) add(from.u + du * carry - dv * 1.42 * side, from.v + dv * carry + du * 1.42 * side, false);
        }
        carry -= long;
      }
    }
    for (let n = 0; n < 3600; n++) add(roll(this.key, n, 71) * 62 - 31, roll(this.key, n, 72) * 62 - 31, true);
    this.plots.sort((a, b) => a.dist - b.dist || a.key - b.key);
  }

  /** The wall round the old quarter, with gates where the main streets leave it. */
  private enclose() {
    const corners: Point[] = [];
    if (this.kind === 'grid') {
      const h = OLD_QUARTER * 0.88;
      for (const [s, d] of [[-h, -h], [h, -h], [h, h], [-h, h]]) corners.push(this.at(s, d));
    } else {
      const sides = this.kind === 'rings' ? 24 : 13;
      for (let k = 0; k < sides; k++) {
        const r = OLD_QUARTER + (this.kind === 'rings' ? 0 : (roll(this.key, k, 81) - 0.5) * 2.4);
        corners.push({ u: Math.cos(k / sides * 6.2832) * r, v: Math.sin(k / sides * 6.2832) * r });
      }
    }
    const pieces: WallPiece[] = [];
    for (let k = 0; k < corners.length; k++) {
      const a = corners[k], b = corners[(k + 1) % corners.length];
      const n = Math.max(1, Math.round(Math.hypot(b.u - a.u, b.v - a.v) / 1.35));
      for (let t = 0; t < n; t++) {
        const from = { u: a.u + (b.u - a.u) * t / n, v: a.v + (b.v - a.v) * t / n };
        const to = { u: a.u + (b.u - a.u) * (t + 1) / n, v: a.v + (b.v - a.v) * (t + 1) / n };
        pieces.push({ a: from, b: to, gate: false });
      }
    }
    const crossing = new Hash(1.5);
    for (const street of this.streets) {
      if (!street.major) continue;
      for (const p of street.points) crossing.add(p.u, p.v);
    }
    let since = 6;
    for (const piece of pieces) {
      const u = (piece.a.u + piece.b.u) / 2, v = (piece.a.v + piece.b.v) / 2;
      since++;
      if (this.depth(u, v) > -0.6) continue;
      if (since > 7 && !crossing.clear(u, v, 0.85)) {
        piece.gate = true;
        since = 0;
      }
      this.wall.push(piece);
    }
    if (this.wall.length && !this.wall.some((p) => p.gate)) this.wall[Math.floor(this.wall.length / 3)].gate = true;
  }

  private square() {
    const sides = this.kind === 'grid' ? 4 : this.kind === 'rings' ? 20 : this.kind === 'terraces' ? 6 : 9;
    for (let k = 0; k < sides; k++) {
      const turn = (k + (this.kind === 'grid' ? 0.5 : 0)) / sides * 6.2832 + (this.kind === 'grid' ? Math.atan2(this.a.v, this.a.u) : 0);
      const r = this.kind === 'grid' ? 3.2 : this.kind === 'rings' ? 3.7 : 2.4 + roll(this.key, k, 91) * 1.3;
      const u = Math.cos(turn) * r, v = Math.sin(turn) * r;
      const pull = this.depth(u, v) > -0.3 ? 0.5 : 1;
      this.plaza.push({ u: u * pull, v: v * pull });
    }
  }
}

const cache = new Map<string, Layout>();

/** The same place always has the same plan, so it is drawn up once. */
export function layoutFor(seed: string, cell: number, earth: Earth, founded: number, port: boolean, spot?: Spot): Layout {
  // A town on the map has the map's water and no other.
  const needsPort = !spot && port && !(earth.flags[cell] & Flag.Coast) && !earth.river[cell];
  const id = [seed, cell, Math.floor(founded), needsPort, spot?.lon, spot?.lat].join(':');
  let layout = cache.get(id);
  if (!layout) {
    layout = new Layout(seed, cell, earth, founded, needsPort, spot);
    cache.set(id, layout);
    if (cache.size > 40) cache.delete(cache.keys().next().value!);
  }
  return layout;
}
