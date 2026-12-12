/** Houses of gods and rulers, and the one thing every town is known for. */
import { block, type Brush, cone, cylinder, dome, eaves, gable, hip, line, openings, oval, poly, rect, solid, top, vault } from './draw.ts';
import type { Prop } from './place.ts';
import { blend, type Style, type Tone, tone } from './style.ts';
import { atLeast, type Craft, type Landmark } from './ways.ts';

export const LANDMARK_NAMES: Record<Landmark, string> = {
  belltower: 'the great tower',
  needle: 'the sun needle',
  colossus: 'the colossus',
  greattree: 'the elder tree',
  rotunda: 'the great round hall',
  citadel: 'the citadel',
  arch: 'the high arch',
  pyramid: 'the stepped mount',
  theatre: 'the round theatre',
  twins: 'the two great towers',
  lighthouse: 'the lighthouse',
};

/** Dressed stone, or the mud and brick of a land that has no better. */
export const stoneOf = (style: Style): Tone => tone(blend(style.wall.front, style.walls === 'mud' || style.walls === 'brick' ? '#dcc7a0' : '#d8d0bc', style.walls === 'mud' ? 0.25 : 0.6));
export const since = (style: Style, craft: Craft) => atLeast(style.craft, craft);
const gold = '#e3b845';

/** The roof a people puts on anything that matters. */
export function crown(c: Brush, style: Style, w: number, d: number, h: number, rise: number) {
  const x = (d - w) / 2, y = -(w + d) / 4 - h;
  switch (style.family) {
    case 'eaves':
      return eaves(c, w, d, h, rise, style.crown, 5);
    case 'dome':
      return dome(c, x, y, Math.min(w, d) * 0.6, style.crown, 1.1);
    case 'round':
      return cone(c, x, y, Math.min(w, d) * 0.65, rise * 1.8, style.crown);
    case 'vault':
      return vault(c, w, d, h, rise, style.crown, style.wall.top);
    case 'flat':
      return void block(c, 0, -h, w + 1, d + 1, 3, style.crown.front, style.crown.side, style.wall.top);
    case 'hip':
      return hip(c, w, d, h, rise, style.crown, 2);
    default:
      return gable(c, w, d, h, rise, style.crown, style.wall.top);
  }
}

function banner(c: Brush, x: number, y: number, color: string) {
  line(c, '#5a4c3a', 1, x, y, x, y - 11);
  poly(c, color, x, y - 11, x + 8, y - 9, x, y - 6);
}

/** What is left of the great thing: stumps and fallen stone, blackened where fire took it. */
function wreck(c: Brush, style: Style, kind: Landmark, p: Prop) {
  const key = p.key >>> 0, burnt = Boolean(p.charred);
  const stone = tone(burnt ? '#564e49' : blend(style.wall.front, '#8f8676', 0.55));
  // Ash or bare earth where the paving was, ragged at the edge.
  oval(c, burnt ? '#2a252180' : '#7c705a70', 0, 0, 25, 12.5);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = 0.82 + ((key >>> i) % 5) / 14;
    oval(c, burnt ? '#2f2a2699' : '#7c705a88', Math.cos(a) * 21 * r, Math.sin(a) * 10.5 * r, 6, 3);
  }
  if (kind === 'greattree') {
    // A dead trunk, still too big to fell.
    const bark = burnt ? '#2b2420' : '#6a5844';
    poly(c, bark, -8, 0, -4, -12, -5, -27, -1, -23, 1, -31, 4, -24, 4, -12, 9, 0);
    line(c, bark, 3, -3, -19, -12, -29, -13, -36);
    line(c, bark, 2.4, 2, -22, 11, -30, 17, -31);
    line(c, bark, 1.4, -12, -29, -18, -31);
    return;
  }
  // The footing, and two corners of the walls broken off raggedly.
  solid(c, 0, 6, 17, 17, 3, stone);
  const wall = (x: number, y: number, w: number, d: number, tall: number, bite: number) => {
    poly(c, stone.front, x, y, x - w, y - w / 2, x - w, y - w / 2 - tall * 0.45, x - w * 0.6, y - w * 0.3 - tall * 0.8, x - w * 0.4, y - w * 0.2 - bite, x, y - tall);
    poly(c, stone.side, x, y, x + d, y - d / 2, x + d, y - d / 2 - bite, x + d * 0.65, y - d * 0.33 - tall * 0.55, x + d * 0.35, y - d * 0.18 - tall * 0.5, x, y - tall);
    line(c, stone.top, 0.9, x - w, y - w / 2 - tall * 0.45, x - w * 0.6, y - w * 0.3 - tall * 0.8, x - w * 0.4, y - w * 0.2 - bite, x, y - tall);
    // A window that now looks out on nothing.
    rect(c, burnt ? '#171312' : '#3f3a30', x - w * 0.55, y - w * 0.28 - 9, 2.6, 5);
  };
  wall(-3, -2, 9, 9, 17 + (key % 9), 6);
  wall(9, 0, 5, 5, 9 + ((key >>> 4) % 6), 3);
  for (let i = 0; i < 12; i++) {
    const x = -19 + ((key >>> i) % 38), y = ((key >>> (i + 5)) % 12) - 3;
    solid(c, x, y, 2 + (i % 3), 3, 1.4 + (i % 2), stone);
  }
  if (!burnt) {
    for (let i = 0; i < 4; i++) rect(c, '#6f8a45', -17 + ((key >>> (i + 2)) % 32), 1 + ((key >>> i) % 7), 4, 2);
    return;
  }
  // Fallen roof timbers.
  line(c, '#1c1714', 2, -14, 1, -2, -11);
  line(c, '#1c1714', 1.6, 3, 7, 15, -3);
  line(c, '#1c1714', 1.4, -9, 8, 4, 4);
}

