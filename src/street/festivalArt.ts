/**
 * A feast as it is seen: the colours hung over the square and along the way, the procession with what
 * is carried in it, the music, the tables and how the night is spent. Which day it is and in what
 * manner comes from `feasts.ts`, where the procession goes from `civic.ts`; this only paints.
 */
import { mix, roll } from '../shared/rng.ts';
import { paintFigure } from './art.ts';
import { glow, flame } from './blaze.ts';
import { ARRIVES, FEASTED, festivalRite, LEAVES } from './civic.ts';
import { along, processionOf } from './day.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import type { Feast } from './feasts.ts';
import type { Rite } from './occasions.ts';
import type { Ground, Point } from './place.ts';
import { bucket, type Veil } from './renderer.ts';
import { sprite } from './warSprites.ts';
import { colours, wearOf } from './wear.ts';

/** Minutes of the day the evening of a feast begins and ends. */
export const NIGHTFALL = 1130, LATE = 1370;
const GOLD = '#e8c566';

/** What is hung out: the colours of the feast, or on a day of the crown the state's own with another. */
const dyeOf = (feast: Feast, i: number) => (i === 0 && feast.state ? wearOf(feast.state) : feast.hues[i]);
const hung = (feast: Feast, i: number) => colours(dyeOf(feast, i));

function figure(c: Brush, ground: Ground, variant: number, walking: boolean, frame: number, coat: string, left = false) {
  c.save();
  if (left) c.scale(-1, 1);
  rect(c, '#1c1a1440', -3, -1, 8, 2);
  c.scale(0.8, 0.8);
  paintFigure(c, variant, 'none', walking ? 'walk' : 'rest', frame, false, variant % 2 === 0, ground.modern, ground.style);
  c.restore();
  // The holiday coat or sash.
  rect(c, coat, left ? -3 : -1, -8, 4, 4);
}

function instrument(c: Brush, feast: Feast, up: boolean) {
  switch (feast.music) {
    case 'drums':
      oval(c, '#6a3f28', 3, -5, 3.4, 3);
      oval(c, '#e9ddb8', 3, -6.6, 3.2, 1.6);
      line(c, '#4a3524', 1, 5, up ? -12 : -9, 3, -7);
      return;
    case 'pipes':
      line(c, '#c9a45e', 1.6, 2, -10, 8, up ? -9 : -7);
      return;
    case 'strings':
      oval(c, '#8a5a30', 2, -6, 3, 3.4);
      line(c, '#5c3c22', 1.2, 3, -7, 7, -13);
      return;
    case 'brass':
      line(c, GOLD, 1.8, 1, -10, 7, up ? -13 : -10);
      oval(c, GOLD, 8, up ? -14 : -10, 2.4, 3);
      return;
    default:
      line(c, '#4c4038', 1.2, 2, -7, 5, up ? -13 : -10);
      rect(c, '#f4efe2', 3, -9, 3, 3);
  }
}

function person(ground: Ground, feast: Feast, key: number, walking: boolean, frame: number, left: boolean, plays: boolean) {
  const variant = key % 18;
  const coat = key % 3 === 0 ? hung(feast, 1).coat : key % 3 === 1 ? hung(feast, 0).coat : hung(feast, 0).light;
  const id = ['feast', variant, key % 3, walking, frame, left, plays ? feast.music : '', dyeOf(feast, 0), feast.hues[1], ground.style.look, ground.style.accent, ground.modern].join(':');
  return sprite(id, 40, 44, 18, 35, (c) => {
    figure(c, ground, variant, walking, frame, coat, left);
    if (!plays) return;
    c.save();
    if (left) c.scale(-1, 1);
    instrument(c, feast, frame === 1);
    c.restore();
  });
}

function wheel(c: Brush, x: number, y: number, r: number) {
  oval(c, '#33261a', x, y, r, r);
  oval(c, '#a98a5c', x, y, r * 0.6, r * 0.6);
  rect(c, '#33261a', x - 1, y - 1, 2, 2);
}

/** A ruler on show, crowned and robed. */
function ruler(c: Brush, feast: Feast, x: number, y: number) {
  const own = hung(feast, 0);
  poly(c, own.dark, x - 4, y, x + 4, y, x + 2, y - 7, x - 2, y - 7);
  rect(c, '#f4efe2', x - 2.5, y - 7, 5, 1.6);
  rect(c, '#c49873', x - 1.5, y - 11, 3.4, 3.8);
  poly(c, GOLD, x - 2.5, y - 11, x - 2.5, y - 15, x - 1, y - 13, x + 0.2, y - 16, x + 1.4, y - 13, x + 3, y - 15, x + 3, y - 11);
}

