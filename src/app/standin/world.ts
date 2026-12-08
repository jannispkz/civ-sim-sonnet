/**
 * A stand-in for the history engine: a plausible world that grows on the real Earth so that the
 * map and the interface have something to show. It follows curves, not causes. Nothing here is
 * meant to survive the arrival of src/history.
 */
import { WOODED } from '../../atlas/bake.ts';
import { BEASTS, Biome, CROPS, Flag, type Earth } from '../../shared/earth.ts';
import { AROUND, CELLS, HEIGHT, WIDTH, cellAreaKm2, cellIndex, cellLat, cellLon } from '../../shared/grid.ts';
import { createCulture, deityName, driftCulture, personName, placeName } from '../../shared/names.ts';
import { Rng, hashString, mix, roll } from '../../shared/rng.ts';
import { START_YEAR, TODAY, formatYear } from '../../shared/time.ts';
import {
  Strife,
  TECHNIQUES,
  type CellLayers,
  type ChronicleEvent,
  type CityInfo,
  type CultureInfo,
  type EventKind,
  type FaithInfo,
  type FaithKind,
  type Government,
  type Notable,
  type NotableRole,
  type PlaceContext,
  type PolityInfo,
  type Route,
  type RouteKind,
  type SettlementKind,
  type Technique,
  type WorldSnapshot,
  type WorldStats,
} from '../../shared/world.ts';

const RAD = Math.PI / 180;

/** World population in millions at chosen years; in between it grows evenly in proportion. */
const PEOPLE: [number, number][] = [
  [-9999, 4],
  [-5000, 16],
  [-3000, 38],
  [-1000, 95],
  [1, 230],
  [1000, 300],
  [1340, 440],
  [1400, 370],
  [1500, 480],
  [1700, 620],
  [1800, 1000],
  [1900, 1650],
  [1950, 2520],
  [2000, 6100],
  [2026.94, 8200],
  [2100, 9800],
];
const TOWNSFOLK: [number, number][] = [
  [-9999, 0.004],
  [-6000, 0.012],
  [-3000, 0.03],
  [1, 0.07],
  [1500, 0.07],
  [1800, 0.085],
  [1900, 0.18],
  [1950, 0.3],
  [2026.94, 0.58],
  [2100, 0.7],
];
const LIFE: [number, number][] = [
  [-9999, 26],
  [1800, 29],
  [1900, 33],
  [1950, 46],
  [2023, 73],
  [2100, 78],
];
const LETTERS: [number, number][] = [
  [-3300, 0],
  [-1000, 0.01],
  [1, 0.04],
  [1500, 0.07],
  [1800, 0.13],
  [1900, 0.22],
  [1950, 0.56],
  [2026.94, 0.87],
];
const INCOME: [number, number][] = [
  [-9999, 560],
  [1, 700],
  [1500, 800],
  [1800, 1150],
  [1900, 2200],
  [1950, 4000],
  [2000, 10500],
  [2026.94, 17500],
];
const NET: [number, number][] = [
  [1990, 0],
  [2000, 0.07],
  [2010, 0.29],
  [2020, 0.6],
  [2026.94, 0.69],
];
const WARMTH: [number, number][] = [
  [1850, 0],
  [1950, 0.25],
  [2000, 0.75],
  [2026.94, 1.4],
];

function curve(points: [number, number][], year: number, proportional = false): number {
  if (year <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (year > points[i][0]) continue;
    const t = (year - points[i - 1][0]) / (points[i][0] - points[i - 1][0]);
    return proportional ? points[i - 1][1] * (points[i][1] / points[i - 1][1]) ** t : points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t;
  }
  return points[points.length - 1][1];
}

/** When each technique is first worked out, before the seed moves it about a little. */
const TECH_YEARS: Record<Technique, number> = {
  farming: -9500,
  herding: -8600,
  pottery: -7200,
  weaving: -6600,
  boats: -6000,
  irrigation: -5600,
  plough: -4600,
  wheel: -3600,
  copper: -4400,
  bronze: -3300,
  writing: -3250,
  masonry: -2800,
  sail: -3050,
  riding: -2900,
  iron: -1250,
  coinage: -640,
  roads: -520,
  mathematics: -420,
  aqueducts: -310,
  paper: 105,
  watermill: -40,
  compass: 1040,
  gunpowder: 880,
  printing: 1440,
  'ocean-navigation': 1482,
  science: 1615,
  banking: 1397,
  steam: 1712,
  factories: 1771,
  railways: 1825,
  telegraph: 1838,
  'germ-theory': 1862,
  electricity: 1879,
  oil: 1859,
  telephone: 1876,
  automobile: 1888,
  flight: 1903,
  radio: 1899,
  fertiliser: 1910,
  antibiotics: 1929,
  television: 1931,
  nuclear: 1944,
  computing: 1946,
  satellites: 1957,
  containers: 1956,
  internet: 1974,
  'mobile-phones': 1984,
  renewables: 2001,
  ai: 2016,
};

const TECH_WORDS: Partial<Record<Technique, string>> = {
  farming: 'People begin to sow the grain they used to gather',
  herding: 'Herds are kept and bred instead of hunted',
  writing: 'Marks pressed in clay become writing',
  wheel: 'The wheel is put under a cart',
  sail: 'A sail is raised over a boat',
  iron: 'Smiths learn to work iron',
  coinage: 'Stamped metal passes as money',
  printing: 'Movable type prints its first pages',
  'ocean-navigation': 'Ships are built to cross open ocean',
  science: 'Experiment is set above authority',
  steam: 'An engine is driven by steam',
  factories: 'Spinning moves from cottages into mills',
  railways: 'The first railway opens',
  electricity: 'Streets are lit by electric light',
  flight: 'A powered machine flies',
  antibiotics: 'A mould is found to cure infection',
  nuclear: 'The atom is split in anger',
  computing: 'A machine is built that follows a stored program',
  internet: 'Computers are joined into one network',
  ai: 'Machines begin to write and reason',
};

interface Site {
  id: number;
  cell: number;
  lon: number;
  lat: number;
  /** 0 is the best place to build a town on Earth, 1 the worst that still gets one. */
  rank: number;
  /** Its share of the world's townsfolk once grown. */
  pull: number;
  camp: boolean;
  founded: number;
  name: string;
  active: boolean;
  ruined: boolean;
  population: number;
  polity: number;
  port: boolean;
  links: number[];
}

interface Polity {
  id: number;
  name: string;
  hue: number;
  government: Government;
  capital: number;
  ruler: string;
  rulerUntil: number;
  founded: number;
  cells: number;
  population: number;
  areaKm2: number;
  overlord: number;
  wars: Map<number, number>;
  neighbours: Set<number>;
  talent: number;
  nextTurn: number;
  empire: boolean;
  freeAt: number;
}

interface Faith {
  info: FaithInfo;
  origins: { lon: number; lat: number; year: number }[];
  /** Kilometres a year. */
  speed: number;
  reachKm: number;
  rank: number;
}

interface Link {
  a: number;
  b: number;
  km: number;
  sea: boolean;
  /** Longitude, latitude pairs; null until a sea route has been found. */
  points: number[] | null;
  weight: number;
  railYear: number;
  far: boolean;
}

export interface WorldSave {
  version: 1;
  seed: string;
  step: number;
  year: number;
  owner: number[];
  polities: (Omit<Polity, 'wars' | 'neighbours'> & { wars: [number, number][] })[];
  sites: [number, boolean, boolean, number, number][];
  events: ChronicleEvent[];
  notables: Notable[];
  nextPolity: number;
  known: string[];
  flags: Record<string, number>;
}

/** A small binary heap over (cost, cell) pairs. */
class Heap {
  private costs: number[] = [];
  private items: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(cost: number, item: number): void {
    let i = this.items.length;
    this.costs.push(cost);
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.costs[parent] <= cost) break;
      this.costs[i] = this.costs[parent];
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.costs[i] = cost;
    this.items[i] = item;
  }
  pop(): [number, number] {
    const top: [number, number] = [this.costs[0], this.items[0]];
    const cost = this.costs.pop()!;
    const item = this.items.pop()!;
    const n = this.items.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= n) break;
        if (child + 1 < n && this.costs[child + 1] < this.costs[child]) child++;
        if (this.costs[child] >= cost) break;
        this.costs[i] = this.costs[child];
        this.items[i] = this.items[child];
        i = child;
      }
      this.costs[i] = cost;
      this.items[i] = item;
    }
    return top;
  }
}

