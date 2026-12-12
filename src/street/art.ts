import { paintGood, paintQuay, wares } from './goods.ts';
import { Biome } from '../shared/earth.ts';
import { mix, roll } from '../shared/rng.ts';
import { block, type Brush, gable, line, openings, oval, pane, poly, rect, top } from './draw.ts';
import { elderOf } from './elder.ts';
import { eraOf } from './family.ts';
import { arcology, biodome, farmTower, fusion, maglevSpan, pad, platform, scrubber, seawall } from './future.ts';
import { type Age, house, modern, shack, tentPitch, villaGarden } from './houses.ts';
import { civic, landmark, seat, wallPiece } from './monuments.ts';
import { sacred } from './sanctuary.ts';
import { GRAVEYARD, type Ground, type Prop, type Weather } from './place.ts';
import { blend, type Style, tone } from './style.ts';
import { leafy } from './ways.ts';
import type { Work } from './work.ts';

export { type Brush, poly };
const brights = ['#b65542', '#356a74', '#d59e46', '#8e5e75', '#54745b', '#d9ca90'];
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
      // Moored, with the sails furled on their yards; what sails is drawn as it goes (see `movingArt.ts`).
      line(c, i ? '#e1c891' : '#f4e3b1', 2.6, x - 6, y - 18, x + 7, y - 19.8);
      for (let k = -3; k <= 4; k += 3) rect(c, '#a08a66', x + k, y - 19.6 - k * 0.14, 1, 2.6);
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
export const SCALE: Partial<Record<Prop['kind'], number>> = {
  field: 2,
  temple: 1.75,
  shrine: 1.45,
  civic: 1.6,
  hall: 1.55,
  palace: 1.7,
  market: 1.55,
  factory: 1.55,
  station: 1.55,
  hospital: 1.5,
  school: 1.5,
  apartment: 1.4,
  tower: 1.35,
  office: 1.4,
  terrace: 1.45,
  adobe: 1.45,
  cottage: 1.45,
  villa: 1.45,
  shack: 1.45,
  hut: 1.45,
  kiln: 1.4,
  dock: 1.45,
  tent: 1.45,
  pen: 1.45,
  tree: 1.28,
  ship: 1.24,
  container: 1.24,
  steamer: 1.24,
  landmark: 1.75,
  arcology: 1.25,
  farmtower: 1.3,
  platform: 1.15,
  pad: 1.2,
  fusion: 1.3,
  scrubber: 1.2,
  biodome: 1.3,
};
/** Only what stands above the water shows, with the sea lapping round it. */
function paintDrowned(c: Brush, g: Ground, p: Prop, weather: Weather) {
  c.save();
  c.beginPath();
  c.rect(-150, -420, 300, 418);
  c.clip();
  c.translate(0, 8 + p.key % 8);
  paintProp(c, g, { ...p, drowned: false }, weather);
  c.restore();
  const wide = p.kind === 'landmark' || p.kind === 'temple' ? 40 : 21;
  poly(c, '#47859b8c', -wide, -3, 0, -3 + wide / 2, wide, -3, 0, 6 + wide / 2);
  line(c, '#e3f1ee', 1.2, -wide, -3, -wide * 0.35, -3 + wide * 0.32);
  line(c, '#e3f1ee', 1.2, wide * 0.2, -3 + wide * 0.4, wide, -3);
  line(c, '#b4d8cf', 1, -wide * 0.6, 5, -wide * 0.1, 8);
}

