/**
 * A town living through a sickness or a famine, laid out: which houses shut and when, who is helped
 * to bed or carried out, where the new graves are dug, the queue at the store and who takes to the
 * roads. Like a siege it is a story on its own clock (see `story.ts`), and all of it follows from the
 * town, what history says is killing there and the clock, so the picture and the sound agree.
 *
 * Nobody in it is anyone. The figures stand for a town's troubles; who of its people falls ill, dies
 * or leaves is decided elsewhere, and nothing here can touch history.
 */
import { mix, roll } from '../shared/rng.ts';
import { FAMINE_YEARS, PLAGUE_YEARS } from '../shared/scourge.ts';
import type { PlaceContext } from '../shared/world.ts';
import { along, clamp, clamp01, octant, type Way, way } from './battle.ts';
import type { Blow } from './blow.ts';
import type { Ground, Point, Prop } from './place.ts';
import { chapterAt, type Chapter, type Plot, startOf } from './story.ts';

export interface OrdealAt {
  kind: 'plague' | 'famine';
  /** What the sickness is called, if history has a name for it. */
  name?: string;
  /** The share of the people it kills. */
  dead: number;
  /** The year it struck, or 0 where history kept no record of it. */
  year: number;
  /** Years it lasts there. */
  lasts: number;
  /** The same for as long as it is the same outbreak, for telling its story once. */
  outbreak: number;
}

/** What a sickness or hunger with no record behind it is taken to be: a mild one. */
const UNRECORDED = 0.03;

/** What is killing in a place, the worst first. */
export function ordealsAt(place: PlaceContext): OrdealAt[] {
  const found: OrdealAt[] = [];
  for (const kind of ['plague', 'famine'] as const) {
    const known = place.scourges?.filter((s) => s.kind === kind) ?? [];
    if (known.length) {
      const worst = known.reduce((a, b) => (b.dead > a.dead ? b : a));
      found.push({ kind, name: worst.name, dead: worst.dead, year: worst.year, lasts: worst.lasts, outbreak: worst.outbreak });
    } else if (place.strife[kind]) {
      found.push({ kind, dead: UNRECORDED, year: 0, lasts: kind === 'plague' ? PLAGUE_YEARS : FAMINE_YEARS, outbreak: kind === 'plague' ? 0.5 : -0.5 });
    }
  }
  return found.sort((a, b) => b.dead - a.dead);
}

/** How bad it is, from 0 for one in fifty to 1 for nearly half and over. */
export const severity = (dead: number) => clamp01(Math.log(Math.max(0.02, dead) / 0.02) / Math.log(0.45 / 0.02));

const WEIGHT = ['mild', 'grave', 'terrible', 'ruinous'] as const;
export type Weight = (typeof WEIGHT)[number];
export const weigh = (dead: number): Weight => WEIGHT[dead < 0.05 ? 0 : dead < 0.12 ? 1 : dead < 0.25 ? 2 : 3];

const SICKNESS: Plot = [['comes', 0], ['spreads', 14], ['worst', 30], ['leaving', 52], ['after', 74]];
const HUNGER: Plot = [['wither', 0], ['bare', 14], ['worst', 30], ['leaving', 52], ['after', 74]];
/** A mild one drives nobody away, and is over sooner. */
const MILD_SICKNESS: Plot = [['comes', 0], ['spreads', 14], ['worst', 28], ['after', 46]];
const MILD_HUNGER: Plot = [['wither', 0], ['bare', 14], ['worst', 30], ['after', 48]];

/** Under this nobody takes to the roads. */
const STAYS = 0.2;

export function plotOf(at: OrdealAt): Plot {
  const mild = severity(at.dead) < STAYS;
  return at.kind === 'plague' ? (mild ? MILD_SICKNESS : SICKNESS) : mild ? MILD_HUNGER : HUNGER;
}

const SICK_LINES: Partial<Record<Chapter, string>> = { comes: 'the first cases', spreads: 'it spreads', worst: 'the worst of it', leaving: 'people are leaving', after: 'the worst is over' };
const HUNGER_LINES: Partial<Record<Chapter, string>> = { wither: 'the crops fail', bare: 'the stalls are bare', worst: 'the worst of it', leaving: 'people are leaving', after: 'the worst is over' };

const sentence = (line: string) => line[0].toUpperCase() + line.slice(1);

