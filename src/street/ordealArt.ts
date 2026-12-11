/**
 * A sickness or famine as it is seen: shut and marked doors, covered or bare stalls, brown crops,
 * the sick and the dead being moved, new graves, the queue and the people on the roads. Where each
 * of them is comes from `ordeal.ts`; this only paints. It goes over the town as a veil, so the town
 * underneath is the same one as ever.
 */
import { mix, roll } from '../shared/rng.ts';
import { paintFigure, SCALE } from './art.ts';
import { octant } from './battle.ts';
import type { Walker } from './day.ts';
import { type Brush, line, oval, poly, rect, windows } from './draw.ts';
import { shackPlan, tentPitch, walls } from './houses.ts';
import { crate, lying, paintCart } from './movingArt.ts';
import type { Ordeal, Raised, Sorrow } from './ordeal.ts';
import type { Ground, Prop } from './place.ts';
import { bucket, type Veil } from './renderer.ts';
import { handcart, loadedCar, sprite, type Sprite } from './warSprites.ts';

const MASK = '#f4f6f2';
const SHROUD = '#e9e3d4';
const BLACK = '#2d2a2e';

/** A person of the town at the size of those in its streets, facing the way they go. */
function figure(c: Brush, ground: Ground, variant: number, mode: 'walk' | 'work' | 'rest', frame: number, tool: 'none' | 'pot' | 'basket' = 'none', mask = false) {
  c.save();
  c.scale(0.8, 0.8);
  paintFigure(c, variant, tool, mode, frame, tool !== 'none' && variant % 6 === 0, variant % 2 === 0, ground.modern, ground.style);
  if (mask) rect(c, MASK, 0, -11, 3, 2);
  c.restore();
}

/** Somebody dressed in one colour: a bearer in black, a nurse in white. */
function robed(c: Brush, x: number, y: number, coat: string, step: number, mask: boolean, hat = coat) {
  rect(c, '#26221f50', x - 3, y - 1, 6, 2);
  rect(c, '#221f22', x - 2 + step, y - 3, 1, 3);
  rect(c, '#221f22', x + 1 - step, y - 3, 1, 3);
  rect(c, coat, x - 2, y - 8, 5, 6);
  rect(c, '#c7a98a', x - 1, y - 11, 3, 3);
  rect(c, hat, x - 1, y - 12, 4, 2);
  rect(c, '#ffffff30', x - 2, y - 8, 1, 5);
  if (mask) rect(c, MASK, x - 1, y - 9, 3, 1);
}

function litterLine(c: Brush, at: ReturnType<typeof lying>, cloth: string, shade: string, head: boolean) {
  line(c, shade, 3.4, ...at(-5, 0, 5), ...at(5, 0, 5));
  line(c, cloth, 3, ...at(-5, 0, 6), ...at(5, 0, 6));
  if (head) {
    const [x, y] = at(5.6, 0, 6);
    rect(c, '#c7a98a', x - 1, y - 2, 3, 3);
  }
}

/** Two with one between them: on a litter, or under a cloth. */
function paintCarried(c: Brush, heading: number, frame: number, dead: boolean, mask: boolean, coat: string) {
  const at = lying(heading);
  const ahead = at(1, 0)[1] >= 0;
  const bearer = (t: number, step: number) => {
    const [x, y] = at(t, 0);
    robed(c, Math.round(x), Math.round(y), coat, step, mask);
  };
  bearer(ahead ? -7 : 7, frame);
  litterLine(c, at, dead ? SHROUD : '#c9b489', dead ? '#a79f8e' : '#7d6c4e', !dead);
  bearer(ahead ? 7 : -7, 1 - frame);
}

