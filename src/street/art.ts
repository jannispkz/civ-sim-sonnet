import { Biome } from '../shared/earth.ts';
import { mix, roll } from '../shared/rng.ts';
import type { Ground, Prop, Weather } from './place.ts';
import type { Work } from './work.ts';

export type Brush = CanvasRenderingContext2D;
export function poly(c: Brush, color: string, ...points: number[]) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fill();
}
function line(c: Brush, color: string, width: number, ...points: number[]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.stroke();
}
function rect(c: Brush, col: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}
function top(c: Brush, color: string, x: number, y: number, w: number, d: number) {
  poly(c, color, x, y, x - w, y - w / 2, x - w + d, y - (w + d) / 2, x + d, y - d / 2);
}
function block(c: Brush, x: number, y: number, w: number, d: number, h: number, front: string, side: string, roof: string) {
  poly(c, front, x, y, x - w, y - w / 2, x - w, y - w / 2 - h, x, y - h);
  poly(c, side, x, y, x + d, y - d / 2, x + d, y - d / 2 - h, x, y - h);
  top(c, roof, x, y - h, w, d);
}
function gable(c: Brush, w: number, d: number, h: number, rise: number, color: string, shadow: string, ridge: string) {
  const x = 0, y = -h + 1;
  poly(c, shadow, x - w - 2, y - w / 2, x - w + d + 1, y - (w + d) / 2, x - w / 2 + d + 1, y - (w / 2 + d) / 2 - rise, x - w / 2, y - w / 4 - rise);
  poly(c, color, x + 1, y + 1, x + d + 2, y - d / 2, x - w / 2 + d, y - (w / 2 + d) / 2 - rise, x - w / 2, y - w / 4 - rise);
  poly(c, ridge, x - w - 1, y - w / 2, x, y, x - w / 2, y - w / 4 - rise);
  line(c, shadow, 1, x - w / 2, y - w / 4 - rise, x + d - w / 2, y - d / 2 - w / 4 - rise);
  for (let i = 3; i < d; i += 4) line(c, shadow, 0.65, i, y - i / 2, i - w / 2, y - i / 2 - w / 4 - rise);
}
const brights = ['#b65542', '#356a74', '#d59e46', '#8e5e75', '#54745b', '#d9ca90'];
function openings(c: Brush, w: number, d: number, h: number, color: string, trim: string, modern: boolean) {
  for (let row = 0; row < h - 4; row += modern ? 5 : 7) {
    for (let i = 3; i < w - 1; i += modern ? 4 : 6) {
      const y = -i / 2 - h + 2 + row;
      poly(c, color, -i, y, -i - 2.4, y - 1.2, -i - 2.4, y + 1.5, -i, y + 2.7);
      if (!modern) rect(c, trim, -i - 3, y + 1.4, 3.8, 1);
    }
    for (let i = 3; i < d - 1; i += modern ? 4 : 6) {
      const y = -i / 2 - h + 2 + row;
      poly(c, color, i, y, i + 2.3, y - 1.15, i + 2.3, y + 1.6, i, y + 2.8);
    }
  }
  poly(c, '#534d40', -3, -1.5, -6, -3, -6, -8, -3, -6.5);
}
function tree(c: Brush, g: Ground, p: Prop, weather: Weather) {
  const tall = 9 + p.key % 12;
  const winter = weather.season === 'Winter' && weather.temperature < 7;
  const autumn = weather.season === 'Autumn' && weather.temperature < 21;
  const conifer = g.biome === Biome.Taiga || g.biome === Biome.Alpine || (p.key % 7 === 0 && g.biome === Biome.Forest);
  const palm = (g.biome === Biome.Desert || g.biome === Biome.Jungle) && p.key % 4 !== 0;
  top(c, '#48513b45', 5, 1, 7, 10);
  rect(c, '#655740', -0.8, -tall * 0.62, 2, tall * 0.62);
  if (palm) {
    for (let i = 0; i < 8; i++) {
      const angle = i * 0.785 + p.variant;
      const ex = Math.cos(angle) * 9, ey = Math.sin(angle) * 3;
      poly(c, i % 2 ? '#56734b' : '#758451', 0, -tall * 0.63, ex * .65, -tall * .83 + ey, ex, -tall * .51 + ey, ex * .55, -tall * .67 + ey);
    }
  } else if (conifer) {
    for (let i = 0; i < 3; i++) {
      const r = 6 - i * 1.35, y = -3 - i * tall * 0.19;
      poly(c, '#3f6255', -r, y, 0, y - tall * 0.53, r, y - 1, 2, y + 2);
      poly(c, winter ? '#bac5ad' : '#72906b', -r, y, 0, y - tall * .53, -1, y - 2);
    }
  } else if (winter && p.key % 3 !== 0) {
    line(c, '#796d59', 1, 0, -5, -4, -12, -6, -14);
    line(c, '#796d59', 1, 0, -5, 4, -10, 5, -15);
  } else {
    const shade = autumn ? ['#976841', '#a17d45'] : ['#516e48', '#5c794d'];
    const light = autumn ? ['#c59550', '#be794b'] : ['#819855', '#8ea262'];
    const r = 4 + tall / 5, y = -tall * .69;
    poly(c, shade[p.key % 2], -r, y, -r + 2, y - 5, 0, y - 8, r - 2, y - 5, r + 1, y + 1, 3, y + 5, -4, y + 4);
    poly(c, light[p.key % 2], -r, y, -r + 2, y - 5, 0, y - 8, r - 2, y - 5, 2, y - 2, 0, y + 1, -5, y + 2);
    rect(c, autumn ? '#d8a465' : '#a3af6a', -3, y - 5, 3, 1);
  }
}
function smallBoat(c: Brush, p: Prop) {
  const sail = p.kind === 'ship', steam = p.kind === 'steamer' || p.kind === 'container';
  const size = .84 + p.variant * .27;
  c.scale(size, size);
  const w = steam ? 36 : sail ? 29 : 16;
  poly(c, '#477e85', -w * .7, -2, -w * .22, 5, w * .8, -6, w * .6, -11);
  poly(c, '#565248', -w * .82, -3, -w * .53, 1, -w * .22, 2, w * .56, -8, w * .89, -13, w * .72, -6, w * .44, -2, -w * .28, 6, -w * .65, 4);
  poly(c, steam ? '#ba9b69' : '#b98c56', -w * .82, -3, -w * .53, 1, -w * .22, 2, w * .56, -8, w * .89, -13, w * .36, -12, -w * .47, -7);
  line(c, '#dfba80', 1, -w * .78, -3, -w * .51, 0, -w * .22, 1, w * .54, -9, w * .84, -12);
  for (let i = 0; i < 6; i++) line(c, '#8e7351', .7, -w * .53 + i * w * .18, -5 - i * 1.1, -w * .33 + i * w * .18, -1 - i * 1.5);
  for (let i = 0; i < 3; i++) rect(c, '#b6b380', -w * .25 + i * w * .23, 2 - i * 2.7, 1, 1);
  if (sail) {
    for (let i = 0; i < 2; i++) {
      const x = -7 + i * 14, y = -4 - i * 5;
      line(c, '#68533e', 1, x, y, x, y - 22);
      poly(c, i ? '#e1c891' : '#f4e3b1', x - 6, y - 19, x + 7, y - 21, x + 5, y - 10, x - 5, y - 8, x - 3, y - 14);
      line(c, '#c1a982', .65, x - 3, y - 18, x - 2, y - 14, x - 3, y - 10);
      line(c, '#846f55', .7, x, y - 21, x + 11, y - 1);
      line(c, '#776e55', .65, x, y - 19, x - 8, y + 1);
      line(c, '#68533e', .9, x - 7, y - 19, x + 8, y - 21);
      poly(c, '#985747', x, y - 23, x + 6, y - 22, x, y - 20);
    }
  } else if (steam) {
    block(c, -9, -3, 6, 9, 6, '#dbd3ad', '#b5b39a', '#f0dab2');
    if (p.kind === 'container') {
      for (let i = 0; i < 3; i++) block(c, i * 5, -3 - i * 2.5, 5, 4, 4, brights[i], i % 2 ? '#655748' : '#845c43', '#bdac80');
    } else {
      block(c, 0, -7, 4, 4, 10, '#9b795a', '#715c4e', '#403e38');
      line(c, '#e1d9bf', 1, -13, -4, 18, -16);
    }
  } else line(c, '#e1bb7e', 1, -8, -5, 8, 2);
}
function enclosure(c: Brush, w: number, d: number) {
  for (let k = 0; k < 2; k++) {
    line(c, '#8e7754', 1, -w, -w / 2 - 2 - k * 2, 0, -2 - k * 2, d, -d / 2 - 2 - k * 2);
  }
  for (let i = 0; i <= w; i += 5) rect(c, '#786348', -i, -i / 2 - 5, 1, 5);
  for (let i = 0; i <= d; i += 5) rect(c, '#786348', i, -i / 2 - 5, 1, 5);
}
export function paintProp(c: Brush, g: Ground, p: Prop, weather: Weather) {
  const k = p.kind, key = p.key, accent = brights[key % brights.length];
  const w = 14 + key % 7, d = 12 + (key >>> 5) % 6;
  if (k === 'grave') {
    top(c, '#998969', 1, 1, 3, 6);
    block(c, -1, -2, 2, 2.4, g.radius > 5 ? 3.7 : 1.9, '#a6a18b', '#838574', '#bdb8a0');
    return;
  }
  if (k === 'yard') {
    top(c, g.modern ? '#b4b2a1' : '#c3ac82', 0, 0, 39, 39);
    if (!g.modern) {
      for (let i = 0; i < 42; i++) {
        const a = roll(key, i, 1) * 37, b = roll(key, i, 2) * 37;
        rect(c, i % 3 ? '#ae9b744d' : '#e3cf9d80', b - a, -(a + b) / 2, 1.4, 1);
      }
    }
    return;
  }
  if (k === 'garden') {
    top(c, '#918659', 0, 0, 13, 16);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 5; j++) {
        const x = j * 2.7 - i * 2.3, y = -(j * 2.7 + i * 2.3) / 2;
        rect(c, '#647948', x, y - 1, 2.4, 2.4);
        rect(c, '#a4a65f', x, y - 2, 1.7, 1);
      }
    }
    enclosure(c, 13, 16);
    return;
  }
  if (k === 'laundry') {
    line(c, '#836f52', 1, -10, 0, -10, -9, 10, -16, 10, -7);
    for (let i = 0; i < 5; i++) {
      const x = -9 + i * 3.5;
      poly(c, i % 2 ? '#e7d9ad' : brights[(i + key) % 6], x, -10 - i * 1.1, x + 2.7, -11 - i * 1.1, x + 2.5, -7 - i * 1.1, x, -6 - i * 1.1);
    }
    return;
  }
  if (k === 'lamp') {
    rect(c, '#636d60', 0, -15, 1, 15);
    rect(c, '#637060', -2, -15, 3, 1);
    rect(c, '#dcd5ac', -3, -14, 2, 2);
    return;
  }
  if (k === 'cart') {
    block(c, 0, 0, 7, 10, 3, '#96764f', '#7d6044', '#c1a06b');
    for (let i = 0; i < 2; i++) {
      c.fillStyle = '#504f42';
      c.beginPath();
      c.arc(-4 + i * 10, -i * 4 + 1, 2, 0, 7);
      c.fill();
    }
    line(c, '#8b704d', 1, 7, -4, 14, -7);
    return;
  }
  if (k === 'store') {
    for (let i = 0; i < 4; i++) {
      const x = i % 2 * 5 - Math.floor(i / 2) * 4, y = -i % 2 * 2 - Math.floor(i / 2) * 2;
      block(c, x, y, 4.7, 4.5, 4 + (i === 1 ? 3 : 0), '#b89463', '#96774e', '#c7aa76');
    }
    for (let i = 0; i < 3; i++) {
      rect(c, '#967355', 10 + i * 2, -2 - i * 1.4, 3, 5);
      rect(c, '#bba176', 10 + i * 2, -2 - i * 1.4, 3, 1);
    }
    return;
  }
  if (k === 'well') {
    block(c, 0, 0, 7, 7, 3, '#c7b99b', '#a39379', '#ddcfa9');
    top(c, '#5b746b', 0, -3.3, 4, 4);
    rect(c, '#827453', -5, -14, 1.3, 11);
    rect(c, '#827453', 5, -14, 1.3, 11);
    gable(c, 8, 7, 13, 4, '#ae805e', '#8d7053', '#c5a17b');
    return;
  }
  if (k === 'field') c.scale(2.0, 2.0);
  else if (['temple', 'hall', 'palace', 'market', 'factory', 'station', 'hospital'].includes(k)) c.scale(1.65, 1.65);
  else if (['apartment', 'tower', 'office', 'school', 'terrace', 'adobe', 'cottage', 'hut', 'kiln', 'dock', 'tent', 'pen', 'wall', 'gate'].includes(k)) {
    c.scale(1.45, 1.45);
  } else if (k === 'tree') c.scale(1.28, 1.28);
  else if (k === 'ship' || k === 'container' || k === 'steamer') c.scale(1.24, 1.24);
  if (k === 'tree') {
    tree(c, g, p, weather);
    return;
  }
  if (k === 'rock') {
    block(c, 0, 0, 3 + key % 4, 4, 2, '#848675', '#767969', '#a1a392');
    return;
  }
  if (k === 'boat' || k === 'ship' || k === 'steamer' || k === 'container') {
    smallBoat(c, p);
    return;
  }
  if (k === 'dock') {
    block(c, 7, 4, 20, 10, 2, '#846c4d', '#735d46', '#b19467');
    for (let i = 0; i < 20; i += 2) line(c, '#93794f', 0.7, 7 - i, 2 - i / 2, 17 - i, -3 - i / 2);
    for (let i = 0; i < 3; i++) block(c, i * 3 - 5, -3 - i, 3, 3, 3, '#a7804d', '#80643f', '#c6a674');
    return;
  }
  if (k === 'field') {
    const a = 20, b = 24;
    const green = weather.season === 'Spring' || p.label === 'rice' || p.label === 'yam';
    const stubble = weather.season === 'Winter' && weather.temperature < 8;
    top(c, green ? '#939449' : '#b89853', 0, 4, a, b);
    for (let n = 1; n < a; n += 2.5) {
      line(c, '#8e7547', 1, -n, 4 - n / 2, b - n, 4 - (b + n) / 2);
      for (let j = 1; j < b; j += 2.7) {
        const x = j - n, y = 4 - (j + n) / 2;
        rect(c, stubble ? '#ac995e' : green ? '#6c873f' : '#d5b55b', x, y - 2, 1.4, stubble ? 1 : 3.4);
        if (!stubble) rect(c, green ? '#aab563' : '#e5c779', x - 1, y - 2, 1.7, 1);
      }
    }
    if (p.label === 'rice') line(c, '#94b6a2', 1, 0, 4, b, 4 - b / 2);
    return;
  }
  if (k === 'pen') {
    top(c, '#aa9c65', 0, 0, 18, 18);
    for (let i = 0; i < 5; i++) {
      const x = (roll(key, i, 1) - .5) * 16, y = -3 - roll(key, i, 2) * 10;
      const beast = g.place.keeps[i % g.place.keeps.length] ?? 'sheep';
      const coat = beast === 'sheep' ? '#e6dcc0' : beast === 'pig' ? '#c79982' : beast === 'chicken' ? '#bb8056' : '#94734e';
      rect(c, '#6a5b44', x, y, 1, 3);
      rect(c, '#6a5b44', x + 3, y, 1, 3);
      rect(c, coat, x - 1, y - 2, 6, 4);
      rect(c, '#695947', x + 4, y - 3, 2, 2);
      if (beast === 'camel' || beast === 'llama') rect(c, coat, x + 4, y - 6, 2, 5);
    }
    enclosure(c, 18, 18);
    return;
  }
  if (k === 'fire') {
    for (let i = 0; i < 9; i++) rect(c, '#827664', Math.cos(i * .7) * 4, Math.sin(i * .7) * 2, 2, 2);
    poly(c, '#c46c37', -3, 0, -1, -5, 1, -2, 3, -7, 3, 0);
    rect(c, '#f1bb61', 0, -3, 2, 3);
    return;
  }
  if (k === 'mine') {
    poly(c, '#8d8a72', -14, 0, -10, -10, -1, -15, 13, -4, 8, 0);
    block(c, 1, 0, 7, 4, 7, '#514f45', '#67624e', '#927657');
    return;
  }
  top(c, '#55513a35', 6, 2, w + 2, d + 4);
  if (k === 'tent') {
    poly(c, '#b78d61', -12, -2, 0, -19, 12, -2, 2, 2);
    poly(c, '#d7b780', -12, -2, -1, -17, 2, 2);
    poly(c, '#655340', -3, 0, 0, -9, 4, 1);
    line(c, '#6d5f49', 1, -1, -16, 1, -22);
    line(c, '#a57154', 1, -6, -8, -1, -11, 6, -6);
    rect(c, '#937650', 11, -1, 4, 2);
    return;
  }
  if (k === 'hut') {
    block(c, 0, 0, w * .7, d * .75, 7, '#be9c68', '#92774e', '#b59359');
    poly(c, '#c5a35b', -w * .85, -11, 0, -23, d, -11, 0, -5);
    poly(c, '#a88a4e', 0, -23, d, -11, 0, -5);
    for (let i = 0; i < 5; i++) line(c, '#dbb873', .7, 0, -22, -12 + i * 3, -11 + i);
    rect(c, '#65533d', -5, -6, 3, 5);
    return;
  }
  if (k === 'shrine') {
    block(c, 0, 0, 8, 7, 2, '#a49579', '#897b69', '#c6b896');
    block(c, 0, -2, 3, 3, 10, '#a39175', '#857665', '#c3ae87');
    line(c, accent, 1, -7, -13, 7, -12);
    for (let i = -5; i < 7; i += 3) rect(c, brights[(i + 7) % 6], i, -13, 2, 3);
    return;
  }
  if (k === 'kiln') {
    block(c, -1, 0, 13, 10, 6, '#b77f57', '#966844', '#cf9565');
    poly(c, '#cc8e61', -14, -12, -10, -17, -3, -18, 4, -13, 7, -10, -1, -6);
    rect(c, '#654633', -6, -6, 4, 4);
    rect(c, '#db9a4f', -5, -4, 2, 1);
    for (let i = 0; i < 6; i++) {
      const x = 8 + i % 3 * 3, y = -1 - Math.floor(i / 3) * 3;
      rect(c, '#ac674a', x, y, 3, 3);
      rect(c, '#7f523e', x + 1, y - 1, 2, 1);
    }
    return;
  }
  if (k === 'market') {
    for (let i = 0; i < 2; i++) {
      const x = i * 12 - 9, y = -i * 4;
      block(c, x, y, 7, 8, 3, '#9d7449', '#7e5c40', '#c3a16b');
      for (const a of [-7, 6]) rect(c, '#766347', x + a, y - 12, 1, 10);
      for (let n = 0; n < 4; n++) {
        poly(c, n % 2 ? '#e2cb92' : accent, x - 9 + n * 3, y - 13 - n, x - 6 + n * 3, y - 14 - n, x + 1 + n * 3, y - 9 - n, x - 2 + n * 3, y - 8 - n);
      }
      for (let a = 0; a < 3; a++) rect(c, ['#c9974e', '#a8613e', '#87914f'][a], x - 4 + a * 2, y - 5, 2, 2);
    }
    return;
  }
  if (k === 'wall' || k === 'gate') {
    const high = k === 'gate' ? 15 : 9;
    block(c, 0, 0, 5, 29, high, '#bdb19a', '#9d917b', '#d1c5a8');
    for (let i = 0; i < 29; i += 5) block(c, i, -i / 2 - high, 4, 2, 3, '#c5b99d', '#978d79', '#d4c8ae');
    if (k === 'gate') poly(c, '#615c4c', 5, -3, 5, -10, 10, -16, 15, -14, 15, -8);
    return;
  }
  if (k === 'ruin') {
    block(c, 0, 0, w, d, 3, '#a28b72', '#8b7864', '#baaa85');
    block(c, -8, -5, 5, 4, 6, '#ac9476', '#8c7968', '#c0ab8e');
    return;
  }
  const stone = ['#d3bf99', '#c8b188', '#d8c6a6'][key % 3];
  const shadow = ['#aa9474', '#a68d70', '#ac9b82'][key % 3];
  if (k === 'temple' || k === 'palace' || k === 'hall') {
    block(c, 0, 0, 21, 21, 3, stone, shadow, '#e1d3b1');
    block(c, 0, -3, 17, 17, 9, stone, shadow, '#e1d3b1');
    if (k === 'temple' && g.place.faith?.kind === 'temple') {
      block(c, 0, -12, 12, 12, 5, '#c8a47f', '#ae8f70', '#dec39a');
      block(c, 0, -17, 7, 7, 6, stone, shadow, '#e9d8b8');
      rect(c, accent, -2, -23, 3, 5);
    } else {
      for (let i = 2; i < 16; i += 4) block(c, -i, -4 - i / 2, 1.4, 1.4, 9, '#e9d9b6', '#b7a68c', '#e4d3b0');
      gable(c, 19, 18, 14, k === 'temple' ? 12 : 6, '#ad7f5a', '#88654e', '#dfc8a0');
      if (k === 'palace' || g.place.faith?.kind === 'prophetic') {
        block(c, 4, -19, 4, 5, 11, stone, shadow, '#cc9e65');
        poly(c, accent, 4, -34, 11, -32, 4, -30);
      }
    }
    return;
  }
  const contemporary = ['apartment', 'tower', 'office', 'hospital', 'station', 'factory', 'school'].includes(k);
  if (contemporary) {
    const h = k === 'tower' ? 42 + key % 15 : k === 'office' ? 23 + key % 9 : k === 'apartment' ? 14 + key % 14 : k === 'hospital' ? 19 : 12;
    const brick = k === 'factory' || (g.industrial && !g.modern);
    const front = brick ? '#b57e64' : ['#c8bd9d', '#c9baa6', '#c9c5ad', '#bebba3'][key % 4];
    const side = brick ? '#916955' : '#9e9d8d';
    block(c, 0, 0, w, d, h, front, side, brick ? '#887c69' : '#a8b1a2');
    openings(c, w, d, h, k === 'office' ? '#658c94' : brick ? '#635e51' : '#657c7a', stone, true);
    block(c, 0, -h, w + 1, d + 1, 1.4, stone, shadow, brick ? '#a49b85' : '#c6c7ad');
    if (k === 'factory') {
      for (let i = 0; i < 3; i++) block(c, -8 + i * 5, -h - 4 - i * 2, 4, 8, 3, '#aca79b', '#797d72', '#cfbe9c');
      for (let i = 0; i < 2; i++) {
        const x = i * 7 - 3, y = -h - 8 - i * 3;
        block(c, x, y, 2.4, 2.4, 16 + i * 3, '#ac7057', '#895d4e', '#5d5145');
        rect(c, '#d2aa84', x - 2, y - 14 - i * 3, 4, 2);
      }
    } else if (k === 'station') {
      for (let i = 0; i < 3; i++) block(c, -8 + i * 5, -1 - i * 2, 1, 1, 8, '#626c60', '#4a574d', '#959c82');
      top(c, '#60817b', -4, -9, 11, 24);
      rect(c, '#eee1bc', -3, -h - 2, 4, 4);
      rect(c, '#475751', -1, -h - 2, 1, 2);
    } else if (k === 'hospital') {
      rect(c, '#f2e7ca', -9, -h + 1, 6, 6);
      rect(c, '#a35349', -7, -h + 2, 2, 4);
      rect(c, '#a35349', -8, -h + 3, 4, 2);
    } else if (k === 'school') {
      gable(c, w, d, h, 6, '#8e7463', '#74685b', stone);
      rect(c, '#81765c', 6, -16, 1, 12);
      poly(c, accent, 7, -16, 12, -15, 7, -13);
    } else {
      block(c, 1, -h - 4, 5, 4, 2, '#a4a594', '#949a8b', '#d3cdb3');
      if (key % 3 === 0) line(c, '#64726a', 1, 2, -h - 7, 2, -h - 13, 5, -h - 14);
      if (k === 'apartment') { for (let j = 5; j < h; j += 7) block(c, 2, -j, 5, 6, 1.4, stone, '#8b8e7c', '#dbcfb1'); }
    }
    return;
  }
  const terrace = k === 'terrace';
  const h = terrace ? 12 + key % 6 : 8;
  block(c, 0, 0, w, d, h, stone, shadow, '#cfb58b');
  openings(c, w, d, h, '#676b5a', '#ad9777', false);
  if (k === 'adobe') {
    block(c, 0, -h, w + 1, d + 1, 1.5, '#d9b58e', '#b69a79', '#e4c69f');
    top(c, '#c7a985', 0, -h - 1.5, w - 2, d - 2);
    if (key % 2 === 0) block(c, -1, -h - 3, 5, 5, 3, '#d9b992', '#b29678', '#e2c6a1');
    for (let i = 2; i < w; i += 4) rect(c, '#937759', -i, -h - i / 2 + 1, 1.5, 1.5);
  } else {
    const roof = ['#ab7456', '#ac805f', '#77837b', '#a97052', '#a58b64'][key % 5];
    gable(c, w, d, h, 6 + key % 4, roof, '#806653', stone);
    block(c, -4, -h - 6, 2, 2, 4, '#a08064', '#806851', '#c3a584');
    if (terrace) {
      for (let i = 2; i < w; i += 5) line(c, '#8b7660', 1, -i, -i / 2, -i, -h - i / 2);
      line(c, '#8b7660', 1, -w, -w / 2 - 6, 0, -6);
    }
  }
  if (key % 3 === 0) {
    poly(c, accent, 2, -6, 8, -9, 10, -7, 4, -4);
    line(c, '#77684e', 1, 4, -4, 4, 0);
  }
}