export function landmark(c: Brush, style: Style, kind: Landmark, p: Prop) {
  if (p.broken) return wreck(c, style, kind, p);
  const stone = stoneOf(style);
  top(c, '#2e2a1c38', 12, 11, 24, 32);
  // A paved plinth sets it apart from the houses.
  oval(c, style.edge, 0, 0, 27, 14);
  oval(c, style.plaza, 0, -1, 25, 12.5);
  switch (kind) {
    case 'belltower': {
      solid(c, 0, 5, 12, 12, 52, stone);
      const clock = since(style, 'late') && style.way !== 'east';
      if (clock) for (let y = 14; y < 44; y += 12) openings(c, 12, 12, y, '#39414a', stone.side, 'arch', false);
      else {
        // A watch tower: a few slits, and a band of the town's colour.
        for (const y of [16, 40]) {
          rect(c, '#39414a', -7, -y - 5, 1.6, 5);
          rect(c, '#39414a', 5.4, -y - 5, 1.6, 5);
        }
        line(c, style.accent, 1.6, -12, -33, 0, -27, 12, -33);
      }
      c.translate(0, 5);
      block(c, 0, -52, 14, 14, 2, style.accent, style.roof.side, stone.top);
      if (clock) {
        oval(c, '#f6f0da', -6, -45, 3.4, 3.8);
        line(c, '#3b352c', 0.9, -6, -45, -6, -48, -6, -45, -4, -44);
      }
      solid(c, 0, -54, 10, 10, 8, stone);
      c.translate(0, -54);
      openings(c, 10, 10, 8, '#2c333c', stone.side, 'arch', false);
      c.translate(0, -8);
      crown(c, style, 12, 12, 0, 18);
      banner(c, 0, -22, style.second);
      break;
    }
    case 'needle': {
      solid(c, 0, 6, 16, 16, 5, stone);
      solid(c, 0, 1, 11, 11, 4, stone);
      poly(c, stone.front, 0, -4, -7, -7.5, -4.5, -66, 0, -64);
      poly(c, stone.side, 0, -4, 7, -7.5, 4.5, -66, 0, -64);
      poly(c, gold, -4.5, -66, 0, -64, 0, -76);
      poly(c, blend(gold, '#6b4a12', 0.35), 0, -64, 4.5, -66, 0, -76);
      for (let y = -14; y > -60; y -= 8) rect(c, style.accent, -3.4, y, 2, 3);
      break;
    }
    case 'colossus': {
      const bronze = tone(since(style, 'iron') ? ['#8f7a4a', '#5f8c7a', '#b9b2a0', '#a2603f'][p.key % 4] : ['#b9b2a0', '#a89a80'][p.key % 2]);
      solid(c, 0, 8, 20, 20, 12, stone);
      c.translate(0, -2);
      solid(c, -4, -4, 4, 4, 18, bronze);
      solid(c, 4, -4, 4, 4, 18, bronze);
      solid(c, 0, -20, 9, 8, 20, bronze);
      poly(c, style.accent, -9, -42, 0, -37, 5, -22, -9, -26);
      solid(c, 0, -41, 5, 5, 7, bronze);
      line(c, bronze.front, 3.4, 6, -38, 13, -50, 12, -60);
      line(c, bronze.side, 3.4, -9, -40, -14, -28);
      oval(c, gold, 12, -63, 4, 4);
      oval(c, '#fff0b8', 11, -64, 1.6, 1.6);
      break;
    }
    case 'greattree': {
      const leaf = style.climate === 'snow' ? ['#2f5b4a', '#3f7258', '#5f8f6c'] : style.climate === 'desert' ? ['#6f7d3a', '#89964a', '#a8b05c'] : p.key % 3 ? ['#3d6b34', '#55853c', '#7aa349'] : ['#a2405a', '#c65f70', '#e89092'];
      oval(c, stone.side, 0, -1, 17, 8.5);
      oval(c, '#6f5a3a', 0, -3, 14, 7);
      poly(c, '#6b4a2e', -8, -2, -3, -14, -5, -34, 4, -34, 4, -14, 9, -2);
      line(c, '#6b4a2e', 3.5, -2, -22, -18, -38);
      line(c, '#6b4a2e', 3.5, 1, -26, 18, -42);
      for (const [x, y, r] of [[-20, -40, 14], [20, -44, 14], [-8, -52, 17], [9, -56, 15], [0, -40, 16], [0, -66, 13]]) {
        oval(c, leaf[0], x, y + 2, r, r * 0.72);
        oval(c, leaf[1], x - 1, y - 1, r * 0.86, r * 0.6);
        oval(c, leaf[2], x - r * 0.35, y - r * 0.25, r * 0.4, r * 0.25);
      }
      for (let i = 0; i < 7; i++) rect(c, i % 2 ? style.second : style.accent, -14 + i * 4.6, -14 - (i % 3) * 2, 2, 4);
      break;
    }
    case 'rotunda': {
      cylinder(c, 0, 0, 22, 9, stone);
      cylinder(c, 0, -9, 18, 16, stone);
      for (let i = -3; i <= 3; i++) rect(c, '#46505a', i * 5 - 1, -18 + (3 - Math.abs(i)) * 1.4, 2.6, 8);
      cylinder(c, 0, -25, 20, 3, tone(style.accent));
      if (style.way === 'south' && since(style, 'iron')) {
        dome(c, 0, -28, 19, style.crown, 1.2);
        cylinder(c, 0, -51, 4, 7, stone);
        dome(c, 0, -58, 4.5, tone(gold));
        break;
      }
      // Without arches of stone the hall is roofed in rings of timber, tiles or thatch.
      const rings = since(style, 'iron') && (style.way === 'east' || style.way === 'monsoon') ? 3 : 1;
      let y = -27;
      for (let ring = 0; ring < rings; ring++) {
        const r = 23 - ring * 6, rise = rings === 1 ? 24 : 9;
        cone(c, 0, y, r, rise, style.crown);
        y -= rise * 0.55;
        if (ring < rings - 1) cylinder(c, 0, y, r * 0.62, 5, tone(style.accent));
        y -= 5;
      }
      oval(c, gold, 0, rings === 1 ? -52 : y - 1, 2.4, 2.8);
      break;
    }
    case 'citadel': {
      poly(c, '#8f8266', -30, 0, -20, -14, 0, -20, 20, -14, 30, 0, 0, 14);
      poly(c, '#a5977a', -30, 0, -20, -14, 0, -20, 0, 14);
      const keep = (x: number, y: number, w: number, h: number) => {
        solid(c, x, y, w, w, h, stone);
        for (let i = 1; i < w; i += 4) {
          solid(c, x - i, y - i / 2 - h, 2, 2, 3, stone);
          solid(c, x + i, y - i / 2 - h, 2, 2, 3, stone);
        }
      };
      keep(0, -18, 8, 18);
      keep(-18, -9, 8, 18);
      keep(18, -9, 8, 18);
      keep(0, -4, 14, 30);
      openings(c, 14, 14, 30, '#2f363c', stone.side, 'slit', false);
      keep(0, 8, 8, 14);
      c.translate(0, -34);
      crown(c, style, 14, 14, 0, 11);
      banner(c, 0, -15, style.accent);
      break;
    }
    case 'arch': {
      solid(c, -13, -3, 10, 10, 36, stone);
      solid(c, 13, 10, 10, 10, 36, stone);
      for (const [x, y] of [[-13, -3], [13, 10]]) line(c, style.accent, 2, x - 10, y - 14, x, y - 9, x + 10, y - 14);
      poly(c, stone.front, -23, -44, 13, -26, 13, -44, -23, -62);
      poly(c, stone.side, 13, -26, 23, -31, 23, -49, 13, -44);
      poly(c, stone.top, -23, -62, 13, -44, 23, -49, -13, -67);
      poly(c, '#3a342c', -13, -39, 3, -31, 3, -35, -5, -43, -13, -43);
      line(c, gold, 2, -22, -57, 13, -39, 22, -44);
      for (let i = 0; i < 3; i++) rect(c, gold, -12 + i * 10, -68 + i * 5, 3, 6);
      break;
    }
    case 'pyramid': {
      let y = 4;
      for (let tier = 0; tier < 6; tier++) {
        const s = 28 - tier * 4.4;
        c.save();
        c.translate(0, (s - 28) / 2);
        solid(c, 0, y, s, s, 7, tier % 2 ? tone(blend(stone.front, style.accent, 0.35)) : stone);
        c.restore();
        y -= 7;
      }
      line(c, stone.top, 4, -8, 1, -4, -46);
      c.translate(0, -50);
      solid(c, 0, 0, 7, 7, 7, tone(style.roof.front));
      banner(c, 0, -10, style.second);
      break;
    }
    case 'theatre': {
      oval(c, stone.side, 0, -2, 28, 15);
      rect(c, stone.front, -28, -18, 56, 16);
      oval(c, stone.front, 0, -2, 28, 15, 0, Math.PI);
      oval(c, stone.top, 0, -18, 28, 15);
      for (let ring = 0; ring < 3; ring++) oval(c, ring % 2 ? stone.front : stone.side, 0, -16 + ring * 2, 23 - ring * 5, 12 - ring * 2.8);
      oval(c, '#d2b57e', 0, -11, 9, 4);
      for (let i = -4; i <= 4; i++) {
        const x = i * 6, y = -2 + Math.sqrt(Math.max(0, 1 - (x / 28) ** 2)) * 15;
        rect(c, '#40382e', x - 1.5, y - 7, 3, 6);
        oval(c, '#40382e', x, y - 7, 1.5, 2);
      }
      for (let i = -2; i <= 2; i++) banner(c, i * 11, -28 + Math.abs(i) * 2, i % 2 ? style.accent : style.second);
      break;
    }
    case 'twins': {
      const tower = (x: number, y: number) => {
        c.save();
        c.translate(x, y);
        solid(c, 0, 0, 9, 9, 40, stone);
        for (const high of since(style, 'middle') ? [38, 26, 14] : [38]) openings(c, 9, 9, high, '#35404a', stone.side, 'slit', false);
        block(c, 0, -40, 11, 11, 2, style.accent, style.roof.side, stone.top);
        c.translate(0, -1);
        crown(c, style, 10, 10, 40, 13);
        c.restore();
      };
      tower(-12, -2);
      solid(c, 4, 8, 14, 14, 18, stone);
      c.save();
      c.translate(4, 8);
      openings(c, 14, 14, 18, '#35404a', stone.side, 'arch');
      crown(c, style, 14, 14, 18, 9);
      c.restore();
      tower(14, 11);
      break;
    }
    case 'lighthouse': {
      cylinder(c, 0, 0, 14, 7, stone);
      if (!since(style, 'late')) {
        // A tower of stone in steps, with an open fire at the top.
        solid(c, 0, 0, 13, 13, 26, stone);
        openings(c, 13, 13, 24, '#39414a', stone.side, 'slit', false);
        solid(c, 0, -27, 9, 9, 18, stone);
        cylinder(c, 0, -49, 5, 9, stone);
        poly(c, '#d2702f', -4, -59, -2, -67, 0, -63, 2, -71, 4, -59);
        poly(c, '#ffd27a', -2, -59, 0, -65, 2, -59);
        break;
      }
      for (let band = 0; band < 6; band++) cylinder(c, 0, -7 - band * 9, 9 - band * 0.8, 9, tone(band % 2 ? style.accent : '#efe8d6'));
      cylinder(c, 0, -61, 7, 2, stone);
      rect(c, '#ffe9a0', -4, -71, 8, 8);
      line(c, '#4a4438', 1, -4, -63, -4, -71, 4, -71, 4, -63);
      cone(c, 0, -72, 6, 8, style.roof);
      poly(c, '#fff2b055', 4, -68, 44, -80, 44, -58);
      break;
    }
  }
}