function paintHelped(c: Brush, ground: Ground, heading: number, frame: number, key: number, mask: boolean) {
  const at = lying(heading);
  const sides = [-1, 1].map((w) => at(0, w * 4)).sort((a, b) => a[1] - b[1]);
  const helper = ([x, y]: [number, number], variant: number) => {
    c.save();
    c.translate(Math.round(x), Math.round(y));
    figure(c, ground, variant, 'walk', frame, 'none', mask);
    c.restore();
  };
  helper(sides[0], key % 36);
  // The sick one between them sags, grey in a blanket.
  rect(c, '#26221f50', -3, -1, 6, 2);
  rect(c, '#4c514a', -2, -3, 2, 3);
  rect(c, '#8d8a80', -2, -7, 5, 5);
  rect(c, '#b9ae9a', 0, -9, 3, 3);
  helper(sides[1], (key >>> 4) % 36);
}

function paintDeadCart(c: Brush, heading: number, frame: number, coat: string) {
  paintCart(c, { kind: 'handcart', beast: null, heading, frame }, 0, coat);
  const at = lying(heading);
  crate(c, at, -2, 5, -2, 2, 8, 10.5, SHROUD, '#bdb5a2', '#f2ecdd');
  line(c, '#8f8878', 0.8, ...at(1, -2, 10.5), ...at(1, 2, 10.5));
}

function paintAmbulance(c: Brush, heading: number) {
  const at = lying(heading);
  poly(c, '#2a261c40', ...[at(-11, -5), at(11, -5), at(11, 5), at(-11, 5)].flat());
  crate(c, at, -10, 4, -4.2, 4.2, 2, 11, '#f1f3ee', '#cfd4cf', '#fafbf6');
  crate(c, at, 4, 10, -4, 4, 2, 7, '#f1f3ee', '#cfd4cf', '#fafbf6');
  crate(c, at, 4, 7, -3.6, 3.6, 7, 9.6, '#3d5a66', '#33505c', '#e4e8e2');
  for (const side of [-4.3, 4.3]) {
    line(c, '#c8382f', 1.6, ...at(-4.5, side, 6.5), ...at(-1, side, 6.5));
    line(c, '#c8382f', 1.6, ...at(-2.8, side, 4.6), ...at(-2.8, side, 8.6));
  }
  for (const t of [-7, 7]) {
    for (const side of [-4.2, 4.2]) {
      const [x, y] = at(t, side, 2);
      oval(c, '#24262a', x, y, 2, 2);
    }
  }
}

