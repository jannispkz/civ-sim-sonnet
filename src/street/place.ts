import { BIOME_NAMES, type Earth } from '../shared/earth.ts';
import type { Spot } from '../shared/geography.ts';
import { cellLat } from '../shared/grid.ts';
import { hashString, mix, roll } from '../shared/rng.ts';
import type { ChronicleEvent, PlaceContext } from '../shared/world.ts';
import { dryLine, EXTENT, type Paths, type Layout, layoutFor, OLD_QUARTER, type Plot, type Point, type Quarter } from './layout.ts';
import { type Style, styleFor } from './style.ts';
import { atLeast, FAMED, FAMED_FROM, type Landmark } from './ways.ts';
import type { Site } from './work.ts';

export type { Point };
export interface Pixel {
  x: number;
  y: number;
}
export type Building =
  | 'tent'
  | 'hut'
  | 'adobe'
  | 'cottage'
  | 'villa'
  | 'shack'
  | 'terrace'
  | 'apartment'
  | 'tower'
  | 'office'
  | 'school'
  | 'hospital'
  | 'station'
  | 'factory'
  | 'kiln'
  | 'market'
  | 'shrine'
  | 'temple'
  | 'civic'
  | 'hall'
  | 'palace'
  | 'landmark'
  | 'gate'
  | 'wall'
  | 'dock'
  | 'boat'
  | 'ship'
  | 'steamer'
  | 'container'
  | 'field'
  | 'pen'
  | 'mine'
  | 'tree'
  | 'rock'
  | 'fire'
  | 'ruin'
  | 'yard'
  | 'cart'
  | 'well'
  | 'fountain'
  | 'store'
  | 'lamp'
  | 'garden'
  | 'laundry'
  | 'grave'
  | 'arcology'
  | 'farmtower'
  | 'platform'
  | 'pad'
  | 'fusion'
  | 'scrubber'
  | 'biodome'
  | 'maglev'
  | 'seawall';
export interface Prop extends Point {
  kind: Building;
  key: number;
  variant: number;
  label?: string;
  quarter?: Quarter;
  /** The far end of a stretch of wall or track. */
  to?: Point;
  /** Left standing from an earlier age. */
  broken?: boolean;
  /** Standing in the risen sea. */
  drowned?: boolean;
  /** Blackened by a bomb. */
  charred?: boolean;
}
export interface Weather {
  /** The date this day is, in years. */
  when: number;
  season: string;
  sky: string;
  dawn: number;
  dusk: number;
  temperature: number;
  weekday: number;
  day: number;
  month: string;
  date: number;
}
export const yearDays = (year: number) => new Date(Date.UTC(2000 + ((Math.floor(year) % 400 + 400) % 400), 1, 29)).getUTCMonth() === 1 ? 366 : 365;

export function conditions(place: PlaceContext, earth: Earth, offset = 0): Weather {
  const year = Math.floor(place.year);
  const localDay = Math.floor((place.year - year) * yearDays(year)) + offset;
  const d = new Date(0);
  d.setUTCFullYear(year, 0, 1 + localDay);
  const day = Math.floor(d.getTime() / 86400000);
  const n = new Date(0);
  n.setUTCFullYear(d.getUTCFullYear(), 0, 1);
  const ordinal = (d.getTime() - n.getTime()) / 86400000;
  const lat = cellLat(place.cell);
  const season = ['Winter', 'Spring', 'Summer', 'Autumn'][(Math.floor(((d.getUTCMonth() + 1) % 12) / 3) + Number(lat < 0) * 2) % 4];
  const declination = 0.409 * Math.sin((ordinal - 80) * 2 * Math.PI / 365.24);
  const hourAngle = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat * Math.PI / 180) * Math.tan(declination))));
  const halfDay = hourAngle * 720 / Math.PI;
  const key = hashString(place.seed);
  const temperature = Math.round(
    earth.tempMean[place.cell] + (earth.tempWarm[place.cell] - earth.tempCold[place.cell]) * 0.5 *
        Math.cos((ordinal - (lat < 0 ? 20 : 200)) * 2 * Math.PI / 365.24) +
      (roll(key, place.cell, day, 3) - 0.5) * 6,
  );
  const damp = roll(key, place.cell, day, 4) < Math.min(0.65, earth.rain[place.cell] / 3600);
  const sky = damp ? (temperature < 1 ? 'Snow' : 'Rain') : roll(key, place.cell, day, 5) < 0.27 ? 'Cloudy' : 'Clear';
  return {
    when: place.year + offset / yearDays(place.year),
    season,
    sky,
    temperature,
    dawn: 720 - halfDay,
    dusk: 720 + halfDay,
    day,
    weekday: d.getUTCDay(),
    month: d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }),
    date: d.getUTCDate(),
  };
}

/** The widest water a railway bridges, in steps. */
const VIADUCT = 12;
const SPREAD = [[1.7, 5.5], [2.3, 8], [3, 11.5], [3.7, 15], [4.3, 18.5], [5, 22], [6, 26], [7, 30]];

/**
 * The first two things the street's header says of a place: what has become of it, and how many
 * live there. The crowd is drawn from everyone in the district, so a town with nobody left in it
 * says who is round about, not "nobody".
 */
export function townLine(place: PlaceContext, ground: Ground): [string, string] {
  const town = place.settlement;
  const said = (n: number) => Math.round(n).toLocaleString('en-US') + ' people';
  // A wild world says what has happened to a town. Only a town that took fire itself was bombed or
  // burnt; ash from elsewhere (a rock, a mountain, a neighbour's bomb) leaves poisoned ground.
  const what = ground.scorch > 0.5
    ? place.wild!.struck ? 'Burnt' : place.wild!.burnt >= 0 ? 'Bombed' : 'Poisoned ground'
    : place.wild && town?.ruined ? 'Ruins' : town?.kind || BIOME_NAMES[ground.biome];
  const here = town?.population ?? place.population;
  return [what, here >= 1 ? said(here) : place.population >= 1 ? said(place.population) + ' round about' : 'nobody'];
}

