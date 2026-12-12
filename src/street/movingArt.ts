/**
 * The pictures of what moves about a town (see `moving.ts`): each cart, boat and beast is painted once
 * for each way it can face and then stamped where it now is, between the rows of buildings so that
 * it passes behind them and in front of them.
 */
import { paintFigure } from './art.ts';
import { type Brush, line, poly, rect } from './draw.ts';
import type { Good } from '../shared/goods.ts';
import { freight, paintGood } from './goods.ts';
import { type Animal, type Boat, boats, type Chimney, chimneys, type Draught, heat, herds, type Rig, rigs, smoking } from './moving.ts';
import type { Ground, Weather } from './place.ts';
import type { Style } from './style.ts';
import { canvas } from './terrain.ts';

interface Sprite {
  image: HTMLCanvasElement;
  /** Where the spot it stands on lies in it. */
  x: number;
  y: number;
}

const kept = new Map<string, Sprite>();

function sprite(id: string, wide: number, high: number, x: number, y: number, paint: (c: Brush) => void): Sprite {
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

export type At = (t: number, w: number, h?: number) => [number, number];

/** Points of something lying along one of the eight ways: `t` forward, `w` across, `h` up. */
export function lying(heading: number): At {
  const a = (heading * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a);
  return (t, w, h = 0) => [t * (c - s) - w * (s + c), (t * (c + s) + w * (c - s)) / 2 - h];
}

const shape = (c: Brush, color: string, ...points: [number, number][]) => poly(c, color, ...points.flat());

/** A box lying along the way, its far faces painted first. */
export function crate(c: Brush, at: At, t0: number, t1: number, w0: number, w1: number, h0: number, h1: number, side: string, end: string, top: string) {
  const corners: [number, number][] = [[t0, w0], [t1, w0], [t1, w1], [t0, w1]];
  const faces = corners.map((a, i) => ({ a, b: corners[(i + 1) % 4], color: i % 2 ? end : side }));
  faces.sort((p, q) => at(p.a[0], p.a[1])[1] + at(p.b[0], p.b[1])[1] - (at(q.a[0], q.a[1])[1] + at(q.b[0], q.b[1])[1]));
  for (const { a, b, color } of faces) shape(c, color, at(a[0], a[1], h0), at(b[0], b[1], h0), at(b[0], b[1], h1), at(a[0], a[1], h1));
  shape(c, top, at(t0, w0, h1), at(t1, w0, h1), at(t1, w1, h1), at(t0, w1, h1));
}

const COATS: Record<Draught, { body: string; dark: string; mane: string }> = {
  horse: { body: '#8a5a36', dark: '#5f3d26', mane: '#33241a' },
  donkey: { body: '#948b7c', dark: '#6a6358', mane: '#4a453d' },
  cattle: { body: '#a9805c', dark: '#6f533c', mane: '#e8dcc2' },
  camel: { body: '#c99c60', dark: '#9a7344', mane: '#7a5832' },
};

/** A beast in the shafts or under a rider, standing at `from` along the way. */
function draughtBeast(c: Brush, at: At, from: number, beast: Draught, frame: number) {
  const coat = COATS[beast];
  const camel = beast === 'camel', ox = beast === 'cattle', small = beast === 'donkey';
  const legs = camel ? 8 : small ? 4 : 5;
  const long = small ? 7 : 9;
  const deep = ox ? 5 : camel ? 4 : small ? 3.5 : 4;
  const half = ox ? 2.6 : 1.9;
  const stride = frame ? 1.6 : -0.6;
  for (const [t, w, swing] of [[1.2, -half + 0.4, stride], [long - 1.2, -half + 0.4, -stride], [1.2, half - 0.4, -stride], [long - 1.2, half - 0.4, stride]]) {
    const [hx, hy] = at(from + t, w, legs + 1), [fx, fy] = at(from + t + swing * 0.8, w, 0);
    line(c, coat.dark, 1.6, hx, hy, fx, fy);
  }
  crate(c, at, from, from + long, -half, half, legs - 0.5, legs + deep, coat.body, coat.dark, coat.body);
  if (camel) crate(c, at, from + 2.5, from + 6, -1.4, 1.4, legs + deep, legs + deep + 3, coat.body, coat.dark, coat.body);
  if (ox) shape(c, coat.mane, at(from + 2, half, legs + 1), at(from + 5, half, legs + 1.5), at(from + 4, half, legs + 4));
  const rise = camel ? 6 : ox ? 0.5 : 3.5;
  shape(c, coat.body, at(from + long - 2, 0, legs + deep), at(from + long, 0, legs + deep - 2), at(from + long + 3, 0, legs + deep + rise - 1), at(from + long + 1, 0, legs + deep + rise + 1.5));
  crate(c, at, from + long + 1, from + long + 4.5, -1.3, 1.3, legs + deep + rise - 1, legs + deep + rise + 1.5, coat.body, coat.dark, coat.body);
  const [ex, ey] = at(from + long + 1.8, 0, legs + deep + rise + 1.5);
  if (ox) {
    for (const w of [-2.6, 2.6]) line(c, '#ece2c8', 1, ...at(from + long + 2, w * 0.4, legs + deep + rise + 1), ...at(from + long + 2.6, w, legs + deep + rise + 2.6));
  } else rect(c, coat.mane, ex - 0.5, ey - (small ? 3 : 1.5), 1.2, small ? 3 : 1.8);
  if (beast === 'horse') line(c, coat.mane, 1.4, ...at(from + long - 1.6, 0, legs + deep + 0.6), ...at(from + long + 1.2, 0, legs + deep + rise + 1.6));
  line(c, coat.mane, 1.2, ...at(from, 0, legs + deep - 0.5), ...at(from - 2, 0, legs - 0.5));
}

function person(c: Brush, at: At, t: number, w: number, h: number, coat: string, seated: boolean) {
  const [x, y] = at(t, w, h);
  if (!seated) {
    rect(c, '#4c4b40', x - 2, y - 4, 1.6, 4);
    rect(c, '#55564a', x + 0.6, y - 4, 1.6, 4);
  }
  const base = seated ? y : y - 4;
  rect(c, coat, x - 2, base - 5, 4.4, 5);
  rect(c, '#b98a62', x - 1.4, base - 8.6, 3.2, 3.4);
  rect(c, '#4e3f30', x - 1.6, base - 9.6, 3.6, 1.8);
}

function wheel(c: Brush, at: At, t: number, w: number, r: number, frame: number) {
  const rim = (size: number): [number, number][] => Array.from({ length: 10 }, (_, i) => at(t + Math.cos((i / 10) * Math.PI * 2) * size, w, r + Math.sin((i / 10) * Math.PI * 2) * size));
  shape(c, '#3d352b', ...rim(r));
  shape(c, '#8a6c46', ...rim(r - 1));
  const turn = frame ? 0.7 : 0;
  for (const a of [turn, turn + Math.PI / 2]) line(c, '#3d352b', 0.8, ...at(t - Math.cos(a) * (r - 0.6), w, r - Math.sin(a) * (r - 0.6)), ...at(t + Math.cos(a) * (r - 0.6), w, r + Math.sin(a) * (r - 0.6)));
}

const LOADS = ['#cdb063', '#b4906a', '#8f6844'];

export function paintCart(c: Brush, rig: Pick<Rig, 'kind' | 'beast' | 'heading' | 'frame'>, load: number, coat: string, cargo: Good | null = null) {
  const at = lying(rig.heading);
  const { kind, beast, frame } = rig;
  const near = at(0, 1)[1] >= 0 ? 1 : -1;
  const shadow = kind === 'cart' ? [-11, 14] : kind === 'rider' ? [-4, 9] : [-8, 7];
  shape(c, '#2f2a1c38', at(shadow[0], -4, 0), at(shadow[1], -3, 0), at(shadow[1], 3, 0), at(shadow[0], 4, 0));
  if (kind === 'rider') {
    draughtBeast(c, at, -5, 'horse', frame);
    person(c, at, -0.5, 0, 9.5, coat, true);
    line(c, '#4c4b40', 1.6, ...at(-0.5, near * 2.4, 9.5), ...at(0.4, near * 2.4, 5));
    return;
  }
  // Whatever is further from the viewer goes down first.
  const ahead = at(1, 0)[1] >= 0;
  if (kind === 'handcart') {
    const barrow = () => {
      wheel(c, at, 1, -near * 3.4, 2.8, frame);
      crate(c, at, -2.5, 5, -3, 3, 3, 6, '#96734b', '#7a5b3c', '#b8955f');
      if (cargo) paintGood(c, cargo, ...at(1, 0, 6));
      else crate(c, at, -1.5, 3.5, -2, 2, 6, 8.5, LOADS[load], '#7a6040', LOADS[load]);
      wheel(c, at, 1, near * 3.4, 2.8, frame);
    };
    const pusher = () => {
      person(c, at, -6, 0, 0, coat, false);
      line(c, '#6d5336', 1, ...at(-5, 1.4, 6), ...at(-2, 2, 5));
    };
    if (ahead) {
      pusher();
      barrow();
    } else {
      barrow();
      pusher();
    }
    return;
  }
  const wagon = () => {
    wheel(c, at, -6.5, -near * 4.4, 3.6, frame);
    crate(c, at, -11, -1.5, -3.6, 3.6, 3.6, 7, '#9a764c', '#7c5d3d', '#b99660');
    if (cargo) for (const t of [-9.4, -6.2]) paintGood(c, cargo, ...at(t, 0, 7));
    else crate(c, at, -10.2, -5, -2.8, 2.8, 7, 10, LOADS[load], '#8d7144', LOADS[(load + 1) % 3]);
    person(c, at, -3, 0, 7, coat, true);
    wheel(c, at, -6.5, near * 4.4, 3.6, frame);
  };
  const team = () => {
    for (const w of [-3, 3]) line(c, '#6d5336', 1, ...at(-2, w, 5), ...at(8, w * 0.8, 7));
    draughtBeast(c, at, 2, beast!, frame);
    line(c, '#463524', 0.8, ...at(-2, 0, 11), ...at(11, 0, 11));
  };
  if (ahead) {
    wagon();
    team();
  } else {
    team();
    wagon();
  }
}

// ---------------------------------------------------------------- boats

/** Half length, half beam and freeboard of each craft. */
const HULLS: Record<Boat['craft'], [number, number, number]> = { canoe: [8, 2.6, 2.4], launch: [9, 3.2, 3], sail: [12, 4.2, 3.6], ship: [17, 5.2, 5.4], steamer: [19, 5.2, 4.6], container: [24, 6.2, 4.6] };

export function hull(c: Brush, at: At, [l, b, d]: [number, number, number], side: string, deck: string, rim: string, belly: string) {
  const outline = (h: number, pinch: number): [number, number][] => [
    [-l, -b * 0.7 * pinch], [-l * 0.3, -b * pinch], [l * 0.45, -b * 0.8 * pinch], [l, 0], [l * 0.45, b * 0.8 * pinch], [-l * 0.3, b * pinch], [-l, b * 0.7 * pinch],
  ].map(([t, w]) => at(t, w, h));
  const low = outline(0, 0.65), high = outline(d, 1);
  shape(c, '#23434c55', ...outline(-1.5, 1.05));
  shape(c, belly, ...low);
  const faces = high.map((p, i) => ({ i, y: p[1] + high[(i + 1) % high.length][1] })).sort((p, q) => p.y - q.y);
  for (const { i } of faces) {
    const j = (i + 1) % high.length;
    shape(c, side, low[i], low[j], high[j], high[i]);
  }
  shape(c, deck, ...high);
  c.strokeStyle = rim;
  c.lineWidth = 0.9;
  c.beginPath();
  for (const [i, p] of high.entries()) i ? c.lineTo(...p) : c.moveTo(...p);
  c.closePath();
  c.stroke();
}

function mast(c: Brush, at: At, t: number, from: number, to: number, sails: [low: number, high: number, wide: number][], cloth: string) {
  line(c, '#5e4a36', 1.2, ...at(t, 0, from), ...at(t, 0, to));
  for (const [low, high, wide] of sails) {
    // The wind fills it forward, so that it has some breadth whichever way it is seen.
    shape(c, cloth, at(t + 0.5, -wide * 0.85, high), at(t + 0.5, wide * 0.85, high), at(t + 4, wide, (low + high) / 2), at(t + 2.5, wide * 0.9, low), at(t + 4.5, 0, low + 1), at(t + 2.5, -wide * 0.9, low), at(t + 4, -wide, (low + high) / 2));
    line(c, '#c9b183', 0.7, ...at(t + 2.5, 0, high - 0.5), ...at(t + 4, 0, low + 1.5));
    line(c, '#5e4a36', 1, ...at(t + 0.5, -wide, high), ...at(t + 0.5, wide, high));
  }
  const [x, y] = at(t, 0, to);
  poly(c, '#b04b3c', x, y - 3, x + 6, y - 1.5, x, y);
}

function paintBoat(c: Brush, craft: Boat['craft'], heading: number, frame: number) {
  const at = lying(heading), size = HULLS[craft];
  const [l, b, d] = size;
  if (craft === 'canoe') {
    hull(c, at, size, '#7d5e3d', '#a9865a', '#d6b682', '#5c452e');
    shape(c, '#5c452e', at(-5, -1.3, d), at(4, -1.3, d), at(4, 1.3, d), at(-5, 1.3, d));
    for (const [i, t] of [-3.5, 2.5].entries()) {
      person(c, at, t, 0, d - 1, i ? '#a4553f' : '#4f7b82', true);
      const w = (i + frame) % 2 ? b + 3.5 : -b - 3.5;
      line(c, '#c9a56d', 1, ...at(t, 0, d + 4), ...at(t + (frame ? -3 : 2), w, 0));
    }
    return;
  }
  if (craft === 'launch') {
    hull(c, at, size, '#e8e4d6', '#c9c3b2', '#fffaf0', '#8c3f36');
    crate(c, at, -4, 2.5, -2, 2, d, d + 3.6, '#f4f1e6', '#d4cfc0', '#4d6d7a');
    return;
  }
  if (craft === 'sail') {
    hull(c, at, size, '#8a653f', '#b28d5a', '#dcbb84', '#5c442d');
    person(c, at, -8, 0, d - 1, '#4f7b82', true);
    mast(c, at, 0, d, d + 22, [[d + 6, d + 19, 8]], '#efe0b2');
    return;
  }
  if (craft === 'ship') {
    hull(c, at, size, '#74533a', '#b18d5c', '#d9b57c', '#4b3727');
    crate(c, at, -l + 1, -l + 8, -b * 0.65, b * 0.65, d, d + 4.5, '#85603f', '#6b4d33', '#b18d5c');
    for (const t of [-1, 1]) line(c, '#e2c68e', 0.8, ...at(-l * 0.9, t * b * 0.72, d * 0.5), ...at(l * 0.6, t * b * 0.74, d * 0.5));
    // Masts from the far one to the near one.
    const masts: [number, number][] = [[-7, 27], [7, 31]];
    if (at(1, 0)[1] < 0) masts.reverse();
    for (const [t, tall] of masts) mast(c, at, t, d, d + tall, [[d + 6, d + 17, 8], [d + 19, d + tall - 2, 6]], '#f5ead0');
    line(c, '#5e4a36', 1, ...at(l - 1, 0, d), ...at(l + 7, 0, d + 5));
    return;
  }
  if (craft === 'steamer') {
    hull(c, at, size, '#3f464b', '#b5a283', '#e3d3ac', '#8f3c31');
    crate(c, at, -10, 7, -b * 0.7, b * 0.7, d, d + 5, '#e8e0c8', '#c9c0a6', '#f4eedc');
    for (let t = -8; t < 6; t += 3.5) {
      const [x, y] = at(t, at(0, 1)[1] >= 0 ? b * 0.7 : -b * 0.7, d + 2.5);
      rect(c, '#4d6d7a', x, y - 1, 1.6, 2);
    }
    crate(c, at, -2.5, 1.5, -2, 2, d + 5, d + 14, '#35383c', '#26282c', '#4a4d52');
    crate(c, at, -2.7, 1.7, -2.2, 2.2, d + 10.5, d + 12.5, '#b34b38', '#933d2e', '#b34b38');
    line(c, '#5e4a36', 1, ...at(11, 0, d), ...at(11, 0, d + 17));
    return;
  }
  hull(c, at, size, '#34546a', '#8e8a82', '#c6c2b4', '#8f3c31');
  const paint = ['#c25a3e', '#3f7f8c', '#d3a444', '#6d8a52', '#8f5a76', '#d9d3bd'];
  const rows: [number, number][] = [];
  for (let t = -9; t < 17; t += 6.4) for (const w of [-3, 3]) rows.push([t, w]);
  rows.sort((p, q) => at(p[0], p[1])[1] - at(q[0], q[1])[1]);
  for (const [i, [t, w]] of rows.entries()) {
    const high = 1 + ((i * 5) % 3 > 0 ? 1 : 0);
    for (let k = 0; k < high; k++) {
      const color = paint[(i * 7 + k * 3) % paint.length];
      crate(c, at, t, t + 6, w - 2.8, w + 2.8, d + k * 3.8, d + k * 3.8 + 3.6, color, '#5d5045', color);
    }
  }
  crate(c, at, -22, -14, -b * 0.7, b * 0.7, d, d + 13, '#ece8da', '#cbc6b6', '#9fb2b8');
  crate(c, at, -20.5, -17.5, -1.6, 1.6, d + 13, d + 18, '#b34b38', '#933d2e', '#4a4d52');
}

// ---------------------------------------------------------------- beasts at graze

const BUILD: Record<Animal['kind'], { long: number; deep: number; legs: number; neck: number; body: string; dark: string; head: string }> = {
  sheep: { long: 8, deep: 5, legs: 2, neck: 1, body: '#ece4cc', dark: '#c9bea0', head: '#5c4e40' },
  cattle: { long: 11, deep: 6, legs: 3, neck: 1, body: '#8f6544', dark: '#6b4a31', head: '#7a5539' },
  horse: { long: 9, deep: 4.5, legs: 5, neck: 4, body: '#7f5231', dark: '#553620', head: '#7f5231' },
  donkey: { long: 8, deep: 4, legs: 4, neck: 3, body: '#948b7c', dark: '#6a6358', head: '#948b7c' },
  camel: { long: 10, deep: 5, legs: 6, neck: 7, body: '#c99c60', dark: '#9a7344', head: '#c99c60' },
  llama: { long: 7, deep: 4, legs: 4, neck: 6, body: '#dccaa6', dark: '#a9946f', head: '#dccaa6' },
  pig: { long: 8, deep: 4, legs: 2, neck: 0, body: '#d39f8a', dark: '#ae7a68', head: '#d39f8a' },
  chicken: { long: 3, deep: 3, legs: 1, neck: 1, body: '#efe8d8', dark: '#c9bfa8', head: '#efe8d8' },
};

function paintBeast(c: Brush, kind: Animal['kind'], pose: Animal['pose'], frame: number, coat: number) {
  const b = { ...BUILD[kind] };
  if (kind === 'chicken' && coat) b.body = b.head = '#b4663c';
  if (kind === 'cattle' && coat) {
    b.body = b.head = '#3f3833';
    b.dark = '#2b2622';
  }
  const legs = pose === 'lie' ? 0 : b.legs;
  const x = -b.long / 2, y = -legs - b.deep;
  rect(c, '#33301f33', x, -1, b.long + 1, 2);
  if (legs) {
    const swing = pose === 'walk' && frame ? 1 : 0;
    for (const [at, move] of [[0.5, -swing], [2, swing], [b.long - 3, swing], [b.long - 1.5, -swing]]) rect(c, b.dark, x + at + move, -legs - 1, 1.2, legs + 1);
  }
  rect(c, b.body, x, y, b.long, b.deep);
  rect(c, b.dark, x, y + b.deep - 1, b.long, 1);
  if (kind === 'sheep') for (let i = 0; i < b.long; i += 2) rect(c, b.body, x + i, y - 1, 1.4, 1.4);
  if (kind === 'camel') {
    rect(c, b.body, x + 2.5, y - 3, 4, 3);
    rect(c, b.body, x + 3.5, y - 4, 2, 1);
  }
  if (kind === 'cattle' && !coat) {
    rect(c, '#e8dcc4', x + 2, y + 1, 3, 3);
    rect(c, '#e8dcc4', x + 7, y, 2, 2);
  }
  const front = x + b.long - 1;
  const down = pose === 'graze' && (kind !== 'chicken' || frame === 0);
  // A head is up when its owner looks about, and down in the grass when it feeds.
  const hx = down ? front + 2 : front + (b.neck > 2 ? 2 : 1);
  const hy = down ? -3 : y - b.neck + 1;
  if (b.neck > 1) line(c, b.head, kind === 'camel' ? 2 : 2.4, front, y + 1.5, hx + 1, hy + 1.5);
  const size = kind === 'cattle' ? 4 : kind === 'chicken' ? 2 : 3;
  rect(c, b.head, hx, hy, size, size - (kind === 'chicken' ? 0 : 0.5));
  if (kind === 'cattle') {
    rect(c, '#ece2c8', hx, hy - 1, 1, 1);
    rect(c, '#ece2c8', hx + 3, hy - 1, 1, 1);
  } else if (kind === 'chicken') {
    rect(c, '#c4402f', hx, hy - 1, 1, 1);
    rect(c, '#e2a53a', hx + 2, hy + 1, 1, 1);
  } else if (kind === 'pig') rect(c, '#b4796a', hx + 3, hy + 1, 1, 1.5);
  else rect(c, b.dark, hx, hy - (kind === 'donkey' || kind === 'llama' ? 2.5 : 1), 1, kind === 'donkey' || kind === 'llama' ? 2.5 : 1);
  if (kind === 'horse') line(c, '#3a281a', 1.2, front, y, hx + 0.5, hy);
  line(c, b.dark, 1, x, y + 1, x - 1.6, y + (kind === 'horse' || kind === 'donkey' ? 5 : 3));
}

// ---------------------------------------------------------------- smoke

const SMOKE = { wood: '190,186,180', coal: '116,106,98', kiln: '164,146,128', works: '96,88,86', clean: '204,202,198', steam: '240,240,236' };

/** A lumpy blocky puff, stamped at whatever size and strength is wanted. */
export function puff(rgb: string): HTMLCanvasElement {
  return sprite('puff:' + rgb, 12, 12, 0, 0, (c) => {
    c.fillStyle = `rgb(${rgb})`;
    for (const [x, y, w, h] of [[3, 1, 5, 10], [1, 3, 10, 5], [2, 2, 8, 8], [0, 5, 3, 4], [8, 2, 3, 3], [6, 8, 4, 3]]) c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.fillRect(3, 2, 4, 2);
    c.fillRect(2, 4, 3, 2);
    c.fillStyle = 'rgba(40,34,30,0.16)';
    c.fillRect(5, 8, 5, 2);
    c.fillRect(8, 6, 2, 2);
  }).image;
}

/** What of a town can be seen, in art pixels, and screen pixels to one of them. */
interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  z: number;
}

