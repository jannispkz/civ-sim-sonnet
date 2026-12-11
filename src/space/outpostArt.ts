/**
 * Draws a settlement from above and a little to one side, on a 2D canvas: the ground, what is
 * built, what drives and who walks. All of it is drawn here from shapes; there are no pictures.
 */
import { roll } from '../shared/rng.ts';
import type { Body } from './bodies.ts';
import { along, workerAt, type Mover, type Outpost, type Part, type Worker } from './outpost.ts';

/** Metres to pixels: north and south are foreshortened, and height goes up the screen. */
export const SQUASH = 0.72;
export const RISE = 0.7;

export interface GroundView {
  /** The place in the middle of the screen, in metres. */
  x: number;
  y: number;
  /** Pixels to the metre. */
  scale: number;
  width: number;
  height: number;
}

export function toScreen(view: GroundView, x: number, y: number, z = 0): [number, number] {
  return [(x - view.x) * view.scale + view.width / 2, (y - view.y) * view.scale * SQUASH + view.height / 2 - z * view.scale * RISE];
}

export function toGround(view: GroundView, sx: number, sy: number): [number, number] {
  return [(sx - view.width / 2) / view.scale + view.x, (sy - view.height / 2) / (view.scale * SQUASH) + view.y];
}

export interface Sky {
  /** 0 in the night to 1 in full day. */
  day: number;
  /** Where shadows fall: radians clockwise from east, and their length for each metre of height. */
  shadow: number;
  long: number;
  /** A dust storm, 0 to 1. */
  dust: number;
}

interface Pen {
  g: CanvasRenderingContext2D;
  view: GroundView;
  sky: Sky;
  body: Body;
  seconds: number;
  dark: boolean;
}

const TAU = Math.PI * 2;

function ellipse(pen: Pen, x: number, y: number, z: number, rx: number, ry: number, fill: string): void {
  const [sx, sy] = toScreen(pen.view, x, y, z);
  const s = pen.view.scale;
  pen.g.fillStyle = fill;
  pen.g.beginPath();
  pen.g.ellipse(sx, sy, Math.max(0.3, rx * s), Math.max(0.3, ry * s), 0, 0, TAU);
  pen.g.fill();
}

/** A shape through points of the ground, each with a height. */
function polygon(pen: Pen, points: readonly [number, number, number?][], fill: string): void {
  const g = pen.g;
  g.fillStyle = fill;
  g.beginPath();
  points.forEach(([x, y, z], i) => {
    const [sx, sy] = toScreen(pen.view, x, y, z ?? 0);
    if (i === 0) g.moveTo(sx, sy);
    else g.lineTo(sx, sy);
  });
  g.closePath();
  g.fill();
}

function line(pen: Pen, a: [number, number, number], b: [number, number, number], width: number, color: string): void {
  const g = pen.g;
  g.strokeStyle = color;
  g.lineWidth = Math.max(0.6, width * pen.view.scale);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(...toScreen(pen.view, ...a));
  g.lineTo(...toScreen(pen.view, ...b));
  g.stroke();
}

/** A box standing on the ground: its top, and the side that faces the viewer. */
function box(pen: Pen, x: number, y: number, w: number, d: number, h: number, top: string, front: string, lift = 0): void {
  polygon(pen, [[x - w / 2, y + d / 2, lift], [x + w / 2, y + d / 2, lift], [x + w / 2, y + d / 2, lift + h], [x - w / 2, y + d / 2, lift + h]], front);
  polygon(pen, [[x - w / 2, y - d / 2, lift + h], [x + w / 2, y - d / 2, lift + h], [x + w / 2, y + d / 2, lift + h], [x - w / 2, y + d / 2, lift + h]], top);
}

/** A dome of a radius and height, shaded from the upper left. */
function dome(pen: Pen, x: number, y: number, r: number, h: number, base: string, light: string, edge?: string): void {
  const g = pen.g;
  const s = pen.view.scale;
  const [sx, sy] = toScreen(pen.view, x, y);
  const rx = r * s;
  const ry = r * s * SQUASH;
  const up = h * s * RISE + ry * 0.35;
  const shade = g.createRadialGradient(sx - rx * 0.35, sy - up * 0.65, rx * 0.05, sx, sy - up * 0.2, rx * 1.25);
  shade.addColorStop(0, light);
  shade.addColorStop(1, base);
  g.fillStyle = shade;
  g.beginPath();
  g.ellipse(sx, sy, rx, up, 0, Math.PI, TAU);
  g.ellipse(sx, sy, rx, ry * 0.6, 0, 0, Math.PI);
  g.closePath();
  g.fill();
  if (edge) {
    g.strokeStyle = edge;
    g.lineWidth = Math.max(0.5, 0.25 * s);
    g.stroke();
  }
}

function soil(body: Body, light = 0): string {
  return body === 'moon' ? `hsl(36 5% ${43 + light}%)` : `hsl(18 48% ${40 + light}%)`;
}

function glow(pen: Pen, x: number, y: number, z: number, r: number, color: string, strength: number): void {
  if (strength <= 0.02) return;
  const g = pen.g;
  const [sx, sy] = toScreen(pen.view, x, y, z);
  const radius = Math.max(1, r * pen.view.scale);
  const light = g.createRadialGradient(sx, sy, 0, sx, sy, radius);
  light.addColorStop(0, `rgba(${color}, ${0.55 * strength})`);
  light.addColorStop(1, `rgba(${color}, 0)`);
  g.fillStyle = light;
  g.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
}