/** The picture of one of the figures, painted once for each way it can look. */
function picture(ground: Ground, s: Sorrow, medicine: boolean): Sprite {
  const style = ground.style;
  const variant = s.key % 36;
  const left = Math.cos((s.heading * Math.PI) / 4) - Math.sin((s.heading * Math.PI) / 4) < 0;
  const dress = `${style.accent}:${style.family}:${ground.modern}:${medicine}`;
  const kept = (id: string, paint: (c: Brush) => void) => sprite(`ordeal:${id}:${dress}`, 44, 40, 22, 28, paint);
  switch (s.kind) {
    case 'leaving':
      return kept(`leaving:${variant}:${s.frame}:${left}`, (c) => {
        if (left) c.scale(-1, 1);
        figure(c, ground, variant, 'walk', s.frame);
        // All they could carry, tied up in a cloth and taller than their shoulders.
        const wrap = ['#e2d3ac', '#c9a36a', '#d4b48a', '#efe6cc'][variant % 4];
        poly(c, '#3c2e20', -7.8, -7, -6.6, -11.4, -4.6, -13.6, -2.4, -11.6, -1, -8, -3, -5.4, -6.4, -5.2);
        poly(c, wrap, -6.8, -7.2, -5.8, -10.8, -4.4, -12.4, -3, -11, -2, -8.2, -3.4, -6.4, -6, -6.2);
        line(c, '#6d5336', 0.8, -5.8, -11, -3, -11, -4.8, -14);
      });
    case 'handcart':
      return handcart(style, s.heading, s.frame, s.key % 3);
    case 'car':
      return loadedCar(s.heading, s.key % 4);
    case 'queuing':
      return kept(`queue:${variant % 8}:${s.frame}:${left}`, (c) => {
        if (left) c.scale(-1, 1);
        // Drab and bowed, each with an empty bowl held out.
        robed(c, 0, 0, ['#7d6a52', '#8a7a66', '#6b6458', '#94805f'][variant % 4], s.frame, medicine && variant % 2 === 0, variant % 8 < 4 ? '#4a3c30' : '#b9ab8c');
        rect(c, '#3c2e20', 2, -7, 5, 3);
        rect(c, '#efe6cc', 3, -7, 3, 2);
      });
    case 'helped':
      return kept(`helped:${s.heading}:${s.frame}:${variant % 6}`, (c) => paintHelped(c, ground, s.heading, s.frame, variant * 7, medicine));
    case 'litter':
      return kept(`litter:${s.heading}:${s.frame}`, (c) => paintCarried(c, s.heading, s.frame, false, medicine, medicine ? '#e6ece8' : '#5a5046'));
    case 'bier':
      return kept(`bier:${s.heading}:${s.frame}`, (c) => paintCarried(c, s.heading, s.frame, true, medicine, medicine ? '#e6ece8' : BLACK));
    case 'deadcart':
      return kept(`deadcart:${s.heading}:${s.frame}`, (c) => paintDeadCart(c, s.heading, s.frame, BLACK));
    case 'ambulance':
      return kept(`van:${s.heading}`, (c) => paintAmbulance(c, s.heading));
    case 'lying':
      return kept(`lying:${variant % 4}`, (c) => {
        poly(c, '#7d6c4e', -8, 0, -1, -4, 8, 1, 1, 4);
        rect(c, ['#8d8a80', '#a8603f', '#6f7a72', '#9a8a6a'][variant % 4], -4, -2, 8, 4);
        rect(c, '#c7a98a', -7, -3, 3, 3);
      });
    case 'mourner':
      return kept(`mourner:${variant % 3}`, (c) => robed(c, 0, 0, ['#2d2a2e', '#3a3640', '#4a4038'][variant % 3], 0, medicine && variant % 2 === 0));
    case 'digger':
      return kept(`digger:${s.frame}`, (c) => {
        oval(c, '#6a4e34', 6, 1, 6, 3);
        robed(c, -2, 0, '#6b5a44', s.frame, medicine);
        line(c, '#7d5f3d', 1, -1, -7, 5, s.frame ? -6 : 0);
        rect(c, '#9aa0a2', 4, s.frame ? -8 : 0, 3, 3);
      });
    case 'nurse':
      return kept(`nurse:${variant % 2}`, (c) => {
        robed(c, 0, 0, '#eef2ee', 0, true, '#eef2ee');
        rect(c, '#c8382f', 0, -7, 1, 3);
        rect(c, '#c8382f', -1, -6, 3, 1);
      });
    case 'giving':
      return kept('giving', (c) => {
        robed(c, -3, -3, style.second, 0, medicine);
        // The table it is handed over from, and the last of the sacks.
        crate(c, lying(octant(0, 1)), -6, 6, -1, 4, 0, 4, '#9d7449', '#7e5c40', '#c3a16b');
        for (const [x, y] of [[-11, -2], [-8, 2], [-12, 3]]) {
          oval(c, '#7a6040', x, y, 3.4, 3.8);
          oval(c, '#cbb080', x, y - 0.6, 2.7, 3);
          rect(c, '#7a6040', x - 1, y - 4, 2, 1);
        }
      });
  }
}

