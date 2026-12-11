/**
 * The harm the user does, watched up close. History does the harm all at once; this only shows it
 * coming about. Towns in view are held as they stood while history is asked what became of them, and
 * then what history took away is burned, shaken down or drowned in front of the viewer, in step with
 * the sound of it. Nothing here is kept or saved, and nothing here can touch history: leaving, going
 * back or doing anything else simply drops the show and leaves the towns as history has them.
 */
import { reachKm } from '../shared/acts.ts';
import { ERUPTION_BOOMS, METEOR_FALL, QUAKE, SMITE_STRIKE, TOLLS, WAVE } from '../shared/beats.ts';
import type { Spot } from '../shared/geography.ts';
import { distanceKm } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import type { Act, ActRecord } from '../shared/world.ts';
import { ASH, blot, bolt, burst, column, debris, DUST, fireball, flame, glow, SMUT, SOOT, splash } from './blaze.ts';
import type { Walker } from './day.ts';
import { type Brush, line, oval, rect } from './draw.ts';
import { Flood, floodReach } from './flood.ts';
import type { Ground, Prop } from './place.ts';
import { bucket, idOf, lone, type Slice, type TownArt, type Veil } from './renderer.ts';
import type { Stage } from './stage.ts';
import { canvas } from './terrain.ts';

export type Doom = 'smite' | 'meteor' | 'supervolcano' | 'earthquake' | 'deluge' | 'sea' | 'plague';

const DOOMS: ReadonlySet<string> = new Set(['smite', 'meteor', 'supervolcano', 'earthquake', 'deluge', 'sea', 'plague']);

/** Whether an act is one that can be watched. The gentler powers have nothing to show. */
export const isDoom = (kind: Act['kind']): kind is Doom => DOOMS.has(kind);

/** Seconds a show lasts, from the blow to the last of the smoke. */
export const LASTS: Record<Doom, number> = { smite: 36, meteor: 40, supervolcano: 40, earthquake: 26, deluge: 24, sea: 24, plague: 24 };

/** Seconds from the user's word to the first harm. */
export function lands(kind: Doom, weight = 1): number {
  switch (kind) {
    case 'smite':
      return SMITE_STRIKE;
    case 'meteor':
      return METEOR_FALL * weight;
    case 'supervolcano':
      return ERUPTION_BOOMS[0];
    case 'earthquake':
      return QUAKE.breaks;
    case 'deluge':
    case 'sea':
      return WAVE.starts;
    case 'plague':
      return TOLLS[0];
  }
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** What of a town is held while history is asked what became of it. */
export interface Standing {
  cell: number;
  spot: Spot;
  art: TownArt;
  stage: Stage;
}

/** One thing history took away, still to go. */
interface Fall {
  prop: Prop;
  sprite: Slice;
  charred: HTMLCanvasElement | null;
  x: number;
  y: number;
  bucket: number;
  /** Seconds into the show at which the blow reaches it, and at which it comes down. */
  hit: number;
  drop: number;
  burns: boolean;
  /** Roughly how high its roof stands. */
  high: number;
}

interface Runner {
  figure: Walker;
  u: number;
  v: number;
  du: number;
  dv: number;
  speed: number;
  /** When they take fright. */
  starts: number;
  /** When they go down, or never. */
  falls: number;
  /** Lost to sight, under the water or off the streets. */
  gone: number;
}

const HIGH: Partial<Record<Prop['kind'], number>> = {
  tent: 28, hut: 20, adobe: 26, cottage: 28, terrace: 38, villa: 34, shack: 18, apartment: 55, tower: 96, office: 55, factory: 46,
  temple: 62, palace: 66, hall: 44, school: 34, hospital: 40, civic: 52, market: 18, tree: 22, wall: 12, gate: 26, landmark: 100, kiln: 20, shrine: 30, arcology: 160,
};
/** What goes without anyone minding: it is only there to dress the ground. */
const IGNORED = new Set<Prop['kind']>(['yard', 'field', 'rock', 'grave', 'cart', 'laundry', 'lamp', 'garden', 'maglev']);
const HOMES = new Set<Prop['kind']>(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'tower', 'office', 'factory', 'hall', 'palace', 'school', 'hospital', 'temple', 'market', 'civic', 'landmark', 'store', 'kiln']);

/** Where a thing is from a town's middle, in its art pixels. */
export type Offset = (from: Spot, to: Spot) => [number, number];

/** One town living through it. */
class Victim implements Veil {
  commit: (() => void) | null = null;
  committed = -1;
  /** History left this one alone. */
  spared = false;
  falls: Fall[] = [];
  private rows = new Map<number, Fall[]>();
  /** When each thing that goes is quite gone. */
  private readonly sunk = new Map<Prop, number>();
  private readonly drowns = (prop: Prop) => this.t > (this.sunk.get(prop) ?? Infinity);
  private runners: Runner[] = [];
  private readonly sick = new Map<number, { x: number; y: number; at: number; key: number }[]>();
  private bearers: { from: { u: number; v: number }; to: { u: number; v: number }; at: number; figures: Walker[]; grave: Slice | null }[] = [];
  flood: Flood | null = null;
  floodTo = 0;
  floodFrom = 0;
  plague = false;
  /** The blow, from this town's middle, in art pixels. */
  readonly centre: [number, number];
  private cracks: number[][] = [];
  private seen = 0;
  private readonly shown: Walker[] = [];

  constructor(readonly was: Standing, private readonly show: Show, centre: [number, number]) {
    this.centre = centre;
  }

  get t() {
    return this.show.t;
  }
  private get kind() {
    return this.show.kind;
  }

  /** How far along the ground from the blow, counting the slant of the view. */
  private from(x: number, y: number) {
    return Math.hypot(x - this.centre[0], (y - this.centre[1]) * 2);
  }