function canopy(c: Brush, feast: Feast, high: number) {
  const own = hung(feast, 0);
  for (const x of [-9, 9]) line(c, '#6f5438', 1, x, -9, x, -high);
  poly(c, own.coat, -12, -high, 0, -high - 6, 12, -high);
  for (let i = -12; i < 12; i += 4) poly(c, hung(feast, 1).light, i, -high, i + 4, -high, i + 2, -high + 3);
  rect(c, GOLD, -1, -high - 9, 2, 3);
}

/** What goes at the head: the one thing everybody has come out to see. */
function paintHead(c: Brush, feast: Feast, ground: Ground, era: Rite['era'], step: number) {
  const motor = era === 'modern' || era === 'industrial';
  const own = hung(feast, 0), other = hung(feast, 1);
  oval(c, '#2a221a40', 0, 2, 17, 6);
  if (era === 'future') {
    // A platform that floats, ringed with light.
    oval(c, '#5ee6f0', 0, 0, 14, 4);
    oval(c, '#dfe8e4', 0, -7, 15, 6);
    oval(c, own.coat, 0, -9, 11, 4);
    if (feast.kind === 'crowning') ruler(c, feast, 0, -9);
    else {
      for (let i = 0; i < 5; i++) oval(c, i % 2 ? other.light : own.light, -8 + i * 4, -13 - (i % 2) * 4 - step, 2.6, 2.6);
    }
    return;
  }
  if (motor && (feast.kind === 'crowning' || feast.kind !== 'deity' && feast.kind !== 'founder' && feast.kind !== 'ancestors')) {
    if (era === 'industrial') {
      // A horse before an open carriage or a decked wagon.
      poly(c, '#5a3f2a', 10, -9, 20, -9, 20, -4, 10, -4);
      poly(c, '#5a3f2a', 18, -9, 23, -16, 26, -13, 21, -7);
      for (const x of [11, 18]) rect(c, '#3a281a', x + (step ? 1 : 0), -4, 1.6, 5);
      rect(c, GOLD, 21, -15, 1.4, 1.4);
    }
    poly(c, feast.kind === 'crowning' ? own.dark : other.dark, -13, -9, 9, -9, 7, -2, -11, -2);
    rect(c, GOLD, -13, -10, 22, 1.4);
    wheel(c, -8, -2, 4);
    wheel(c, 5, -2, 4);
    if (feast.kind === 'crowning') ruler(c, feast, -2, -9);
    else {
      for (let i = 0; i < 4; i++) oval(c, [own.light, other.light, '#f4efe2', own.coat][i], -9 + i * 5, -13 - (i % 2) * 3, 3.4, 3.4);
      canopy(c, feast, 24);
    }
    return;
  }
  if (feast.kind === 'harvest' || feast.kind === 'sowing' || feast.kind === 'herds') {
    // A cart heaped with the first of the year, or with garlands.
    poly(c, '#7c5c40', -12, -9, 10, -9, 8, -3, -10, -3);
    wheel(c, -7, -2, 4);
    wheel(c, 5, -2, 4);
    for (let i = 0; i < 5; i++) {
      const x = -9 + i * 4.2;
      if (feast.kind === 'herds') oval(c, '#e9e3d0', x, -12, 3, 2.6);
      else {
        poly(c, feast.kind === 'sowing' ? '#a89a6a' : '#d9ae48', x - 2.6, -9, x, -17 - (i % 2) * 3, x + 2.6, -9);
        rect(c, '#8a6a2c', x - 2, -11, 4, 1);
      }
      rect(c, i % 2 ? own.light : other.light, x - 1, -10, 2, 2);
    }
    return;
  }
  if (feast.kind === 'gathering' || feast.kind === 'midwinter' || feast.kind === 'midsummer' || feast.kind === 'rains' || feast.kind === 'newyear' || feast.kind === 'teaching') {
    // A tall pole hung with what the day is about.
    line(c, '#5c4630', 1.8, 0, 0, 0, -34);
    if (feast.kind === 'midwinter' || feast.kind === 'midsummer' || feast.kind === 'newyear') {
      oval(c, GOLD, 0, -36, 6, 6);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + step * 0.2;
        line(c, GOLD, 1.2, Math.cos(a) * 7, -36 + Math.sin(a) * 7, Math.cos(a) * 10, -36 + Math.sin(a) * 10);
      }
    } else if (feast.kind === 'teaching') {
      rect(c, '#ece0bc', -7, -38, 14, 12);
      for (let y = -35; y < -28; y += 2.4) rect(c, '#6a5a3c', -5, y, 10, 0.8);
    } else {
      line(c, '#dcd2b8', 1.4, -8, -40, -2, -33);
      line(c, '#dcd2b8', 1.4, 8, -40, 2, -33);
      rect(c, '#dcd2b8', -3, -37, 6, 6);
    }
    for (let i = -1; i <= 1; i += 2) line(c, i < 0 ? own.coat : other.coat, 2, 0, -30, i * (5 + step), -19);
    return;
  }
  // Carried on the shoulders: a god, a book, the tablets of the dead, or a ruler in a chair.
  const lift = 9 + step;
  line(c, '#6f5438', 1.6, -15, -lift + 1, 15, -lift + 1);
  poly(c, own.dark, -9, -lift, 9, -lift, 7, -lift + 4, -7, -lift + 4);
  rect(c, GOLD, -9, -lift - 1, 18, 1.6);
  if (feast.kind === 'crowning') ruler(c, feast, 0, -lift - 1);
  else if (feast.kind === 'deity') {
    poly(c, GOLD, -4, -lift - 1, 4, -lift - 1, 2, -lift - 9, -2, -lift - 9);
    oval(c, GOLD, 0, -lift - 11, 3, 3);
    oval(c, '#fff0b0', 0, -lift - 14, 4, 1.4);
  } else if (feast.kind === 'founder') {
    rect(c, '#8a5a30', -6, -lift - 9, 12, 8);
    rect(c, GOLD, -6, -lift - 6, 12, 1.2);
    rect(c, '#ece0bc', -4, -lift - 11, 8, 2);
  } else {
    for (let i = -1; i <= 1; i++) rect(c, '#7a3028', i * 5 - 1.5, -lift - 9 - (i ? 0 : 2), 3.4, 8 + (i ? 0 : 2));
  }
  canopy(c, feast, lift + 18);
  for (const x of [-13, 13]) {
    const bearer = person(ground, feast, mix(feast.key, x), true, step, x < 0, false);
    c.drawImage(bearer.image, x - bearer.x, 3 - bearer.y);
  }
}

