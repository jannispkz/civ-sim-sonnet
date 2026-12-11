/**
 * The ways armies, fleets and refugees take over the real ground: round water, through passes,
 * along rivers and roads, and by sea where they must cross it. Searched a little in every frame so
 * that no frame waits for a long voyage, and kept. Reads the earth and changes nothing.
 */
import { Biome, Flag, type Earth } from '../shared/earth.ts';
import { CELLS, CELL_DEGREES, WIDTH, cellAt, cellIndex, cellLat, cellLon, cellX, cellY } from '../shared/grid.ts';
import type { Arms } from '../shared/war.ts';
import type { Route } from '../shared/world.ts';
import { Heap } from '../history/heap.ts';
import { wrapLon } from './camera.ts';

export interface Place {
  cell: number;
  lon: number;
  lat: number;
}

/**
 * A way as points of three numbers each: longitude, latitude, and 1 over water. Longitudes run on
 * from the first point without a jump at the date line, so they may leave -180 to 180.
 */
export type Way = number[];

/** What a step costs, by what is stepped onto; open level ground costs 1. */
const WATER = 2.2;
/** Taking ship or coming ashore. */
const SHIP = 5;
/**
 * On a long journey the ships of an age beat marching: the cost of a step of water then, with
 * taking ship dearer so that a voyage is made once and not in hops. A journey is short up to
 * `SHORT` degrees and wholly long from `LONG`; in between the two costs shade into each other.
 */
const VOYAGE: Record<Arms, number> = { bronze: WATER, iron: 1.1, powder: 0.5, rifle: 0.45, motor: 0.45, drone: 0.45 };
const VOYAGE_SHIP = 20;
/** On a long way through other people's countries every step ashore costs this much more. */
const ABROAD = 0.8;
const SHORT = 10;
const LONG = 25;
/** Past this latitude the sea is ice for much of the year, and no voyage goes by choice. */
const PACK_ICE = 68;
/** People fleeing on foot cross water only if there is nothing else for it. */
const WATER_AFOOT = 9;
const SHIP_AFOOT = 40;
const ROAD = 0.55;
const RIVER = 0.72;
const BIOME_COST: Partial<Record<number, number>> = { [Biome.Ice]: 2.5, [Biome.Alpine]: 2, [Biome.Desert]: 0.9, [Biome.Jungle]: 1.1, [Biome.Tundra]: 0.6, [Biome.Taiga]: 0.4 };

/** A search that has opened this many cells is given up, and the way goes straight. */
const GIVE_UP = 700_000;
/** Cells opened between two looks at the clock. */
const SLICE = 600;
const KEPT = 1500;
/** The most ways waiting to be found; beyond it the oldest asked for are let go. */
const WAITING = 240;

const RAD = Math.PI / 180;

interface Job {
  key: string;
  stops: Place[];
  afoot: boolean;
  /** The roads on the way are other people's, and no help. */
  abroad: boolean;
  /** What every step ashore is multiplied by. */
  land: number;
  /** What a step of open water costs, one in the pack ice, and taking ship or coming ashore. */
  water: number;
  ice: number;
  ship: number;
  leg: number;
  way: Way;
  opened: number;
}

export class Router {
  private readonly ways = new Map<string, Way>();
  private readonly queue = new Map<string, Job>();
  private readonly cost = new Float32Array(CELLS);
  private readonly from = new Int32Array(CELLS);
  /** Which search a cell was last reached in, and whether it is settled. */
  private readonly seen = new Uint32Array(CELLS);
  private readonly done = new Uint32Array(CELLS);
  private readonly open = new Heap();
  private search = 0;
  private running: Job | null = null;
  private readonly roads = new Uint8Array(CELLS);

  constructor(
    private readonly earth: Earth,
    private readonly onLand: (lon: number, lat: number) => boolean,
  ) {}