  /** Sets what history took against what stood, and plans how each thing goes. */
  *plan(after: Stage, share: number, weather: Stage['weather']): Generator<void, void> {
    const before = this.was.stage;
    const ground = before.ground;
    const kind = this.kind;
    const key = mix(ground.key, this.show.seed);
    const there = new Set(after.ground.props.map(idOf));
    const gone = ground.props.filter((p) => !IGNORED.has(p.kind) && !p.drowned && !there.has(idOf(p)));
    this.plague = kind === 'plague' && after.place.strife.plague;
    const water = kind === 'deluge' || kind === 'sea';
    if (water && !after.ground.rise) {
      this.floodTo = floodReach(share);
      this.floodFrom = floodReach(this.show.floodBefore.get(this.was.cell) ?? 0);
      if (this.floodTo <= this.floodFrom + 0.5) this.floodTo = 0;
    } else if (water && after.ground.rise > ground.rise) this.floodTo = after.ground.rise + 3;
    const harmed = gone.some((p) => HOMES.has(p.kind));
    if (!harmed && !this.floodTo && !this.plague && !(kind === 'earthquake' || kind === 'supervolcano')) {
      this.spared = true;
      return;
    }
    if (this.floodTo) this.flood = new Flood(ground, bucket);

    const blow = lands(kind, this.show.weight);
    const every = Math.max(1, gone.length / 800);
    for (let i = 0; i < gone.length; i += every) {
      const prop = gone[Math.floor(i)];
      const sprite = lone(ground, weather, prop);
      if (!sprite) continue;
      const at = ground.project(prop.u, prop.v);
      const far = this.from(at.x, at.y);
      const a = roll(prop.key, key, 1), b = roll(prop.key, key, 2);
      let hit = blow, drop = blow + 1, burns = false;
      if (kind === 'smite') {
        hit = blow + far / 340 + a * 0.3;
        drop = hit + 1.3 + b * 3.6;
        burns = true;
      } else if (kind === 'meteor') {
        hit = blow + far / 620 + a * 0.12;
        drop = hit + 0.05 + b * b * 1.6;
        burns = a < 0.75;
      } else if (kind === 'supervolcano') {
        hit = blow + 0.4 + a * 4.2;
        drop = hit + 1.4 + b * 2.4;
        burns = a < 0.3;
      } else if (kind === 'earthquake') {
        hit = QUAKE.breaks + a * (QUAKE.still - QUAKE.breaks - 1.6);
        drop = hit + 0.15 + b * 1.1;
        burns = b < 0.07;
      } else if (this.flood) {
        // When the water gets there, rising from where it stood to where it will.
        const need = clamp01((this.flood.levelAt(prop.u, prop.v) - this.floodFrom) / Math.max(1, this.floodTo - this.floodFrom));
        hit = WAVE.starts + need * (WAVE.high - WAVE.starts);
        drop = hit + 1.2 + b * 3;
      } else {
        // A sickness knocks nothing down: what empties is left to fall into disrepair.
        hit = 6 + a * 9;
        drop = hit + 4 + b * 3;
      }
      const fall: Fall = { prop, sprite, charred: null, x: at.x, y: at.y, bucket: bucket(prop.u + prop.v), hit, drop, burns, high: HIGH[prop.kind] ?? 16 };
      this.falls.push(fall);
      this.sunk.set(prop, drop + 1.5);
      const row = this.rows.get(fall.bucket);
      if (row) row.push(fall);
      else this.rows.set(fall.bucket, [fall]);
      if (this.falls.length % 6 === 0) yield;
    }

    if (this.plague) this.sicken(before, after, weather);
    else this.scatter(before, after);
    if (kind === 'earthquake') {
      for (let i = 0; i < 9; i++) {
        let x = (roll(key, i, 21) - 0.5) * ground.radius * 26, y = (roll(key, i, 22) - 0.5) * ground.radius * 13;
        let a = roll(key, i, 23) * Math.PI * 2;
        const points = [x, y];
        for (let k = 0; k < 16; k++) {
          // It runs one way, jinking from side to side as it goes.
          const jink = a + (k % 2 ? 0.7 : -0.7) * (0.4 + roll(key, i, k, 25)) + (roll(key, i, k, 24) - 0.5) * 0.6;
          x += Math.cos(jink) * (6 + roll(key, i, k, 26) * 9);
          y += Math.sin(jink) * (3 + roll(key, i, k, 27) * 4.5);
          points.push(x, y);
        }
        this.cracks.push(points);
      }
    }
  }

  /** The people who are about, ready to run. */
  private scatter(before: Stage, after: Stage) {
    const ground = before.ground;
    const kind = this.kind;
    const walkers = before.walkers;
    const stride = Math.max(1, walkers.length / 420);
    const died = clamp01(1 - after.place.population / Math.max(1, before.place.population));
    const water = kind === 'deluge' || kind === 'sea';
    const blow = lands(kind, this.show.weight);
    for (let i = 0; i < walkers.length; i += stride) {
      const w = walkers[Math.floor(i)];
      const key = mix(w.p.key, this.show.seed, 31);
      // Those indoors come tumbling out of their doors.
      const door = w.indoors ? w.home : w;
      const u = door.u + (w.indoors ? (roll(key, 1) - 0.5) * 0.8 : 0), v = door.v + (w.indoors ? (roll(key, 2) - 0.5) * 0.8 : 0);
      if (ground.depth(u, v) > 0) continue;
      const p = ground.project(u, v);
      let du: number, dv: number;
      if (water && this.flood) {
        // Away from the water, towards where it is higher and drier.
        du = this.flood.levelAt(u + 1, v) - this.flood.levelAt(u - 1, v);
        dv = this.flood.levelAt(u, v + 1) - this.flood.levelAt(u, v - 1);
      } else if (kind === 'earthquake') {
        du = roll(key, 3) - 0.5;
        dv = roll(key, 4) - 0.5;
      } else {
        // Away from the blow: street coordinates from a direction on the page.
        const sx = p.x - this.centre[0], sy = (p.y - this.centre[1]) * 2;
        du = sx + sy;
        dv = sy - sx;
      }
      const len = Math.hypot(du, dv) || 1;
      const turn = (roll(key, 5) - 0.5) * 1.1;
      const cos = Math.cos(turn), sin = Math.sin(turn);
      const near = 1 - clamp01(this.from(p.x, p.y) / (ground.radius * 22));
      // Meteor and smiting are seen coming; the water is run from as it nears.
      let starts = kind === 'meteor' ? Math.max(0.3, blow - 1.2) + roll(key, 6) * 0.9 : blow + roll(key, 6) * 0.7;
      if (water && this.flood) starts = Math.max(0.4, WAVE.starts + clamp01((this.flood.levelAt(u, v) - this.floodFrom - 3) / Math.max(1, this.floodTo - this.floodFrom)) * (WAVE.high - WAVE.starts) + roll(key, 6));
      const chance = Math.min(0.75, died * (kind === 'earthquake' ? 1.1 : 0.55 + near * 0.8) + (water ? 0 : 0.06));
      const falls = !water && roll(key, 7) < chance ? (kind === 'meteor' ? blow + this.from(p.x, p.y) / 620 : starts + 0.4 + roll(key, 8) * (kind === 'earthquake' ? 4 : 3)) : Infinity;
      const plan = [{ ...w.plan[w.index], kind: 'travel' as const }];
      this.runners.push({
        figure: { ...w, plan, index: 0, indoors: false, ride: undefined, u, v, x: p.x, y: p.y, depth: u + v },
        u,
        v,
        du: (du * cos - dv * sin) / len,
        dv: (du * sin + dv * cos) / len,
        speed: (water ? 1.5 : 2.1) + roll(key, 9) * 1.3,
        starts,
        falls,
        gone: Infinity,
      });
    }
  }