/** The line under a town's name: what it is, how bad and how far along. */
export function ordealLine(at: OrdealAt, chapter: Chapter): string {
  const weight = weigh(at.dead);
  if (at.kind === 'plague') return `${sentence(at.name ?? 'sickness')}, a ${weight} outbreak: ${SICK_LINES[chapter]}`;
  return `${weight === 'mild' ? 'A lean time' : `A ${weight === 'grave' ? 'hard' : weight} famine`}: ${HUNGER_LINES[chapter]}`;
}

export type SorrowKind =
  /** One who is ill, between two who help them along. */
  | 'helped'
  /** Two carrying the sick on a litter. */
  | 'litter'
  /** Two carrying one of the dead under a cloth. */
  | 'bier'
  /** The dead on a hand cart. */
  | 'deadcart'
  /** A white van, for the sick or the dead. */
  | 'ambulance'
  /** One down with it by their door. */
  | 'lying'
  | 'mourner'
  | 'digger'
  | 'nurse'
  | 'queuing'
  /** Whoever hands out what there is at the store. */
  | 'giving'
  | 'leaving'
  | 'handcart'
  | 'car';

export interface Sorrow {
  kind: SorrowKind;
  /** In art pixels from the town's middle, and the row it is drawn with. */
  x: number;
  y: number;
  depth: number;
  /** Which of eight ways it heads, in street coordinates. */
  heading: number;
  frame: number;
  key: number;
  alpha: number;
}

/** A house with its door shut on the sickness, or on nothing to eat. */
export interface Shut {
  prop: Prop;
  /** The second it shuts. */
  at: number;
}

/** A thing that stands, and from when. */
export interface Raised {
  kind: 'grave' | 'tent' | 'bones';
  x: number;
  y: number;
  depth: number;
  key: number;
  at: number;
}

interface Errand {
  kind: SorrowKind;
  way: Way;
  /** When it first sets out, and after when it no longer does. */
  from: number;
  until: number;
  /** Seconds from one setting out to the next. */
  every: number;
  /** Street widths in a second. */
  pace: number;
  key: number;
}

interface Standing {
  kind: SorrowKind;
  u: number;
  v: number;
  from: number;
  until: number;
  key: number;
}

/** Street widths from one in the queue to the next. */
const SPACE = 0.42;

const DWELLINGS: ReadonlySet<Prop['kind']> = new Set(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'office', 'tower']);

/** How far either side of its spot, and how high above it, a thing hides what is behind it. */
function hides(kind: Prop['kind']): [number, number] {
  switch (kind) {
    case 'field':
    case 'yard':
    case 'garden':
    case 'grave':
    case 'rock':
    case 'well':
    case 'store':
      return [0, 0];
    case 'landmark':
    case 'temple':
    case 'palace':
    case 'arcology':
      return [55, 120];
    case 'tower':
      return [22, 100];
    case 'apartment':
    case 'office':
      return [26, 58];
    case 'tree':
    case 'wall':
    case 'gate':
      return [13, 26];
    default:
      return [24, 38];
  }
}

export class Ordeal {
  readonly plot: Plot;
  /** How bad, 0 to 1. */
  readonly bad: number;
  /** Medicine that knows what it is fighting: masks, tents, white vehicles and shut shops. */
  readonly medicine: boolean;
  /** Where there are motors the sick and the dead go by van, and some leave by car. */
  readonly motors: boolean;
  readonly shut: Shut[] = [];
  readonly raised: Raised[] = [];
  /** Where the new graves are, in art pixels. Empty if there is nowhere to dig. */
  readonly burial: [number, number][] = [];
  /** The head of the queue, in art pixels, or null. */
  readonly store: [number, number] | null = null;
  /** The years its story spans, so that years racing by see it through (see `stories.ts`). */
  readonly spans: number;
  /** The war clock's reading at the story's first second, and nothing ever comes down on it. */
  since = 0;
  blow: Blow | null = null;
  private readonly errands: Errand[] = [];
  private readonly standing: Standing[] = [];
  private readonly flight: { way: Way; at: number; kind: SorrowKind; aside: number; pace: number; key: number }[] = [];
  private readonly shutAt = new Map<number, number>();
  private readonly queue: { way: Way; many: number } | null = null;
  private readonly key: number;
  private covers?: (readonly [number, number, number, number, number])[];