/** Where a secular town keeps its books and meets. */
export function civic(c: Brush, style: Style) {
  const stone = stoneOf(style);
  top(c, '#2e2a1c35', 10, 8, 22, 28);
  solid(c, 0, 2, 22, 24, 14, stone);
  c.save();
  c.translate(0, 2);
  openings(c, 22, 24, 14, '#4a6a7c', stone.side, 'tall');
  c.restore();
  dome(c, 1, -24, 10, tone(blend(style.accent, '#cfd8d8', 0.5)));
  banner(c, -16, -20, style.second);
}

export function seat(c: Brush, style: Style, palace: boolean) {
  const stone = stoneOf(style);
  top(c, '#2e2a1c35', 12, 10, 26, 32);
  solid(c, 0, 4, 26, 26, 3, stone);
  solid(c, 0, 1, 20, 22, 14, style.wall);
  c.save();
  c.translate(0, 1);
  openings(c, 20, 22, 14, '#3d4650', style.trim, style.family === 'dome' ? 'arch' : 'tall');
  crown(c, style, 21, 23, 14, 10);
  c.restore();
  if (palace) {
    for (const [x, y] of [[-21, -9], [22, -10], [0, 2]]) {
      solid(c, x, y, 6, 6, 24, stone);
      c.save();
      c.translate(x, y);
      crown(c, style, 7, 7, 24, 9);
      c.restore();
    }
    banner(c, 1, -42, style.accent);
  } else banner(c, 1, -32, style.accent);
}