/** How far the streets reach for a settlement of a given size, in half steps. */
export function radiusFor(population: number) {
  const x = Math.log10(Math.max(1, population));
  let r = SPREAD[SPREAD.length - 1][1];
  if (x <= SPREAD[0][0]) r = SPREAD[0][1];
  else {
    for (let i = 1; i < SPREAD.length; i++) {
      const [a, from] = SPREAD[i - 1], [b, to] = SPREAD[i];
      if (x > b) continue;
      r = from + (to - from) * (x - a) / (b - a);
      break;
    }
  }
  return Math.round(r * 2) / 2;
}

/** What the chronicle remembers of how large a place once was. */
export interface Past {
  /** The widest it has been, as a radius, or 0 if nothing is recorded. */
  reach: number;
  burned: boolean;
}
export function pastOf(events: readonly ChronicleEvent[], cell: number, year: number): Past {
  let reach = 0, burned = false;
  for (const e of events) {
    if (e.cell !== cell || e.year > year) continue;
    if (e.kind === 'city') {
      reach = Math.max(reach, /ten million/.test(e.text) ? 29 : /a million/.test(e.text) ? 26 : /hundred thousand/.test(e.text) ? 22 : /city/.test(e.text) ? 15 : 0);
    } else if (e.kind === 'collapse' && /abandoned/.test(e.text)) {
      const size = Number(/once home to ([\d,]+)/.exec(e.text)?.[1].replaceAll(',', '') ?? 0);
      reach = Math.max(reach, radiusFor(size || 5000));
    } else if (e.kind === 'war' && /sacked/.test(e.text) && year - e.year < 60) burned = true;
  }
  return { reach, burned };
}

const LATER = ['robotics', 'gene-medicine', 'maglev', 'rockets', 'vertical-farming', 'fusion', 'climate-engineering', 'arcologies', 'sea-cities', 'neural-links', 'space-colonies'] as const;
export type Later = (typeof LATER)[number];

/** Half the width of the burial ground, in street widths. */
export const GRAVEYARD = 2.2;

/** What has a roof that can be lifted to look inside. */
const ROOFED: ReadonlySet<Building> = new Set<Building>(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'tower', 'office', 'school', 'hospital', 'factory', 'hall', 'palace', 'mine']);

export class Ground {
  readonly key: number;
  readonly biome: number;
  readonly rugged: number;
  readonly water: boolean;
  readonly radius: number;
  /** How far out ruins of a larger past still stand. */
  readonly reach: number;
  readonly props: Prop[] = [];
  readonly sites = new Map<Site, Point[]>();
  readonly paved: boolean;
  readonly modern: boolean;
  readonly industrial: boolean;
  readonly camp: boolean;
  /** There is a market to go to: a stall or a hall of them stands in the town. */
  readonly market: boolean;
  readonly ruined: boolean;
  /** Wild worlds: how badly a bomb has marked this town, 1 while it is raw, 0 if none fell. */
  readonly scorch: number;
  /** Wild worlds: living through a dark age, among things nobody can build again. */
  readonly dark: boolean;
  readonly layout: Layout;
  readonly style: Style;
  readonly future: ReadonlySet<Later>;
  /** The one thing this town is known for. It never changes. */
  readonly landmark: Landmark;
  /** How much further in the water has come than it used to be. */
  readonly rise: number;
  /** What history says this city has done in the centuries after today. */
  readonly seawall: boolean;
  readonly afloat: boolean;
  readonly arcology: boolean;
  readonly spaceport: boolean;
  readonly paths: Paths;
  /** The middle of the burial ground, where the town has one clear of everything. */
  graveyard: Point | null = null;
  /** From where to where the railway runs: it ends at the shore, and only crosses water that has a far bank. */
  readonly track: [number, number] | null;
  /** Places along the railway where one can board. */
  stops: number[] = [];
  private cleared: { u: number; v: number; r: number }[] = [];
  private opened = new WeakMap<Point, Prop | null>();

  /** `spot` is where the town stands on the map. Then the countryside round it is the map's own. */
  constructor(readonly place: PlaceContext, readonly earth: Earth, readonly past: Past = { reach: 0, burned: false }, readonly spot?: Spot) {
    this.key = mix(hashString(place.seed), place.cell);
    this.biome = earth.biome[place.cell];
    this.rugged = earth.rugged[place.cell] / 255;
    const town = place.settlement;
    this.layout = layoutFor(place.seed, place.cell, earth, town?.founded ?? 0, Boolean(place.transport.port || town?.port), spot);
    this.style = styleFor(place, earth);
    this.water = this.layout.water;
    const seaside = this.layout.coasts.length > 0 || this.layout.island > 0;
    const famed = FAMED[this.style.way];
    this.landmark = seaside && roll(this.layout.key, 101) < 0.3 ? 'lighthouse' : famed[mix(this.layout.key, 102) % famed.length];
    const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
    this.paved = has('roads') || place.transport.road;
    this.modern = has('automobile') || has('computing');
    this.industrial = has('factories');
    this.future = new Set(LATER.filter((t) => (place.techniques as readonly string[]).includes(t)));
    this.ruined = Boolean(town?.ruined);
    const size = town ? town.population : Math.min(600, place.population);
    const wild = place.wild;
    this.scorch = !wild || !town || wild.rebuilt ? 0 : wild.fallout || (wild.burnt >= 0 && wild.burnt < 40) ? 1 : wild.burnt < 0 ? 0 : wild.burnt < 150 ? 0.55 : 0.25;
    this.dark = Boolean(wild?.dark);
    // A town that was once much larger stands in the middle of what is left of it.
    const was = wild && wild.peak > size * 1.5 ? radiusFor(wild.peak) : 0;
    this.radius = this.ruined ? Math.max(14, past.reach, was) : !place.population ? 0 : radiusFor(size);
    this.reach = Math.max(this.radius, place.population || this.ruined ? Math.max(past.reach, was) : 0);
    this.camp = !has('farming') && !this.ruined && this.radius < 9;
    this.rise = this.flood();
    this.track = this.place.transport.rail ? this.trackbed() : null;
    this.seawall = Boolean(town?.seawall) && this.layout.water;
    // Once history looks ahead it names what each city has built; a ruin or a village has none of it.
    // Only a place that history says nothing about is left to what its people know how to build.
    const guess = (technique: Later) => !place.future && !this.ruined && this.future.has(technique);
    this.afloat = town?.afloat ?? guess('sea-cities');
    this.arcology = town?.arcology ?? guess('arcologies');
    this.spaceport = town?.spaceport ?? guess('rockets');
    this.paths = this.layout.pathsAt(this.rise);
    this.build();
    this.market = this.props.some((p) => p.kind === 'market');
  }

