/**
 * A battle as it is drawn along with the ground it is on (see `siege.ts` and `field.ts` for where
 * everything is). It is a veil like fire or water, with one more pass for what shines in the dark.
 */
import { mix, roll } from '../shared/rng.ts';
import { blot, burst, column, debris, DUST, fireball, flame, glow, SMUT, SOOT } from './blaze.ts';
import type { Walker } from './day.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import { type Battlefield, type Blaze, clamp01, type Fixture, Pose, type Shot, type Unit } from './battle.ts';
import { groundFrom, harmReach } from './blow.ts';
import { lying, puff } from './movingArt.ts';
import type { Prop } from './place.ts';
import { bucket, type Veil } from './renderer.ts';
import { ship, shipLength } from './shipArt.ts';
import { Siege } from './siege.ts';
import { chief, engine, fixture, handcart, loadedCar, refugee, SLATE, SLATE_DARK, soldier, type Sprite } from './warSprites.ts';
import { alike, colours, type Dye, wearOf } from './wear.ts';

const SIZE = 191;
/** Seconds a volley's smoke and dust are still to be seen. */
const AFTER = 3.2;
const SMOKE_WHITE = '226,222,212';

interface Stamp {
  sprite: Sprite;
  x: number;
  y: number;
  alpha: number;
  /** Of a ship going down: how far, and which way it heels. */
  sunk?: number;
  heel?: number;
}

interface Flag {
  x: number;
  y: number;
  dye: Dye;
  key: number;
  pale: boolean;
  white: boolean;
}

export class SiegeArt<B extends Battlefield = Battlefield> implements Veil {
  private rows: Stamp[][] = Array.from({ length: SIZE }, () => []);
  private flags: Flag[][] = Array.from({ length: SIZE }, () => []);
  private fires: Blaze[][] = Array.from({ length: SIZE }, () => []);
  private burning: Blaze[] = [];
  private campfires: Fixture[] = [];
  private torches: [number, number][] = [];
  private wakes: { x: number; y: number; heading: number; key: number; alpha: number }[][] = Array.from({ length: SIZE }, () => []);
  private shots: Shot[] = [];
  private readonly shown: Walker[] = [];
  private readonly town: Siege | null;
  private readonly sea: boolean;
  /** The second of the story on show. */
  time = 0;
  /** The one followed, who is not lost from sight by going indoors. */
  keep: string | undefined;
  /** How many soldiers and others the last frame set out, for tests and measuring. */
  drawn = 0;

  constructor(readonly battle: B) {
    this.town = battle instanceof Siege ? battle : null;
    this.sea = 'kind' in battle.war && battle.war.kind === 'sea';
  }

