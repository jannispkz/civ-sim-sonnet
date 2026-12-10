/**
 * A town's war as it is drawn along with the town (see `siege.ts` for where everything is). It is a
 * veil over the town like fire or water, with one more pass for what shines in the dark.
 */
import { mix, roll } from '../shared/rng.ts';
import { blot, burst, column, debris, DUST, fireball, flame, glow, SMUT, SOOT } from './blaze.ts';
import type { Walker } from './day.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import { puff } from './movingArt.ts';
import { bucket, type Veil } from './renderer.ts';
import type { Shot, Siege, Unit } from './siege.ts';
import { alike, colours, engine, fixture, handcart, loadedCar, refugee, SLATE, SLATE_DARK, soldier, type Sprite } from './warSprites.ts';

const SIZE = 191;
/** Seconds a volley's smoke and dust are still to be seen. */
const AFTER = 3.2;
const SMOKE_WHITE = '226,222,212';

interface Stamp {
  sprite: Sprite;
  x: number;
  y: number;
  alpha: number;
}

export class SiegeArt implements Veil {
  private rows: Stamp[][] = Array.from({ length: SIZE }, () => []);
  private flags: { x: number; y: number; hue: number; key: number; pale: boolean }[][] = Array.from({ length: SIZE }, () => []);
  private fires: Siege['blazes'][] = Array.from({ length: SIZE }, () => []);
  private torches: [number, number][] = [];
  private shots: Shot[] = [];
  private readonly shown: Walker[] = [];
  private time = 0;
  /** The one followed, who is not lost from sight by going indoors. */
  keep: string | undefined;
  /** How many soldiers and others the last frame set out, for tests and measuring. */
  drawn = 0;

  constructor(readonly siege: Siege) {
    for (const blaze of siege.blazes) this.fires[bucket(blaze.depth)].push(blaze);
  }

