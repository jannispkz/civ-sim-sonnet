/**
 * A battle on the way to a town, as the record says one was fought: two armies in open country, who
 * draw up, shoot, close and break, or two fleets at sea, which exchange fire and close while ships
 * burn and go down. It is told on the same kind of clock as a siege, and every soldier or ship is the
 * same one throughout.
 */
import { mix, roll } from '../shared/rng.ts';
import { Battlefield, type Blaze, clamp, clamp01, octant, type ShotKind, type Trooper, type Unit, type UnitKind, Walk } from './battle.ts';
import { choose, type Losses, Roll, type SideName } from './casualties.ts';
import { ANCIENT, FORMATION, streetAngle, strength } from './siege.ts';
import { FIELD, SEA } from './story.ts';
import type { FieldAt } from './warfare.ts';

const SIDES = ['foe', 'own'] as const;

const LAND_LOSSES: Record<'winner' | 'loser', Losses> = {
  winner: { share: 0.14, windows: [[16, 28, 0.35], [31, 40, 0.55], [40, 46, 0.1]] },
  loser: { share: 0.44, windows: [[16, 28, 0.25], [31, 40, 0.45], [40, 52, 0.3]] },
};
const SEA_LOSSES: Record<'winner' | 'loser', Losses> = {
  winner: { share: 0.14, windows: [[18, 32, 0.4], [34, 46, 0.6]] },
  loser: { share: 0.48, windows: [[18, 32, 0.35], [34, 46, 0.45], [46, 54, 0.2]] },
};

/** Seconds a stricken ship takes to go under. */
export const SINKING = 7;

interface Piece {
  kind: UnitKind;
  side: SideName;
  key: number;
  walk: Walk;
  gone?: number;
  /** When it is knocked out and burns where it is. */
  dies?: number;
}

export class Field extends Battlefield {
  /** The direction the attackers came from, as an angle in street coordinates. */
  readonly angle: number;
  readonly camp: [number, number];
  readonly front: [number, number] = [0, 0];
  private readonly pieces: Piece[] = [];
  private readonly chiefs: Piece[] = [];
  private readonly known = new Map<number, boolean>();

  /** `water` says whether there is open water at a spot, in art pixels from the middle of the field. */
  constructor(readonly war: FieldAt, private readonly water: (x: number, y: number) => boolean) {
    super();
    this.angle = streetAngle(war.bearing);
    this.plot = war.kind === 'sea' ? SEA : FIELD;
    const far = this.at(24, 0);
    this.camp = this.px(far.u, far.v);
    if (war.kind === 'sea') this.fleets();
    else this.armies();
    const losses = war.kind === 'sea' ? SEA_LOSSES : LAND_LOSSES;
    const until = war.kind === 'sea' ? 54 : 52;
    const falls = (side: SideName) =>
      choose(mix(war.key, side === 'foe' ? 201 : 202), this.troops[side].length, losses[side === war.winner ? 'winner' : 'loser'], (i) => this.troops[side][i].exposure, this.blows(side, until));
    this.roll = new Roll({ foe: falls('foe'), own: falls('own') });
    if (war.kind === 'sea') this.wreckage();
  }

  project(u: number, v: number) {
    return { x: (u - v) * 16, y: (u + v) * 8 };
  }

  private px(u: number, v: number): [number, number] {
    const p = this.project(u, v);
    return [p.x, p.y];
  }

  /** Dry land for ships, or water for soldiers. */
  wet(u: number, v: number) {
    const [x, y] = this.px(u, v);
    const key = Math.round(x / 12) * 65536 + Math.round(y / 12);
    let water = this.known.get(key);
    if (water === undefined) this.known.set(key, (water = this.water(x, y)));
    return this.war.kind === 'sea' ? !water : water;
  }

  /** A spot `r` toward where the attackers came from, and `aside` of that line. */
  private at(r: number, aside: number) {
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return { u: c * r - s * aside, v: s * r + c * aside };
  }

  /** The way a side faces: at the other. */
  private facing(side: SideName): [number, number] {
    const sign = side === 'foe' ? -1 : 1;
    return [Math.cos(this.angle) * sign, Math.sin(this.angle) * sign];
  }