interface Placed {
  bucket: number;
  image: HTMLCanvasElement;
  x: number;
  y: number;
  alpha: number;
  boat?: Boat;
}

export class Movers {
  private list: Placed[] = [];
  private next = 0;
  private flues: Chimney[] | null = null;
  /** How many carts, boats and beasts the last frame drew, for tests and measuring. */
  readonly drawn = { rigs: 0, boats: 0, beasts: 0 };

  /** Finds where everything is and puts it in the order it is to be drawn. */
  gather(ground: Ground, weather: Weather, minute: number, seen: View, bucket: (depth: number) => number, time: number, spared?: (key: number) => boolean) {
    const list: Placed[] = [];
    this.list = list;
    this.next = 0;
    this.drawn.rigs = this.drawn.boats = this.drawn.beasts = 0;
    // From too far off they are less than a dot.
    if (seen.z < 0.16) return;
    const inView = (x: number, y: number, margin: number) => x > seen.x0 - margin && x < seen.x1 + margin && y > seen.y0 - margin && y < seen.y1 + margin;
    for (const boat of boats(ground, weather, minute)) {
      if (!inView(boat.x, boat.y, 60)) continue;
      const frame = boat.craft === 'canoe' ? boat.frame : 0;
      const s = sprite(`boat:${boat.craft}:${boat.heading}:${frame}`, 100, 90, 50, 62, (c) => paintBoat(c, boat.craft, boat.heading, frame));
      const bob = Math.round(Math.sin(time * 2.1 + (boat.key % 7)) * 0.8);
      list.push({ bucket: bucket(boat.depth), image: s.image, x: Math.round(boat.x) - s.x, y: Math.round(boat.y) - s.y + bob, alpha: boat.alpha, boat });
      this.drawn.boats++;
    }
    if (seen.z >= 0.3) {
      for (const rig of rigs(ground, weather, minute)) {
        if (!inView(rig.x, rig.y, 30)) continue;
        const load = rig.key % 3;
        const coat = [ground.style.accent, ground.style.second, ground.style.roof.front][rig.key % 3];
        const cargo = rig.kind === 'rider' ? null : freight(ground.place, rig.key);
        const s = sprite(`rig:${rig.kind}:${rig.beast}:${rig.heading}:${rig.frame}:${cargo ?? load}:${coat}`, 60, 52, 30, 36, (c) => paintCart(c, rig, load, coat, cargo));
        list.push({ bucket: bucket(rig.depth + 0.4), image: s.image, x: Math.round(rig.x) - s.x, y: Math.round(rig.y) - s.y, alpha: 1 });
        this.drawn.rigs++;
      }
      for (const beast of herds(ground, weather, minute)) {
        if (!inView(beast.x, beast.y, 20) || (spared && !spared(beast.key))) continue;
        const coat = beast.key % 3 === 0 ? 1 : 0;
        const s = sprite(`beast:${beast.kind}:${beast.left}:${beast.pose}:${beast.frame}:${coat}`, 28, 26, 14, 21, (c) => {
          if (beast.left) c.scale(-1, 1);
          paintBeast(c, beast.kind, beast.pose, beast.frame, coat);
        });
        // After the row it stands in, so that the ground of its pen is under it.
        const row = bucket(beast.depth);
        list.push({ bucket: row, image: s.image, x: Math.round(beast.x) - s.x, y: Math.round(beast.y) - s.y, alpha: 1 });
        if (beast.herder) list.push({ bucket: row, ...place(herder(ground.style, beast.key, beast.left), beast.x - (beast.left ? -9 : 9), beast.y + 2) });
        this.drawn.beasts++;
      }
    }
    list.sort((a, b) => a.bucket - b.bucket || a.y + a.image.height - (b.y + b.image.height));
  }

