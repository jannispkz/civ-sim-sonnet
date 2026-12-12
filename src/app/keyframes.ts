/**
 * Pictures of the world kept along the way, so that the timeline can show the past again. They are
 * for looking only: people are stored as a density byte, and only land cells are kept at all.
 */
import { Flag, type Earth } from '../shared/earth.ts';
import { CELLS, cellAreaKm2 } from '../shared/grid.ts';
import { TODAY } from '../shared/time.ts';
import { battlesNow } from '../shared/war.ts';
import type { CellLayers, Route, WorldSnapshot } from '../shared/world.ts';
import { routeSignature } from '../atlas/scene.ts';
import { fromColumns, toColumns } from './columns.ts';
import { inPlace, type Codec } from './squeeze.ts';
import { secondsAt } from './timeline.ts';

export interface Keyframe {
  year: number;
  /** The packed cells and lists, compressed where the browser can. */
  bytes: Uint8Array;
  /** Which stored set of routes was current. Routes change rarely, so frames share them. */
  routes: string;
  /**
   * Set on a frame whose cells are kept as the step from those of an earlier, whole frame, the one
   * of this year: much of the world stays as it was, so the step packs far smaller.
   */
  from?: number;
}

/** Seconds of watching between keyframes: about 240 for all of history. */
const STEP_SECONDS = 10;
/** Bytes all keyframes together may take before the older ones are thinned. */
const BUDGET = 48 * 1024 * 1024;
/**
 * Keyframes kept before the older ones are thinned: about what that room held when every one was
 * kept whole. As steps they take well under it.
 */
const MOST = 80;
/** Bytes per land cell: density, three ids of two bytes, and six single values. */
const PER_CELL = 13;
/** After today two more: the share under the sea and how far the future has taken hold. */
const PER_CELL_AHEAD = 15;
/** After the user has acted, one more: ground that is poisoned. */
const PER_CELL_ACTED = 16;
/** Years between keyframes after today, where the world changes fast. */
const AHEAD_YEARS = 8;
/** Steps of the density byte to each doubling: from one person in 16 km2 up to 150,000 to the km2. */
const DENSITY_STEPS = 12;
/** Routes are stored afresh only with every so many keyframes; the frames between show the last set. */
const ROUTES_EVERY = 8;
/** Cells packed in one go before the page gets a turn, so that keeping a keyframe drops no frame. */
const SLICE = 60000;
/** Most frames kept as steps from one whole frame. Further on, the step grows and saves less. */
const STEPS = 3;

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const text = new TextEncoder();
const untext = new TextDecoder();

/** Where the cells begin in the unpacked bytes of a frame: after the length of the lists and the lists. */
const cellsFrom = (raw: Uint8Array): number => 4 + new DataView(raw.buffer, raw.byteOffset).getUint32(0, true);
const listsOf = (raw: Uint8Array): Omit<WorldSnapshot, 'cells' | 'routes'> => fromColumns(JSON.parse(untext.decode(raw.subarray(4, cellsFrom(raw))))) as Omit<WorldSnapshot, 'cells' | 'routes'>;

export class Keyframes {
  frames: Keyframe[] = [];
  /** Stored routes by fingerprint. */
  readonly routes = new Map<string, Uint8Array>();
  readonly land: Uint32Array;
  private readonly area: Float32Array;
  private busy = false;
  private sinceRoutes = ROUTES_EVERY;
  /** The routes last unpacked, so that stepping through neighbouring keyframes parses them once. */
  private unpacked: { key: string; routes: Route[] } | null = null;
  /** The cells of the whole frame last needed, which its steps are taken from. */
  private whole: { of: Uint8Array; cells: Uint8Array } | null = null;
  budget = BUDGET;
  most = MOST;

  constructor(
    earth: Earth,
    private readonly codec: Codec = inPlace,
  ) {
    let count = 0;
    for (let c = 0; c < CELLS; c++) if (earth.flags[c] & Flag.Land) count++;
    this.land = new Uint32Array(count);
    this.area = new Float32Array(count);
    for (let c = 0, i = 0; c < CELLS; c++) {
      if (!(earth.flags[c] & Flag.Land)) continue;
      this.land[i] = c;
      this.area[i++] = cellAreaKm2(c);
    }
  }