  private armies() {
    const { war } = this;
    const arms = war.arms;
    const ancient = ANCIENT.has(arms);
    const modern = arms === 'motor' || arms === 'drone';
    const closes = !modern;
    for (const side of SIDES) {
      const sign = side === 'foe' ? 1 : -1;
      const won = side === war.winner;
      const face = this.facing(side);
      const many = side === 'foe' ? war.men : war.foes;
      const size = strength(many);
      const men = Math.round((30 + size * 190) * (modern ? 0.7 : 1));
      const [files, gap] = FORMATION[arms];
      const count = clamp(Math.ceil(men / (files * 3)), 2, 9);
      const ranks = Math.max(1, Math.ceil(men / count / files));
      const abreast = Math.min(5, count);
      const rows = Math.ceil(count / abreast);
      const deep = ranks * 0.56 + 1;
      const wide = files * gap + 0.9;
      const loose = ancient ? 0.12 : arms === 'powder' ? 0.08 : 0.5;
      let n = 0;
      for (let c = 0; c < count; c++) {
        const row = Math.floor(c / abreast);
        const across = row === rows - 1 ? count - row * abreast : abreast;
        const centre = ((c % abreast) - (across - 1) / 2) * wide;
        for (let rank = 0; rank < ranks; rank++) {
          for (let file = 0; file < files && n < men; file++, n++) {
            const k = mix(war.key, side === 'foe' ? 1 : 2, n);
            const aside = centre + (file - (files - 1) / 2) * gap + (roll(k, 2) - 0.5) * loose;
            const jig = (roll(k, 1) - 0.5) * loose;
            const point = (r: number, at = aside) => this.at(sign * (r + jig), at);
            const start = point(21 + row * deep + rank * 0.56, aside * 0.7);
            const line = point(8.5 + row * deep + rank * 0.56);
            const near = point((modern ? 7 : 5.5) + row * deep + rank * 0.56);
            const walk = new Walk(start.u, start.v, ...face)
              .go(roll(k, 3), 10 + roll(k, 4) * 2.5, line.u, line.v)
              .go(13 + row * 0.7 + roll(k, 5), 19 + row + roll(k, 6), near.u, near.v);
            // The front ranks meet in the middle; those behind press up after them.
            const meet = point(closes ? 0.45 + (row * deep + rank * 0.56) * 0.55 + roll(k, 7) * 0.3 : 3.4 + row * deep + rank * 0.56, aside * 0.92);
            walk.go(28 + row * 1.2 + roll(k, 8) * 0.8, 33 + row * 1.6 + roll(k, 9), meet.u, meet.v);
            const trooper: Trooper = {
              kind: rank === 0 && file === 0 ? 'bearer' : rank === 0 && file === files - 1 ? 'officer' : !ancient ? 'gun' : rank === ranks - 1 || row > 0 ? 'archer' : 'spear',
              key: k,
              where: (t) => walk.at(t),
              exposure: rank * 0.3 + row * 0.7,
              fires: closes ? [13, 28] : [13, 42],
            };
            if (won) {
              const on = this.at(-sign * (2.5 + roll(k, 10) * 5), aside * (1 + roll(k, 11) * 0.3));
              walk.go(42 + roll(k, 12) * 3, 49 + roll(k, 13) * 3, on.u, on.v);
              trooper.cheers = [50, 74];
            } else {
              const away = this.at(sign * (24 + roll(k, 10) * 10), aside * (1.4 + roll(k, 11)) + (roll(k, 14) - 0.5) * 5);
              walk.go(40 + roll(k, 12) * 3 + row * 0.4, 55 + roll(k, 13) * 4, away.u, away.v);
              trooper.gone = 58;
            }
            this.troops[side].push(trooper);
          }
        }
      }

      const back = rows * deep;
      const guns = clamp(Math.round(1 + size * 5), 1, 5);
      const engine: UnitKind | null = arms === 'iron' ? 'catapult' : arms === 'powder' ? 'cannon' : arms === 'rifle' ? 'fieldgun' : arms === 'motor' ? 'tank' : arms === 'drone' ? 'walker' : null;
      for (let i = 0; engine && i < guns; i++) {
        const k = mix(war.key, side === 'foe' ? 31 : 32, i);
        const aside = (i - (guns - 1) / 2) * (modern ? 3.4 : 4);
        const r = modern ? 6.5 : 11 + back;
        const start = this.at(sign * (25 + back), aside);
        const stand = this.at(sign * r, aside);
        const walk = new Walk(start.u, start.v, ...face).go(roll(k, 1), 11 + roll(k, 2) * 2, stand.u, stand.v);
        const piece: Piece = { kind: engine, side, key: k, walk };
        if (modern) {
          const close = this.at(sign * 4.5, aside);
          walk.go(28 + roll(k, 3) * 2, 36, close.u, close.v);
          // Armour that is hit burns where it stands.
          if (roll(k, 4) < (won ? 0.2 : 0.6)) piece.dies = 24 + roll(k, 5) * 20;
          else {
            const to = won ? this.at(-sign * 4, aside) : this.at(sign * 32, aside * 1.5);
            walk.go(42, won ? 52 : 58, to.u, to.v);
            if (!won) piece.gone = 58;
          }
        }
        this.pieces.push(piece);
      }
      if (side === 'foe' ? war.leader : war.lord) {
        const k = mix(war.key, side === 'foe' ? 301 : 302);
        const start = this.at(sign * (26 + back), 1);
        const stand = this.at(sign * (10 + back), -2);
        const walk = new Walk(start.u, start.v, ...face).go(0.5, 11, stand.u, stand.v);
        const chief: Piece = { kind: 'chief', side, key: k, walk };
        if (won) {
          const on = this.at(sign * 1, -1);
          walk.go(43, 52, on.u, on.v);
        } else {
          const away = this.at(sign * 34, -4);
          walk.go(39, 55, away.u, away.v);
          chief.gone = 56;
        }
        this.chiefs.push(chief);
      }
      const gone = won ? undefined : 44;
      for (let i = 0; i < 2; i++) {
        const spot = this.at(sign * (11.5 + back), (i - 0.5) * wide * 1.6);
        this.banner(side, spot.u, spot.v, mix(war.key, side === 'foe' ? 41 : 42, i), 9, gone);
      }
      for (let i = 0; i < 1 + Math.round(size * 3); i++) {
        const k = mix(war.key, side === 'foe' ? 51 : 52, i);
        const spot = this.at(sign * (15 + back + roll(k, 1) * 3), (i - 1.5) * 4.5);
        if (this.wet(spot.u, spot.v)) continue;
        const [x, y] = this.px(spot.u, spot.v);
        this.fixtures.push({ kind: 'wagon', side, x, y, depth: spot.u + spot.v, lift: 0, heading: octant(...face), key: k, from: 11 });
      }
      this.shooting(side, abreast, rows, deep, wide, guns, engine);
    }
    if (closes) {
      for (let i = 0; i < 4; i++) {
        const spot = this.at(0, (i - 1.5) * 3.2);
        const [x, y] = this.px(spot.u, spot.v);
        this.melee.push([x, y]);
        this.batteries.push({ kind: 'clash', side: i % 2 ? 'own' : 'foe', every: 1.2, phase: i * 0.31, flight: 0.1, key: mix(war.key, i, 46), from: 33, until: 43, aim: (_, __, k) => ({ from: [x, y], to: [x + (roll(k, 5) - 0.5) * 26, y - 6 - roll(k, 6) * 8] }) });
      }
    }
    const [x, y] = this.front;
    this.calls.push(
      { kind: 'advance', at: 1, x: this.camp[0], y: this.camp[1], side: 'foe' },
      { kind: 'advance', at: 3.5, x: -this.camp[0], y: -this.camp[1], side: 'own' },
      { kind: 'charge', at: 28, x, y, side: war.winner },
      { kind: 'retreat', at: 41, x, y, side: war.winner === 'foe' ? 'own' : 'foe' },
      { kind: 'cheer', at: 50, x, y, side: war.winner },
    );
  }

