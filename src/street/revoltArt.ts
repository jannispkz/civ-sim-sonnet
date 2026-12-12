/**
 * A rising as it is seen: the crowd with what they carry, those who hold the seat, barricades,
 * fires and smoke, and the flags changing on the pole. Where each of them is comes from `revolt.ts`;
 * this only paints, over the town as it is.
 */
import { armsOf } from '../shared/war.ts';
import { mix, roll } from '../shared/rng.ts';
import { paintFigure } from './art.ts';
import { Pose } from './battle.ts';
import { ASH, burst, column, flame, glow, SMUT } from './blaze.ts';
import type { Walker } from './day.ts';
import { type Brush, line, oval, poly, rect, top } from './draw.ts';
import { crate, lying } from './movingArt.ts';
import type { Ground } from './place.ts';
import { bucket, type Veil } from './renderer.ts';
import { type Raising, type Rebel, type Revolt } from './revolt.ts';
import { startOf } from './story.ts';
import { handcart, loadedCar, soldier, sprite, type Sprite } from './warSprites.ts';
import { colours, type risen, wearOf } from './wear.ts';

/** The colours of the two states, the old and the new. */
interface Dyes {
  from: string;
  to: string;
}

/** What the risen carry as their own colour. */
const banner = (revolt: Revolt) => (revolt.manner === 'future' ? '#58e6ee' : revolt.manner === 'spears' ? '#c2553a' : '#cd2b20');

function figure(c: Brush, ground: Ground, variant: number, mode: 'walk' | 'rest', frame: number) {
  c.save();
  c.scale(0.8, 0.8);
  paintFigure(c, variant, 'none', mode, frame, false, variant % 3 === 0, ground.modern, ground.style);
  c.restore();
}

/** What someone of the crowd holds, over their painted body. */
function held(c: Brush, revolt: Revolt, dyes: Dyes, rebel: Rebel, variant: number) {
  const up = rebel.bearing === 'cheer' || (rebel.bearing === 'stand' && rebel.frame === 1);
  const lift = up ? 3 : 0;
  const colour = rebel.key % 5 === 0 && revolt.manner !== 'future' ? colours(dyes.to).coat : banner(revolt);
  switch (rebel.kind) {
    case 'banner':
      line(c, '#5c4630', 1.2, 3, -2, 3, -25 - lift);
      if (revolt.manner === 'spears') {
        // A standard: a crosspole hung with cloth and a bunch at the top.
        line(c, '#5c4630', 1.2, -2, -22 - lift, 8, -22 - lift);
        rect(c, colour, -1, -22 - lift, 8, 7);
        rect(c, '#e8c566', 2, -27 - lift, 3, 3);
      } else {
        poly(c, colour, 3.5, -25 - lift, 15, -23 - lift, 13, -20 - lift, 15, -17 - lift, 3.5, -18 - lift);
        if (revolt.manner === 'future') line(c, '#d8ffff', 1, 4, -22 - lift, 13, -20.5 - lift);
      }
      return;
    case 'torch':
      // The flame itself moves, and is painted as it is shown.
      line(c, '#6a4a2c', 1.4, 3, -6 - lift, 5, -14 - lift);
      return;
    case 'placard':
      line(c, '#7a5c3e', 1, 3, -6, 3, -16 - lift);
      if (revolt.manner === 'future') {
        rect(c, '#bff9ff', -2, -22 - lift, 11, 7);
        rect(c, '#2a8c96', 0, -20 - lift, 7, 1);
        rect(c, '#2a8c96', 0, -18 - lift, 5, 1);
      } else {
        rect(c, '#3c3228', -2.5, -23 - lift, 12, 9);
        rect(c, variant % 3 ? '#f2eedd' : '#f0d060', -2, -22.5 - lift, 11, 8);
        rect(c, '#33302a', 0, -20.5 - lift, 7, 1.4);
        rect(c, variant % 2 ? '#c8281c' : '#33302a', 0, -17.5 - lift, 6, 1.4);
      }
      return;
    case 'armed':
      if (revolt.manner === 'spears') {
        line(c, '#7d5f3d', 1.2, 3, -3 - lift, 6, -21 - lift);
        // Fork, spear or hoe: whatever was by the door.
        if (variant % 3 === 0) for (const dx of [-1.6, 0, 1.6]) line(c, '#9aa0a2', 0.8, 6 + dx, -21 - lift, 6.4 + dx, -25 - lift);
        else if (variant % 3 === 1) rect(c, '#dfe3e4', 5, -24 - lift, 2, 3);
        else rect(c, '#8d8f92', 5, -22 - lift, 5, 2);
      } else {
        line(c, '#6a4a2c', 1.6, 2, -5 - lift, 6, -17 - lift);
        line(c, '#c9ced0', 1, 6, -17 - lift, 7, -22 - lift);
      }
      return;
    default:
      if (up) {
        line(c, '#4c4038', 1.4, 2, -7, 4.5, -13);
        rect(c, '#c49873', 3.5, -15, 2.4, 2.4);
      }
  }
}