  get bytes(): number {
    let total = 0;
    for (const frame of this.frames) total += frame.bytes.length;
    for (const routes of this.routes.values()) total += routes.length;
    return total;
  }

  /** Whether the timeline has moved far enough since the last keyframe for another. */
  due(year: number): boolean {
    if (this.busy) return false;
    const last = this.frames[this.frames.length - 1];
    return !last || secondsAt(year) - secondsAt(last.year) >= STEP_SECONDS || (year > TODAY && year - last.year >= AHEAD_YEARS);
  }

  /** How many belong to each people. Where few live, the density byte makes far more of them than there are. */
  private folkOf({ cells, cultures }: WorldSnapshot): number[] {
    const people = new Map<number, number>();
    for (const c of this.land) people.set(cells.culture[c], (people.get(cells.culture[c]) ?? 0) + cells.population[c]);
    return cultures.map((culture) => Number((people.get(culture.id) ?? 0).toPrecision(4)));
  }

  /** Packs the cells of a snapshot, a slice at a time. */
  async pack(snapshot: WorldSnapshot): Promise<Uint8Array> {
    const { cells } = snapshot;
    const meta = text.encode(JSON.stringify(toColumns({ year: snapshot.year, polities: snapshot.polities, cities: snapshot.cities, cultures: snapshot.cultures, faiths: snapshot.faiths, stats: snapshot.stats, future: snapshot.future, wild: snapshot.wild, acts: snapshot.acts, battles: battlesNow(snapshot.battles, snapshot.year), warLog: snapshot.warLog?.filter((war) => war.ended === undefined), ties: snapshot.ties, leagues: snapshot.leagues, folk: this.folkOf(snapshot), trade: snapshot.trade })));
    const land = this.land;
    const n = land.length;
    const { flood, advanced, ash } = cells;
    const out = new Uint8Array(4 + meta.length + n * (flood && advanced ? (ash ? PER_CELL_ACTED : PER_CELL_AHEAD) : PER_CELL));
    new DataView(out.buffer).setUint32(0, meta.length, true);
    out.set(meta, 4);
    const base = 4 + meta.length;
    // Each kind of value lies together in its own run. The ones that change gently from cell to
    // cell are stored as the step from the cell before, which is mostly small numbers and
    // compresses to a fraction of the plain values.
    const smooth = [cells.farmed, cells.forest, cells.urban, cells.light, cells.wealth];
    const before = [0, 0, 0, 0, 0];
    let densityBefore = 0;
    let floodBefore = 0;
    let advancedBefore = 0;
    let ashBefore = 0;
    for (let i = 0; i < n; i++) {
      if (i % SLICE === 0 && i > 0) await breathe();
      const c = land[i];
      const people = cells.population[c];
      const density = people > 0 ? Math.min(255, Math.max(1, Math.round((Math.log2(people / this.area[i]) + 4) * DENSITY_STEPS))) : 0;
      out[base + i] = density - densityBefore;
      densityBefore = density;
      const polity = cells.polity[c];
      const culture = cells.culture[c];
      const faith = cells.faith[c];
      out[base + n + i] = polity & 255;
      out[base + 2 * n + i] = polity >> 8;
      out[base + 3 * n + i] = culture & 255;
      out[base + 4 * n + i] = culture >> 8;
      out[base + 5 * n + i] = faith & 255;
      out[base + 6 * n + i] = faith >> 8;
      for (let k = 0; k < 5; k++) {
        const value = smooth[k][c];
        out[base + (7 + k) * n + i] = value - before[k];
        before[k] = value;
      }
      out[base + 12 * n + i] = cells.strife[c];
      if (flood && advanced) {
        out[base + 13 * n + i] = flood[c] - floodBefore;
        out[base + 14 * n + i] = advanced[c] - advancedBefore;
        floodBefore = flood[c];
        advancedBefore = advanced[c];
        if (ash) {
          out[base + 15 * n + i] = ash[c] - ashBefore;
          ashBefore = ash[c];
        }
      }
    }
    return out;
  }