/** How tall a part stands, for its shadow and for finding it with the pointer. */
export function heightOf(part: Part): number {
  switch (part.kind) {
    case 'mast':
      return 22;
    case 'ship':
      return 30;
    case 'lander':
      return 9;
    case 'dome':
      return 17;
    case 'fusion':
      return 16;
    case 'reactor':
      return 9;
    case 'drill':
      return 10;
    case 'dish':
      return 9;
    case 'habitat':
    case 'workshop':
    case 'greenhouse':
    case 'printer':
    case 'tank':
      return 6;
    case 'flag':
      return 4;
    case 'antenna':
      return 2.5;
    default:
      return 0.5;
  }
}

// ---------------------------------------------------------------- what stands

function drawPart(pen: Pen, part: Part): void {
  const { x, y, r, mark } = part;
  const night = 1 - pen.sky.day;
  const lit = pen.dark ? 0 : Math.min(1, 0.25 + night);
  switch (part.kind) {
    case 'habitat':
    case 'workshop': {
      // A module under a mound of soil, with its door and a window left clear.
      dome(pen, x, y, r, 4.6, soil(pen.body, -12), soil(pen.body, 13));
      box(pen, x + r * 0.15, y + r * 0.52, r * 0.72, 2.6, 2.7, '#d6d3cb', '#a9a59c');
      const window = pen.dark ? '#23262b' : night > 0.4 ? '#ffd48a' : '#9fc4d8';
      box(pen, x + r * 0.15 - r * 0.16, y + r * 0.52 + 1.32, 0.9, 0.05, 0.8, window, window, 1.1);
      box(pen, x + r * 0.15 + r * 0.18, y + r * 0.52 + 1.32, 1.1, 0.05, 2, '#5b5750', '#5b5750');
      if (part.kind === 'workshop') {
        box(pen, x - r * 0.72, y + r * 0.45, 4, 3, 2.4, '#c9a23a', '#9b7c2b');
        line(pen, [x - r * 0.72, y + r * 0.45, 2.4], [x - r * 0.2, y + r * 0.5, 5.4], 0.45, '#8f8a80');
      }
      glow(pen, x + r * 0.15, y + r * 0.8, 1.5, 7, '255, 205, 130', lit * night);
      break;
    }
    case 'dome': {
      ellipse(pen, x, y, 0, r * 1.08, r * 1.08 * SQUASH, soil(pen.body, -9));
      ellipse(pen, x, y, 0.5, r, r * SQUASH, pen.dark ? '#262a25' : '#6d7a5a');
      // Streets and trees seen through the glass.
      for (let i = 0; i < 16; i++) {
        const a = roll(mark, i, 1) * TAU;
        const far = Math.sqrt(roll(mark, i, 2)) * r * 0.78;
        const tx = x + Math.cos(a) * far;
        const ty = y + Math.sin(a) * far * SQUASH;
        if (i % 3 === 0) {
          const h = 3 + roll(mark, i, 3) * 5;
          box(pen, tx, ty, 5, 4, h, pen.dark ? '#33343a' : '#d9d2c3', pen.dark ? '#26272c' : '#a8a193');
          if (!pen.dark && night > 0.3) box(pen, tx, ty + 2.05, 3.4, 0.05, 0.9, '#ffd48a', '#ffd48a', h * 0.4);
        } else dome(pen, tx, ty, 1.8 + roll(mark, i, 4), 2.4, pen.dark ? '#20251d' : '#3f6b35', pen.dark ? '#2b3128' : '#7fae5a');
      }
      glow(pen, x, y, 4, r * 1.1, '255, 214, 150', lit * night);
      const g = pen.g;
      const s = pen.view.scale;
      const [sx, sy] = toScreen(pen.view, x, y);
      const up = 17 * s * RISE + r * s * SQUASH * 0.35;
      g.beginPath();
      g.ellipse(sx, sy, r * s, up, 0, Math.PI, TAU);
      g.ellipse(sx, sy, r * s, r * s * SQUASH * 0.6, 0, 0, Math.PI);
      g.fillStyle = 'rgba(170, 215, 255, 0.13)';
      g.fill();
      g.strokeStyle = 'rgba(220, 240, 255, 0.55)';
      g.lineWidth = Math.max(0.6, 0.25 * s);
      g.stroke();
      for (const k of [0.34, 0.72]) {
        g.beginPath();
        g.ellipse(sx, sy, r * s * k, up, 0, Math.PI, TAU);
        g.strokeStyle = 'rgba(220, 240, 255, 0.22)';
        g.stroke();
      }
      break;
    }
    case 'greenhouse': {
      const w = r * 2;
      const d = 9;
      box(pen, x, y, w + 1.4, d + 1.4, 0.8, '#8c877e', '#6d695f');
      polygon(pen, [[x - w / 2, y - d / 2, 0.8], [x + w / 2, y - d / 2, 0.8], [x + w / 2, y + d / 2, 0.8], [x - w / 2, y + d / 2, 0.8]], pen.dark ? '#232422' : '#4a3a35');
      for (let row = 0; row < 4; row++) {
        const ry = y - d / 2 + 1.4 + row * 2.1;
        for (let i = 0; i < 14; i++) {
          if (pen.dark) break;
          ellipse(pen, x - w / 2 + 1.6 + i * ((w - 3.2) / 13), ry, 1.2, 0.55 + roll(mark, row, i) * 0.4, 0.55, roll(mark, i, row) < 0.12 ? '#d8b04a' : `hsl(${96 + roll(mark, row, i) * 30} 48% ${34 + roll(mark, i, 7) * 14}%)`);
        }
        if (!pen.dark) line(pen, [x - w / 2 + 1, ry, 3.6], [x + w / 2 - 1, ry, 3.6], 0.16, '#ff7fd0');
      }
      glow(pen, x, y, 2.5, w * 0.7, '235, 110, 220', pen.dark ? 0 : 0.35 + night * 0.65);
      polygon(pen, [[x - w / 2, y - d / 2, 0.8], [x + w / 2, y - d / 2, 0.8], [x + w / 2, y, 5.4], [x - w / 2, y, 5.4]], 'rgba(190, 225, 255, 0.1)');
      polygon(pen, [[x - w / 2, y, 5.4], [x + w / 2, y, 5.4], [x + w / 2, y + d / 2, 0.8], [x - w / 2, y + d / 2, 0.8]], 'rgba(190, 225, 255, 0.16)');
      for (let i = 0; i <= 4; i++) {
        const fx = x - w / 2 + (w * i) / 4;
        line(pen, [fx, y - d / 2, 0.8], [fx, y, 5.4], 0.2, '#d8dde2');
        line(pen, [fx, y, 5.4], [fx, y + d / 2, 0.8], 0.2, '#d8dde2');
      }
      line(pen, [x - w / 2, y, 5.4], [x + w / 2, y, 5.4], 0.3, '#e7ebee');
      break;
    }
    case 'mast': {
      line(pen, [x, y, 0], [x, y, 9], 0.7, '#a8a49b');
      // The panel faces the sun, which goes round: it shows broad or edge on.
      const face = Math.max(0.12, Math.abs(Math.sin(pen.sky.shadow)));
      const half = 4 * face;
      polygon(pen, [[x - half, y, 8], [x + half, y, 8], [x + half, y, 22], [x - half, y, 22]], pen.sky.day > 0.4 ? '#2f4f86' : '#1c2c4a');
      for (let i = 1; i < 5; i++) line(pen, [x - half, y, 8 + i * 2.8], [x + half, y, 8 + i * 2.8], 0.12, '#6f8fc4');
      line(pen, [x, y, 8], [x, y, 22], 0.18, '#9fb6dd');
      break;
    }
    case 'array': {
      line(pen, [x - 5, y, 0], [x - 5, y, 2], 0.35, '#8f8a80');
      line(pen, [x + 5, y, 0], [x + 5, y, 2], 0.35, '#8f8a80');
      polygon(pen, [[x - r, y + 2.4, 1], [x + r, y + 2.4, 1], [x + r, y - 2.4, 3.4], [x - r, y - 2.4, 3.4]], pen.body === 'mars' ? '#3d4a66' : '#27437a');
      for (let i = 1; i < 6; i++) line(pen, [x - r + (2 * r * i) / 6, y + 2.4, 1], [x - r + (2 * r * i) / 6, y - 2.4, 3.4], 0.12, '#8aa2c8');
      break;
    }
    case 'reactor': {
      ellipse(pen, x, y, 0, r * 1.9, r * 1.9 * SQUASH, soil(pen.body, 8));
      ellipse(pen, x, y, 0, r * 1.35, r * 1.35 * SQUASH, soil(pen.body, -10));
      // Radiator wings glow a dull red: there is no river to cool it.
      for (const side of [-1, 1]) polygon(pen, [[x + side * 3, y, 1], [x + side * 13, y, 1], [x + side * 13, y, 8], [x + side * 3, y, 8]], pen.dark ? '#3a3735' : '#8a4a3c');
      box(pen, x, y, 6, 6, 6, '#c9c5bc', '#8f8b83');
      dome(pen, x, y, 3, 8.4, '#8f8b83', '#e7e3d9');
      ellipse(pen, x, y, 9.6, 0.6, 0.6, pen.dark || Math.sin(pen.seconds * 2 + mark) < 0 ? '#5a2a24' : '#ff5a4a');
      break;
    }
    case 'fusion': {
      ellipse(pen, x, y, 0, r * 1.15, r * 1.15 * SQUASH, '#77736b');
      box(pen, x, y, r * 1.5, r, 7, '#d9d6cd', '#9d998f');
      dome(pen, x, y, r * 0.55, 14, '#8e9aa6', '#eef4fa');
      glow(pen, x, y, 14, r, '130, 215, 255', pen.dark ? 0 : 0.6 + 0.2 * Math.sin(pen.seconds * 3 + mark));
      for (let i = 0; i < 5; i++) box(pen, x - r * 0.6 + i * r * 0.3, y + r * 0.5, 2, 0.1, 1.4, '#7fd7ff', '#7fd7ff', 2.5);
      break;
    }
    case 'pad': {
      ellipse(pen, x, y, 0, r * 1.35, r * 1.35 * SQUASH, soil(pen.body, 7));
      ellipse(pen, x, y, 0, r, r * SQUASH, '#55524d');
      ellipse(pen, x, y, 0, r * 0.72, r * 0.72 * SQUASH, '#c9c2a8');
      ellipse(pen, x, y, 0, r * 0.62, r * 0.62 * SQUASH, '#55524d');
      line(pen, [x - r * 0.4, y, 0], [x + r * 0.4, y, 0], 0.9, '#c9c2a8');
      line(pen, [x, y - r * 0.4, 0], [x, y + r * 0.4, 0], 0.9, '#c9c2a8');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const on = !pen.dark && Math.sin(pen.seconds * 3 - i) > 0.2;
        ellipse(pen, x + Math.cos(a) * r, y + Math.sin(a) * r * SQUASH, 0.4, 0.5, 0.5, on ? '#ffe27a' : '#6d6a5c');
      }
      break;
    }
    case 'lander': {
      for (const [dx, dy] of [[-1, -0.7], [1, -0.7], [-1, 0.7], [1, 0.7]] as const) {
        line(pen, [x + dx * 2.6, y + dy * 2.6, 3], [x + dx * r, y + dy * r, 0], 0.45, '#b9b4a8');
        ellipse(pen, x + dx * r, y + dy * r, 0.1, 0.9, 0.6, '#8f8a80');
      }
      box(pen, x, y, 6, 5, 3, '#d9b25a', '#a8863e', 2);
      box(pen, x, y, 4.2, 3.6, 3.4, '#e9e6de', '#b8b4aa', 5);
      box(pen, x - 0.8, y + 1.82, 1.2, 0.05, 1.1, '#2c3a4a', '#2c3a4a', 6.4);
      line(pen, [x + 1.4, y, 8.4], [x + 1.4, y, 11], 0.16, '#c9c5bc');
      break;
    }
    case 'ship': {
      for (const side of [-1, 1]) polygon(pen, [[x + side * 3.6, y, 8], [x + side * 8, y + 1, 0], [x + side * 3.6, y, 1]], '#8e939a');
      const g = pen.g;
      const s = pen.view.scale;
      const [sx, sy] = toScreen(pen.view, x, y);
      const w = 4 * s;
      const top = 30 * s * RISE;
      const steel = g.createLinearGradient(sx - w, 0, sx + w, 0);
      steel.addColorStop(0, '#e9edf1');
      steel.addColorStop(0.45, '#c2c8cf');
      steel.addColorStop(1, '#6e757e');
      g.fillStyle = steel;
      g.beginPath();
      g.moveTo(sx - w, sy);
      g.lineTo(sx - w, sy - top * 0.72);
      g.quadraticCurveTo(sx - w * 0.9, sy - top * 0.93, sx, sy - top);
      g.quadraticCurveTo(sx + w * 0.9, sy - top * 0.93, sx + w, sy - top * 0.72);
      g.lineTo(sx + w, sy);
      g.ellipse(sx, sy, w, w * 0.35, 0, 0, Math.PI);
      g.fill();
      ellipse(pen, x, y + 2, 22, 0.8, 0.8, '#2c3a4a');
      line(pen, [x - 3.6, y + 2.5, 12], [x + 3.6, y + 2.5, 12], 0.3, '#59606a');
      // Frost where the fuel is going in.
      line(pen, [x - 12, y + 7, 0.5], [x - 3, y + 2, 3], 0.6, '#d7dde4');
      break;
    }
    case 'drill': {
      ellipse(pen, x + 4, y + 2, 0, 5, 3, soil(pen.body, -14));
      for (let i = 0; i < 6; i++) ellipse(pen, x + 2 + roll(mark, i) * 6, y + 1 + roll(mark, i, 1) * 3, 0.5, 0.7, 0.55, '#dfeaf2');
      line(pen, [x - 4, y + 2, 0], [x, y, 10], 0.5, '#c9a23a');
      line(pen, [x + 4, y + 2, 0], [x, y, 10], 0.5, '#c9a23a');
      line(pen, [x, y - 4, 0], [x, y, 10], 0.5, '#a8862f');
      const dip = pen.dark ? 0 : (Math.sin(pen.seconds * 1.7 + mark) + 1) * 1.2;
      line(pen, [x, y, 10 - dip], [x, y, 0], 0.7, '#8f9298');
      box(pen, x, y, 2.2, 1.8, 2, '#d9d6cd', '#9d998f', 5 - dip * 0.6);
      glow(pen, x, y, 6, 9, '255, 240, 200', pen.dark ? 0 : Math.max(night, 0.6));
      break;
    }
    case 'tank': {
      for (const side of [-1, 1]) line(pen, [x + side * 3, y + 2, 0], [x + side * 2, y, 3], 0.4, '#8f8a80');
      const g = pen.g;
      const [sx, sy] = toScreen(pen.view, x, y, 4.6);
      const radius = r * pen.view.scale;
      const ball = g.createRadialGradient(sx - radius * 0.35, sy - radius * 0.35, radius * 0.1, sx, sy, radius);
      ball.addColorStop(0, '#f6f4ee');
      ball.addColorStop(1, '#8f8c84');
      g.fillStyle = ball;
      g.beginPath();
      g.arc(sx, sy, Math.max(0.5, radius), 0, TAU);
      g.fill();
      line(pen, [x - 4.6, y + 2, 4.6], [x + 4.6, y + 2, 4.6], 0.3, '#c9822f');
      break;
    }
    case 'printer': {
      // Walls rising course by course inside a ring, and the arm that lays them.
      ellipse(pen, x, y, 0, r, r * SQUASH, soil(pen.body, -14));
      const g = pen.g;
      const s = pen.view.scale;
      for (let k = 0; k < 6; k++) {
        const [sx, sy] = toScreen(pen.view, x, y, k * 0.55);
        const shrink = 1 - k * k * 0.008;
        g.strokeStyle = soil(pen.body, 6 + (k % 2) * 6);
        g.lineWidth = Math.max(0.6, 0.9 * s);
        g.beginPath();
        g.ellipse(sx, sy, r * 0.8 * s * shrink, r * 0.8 * s * SQUASH * shrink, 0, 0.5, TAU - 0.2);
        g.stroke();
      }
      const a = pen.dark ? 1 : pen.seconds * 0.35 + mark;
      const tip: [number, number, number] = [x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78 * SQUASH, 3.6];
      box(pen, x, y, 2.4, 2.4, 2.4, '#c9a23a', '#9b7c2b');
      line(pen, [x, y, 2.4], [(x + tip[0]) / 2, (y + tip[1]) / 2, 8.5], 0.65, '#d9b25a');
      line(pen, [(x + tip[0]) / 2, (y + tip[1]) / 2, 8.5], tip, 0.5, '#d9b25a');
      glow(pen, tip[0], tip[1], tip[2], 3, '255, 170, 90', pen.dark ? 0 : 1);
      break;
    }
    case 'dish': {
      line(pen, [x, y, 0], [x, y, 6], 0.8, '#a8a49b');
      ellipse(pen, x, y, 7.6, r, r * 0.55, '#d9d6cd');
      ellipse(pen, x + 0.6, y, 7.9, r * 0.72, r * 0.36, '#a19e96');
      line(pen, [x, y, 7.6], [x + 3, y - 1, 11], 0.18, '#d9d6cd');
      break;
    }
    case 'antenna': {
      line(pen, [x - 1.5, y, 0], [x, y, 2.5], 0.2, '#c9c5bc');
      line(pen, [x + 1.5, y, 0], [x, y, 2.5], 0.2, '#c9c5bc');
      line(pen, [x, y - 1.5, 0], [x, y, 2.5], 0.2, '#9d998f');
      break;
    }
    case 'pit': {
      ellipse(pen, x, y, 0, r * 1.2, r * 1.2 * SQUASH, soil(pen.body, 6));
      ellipse(pen, x, y, 0, r, r * SQUASH, soil(pen.body, -28));
      ellipse(pen, x, y + 3, 0, r * 0.86, r * 0.82 * SQUASH, '#0c0a09');
      if (!pen.dark) {
        // The lit streets far below, seen past the broken edge.
        glow(pen, x, y + 6, 0, r * 0.85, '255, 196, 120', 0.9);
        for (let i = 0; i < 38; i++) {
          const a = roll(mark, i, 5) * TAU;
          const far = Math.sqrt(roll(mark, i, 6)) * r * 0.62;
          ellipse(pen, x + Math.cos(a) * far, y + 6 + Math.sin(a) * far * SQUASH * 0.8, 0, 0.55, 0.4, roll(mark, i, 8) < 0.2 ? '#a8e0a0' : '#ffd9a0');
        }
      }
      // The lift on its gantry.
      line(pen, [x - r * 1.05, y, 0], [x - r * 0.55, y, 8], 0.8, '#c9a23a');
      line(pen, [x - r * 0.75, y, 0], [x - r * 0.55, y, 8], 0.8, '#c9a23a');
      const ride = pen.dark ? 6 : Math.abs(((pen.seconds * 0.7) % 12) - 6);
      line(pen, [x - r * 0.4, y, 8], [x - r * 0.4, y, ride], 0.15, '#d9d6cd');
      box(pen, x - r * 0.4, y, 3.4, 3, 2.4, '#d9d6cd', '#9d998f', ride);
      line(pen, [x - r * 0.55, y, 8], [x - r * 0.35, y, 8], 0.8, '#c9a23a');
      break;
    }
    case 'flag': {
      line(pen, [x, y, 0], [x, y, 4], 0.14, '#d9d6cd');
      polygon(pen, [[x, y, 4], [x + 2.6, y, 4], [x + 2.6, y, 2.4], [x, y, 2.4]], '#c9822f');
      break;
    }
  }
}