  /** The streets empty, some lie where they fell sick, and the dead are carried out. */
  private sicken(before: Stage, after: Stage, weather: Stage['weather']) {
    const ground = before.ground;
    const walkers = before.walkers;
    const out = walkers.filter((w) => !w.indoors);
    const many = Math.min(80, out.length);
    for (let i = 0; i < many; i++) {
      const w = out[Math.floor((i * out.length) / many)];
      const row = bucket(w.depth);
      const lying = { x: w.x, y: w.y, at: 1.5 + roll(w.p.key, 51) * 9, key: w.p.key };
      const list = this.sick.get(row);
      if (list) list.push(lying);
      else this.sick.set(row, [lying]);
    }
    const homes = ground.sites.get('home') ?? [];
    const count = Math.min(9, Math.max(2, Math.round(ground.radius / 2)));
    for (let i = 0; i < count && homes.length && out.length; i++) {
      const home = homes[mix(ground.key, i, 53) % homes.length];
      const to = ground.site('burial', mix(ground.key, i, 54));
      const at = 1.2 + i * 1.25;
      const figures = [0, 1].map((k) => {
        const w = out[mix(i, k, 55) % out.length];
        return { ...w, plan: [{ ...w.plan[w.index], kind: 'travel' as const }], index: 0, indoors: false, ride: undefined };
      });
      const dig = { u: to.u + (roll(i, 56) - 0.5) * 2.4, v: to.v + (roll(i, 57) - 0.5) * 2.4 };
      const grave = lone(ground, weather, { kind: 'grave', u: dig.u, v: dig.v, key: mix(i, 58), variant: 0 });
      this.bearers.push({ from: home, to: dig, at, figures, grave });
    }
    this.plague = after.place.strife.plague;
  }

  /** Brings the town up to the moment: history's version takes over once the blow has landed. */
  step() {
    const t = this.t;
    if (this.committed < 0 && this.commit && t >= lands(this.kind, this.show.weight)) {
      this.commit();
      this.commit = null;
      this.committed = t;
      // History was slow to answer: nothing falls before its ruin is there to be left behind.
      const late = t - lands(this.kind, this.show.weight);
      if (late > 0.3) for (const f of this.falls) f.drop = Math.max(f.drop, t + 0.1 + (f.drop - f.hit) * 0.5);
    }
    const dt = Math.max(0, Math.min(0.1, t - this.seen));
    this.seen = t;
    if (this.flood) {
      const rise = smooth(WAVE.starts, WAVE.high, t);
      this.flood.set(this.floodFrom + (this.floodTo - this.floodFrom) * rise, t);
    }
    const ground = this.was.stage.ground;
    for (const r of this.runners) {
      if (t < r.starts || r.gone < Infinity) continue;
      if (t >= r.falls) {
        if (r.figure.plan[0].kind !== 'sleep') r.figure.plan[0] = { ...r.figure.plan[0], kind: 'sleep' };
        continue;
      }
      if (this.flood?.covers(r.u, r.v)) {
        r.gone = t;
        continue;
      }
      const u = r.u + r.du * r.speed * dt, v = r.v + r.dv * r.speed * dt;
      if (ground.depth(u, v) > -0.15) {
        // At the water's edge they turn along it.
        const du = r.du;
        r.du = -r.dv;
        r.dv = du;
        continue;
      }
      r.u = u;
      r.v = v;
      const p = ground.project(u, v);
      r.figure.x = p.x;
      r.figure.y = p.y;
      r.figure.depth = u + v;
      if (Math.hypot(u, v) > ground.radius + 6) r.gone = t;
    }
  }

  // ---------------------------------------------------------------- the veil

  stir(): number {
    // Traffic, herds and the smoke of hearths stop, and come back when it is over.
    const lasts = LASTS[this.kind];
    const blow = lands(this.kind, this.show.weight);
    return Math.max(1 - smooth(blow * 0.5, blow + 0.2, this.t), smooth(lasts - 6, lasts, this.t));
  }

  /** How far the town's own people are back about their business. */
  private calm() {
    const lasts = LASTS[this.kind];
    return smooth(this.kind === 'plague' ? lasts - 5 : lasts - 10, lasts - 2, this.t);
  }

  crowd(walkers: Walker[]): Walker[] {
    if (!walkers.length) return walkers;
    const t = this.t;
    const list = this.shown;
    list.length = 0;
    const calm = this.calm();
    if (this.plague) {
      // Fewer and fewer are to be seen.
      const stays = 1 - 0.82 * smooth(1, 11, t) * (1 - calm);
      for (const w of walkers) if (roll(w.p.key, 61) < stays) list.push(w);
      return list;
    }
    if (t < 0.2) return walkers;
    for (const r of this.runners) {
      // The fallen are gathered up, and those who got away are not seen again.
      if (r.gone < Infinity || (calm > 0 && roll(r.figure.p.key, 63) < calm)) continue;
      list.push(r.figure);
    }
    if (calm > 0) {
      // Nobody goes about on top of the water.
      for (const w of walkers) if (roll(w.p.key, 64) < calm && !this.flood?.covers(w.u, w.v)) list.push(w);
    }
    return list;
  }