function paintGrave(c: Brush, key: number, medicine: boolean) {
  // Fresh dark earth heaped over it, and a marker at its head.
  oval(c, '#4d3826', 1, 1, 5.4, 2.8);
  oval(c, '#7a5a3c', 0.6, 0.2, 4.4, 2);
  if (medicine && key % 3) {
    rect(c, '#b9bdb4', -5, -6, 3, 5);
    rect(c, '#dfe3da', -5, -7, 3, 2);
    if (key % 2) rect(c, key % 4 < 2 ? '#d8788a' : '#e8c566', 1, 0, 2, 2);
  } else {
    const wood = key % 2 ? '#d9c9a0' : '#c3ac7c';
    line(c, '#3a2c1e', 2.4, -3.5, -1, -3.5, -9);
    line(c, wood, 1.3, -3.5, -1, -3.5, -9);
    line(c, wood, 1.3, -6, -7.4, -1, -6);
  }
}

function paintTent(c: Brush) {
  c.scale(1.45, 1.45);
  top(c, '#2e2a1c30', 6, 2, 15, 15);
  poly(c, '#d8ded8', -12, -2, 0, -17, 12, -2, 2, 2);
  poly(c, '#f6f8f2', -12, -2, -1, -15, 2, 2);
  poly(c, '#5d6a70', -3, 0, 0, -8, 4, 1);
  line(c, '#c8382f', 2, -9, -6, -4, -6);
  line(c, '#c8382f', 2, -6.5, -8.5, -6.5, -3.5);
}

function top(c: Brush, color: string, x: number, y: number, w: number, d: number) {
  poly(c, color, x, y, x - w, y - w / 2, x - w + d, y - (w + d) / 2, x + d, y - d / 2);
}

function paintBones(c: Brush) {
  oval(c, '#5a44302c', 0, 0, 9, 4);
  line(c, '#ece5cf', 1.2, -7, 1, 5, -3);
  for (let i = 0; i < 4; i++) line(c, '#ece5cf', 0.9, -4 + i * 2.4, -i * 0.8, -3 + i * 2.4, -5 - i * 0.8 + (i % 3), -1 + i * 2.4, -3 - i * 0.8);
  oval(c, '#ece5cf', 7, -3.4, 2.6, 1.8);
  rect(c, '#4a3a28', 7, -4, 1, 1);
}

function raisedPicture(thing: Raised, medicine: boolean): Sprite {
  if (thing.kind === 'grave') return sprite(`ordeal:grave:${thing.key % 12}:${medicine}`, 20, 20, 10, 13, (c) => paintGrave(c, thing.key % 12, medicine));
  if (thing.kind === 'tent') return sprite('ordeal:tent', 44, 34, 20, 28, paintTent);
  return sprite('ordeal:bones', 24, 14, 11, 9, paintBones);
}

/**
 * What goes over a shut house: its shutters closed, the walls dimmed and the door boarded. A
 * sickness has it marked as well: a cross in red until medicine, then a taped notice.
 */