function drawMover(pen: Pen, mover: Mover): void {
  const at = along(mover.path, mover.speed, mover.phase, pen.seconds);
  const dx = Math.cos(at.heading);
  const dy = Math.sin(at.heading);
  const big = mover.kind !== 'buggy';
  const long = mover.kind === 'crawler' ? 8 : big ? 6.4 : 4;
  const wide = big ? 3.4 : 2.4;
  const point = (f: number, s: number, z = 0): [number, number, number] => [at.x + dx * f - dy * s, at.y + dy * f + dx * s, z];
  polygon(pen, [point(long / 2 + 0.5, wide / 2 + 0.3), point(long / 2 + 0.5, -wide / 2 - 0.3), point(-long / 2 - 0.5, -wide / 2 - 0.3), point(-long / 2 - 0.5, wide / 2 + 0.3)], 'rgba(0, 0, 0, 0.3)');
  for (const f of [-0.36, 0, 0.36]) for (const s of [-0.5, 0.5]) {
    const [wx, wy] = point(f * long, s * wide);
    ellipse(pen, wx, wy, 0.7, 0.75, 0.7, '#2b2a28');
    ellipse(pen, wx, wy, 0.7, 0.3, 0.3, '#8f8a80');
  }
  const body = mover.kind === 'hauler' ? '#c9a23a' : '#d9d6cd';
  polygon(pen, [point(long / 2, wide / 2, 1.7), point(long / 2, -wide / 2, 1.7), point(-long / 2, -wide / 2, 1.7), point(-long / 2, wide / 2, 1.7)], body);
  if (mover.kind === 'hauler') {
    polygon(pen, [point(0.4, wide / 2 - 0.2, 2.7), point(0.4, -wide / 2 + 0.2, 2.7), point(-long / 2 + 0.2, -wide / 2 + 0.2, 2.7), point(-long / 2 + 0.2, wide / 2 - 0.2, 2.7)], at.going ? '#dfeaf2' : '#7d6a35');
    polygon(pen, [point(long / 2, wide / 2 - 0.2, 3.4), point(long / 2, -wide / 2 + 0.2, 3.4), point(1, -wide / 2 + 0.2, 3.4), point(1, wide / 2 - 0.2, 3.4)], '#e9e6de');
  } else if (mover.kind === 'crawler') {
    polygon(pen, [point(long / 2 - 0.3, wide / 2 - 0.2, 4), point(long / 2 - 0.3, -wide / 2 + 0.2, 4), point(-long / 2 + 0.3, -wide / 2 + 0.2, 4), point(-long / 2 + 0.3, wide / 2 - 0.2, 4)], '#f1eee6');
    line(pen, point(long / 2 - 0.4, wide / 2 - 0.6, 3.6), point(long / 2 - 0.4, -wide / 2 + 0.6, 3.6), 0.8, '#2c3a4a');
  } else {
    drawFigure(pen, ...(point(-0.4, 0, 0).slice(0, 2) as [number, number]), 1.3, false, false, dx < 0, 0);
    line(pen, point(-long / 2, 0, 1.7), point(-long / 2, 0, 4.4), 0.15, '#d9d6cd');
  }
  if (pen.sky.day < 0.6 && at.going) {
    const [hx, hy] = point(long / 2 + 4, 0);
    glow(pen, hx, hy, 0.5, 7, '255, 244, 214', 1 - pen.sky.day * 0.6);
  }
}