  under(c: Brush): void {
    const t = this.t, kind = this.kind;
    const blow = lands(kind, this.show.weight);
    const lasts = LASTS[kind];
    const alpha = c.globalAlpha;
    if (this.committed >= 0) {
      // The old ground gives way to the new a little at a time.
      const fade = 1 - smooth(this.committed + 0.2, this.committed + 3.2, t);
      if (fade > 0) {
        c.globalAlpha = alpha * fade;
        this.was.art.drawGround(c);
        c.globalAlpha = alpha;
      }
    }
    const [x, y] = this.centre;
    if ((kind === 'smite' || kind === 'meteor') && t > blow) {
      const heat = 1 - smooth(blow + 3, lasts - 4, t);
      const wide = (kind === 'meteor' ? 190 : 80) * smooth(blow, blow + 0.6, t);
      c.globalAlpha = alpha * (1 - smooth(lasts - 12, lasts - 1, t));
      const seed = this.show.seed;
      blot(c, '#1b120d80', x, y, wide * 1.1, seed, 0.3);
      blot(c, '#170e0ab8', x, y, wide * 0.7, seed + 1, 0.28);
      if (kind === 'meteor') {
        // Streaks of what was thrown out, the raised rim, and the pit with its heart still molten.
        for (let i = 0; i < 22; i++) {
          const a = roll(seed, i, 71) * Math.PI * 2;
          const from = wide * (0.45 + roll(seed, i, 72) * 0.2), to = wide * (0.9 + roll(seed, i, 73) * 0.9);
          line(c, i % 3 ? '#150d09a0' : '#5a4130a0', 1.5 + roll(seed, i, 74) * 4, x + Math.cos(a) * from, y + Math.sin(a) * from * 0.5, x + Math.cos(a) * to, y + Math.sin(a) * to * 0.5);
        }
        blot(c, '#6b4a32', x, y - 3, wide * 0.46, seed + 2, 0.16);
        blot(c, '#2a180e', x, y, wide * 0.4, seed + 3, 0.14);
        blot(c, '#100906', x, y + 4, wide * 0.31, seed + 4, 0.16);
        c.globalAlpha *= heat;
        blot(c, '#c4461a', x + 3, y + 8, wide * 0.19, seed + 5, 0.4);
        blot(c, '#ffb43a', x, y + 9, wide * 0.09 * (1 + 0.1 * Math.sin(t * 9)), seed + 6, 0.4);
      }
      c.globalAlpha = alpha;
    }
    if (kind === 'supervolcano' && t > blow) {
      // The ground splits open round the vent, with the fire showing through.
      const open = smooth(blow, blow + 2.5, t);
      const seed = this.show.seed;
      c.globalAlpha = alpha * (1 - smooth(lasts - 10, lasts - 1, t));
      blot(c, '#17100ecc', x, y, 120 * open, seed, 0.3);
      for (let i = 0; i < 11; i++) {
        let a = (i / 11) * Math.PI * 2 + roll(seed, i, 75), px = x, py = y;
        for (let k = 0; k < 7; k++) {
          a += (roll(seed, i, k, 76) - 0.5) * 1.5;
          const step = (13 + roll(seed, i, k, 77) * 20) * open;
          const qx = px + Math.cos(a) * step, qy = py + Math.sin(a) * step * 0.5;
          const wide = (7 - k) * open;
          line(c, '#a8321a', wide + 1.5, px, py, qx, qy);
          line(c, k < 3 ? '#ffb43a' : '#e8641f', Math.max(0.8, wide * 0.45), px, py, qx, qy);
          px = qx;
          py = qy;
        }
      }
      blot(c, '#c4461a', x, y, 52 * open, seed + 1, 0.3);
      blot(c, '#ffb43a', x, y + 2, 30 * open * (1 + 0.1 * Math.sin(t * 8)), seed + 2, 0.4);
      c.globalAlpha = alpha;
    }
    if (this.cracks.length && t > QUAKE.breaks) {
      const open = smooth(QUAKE.breaks, QUAKE.worst + 1.5, t);
      c.globalAlpha = alpha * (1 - smooth(lasts - 9, lasts - 1, t));
      for (const points of this.cracks) {
        const n = points.length / 2;
        for (let k = 0; k < Math.round((n - 1) * open); k++) {
          // Widest in the middle and a hair at either end.
          const wide = (1 - Math.abs(k - n / 2) / (n / 2)) * 5 * open + 0.7;
          const [ax, ay, bx, by] = points.slice(k * 2, k * 2 + 4);
          line(c, '#9a7d54', wide * 0.5 + 1, ax, ay + wide * 0.55, bx, by + wide * 0.55);
          line(c, '#241912', wide, ax, ay, bx, by);
          if (k % 5 === 2) line(c, '#241912', 1.2, bx, by, bx + (by - ay) * 2, by - (bx - ax) * 0.45);
        }
      }
      c.globalAlpha = alpha;
    }
    this.flood?.under(c);
  }

  row(c: Brush, row: number): void {
    const t = this.t, kind = this.kind;
    const list = this.rows.get(row);
    const alpha = c.globalAlpha;
    const dies = 1 - smooth(LASTS[kind] - 20, LASTS[kind] - 3, t);
    if (list) {
      for (const f of list) {
        const sinking = kind === 'plague' ? 0 : clamp01((t - f.drop) / (this.flood ? 2.4 : 1.1));
        if (kind === 'plague' && t >= f.drop) continue;
        if (this.committed >= 0 && sinking < 1) this.fell(c, f, t, sinking);
        if (f.burns && t >= f.hit) {
          // Flames take hold, are at their fiercest as the roof goes, and die down in the ruin.
          const grow = smooth(f.hit, f.hit + 1.2, t);
          const low = smooth(f.drop, f.drop + 1, t);
          const size = (8 + (f.prop.key % 14)) * grow * (1 - low * 0.45) * (0.25 + 0.75 * dies);
          if (size > 2) {
            const high = f.high * (1 - low) + 5 * low;
            if (f.prop.key % 3 !== 0 || low < 1) flame(c, f.x - 7 + (f.prop.key % 5), f.y - high * 0.55, size, t, f.prop.key);
            if (low < 0.9) flame(c, f.x + 6, f.y - high * 0.8, size * 0.8, t, f.prop.key + 7);
            if (f.prop.key % 2 === 0 && low < 0.9) flame(c, f.x + 1, f.y - high * 0.25, size * 0.65, t, f.prop.key + 13);
          }
        }
        if (sinking > 0) {
          if (this.flood) splash(c, f.x, f.y - 4, t - f.drop, f.prop.key, 12 + f.high * 0.12);
          else burst(c, f.x, f.y - 4, t - f.drop, f.prop.key, 15 + f.high * 0.25, f.burns ? SMUT : DUST);
        }
      }
    }
    this.flood?.row(c, row, this.drowns);
    // Those struck down by the sickness, lying in the street where it took them.
    const gone = 1 - this.calm();
    for (const s of this.sick.get(row) ?? []) {
      if (t < s.at) continue;
      c.globalAlpha = alpha * gone * smooth(s.at, s.at + 0.6, t);
      const side = s.key % 2 ? 1 : -1;
      const x = Math.round(s.x), y = Math.round(s.y);
      rect(c, '#00000038', x - 8, y - 1, 17, 3);
      rect(c, ['#6e5a80', '#7a4e3c', '#4f6a58', '#8a7a52'][s.key % 4], x - 5, y - 4, 10, 4);
      rect(c, '#d9d7a8', x + side * 7 - 2, y - 5, 4, 4);
      rect(c, '#3a2c22', x + side * 9 - 1, y - 6, 2, 3);
      rect(c, '#3f3a34', x - side * 8 - 1, y - 3, 4, 2);
    }
    c.globalAlpha = alpha;
  }

