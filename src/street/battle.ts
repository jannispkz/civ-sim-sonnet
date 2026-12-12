/**
 * What every battle on show has in common, whether before a town, in open country or at sea (see
 * `siege.ts` and `field.ts`). Where each soldier stands is a function of the battle and its story's
 * clock, and nothing is kept, so the picture and the sound agree on where everything is and when it
 * happens. A soldier is the same one throughout: a side and a number.
 */
import { mix, roll } from '../shared/rng.ts';
import type { Arms } from '../shared/war.ts';
import { type Blow, caught } from './blow.ts';
import { Roll, type SideName } from './casualties.ts';
import type { Point } from './layout.ts';
import type { Prop } from './place.ts';
import { type Chapter, chapterAt, type Plot, startOf } from './story.ts';

export interface Side {
  id: number;
  name: string;
  /** Degrees: its own hue, by which it was given the colour it has on the map (see `wear.ts`). */
  hue: number;
}

/** What any battle is told. */
export interface Fought {
  arms: Arms;
  /** The army that came, and those who stood against it. */
  foe: Side;
  own: Side;
  /** The same for as long as it is the same battle, for scattering things the same way. */
  key: number;
}

export type UnitKind = 'spear' | 'archer' | 'gun' | 'officer' | 'bearer' | 'chief' | 'civil' | 'handcart' | 'car' | 'tank' | 'cannon' | 'fieldgun' | 'catapult' | 'ram' | 'tower' | 'walker' | 'ship';

/** How a soldier's picture is posed: two steps, taking aim, hands up, cheering, on the knees, lying. */
export const Pose = { still: 0, step: 1, aim: 2, yield: 3, cheer: 4, knees: 5, down: 6 } as const;

export interface Unit {
  kind: UnitKind;
  /** Whose: the attacker or enemy, the defenders, or nobody's. */
  side: SideName | 'none';
  /** In art pixels from the battle's middle, on the ground, and the row it is drawn with. */
  x: number;
  y: number;
  depth: number;
  /** How high above the ground it stands, as on a wall. */
  lift: number;
  /** Which of eight ways it faces, in street coordinates. */
  heading: number;
  frame: number;
  key: number;
  alpha: number;
  /** Which soldier of their side this is, or which ship of the fleet. */
  index?: number;
  /** Of a ship: how far it has gone under, 0 to 1. */
  sunk?: number;
}

/** Something that does not move: a tent, a banner, a barricade, a ladder or a campfire. */
export interface Fixture {
  kind: 'tent' | 'banner' | 'barricade' | 'sandbags' | 'ladder' | 'campfire' | 'wagon' | 'rubble' | 'flotsam' | 'whiteflag';
  side: SideName | 'none';
  x: number;
  y: number;
  depth: number;
  lift: number;
  heading: number;
  key: number;
  /** The seconds of the story between which it is there; all of them if unsaid. */
  from?: number;
  until?: number;
  /** When it passes to the other side, as a banner does when a town gives up. */
  turns?: number;
}

export interface Blaze {
  x: number;
  y: number;
  depth: number;
  /** Roughly how high the roof stands. */
  high: number;
  size: number;
  key: number;
  /** Only the smoke of what has burnt out is left. */
  cold: boolean;
  /** The building it has hold of. */
  prop?: Prop;
}

export type ShotKind = 'arrows' | 'stone' | 'ram' | 'clash' | 'musket' | 'cannon' | 'rifle' | 'shell' | 'tankgun' | 'bolt';

/** One volley, blow or round: when, from where and to where, in art pixels. */
export interface Shot {
  kind: ShotKind;
  /** Seconds of the story at which it is loosed. */
  at: number;
  /** Seconds it is in the air. */
  flight: number;
  from: [x: number, y: number];
  to: [x: number, y: number];
  side: SideName;
  /** Different for every shot, and the same each time it is asked about. */
  key: number;
}

/** Something that happens once and is to be heard: a horn, a wall coming down, a cheer. */
export interface Call {
  kind: 'advance' | 'breach' | 'yield' | 'cheer' | 'retreat' | 'charge' | 'crunch' | 'sink';
  at: number;
  x: number;
  y: number;
  side: SideName;
}

export interface Battery {
  kind: ShotKind;
  side: SideName;
  every: number;
  phase: number;
  flight: number;
  key: number;
  /** When it is at work. */
  from?: number;
  until?: number;
  /** Where the n-th is loosed from and falls, or nothing if there is none just then. */
  aim(n: number, at: number, key: number): { from: [number, number]; to: [number, number] } | null;
}

/** Where someone is to be at a moment, and how they bear themselves. */
export interface Place {
  u: number;
  v: number;
  lift: number;
  du: number;
  dv: number;
  moving: boolean;
}

export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const octant = (du: number, dv: number) => (Math.round(Math.atan2(dv, du) / (Math.PI / 4)) + 8) % 8;