  /** Whether the thing the town will be known for stands yet. */
  get famous(): boolean {
    return this.radius >= 8 && atLeast(this.style.craft, FAMED_FROM[this.landmark]);
  }
  /** How far out the town's own ground reaches before it is just country. */
  get apron(): number {
    if (!this.place.population && !this.ruined) return 0;
    return Math.max(12, this.reach + (this.place.grows.length ? 12 : 7));
  }

  /**
   * How many people this neighbourhood is drawn with. A cell is 28 km wide, so the census counts
   * far more people than live on these few streets; filling them with everyone makes a mob.
   */
  get capacity(): number {
    // A ruin holds a few stragglers, however many shells they have to choose from.
    if (this.ruined) return 30;
    const homes = this.sites.get('home')?.length ?? 0;
    const perHome = this.modern ? 10 : this.industrial ? 8.5 : 6;
    return Math.min(4200, Math.max(30, Math.round(homes * perHome)));
  }
  /** Metres of sea become street widths of lost shore. A living town keeps its square dry. */
  private flood() {
    const l = this.layout, share = this.place.future?.flooded ?? 0;
    if (share < 0.02 || !l.water) return 0;
    let rise = Math.round(share * 44) / 2;
    if (!this.ruined) {
      const spare = l.coasts.length || l.island ? -l.seaDepth(0, 0) - 1.2 : (-l.riverDepth(0, 0) - 1.5) / 0.4;
      rise = Math.min(rise, Math.max(0, Math.floor(spare * 2) / 2));
    }
    return rise;
  }
  /** How far into water a point is now; negative on dry land. */
  depth(u: number, v: number) {
    return this.layout.flooded(u, v, this.rise);
  }
  wet(u: number, v: number) {
    return this.depth(u, v) > 0;
  }
  project(u: number, v: number): Pixel {
    let height = this.layout.height(u, v);
    // Drowned ground lies level with the water that covers it.
    if (this.rise) height *= Math.max(0, Math.min(1, -this.depth(u, v) / 4));
    return { x: (u - v) * 16, y: (u + v) * 8 - height };
  }
  site(kind: Site, key: number): Point {
    const list = this.sites.get(kind) ?? this.sites.get('square')!;
    if (kind !== 'home') return list[key % list.length];
    // A family keeps its door while the town grows round it.
    for (let i = 0; i < 24; i++) {
      const at = mix(key, i) % 600;
      if (at < list.length) return list[at];
    }
    return list[key % list.length];
  }
  /** The building a doorstep belongs to, or null where there is none to open. */
  houseAt(door: Point): Prop | null {
    let found = this.opened.get(door);
    if (found === undefined) {
      found = null;
      let near = Infinity;
      for (const p of this.props) {
        if (p.drowned || !ROOFED.has(p.kind)) continue;
        const d = Math.hypot(p.u - door.u, p.v - door.v);
        if (d < near) {
          near = d;
          found = p;
        }
      }
      this.opened.set(door, found);
    }
    return found;
  }
  /** The railway runs straight through, along the shore or the valley. */
  rail(t: number): Point {
    return this.layout.at(t, 4.6);
  }
  private trackbed(): [number, number] | null {
    const runs: [number, number][] = [];
    for (let t = -EXTENT; t <= EXTENT; t += 0.5) {
      const p = this.rail(t);
      if (this.layout.depth(p.u, p.v) > -0.8) continue;
      const last = runs[runs.length - 1];
      if (last && t - last[1] <= VIADUCT) last[1] = t;
      else runs.push([t, t]);
    }
    const away = ([from, to]: [number, number]) => Math.max(0, from, -to);
    runs.sort((a, b) => away(a) - away(b) || b[1] - b[0] - (a[1] - a[0]));
    return runs[0] && runs[0][1] - runs[0][0] >= 8 ? runs[0] : null;
  }
  railAt(p: Point) {
    return this.layout.frame(p.u, p.v).s;
  }
  /** The elevated line sweeps in its own curve. */
  maglev(t: number): Point {
    return this.layout.at(t, 8.5 + Math.sin(t * 0.13 + (this.key % 9)) * 6);
  }

