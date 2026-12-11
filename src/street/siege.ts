/**
 * A town at war, laid out: the camp outside, the ranks, the watch on the walls, what burns, who is
 * leaving, and every volley. An attack is a story on its own clock (see `story.ts`): the army marches
 * up the way it came, makes camp, bombards and assaults, and either breaks in and takes the surrender
 * or is driven off. All of it follows from the town, the war and the clock, so the picture and the
 * sound agree on where everything is and when it happens.
 */
import { mix, roll } from '../shared/rng.ts';
import { along, type Battery, Battlefield, type Blaze, clamp, clamp01, type Fixture, octant, type Place, type ShotKind, type Trooper, type Unit, type UnitKind, Walk, type Way, way } from './battle.ts';
import { choose, type Losses, Roll } from './casualties.ts';
import type { Point } from './layout.ts';
import type { Building, Ground, Prop } from './place.ts';
import { REPELLED, startOf, TAKEN } from './story.ts';
import type { WarAt } from './warfare.ts';

export type { Blaze, Fixture, Shot, ShotKind, Unit, UnitKind } from './battle.ts';

const angleBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** A direction given by a compass bearing, as an angle in street coordinates. */
export function streetAngle(bearing: number): number {
  const east = Math.sin(bearing), south = -Math.cos(bearing);
  return Math.atan2(south - east, east + south);
}

/** How great an army is to look at, 0 for a band of thirty and 1 for millions. */
export const strength = (men: number | undefined) => (men === undefined ? 0.45 : clamp((Math.log10(Math.max(1, men)) - 1.5) / 4.8, 0, 1));

export const ANCIENT = new Set(['bronze', 'iron']);

/** How many stand abreast in a company, and how far apart, by what they fight with. */
export const FORMATION: Record<WarAt['arms'], [files: number, gap: number]> = { bronze: [7, 0.46], iron: [7, 0.46], powder: [9, 0.44], rifle: [6, 0.7], motor: [4, 0.95], drone: [4, 1] };

/** Who falls in an attack, by how it ends. The beaten side loses far more. */
const LOSSES: Record<NonNullable<WarAt['end']>, { foe: Losses; own: Losses }> = {
  taken: {
    foe: { share: 0.15, windows: [[26, 42, 0.35], [45, 60, 0.5], [60, 70, 0.15]] },
    own: { share: 0.42, windows: [[26, 42, 0.3], [45, 60, 0.45], [60, 70, 0.25]] },
  },
  repelled: {
    foe: { share: 0.45, windows: [[26, 42, 0.25], [45, 60, 0.45], [60, 68, 0.3]] },
    own: { share: 0.13, windows: [[26, 42, 0.4], [45, 60, 0.6]] },
  },
  drawn: {
    foe: { share: 0.22, windows: [[26, 42, 0.4], [45, 60, 0.5], [60, 68, 0.1]] },
    own: { share: 0.17, windows: [[26, 42, 0.4], [45, 60, 0.6]] },
  },
};

const BURNABLE: ReadonlySet<Building> = new Set(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'office', 'factory', 'hall', 'school', 'store', 'market', 'kiln']);
const HIGH: Partial<Record<Building, number>> = { tent: 24, hut: 18, shack: 16, adobe: 24, cottage: 26, terrace: 36, villa: 32, apartment: 52, office: 52, factory: 44, hall: 42, school: 32, store: 16, market: 18, kiln: 18 };

interface Company {
  angle: number;
  files: number;
  ranks: number;
  row: number;
  key: number;
}

interface Engine {
  kind: UnitKind;
  key: number;
  walk: Walk;
  /** The second by which it has gone from the scene. */
  gone?: number;
}

interface Chief {
  side: 'foe' | 'own';
  key: number;
  walk: Walk;
  gone?: number;
}

interface Post {
  u: number;
  v: number;
  lift: number;
  key: number;
  side: 'own' | 'foe';
}

interface Flame {
  blaze: Blaze;
  /** The second it takes hold, and the second it is burnt out. */
  from: number;
  out: number;
}

export class Siege extends Battlefield {
  /** The direction the danger lies in, as an angle in street coordinates. */
  readonly angle: number;
  /** How far from the middle the line of defence runs. */
  readonly line: number;
  /** Half the width of the front, as an angle seen from the middle. */
  readonly arc: number;
  readonly walled: boolean;
  /** Where the attackers' camp stands, in art pixels. */
  readonly camp: [number, number];
  /** The middle of the line, in art pixels, and where a gate on that side stands. */
  readonly front: [number, number];
  readonly gate: Point;
  /** Where the town's people gather and drill, in art pixels. */
  readonly square: [number, number];
  /** Of an attack: whether the town falls to it. */
  readonly falls: boolean;
  private readonly engines: Engine[] = [];
  private readonly chiefs: Chief[] = [];
  private readonly flames: Flame[] = [];
  private readonly flight: Way[] = [];
  private readonly patrols: Way[] = [];
  private breach: Way | null = null;
  private march: Way | null = null;
  /** Of the town's own soldiers, those who only drill by day. */
  private drilling = 0;
  private drilled = 0;
  private broken: Prop[] = [];
  private readonly squareAt: Point;

  constructor(readonly war: WarAt, readonly ground: Ground) {
    super();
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
    const stormable = war.mode !== 'storm' ? undefined : turns.slice(0, -1).find((turn) => wallsAt(angle + turn).length > 2 && dry(angle + turn) >= 0.7);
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
    const end = war.end ?? 'taken';
    this.falls = war.mode === 'storm' && end === 'taken';
    if (war.mode === 'storm') {
      this.plot = end === 'taken' ? TAKEN : REPELLED;
      this.breach = way([this.out(this.gate, 5), this.gate, ...this.streetsBetween(this.gate, square), square]);
      if (this.falls) this.patrol();
      this.besiege(key, walls);
      this.burn(key, this.falls ? 24 : 8, false);
      this.escape(key);
      this.roll = new Roll({
        foe: choose(mix(key, 201), this.troops.foe.length, LOSSES[end].foe, (i) => this.troops.foe[i].exposure, this.blows('foe', 72)),
        own: choose(mix(key, 202), this.troops.own.length, LOSSES[end].own, (i) => this.troops.own[i].exposure, this.blows('own', 72)),
      });
      this.broken = this.walled && this.falls ? [...walls].sort((a, b) => Math.hypot(a.u - this.gate.u, a.v - this.gate.v) - Math.hypot(b.u - this.gate.u, b.v - this.gate.v)).slice(0, 3) : [];
    } else if (war.mode === 'held') {
      this.patrol();
      this.garrison(key, walls);
      this.burn(key, 6, true);
    } else {
      this.guard(key, walls);
      if (war.mode === 'guard') this.encamp(key, 'own', this.line + 5, 0.7, 8);
      else if (war.bearing !== null) {
        const edge = this.polar(Math.max(radius + 1.5, this.line + 1), 0);
        this.march = way([square, ...this.streetsBetween(square, this.gate), this.gate, edge, this.polar(Math.max(radius + 16, this.line + 16), 0.05)]);
        this.encamp(key, 'own', this.line + 6, 0.55, 5);
      }
      if (war.mode === 'muster') this.drill();
    }
  }

