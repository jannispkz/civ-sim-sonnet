/**
 * The shared pencil box. Solids stand with their nearest corner at (x, y): the front face runs `w`
 * up and to the left, the side face `d` up and to the right.
 */
import { blend, type Tone } from './style.ts';

export type Brush = CanvasRenderingContext2D;

/**
 * Lit windows are found by painting a building a second time: whatever is not a lit pane rubs out
 * the light behind it, so that what is left is the light that would be seen.
 */
let lamp: { c: Brush; glow: string; lit: () => boolean } | null = null;
export function lamplight(c: Brush, glow: string, lit: () => boolean, paint: () => void) {
  const mode = c.globalCompositeOperation;
  lamp = { c, glow, lit };
  c.globalCompositeOperation = 'destination-out';
  paint();
  c.globalCompositeOperation = mode;
  lamp = null;
}
/** The colour of something a light can shine through: its own by day, the lamp's if it is lit. */
export const pane = (colour: string) => lamp?.lit() ? lamp.glow : colour;
/** Panes that cannot be told apart by day, and are painted only for the night. */
export function glazed(paint: () => void) {
  if (lamp) paint();
}
const ink = (c: Brush, color: string) => {
  if (lamp?.c === c) c.globalCompositeOperation = color === lamp.glow ? 'source-over' : 'destination-out';
};

export function poly(c: Brush, color: string, ...points: number[]) {
  ink(c, color);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fill();
}
export function line(c: Brush, color: string, width: number, ...points: number[]) {
  ink(c, color);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.stroke();
}
export function rect(c: Brush, col: string, x: number, y: number, w: number, h: number) {
  ink(c, col);
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}
export function oval(c: Brush, color: string, x: number, y: number, rx: number, ry: number, from = 0, to = Math.PI * 2) {
  ink(c, color);
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, from, to);
  c.fill();
}
export function top(c: Brush, color: string, x: number, y: number, w: number, d: number) {
  poly(c, color, x, y, x - w, y - w / 2, x - w + d, y - (w + d) / 2, x + d, y - d / 2);
}
export function block(c: Brush, x: number, y: number, w: number, d: number, h: number, front: string, side: string, roof: string) {
  poly(c, front, x, y, x - w, y - w / 2, x - w, y - w / 2 - h, x, y - h);
  poly(c, side, x, y, x + d, y - d / 2, x + d, y - d / 2 - h, x, y - h);
  top(c, roof, x, y - h, w, d);
}
export const solid = (c: Brush, x: number, y: number, w: number, d: number, h: number, t: Tone) => block(c, x, y, w, d, h, t.front, t.side, t.top);

/** A ridge roof whose end faces the front. */
export function gable(c: Brush, w: number, d: number, h: number, rise: number, t: Tone, wall: string) {
  const y = -h + 1;
  poly(c, t.side, -w - 2, y - w / 2, -w + d + 1, y - (w + d) / 2, -w / 2 + d + 1, y - (w / 2 + d) / 2 - rise, -w / 2, y - w / 4 - rise);
  poly(c, t.front, 1, y + 1, d + 2, y - d / 2, -w / 2 + d, y - (w / 2 + d) / 2 - rise, -w / 2, y - w / 4 - rise);
  poly(c, wall, -w - 1, y - w / 2, 0, y, -w / 2, y - w / 4 - rise);
  line(c, t.top, 1.2, -w - 2, y - w / 2, -w / 2, y - w / 4 - rise, 1, y + 1);
  line(c, t.top, 1, -w / 2, y - w / 4 - rise, d - w / 2, y - d / 2 - w / 4 - rise);
  for (let i = 3; i < d; i += 4) line(c, t.side, 0.65, i, y - i / 2, i - w / 2, y - i / 2 - w / 4 - rise);
}

/** Four slopes meeting at a point. */
export function hip(c: Brush, w: number, d: number, h: number, rise: number, t: Tone, over = 1.5) {
  const ax = 0, ay = -h + over / 2, bx = -w - over, by = -w / 2 - h, cx = d - w, cy = -(w + d) / 2 - h - over / 2, dx = d + over, dy = -d / 2 - h;
  const px = (d - w) / 2, py = -(w + d) / 4 - h - rise;
  poly(c, t.side, bx, by, cx, cy, px, py);
  poly(c, t.side, cx, cy, dx, dy, px, py);
  poly(c, t.top, bx, by, ax, ay, px, py);
  poly(c, t.front, ax, ay, dx, dy, px, py);
  line(c, t.top, 0.8, ax, ay, px, py);
}

/** A sweeping tiled roof with its corners turned up. */
export function eaves(c: Brush, w: number, d: number, h: number, rise: number, t: Tone, over = 4) {
  const ay = -h + over / 2, bx = -w - over, by = -w / 2 - h - 2.5, cx = d - w, cy = -(w + d) / 2 - h - over / 2 - 1, dx = d + over, dy = -d / 2 - h - 2.5;
  const mx = (d - w) / 2, my = -(w + d) / 4 - h - rise;
  const p1x = mx - d * 0.18, p1y = my + d * 0.09, p2x = mx + d * 0.18, p2y = my - d * 0.09;
  poly(c, t.side, bx, by, cx, cy, p2x, p2y, p1x, p1y);
  poly(c, t.side, cx, cy, dx, dy, p2x, p2y);
  const face = (color: string, points: [number, number][], sag: [number, number]) => {
    ink(c, color);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(points[0][0], points[0][1]);
    c.quadraticCurveTo(sag[0], sag[1], points[1][0], points[1][1]);
    for (const [x, y] of points.slice(2)) c.lineTo(x, y);
    c.closePath();
    c.fill();
  };
  face(t.top, [[bx, by], [0, ay], [p1x, p1y]], [bx / 2, (by + ay) / 2 + 3.5]);
  face(t.front, [[0, ay], [dx, dy], [p2x, p2y], [p1x, p1y]], [dx / 2, (dy + ay) / 2 + 3.5]);
  line(c, t.side, 1.2, p1x, p1y, p2x, p2y);
  line(c, t.side, 0.9, p1x, p1y, 0, ay);
  for (const [x, y] of [[bx, by], [dx, dy], [p1x, p1y], [p2x, p2y]]) rect(c, t.top, x - 1, y - 2, 2, 2);
}