  /** The roads and railways there are now. Ways already found stay as they were marched. */
  setRoads(routes: readonly Route[]): void {
    this.roads.fill(0);
    for (const route of routes) {
      if (route.kind !== 'road' && route.kind !== 'rail' && route.kind !== 'track') continue;
      const p = route.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(p[i + 2] - p[i]), Math.abs(p[i + 3] - p[i + 1])) / CELL_DEGREES));
        for (let k = 0; k <= steps; k++) this.roads[cellAt(wrapLon(p[i] + ((p[i + 2] - p[i]) * k) / steps), p[i + 1] + ((p[i + 3] - p[i + 1]) * k) / steps)] = route.kind === 'track' ? 1 : 2;
      }
    }
  }

  /**
   * The way through these places in turn, if it is known. If not, it is queued, and `work` finds
   * it. `age` is how the army is armed, if known: it settles what ships can do, and keeps apart
   * ways found with the roads of different times. `abroad` is a way over other people's land,
   * whose roads and railways carry no army of ours.
   */
  way(stops: Place[], age: Arms | '' = '', afoot = false, abroad = false): Way | undefined {
    const key = `${stops.map((s) => `${s.cell}@${s.lon.toFixed(2)},${s.lat.toFixed(2)}`).join(':')}:${age}:${afoot ? 1 : 0}${abroad ? 'x' : ''}`;
    const known = this.ways.get(key);
    if (known) return known;
    if (!this.queue.has(key)) {
      const a = stops[0];
      const b = stops[stops.length - 1];
      const apart = Math.hypot(wrapLon(b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * RAD), b.lat - a.lat);
      const t = Math.min(1, Math.max(0, (apart - SHORT) / (LONG - SHORT)));
      // An age whose ships are no better than marching goes the same way however far it is.
      const long = age && VOYAGE[age] < WATER ? t * t * (3 - 2 * t) : 0;
      const water = afoot ? WATER_AFOOT : WATER + ((age ? VOYAGE[age] : WATER) - WATER) * long;
      const ship = afoot ? SHIP_AFOOT : SHIP + (VOYAGE_SHIP - SHIP) * long;
      this.queue.set(key, { key, stops, afoot, abroad, land: abroad ? 1 + ABROAD * long : 1, water, ice: afoot ? water : WATER, ship, leg: 0, way: [], opened: 0 });
      // The years have raced past what was asked for long ago.
      if (this.queue.size > WAITING) for (const old of this.queue.keys()) if (old !== this.running?.key) {
        this.queue.delete(old);
        break;
      }
    }
    return undefined;
  }

  get busy(): boolean {
    return this.queue.size > 0;
  }

  /** Searches for about this long. Returns whether a way was finished. */
  work(milliseconds: number, now: () => number = () => performance.now()): boolean {
    const until = now() + milliseconds;
    let found = false;
    while (this.queue.size > 0) {
      const job: Job = (this.running ??= this.begin(this.queue.values().next().value!));
      if (this.step(job)) {
        this.queue.delete(job.key);
        this.running = null;
        this.ways.set(job.key, soften(job.way, this.onLand));
        if (this.ways.size > KEPT) this.ways.delete(this.ways.keys().next().value!);
        found = true;
      }
      if (now() >= until) break;
    }
    return found;
  }

  /** Sets out the search for the next leg of a job. */
  private begin(job: Job): Job {
    const start = job.stops[job.leg].cell;
    this.search++;
    this.open.clear();
    this.cost[start] = 0;
    this.from[start] = -1;
    this.seen[start] = this.search;
    this.open.push(0, start);
    job.opened = 0;
    return job;
  }

  /** Opens a slice of cells. Returns whether the whole way is done. */
  private step(job: Job): boolean {
    const goal = job.stops[job.leg + 1].cell;
    const { earth, search, cost, seen, done } = this;
    const goalX = cellX(goal);
    const goalY = cellY(goal);
    const wetAt = (c: number): boolean => (earth.flags[c] & Flag.Land) === 0;
    for (let n = 0; n < SLICE; n++) {
      if (this.open.size === 0 || job.opened > GIVE_UP) return this.arrive(job, false);
      const c = this.open.pop();
      if (done[c] === search) continue;
      if (c === goal) return this.arrive(job, true);
      done[c] = search;
      job.opened++;
      const x = cellX(c);
      const y = cellY(c);
      const narrow = Math.max(0.15, Math.cos(cellLat(c) * RAD));
      const wet = wetAt(c);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const to = cellIndex(x + dx, y + dy);
          if (to < 0 || done[to] === search) continue;
          const water = wetAt(to) && to !== goal;
          let worth: number;
          if (water) worth = Math.abs(cellLat(to)) > PACK_ICE ? job.ice : job.water;
          else {
            worth = 1 + (earth.rugged[to] / 255) * 2.5 + (BIOME_COST[earth.biome[to]] ?? 0) + (wet ? 0 : Math.max(0, earth.elevation[to] - earth.elevation[c]) / 500);
            if (earth.river[to] > 0 && earth.river[c] > 0) worth *= RIVER;
            if (this.roads[to] > 0 && !job.abroad) worth *= this.roads[to] === 2 ? ROAD : (ROAD + 1) / 2;
            worth *= job.land;
          }
          let next = cost[c] + Math.hypot(dx * narrow, dy) * worth;
          if (wetAt(to) !== wet) next += job.ship;
          if (seen[to] === search && cost[to] <= next) continue;
          seen[to] = search;
          cost[to] = next;
          this.from[to] = c;
          let east = Math.abs(cellX(to) - goalX);
          if (east > WIDTH / 2) east = WIDTH - east;
          // The guess of what is left must not be much above what the cheapest going costs.
          this.open.push(next + Math.hypot(east * narrow, cellY(to) - goalY) * Math.min(0.85, job.water), to);
        }
      }
    }
    return false;
  }

  /** Adds the leg just searched to the way, and goes on to the next. */
  private arrive(job: Job, reached: boolean): boolean {
    const start = job.stops[job.leg];
    const goal = job.stops[job.leg + 1];
    const cells: number[] = [];
    if (reached) for (let c = this.from[goal.cell]; c >= 0 && c !== start.cell; c = this.from[c]) cells.push(c);
    const way = job.way;
    const push = (lon: number, lat: number, wet: number): void => {
      const before = way.length ? way[way.length - 3] : lon;
      way.push(before + wrapLon(lon - before), lat, wet);
    };
    const wetCell = (c: number): number => (this.earth.flags[c] & Flag.Land ? 0 : 1);
    if (way.length === 0) push(start.lon, start.lat, wetCell(start.cell));
    for (let i = cells.length - 1; i >= 0; i--) {
      const wet = wetCell(cells[i]);
      const at = this.footing(cells[i], wet);
      push(at[0], at[1], wet);
    }
    push(goal.lon, goal.lat, wetCell(goal.cell));
    if (++job.leg >= job.stops.length - 1) return true;
    this.begin(job);
    return false;
  }

  /** A point of a cell that the map draws as the cell is: dry for land, wet for water. */
  private footing(c: number, wet: number): [number, number] {
    const lon = cellLon(c);
    const lat = cellLat(c);
    for (const [dx, dy] of [[0, 0], [-0.08, 0], [0.08, 0], [0, -0.08], [0, 0.08], [-0.08, -0.08], [0.08, 0.08], [-0.08, 0.08], [0.08, -0.08]]) {
      if (this.onLand(wrapLon(lon + dx), lat + dy) === !wet) return [lon + dx, lat + dy];
    }
    return [lon, lat];
  }
}

/** Takes the stairs of the grid out of a way, without moving it off the water or into it. */
function soften(way: Way, onLand: (lon: number, lat: number) => boolean): Way {
  let from = way;
  for (let pass = 0; pass < 3; pass++) {
    const to = from.slice();
    for (let i = 3; i + 3 < from.length; i += 3) {
      const lon = (from[i - 3] + 2 * from[i] + from[i + 3]) / 4;
      const lat = (from[i - 2] + 2 * from[i + 1] + from[i + 4]) / 4;
      if (onLand(wrapLon(lon), lat) === !from[i + 2]) {
        to[i] = lon;
        to[i + 1] = lat;
      }
    }
    from = to;
  }
  return from;
}
