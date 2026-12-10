/**
 * The pictures of an army: its men in the arms of their age and the colour of their state, its
 * engines and guns, its tents and works. Each is painted once and then stamped where it stands.
 */
import type { Arms } from '../shared/war.ts';
import { paintFigure } from './art.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import { crate, lying, paintCart } from './movingArt.ts';
import { type Fixture, Pose, type Unit } from './battle.ts';
import type { Style } from './style.ts';
import { canvas } from './terrain.ts';

export interface Sprite {
  image: HTMLCanvasElement;
  /** Where the spot it stands on lies in it. */
  x: number;
  y: number;
}

const kept = new Map<string, Sprite>();

export function sprite(id: string, wide: number, high: number, x: number, y: number, paint: (c: Brush) => void): Sprite {
  let found = kept.get(id);
  if (!found) {
    const image = canvas(wide, high);
    const c = image.getContext('2d')!;
    c.translate(x, y);
    paint(c);
    found = { image, x, y };
    kept.set(id, found);
  }
  return found;
}

/** A state's colours, strong enough to be told apart at the size of a man. */
export function colours(hue: number) {
  const h = Math.round(((hue % 360) + 360) % 360);
  return { coat: `hsl(${h}, 68%, 47%)`, dark: `hsl(${h}, 62%, 29%)`, light: `hsl(${h}, 74%, 66%)` };
}

export const SLATE = '#55545e';
export const SLATE_DARK = '#33323a';

type Man = 'spear' | 'archer' | 'gun' | 'officer' | 'bearer';

/** Whether two states' colours are too alike to tell their men apart. */
export function alike(a: number, b: number): boolean {
  const apart = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return apart < 65;
}

const SKIN = '#c49873';

/** A soldier who has gone down, lying with their things about them. */
function paintFallen(c: Brush, arms: Arms, hue: number, man: Man, pale: boolean) {
  const own = colours(hue);
  const coat = pale ? SLATE : own.coat;
  const dark = pale ? SLATE_DARK : own.dark;
  oval(c, '#1c1a1440', 0, 0, 10, 3.4);
  if (man === 'bearer') {
    line(c, '#5c4630', 1.2, -11, 2, 11, -3);
    poly(c, coat, 6, -2, 13, -3, 15, 2, 8, 2);
  } else if (man === 'spear') line(c, '#7d5f3d', 1, -9, 3, 10, -4);
  else if (man === 'gun' || man === 'archer') line(c, arms === 'drone' ? '#aebbc2' : '#4a3524', 1.5, -2, 3, 8, 1);
  rect(c, arms === 'drone' ? '#59646c' : arms === 'powder' && !pale ? '#e6e0cc' : '#54422f', -8, -2, 5, 2);
  rect(c, coat, -3, -4, 7, 4);
  rect(c, dark, -3, -1, 7, 1);
  rect(c, SKIN, 4, -4, 3, 3);
  rect(c, arms === 'bronze' ? '#d3a44f' : arms === 'iron' ? '#aeb4b6' : arms === 'powder' ? '#26211d' : arms === 'drone' ? '#e8eef0' : '#6a724b', 7, -2, 3, 2);
  if (man === 'spear') {
    oval(c, '#3a2c20', -2, 1, 3.6, 2.2);
    oval(c, own.light, -2, 0.6, 2.8, 1.5);
  }
}