  /** A thing as it was, burning, shaking or on its way down. */
  private fell(c: Brush, f: Fall, t: number, sinking: number) {
    const { image, x, y } = f.sprite;
    const kind = this.kind;
    const base = Math.round(f.y) - y;
    const below = image.height - base;
    const height = Math.round(base * (1 - sinking * sinking));
    const struck = t >= f.hit;
    let dx = 0, lean = 0;
    if (kind === 'earthquake' && t > QUAKE.breaks * 0.6 && t < f.drop + 1) {
      dx = Math.sin(t * 34 + f.prop.key) * (struck ? 2.6 : 1.1);
      if (struck) lean = (f.prop.key % 2 ? 1 : -1) * (0.05 + sinking * 0.22);
    } else if (sinking > 0 && !this.flood) {
      lean = (f.prop.key % 2 ? 1 : -1) * sinking * 0.14;
    }
    const draw = (picture: HTMLCanvasElement) => {
      c.drawImage(picture, 0, 0, image.width, height + below, x + dx, f.y - height, image.width, height + below);
    };
    c.save();
    if (lean) {
      c.translate(f.x, f.y);
      c.transform(1, 0, lean, 1, 0, 0);
      c.translate(-f.x, -f.y);
    }
    if (kind === 'plague') c.globalAlpha *= 1 - smooth(f.hit, f.drop, t);
    draw(image);
    if (struck && (f.burns || kind === 'supervolcano')) {
      const char = smooth(f.hit, f.drop, t) * (f.burns ? 0.85 : 0.6);
      if (char > 0.03) {
        f.charred ??= soot(image, kind === 'supervolcano' && !f.burns ? '#8b8682' : '#24120c');
        c.globalAlpha *= char;
        draw(f.charred);
      }
    }
    c.restore();
  }

  over(c: Brush): void {
    const t = this.t, kind = this.kind;
    const lasts = LASTS[kind];
    const dies = 1 - smooth(lasts - 18, lasts - 2, t);
    // Smoke stands over what burns, thinning as the fires go out.
    for (let i = 0; i < this.falls.length; i += 3) {
      const f = this.falls[i];
      if (!f.burns || t < f.hit + 0.4) continue;
      column(c, f.x, f.y - Math.min(40, f.high), t, f.prop.key, smooth(f.hit + 0.4, f.hit + 3, t) * (0.3 + 0.55 * dies) * (1 - smooth(lasts - 7, lasts, t)), 100 + (f.prop.key % 70), 30, i % 2 ? SOOT : SMUT, 5);
    }
    if (kind === 'supervolcano' || kind === 'earthquake') {
      for (let i = 1; i < this.falls.length; i += 7) {
        const f = this.falls[i];
        const age = t - f.drop;
        if (age > 0 && age < 7) column(c, f.x, f.y - 8, t * 0.6, f.prop.key, 0.5 * (1 - age / 7), 46, 34, kind === 'earthquake' ? DUST : ASH, 4);
      }
    }
    if (this.plague) this.burials(c, t);
  }

  private burials(c: Brush, t: number) {
    const ground = this.was.stage.ground;
    const alpha = c.globalAlpha;
    const gone = 1 - smooth(LASTS.plague - 6, LASTS.plague, t);
    for (const b of this.bearers) {
      const f = (t - b.at) / 9;
      if (f <= 0) continue;
      if (f >= 1) {
        // Another grave.
        if (b.grave) {
          c.globalAlpha = alpha * gone;
          c.drawImage(b.grave.image, b.grave.x, b.grave.y);
          c.globalAlpha = alpha;
        }
        continue;
      }
      const u = b.from.u + (b.to.u - b.from.u) * f, v = b.from.v + (b.to.v - b.from.v) * f;
      const p = ground.project(u, v);
      const step = Math.floor(t * 4) & 1;
      c.globalAlpha = alpha * smooth(0, 0.08, f);
      for (const side of [-1, 1]) {
        const x = p.x + side * 9, y = p.y + side * 3;
        rect(c, '#2d2a2e', x - 3, y - 11, 6, 8);
        rect(c, '#c7a98a', x - 2, y - 15, 4, 4);
        rect(c, '#2d2a2e', x - 3, y - 16, 6, 2);
        rect(c, '#221f22', x - 2 + step * side, y - 3, 2, 4);
        rect(c, '#221f22', x + 1 - step * side, y - 3, 2, 4);
      }
      // The one they carry, under a cloth.
      line(c, '#e9e3d4', 4.5, p.x - 7, p.y - 11, p.x + 7, p.y - 6);
      line(c, '#a79f8e', 1.5, p.x - 7, p.y - 9, p.x + 7, p.y - 4);
      c.globalAlpha = alpha;
    }
  }
}

function soot(image: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const dark = canvas(image.width, image.height);
  const c = dark.getContext('2d')!;
  c.drawImage(image, 0, 0);
  c.globalCompositeOperation = 'source-atop';
  c.fillStyle = color;
  c.fillRect(0, 0, dark.width, dark.height);
  return dark;
}

interface Show {
  kind: Doom;
  act: Act;
  weight: number;
  seed: number;
  /** Where it was aimed. Null for the sea, which comes everywhere. */
  target: Spot | null;
  /** The year of history it was done in. */
  year: number;
  /** How many things had been done to the world before it. */
  actsBefore: number;
  record: ActRecord | null;
  braced: number;
  struck: number;
  /** Seconds since it was struck; negative before. */
  t: number;
  floodBefore: Map<number, number>;
  victims: Map<number, Victim>;
}

/** What the sky needs to know to be drawn over the picture. */
export interface Sky {
  width: number;
  height: number;
  dpr: number;
  /** Screen pixels for one art pixel. */
  z: number;
  /** Where a place is on screen. */
  at: (spot: Spot) => [number, number];
}

/** The one thing being done to the world in front of the viewer, if any. */
export class Disasters {
  private show: Show | null = null;
  private serial = 0;

  /** What is being watched, for tests and for measuring. */
  get watching(): { kind: Doom; t: number; towns: number; falls: number } | null {
    const s = this.show;
    if (!s) return null;
    let falls = 0;
    for (const v of s.victims.values()) falls += v.falls.length;
    return { kind: s.kind, t: s.t, towns: s.victims.size, falls };
  }

