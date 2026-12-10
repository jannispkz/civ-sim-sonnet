/**
 * A town at war, laid out: the camp outside, the ranks, the watch on the walls, what burns, who is
 * leaving, and every volley. All of it follows from the town, the war and a clock in seconds, and
 * nothing is kept, so the picture and the sound agree on where everything is and when it happens.
 */
import { mix, roll } from '../shared/rng.ts';
import type { Point } from './layout.ts';
import type { Building, Ground, Prop } from './place.ts';
import type { WarAt } from './warfare.ts';

export type UnitKind = 'spear' | 'archer' | 'gun' | 'officer' | 'bearer' | 'civil' | 'handcart' | 'car' | 'tank' | 'cannon' | 'fieldgun' | 'catapult' | 'ram' | 'tower' | 'walker';

export interface Unit {
  kind: UnitKind;
  /** Whose: the attacker or enemy, the town's own side, or nobody's. */
  side: 'foe' | 'own' | 'none';
  /** In the town's art pixels, on the ground, and the row it is drawn with. */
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
}

/** Something that does not move: a tent, a banner, a barricade, a ladder or a campfire. */
export interface Fixture {
  kind: 'tent' | 'banner' | 'barricade' | 'sandbags' | 'ladder' | 'campfire' | 'wagon' | 'rubble';
  side: 'foe' | 'own' | 'none';
  x: number;
  y: number;
  depth: number;
  lift: number;
  heading: number;
  key: number;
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
}

export type ShotKind = 'arrows' | 'stone' | 'ram' | 'clash' | 'musket' | 'cannon' | 'rifle' | 'shell' | 'tankgun' | 'bolt';

/** One volley, blow or round: when, from where and to where, in art pixels. */
export interface Shot {
  kind: ShotKind;
  /** Seconds on the war's clock at which it is loosed. */
  at: number;
  /** Seconds it is in the air. */
  flight: number;
  from: [x: number, y: number];
  to: [x: number, y: number];
  side: 'foe' | 'own';
  /** Different for every shot, and the same each time it is asked about. */
  key: number;
}

interface Way {
  points: Point[];
  at: number[];
  length: number;
}

function way(points: Point[]): Way {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].u - points[i - 1].u, points[i].v - points[i - 1].v));
  return { points, at, length: at[at.length - 1] };
}

function along(w: Way, s: number): { u: number; v: number; du: number; dv: number } {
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

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const octant = (du: number, dv: number) => (Math.round(Math.atan2(dv, du) / (Math.PI / 4)) + 8) % 8;
const angleBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** A direction given by a compass bearing, as an angle in street coordinates. */
export function streetAngle(bearing: number): number {
  const east = Math.sin(bearing), south = -Math.cos(bearing);
  return Math.atan2(south - east, east + south);
}

const BURNABLE: ReadonlySet<Building> = new Set(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'office', 'factory', 'hall', 'school', 'store', 'market', 'kiln']);
const HIGH: Partial<Record<Building, number>> = { tent: 24, hut: 18, shack: 16, adobe: 24, cottage: 26, terrace: 36, villa: 32, apartment: 52, office: 52, factory: 44, hall: 42, school: 32, store: 16, market: 18, kiln: 18 };

interface Company {
  angle: number;
  period: number;
  phase: number;
  files: number;
  ranks: number;
  gap: number;
  key: number;
}

interface Battery {
  kind: ShotKind;
  side: 'foe' | 'own';
  every: number;
  phase: number;
  flight: number;
  key: number;
  /** Where the n-th is loosed from and falls, or nothing if there is none just then. */
  aim(n: number, at: number, key: number): { from: [number, number]; to: [number, number] } | null;
}

const ANCIENT = new Set(['bronze', 'iron']);

export class Siege {
  /** The direction the danger lies in, as an angle in street coordinates. */
  readonly angle: number;
  /** How far from the middle the line of defence runs. */
  readonly line: number;
  /** Half the width of the front, as an angle seen from the middle. */
  readonly arc: number;
  readonly walled: boolean;
  readonly fixtures: Fixture[] = [];
  readonly blazes: Blaze[] = [];
  /** Where the attackers' camp stands, in art pixels. */
  readonly camp: [number, number];
  /** The middle of the line, in art pixels, and where a gate on that side stands. */
  readonly front: [number, number];
  readonly gate: Point;
  /** Where the town's people gather and drill, in art pixels. */
  readonly square: [number, number];
  private readonly companies: Company[] = [];
  private readonly posts: { u: number; v: number; lift: number; key: number; side: 'own' | 'foe' }[] = [];
  private readonly engines: { kind: UnitKind; u: number; v: number; key: number; travel: number }[] = [];
  private readonly flight: Way[] = [];
  private readonly patrols: Way[] = [];
  private readonly breach: Way | null = null;
  private readonly march: Way | null = null;
  private readonly batteries: Battery[] = [];
  /** Where the fighting is hand to hand, in art pixels. */
  readonly melee: [number, number][] = [];
  private readonly squareAt: Point;

