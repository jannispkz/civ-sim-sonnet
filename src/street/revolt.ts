/**
 * A town rising, laid out: where the crowd gathers, the way it marches, who holds the seat of
 * government, where barricades and fires go up and when one flag comes down and another goes up.
 * Like a siege it is a story on its own clock (see `story.ts`), and all of it follows from the town,
 * the revolt history wrote down and the clock, so the picture and the sound agree.
 *
 * History overturned a government and killed nobody in doing it, so nobody here is killed. The
 * figures stand for the town; nothing here can touch history.
 */
import { mix, roll } from '../shared/rng.ts';
import type { Government, PlaceContext, Uprising } from '../shared/world.ts';
import { along, clamp, clamp01, octant, type Way, way } from './battle.ts';
import type { Blow } from './blow.ts';
import type { Ground, Point, Prop } from './place.ts';
import { BROKEN_AWAY, chapterAt, type Chapter, OVERTHROWN, type Plot, startOf } from './story.ts';

/** How a people rises: with what they have in their hands and the weapons turned on them. */
export type Manner = 'spears' | 'powder' | 'modern' | 'future';

export function mannerOf(place: Pick<PlaceContext, 'techniques'>): Manner {
  const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
  if (has('robotics')) return 'future';
  if (has('automobile') || has('computing')) return 'modern';
  return has('gunpowder') || has('printing') || has('factories') ? 'powder' : 'spears';
}

export type RebelKind =
  /** One of the crowd with empty hands, a tool or a torch, a banner or a placard. */
  | 'bare'
  | 'armed'
  | 'torch'
  | 'banner'
  | 'placard'
  /** Whoever holds the seat for what is falling. */
  | 'guard'
  /** The one who proclaims what comes after. */
  | 'speaker'
  /** An official of the old rule going, and what they take with them. */
  | 'official'
  | 'cart';

export type Bearing = 'walk' | 'stand' | 'cheer' | 'yield';

export interface Rebel {
  kind: RebelKind;
  /** In art pixels from the town's middle, and the row it is drawn with. */
  x: number;
  y: number;
  depth: number;
  heading: number;
  bearing: Bearing;
  frame: number;
  key: number;
  alpha: number;
}

/** A barricade, a bonfire in the square, or fire at a building. */
export interface Raising {
  kind: 'barricade' | 'bonfire' | 'blaze';
  x: number;
  y: number;
  depth: number;
  key: number;
  /** The second it goes up. */
  at: number;
}

const FORMS: Record<Government, string> = {
  tribe: 'tribe', chiefdom: 'chiefdom', 'city-state': 'free city', kingdom: 'kingdom', empire: 'empire', republic: 'republic',
  theocracy: 'rule of priests', colony: 'colony', dictatorship: 'dictatorship', 'one-party state': 'one party', democracy: 'democracy',
  federation: 'federation', stewardship: 'stewardship',
};

/** The words for a government, after "a" or "the". */
export const formOf = (government: Government) => FORMS[government] ?? government;
export const aForm = (government: Government) => (government === 'empire' ? 'an empire' : government === 'one-party state' ? 'one-party rule' : `a ${formOf(government)}`);

export interface Rule {
  /** The building it is ruled from, if the town has one fit for it, and what to call it. */
  seat: Prop | null;
  name: string;
  /** Where people meet, and the open ground before the seat. */
  square: Point;
  front: Point;
  /** One step from the seat towards the square. */
  du: number;
  dv: number;
}

const HOUSES: ReadonlySet<Prop['kind']> = new Set(['hut', 'adobe', 'cottage', 'villa', 'terrace', 'tent', 'shack', 'apartment', 'office']);