  private addSite(site: Site, p: Point) {
    const list = this.sites.get(site);
    if (list) list.push(p);
    else this.sites.set(site, [p]);
  }
  private add(kind: Building, u: number, v: number, extra: Partial<Prop> = {}) {
    const key = mix(this.key, Math.round(u * 23), Math.round(v * 23));
    const prop: Prop = { kind, u, v, key, variant: roll(key, 1), ...extra };
    this.props.push(prop);
    return prop;
  }
  /** A building and the doorstep people use, on the side that faces its street. */
  private raise(kind: Building, at: Point, site?: Site, extra: Partial<Prop> = {}) {
    if (this.depth(at.u, at.v) > -0.3) return;
    this.add(kind, at.u, at.v, extra);
    if (site) this.addSite(site, this.door(at));
  }
  private door(at: Point): Point {
    const street = this.paths.nodes[this.paths.node(at)] ?? at;
    const du = street.u - at.u, dv = street.v - at.v, long = Math.hypot(du, dv) || 1;
    const out = Math.min(1.05, long);
    return { u: at.u + du / long * out, v: at.v + dv / long * out };
  }
  private clear(p: Point, r: number) {
    this.cleared.push({ u: p.u, v: p.v, r });
  }
  private free(p: Point) {
    return this.cleared.every((c) => (p.u - c.u) ** 2 + (p.v - c.v) ** 2 > c.r * c.r);
  }

  private build() {
    const p = this.place;
    this.addSite('square', { u: 0.6, v: 0.7 });
    this.addSite('wild', { u: -this.radius - 1, v: 0 });
    if (this.water) {
      for (let n = 0; n < 72 && (this.sites.get('water')?.length ?? 0) < 24; n++) {
        const angle = n / 72 * 6.2832;
        for (let r = 2; r < Math.max(14, this.radius + 4); r += 0.7) {
          const u = Math.cos(angle) * r, v = Math.sin(angle) * r;
          if (!this.wet(u, v)) continue;
          this.addSite('water', { u: Math.cos(angle) * (r - 1.1), v: Math.sin(angle) * (r - 1.1) });
          break;
        }
      }
    }
    for (let i = 0; i < 36; i++) {
      const t = roll(this.key, i, 55) * Math.PI * 2;
      const r = this.radius + 1 + roll(this.key, i, 56) * 4;
      const u = Math.cos(t) * r, v = Math.sin(t) * r;
      if (!this.wet(u, v)) this.addSite('wild', { u, v });
    }
    if (p.population > 0 || this.ruined) {
      if (this.camp) this.encampment();
      else this.town();
    }
    this.countryside();
    this.reachable();
    if (this.track) {
      for (let s = -16; s <= 16; s += 4) {
        if (s < this.track[0] || s > this.track[1]) continue;
        const at = this.rail(s);
        if (this.depth(at.u, at.v) < -0.6 && this.paths.node(at, 6) >= 0) this.stops.push(s);
      }
    }
  }

  /** Nobody is sent anywhere they cannot get to dry. */
  private reachable() {
    for (const [site, list] of this.sites) {
      const kept = list.filter((p) => this.depth(p.u, p.v) < -0.4 && this.paths.node(p, 14) >= 0);
      if (kept.length) this.sites.set(site, kept);
      else this.sites.delete(site);
    }
    if (this.sites.has('square') && this.sites.has('home')) return;
    // The dry street nearest the middle of town.
    let best = this.paths.nodes[0];
    for (const p of this.paths.nodes) if (this.depth(p.u, p.v) < -0.6 && Math.hypot(p.u, p.v) < Math.hypot(best.u, best.v)) best = p;
    if (!this.sites.has('square')) this.addSite('square', best);
    if (!this.sites.has('home')) this.addSite('home', best);
  }

  private encampment() {
    const turn = roll(this.key, 77) * 6;
    this.add('fire', 0.4, 0.5);
    this.addSite('market', { u: 0.9, v: 1.1 });
    const tents = Math.round(5 + this.radius);
    for (let i = 0; i < tents; i++) {
      const t = i / tents * 6.2832 + turn, r = 2.8 + (i % 3) * 1.4 + roll(this.key, i, 70);
      const u = Math.cos(t) * r, v = Math.sin(t) * r;
      if (this.depth(u, v) > -0.8) continue;
      this.add('tent', u, v);
      this.addSite('home', { u: u * 0.78, v: v * 0.78 });
    }
    this.extras();
  }