function paintShut(c: Brush, ground: Ground, p: Prop, sickness: boolean, medicine: boolean) {
  const style = ground.style;
  const mark = (x: number, y: number) => {
    if (!sickness) return;
    if (medicine) {
      rect(c, '#e8c832', x - 2.5, y - 2.5, 5, 5);
      rect(c, '#2d2a2e', x - 0.5, y - 1.5, 1, 2);
      rect(c, '#2d2a2e', x - 0.5, y + 1, 1, 1);
    } else {
      for (const [colour, wide] of [['#f0e2c480', 1.9], ['#c8281c', 1.3]] as const) {
        line(c, colour, wide, x, y - 3, x, y + 2.6);
        line(c, colour, wide, x - 2, y - 1.4, x + 2, y - 0.9);
      }
    }
  };
  const planks = (x: number, y: number) => {
    line(c, '#8a6a44', 1.1, x - 2.4, y - 3, x + 2.4, y + 1);
    line(c, '#8a6a44', 1.1, x - 2.4, y + 1, x + 2.4, y - 3);
  };
  const scale = SCALE[p.kind] ?? 1;
  c.scale(scale, scale);
  if (p.kind === 'tent') {
    const { size, turned } = tentPitch(p.key);
    c.scale(turned ? -size : size, size);
    poly(c, '#8d7150', -3.4, 0.4, 0, -9.4, 4.4, 1.4);
    mark(0.4, -5);
    if (!sickness) planks(0.4, -3);
    return;
  }
  if (p.kind === 'shack') {
    const { boxes, size, turned } = shackPlan(p.key);
    if (turned) c.scale(-1, 1);
    for (const [n, [x, y]] of boxes.entries()) {
      c.save();
      c.translate(x, y);
      c.scale(size, size);
      rect(c, '#2a211a', -4.8, -6.8, 3.2, 5);
      if (n) planks(-3.2, -4);
      else mark(-3.2, -4);
      c.restore();
    }
    return;
  }
  if (p.kind === 'apartment' || p.kind === 'office' || p.kind === 'tower') {
    const w = p.kind === 'tower' ? 13 : 13 + (p.key % 6), d = p.kind === 'tower' ? 13 : 12 + ((p.key >>> 5) % 6);
    c.translate((w - d) / 2, (w + d) / 4);
    // The shutters of the shops along the street come down.
    poly(c, '#767b7e', -1, -0.5, -w + 1, -w / 2 + 0.5, -w + 1, -w / 2 - 6.5, -1, -7.5);
    poly(c, '#5f6468', 1, -0.5, d - 1, -d / 2 + 0.5, d - 1, -d / 2 - 6.5, 1, -7.5);
    for (let y = 2; y < 7; y += 1.8) line(c, '#9aa0a2', 0.6, -w + 1, -w / 2 + 0.5 - y, -1, -0.5 - y);
    mark(-w * 0.45, -w * 0.22 - 4);
    return;
  }
  const at = walls(style, p);
  if (at.turned) c.scale(-1, 1);
  c.translate(at.x, at.y);
  const { w, d, h } = at;
  if (at.round) {
    const r = (w + d) / 4.4, x = (d - w) / 2, y = -(w + d) / 4;
    const high = p.kind === 'terrace' ? h : h + 1;
    for (let row = 0; row < high - 8; row += 6) for (let k = -1; k <= 1; k++) rect(c, '#7a5c3e', x + k * r * 0.55 - 1, y - high + 7 + row, 2, 3);
    rect(c, '#2a211a', x - 4, y + r * 0.5 - 6.5, 4.4, 6.8);
    mark(x - 1.8, y + r * 0.5 - 3);
    if (!sickness) planks(x - 1.8, y + r * 0.5 - 3);
    return;
  }
  poly(c, '#1a182436', 0, 0, -w, -w / 2, -w, -w / 2 - h, 0, -h);
  poly(c, '#1a18242a', 0, 0, d, -d / 2, d, -d / 2 - h, 0, -h);
  for (const { x, y, sign, wide, tall } of windows(w, d, h, at.form)) {
    poly(c, '#8a6844', x - sign * 0.3, y - 0.4, x + sign * (wide + 0.3), y - wide / 2 - 0.4, x + sign * (wide + 0.3), y - wide / 2 + tall + 0.4, x - sign * 0.3, y + tall + 0.4);
    line(c, '#4a3524', 0.6, x + (sign * wide) / 2, y - wide / 4, x + (sign * wide) / 2, y - wide / 4 + tall);
  }
  poly(c, '#2a211a', -2.8, -1.4, -6.4, -3.2, -6.4, -8.8, -2.8, -7);
  if (sickness) mark(-4.6, -5);
  else planks(-4.6, -4.4);
}