  /** Finds where everything is at a second of the battle's story. `day` is 0 by night. */
  at(time: number, day: number): void {
    this.time = time;
    const { battle, town } = this;
    const { war } = battle;
    for (const row of this.rows) row.length = 0;
    for (const row of this.flags) row.length = 0;
    for (const row of this.fires) row.length = 0;
    for (const row of this.wakes) row.length = 0;
    this.torches.length = 0;
    this.campfires.length = 0;
    const own = wearOf(war.own), foe = wearOf(war.foe);
    const dyeOf = (side: Unit['side']) => (side === 'own' ? own : foe);
    // Where both sides are in view and their colours run together, the defenders wear slate coats.
    const pale = battle.plot !== null && alike(war.own, war.foe);
    const add = (depth: number, sprite: Sprite, x: number, y: number, alpha = 1) => this.rows[bucket(depth)].push({ sprite, x: Math.round(x), y: Math.round(y), alpha });

    for (const f of battle.fixtures) {
      if (time < (f.from ?? -Infinity) || time >= (f.until ?? Infinity)) continue;
      const wrecked = this.wrecked(f);
      if (wrecked === 'gone') continue;
      const turned = f.turns !== undefined && time >= f.turns;
      const side = turned ? (f.side === 'own' ? 'foe' : 'own') : f.side;
      const dye = dyeOf(side);
      if (wrecked) {
        add(f.depth, fixture({ ...f, kind: 'rubble' }, war.arms, dye), f.x, f.y);
        continue;
      }
      add(f.depth, fixture(f, war.arms, dye), f.x, f.y - f.lift);
      if (f.kind === 'campfire') this.campfires.push(f);
      if (f.kind === 'banner' || f.kind === 'whiteflag') {
        // One flag is hauled down and the other run up.
        const low = f.turns === undefined ? 0 : 1 - clamp01(Math.abs(time - f.turns) / 1.5);
        this.flags[bucket(f.depth)].push({ x: f.x, y: f.y - f.lift - 32 + low * 18, dye, key: f.key, pale: pale && side === 'own', white: f.kind === 'whiteflag' });
      }
    }

    const units = battle.units(time, day);
    this.drawn = units.length;
    for (const u of units) {
      const left = Math.cos((u.heading * Math.PI) / 4) - Math.sin((u.heading * Math.PI) / 4) < -0.1;
      let sprite: Sprite;
      switch (u.kind) {
        case 'spear':
        case 'archer':
        case 'gun':
        case 'officer':
        case 'bearer':
          sprite = soldier(war.arms, dyeOf(u.side), u.kind, u.frame, left, pale && u.side === 'own');
          break;
        case 'chief':
          sprite = chief(war.arms, dyeOf(u.side), u.heading, u.frame);
          break;
        case 'ship': {
          const flagship = u.index === 0 && 'kind' in war && Boolean(u.side === 'foe' ? (war as { leader?: boolean }).leader : (war as { lord?: boolean }).lord);
          sprite = ship(war.arms, dyeOf(u.side), u.heading, u.frame, flagship);
          if (!u.sunk) this.wakes[bucket(u.depth)].push({ x: u.x, y: u.y, heading: u.heading, key: u.key, alpha: u.alpha });
          break;
        }
        case 'civil':
          sprite = refugee(town!.ground.style, u.key % 36, u.frame, left, town!.ground.modern);
          break;
        case 'handcart':
          sprite = handcart(town!.ground.style, u.heading, u.frame, u.key % 3);
          break;
        case 'car':
          sprite = loadedCar(u.heading, u.key % 4);
          break;
        default:
          sprite = engine(u.kind, war.arms, dyeOf(u.side), u.heading, u.kind === 'catapult' || u.kind === 'walker' ? u.frame : 0);
      }
      add(u.depth, sprite, u.x, u.y - u.lift, u.alpha);
      if (u.sunk) {
        const stamp = this.rows[bucket(u.depth)][this.rows[bucket(u.depth)].length - 1];
        stamp.sunk = u.sunk;
        stamp.heel = u.key & 1 ? 1 : -1;
      }
      if (u.key % 8 === 0 && u.alpha > 0.6 && u.frame !== Pose.down && u.kind !== 'ship') this.torches.push([u.x + 4, u.y - u.lift - 12]);
    }
    for (const row of this.rows) if (row.length > 1) row.sort((a, b) => a.y - b.y);
    this.burning = battle.fires(time);
    for (const blaze of this.burning) this.fires[bucket(blaze.depth)].push(blaze);
    this.shots = battle.plot ? battle.shots(time - AFTER, time) : [];
  }

  /** What a disaster has done to something that stood there. */
  private wrecked(f: Fixture): boolean | 'gone' {
    const blow = this.battle.blow;
    if (!blow || this.time < blow.at + 1 || f.kind === 'rubble' || f.kind === 'flotsam') return false;
    const far = groundFrom(blow, f.x, f.y);
    if (blow.kind === 'deluge' || blow.kind === 'sea') return far < harmReach(blow.kind) ? 'gone' : false;
    if (blow.kind === 'meteor' || blow.kind === 'smite') return far < harmReach(blow.kind) * 0.7;
    return blow.kind === 'earthquake' && roll(f.key, 33) < 0.6;
  }

  // ---------------------------------------------------------------- the veil

  dark(p: Prop): boolean {
    return this.burning.some((f) => f.prop === p);
  }