  private town() {
    const p = this.place, layout = this.layout;
    const has = (t: PlaceContext['techniques'][number]) => p.techniques.includes(t);
    const dense = this.radius >= 16;
    const built = !this.ruined;
    this.clear({ u: 0, v: 0 }, 2.9);
    const sacred = p.faith && p.faith.kind !== 'secular';
    if (this.radius >= 8) {
      // Great works of stone wait for people who can cut it; an old tree needs nobody.
      if (this.famous) this.great('landmark', layout.landmark, built ? 'square' : undefined, { broken: this.ruined || this.scorch > 0.5 || (this.dark && this.reach > this.radius), charred: this.scorch > 0.5 });
      this.clear(layout.landmark, 3.2);
    }
    if (built && this.scorch < 1 && (sacred || (p.faith && this.radius >= 12))) {
      const kind: Building = !sacred ? 'civic' : p.faith!.kind === 'ancestral' ? 'shrine' : 'temple';
      this.great(kind, layout.sacred, sacred ? 'shrine' : 'hall');
      this.clear(layout.sacred, 2.9);
    }
    if (built && this.scorch < 1 && p.polity && this.radius >= 11) {
      this.great(p.settlement?.capital && !this.modern ? 'palace' : 'hall', layout.hall, 'hall');
      this.clear(layout.hall, 3);
    }
    if (built) this.works();
    const farthest = this.radius;
    const homes: { plot: Plot; prop: Prop }[] = [];
    const shells: Plot[] = [];
    // The first plots of each kind take the town's single institutions, so they stay put as it grows.
    const wanted: { kind: Building; site: Site; from: number; every: number }[] = [];
    if (built) {
      wanted.push({ kind: 'market', site: 'market', from: 3, every: 41 });
      if (has('writing') && p.health.literacy > 0.05) wanted.push({ kind: 'school', site: 'school', from: 6, every: 47 });
      if (has('germ-theory')) wanted.push({ kind: 'hospital', site: 'hospital', from: 8, every: 67 });
      if (has('pottery') && !this.industrial) wanted.push({ kind: 'kiln', site: 'kiln', from: Math.min(9, this.radius * 0.6), every: 53 });
      if (this.industrial && p.economy.industryShare > 0.04) wanted.push({ kind: 'factory', site: 'mill', from: Math.min(10, this.radius * 0.6), every: 0 });
      if ((has('copper') || has('iron')) && this.earth.resources[p.cell]) wanted.push({ kind: 'mine', site: 'mine', from: this.radius * 0.8, every: 0 });
      if (p.keeps.length) wanted.push({ kind: 'pen', site: 'pen', from: this.radius * 0.75, every: 61 });
    }
    const done = new Set<Building>();
    for (const plot of layout.plots) {
      if (plot.dist > this.reach) break;
      if (!this.free(plot)) continue;
      const key = plot.key;
      const level = this.depth(plot.u, plot.v);
      if (this.rise && level > -0.5) {
        // Drowned quarters: roofs and broken walls in the shallows.
        const left = roll(key, 31);
        if (left < 0.7) this.add(this.dwelling(plot), plot.u, plot.v, { quarter: plot.quarter, drowned: true });
        else if (left < 0.92) this.add('ruin', plot.u, plot.v, { drowned: true });
        continue;
      }
      // The ground behind a sea wall is kept clear, and water cuts some corners off altogether.
      if ((this.seawall && level > -1.9) || (this.rise && this.paths.node(plot, 5) < 0)) continue;
      if (plot.dist > farthest) {
        // Streets that emptied long ago.
        if (roll(key, 8) < (this.dark || this.scorch ? 0.65 : 0.3)) this.add('ruin', plot.u, plot.v, { charred: this.scorch > 0.5 });
        continue;
      }
      if (this.ruined) {
        if (roll(key, 8) < 0.6 + 0.25 * this.scorch) {
          this.add('ruin', plot.u, plot.v, { charred: this.scorch > 0.5 });
          shells.push(plot);
        } else if (roll(key, 9) < 0.5 && this.scorch < 0.5) this.add('tree', plot.u, plot.v);
        continue;
      }
      // After the bomb people live in the gaps between the shells of what stood there.
      if (this.scorch && roll(key, 11) < 0.72 * this.scorch) {
        if (roll(key, 12) < 0.8) this.add('ruin', plot.u, plot.v, { charred: this.scorch > 0.5 });
        continue;
      }
      // In a dark age whole plots have fallen in and gone back to weeds.
      if (this.dark && roll(key, 13) < 0.42) {
        if (roll(key, 14) < 0.65) this.add('ruin', plot.u, plot.v);
        else this.add('tree', plot.u, plot.v);
        continue;
      }
      if (this.past.burned && roll(key, 10) < 0.12) {
        this.add('ruin', plot.u, plot.v);
        continue;
      }
      const next = wanted.find((w) => plot.dist >= w.from && (!done.has(w.kind) || (w.every && dense && !plot.back && key % w.every === 0)));
      if (next) {
        done.add(next.kind);
        this.raise(next.kind, plot, next.site);
        continue;
      }
      if (this.industrial && !this.modern && plot.dist > OLD_QUARTER && roll(key, 57) < p.economy.industryShare * 0.2) {
        this.raise('factory', plot, 'mill');
        continue;
      }
      // Villages are loose; towns fill the gaps behind the street fronts.
      const within = plot.dist < OLD_QUARTER && Boolean(p.settlement?.walled);
      const crowding = plot.back
        ? (within || dense ? 0.75 : this.radius >= 11 ? 0.4 : 0.12)
        : within ? 0.97 : 0.68 + Math.min(0.3, this.radius / 50);
      if (roll(key, 5) > crowding) {
        this.greenery(plot);
        continue;
      }
      const kind = this.dwelling(plot);
      if (kind === 'office') this.raise(kind, plot, 'office', { quarter: plot.quarter });
      else {
        const prop = this.add(kind, plot.u, plot.v, { quarter: plot.quarter });
        homes.push({ plot, prop });
      }
    }
    for (const { plot, prop } of homes) {
      const at = this.door(plot);
      this.addSite('home', at);
      if (prop.key % 3 === 0) this.addSite('workshop', at);
      if (has('writing') && prop.key % 5 === 0) this.addSite('office', at);
      if (!this.modern && prop.kind !== 'terrace') this.add('yard', plot.u, plot.v, { quarter: plot.quarter });
      if (prop.key % 11 === 0 && !this.modern) this.add('laundry', (plot.u + at.u) / 2, (plot.v + at.v) / 2);
      if (prop.key % 13 === 1 && has('wheel')) this.add('cart', at.u + 0.2, at.v);
      // Gas lamps first, then electric ones.
      if ((this.industrial || (this.modern && p.has.electricity > 0.05)) && prop.key % 5 === 2) this.add('lamp', at.u, at.v);
    }
    if (this.ruined) {
      // Whoever is left shelters here and there among the shells, not all at one door.
      for (const plot of shells.filter((s) => s.dist < 18).sort((a, b) => a.key - b.key).slice(0, 12)) {
        const at = this.door(plot);
        this.addSite('home', at);
        this.addSite('square', at);
      }
      this.enclosure();
      return;
    }
    this.add(this.modern || this.industrial ? 'fountain' : 'well', 0.2, -0.2);
    this.addSite('square', { u: -0.9, v: 0.9 });
    this.addSite('market', { u: 1.2, v: 0.9 });
    if (this.radius >= 11) {
      this.raise('market', { u: 1.7, v: -1.2 }, 'market');
      if (this.radius >= 16) this.raise('market', { u: -1.6, v: 1.4 }, 'market');
    }
    if (this.track && this.track[0] <= 0 && this.track[1] >= 0) {
      const at = this.layout.at(0, 5.9);
      if (this.depth(at.u, at.v) < -1) this.raise('station', at, 'station');
    }
    if (has('pottery') && !this.industrial && !this.sites.has('kiln')) this.raise('kiln', this.layout.at(4, 2.5), 'kiln');
    if (p.keeps.length && !this.sites.has('pen')) this.raise('pen', this.layout.at(-5, 3), 'pen');
    if (sacred && !this.sites.has('shrine')) this.raise('shrine', this.layout.sacred, 'shrine');
    this.enclosure();
    this.extras();
    this.harbourWorks();
    this.laterWorks();
    this.dyke();
  }