/** One length of what is strung from pole to pole. */
function strung(c: Brush, feast: Feast, ax: number, ay: number, bx: number, by: number, wind: number) {
  const own = hung(feast, 0), other = hung(feast, 1);
  const sag = 7;
  const at = (f: number): [number, number] => [ax + (bx - ax) * f, ay + (by - ay) * f + Math.sin(f * Math.PI) * sag];
  const count = Math.max(4, Math.min(12, Math.round(Math.hypot(bx - ax, by - ay) / 7)));
  let [x, y] = at(0);
  for (let i = 1; i <= count; i++) {
    const [nx, ny] = at(i / count);
    line(c, feast.deco === 'garlands' ? '#587a3e' : '#4a4036', feast.deco === 'garlands' ? 2 : 0.7, x, y, nx, ny);
    [x, y] = [nx, ny];
  }
  for (let i = 1; i < count; i++) {
    const [px, py] = at(i / count);
    const colour = i % 3 === 0 ? '#f4efe2' : i % 3 === 1 ? own.coat : other.coat;
    if (feast.deco === 'garlands') rect(c, colour, px - 1.4, py - 1.4, 3, 3);
    else if (feast.deco === 'lanterns') {
      if (i % 2) {
        oval(c, colour === '#f4efe2' ? GOLD : colour, px, py + 3, 2.4, 3);
        rect(c, '#3c2e20', px - 1, py, 2, 1);
      }
    } else poly(c, colour, px - 2.4, py, px + 2.4, py, px + wind * 1.4, py + 6);
  }
}

const POLE = 30;

function paintPole(c: Brush, feast: Feast) {
  oval(c, '#2a221a50', 0, 1, 3.4, 1.8);
  line(c, '#6f5438', 1.6, 0, 0, 0, -POLE - 2);
  rect(c, GOLD, -1.2, -POLE - 4, 2.4, 2.4);
  if (feast.deco !== 'banners') return;
  const own = hung(feast, 0);
  poly(c, own.coat, 1, -POLE, 9, -POLE, 9, -POLE + 17, 5, -POLE + 13, 1, -POLE + 17);
  oval(c, feast.kind === 'crowning' ? GOLD : hung(feast, 1).light, 5, -POLE + 6, 2.4, 2.4);
}