  /** Finds where everything is at a moment of the war's clock. `day` is 0 by night. */
  at(time: number, day: number): void {
    this.time = time;
    const { siege } = this;
    const { war, ground } = siege;
    for (const row of this.rows) row.length = 0;
    for (const row of this.flags) row.length = 0;
    this.torches.length = 0;
    const hueOf = (side: Unit['side']) => (side === 'own' ? war.own.hue : war.foe.hue);
    // Where both sides are in view and their colours run together, the town's own wear slate coats.
    const pale = (war.mode === 'storm' || war.mode === 'breached') && alike(war.own.hue, war.foe.hue);
    const add = (depth: number, sprite: Sprite, x: number, y: number, alpha = 1) => this.rows[bucket(depth)].push({ sprite, x: Math.round(x), y: Math.round(y), alpha });

    for (const f of siege.fixtures) {
      const hue = hueOf(f.side);
      add(f.depth, fixture(f, war.arms, hue), f.x, f.y - f.lift);
      if (f.kind === 'banner') this.flags[bucket(f.depth)].push({ x: f.x, y: f.y - f.lift - 32, hue, key: f.key, pale: pale && f.side === 'own' });
    }
    const units = siege.units(time, day);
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
          sprite = soldier(war.arms, hueOf(u.side), u.kind, u.frame, left, pale && u.side === 'own');
          break;
        case 'civil':
          sprite = refugee(ground.style, u.key % 36, u.frame, left, ground.modern);
          break;
        case 'handcart':
          sprite = handcart(ground.style, u.heading, u.frame, u.key % 3);
          break;
        case 'car':
          sprite = loadedCar(u.heading, u.key % 4);
          break;
        default:
          sprite = engine(u.kind, war.arms, hueOf(u.side), u.heading, u.kind === 'catapult' || u.kind === 'walker' ? u.frame : 0);
      }
      add(u.depth, sprite, u.x, u.y - u.lift, u.alpha);
      if (u.key % 8 === 0 && u.alpha > 0.6) this.torches.push([u.x + 4, u.y - u.lift - 12]);
    }
    for (const row of this.rows) if (row.length > 1) row.sort((a, b) => a.y - b.y);
    this.shots = war.mode === 'storm' || war.mode === 'breached' ? siege.shots(time - AFTER, time) : [];
  }

  // ---------------------------------------------------------------- the veil

  stir(): number {
    const mode = this.siege.war.mode;
    // Nobody drives a cart or grazes a flock through a battle.
    return mode === 'storm' || mode === 'breached' ? 0 : 1;
  }

  crowd(walkers: Walker[]): Walker[] {
    const list = this.shown;
    list.length = 0;
    const { siege } = this;
    for (const w of walkers) if (w.p.id === this.keep || !siege.shelters(w.p.key, w.u, w.v)) list.push(w);
    return list;
  }

  under(c: Brush): void {
    const { siege } = this;
    const mode = siege.war.mode;
    if (mode !== 'storm' && mode !== 'breached') return;
    // Ground trodden to mud where the army lies and where it fights.
    const [cx, cy] = siege.camp, [fx, fy] = siege.front;
    blot(c, '#5b452c2c', cx, cy, 130, siege.war.key, 0.12);
    blot(c, '#4a372420', (cx + fx) / 2, (cy + fy) / 2, 96, siege.war.key + 1, 0.15);
    blot(c, '#3a2a1c28', fx, fy, 84, siege.war.key + 2, 0.15);
  }

  row(c: Brush, row: number): void {
    const alpha = c.globalAlpha;
    for (const f of this.fires[row]) {
      if (f.cold) continue;
      blot(c, '#1a100a66', f.x, f.y - 2, 20, f.key, 0.3);
      flame(c, f.x - 6 + (f.key % 5), f.y - f.high * 0.55, f.size, this.time, f.key);
      flame(c, f.x + 7, f.y - f.high * 0.75, f.size * 0.75, this.time, f.key + 7);
      if (f.key % 2) flame(c, f.x, f.y - f.high * 0.2, f.size * 0.6, this.time, f.key + 13);
    }
    for (const stamp of this.rows[row]) {
      const { sprite } = stamp;
      c.globalAlpha = alpha * stamp.alpha;
      c.drawImage(sprite.image, stamp.x - sprite.x, stamp.y - sprite.y);
    }
    c.globalAlpha = alpha;
    for (const flag of this.flags[row]) this.flag(c, flag.x, flag.y, flag.hue, flag.key, flag.pale);
    for (const f of this.siege.fixtures) if (f.kind === 'campfire' && bucket(f.depth) === row) flame(c, f.x, f.y + 2, 7, this.time, f.key);
  }

  private flag(c: Brush, x: number, y: number, hue: number, key: number, pale: boolean) {
    const own = colours(hue);
    const coat = pale ? SLATE : own.coat, light = pale ? own.coat : own.light, dark = pale ? SLATE_DARK : own.dark;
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
    const { siege, time } = this;
    const { war } = siege;
    const fighting = war.mode === 'storm' || war.mode === 'breached';
    for (const [i, f] of siege.blazes.entries()) {
      // A few great columns to be seen from far off, and a wisp from the rest: more is only murk.
      if (f.cold) column(c, f.x, f.y - 8, time * 0.5, f.key, 0.5, 70, 18, SMUT, 4);
      else if (i % 4 === 0) column(c, f.x, f.y - Math.min(36, f.high), time * 0.7, f.key, 0.75, 150 + (f.key % 50), 26 + (f.key % 8), SOOT, 7);
      else column(c, f.x, f.y - Math.min(36, f.high), time * 0.9, f.key, 0.45, 46, 15, SMUT, 3);
    }
    if (!fighting) return;
    const alpha = c.globalAlpha;
    // The smoke of the fight itself, hanging over the line.
    if (war.arms === 'powder' || war.arms === 'rifle' || war.arms === 'motor') {
      const [fx, fy] = siege.front;
      for (let i = 0; i < 4; i++) column(c, fx + (roll(war.key, i, 5) - 0.5) * 240, fy + (roll(war.key, i, 6) - 0.5) * 80, time * 0.25, mix(war.key, i), 0.22, 30, 28, SMOKE_WHITE, 3);
    }
    for (const shot of this.shots) this.shot(c, shot);
    if (war.arms === 'drone') this.drones(c);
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
          line(c, colours(s.side === 'foe' ? this.siege.war.foe.hue : this.siege.war.own.hue).light, 2.6, x0, y0 - 6, x1, y1);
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
    if (fire && t < 0.5) fireball(c, x, y - size * 0.5 - t * 14, size * (0.5 + t), this.time, key, 1 - t / 0.5);
    burst(c, x, y, t, key, size, fire ? SMUT : DUST, 2);
    debris(c, x, y, t, key, 10, size * 3, ['#3a2c26', '#8f897a', fire ? '#ffb23a' : '#b8ae98']);
    if (fire) column(c, x, y - 4, t, key, Math.max(0, 0.6 - t * 0.22), 44, 18, SOOT, 3);
  }

  private drones(c: Brush) {
    const { siege, time } = this;
    const [fx, fy] = siege.front, [cx, cy] = siege.camp;
    const { light } = colours(siege.war.foe.hue);
    for (let i = 0; i < 16; i++) {
      const k = mix(siege.war.key, i, 7);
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
    const { siege, time } = this;
    for (const f of siege.blazes) {
      if (f.cold) {
        glow(c, f.x, f.y - 6, 22, 0.35);
        continue;
      }
      glow(c, f.x, f.y - f.high * 0.5, 62, 0.6 + 0.1 * Math.sin(time * 11 + f.key));
      flame(c, f.x - 6 + (f.key % 5), f.y - f.high * 0.55, f.size, time, f.key);
      flame(c, f.x + 7, f.y - f.high * 0.75, f.size * 0.75, time, f.key + 7);
    }
    for (const f of siege.fixtures) {
      if (f.kind !== 'campfire') continue;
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