/** Hands up with the weapon on the ground, the weapon shaken in triumph, or down on the knees. */
function paintGivenUp(c: Brush, arms: Arms, hue: number, man: Man, frame: number, pale: boolean) {
  const own = colours(hue);
  const coat = pale ? SLATE : own.coat;
  const dark = pale ? SLATE_DARK : own.dark;
  const knees = frame === Pose.knees;
  rect(c, '#1c1a1450', -3, -1, 8, 2);
  if (frame !== Pose.cheer) line(c, man === 'spear' ? '#7d5f3d' : '#3a3228', 1.2, 3, 2, 11, -1);
  const legs = arms === 'drone' ? '#59646c' : arms === 'motor' || arms === 'rifle' ? '#45443a' : arms === 'powder' ? (pale ? SLATE_DARK : '#e6e0cc') : '#6b4a32';
  const sunk = knees ? 3 : 0;
  if (knees) rect(c, legs, -4, -2, 7, 2);
  else {
    rect(c, legs, -2, -4, 2, 4);
    rect(c, legs, 1, -4, 2, 4);
  }
  rect(c, coat, -2, -10 + sunk, 6, 6);
  rect(c, dark, -2, -10 + sunk, 2, 6);
  rect(c, SKIN, -1, -13 + sunk, 4, 3);
  if (!knees) rect(c, arms === 'bronze' ? '#d3a44f' : arms === 'iron' ? '#aeb4b6' : arms === 'powder' ? '#26211d' : arms === 'drone' ? '#e8eef0' : '#6a724b', -2, -15, 6, 2);
  if (frame === Pose.yield) {
    for (const [from, to] of [[-2, -5], [4, 7]]) {
      line(c, dark, 1.6, from, -9, to, -16);
      rect(c, SKIN, to - 1, -18, 2, 2);
    }
  } else if (frame === Pose.cheer) {
    line(c, dark, 1.6, 4, -9, 6, -15);
    rect(c, SKIN, 5, -17, 2, 2);
    if (man === 'bearer') {
      rect(c, '#5c4630', 5, -30, 1, 18);
      poly(c, coat, 6, -30, 16, -28, 14, -25, 16, -22, 6, -23);
    } else line(c, man === 'spear' ? '#7d5f3d' : '#2d2b26', 1.2, 4, -13, 9, -24);
  } else line(c, dark, 1.4, 3, -7, 3, -3);
}