  /** Draws what stands in one row. Rows must be asked for in order. */
  draw(c: Brush, bucket: number, time: number) {
    const alpha = c.globalAlpha;
    while (this.next < this.list.length && this.list[this.next].bucket <= bucket) {
      const m = this.list[this.next++];
      if (m.boat) wake(c, m.boat, time);
      c.globalAlpha = alpha * m.alpha;
      c.drawImage(m.image, m.x, m.y);
      if (m.boat?.craft === 'steamer' || m.boat?.craft === 'container') funnel(c, m.boat, time, alpha * m.alpha);
      c.globalAlpha = alpha;
    }
  }

  /** The smoke of the town, over its roofs. */
  smoke(c: Brush, ground: Ground, weather: Weather, minute: number, time: number, seen: View, calm: boolean) {
    if (seen.z < 0.3 || ground.radius <= 0 || ground.place.population <= 0) return;
    this.flues ??= chimneys(ground);
    const now = heat(ground, weather, calm ? 720 : minute);
    const wind = (weather.day % 5) - 2 || 1.5;
    const coal = ground.industrial && ground.place.has.electricity < 0.5;
    const alpha = c.globalAlpha;
    const images = {
      hearth: puff(coal ? SMOKE.coal : SMOKE.wood),
      fire: puff(SMOKE.wood),
      kiln: puff(SMOKE.kiln),
      forge: puff(SMOKE.kiln),
      works: puff(ground.place.has.electricity > 0.5 ? SMOKE.clean : SMOKE.works),
    };
    for (const f of this.flues) {
      if (f.x < seen.x0 - 30 || f.x > seen.x1 + 30 || f.y < seen.y0 - 4 || f.y > seen.y1 + 70) continue;
      const thick = smoking(f, ground, now);
      if (thick <= 0.03) continue;
      const heavy = f.kind === 'works';
      const puffs = heavy ? 12 : 7;
      const image = images[f.kind];
      for (let i = 0; i < puffs; i++) {
        // Close enough upon one another to hang together as one column, thinning as it goes.
        const a = (time * (heavy ? 0.13 : 0.2) + i / puffs + (f.key % 97) / 97) % 1;
        const size = (heavy ? 7 : 3.4) + a * (heavy ? 18 : 8);
        c.globalAlpha = alpha * Math.min(1, thick * 1.2) * 0.92 * (1 - a * a) * Math.min(1, a * 10 + 0.6);
        const stray = Math.sin(i * 2.4 + f.key) * (0.5 + a * 3);
        c.drawImage(image, f.x + wind * a * a * (heavy ? 12 : 6) + stray - size / 2, f.y - a * (heavy ? 56 : 24) - size / 2, size, size * 0.88);
      }
    }
    c.globalAlpha = alpha;
  }
}