  stir(): number {
    // Nobody drives a cart or grazes a flock through a battle.
    return this.battle.fighting(this.time) ? 0 : 1;
  }

  crowd(walkers: Walker[]): Walker[] {
    const { town } = this;
    // Once harm has come down, who is seen is its own business.
    if (!town || (town.blow && this.time >= town.blow.at)) return walkers;
    const list = this.shown;
    list.length = 0;
    for (const w of walkers) if (w.p.id === this.keep || !town.shelters(w.p.key, w.u, w.v, this.time)) list.push(w);
    return list;
  }

  under(c: Brush): void {
    const { battle, time } = this;
    if (!battle.plot || this.sea) return;
    // Ground trodden to mud where the army lies and where it fights.
    const [cx, cy] = battle.camp, [fx, fy] = battle.front;
    const alpha = c.globalAlpha;
    c.globalAlpha = alpha * clamp01(time / 25);
    blot(c, '#5b452c2c', cx, cy, 130, battle.war.key, 0.12);
    blot(c, '#4a372420', (cx + fx) / 2, (cy + fy) / 2, 96, battle.war.key + 1, 0.15);
    c.globalAlpha = alpha * clamp01((time - 22) / 25);
    blot(c, '#3a2a1c28', fx, fy, 84, battle.war.key + 2, 0.15);
    c.globalAlpha = alpha;
  }

  row(c: Brush, row: number): void {
    const alpha = c.globalAlpha;
    for (const w of this.wakes[row]) {
      const at = lying(w.heading), l = shipLength(this.battle.war.arms);
      c.fillStyle = '#e4f2ee';
      for (let i = 0; i < 4; i++) {
        const f = (i + ((this.time * 1.4 + w.key) % 1)) / 4;
        c.globalAlpha = alpha * w.alpha * (1 - f) * 0.7;
        for (const side of [-1, 1]) {
          const [x, y] = at(-l * 0.8 - f * 24, side * (3 + f * 9));
          c.fillRect(Math.round(w.x + x), Math.round(w.y + y), 3 + f * 3, 1.2);
        }
      }
    }
    c.globalAlpha = alpha;
    for (const f of this.fires[row]) {
      if (f.cold) continue;
      if (!this.sea) blot(c, '#1a100a66', f.x, f.y - 2, 20, f.key, 0.3);
      flame(c, f.x - 6 + (f.key % 5), f.y - f.high * 0.55, f.size, this.time, f.key);
      flame(c, f.x + 7, f.y - f.high * 0.75, f.size * 0.75, this.time, f.key + 7);
      if (f.key % 2) flame(c, f.x, f.y - f.high * 0.2, f.size * 0.6, this.time, f.key + 13);
    }
    for (const stamp of this.rows[row]) {
      const { sprite } = stamp;
      c.globalAlpha = alpha * stamp.alpha;
      if (stamp.sunk) this.foundering(c, stamp);
      else c.drawImage(sprite.image, stamp.x - sprite.x, stamp.y - sprite.y);
    }
    c.globalAlpha = alpha;
    for (const flag of this.flags[row]) this.flag(c, flag);
    for (const f of this.campfires) if (bucket(f.depth) === row) flame(c, f.x, f.y + 2, 7, this.time, f.key);
  }