/** A person: in a pressure suit outside, in their own clothes under glass. */
function drawFigure(pen: Pen, x: number, y: number, lift: number, inside: boolean, moving: boolean, left: boolean, mark: number, busy = false): void {
  // A little larger than life, so that people can be made out among the machines.
  const k = 1.35;
  const step = moving ? Math.sin(pen.seconds * 7 + mark) * 0.35 * k : 0;
  const facing = left ? -1 : 1;
  const suit = inside ? ['#c9603f', '#3f7fc9', '#5a9a5a', '#b08ad0'][mark % 4] : ['#f2f0ea', '#f2f0ea', '#e8c25a', '#e07a4a'][mark % 4];
  const legs = inside ? '#3b3f4a' : '#c9c5bc';
  line(pen, [x - 0.18 * k + step, y, lift], [x - 0.12 * k, y, lift + 0.8 * k], 0.28 * k, legs);
  line(pen, [x + 0.18 * k - step, y, lift], [x + 0.12 * k, y, lift + 0.8 * k], 0.28 * k, legs);
  line(pen, [x, y, lift + 0.85 * k], [x, y, lift + 1.45 * k], 0.62 * k, suit);
  if (!inside) line(pen, [x - facing * 0.36 * k, y, lift + 0.95 * k], [x - facing * 0.36 * k, y, lift + 1.45 * k], 0.3 * k, '#9d998f');
  const swing = busy ? Math.sin(pen.seconds * 5 + mark) * 0.3 : step * 0.6;
  line(pen, [x, y, lift + 1.3 * k], [x + facing * (0.45 * k + swing), y, lift + (busy ? 1.05 + swing * 0.6 : 0.8) * k], 0.2 * k, suit);
  ellipse(pen, x, y, lift + 1.85 * k, 0.32 * k, 0.32 * k, inside ? '#c89a72' : '#f2f0ea');
  if (!inside) ellipse(pen, x + facing * 0.1 * k, y, lift + 1.85 * k, 0.2 * k, 0.18 * k, '#c99a3a');
}