function place(s: Sprite, x: number, y: number) {
  return { image: s.image, x: Math.round(x) - s.x, y: Math.round(y) - s.y, alpha: 1 };
}

const herder = (style: Style, key: number, left: boolean) =>
  sprite(`herder:${style.accent}:${style.second}:${key % 6}:${left}`, 20, 22, 9, 18, (c) => {
    if (left) c.scale(-1, 1);
    paintFigure(c, key % 36, 'staff', 'rest', 0, false, key % 2 === 0, false, style);
  });

/** The water a boat leaves behind it. */
function wake(c: Brush, boat: Boat, time: number) {
  const at = lying(boat.heading);
  const [l, b] = HULLS[boat.craft];
  const alpha = c.globalAlpha;
  const strong = boat.craft === 'launch' || boat.craft === 'container' || boat.craft === 'steamer';
  const count = strong ? 6 : 4;
  c.fillStyle = '#e4f2ee';
  for (let i = 0; i < count; i++) {
    const f = (i + ((time * (strong ? 2.2 : 1.2)) % 1)) / count;
    c.globalAlpha = alpha * boat.alpha * (1 - f) * (strong ? 0.85 : 0.65);
    for (const side of [-1, 1]) {
      const [x, y] = at(-l * 0.8 - f * (strong ? 30 : 18), side * (b * 0.5 + f * 8));
      c.fillRect(Math.round(boat.x + x), Math.round(boat.y + y), 3 + f * 3, 1.2);
    }
    const [x, y] = at(-l - f * 14, 0);
    if (strong) c.fillRect(Math.round(boat.x + x) - 2, Math.round(boat.y + y), 4, 1.2);
  }
  c.globalAlpha = alpha;
}