export interface Way {
  points: Point[];
  at: number[];
  length: number;
}

export function way(points: Point[]): Way {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].u - points[i - 1].u, points[i].v - points[i - 1].v));
  return { points, at, length: at[at.length - 1] };
}

export function along(w: Way, s: number): { u: number; v: number; du: number; dv: number } {
  const last = w.points.length - 1;
  let low = 1, high = last;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (w.at[mid] < s) low = mid + 1;
    else high = mid;
  }
  const a = w.points[low - 1], b = w.points[low];
  const span = w.at[low] - w.at[low - 1] || 1;
  const f = Math.max(0, Math.min(1, (s - w.at[low - 1]) / span));
  return { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f, du: (b.u - a.u) / span, dv: (b.v - a.v) / span };
}

interface Knot {
  t: number;
  u: number;
  v: number;
  lift: number;
  /** Which way to face on standing there. */
  du: number;
  dv: number;
}

/** Where someone is to be through a story: they stand until it is time, then walk to the next place. */
export class Walk {
  private readonly knots: Knot[];

  constructor(u: number, v: number, du: number, dv: number, lift = 0) {
    this.knots = [{ t: 0, u, v, du, dv, lift }];
  }

  /** Where they will have got to by the end of what is laid down so far. */
  get last(): Readonly<Knot> {
    return this.knots[this.knots.length - 1];
  }

  /** Sets out at `from` and is at (u, v) by `to`, facing as before unless told. */
  go(from: number, to: number, u: number, v: number, lift = 0, face?: readonly [number, number]): this {
    const last = this.last;
    const start = Math.max(from, last.t);
    if (start > last.t) this.knots.push({ ...last, t: start });
    this.knots.push({ t: Math.max(to, start + 0.05), u, v, lift, du: face?.[0] ?? last.du, dv: face?.[1] ?? last.dv });
    return this;
  }

  at(t: number): Place {
    const knots = this.knots;
    let i = knots.length - 1;
    while (i > 0 && knots[i].t > t) i--;
    const a = knots[i], b = knots[i + 1];
    if (!b || t <= a.t) return { u: a.u, v: a.v, lift: a.lift, du: a.du, dv: a.dv, moving: false };
    const f = (t - a.t) / (b.t - a.t);
    const du = b.u - a.u, dv = b.v - a.v;
    const moving = Math.hypot(du, dv) > 0.05;
    return {
      u: a.u + du * f,
      v: a.v + dv * f,
      lift: moving ? (f > 0.92 ? b.lift : a.lift) : a.lift,
      du: moving ? du : a.du,
      dv: moving ? dv : a.dv,
      moving,
    };
  }
}

export interface Trooper {
  kind: UnitKind;
  key: number;
  where(t: number): Place;
  /** How exposed to harm they are: the lower, the likelier to fall. */
  exposure: number;
  /** Between which seconds they are shooting. */
  fires?: readonly [number, number];
  cheers?: readonly [number, number];
  /** When they give up, and when they sink to their knees under guard. */
  yields?: number;
  kneels?: number;
  /** The second by which they have left the scene. */
  gone?: number;
}

/** A soldier as they are at one moment. */
export interface Stand {
  kind: UnitKind;
  u: number;
  v: number;
  x: number;
  y: number;
  depth: number;
  lift: number;
  heading: number;
  frame: number;
  alpha: number;
  state: 'up' | 'down';
}

const NOBODY = () => new Roll({ foe: new Float64Array(0), own: new Float64Array(0) });
/** Seconds from being hit to lying still. */
const FALLING = 0.35;

export abstract class Battlefield {
  /** The war's clock at which this telling of the story began. */
  since = 0;
  /** A disaster that has come down on it, which ends the story where it was. */
  blow: Blow | null = null;
  /** Who falls, and when. */
  roll: Roll = NOBODY();
  /** The soldiers of each side, in the order of their numbers. */
  readonly troops: Record<SideName, Trooper[]> = { foe: [], own: [] };
  protected readonly batteries: Battery[] = [];
  readonly calls: Call[] = [];
  readonly fixtures: Fixture[] = [];
  /** Where the fighting is hand to hand, in art pixels. */
  readonly melee: [number, number][] = [];
  /** The story it tells, if it tells one: a town only on watch or held has none. */
  plot: Plot | null = null;

  abstract readonly war: Fought;
  /** Where the attackers' camp (or line) is, and where the two sides come together, in art pixels. */
  abstract readonly camp: [number, number];
  abstract readonly front: [number, number];

  abstract project(u: number, v: number): { x: number; y: number };
  /** Whether a spot is no place to stand. */
  abstract wet(u: number, v: number): boolean;
  /** Everyone and everything that moves, at a second of the story. `day` is 0 by night, 1 by day. */
  abstract units(t: number, day: number): Unit[];
  /** What burns at a moment. */
  abstract fires(t: number): Blaze[];