/** The ground set apart for the dead: trodden earth, then walled earth, then mown grass. */
function paintBurialGround(c: Brush, g: Ground, key: number) {
  const era = eraOf(g.place), size = GRAVEYARD * 32;
  c.translate(0, size);
  const green = era === 'modern' || era === 'future';
  top(c, green ? '#8c9c63' : era === 'band' ? '#a89068' : '#a59a70', 0, 0, size, size);
  for (let i = 0; i < 40; i++) {
    const a = 2 + roll(key, i, 1) * (size - 4), b = 2 + roll(key, i, 2) * (size - 4);
    rect(c, i % 3 ? (green ? '#6f834c' : '#7f7350') : '#d8cfa088', b - a, -(a + b) / 2, 1.6, 1);
  }
  if (era === 'band') {
    // A ring of stones is all that marks it.
    for (let i = 0; i < 22; i++) {
      const t = i / 22 * Math.PI * 2;
      rect(c, '#8d897a', Math.cos(t) * size * 0.78 - 1, -size / 2 + Math.sin(t) * size * 0.39 - 1, 2.4, 1.8);
    }
    return;
  }
  // A low wall or rail, open on the side that faces the town.
  const post = era === 'industrial' || era === 'modern' ? '#53564f' : era === 'future' ? '#cfd8d2' : '#9a937c';
  for (let s = 0; s <= size; s += size / 12) {
    rect(c, post, -s - 1, -s / 2 - 3, 1.6, 3.5);
    rect(c, post, s - 1, -s / 2 - 3, 1.6, 3.5);
    rect(c, post, s - size - 1, -(size + s) / 2 - 3, 1.6, 3.5);
  }
}

function ageOf(g: Ground): Age {
  if (g.future.size) return 'future';
  if (g.modern) return 'modern';
  if (g.industrial) return 'industrial';
  return eraOf(g.place) === 'old' ? 'old' : 'early';
}