  /**
   * The user is about to do something. The towns in reach keep their look until it is known what
   * becomes of them.
   */
  brace(act: Act, weight: number, target: Spot | null, towns: readonly Standing[], offset: Offset, flood: (cell: number) => number, year: number, acts: number, now: number): void {
    this.end();
    if (!isDoom(act.kind)) return;
    const show: Show = { kind: act.kind, act, weight, seed: mix(++this.serial, Math.floor(year)), target, year, actsBefore: acts, record: null, braced: now, struck: 0, t: -1, floodBefore: new Map(), victims: new Map() };
    const reach = reachKm(act);
    for (const town of towns) {
      if (act.kind !== 'sea' && distanceKm(act.cell, town.cell) > reach + 30) continue;
      show.floodBefore.set(town.cell, flood(town.cell));
      const centre = target && act.kind !== 'sea' ? offset(town.spot, target) : ([0, 0] as [number, number]);
      show.victims.set(town.cell, new Victim(town, show, centre));
    }
    this.show = show;
  }

  /** History has done it: from this moment it is seen and heard. */
  strike(record: ActRecord, now: number): void {
    const show = this.show;
    if (!show || show.record) return;
    show.record = record;
    show.year = record.year;
    show.struck = now;
    show.t = 0;
  }

  /** Whether a town is being kept as it stood until the blow reaches it. */
  holds(cell: number): boolean {
    const v = this.show?.victims.get(cell);
    return v !== undefined && v.committed < 0 && !v.commit;
  }

  /** An answer about a held town that was given before the deed was done, and so says nothing of it. */
  early(cell: number, acts: number): boolean {
    return this.holds(cell) && acts <= this.show!.actsBefore;
  }

  /** Towns that must stay on show, where they were, whatever history now says is there. */
  held(): { cell: number; spot: Spot }[] {
    return this.show ? [...this.show.victims.values()].map((v) => ({ cell: v.was.cell, spot: v.was.spot })) : [];
  }

  /**
   * History's new account of a held town has been painted. `commit` puts it up; it is called when the
   * blow lands, or at once if nothing happened there.
   */
  *take(cell: number, after: Stage, share: number, commit: () => void): Generator<void, void> {
    const show = this.show;
    const victim = show?.victims.get(cell);
    if (!show || !victim) {
      commit();
      return;
    }
    yield* victim.plan(after, share, victim.was.stage.weather);
    // The show may have been dropped while this was being worked out.
    if (this.show !== show || victim.spared) {
      show.victims.delete(cell);
      commit();
      return;
    }
    victim.commit = commit;
  }

  /** Drops the show. Whatever history has painted goes up as it is. */
  end(): void {
    const show = this.show;
    this.show = null;
    if (!show) return;
    for (const v of show.victims.values()) {
      v.commit?.();
      v.commit = null;
    }
  }

  /** Moves it on. `year` is history's, and `acts` what has been done to this world. */
  update(now: number, year: number, acts: readonly ActRecord[] | undefined): void {
    const show = this.show;
    if (!show) return;
    if (!show.record) {
      // Never struck: history refused, or never answered.
      if (now - show.braced > 8000) this.end();
      return;
    }
    // A frame is stamped as it begins, so its time can be a little earlier than that of a strike just made.
    show.t = Math.max(0, (now - show.struck) / 1000);
    const record = show.record;
    const undone = acts && !acts.some((a) => a.step === record.step && a.year === record.year && a.title === record.title);
    // Over, or the world has moved on from the day it happened.
    if (show.t > LASTS[show.kind] || year > show.year + 1.5 || year < show.year - 0.01 || undone) {
      this.end();
      return;
    }
    for (const v of show.victims.values()) v.step();
  }

  veil(cell: number): Veil | null {
    const show = this.show;
    const v = show?.record ? show.victims.get(cell) : undefined;
    return v && (v.commit || v.committed >= 0) ? v : null;
  }

  /** How strongly a town still shows that history has moved elsewhere: it fades as the show closes. */
  leaving(cell: number): number {
    const show = this.show;
    if (!show?.record || !show.victims.has(cell)) return 1;
    return 1 - smooth(LASTS[show.kind] - 5, LASTS[show.kind] - 0.3, show.t);
  }

  /** How hard the ground shakes just now, in screen pixels. */
  shake(z: number): [number, number] {
    const show = this.show;
    if (!show?.record) return [0, 0];
    const t = show.t;
    let amp = 0;
    const jolt = (at: number, size: number, lasts: number) => (t >= at ? size * Math.max(0, 1 - (t - at) / lasts) ** 2 : 0);
    if (show.kind === 'earthquake') amp = 11 * smooth(0.2, QUAKE.worst, t) * (1 - smooth(3.4, QUAKE.still, t));
    else if (show.kind === 'meteor') amp = jolt(lands('meteor', show.weight), 22, 1.8);
    else if (show.kind === 'smite') amp = jolt(SMITE_STRIKE, 8, 0.8);
    else if (show.kind === 'supervolcano') for (const at of ERUPTION_BOOMS) amp = Math.max(amp, jolt(at, at === ERUPTION_BOOMS[0] ? 12 : 8, 1.1));
    else if (show.kind === 'deluge' || show.kind === 'sea') for (const at of WAVE.crashes) amp = Math.max(amp, jolt(at, 3, 0.7));
    amp *= Math.max(0.5, Math.min(1.4, z / 2.5));
    if (amp < 0.5) return [0, 0];
    return [Math.round(Math.sin(t * 61) * amp), Math.round(Math.sin(t * 47 + 1.3) * amp * 0.7)];
  }