  project(u: number, v: number) {
    return this.ground.project(u, v);
  }

  wet(u: number, v: number) {
    return this.ground.depth(u, v) > -0.3;
  }

  private px(p: Point): [number, number] {
    const at = this.ground.project(p.u, p.v);
    return [at.x, at.y];
  }

  /** A point `r` from the middle, turned `turn` from the direction of the danger. */
  private polar(r: number, turn: number): Point {
    return { u: Math.cos(this.angle + turn) * r, v: Math.sin(this.angle + turn) * r };
  }

  /** A point `r` out along the way the army comes, and `aside` of it. */
  private road(r: number, aside: number): Point {
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return { u: c * r - s * aside, v: s * r + c * aside };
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

  private fixture(kind: Fixture['kind'], side: Fixture['side'], at: Point, key: number, lift = 0, heading = 0, when: Pick<Fixture, 'from' | 'until' | 'turns'> = {}) {
    if (!this.dryAt(at)) return;
    const [x, y] = this.px(at);
    this.fixtures.push({ kind, side, x, y, depth: at.u + at.v, lift, heading, key, ...when });
  }

  /** Tents, fires, banners and wagons. In a story they go up as the army settles. */
  private encamp(key: number, side: 'foe' | 'own', r: number, spread: number, tents: number, story = false, struck?: number) {
    const raised = (from: number, over: number, i: number) => (story ? { from: from + roll(key, i, 19) * over } : {});
    for (let i = 0; i < tents; i++) {
      const row = Math.floor(i / 7);
      const turn = ((i % 7) / 6 - 0.5) * spread * (1 + row * 0.1) + (row % 2) * 0.04 + (roll(key, i, 11) - 0.5) * 0.05;
      this.fixture('tent', side, this.polar(r + 2.2 + row * 1.9 + roll(key, i, 12) * 0.5, turn), mix(key, i, 13), 0, 0, raised(12, 9, i));
    }
    for (let i = 0; i < Math.ceil(tents / 5); i++) {
      const turn = ((i + 0.5) / Math.ceil(tents / 5) - 0.5) * spread * 0.9;
      // Fires go out where an army has gone.
      this.fixture('campfire', side, this.polar(r + 1 + roll(key, i, 14), turn), mix(key, i, 15), 0, 0, { ...raised(16, 5, i + 40), until: struck && struck + 8 });
    }
    for (let i = 0; i < Math.min(4, 1 + Math.floor(tents / 5)); i++) {
      this.fixture('banner', side, this.polar(r + 0.4, (i / Math.max(1, Math.min(3, Math.floor(tents / 5))) - 0.5) * spread), mix(key, i, 16), 0, 0, { ...raised(13, 3, i + 60), until: struck });
    }
    if (tents > 8) for (let i = 0; i < 3; i++) this.fixture('wagon', side, this.polar(r + 4.5 + roll(key, i, 17), (i - 1) * spread * 0.55), mix(key, i, 18), 0, octant(Math.cos(this.angle + 1.57), Math.sin(this.angle + 1.57)), raised(11, 3, i + 80));
  }

  private soldier(n: number): UnitKind {
    return !ANCIENT.has(this.war.arms) ? 'gun' : n % 4 === 0 ? 'archer' : 'spear';
  }

  /** How near the ranks come. */
  private near(): number {
    const arms = this.war.arms;
    return this.line + (ANCIENT.has(arms) ? (this.walled ? 1.3 : 0.9) : arms === 'powder' ? 2.7 : 3.4);
  }

  /** The way from outside the gate to somewhere inside, walked between two moments. */
  private through(walk: Walk, from: number, to: number, aside: number, target: Point) {
    const w = this.breach!;
    const points: Point[] = [];
    // From the gate itself on, as far as the streets go.
    for (let i = 1; i < w.points.length - 1; i++) {
      const p = along(w, w.at[i]);
      points.push({ u: p.u - p.dv * aside, v: p.v + p.du * aside });
    }
    points.push(target);
    const legs = [walk.last, ...points];
    const long = legs.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.u - legs[i].u, p.v - legs[i].v), 0) || 1;
    let gone = 0;
    for (let i = 1; i < legs.length; i++) {
      const leg = Math.hypot(legs[i].u - legs[i - 1].u, legs[i].v - legs[i - 1].v);
      const a = from + ((to - from) * gone) / long;
      gone += leg;
      walk.go(a, from + ((to - from) * gone) / long, legs[i].u, legs[i].v);
    }
  }

  /** Everything of an army before a town: camp, companies, engines, defenders, commanders and volleys. */
  private besiege(key: number, walls: Prop[]) {
    const { war, line, falls } = this;
    const arms = war.arms;
    const ancient = ANCIENT.has(arms);
    const size = strength(war.men);
    const modern = arms === 'motor' || arms === 'drone';
    const men = Math.round((34 + size * 226) * (modern ? 0.7 : 1));
    const stands = Math.round((20 + strength(war.foes) * 150) * (modern ? 0.7 : 1));

    // The companies, in as many lines as it takes.
    const [files, gap] = FORMATION[arms];
    const count = clamp(Math.ceil(men / (files * 3)), 2, 10);
    const ranks = Math.max(1, Math.ceil(men / count / files));
    const abreast = Math.min(5, count);
    const rows = Math.ceil(count / abreast);
    const deep = ranks * 0.56 + 1.1;
    const campAt = line + 7.5 + rows * deep;
    this.encamp(key, 'foe', campAt, this.arc * 1.5, clamp(Math.round(6 + size * 26), 6, 32), true, falls ? undefined : 72);

    const companies: Company[] = [];
    for (let c = 0; c < count; c++) {
      const row = Math.floor(c / abreast);
      const across = row === rows - 1 ? count - row * abreast : abreast;
      companies.push({ angle: ((c % abreast + 0.5) / across - 0.5) * this.arc * 2 * (across / abreast), files, ranks, row, key: mix(key, c, 23) });
    }
    const near = this.near();
    const range = near + (ancient ? 2 : 1.2);
    const loose = arms === 'rifle' || modern ? 0.45 : 0.1;
    const inward: [number, number] = [-Math.cos(this.angle), -Math.sin(this.angle)];
    let n = 0;
    for (const company of companies) {
      for (let rank = 0; rank < company.ranks; rank++) {
        for (let file = 0; file < company.files && n < men; file++, n++) {
          const k = mix(company.key, rank, file);
          const at = (r: number): Point => this.polar(r + rank * 0.56 + (roll(k, 1) - 0.5) * loose, company.angle + ((file - (company.files - 1) / 2) * gap + (roll(k, 2) - 0.5) * loose) / r);
          // On the road they come six abreast, a company behind a company.
          const place = this.road(campAt + 9 + Math.floor(n / 6) * 0.45, ((n % 6) - 2.5) * 0.42);
          const camp = at(line + 6 + company.row * deep);
          const shoot = at(range + company.row * deep);
          const storm = at(near + company.row * deep);
          const walk = new Walk(place.u, place.v, ...inward)
            .go(roll(k, 3) * 1.2, 12 + roll(k, 4) * 2, camp.u, camp.v)
            .go(22 + company.row * 0.8 + roll(k, 5) * 1.2, 28 + company.row + roll(k, 6), shoot.u, shoot.v)
            .go(42 + company.row * 1.2 + roll(k, 7), 46 + company.row * 1.5 + roll(k, 8), storm.u, storm.v);
          const trooper: Trooper = {
            kind: rank === 0 && file === 0 ? 'bearer' : rank === 0 && file === company.files - 1 ? 'officer' : this.soldier(rank),
            key: k,
            where: (t) => walk.at(t),
            exposure: rank * 0.3 + company.row * 0.7,
            fires: [28, falls ? 60 : 59],
          };
          this.troops.foe.push(trooper);
          if (falls) this.storms(trooper, walk, company.row * company.ranks + rank, rows * ranks, n, k);
          else {
            const scatter = this.road(campAt + roll(k, 9) * 5, (roll(k, 10) - 0.5) * 16 + (company.angle * line) / 2);
            const far = this.road(campAt + 22 + roll(k, 11) * 5, (roll(k, 12) - 0.5) * 4);
            walk.go(60 + roll(k, 13) * 3, 68 + roll(k, 14) * 3, scatter.u, scatter.v).go(71 + roll(k, 15) * 3, 90, far.u, far.v);
            trooper.gone = 88;
          }
        }
      }
    }

    // Who holds the line: on the walls where there are walls, behind barricades where there are none.
    const posts: Post[] = [];
    if (this.walled) {
      const mine = walls.filter((p) => angleBetween(Math.atan2(p.v, p.u), this.angle) < this.arc + 0.2);
      for (const [i, piece] of mine.entries()) {
        const gateway = piece.kind === 'gate';
        for (const f of gateway ? [0] : [-0.45, 0.45]) {
          const at = { u: piece.u + (piece.to?.u ?? 0) * f, v: piece.v + (piece.to?.v ?? 0) * f };
          posts.push({ u: at.u + 0.02, v: at.v + 0.02, lift: gateway ? 23 : 17, key: mix(piece.key, i, Math.round(f * 10)), side: 'own' });
        }
        if (!gateway && ancient && i % 3 === 1) this.fixture('ladder', 'foe', this.out(piece, 0.45), mix(piece.key, 26), 0, 0, { from: 43 + roll(piece.key, 1) * 4, until: falls ? undefined : 66 });
        else if (!gateway && arms === 'powder' && i % 4 === 1) this.fixture('rubble', 'none', this.out(piece, 0.5), mix(piece.key, 27), 0, 0, { from: 28 + roll(piece.key, 2) * 20 });
      }
    }
    const barricades = this.walled ? 3 : Math.round((this.arc * 2 * line) / 1.9);
    for (let i = 0; i < barricades; i++) {
      const turn = ((i + 0.5) / barricades - 0.5) * this.arc * 2;
      const r = this.walled ? line - 3 : line - 0.3;
      const tangent = octant(-Math.sin(this.angle + turn), Math.cos(this.angle + turn));
      this.fixture(arms === 'rifle' || modern ? 'sandbags' : 'barricade', 'own', this.polar(r, turn), mix(key, i, 28), 0, tangent);
      for (let m = 0; m < 3; m++) {
        const behind = this.polar(r - 0.65, turn + ((m - 1) * 0.5) / line);
        if (this.dryAt(behind)) posts.push({ ...behind, lift: 0, key: mix(key, i, m, 29), side: 'own' });
      }
    }
    posts.sort((a, b) => roll(a.key, 24) - roll(b.key, 24));
    for (let i = 0; i < stands; i++) this.defend(key, i, posts[i], falls);

    // The town's own colours on its walls and in its square, until it gives them up.
    const turns = falls ? startOf(TAKEN, 'surrender') + 3 : undefined;
    this.fixture('banner', 'own', { u: this.squareAt.u - 0.4, v: this.squareAt.v - 0.9 }, mix(key, 72), 0, 0, { turns });
    this.fixture('banner', 'own', { u: this.squareAt.u + 1.2, v: this.squareAt.v + 0.4 }, mix(key, 73), 0, 0, { turns });
    for (const [i, gateway] of walls.filter((p) => p.kind === 'gate').entries()) this.fixture('banner', 'own', gateway, mix(key, i, 74), 30, 0, { turns: turns && turns + roll(key, i, 6) * 3 });
    if (!walls.length) for (const turn of [-0.3, 0.3]) this.fixture('banner', 'own', this.polar(line - 1.4, turn), mix(key, turn > 0 ? 1 : 2, 75), 0, 0, { turns });
    if (falls) {
      this.fixture('whiteflag', 'own', this.out(this.gate, -1.2), mix(key, 76), 0, 0, { from: 70, until: 96 });
      if (this.walled) {
        this.fixture('rubble', 'none', this.out(this.gate, 0.4), mix(key, 31), 0, 0, { from: 60.5 });
        this.fixture('rubble', 'none', this.out(this.gate, -0.6), mix(key, 32), 0, 0, { from: 61 });
      }
    }

    this.arrange(key, falls, size);
    this.command(key, campAt, falls);
    this.aim(key, companies, posts.slice(0, stands), deep, falls);

    this.calls.push({ kind: 'advance', at: 1, x: this.camp[0], y: this.camp[1], side: 'foe' }, { kind: 'charge', at: 43, x: this.front[0], y: this.front[1], side: 'foe' });
    if (falls) {
      const [gx, gy] = this.px(this.gate);
      this.calls.push({ kind: 'breach', at: 60.4, x: gx, y: gy, side: 'foe' }, { kind: 'yield', at: 73, x: this.square[0], y: this.square[1], side: 'own' }, { kind: 'cheer', at: 77, x: this.square[0], y: this.square[1], side: 'foe' });
    } else {
      this.calls.push({ kind: 'retreat', at: 61, x: this.camp[0], y: this.camp[1], side: 'foe' }, { kind: 'cheer', at: 63, x: this.front[0], y: this.front[1], side: 'own' }, { kind: 'cheer', at: 72, x: this.px(this.gate)[0], y: this.px(this.gate)[1], side: 'own' });
    }
  }

  /** What a soldier of a winning army does once the way in is open. */
  private storms(trooper: Trooper, walk: Walk, order: number, of: number, n: number, k: number) {
    // Only so many go in: the rest close up behind and raise a shout.
    if (n >= 66) {
      const up = this.polar(this.near() + 1.5 + roll(k, 16) * 3, (roll(k, 17) - 0.5) * this.arc * 1.4);
      walk.go(66 + roll(k, 18) * 4, 76 + roll(k, 19) * 4, up.u, up.v);
      trooper.cheers = [76, 90];
      // And when it is over they go back to their tents.
      const rest = this.polar(this.line + 8 + roll(k, 32) * 5, (roll(k, 33) - 0.5) * this.arc * 1.8);
      walk.go(90 + roll(k, 34) * 6, 104 + roll(k, 35) * 8, rest.u, rest.v);
      return;
    }
    const start = 60.8 + (order / Math.max(1, of)) * 5 + roll(k, 20) * 0.8;
    const a = (roll(k, 21) - 0.5) * 2.6, r = 1 + Math.sqrt(roll(k, 22)) * 3;
    const toward = this.polar(1.3, 0);
    const spot = { u: this.squareAt.u + toward.u + Math.cos(this.angle + a) * r, v: this.squareAt.v + toward.v + Math.sin(this.angle + a) * r };
    const gate = this.out(this.gate, 0.9);
    walk.go(start, start + 2, gate.u + (roll(k, 23) - 0.5) * 0.8, gate.v + (roll(k, 24) - 0.5) * 0.8);
    this.through(walk, start + 2, Math.max(start + 7, 72 + roll(k, 25) * 6), (roll(k, 26) - 0.5) * 0.9, spot);
    trooper.cheers = [78, 84];
    if (n < 10) return;
    if (n < 34 && this.patrols.length) {
      // Squads set off through the streets, one behind another.
      const w = this.patrols[(n - 10) % this.patrols.length];
      const behind = Math.floor((n - 10) / this.patrols.length) * 0.6;
      trooper.where = (t) => (t < 84 ? walk.at(t) : this.pace(w, (t - 84) * 0.55 - behind, (n % 2 ? 0.22 : -0.22)));
    } else {
      const camp = this.polar(this.line + 7 + roll(k, 27) * 4, (roll(k, 28) - 0.5) * this.arc * 1.5);
      const gateway = this.out(this.gate, 0.8);
      walk.go(86 + roll(k, 29) * 10, 100 + roll(k, 30) * 10, gateway.u, gateway.v).go(100 + roll(k, 30) * 10, 112 + roll(k, 31) * 8, camp.u, camp.v);
    }
  }

  /** Up and down a street from its near end. */
  private pace(w: Way, s: number, aside: number): Place {
    const long = w.length * 2;
    const on = s <= 0 ? 0 : s % long;
    const back = on > w.length;
    const p = along(w, back ? long - on : on);
    const du = back ? -p.du : p.du, dv = back ? -p.dv : p.dv;
    return { u: p.u - dv * aside, v: p.v + du * aside, lift: 0, du, dv, moving: s > 0 };
  }

  /** One of the town's soldiers: to a post or into the reserve as the army comes, and back if it breaks in. */
  private defend(key: number, i: number, post: Post | undefined, falls: boolean) {
    const k = post?.key ?? mix(key, i, 91);
    const { line, angle } = this;
    const home = this.polar(Math.min(line * 0.7, 2 + roll(k, 30) * line * 0.7), (roll(k, 31) - 0.5) * 2.4);
    const outward: [number, number] = [Math.cos(angle), Math.sin(angle)];
    const walk = new Walk(home.u, home.v, ...outward);
    if (post) walk.go(1 + roll(k, 32) * 4, 9 + roll(k, 33) * 5, post.u, post.v, post.lift);
    else {
      const wait = this.polar(line - 2.4 - roll(k, 34) * 3, (roll(k, 35) - 0.5) * this.arc * 1.8);
      walk.go(2 + roll(k, 32) * 5, 12 + roll(k, 33) * 4, wait.u, wait.v);
      if (roll(k, 36) < 0.45) {
        const up = this.polar(line - 1.3, (roll(k, 35) - 0.5) * this.arc * 1.8);
        walk.go(43 + roll(k, 37) * 6, 48 + roll(k, 38) * 6, up.u, up.v);
      }
    }
    const trooper: Trooper = { kind: this.soldier(k), key: k, where: (t) => walk.at(t), exposure: post ? 0 : 0.8, fires: post ? [25, 60] : undefined };
    if (falls) {
      const a = roll(k, 39) * Math.PI * 2, r = 0.4 + Math.sqrt(roll(k, 40)) * 2.1;
      const away = this.polar(1.4, Math.PI);
      walk.go(60 + roll(k, 41) * 4, 68 + roll(k, 42) * 4, this.squareAt.u + away.u + Math.cos(a) * r, this.squareAt.v + away.v + Math.sin(a) * r, 0);
      trooper.yields = 72;
      trooper.kneels = 83;
      trooper.gone = 108;
    } else trooper.cheers = [61 + roll(k, 43) * 2, 84];
    this.troops.own.push(trooper);
  }

  /** The engines and guns, with their crews. */
  private arrange(key: number, falls: boolean, size: number) {
    const { war, line } = this;
    const radius = this.ground.radius;
    const arms = war.arms;
    const inward: [number, number] = [-Math.cos(this.angle), -Math.sin(this.angle)];
    const engine = (kind: UnitKind, r: number, turn: number, n: number): Engine | null => {
      const at = this.polar(r, turn);
      if (!this.dryAt(at)) return null;
      const far = this.polar(r + 17, turn * 0.5);
      const walk = new Walk(far.u, far.v, ...inward).go(0.5 + (n % 5) * 0.4, 14 + (n % 3), at.u, at.v);
      const made: Engine = { kind, key: mix(key, n, 33), walk };
      this.engines.push(made);
      return made;
    };
    const spread = (n: number, of: number) => ((n + 0.5) / of - 0.5) * this.arc * 1.7;
    const many = clamp(Math.round(1 + radius / 9 + size * 5), 1, 7);
    if (arms === 'iron') {
      for (let i = 0; i < Math.min(5, many); i++) engine('catapult', line + 6.2, spread(i, Math.min(5, many)), i);
      if (this.walled && size > 0.35) {
        const tower = engine('tower', line + 5, this.arc * 0.42, 7);
        const at = this.polar(line + 1.4, this.arc * 0.42);
        tower?.walk.go(42, 53, at.u, at.v);
      }
    }
    if (ANCIENT.has(arms) && this.walled) {
      const wait = this.out(this.gate, 5);
      const at = this.out(this.gate, 1.4);
      const walk = new Walk(...this.pair(this.out(this.gate, 20)), ...inward).go(1, 15, wait.u, wait.v).go(42, 47, at.u, at.v);
      this.engines.push({ kind: 'ram', key: mix(key, 34), walk });
    }
    if (arms === 'powder') for (let i = 0; i < many; i++) engine('cannon', line + 5.6, spread(i, many), i);
    if (arms === 'rifle') {
      for (let i = 0; i < many; i++) engine('fieldgun', line + 7, spread(i, many), i);
      for (let i = 0; i < many * 2; i++) {
        const turn = spread(i, many * 2);
        this.fixture('sandbags', 'foe', this.polar(line + 2.8, turn), mix(key, i, 35), 0, octant(-Math.sin(this.angle + turn), Math.cos(this.angle + turn)), { from: 17 + roll(key, i, 36) * 6 });
      }
    }
    if (arms === 'motor' || arms === 'drone') {
      const kind = arms === 'motor' ? 'tank' : 'walker';
      for (let i = 0; i < many + 1; i++) {
        const turn = spread(i, many + 1);
        const tank = engine(kind, line + 6, turn, i);
        if (!tank) continue;
        const up = this.polar(line + 2.6, turn);
        tank.walk.go(23 + (i % 3), 32 + (i % 3) * 2, up.u, up.v);
        if (!falls) {
          const far = this.polar(line + 26, turn * 0.5);
          tank.walk.go(61 + (i % 3), 86, far.u, far.v);
          tank.gone = 86;
        } else if (i < 2) {
          const gate = this.out(this.gate, 0.9);
          const a = (i - 0.5) * 2.2;
          tank.walk.go(61 + i * 2, 64 + i * 2, gate.u, gate.v);
          this.through(tank.walk, 64 + i * 2, 78 + i * 2, 0, { u: this.squareAt.u + Math.cos(this.angle + a) * 3.2, v: this.squareAt.v + Math.sin(this.angle + a) * 3.2 });
        }
      }
    }
    // The crews, standing by their pieces, who run for it if the day is lost.
    for (const piece of this.engines) {
      if (piece.kind === 'tank' || piece.kind === 'walker') continue;
      for (let i = 0; i < 3; i++) {
        const side = i === 2 ? 0 : i ? 1 : -1;
        const k = mix(piece.key, i);
        const beside = (t: number): Place => {
          const at = piece.walk.at(t);
          return { u: at.u - inward[0] * (i === 2 ? 1.4 : 0.2) - inward[1] * side * 1.05, v: at.v - inward[1] * (i === 2 ? 1.4 : 0.2) + inward[0] * side * 1.05, lift: 0, du: inward[0], dv: inward[1], moving: at.moving };
        };
        let where = beside;
        if (!falls) {
          const from = beside(61);
          const far = this.road(line + 28 + roll(k, 1) * 6, (roll(k, 2) - 0.5) * 8);
          const flee = new Walk(from.u, from.v, ...inward).go(61 + roll(k, 3) * 2, 84, far.u, far.v);
          where = (t) => (t < 61 ? beside(t) : flee.at(t));
        }
        this.troops.foe.push({ kind: this.soldier(1), key: k, where, exposure: 1.3, gone: falls ? undefined : 86 });
      }
    }
  }

  private pair(p: Point): [number, number] {
    return [p.u, p.v];
  }

  /** A ruler there in person, riding with their own side. */
  private command(key: number, campAt: number, falls: boolean) {
    const inward: [number, number] = [-Math.cos(this.angle), -Math.sin(this.angle)];
    if (this.war.leader) {
      const start = this.road(campAt + 8, -0.4), camp = this.road(campAt + 0.8, -2.6), watch = this.road(this.near() + 4.2, -1.8);
      const walk = new Walk(start.u, start.v, ...inward).go(0.5, 12, camp.u, camp.v).go(23, 31, watch.u, watch.v);
      const chief: Chief = { side: 'foe', key: mix(key, 301), walk };
      if (falls) {
        const gate = this.out(this.gate, 0.9);
        walk.go(65, 69, gate.u, gate.v);
        this.through(walk, 69, 79, 0, { u: this.squareAt.u + 0.3, v: this.squareAt.v - 0.2 });
      } else {
        const far = this.road(campAt + 26, -1);
        walk.go(62, 84, far.u, far.v);
        chief.gone = 84;
      }
      this.chiefs.push(chief);
    }
    if (this.war.lord) {
      const home = this.squareAt, stand = this.polar(this.line - 2.1, 0.12);
      const outward: [number, number] = [-inward[0], -inward[1]];
      const walk = new Walk(home.u, home.v, ...outward).go(2, 13, stand.u, stand.v);
      const chief: Chief = { side: 'own', key: mix(key, 302), walk };
      // A ruler does not wait to be taken: they ride out by the far side.
      if (falls) {
        const away = this.polar(this.ground.radius + 8, Math.PI - 0.3);
        walk.go(60, 66, this.squareAt.u, this.squareAt.v).go(66, 80, away.u, away.v);
        chief.gone = 80;
      }
      this.chiefs.push(chief);
    }
  }

  /** Sets out who looses what at whom, and how often. */
  private aim(key: number, companies: Company[], posts: Post[], deep: number, falls: boolean) {
    const { war, line } = this;
    const arms = war.arms;
    const ancient = ANCIENT.has(arms);
    const inTown = (n: number, k: number, far: number): [number, number] => this.px(this.polar(line - 1 - roll(k, n, 1) * far, (roll(k, n, 2) - 0.5) * this.arc * 2));
    const atLine = (k: number, lift: number): [number, number] => {
      const post = posts[k % Math.max(1, posts.length)];
      if (!post) return this.px(this.polar(line, 0));
      const [x, y] = this.px(post);
      return [x, y - post.lift - lift];
    };
    const small: ShotKind = ancient ? 'arrows' : arms === 'powder' ? 'musket' : arms === 'drone' ? 'bolt' : 'rifle';
    const pace = small === 'arrows' ? 4.2 : small === 'musket' ? 5.5 : small === 'bolt' ? 1.5 : 1.7;
    const flight = small === 'arrows' ? 1.5 : 0.18;
    const stop = falls ? 61 : 63;
    /** Where the front of a company is. */
    const stand = (company: Company, at: number) => {
      const near = this.near(), range = near + (ancient ? 2 : 1.2);
      const r = at < 25 ? line + 6 : at < 44 ? range : near;
      return r + company.row * deep;
    };
    for (const [i, company] of companies.entries()) {
      // The lines behind hold their fire.
      if (company.row > 0) continue;
      this.batteries.push({
        kind: small, side: 'foe', every: pace, phase: roll(company.key, 41) * pace, flight, key: mix(company.key, 42), from: 28, until: stop - 1,
        aim: (_, at, k) => ({ from: this.px(this.polar(stand(company, at), company.angle)), to: atLine(k, 4) }),
      });
      this.batteries.push({
        kind: small, side: 'own', every: pace * 1.15, phase: roll(company.key, 43) * pace, flight, key: mix(company.key, 44), from: 26, until: falls ? 60 : 68,
        aim: (_, at, k) => {
          if (!posts.length) return null;
          const post = posts[(k + i * 7) % posts.length];
          const [x, y] = this.px(post);
          // After the repulse they shoot at the backs of those going.
          return { from: [x, y - post.lift - 8], to: this.px(this.polar((at > 61 ? line + 7 : stand(company, at)), company.angle + (roll(k, 3) - 0.5) * 0.2)) };
        },
      });
    }
    for (const [i, engine] of this.engines.entries()) {
      const from = (at: number) => this.px(engine.walk.at(at));
      const battery = (kind: ShotKind, every: number, phase: number, time: number, window: [number, number], aim: Battery['aim']) =>
        this.batteries.push({ kind, side: 'foe', every, phase, flight: time, key: engine.key, from: window[0], until: window[1], aim });
      const guns: [number, number] = [22.5 + (i % 4) * 0.8, stop];
      if (engine.kind === 'catapult') battery('stone', 7, i * 2.3, 2, guns, (n, at, k) => ({ from: [from(at)[0], from(at)[1] - 18], to: roll(k, 4) < 0.5 ? atLine(k, 0) : inTown(n, k, 5) }));
      else if (engine.kind === 'ram') battery('ram', 2.6, 0.5, 0.1, [47, 60], (_, at) => ({ from: from(at), to: this.px(this.gate) }));
      else if (engine.kind === 'cannon') battery('cannon', 6.5, i * 1.7, 0.7, guns, (n, at, k) => ({ from: [from(at)[0], from(at)[1] - 7], to: roll(k, 4) < 0.6 ? atLine(k, 0) : inTown(n, k, 6) }));
      else if (engine.kind === 'fieldgun') battery('shell', 5.5, i * 1.4, 1.4, guns, (n, at, k) => ({ from: [from(at)[0], from(at)[1] - 8], to: inTown(n, k, 7) }));
      else if (engine.kind === 'tank' || engine.kind === 'walker') {
        battery('tankgun', 5, i * 1.3, 0.2, [26, stop], (n, at, k) => {
          const [x, y] = from(at);
          return { from: [x, y - 11], to: inTown(n, k, 4) };
        });
      }
    }
    // Guns further back than can be seen.
    if (arms === 'motor' || arms === 'drone') {
      for (let i = 0; i < 2; i++) {
        this.batteries.push({ kind: 'shell', side: 'foe', every: 4.6, phase: i * 2.2, flight: 1.4, key: mix(key, i, 45), from: 23, until: stop, aim: (n, _, k) => ({ from: [this.camp[0], this.camp[1] - 40], to: inTown(n, k, 8) }) });
      }
    }
    if (ancient || arms === 'powder') {
      const clash = (spot: [number, number], i: number, window: [number, number]) => {
        this.melee.push(spot);
        this.batteries.push({ kind: 'clash', side: 'foe', every: 1.3, phase: i * 0.37, flight: 0.1, key: mix(key, i, 46), from: window[0], until: window[1], aim: (_, __, k) => ({ from: spot, to: [spot[0] + (roll(k, 5) - 0.5) * 20, spot[1] - 6 - roll(k, 6) * 8] }) });
      };
      const at: [number, number] = [46, falls ? 62 : 61];
      clash(this.px(this.out(this.gate, 0.8)), 0, at);
      if (this.walled) for (const [i, turn] of [-0.35, 0.28].entries()) clash(this.px(this.polar(line + 0.6, turn)), i + 1, at);
      if (falls) {
        for (const [i, f] of [0.4, 0.7].entries()) clash(this.px(along(this.breach!, this.breach!.length * f)), i + 3, [63 + i * 2, 71 + i]);
      }
    } else if (falls) {
      // Shooting goes on from house to house as they come in.
      for (const [i, f] of [0.3, 0.55, 0.8].entries()) {
        const spot = this.px(along(this.breach!, this.breach!.length * f));
        this.batteries.push({ kind: small, side: i % 2 ? 'own' : 'foe', every: pace, phase: i * 0.5, flight, key: mix(key, i, 47), from: 62 + i * 2, until: 71 + i, aim: (_, __, k) => ({ from: [spot[0] + (roll(k, 5) - 0.5) * 60, spot[1] - 6], to: [spot[0] + (roll(k, 6) - 0.5) * 70, spot[1] - 6 + (roll(k, 7) - 0.5) * 30] }) });
      }
    }
  }

  private burn(key: number, most: number, cold: boolean) {
    const inside = this.falls || this.war.mode === 'held';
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
    for (const [i, p] of chosen.entries()) {
      const [x, y] = this.px(p);
      const blaze = { x, y, depth: p.u + p.v, high: HIGH[p.kind] ?? 20, size: 9 + (mix(key, p.key) % 12), key: mix(key, p.key), cold: cold && roll(key, p.key, 52) < 0.75, prop: p };
      // One after another under the bombardment, and the rest as the town is broken into.
      const from = !this.plot ? 0 : i < 9 || !this.falls ? 25 + i * 3.4 : 61 + (i - 9) * 0.9;
      // By the time the quiet comes most are burning down.
      const out = this.plot && roll(key, p.key, 53) < 0.82 ? 88 + roll(key, p.key, 54) * 34 : Infinity;
      this.flames.push({ blaze, from, out });
    }
  }

  /** What burns at a moment: catching, at its height, or only smoking. */
  fires(t: number): Blaze[] {
    const found: Blaze[] = [];
    for (const { blaze, from, out } of this.flames) {
      if (!this.plot) found.push(blaze);
      else if (t >= from && (!this.blow || from < this.blow.at)) found.push({ ...blaze, size: blaze.size * Math.min(1, 0.3 + (t - from) / 8), cold: t >= out });
    }
    return found;
  }

  /** The pieces of wall that have given way by a moment. */
  breached(t: number): Prop[] {
    return t >= startOf(TAKEN, 'breach') + 0.4 && !(this.blow && this.blow.at < startOf(TAKEN, 'breach')) ? this.broken : [];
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

  /** Streets that new masters walk. */
  private patrol() {
    const reach = clamp(this.ground.radius * 0.8, 4, 14);
    for (let i = 0; i < 5; i++) {
      const end = this.polar(reach, (i / 5) * Math.PI * 2 + 0.4);
      const path = this.streetsBetween(this.squareAt, end);
      if (path.length >= 4) this.patrols.push(way([this.squareAt, ...path]));
    }
  }

  private sentry(side: 'own' | 'foe', at: Point, du: number, dv: number, key: number, lift = 0, kind = this.soldier(key)) {
    const place: Place = { u: at.u, v: at.v, lift, du, dv, moving: false };
    this.troops[side].push({ kind, key, where: () => place, exposure: 0 });
  }

  /** New masters keeping a town: sentries, banners and squads going through the streets. */
  private garrison(key: number, walls: Prop[]) {
    const square = this.squareAt;
    const out: [number, number] = [Math.cos(this.angle), Math.sin(this.angle)];
    for (let i = 0; i < 4; i++) {
      const at = { u: square.u + Math.cos(i * 1.57 + 0.7) * 1.9, v: square.v + Math.sin(i * 1.57 + 0.7) * 1.9 };
      if (this.dryAt(at)) this.sentry('foe', at, ...out, mix(key, i, 71));
    }
    this.fixture('banner', 'foe', { u: square.u - 0.4, v: square.v - 0.9 }, mix(key, 72));
    this.fixture('banner', 'foe', { u: square.u + 1.2, v: square.v + 0.4 }, mix(key, 73));
    for (const [i, gate] of walls.filter((p) => p.kind === 'gate').entries()) {
      this.fixture('banner', 'foe', gate, mix(key, i, 74), 30);
      this.sentry('foe', { u: gate.u - 0.5, v: gate.v - 0.5 }, ...out, mix(key, i, 75));
    }
    for (const [i, w] of this.patrols.entries()) {
      for (let n = 0; n < 6; n++) {
        const lead = i * 5.3 - Math.floor(n / 2) * 0.55;
        const long = w.length * 2;
        this.troops.foe.push({ kind: n === 0 ? 'bearer' : this.soldier(1), key: mix(i, n, 93), exposure: 0, where: (t) => this.pace(w, ((((t * 0.55 + lead) % long) + long) % long) + 1e-4, n % 2 ? 0.22 : -0.22) });
      }
    }
  }

  /** The watch a country at war keeps: on the walls, or at posts on the roads in. */
  private guard(key: number, walls: Prop[]) {
    const towards = this.war.bearing !== null;
    // After a fight in the open the watch is doubled on the side the enemy came from.
    const wary = this.war.mode === 'guard';
    const watch = (at: Point, lift: number, k: number) => {
      const long = Math.hypot(at.u, at.v) || 1;
      this.sentry('own', at, at.u / long, at.v / long, k, lift);
    };
    if (walls.length) {
      for (const [i, piece] of walls.entries()) {
        const facing = towards && angleBetween(Math.atan2(piece.v, piece.u), this.angle) < 1;
        if (piece.kind === 'gate') {
          watch({ u: piece.u + 0.02, v: piece.v + 0.02 }, 23, mix(piece.key, 81));
          this.fixture('banner', 'own', piece, mix(piece.key, 82), 30);
        } else if (facing ? wary || i % 2 === 0 : i % 5 === 0) watch({ u: piece.u + 0.02, v: piece.v + 0.02 }, 17, mix(piece.key, 83));
      }
    } else {
      const radius = Math.max(4, Math.min(this.ground.radius + 0.5, 15));
      for (let i = 0; i < 6; i++) {
        const turn = towards ? [0, -0.45, 0.45, -0.9, 0.9, Math.PI][i] : (i / 6) * Math.PI * 2;
        const at = this.polar(radius, turn);
        if (!this.dryAt(at)) continue;
        this.fixture(this.war.arms === 'rifle' || this.war.arms === 'motor' || this.war.arms === 'drone' ? 'sandbags' : 'barricade', 'own', at, mix(key, i, 84), 0, octant(-Math.sin(this.angle + turn), Math.cos(this.angle + turn)));
        if (towards && i < 3) this.fixture('banner', 'own', this.polar(radius - 0.9, turn + 0.08), mix(key, i, 85));
        for (let n = 0; n < (wary && i < 3 ? 5 : 2); n++) watch(this.polar(radius - 0.6, turn + ((n - 0.5) * 1.1) / radius), 0, mix(key, i, n, 86));
      }
    }
    this.fixture('banner', 'own', { u: this.squareAt.u - 1.4, v: this.squareAt.v + 0.2 }, mix(key, 87));
  }

  /** Drill in the square by day, and company after company down the road to the front. */
  private drill() {
    const first = this.troops.own.length;
    const squads = this.ground.radius >= 8 ? 2 : 1;
    for (let q = 0; q < squads; q++) {
      const axis = this.angle + q * Math.PI;
      const au = Math.cos(axis), av = Math.sin(axis);
      const side = q ? -1.5 : 1.5;
      const squad = (rank: number, file: number, key: number, kind: UnitKind) => {
        this.troops.own.push({
          kind, key, exposure: 0,
          where: (time) => {
            const period = 12;
            const f = (((time + q * 5) % period) + period) % period / period;
            const forward = f < 0.4 ? f / 0.4 : f < 0.5 ? 1 : f < 0.9 ? 1 - (f - 0.5) / 0.4 : 0;
            const turned = f >= 0.45 && f < 0.95;
            const walking = f < 0.4 || (f >= 0.5 && f < 0.9);
            const on = forward * 1.8 - rank * 0.5 - 0.6, across = (file - 1.5) * 0.48 + side * 0.4;
            return { u: this.squareAt.u + au * on - av * across, v: this.squareAt.v + av * on + au * across, lift: 0, du: turned ? -au : au, dv: turned ? -av : av, moving: walking };
          },
        });
      };
      for (let rank = 0; rank < 3; rank++) for (let file = 0; file < 4; file++) squad(rank, file, mix(q, rank, file, 94), this.soldier(rank === 2 ? 0 : 1));
      this.sentry('own', { u: this.squareAt.u - au * 0.9 - av * side * 1.1, v: this.squareAt.v - av * 0.9 + au * side * 1.1 }, au, av, mix(q, 95), 0, 'officer');
    }
    this.drilling = first;
    this.drilled = this.troops.own.length - first;
    const w = this.march;
    if (!w) return;
    const spacing = 0.52, men = 42, gap = 7;
    const column = Math.ceil(men / 3) * spacing + gap;
    const many = Math.ceil((w.length + column) / column);
    for (let c = 0; c < many; c++) {
      for (let n = -1; n < men; n++) {
        const behind = n < 0 ? -0.8 : Math.floor(n / 3) * spacing;
        const aside = n < 0 ? 0 : ((n % 3) - 1) * 0.4;
        this.troops.own.push({
          kind: n < 0 ? 'bearer' : n === 0 ? 'officer' : this.soldier(n % 9 === 0 ? 0 : 1), key: mix(c, n, 96), exposure: 0,
          where: (time) => {
            const s = ((time * 0.8 + c * column) % (many * column)) - behind;
            const p = along(w, s);
            return { u: p.u - p.dv * aside, v: p.v + p.du * aside, lift: 0, du: p.du, dv: p.dv, moving: true, alpha: s < 0 || s > w.length ? 0 : clamp(Math.min(s / 1.5, (w.length - s) / 3), 0, 1) };
          },
        });
      }
    }
  }

  private unit(out: Unit[], kind: UnitKind, side: Unit['side'], p: Point, du: number, dv: number, frame: number, key: number, alpha = 1) {
    if (this.wet(p.u, p.v) || alpha <= 0) return;
    const at = this.ground.project(p.u, p.v);
    out.push({ kind, side, x: at.x, y: at.y, depth: p.u + p.v, lift: 0, heading: octant(du, dv), frame, key, alpha });
  }

  /** Everyone and everything that moves, at a second of the story. `day` is 0 by night, 1 by day. */
  units(time: number, day: number): Unit[] {
    const out: Unit[] = [];
    const { war, blow } = this;
    const step = Math.floor(time * 5);
    this.soldiersInto(out, time);
    // Nobody drills in the dark.
    if (day <= 0.3 && this.drilled) {
      for (let i = out.length - 1; i >= 0; i--) {
        const u = out[i];
        if (u.side === 'own' && u.index !== undefined && u.index >= this.drilling && u.index < this.drilling + this.drilled) out.splice(i, 1);
      }
    }

    // What a disaster does to the pieces and those who command: gone with it, near where it struck.
    const stood = blow ? Math.min(time, blow.at) : time;
    const harmed = blow ? clamp01(1 - (time - blow.at - 1.5) / 2) : 1;
    for (const engine of this.engines) {
      if (engine.gone !== undefined && stood >= engine.gone) continue;
      const at = engine.walk.at(stood);
      const fade = (engine.gone === undefined ? 1 : clamp01((engine.gone - stood) / 3)) * harmed;
      let frame = 0;
      const firing = this.plot !== null && stood > 22 && stood < 63;
      if (engine.kind === 'catapult') frame = firing && (time + (engine.key % 7)) % 7 < 0.6 ? 1 : 0;
      if (engine.kind === 'walker') frame = at.moving ? step & 1 : 0;
      if (engine.kind === 'ram') {
        const swing = stood >= 47 && stood < 60 && !blow ? Math.sin((time - 0.5) * ((Math.PI * 2) / 2.6) + Math.PI / 2) : 0;
        this.unit(out, 'ram', 'foe', this.out(at, -Math.max(0, swing) * 0.35), at.du, at.dv, 0, engine.key, fade);
      } else this.unit(out, engine.kind, 'foe', at, at.du, at.dv, frame, engine.key, fade);
    }
    for (const chief of this.chiefs) {
      if (chief.gone !== undefined && stood >= chief.gone) continue;
      const at = chief.walk.at(stood);
      const fade = (chief.gone === undefined ? 1 : clamp01((chief.gone - stood) / 3)) * harmed;
      this.unit(out, 'chief', chief.side, at, at.du, at.dv, at.moving && !blow ? step & 1 : 0, chief.key, fade);
    }

    if (this.march && war.mode === 'muster') {
      const w = this.march;
      const spacing = 0.52, men = 42, gap = 7;
      const column = Math.ceil(men / 3) * spacing + gap;
      const many = Math.ceil((w.length + column) / column);
      for (let c = 0; c < many; c++) {
        const wagon = ((time * 0.8 + c * column) % (many * column)) - Math.ceil(men / 3) * spacing - 1.6;
        if (wagon <= 0 || wagon >= w.length) continue;
        const p = along(w, wagon);
        this.unit(out, war.arms === 'motor' || war.arms === 'drone' ? 'tank' : war.arms === 'powder' || war.arms === 'rifle' ? 'cannon' : 'handcart', 'own', p, p.du, p.dv, step & 1, mix(c, 97), clamp(Math.min(wagon / 1.5, (w.length - wagon) / 3), 0, 1));
      }
    }

    // Those who are getting out, with what they can carry: more of them as it grows worse, none once
    // it is over.
    const leaving = !this.plot ? 0 : clamp01((time - 6) / 24) * (this.falls ? clamp01((108 - time) / 12) : clamp01((72 - time) / 12));
    if (this.flight.length && leaving > 0) {
      const cars = this.ground.place.has.car;
      const many = clamp(Math.round(18 + this.ground.radius * 2.4), 18, 64);
      for (let i = 0; i < many; i++) {
        const w = this.flight[i % this.flight.length];
        const k = mix(war.key, i, 98);
        if (roll(k, 10) >= leaving) continue;
        const driving = cars > 0.1 && roll(k, 5) < Math.min(0.3, cars * 0.4);
        const cart = !driving && roll(k, 6) < 0.16 && this.ground.place.techniques.includes('wheel');
        const speed = driving ? 1.7 : (cart ? 0.6 : 0.75 + roll(k, 7) * 0.6);
        const long = w.length + 3;
        const s = ((time * speed + roll(k, 8) * long) % long + long) % long;
        if (s > w.length) continue;
        const p = along(w, s);
        const aside = (roll(k, 9) - 0.5) * 0.8;
        const alpha = clamp(Math.min(s / 1.2, (w.length - s) / 3), 0, 1);
        this.unit(out, driving ? 'car' : cart ? 'handcart' : 'civil', 'none', { u: p.u - p.dv * aside, v: p.v + p.du * aside }, p.du, p.dv, (Math.floor(time * speed * 6) + i) & 1, k, alpha);
      }
    }
    return out;
  }

  /** Whether one of the town's own people, who would be out of doors, has taken shelter instead. */
  shelters(key: number, u: number, v: number, t = 50): boolean {
    return roll(key, 77) >= this.stays(u, v, t);
  }

  /** The share of the town's own people still to be seen out of doors at a spot, at a second of the story. */
  stays(u: number, v: number, t = 50): number {
    const mode = this.war.mode;
    if (mode === 'muster') return 0.92;
    if (mode === 'guard') return 0.75;
    if (mode === 'held') return 0.55;
    const toward = (u * Math.cos(this.angle) + v * Math.sin(this.angle)) / Math.max(1, this.line);
    if (this.blow && t >= this.blow.at) return 0.04;
    const fight = toward > 0.45 ? 0.02 : this.falls && t >= 60 ? 0.07 : toward > 0 ? 0.1 : 0.22;
    // They go in as the army comes up, and come out again when it is over.
    const quiet = this.falls ? 0.55 : 0.88;
    const over = this.falls ? 84 : 72;
    if (t >= over) return fight + (quiet - fight) * clamp01((t - over) / 20);
    return 0.9 + (fight - 0.9) * clamp01((t - 3) / 17);
  }
}