/** Where a town is ruled from. A town without a hall is ruled from the house at the head of its square. */
export function seatOf(ground: Ground): Rule {
  const find = (...kinds: Prop['kind'][]) => ground.props.find((p) => kinds.includes(p.kind) && !p.drowned && !p.broken && !p.charred);
  const seat = find('palace', 'hall') ?? find('temple', 'civic', 'shrine') ?? null;
  const name = seat?.kind === 'civic' ? 'council house' : seat ? seat.kind : mannerOf(ground.place) === 'spears' ? 'chief’s house' : 'governor’s house';
  const square = ground.site('square', 0);
  let house: Point | null = seat;
  if (!house) {
    let near = Infinity;
    for (const p of ground.props) {
      const d = Math.hypot(p.u + 2, p.v + 2);
      if (!HOUSES.has(p.kind) || p.drowned || p.broken || d >= near) continue;
      near = d;
      house = p;
    }
  }
  house ??= { u: -3, v: -3 };
  // Before the seat, on a side the viewer can see (a crowd behind it would be hidden), and of
  // those the one that looks most towards the square.
  const toSquare = [square.u - house.u, square.v - house.v];
  const [du, dv] = [[1, 0], [0.71, 0.71], [0, 1]]
    .map(([u, v]) => [u, v, u * toSquare[0] + v * toSquare[1] + (ground.depth(house.u + u * 5, house.v + v * 5) < -0.5 ? 100 : 0)])
    .reduce((a, b) => (b[2] > a[2] ? b : a));
  const out = seat ? 2.3 : 1.3;
  const front = { u: house.u + du * out, v: house.v + dv * out };
  return { seat, name, square, front: ground.depth(front.u, front.v) < -0.5 ? front : square, du, dv };
}

interface Walk {
  way: Way;
  from: number;
  /** Street widths in a second. */
  pace: number;
}

interface Soul {
  kind: RebelKind;
  key: number;
  /** One after another; between them, and after the last, the one stays where it ends. */
  walks: Walk[];
  from: number;
  until: number;
  /** Faces this way when standing, and from when it cheers or gives up. */
  facing: [number, number];
  cheer: number;
  yields: number;
  /** Fades out on coming to the end of the last walk. */
  leaves?: boolean;
}

export class Revolt {
  readonly plot: Plot;
  readonly manner: Manner;
  /** The state is overturned from within, or breaks away from another. */
  readonly overthrow: boolean;
  /** The years its story spans, so that years racing by see it through (see `stories.ts`). */
  readonly spans = 1;
  since = 0;
  blow: Blow | null = null;
  /** The building the old rule sat in, if the town has one, and what to call it. */
  readonly seat: Prop | null;
  readonly seatName: string;
  /** Where the crowd gathers and where it stands in the end, in street units. */
  readonly square: Point;
  readonly front: Point;
  /** The foot of the flagpole, in art pixels. */
  readonly pole: [number, number];
  readonly poleDepth: number;
  readonly works: Raising[] = [];
  private readonly souls: Soul[] = [];
  private readonly key: number;

  constructor(readonly of: Uprising, readonly ground: Ground) {
    this.manner = mannerOf(ground.place);
    this.overthrow = of.kind === 'overthrow';
    this.plot = this.overthrow ? OVERTHROWN : BROKEN_AWAY;
    this.key = mix(ground.key, Math.round(of.year * 4), of.polity);
    const key = this.key;
    const rules = seatOf(ground);
    this.seat = rules.seat;
    this.seatName = rules.name;
    this.square = rules.square;
    this.front = rules.front;
    const { du, dv } = rules;
    const flank = { u: this.front.u - du * 0.4 - dv * 1.7, v: this.front.v - dv * 0.4 + du * 1.7 };
    const foot = this.dry(flank) ? flank : this.front;
    const pole = ground.project(foot.u, foot.v);
    this.pole = [pole.x, pole.y];
    this.poleDepth = foot.u + foot.v;

    const size = clamp(ground.radius / 15, 0.35, 1.4);
    const many = Math.round(clamp(76 * size, 16, 96));
    this.gather(many, du, dv);
    this.hold(Math.round(clamp(11 * size, 4, 13)), du, dv);
    this.speak(du, dv);
    if (this.overthrow) this.barricade(du, dv);
    this.burn(key, du, dv);
  }

  chapter(t: number): Chapter {
    return chapterAt(this.plot, t);
  }

  private dry(p: Point) {
    return this.ground.depth(p.u, p.v) < -0.5;
  }

  private streets(from: Point, to: Point): Way {
    const paths = this.ground.paths;
    return way([from, ...paths.route(from, to).map((id) => paths.nodes[id]), to]);
  }

  /** A walk that gets there by `by`, however far it is, at no more than a run. */
  private walk(from: Point, to: Point, at: number, by: number, least = 0.7): Walk {
    const found = this.streets(from, to);
    return { way: found, from: at, pace: clamp(found.length / Math.max(1, by - at), least, 3.2) };
  }