function picture(revolt: Revolt, dyes: Dyes, ground: Ground, rebel: Rebel): Sprite {
  const left = Math.cos((rebel.heading * Math.PI) / 4) - Math.sin((rebel.heading * Math.PI) / 4) < 0;
  if (rebel.kind === 'guard') {
    const arms = armsOf(ground.place.techniques);
    const man = rebel.key % 7 === 0 ? 'officer' : arms === 'bronze' || arms === 'iron' ? 'spear' : 'gun';
    const pose = rebel.bearing === 'yield' ? Pose.yield : rebel.bearing === 'walk' ? rebel.frame : Pose.still;
    return soldier(arms, dyes.from, man, pose, left);
  }
  if (rebel.kind === 'cart') {
    return revolt.manner === 'modern' || revolt.manner === 'future' ? loadedCar(rebel.heading, rebel.key % 4) : handcart(ground.style, rebel.heading, rebel.frame, rebel.key % 3);
  }
  const variant = rebel.key % 18;
  const moving = rebel.bearing === 'walk';
  const up = rebel.bearing === 'cheer' || (rebel.bearing === 'stand' && rebel.frame === 1);
  const id = ['revolt', rebel.kind, variant, rebel.key % 5 === 0, moving, rebel.frame, up, left, revolt.manner, dyes.to, dyes.from, ground.style.accent, ground.style.look, ground.modern].join(':');
  return sprite(id, 40, 44, 18, 35, (c) => {
    if (left) c.scale(-1, 1);
    rect(c, '#1c1a1440', -3, -1, 8, 2);
    // A raised fist or a cheer lifts them off their heels.
    const hop = rebel.bearing === 'cheer' && rebel.frame ? 1 : 0;
    c.translate(0, -hop);
    figure(c, ground, variant, moving ? 'walk' : 'rest', rebel.frame);
    if (rebel.kind === 'official') {
      const own = colours(dyes.from);
      rect(c, own.dark, -2, -8, 5, 6);
      rect(c, '#e8c566', -2, -6, 5, 1);
      // Their papers and what silver they could take.
      rect(c, '#e9dfc4', 2, -7, 4, 4);
      return;
    }
    if (rebel.kind === 'speaker') {
      const own = colours(dyes.to);
      rect(c, own.coat, -2, -8, 5, 6);
      line(c, '#f4efe2', 1.4, -2, -8, 3, -3);
      for (const [from, to] of up ? [[-1, -5], [2, 6]] : [[2, 6]]) {
        line(c, own.dark, 1.5, from, -7, to, -13);
        rect(c, '#c49873', to - 1, -15, 2.4, 2.4);
      }
      return;
    }
    // A band of the new colour round an arm or a hat.
    if (variant % 3 === 0) rect(c, banner(revolt), -2, -8, 2, 2);
    held(c, revolt, dyes, rebel, variant);
  });
}