/** One soldier facing right. `frame` is one of `Pose`. */
function paintSoldier(c: Brush, arms: Arms, hue: number, man: Man, frame: number, pale: boolean) {
  if (frame === Pose.down) return paintFallen(c, arms, hue, man, pale);
  if (frame === Pose.yield || frame === Pose.cheer || frame === Pose.knees) return paintGivenUp(c, arms, hue, man, frame, pale);
  const own = colours(hue);
  const { light } = own;
  // A slate coat with the colour only as a sash, so two armies in like colours are not one crowd.
  const coat = pale ? SLATE : own.coat;
  const dark = pale ? SLATE_DARK : own.dark;
  const aim = frame === Pose.aim;
  const stride = frame === 1 ? 1 : 0;
  rect(c, '#1c1a1450', -3, -1, 8, 2);
  const legs = arms === 'drone' ? '#59646c' : arms === 'motor' || arms === 'rifle' ? '#45443a' : arms === 'powder' ? (pale ? SLATE_DARK : '#e6e0cc') : '#6b4a32';
  rect(c, legs, -2 - stride, -4, 2, 4);
  rect(c, legs, 1 + stride, -4, 2, 3);
  rect(c, '#2e241c', -2 - stride, -1, 2, 1);
  rect(c, '#2e241c', 1 + stride, 0, 2, 1);
  // The body, in their colour.
  rect(c, coat, -2, -10, 6, 6);
  rect(c, dark, -2, -10, 2, 6);
  rect(c, SKIN, -1, -13, 4, 3);
  if (pale) rect(c, own.coat, -2, -7, 6, 2);
  if (arms === 'powder') {
    if (!pale) {
      line(c, '#f2eedd', 1, -1, -10, 3, -5);
      line(c, '#f2eedd', 1, 3, -10, -1, -5);
    }
    // A tall cap with a plate and a plume.
    rect(c, '#26211d', -1, -17, 4, 4);
    rect(c, '#e8c566', 1, -15, 2, 1);
    rect(c, light, 0, -19, 2, 2);
  } else if (arms === 'rifle' || arms === 'motor') {
    rect(c, arms === 'rifle' ? '#7b7558' : '#59603f', -2, -15, 6, 2);
    rect(c, arms === 'rifle' ? '#8d8664' : '#6a724b', -1, -16, 4, 1);
    rect(c, '#6e684a', -3, -9, 2, 4);
    rect(c, light, 2, -9, 2, 2);
  } else if (arms === 'drone') {
    rect(c, pale ? SLATE : '#dfe6ea', -2, -10, 6, 3);
    rect(c, coat, -1, -7, 4, 3);
    rect(c, pale ? SLATE_DARK : '#e8eef0', -2, -16, 6, 4);
    rect(c, '#6ff2ff', 1, -14, 3, 1);
  } else {
    rect(c, arms === 'bronze' ? '#d3a44f' : '#aeb4b6', -2, -15, 5, 3);
    rect(c, arms === 'bronze' ? '#f0c978' : '#d6dadb', -1, -16, 3, 1);
    rect(c, coat, -1, -17, 2, 1);
    rect(c, '#8a6a44', -2, -5, 6, 1);
  }
  if (man === 'bearer') {
    rect(c, '#5c4630', 4, -26, 1, 24);
    poly(c, coat, 5, -26, 15, -24, 13, -21, 15, -18, 5, -19);
    line(c, light, 1.4, 5, -23, 13, -21.5);
    rect(c, '#e8c566', 3.5, -28, 2, 2);
    return;
  }
  if (man === 'officer') {
    rect(c, '#e8c566', -2, -10, 6, 1);
    rect(c, light, -2, -18, 2, 3);
    if (arms === 'motor' || arms === 'rifle' || arms === 'drone') line(c, '#33302a', 1.4, 3, -9, 7, aim ? -13 : -8);
    else line(c, '#d9dde0', 1.4, 3, -9, 7, aim ? -17 : -6);
    return;
  }
  if (man === 'spear') {
    if (aim) line(c, '#7d5f3d', 1, -4, -12, 9, -9);
    else line(c, '#7d5f3d', 1, 4, -1, 4.5, -21);
    rect(c, '#dfe3e4', aim ? 8 : 4, aim ? -10 : -23, 2, 3);
    // The shield carries the colour as much as the coat does.
    oval(c, '#3a2c20', 2.5, -7.5, 3.4, 4.2);
    oval(c, light, 2.5, -7.5, 2.5, 3.3);
    rect(c, '#e8c566', 2, -8, 2, 2);
  } else if (man === 'archer') {
    c.strokeStyle = '#7a5632';
    c.lineWidth = 1.2;
    c.beginPath();
    c.ellipse(4, -10, 2.5, 6, 0, -Math.PI / 2, Math.PI / 2);
    c.stroke();
    line(c, '#e8e0c8', 0.6, 4, -16, aim ? 1 : 4, -10, 4, -4);
    rect(c, '#5c4630', -4, -12, 2, 6);
  } else if (arms === 'powder') {
    if (aim) {
      line(c, '#6a4a2c', 1.8, -1, -9, 9, -11);
      line(c, '#c9ced0', 1, 8, -11, 12, -11.5);
    } else {
      line(c, '#6a4a2c', 1.8, 3, -5, 6, -17);
      line(c, '#c9ced0', 1, 6, -17, 6.8, -21);
    }
  } else {
    const gun = arms === 'drone' ? '#aebbc2' : '#2d2b26';
    if (aim) line(c, gun, 1.6, 0, -10, 9, -11);
    else line(c, gun, 1.6, 0, -6, 6, -12);
    if (arms === 'drone') rect(c, '#6ff2ff', aim ? 8 : 5, aim ? -12 : -13, 1, 1);
  }
}

export function soldier(arms: Arms, hue: number, man: Man, frame: number, left: boolean, pale = false): Sprite {
  const h = Math.round(hue);
  return sprite(`man:${arms}:${h}:${man}:${frame}:${left}:${pale}`, 40, 36, 20, 31, (c) => {
    if (left) c.scale(-1, 1);
    paintSoldier(c, arms, h, man, frame, pale);
  });
}