function drawWorker(pen: Pen, worker: Worker, index: number): void {
  const at = workerAt(worker, pen.seconds);
  const lift = worker.inside ? 0.8 : 0;
  const busy = !at.moving && worker.task !== 'walk';
  if (!worker.inside) ellipse(pen, at.x, at.y, 0.02, 0.75, 0.4, 'rgba(0, 0, 0, 0.32)');
  drawFigure(pen, at.x, at.y, lift, worker.inside, at.moving, at.left, index, busy);
  if (worker.task === 'weld' && Math.sin(pen.seconds * 17 + index) > -0.3) {
    glow(pen, at.x + 1.1, at.y, 1.1, 3.5, '170, 210, 255', 1);
    for (let i = 0; i < 4; i++) ellipse(pen, at.x + 1 + roll(i, Math.floor(pen.seconds * 20)) * 1.2, at.y, 0.6 + roll(i, 3, Math.floor(pen.seconds * 20)), 0.1, 0.1, '#ffe9a8');
  }
  if (worker.task === 'cargo' && at.moving) box(pen, at.x + (at.left ? -0.8 : 0.8), at.y, 0.9, 0.8, 0.8, '#c9a23a', '#8f722a', 1);
  if (worker.task === 'survey' && !at.moving) line(pen, [at.x + 1.4, at.y, 0], [at.x + 1.4, at.y, 2.2], 0.16, '#e07a4a');
  if (!worker.inside && pen.sky.day < 0.5) glow(pen, at.x + (at.left ? -1 : 1), at.y, 0.3, 4, '255, 244, 214', 1 - pen.sky.day);
}