/** Whatever was to hand, heaped across the street. */
function paintBarricade(c: Brush, revolt: Revolt, key: number) {
  if (revolt.manner === 'future') {
    for (let i = -2; i <= 2; i++) {
      const x = i * 7, y = i * 2.4;
      rect(c, '#5d6a70', x - 3, y - 2, 6, 3);
      c.globalAlpha = 0.6;
      rect(c, '#7ff6ff', x - 3, y - 13, 6, 10);
      c.globalAlpha = 1;
      rect(c, '#e8ffff', x - 3, y - 13, 6, 1);
    }
    return;
  }
  const wheel = (x: number, y: number, r: number, tyre: boolean) => {
    oval(c, '#2a2420', x, y, r, r);
    oval(c, tyre ? '#4a4a4e' : '#a98a5c', x, y, r * 0.55, r * 0.55);
  };
  oval(c, '#2a221a50', 0, 2, 22, 8);
  if (revolt.manner === 'modern') {
    const at = lying(key % 2 ? 1 : 3);
    // A car on its roof among blocks, bins and tyres.
    const body = key % 2 ? '#47809a' : '#b9573f';
    crate(c, at, -5, 3, -3.5, 3.5, 0, 3, '#3d5a66', '#33505c', '#5a7580');
    crate(c, at, -9, 8, -4, 4, 3, 7, body, '#7d4034', '#4c4a46');
    for (const [t, side] of [[-6, -4], [5, -4], [-6, 4], [5, 4]]) wheel(...at(t, side, 8), 2.4, true);
    for (const [x, y] of [[-16, -3], [11, 6]]) {
      poly(c, '#b9bcb4', x - 5, y, x + 5, y + 3, x + 5, y - 3, x - 5, y - 6);
      poly(c, '#d8dbd2', x - 5, y - 6, x + 5, y - 3, x + 7, y - 5, x - 3, y - 8);
    }
    wheel(-10, 3, 4, true);
    wheel(-4, 5, 3.4, true);
    rect(c, '#3f5a4a', 14, -6, 6, 9);
    return;
  }
  const wood = ['#8a6844', '#6d5136', '#a07e52', '#5c4630'];
  for (let i = 0; i < 16; i++) {
    const t = (i % 8) / 7 - 0.5, high = Math.floor(i / 8) * 5;
    const x = t * 36 + (roll(key, i, 1) - 0.5) * 6, y = t * 12 - high + (roll(key, i, 2) - 0.5) * 4;
    const tilt = (roll(key, i, 3) - 0.5) * 10;
    line(c, '#2a211a', 3.4, x - 6, y + tilt / 2, x + 6, y - tilt / 2);
    line(c, wood[i % 4], 2, x - 6, y + tilt / 2, x + 6, y - tilt / 2);
  }
  for (const [x, y] of [[-14, -2], [3, 3], [13, 4]]) {
    oval(c, '#3a2a1c', x, y - 2, 4, 5);
    oval(c, '#8a6844', x, y - 2.5, 3, 4);
    line(c, '#3a2a1c', 0.8, x - 3, y - 3, x + 3, y - 3);
  }
  wheel(-5, -8, 5, false);
  if (revolt.manner === 'powder') {
    line(c, '#5c4630', 1.2, 8, -6, 8, -24);
    poly(c, banner(revolt), 8, -24, 18, -22, 16, -19, 18, -16, 8, -17);
  }
}

function logs(c: Brush) {
  oval(c, '#1e1a1670', 0, 1, 11, 5);
  line(c, '#4a3524', 2.4, -8, -2, 8, 3);
  line(c, '#5c4630', 2.4, -8, 3, 8, -2);
  rect(c, '#c9a45e', -2, -3, 4, 2);
}

/** The pole before the seat, with whichever flags fly on it just now. */
function paintFlags(c: Brush, revolt: Revolt, dyes: Dyes, flags: { old: number; new: number }, t: number) {
  oval(c, '#2a221a50', 1, 1, 5, 2.4);
  rect(c, '#8f8878', -2.4, -3, 5, 3);
  line(c, '#4a3a2a', 2, 0, -3, 0, -48);
  rect(c, '#e8c566', -1.5, -51, 3, 3);
  const cloth = (high: number, dye: string, fresh: boolean) => {
    const y = -12 - high * 34;
    const wave = Math.sin(t * 4 + high * 3) * 1.4;
    const own = colours(dye);
    poly(c, '#241c14', 0.5, y - 1, 20, y + wave, 20, y + 12 + wave, 0.5, y + 12);
    poly(c, own.coat, 1, y, 19, y + 1 + wave, 19, y + 11 + wave, 1, y + 11);
    if (fresh) {
      poly(c, '#f4efe2', 1, y + 4, 19, y + 5 + wave, 19, y + 7 + wave, 1, y + 6);
      poly(c, banner(revolt), 1, y + 7, 19, y + 8 + wave, 19, y + 11 + wave, 1, y + 11);
    } else {
      oval(c, '#e8c566', 9, y + 5.5 + wave / 2, 3.4, 3.4);
      rect(c, own.dark, 1, y + 9, 18, 2);
    }
  };
  if (flags.old > 0.02) cloth(flags.old, dyes.from, false);
  if (flags.new > 0.02) cloth(flags.new, dyes.to, true);
}