  private banner(side: SideName, u: number, v: number, key: number, from: number, until?: number) {
    if (this.wet(u, v)) return;
    const [x, y] = this.px(u, v);
    this.fixtures.push({ kind: 'banner', side, x, y, depth: u + v, lift: 0, heading: 0, key, from, until });
  }

  private shooting(side: SideName, abreast: number, rows: number, deep: number, wide: number, guns: number, engine: UnitKind | null) {
    const { war } = this;
    const arms = war.arms;
    const ancient = ANCIENT.has(arms);
    const modern = arms === 'motor' || arms === 'drone';
    const sign = side === 'foe' ? 1 : -1;
    const loses = side !== war.winner;
    const small: ShotKind = ancient ? 'arrows' : arms === 'powder' ? 'musket' : arms === 'drone' ? 'bolt' : 'rifle';
    const pace = small === 'arrows' ? 4 : small === 'musket' ? 5 : small === 'bolt' ? 1.5 : 1.7;
    const flight = small === 'arrows' ? 1.5 : 0.18;
    /** Where a side's front is at a moment. */
    const reach = (at: number) => (at < 16 ? 8.5 : at < 30 ? 6 : modern ? 4 : 1.5);
    for (let c = 0; c < abreast; c++) {
      const aside = (c - (abreast - 1) / 2) * wide;
      const key = mix(war.key, side === 'foe' ? 61 : 62, c);
      this.batteries.push({
        kind: small, side, every: pace, phase: roll(key, 1) * pace, flight, key, from: 13.5, until: modern ? (loses ? 42 : 46) : 31,
        aim: (_, at, k) => {
          // From the rear rank of the leading line, so that arrows are seen to rise over it.
          const mine = this.at(sign * (reach(at) + (ancient && rows > 1 ? deep : 0)), aside);
          const theirs = this.at(-sign * (reach(at) + roll(k, 2) * deep), aside + (roll(k, 3) - 0.5) * 3);
          const [fx, fy] = this.px(mine.u, mine.v), [tx, ty] = this.px(theirs.u, theirs.v);
          return { from: [fx, fy - 8], to: [tx, ty - 4] };
        },
      });
    }
    for (const [i, piece] of this.pieces.filter((p) => p.side === side).entries()) {
      if (!engine || i >= guns) break;
      const kind: ShotKind = engine === 'catapult' ? 'stone' : engine === 'cannon' ? 'cannon' : engine === 'fieldgun' ? 'shell' : 'tankgun';
      const every = kind === 'stone' ? 7 : kind === 'cannon' ? 6 : kind === 'shell' ? 5 : 4.4;
      const time = kind === 'stone' ? 2 : kind === 'cannon' ? 0.7 : kind === 'shell' ? 1.4 : 0.2;
      this.batteries.push({
        kind, side, every, phase: i * 1.3 + roll(piece.key, 6), flight: time, key: piece.key, from: 14, until: loses ? 40 : 45,
        aim: (_, at, k) => {
          if (piece.dies !== undefined && at >= piece.dies) return null;
          const [x, y] = this.px(piece.walk.at(at).u, piece.walk.at(at).v);
          const hit = this.at(-sign * (1.5 + roll(k, 2) * 8), (roll(k, 3) - 0.5) * abreast * wide);
          return { from: [x, y - (kind === 'stone' ? 18 : 9)], to: this.px(hit.u, hit.v) };
        },
      });
    }
  }

