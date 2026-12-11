/** What stands in towns after today. */
import { block, type Brush, cylinder, dome, line, openings, oval, pane, poly, rect, solid, top } from './draw.ts';
import type { Prop } from './place.ts';
import { blend, type Style, tone } from './style.ts';

const leaf = ['#4f8a47', '#6aa352', '#8ab85c'];

function planting(c: Brush, w: number, d: number, y: number, key: number) {
  for (let i = 2; i < w; i += 4) oval(c, leaf[(key + i) % 3], -i, -i / 2 + y, 2.6, 2);
  for (let i = 2; i < d; i += 4) oval(c, leaf[(key + i + 1) % 3], i, -i / 2 + y, 2.6, 2);
}

/** A whole district under one roof, shaped after the builders' old habits. */
export function arcology(c: Brush, style: Style, p: Prop) {
  const skin = tone(blend('#e8ecea', style.wall.front, 0.3));
  const glass = blend(style.accent, '#8fd0e0', 0.55);
  top(c, '#1c243045', 24, 20, 52, 66);
  if (style.family === 'dome' || style.family === 'round') {
    // Rings stacked under a glass cap.
    let y = 0;
    for (let tier = 0; tier < 5; tier++) {
      const r = 42 - tier * 6.5;
      cylinder(c, 0, y, r, 17, skin);
      for (let a = -4; a <= 4; a++) rect(c, pane(glass), a * r * 0.22 - 2, y - 13 + Math.sqrt(1 - (a / 4.6) ** 2) * r * 0.45, 4, 8);
      for (let a = -5; a <= 5; a++) oval(c, leaf[(a + 6) % 3], a * r * 0.18, y - 17 + Math.sqrt(Math.max(0, 1 - (a / 5.6) ** 2)) * r * 0.46, 3, 2.4);
      y -= 17;
    }
    dome(c, 0, y, 14, tone(glass), 1.4);
    return;
  }
  const needle = style.family === 'hip' || style.family === 'step' || style.family === 'vault';
  let y = 22, s = needle ? 38 : 46;
  const tiers = needle ? 9 : 7;
  for (let tier = 0; tier < tiers; tier++) {
    const h = needle ? 17 : 14;
    c.save();
    c.translate(0, y - (46 - s) / 2);
    solid(c, 0, 0, s, s, h, skin);
    openings(c, s, s, h + 3, glass, '#ffffff', 'band', false);
    planting(c, s, s, -h - 1, p.key + tier);
    if (style.family === 'eaves') line(c, style.roof.front, 3.5, -s - 3, -s / 2 - h + 1, 0, -h + 3, s + 3, -s / 2 - h + 1);
    c.restore();
    y -= h;
    s -= needle ? 3.6 : 5.6;
  }
  c.translate(0, y - 14);
  line(c, '#d7e4e6', 2, 0, 6, 0, -22);
  oval(c, pane('#8ff5ee'), 0, -23, 3, 3);
}

export function farmTower(c: Brush, style: Style, p: Prop) {
  top(c, '#1c243038', 14, 8, 20, 30);
  const frame = tone(blend('#cfe3df', style.accent, 0.2));
  cylinder(c, 0, 0, 15, 5, frame);
  const floors = 11 + p.key % 4;
  for (let f = 0; f < floors; f++) {
    const y = -5 - f * 7;
    cylinder(c, 0, y, 11, 5, tone(leaf[(p.key + f) % 3]));
    cylinder(c, 0, y - 5, 13, 2, frame);
  }
  line(c, '#eef8f4', 1.4, -11, -5, -11, -5 - floors * 7);
  dome(c, 0, -5 - floors * 7, 11, tone('#a8e0d8'));
}

export function platform(c: Brush, style: Style, p: Prop) {
  const hex = (r: number, y: number, color: string) => poly(c, color, -r, y, -r / 2, y - r * 0.45, r / 2, y - r * 0.45, r, y, r / 2, y + r * 0.45, -r / 2, y + r * 0.45);
  hex(52, 7, '#2f6c7c80');
  hex(48, 3, '#7f949a');
  hex(48, -3, '#cdd6d2');
  hex(40, -4, '#e5e9df');
  if (p.key % 3 === 0) {
    dome(c, 0, -6, 20, tone(blend(style.accent, '#bfeaf0', 0.65)));
    for (let i = 0; i < 4; i++) oval(c, leaf[i % 3], -30 + i * 20, i % 2 ? 6 : -12, 6, 4);
  } else {
    for (const [x, y, n] of [[-18, -8, 0], [16, -9, 1], [-2, 5, 2]]) {
      const h = 11 + ((p.key >>> n) % 4) * 6;
      solid(c, x, y, 10, 10, h, tone(blend('#f1ede0', style.wall.front, 0.25)));
      c.save();
      c.translate(x, y);
      openings(c, 10, 10, h, '#3d7487', '#fff', 'band', false);
      block(c, 0, -h, 11, 11, 2, style.roof.front, style.roof.side, style.roof.top);
      c.restore();
    }
  }
  for (let i = -2; i <= 2; i++) rect(c, pane('#f6d36a'), i * 18, 14 - Math.abs(i) * 4, 2, 2);
}