/** The picture to lay over a shut house, painted once for each shape of house. */
function shutPicture(ground: Ground, p: Prop, sickness: boolean, medicine: boolean): Sprite {
  const style = ground.style;
  let shape: string;
  if (p.kind === 'tent') shape = Object.values(tentPitch(p.key)).join(':');
  else if (p.kind === 'shack') {
    const plan = shackPlan(p.key);
    shape = `${plan.kind}:${plan.turned}`;
  }
  else if (p.kind === 'apartment' || p.kind === 'office' || p.kind === 'tower') shape = `${p.key % 6}:${(p.key >>> 5) % 6}`;
  else {
    const at = walls(style, p);
    shape = `${at.w}:${at.d}:${at.h}:${at.form}:${at.round}:${at.turned}:${at.y}`;
  }
  return sprite(`ordeal:shut:${p.kind}:${shape}:${sickness}:${medicine}`, 96, 100, 48, 76, (c) => paintShut(c, ground, p, sickness, medicine));
}

/** Over a market's two stalls: sacking tied down over them, or their tables bare. */
function paintStalls(c: Brush, sickness: boolean, share: number) {
  const scale = SCALE.market ?? 1;
  c.scale(scale, scale);
  for (let i = 0; i < 2; i++) {
    const x = i * 12 - 9, y = -i * 4;
    // The second stall holds out longer than the first.
    if (share < (i ? 0.62 : 0.3)) continue;
    if (sickness) {
      poly(c, '#8f8266', x - 9, y - 11, x - 2, y - 15, x + 10, y - 9, x + 9, y - 1, x + 1, y + 1, x - 8, y - 4);
      poly(c, '#a89a7a', x - 9, y - 11, x - 2, y - 15, x + 10, y - 9, x + 2, y - 5);
      line(c, '#5c4e38', 0.8, x - 6, y - 12.5, x + 6, y - 6.5, x + 6, y - 1);
    } else {
      // The awning hangs faded and torn over a bare table.
      poly(c, '#9c9078', x - 9, y - 13, x - 6, y - 14, x + 10, y - 12, x + 7, y - 11);
      for (let n = 0; n < 4; n++) poly(c, n % 2 ? '#b5aa92' : '#988c74', x - 9 + n * 3, y - 13 - n, x - 6 + n * 3, y - 14 - n, x + 1 + n * 3, y - 9 - n, x - 2 + n * 3, y - 8 - n);
      poly(c, '#6d5c48', x - 3, y - 12, x - 1, y - 12.6, x - 2, y - 9);
      poly(c, '#b3935f', x - 5, y - 6.5, x + 3, y - 6.5, x + 3, y - 2.5, x - 5, y - 2.5);
      line(c, '#6d5538', 0.7, x - 5, y - 4.6, x + 3, y - 4.6);
      // An empty basket, tipped over.
      oval(c, '#8a6a40', x + 6, y + 1, 2.4, 1.6);
      oval(c, '#4a382a', x + 6.8, y + 1, 1.2, 1);
    }
  }
}

/** A field or garden gone brown, with what little came up fallen over. */
function paintWithered(c: Brush, kind: Prop['kind'], key: number) {
  const field = kind === 'field';
  const a = field ? 20 : 13, b = field ? 24 : 16, low = field ? 4 : 0;
  if (field) c.scale(2, 2);
  top(c, '#a58a62', 0, low, a, b);
  for (let n = 1; n < a; n += 2.5) {
    line(c, '#7a6044', 0.9, -n, low - n / 2, b - n, low - (b + n) / 2);
    for (let j = 1; j < b; j += 2.7) {
      const r = roll(key, Math.round(n * 10), Math.round(j * 10));
      if (r < 0.55) continue;
      const x = j - n, y = low - (j + n) / 2;
      line(c, r < 0.8 ? '#c9b183' : '#8d744c', 0.7, x, y, x + (r < 0.8 ? 1.6 : -1.4), y - 1.4);
    }
  }
  // Cracks in the dry ground.
  for (let i = 0; i < 4; i++) {
    const u = roll(key, i, 3) * (a - 6) + 2, v = roll(key, i, 4) * (b - 6) + 2;
    const x = v - u, y = low - (u + v) / 2;
    line(c, '#5c4530', 0.6, x, y, x + 3, y - 0.5, x + 4, y - 2.4);
    line(c, '#5c4530', 0.6, x + 3, y - 0.5, x + 5.4, y + 0.6);
  }
}