export function paintFigure(
  c: Brush,
  key: number,
  tool: Work['tool'],
  mode: 'walk' | 'work' | 'rest' | 'sleep',
  step: number,
  child: boolean,
  female: boolean,
  modern: boolean,
) {
  const skin = ['#a57550', '#bb8a63', '#d0a47c', '#94694e', '#c49873', '#af805c'][mix(key, 8) % 6];
  const hair = ['#53463a', '#423d34', '#736047', '#544c40', '#554439'][mix(key, 3) % 5];
  const coat = brights[mix(key, 6) % brights.length];
  if (mode === 'sleep') {
    rect(c, '#665c4d', -3, -2, 6, 2);
    rect(c, coat, -3, -3, 4, 2);
    rect(c, skin, 1, -4, 2, 2);
    return;
  }
  c.save();
  if (child) c.scale(.77, .77);
  const stride = mode === 'walk' && step % 2 ? 1 : 0;
  const lift = mode === 'work' && step % 2 ? 2 : 0;
  rect(c, '#514f4160', -3, -1, 7, 2);
  rect(c, '#4c514a', -2 - stride, -4, 2, 4);
  rect(c, '#56594c', 1 + stride, -4, 2, 3);
  rect(c, '#504134', -2 - stride, -1, 2, 1);
  rect(c, '#504134', 1 + stride, 0, 2, 1);
  rect(c, coat, -2, -9, 5, 6);
  if (modern) {
    rect(c, '#dad8bb', 0, -9, 2, 2);
    rect(c, '#59645e', -2, -4, 5, 1);
    if (tool === 'bag' || tool === 'book') rect(c, '#f1e7c7', 1, -7, 1, 1);
  } else {
    rect(c, coat, -2, -5, 6, 2);
    rect(c, '#e0c58c', -2, -5, 5, 1);
    if (tool === 'pot' || tool === 'hammer') rect(c, '#a67f53', -1, -6, 3, 3);
  }
  rect(c, skin, 2, -7 - lift, 2, 3);
  rect(c, skin, -3, -7, 1, 3);
  rect(c, skin, -1, -13, 4, 4);
  rect(c, hair, -1, -14, 4, 2);
  rect(c, hair, -2, -13, 2, 3);
  if (female) rect(c, hair, -2, -11, 2, 3);
  rect(c, '#59493c', 2, -12, 1, 1);
  if (mode === 'work' || mode === 'walk') {
    if (tool === 'pot') {
      rect(c, '#ae6947', 3, -6 - lift, 4, 4);
      rect(c, '#764c39', 4, -7 - lift, 2, 1);
    }
    if (tool === 'bag' || tool === 'basket') {
      rect(c, tool === 'bag' ? '#7b6250' : '#b48e54', 3, -6 - lift, 4, 4);
      rect(c, '#d1ae71', 3, -5 - lift, 4, 1);
    }
    if (tool === 'staff' || tool === 'hammer') {
      rect(c, '#816445', 4, -10 - lift, 1, 10);
      if (tool === 'hammer') rect(c, '#7f8a80', 3, -11 - lift, 4, 2);
    }
    if (tool === 'book') {
      rect(c, '#ede0ba', 2, -7 - lift, 4, 3);
      rect(c, '#768675', 2, -7 - lift, 1, 3);
    }
  }
  c.restore();
}