  /** The crowd: out of their doors to the square, on to the seat, and home again in the end. */
  private gather(many: number, du: number, dv: number) {
    const ground = this.ground, key = this.key;
    const homes = ground.sites.get('home') ?? [this.square];
    const march = startOf(this.plot, 'march');
    const surge = startOf(this.plot, this.overthrow ? 'storm' : 'expel');
    const proclaim = startOf(this.plot, 'proclaim');
    const after = startOf(this.plot, 'after');
    const wide = Math.max(5, Math.round(Math.sqrt(many * 2.2)));
    for (let i = 0; i < many; i++) {
      const k = mix(key, i, 7);
      // The nearer doors, mostly: they are the ones who get there.
      const home = homes[Math.floor(roll(k, 1) ** 1.6 * homes.length) % homes.length];
      const turn = roll(k, 2) * Math.PI * 2, spread = 0.4 + Math.sqrt(roll(k, 3)) * 2.4;
      let meet = { u: this.square.u + Math.cos(turn) * spread, v: this.square.v + Math.sin(turn) * spread };
      if (!this.dry(meet)) meet = this.square;
      const row = Math.floor(i / wide), column = (i % wide) - (wide - 1) / 2;
      const back = 1.1 + row * 0.45 + (roll(k, 4) - 0.5) * 0.3, side = column * 0.5 + (roll(k, 5) - 0.5) * 0.25;
      const place = (back: number): Point => {
        const p = { u: this.front.u + du * back - dv * side, v: this.front.v + dv * back + du * side };
        return this.dry(p) ? p : this.front;
      };
      const stand = place(back), close = place(Math.max(0.7, back - 0.9));
      const sets = roll(k, 6) * 7;
      const kind: RebelKind = roll(k, 8) < (this.manner === 'spears' ? 0.34 : 0.1) ? 'torch'
        : roll(k, 9) < 0.1 ? 'banner'
        : (this.manner === 'modern' || this.manner === 'future') && roll(k, 10) < 0.22 ? 'placard'
        : this.manner !== 'modern' && this.manner !== 'future' && roll(k, 11) < 0.5 ? 'armed'
        : 'bare';
      const walks = [
        this.walk(home, meet, sets, march - 1),
        this.walk(meet, stand, march + row * 0.9 + roll(k, 12) * 2, march + 12 + row, 0.55),
        { way: way([stand, close]), from: surge + 2 + row * 0.5 + roll(k, 13), pace: 0.8 },
      ];
      const stays = roll(k, 14) < 0.3;
      if (!stays) walks.push(this.walk(close, home, after + roll(k, 15) * 16, after + 36));
      this.souls.push({ kind, key: k, walks, from: sets, until: Infinity, facing: [-du, -dv], cheer: proclaim + roll(k, 16) * 2.5, yields: Infinity, leaves: !stays });
    }
  }

  /** Those who hold the seat: they stand firm, then give way, and the old rule's people leave. */
  private hold(many: number, du: number, dv: number) {
    const ground = this.ground, key = this.key, radius = ground.radius;
    const gives = startOf(this.plot, this.overthrow ? 'storm' : 'expel') + (this.overthrow ? 3 : 0);
    // The road out of town on the side away from the square.
    let out: Point = { u: -du * (radius + 1), v: -dv * (radius + 1) };
    for (let i = 0; i < 8 && !this.dry(out); i++) {
      const a = roll(key, 21) * 6.28 + i * 0.8;
      out = { u: Math.cos(a) * (radius + 1), v: Math.sin(a) * (radius + 1) };
    }
    if (!this.dry(out)) out = this.front;
    for (let i = 0; i < many; i++) {
      const k = mix(key, i, 23);
      const side = (i - (many - 1) / 2) * 0.46;
      const post = { u: this.front.u + du * 0.1 - dv * side, v: this.front.v + dv * 0.1 + du * side };
      if (!this.dry(post)) continue;
      const goes = gives + 1.5 + roll(k, 1) * 4;
      this.souls.push({
        kind: 'guard', key: k, from: 3 + i * 0.35, until: Infinity,
        walks: [this.walk(post, out, goes + (this.overthrow ? 2.5 : 0), goes + 24, 1)],
        facing: [du, dv], cheer: Infinity, yields: gives + roll(k, 2) * 1.5, leaves: true,
      });
    }
    // A breakaway is also seen in who is sent packing, with what they can load.
    if (this.overthrow) return;
    for (let i = 0; i < 5; i++) {
      const k = mix(key, i, 25);
      const door = { u: this.front.u - du * 0.5 - dv * (i * 0.3 - 0.6), v: this.front.v - dv * 0.5 + du * (i * 0.3 - 0.6) };
      this.souls.push({ kind: i === 2 ? 'cart' : 'official', key: k, from: gives, until: Infinity, walks: [this.walk(door, out, gives + 1 + i, gives + 26, 0.8)], facing: [du, dv], cheer: Infinity, yields: Infinity, leaves: true });
    }
  }