  private fleets() {
    const { war } = this;
    const arms = war.arms;
    const ancient = ANCIENT.has(arms);
    /** How near the lines come when they close. */
    const reach = ancient ? 1.4 : arms === 'powder' ? 2.6 : arms === 'rifle' ? 6 : 10;
    for (const side of SIDES) {
      const sign = side === 'foe' ? 1 : -1;
      const won = side === war.winner;
      const face = this.facing(side);
      const size = strength(side === 'foe' ? war.men : war.foes);
      const many = clamp(Math.round(3 + size * 12), 3, 15);
      const rows = Math.ceil(many / 6);
      for (let i = 0; i < many; i++) {
        const row = Math.floor(i / 6);
        const across = row === rows - 1 ? many - row * 6 : 6;
        // The flagship sails first in the middle of the line behind.
        const aside = ((i % 6) - (across - 1) / 2) * 5.4 + (row % 2) * 2.4;
        const k = mix(war.key, side === 'foe' ? 71 : 72, i);
        const point = (r: number, at: number) => this.at(sign * (r + row * 5 + (roll(k, 1) - 0.5)), at);
        const start = point(27, aside * 0.8);
        const line = point(11.5, aside);
        const abeam = point(8, aside + sign * 3.5);
        const walk = new Walk(start.u, start.v, ...face)
          .go(roll(k, 3), 12 + roll(k, 4) * 2, line.u, line.v)
          .go(14 + roll(k, 5), 21 + roll(k, 6), abeam.u, abeam.v);
        const close = this.at(sign * (reach + row * (ancient || arms === 'powder' ? 3 : 5)), aside + sign * (ancient ? 0.5 : 5.5));
        walk.go(31 + roll(k, 7) * 2, 38 + row * 2 + roll(k, 8), close.u, close.v);
        const trooper: Trooper = { kind: 'ship', key: k, where: (t) => walk.at(t), exposure: row * 0.8 };
        if (won) {
          const on = this.at(sign * (reach * 0.5 + row * 4 - 1), aside + sign * 8);
          walk.go(47 + roll(k, 9) * 4, 62, on.u, on.v);
        } else {
          const away = this.at(sign * (34 + row * 5), aside * 1.5);
          walk.go(45 + roll(k, 9) * 3, 64 + roll(k, 10) * 4, away.u, away.v);
          trooper.gone = 66;
        }
        this.troops[side].push(trooper);
      }
    }
    const small: ShotKind = ancient ? 'arrows' : arms === 'powder' ? 'cannon' : arms === 'rifle' ? 'cannon' : arms === 'motor' ? 'tankgun' : 'bolt';
    const every = small === 'arrows' ? 4.5 : small === 'cannon' ? 6 : small === 'bolt' ? 2.4 : 3.6;
    const flight = small === 'arrows' ? 1.5 : small === 'cannon' ? 0.7 : 0.2;
    for (const side of SIDES) {
      const other = side === 'foe' ? 'own' : 'foe';
      const gun = (i: number, kind: ShotKind, pace: number, time: number, from: number, salt: number) => {
        const ship = this.troops[side][i];
        this.batteries.push({
          kind, side, every: pace, phase: roll(ship.key, salt) * pace, flight: time, key: mix(ship.key, salt), from, until: side === war.winner ? 52 : 47,
          aim: (_, at, k) => {
            if (at >= this.roll.fallsAt(side, i)) return null;
            const theirs = this.troops[other];
            const target = theirs[(i + Math.floor(roll(k, 2) * 3)) % theirs.length].where(at);
            const mine = ship.where(at);
            const [fx, fy] = this.px(mine.u, mine.v), [tx, ty] = this.px(target.u, target.v);
            return { from: [fx, fy - 9], to: [tx + (roll(k, 3) - 0.5) * 30, ty - 5 + (roll(k, 4) - 0.5) * 10] };
          },
        });
      };
      for (let i = 0; i < this.troops[side].length; i++) {
        gun(i, small, every, flight, ancient ? 17 : 15, 81);
        // Big guns reaching over the line.
        if ((arms === 'rifle' || arms === 'motor' || arms === 'drone') && i % 3 === 0) gun(i, 'shell', 6.5, 1.4, 15, 82);
      }
    }
    if (ancient || arms === 'powder') {
      for (let i = 0; i < 3; i++) {
        const spot = this.at(0, (i - 1) * 5.4);
        const [x, y] = this.px(spot.u, spot.v);
        this.melee.push([x, y]);
        this.batteries.push({ kind: 'clash', side: i % 2 ? 'own' : 'foe', every: 1.5, phase: i * 0.4, flight: 0.1, key: mix(war.key, i, 46), from: 38, until: 46, aim: (_, __, k) => ({ from: [x, y], to: [x + (roll(k, 5) - 0.5) * 30, y - 8 - roll(k, 6) * 8] }) });
        if (ancient) this.calls.push({ kind: 'crunch', at: 37 + i * 1.7, x, y, side: i % 2 ? 'own' : 'foe' });
      }
    }
    this.calls.push(
      { kind: 'advance', at: 1, x: this.camp[0], y: this.camp[1], side: 'foe' },
      { kind: 'advance', at: 4, x: -this.camp[0], y: -this.camp[1], side: 'own' },
      { kind: 'retreat', at: 47, x: 0, y: 0, side: war.winner === 'foe' ? 'own' : 'foe' },
      { kind: 'cheer', at: 56, x: 0, y: 0, side: war.winner },
    );
  }