// ---------------------------------------------------------------- the whole picture

function drawGround(pen: Pen, outpost: Outpost): void {
  const { g, view, body } = pen;
  g.fillStyle = soil(body);
  g.fillRect(0, 0, view.width, view.height);
  // Uneven shades in great patches, then craters and stones.
  const patch = 90;
  const [left, top] = toGround(view, 0, 0);
  const [right, bottom] = toGround(view, view.width, view.height);
  for (let i = Math.floor(left / patch) - 1; i <= Math.ceil(right / patch); i++) {
    for (let j = Math.floor(top / patch) - 1; j <= Math.ceil(bottom / patch); j++) {
      const t = roll(i, j, 3);
      ellipse(pen, (i + roll(i, j, 1)) * patch, (j + roll(i, j, 2)) * patch, 0, patch * (0.35 + t * 0.5), patch * (0.25 + roll(i, j, 4) * 0.35), t > 0.5 ? 'rgba(255, 240, 220, 0.022)' : 'rgba(0, 0, 0, 0.028)');
    }
  }
  // Craters: the wall towards the sun lies in shade and the far wall catches the light.
  const sx = Math.cos(pen.sky.shadow);
  const sy = Math.sin(pen.sky.shadow);
  for (let i = 0; i < outpost.craters.length; i += 3) {
    const [x, y, r] = [outpost.craters[i], outpost.craters[i + 1], outpost.craters[i + 2]];
    ellipse(pen, x, y, 0, r * 1.3, r * 1.3 * SQUASH, 'rgba(255, 245, 230, 0.07)');
    ellipse(pen, x - sx * r * 0.16, y - sy * r * 0.16, 0, r, r * SQUASH, 'rgba(255, 240, 220, 0.2)');
    ellipse(pen, x - sx * r * 0.05, y - sy * r * 0.05, 0, r * 0.92, r * 0.92 * SQUASH, soil(body, -9));
    ellipse(pen, x + sx * r * 0.22, y + sy * r * 0.22, 0, r * 0.66, r * 0.66 * SQUASH, soil(body, -2));
  }
  for (let i = 0; i < outpost.rocks.length; i += 3) {
    const [x, y, r] = [outpost.rocks[i], outpost.rocks[i + 1], outpost.rocks[i + 2]];
    if (r * view.scale < 0.5) continue;
    ellipse(pen, x + sx * r * pen.sky.long * 0.4, y + sy * r * pen.sky.long * 0.4, 0, r * 1.2, r * 0.7, 'rgba(0, 0, 0, 0.35)');
    ellipse(pen, x, y, r * 0.35, r, r * 0.7, soil(body, -13));
    ellipse(pen, x - r * 0.2, y, r * 0.55, r * 0.55, r * 0.35, soil(body, 10));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < outpost.roads.length; i += 4) {
      const a: [number, number, number] = [outpost.roads[i], outpost.roads[i + 1], 0];
      const b: [number, number, number] = [outpost.roads[i + 2], outpost.roads[i + 3], 0];
      line(pen, a, b, pass ? 5 : 8, pass ? soil(body, 5) : soil(body, -4));
    }
  }
  // Ruts.
  for (let i = 0; i < outpost.roads.length; i += 4) {
    const [ax, ay, bx, by] = outpost.roads.slice(i, i + 4);
    const far = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / far) * 1.4;
    const ny = ((bx - ax) / far) * 1.4;
    for (const side of [-1, 1]) line(pen, [ax + nx * side, ay + ny * side, 0], [bx + nx * side, by + ny * side, 0], 0.5, soil(body, -5));
  }
}