export function wallPiece(c: Brush, style: Style, du: number, dv: number, gate: boolean, broken: boolean, key: number) {
  const stone = style.walls === 'mud' || style.climate === 'desert' ? tone(blend(style.wall.front, '#b98c5c', 0.3)) : tone(blend(style.wall.front, '#8f897a', 0.7));
  const ax = -(du - dv) * 16, ay = -(du + dv) * 8, bx = -ax, by = -ay;
  const h = broken ? 5 + key % 7 : 15;
  const face = bx * (by - ay) > 0 ? stone.side : stone.front;
  poly(c, '#2e2a1c30', ax, ay + 2, bx, by + 2, bx + 6, by + 4, ax + 6, ay + 4);
  poly(c, face, ax, ay + 2, bx, by + 2, bx, by - h, ax, ay - h);
  poly(c, stone.top, ax, ay - h, bx, by - h, bx - 3, by - h - 3, ax - 3, ay - h - 3);
  if (!broken) for (let i = 0.15; i < 1; i += 0.34) rect(c, stone.top, ax + (bx - ax) * i - 2, ay + (by - ay) * i - h - 6, 4, 4);
  if (!gate || broken) return;
  for (const [x, y] of [[ax, ay], [bx, by]]) {
    solid(c, x, y + 4, 7, 7, 28, stone);
    c.save();
    c.translate(x, y - 24);
    if (style.family === 'flat') block(c, 0, 4, 9, 9, 3, stone.front, stone.side, stone.top);
    else {
      c.translate(0, 4);
      crown(c, style, 8, 8, 0, 8);
    }
    c.restore();
  }
  poly(c, stone.front, ax, ay - h + 2, bx, by - h + 2, bx, by - h - 7, ax, ay - h - 7);
  line(c, style.accent, 2, ax, ay - h - 2, bx, by - h - 2);
}