  /** What is left floating where ships went down, and the sound of their going. */
  private wreckage() {
    for (const side of SIDES) {
      for (let i = 0; i < this.troops[side].length; i++) {
        const falls = this.roll.fallsAt(side, i);
        if (!Number.isFinite(falls)) continue;
        const where = this.troops[side][i].where(falls);
        if (this.wet(where.u, where.v)) continue;
        const [x, y] = this.px(where.u, where.v);
        this.fixtures.push({ kind: 'flotsam', side, x, y, depth: where.u + where.v - 0.5, lift: 0, heading: 0, key: this.troops[side][i].key, from: falls + SINKING * 0.6 });
        this.calls.push({ kind: 'sink', at: falls + 1.5, x, y, side });
      }
    }
  }

  fires(t: number): Blaze[] {
    const found: Blaze[] = [];
    const blow = this.blow;
    const when = blow ? Math.min(t, blow.at) : t;
    if (this.war.kind === 'sea') {
      for (const side of SIDES) {
        for (let i = 0; i < this.troops[side].length; i++) {
          const falls = this.roll.fallsAt(side, i);
          const s = this.troops[side][i];
          // A ship that is to go down burns first, and some that stay afloat have been set alight.
          const alight = Number.isFinite(falls) ? falls - 1.5 : roll(s.key, 5) < 0.2 && !ANCIENT.has(this.war.arms) ? 22 + roll(s.key, 6) * 22 : Infinity;
          if (when < alight || t >= falls + SINKING * 0.7) continue;
          const stand = this.stand(side, i, t);
          if (stand) found.push({ x: stand.x, y: stand.y, depth: stand.depth + 0.1, high: 10, size: 8 + (s.key % 6), key: s.key, cold: false });
        }
      }
      return found;
    }
    for (const piece of this.pieces) {
      if (piece.dies === undefined || when < piece.dies) continue;
      const at = piece.walk.at(piece.dies);
      const [x, y] = this.px(at.u, at.v);
      found.push({ x, y, depth: at.u + at.v + 0.1, high: 8, size: 9 + (piece.key % 5), key: piece.key, cold: t > piece.dies + 60 });
    }
    return found;
  }