function paintTable(c: Brush, ground: Ground, feast: Feast, key: number, modern: boolean) {
  oval(c, '#2a221a40', 0, 2, 13, 5);
  const own = hung(feast, key % 2);
  poly(c, '#7c5c40', -11, -2, 0, -7, 11, -2, 0, 3);
  poly(c, modern || ground.future.size ? '#f1ecdc' : '#a98258', -11, -4, 0, -9, 11, -4, 0, 1);
  for (let i = 0; i < 4; i++) {
    rect(c, '#efe3c2', -7 + i * 4, -5 - (i % 2) * 2, 3, 2);
    rect(c, ['#b5703f', '#c9483c', '#d9ae48', '#6f8f4a'][(i + key) % 4], -6 + i * 4, -6 - (i % 2) * 2, 1.6, 1.4);
  }
  if (key % 3 === 0) {
    // A stall's awning over it.
    for (const x of [-10, 10]) line(c, '#6f5438', 1, x, -3, x, -18);
    poly(c, own.coat, -13, -18, 0, -24, 13, -18, 0, -14);
    poly(c, own.light, -13, -18, 0, -14, 0, -24);
  }
}

function paintFire(c: Brush, lit: boolean, t: number, key: number) {
  oval(c, '#2a211a60', 0, 1, 14, 7);
  for (const [a, b] of [[-9, 9], [9, -9], [-6, 4], [6, -4]]) line(c, '#5c4630', 2.4, a, 1, b / 2, -9);
  if (!lit) return;
  flame(c, -4, 0, 18, t, key);
  flame(c, 4, 1, 15, t + 0.4, key >>> 3);
  flame(c, 0, -3, 22, t + 0.8, key >>> 5);
}

/** A rocket's burst `age` seconds after it opens. */
function rocket(c: Brush, x: number, y: number, age: number, hue: number, key: number) {
  if (age < -0.7 || age > 1.5) return;
  const alpha = c.globalAlpha;
  const own = colours(hue);
  if (age < 0) {
    c.globalAlpha = alpha * 0.8;
    line(c, '#ffe7a8', 1.4, x, y - age * 90, x, y - age * 90 + 10);
    c.globalAlpha = alpha;
    return;
  }
  const out = 1 - (1 - age / 1.5) ** 3;
  c.globalAlpha = alpha * (1 - age / 1.5);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + roll(key, i);
    const reach = (14 + roll(key, i, 2) * 22) * out;
    const px = x + Math.cos(a) * reach, py = y + Math.sin(a) * reach + age * age * 9;
    line(c, i % 3 ? own.light : '#fff4d0', 1.6, px, py, px - Math.cos(a) * 3, py - Math.sin(a) * 3);
  }
  c.globalAlpha = alpha;
}

interface Thing extends Point {
  paint(c: Brush): void;
}

export interface FestivalVeil extends Veil {
  /** What shines after dark: lanterns, the great fire and the rockets. */
  lights(c: Brush): void;
}

/** Where the great things of a feast stand: the middle of the square and the poles about it. */
export function groundsOf(ground: Ground): { square: Point; poles: Point[] } {
  const square = ground.site('square', 0);
  const poles: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    const p = { u: square.u + Math.cos(a) * 2.2, v: square.v + Math.sin(a) * 2.2 };
    if (ground.depth(p.u, p.v) < -0.3) poles.push(p);
  }
  return { square, poles };
}