  constructor(readonly war: WarAt, readonly ground: Ground) {
    const key = mix(ground.key, war.key);
    const radius = ground.radius;
    // With no side to come from, a road is picked.
    let angle = war.bearing === null ? roll(key, 1) * Math.PI * 2 : streetAngle(war.bearing);
    // Old walls deep inside a great modern city are no line of defence against guns.
    const old = ANCIENT.has(war.arms) || war.arms === 'powder';
    const walls = old || radius <= 14 ? ground.props.filter((p) => (p.kind === 'wall' || p.kind === 'gate') && !p.broken && !p.drowned) : [];
    const wallsAt = (a: number) => walls.filter((p) => angleBetween(Math.atan2(p.v, p.u), a) < 0.65);
    const lineAt = (a: number) => {
      const there = wallsAt(a);
      if (there.length > 2) {
        const far = there.map((p) => Math.hypot(p.u, p.v)).sort((x, y) => x - y);
        return far[Math.floor(far.length / 2)];
      }
      // A great modern city is fought for in its outskirts, with the army's camp beyond them.
      if (!old && radius > 18) return Math.min(radius - 6, 22);
      return clamp(radius + 0.5, 6.5, old ? 15 : 18);
    };
    // They come from where they marched from; where that is water, from the nearest dry side of it.
    const dry = (a: number) => {
      const r = lineAt(a);
      let good = 0, all = 0;
      for (const out of [1, 3.5, 6, 9]) {
        for (const turn of [-0.45, -0.15, 0.15, 0.45]) {
          all++;
          if (ground.depth(Math.cos(a + turn) * (r + out), Math.sin(a + turn) * (r + out)) < -0.5) good++;
        }
      }
      return good / all;
    };
    const turns = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.5, -1.5, 2.1, -2.1, Math.PI];
    let best = -1, chosen = angle;
    // Where there are walls they are what is stormed, from the nearest side that has them and dry
    // ground before them: a town walled only on its landward side is not fought for across its river.
    const stormable = war.mode === 'muster' ? undefined : turns.slice(0, -1).find((turn) => wallsAt(angle + turn).length > 2 && dry(angle + turn) >= 0.7);
    if (stormable !== undefined) chosen = angle + stormable;
    else {
      for (const turn of turns) {
        const share = dry(angle + turn);
        if (share > best + 0.02) {
          best = share;
          chosen = angle + turn;
        }
        if (share >= 0.85) break;
      }
    }
    this.angle = angle = chosen;
    this.line = lineAt(angle);
    this.walled = wallsAt(angle).length > 2;
    this.arc = clamp(8 / this.line, 0.5, 0.95);
    const square = ground.site('square', 0);
    this.squareAt = square;
    this.square = this.px(square);
    const gates = walls.filter((p) => p.kind === 'gate').sort((a, b) => angleBetween(Math.atan2(a.v, a.u), angle) - angleBetween(Math.atan2(b.v, b.u), angle));
    const gate: Point = gates[0] && angleBetween(Math.atan2(gates[0].v, gates[0].u), angle) < 1 ? gates[0] : this.polar(this.line, 0);
    this.gate = { u: gate.u, v: gate.v };
    this.front = this.px(this.polar(this.line + 1.5, 0));
    this.camp = this.px(this.polar(this.line + 10.5, 0));
    if (war.mode === 'storm' || war.mode === 'breached') {
      this.breach = way([this.out(this.gate, 5), this.gate, ...this.streetsBetween(this.gate, square), square]);
      this.besiege(key, walls);
      this.burn(key, war.mode === 'breached' ? 26 : 15, false);
      this.escape(key);
      if (war.mode === 'breached') this.garrison(key, walls);
    } else if (war.mode === 'held') {
      this.garrison(key, walls);
      this.burn(key, 6, true);
    } else {
      this.guard(key, walls);
      if (war.bearing !== null) {
        const edge = this.polar(Math.max(radius + 1.5, this.line + 1), 0);
        this.march = way([square, ...this.streetsBetween(square, this.gate), this.gate, edge, this.polar(Math.max(radius + 16, this.line + 16), 0.05)]);
        this.encamp(key, 'own', this.line + 6, 0.55, 5);
      }
    }
  }

  private px(p: Point): [number, number] {
    const at = this.ground.project(p.u, p.v);
    return [at.x, at.y];
  }

  /** A point `r` from the middle, turned `turn` from the direction of the danger. */
  private polar(r: number, turn: number): Point {
    return { u: Math.cos(this.angle + turn) * r, v: Math.sin(this.angle + turn) * r };
  }

  private out(from: Point, by: number): Point {
    const long = Math.hypot(from.u, from.v) || 1;
    return { u: from.u + (from.u / long) * by, v: from.v + (from.v / long) * by };
  }

  private dryAt(p: Point) {
    return this.ground.depth(p.u, p.v) < -0.35;
  }

  private streetsBetween(from: Point, to: Point): Point[] {
    const paths = this.ground.paths;
    return paths.route(from, to).map((id) => paths.nodes[id]);
  }

  private fixture(kind: Fixture['kind'], side: Fixture['side'], at: Point, key: number, lift = 0, heading = 0) {
    if (!this.dryAt(at)) return;
    const [x, y] = this.px(at);
    this.fixtures.push({ kind, side, x, y, depth: at.u + at.v, lift, heading, key });
  }

  private encamp(key: number, side: 'foe' | 'own', r: number, spread: number, tents: number) {
    for (let i = 0; i < tents; i++) {
      const row = Math.floor(i / 7);
      const turn = ((i % 7) / 6 - 0.5) * spread * (1 + row * 0.1) + (row % 2) * 0.04 + (roll(key, i, 11) - 0.5) * 0.05;
      this.fixture('tent', side, this.polar(r + 2.2 + row * 1.9 + roll(key, i, 12) * 0.5, turn), mix(key, i, 13));
    }
    for (let i = 0; i < Math.ceil(tents / 5); i++) {
      const turn = ((i + 0.5) / Math.ceil(tents / 5) - 0.5) * spread * 0.9;
      this.fixture('campfire', side, this.polar(r + 1 + roll(key, i, 14), turn), mix(key, i, 15));
    }
    for (let i = 0; i < Math.min(4, 1 + Math.floor(tents / 5)); i++) {
      this.fixture('banner', side, this.polar(r + 0.4, (i / Math.max(1, Math.min(3, Math.floor(tents / 5))) - 0.5) * spread), mix(key, i, 16));
    }
    if (tents > 8) for (let i = 0; i < 3; i++) this.fixture('wagon', side, this.polar(r + 4.5 + roll(key, i, 17), (i - 1) * spread * 0.55), mix(key, i, 18), 0, octant(Math.cos(this.angle + 1.57), Math.sin(this.angle + 1.57)));
  }

  /** Everything of an army before a town: camp, companies, engines, defenders and volleys. */
  private besiege(key: number, walls: Prop[]) {
    const { war, line } = this;
    const radius = this.ground.radius;
    const arms = war.arms;
    const breached = war.mode === 'breached';
    this.encamp(key, 'foe', line + 8.5, this.arc * 1.5, clamp(Math.round(radius * 1.2), 9, 24));

    const count = clamp(Math.round(2.5 + radius / 5), 3, 6);
    const [files, ranks, gap] = ANCIENT.has(arms) ? [7, 3, 0.46] : arms === 'powder' ? [9, 2, 0.44] : arms === 'rifle' ? [6, 2, 0.7] : arms === 'motor' ? [4, 2, 0.95] : [3, 2, 1.1];
    for (let i = 0; i < count; i++) {
      this.companies.push({ angle: ((i + 0.5) / count - 0.5) * this.arc * 2, period: 22 + roll(key, i, 21) * 10, phase: roll(key, i, 22) * 30, files, ranks, gap, key: mix(key, i, 23) });
    }

    // Who holds the line: on the walls where there are walls, behind barricades where there are none.
    if (this.walled) {
      const mine = walls.filter((p) => angleBetween(Math.atan2(p.v, p.u), this.angle) < this.arc + 0.2);
      for (const [i, piece] of mine.entries()) {
        const gate = piece.kind === 'gate';
        for (const f of gate ? [0] : [-0.45, 0.45]) {
          // After the breach the wall by the gate is empty.
          if (breached && roll(key, i, f > 0 ? 25 : 24) < 0.65) continue;
          const at = { u: piece.u + (piece.to?.u ?? 0) * f, v: piece.v + (piece.to?.v ?? 0) * f };
          this.posts.push({ u: at.u + 0.02, v: at.v + 0.02, lift: gate ? 23 : 17, key: mix(piece.key, i, Math.round(f * 10)), side: 'own' });
        }
        if (!gate && ANCIENT.has(arms) && i % 3 === 1) this.fixture('ladder', 'foe', this.out(piece, 0.45), mix(piece.key, 26));
        else if (!gate && arms === 'powder' && i % 4 === 1) this.fixture('rubble', 'none', this.out(piece, 0.5), mix(piece.key, 27));
      }
    }
    const barricades = this.walled ? 3 : Math.round((this.arc * 2 * line) / 1.9);
    for (let i = 0; i < barricades; i++) {
      const turn = ((i + 0.5) / barricades - 0.5) * this.arc * 2;
      const r = this.walled ? line - 3 : line - 0.3;
      const at = this.polar(r, turn);
      const tangent = octant(-Math.sin(this.angle + turn), Math.cos(this.angle + turn));
      this.fixture(arms === 'rifle' || arms === 'motor' || arms === 'drone' ? 'sandbags' : 'barricade', 'own', at, mix(key, i, 28), 0, tangent);
      for (let n = 0; n < 3; n++) {
        const behind = this.polar(r - 0.65, turn + ((n - 1) * 0.5) / line);
        if (this.dryAt(behind)) this.posts.push({ ...behind, lift: 0, key: mix(key, i, n, 29), side: 'own' });
      }
    }
    if (breached && this.walled) {
      this.fixture('rubble', 'none', this.out(this.gate, 0.4), mix(key, 31));
      this.fixture('rubble', 'none', this.out(this.gate, -0.6), mix(key, 32));
    }

    const engine = (kind: UnitKind, r: number, turn: number, n: number, travel = 0) => {
      const at = this.polar(r, turn);
      if (this.dryAt(at)) this.engines.push({ kind, ...at, key: mix(key, n, 33), travel });
    };
    const spread = (n: number, of: number) => ((n + 0.5) / of - 0.5) * this.arc * 1.7;
    const many = clamp(Math.round(2 + radius / 6), 2, 5);
    if (arms === 'iron') {
      for (let i = 0; i < Math.min(3, many); i++) engine('catapult', line + 6.2, spread(i, Math.min(3, many)), i);
      if (this.walled && radius >= 10) engine('tower', line + 1.4, this.arc * 0.42, 7, 3.5);
    }
    if (ANCIENT.has(arms) && this.walled && !breached) {
      const ram = this.out(this.gate, 1.4);
      this.engines.push({ kind: 'ram', ...ram, key: mix(key, 34), travel: 0 });
    }
    if (arms === 'powder') for (let i = 0; i < many; i++) engine('cannon', line + 5.6, spread(i, many), i);
    if (arms === 'rifle') {
      for (let i = 0; i < many; i++) engine('fieldgun', line + 7, spread(i, many), i);
      for (let i = 0; i < many * 2; i++) {
        const turn = spread(i, many * 2);
        this.fixture('sandbags', 'foe', this.polar(line + 2.8, turn), mix(key, i, 35), 0, octant(-Math.sin(this.angle + turn), Math.cos(this.angle + turn)));
      }
    }
    if (arms === 'motor') for (let i = 0; i < many + 1; i++) engine('tank', line + 2.6, spread(i, many + 1), i, 3.6);
    if (arms === 'drone') for (let i = 0; i < many + 1; i++) engine('walker', line + 2.4, spread(i, many + 1), i, 3);
    this.aim(key);
  }

  /** Sets out who looses what at whom, and how often. */
  private aim(key: number) {
    const { war, line } = this;
    const arms = war.arms;
    const near = this.near();
    const inTown = (n: number, k: number, deep: number): [number, number] => this.px(this.polar(line - 1 - roll(k, n, 1) * deep, (roll(k, n, 2) - 0.5) * this.arc * 2));
    const atLine = (k: number, lift: number): [number, number] => {
      const post = this.posts[k % Math.max(1, this.posts.length)];
      if (!post) return this.px(this.polar(line, 0));
      const [x, y] = this.px(post);
      return [x, y - post.lift - lift];
    };
    const small: ShotKind = ANCIENT.has(arms) ? 'arrows' : arms === 'powder' ? 'musket' : arms === 'drone' ? 'bolt' : 'rifle';
    const pace = small === 'arrows' ? 4.2 : small === 'musket' ? 5.5 : small === 'bolt' ? 1.5 : 1.7;
    const flight = small === 'arrows' ? 1.5 : 0.18;
    for (const [i, company] of this.companies.entries()) {
      this.batteries.push({
        kind: small, side: 'foe', every: pace, phase: roll(company.key, 41) * pace, flight, key: mix(company.key, 42),
        aim: (_, at, k) => {
          const r = this.reach(company, at);
          if (r > near + 0.8) return null;
          return { from: this.px(this.polar(r, company.angle)), to: atLine(k, 4) };
        },
      });
      this.batteries.push({
        kind: small, side: 'own', every: pace * 1.15, phase: roll(company.key, 43) * pace, flight, key: mix(company.key, 44),
        aim: (_, at, k) => {
          if (!this.posts.length) return null;
          const post = this.posts[(k + i * 7) % this.posts.length];
          const [x, y] = this.px(post);
          return { from: [x, y - post.lift - 8], to: this.px(this.polar(Math.min(this.reach(company, at), line + 5), company.angle + (roll(k, 3) - 0.5) * 0.2)) };
        },
      });
    }
    for (const [i, engine] of this.engines.entries()) {
      const from = () => this.px(engine);
      if (engine.kind === 'catapult') {
        this.batteries.push({ kind: 'stone', side: 'foe', every: 7, phase: i * 2.3, flight: 2, key: engine.key, aim: (n, _, k) => ({ from: [from()[0], from()[1] - 18], to: roll(k, 4) < 0.5 ? atLine(k, 0) : inTown(n, k, 5) }) });
      } else if (engine.kind === 'ram') {
        this.batteries.push({ kind: 'ram', side: 'foe', every: 2.6, phase: 0.5, flight: 0.1, key: engine.key, aim: () => ({ from: from(), to: this.px(this.gate) }) });
      } else if (engine.kind === 'cannon') {
        this.batteries.push({ kind: 'cannon', side: 'foe', every: 6.5, phase: i * 1.7, flight: 0.7, key: engine.key, aim: (n, _, k) => ({ from: [from()[0], from()[1] - 7], to: roll(k, 4) < 0.6 ? atLine(k, 0) : inTown(n, k, 6) }) });
      } else if (engine.kind === 'fieldgun') {
        this.batteries.push({ kind: 'shell', side: 'foe', every: 5.5, phase: i * 1.4, flight: 1.4, key: engine.key, aim: (n, _, k) => ({ from: [from()[0], from()[1] - 8], to: inTown(n, k, 7) }) });
      } else if (engine.kind === 'tank' || engine.kind === 'walker') {
        this.batteries.push({ kind: 'tankgun', side: 'foe', every: 5, phase: i * 1.3, flight: 0.2, key: engine.key, aim: (n, at, k) => {
          const [x, y] = this.px(this.rolled(engine, at));
          return { from: [x, y - 11], to: inTown(n, k, 4) };
        } });
      }
    }
    // Guns further back than can be seen.
    if (arms === 'motor' || arms === 'drone') {
      for (let i = 0; i < 2; i++) {
        this.batteries.push({ kind: 'shell', side: 'foe', every: 4.6, phase: i * 2.2, flight: 1.4, key: mix(key, i, 45), aim: (n, _, k) => ({ from: [this.camp[0], this.camp[1] - 40], to: inTown(n, k, 8) }) });
      }
    }
    const gate = this.px(this.out(this.gate, war.mode === 'breached' ? -1.2 : 0.8));
    if (ANCIENT.has(arms) || arms === 'powder') {
      this.melee.push(gate);
      if (this.walled) for (const turn of [-0.35, 0.28]) this.melee.push(this.px(this.polar(line + 0.6, turn)));
      if (war.mode === 'breached' && this.breach) {
        for (const f of [0.55, 0.8]) {
          const p = along(this.breach, this.breach.length * f);
          this.melee.push(this.px(p));
        }
      }
      for (const [i, spot] of this.melee.entries()) {
        this.batteries.push({ kind: 'clash', side: 'foe', every: 1.3, phase: i * 0.37, flight: 0.1, key: mix(key, i, 46), aim: (_, __, k) => ({ from: spot, to: [spot[0] + (roll(k, 5) - 0.5) * 20, spot[1] - 6 - roll(k, 6) * 8] }) });
      }
    }
  }

  /** How near the ranks come. */
  private near(): number {
    const arms = this.war.arms;
    return this.line + (ANCIENT.has(arms) ? (this.walled ? 1.3 : 0.9) : arms === 'powder' ? 2.7 : 3.4);
  }

  /** How far out a company stands: it comes up, fights, and falls back to come again. */
  private reach(company: Company, time: number): number {
    const near = this.near(), far = this.line + 7.2;
    const f = (((time + company.phase) % company.period) + company.period) % company.period / company.period;
    if (f < 0.3) return far + (near - far) * (f / 0.3);
    if (f < 0.82) return near;
    return near + (far - near) * ((f - 0.82) / 0.18);
  }

  /** Where an engine that moves has got to. */
  private rolled(engine: { u: number; v: number; key: number; travel: number }, time: number): Point {
    if (!engine.travel) return engine;
    const period = 34 + (engine.key % 11);
    const f = ((time + (engine.key % 29)) / period) % 1;
    // Up, a long halt, and back.
    const forward = f < 0.35 ? f / 0.35 : f < 0.75 ? 1 : 1 - (f - 0.75) / 0.25;
    const r = Math.hypot(engine.u, engine.v), out = r + engine.travel * (1 - forward);
    return { u: (engine.u / r) * out, v: (engine.v / r) * out };
  }

  private burn(key: number, most: number, cold: boolean) {
    const inside = this.war.mode === 'breached' || this.war.mode === 'held';
    const found = this.ground.props.filter((p) => {
      if (!BURNABLE.has(p.kind) || p.drowned || p.broken) return false;
      const r = Math.hypot(p.u, p.v);
      return r > this.line - (inside ? 11 : 6.5) && r < this.line + 4 && angleBetween(Math.atan2(p.v, p.u), this.angle) < this.arc + 0.15;
    });
    found.sort((a, b) => roll(key, a.key, 51) - roll(key, b.key, 51));
    const chosen: Prop[] = [];
    for (const p of found) {
      if (chosen.length >= most) break;
      if (chosen.every((q) => Math.hypot(q.u - p.u, q.v - p.v) > 1.6)) chosen.push(p);
    }
    for (const p of chosen) {
      const [x, y] = this.px(p);
      this.blazes.push({ x, y, depth: p.u + p.v, high: HIGH[p.kind] ?? 20, size: 9 + (mix(key, p.key) % 12), key: mix(key, p.key), cold: cold && roll(key, p.key, 52) < 0.75 });
    }
  }

  /** The ways out of the town on the side away from the army. */
  private escape(key: number) {
    const radius = this.ground.radius;
    for (let i = 0; i < 5; i++) {
      const turn = Math.PI + (i - 2) * 0.55 + (roll(key, i, 61) - 0.5) * 0.25;
      const gather = this.polar(Math.min(radius, this.line) * (0.2 + roll(key, i, 62) * 0.45), (roll(key, i, 63) - 0.5) * 1.8);
      const edge = this.polar(radius + 0.5, turn);
      if (!this.dryAt(edge)) continue;
      const beyond = this.polar(radius + 13, turn + (roll(key, i, 64) - 0.5) * 0.2);
      const points = [gather, ...this.streetsBetween(gather, edge), edge];
      if (this.dryAt(beyond)) points.push(beyond);
      const w = way(points);
      if (w.length > 4) this.flight.push(w);
    }
  }

  /** New masters keeping a town: sentries, banners and squads going through the streets. */
  private garrison(key: number, walls: Prop[]) {
    const side = 'foe';
    const square = this.squareAt;
    for (let i = 0; i < 4; i++) {
      const at = { u: square.u + Math.cos(i * 1.57 + 0.7) * 1.9, v: square.v + Math.sin(i * 1.57 + 0.7) * 1.9 };
      if (this.dryAt(at)) this.posts.push({ ...at, lift: 0, key: mix(key, i, 71), side });
    }
    this.fixture('banner', side, { u: square.u - 0.4, v: square.v - 0.9 }, mix(key, 72));
    this.fixture('banner', side, { u: square.u + 1.2, v: square.v + 0.4 }, mix(key, 73));
    for (const [i, gate] of walls.filter((p) => p.kind === 'gate').entries()) {
      this.fixture('banner', side, gate, mix(key, i, 74), 30);
      this.posts.push({ u: gate.u - 0.5, v: gate.v - 0.5, lift: 0, key: mix(key, i, 75), side });
    }
    const reach = clamp(this.ground.radius * 0.8, 4, 14);
    for (let i = 0; i < 5; i++) {
      const end = this.polar(reach, (i / 5) * Math.PI * 2 + 0.4);
      const path = this.streetsBetween(square, end);
      if (path.length < 4) continue;
      this.patrols.push(way([square, ...path]));
    }
  }

  /** The watch a country at war keeps: on the walls, or at posts on the roads in. */
  private guard(key: number, walls: Prop[]) {
    const towards = this.war.bearing !== null;
    if (walls.length) {
      for (const [i, piece] of walls.entries()) {
        const facing = towards && angleBetween(Math.atan2(piece.v, piece.u), this.angle) < 1;
        if (piece.kind === 'gate') {
          this.posts.push({ u: piece.u + 0.02, v: piece.v + 0.02, lift: 23, key: mix(piece.key, 81), side: 'own' });
          this.fixture('banner', 'own', piece, mix(piece.key, 82), 30);
        } else if (facing ? i % 2 === 0 : i % 5 === 0) {
          this.posts.push({ u: piece.u + 0.02, v: piece.v + 0.02, lift: 17, key: mix(piece.key, 83), side: 'own' });
        }
      }
    } else {
      const radius = Math.max(4, Math.min(this.ground.radius + 0.5, 15));
      for (let i = 0; i < 6; i++) {
        const turn = towards ? [0, -0.45, 0.45, -0.9, 0.9, Math.PI][i] : (i / 6) * Math.PI * 2;
        const at = this.polar(radius, turn);
        if (!this.dryAt(at)) continue;
        this.fixture(this.war.arms === 'rifle' || this.war.arms === 'motor' || this.war.arms === 'drone' ? 'sandbags' : 'barricade', 'own', at, mix(key, i, 84), 0, octant(-Math.sin(this.angle + turn), Math.cos(this.angle + turn)));
        if (towards && i < 3) this.fixture('banner', 'own', this.polar(radius - 0.9, turn + 0.08), mix(key, i, 85));
        for (let n = 0; n < 2; n++) this.posts.push({ ...this.polar(radius - 0.6, turn + ((n - 0.5) * 1.1) / radius), lift: 0, key: mix(key, i, n, 86), side: 'own' });
      }
    }
    this.fixture('banner', 'own', { u: this.squareAt.u - 1.4, v: this.squareAt.v + 0.2 }, mix(key, 87));
  }

  private unit(out: Unit[], kind: UnitKind, side: Unit['side'], p: Point, du: number, dv: number, frame: number, key: number, lift = 0, alpha = 1) {
    // On a wall nobody minds the water below.
    if (!lift && this.ground.depth(p.u, p.v) > -0.3) return;
    const at = this.ground.project(p.u, p.v);
    out.push({ kind, side, x: at.x, y: at.y, depth: p.u + p.v, lift, heading: octant(du, dv), frame, key, alpha });
  }

  private soldier(n: number): UnitKind {
    return !ANCIENT.has(this.war.arms) ? 'gun' : n % 4 === 0 ? 'archer' : 'spear';
  }

  /** Everyone and everything that moves, at a time on the war's clock. `day` is 0 by night, 1 by day. */
  units(time: number, day: number): Unit[] {
    const out: Unit[] = [];
    const { war } = this;
    const inward = { du: -Math.cos(this.angle), dv: -Math.sin(this.angle) };
    const step = Math.floor(time * 5);

    for (const [c, company] of this.companies.entries()) {
      // One company has gone in at the gate.
      if (war.mode === 'breached' && c === Math.floor(this.companies.length / 2)) continue;
      const r = this.reach(company, time);
      const moving = Math.abs(this.reach(company, time + 0.2) - r) > 0.01;
      const turn = company.angle;
      const du = -Math.cos(this.angle + turn), dv = -Math.sin(this.angle + turn);
      for (let rank = 0; rank < company.ranks; rank++) {
        for (let file = 0; file < company.files; file++) {
          const k = mix(company.key, rank, file);
          const loose = war.arms === 'rifle' || war.arms === 'motor' || war.arms === 'drone' ? 0.45 : 0.1;
          const at = this.polar(r + rank * 0.62 + (roll(k, 1) - 0.5) * loose, turn + ((file - (company.files - 1) / 2) * company.gap + (roll(k, 2) - 0.5) * loose) / r);
          const kind: UnitKind = rank === 0 && file === 0 ? 'bearer' : rank === 0 && file === company.files - 1 ? 'officer' : this.soldier(rank);
          this.unit(out, kind, 'foe', at, du, dv, moving ? (step + file + rank) & 1 : (Math.floor(time * 2 + roll(k, 3) * 4) % 4 === 0 ? 2 : 0), k);
        }
      }
    }

    for (const post of this.posts) {
      const defending = war.mode === 'storm' || war.mode === 'breached';
      const frame = defending && post.side === 'own' ? (Math.floor(time * 1.7 + roll(post.key, 4) * 5) % 3 === 0 ? 2 : 0) : 0;
      const turn = war.mode === 'muster' ? Math.atan2(post.v, post.u) : null;
      this.unit(out, this.soldier(post.key), post.side, post, turn === null ? -inward.du : Math.cos(turn), turn === null ? -inward.dv : Math.sin(turn), frame, post.key, post.lift);
    }

    for (const engine of this.engines) {
      const at = this.rolled(engine, time);
      let frame = 0;
      if (engine.kind === 'catapult') frame = ((time + (engine.key % 7)) % 7) < 0.6 ? 1 : 0;
      if (engine.kind === 'ram') {
        const swing = Math.sin((time - 0.5) * ((Math.PI * 2) / 2.6) + Math.PI / 2);
        this.unit(out, 'ram', 'foe', this.out(engine, 0.35 - Math.max(0, swing) * 0.35), inward.du, inward.dv, 0, engine.key);
      } else this.unit(out, engine.kind, 'foe', at, inward.du, inward.dv, frame, engine.key);
      // The crews, standing by their pieces.
      if (engine.kind !== 'tank' && engine.kind !== 'walker') {
        for (let i = 0; i < 3; i++) {
          const side = i === 2 ? 0 : i ? 1 : -1;
          const p = { u: at.u - inward.du * (i === 2 ? 1.4 : 0.2) - inward.dv * side * 1.05, v: at.v - inward.dv * (i === 2 ? 1.4 : 0.2) + inward.du * side * 1.05 };
          this.unit(out, this.soldier(1), 'foe', p, inward.du, inward.dv, (step >> 2) & 1, mix(engine.key, i));
        }
      }
    }

    if (this.breach && war.mode === 'breached') {
      // A column pouring in through the gate and up to the square.
      const w = this.breach;
      for (let i = 0; i < 30; i++) {
        const s = ((time * 1.1 + (i / 30) * w.length) % w.length + w.length) % w.length;
        const p = along(w, s);
        const aside = ((i % 3) - 1) * 0.42;
        this.unit(out, i % 10 === 0 ? 'bearer' : this.soldier(i), 'foe', { u: p.u - p.dv * aside, v: p.v + p.du * aside }, p.du, p.dv, (step + i) & 1, mix(w.points.length, i, 91), 0, clamp(Math.min(s, w.length - s) / 1.2, 0, 1));
      }
      // And the last of the defenders standing against them.
      const stand = along(w, w.length * 0.9);
      for (let i = 0; i < 8; i++) {
        const aside = ((i % 4) - 1.5) * 0.45;
        const back = Math.floor(i / 4) * 0.5;
        this.unit(out, this.soldier(i), 'own', { u: stand.u + stand.du * back - stand.dv * aside, v: stand.v + stand.dv * back + stand.du * aside }, -stand.du, -stand.dv, (Math.floor(time * 3 + i) % 3 === 0 ? 2 : 0), mix(i, 92));
      }
    }

    for (const [i, w] of this.patrols.entries()) {
      const long = w.length * 2;
      const head = time * 0.55 + i * 5.3;
      for (let n = 0; n < 6; n++) {
        const s = (((head - Math.floor(n / 2) * 0.55) % long) + long) % long;
        const back = s > w.length;
        const p = along(w, back ? long - s : s);
        const du = back ? -p.du : p.du, dv = back ? -p.dv : p.dv;
        const aside = n % 2 ? 0.22 : -0.22;
        this.unit(out, n === 0 ? 'bearer' : this.soldier(1), 'foe', { u: p.u - dv * aside, v: p.v + du * aside }, du, dv, (step + n) & 1, mix(i, n, 93));
      }
    }

    if (war.mode === 'muster') {
      // Drill in the square while it is light.
      if (day > 0.3) {
        const squads = this.ground.radius >= 8 ? 2 : 1;
        for (let q = 0; q < squads; q++) {
          const period = 12;
          const f = (((time + q * 5) % period) + period) % period / period;
          const forward = f < 0.4 ? f / 0.4 : f < 0.5 ? 1 : f < 0.9 ? 1 - (f - 0.5) / 0.4 : 0;
          const turned = f >= 0.45 && f < 0.95;
          const walking = (f < 0.4) || (f >= 0.5 && f < 0.9);
          const axis = this.angle + q * Math.PI;
          const au = Math.cos(axis), av = Math.sin(axis);
          const side = q ? -1.5 : 1.5;
          for (let rank = 0; rank < 3; rank++) {
            for (let file = 0; file < 4; file++) {
              const along = forward * 1.8 - rank * 0.5 - 0.6, across = (file - 1.5) * 0.48 + side * 0.4;
              const p = { u: this.squareAt.u + au * along - av * across, v: this.squareAt.v + av * along + au * across };
              this.unit(out, this.soldier(rank === 2 ? 0 : 1), 'own', p, turned ? -au : au, turned ? -av : av, walking ? (step + rank) & 1 : 0, mix(q, rank, file, 94));
            }
          }
          const p = { u: this.squareAt.u - au * 0.9 - av * side * 1.1, v: this.squareAt.v - av * 0.9 + au * side * 1.1 };
          this.unit(out, 'officer', 'own', p, au, av, 0, mix(q, 95));
        }
      }
      const w = this.march;
      if (w) {
        // Company after company down the road to the front.
        const spacing = 0.52, men = 42, gap = 7;
        const column = Math.ceil(men / 3) * spacing + gap;
        const many = Math.ceil((w.length + column) / column);
        const rolled = time * 0.8;
        for (let c = 0; c < many; c++) {
          const head = (rolled + c * column) % (many * column);
          for (let n = -1; n < men; n++) {
            const s = head - (n < 0 ? -0.8 : Math.floor(n / 3) * spacing);
            if (s < 0 || s > w.length) continue;
            const p = along(w, s);
            const aside = n < 0 ? 0 : ((n % 3) - 1) * 0.4;
            this.unit(out, n < 0 ? 'bearer' : n === 0 ? 'officer' : this.soldier(n % 9 === 0 ? 0 : 1), 'own', { u: p.u - p.dv * aside, v: p.v + p.du * aside }, p.du, p.dv, (step + (n < 0 ? 0 : Math.floor(n / 3))) & 1, mix(c, n, 96), 0, clamp(Math.min(s / 1.5, (w.length - s) / 3), 0, 1));
          }
          const wagon = head - Math.ceil(men / 3) * spacing - 1.6;
          if (wagon > 0 && wagon < w.length) {
            const p = along(w, wagon);
            this.unit(out, this.war.arms === 'motor' || this.war.arms === 'drone' ? 'tank' : this.war.arms === 'powder' || this.war.arms === 'rifle' ? 'cannon' : 'handcart', 'own', p, p.du, p.dv, step & 1, mix(c, 97), 0, clamp(Math.min(wagon / 1.5, (w.length - wagon) / 3), 0, 1));
          }
        }
      }
    }

    // Those who are getting out, with what they can carry.
    if (this.flight.length) {
      const cars = this.ground.place.has.car;
      const many = clamp(Math.round(18 + this.ground.radius * 2.4), 18, 64);
      for (let i = 0; i < many; i++) {
        const w = this.flight[i % this.flight.length];
        const k = mix(this.war.key, i, 98);
        const driving = cars > 0.1 && roll(k, 5) < Math.min(0.3, cars * 0.4);
        const cart = !driving && roll(k, 6) < 0.16 && this.ground.place.techniques.includes('wheel');
        const speed = driving ? 1.7 : (cart ? 0.6 : 0.75 + roll(k, 7) * 0.6);
        const long = w.length + 3;
        const s = ((time * speed + roll(k, 8) * long) % long + long) % long;
        if (s > w.length) continue;
        const p = along(w, s);
        const aside = (roll(k, 9) - 0.5) * 0.8;
        const alpha = clamp(Math.min(s / 1.2, (w.length - s) / 3), 0, 1);
        this.unit(out, driving ? 'car' : cart ? 'handcart' : 'civil', 'none', { u: p.u - p.dv * aside, v: p.v + p.du * aside }, p.du, p.dv, (Math.floor(time * speed * 6) + i) & 1, k, 0, alpha);
      }
    }
    return out;
  }

  /** The volleys and blows loosed after `from` and no later than `to`, on the war's clock. */
  shots(from: number, to: number): Shot[] {
    const found: Shot[] = [];
    for (const [i, battery] of this.batteries.entries()) {
      const first = Math.floor((from - battery.phase) / battery.every) - 1;
      for (let n = first; battery.phase + (n - 0.2) * battery.every <= to; n++) {
        const key = mix(battery.key, n, 99);
        const at = battery.phase + (n + (roll(key, 1) - 0.5) * 0.35) * battery.every;
        if (at <= from || at > to) continue;
        const aimed = battery.aim(n, at, key);
        if (aimed) found.push({ kind: battery.kind, at, flight: battery.flight, side: battery.side, key: mix(key, i), ...aimed });
      }
    }
    return found;
  }

  /** Whether one of the town's own people, who would be out of doors, has taken shelter instead. */
  shelters(key: number, u: number, v: number): boolean {
    return roll(key, 77) >= this.stays(u, v);
  }

  /** The share of the town's own people still to be seen out of doors at a spot. */
  stays(u: number, v: number): number {
    const mode = this.war.mode;
    if (mode === 'muster') return 0.92;
    if (mode === 'held') return 0.55;
    const toward = (u * Math.cos(this.angle) + v * Math.sin(this.angle)) / Math.max(1, this.line);
    if (toward > 0.45) return 0.02;
    return mode === 'breached' ? 0.07 : toward > 0 ? 0.1 : 0.22;
  }
}