  /** What is over the whole picture: the sky's light and dark, and what comes out of it. */
  sky(c: Brush, view: Sky): void {
    const show = this.show;
    if (!show?.record) return;
    const { width: W, height: H, dpr, z } = view;
    const t = show.t, kind = show.kind, lasts = LASTS[kind];
    const blow = lands(kind, show.weight);
    const out = 1 - smooth(lasts - 8, lasts, t);
    const [x, y] = show.target ? view.at(show.target) : [W / 2, H / 2];
    const s = Math.max(0.55, Math.min(2.2, z / 2.4));
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 1;
    c.imageSmoothingEnabled = false;
    const wash = (color: string, alpha: number) => {
      if (alpha <= 0.004) return;
      c.globalAlpha = Math.min(1, alpha);
      c.fillStyle = color;
      c.fillRect(0, 0, W, H);
      c.globalAlpha = 1;
    };
    /** The glare of the fires of every town in view, added over the dark. */
    const glare = (strength: number) => {
      for (const v of show.victims.values()) {
        const [tx, ty] = view.at(v.was.spot);
        for (let i = 0; i < v.falls.length; i += 4) {
          const f = v.falls[i];
          if (!f.burns || t < f.hit) continue;
          const fx = tx + f.x * z, fy = ty + (f.y - 14) * z;
          if (fx < -80 || fx > W + 80 || fy < -60 || fy > H + 60) continue;
          const left = 1 - 0.85 * smooth(f.drop, f.drop + 7, t);
          glow(c, fx, fy, 34 * z * (0.5 + 0.5 * left), strength * left * smooth(f.hit, f.hit + 1.5, t) * (0.8 + 0.2 * Math.sin(t * 13 + i)));
        }
      }
    };

    if (kind === 'smite') {
      wash('#1a1024', 0.42 * smooth(0, 0.3, t) * (1 - smooth(3, 12, t)));
      glare(0.5 * out);
      if (t < 1.5) {
        const life = t < SMITE_STRIKE ? 0 : 1 - smooth(SMITE_STRIKE + 0.45, 1.5, t);
        if (t < SMITE_STRIKE) {
          // A thread of light feels for its mark.
          const f = t / SMITE_STRIKE;
          c.globalAlpha = f;
          bolt(c, x, y * f * f, -20, 3 * s, Math.floor(t * 30), '#fff6c8');
          oval(c, '#fff2b0', x, y, 26 * s * f, 11 * s * f);
        } else if (life > 0) {
          c.globalAlpha = life;
          const seed = Math.floor(t * 24);
          bolt(c, x, y, -20, 46 * s * (0.4 + life), seed, '#ff7a1c');
          bolt(c, x, y, -20, 26 * s * (0.4 + life), seed, '#ffd24a');
          bolt(c, x, y, -20, 9 * s, seed, '#fffbe6');
          bolt(c, x + 20 * s, y - 70 * s, -20, 5 * s, seed + 3, '#ffe9a0');
          for (let i = 0; i < 7; i++) flame(c, x + (i - 3) * 15 * s * (1 + (t - SMITE_STRIKE) * 2), y + 6 * s, (38 - Math.abs(i - 3) * 6) * s, t, i);
          glow(c, x, y, 230 * s, life);
        }
        c.globalAlpha = 1;
      }
      burst(c, x, y, t - SMITE_STRIKE, show.seed, 90 * s, SMUT, 2.4);
      debris(c, x, y, t - SMITE_STRIKE, show.seed, 36, 130 * s, ['#ffd24a', '#ff7a1c', '#3a2c26']);
      if (t >= SMITE_STRIKE) wash('#fff6d8', 0.85 * (1 - smooth(SMITE_STRIKE, SMITE_STRIKE + 0.5, t)));
      column(c, x, y - 20 * s, t * 0.8, show.seed, 0.85 * smooth(0.7, 3, t) * out, 330 * s, 110 * s, SOOT, 11);
    } else if (kind === 'meteor') {
      const big = show.weight > 1.1 ? 1.5 : show.weight > 0.95 ? 1.2 : 1;
      wash('#2a1712', 0.34 * smooth(blow, blow + 3, t) * out);
      glare(0.55 * out);
      if (t < blow) {
        const f = (t / blow) ** 1.25;
        // Down out of the top of the picture, on a slant.
        const sx = x + (y + 60) * 1.5, sy = -60;
        const at = (k: number): [number, number] => [sx + (x - sx) * k, sy + (y - sy) * k];
        // Its shadow, and the light of it on the ground.
        c.globalAlpha = 0.45 * f;
        oval(c, '#1a0f0a', x, y, (24 + 60 * f) * s * big, (11 + 26 * f) * s * big);
        c.globalAlpha = 1;
        wash('#ff9a3c', 0.16 * f);
        for (let i = 15; i >= 0; i--) {
          const k = f - i * 0.022;
          if (k < 0) continue;
          const [px, py] = at(k);
          const size = (44 - i * 2.1) * s * big;
          if (i > 7) column(c, px, py, t * 3 + i, i, 0.5, 20 * s, size * 1.2, SMUT, 3);
          else flame(c, px, py + size * 0.45, size * 0.85, t, i * 5);
        }
        const [px, py] = at(f);
        glow(c, px, py, 130 * s * big, 0.9);
        oval(c, '#ff8a28', px, py, 24 * s * big, 24 * s * big);
        oval(c, '#ffe08a', px - 3, py + 3, 16 * s * big, 16 * s * big);
        oval(c, '#3b2418', px + 4, py - 4, 11 * s * big, 10 * s * big);
      } else {
        const age = t - blow;
        // The wave runs out over the land.
        if (age < 1.9) {
          const r = (90 + age * 900) * s * big;
          const fade = 1 - age / 1.9;
          for (const [grow, color, thick] of [[1, '#fff1c8', 20], [0.9, '#e0a45c', 30], [0.76, '#8a684c', 22]] as const) {
            c.globalAlpha = fade * 0.9;
            c.strokeStyle = color;
            c.lineWidth = thick * s * fade + 2;
            c.beginPath();
            c.ellipse(x, y, r * grow, r * grow * 0.5, 0, 0, Math.PI * 2);
            c.stroke();
          }
          c.globalAlpha = 1;
        }
        // The fireball, and the cloud that climbs out of it.
        const swell = 1 - Math.exp(-age / 0.5);
        const hot = 1 - smooth(0.8, 3.4, age);
        const rise = 190 * s * big * (1 - Math.exp(-age / 2.2));
        const cap = 100 * s * big * (0.35 + 0.65 * swell);
        const cloud = (1 - smooth(blow + 10, lasts - 6, t)) * smooth(0, 0.25, age);
        column(c, x, y - 10, t * 0.7, show.seed, cloud * 0.95, rise + 40, 78 * s * big, SOOT, 12);
        fireball(c, x, y - rise - 18, cap * 0.85, t, show.seed, hot);
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2 + age * (i % 2 ? 0.25 : -0.2);
          const px = x + Math.cos(a) * cap * (0.45 + roll(i, 81) * 0.55);
          const py = y - rise - 20 + Math.sin(a) * cap * 0.34;
          burst(c, px, py, 0.55, show.seed + i, cap * 0.62 * cloud, i % 3 === 0 ? ASH : i % 3 === 1 ? SMUT : SOOT, 3);
        }
        if (hot > 0) {
          c.globalAlpha = hot;
          for (let i = 0; i < 9; i++) flame(c, x + (i - 4) * 19 * s * big, y + 4, (52 - Math.abs(i - 4) * 7) * s * big * (0.5 + hot * 0.5), t, i * 3);
          c.globalAlpha = 1;
          glow(c, x, y - rise * 0.5, 330 * s * big, hot);
        }
        debris(c, x, y, age, show.seed, 90, 250 * s * big, ['#ffb23a', '#e8641f', '#3a2c26', '#6b5444']);
        // Glowing stones come down after.
        for (let i = 0; i < 26; i++) {
          const delay = 0.4 + roll(show.seed, i, 83) * 3;
          const f = (age - delay) / 0.8;
          if (f < 0 || f > 1.7) continue;
          const px = x + (roll(show.seed, i, 84) - 0.5) * 900 * s, py = y + (roll(show.seed, i, 85) - 0.5) * 420 * s;
          if (f < 1) {
            line(c, '#ff9d3c', 3 * s, px + (1 - f) * 90, py - (1 - f) * 220, px + (1 - f) * 90 + 14, py - (1 - f) * 220 - 34);
            rect(c, '#fff0b0', px + (1 - f) * 90 - 2, py - (1 - f) * 220 - 2, 5, 5);
          } else {
            burst(c, px, py, (f - 1) * 0.8, i, 28 * s, SMUT, 0.6);
            glow(c, px, py, 46 * s, 1.7 - f);
          }
        }
        wash('#fffaf0', 0.98 * (1 - smooth(blow, blow + 0.7, t)));
        wash('#ff7a28', 0.34 * (1 - smooth(blow + 0.2, blow + 2.5, t)));
      }
    } else if (kind === 'supervolcano') {
      const dark = smooth(0.4, 3.5, t) * out;
      // The mountain, if it is in view, throwing itself into the sky.
      const up = smooth(ERUPTION_BOOMS[0], ERUPTION_BOOMS[0] + 3, t);
      if (up > 0 && out > 0) {
        glow(c, x, y, 260 * s, out);
        column(c, x, y - 34 * s, t * 1.4, show.seed, 0.95 * out, 520 * s * up, 190 * s, SOOT, 16);
        column(c, x + 30 * s, y - 26 * s, t * 1.7, show.seed + 5, 0.7 * out, 340 * s * up, 120 * s, SMUT, 10);
        fireball(c, x, y - 18 * s, 54 * s * up, t * 1.6, show.seed, out);
        for (let i = 0; i < 7; i++) {
          const h = mix(show.seed, i, 99);
          flame(c, x + ((h % 130) - 65) * s, y + (((h >>> 8) % 34) - 12) * s, (14 + ((h >>> 16) % 26)) * s * up * out, t, h);
        }
        for (const at of ERUPTION_BOOMS) debris(c, x, y - 20, t - at, show.seed + Math.floor(at * 10), 50, 270 * s, ['#ffb23a', '#e8441f', '#2c2420']);
      }
      wash('#241a1c', 0.56 * dark);
      glare(0.75 * out);
      for (const at of ERUPTION_BOOMS) if (t >= at) wash('#ff6a24', 0.3 * (1 - smooth(at, at + 0.6, t)));
      // Ash coming down on everything.
      const count = Math.round(520 * smooth(1, 6, t) * out);
      for (let i = 0; i < count; i++) {
        const h = mix(i, 91);
        const speed = 34 + (h % 50);
        const px = (((h % 1999) / 1999) * (W + 200) + Math.sin(t * 0.9 + i) * 14 + t * 18) % (W + 40);
        const py = (((h >>> 11) % 997) / 997 + (t * speed) / H) % 1;
        const size = i % 9 === 0 ? 4 : i % 3 === 0 ? 3 : 2;
        c.fillStyle = i % 41 === 0 ? '#ff9a4c' : i % 2 ? '#bdb6b2' : '#77706e';
        c.fillRect(px, py * H, size, size);
      }
    } else if (kind === 'earthquake') {
      wash('#b89c72', 0.2 * smooth(1, 2.5, t) * (1 - smooth(QUAKE.still, 14, t)));
      glare(0.4 * out);
    } else if (kind === 'deluge' || kind === 'sea') {
      const wet = smooth(0.2, 1.6, t) * out;
      wash('#28384a', (kind === 'deluge' ? 0.3 : 0.12) * wet);
      if (kind === 'deluge') {
        c.fillStyle = '#d4e0e8';
        for (let i = 0; i < 420; i++) {
          const h = mix(i, 93);
          const px = (((h % 1999) / 1999) * (W + 260) - t * 90 + 100000) % (W + 40);
          const py = ((((h >>> 11) % 997) / 997 + (t * (620 + (h % 200))) / H) % 1) * H;
          c.globalAlpha = 0.5 * wet;
          c.fillRect(px, py, 1.4, 9);
          c.fillRect(px - 1.6, py + 9, 1.4, 9);
        }
        c.globalAlpha = 1;
        // The sky splits once or twice.
        for (const at of WAVE.crashes) if (t >= at) wash('#eaf2ff', 0.35 * (1 - smooth(at, at + 0.35, t)));
      }
    } else {
      const sick = smooth(0.3, 3, t) * (1 - smooth(lasts - 7, lasts, t));
      wash('#4a5430', 0.24 * sick);
      wash('#1c1a20', 0.1 * sick);
      for (const at of TOLLS) if (t >= at) wash('#10100c', 0.14 * (1 - smooth(at, at + 1.2, t)));
      // Crows wheel over the town.
      for (const v of show.victims.values()) {
        const [tx, ty] = view.at(v.was.spot);
        for (let i = 0; i < 14; i++) {
          const a = t * (0.5 + roll(i, 95) * 0.4) + roll(i, 96) * 6.3;
          const px = tx + Math.cos(a) * (60 + roll(i, 97) * 190) * s, py = ty - 80 * s + Math.sin(a) * (24 + roll(i, 98) * 80) * s;
          const flap = Math.sin(t * 11 + i) * 4 * s;
          c.globalAlpha = sick;
          line(c, '#17151a', 2.4 * s, px - 7 * s, py - flap, px, py, px + 7 * s, py - flap);
        }
        c.globalAlpha = 1;
      }
    }
    c.globalAlpha = 1;
    c.setTransform(1, 0, 0, 1, 0, 0);
  }
}

/** Water still lying where history says a place is under, whether or not anyone saw it come. */
export class Waters {
  private readonly floods = new WeakMap<Ground, Flood>();

  veil(ground: Ground, share: number, time: number): Veil | null {
    // Where the sea has risen for good the ground itself is drawn under it.
    const level = ground.rise ? 0 : floodReach(share);
    if (level <= 0) return null;
    let flood = this.floods.get(ground);
    if (!flood) this.floods.set(ground, (flood = new Flood(ground, bucket)));
    flood.set(level, time);
    return {
      stir: () => 0,
      crowd: (walkers) => walkers.filter((w) => !flood.covers(w.u, w.v)),
      under: (c) => flood.under(c),
      row: (c, i) => flood.row(c, i),
      over: () => {},
    };
  }
}