/** A feast as it stands at one minute of its day. `t` is the seconds that make the fire and flags move. */
export function festivalVeil(ground: Ground, feast: Feast, minute: number, t: number): FestivalVeil {
  const rite = festivalRite(ground, feast);
  const { square, poles } = groundsOf(ground);
  const path = processionOf(ground, rite), long = path[path.length - 1] || 1;
  const era = rite.era;
  const things: Thing[] = [];
  const lamps: [number, number, number][] = [];
  const step = Math.floor(t * 4) % 2;
  const night = minute >= NIGHTFALL && minute < LATE;
  const place = (p: Point, paint: (c: Brush) => void) => things.push({ u: p.u, v: p.v, paint });
  const stand = (p: Point, key: number, walking: boolean, left: boolean, plays: boolean, hop = 0) => {
    const s = person(ground, feast, key, walking, (step + key) % 2, left, plays);
    place(p, (c) => c.drawImage(s.image, -s.x, -s.y - hop));
  };

  const dusk = minute >= 1060 && minute < LATE + 40;
  for (const p of poles) {
    place(p, (c) => {
      paintPole(c, feast);
      if (!dusk) return;
      // A lamp is hung on every pole, so that the night can be seen.
      oval(c, '#ffd98a', -2, -POLE + 2, 2, 2.6);
      rect(c, '#3c2e20', -3, -POLE - 1, 2.4, 1);
    });
    if (dusk) {
      const q = ground.project(p.u, p.v);
      lamps.push([q.x - 2, q.y - POLE + 2, 30]);
    }
  }
  const spans: { depth: number; a: { x: number; y: number }; b: { x: number; y: number } }[] = [];
  for (let i = 0; i < poles.length; i++) {
    const a = poles[i], b = poles[(i + 1) % poles.length];
    if (a === b || Math.hypot(a.u - b.u, a.v - b.v) > 3.2) continue;
    spans.push({ depth: Math.max(a.u + a.v, b.u + b.v), a: ground.project(a.u, a.v), b: ground.project(b.u, b.v) });
    if (feast.deco === 'lanterns') {
      const m = ground.project((a.u + b.u) / 2, (a.v + b.v) / 2);
      lamps.push([m.x, m.y - POLE + 10, 18]);
    }
  }
  // Marks along the way the procession takes.
  for (let d = 1.5; d < long - 1; d += 3) {
    const p = along(path, d / long);
    const side = { u: p.u + 0.42, v: p.v - 0.42 };
    if (ground.depth(side.u, side.v) >= -0.3) continue;
    place(side, (c) => {
      line(c, '#6f5438', 1, 0, 0, 0, -17);
      if (feast.deco === 'lanterns') oval(c, hung(feast, 0).coat, 0, -17, 2.4, 3);
      else poly(c, hung(feast, Math.round(d) % 2).coat, 0, -17, 9, -15, 0, -12);
    });
    if (feast.deco === 'lanterns' || feast.night === 'lanterns') {
      const q = ground.project(side.u, side.v);
      lamps.push([q.x, q.y - 17, 13]);
    }
  }

  // Tables and stalls round the square.
  if (minute >= 600 && minute < LATE) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 1.1;
      const p = { u: square.u + Math.cos(a) * 1.55, v: square.v + Math.sin(a) * 1.55 };
      if (ground.depth(p.u, p.v) < -0.3) place(p, (c) => paintTable(c, ground, feast, mix(feast.key, i), era === 'modern'));
    }
  }
  const burns = feast.night === 'bonfire' && minute >= 1090 && minute < LATE + 40;
  if (feast.night === 'bonfire') {
    place(square, (c) => paintFire(c, burns, t, feast.key));
  }

  // The procession: the head of it, those who play and those who follow.
  const moving = minute >= LEAVES && minute < ARRIVES;
  if (minute >= LEAVES - 40 && minute < FEASTED) {
    const share = Math.max(0, Math.min(1, (minute - LEAVES) / (ARRIVES - LEAVES)));
    const at = (back: number, aside: number) => {
      const d = Math.max(0, Math.min(long, share * long - back));
      const p = along(path, d / long);
      return { u: p.u + aside, v: p.v - aside };
    };
    const ahead = along(path, Math.min(1, share + 0.02)), now = along(path, share);
    const left = ahead.u - now.u - (ahead.v - now.v) < 0;
    const head = minute >= ARRIVES ? { u: rite.at.u - 0.4, v: rite.at.v - 0.4 } : at(0, 0);
    place(head, (c) => {
      if (left) c.scale(-1, 1);
      paintHead(c, feast, ground, era, moving ? step : 0);
    });
    if (feast.deco === 'lanterns' || feast.kind === 'ancestors') {
      const q = ground.project(head.u, head.v);
      lamps.push([q.x, q.y - 14, 26]);
    }
    for (let i = 0; i < 4; i++) {
      const p = minute >= ARRIVES ? { u: rite.at.u + 0.35 + (i % 2) * 0.45, v: rite.at.v - 0.5 + (i >> 1) * 0.35 } : at(-0.75 - (i >> 1) * 0.45, i % 2 ? 0.17 : -0.17);
      stand(p, mix(feast.key, i, 7) >>> 3, moving, left, true);
    }
    if (moving) for (let i = 0; i < 16; i++) {
      const key = mix(feast.key, i, 8) >>> 3;
      // They are not yet out of the gate until the head has gone far enough.
      const back = 0.8 + i * 0.36;
      if (share * long < back) break;
      stand(at(back, (roll(key, 1) - 0.5) * 0.45), key, true, left, false);
    }
  } else if (minute >= FEASTED && minute < LATE) {
    for (let i = 0; i < 4; i++) stand({ u: square.u + 1.2 + (i % 2) * 0.4, v: square.v - 1.1 + (i >> 1) * 0.35 }, mix(feast.key, i, 7) >>> 3, false, true, true);
  }
  // A ring dance, round the fire where there is one.
  if (night && (feast.night === 'dancing' || feast.night === 'bonfire')) {
    const many = feast.night === 'dancing' ? 14 : 9;
    for (let i = 0; i < many; i++) {
      const a = (i / many) * Math.PI * 2 + t * 0.45;
      const p = { u: square.u + Math.cos(a) * 0.95, v: square.v + Math.sin(a) * 0.95 };
      if (ground.depth(p.u, p.v) < -0.3) stand(p, mix(feast.key, i, 9) >>> 3, true, Math.sin(a) + Math.cos(a) > 0, false, Math.round(Math.abs(Math.sin(t * 5 + i)) * 2));
    }
  }
  // Lamps set out on the ground.
  if (feast.night === 'lanterns' && minute >= 1050 && minute < LATE + 40) {
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2, r = 0.5 + roll(feast.key, i, 10) * 1.8;
      const p = { u: square.u + Math.cos(a) * r, v: square.v + Math.sin(a) * r };
      if (ground.depth(p.u, p.v) >= -0.3) continue;
      place(p, (c) => {
        oval(c, hung(feast, i % 2).light, 0, -2, 2, 2.4);
        rect(c, '#fff0b0', -0.5, -3, 1.4, 1.6);
      });
      const q = ground.project(p.u, p.v);
      lamps.push([q.x, q.y - 2, 11]);
    }
  }

  const rows = new Map<number, Thing[]>();
  for (const thing of things) {
    const row = bucket(thing.u + thing.v);
    let list = rows.get(row);
    if (!list) rows.set(row, (list = []));
    list.push(thing);
  }
  const middle = ground.project(square.u, square.v);
  const fireworks = (c: Brush) => {
    if (feast.night !== 'fireworks' || minute < NIGHTFALL + 30 || minute >= LATE) return;
    for (let i = 0; i < 4; i++) {
      const turn = t / 2.9 + i / 4;
      const k = mix(feast.key, i, Math.floor(turn));
      rocket(c, middle.x + (roll(k, 1) - 0.5) * 170, middle.y - 105 - roll(k, 2) * 80, (turn % 1) * 2.9 - 0.8, feast.hues[k % 2] + (k % 3) * 40, k);
    }
  };
  return {
    stir: () => (moving ? 0.5 : 1),
    crowd: (walkers) => walkers,
    under(c) {
      if (minute < LEAVES || minute >= LATE) return;
      // Strewn flowers, and the paper of it by evening.
      for (let i = 0; i < 70; i++) {
        const k = mix(feast.key, i, 12);
        const p = i < 40 ? along(path, roll(k, 1) * Math.min(1, (minute - LEAVES) / (ARRIVES - LEAVES))) : square;
        const wide = i < 40 ? 0.4 : 3.6;
        const q = ground.project(p.u + (roll(k, 2) - 0.5) * wide, p.v + (roll(k, 3) - 0.5) * wide);
        rect(c, i % 3 === 0 ? '#f4efe2' : hung(feast, i % 2).light, q.x, q.y, 1.6, 1.2);
      }
    },
    row(c, row) {
      for (const thing of rows.get(row) ?? []) {
        const q = ground.project(thing.u, thing.v);
        c.save();
        c.translate(Math.round(q.x), Math.round(q.y));
        thing.paint(c);
        c.restore();
      }
      for (const span of spans) {
        if (bucket(span.depth) === row) strung(c, feast, span.a.x, span.a.y - POLE, span.b.x, span.b.y - POLE, Math.sin(t * 3 + span.a.x));
      }
    },
    over: fireworks,
    lights(c) {
      for (const [x, y, size] of lamps) glow(c, x, y, size, 0.75);
      if (burns) {
        glow(c, middle.x, middle.y - 10, 62, 0.85 + Math.sin(t * 9) * 0.08);
        flame(c, middle.x - 4, middle.y, 18, t, feast.key);
        flame(c, middle.x, middle.y - 3, 22, t + 0.8, feast.key >>> 5);
      }
      fireworks(c);
    },
  };
}