function wheelAt(c: Brush, x: number, y: number, r: number) {
  oval(c, '#3a2a1c', x, y - r, r * 0.8, r);
  oval(c, '#a98a5c', x, y - r, r * 0.5, r * 0.66);
  oval(c, '#3a2a1c', x, y - r, 1, 1);
}

function paintEngine(c: Brush, kind: Unit['kind'], arms: Arms, hue: number, heading: number, frame: number) {
  const { coat, dark, light } = colours(hue);
  const at = lying(heading);
  const shadow = (l: number, b: number) => poly(c, '#1f1a1240', ...[at(-l, -b), at(l, -b), at(l, b), at(-l, b)].flat());
  if (kind === 'tank') {
    shadow(14, 9);
    for (const w of [-6.5, 6.5]) crate(c, at, -11, 11, w - 2, w + 2, 0, 4, '#2c2c28', '#1f1f1c', '#45453e');
    crate(c, at, -10, 10, -5, 5, 3, 8, '#6a6f47', '#565b39', '#808656');
    crate(c, at, -5, 4, -4, 4, 8, 13, '#737949', '#5b603b', '#8d935e');
    line(c, '#3a3d28', 2.2, ...at(3, 0, 11), ...at(17, 0, 11));
    crate(c, at, -9, -6, -3, 3, 8, 9.5, coat, dark, light);
    const [fx, fy] = at(-2, 0, 13);
    rect(c, '#2d2a22', fx, fy - 8, 1, 8);
    poly(c, coat, fx + 1, fy - 8, fx + 8, fy - 6, fx + 1, fy - 4);
  } else if (kind === 'walker') {
    shadow(9, 7);
    for (const [t, w] of [[-6, -5], [-6, 5], [6, -5], [6, 5]]) line(c, '#59646c', 2, ...at(t * 0.4, w * 0.4, 12), ...at(t, w, 6 + (frame && t * w > 0 ? 2 : 0)), ...at(t * 1.2, w * 1.2, 0));
    crate(c, at, -7, 7, -5, 5, 11, 17, '#dfe6ea', '#aebbc2', '#f4f8f9');
    crate(c, at, -4, 3, -5.4, 5.4, 12, 14, coat, dark, light);
    line(c, '#59646c', 2, ...at(5, 0, 15), ...at(14, 0, 15));
    const [x, y] = at(7, 0, 15);
    rect(c, '#6ff2ff', x - 1, y - 1, 3, 2);
  } else if (kind === 'cannon' || kind === 'fieldgun') {
    shadow(9, 6);
    const field = kind === 'fieldgun';
    const [bx, by] = at(-4, 0, 6), [mx, my] = at(field ? 15 : 10, 0, field ? 10 : 8);
    const near = at(0, 1)[1] >= 0 ? 1 : -1;
    wheelAt(c, ...at(0, -near * 5), 5);
    line(c, '#5c4630', 2, ...at(-11, 0, 1), ...at(-1, 0, 6));
    line(c, field ? '#4b5040' : '#33322e', field ? 3 : 4.2, bx, by, mx, my);
    line(c, field ? '#72785c' : '#6d6a60', 1, bx, by - 1.5, mx, my - 1.5);
    if (field) crate(c, at, 1, 2.5, -5.5, 5.5, 4, 12, '#6b714f', '#555a3e', '#848a62');
    wheelAt(c, ...at(0, near * 5), 5);
    crate(c, at, -3, -1, near * 5, near * 5.8, 4, 7, coat, dark, light);
  } else if (kind === 'catapult') {
    shadow(12, 8);
    for (const w of [-5, 5]) {
      crate(c, at, -10, 10, w - 1.2, w + 1.2, 2, 4.5, '#8a6a44', '#6a5034', '#a88a5e');
      wheelAt(c, ...at(-7, w * 1.2), 3);
      wheelAt(c, ...at(7, w * 1.2), 3);
      line(c, '#7a5a38', 2, ...at(2, w, 4), ...at(3, w * 0.4, 16));
    }
    line(c, '#5c4430', 2, ...at(3, -3, 15), ...at(3, 3, 15));
    // The arm: drawn back, or flung up as it looses.
    const [tx, ty] = at(frame ? 8 : -12, 0, frame ? 27 : 9);
    line(c, '#9a784c', 2.6, ...at(3, 0, 11), tx, ty);
    if (!frame) oval(c, '#6f6a60', tx, ty - 1, 2.6, 2.4);
    crate(c, at, 6, 9, -2.5, 2.5, 4, 7, coat, dark, light);
  } else if (kind === 'ram') {
    shadow(15, 8);
    for (const w of [-6, 6]) {
      wheelAt(c, ...at(-9, w), 3.4);
      wheelAt(c, ...at(8, w), 3.4);
    }
    line(c, '#5c4128', 4.4, ...at(-13, 0, 6), ...at(17, 0, 6));
    oval(c, '#8d9092', ...at(17, 0, 6), 3, 3);
    // A roof of hides over the men who swing it.
    for (const t of [-11, 11]) for (const w of [-6, 6]) line(c, '#7a5a38', 1.6, ...at(t, w, 3), ...at(t, w, 13));
    for (const w of [-6.5, 6.5]) poly(c, w * at(0, 1)[1] > 0 ? '#8c6c48' : '#6f5438', ...[at(-12, w, 12), at(12, w, 12), at(12, 0, 20), at(-12, 0, 20)].flat());
    line(c, coat, 2, ...at(-12, 0, 20), ...at(12, 0, 20));
  } else if (kind === 'tower') {
    shadow(12, 10);
    wheelAt(c, ...at(-8, 8), 3.5);
    wheelAt(c, ...at(8, 8), 3.5);
    crate(c, at, -8, 8, -7, 7, 3, 38, '#96744c', '#75583a', '#b0905f');
    for (const h of [13, 23]) line(c, '#5c4430', 1.2, ...at(-8, 7, h), ...at(8, 7, h), ...at(8, -7, h));
    crate(c, at, -9, 9, -8, 8, 38, 44, '#8a6a44', '#6a5034', '#a88a5e');
    crate(c, at, 8.5, 9.5, -5, 5, 24, 34, coat, dark, light);
    const [fx, fy] = at(0, 0, 44);
    rect(c, '#5c4630', fx, fy - 12, 1, 12);
    poly(c, coat, fx + 1, fy - 12, fx + 10, fy - 9, fx + 1, fy - 6);
  }
}