interface Stamp {
  image: HTMLCanvasElement;
  x: number;
  y: number;
  alpha: number;
  /** A torch held there, in art pixels. */
  torch?: [number, number, number];
}

export class RevoltArt implements Veil {
  private t = 0;
  private followed: number | null = null;
  private readonly rows = new Map<number, Stamp[]>();
  private readonly works = new Map<number, Raising[]>();
  private readonly torches: [number, number][] = [];
  private dyes: Dyes = { from: '', to: '' };

  constructor(readonly revolt: Revolt, readonly ground: Ground, private readonly states: ReturnType<typeof risen>) {
    for (const w of revolt.works) {
      const b = bucket(w.depth);
      this.works.set(b, [...(this.works.get(b) ?? []), w]);
    }
  }

  /** Brings it to a second of its story. `followed` is the key of whoever must stay in sight. */
  at(t: number, followed: number | null) {
    this.t = t;
    this.followed = followed;
    this.dyes = { from: wearOf(this.states.from), to: wearOf(this.states.to) };
    this.rows.clear();
    this.torches.length = 0;
    for (const rebel of this.revolt.figures(t).sort((a, b) => a.y - b.y)) {
      const { image, x, y } = picture(this.revolt, this.dyes, this.ground, rebel);
      const b = bucket(rebel.depth + 0.4);
      let row = this.rows.get(b);
      if (!row) this.rows.set(b, (row = []));
      const stamp: Stamp = { image, x: Math.round(rebel.x) - x, y: Math.round(rebel.y) - y, alpha: rebel.alpha };
      if (rebel.kind === 'torch') {
        const left = Math.cos((rebel.heading * Math.PI) / 4) - Math.sin((rebel.heading * Math.PI) / 4) < 0;
        const up = rebel.bearing === 'cheer' || (rebel.bearing === 'stand' && rebel.frame === 1);
        const tip: [number, number] = [Math.round(rebel.x) + (left ? -5 : 5), Math.round(rebel.y) - (up ? 17 : 14)];
        stamp.torch = [...tip, rebel.key];
        this.torches.push(tip);
      }
      row.push(stamp);
    }
  }

  stir(): number {
    return 1 - this.revolt.uproar(this.t) * 0.7;
  }

  crowd(walkers: Walker[]): Walker[] {
    return walkers.filter((w) => w.p.key === this.followed || !this.revolt.keepsIn(w.p.key, this.t));
  }

  private burning(): Raising[] {
    return this.revolt.works.filter((w) => w.kind !== 'barricade' && this.t >= w.at);
  }

  under(c: Brush) {
    for (const w of this.burning()) if (w.kind === 'bonfire') oval(c, '#2a211a80', w.x, w.y + 1, 18, 9);
    // The old rule's signs, torn down and trodden.
    if (this.t >= startOf(this.revolt.plot, this.revolt.overthrow ? 'storm' : 'expel') + 3) {
      const [x, y] = this.revolt.pole;
      const own = colours(this.dyes.from);
      for (let i = 0; i < 12; i++) {
        const k = mix(this.revolt.of.polity, i, 5);
        top(c, i % 3 ? own.dark : '#e9e3d4', x + (roll(k, 1) - 0.5) * 70, y + (roll(k, 2) - 0.5) * 36 + 6, 2 + (k % 3), 3);
      }
    }
  }