interface Stamp {
  image: HTMLCanvasElement;
  x: number;
  y: number;
  alpha: number;
}

export class OrdealArt implements Veil {
  private t = 0;
  private followed: number | null = null;
  private readonly rows = new Map<number, Stamp[]>();
  private readonly shut = new Map<number, Ordeal['shut']>();
  private readonly raised = new Map<number, Raised[]>();
  private readonly stalls = new Map<number, Prop[]>();
  private readonly crops: Prop[];
  private readonly gardens = new Map<number, Prop[]>();

  constructor(readonly ordeal: Ordeal, readonly ground: Ground) {
    const file = <T>(map: Map<number, T[]>, depth: number, thing: T) => {
      const b = bucket(depth);
      const list = map.get(b);
      if (list) list.push(thing);
      else map.set(b, [thing]);
    };
    for (const s of ordeal.shut) file(this.shut, s.prop.u + s.prop.v, s);
    for (const r of ordeal.raised) file(this.raised, r.depth, r);
    for (const p of ground.props) {
      if (p.kind === 'market' && !p.broken && !p.drowned) file(this.stalls, p.u + p.v, p);
      else if (p.kind === 'garden' && ordeal.of.kind === 'famine') file(this.gardens, p.u + p.v, p);
    }
    this.crops = ordeal.of.kind === 'famine' ? ground.props.filter((p) => p.kind === 'field') : [];
  }

  /** Brings it to a second of its story. `followed` is the key of whoever must stay in sight. */
  at(t: number, followed: number | null) {
    this.t = t;
    this.followed = followed;
    this.rows.clear();
    for (const s of this.ordeal.figures(t)) {
      const { image, x, y } = picture(this.ground, s, this.ordeal.medicine);
      const b = bucket(s.depth + 0.4);
      let row = this.rows.get(b);
      if (!row) this.rows.set(b, (row = []));
      row.push({ image, x: Math.round(s.x) - x, y: Math.round(s.y) - y, alpha: s.alpha });
    }
  }

  beast(key: number): boolean {
    return this.ordeal.beast(key, this.t);
  }

  dark(p: Prop): boolean {
    return this.ordeal.shut.some((s) => s.prop === p && this.t >= s.at);
  }

  stir(): number {
    return 1 - this.ordeal.emptied(this.t) * 0.85;
  }

  crowd(walkers: Walker[]): Walker[] {
    return walkers.filter((w) => w.p.key === this.followed || !this.ordeal.keepsIn(w.p.key, this.t));
  }

  private parched(): number {
    return Math.max(0, Math.min(1, (this.t - 1) / 20));
  }

  under(c: Brush) {
    const ground = this.ground;
    const alpha = c.globalAlpha;
    if (this.ordeal.of.kind === 'famine') {
      const dry = this.parched() * (0.55 + 0.45 * this.ordeal.bad);
      // The green goes out of the country round about.
      const reach = (ground.radius + 8) * 24;
      const wash = c.createRadialGradient(0, 0, reach * 0.4, 0, 0, reach);
      wash.addColorStop(0, `rgba(176,134,70,${0.26 * dry})`);
      wash.addColorStop(1, 'rgba(176,134,70,0)');
      c.fillStyle = wash;
      c.save();
      c.scale(1, 0.55);
      c.beginPath();
      c.arc(0, 0, reach, 0, Math.PI * 2);
      c.fill();
      c.restore();
      c.globalAlpha = alpha * Math.min(1, dry * 1.15);
      for (const p of this.crops) {
        const s = sprite(`ordeal:withered:${p.key % 5}`, 100, 60, 44, 48, (b) => paintWithered(b, 'field', p.key % 5));
        const q = ground.project(p.u, p.v);
        c.drawImage(s.image, Math.round(q.x) - s.x, Math.round(q.y) - s.y);
      }
      c.globalAlpha = alpha;
    }
    // Bare trodden earth where the new graves are.
    const dug = this.ordeal.raised.filter((r) => r.kind === 'grave' && r.at <= this.t);
    for (const r of dug) oval(c, '#8d71508c', r.x, r.y + 1, 13, 7);
  }