export function pad(c: Brush, elevator: boolean) {
  oval(c, '#6d7276', 0, 2, 44, 22);
  oval(c, '#b7bab5', 0, -1, 40, 20);
  oval(c, '#8d9294', 0, -1, 24, 12);
  oval(c, '#e0c14f', 0, -1, 20, 10);
  oval(c, '#7d8284', 0, -1, 17, 8.5);
  // Gantry.
  line(c, '#a9493a', 2.4, -20, -6, -20, -58);
  line(c, '#a9493a', 2.4, -13, -9, -13, -58);
  for (let y = -10; y > -56; y -= 8) line(c, '#c8644e', 1, -20, y, -13, y - 8);
  line(c, '#d8dcda', 2, -13, -48, -5, -46);
  for (const [x, y] of [[30, -6], [-34, 4]]) {
    cylinder(c, x, y, 7, 14, tone('#dfe3e0'));
    dome(c, x, y - 14, 7, tone('#c6ccca'));
  }
  if (elevator) {
    solid(c, 18, 12, 14, 14, 14, tone('#cfd8dc'));
    line(c, '#e8f6fa', 2.4, 18, -2, 18, -620);
    line(c, '#8fe0ee80', 6, 18, -2, 18, -620);
    for (let y = -90; y > -600; y -= 120) oval(c, '#f2fbff', 18, y, 5, 3);
  }
}

export function fusion(c: Brush, style: Style) {
  top(c, '#1c243038', 20, 14, 36, 46);
  oval(c, '#8b959c', 0, 0, 40, 20);
  oval(c, '#d8dedd', 0, -3, 38, 19);
  const ring = (width: number, color: string, y: number) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.ellipse(0, y, 25, 12, 0, 0, Math.PI * 2);
    c.stroke();
  };
  ring(11, '#5d6a78', -7);
  ring(9, '#b9c4cc', -11);
  ring(3, '#7ff0ff', -13);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    solid(c, Math.cos(a) * 25, Math.sin(a) * 12 - 6, 5, 5, 10, tone(blend('#cfd6da', style.accent, 0.3)));
  }
  dome(c, 0, -8, 9, tone('#9fe8f4'));
}

export function scrubber(c: Brush) {
  top(c, '#1c243038', 8, 6, 14, 20);
  cylinder(c, 0, 0, 13, 6, tone('#b8bfc0'));
  for (let i = 0; i < 9; i++) cylinder(c, 0, -6 - i * 9, 7 - i * 0.28, 9, tone(i % 2 ? '#eef1ee' : '#cfd9da'));
  cylinder(c, 0, -87, 10, 4, tone('#8fc7d0'));
  for (const [x, y, r] of [[3, -98, 8], [13, -105, 11], [28, -108, 8]]) oval(c, '#ffffff66', x, y, r, r * 0.62);
}

export function biodome(c: Brush, style: Style, p: Prop) {
  top(c, '#1c243035', 14, 12, 30, 38);
  oval(c, '#aab6ac', 0, 1, 34, 17);
  oval(c, '#7f9c5c', 0, -1, 30, 15);
  for (let i = 0; i < 11; i++) {
    const x = -22 + ((p.key >>> i) % 45), y = -4 + (i % 4) * 3 - 3;
    rect(c, '#6d5236', x - 0.5, y - 7, 1.5, 7);
    oval(c, leaf[i % 3], x, y - 9, 5, 4.5);
  }
  c.save();
  c.globalAlpha = 0.42;
  oval(c, blend(style.accent, '#b5f2ec', 0.7), 0, -1, 32, 36, Math.PI, Math.PI * 2);
  c.restore();
  c.strokeStyle = '#eafffa';
  c.lineWidth = 1;
  for (const f of [1, 0.66, 0.33]) {
    c.beginPath();
    c.ellipse(0, -1, 32 * f, 36, 0, Math.PI, Math.PI * 2);
    c.stroke();
  }
}

/** A stretch of elevated track on its pylon. */
export function maglevSpan(c: Brush, style: Style, du: number, dv: number) {
  const ax = -(du - dv) * 16, ay = -(du + dv) * 8, bx = -ax, by = -ay, h = 46;
  oval(c, '#1c243030', 6, 2, 7, 3.5);
  poly(c, '#c3cbcc', -3, 0, 3, 0, 1.6, -h, -1.6, -h);
  line(c, '#59636e', 6, ax, ay - h, bx, by - h);
  line(c, '#e2e9ea', 3.4, ax, ay - h - 2, bx, by - h - 2);
  line(c, style.accent, 1.4, ax, ay - h + 1.5, bx, by - h + 1.5);
}

/** A length of the great wall against the sea: concrete faced with the town's own colour. */
export function seawall(c: Brush, style: Style, du: number, dv: number, gate: boolean) {
  const long = Math.hypot(du, dv) || 1;
  // A hair longer than its share, so the lengths join without gaps.
  const x = (du - dv) * 16 * 1.08, y = (du + dv) * 8 * 1.08;
  let nu = -dv / long * 0.42, nv = du / long * 0.42;
  if (nu + nv < 0) {
    nu = -nu;
    nv = -nv;
  }
  const tx = (nu - nv) * 16, ty = (nu + nv) * 8, h = gate ? 13 : 19;
  const face = blend('#b9bcb2', style.wall.front, 0.2);
  poly(c, '#27414c66', -x + tx, -y + ty, x + tx, y + ty, x + tx * 2.2, y + ty * 2.2, -x + tx * 2.2, -y + ty * 2.2);
  poly(c, blend(face, '#34383e', 0.28), -x + tx, -y + ty, x + tx, y + ty, x + tx, y + ty - h, -x + tx, -y + ty - h);
  poly(c, blend(face, '#fff8e4', 0.35), -x + tx, -y + ty - h, x + tx, y + ty - h, x - tx, y - ty - h, -x - tx, -y - ty - h);
  line(c, style.accent, 2, -x + tx, -y + ty - h + 5, x + tx, y + ty - h + 5);
  line(c, blend(face, '#1f262c', 0.45), 1.2, tx, ty, tx, ty - h);
  if (gate) {
    rect(c, '#3c4a55', tx - 3, ty - h - 12, 6, h + 12);
    rect(c, style.accent, tx - 4, ty - h - 15, 8, 3);
  }
}