  /** Keeps a picture of this snapshot. */
  async add(snapshot: WorldSnapshot): Promise<Keyframe | null> {
    if (this.busy) return null;
    this.busy = true;
    try {
      const last = this.frames[this.frames.length - 1];
      let key = String(routeSignature(snapshot.routes));
      if (last && this.routes.has(last.routes) && !this.routes.has(key) && ++this.sinceRoutes < ROUTES_EVERY) {
        // Roads change a little all the time. The past is shown with the last set that was kept.
        key = last.routes;
      } else if (!this.routes.has(key)) {
        this.sinceRoutes = 0;
        const lean = snapshot.routes.map((r) => ({ kind: r.kind, weight: Math.round(r.weight * 100) / 100, points: r.points.map((v) => Math.round(v * 100) / 100) }));
        await breathe();
        this.routes.set(key, await this.codec.squeeze(text.encode(JSON.stringify(lean))));
      }
      const frame = await this.keep(snapshot.year, await this.pack(snapshot), key);
      // A world that was loaded and run again from an earlier year replaces what it had kept.
      this.frames = this.frames.filter((f) => f.year < frame.year);
      this.frames.push(frame);
      this.thin();
      return frame;
    } finally {
      this.busy = false;
    }
  }

  /** Makes a frame of the bytes `pack` gave, as a step from the last whole frame where that will do. */
  private async keep(year: number, raw: Uint8Array, routes: string): Promise<Keyframe> {
    const cells = raw.subarray(cellsFrom(raw));
    const earlier = this.frames.filter((f) => f.year < year);
    const whole = earlier.findLast((f) => f.from === undefined);
    if (whole && earlier.filter((f) => f.from === whole.year).length < STEPS) {
      const base = await this.cellsOf(whole);
      // A world that has come to today or been acted on keeps more to a cell: it starts afresh.
      if (base.length === cells.length) {
        for (let i = 0; i < cells.length; i++) cells[i] -= base[i];
        return { year, bytes: await this.codec.squeeze(raw), routes, from: whole.year };
      }
    }
    const bytes = await this.codec.squeeze(raw);
    this.whole = { of: bytes, cells };
    return { year, bytes, routes };
  }

  private async cellsOf(whole: Keyframe): Promise<Uint8Array> {
    if (this.whole?.of === whole.bytes) return this.whole.cells;
    const raw = await this.codec.unsqueeze(whole.bytes);
    const cells = raw.subarray(cellsFrom(raw));
    this.whole = { of: whole.bytes, cells };
    return cells;
  }

  /** The bytes of a frame as `pack` gave them. */
  private async unpack(frame: Keyframe): Promise<Uint8Array> {
    if (frame.from === undefined) return this.codec.unsqueeze(frame.bytes);
    // Found before waiting for anything, so that the frames cannot be thinned in between.
    const whole = this.frames.find((f) => f.from === undefined && f.year === frame.from);
    // Only a frame thinned away while it was waiting to be shown lacks it: the nearest whole one will do.
    if (!whole) return this.unpack(this.frames.findLast((f) => f.from === undefined && f.year <= frame.year) ?? this.frames.find((f) => f.from === undefined)!);
    const base = await this.cellsOf(whole);
    const raw = (await this.codec.unsqueeze(frame.bytes)).slice();
    const cells = raw.subarray(cellsFrom(raw));
    for (let i = 0; i < cells.length; i++) cells[i] += base[i];
    return raw;
  }