export function engine(kind: Unit['kind'], arms: Arms, hue: number, heading: number, frame: number): Sprite {
  const h = Math.round(hue);
  return sprite(`engine:${kind}:${arms}:${h}:${heading}:${frame}`, 64, 80, 32, 64, (c) => paintEngine(c, kind, arms, h, heading, frame));
}

/** Someone leaving, with what they could carry. */
export function refugee(style: Style, variant: number, frame: number, left: boolean, modern: boolean): Sprite {
  return sprite(`flee:${style.accent}:${style.second}:${variant}:${frame}:${left}:${modern}`, 28, 30, 14, 24, (c) => {
    if (left) c.scale(-1, 1);
    c.scale(0.8, 0.8);
    const child = variant % 7 === 0;
    paintFigure(c, variant, variant % 3 === 0 ? 'basket' : 'bag', 'walk', frame, child, variant % 2 === 0, modern, style);
    if (child) return;
    // A bundle on the back, tied up in whatever came to hand.
    const wrap = ['#c9a36a', '#a8603f', '#6f8a72', '#d8cbb0'][variant % 4];
    if (variant % 5 !== 1) {
      oval(c, '#4a382880', -5, -9, 4.6, 4.4);
      oval(c, wrap, -5, -10, 4, 3.8);
      line(c, '#5c4630', 0.8, -7, -13, -3, -8);
    }
  });
}