  /** A great building stays where it was founded, even when the sea comes round it. */
  private great(kind: Building, at: Point, site?: Site, extra: Partial<Prop> = {}) {
    if (this.rise && this.depth(at.u, at.v) > -0.5) this.add(kind, at.u, at.v, { ...extra, drowned: true });
    else this.raise(kind, at, site, extra);
  }

  /** The wall against the risen sea, following the shore as it now is. */
  private dyke() {
    if (!this.seawall) return;
    const l = this.layout, sea = l.coasts.length > 0 || l.island > 0;
    const bridges = l.streets.filter((s) => s.bridge).flatMap((s) => s.points);
    const along = (at: (s: number) => Point, from: number, to: number, step: number) => {
      for (let s = from; s < to; s += step) {
        const a = at(s), b = at(s + step), u = (a.u + b.u) / 2, v = (a.v + b.v) / 2;
        // Along a broken shore the wall stands only where the water really comes.
        if (l.real && sea && Math.abs(l.seaDepth(u, v) + this.rise + 0.7) > 1.5) continue;
        if (Math.hypot(u, v) > 34 || this.depth(u, v) > 0.2 && l.riverDepth(u, v) < -0.3) continue;
        if (!sea && bridges.some((p) => Math.hypot(p.u - u, p.v - v) < 1.2)) continue;
        // Where the river comes out, the wall carries a flood gate across it.
        const gate = sea && l.riverDepth(u, v) > -0.3;
        this.add('seawall', u, v, { to: { u: (b.u - a.u) / 2, v: (b.v - a.v) / 2 }, label: gate ? 'gate' : '' });
      }
    };
    if (l.coasts.length) {
      for (const c of l.coasts) along((s) => l.shoreline(c, s, -this.rise - 0.7), -36, 36, 1.4);
    } else if (l.island) {
      along((a) => {
        const r = l.island + Math.sin(a * 5) * 1.4 - this.rise - 0.7;
        return { u: Math.cos(a) * r, v: Math.sin(a) * r };
      }, 0, 6.25, 0.1);
    } else {
      const off = l.stream!.width / 2 + this.rise * 0.4 + 0.7;
      for (const side of [-off, off]) along((s) => l.bank(s, side), -34, 34, 1.4);
    }
  }

  private dwelling(plot: Plot): Building {
    const p = this.place;
    const has = (t: PlaceContext['techniques'][number]) => p.techniques.includes(t);
    const old = plot.dist < OLD_QUARTER + 0.5;
    const dry = this.style.climate === 'desert';
    const traditional: Building = has('masonry') ? (dry || this.style.walls === 'mud' ? 'adobe' : 'cottage') : dry && has('pottery') ? 'adobe' : 'hut';
    const chance = roll(plot.key, 21);
    const income = p.economy.incomePerHead;
    const grand: Building = plot.quarter === 'rich' && has('masonry') ? 'villa' : traditional;
    if (this.modern) {
      if (old && chance < 0.84) return traditional;
      if (plot.quarter === 'poor' && income < 16000) return 'shack';
      if (income < 4000 && chance < 0.5) return plot.quarter === 'rich' ? 'villa' : chance < 0.25 ? 'shack' : traditional;
      if (plot.downtown && this.radius >= 16) return chance < 0.45 ? 'office' : income > 7000 && p.land.urban > 0.3 ? 'tower' : 'apartment';
      if (plot.dist > this.radius * 0.7) return plot.quarter === 'rich' ? 'villa' : chance < 0.65 ? traditional : 'apartment';
      return chance < 0.12 ? 'office' : chance < 0.8 ? 'apartment' : traditional;
    }
    if (plot.quarter === 'poor' && has('masonry') && chance < 0.6) return 'shack';
    const tall = this.radius >= 18 && (old || this.industrial) && (has('printing') || has('mathematics'));
    if (tall && chance < (this.industrial ? 0.75 : 0.45)) return 'terrace';
    return grand;
  }

  private greenery(plot: Plot) {
    const pick = roll(plot.key, 6);
    if (pick < 0.3 && this.style.climate !== 'desert') this.add('tree', plot.u, plot.v);
    else if (pick < 0.5 && !this.modern) this.add('garden', plot.u, plot.v);
    else if (pick < 0.58 && !this.modern) this.add('store', plot.u, plot.v);
    else if (pick < 0.66 && this.style.climate === 'desert') this.add('tree', plot.u, plot.v);
  }

  /** The walls stay round the old quarter long after the town has outgrown them. */
  private enclosure() {
    if (!this.place.settlement?.walled) return;
    for (const [i, piece] of this.layout.wall.entries()) {
      if (this.depth((piece.a.u + piece.b.u) / 2, (piece.a.v + piece.b.v) / 2) > -0.2) continue;
      const gone = this.ruined ? roll(this.key, i, 41) < 0.55 : this.modern && !piece.gate && roll(this.key, i, 42) < 0.45;
      if (gone) continue;
      this.add(piece.gate ? 'gate' : 'wall', (piece.a.u + piece.b.u) / 2, (piece.a.v + piece.b.v) / 2, {
        to: { u: (piece.b.u - piece.a.u) / 2, v: (piece.b.v - piece.a.v) / 2 },
        broken: this.ruined || ((this.modern || this.dark || this.scorch > 0) && roll(this.key, i, 43) < (this.modern ? 0.2 : 0.55)),
      });
    }
  }