function drawTubes(pen: Pen, outpost: Outpost): void {
  for (let i = 0; i < outpost.tubes.length; i += 4) {
    const a: [number, number, number] = [outpost.tubes[i], outpost.tubes[i + 1], 1.2];
    const b: [number, number, number] = [outpost.tubes[i + 2], outpost.tubes[i + 3], 1.2];
    line(pen, [a[0], a[1] + 1.2, 0], [b[0], b[1] + 1.2, 0], 2.8, 'rgba(0, 0, 0, 0.25)');
    line(pen, a, b, 2.4, '#8f8b83');
    line(pen, [a[0], a[1], 1.8], [b[0], b[1], 1.8], 1, '#d6d3cb');
  }
}

export function sunFor(body: Body, polar: boolean, seconds: number): Pick<Sky, 'day' | 'shadow' | 'long'> {
  // A day goes by in a few minutes of watching. Near the Moon's poles the sun only circles, low down.
  if (polar) return { day: 1, shadow: (seconds / 150) * TAU + 0.6, long: 4.2 };
  const length = body === 'moon' ? 200 : 140;
  const hour = (((seconds + length * 0.3) % length) + length) % length / length;
  const high = Math.sin(hour * TAU);
  return { day: Math.min(1, Math.max(0, high * 2.4 + 0.45)), shadow: Math.PI * (1 - Math.min(1, hour * 2)), long: Math.min(3.5, 0.5 + 0.7 / Math.max(0.2, high)) };
}