/** Taking the roof off a followed room keeps its furniture and its resident in the same scene. */
export function room(c: Brush, ground: Ground, home: boolean, work: Work) {
  const w = 23, d = 22;
  top(c, ground.modern ? '#c3bcaa' : '#c8ad83', 0, 2, w, d);
  for (let i = 2; i < w; i += 4) line(c, '#a3917466', .8, -i, 2 - i / 2, d - i, 2 - (d + i) / 2);
  poly(c, '#d7c6a5', -w, 2 - w / 2, d - w, 2 - (w + d) / 2, d - w, -10 - (w + d) / 2, -w, -10 - w / 2);
  poly(c, '#b3a68d', d, 2 - d / 2, d - w, 2 - (w + d) / 2, d - w, -10 - (w + d) / 2, d, -10 - d / 2);
  top(c, ground.modern ? '#849a89' : '#af8162', 1, 0, 9, 9);
  if (home || work.site === 'hospital') {
    block(c, -8, -6, 9, 11, 3, '#997950', '#7f6f57', work.site === 'hospital' ? '#d9dfcf' : '#a1936c');
    top(c, work.site === 'hospital' ? '#b3c9c1' : '#bb885f', -8, -9, 9, 7);
    top(c, '#e1d7b6', -2, -12, 7, 3);
  }
  if (!home && (work.site === 'mill' || work.title === 'Weaver')) {
    block(c, -5, -5, 9, 13, 3, '#816c52', '#625f50', '#a3946e');
    line(c, '#696a59', 1.8, -13, -10, -13, -18, 0, -24, 0, -16);
    for (let i = 0; i < 6; i++) {
      const x = -12 + i * 2.15, y = -9 - i * 1.1;
      rect(c, '#dfd2ad', x, y - 6, 1.3, 6);
      rect(c, '#a69571', x - 1, y - 2, 2.4, 2);
    }
    block(c, -10, -2, 3, 3, 3, '#9b7955', '#756249', '#c3a97b');
  }
  if (!home && work.site === 'school') {
    poly(c, '#586d5c', -18, -20, -6, -26, -6, -21, -18, -15);
    line(c, '#dedac2', .7, -16, -19, -12, -21, -11, -20, -9, -22);
    for (let i = 0; i < 3; i++) block(c, -10 + i * 4, -5 - i * 2, 4, 3, 2, '#947b5a', '#7f6d52', '#c3a878');
  }
  block(c, 8, -9, 6, 6, 5, '#aa8c65', '#8a775b', '#d5ba8b');
  if (['office', 'school', 'hall'].includes(work.site) && !home) {
    top(c, '#ede0bf', 8, -14, 3, 4);
    if (work.title === 'Programmer') {
      block(c, 8, -15, 4, 1, 3, '#526662', '#61756e', '#b9c3aa');
      rect(c, '#90b7af', 5, -20, 3, 2);
    }
  } else {
    rect(c, '#8f7658', 6, -18, 3, 3);
    rect(c, '#ddc492', 6, -18, 3, 1);
  }
  line(c, '#886d50', 2, -18, -15, -7, -20);
  for (let i = 0; i < 4; i++) rect(c, i % 2 ? '#b17f5a' : '#d0bc8f', -17 + i * 2, -18 - i, 2, 2);
}