  /** Whoever steps up to proclaim it, with those who hold the banners behind. */
  private speak(du: number, dv: number) {
    const at = startOf(this.plot, 'proclaim');
    const spot = { u: this.front.u + du * 0.25, v: this.front.v + dv * 0.25 };
    this.souls.push({ kind: 'speaker', key: mix(this.key, 29), from: at - 1, until: Infinity, walks: [{ way: way([{ u: spot.u - du * 0.5, v: spot.v - dv * 0.5 }, spot]), from: at - 1, pace: 0.5 }], facing: [du, dv], cheer: at + 1, yields: Infinity });
    for (const side of [-0.9, 0.9]) {
      const p = { u: spot.u - dv * side, v: spot.v + du * side };
      if (this.dry(p)) this.souls.push({ kind: 'banner', key: mix(this.key, Math.round(side * 10), 31), from: at, until: Infinity, walks: [{ way: way([p, { u: p.u + du * 0.1, v: p.v + dv * 0.1 }]), from: at, pace: 0.2 }], facing: [du, dv], cheer: at + 1, yields: Infinity });
    }
  }

  /** Barricades across the ways into the square, behind the backs of the crowd. */
  private barricade(du: number, dv: number) {
    const ground = this.ground, key = this.key, paths = ground.paths;
    const from = startOf(this.plot, 'barricades');
    const put: Point[] = [];
    for (let i = 0; i < 14 && put.length < 4; i++) {
      const a = Math.atan2(dv, du) + (i % 2 ? 1 : -1) * (0.4 + Math.floor(i / 2) * 0.5);
      const reach = 3.4 + (i % 3) * 0.7;
      const aim = { u: this.square.u + Math.cos(a) * reach, v: this.square.v + Math.sin(a) * reach };
      const at = paths.nodes[paths.node(aim, 3)];
      if (!at || !this.dry(at) || Math.hypot(at.u - this.front.u, at.v - this.front.v) < 3 || put.some((p) => Math.hypot(p.u - at.u, p.v - at.v) < 2.2)) continue;
      put.push(at);
      const q = ground.project(at.u, at.v);
      const rises = from + put.length * 1.8;
      this.works.push({ kind: 'barricade', x: q.x, y: q.y, depth: at.u + at.v, key: mix(key, i, 33), at: rises });
      for (let m = 0; m < 2; m++) {
        const k = mix(key, i, m, 35);
        const stand = { u: at.u - Math.cos(a) * 0.45 + (m - 0.5) * 0.6, v: at.v - Math.sin(a) * 0.45 - (m - 0.5) * 0.6 };
        if (!this.dry(stand)) continue;
        this.souls.push({ kind: this.manner === 'powder' || this.manner === 'spears' ? 'armed' : 'bare', key: k, from: rises - 4, until: startOf(this.plot, 'after') + 6, walks: [this.walk(this.square, stand, rises - 4, rises + 2, 1)], facing: [Math.cos(a), Math.sin(a)], cheer: startOf(this.plot, 'proclaim') + 2, yields: Infinity });
      }
    }
  }

  /** The old standard burns in the square, and where a government is stormed its house may burn too. */
  private burn(key: number, du: number, dv: number) {
    const ground = this.ground;
    const add = (kind: Raising['kind'], p: Point, at: number, lift = 0) => {
      if (!this.dry(p)) return;
      const q = ground.project(p.u, p.v);
      this.works.push({ kind, x: q.x, y: q.y - lift, depth: p.u + p.v, key: mix(key, this.works.length, 37), at });
    };
    const turn = startOf(this.plot, this.overthrow ? 'storm' : 'expel');
    add('bonfire', { u: this.square.u + du * 0.2 - dv * 0.8, v: this.square.v + dv * 0.2 + du * 0.8 }, turn + 4);
    if (!this.overthrow) return;
    // Fire licks from the seat itself, high on its face.
    if (this.seat && this.manner !== 'future') add('blaze', { u: this.seat.u + du * 1.05, v: this.seat.v + dv * 1.05 }, turn + 6, 22);
    if (this.manner === 'modern') add('blaze', { u: this.front.u + du * 3.6 + dv * 1.4, v: this.front.v + dv * 3.6 - du * 1.4 }, turn - 8);
  }