  constructor(readonly of: OrdealAt, readonly ground: Ground) {
    const place = ground.place;
    const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
    this.plot = plotOf(of);
    this.spans = of.lasts;
    this.bad = severity(of.dead);
    this.medicine = has('germ-theory');
    this.motors = place.has.car > 0 || has('automobile');
    this.key = mix(ground.key, Math.round(of.outbreak * 2));
    const bad = this.bad, key = this.key;
    const plague = of.kind === 'plague';
    const size = clamp(ground.radius / 15, 0.35, 1.4);
    const worst = startOf(this.plot, 'worst');
    const over = startOf(this.plot, 'after');
    const homes = this.close(plague, worst);
    const patches = this.digging(plague, size, worst, over);
    if (plague) this.sickbeds(homes, size, worst, over);
    this.burials(homes, patches, plague ? 1 + 9 * bad : 4 * bad, size, over);
    if (!plague) {
      const found = this.lineUp(size);
      if (found) {
        this.queue = found;
        const head = along(found.way, 0);
        const p = ground.project(head.u, head.v);
        this.store = [p.x, p.y];
        this.standing.push({ kind: 'giving', u: head.u - head.du * 0.5, v: head.v - head.dv * 0.5, from: startOf(this.plot, 'bare') - 2, until: Infinity, key: mix(key, 5) });
      }
      for (const [i, p] of (ground.sites.get('field') ?? ground.sites.get('wild') ?? []).entries()) {
        if (i % 3 !== 0 || this.raised.length > 120 || roll(key, i, 88) > bad * 0.7) continue;
        this.raise('bones', { u: p.u + 0.8, v: p.v + 0.4 }, mix(key, i, 89), worst - 6 + roll(key, i, 90) * 14);
      }
    }
    if (bad >= STAYS) this.escape(plague, size);
  }

  chapter(t: number): Chapter {
    return chapterAt(this.plot, t);
  }

  private px(u: number, v: number) {
    return this.ground.project(u, v);
  }

  private dry(p: Point) {
    return this.ground.depth(p.u, p.v) < -0.5;
  }

  /** Whether someone standing here is not hidden behind anything, so that they can be seen. */
  private inSight(at: Point): boolean {
    const q = this.px(at.u, at.v);
    const depth = at.u + at.v;
    this.covers ??= this.ground.props.flatMap((p) => {
      const [wide, high] = hides(p.kind);
      if (!wide) return [];
      const s = this.px(p.u, p.v);
      return [[s.x - wide, s.x + wide, s.y - high, s.y, p.u + p.v] as const];
    });
    return !this.covers.some(([x0, x1, y0, y1, d]) => d > depth + 0.2 && q.x > x0 && q.x < x1 && q.y - 5 > y0 && q.y - 5 < y1);
  }

  private streets(from: Point, to: Point): Way {
    const paths = this.ground.paths;
    return way([from, ...paths.route(from, to).map((id) => paths.nodes[id]), to]);
  }

  private raise(kind: Raised['kind'], p: Point, key: number, at: number) {
    if (!this.dry(p)) return;
    const q = this.px(p.u, p.v);
    this.raised.push({ kind, x: q.x, y: q.y, depth: p.u + p.v, key, at });
  }