  row(c: Brush, b: number) {
    const alpha = c.globalAlpha, t = this.t;
    for (const w of this.works.get(b) ?? []) {
      if (t < w.at) continue;
      const grown = Math.min(1, (t - w.at) / 2);
      if (w.kind === 'barricade') {
        const s = sprite(`revolt:wall:${this.revolt.manner}:${w.key % 4}`, 64, 56, 32, 38, (b) => paintBarricade(b, this.revolt, w.key % 4));
        c.globalAlpha = alpha * grown;
        c.drawImage(s.image, Math.round(w.x) - s.x, Math.round(w.y) - s.y - Math.round((1 - grown) * 8));
        c.globalAlpha = alpha;
        continue;
      }
      if (w.kind === 'bonfire') {
        c.save();
        c.translate(Math.round(w.x), Math.round(w.y));
        logs(c);
        c.restore();
      }
      const big = w.kind === 'bonfire' ? 17 : 13;
      flame(c, w.x - 4, w.y, big * grown, t, w.key);
      flame(c, w.x + 4, w.y + 1, big * 0.8 * grown, t + 0.4, w.key >>> 3);
      if (w.kind === 'blaze') flame(c, w.x + 11, w.y - 4, big * 0.6 * grown, t + 0.9, w.key >>> 5);
    }
    if (b === bucket(this.revolt.poleDepth)) {
      c.save();
      c.translate(Math.round(this.revolt.pole[0]), Math.round(this.revolt.pole[1]));
      paintFlags(c, this.revolt, this.dyes, this.revolt.flags(t), t);
      c.restore();
    }
    for (const m of this.rows.get(b) ?? []) {
      c.globalAlpha = alpha * m.alpha;
      c.drawImage(m.image, m.x, m.y);
      if (m.torch) flame(c, m.torch[0], m.torch[1] + 1, 6, t, m.torch[2]);
      c.globalAlpha = alpha;
    }
  }

  over(c: Brush) {
    const t = this.t, revolt = this.revolt, plot = revolt.plot;
    for (const w of this.burning()) {
      column(c, w.x, w.y - 12, t, w.key, Math.min(0.85, (t - w.at) / 4), w.kind === 'blaze' ? 96 : 66, w.kind === 'blaze' ? 30 : 20, SMUT, 7);
    }
    const [px, py] = revolt.pole;
    const from = startOf(plot, 'barricades'), until = startOf(plot, 'proclaim');
    if (t >= from && t < until + 3) {
      // Warning shots over their heads, or gas among them.
      for (let i = 0; i < 12; i++) {
        const at = from + 2 + i * 1.7;
        const k = mix(revolt.of.polity, i, 9);
        if (revolt.manner === 'modern') burst(c, px - 30 + (roll(k, 1) - 0.5) * 110, py + 20 + (roll(k, 2) - 0.5) * 50, t - at, k, 22, ASH, 3.5);
        else if (revolt.manner === 'powder') burst(c, px - 20 + (roll(k, 1) - 0.5) * 80, py - 22 - roll(k, 2) * 10, t - at, k, 9, '232,230,220', 1.4);
      }
    }
    if (revolt.manner === 'future' && t >= startOf(plot, 'march')) {
      // Drones hang over the crowd, filming or warning.
      for (let i = 0; i < 4; i++) {
        const k = mix(revolt.of.polity, i, 11);
        const a = t * (0.25 + (k % 5) / 25) + i * 1.7;
        const x = px - 20 + Math.cos(a) * (30 + i * 14), y = py - 62 - (k % 20) + Math.sin(a) * 14;
        rect(c, '#dfe6ea', x - 3, y - 1, 7, 3);
        line(c, '#59646c', 0.8, x - 7, y - 2, x + 7, y - 2);
        rect(c, i % 2 ? '#6ff2ff' : '#ff6a5a', x, y + 2, 1.6, 1.6);
      }
    }
    // Paper and petals come down as it is proclaimed.
    const falls = t - until - 2;
    if (falls > 0 && falls < 12) {
      for (let i = 0; i < 60; i++) {
        const k = mix(revolt.of.polity, i, 13);
        const f = (falls * (0.12 + roll(k, 1) * 0.08) + roll(k, 2)) % 1;
        const x = px - 60 + roll(k, 3) * 100 + Math.sin(falls * 2 + i) * 4, y = py - 60 + f * 84;
        rect(c, i % 3 === 0 ? '#f4efe2' : i % 3 === 1 ? banner(revolt) : colours(this.dyes.to).light, x, y, 1.8, 1.8);
      }
    }
  }

  /** What shines after dark: the torches, the fires and whatever is lit by them. */
  lights(c: Brush): void {
    const t = this.t;
    for (const [x, y] of this.torches) glow(c, x, y - 3, 15, 0.7);
    for (const w of this.burning()) {
      glow(c, w.x, w.y - 8, 46, 0.8 + Math.sin(t * 9 + w.key) * 0.1);
      flame(c, w.x - 4, w.y, w.kind === 'bonfire' ? 17 : 13, t, w.key);
    }
    for (const [x, y] of this.torches) flame(c, x, y + 1, 6, t, Math.round(x));
  }
}