export function handcart(style: Style, heading: number, frame: number, load: number): Sprite {
  return sprite(`push:${style.accent}:${heading}:${frame}:${load}`, 60, 52, 30, 36, (c) => paintCart(c, { kind: 'handcart', beast: null, heading, frame }, load, style.accent));
}

/** A car leaving with the household's things roped to the roof. */
export function loadedCar(heading: number, paint: number): Sprite {
  return sprite(`car:${heading}:${paint}`, 48, 40, 24, 28, (c) => {
    const at = lying(heading);
    const body = ['#b9573f', '#47809a', '#d8b860', '#e6e2d2'][paint];
    poly(c, '#2a261c40', ...[at(-9, -5), at(9, -5), at(9, 5), at(-9, 5)].flat());
    crate(c, at, -8, 8, -4, 4, 2, 6, body, '#3c4246', body);
    crate(c, at, -5, 3, -3.6, 3.6, 6, 9, '#3d5a66', '#33505c', '#e8e2cc');
    crate(c, at, -4, 2, -2.6, 2.6, 9, 12, '#a0763f', '#80603a', '#c39a5c');
    crate(c, at, -2.5, 0.5, -1.6, 1.6, 12, 13.5, '#6f8a72', '#587060', '#8aa68e');
  });
}

/** A ruler there in person: mounted in a gold cloak under their own standard, or in an open car. */
export function chief(arms: Arms, hue: number, heading: number, frame: number): Sprite {
  const h = Math.round(hue);
  return sprite(`chief:${arms}:${h}:${heading}:${frame}`, 64, 80, 32, 60, (c) => {
    const { coat, dark, light } = colours(h);
    const at = lying(heading);
    const gold = '#f0c64a';
    const standard = (t: number, from: number) => {
      const [x, y] = at(t, 0, from);
      rect(c, '#e8c566', x - 0.5, y - 26, 1.6, 26);
      poly(c, gold, x + 1, y - 27, x + 15, y - 24, x + 11, y - 20, x + 15, y - 16, x + 1, y - 17);
      poly(c, coat, x + 1, y - 25, x + 11, y - 23, x + 8, y - 20, x + 11, y - 18, x + 1, y - 19);
      oval(c, gold, x, y - 28, 2, 2);
    };
    oval(c, '#f0c64a38', 0, 0, 15, 7);
    if (arms === 'motor' || arms === 'drone') {
      const body = arms === 'drone' ? ['#e8eef0', '#aebbc2', '#f4f8f9'] : ['#59603f', '#464c31', '#737a52'];
      for (const w of [-4.5, 4.5]) for (const t of [-6, 6]) wheelAt(c, ...at(t, w), 3);
      crate(c, at, -10, 10, -5, 5, 3, 8, body[0], body[1], body[2]);
      crate(c, at, 3, 6, -4.5, 4.5, 8, 10, '#3d5a66', '#33505c', '#7a9aa6');
      crate(c, at, -4, -1, -2, 2, 8, 16, gold, '#b8942e', '#ffe08a');
      const [x, y] = at(-2.5, 0, 18.5);
      rect(c, SKIN, x - 2, y - 2, 4, 4);
      rect(c, '#26211d', x - 2, y - 3, 4, 2);
      standard(-9, 8);
      return;
    }
    const horse = ['#e8e2d4', '#c4bcab', '#fbf7ec'];
    standard(-5, 12);
    const legs = (w: number) => {
      for (const [i, t] of [-6, 5].entries()) line(c, '#9a917f', 2, ...at(t, w, 8), ...at(t + ((i + frame) % 2 ? 2 : -1), w, 0));
    };
    const near = at(0, 1)[1] >= 0 ? 1 : -1;
    legs(-near * 2.5);
    crate(c, at, -8, 7, -3, 3, 7, 13, horse[0], horse[1], horse[2]);
    line(c, horse[0], 3.4, ...at(6, 0, 12), ...at(10, 0, 19));
    crate(c, at, 9, 14, -1.5, 1.5, 17, 20, horse[0], horse[1], horse[2]);
    line(c, '#8a7f6a', 1.6, ...at(-8, 0, 12), ...at(-12, 0, 5));
    crate(c, at, -4, 3, -3.4, 3.4, 12, 14, coat, dark, light);
    legs(near * 2.5);
    // The cloak, flowing back over the horse's quarters.
    poly(c, '#b8862a', ...at(0, 0, 24), ...at(-10, 3 * near, 13), ...at(-3, 4 * near, 14));
    poly(c, gold, ...at(1, 0, 24), ...at(-8, 0, 14), ...at(-1, 3 * near, 15));
    crate(c, at, -2, 2, -2, 2, 14, 23, coat, dark, light);
    const [x, y] = at(0, 0, 26);
    rect(c, SKIN, x - 2, y - 2, 4, 4);
    poly(c, gold, x - 3, y - 2, x - 3, y - 6, x - 1, y - 4, x, y - 7, x + 1, y - 4, x + 3, y - 6, x + 3, y - 2);
  });
}