export function paintProp(c: Brush, g: Ground, p: Prop, weather: Weather) {
  const k = p.kind, key = p.key, style = g.style;
  if (p.drowned) return paintDrowned(c, g, p, weather);
  const accent = key % 3 ? style.accent : style.second;
  const w = 14 + key % 7, d = 12 + (key >>> 5) % 6;
  if (p.label === 'ground') return paintBurialGround(c, g, key);
  if (k === 'grave') {
    if (eraOf(g.place) === 'future') {
      // Ashes go into the roots of a tree.
      top(c, '#7d6c4e', 2, 1, 4, 4);
      rect(c, '#6b563c', -0.5, -6, 1.4, 6);
      oval(c, key % 3 ? '#6f8c52' : '#8aa25c', 0, -7.5, 3.2, 3.4);
      return;
    }
    top(c, '#998969', 1, 1, 3, 6);
    block(c, -1, -2, 2, 2.4, g.radius > 5 ? 3.7 : 1.9, '#a6a18b', '#838574', '#bdb8a0');
    return;
  }
  if (k === 'yard') {
    // The ground trodden round a house; in desert country a wall shuts it in.
    const size = p.quarter === 'rich' ? 36 : p.quarter === 'poor' ? 24 : 29;
    c.translate(0, size / 2);
    top(c, blend(style.road, g.style.climate === 'rainforest' ? '#6d7c48' : '#b79f72', 0.45) + 'd8', 0, 0, size, size);
    if (style.courtyard) {
      const wall = style.wall;
      block(c, -size, -size / 2, 1.5, size, 5, wall.front, wall.side, wall.top);
      block(c, 0, 0, size, 1.5, 4, wall.front, wall.side, wall.top);
      block(c, 0, 0, 1.5, size, 4, wall.front, wall.side, wall.top);
      return;
    }
    for (let i = 0; i < 22; i++) {
      const a = roll(key, i, 1) * (size - 2), b = roll(key, i, 2) * (size - 2);
      rect(c, i % 3 ? '#8a764f4d' : '#e8d6a680', b - a, -(a + b) / 2, 1.4, 1);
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
    rect(c, pane('#dcd5ac'), -3, -14, 2, 2);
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
    gable(c, 8, 7, 13, 4, style.roof, style.wall.front);
    return;
  }
  if (k === 'fountain') {
    c.scale(1.5, 1.5);
    block(c, 0, 4, 11, 11, 3, style.wall.front, style.wall.side, style.wall.top);
    top(c, '#5f9fb0', 0, 1, 11, 11);
    block(c, 0, -2, 3, 3, 9, style.wall.front, style.wall.side, style.accent);
    for (let i = -1; i <= 1; i++) line(c, '#d6f0f2', 1, 0, -12, i * 5, -9, i * 7, -2);
    return;
  }
  if (k === 'wall' || k === 'gate') return wallPiece(c, style, p.to!.u, p.to!.v, k === 'gate', Boolean(p.broken), key);
  if (k === 'maglev') return maglevSpan(c, style, p.to!.u, p.to!.v);
  if (k === 'seawall') return seawall(c, style, p.to!.u, p.to!.v, p.label === 'gate');
  const scale = SCALE[k];
  if (scale) c.scale(scale, scale);
  if (k === 'landmark') return landmark(c, style, g.landmark, p, elderOf(g.earth, g.place.cell, g.layout.key), weather);
  if (k === 'temple' || k === 'shrine') return sacred(c, style, g.place.faith, k);
  if (k === 'civic') return civic(c, style);
  if (k === 'hall' || k === 'palace') return seat(c, style, k === 'palace');
  if (k === 'school' && !g.industrial && !g.modern) {
    // Scribes and pupils sit in a house like their rulers', only smaller.
    c.scale(0.78, 0.78);
    return seat(c, style, false);
  }
  if (k === 'arcology') return arcology(c, style, p);
  if (k === 'farmtower') return farmTower(c, style, p);
  if (k === 'platform') return platform(c, style, p);
  if (k === 'pad') return pad(c, p.label === 'elevator');
  if (k === 'fusion') return fusion(c, style);
  if (k === 'scrubber') return scrubber(c);
  if (k === 'biodome') return biodome(c, style, p);
  if (k === 'cottage' || k === 'adobe' || k === 'hut' || k === 'terrace') return house(c, style, p, weather, ageOf(g));
  if (k === 'villa') {
    house(c, style, p, weather, ageOf(g));
    return villaGarden(c, p, style);
  }
  if (k === 'shack') return shack(c, style, p, !g.industrial && !g.modern);
  if (k === 'apartment' || k === 'office' || k === 'tower') return modern(c, style, p);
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
    paintQuay(c, g.place, key);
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
    // Its beasts wander, and are drawn as they go (see `movingArt.ts`).
    top(c, '#aa9c65', 0, 0, 18, 18);
    enclosure(c, 18, 18);
    return;
  }
  if (k === 'fire') {
    for (let i = 0; i < 9; i++) rect(c, '#827664', Math.cos(i * .7) * 4, Math.sin(i * .7) * 2, 2, 2);
    poly(c, pane('#c46c37'), -3, 0, -1, -5, 1, -2, 3, -7, 3, 0);
    rect(c, pane('#f1bb61'), 0, -3, 2, 3);
    return;
  }
  if (k === 'mine') {
    poly(c, '#8d8a72', -14, 0, -10, -10, -1, -15, 13, -4, 8, 0);
    block(c, 1, 0, 7, 4, 7, '#514f45', '#67624e', '#927657');
    return;
  }
  top(c, '#55513a35', 6, 2, w + 2, d + 4);
  if (k === 'tent' && leafy(style.way, style.climate, style.craft)) {
    // Bent sticks under big leaves or grass: nobody needs warm hides where it never turns cold.
    const leaf = [['#7c8a4a', '#9aa85c', '#63703a'], ['#8f8a4e', '#b0a864', '#716c3c'], ['#a3925a', '#c4b277', '#82744a'], ['#6f8246', '#8b9f58', '#586838']][key % 4];
    const { size, turned } = tentPitch(key);
    c.scale(turned ? -size : size, size);
    poly(c, leaf[0], -12, -2, -11, -9, -6, -15, 0, -18, 6, -15, 11, -9, 12, -2, 2, 2);
    poly(c, leaf[1], -12, -2, -11, -9, -6, -15, 0, -18, 3, -10, 2, 2);
    for (const [x, y] of [[-10, -6], [-6, -10], [-1, -14], [4, -12], [7, -8], [9, -4], [-8, -2.5], [5, -5]]) line(c, leaf[2], 1, x - 2, y + 2, x, y - 1, x + 2, y + 2);
    poly(c, pane('#4f4a33'), -3, 0, -2, -7, 1, -8, 4, -5, 4, 1);
    line(c, '#6d5f49', 1, -3, 0, -2, -7, 1, -8, 4, -5, 4, 1);
    return;
  }
  if (k === 'tent') {
    // Hides of one beast or another, pitched whichever way the family likes.
    const hide = [['#b78d61', '#d7b780'], ['#a47a52', '#c29c6a'], ['#c4a075', '#e2c795'], ['#93714f', '#b89468']][key % 4];
    const { size, turned } = tentPitch(key);
    c.scale(turned ? -size : size, size);
    poly(c, hide[0], -12, -2, 0, -19, 12, -2, 2, 2);
    poly(c, hide[1], -12, -2, -1, -17, 2, 2);
    poly(c, pane('#655340'), -3, 0, 0, -9, 4, 1);
    line(c, '#6d5f49', 1, -1, -16, 1, -22);
    line(c, '#a57154', 1, -6, -8, -1, -11, 6, -6);
    rect(c, '#937650', 11, -1, 4, 2);
    return;
  }
  if (k === 'kiln') {
    block(c, -1, 0, 13, 10, 6, '#b77f57', '#966844', '#cf9565');
    poly(c, '#cc8e61', -14, -12, -10, -17, -3, -18, 4, -13, 7, -10, -1, -6);
    rect(c, '#654633', -6, -6, 4, 4);
    rect(c, pane('#db9a4f'), -5, -4, 2, 1);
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
      if (style.way === 'dry' || style.way === 'savanna' || style.way === 'sahel') {
        c.fillStyle = accent;
        c.beginPath();
        c.ellipse(x, y - 11, 10, 7, 0, Math.PI, Math.PI * 2);
        c.fill();
        for (let n = -7; n < 9; n += 5) rect(c, '#e9d8a8', x + n, y - 13, 2, 3);
      } else {
        for (let n = 0; n < 4; n++) {
          poly(c, n % 2 ? '#e8d7a4' : accent, x - 9 + n * 3, y - 13 - n, x - 6 + n * 3, y - 14 - n, x + 1 + n * 3, y - 9 - n, x - 2 + n * 3, y - 8 - n);
        }
      }
      // What the trade brings lies out where anybody can see it. Food from near by fills the rest.
      const out = wares(g.place, key, i);
      for (let a = 0; a < 3; a++) if (a >= out.length) rect(c, ['#c9974e', '#a8613e', '#87914f'][a], x - 4 + a * 2, y - 5, 2, 2);
      out.forEach((good, a) => paintGood(c, good, x - 4.5 + a * 4.6, y - 3.4 + (a === 1 ? 0.6 : 0) - Math.abs(a - 1) * 0.8));
    }
    return;
  }
  if (k === 'ruin') {
    const stone = tone(p.charred ? '#4d4642' : blend(style.wall.front, '#8f8676', 0.5));
    top(c, p.charred ? '#2f2a27' : '#7c705a', 0, 2, w, d);
    block(c, 0, 0, w, 3, 3 + key % 4, stone.front, stone.side, stone.top);
    block(c, -w + 3, -w / 2, 3, 4, 6 + key % 9, stone.front, stone.side, stone.top);
    if (key % 3 === 0) block(c, d - 4, -d / 2, 4, 3, 5 + key % 6, stone.front, stone.side, stone.top);
    for (let i = 0; i < 6; i++) rect(c, stone.top, -8 + ((key >>> i) % 18), -2 - ((key >>> (i + 4)) % 9), 2.5, 1.5);
    if (key % 2 && !p.charred) rect(c, '#6f8a45', -4, -3, 5, 3);
    return;
  }
  // The public buildings of the machine age.
  const h = k === 'hospital' ? 19 : k === 'school' ? 13 : 12;
  const brick = k === 'factory' || (g.industrial && !g.modern);
  const wall = tone(brick ? blend('#a8654c', style.wall.front, 0.2) : blend('#dcd6c4', style.wall.front, 0.4));
  block(c, 0, 0, w, d, h, wall.front, wall.side, brick ? '#887c69' : '#a8b1a2');
  openings(c, w, d, h, brick ? '#53504a' : '#52707a', wall.top, 'square');
  block(c, 0, -h, w + 1, d + 1, 1.4, wall.top, wall.side, brick ? '#a49b85' : '#c6c7ad');
  if (k === 'factory') {
    for (let i = 0; i < 3; i++) block(c, -8 + i * 5, -h - 4 - i * 2, 4, 8, 3, '#aca79b', '#797d72', style.roof.front);
    for (let i = 0; i < 2; i++) {
      const x = i * 7 - 3, y = -h - 8 - i * 3;
      block(c, x, y, 2.4, 2.4, 16 + i * 3, '#ac7057', '#895d4e', '#5d5145');
      rect(c, '#d2aa84', x - 2, y - 14 - i * 3, 4, 2);
    }
  } else if (k === 'station') {
    for (let i = 0; i < 3; i++) block(c, -8 + i * 5, -1 - i * 2, 1, 1, 8, '#626c60', '#4a574d', '#959c82');
    top(c, style.roof.front, -4, -9, 11, 24);
    rect(c, '#eee1bc', -3, -h - 2, 4, 4);
    rect(c, '#475751', -1, -h - 2, 1, 2);
  } else if (k === 'hospital') {
    // A white bed on a blue board: a sign that belongs to no faith and no society.
    rect(c, '#e9edea', -11, -h - 1, 11, 8);
    rect(c, '#35618a', -10, -h, 9, 6);
    rect(c, '#f4f6f2', -9, -h + 1, 1, 4);
    rect(c, '#f4f6f2', -9, -h + 3, 7, 1);
    rect(c, '#f4f6f2', -3, -h + 3, 1, 2);
    rect(c, '#f4f6f2', -7, -h + 2, 2, 1);
  } else {
    if (style.family !== 'flat') gable(c, w, d, h, 6 * style.pitch, style.roof, wall.top);
    rect(c, '#81765c', 6, -16, 1, 12);
    poly(c, accent, 7, -16, 12, -15, 7, -13);
  }
}