function funnel(c: Brush, boat: Boat, time: number, alpha: number) {
  const at = lying(boat.heading);
  const container = boat.craft === 'container';
  const [x, y] = at(container ? -19 : -0.5, 0, HULLS[boat.craft][2] + (container ? 18 : 14));
  const image = puff(container ? SMOKE.clean : SMOKE.works);
  for (let i = 0; i < 7; i++) {
    const a = (time * 0.35 + i / 7) % 1;
    const [bx, by] = at(-a * (container ? 20 : 30), 0);
    const size = 3 + a * (container ? 5 : 11);
    c.globalAlpha = alpha * (1 - a) * (container ? 0.4 : 0.75);
    c.drawImage(image, boat.x + x + bx - size / 2, boat.y + y + by - a * 16 - size / 2, size, size * 0.85);
  }
  c.globalAlpha = alpha;
}

/** A steam engine's plume, left along the line behind it. */
export function plume(c: Brush, head: { x: number; y: number }, tail: { x: number; y: number }, time: number) {
  const image = puff(SMOKE.steam);
  const alpha = c.globalAlpha;
  for (let i = 0; i < 8; i++) {
    const a = (time * 0.9 + i / 8) % 1;
    const size = 4 + a * 13;
    c.globalAlpha = alpha * (1 - a) * 0.8;
    c.drawImage(image, head.x + (tail.x - head.x) * a * 2.4 - size / 2, head.y - 14 - a * 20 + (tail.y - head.y) * a * 2.4 - size / 2, size, size * 0.85);
  }
  c.globalAlpha = alpha;
}