export function drawOutpost(g: CanvasRenderingContext2D, view: GroundView, outpost: Outpost, body: Body, seconds: number, sky: Sky, dark: boolean): void {
  const pen: Pen = { g, view, sky, body, seconds, dark };
  drawGround(pen, outpost);

  // Shadows of everything that stands, laid flat before any of it.
  const cos = Math.cos(sky.shadow);
  const sin = Math.sin(sky.shadow);
  if (sky.day > 0.05) {
    for (const part of outpost.parts) {
      const h = heightOf(part);
      if (h < 1.5) continue;
      const w = part.kind === 'mast' ? 2 : part.kind === 'ship' ? 4 : part.kind === 'antenna' ? 0.3 : part.r * 0.75;
      const reach = h * sky.long;
      g.globalAlpha = 0.36 * sky.day;
      // A long low house throws the shadow of its whole length; round things throw one of their width.
      const [ax, ay] = part.kind === 'greenhouse' || part.kind === 'array' ? [part.r, 0] : [-sin * w, cos * w];
      const narrow = part.kind === 'greenhouse' || part.kind === 'array' ? 1 : 0.6;
      polygon(pen, [[part.x + ax, part.y + ay], [part.x + cos * reach + ax * narrow, part.y + sin * reach + ay * narrow], [part.x + cos * reach - ax * narrow, part.y + sin * reach - ay * narrow], [part.x - ax, part.y - ay]], '#000');
      g.globalAlpha = 1;
    }
  }
  if (outpost.shadow) {
    const [x, y, r] = outpost.shadow;
    const [sx, sy] = toScreen(view, x, y);
    g.save();
    g.translate(sx, sy);
    g.scale(1, SQUASH);
    const night = g.createRadialGradient(0, 0, r * view.scale * 0.7, 0, 0, r * view.scale);
    night.addColorStop(0, 'rgba(4, 6, 12, 0.88)');
    night.addColorStop(1, 'rgba(4, 6, 12, 0)');
    g.fillStyle = night;
    g.beginPath();
    g.arc(0, 0, r * view.scale, 0, TAU);
    g.fill();
    g.restore();
  }
  drawTubes(pen, outpost);

  // From the back of the picture to the front.
  const things: { y: number; draw: () => void }[] = [];
  const margin = 80;
  const seen = (x: number, y: number): boolean => {
    const [sx, sy] = toScreen(view, x, y);
    const room = margin * view.scale + 40;
    return sx > -room && sx < view.width + room && sy > -room && sy < view.height + room;
  };
  for (const part of outpost.parts) {
    if (!seen(part.x, part.y)) continue;
    // Flat things go under whatever stands on them.
    things.push({ y: part.kind === 'pad' || part.kind === 'pit' ? part.y - part.r * 1.4 : part.y + (part.kind === 'dome' ? part.r * 0.3 : 0), draw: () => drawPart(pen, part) });
  }
  for (const mover of outpost.movers) things.push({ y: along(mover.path, mover.speed, mover.phase, seconds).y, draw: () => drawMover(pen, mover) });
  outpost.workers.forEach((worker, i) => {
    const at = workerAt(worker, seconds);
    // Those under glass are drawn with their house.
    if (seen(at.x, at.y)) things.push({ y: worker.inside ? at.y + 6 : at.y, draw: () => drawWorker(pen, worker, i) });
  });
  things.sort((a, b) => a.y - b.y);
  for (const thing of things) thing.draw();

  // Night falls over the whole, and the lamps shine through it.
  if (sky.day < 1) {
    g.fillStyle = `rgba(5, 8, 20, ${0.62 * (1 - sky.day)})`;
    g.fillRect(0, 0, view.width, view.height);
    if (!dark) {
      for (const part of outpost.parts) {
        if (!seen(part.x, part.y)) continue;
        if (part.kind === 'habitat' || part.kind === 'workshop') glow(pen, part.x, part.y + part.r * 0.6, 1.5, 9, '255, 205, 130', 1 - sky.day);
        else if (part.kind === 'dome') glow(pen, part.x, part.y, 5, part.r * 1.2, '255, 214, 150', 1 - sky.day);
        else if (part.kind === 'greenhouse') glow(pen, part.x, part.y, 3, 16, '235, 110, 220', 1 - sky.day);
        else if (part.kind === 'pad' || part.kind === 'drill') glow(pen, part.x, part.y, 2, part.r * 1.4, '255, 236, 190', (1 - sky.day) * 0.7);
      }
    }
  }
  // Mars has a sky: dust in it softens the distance, and a storm hides almost everything.
  if (body === 'mars') {
    const haze = g.createLinearGradient(0, 0, 0, view.height);
    haze.addColorStop(0, `rgba(222, 160, 112, ${(0.2 + sky.dust * 0.55) * Math.max(0.2, sky.day)})`);
    haze.addColorStop(1, `rgba(206, 130, 84, ${(0.02 + sky.dust * 0.45) * Math.max(0.2, sky.day)})`);
    g.fillStyle = haze;
    g.fillRect(0, 0, view.width, view.height);
    if (sky.dust > 0.05) {
      g.fillStyle = `rgba(240, 190, 140, ${0.4 * sky.dust})`;
      for (let i = 0; i < 260; i++) {
        const x = ((roll(i, 1) * view.width + seconds * (140 + roll(i, 2) * 160)) % (view.width + 40)) - 20;
        g.fillRect(x, roll(i, 3) * view.height + Math.sin(seconds + i) * 6, 3 + roll(i, 4) * 12, 1.2);
      }
    }
  }
}

/** What stands, drives or walks under a point of the screen: its name and what it is about. */
export function pickAt(outpost: Outpost, view: GroundView, sx: number, sy: number, seconds: number): { part?: Part; mover?: Mover; worker?: Worker } | null {
  const near = (x: number, y: number, z: number, reach: number): number => {
    const [px, py] = toScreen(view, x, y, z);
    const far = Math.hypot(px - sx, py - sy);
    return far <= Math.max(8, reach * view.scale) ? far : Infinity;
  };
  let best: { part?: Part; mover?: Mover; worker?: Worker } | null = null;
  let score = Infinity;
  const take = (far: number, found: NonNullable<typeof best>) => {
    if (far < score) [score, best] = [far, found];
  };
  for (const worker of outpost.workers) {
    const at = workerAt(worker, seconds);
    // People first: they are small and what one wants to find.
    take(near(at.x, at.y, worker.inside ? 1.8 : 1.2, 2.2) * 0.4, { worker });
  }
  for (const mover of outpost.movers) {
    const at = along(mover.path, mover.speed, mover.phase, seconds);
    take(near(at.x, at.y, 1.5, 4.5) * 0.7, { mover });
  }
  for (const part of outpost.parts) {
    const r = Math.max(part.r, 3);
    take(near(part.x, part.y, Math.min(heightOf(part) * 0.5, 12), r), { part });
  }
  return best;
}