  units(t: number, _day: number): Unit[] {
    const out: Unit[] = [];
    this.soldiersInto(out, t);
    const blow = this.blow;
    if (this.war.kind === 'sea') {
      for (let i = out.length - 1; i >= 0; i--) {
        const unit = out[i];
        const falls = this.roll.fallsAt(unit.side as SideName, unit.index!);
        const struck = blow && t > blow.at && falls > blow.at && unit.frame === 6 ? blow.at + 1 : falls;
        const sunk = clamp01((t - struck - 0.8) / SINKING);
        if (sunk >= 1) {
          out.splice(i, 1);
          continue;
        }
        // A ship has no poses: it only settles into the water.
        unit.frame = Math.floor(t * 2 + unit.key) & 1;
        unit.sunk = sunk;
        unit.depth = this.depthOf(unit);
      }
      return out;
    }
    const stood = blow ? Math.min(t, blow.at) : t;
    const harmed = blow ? clamp01(1 - (t - blow.at - 1.5) / 2) : 1;
    for (const piece of [...this.pieces, ...this.chiefs]) {
      if (piece.gone !== undefined && stood >= piece.gone) continue;
      const when = piece.dies !== undefined ? Math.min(stood, piece.dies) : stood;
      const place = piece.walk.at(when);
      if (this.wet(place.u, place.v)) continue;
      const [x, y] = this.px(place.u, place.v);
      const fade = (piece.gone === undefined ? 1 : clamp01((piece.gone - stood) / 3)) * harmed;
      const moving = place.moving && when === t;
      const frame = piece.kind === 'catapult' ? (when > 14 && when < 40 && (t + (piece.key % 7)) % 7 < 0.6 ? 1 : 0) : moving ? Math.floor(t * 5) & 1 : 0;
      if (fade > 0) out.push({ kind: piece.kind, side: piece.side, x, y, depth: place.u + place.v, lift: 0, heading: octant(place.du, place.dv), frame, key: piece.key, alpha: fade });
    }
    return out;
  }

  /** Ships keep their place in the order of drawing even as they go down. */
  private depthOf(unit: Unit) {
    return unit.y / 8;
  }
}