  /** Drops every other one of the older keyframes while there are too many, or they take more room than allowed. */
  thin(): void {
    while ((this.bytes > this.budget || this.frames.length > this.most) && this.frames.length > 8) {
      const old = Math.floor(this.frames.length * 0.75);
      const stays = (_: Keyframe, i: number): boolean => i >= old || i % 2 === 0;
      // A whole frame stays while one that does is a step from it.
      const needed = new Set(this.frames.filter(stays).map((f) => f.from));
      let kept = this.frames.filter((f, i) => stays(f, i) || (f.from === undefined && needed.has(f.year)));
      // Should that keep them all, the steps among the older ones go instead.
      if (kept.length === this.frames.length) kept = this.frames.filter((f, i) => i >= old || f.from === undefined);
      if (kept.length === this.frames.length) break;
      this.frames = kept;
    }
    const used = new Set(this.frames.map((f) => f.routes));
    for (const key of [...this.routes.keys()]) if (!used.has(key)) this.routes.delete(key);
  }

  /** The keyframe to show for a year: the last one taken at or before it. */
  nearest(year: number): Keyframe | null {
    let found: Keyframe | null = this.frames[0] ?? null;
    for (const frame of this.frames) {
      if (frame.year > year) break;
      found = frame;
    }
    return found;
  }

  /** What a keyframe says of the world apart from its cells: states, towns, peoples, faiths and the numbers. */
  async summary(frame: Keyframe): Promise<Omit<WorldSnapshot, 'cells' | 'routes'>> {
    // The lists are stored whole in every frame, so a step needs no other.
    return listsOf(await this.codec.unsqueeze(frame.bytes));
  }

  /** Rebuilds a snapshot that the map can show. Counts of people are rounded by the density byte. */
  async decode(frame: Keyframe): Promise<WorldSnapshot> {
    const raw = await this.unpack(frame);
    const meta = listsOf(raw);
    const stored = this.routes.get(frame.routes);
    if (this.unpacked?.key !== frame.routes) this.unpacked = { key: frame.routes, routes: stored ? (JSON.parse(untext.decode(await this.codec.unsqueeze(stored))) as Route[]) : [] };
    const routes = this.unpacked.routes;
    const land = this.land;
    const n = land.length;
    const base = cellsFrom(raw);
    const cells: CellLayers = {
      population: new Float32Array(CELLS),
      polity: new Uint16Array(CELLS),
      culture: new Uint16Array(CELLS),
      faith: new Uint16Array(CELLS),
      farmed: new Uint8Array(CELLS),
      forest: new Uint8Array(CELLS),
      urban: new Uint8Array(CELLS),
      light: new Uint8Array(CELLS),
      wealth: new Uint8Array(CELLS),
      strife: new Uint8Array(CELLS),
    };
    const smooth = [cells.farmed, cells.forest, cells.urban, cells.light, cells.wealth];
    const before = [0, 0, 0, 0, 0];
    let density = 0;
    for (let i = 0; i < n; i++) {
      const c = land[i];
      density = (density + raw[base + i]) & 255;
      cells.population[c] = density > 0 ? this.area[i] * 2 ** (density / DENSITY_STEPS - 4) : 0;
      cells.polity[c] = raw[base + n + i] | (raw[base + 2 * n + i] << 8);
      cells.culture[c] = raw[base + 3 * n + i] | (raw[base + 4 * n + i] << 8);
      cells.faith[c] = raw[base + 5 * n + i] | (raw[base + 6 * n + i] << 8);
      for (let k = 0; k < 5; k++) smooth[k][c] = before[k] = (before[k] + raw[base + (7 + k) * n + i]) & 255;
      cells.strife[c] = raw[base + 12 * n + i];
    }
    if (raw.length - base === n * PER_CELL_AHEAD || raw.length - base === n * PER_CELL_ACTED) {
      cells.flood = new Uint8Array(CELLS);
      cells.advanced = new Uint8Array(CELLS);
      const ash = raw.length - base === n * PER_CELL_ACTED ? (cells.ash = new Uint8Array(CELLS)) : null;
      let flood = 0;
      let advanced = 0;
      let poison = 0;
      for (let i = 0; i < n; i++) {
        cells.flood[land[i]] = flood = (flood + raw[base + 13 * n + i]) & 255;
        cells.advanced[land[i]] = advanced = (advanced + raw[base + 14 * n + i]) & 255;
        if (ash) ash[land[i]] = poison = (poison + raw[base + 15 * n + i]) & 255;
      }
    }
    return { ...meta, cells, routes };
  }
}