/** Smooth noise in two dimensions, keyed so that each use has its own pattern. */
function noise(x: number, y: number, key: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = roll(key, x0, y0);
  const b = roll(key, x0 + 1, y0);
  const c = roll(key, x0, y0 + 1);
  const d = roll(key, x0 + 1, y0 + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function wrap(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Kilometres between two places; good enough at the scale of a stand-in. */
function km(lonA: number, latA: number, lonB: number, latB: number): number {
  const dx = wrap(lonA - lonB) * Math.cos(((latA + latB) / 2) * RAD);
  return Math.hypot(dx, latA - latB) * 111.3;
}

export function stepYears(year: number): number {
  return year < -4000 ? 5 : year < 1800 ? 1 : 0.25;
}

const GOVERNMENT_WORDS: Record<Government, string> = {
  tribe: 'tribe',
  chiefdom: 'chiefdom',
  'city-state': 'city',
  kingdom: 'kingdom',
  empire: 'empire',
  theocracy: 'temple state',
  republic: 'republic',
  colony: 'colony',
  democracy: 'democracy',
  dictatorship: 'dictatorship',
  'one-party state': 'one-party state',
  federation: 'federation',
};

export class StandinWorld {
  year = START_YEAR;
  step = 0;
  readonly cells: CellLayers;
  readonly events: ChronicleEvent[] = [];
  readonly notables: Notable[] = [];
  routes: Route[] = [];
  /** Counts up whenever the routes change, so that the copy is only made then. */
  routesVersion = 0;
  finishedToday = false;

  private readonly key: number;
  private readonly land: Int32Array;
  private readonly lon: Float32Array;
  private readonly lat: Float32Array;
  private readonly habitable: Float32Array;
  private readonly area: Float32Array;
  /** The year farming reaches each cell. */
  private readonly arrival: Float32Array;
  /** The year industry reaches each cell. */
  private readonly industry: Float32Array;
  private readonly weight: Float32Array;
  private readonly cultureEarly: Uint16Array;
  private readonly cultureLate: Uint16Array;
  private readonly cultureSplit: Float32Array;
  private readonly cultureList: CultureInfo[] = [];
  private readonly faiths: Faith[] = [];
  private readonly ancestral: Uint16Array;
  /** For each cell, up to four changes of faith: the year and the faith that takes over. */
  private readonly faithYear: Float32Array;
  private readonly faithId: Uint8Array;
  private readonly sites: Site[] = [];
  private readonly siteAt = new Map<number, number>();
  private readonly tiles = new Map<number, number[]>();
  private readonly polities = new Map<number, Polity>();
  /** The same states by id, for the loops that ask a hundred thousand times a step. */
  private readonly byId: (Polity | undefined)[] = [];
  private readonly ttl: Uint8Array;
  private readonly techYear = new Map<Technique, number>();
  private readonly known = new Set<Technique>();
  private readonly links: Link[] = [];
  private readonly linked = new Set<number>();
  private readonly origins: { cell: number; year: number; crop: string; told: boolean }[] = [];
  private readonly flags: Record<string, number> = {};
  private readonly ramp = new Float32Array(2048);
  private nextPolity = 1;
  private nextSite = 0;
  private order: number[] = [];
  private plague: { lon: number; lat: number; start: number; name: string } | null = null;
  private nextPlague = -1500;
  private coarse: Uint8Array | null = null;
  private seaCost: Float32Array | undefined;
  private seaBack: Int32Array | undefined;
  private seaStamp: Int32Array | undefined;
  private searches = 0;
  private waters: Int32Array | undefined;
  private pendingSea: Link[] = [];
  private stats: WorldStats;
  private linksDirty = true;

  constructor(
    private readonly earth: Earth,
    readonly seed: string,
  ) {
    this.key = hashString(seed);
    this.cells = {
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
    this.ttl = new Uint8Array(CELLS);
    this.lon = new Float32Array(CELLS);
    this.lat = new Float32Array(CELLS);
    this.habitable = new Float32Array(CELLS);
    this.area = new Float32Array(CELLS);
    const land: number[] = [];
    const scale = [0, 0, 0, 0.14, 0.34, 1, 1, 1, 0.75, 0.1, 0.85, 0.6, 0.3];
    for (let c = 0; c < CELLS; c++) {
      this.lon[c] = cellLon(c);
      this.lat[c] = cellLat(c);
      this.area[c] = c % WIDTH === 0 ? cellAreaKm2(c) : this.area[c - 1];
      if (!(earth.flags[c] & Flag.Land) || earth.biome[c] === Biome.Ice) continue;
      land.push(c);
      const river = earth.river[c] > 0 ? 0.25 + earth.river[c] * 0.1 : 0;
      this.habitable[c] = Math.max(0.01, Math.min(1, (earth.fertility[c] / 255) * 0.85 + river) * Math.max(scale[earth.biome[c]], river > 0 ? 0.7 : 0));
      this.cells.forest[c] = WOODED[earth.biome[c]] * 255;
    }
    this.land = Int32Array.from(land);
    for (let i = 0; i < this.ramp.length; i++) this.ramp[i] = 1 - Math.exp(-(i * 8) / 1400);
    for (const t of TECHNIQUES) {
      const base = TECH_YEARS[t];
      // The seed moves each discovery by up to a twelfth of its distance from today.
      this.techYear.set(t, t === 'farming' ? base : base + (roll(this.key, hashString(t)) - 0.5) * (TODAY - base) * 0.16);
    }
    this.arrival = this.spreadFarming();
    this.industry = new Float32Array(CELLS);
    this.weight = new Float32Array(CELLS);
    this.cultureEarly = new Uint16Array(CELLS);
    this.cultureLate = new Uint16Array(CELLS);
    this.cultureSplit = new Float32Array(1024);
    this.ancestral = new Uint16Array(1024);
    this.faithYear = new Float32Array(CELLS * 4).fill(Infinity);
    this.faithId = new Uint8Array(CELLS * 4);
    this.makeCultures();
    this.makeSites();
    this.makeIndustry();
    this.makeFaiths();
    this.stats = this.measure();
    this.refreshPeople();
    this.refreshLand();
    this.refreshFaith(0, 1);
    // Counted once here, so that the first picture of the world already says how many people there are.
    this.census();
  }

  // ---------------------------------------------------------------- setup

  /** Farming begins where its wild crops grow and walks outward, slowly over bad ground. */
  private spreadFarming(): Float32Array {
    const earth = this.earth;
    const startYears = [-9500, -8300, -7800, -6400, -6000, -5000, -5400, -4300];
    CROPS.forEach((crop, bit) => {
      let best = -1;
      let bestScore = 0;
      for (const c of this.land) {
        if (!(earth.crops[c] & (1 << bit)) || !(earth.flags[c] & Flag.Peopled)) continue;
        const score = this.habitable[c] * (0.4 + roll(this.key, c, 31));
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best < 0) return;
      if (this.origins.some((o) => km(this.lon[o.cell], this.lat[o.cell], this.lon[best], this.lat[best]) < 1800)) return;
      this.origins.push({ cell: best, year: bit === 0 ? startYears[0] : startYears[bit] + (roll(this.key, bit, 32) - 0.5) * 900, crop, told: false });
    });
    const arrival = new Float32Array(CELLS).fill(Infinity);
    const nearLand = new Uint8Array(CELLS);
    for (const c of this.land) {
      const x = c % WIDTH;
      const y = (c / WIDTH) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) nearLand[Math.max(0, cellIndex(x + dx, y + dy))] = 1;
    }
    const heap = new Heap();
    for (const o of this.origins) {
      arrival[o.cell] = o.year;
      heap.push(o.year, o.cell);
    }
    while (heap.size > 0) {
      const [at, c] = heap.pop();
      if (at > arrival[c] || at > 1700) continue;
      const x = c % WIDTH;
      const y = (c / WIDTH) | 0;
      for (let k = 0; k < 8; k++) {
        const n = cellIndex(x + AROUND[k][0], y + AROUND[k][1]);
        if (n < 0) continue;
        const h = this.habitable[n];
        // About a kilometre a year over good land; coasting is slow and open sea slower still.
        const cost = (h > 0 ? 26 / Math.sqrt(Math.max(0.03, h)) : nearLand[n] ? 110 : 320) * (k < 4 ? 1 : 1.414);
        if (at + cost < arrival[n]) {
          arrival[n] = at + cost;
          heap.push(at + cost, n);
        }
      }
    }
    // Whatever farming never walked to is planted by settlers from across the sea.
    for (const c of this.land) if (!(arrival[c] < 1500)) arrival[c] = 1500 + roll(this.key, c >> 6, 33) * 320;
    return arrival;
  }

  private makeCultures(): void {
    const rng = new Rng(`${this.seed}:cultures`);
    const seeds: { lon: number; lat: number; mass: number }[] = [];
    const tries = rng.shuffle(Array.from({ length: 6000 }, (_, i) => this.land[Math.floor(((i + 0.5) / 6000) * this.land.length)]));
    for (const c of tries) {
      if (seeds.length >= 46) break;
      if (this.habitable[c] < 0.08) continue;
      if (seeds.some((s) => km(s.lon, s.lat, this.lon[c], this.lat[c]) < 1900)) continue;
      seeds.push({ lon: this.lon[c], lat: this.lat[c], mass: this.earth.landmass[c] });
    }
    const nearest = (list: { lon: number; lat: number; mass: number }[], c: number, key: number): number => {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const dx = wrap(s.lon - this.lon[c]) * Math.cos(this.lat[c] * RAD);
        const dy = s.lat - this.lat[c];
        let d = (dx * dx + dy * dy) * (0.6 + 0.8 * noise(this.lon[c] / 9 + i * 3.1, this.lat[c] / 9, key));
        if (s.mass !== this.earth.landmass[c]) d *= 4;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };
    seeds.forEach((_, i) => this.cultureList.push(createCulture(rng, i + 1, rng.int(360), START_YEAR)));
    const members: number[][] = seeds.map(() => []);
    for (const c of this.land) {
      const i = nearest(seeds, c, this.key ^ 0x51);
      this.cultureEarly[c] = i + 1;
      members[i].push(c);
    }
    // Each people later splits into daughters with drifted sounds.
    seeds.forEach((_, i) => {
      const cells = members[i];
      const count = cells.length > 9000 ? 4 : cells.length > 3000 ? 3 : cells.length > 600 ? 2 : 1;
      const born = -3600 + rng.int(4800);
      this.cultureSplit[i + 1] = count > 1 ? born : Infinity;
      if (count === 1) {
        for (const c of cells) this.cultureLate[c] = i + 1;
        return;
      }
      const subs = Array.from({ length: count }, () => {
        const c = cells[rng.int(cells.length)];
        return { lon: this.lon[c], lat: this.lat[c], mass: this.earth.landmass[c] };
      });
      const ids = subs.map(() => {
        const child = driftCulture(rng, this.cultureList[i], this.cultureList.length + 1, born);
        this.cultureList.push(child);
        return child.id;
      });
      for (const c of cells) this.cultureLate[c] = ids[nearest(subs, c, this.key ^ (0x77 + i))];
    });
  }

  private cultureOf(cell: number): CultureInfo {
    const early = this.cultureEarly[cell] || 1;
    return this.cultureList[(this.year >= this.cultureSplit[early] ? this.cultureLate[cell] || early : early) - 1];
  }

  /** Picks where towns will one day stand, best places first, never two side by side. */
  private makeSites(): void {
    const earth = this.earth;
    const scored: [number, number][] = [];
    for (const c of this.land) {
      const coast = earth.flags[c] & Flag.Coast ? 0.45 : 0;
      const s = this.habitable[c] * (1 + earth.river[c] * 0.3 + coast) * (0.55 + 0.9 * roll(this.key, c, 41));
      if (s > 0.05) scored.push([s, c]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    const taken = new Uint8Array(CELLS);
    const rng = new Rng(`${this.seed}:sites`);
    const total = 3600;
    for (const [, c] of scored) {
      if (this.sites.length >= total) break;
      if (taken[c]) continue;
      const x = c % WIDTH;
      const y = (c / WIDTH) | 0;
      const gap = this.sites.length < 900 ? 3 : 2;
      for (let dy = -gap; dy <= gap; dy++) for (let dx = -gap; dx <= gap; dx++) taken[Math.max(0, cellIndex(x + dx, y + dy))] = 1;
      const rank = this.sites.length / total;
      const peopled = (earth.flags[c] & Flag.Peopled) !== 0;
      const patience = Math.min(1, Math.max(0.05, (1900 - this.arrival[c]) / 7000));
      const village = this.arrival[c] + 150 + (rank * 2600 + rng.next() * 700) * patience;
      const camp = peopled && rng.chance(0.14);
      const g = Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
      this.sites.push({
        id: this.sites.length + 1,
        cell: c,
        lon: this.lon[c],
        lat: this.lat[c],
        rank,
        pull: Math.exp(g * 0.95) * (1.6 - rank),
        camp,
        founded: camp ? START_YEAR : Math.min(village, 1960),
        name: '',
        active: false,
        ruined: false,
        population: 0,
        polity: 0,
        port: (earth.flags[c] & Flag.Coast) !== 0,
        links: [],
      });
    }
    this.order = this.sites.map((_, i) => i).sort((a, b) => this.sites[a].founded - this.sites[b].founded);
    this.sites.forEach((s, i) => {
      this.siteAt.set(s.cell, i);
      const tile = Math.floor((s.lon + 180) / 6) + 100 * Math.floor((s.lat + 90) / 6);
      const list = this.tiles.get(tile);
      if (list) list.push(i);
      else this.tiles.set(tile, [i]);
    });
  }

  /** Industry starts in one coal town and spreads; far places wait a century and more. */
  private makeIndustry(): void {
    const coal = 1 << 6;
    let home = this.sites[0];
    let best = -1;
    for (const s of this.sites.slice(0, 400)) {
      const x = s.cell % WIDTH;
      const y = (s.cell / WIDTH) | 0;
      let near = false;
      for (let dy = -3; dy <= 3 && !near; dy++) for (let dx = -3; dx <= 3; dx++) if (this.earth.resources[Math.max(0, cellIndex(x + dx, y + dy))] & coal) near = true;
      const score = (near ? 1 : 0.2) * roll(this.key, s.id, 51) * (this.arrival[s.cell] < -2000 ? 1 : 0.5);
      if (score > best) {
        best = score;
        home = s;
      }
    }
    this.flags.industryHome = home.id - 1;
    const start = this.techYear.get('factories')!;
    for (const c of this.land) {
      const d = km(home.lon, home.lat, this.lon[c], this.lat[c]);
      this.industry[c] = start + d / 55 + noise(this.lon[c] / 14, this.lat[c] / 14, this.key ^ 0x99) * 150 + (this.earth.landmass[c] === this.earth.landmass[home.cell] ? 0 : 40);
    }
  }

  private makeFaiths(): void {
    const rng = new Rng(`${this.seed}:faiths`);
    const add = (kind: FaithKind, year: number, site: Site | null, speed: number, reachKm: number, rank: number): Faith => {
      const culture = site ? this.cultureList[(this.cultureEarly[site.cell] || 1) - 1] : this.cultureList[rng.int(this.cultureList.length)];
      const deity = deityName(rng, culture);
      const founder = kind === 'ancestral' ? '' : personName(rng, culture, rng.chance(0.2));
      const names: Record<FaithKind, string[]> = {
        ancestral: [`the old ways of the ${culture.name}`, `the ${culture.name} spirits`],
        temple: [`the temples of ${deity}`, `the cult of ${deity}`],
        prophetic: [`the word of ${founder}`, `the way of ${deity}`, `the ${deity} covenant`],
        philosophical: [`the school of ${founder}`, `the teaching of ${founder}`],
        secular: ['no creed'],
      };
      const f: Faith = {
        info: { id: this.faiths.length + 1, name: rng.pick(names[kind]), hue: rng.int(360), kind, founded: year, founder, deity: kind === 'secular' || kind === 'philosophical' ? '' : deity, followers: 0 },
        origins: site ? [{ lon: site.lon, lat: site.lat, year }] : [],
        speed,
        reachKm,
        rank,
      };
      this.faiths.push(f);
      return f;
    };
    // Old ways, shared by a few neighbouring peoples each.
    const groups = 16;
    for (let g = 0; g < groups; g++) add('ancestral', START_YEAR, null, 0, 0, 0);
    this.cultureList.forEach((c) => {
      if (c.parent === 0) this.ancestral[c.id] = 1 + (c.id % groups);
    });
    const early = this.order.map((i) => this.sites[i]).filter((s) => !s.camp);
    const pickSite = (from: number, to: number): Site => early[Math.min(early.length - 1, from + rng.int(to - from))];
    for (let i = 0; i < 9; i++) add('temple', -3300 + rng.int(2600), pickSite(0, 500), 1.4, 700 + rng.int(1100), 1);
    for (let i = 0; i < 2; i++) add('philosophical', -600 + rng.int(700), pickSite(0, 900), 3, 2200 + rng.int(1500), 2);
    for (let i = 0; i < 6; i++) {
      const f = add('prophetic', -700 + rng.int(1700), pickSite(0, 1400), 5.5, 3200 + rng.int(4200), 3);
      // Later it is carried across the sea, to a harbour on another land.
      const home = this.earth.landmass[cellIndex(Math.floor((f.origins[0].lon + 180) * 4), Math.floor((90 - f.origins[0].lat) * 4))];
      const abroad = this.sites.filter((s) => s.port && this.earth.landmass[s.cell] !== home);
      for (let k = 0; k < 2 && abroad.length > 0; k++) {
        const s = abroad[rng.int(abroad.length)];
        f.origins.push({ lon: s.lon, lat: s.lat, year: 1500 + rng.int(330) });
      }
    }
    add('secular', 1790, null, 0, 0, 4);
    // When each faith reaches each cell never changes, so it is worked out once.
    const spreading = this.faiths.filter((f) => f.rank > 0 && f.rank < 4);
    const reached: [number, number, number][] = [];
    for (const c of this.land) {
      reached.length = 0;
      for (const f of spreading) {
        const patch = noise(this.lon[c] / 6 + f.info.id * 7.7, this.lat[c] / 6, this.key ^ 0x33);
        if (patch < 0.22) continue;
        let when = Infinity;
        for (const o of f.origins) {
          const d = km(o.lon, o.lat, this.lon[c], this.lat[c]);
          if (d <= f.reachKm * (0.6 + 0.8 * patch)) when = Math.min(when, o.year + d / f.speed);
        }
        if (when < 2100) reached.push([when, f.rank, f.info.id]);
      }
      // In order of arrival; a newcomer only takes over from a faith of the same or lower standing.
      reached.sort((a, b) => a[0] - b[0]);
      let standing = 0;
      let slot = 0;
      for (const [when, rank, id] of reached) {
        if (rank < standing || slot >= 4) continue;
        standing = rank;
        this.faithYear[c * 4 + slot] = when;
        this.faithId[c * 4 + slot] = id;
        slot++;
      }
    }
  }

  // ---------------------------------------------------------------- the moving parts

  private event(kind: EventKind, importance: 1 | 2 | 3, text: string, cell = -1): void {
    this.events.push({ id: this.events.length + 1, year: this.year, kind, text, cell, importance });
  }

  private notable(role: NotableRole, cell: number, polity: number, deed: string, name?: string): Notable {
    const culture = this.cultureOf(cell);
    const id = this.notables.length + 1;
    const rng = new Rng(mix(this.key, id, 61));
    const female = rng.chance(role === 'ruler' || role === 'general' ? 0.12 : 0.3);
    const span = 38 + rng.int(40);
    const age = 24 + rng.int(20);
    const n: Notable = { id, name: name ?? personName(rng, culture, female), female, role, born: Math.floor(this.year - age), died: -1, cell, polity, deed };
    this.flags[`death${id}`] = Math.floor(this.year - age + span);
    this.notables.push(n);
    return n;
  }

  private refreshPeople(): void {
    const year = this.year;
    const people = curve(PEOPLE, year, true) * 1e6 * (0.94 + 0.12 * roll(this.key, 71));
    const townShare = curve(TOWNSFOLK, year);
    const intensity = 0.25 + 0.75 * Math.min(1, Math.max(0, (year + 6000) / 7900));
    const { weight, land, arrival, industry, habitable, ramp, area } = this;
    const flags = this.earth.flags;
    let sum = 0;
    const plague = this.plague;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const age = year - arrival[c];
      const h = habitable[c];
      let w: number;
      if (age < 0) {
        // Foragers: thin everywhere people have reached, nobody yet on the far islands.
        w = flags[c] & Flag.Peopled || age > -300 ? h * 0.012 + 0.0015 : 0.0;
      } else {
        w = h * (0.02 + ramp[Math.min(2047, (age / 8) | 0)] * intensity);
        const since = year - industry[c];
        if (since > 0) w *= 1 + Math.min(2.2, since / 90);
      }
      w *= area[c];
      weight[c] = w;
      sum += w;
    }
    const rural = (people * (1 - townShare)) / sum;
    const population = this.cells.population;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      population[c] = weight[c] * rural;
    }
    // Towns share out the world's townsfolk by how good their place is and how long they have stood.
    let pull = 0;
    for (const s of this.sites) {
      if (!s.active || s.ruined) continue;
      const grown = 1 - Math.exp(-(year - s.founded) / 500);
      const capital = s.polity && this.polities.get(s.polity)?.capital === s.id - 1 ? 2.6 : 1;
      s.population = s.pull * grown * capital * (s.camp && year < this.arrival[s.cell] + 200 ? 0.05 : 1) * (year - this.industry[s.cell] > 0 ? 1.8 : 1);
      pull += s.population;
    }
    const each = pull > 0 ? (people * townShare) / pull : 0;
    const floor = year < -6000 ? 40 : 120;
    const density = year < 1800 ? 16000 : year < 1950 ? 16000 - ((year - 1800) / 150) * 9000 : Math.max(3600, 7000 - ((year - 1950) / 76) * 3400);
    this.cells.urban.fill(0);
    for (const s of this.sites) {
      if (!s.active) continue;
      if (s.ruined) {
        s.population = 0;
        continue;
      }
      // The greatest cities stop growing in step with the rest: nobody lives in a town of 200 million.
      const share = s.population * each;
      s.population = Math.round(Math.max(floor * (0.5 + roll(this.key, s.id, 72)), share / (1 + share / 4.2e7)));
      if (s.camp && year < this.arrival[s.cell] + 200) s.population = Math.min(s.population, Math.round(40 + 140 * roll(this.key, s.id, 73)));
      if (plague) {
        const d = km(plague.lon, plague.lat, s.lon, s.lat);
        const reached = (year - plague.start) * 420;
        if (d < reached) s.population = Math.round(s.population * (0.62 + 0.3 * Math.min(1, (reached - d) / 4000)));
      }
      population[s.cell] += s.population;
      const built = s.population / density / this.area[s.cell];
      this.cells.urban[s.cell] = Math.min(255, built * 255);
      if (built > 0.5) {
        // A great city spills into the cells around it.
        const x = s.cell % WIDTH;
        const y = (s.cell / WIDTH) | 0;
        for (const [dx, dy] of AROUND) {
          const n = cellIndex(x + dx, y + dy);
          if (n >= 0 && this.habitable[n] > 0) this.cells.urban[n] = Math.max(this.cells.urban[n], Math.min(255, (built - 0.4) * 110));
        }
      }
    }
  }

  /** Land use, wealth and light for a slice of the land; they change slowly. */
  private refreshLand(part = 0, parts = 1): void {
    const year = this.year;
    // Everything the loop touches is held in a local: this runs over a quarter of a million cells.
    const { farmed, forest, light, wealth, population, culture, urban } = this.cells;
    const { arrival, industry, habitable, ramp, area, cultureEarly, cultureLate, cultureSplit, land } = this;
    const biome = this.earth.biome;
    const logIncome = Math.log10(curve(INCOME, year, true));
    // After 1800 the world pulls apart: the same lead buys more, the laggards fall behind.
    const gap = year > 1800 ? Math.min(1, (year - 1800) / 150) * 0.75 : 0.0;
    const effort = (0.55 + 0.45 * Math.min(1, (year + 4000) / 5900)) * 1.15;
    const lit = year > 1870;
    for (let i = part; i < land.length; i += parts) {
      const c = land[i];
      const age = year - arrival[c];
      const people = population[c];
      const since = year - industry[c];
      const worked = age < 0 ? 0.0 : Math.min(1, habitable[c] * ramp[Math.min(2047, (age / 10) | 0)] * effort);
      farmed[c] = worked * 235;
      forest[c] = WOODED[biome[c]] * 255 * (1 - Math.min(0.92, worked * 0.95 + (since > 0 ? Math.min(0.2, since / 900) : 0.0)));
      // Rich where industry came early, and richer in towns. Worked in logarithms: no exp per cell.
      const lead = since > 0 ? Math.min(2.6, since / 70) : -0.35 + Math.min(0.35, Math.max(0, age) / 9000);
      const log = logIncome + (lead * 0.62 - gap) * 0.4343 + (urban[c] > 20 ? 0.13 : 0.0);
      wealth[c] = people > 0 ? Math.min(255, Math.max(0, ((log - 2) / 3) * 255)) : 0;
      const early = cultureEarly[c];
      culture[c] = people > 0 ? (year >= cultureSplit[early] ? cultureLate[c] : early) : 0;
    }
    if (!lit) return;
    for (let i = part; i < land.length; i += parts) {
      const c = land[i];
      // Lamps follow industry, and from the 1950s they reach places that industry has not.
      const power = Math.max((year - industry[c] - 70) / 60, Math.min(0.75, (year - 1955) / 70));
      if (power <= 0) {
        light[c] = 0;
        continue;
      }
      // Brightness rises steeply with how crowded the cell is: farming country is nearly dark
      // from above, and towns carry most of the light.
      const t = Math.min(1, Math.log2(population[c] / area[c] + 1) / 10.3);
      light[c] = Math.min(255, Math.min(1, power) * (t * t * t * 235 + urban[c] * 1.1));
    }
  }

  /** Works out who believes what in a slice of the land. */
  private refreshFaith(part: number, parts: number): void {
    const year = this.year;
    const secular = this.faiths[this.faiths.length - 1].info.id;
    const doubt = year > 1790 ? Math.min(0.3, (year - 1790) / 700) : 0;
    const faith = this.cells.faith;
    const land = this.land;
    for (let i = part; i < land.length; i += parts) {
      const c = land[i];
      if (this.cells.population[c] <= 0) {
        faith[c] = 0;
        continue;
      }
      let best = this.ancestral[this.cultureEarly[c]] || 1;
      for (let k = c * 4; k < c * 4 + 4 && this.faithYear[k] <= year; k++) best = this.faithId[k];
      if (doubt > 0 && this.cells.wealth[c] > 150 && roll(this.key, c >> 1, 44) < doubt * 1.4) best = secular;
      faith[c] = best;
    }
  }

  private found(index: number): void {
    const s = this.sites[index];
    s.active = true;
    s.name = placeName(new Rng(mix(this.key, s.id, 81)), this.cultureOf(s.cell));
    this.linksDirty = true;
    const count = (this.flags.towns = (this.flags.towns ?? 0) + 1);
    if (!s.camp && count % 9 === 0) this.event('city', 1, `${s.name} is founded${this.earth.riverName[s.cell] ? ` on the ${this.earth.features[this.earth.riverName[s.cell]].name}` : ''}.`, s.cell);
    // Join it to its neighbours.
    const near: [number, number][] = [];
    const tx = Math.floor((s.lon + 180) / 6);
    const ty = Math.floor((s.lat + 90) / 6);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of this.tiles.get(((tx + dx + 60) % 60) + 100 * (ty + dy)) ?? []) {
          const o = this.sites[j];
          if (j === index || !o.active) continue;
          const d = km(s.lon, s.lat, o.lon, o.lat);
          if (d < 620) near.push([d, j]);
        }
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [d, j] of near.slice(0, 3)) this.link(index, j, d, false);
  }

  private link(a: number, b: number, d: number, far: boolean): void {
    const pair = Math.min(a, b) * 8192 + Math.max(a, b);
    if (this.linked.has(pair)) return;
    const A = this.sites[a];
    const B = this.sites[b];
    // Walk the straight line; a way that is mostly water is a sea way, if both ends have a harbour.
    let wet = 0;
    const samples = Math.max(4, Math.ceil(d / 25));
    const dLon = wrap(B.lon - A.lon);
    for (let k = 1; k < samples; k++) {
      const t = k / samples;
      const x = Math.floor((wrap(A.lon + dLon * t) + 180) * 4);
      const y = Math.min(HEIGHT - 1, Math.floor((90 - (A.lat + (B.lat - A.lat) * t)) * 4));
      if (!(this.earth.flags[y * WIDTH + (x % WIDTH)] & Flag.Land)) wet++;
    }
    const sea = far || wet > samples * 0.12;
    if (sea && !(A.port && B.port)) return;
    this.linked.add(pair);
    const railBase = this.techYear.get('railways')!;
    const l: Link = { a, b, km: d, sea, points: null, weight: 0.1, railYear: railBase + Math.max(0, this.industry[A.cell] - railBase + 60) * 0.7 + (A.rank + B.rank) * 55, far };
    if (sea) {
      this.pendingSea.push(l);
    } else {
      // A slight bend, so that roads do not look ruled.
      const mx = A.lon + dLon / 2 + (roll(pair, 91) - 0.5) * 0.18 * Math.abs(B.lat - A.lat);
      const my = (A.lat + B.lat) / 2 + (roll(pair, 92) - 0.5) * 0.18 * Math.abs(dLon);
      l.points = [A.lon, A.lat, (A.lon + mx) / 2 + (roll(pair, 93) - 0.5) * 0.05, (A.lat + my) / 2, mx, my, (mx + A.lon + dLon) / 2, (my + B.lat) / 2 + (roll(pair, 94) - 0.5) * 0.05, A.lon + dLon, B.lat];
    }
    A.links.push(this.links.length);
    B.links.push(this.links.length);
    this.links.push(l);
    this.linksDirty = true;
  }

  /** A way across water between two harbours, found on a grid of half degrees. */
  private seaWay(l: Link): number[] | null {
    const W = 720;
    const H = 360;
    if (!this.coarse) {
      this.coarse = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let water = 0;
          for (let k = 0; k < 4; k++) if (!(this.earth.flags[(y * 2 + (k >> 1)) * WIDTH + x * 2 + (k & 1)] & Flag.Land)) water++;
          this.coarse[y * W + x] = water > 0 && Math.abs(90 - (y + 0.5) / 2) < 78 ? 1 : 0;
        }
      }
    }
    const coarse = this.coarse;
    const node = (s: Site): number => {
      const x = Math.floor((s.lon + 180) * 2);
      const y = Math.floor((90 - s.lat) * 2);
      for (let r = 0; r < 3; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const n = Math.min(H - 1, Math.max(0, y + dy)) * W + ((x + dx + W) % W);
            if (coarse[n]) return n;
          }
        }
      }
      return -1;
    };
    const from = node(this.sites[l.a]);
    const to = node(this.sites[l.b]);
    if (from < 0 || to < 0) return null;
    // Number the connected waters once, so that a harbour on a closed sea is not searched for in vain.
    if (!this.waters) {
      this.waters = new Int32Array(W * H);
      let next = 0;
      for (let start = 0; start < W * H; start++) {
        if (!coarse[start] || this.waters[start]) continue;
        next++;
        const stack = [start];
        this.waters[start] = next;
        while (stack.length > 0) {
          const c = stack.pop()!;
          const x = c % W;
          const y = (c / W) | 0;
          for (let k = 0; k < 8; k++) {
            const ny = y + AROUND[k][1];
            if (ny < 0 || ny >= H) continue;
            const n = ny * W + ((x + AROUND[k][0] + W) % W);
            if (coarse[n] && !this.waters[n]) {
              this.waters[n] = next;
              stack.push(n);
            }
          }
        }
      }
    }
    if (this.waters[from] !== this.waters[to]) return null;
    const tx = to % W;
    const ty = (to / W) | 0;
    // Typed arrays stamped with the search number: no clearing between searches.
    const cost = (this.seaCost ??= new Float32Array(W * H));
    const back = (this.seaBack ??= new Int32Array(W * H));
    const stamp = (this.seaStamp ??= new Int32Array(W * H));
    const search = ++this.searches;
    cost[from] = 0;
    stamp[from] = search;
    const heap = new Heap();
    heap.push(0, from);
    let visited = 0;
    let found = false;
    while (heap.size > 0 && visited++ < 90000) {
      const [, c] = heap.pop();
      if (c === to) {
        found = true;
        break;
      }
      const x = c % W;
      const y = (c / W) | 0;
      const g = cost[c];
      for (let k = 0; k < 8; k++) {
        const ny = y + AROUND[k][1];
        if (ny < 0 || ny >= H) continue;
        const n = ny * W + ((x + AROUND[k][0] + W) % W);
        if (!coarse[n]) continue;
        const stretch = Math.max(0.25, Math.cos((90 - (ny + 0.5) / 2) * RAD));
        const stepCost = k < 4 ? (AROUND[k][0] !== 0 ? stretch : 1) : Math.hypot(stretch, 1);
        const next = g + stepCost;
        if (stamp[n] === search && next >= cost[n]) continue;
        stamp[n] = search;
        cost[n] = next;
        back[n] = c;
        let dx = Math.abs((n % W) - tx);
        if (dx > W / 2) dx = W - dx;
        heap.push(next + Math.hypot(dx * stretch * 0.9, ny - ty) * 1.05, n);
      }
    }
    if (!found) return null;
    const nodes: number[] = [];
    for (let c = to; c !== from; c = back[c]) nodes.push(c);
    nodes.push(from);
    nodes.reverse();
    const A = this.sites[l.a];
    const B = this.sites[l.b];
    let raw: number[] = [A.lon, A.lat];
    for (let i = 1; i < nodes.length - 1; i += 2) raw.push(-180 + ((nodes[i] % W) + 0.5) / 2, 90 - (((nodes[i] / W) | 0) + 0.5) / 2);
    raw.push(B.lon, B.lat);
    // Make the longitudes continuous, then round the corners twice.
    for (let i = 2; i < raw.length; i += 2) raw[i] = raw[i - 2] + wrap(raw[i] - raw[i - 2]);
    for (let pass = 0; pass < 2; pass++) {
      const smooth = [raw[0], raw[1]];
      for (let i = 0; i + 3 < raw.length; i += 2) {
        smooth.push(raw[i] * 0.75 + raw[i + 2] * 0.25, raw[i + 1] * 0.75 + raw[i + 3] * 0.25, raw[i] * 0.25 + raw[i + 2] * 0.75, raw[i + 1] * 0.25 + raw[i + 3] * 0.75);
      }
      smooth.push(raw[raw.length - 2], raw[raw.length - 1]);
      raw = smooth;
    }
    return raw;
  }

  private rebuildRoutes(): void {
    const year = this.year;
    const sail = this.known.has('sail');
    const ocean = this.known.has('ocean-navigation');
    const roads = this.known.has('roads');
    const routes: Route[] = [];
    for (const l of this.links) {
      if (!l.points) continue;
      const A = this.sites[l.a];
      const B = this.sites[l.b];
      if (A.ruined || B.ruined) continue;
      const weight = Math.min(1, Math.max(0.05, (Math.log10(Math.max(100, A.population) * Math.max(100, B.population)) - 5) / 8));
      l.weight = weight;
      if (l.sea) {
        if (!sail || (l.far && !ocean)) continue;
        routes.push({ kind: 'sea', points: l.points, weight: l.far ? Math.min(1, weight + 0.25) : weight });
        continue;
      }
      const paved = (roads && A.polity !== 0 && A.polity === B.polity && weight > 0.25) || year > 1750 + (1 - weight) * 180;
      const kind: RouteKind = paved ? 'road' : 'track';
      routes.push({ kind, points: l.points, weight });
      if (year >= l.railYear && weight > 0.22) routes.push({ kind: 'rail', points: l.points.map((v, i) => v + (i % 2 ? 0.035 : 0.02)), weight });
    }
    if (this.known.has('flight')) {
      const since = year - this.techYear.get('flight')!;
      const hubs = this.sites
        .filter((s) => s.active && !s.ruined && s.population > 150000)
        .sort((a, b) => b.population - a.population)
        .slice(0, Math.min(190, Math.floor(since * 1.6)));
      const top = hubs[0]?.population ?? 1;
      hubs.forEach((h, i) => {
        const others = hubs
          .filter((o) => o !== h)
          .map((o) => [km(h.lon, h.lat, o.lon, o.lat), o] as [number, Site])
          .sort((a, b) => a[0] - b[0]);
        const picks = [...others.slice(0, 2).map((o) => o[1]), ...(i < 60 ? [hubs[mix(h.id, 3) % Math.min(24, hubs.length)], hubs[mix(h.id, 4) % Math.min(60, hubs.length)]] : [])];
        for (const o of picks) {
          if (o === h || o.id < h.id === i % 2 > 0) continue;
          routes.push({ kind: 'air', points: [h.lon, h.lat, o.lon, o.lat], weight: Math.min(1, 0.15 + (0.85 * Math.sqrt(h.population * o.population)) / top) });
        }
      });
    }
    this.routes = routes;
    this.routesVersion++;
    this.linksDirty = false;
  }

  /** Long sea lanes between the great harbours of different lands, once ships can cross oceans. */
  private openOceans(): void {
    const ports = this.sites
      .filter((s) => s.active && !s.ruined && s.port)
      .sort((a, b) => b.population - a.population)
      .slice(0, 70);
    ports.forEach((p, i) => {
      for (let k = 0; k < 2; k++) {
        const o = ports[mix(p.id, k, 97) % Math.min(ports.length, 20 + i)];
        if (o === p) continue;
        const d = km(p.lon, p.lat, o.lon, o.lat);
        if (d > 2200) this.link(p.id - 1, o.id - 1, d, true);
      }
    });
  }

  private newPolity(site: Site, government: Government, overlord = 0, hue?: number): Polity {
    const rng = new Rng(mix(this.key, this.nextPolity, 101));
    const culture = this.cultureOf(site.cell);
    const kinds: Record<string, string[]> = {
      'city-state': [site.name, `${site.name}`],
      colony: [`New ${placeName(rng, culture)}`, `${site.name} Colony`],
    };
    const id = this.nextPolity++;
    const p: Polity = {
      id,
      name: rng.pick(kinds[government] ?? [placeName(rng, culture), site.name]),
      hue: hue ?? rng.int(360),
      government,
      capital: site.id - 1,
      ruler: personName(rng, culture, rng.chance(0.12)),
      rulerUntil: this.year + 8 + rng.int(30),
      founded: this.year,
      cells: 0,
      population: 0,
      areaKm2: 0,
      overlord,
      wars: new Map(),
      neighbours: new Set(),
      talent: 0.6 + rng.next(),
      nextTurn: this.year + 3 + rng.int(12),
      empire: false,
      freeAt: government === 'colony' ? Math.max(this.year + 60, 1770 + rng.int(190)) : Infinity,
    };
    this.polities.set(id, p);
    this.byId[id] = p;
    site.polity = id;
    const owner = this.cells.polity;
    const x = site.cell % WIDTH;
    const y = (site.cell / WIDTH) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const n = cellIndex(x + dx, y + dy);
        if (n >= 0 && this.habitable[n] > 0 && owner[n] === 0) owner[n] = id;
      }
    }
    return p;
  }

  private reach(p: Polity): number {
    const y = this.year;
    const base = y < -3000 ? 140 : y < -1000 ? 380 : y < 1 ? 950 : y < 1500 ? 1500 : y < 1800 ? 2600 : y < 1900 ? 4800 : 9000;
    return base * (0.6 + p.talent * 0.5) * (p.government === 'city-state' ? 0.5 : 1);
  }

  private strength(p: Polity): number {
    return Math.sqrt(p.population + 500) * p.talent;
  }

  /** Borders move: states spread into empty land and push each other back in war. */
  private moveBorders(part: number, parts: number): void {
    const owner = this.cells.polity;
    const land = this.land;
    const year = this.year;
    const strife = this.cells.strife;
    const thin = year < 1500 ? 0.4 : year < 1850 ? 0.05 : 0;
    for (let i = part; i < land.length; i += parts) {
      const c = land[i];
      if (this.ttl[c] > 0 && --this.ttl[c] === 0) strife[c] = 0;
      const a = owner[c];
      if (a === 0) continue;
      const A = this.byId[a];
      if (!A) {
        owner[c] = 0;
        continue;
      }
      const k = mix(c, this.step, 111) & 7;
      const n = cellIndex((c % WIDTH) + AROUND[k][0], ((c / WIDTH) | 0) + AROUND[k][1]);
      if (n < 0 || this.habitable[n] <= 0) continue;
      const b = owner[n];
      if (b === a) continue;
      const chance = roll(c, this.step, 112);
      if (b === 0) {
        if (chance > 0.4) continue;
        // Empty land that a state already lies round is taken in whatever it holds, so that
        // borders close up into shapes instead of leaving a pocket in every wood and marsh.
        let around = 0;
        const nx = n % WIDTH;
        const ny = (n / WIDTH) | 0;
        for (let j = 0; j < 8; j++) {
          const m = cellIndex(nx + AROUND[j][0], ny + AROUND[j][1]);
          if (m >= 0 && owner[m] === a) around++;
        }
        if (around < 4) {
          if (this.cells.population[n] / this.area[n] < thin) continue;
          const capital = this.sites[A.capital];
          if (km(capital.lon, capital.lat, this.lon[n], this.lat[n]) > this.reach(A)) continue;
        }
        owner[n] = a;
        continue;
      }
      A.neighbours.add(b);
      if (!A.wars.has(b)) continue;
      const B = this.byId[b];
      if (!B) continue;
      const sa = this.strength(A);
      if (chance > (0.75 * sa) / (sa + this.strength(B))) continue;
      owner[n] = a;
      strife[n] |= Strife.War;
      strife[c] |= Strife.War;
      this.ttl[n] = this.ttl[c] = 4;
      const fallen = this.siteAt.get(n);
      if (fallen !== undefined && this.sites[fallen].active) {
        const town = this.sites[fallen];
        town.polity = a;
        if (B.capital === fallen) this.annex(A, B);
        else if (roll(n, this.step, 113) < 0.04 && town.population > 3000) {
          town.ruined = true;
          this.event('war', 1, `${town.name} is sacked by the armies of ${A.name} and left empty.`, n);
        }
      }
    }
  }

  private annex(A: Polity, B: Polity): void {
    const owner = this.cells.polity;
    for (const c of this.land) if (owner[c] === B.id) owner[c] = A.id;
    for (const s of this.sites) if (s.polity === B.id) s.polity = A.id;
    const big = B.areaKm2 > 1.5e6;
    if (B.cells > 120) this.event(big ? 'collapse' : 'war', big ? 3 : B.areaKm2 > 3e5 ? 2 : 1, `${this.sites[B.capital].name} falls. ${B.name} is swallowed by ${A.name}.`, this.sites[B.capital].cell);
    this.retire(B);
  }

  private retire(p: Polity): void {
    this.polities.delete(p.id);
    this.byId[p.id] = undefined;
    for (const other of this.polities.values()) {
      other.wars.delete(p.id);
      if (other.overlord === p.id) other.overlord = 0;
    }
  }

  /** A state too wide for its roads breaks into the lands around its other great towns. */
  private shatter(p: Polity): void {
    const towns = this.sites.filter((s) => s.active && !s.ruined && s.polity === p.id && s.id - 1 !== p.capital).sort((a, b) => b.population - a.population);
    const count = Math.min(towns.length, 2 + (mix(p.id, this.step) % 4));
    if (count === 0) return;
    const heirs = towns.slice(0, count).map((s) => this.newPolity(s, this.year > 1850 ? 'republic' : 'kingdom', 0, (p.hue + 40 + (mix(s.id, 7) % 280)) % 360));
    const seats = [this.sites[p.capital], ...towns.slice(0, count)];
    const ids = [p.id, ...heirs.map((h) => h.id)];
    const owner = this.cells.polity;
    for (const c of this.land) {
      if (owner[c] !== p.id) continue;
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < seats.length; i++) {
        const d = km(seats[i].lon, seats[i].lat, this.lon[c], this.lat[c]) * (i === 0 ? 1.25 : 1) * (0.7 + 0.6 * noise(this.lon[c] / 4 + i * 5, this.lat[c] / 4, p.id));
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      owner[c] = ids[best];
    }
    for (const s of this.sites) if (s.polity === p.id) s.polity = owner[s.cell] || p.id;
    const big = p.areaKm2 > 2.2e6;
    this.event('collapse', big ? 3 : p.areaKm2 > 4e5 ? 2 : 1, `${p.name} breaks apart. ${heirs.map((h) => h.name).join(', ')} go their own way.`, this.sites[p.capital].cell);
    p.empire = false;
    p.government = this.year > 1850 ? 'republic' : 'kingdom';
    p.talent = 0.6 + roll(p.id, this.step, 121) * 0.6;
  }

  private politics(): void {
    const year = this.year;
    const rng = new Rng(mix(this.key, this.step, 131));
    // New city states where a town stands on land nobody rules.
    if (year > -4600) {
      for (const s of this.sites) {
        if (!s.active || s.ruined || s.polity !== 0 || s.population < 1400) continue;
        const owner = this.cells.polity[s.cell];
        if (owner !== 0) {
          s.polity = owner;
          continue;
        }
        const p = this.newPolity(s, 'city-state');
        if (!this.flags.firstState) {
          this.flags.firstState = 1;
          this.event('state', 3, `${s.name} raises walls and a ruler, ${p.ruler}. It is the first state.`, s.cell);
          this.notable('founder', s.cell, p.id, `founded ${p.name}, the first state`, p.ruler);
        } else if (rng.chance(0.25)) {
          this.event('state', 1, `${s.name} becomes a city state under ${p.ruler}.`, s.cell);
        }
      }
    }
    const greatWar = (year > 1912 && year < 1919) || (year > 1937 && year < 1946);
    const ranked = [...this.polities.values()].sort((a, b) => b.population - a.population);
    for (const p of ranked) {
      if (!this.polities.has(p.id)) continue;
      const seat = this.sites[p.capital];
      for (const [enemy, until] of p.wars) {
        if (year < until) continue;
        p.wars.delete(enemy);
        const other = this.polities.get(enemy);
        if (other?.wars.delete(p.id) && p.cells + other.cells > 2500) this.event('peace', 1, `${p.name} and ${other.name} make peace.`, seat.cell);
      }
      if (year >= p.rulerUntil) {
        const next = new Rng(mix(this.key, p.id, this.step));
        p.ruler = personName(next, this.cultureOf(seat.cell), next.chance(0.12));
        p.rulerUntil = year + 6 + next.int(34);
        p.talent = Math.min(1.7, Math.max(0.5, p.talent * 0.5 + (0.45 + next.next()) * 0.5));
        if (p.population > 4e6 && next.chance(0.3)) this.notable('ruler', seat.cell, p.id, `ruled ${p.name}`, p.ruler);
      }
      if (p.government === 'colony' && year >= p.freeAt) {
        p.government = rng.chance(0.5) ? 'republic' : 'democracy';
        const parent = this.polities.get(p.overlord);
        p.overlord = 0;
        p.hue = (p.hue + 60 + rng.int(240)) % 360;
        p.name = placeName(rng, this.cultureOf(seat.cell));
        this.event('revolution', p.cells > 2500 ? 3 : p.cells > 500 ? 2 : 1, `The colony at ${seat.name} throws off ${parent?.name ?? 'its masters'} and calls itself ${p.name}.`, seat.cell);
      }
      if (year < p.nextTurn) continue;
      p.nextTurn = year + 4 + rng.int(year > 1800 ? 10 : 22);

      if (!p.empire && p.areaKm2 > 1e6 && year < 1900) {
        p.empire = true;
        p.government = 'empire';
        const firstEmpire = !this.flags.firstEmpire;
        this.flags.firstEmpire = 1;
        this.event('empire', firstEmpire || p.population > curve(PEOPLE, year, true) * 1e5 ? 3 : 2, `${p.name} now rules more than a million square kilometres from ${seat.name}. ${p.ruler} takes the title of emperor.`, seat.cell);
        this.notable('ruler', seat.cell, p.id, `made ${p.name} an empire`, p.ruler);
      } else if (p.government === 'city-state' && p.cells > 90) {
        p.government = rng.chance(0.12) ? 'theocracy' : 'kingdom';
        p.name = rng.chance(0.5) ? p.name : placeName(rng, this.cultureOf(seat.cell));
        if (p.cells > 250) this.event('state', 2, `${seat.name} now rules the land around it as the ${GOVERNMENT_WORDS[p.government]} of ${p.name}.`, seat.cell);
      } else if (year > 1780 && p.government !== 'colony' && rng.chance(year > 1900 ? 0.1 : 0.05)) {
        const options: Government[] = year > 1900 ? ['democracy', 'democracy', 'dictatorship', 'one-party state', 'federation', 'republic'] : ['republic', 'democracy', 'kingdom'];
        const next = rng.pick(options);
        if (next !== p.government) {
          p.government = next;
          p.empire = false;
          if (p.population > 3e6) this.event('revolution', p.population > curve(PEOPLE, year, true) * 4e4 ? 3 : p.population > 2e7 ? 2 : 1, `Revolution in ${seat.name}: ${p.name} becomes a ${GOVERNMENT_WORDS[next]}.`, seat.cell);
        }
      }

      // Too wide to hold together?
      const strain = Math.sqrt(p.areaKm2) / this.reach(p);
      if (p.cells > 500 && p.wars.size < 3 && rng.chance(Math.min(0.4, 0.015 + Math.max(0, strain - 0.75) * 0.3 + (1.1 - p.talent) * 0.04))) {
        this.shatter(p);
        continue;
      }
      // War with a neighbour.
      const others = [...p.neighbours].filter((id) => this.polities.has(id) && id !== p.overlord && this.polities.get(id)!.overlord !== p.id && !p.wars.has(id));
      p.neighbours.clear();
      const eager = greatWar ? 0.7 : year < 1 ? 0.5 : year < 1800 ? 0.4 : year < 1950 ? 0.22 : 0.035;
      if (others.length > 0 && p.wars.size < 2 && rng.chance(eager * (0.5 + p.talent * 0.4))) {
        const foe = this.polities.get(rng.pick(others))!;
        const until = year + 3 + rng.int(greatWar ? 5 : 24);
        p.wars.set(foe.id, until);
        foe.wars.set(p.id, until);
        const size = p.population + foe.population;
        const world = curve(PEOPLE, year, true) * 1e6;
        const importance = size > world * 0.16 ? 3 : size > world * 0.05 ? 2 : 1;
        if (importance > 1 || rng.chance(0.2)) this.event('war', importance, `${p.name} goes to war with ${foe.name}.`, seat.cell);
        if (importance === 3) this.notable('general', seat.cell, p.id, `led the armies of ${p.name} against ${foe.name}`);
      }
      // Colonies across the sea.
      if (this.known.has('ocean-navigation') && year < 1900 && seat.port && p.government !== 'colony' && p.population > 2e6 && rng.chance(0.3)) {
        const targets = this.sites.filter(
          (s) => s.port && s.polity === 0 && this.cells.polity[s.cell] === 0 && this.earth.landmass[s.cell] !== this.earth.landmass[seat.cell] && (s.active ? s.population < 6000 : s.founded > year),
        );
        if (targets.length > 0) {
          const s = targets[rng.int(targets.length)];
          if (!s.active) {
            s.founded = year;
            this.found(s.id - 1);
          }
          const colony = this.newPolity(s, 'colony', p.id, (p.hue + rng.int(30) - 15 + 360) % 360);
          const d = km(seat.lon, seat.lat, s.lon, s.lat);
          this.link(p.capital, s.id - 1, d, true);
          const first = !this.flags.firstColony;
          this.flags.firstColony = 1;
          this.event('voyage', first ? 3 : colony.id % 4 === 0 ? 2 : 1, `Ships from ${p.name} plant a colony at ${s.name}, ${Math.round(d / 100) * 100} km from home.`, s.cell);
          if (first) this.notable('explorer', s.cell, p.id, `crossed the ocean for ${p.name} and founded ${s.name}`);
        }
      }
    }
  }

  private census(): void {
    const owner = this.cells.polity;
    const faith = this.cells.faith;
    const population = this.cells.population;
    const count = new Float64Array(this.nextPolity + 1);
    const people = new Float64Array(this.nextPolity + 1);
    const area = new Float64Array(this.nextPolity + 1);
    const followers = new Float64Array(this.faiths.length + 1);
    let total = 0;
    const land = this.land;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const p = population[c];
      total += p;
      followers[faith[c]] += p;
      const id = owner[c];
      if (id === 0) continue;
      count[id]++;
      people[id] += p;
      area[id] += this.area[c];
    }
    for (const f of this.faiths) f.info.followers = Math.round(followers[f.info.id]);
    for (const p of [...this.polities.values()]) {
      p.cells = count[p.id];
      p.population = people[p.id];
      p.areaKm2 = area[p.id];
      if (p.cells === 0) this.retire(p);
    }
    this.stats = this.measure(total);
  }

  private measure(people = 0): WorldStats {
    const year = this.year;
    let towns = 0;
    for (const s of this.sites) if (s.active && s.population >= 2000) towns += s.population;
    let largest = 0;
    for (const p of this.polities.values()) largest = Math.max(largest, p.areaKm2);
    return {
      population: Math.round(people),
      urbanShare: people > 0 ? towns / people : 0,
      lifeExpectancy: curve(LIFE, year) * (this.plague ? 0.85 : 1),
      literacy: curve(LETTERS, year),
      incomePerHead: curve(INCOME, year, true),
      states: this.polities.size,
      largestStateKm2: Math.round(largest),
      farmingOrigins: this.origins.filter((o) => o.year <= year).length,
      internetShare: curve(NET, year),
      warming: curve(WARMTH, year),
    };
  }

  private discoveries(): void {
    const year = this.year;
    for (const o of this.origins) {
      if (o.told || o.year > year) continue;
      o.told = true;
      const first = this.origins.every((other) => other === o || !other.told);
      const region = this.earth.features[this.earth.region[o.cell]]?.name;
      this.event('farming', first ? 3 : 2, `${first ? 'For the first time anywhere, people' : 'People'} plant ${o.crop}${region ? ` in ${/^[A-Z]/.test(region) && !/^(The|Great|North|South|East|West|Central)\b/.test(region) ? region : `the ${region}`}` : ''}.`, o.cell);
    }
    for (const t of TECHNIQUES) {
      if (this.known.has(t) || this.techYear.get(t)! > year) continue;
      this.known.add(t);
      this.linksDirty = true;
      if (t === 'farming') continue;
      const towns = this.sites.filter((s) => s.active && !s.ruined).sort((a, b) => b.population - a.population);
      const home = year > 1700 ? this.sites[this.flags.industryHome] : towns[mix(this.key, hashString(t)) % Math.max(1, Math.min(14, towns.length))];
      const where = year > 1700 && home.active ? towns[mix(this.key, hashString(t)) % Math.min(8, towns.length)] : home;
      if (!where) continue;
      const words = TECH_WORDS[t];
      const who = this.notable(year < -3000 ? 'founder' : 'inventor', where.cell, where.polity, `${t.replace('-', ' ')}`);
      this.event('invention', words ? 3 : 2, words ? `${words}, at ${where.name}.` : `${who.name} of ${where.name} works out ${t.replace('-', ' ')}.`, where.cell);
      if (t === 'ocean-navigation') this.openOceans();
      if (t === 'factories') this.event('industry', 3, `Smoke over ${this.sites[this.flags.industryHome].name}: the first factory town.`, this.sites[this.flags.industryHome].cell);
    }
    for (const f of this.faiths) {
      if (f.rank === 0 || this.flags[`faith${f.info.id}`] || f.info.founded > year) continue;
      this.flags[`faith${f.info.id}`] = 1;
      if (f.rank === 4) {
        this.event('faith', 2, 'In the richest cities, some now live by no creed at all.', -1);
        continue;
      }
      const o = f.origins[0];
      const cell = cellIndex(Math.floor((o.lon + 180) * 4), Math.floor((90 - o.lat) * 4));
      let town = this.sites[this.siteAt.get(cell) ?? 0];
      if (!town.active) {
        // The place may not be a town yet; tell it from the nearest one that is.
        let bestKm = Infinity;
        for (const other of this.sites) {
          if (!other.active) continue;
          const d = km(other.lon, other.lat, o.lon, o.lat);
          if (d < bestKm) {
            bestKm = d;
            town = other;
          }
        }
      }
      if (f.rank >= 2) this.notable('prophet', cell, 0, `founded ${f.info.name}`, f.info.founder);
      this.event('faith', f.rank >= 3 ? 3 : 2, f.rank === 1 ? `Temples to ${f.info.deity} rise at ${town.name}.` : `${f.info.founder} begins to teach at ${town.name}. Followers call it ${f.info.name}.`, cell);
    }
    for (const n of this.notables) if (n.died < 0 && this.flags[`death${n.id}`] <= year) n.died = this.flags[`death${n.id}`];
    const marks: [number, string][] = [
      [1e8, 'a hundred million'],
      [5e8, 'five hundred million'],
      [1e9, 'one billion'],
      [2e9, 'two billion'],
      [4e9, 'four billion'],
      [8e9, 'eight billion'],
    ];
    for (const [count, words] of marks) {
      if (this.stats.population >= count && !this.flags[`people${count}`]) {
        this.flags[`people${count}`] = 1;
        this.event('milestone', 3, `There are now ${words} people on Earth.`, -1);
      }
    }
  }

  private troubles(): void {
    const year = this.year;
    const rng = new Rng(mix(this.key, this.step, 141));
    const strife = this.cells.strife;
    if (!this.plague && year >= this.nextPlague) {
      const towns = this.sites.filter((s) => s.active && !s.ruined && s.population > 20000);
      if (towns.length > 0) {
        const t = towns[rng.int(towns.length)];
        const names = ['the red fever', 'the coughing sickness', 'the black swelling', 'the sweating death', 'the grey pox'];
        this.plague = { lon: t.lon, lat: t.lat, start: year, name: rng.pick(names) };
        this.event('plague', t.population > 150000 || year > 1300 ? 3 : 2, `A sickness breaks out in ${t.name}. People call it ${this.plague.name}, and it travels with the traders.`, t.cell);
      }
      this.nextPlague = year + (year > 1900 ? 60 : 140) + rng.int(260);
    }
    if (this.plague) {
      const age = year - this.plague.start;
      if (age > 9) {
        this.event('plague', 1, `${this.plague.name[0].toUpperCase()}${this.plague.name.slice(1)} burns itself out. Whole villages stand empty.`, -1);
        this.plague = null;
      } else {
        const outer = age * 420;
        for (const c of this.land) {
          if (this.cells.population[c] < 200) continue;
          const d = km(this.plague.lon, this.plague.lat, this.lon[c], this.lat[c]);
          if (d < outer && d > outer - 1500 && this.earth.landmass[c] > 0 && noise(this.lon[c] / 3, this.lat[c] / 3, this.step >> 3) > 0.3) {
            strife[c] |= Strife.Plague;
            this.ttl[c] = 5;
          }
        }
      }
    }
    if (year > -4000 && rng.chance(year > 1960 ? 0.004 : 0.03)) {
      const towns = this.sites.filter((s) => s.active && !s.ruined);
      const t = towns[rng.int(towns.length)];
      const radius = 3 + rng.int(7);
      const x = t.cell % WIDTH;
      const y = (t.cell / WIDTH) | 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const n = cellIndex(x + dx, y + dy);
          if (n < 0 || this.habitable[n] <= 0 || dx * dx + dy * dy > radius * radius * (0.5 + noise(dx / 3, dy / 3, this.step))) continue;
          strife[n] |= Strife.Famine;
          this.ttl[n] = 6;
        }
      }
      if (radius > 6) this.event('famine', radius > 8 ? 2 : 1, `The harvest fails around ${t.name}. There is hunger for three years.`, t.cell);
    }
  }

  /** Moves history forward by one step. */
  advance(): void {
    const dt = stepYears(this.year);
    // History stops exactly on today once, whatever the step size.
    this.year = this.year < TODAY && this.year + dt > TODAY ? TODAY : this.year + dt;
    this.step++;
    while (this.nextSite < this.order.length && this.sites[this.order[this.nextSite]].founded <= this.year) {
      const i = this.order[this.nextSite++];
      if (!this.sites[i].active) this.found(i);
    }
    this.refreshPeople();
    this.refreshLand(this.step % 4, 4);
    this.refreshFaith(this.step % 8, 8);
    this.moveBorders(this.step % 5, 5);
    const yearly = dt >= 1 || this.step % 4 === 0;
    if (yearly) {
      this.troubles();
      this.discoveries();
    }
    if (this.step % (dt >= 5 ? 1 : dt >= 1 ? 3 : 8) === 0) {
      this.census();
      this.politics();
    }
    // One sea way a step: finding them is the slow part.
    const waiting = this.pendingSea.shift();
    if (waiting) {
      waiting.points = this.seaWay(waiting);
      if (waiting.points) this.linksDirty = true;
    }
    if (this.linksDirty && this.step % 4 === 0) this.rebuildRoutes();
    if (!this.finishedToday && this.year >= TODAY) {
      this.finishedToday = true;
      this.census();
      this.event('milestone', 3, `Today. ${Math.round(this.stats.population / 1e8) / 10} billion people in ${this.stats.states} states.`, -1);
    }
  }

  // ---------------------------------------------------------------- what viewers see

  private cityInfo(s: Site): CityInfo {
    const p = s.population;
    const kind: SettlementKind = s.camp && this.year < this.arrival[s.cell] + 200 ? 'camp' : p < 2000 ? 'village' : p < 20000 ? 'town' : p < 750000 ? 'city' : 'metropolis';
    return {
      id: s.id,
      name: s.name,
      cell: s.cell,
      population: p,
      kind,
      polity: s.polity,
      founded: s.founded,
      capital: s.polity !== 0 && this.polities.get(s.polity)?.capital === s.id - 1,
      port: s.port,
      walled: p >= 2000 && this.year > -3200 && this.year < 1750,
      ruined: s.ruined,
    };
  }

  private polityInfo(p: Polity): PolityInfo {
    return {
      id: p.id,
      name: p.name,
      hue: p.hue,
      government: p.government,
      capital: p.capital + 1,
      ruler: p.ruler,
      founded: p.founded,
      population: Math.round(p.population),
      areaKm2: Math.round(p.areaKm2),
      overlord: p.overlord,
      atWarWith: [...p.wars.keys()],
    };
  }

  /** A copy of the world as it stands. The arrays are fresh: the next step will not touch them. */
  snapshot(previous?: WorldSnapshot, previousRoutes = -1): WorldSnapshot {
    const c = this.cells;
    return {
      year: this.year,
      cells: {
        population: c.population.slice(),
        polity: c.polity.slice(),
        culture: c.culture.slice(),
        faith: c.faith.slice(),
        farmed: c.farmed.slice(),
        forest: c.forest.slice(),
        urban: c.urban.slice(),
        light: c.light.slice(),
        wealth: c.wealth.slice(),
        strife: c.strife.slice(),
      },
      polities: [...this.polities.values()].map((p) => this.polityInfo(p)),
      cities: this.sites.filter((s) => s.active).map((s) => this.cityInfo(s)),
      cultures: this.cultureList.filter((k) => k.born <= this.year),
      faiths: this.faiths.filter((f) => f.info.founded <= this.year).map((f) => ({ ...f.info })),
      routes: previous && previousRoutes === this.routesVersion ? previous.routes : this.routes.map((r) => ({ ...r, points: r.points.slice() })),
      stats: { ...this.stats },
    };
  }

  place(cell: number): PlaceContext {
    const year = this.year;
    const index = this.siteAt.get(cell);
    const site = index !== undefined && this.sites[index].active ? this.sites[index] : null;
    let nearest: Site | null = null;
    let nearestKm = Infinity;
    for (const s of this.sites) {
      if (!s.active || s.ruined) continue;
      const d = km(s.lon, s.lat, this.lon[cell], this.lat[cell]);
      if (d < nearestKm) {
        nearestKm = d;
        nearest = s;
      }
    }
    const polity = this.polities.get(this.cells.polity[cell]);
    const faith = this.faiths.find((f) => f.info.id === this.cells.faith[cell]);
    const age = year - this.arrival[cell];
    const since = year - this.industry[cell];
    const lag = Math.max(0, Math.min(900, (this.arrival[cell] - this.origins[0].year) / 6)) * (year > 1900 ? 0 : 1);
    const techniques = TECHNIQUES.filter((t) => (t === 'farming' ? age >= 0 : this.known.has(t) && this.techYear.get(t)! + lag * Math.max(0, 1 - (year - this.techYear.get(t)!) / 2500) <= year));
    const town = site ? site.population / Math.max(1, this.cells.population[cell]) : 0;
    const industryShare = since > 0 ? Math.min(0.35, since / 300) * (since > 180 ? Math.max(0.5, 1 - (since - 180) / 400) : 1) : town * 0.12;
    const serviceShare = since > 60 ? Math.min(0.7, (since - 60) / 200) : town * 0.2;
    const income = this.cells.population[cell] > 0 ? 100 * 10 ** ((this.cells.wealth[cell] / 255) * 3) : curve(INCOME, year, true);
    const modern = Math.min(1, Math.max(0, since / 160));
    const life = curve(LIFE, year) + modern * 6 - 3;
    const crops = age < 0 ? [] : CROPS.filter((_, bit) => this.earth.crops[cell] & (1 << bit) || year > 1600 || roll(this.key, cell >> 8, bit) < Math.min(0.6, age / 6000));
    const beasts = age < 0 || !this.known.has('herding') ? [] : BEASTS.filter((_, bit) => this.earth.beasts[cell] & (1 << bit) || year > 1600 || roll(this.key, cell >> 8, bit + 20) < Math.min(0.6, age / 5000));
    return {
      seed: this.seed,
      year,
      cell,
      population: Math.round(this.cells.population[cell]),
      settlement: site ? this.cityInfo(site) : null,
      nearestCity: nearest ? { name: nearest.name, population: nearest.population, distanceKm: Math.round(nearestKm), cell: nearest.cell } : null,
      polity: polity ? this.polityInfo(polity) : null,
      culture: this.cultureOf(cell),
      faith: faith ? { ...faith.info } : null,
      techniques,
      economy: { incomePerHead: Math.round(income), farmShare: Math.max(0, 1 - industryShare - serviceShare), industryShare, serviceShare },
      health: {
        lifeExpectancy: life,
        childMortality: Math.max(0.004, 0.45 - (life - 25) * 0.0092),
        birthsPerWoman: Math.max(1.4, 6.2 - modern * 4.4),
        literacy: Math.min(0.99, curve(LETTERS, year) * (0.6 + town + modern * 0.5)),
      },
      land: { farmed: this.cells.farmed[cell] / 255, forest: this.cells.forest[cell] / 255, urban: this.cells.urban[cell] / 255 },
      transport: {
        road: !!site && site.links.some((l) => !this.links[l].sea) && (this.known.has('roads') || year > 1750),
        rail: !!site && site.links.some((l) => !this.links[l].sea && year >= this.links[l].railYear && this.links[l].weight > 0.22),
        port: !!site && site.port && this.known.has('sail'),
        airport: !!site && site.population > 150000 && this.known.has('flight'),
      },
      has: {
        electricity: Math.min(1, Math.max(0, (since - 95) / 90)),
        car: Math.min(0.9, Math.max(0, (since - 150) / 140)),
        phone: Math.min(0.97, Math.max(0, (year - 1990) / 30)) * (0.5 + modern * 0.5),
        internet: curve(NET, year) * (0.5 + modern * 0.6),
      },
      strife: { war: (this.cells.strife[cell] & Strife.War) !== 0, plague: (this.cells.strife[cell] & Strife.Plague) !== 0, famine: (this.cells.strife[cell] & Strife.Famine) !== 0 },
      grows: crops,
      keeps: beasts,
      notables: this.notables.filter((n) => n.died < 0 && n.cell === cell),
    };
  }

  /** A cell with people in it, more likely the more people it has. */
  somewhere(salt: number): number {
    let total = 0;
    for (const c of this.land) total += this.cells.population[c];
    let want = roll(this.key, salt, 151) * total;
    for (const c of this.land) {
      want -= this.cells.population[c];
      if (want <= 0) return c;
    }
    return this.land[0];
  }

  save(): WorldSave {
    const owner = this.cells.polity;
    return {
      version: 1,
      seed: this.seed,
      step: this.step,
      year: this.year,
      owner: Array.from(this.land, (c) => owner[c]),
      polities: [...this.polities.values()].map(({ neighbours: _, ...p }) => ({ ...p, wars: [...p.wars] })),
      sites: this.sites.map((s) => [s.founded, s.active, s.ruined, s.polity, s.population]),
      events: this.events,
      notables: this.notables,
      nextPolity: this.nextPolity,
      known: [...this.known],
      flags: { ...this.flags, nextPlague: this.nextPlague },
    };
  }

  restore(saved: WorldSave): void {
    this.step = saved.step;
    this.year = saved.year;
    this.land.forEach((c, i) => (this.cells.polity[c] = saved.owner[i]));
    this.polities.clear();
    for (const p of saved.polities) {
      const polity = { ...p, wars: new Map(p.wars), neighbours: new Set<number>() };
      this.polities.set(p.id, polity);
      this.byId[p.id] = polity;
    }
    this.nextPolity = saved.nextPolity;
    this.events.push(...saved.events);
    this.notables.push(...saved.notables);
    for (const t of saved.known) this.known.add(t as Technique);
    Object.assign(this.flags, saved.flags);
    this.nextPlague = saved.flags.nextPlague ?? this.nextPlague;
    for (const o of this.origins) o.told = o.year <= this.year;
    saved.sites.forEach(([founded, active, ruined, polity, population], i) => {
      const s = this.sites[i];
      s.founded = founded;
      s.ruined = ruined;
      s.polity = polity;
      s.population = population;
      if (active) {
        s.active = true;
        s.name = placeName(new Rng(mix(this.key, s.id, 81)), this.cultureOf(s.cell));
      }
    });
    // Roads and lanes are found again from the towns; the same towns give the same ways.
    this.nextSite = this.order.findIndex((i) => this.sites[i].founded > this.year);
    if (this.nextSite < 0) this.nextSite = this.order.length;
    const year = this.year;
    for (const i of this.order.slice(0, this.nextSite)) {
      if (!this.sites[i].active) continue;
      this.sites[i].active = false;
      this.year = this.sites[i].founded;
      const before = this.events.length;
      const towns = this.flags.towns;
      this.found(i);
      this.events.length = before;
      this.flags.towns = towns;
    }
    this.year = year;
    if (this.known.has('ocean-navigation')) this.openOceans();
    this.finishedToday = this.year >= TODAY;
    this.refreshPeople();
    this.refreshLand();
    this.refreshFaith(0, 1);
    this.census();
    while (this.pendingSea.length > 0) {
      const l = this.pendingSea.shift()!;
      l.points = this.seaWay(l);
    }
    this.rebuildRoutes();
  }

  /** One line about where the world stands, for logs and tests. */
  summary(): string {
    return `${formatYear(this.year)}: ${Math.round(this.stats.population / 1e6)}M people, ${this.polities.size} states, ${this.sites.filter((s) => s.active).length} settlements, ${this.routes.length} routes, ${this.events.length} events`;
  }
}