  /**
   * Shuts houses, outwards from where it first showed. Returns the doorsteps of those shut, in the
   * order they shut.
   */
  private close(plague: boolean, worst: number): { at: number; door: Point; key: number }[] {
    const ground = this.ground, bad = this.bad, key = this.key;
    const dwellings = ground.props.filter((p) => DWELLINGS.has(p.kind) && p.label !== 'hospital' && !p.broken && !p.drowned && !p.charred);
    if (!dwellings.length) return [];
    const share = plague ? 0.035 + 0.77 * bad ** 1.4 : 0.02 + 0.55 * bad ** 1.4;
    const many = Math.min(dwellings.length, Math.max(plague ? 2 : 1, Math.round(share * dwellings.length)));
    // A sickness comes in somewhere and goes from door to door; hunger takes whom it takes.
    const first = dwellings[mix(key, 31) % dwellings.length];
    const reach = Math.max(4, ground.radius);
    const order = dwellings
      .map((p) => ({ p, rank: roll(p.key, key, 32) + (plague ? (Math.hypot(p.u - first.u, p.v - first.v) / reach) * 0.55 : 0) }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, many);
    const begins = plague ? 4 : startOf(this.plot, 'bare');
    const done = worst + 10;
    return order.map(({ p }, i) => {
      const at = begins + (done - begins) * ((i + roll(p.key, 33)) / many) ** 0.7;
      this.shut.push({ prop: p, at });
      this.shutAt.set(p.key, at);
      const paths = ground.paths;
      const street = paths.nodes[paths.node(p)] ?? p;
      const du = street.u - p.u, dv = street.v - p.v, long = Math.hypot(du, dv) || 1;
      const out = Math.min(1.05, long);
      return { at, door: { u: p.u + (du / long) * out, v: p.v + (dv / long) * out }, key: p.key };
    });
  }

  /**
   * Open ground for graves: the patches nearest the middle with nothing standing on them and no
   * street through them, filled one after another.
   */
  private digging(plague: boolean, size: number, worst: number, over: number): Point[] {
    const ground = this.ground, bad = this.bad, key = this.key;
    const many = Math.round((plague ? 4 + 74 * bad ** 1.3 : 2 + 40 * bad ** 1.3) * clamp(size, 0.6, 1.2));
    const CELL = 2;
    const taken = new Set<number>();
    const cell = (u: number, v: number) => (Math.floor(u / CELL) + 64) * 128 + Math.floor(v / CELL) + 64;
    for (const p of ground.props) {
      if (p.kind === 'rock') continue;
      const room = p.kind === 'field' ? 2.4 : p.kind === 'landmark' || p.kind === 'temple' || p.kind === 'arcology' ? 2.6 : p.kind === 'tree' ? 0.5 : 1.1;
      for (let u = p.u - room; u <= p.u + room + 0.01; u += room) for (let v = p.v - room; v <= p.v + room + 0.01; v += room) taken.add(cell(u, v));
    }
    const paths = ground.paths;
    const open = (u: number, v: number) => {
      for (const [du, dv] of [[0, 0], [-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
        const p = { u: u + du, v: v + dv };
        if (!this.dry(p) || taken.has(cell(p.u, p.v))) return false;
      }
      const near = paths.nodes[paths.node({ u, v }, 3)];
      return !near || Math.hypot(near.u - u, near.v - v) > 0.9;
    };
    const rings = ground.radius + 9;
    const patches: Point[] = [];
    // Away from the middle ring by ring, setting out on the side of the old graves.
    const toward = Math.atan2(3, -ground.radius);
    const wanted = Math.ceil(many / 24);
    // Where they can be seen, if there is such a place.
    for (const hidden of [false, true]) {
      for (let r = 3.5; r < rings && patches.length < wanted; r += 1.1) {
        const steps = Math.round(r * 4);
        for (let k = 0; k < steps && patches.length < wanted; k++) {
          const turn = ((k + 1) >> 1) * (k % 2 ? 1 : -1) * ((Math.PI * 2) / steps);
          const u = Math.cos(toward + turn) * r, v = Math.sin(toward + turn) * r;
          if (patches.some((p) => Math.hypot(p.u - u, p.v - v) < 3.4) || !open(u, v)) continue;
          if (hidden || [[0, 0], [-1, 0.6], [1, -0.6]].every(([du, dv]) => this.inSight({ u: u + du, v: v + dv }))) patches.push({ u, v });
        }
      }
    }
    if (!patches.length) patches.push(ground.site('burial', key));
    // The first graves are dug as it takes hold, and most as it is at its worst.
    const begins = startOf(this.plot, plague ? 'spreads' : 'worst') + 2;
    const done = over + 2;
    for (let i = 0; i < many; i++) {
      const patch = patches[Math.floor(i / 24) % patches.length];
      const n = i % 24;
      const u = patch.u - 1.2 + (n % 4) * 0.8 + (roll(key, i, 41) - 0.5) * 0.2;
      const v = patch.v - 1.25 + Math.floor(n / 4) * 0.5 + (roll(key, i, 42) - 0.5) * 0.14;
      this.raise('grave', { u, v }, mix(key, i, 43), begins + (done - begins) * ((i + 0.5) / many) ** 0.8);
    }
    for (const [i, patch] of patches.entries()) {
      const q = this.px(patch.u, patch.v);
      this.burial.push([q.x, q.y]);
      for (let m = 0; m < 1 + Math.round(2 * bad); m++) {
        this.standing.push({ kind: 'mourner', u: patch.u + 1.8 + roll(key, i, m, 44) * 0.8, v: patch.v - 0.9 + m * 0.75, from: begins + i * 5 + m * 3, until: Infinity, key: mix(key, i, m, 45) });
      }
      this.standing.push({ kind: 'digger', u: patch.u - 1.8, v: patch.v + 0.4, from: begins - 3 + i * 5, until: done, key: mix(key, i, 46) });
    }
    return patches;
  }

  /** The sick are helped or carried to where they can be nursed, and some lie where it took them. */
  private sickbeds(homes: { at: number; door: Point; key: number }[], size: number, worst: number, over: number) {
    const ground = this.ground, bad = this.bad, key = this.key;
    const ward = ground.site('hospital', key);
    if (this.medicine) {
      // Tents go up round the square as the beds run out.
      const tents = Math.round((1 + 7 * bad) * clamp(size, 0.6, 1.2));
      for (let i = 0; i < tents; i++) {
        const t = (i / tents) * Math.PI * 2 + 0.7, r = 2.3 + (i % 2) * 1.1;
        const p = { u: Math.cos(t) * r, v: Math.sin(t) * r };
        this.raise('tent', p, mix(key, i, 51), startOf(this.plot, 'spreads') + i * 2.4);
        this.standing.push({ kind: 'nurse', u: p.u + 0.7, v: p.v + 0.6, from: startOf(this.plot, 'spreads') + i * 2.4 + 2, until: over + 20, key: mix(key, i, 52) });
      }
    }
    if (!homes.length) return;
    const going = Math.round((1 + 11 * bad) * size);
    for (let i = 0; i < going; i++) {
      const home = homes[(i * 7) % homes.length];
      const way = this.streets(home.door, ward);
      if (way.length < 0.8) continue;
      const kind: SorrowKind = this.medicine ? (this.motors && i % 3 === 0 ? 'ambulance' : i % 2 ? 'litter' : 'helped') : i % 4 === 3 ? 'litter' : 'helped';
      this.errands.push({ kind, way, from: Math.min(home.at, 6 + i * 2.3), until: over - 6, every: 0, pace: kind === 'ambulance' ? 3.2 : kind === 'litter' ? 0.75 : 0.5, key: mix(key, i, 53) });
    }
    if (!this.medicine) {
      for (let i = 0; i < Math.round(8 * bad * size); i++) {
        const home = homes[(i * 11 + 3) % homes.length];
        this.standing.push({ kind: 'lying', u: home.door.u + 0.2, v: home.door.v + 0.2, from: Math.max(home.at, worst - 6) + roll(key, i, 54) * 6, until: over - 2, key: mix(key, i, 55) });
      }
    }
  }

  /** The dead are taken out to be buried, in the manner of the age. */
  private burials(homes: { at: number; door: Point; key: number }[], patches: Point[], load: number, size: number, over: number) {
    const ground = this.ground, key = this.key;
    const from = startOf(this.plot, this.of.kind === 'plague' ? 'spreads' : 'worst') + 1;
    const doors = homes.length ? homes.map((h) => h.door) : (ground.sites.get('home') ?? []);
    if (!doors.length || !patches.length) return;
    const many = Math.round(load * clamp(size, 0.5, 1.3));
    const wheel = ground.place.techniques.includes('wheel');
    for (let i = 0; i < many; i++) {
      const way = this.streets(doors[(i * 5 + 1) % doors.length], patches[i % patches.length]);
      if (way.length < 0.8) continue;
      const kind: SorrowKind = this.motors && this.medicine ? 'ambulance' : wheel && i % 2 === 0 ? 'deadcart' : 'bier';
      this.errands.push({ kind, way, from: from + i * 1.9, until: over - 2, every: 0, pace: kind === 'ambulance' ? 2.6 : 0.8, key: mix(key, i, 61) });
    }
  }

  /**
   * The queue for what is left in the store. It forms at the store or by a market, back along
   * whichever street shows the most of it.
   */
  private lineUp(size: number): { way: Way; many: number } | null {
    const ground = this.ground, key = this.key;
    const stores = ground.props.filter((p) => p.kind === 'store' && !p.drowned).map((p) => ({ u: p.u - 0.2, v: p.v + 0.8 }));
    const heads = [...stores, ...(ground.sites.get('market') ?? []).slice(0, 6), ...(ground.sites.get('square') ?? []).slice(0, 4)];
    const many = Math.round((6 + 40 * this.bad) * clamp(size, 0.5, 1.1));
    const long = many * SPACE;
    let best: Way | null = null;
    let score = 0;
    for (const [h, head] of heads.entries()) {
      if (!this.dry(head) || Math.hypot(head.u, head.v) > 9) continue;
      for (let i = 0; i < 6; i++) {
        const turn = 1.9 + (i * Math.PI * 2) / 6 + roll(key, h, i) * 0.3;
        const end = { u: head.u + Math.cos(turn) * long * 0.8, v: head.v + Math.sin(turn) * long * 0.8 };
        if (!this.dry(end)) continue;
        const found = this.streets(head, end);
        let seen = 0;
        for (let n = 0; n < many && n * SPACE <= found.length; n++) if (this.inSight(along(found, n * SPACE))) seen += n < 8 ? 2 : 1;
        // The store itself, if it is as good as anywhere.
        if (h < stores.length) seen += 4;
        if (seen > score) {
          score = seen;
          best = found;
        }
      }
    }
    return best && best.length > 1.5 ? { way: best, many: Math.min(many, Math.floor(best.length / SPACE)) } : null;
  }

  /** Out by the roads, with what they can carry. */
  private escape(plague: boolean, size: number) {
    const ground = this.ground, key = this.key, radius = ground.radius;
    const roads: Way[] = [];
    const turn = roll(key, 81) * Math.PI * 2;
    for (let i = 0; i < 6 && roads.length < 3; i++) {
      const a = turn + i * 2.2;
      const gather = { u: Math.cos(a) * radius * 0.2, v: Math.sin(a) * radius * 0.2 };
      const edge = { u: Math.cos(a) * (radius + 0.5), v: Math.sin(a) * (radius + 0.5) };
      if (!this.dry(edge)) continue;
      const beyond = { u: Math.cos(a) * (radius + 14), v: Math.sin(a) * (radius + 14) };
      const found = this.streets(gather, edge);
      const road = this.dry(beyond) ? way([...found.points, beyond]) : found;
      if (road.length > 4) roads.push(road);
    }
    if (!roads.length) return;
    const from = startOf(this.plot, 'leaving');
    const many = Math.round((plague ? 120 : 150) * ((this.bad - STAYS) / (1 - STAYS)) * clamp(size, 0.4, 1.3));
    const cars = ground.place.has.car;
    // A household at a time, walking together.
    for (let i = 0; i < many; i++) {
      const k = mix(key, i, 82), household = Math.floor(i / 4), group = mix(key, household, 83);
      const first = i % 4 === 0;
      const kind: SorrowKind = first && cars > 0.15 && household % 2 === 0 ? 'car' : first && ground.place.techniques.includes('wheel') ? 'handcart' : 'leaving';
      this.flight.push({
        way: roads[household % roads.length],
        // Most at once, then a thinning trickle; the first are already on their way as the chapter opens.
        at: from - 8 + roll(group, 1) ** 1.4 * 34 + (i % 4) * 0.5,
        kind,
        aside: (roll(k, 2) - 0.5) * 0.7,
        pace: kind === 'car' ? 2.4 : 0.7 + roll(group, 3) * 0.35,
        key: k,
      });
    }
  }

  // ---------------------------------------------------------------- at a second of the story

  /** How far along it is in emptying the streets and the market, 0 to 1. Some of it never comes back. */
  private grip(t: number): number {
    const rising = clamp01((t - 3) / (startOf(this.plot, 'worst') + 6 - 3));
    const eased = rising * rising * (3 - 2 * rising);
    return eased * (1 - 0.3 * clamp01((t - startOf(this.plot, 'after')) / 12));
  }

  /** The share of those who would be out of doors who are not. */
  emptied(t: number): number {
    const peak = this.of.kind === 'plague' ? 0.14 + 0.74 * this.bad : 0.08 + 0.66 * this.bad;
    return peak * this.grip(t);
  }

  /** Whether one of the town's own, who would be out of doors, keeps in. */
  keepsIn(key: number, t: number): boolean {
    return roll(key, 47) < this.emptied(t);
  }

  /** How much of its ordinary trade the market still does, 0 to 1. */
  trade(t: number): number {
    const lost = this.of.kind === 'plague' ? 0.4 + 0.58 * this.bad : 0.55 + 0.45 * this.bad;
    return 1 - lost * this.grip(t);
  }

  /** Whether a beast of the town's is still to be seen: hunger eats them, and sickness leaves them be. */
  beast(key: number, t: number): boolean {
    if (this.of.kind !== 'famine') return true;
    return roll(key, 48) >= (0.3 + 0.65 * this.bad) * this.grip(t);
  }

  /** Whether the house of this key is shut by now. */
  closed(key: number, t: number): boolean {
    return (this.shutAt.get(key) ?? Infinity) <= t;
  }

  /** The doors shut by now, in art pixels. */
  doors(t: number): [number, number][] {
    const found: [number, number][] = [];
    for (const { prop, at } of this.shut) {
      if (at > t) continue;
      const p = this.px(prop.u, prop.v);
      found.push([p.x, p.y]);
    }
    return found;
  }

  /** How many of the queue stand there. */
  queued(t: number): number {
    if (!this.queue) return 0;
    const bare = startOf(this.plot, 'bare');
    const grown = clamp01((t - bare + 2) / (startOf(this.plot, 'worst') - bare));
    const thinned = 1 - 0.55 * clamp01((t - startOf(this.plot, 'after') + 6) / 16);
    return Math.round(this.queue.many * grown * thinned);
  }

  /** Everyone and everything on the move or standing about at a second of the story. */
  figures(t: number): Sorrow[] {
    const found: Sorrow[] = [];
    const add = (kind: SorrowKind, u: number, v: number, du: number, dv: number, frame: number, key: number, alpha = 1) => {
      if (alpha <= 0.02 || this.ground.depth(u, v) > 0) return;
      const p = this.px(u, v);
      found.push({ kind, x: p.x, y: p.y, depth: u + v, heading: octant(du, dv), frame, key, alpha: Math.min(1, alpha) });
    };
    for (const e of this.errands) {
      if (t < e.from) continue;
      const takes = e.way.length / e.pace;
      const round = takes + 3 + roll(e.key, 1) * 6;
      const n = Math.floor((t - e.from) / round);
      if (e.from + n * round > e.until) continue;
      const gone = (t - e.from - n * round) * e.pace;
      if (gone > e.way.length) continue;
      const at = along(e.way, gone);
      add(e.kind, at.u, at.v, at.du, at.dv, Math.floor(t * 3 + e.key) & 1, e.key, Math.min(gone * 2, (e.way.length - gone) * 2, 1));
    }
    for (const s of this.standing) {
      if (t < s.from || t >= s.until) continue;
      add(s.kind, s.u, s.v, 1, 0, s.kind === 'digger' ? Math.floor(t * 1.8 + s.key) & 1 : 0, s.key, Math.min((t - s.from) / 1.2, (s.until - t) / 1.2));
    }
    if (this.queue) {
      // The line shuffles forward a place at a time.
      const step = (t * 0.28) % 1;
      const shuffle = Math.min(1, step * 3);
      const many = this.queued(t);
      for (let i = 0; i < many; i++) {
        const at = along(this.queue.way, (i + 1 - shuffle) * SPACE);
        const key = mix(this.key, i + Math.floor(t * 0.28), 91);
        add('queuing', at.u + (roll(key, 1) - 0.5) * 0.1, at.v + (roll(key, 2) - 0.5) * 0.1, -at.du, -at.dv, shuffle < 1 ? Math.floor(t * 6 + i) & 1 : 0, key, i === 0 ? 1 - shuffle * 0.8 : 1);
      }
    }
    for (const f of this.flight) {
      const gone = (t - f.at) * f.pace;
      if (gone <= 0 || gone >= f.way.length) continue;
      const at = along(f.way, gone);
      add(f.kind, at.u - at.dv * f.aside, at.v + at.du * f.aside, at.du, at.dv, Math.floor(gone * 3.2 + f.key) & 1, f.key, Math.min(gone, (f.way.length - gone) / 2.5));
    }
    return found;
  }
}