export function fixture(f: Fixture, arms: Arms, hue: number): Sprite {
  const { coat, dark, light } = colours(hue);
  const h = Math.round(hue);
  const modern = arms === 'rifle' || arms === 'motor' || arms === 'drone';
  const variant = f.key % 4;
  switch (f.kind) {
    case 'tent':
      return sprite(`tent:${arms}:${h}:${variant}`, 48, 40, 24, 30, (c) => {
        const cloth = arms === 'drone' ? ['#dfe6ea', '#b4c0c8', '#f4f8f9'] : modern ? ['#8a8a62', '#6c6d4c', '#a3a374'] : ['#e6d9b8', '#b9a885', '#f6ecd0'];
        oval(c, '#241d1240', 3, 0, 18, 7);
        if (arms === 'drone') {
          oval(c, cloth[1], 0, -2, 13, 8);
          oval(c, cloth[0], -1, -4, 11, 8);
          rect(c, coat, -9, -3, 18, 2);
        } else if (variant === 3 && !modern) {
          // A captain's round pavilion in the state's colour.
          poly(c, dark, -13, -1, 13, -1, 10, -11, -10, -11);
          poly(c, coat, -13, -1, 2, 3, 2, -9, -10, -11);
          poly(c, light, -13, -11, 0, -24, 13, -11, 0, -8);
          poly(c, coat, 0, -24, 13, -11, 0, -8);
          rect(c, '#5c4630', 0, -30, 1, 7);
          poly(c, coat, 1, -30, 8, -28, 1, -26);
        } else {
          poly(c, cloth[0], -14, -3, -4, 4, 4, -14, -6, -20);
          poly(c, cloth[1], -4, 4, 15, -5, 4, -14);
          poly(c, cloth[2], -6, -20, 4, -14, 15, -5, 5, -12);
          poly(c, '#2c241a', -6, 2, -4, 4, 2, -2, -2, -7);
          line(c, coat, 2.2, -6, -20, 4, -14);
        }
      });
    case 'barricade':
      return sprite(`barricade:${f.heading}:${variant}`, 44, 32, 22, 22, (c) => {
        const at = lying(f.heading);
        for (let t = -12; t <= 12; t += 6) {
          line(c, '#5c432a', 2, ...at(t - 2, -2, 0), ...at(t + 2, 3, 11));
          line(c, '#8a6a44', 2, ...at(t - 2, 3, 0), ...at(t + 2, -2, 11));
        }
        line(c, '#7a5a38', 3, ...at(-13, 0, 5), ...at(13, 0, 6));
        if (variant < 2) crate(c, at, -5 + variant * 4, 1 + variant * 4, -4, 2, 0, 6, '#8f6844', '#6f5034', '#b08c5e');
      });
    case 'sandbags':
      return sprite(`sandbags:${f.heading}:${variant}`, 44, 32, 22, 22, (c) => {
        const at = lying(f.heading);
        poly(c, '#241d1240', ...[at(-13, -2), at(13, -2), at(13, 5), at(-13, 5)].flat());
        for (let row = 0; row < 3; row++) {
          for (let t = -11 + row * 2; t <= 11 - row * 2; t += 5.5) {
            const [x, y] = at(t, 0, row * 3 + 1.5);
            oval(c, '#7f6f4a', x, y + 0.6, 3.6, 2.2);
            oval(c, row % 2 ? '#b6a374' : '#c6b384', x, y, 3.2, 1.8);
          }
        }
      });
    case 'ladder':
      return sprite('ladder', 28, 36, 14, 28, (c) => {
        for (const x of [-3, 3]) line(c, '#8a6a44', 1.4, x - 4, 2, x + 3, -22);
        for (let i = 1; i < 7; i++) line(c, '#a88a5e', 1, -7 + i, 2 - i * 3.4, -1 + i, 2 - i * 3.4);
      });
    case 'wagon':
      return sprite(`wagon:${h}:${f.heading}:${variant}`, 60, 52, 30, 36, (c) => {
        const at = lying(f.heading);
        const near = at(0, 1)[1] >= 0 ? 1 : -1;
        wheelAt(c, ...at(-6, -near * 5), 4);
        wheelAt(c, ...at(6, -near * 5), 4);
        crate(c, at, -10, 10, -4.5, 4.5, 4, 8, '#96734b', '#7a5b3c', '#b8955f');
        crate(c, at, -8, 6, -4, 4, 8, 14, '#d8cbb0', '#b3a488', '#efe5cc');
        crate(c, at, -3, 0, -4.2, 4.2, 8, 14.5, coat, dark, light);
        wheelAt(c, ...at(-6, near * 5), 4);
        wheelAt(c, ...at(6, near * 5), 4);
      });
    case 'rubble':
      return sprite(`rubble:${variant}`, 40, 28, 20, 18, (c) => {
        oval(c, '#3a342a50', 0, 0, 16, 7);
        for (let i = 0; i < 16; i++) {
          const x = ((i * 37 + variant * 11) % 27) - 13, y = ((i * 17 + variant * 5) % 11) - 6 - (Math.abs(x) < 6 ? 3 : 0);
          rect(c, i % 3 === 0 ? '#c3bba8' : i % 3 === 1 ? '#8f897a' : '#a89f8b', x, y, 3 + (i % 3), 2 + (i % 2));
        }
        line(c, '#4a3524', 1.6, -9, 1, 7, -9);
      });
    case 'campfire':
      return sprite('campfire', 20, 14, 10, 9, (c) => {
        oval(c, '#241d12a0', 0, 0, 7, 3.4);
        line(c, '#5c4128', 2, -5, -1, 4, 2);
        line(c, '#6d4e30', 2, 5, -1, -4, 2);
      });
    case 'flotsam':
      return sprite(`flotsam:${variant}`, 56, 28, 28, 14, (c) => {
        c.globalAlpha = 0.7;
        oval(c, '#bcd8d4', 0, 0, 18, 7);
        oval(c, '#4a7078', 0, 0.5, 15, 5.6);
        c.globalAlpha = 1;
        for (let i = 0; i < 9; i++) {
          const x = ((i * 31 + variant * 13) % 36) - 18, y = ((i * 19 + variant * 7) % 13) - 6;
          line(c, i % 3 ? '#6b4d33' : '#8a653f', 1.6, x, y, x + 5 - (i % 3) * 3, y + (i % 2 ? 2 : -2));
        }
        oval(c, '#7a5632', 6 - variant * 3, 2, 2.4, 1.8);
      });
    case 'whiteflag':
    case 'banner':
      return sprite('pole', 6, 40, 3, 36, (c) => {
        oval(c, '#241d1240', 1, 0, 3, 1.4);
        rect(c, '#5c4630', -0.5, -32, 1.6, 32);
        rect(c, '#e8c566', -1, -34, 2.6, 2.6);
      });
  }
}