  row(c: Brush, b: number) {
    const ground = this.ground;
    const alpha = c.globalAlpha;
    const sickness = this.ordeal.of.kind === 'plague';
    const painted = (p: Prop, paint: () => void) => {
      const q = ground.project(p.u, p.v);
      c.save();
      c.translate(Math.round(q.x), Math.round(q.y));
      paint();
      c.restore();
    };
    for (const p of this.gardens.get(b) ?? []) {
      c.globalAlpha = alpha * this.parched();
      painted(p, () => paintWithered(c, 'garden', p.key));
      c.globalAlpha = alpha;
    }
    for (const s of this.shut.get(b) ?? []) {
      if (this.t < s.at) continue;
      c.globalAlpha = alpha * Math.min(1, (this.t - s.at) / 1.2);
      const picture = shutPicture(ground, s.prop, sickness, this.ordeal.medicine);
      const q = ground.project(s.prop.u, s.prop.v);
      c.drawImage(picture.image, Math.round(q.x) - picture.x, Math.round(q.y) - picture.y);
      c.globalAlpha = alpha;
    }
    const stalls = this.stalls.get(b);
    if (stalls) {
      const gone = 1 - this.ordeal.trade(this.t);
      for (const p of stalls) painted(p, () => paintStalls(c, sickness, gone + (roll(p.key, 17) - 0.5) * 0.3));
    }
    for (const r of this.raised.get(b) ?? []) {
      if (this.t < r.at) continue;
      const s = raisedPicture(r, this.ordeal.medicine);
      c.globalAlpha = alpha * Math.min(1, (this.t - r.at) / 1.5);
      c.drawImage(s.image, Math.round(r.x) - s.x, Math.round(r.y) - s.y);
      c.globalAlpha = alpha;
    }
    for (const m of this.rows.get(b) ?? []) {
      c.globalAlpha = alpha * m.alpha;
      c.drawImage(m.image, m.x, m.y);
      c.globalAlpha = alpha;
    }
  }

  over(c: Brush) {
    const t = this.t, bad = this.ordeal.bad;
    const grim = this.ordeal.emptied(t);
    // A little of the colour goes out of the day.
    const reach = (this.ground.radius + 6) * 24;
    if (grim > 0.02) {
      const tint = this.ordeal.of.kind === 'plague' ? '112,122,112' : '168,134,84';
      const haze = c.createRadialGradient(0, 0, 0, 0, 0, reach);
      haze.addColorStop(0, `rgba(${tint},${0.17 * grim})`);
      haze.addColorStop(1, `rgba(${tint},0)`);
      c.fillStyle = haze;
      c.fillRect(-reach, -reach, reach * 2, reach * 2);
    }
    // Crows over where the dead are.
    if (bad < 0.25) return;
    const many = Math.round(9 * bad);
    for (const [i, [x, y]] of this.ordeal.burial.entries()) {
      if (i > 2 || t < 24) continue;
      for (let k = 0; k < many; k++) {
        const h = mix(this.ground.key, i, k, 19);
        const a = t * (0.5 + (h % 7) / 20) + h, r = 20 + (h % 34);
        const bx = x + Math.cos(a) * r, by = y - 46 - (h % 22) + Math.sin(a) * r * 0.4;
        const flap = Math.sin(t * 9 + k * 2) * 2.2;
        line(c, '#25232a', 1.3, bx - 4, by - flap, bx, by, bx + 4, by - flap);
      }
    }
  }
}