  chapter(t: number): Chapter | null {
    return this.plot ? chapterAt(this.plot, t) : null;
  }

  /** Whether there is fighting to be seen and heard at a moment. */
  fighting(t: number): boolean {
    if (!this.plot || (this.blow && t >= this.blow.at)) return false;
    return t < startOf(this.plot, 'after');
  }

  /** A soldier at a moment of the story, or null once they are no longer to be seen. */
  stand(side: SideName, index: number, t: number): Stand | null {
    const trooper = this.troops[side][index];
    if (!trooper) return null;
    const blow = this.blow;
    const falls = this.roll.fallsAt(side, index);
    const struck = blow && t > blow.at && falls > blow.at;
    const down = !struck && t >= falls;
    const when = struck ? blow.at : down ? falls : t;
    if (trooper.gone !== undefined && when >= trooper.gone) return null;
    const place = trooper.where(when);
    let { u, v, lift } = place;
    const at = this.project(u, v);
    let x = at.x, y = at.y, alpha = 1;
    let frame: number = Pose.still;
    let state: Stand['state'] = 'up';
    if (struck) {
      const c = caught(blow, x, y, trooper.key, t - blow.at);
      x += c.dx;
      y += c.dy;
      lift += c.lift;
      alpha = c.alpha;
      if (c.state === 'down') {
        state = 'down';
        lift = c.lift;
        frame = Pose.down;
      } else if (c.state === 'flying') frame = Pose.knees;
      else frame = c.dx || c.dy ? Math.floor(t * 8 + trooper.key) & 1 : Pose.still;
    } else if (down) {
      const since = t - falls;
      state = 'down';
      // From a wall they drop to the ground inside it.
      lift = lift * Math.max(0, 1 - since / FALLING);
      frame = since < FALLING ? Pose.knees : Pose.down;
    } else {
      if (trooper.gone !== undefined) alpha = clamp01((trooper.gone - t) / 3);
      if (place.moving) frame = Math.floor(t * 5 + roll(trooper.key, 5) * 2) & 1;
      else if (trooper.kneels !== undefined && t >= trooper.kneels) frame = Pose.knees;
      else if (trooper.yields !== undefined && t >= trooper.yields + roll(trooper.key, 6) * 2) frame = Pose.yield;
      else if (trooper.cheers && t >= trooper.cheers[0] && t < trooper.cheers[1]) frame = Math.floor(t * 3 + roll(trooper.key, 7) * 4) % 3 === 0 ? Pose.still : Pose.cheer;
      else if (trooper.fires && t >= trooper.fires[0] && t < trooper.fires[1]) frame = Math.floor(t * 1.7 + roll(trooper.key, 4) * 5) % 3 === 0 ? Pose.aim : Pose.still;
    }
    if (alpha <= 0) return null;
    return { kind: trooper.kind, u, v, x, y, depth: u + v + (state === 'down' ? -0.3 : 0), lift, heading: octant(place.du, place.dv), frame, alpha, state };
  }

  protected soldiersInto(out: Unit[], t: number): void {
    for (const side of ['foe', 'own'] as const) {
      const troops = this.troops[side];
      for (let index = 0; index < troops.length; index++) {
        const s = this.stand(side, index, t);
        // On a wall nobody minds the water below.
        if (!s || (!s.lift && this.wet(s.u, s.v))) continue;
        out.push({ kind: s.kind, side, x: s.x, y: s.y, depth: s.depth, lift: s.lift, heading: s.heading, frame: s.frame, key: troops[index].key, alpha: s.alpha, index });
      }
    }
  }

  /** The volleys and blows loosed after `from` and no later than `to`, in seconds of the story. */
  shots(from: number, to: number): Shot[] {
    const found: Shot[] = [];
    const end = this.blow ? Math.min(to, this.blow.at) : to;
    for (const [i, battery] of this.batteries.entries()) {
      const first = Math.floor((from - battery.phase) / battery.every) - 1;
      for (let n = first; battery.phase + (n - 0.2) * battery.every <= end; n++) {
        const key = mix(battery.key, n, 99);
        const at = battery.phase + (n + (roll(key, 1) - 0.5) * 0.35) * battery.every;
        if (at <= from || at > end || at < (battery.from ?? -Infinity) || at >= (battery.until ?? Infinity)) continue;
        const aimed = battery.aim(n, at, key);
        if (aimed) found.push({ kind: battery.kind, at, flight: battery.flight, side: battery.side, key: mix(key, i), ...aimed });
      }
    }
    return found;
  }

  /** When the harm of one side's shooting arrives on the other, for choosing who falls to it. */
  protected blows(onto: SideName, until: number): number[] {
    const found: number[] = [];
    for (const shot of this.shots(0, until)) if (shot.side !== onto || shot.kind === 'clash') found.push(shot.at + shot.flight);
    return found;
  }
}