/** `plain`: a roof and no more, without a gilded knob on top. */
export function dome(c: Brush, x: number, y: number, r: number, t: Tone, tall = 1, plain = false) {
  const ry = r * 0.95 * tall;
  oval(c, t.side, x, y, r, r * 0.45);
  oval(c, t.front, x, y, r, ry, Math.PI, Math.PI * 2);
  oval(c, t.side, x + r * 0.34, y, r * 0.62, ry * 0.86, Math.PI * 1.5, Math.PI * 2);
  oval(c, t.top, x - r * 0.38, y - ry * 0.5, r * 0.28, ry * 0.26);
  if (plain) return;
  rect(c, t.top, x - 0.5, y - ry - 3, 1, 3);
  oval(c, '#e8c566', x, y - ry - 3, 1.2, 1.2);
}

export function cylinder(c: Brush, x: number, y: number, r: number, h: number, t: Tone) {
  oval(c, t.front, x, y, r, r * 0.5);
  rect(c, t.front, x - r, y - h, r * 2, h);
  ink(c, t.side);
  c.fillStyle = t.side;
  c.fillRect(x + r * 0.25, y - h, r * 0.75, h + r * 0.35);
  oval(c, t.top, x, y - h, r, r * 0.5);
}

export function cone(c: Brush, x: number, y: number, r: number, h: number, t: Tone) {
  oval(c, t.side, x, y, r, r * 0.5);
  poly(c, t.front, x - r, y, x, y - h, x, y + r * 0.5);
  poly(c, t.side, x, y + r * 0.5, x, y - h, x + r, y);
  line(c, t.top, 0.8, x - r * 0.66, y + r * 0.2, x, y - h, x + r * 0.2, y + r * 0.45);
}

/** A rounded roof running the length of the side face. */
export function vault(c: Brush, w: number, d: number, h: number, rise: number, t: Tone, wall: string) {
  const arc: [number, number][] = [];
  for (let k = 0; k <= 8; k++) {
    const f = k / 8;
    arc.push([-w * f, -w * f / 2 - h - Math.sin(f * Math.PI) * rise]);
  }
  for (let k = 7; k >= 0; k--) {
    const [ax, ay] = arc[k], [bx, by] = arc[k + 1];
    poly(c, k < 3 ? t.front : k < 5 ? t.top : t.side, ax, ay, bx, by, bx + d, by - d / 2, ax + d, ay - d / 2);
  }
  poly(c, wall, ...arc.flat());
  ink(c, t.top);
  c.strokeStyle = t.top;
  c.lineWidth = 1.2;
  c.beginPath();
  for (const [i, [x, y]] of arc.entries()) i ? c.lineTo(x, y) : c.moveTo(x, y);
  c.stroke();
}

export type Opening = 'square' | 'arch' | 'slit' | 'band' | 'tall';

/** Where the windows of the two faces that can be seen go, the front face to the left (sign -1). */
export function windows(w: number, d: number, h: number, form: Opening): { x: number; y: number; sign: number; wide: number; tall: number }[] {
  const gapY = form === 'band' ? 5 : 6, gapX = form === 'slit' ? 5 : form === 'tall' ? 4.5 : 5.5;
  const wide = form === 'slit' ? 1.1 : form === 'band' ? 4.4 : form === 'tall' ? 1.8 : 2.4;
  const tall = form === 'tall' ? 4 : form === 'slit' ? 3.2 : 2.6;
  const found = [];
  for (let row = 0; row < h - 5; row += gapY) {
    for (const [face, sign] of [[w, -1], [d, 1]] as const) {
      for (let i = form === 'band' ? 1 : 3; i < face - wide; i += gapX) found.push({ x: sign * i, y: -i / 2 - h + 2.5 + row, sign, wide, tall });
    }
  }
  return found;
}

/** The lit squares of a face of glass, which by day is all one. */
export function glazing(c: Brush, w: number, d: number, h: number) {
  glazed(() => {
    for (const { x, y, sign } of windows(w, d, h, 'square')) {
      const seen = pane('');
      if (seen) poly(c, seen, x, y, x + sign * 2.4, y - 1.2, x + sign * 2.4, y + 0.8, x, y + 2);
    }
  });
}

/** Windows and a door on the two faces that can be seen. */
export function openings(c: Brush, w: number, d: number, h: number, glass: string, trim: string, form: Opening, door = true) {
  for (const { x, y, sign, wide, tall } of windows(w, d, h, form)) {
    const seen = pane(glass);
    poly(c, seen, x, y, x + sign * wide, y - wide / 2, x + sign * wide, y - wide / 2 + tall, x, y + tall);
    if (form === 'arch') oval(c, seen, x + sign * wide / 2, y - wide / 4, wide / 2, 1.6);
    else if (form === 'square') line(c, trim, 0.7, x, y + tall, x + sign * wide, y - wide / 2 + tall);
  }
  if (!door) return;
  const way = pane(blend(trim, '#241a14', 0.45));
  poly(c, way, -3, -1.5, -6.2, -3.1, -6.2, -8.4, -3, -6.8);
  if (form === 'arch') oval(c, way, -4.6, -7.8, 1.6, 2);
}