  private extras() {
    const p = this.place;
    if (p.strife.plague) this.raise('tent', { u: 0.6, v: 2.1 }, 'hospital', { label: 'hospital' });
    if (p.strife.famine) this.raise('store', { u: 2.4, v: 0.6 }, 'market');
    if (p.strife.war) this.raise('store', { u: -1.6, v: 0.7 }, 'hall');
    if (this.camp && p.techniques.includes('pottery')) this.raise('kiln', { u: -4.5, v: 1.5 }, 'kiln');
    if (this.camp && p.faith && p.faith.kind !== 'secular') this.raise('shrine', { u: -1.4, v: -1.8 }, 'shrine');
    if (p.keeps.length && !this.sites.has('pen')) this.raise('pen', { u: -4.8, v: 2 }, 'pen');
    this.burialGround();
    if (this.camp && this.water && p.techniques.includes('boats')) this.harbourWorks();
  }

  /**
   * The dead lie on open ground of their own beyond the last houses, towards the near side of the
   * view where it can be had, so that nothing stands over those who gather there. The old stones are
   * at the back, and the front is left for new graves.
   */
  private burialGround() {
    const at = this.graveyard = this.plotForDead();
    // The mark of the ground is laid from its far corner, so that all who stand on it are drawn over it.
    if (at) this.add('grave', at.u - GRAVEYARD, at.v - GRAVEYARD, { label: 'ground' });
    const middle = at ?? { u: -this.radius - 1.5, v: 3.4 };
    for (const [row, v] of [-1.5, -0.6, 0.5, 1.5].entries()) {
      for (const u of [-1.5, -0.5, 0.5, 1.5]) {
        const spot = { u: middle.u + u, v: middle.v + v };
        if (this.wet(spot.u, spot.v)) continue;
        if (row < 2) this.add('grave', spot.u, spot.v);
        else this.addSite('burial', { u: spot.u + 0.28, v: spot.v + 0.27 });
      }
    }
  }

  private plotForDead(): Point | null {
    const maglev = this.future.has('maglev');
    const fits = (at: Point) => {
      for (const du of [-GRAVEYARD, 0, GRAVEYARD]) for (const dv of [-GRAVEYARD, 0, GRAVEYARD]) if (this.depth(at.u + du, at.v + dv) > -0.6) return false;
      const node = this.paths.nodes[this.paths.node(at, 12)];
      if (!node || !dryLine((u, v) => this.depth(u, v), node, at)) return false;
      if (this.place.transport.rail && Math.abs(this.layout.frame(at.u, at.v).d - 4.6) < GRAVEYARD * 2) return false;
      if (maglev) for (let t = -EXTENT; t <= EXTENT; t += 1) if (this.shades(at, this.maglev(t))) return false;
      return this.free(at) && this.props.every((p) => Math.abs(p.u - at.u) > GRAVEYARD + 0.6 || Math.abs(p.v - at.v) > GRAVEYARD + 0.6);
    };
    // In degrees round from the u axis; 45 is straight towards the viewer.
    for (const bearing of [45, 20, 70, -5, 95, -35, 125, 180, 270, 225]) {
      for (const beyond of [4.5, 6, 3.5]) {
        const angle = bearing * Math.PI / 180, r = this.reach + beyond;
        const at = { u: Math.cos(angle) * r, v: Math.sin(angle) * r };
        if (fits(at)) return at;
      }
    }
    return null;
  }

  /** Whether something standing at `p` would cover part of a burial ground at `ground`. */
  private shades(ground: Point, p: Point, spread = 0) {
    const du = p.u - ground.u, dv = p.v - ground.v, across = du - dv, down = du + dv;
    return Math.abs(across) < GRAVEYARD * 2 + 1.5 + spread && down > -GRAVEYARD * 2 - 1 - spread && down < GRAVEYARD * 2 + 5 + spread;
  }

  /** Steps from the centre towards a compass bearing until the water begins. */
  private shoreAt(angle: number): Point | null {
    for (let r = 1.5; r < EXTENT; r += 0.4) {
      const u = Math.cos(angle) * r, v = Math.sin(angle) * r;
      if (this.wet(u, v)) return { u: Math.cos(angle) * (r - 0.35), v: Math.sin(angle) * (r - 0.35) };
    }
    return null;
  }
  private harbourWorks() {
    if (!this.water) return;
    const p = this.place;
    const has = (t: PlaceContext['techniques'][number]) => p.techniques.includes(t);
    const r = this.layout.stream, c = this.layout.coasts[0];
    const toward = c ? Math.atan2(c.nv, c.nu) : r ? Math.atan2(r.nv, r.nu) : 0;
    if (!p.transport.port) {
      const at = has('boats') ? this.shoreAt(toward + 0.2) : null;
      if (at) this.add('boat', at.u + Math.cos(toward) * 1.2, at.v + Math.sin(toward) * 1.2);
      return;
    }
    for (let k = -3; k <= 3; k++) {
      const at = this.shoreAt(toward + k * 0.24);
      if (!at) continue;
      const out = { u: Math.cos(toward), v: Math.sin(toward) };
      this.add('dock', at.u + out.u * 0.4, at.v + out.v * 0.4);
      this.addSite('dock', { u: at.u - out.u * 0.7, v: at.v - out.v * 0.7 });
      if (k % 2) this.add('store', at.u - out.u * 0.9, at.v - out.v * 0.9);
      const wide = r && !c ? r.width * 0.45 : 2.8 + (k & 1);
      const boat: Building = k === -1 || (r && !c && r.width < 4) ? 'boat' : has('containers') ? 'container' : has('steam') ? 'steamer' : has('sail') ? 'ship' : 'boat';
      if (this.wet(at.u + out.u * wide, at.v + out.v * wide)) this.add(boat, at.u + out.u * wide, at.v + out.v * wide);
    }
  }