  // ---------------------------------------------------------------- at a second of the story

  /** How loud and wild the town is, 0 to 1. */
  uproar(t: number): number {
    const rising = clamp01((t - 2) / 22);
    const falls = startOf(this.plot, 'after');
    return rising * (1 - 0.8 * clamp01((t - falls) / 18));
  }

  /** Whether one of the town's own, not in the thick of it, stays behind shutters. */
  keepsIn(key: number, t: number): boolean {
    return roll(key, 71) < 0.5 * this.uproar(t);
  }

  /** How much of its ordinary trade the market still does, 0 to 1. */
  trade(t: number): number {
    return 1 - 0.85 * this.uproar(t);
  }

  /**
   * The two flags on the pole: how high the old one still flies and how high the new has been
   * raised, 0 to 1 each.
   */
  flags(t: number): { old: number; new: number } {
    const comes = startOf(this.plot, this.overthrow ? 'storm' : 'expel') + (this.overthrow ? 7 : 8);
    return { old: 1 - clamp01((t - comes) / 4), new: clamp01((t - startOf(this.plot, 'proclaim') - 2) / 5) };
  }

  /** Everyone on the move or standing about at a second of the story. */
  figures(t: number): Rebel[] {
    const found: Rebel[] = [];
    for (const s of this.souls) {
      if (t < s.from || t >= s.until) continue;
      // Where they are: on the last walk that has begun, as far as it has got.
      let walk = s.walks[0];
      for (const next of s.walks) if (t >= next.from) walk = next;
      const gone = clamp((t - walk.from) * walk.pace, 0, walk.way.length);
      const moving = t >= walk.from && gone < walk.way.length;
      const at = along(walk.way, gone);
      let alpha = Math.min(1, (t - s.from) / 0.8, (s.until - t) / 1.5);
      if (s.leaves && walk === s.walks[s.walks.length - 1] && t >= walk.from) alpha = Math.min(alpha, (walk.way.length - gone) / 1.5);
      if (alpha <= 0.02 || this.ground.depth(at.u, at.v) > 0) continue;
      const bearing: Bearing = moving ? 'walk' : t >= s.yields ? 'yield' : t >= s.cheer ? 'cheer' : 'stand';
      const [du, dv] = moving ? [at.du, at.dv] : s.facing;
      const beat = bearing === 'cheer' ? Math.floor(t * 2.6 + roll(s.key, 3) * 4) & 1 : moving ? Math.floor(gone * 3.4 + s.key) & 1
        // A crowd shouting shakes its fists.
        : this.uproar(t) > 0.8 && s.kind !== 'guard' && Math.floor(t * 1.7 + roll(s.key, 4) * 6) % 4 === 0 ? 1 : 0;
      const p = this.ground.project(at.u, at.v);
      // The speaker stands on a step, a cart or a car roof.
      const lift = s.kind === 'speaker' ? 6 : 0;
      found.push({ kind: s.kind, x: p.x, y: p.y - lift, depth: at.u + at.v, heading: octant(du, dv), bearing, frame: beat, key: s.key, alpha });
    }
    return found;
  }
}

/** The line under a town's name: what is happening and how far along. */
export function revoltLine(revolt: Revolt, chapter: Chapter): string {
  const { of, seatName: seat } = revolt;
  const name = of.to.name;
  if (revolt.overthrow) {
    const lines: Partial<Record<Chapter, string>> = {
      gather: 'a crowd is gathering', march: `they march on the ${seat}`, barricades: revolt.manner === 'spears' ? 'the lanes are blocked' : 'barricades go up',
      storm: `the ${seat} is stormed`, proclaim: `${of.to.ruler} proclaims ${aForm(of.to.government)}`, after: `${aForm(of.to.government)} is proclaimed`,
    };
    return `Revolution against the ${formOf(of.from.government)}: ${lines[chapter]}`;
  }
  const lines: Partial<Record<Chapter, string>> = {
    gather: 'a crowd is gathering', march: `they march on the ${seat}`, expel: `the people of ${of.from.name} are sent away`,
    proclaim: `${of.to.ruler} proclaims ${name}`, after: `${name} stands on its own`,
  };
  return `${name} rises against ${of.from.name}: ${lines[chapter]}`;
}