/** What is put on for a special day, and how age or sickness bends a back. */
export interface Wear {
  coat?: string;
  veil?: boolean;
  flowers?: boolean;
  stoop?: boolean;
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
  style?: Style,
  wear?: Wear,
) {
  // Each people favours its own colours and its own way of covering the head.
  const cloth = style ? [style.accent, style.second, style.roof.front, style.accent, '#e8ddc0', style.second] : brights;
  const skin = ['#a57550', '#bb8a63', '#d0a47c', '#94694e', '#c49873', '#af805c'][mix(key, 8) % 6];
  const hair = ['#53463a', '#423d34', '#736047', '#544c40', '#554439'][mix(key, 3) % 5];
  const coat = wear?.coat ?? cloth[mix(key, 6) % cloth.length];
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
  // A long gown reaches the ground.
  if (wear?.coat && female) rect(c, coat, -3, -5, 7, 3);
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
  // The head hangs forward over a stick.
  if (wear?.stoop) {
    rect(c, '#816445', 4, -7, 1, 7);
    c.translate(1, 2);
  }
  rect(c, skin, -1, -13, 4, 4);
  rect(c, hair, -1, -14, 4, 2);
  rect(c, hair, -2, -13, 2, 3);
  if (female) rect(c, hair, -2, -11, 2, 3);
  rect(c, '#59493c', 2, -12, 1, 1);
  if (wear?.veil) {
    rect(c, '#fbf8ee', -2, -15, 6, 2);
    rect(c, '#fbf8ee', -3, -13, 2, 7);
  } else if (wear?.flowers) {
    for (let i = 0; i < 3; i++) rect(c, i % 2 ? '#f3d37d' : '#f4efe2', -1 + i * 2, -15, 1.4, 1.4);
  } else if (style && !modern && !wear?.coat && mix(key, 9) % 3) {
    const { way } = style;
    if (way === 'east' || way === 'monsoon' || way === 'river') {
      rect(c, '#c9a55a', -3, -14, 8, 1);
      rect(c, '#c9a55a', -1, -16, 4, 2);
    } else if (way === 'dry' || way === 'ganges') {
      rect(c, '#efe8d2', -2, -15, 6, 3);
      rect(c, '#efe8d2', -3, -12, 2, 4);
    } else if (style.climate === 'snow' || way === 'steppe') {
      rect(c, style.second, -2, -16, 5, 3);
      rect(c, '#e8e0d0', -2, -13, 6, 1);
    } else if (way !== 'north' || style.craft !== 'late') rect(c, way === 'north' ? '#7a6248' : style.accent, -2, -15, 6, 2);
    else {
      rect(c, '#4c4038', -2, -14, 6, 1);
      rect(c, '#4c4038', -1, -16, 4, 2);
    }
  }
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
  if (!home && (work.title === 'Mill hand' || work.title === 'Weaver')) {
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