  /** A ship heeling over and slipping under: only what is above the water is drawn. */
  private foundering(c: Brush, { sprite, x, y, sunk, heel }: Stamp) {
    c.save();
    c.beginPath();
    c.rect(x - 70, y - 110, 140, 116);
    c.clip();
    c.translate(x, y);
    c.rotate(heel! * Math.min(1, sunk! * 1.8) * 0.42);
    c.drawImage(sprite.image, -sprite.x, -sprite.y + sunk! * sunk! * 46);
    c.restore();
    const alpha = c.globalAlpha;
    c.globalAlpha = alpha * (1 - sunk!) * 0.8;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + this.time;
      oval(c, '#e4f2ee', x + Math.cos(a) * (18 + sunk! * 14), y + Math.sin(a) * (6 + sunk! * 6), 3, 1.2);
    }
    c.globalAlpha = alpha;
  }

  private flag(c: Brush, { x, y, dye, key, pale, white }: Flag) {
    const own = colours(dye);
    const coat = white ? '#f4f1e6' : pale ? SLATE : own.coat, light = white ? '#ffffff' : pale ? own.coat : own.light, dark = white ? '#c9c4b4' : pale ? SLATE_DARK : own.dark;
    const t = this.time * 3.2 + (key % 17);
    const wave = (i: number) => Math.sin(t - i * 1.1) * i * 0.7;
    const up: number[] = [], down: number[] = [];
    for (let i = 0; i <= 4; i++) {
      up.push(x + 1 + i * 4, y + wave(i));
      down.unshift(x + 1 + i * 4, y + 11 + wave(i));
    }
    poly(c, dark, ...up.map((v, i) => v + (i % 2 ? 1 : 0)), ...down.map((v, i) => v + (i % 2 ? 1 : 0)));
    poly(c, coat, ...up, ...down);
    line(c, light, 2, x + 1, y + 5.5, x + 9, y + 5.5 + wave(2), x + 17, y + 5.5 + wave(4));
  }

  over(c: Brush): void {
    const { battle, time } = this;
    const { war } = battle;
    for (const [i, f] of this.burning.entries()) {
      // A few great columns to be seen from far off, and a wisp from the rest: more is only murk.
      if (f.cold) column(c, f.x, f.y - 8, time * 0.5, f.key, 0.5, 70, 18, SMUT, 4);
      else if (i % 4 === 0) column(c, f.x, f.y - Math.min(36, f.high), time * 0.7, f.key, 0.75, 150 + (f.key % 50), 26 + (f.key % 8), SOOT, 7);
      else column(c, f.x, f.y - Math.min(36, f.high), time * 0.9, f.key, 0.45, 46, 15, SMUT, 3);
    }
    if (!battle.plot) return;
    const alpha = c.globalAlpha;
    const fighting = battle.fighting(time);
    // The smoke of the fight itself, hanging over the line.
    if (fighting && time > 18 && (war.arms === 'powder' || war.arms === 'rifle' || war.arms === 'motor')) {
      const [fx, fy] = battle.front;
      c.globalAlpha = alpha * clamp01((time - 18) / 10);
      for (let i = 0; i < 4; i++) column(c, fx + (roll(war.key, i, 5) - 0.5) * 240, fy + (roll(war.key, i, 6) - 0.5) * 80, time * 0.25, mix(war.key, i), 0.22, 30, 28, SMOKE_WHITE, 3);
      c.globalAlpha = alpha;
    }
    for (const shot of this.shots) this.shot(c, shot);
    // Where something has just given way: a wall, a hull, a ship going under.
    for (const call of battle.calls) {
      const age = time - call.at;
      if (age < 0 || age > 3 || (battle.blow && call.at > battle.blow.at)) continue;
      if (call.kind === 'breach') {
        for (let i = 0; i < 3; i++) burst(c, call.x + (i - 1) * 22, call.y - 8, age - i * 0.15, mix(war.key, i, 40), 34, DUST, 2.2);
        debris(c, call.x, call.y - 14, age, war.key, 28, 80, ['#8f897a', '#5a5348', '#b8ae98', '#6f5438']);
      } else if (call.kind === 'crunch') debris(c, call.x, call.y - 6, age, war.key, 16, 50, ['#6b4d33', '#b18d5c', '#e4f2ee']);
      else if (call.kind === 'sink') burst(c, call.x, call.y, age, mix(war.key, Math.round(call.x)), 14, SMOKE_WHITE, 1.2);
    }
    if (fighting && war.arms === 'drone') this.drones(c);
    c.globalAlpha = alpha;
  }

  private shot(c: Brush, s: Shot) {
    const age = this.time - s.at;
    const alpha = c.globalAlpha;
    const [x0, y0] = s.from, [x1, y1] = s.to;
    const dx = x1 - x0, dy = y1 - y0, far = Math.hypot(dx, dy) || 1;
    const f = age / s.flight;
    const smoke = (x: number, y: number, size: number, lasts: number, rgb: string, rise: number) => {
      if (age < 0 || age >= lasts) return;
      const u = age / lasts;
      c.globalAlpha = alpha * (1 - u) * 0.9;
      const grown = size * (0.5 + u);
      c.drawImage(puff(rgb), x - grown / 2 + u * 8, y - grown / 2 - u * rise, grown, grown * 0.85);
      c.globalAlpha = alpha;
    };
    const flash = (x: number, y: number, size: number) => {
      poly(c, '#ffb23a', x - size, y, x - size * 0.2, y - size * 0.3, x, y - size, x + size * 0.2, y - size * 0.3, x + size, y, x + size * 0.2, y + size * 0.3, x, y + size, x - size * 0.2, y + size * 0.3);
      rect(c, '#fff6c8', x - size * 0.3, y - size * 0.3, size * 0.6, size * 0.6);
    };
    switch (s.kind) {
      case 'arrows': {
        if (age > s.flight + 1.2) return;
        const rise = 18 + far * 0.2;
        for (let i = 0; i < 9; i++) {
          const k = mix(s.key, i);
          const g = f - roll(k, 1) * 0.12;
          if (g < 0) continue;
          const ox = (roll(k, 2) - 0.5) * 34, oy = (roll(k, 3) - 0.5) * 14;
          const at = (u: number): [number, number] => [x0 + ox + dx * u, y0 + oy + dy * u - 4 * rise * u * (1 - u) - 8 * (1 - u)];
          if (g < 1) {
            const [ax, ay] = at(g), [bx, by] = at(Math.max(0, g - 0.05));
            const long = Math.hypot(ax - bx, ay - by) || 1;
            line(c, '#2c2018', 1, ax - ((ax - bx) / long) * 7, ay - ((ay - by) / long) * 7, ax, ay);
            rect(c, '#e8e4d8', ax - ((ax - bx) / long) * 7, ay - ((ay - by) / long) * 7, 1, 1);
          } else {
            // Standing where they fell.
            c.globalAlpha = alpha * Math.max(0, 1 - (age - s.flight) / 1.2);
            const [ax, ay] = at(1);
            line(c, '#2c2018', 1, ax - (dx / far) * 3, ay - 5, ax, ay);
            c.globalAlpha = alpha;
          }
        }
        return;
      }
      case 'stone': {
        const rise = 40 + far * 0.3;
        if (f >= 0 && f < 1) {
          const x = x0 + dx * f, y = y0 + dy * f - 4 * rise * f * (1 - f);
          oval(c, '#241c1450', x0 + dx * f, y0 + dy * f + 8, 4, 2);
          oval(c, '#4a443c', x, y, 3.6, 3.6);
          oval(c, '#7a7266', x - 1, y - 1, 1.8, 1.8);
        } else if (f >= 1) {
          burst(c, x1, y1, age - s.flight, s.key, 20, DUST, 1.4);
          debris(c, x1, y1, age - s.flight, s.key, 9, 45, ['#8f897a', '#5a5348', '#b8ae98']);
        }
        return;
      }
      case 'ram':
        burst(c, x1, y1 - 6, age, s.key, 13, DUST, 0.9);
        debris(c, x1, y1 - 8, age, s.key, 5, 30, ['#8f897a', '#6f5438']);
        return;
      case 'clash': {
        if (age > 0.28) return;
        const u = age / 0.28;
        c.globalAlpha = alpha * (1 - u);
        for (let i = 0; i < 3; i++) {
          const a = roll(s.key, i) * 6.28;
          line(c, '#fff6d0', 1, x1 + Math.cos(a) * (1 + u * 3), y1 + Math.sin(a) * (1 + u * 3), x1 + Math.cos(a) * (4 + u * 5), y1 + Math.sin(a) * (4 + u * 5));
        }
        c.globalAlpha = alpha;
        return;
      }
      case 'musket': {
        // A rank firing together: flashes along it, then a bank of white smoke.
        const nx = -dy / far, ny = dx / far;
        for (let i = -3; i <= 3; i++) {
          const x = x0 + nx * i * 7 + (dx / far) * 9, y = y0 + ny * i * 7 + (dy / far) * 9 - 9;
          if (age < 0.16) flash(x, y, 4);
          // Each puff its own size and drift, or the bank reads as a string of beads.
          const jx = (roll(s.key, i, 2) - 0.5) * 9, jy = (roll(s.key, i, 3) - 0.5) * 6;
          smoke(x + jx * Math.min(1, age) + (dx / far) * age * 6, y + jy + (dy / far) * age * 4, 9 + roll(s.key, i, 4) * 10, 1.8 + roll(s.key, i, 5), SMOKE_WHITE, 9);
        }
        return;
      }
      case 'rifle': {
        const nx = -dy / far, ny = dx / far;
        for (let i = 0; i < 3; i++) {
          const late = roll(s.key, i) * 0.5, a = age - late;
          if (a < 0 || a > 0.5) continue;
          const side = (roll(s.key, i, 1) - 0.5) * 40;
          const x = x0 + nx * side, y = y0 + ny * side - 9;
          if (a < 0.09) flash(x + (dx / far) * 8, y + (dy / far) * 8, 3.4);
          if (a < s.flight) {
            const u = a / s.flight;
            line(c, '#ffe9a0', 1, x + dx * u * 0.85, y + dy * u * 0.85, x + dx * Math.min(1, u * 0.85 + 0.14), y + dy * Math.min(1, u * 0.85 + 0.14));
          } else burst(c, x1 + side * 0.6, y1, a - s.flight, s.key + i, 6, DUST, 0.3);
        }
        return;
      }
      case 'bolt': {
        if (age < s.flight) {
          c.globalAlpha = alpha * (1 - age / s.flight);
          line(c, colours(wearOf(this.battle.war[s.side])).light, 2.6, x0, y0 - 6, x1, y1);
          line(c, '#f4ffff', 1, x0, y0 - 6, x1, y1);
          c.globalAlpha = alpha;
        } else burst(c, x1, y1, age - s.flight, s.key, 7, SMOKE_WHITE, 0.4);
        return;
      }
      case 'cannon':
      case 'tankgun': {
        const mx = x0 + (dx / far) * 14, my = y0 + (dy / far) * 14;
        if (age < 0.18) flash(mx, my, 9);
        for (let i = 0; i < 3; i++) smoke(mx + (dx / far) * i * 8, my + (dy / far) * i * 8 - 2, s.kind === 'cannon' ? 20 : 13, s.kind === 'cannon' ? 2.8 : 1.6, s.kind === 'cannon' ? SMOKE_WHITE : SMUT, 12);
        if (f >= 0 && f < 1 && s.kind === 'cannon') oval(c, '#2a2622', mx + dx * f, my + dy * f - 40 * f * (1 - f), 2.4, 2.4);
        else if (f >= 0 && f < 1) line(c, '#ffe9a0', 1.4, mx + dx * f, my + dy * f, mx + dx * Math.min(1, f + 0.2), my + dy * Math.min(1, f + 0.2));
        if (f >= 1) this.impact(c, x1, y1, age - s.flight, s.key, s.kind === 'cannon' ? 15 : 19, s.kind === 'tankgun');
        return;
      }
      case 'shell': {
        if (age < 0.18) flash(x0 + (dx / far) * 14, y0 + (dy / far) * 14, 7);
        smoke(x0 + (dx / far) * 14, y0 + (dy / far) * 14, 16, 1.8, SMUT, 12);
        // It is seen again only as it comes down.
        if (f > 0.7 && f < 1) {
          const u = (f - 0.7) / 0.3;
          const x = x1 - (dx / far) * (1 - u) * 40, y = y1 - (1 - u) * 150;
          line(c, '#2a2622a0', 2, x - (dx / far) * 5, y - 18, x, y);
          oval(c, '#2a2622', x, y, 2, 3);
        } else if (f >= 1) this.impact(c, x1, y1, age - s.flight, s.key, 22, true);
        return;
      }
    }
  }

  private impact(c: Brush, x: number, y: number, t: number, key: number, size: number, fire: boolean) {
    if (this.sea && key % 3) {
      burst(c, x, y, t, key, size * 0.8, SMOKE_WHITE, 2.4);
      debris(c, x, y, t, key, 8, size * 2, ['#e4f2ee', '#bcd8d4']);
      return;
    }
    if (fire && t < 0.5) fireball(c, x, y - size * 0.5 - t * 14, size * (0.5 + t), this.time, key, 1 - t / 0.5);
    burst(c, x, y, t, key, size, fire ? SMUT : DUST, 2);
    debris(c, x, y, t, key, 10, size * 3, ['#3a2c26', '#8f897a', fire ? '#ffb23a' : '#b8ae98']);
    if (fire) column(c, x, y - 4, t, key, Math.max(0, 0.6 - t * 0.22), 44, 18, SOOT, 3);
  }

  private drones(c: Brush) {
    const { battle, time } = this;
    const [fx, fy] = battle.front, [cx, cy] = battle.camp;
    const { light } = colours(wearOf(battle.war.foe));
    for (let i = 0; i < 16; i++) {
      const k = mix(battle.war.key, i, 7);
      const u = 0.5 - 0.7 * Math.cos(time * (0.18 + roll(k, 1) * 0.2) + roll(k, 2) * 6.28) * (0.6 + roll(k, 3) * 0.4);
      const x = cx + (fx - cx) * u + Math.sin(time * 0.9 + k) * 60 + (roll(k, 4) - 0.5) * 150;
      const y = cy + (fy - cy) * u + Math.cos(time * 0.7 + k) * 26 + (roll(k, 5) - 0.5) * 70;
      const high = 55 + roll(k, 6) * 30 + Math.sin(time * 4 + i) * 2;
      oval(c, '#1c1e2238', x, y, 5, 2);
      line(c, '#2c343c', 1.4, x - 7, y - high - 2, x + 7, y - high - 2);
      rect(c, '#46525c', x - 3, y - high - 1, 6, 3);
      rect(c, light, x - 1, y - high + 1, 3, 2);
    }
  }

  /** What shines through the dark: fires, campfires, torches and the flash of guns. */
  lights(c: Brush): void {
    const { time } = this;
    for (const f of this.burning) {
      if (f.cold) {
        glow(c, f.x, f.y - 6, 22, 0.35);
        continue;
      }
      glow(c, f.x, f.y - f.high * 0.5, 62, 0.6 + 0.1 * Math.sin(time * 11 + f.key));
      flame(c, f.x - 6 + (f.key % 5), f.y - f.high * 0.55, f.size, time, f.key);
      flame(c, f.x + 7, f.y - f.high * 0.75, f.size * 0.75, time, f.key + 7);
    }
    for (const f of this.campfires) {
      glow(c, f.x, f.y - 5, 34, 0.75 + 0.1 * Math.sin(time * 9 + f.key));
      flame(c, f.x, f.y + 2, 7, time, f.key);
    }
    for (const [i, [x, y]] of this.torches.entries()) {
      glow(c, x, y, 15, 0.55);
      flame(c, x, y + 3, 4, time, i);
    }
    for (const s of this.shots) {
      const age = time - s.at;
      const hit = age - s.flight;
      if ((s.kind === 'musket' || s.kind === 'rifle' || s.kind === 'cannon' || s.kind === 'tankgun' || s.kind === 'shell') && age >= 0 && age < 0.2) glow(c, s.from[0], s.from[1] - 8, s.kind === 'cannon' ? 46 : 24, 1);
      if ((s.kind === 'shell' || s.kind === 'tankgun') && hit >= 0 && hit < 0.6) glow(c, s.to[0], s.to[1] - 8, 60, 1 - hit / 0.6);
    }
  }
}