  /** Room for the very large structures of the centuries after today. */
  private works() {
    const mega = this.layout.mega, f = this.future;
    const give = (i: number, kind: Building, r: number, site?: Site) => {
      const at = mega[i];
      if (!at || !this.free(at) || this.depth(at.u, at.v) > -1.5) return false;
      this.raise(kind, at, site);
      this.clear(at, r);
      return true;
    };
    if (this.arcology) {
      let built = 0;
      // The next free spot takes the place of one the sea has reached.
      for (let i = 0; i < mega.length && built < 2; i++) if (give(i, 'arcology', 4.6, 'office')) built++;
    }
    if (f.has('vertical-farming')) give(2, 'farmtower', 2.8, 'field');
    if (f.has('fusion')) give(3, 'fusion', 3.4, 'mill');
    if (f.has('gene-medicine')) give(4, 'biodome', 3.2, 'hospital');
  }
  private laterWorks() {
    const f = this.future;
    const layout = this.layout;
    const open = (from: number, salt: number): Point | null => {
      for (let n = 0; n < 24; n++) {
        const angle = roll(this.key, salt, n) * 6.2832, u = Math.cos(angle) * from, v = Math.sin(angle) * from;
        if (this.depth(u, v) < -3 && !(this.graveyard && this.shades(this.graveyard, { u, v }, 5))) return { u, v };
      }
      return null;
    };
    if (this.spaceport) {
      const at = open(this.radius + 5, 91);
      if (at) this.add('pad', at.u, at.v, { label: f.has('space-colonies') ? 'elevator' : '' });
    }
    if (f.has('vertical-farming')) {
      for (let i = 0; i < 3; i++) {
        const at = open(this.radius * 0.7 + i * 2, 92 + i);
        if (at) this.add('farmtower', at.u, at.v);
      }
    }
    if (f.has('climate-engineering')) {
      for (let i = 0; i < 2; i++) {
        const at = open(this.radius + 2 + i * 2, 96 + i);
        if (at) this.add('scrubber', at.u, at.v);
      }
    }
    if (this.afloat && (layout.coasts.length || layout.island)) {
      const c = layout.coasts[0];
      const toward = c ? Math.atan2(c.nv, c.nu) : roll(this.key, 99) * 6.2832;
      for (let k = -3; k <= 3; k++) {
        const shore = this.shoreAt(toward + k * 0.3);
        if (!shore) continue;
        for (let ring = 0; ring < (k % 2 ? 2 : 3); ring++) {
          const out = 4.2 + ring * 4.2 + (k % 2 ? 1.6 : 0);
          const u = shore.u + Math.cos(toward) * out, v = shore.v + Math.sin(toward) * out;
          if (this.depth(u, v) > 2) this.add('platform', u, v);
        }
      }
    }
    if (f.has('maglev')) {
      for (let t = -EXTENT; t < EXTENT; t += 1.6) {
        const a = this.maglev(t), b = this.maglev(t + 1.6);
        const u = (a.u + b.u) / 2, v = (a.v + b.v) / 2;
        this.add('maglev', u, v, { to: { u: (b.u - a.u) / 2, v: (b.v - a.v) / 2 } });
      }
    }
  }

  private countryside() {
    const p = this.place, layout = this.layout;
    const poisoned = Boolean(p.wild?.fallout);
    if (p.grows.length && (p.population > 0)) {
      // Fields lie square to the town's own bearing.
      const share = Math.min(0.94, p.land.farmed * 2 + 0.15) * (this.future.has('vertical-farming') ? 0.35 : 1) * (poisoned ? 0.15 : 1);
      let sown = 0;
      for (let s = -40; s <= 40; s += 4.1) {
        for (let d = -40; d <= 40; d += 4.1) {
          const at = layout.at(s, d), dist = Math.hypot(at.u, at.v);
          if (dist < this.reach + 1.5 || dist > this.reach + 10 || this.depth(at.u, at.v) > -2) continue;
          const key = mix(this.key, Math.round(s * 10), Math.round(d * 10));
          if (roll(key, 6) > share || (this.graveyard && this.shades(this.graveyard, at, 1.5))) continue;
          this.add('field', at.u, at.v, { label: p.grows[key % p.grows.length] });
          this.addSite('field', at);
          sown++;
        }
      }
      if (!sown) {
        // Hemmed in by water, a town still tills the first dry corner beyond its houses.
        const corners = [-1, 1].flatMap((side) => [1, 3, 5].flatMap((out) => [3, 0, 6, -3, 9].map((d) => layout.at(side * (this.radius + out), d))));
        const at = corners.find((c) => this.depth(c.u, c.v) < -1.5);
        if (at) {
          this.add('field', at.u, at.v, { label: p.grows[0] });
          this.addSite('field', at);
        }
      }
    }
    const forest = Math.min(0.93, Math.max(0.06, p.land.forest)) * (poisoned ? 0.2 : 1);
    const inside = p.population > 0 || this.ruined ? this.reach + (p.grows.length ? 9 : 1.5) : 0;
    // On the map the woods further out belong to the country, which is drawn there.
    const outside = this.spot ? this.apron : Infinity;
    for (let i = 0; i < 5400; i++) {
      const u = roll(this.key, i, 61) * 90 - 45, v = roll(this.key, i, 62) * 90 - 45;
      const d = Math.hypot(u, v);
      if (d < inside || d > outside || this.depth(u, v) > -0.5 || (this.graveyard && this.shades(this.graveyard, { u, v }))) continue;
      const grove = 0.55 + Math.sin(u * 0.33) * Math.sin(v * 0.27) * 0.45;
      if (roll(this.key, i, 63) < forest * grove) this.add('tree', u, v);
      else if (i % 24 === 0) this.add('rock', u, v);
    }
  }
}
