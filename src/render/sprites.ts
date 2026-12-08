/**
 * Drawing of everything that stands on the land. Buildings are painted once and cached,
 * people and animals are drawn live so that they can move.
 */
import { BT, BUILDINGS } from '../sim/buildings.ts';
import { hash2 } from '../sim/rng.ts';
import { css, hsl, mix, scale, type RGB } from './color.ts';
import type { MakeCanvas } from './terrain.ts';

/** Resolution of cached building pictures, in pixels per tile. */
const S = 64;
const MARGIN = 0.2;
const HEADROOM = 1.2;

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Offset of the picture from the building's top left tile, in tiles. */
  ox: number;
  oy: number;
  w: number;
  h: number;
}

type Ctx = CanvasRenderingContext2D;

function poly(ctx: Ctx, points: number[], fill: string, stroke = true): void {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) ctx.stroke();
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, stroke = true): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (stroke) ctx.strokeRect(x, y, w, h);
}

function line(ctx: Ctx, points: number[], color: string, width: number): void {
  const strokeStyle = ctx.strokeStyle;
  const lineWidth = ctx.lineWidth;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.stroke();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
}

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
}

function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 7);
  ctx.fill();
}

function shadowUnder(ctx: Ctx, w: number, h: number): void {
  oval(ctx, w * 0.56, h * 0.92, w * 0.56, h * 0.17, 'rgba(25,20,10,0.28)');
}

/** A front wall with the roof seen from slightly above. */
function gable(ctx: Ctx, x: number, y: number, w: number, wall: number, rise: number, wallColor: RGB, roof: RGB): void {
  const top = y - wall;
  box(ctx, x, top, w, wall, css(wallColor));
  box(ctx, x + w * 0.72, top, w * 0.28, wall, css(scale(wallColor, 0.82)), false);
  const eave = 0.07;
  poly(ctx, [x - eave, top + 0.02, x + w * 0.18, top - rise, x + w * 0.82, top - rise, x + w + eave, top + 0.02], css(roof));
  line(ctx, [x + w * 0.18, top - rise, x + w * 0.82, top - rise], css(scale(roof, 1.25)), 0.04);
  for (let k = 1; k < 3; k++) {
    const t = k / 3;
    line(
      ctx,
      [x - eave + (w * 0.18 + eave) * t, top + 0.02 - (rise + 0.02) * t, x + w + eave - (w * 0.18 + eave) * t, top + 0.02 - (rise + 0.02) * t],
      css(scale(roof, 0.8)),
      0.02,
    );
  }
}

function door(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  box(ctx, x - w / 2, y - h, w, h, '#4a3322');
  disc(ctx, x + w * 0.25, y - h * 0.5, 0.018, '#c9a45c');
}

function window_(ctx: Ctx, x: number, y: number, w = 0.13, h = 0.13): void {
  box(ctx, x - w / 2, y - h / 2, w, h, '#3d4a58');
  line(ctx, [x, y - h / 2, x, y + h / 2], '#8d7c62', 0.015);
}

function bricks(ctx: Ctx, x: number, y: number, w: number, h: number, color: RGB, salt: number): void {
  const rows = Math.max(1, Math.round(h / 0.09));
  const rh = h / rows;
  ctx.strokeStyle = css(scale(color, 0.72), 0.55);
  ctx.lineWidth = 0.012;
  for (let r = 0; r < rows; r++) {
    for (let bx = x + (r % 2) * 0.07; bx < x + w - 0.02; bx += 0.16) {
      const shade = hash2(r, Math.round(bx * 100), salt);
      if (shade < 0.3) box(ctx, bx, y + r * rh, Math.min(0.15, x + w - bx), rh, css(scale(color, 0.9 + shade * 0.5), 0.6), false);
      ctx.beginPath();
      ctx.moveTo(bx, y + r * rh);
      ctx.lineTo(bx, y + (r + 1) * rh);
      ctx.stroke();
    }
    line(ctx, [x, y + r * rh, x + w, y + r * rh], css(scale(color, 0.72), 0.55), 0.012);
  }
}

function columns(ctx: Ctx, x: number, y: number, w: number, h: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const cx = x + (w * (i + 0.5)) / count;
    box(ctx, cx - 0.055, y - h, 0.11, h, '#ded6c4');
    box(ctx, cx - 0.08, y - h - 0.05, 0.16, 0.06, '#cfc6b2');
    box(ctx, cx - 0.075, y - 0.05, 0.15, 0.05, '#cfc6b2');
    line(ctx, [cx + 0.02, y - h + 0.02, cx + 0.02, y - 0.06], '#bfb6a2', 0.015);
  }
}

const painters: Record<number, (ctx: Ctx, accent: RGB, w: number, h: number) => void> = {
  [BT.Fire](ctx) {
    oval(ctx, 0.5, 0.68, 0.34, 0.2, 'rgba(60,44,30,0.65)');
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      oval(ctx, 0.5 + Math.cos(a) * 0.27, 0.68 + Math.sin(a) * 0.15, 0.065, 0.05, i % 2 ? '#8e887e' : '#a29c90');
    }
    line(ctx, [0.32, 0.74, 0.66, 0.6], '#5a3c26', 0.07);
    line(ctx, [0.34, 0.6, 0.68, 0.74], '#6b4a30', 0.07);
  },
  [BT.Tent](ctx, accent) {
    shadowUnder(ctx, 1, 1);
    const hide: RGB = [176, 138, 96];
    line(ctx, [0.42, 0.14, 0.6, -0.08], '#5c4028', 0.035);
    line(ctx, [0.58, 0.14, 0.4, -0.08], '#5c4028', 0.035);
    poly(ctx, [0.08, 0.88, 0.5, 0.06, 0.92, 0.88], css(hide));
    poly(ctx, [0.5, 0.06, 0.92, 0.88, 0.66, 0.9], css(scale(hide, 0.8)), false);
    poly(ctx, [0.36, 0.89, 0.5, 0.44, 0.62, 0.89], '#3b2a1c');
    line(ctx, [0.24, 0.57, 0.5, 0.34, 0.76, 0.57], css(accent), 0.045);
    line(ctx, [0.5, 0.08, 0.28, 0.88], css(scale(hide, 0.7)), 0.015);
  },
  [BT.Hut](ctx, accent) {
    shadowUnder(ctx, 1, 1);
    const wall: RGB = [142, 105, 70];
    box(ctx, 0.14, 0.52, 0.72, 0.36, css(wall));
    for (let x = 0.2; x < 0.86; x += 0.09) line(ctx, [x, 0.53, x, 0.87], css(scale(wall, 0.72)), 0.018);
    door(ctx, 0.5, 0.89, 0.18, 0.28);
    const thatch: RGB = [186, 152, 86];
    poly(ctx, [0.04, 0.56, 0.5, -0.02, 0.96, 0.56, 0.74, 0.63, 0.5, 0.58, 0.26, 0.63], css(thatch));
    poly(ctx, [0.5, -0.02, 0.96, 0.56, 0.74, 0.63, 0.62, 0.45], css(scale(thatch, 0.82)), false);
    for (let i = 0; i < 7; i++) {
      const t = 0.1 + (i / 7) * 0.8;
      line(ctx, [0.5, 0.02, 0.06 + t * 0.9, 0.56], css(scale(thatch, 0.72), 0.7), 0.012);
    }
    disc(ctx, 0.5, 0.2, 0.035, css(accent));
  },
  [BT.House](ctx, accent) {
    shadowUnder(ctx, 1, 1);
    const mud: RGB = [196, 156, 108];
    box(ctx, 0.09, 0.3, 0.82, 0.6, css(mud));
    box(ctx, 0.68, 0.3, 0.23, 0.6, css(scale(mud, 0.84)), false);
    bricks(ctx, 0.09, 0.3, 0.82, 0.6, mud, 3);
    poly(ctx, [0.05, 0.32, 0.17, 0.1, 0.83, 0.1, 0.95, 0.32], css(scale(mud, 1.12)));
    poly(ctx, [0.14, 0.28, 0.23, 0.15, 0.77, 0.15, 0.86, 0.28], css(scale(mud, 0.92)));
    for (let x = 0.18; x < 0.85; x += 0.16) disc(ctx, x, 0.37, 0.028, '#6a4a2e');
    door(ctx, 0.36, 0.9, 0.19, 0.34);
    window_(ctx, 0.7, 0.62);
    line(ctx, [0.265, 0.54, 0.455, 0.54], css(accent), 0.045);
  },
  [BT.StoneHouse](ctx, accent) {
    shadowUnder(ctx, 1, 1);
    const stone: RGB = [168, 162, 150];
    box(ctx, 0.66, -0.02, 0.13, 0.34, '#8d867a');
    gable(ctx, 0.08, 0.9, 0.84, 0.46, 0.38, stone, mix([116, 78, 62], accent, 0.25));
    bricks(ctx, 0.08, 0.44, 0.84, 0.46, stone, 5);
    door(ctx, 0.34, 0.9, 0.18, 0.32);
    window_(ctx, 0.68, 0.67, 0.17, 0.15);
  },
  [BT.Townhouse](ctx, accent) {
    shadowUnder(ctx, 2, 1);
    const plaster: RGB = [214, 198, 168];
    box(ctx, 1.46, -0.5, 0.14, 0.34, '#8a6a58');
    box(ctx, 0.36, -0.46, 0.14, 0.3, '#8a6a58');
    gable(ctx, 0.1, 0.9, 1.8, 0.88, 0.42, plaster, mix([130, 70, 54], accent, 0.3));
    const beam = '#6b4c34';
    for (const x of [0.13, 0.55, 1.0, 1.45, 1.87]) line(ctx, [x, 0.03, x, 0.89], beam, 0.045);
    line(ctx, [0.1, 0.46, 1.9, 0.46], beam, 0.05);
    for (const x of [0.34, 0.78, 1.22, 1.66]) window_(ctx, x, 0.25, 0.18, 0.18);
    door(ctx, 0.78, 0.9, 0.2, 0.34);
    for (const x of [0.34, 1.22, 1.66]) window_(ctx, x, 0.66, 0.18, 0.16);
  },
  [BT.Apartment](ctx, accent) {
    shadowUnder(ctx, 2, 2);
    const brick: RGB = [172, 108, 86];
    box(ctx, 0.16, -0.2, 1.68, 2.06, css(brick));
    box(ctx, 1.42, -0.2, 0.42, 2.06, css(scale(brick, 0.84)), false);
    box(ctx, 0.1, -0.34, 1.8, 0.18, css(mix([90, 92, 98], accent, 0.25)));
    box(ctx, 0.4, -0.52, 0.28, 0.18, '#77787c');
    box(ctx, 1.3, -0.48, 0.16, 0.14, '#77787c');
    for (let row = 0; row < 4; row++) {
      const y = 0.06 + row * 0.4;
      for (let col = 0; col < 5; col++) window_(ctx, 0.36 + col * 0.32, y, 0.17, 0.2);
      line(ctx, [0.16, y + 0.2, 1.84, y + 0.2], css(scale(brick, 1.18)), 0.025);
    }
    door(ctx, 1.0, 1.86, 0.28, 0.34);
  },
  [BT.Granary](ctx) {
    shadowUnder(ctx, 1, 1);
    for (const x of [0.2, 0.5, 0.8]) line(ctx, [x, 0.68, x, 0.92], '#5c3f28', 0.07);
    const plank: RGB = [160, 122, 78];
    box(ctx, 0.13, 0.28, 0.74, 0.44, css(plank));
    for (let y = 0.37; y < 0.7; y += 0.09) line(ctx, [0.13, y, 0.87, y], css(scale(plank, 0.72)), 0.016);
    poly(ctx, [0.04, 0.32, 0.5, -0.04, 0.96, 0.32], '#c2a05a');
    poly(ctx, [0.5, -0.04, 0.96, 0.32, 0.7, 0.32], '#a4853f', false);
    box(ctx, 0.4, 0.4, 0.2, 0.2, '#4a3322');
    line(ctx, [0.3, 0.92, 0.44, 0.7], '#7a5a38', 0.03);
  },
  [BT.Well](ctx) {
    shadowUnder(ctx, 1, 1);
    line(ctx, [0.25, 0.72, 0.25, 0.24], '#6b4c34', 0.06);
    line(ctx, [0.75, 0.72, 0.75, 0.24], '#6b4c34', 0.06);
    oval(ctx, 0.5, 0.72, 0.32, 0.17, '#9c968a');
    box(ctx, 0.18, 0.62, 0.64, 0.12, '#8b857a', false);
    oval(ctx, 0.5, 0.62, 0.32, 0.15, '#b6b0a2');
    oval(ctx, 0.5, 0.62, 0.22, 0.095, '#28485c');
    line(ctx, [0.25, 0.34, 0.75, 0.34], '#6b4c34', 0.045);
    line(ctx, [0.52, 0.34, 0.52, 0.5], '#d9cfae', 0.012);
    box(ctx, 0.46, 0.48, 0.12, 0.1, '#7a5330');
    poly(ctx, [0.1, 0.28, 0.5, 0.02, 0.9, 0.28], '#9a5a42');
  },
  [BT.Kiln](ctx) {
    shadowUnder(ctx, 1, 1);
    ctx.fillStyle = '#b4714c';
    ctx.beginPath();
    ctx.ellipse(0.5, 0.84, 0.36, 0.56, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8f5538';
    ctx.beginPath();
    ctx.ellipse(0.58, 0.84, 0.28, 0.46, 0, 1.45 * Math.PI, 0);
    ctx.lineTo(0.58, 0.84);
    ctx.fill();
    box(ctx, 0.43, 0.2, 0.14, 0.14, '#7c4a32');
    ctx.fillStyle = '#2c1a10';
    ctx.beginPath();
    ctx.ellipse(0.46, 0.84, 0.13, 0.2, 0, Math.PI, 0);
    ctx.fill();
    oval(ctx, 0.46, 0.82, 0.08, 0.05, '#e8852c');
    oval(ctx, 0.84, 0.86, 0.07, 0.09, '#c4825a');
    oval(ctx, 0.93, 0.9, 0.055, 0.07, '#a96844');
  },
  [BT.Forge](ctx) {
    shadowUnder(ctx, 1, 1);
    box(ctx, 0.62, -0.16, 0.22, 0.62, '#77706a');
    box(ctx, 0.59, -0.2, 0.28, 0.07, '#5e5852');
    box(ctx, 0.1, 0.42, 0.8, 0.48, '#8e867c');
    bricks(ctx, 0.1, 0.42, 0.8, 0.48, [142, 134, 124], 9);
    poly(ctx, [0.03, 0.48, 0.18, 0.18, 0.72, 0.18, 0.84, 0.48], '#5a4236');
    box(ctx, 0.17, 0.56, 0.4, 0.34, '#2a1c14');
    oval(ctx, 0.37, 0.82, 0.13, 0.07, '#f08c2a');
    oval(ctx, 0.37, 0.82, 0.06, 0.035, '#ffd870');
    poly(ctx, [0.64, 0.74, 0.88, 0.74, 0.82, 0.8, 0.79, 0.8, 0.8, 0.9, 0.7, 0.9, 0.71, 0.8, 0.67, 0.78], '#3a3c42');
  },
  [BT.Pen](ctx) {
    oval(ctx, 1, 1.1, 0.9, 0.7, 'rgba(120,96,60,0.4)');
    const wood = '#7d5a37';
    for (let x = 0.08; x <= 1.93; x += 0.23) {
      line(ctx, [x, 0.22, x, 0.02], wood, 0.055);
      line(ctx, [x, 1.92, x, 1.7], wood, 0.055);
    }
    for (let y = 0.22; y <= 1.9; y += 0.28) {
      line(ctx, [0.08, y, 0.08, y - 0.2], wood, 0.055);
      line(ctx, [1.92, y, 1.92, y - 0.2], wood, 0.055);
    }
    for (const dy of [0.07, 0.14]) {
      line(ctx, [0.08, dy, 1.92, dy], wood, 0.028);
      line(ctx, [0.08, 1.7 + dy, 0.8, 1.7 + dy], wood, 0.028);
      line(ctx, [1.2, 1.7 + dy, 1.92, 1.7 + dy], wood, 0.028);
      line(ctx, [0.08, dy, 0.08, 1.7 + dy], wood, 0.028);
      line(ctx, [1.92, dy, 1.92, 1.7 + dy], wood, 0.028);
    }
    box(ctx, 0.24, 0.3, 0.5, 0.14, '#6a4b2e');
    box(ctx, 0.27, 0.32, 0.44, 0.07, '#8fa04c', false);
  },
  [BT.Shrine](ctx, accent) {
    shadowUnder(ctx, 1, 1);
    oval(ctx, 0.5, 0.8, 0.36, 0.14, '#9d978b');
    poly(ctx, [0.36, 0.8, 0.38, 0.18, 0.48, 0.04, 0.62, 0.16, 0.65, 0.8], '#b3ada0');
    poly(ctx, [0.55, 0.1, 0.62, 0.16, 0.65, 0.8, 0.54, 0.8], '#969084', false);
    ctx.strokeStyle = css(accent);
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.arc(0.5, 0.34, 0.09, 0, 7);
    ctx.stroke();
    disc(ctx, 0.5, 0.34, 0.025, css(accent));
    line(ctx, [0.4, 0.54, 0.6, 0.54], css(accent), 0.03);
    for (const [x, c] of [
      [0.24, '#c05848'],
      [0.31, '#d9b457'],
      [0.74, '#e8e0cc'],
    ] as [number, string][])
      disc(ctx, x, 0.8, 0.035, c);
  },
  [BT.Temple](ctx, accent) {
    shadowUnder(ctx, 3, 2);
    box(ctx, 0.06, 1.7, 2.88, 0.2, '#c3bba8');
    box(ctx, 0.18, 1.52, 2.64, 0.2, '#cdc5b2');
    box(ctx, 0.3, 1.34, 2.4, 0.2, '#d6cebb');
    box(ctx, 0.42, 0.52, 2.16, 0.84, '#8f877a');
    box(ctx, 1.3, 0.74, 0.4, 0.62, '#3a2c20');
    columns(ctx, 0.36, 1.35, 0.98, 0.78, 3);
    columns(ctx, 1.66, 1.35, 0.98, 0.78, 3);
    box(ctx, 0.28, 0.4, 2.44, 0.15, '#ded6c4');
    poly(ctx, [0.22, 0.42, 1.5, -0.3, 2.78, 0.42], '#d2c9b4');
    poly(ctx, [0.52, 0.34, 1.5, -0.18, 2.48, 0.34], css(mix([190, 172, 140], accent, 0.45)));
    disc(ctx, 1.5, 0.14, 0.11, '#e4c15a');
    disc(ctx, 1.5, 0.14, 0.05, css(accent));
    line(ctx, [1.5, -0.3, 1.5, -0.5], '#e4c15a', 0.05);
    disc(ctx, 1.5, -0.52, 0.055, '#e4c15a');
  },
  [BT.Market](ctx, accent) {
    ctx.fillStyle = 'rgba(190,174,142,0.9)';
    ctx.fillRect(0.04, 0.1, 1.92, 1.84);
    for (let y = 0.1; y < 1.9; y += 0.23) {
      for (let x = 0.04 + (Math.round(y * 10) % 2) * 0.12; x < 1.9; x += 0.3) {
        ctx.strokeStyle = 'rgba(130,114,88,0.35)';
        ctx.strokeRect(x, y, 0.28, 0.21);
      }
    }
    const stall = (x: number, y: number, color: RGB, wares: string[]) => {
      line(ctx, [x + 0.05, y + 0.52, x + 0.05, y + 0.12], '#6b4c34', 0.04);
      line(ctx, [x + 0.73, y + 0.52, x + 0.73, y + 0.12], '#6b4c34', 0.04);
      box(ctx, x + 0.03, y + 0.34, 0.72, 0.17, '#8d6a44');
      wares.forEach((w, i) => disc(ctx, x + 0.15 + i * 0.16, y + 0.33, 0.062, w));
      for (let i = 0; i < 6; i++) {
        poly(
          ctx,
          [x + i * 0.13, y + 0.1, x + (i + 1) * 0.13, y + 0.1, x + (i + 1) * 0.13, y - 0.1, x + i * 0.13, y - 0.1],
          i % 2 ? '#ece4d0' : css(color),
          false,
        );
      }
      ctx.strokeRect(x, y - 0.1, 0.78, 0.2);
    };
    stall(0.14, 0.34, accent, ['#c8503c', '#c8503c', '#d9b457', '#7ea04a']);
    stall(1.08, 0.34, [86, 128, 150], ['#a8b4c0', '#a8b4c0', '#c09060', '#e8e0cc']);
    stall(0.2, 1.2, [150, 104, 56], ['#b4714c', '#b4714c', '#b4714c', '#d9b457']);
    stall(1.04, 1.26, scale(accent, 0.75), ['#e8e0cc', '#7a5a38', '#3fa98a', '#c8503c']);
  },
  [BT.School](ctx, accent) {
    shadowUnder(ctx, 2, 1);
    const brick: RGB = [180, 122, 94];
    box(ctx, 1.36, -0.56, 0.36, 0.72, '#cfc4aa');
    poly(ctx, [1.3, -0.52, 1.54, -0.8, 1.78, -0.52], css(accent));
    ctx.fillStyle = '#3d3328';
    ctx.beginPath();
    ctx.arc(1.54, -0.28, 0.1, Math.PI, 0);
    ctx.lineTo(1.64, -0.1);
    ctx.lineTo(1.44, -0.1);
    ctx.fill();
    disc(ctx, 1.54, -0.2, 0.055, '#d9b457');
    gable(ctx, 0.1, 0.9, 1.8, 0.58, 0.38, brick, [92, 82, 82]);
    bricks(ctx, 0.1, 0.32, 1.8, 0.58, brick, 13);
    for (const x of [0.34, 0.66, 1.34, 1.66]) window_(ctx, x, 0.58, 0.18, 0.26);
    door(ctx, 1.0, 0.9, 0.26, 0.4);
  },
  [BT.Library](ctx, accent) {
    shadowUnder(ctx, 2, 2);
    box(ctx, 0.1, 1.68, 1.8, 0.2, '#c3bba8');
    box(ctx, 0.2, 0.62, 1.6, 1.06, '#d4c9ae');
    ctx.fillStyle = css(mix([96, 140, 128], accent, 0.3));
    ctx.beginPath();
    ctx.ellipse(1, 0.4, 0.58, 0.56, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    line(ctx, [1, -0.16, 1, -0.38], '#e4c15a', 0.05);
    disc(ctx, 1, -0.4, 0.05, '#e4c15a');
    box(ctx, 0.12, 0.4, 1.76, 0.24, '#e0d7c2');
    line(ctx, [0.4, 0.52, 1.6, 0.52], '#8d7c62', 0.03);
    box(ctx, 0.82, 1.06, 0.36, 0.62, '#4a3322');
    for (const x of [0.4, 1.6]) window_(ctx, x, 1.1, 0.18, 0.5);
    columns(ctx, 0.26, 1.68, 0.56, 0.98, 2);
    columns(ctx, 1.18, 1.68, 0.56, 0.98, 2);
  },
  [BT.Mill](ctx) {
    shadowUnder(ctx, 1, 1);
    gable(ctx, 0.04, 0.9, 0.68, 0.52, 0.36, [172, 156, 130], [120, 84, 56]);
    bricks(ctx, 0.04, 0.38, 0.68, 0.52, [172, 156, 130], 17);
    door(ctx, 0.26, 0.9, 0.17, 0.3);
    window_(ctx, 0.52, 0.58);
  },
  [BT.Monument](ctx, accent) {
    shadowUnder(ctx, 3, 3);
    const stone: RGB = [212, 198, 164];
    for (let i = 0; i < 4; i++) {
      const inset = i * 0.3;
      const y = 2.5 - i * 0.34;
      box(ctx, 0.08 + inset, y, 2.84 - inset * 2, 0.38, css(scale(stone, 0.92 + i * 0.03)));
      box(ctx, 2.92 - inset - 0.5, y, 0.5, 0.38, css(scale(stone, 0.76 + i * 0.03)), false);
    }
    poly(ctx, [1.26, 1.5, 1.34, -0.34, 1.5, -0.6, 1.66, -0.34, 1.74, 1.5], css(scale(stone, 1.08)));
    poly(ctx, [1.5, -0.6, 1.66, -0.34, 1.74, 1.5, 1.5, 1.5], css(scale(stone, 0.82)), false);
    poly(ctx, [1.34, -0.34, 1.5, -0.6, 1.66, -0.34], '#e4c15a');
    for (let y = 0; y < 1.3; y += 0.22) line(ctx, [1.42, y, 1.56, y], css(accent), 0.04);
    box(ctx, 1.34, 2.58, 0.32, 0.3, '#4a3b28');
  },
  [BT.Workshop](ctx, accent) {
    shadowUnder(ctx, 1, 1);
    box(ctx, 0.14, 0.34, 0.72, 0.52, '#4e3a28');
    for (const x of [0.14, 0.86]) line(ctx, [x, 0.9, x, 0.34], '#6b4c34', 0.075);
    poly(ctx, [0.02, 0.4, 0.14, 0.08, 0.86, 0.08, 0.98, 0.4], css(mix([140, 100, 66], accent, 0.2)));
    for (let x = 0.24; x < 0.9; x += 0.14) line(ctx, [x, 0.1, x + (x - 0.5) * 0.14, 0.38], 'rgba(60,40,24,0.6)', 0.016);
    box(ctx, 0.24, 0.66, 0.52, 0.09, '#a9804e');
    line(ctx, [0.3, 0.75, 0.3, 0.9], '#7a5a38', 0.045);
    line(ctx, [0.7, 0.75, 0.7, 0.9], '#7a5a38', 0.045);
    ctx.strokeStyle = '#9c968a';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.arc(0.64, 0.5, 0.1, 0, 7);
    ctx.stroke();
    line(ctx, [0.32, 0.46, 0.42, 0.62], '#c8c4ba', 0.035);
    box(ctx, 0.26, 0.4, 0.14, 0.08, '#8e887e');
  },
  [BT.Hospital](ctx) {
    shadowUnder(ctx, 2, 2);
    const white: RGB = [232, 228, 218];
    gable(ctx, 0.1, 1.86, 1.8, 1.3, 0.5, white, [58, 132, 128]);
    for (let row = 0; row < 2; row++) for (const x of [0.38, 0.74, 1.26, 1.62]) window_(ctx, x, 0.84 + row * 0.46, 0.2, 0.24);
    door(ctx, 1.0, 1.86, 0.3, 0.44);
    // A healing leaf above the entrance.
    ctx.fillStyle = '#3a8480';
    ctx.beginPath();
    ctx.moveTo(1, 0.62);
    ctx.quadraticCurveTo(1.22, 0.78, 1, 1.06);
    ctx.quadraticCurveTo(0.78, 0.78, 1, 0.62);
    ctx.fill();
    line(ctx, [1, 0.72, 1, 1.14], '#e8e4da', 0.025);
  },
  [BT.Factory](ctx, accent) {
    shadowUnder(ctx, 3, 2);
    const brick: RGB = [158, 90, 70];
    for (const x of [2.34, 2.66]) {
      box(ctx, x, -0.7, 0.2, 1.4, css(scale(brick, 0.86)));
      box(ctx, x - 0.03, -0.76, 0.26, 0.09, '#4e342a');
      line(ctx, [x, -0.5, x + 0.2, -0.5], '#e0d7c2', 0.04);
    }
    box(ctx, 0.08, 0.7, 2.84, 1.18, css(brick));
    bricks(ctx, 0.08, 0.7, 2.84, 1.18, brick, 19);
    for (let i = 0; i < 4; i++) {
      const x = 0.08 + i * 0.55;
      poly(ctx, [x, 0.72, x + 0.55, 0.72, x + 0.55, 0.26], '#6c7078');
      poly(ctx, [x + 0.49, 0.68, x + 0.55, 0.68, x + 0.55, 0.32], '#a8c4d8', false);
    }
    for (let i = 0; i < 6; i++) window_(ctx, 0.36 + i * 0.44, 1.14, 0.22, 0.3);
    box(ctx, 1.24, 1.42, 0.5, 0.46, '#3d3328');
    line(ctx, [0.08, 0.84, 2.92, 0.84], css(accent), 0.06);
  },
};

const cache = new Map<string, Sprite>();

export function clearSprites(): void {
  cache.clear();
}

export function buildingSprite(make: MakeCanvas, type: number, hue: number): Sprite {
  const key = `${type}:${Math.round(hue / 6)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const info = BUILDINGS[type];
  const w = info.w + MARGIN * 2;
  const h = info.h + HEADROOM;
  const canvas = make(Math.ceil(w * S), Math.ceil(h * S));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(S, S);
  ctx.translate(MARGIN, HEADROOM);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(48,32,20,0.55)';
  ctx.lineWidth = 0.022;
  painters[type]?.(ctx, hsl(hue, 52, 46), info.w, info.h);
  const sprite = { canvas, ox: -MARGIN, oy: -HEADROOM, w, h };
  cache.set(key, sprite);
  return sprite;
}

/** Places where smoke rises, as offsets in tiles from the building's top left corner. */
export const SMOKE: Record<number, [number, number][]> = {
  [BT.Tent]: [[0.5, 0]],
  [BT.Hut]: [[0.5, -0.04]],
  [BT.StoneHouse]: [[0.72, -0.06]],
  [BT.Townhouse]: [
    [0.43, -0.5],
    [1.53, -0.54],
  ],
  [BT.Kiln]: [[0.5, 0.18]],
  [BT.Forge]: [[0.73, -0.22]],
  [BT.Factory]: [
    [2.44, -0.8],
    [2.76, -0.8],
  ],
};

/** Window and doorway spots that glow after dark, as [x, y, radius] in tiles. */
export const LIGHTS: Record<number, [number, number, number][]> = {
  [BT.Tent]: [[0.5, 0.72, 0.16]],
  [BT.Hut]: [[0.5, 0.76, 0.16]],
  [BT.House]: [[0.7, 0.62, 0.1]],
  [BT.StoneHouse]: [[0.68, 0.67, 0.11]],
  [BT.Townhouse]: [
    [0.34, 0.25, 0.1],
    [1.22, 0.25, 0.1],
    [1.66, 0.66, 0.1],
  ],
  [BT.Apartment]: [
    [0.36, 0.06, 0.1],
    [1.32, 0.06, 0.1],
    [0.68, 0.46, 0.1],
    [1.64, 0.46, 0.1],
    [0.36, 0.86, 0.1],
    [1.0, 0.86, 0.1],
    [1.64, 1.26, 0.1],
    [0.68, 1.26, 0.1],
  ],
  [BT.School]: [[0.34, 0.58, 0.11]],
  [BT.Library]: [
    [0.4, 1.1, 0.14],
    [1.6, 1.1, 0.14],
  ],
  [BT.Hospital]: [
    [0.38, 0.84, 0.12],
    [1.26, 1.3, 0.12],
    [1.62, 0.84, 0.12],
  ],
  [BT.Forge]: [[0.37, 0.78, 0.2]],
  [BT.Kiln]: [[0.46, 0.8, 0.13]],
  [BT.Temple]: [[1.5, 1.02, 0.24]],
  [BT.Factory]: [
    [0.8, 1.14, 0.12],
    [1.68, 1.14, 0.12],
    [2.56, 1.14, 0.12],
  ],
};

export function drawFlame(ctx: Ctx, x: number, y: number, size: number, time: number, seed: number): void {
  const flicker = Math.sin(time * 0.011 + seed) * 0.12 + Math.sin(time * 0.023 + seed * 3) * 0.08;
  const h = size * (1 + flicker);
  const tongue = (dx: number, s: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + dx - size * 0.28 * s, y);
    ctx.quadraticCurveTo(x + dx - size * 0.3 * s, y - h * 0.45 * s, x + dx + flicker * size * 0.5, y - h * s);
    ctx.quadraticCurveTo(x + dx + size * 0.34 * s, y - h * 0.4 * s, x + dx + size * 0.28 * s, y);
    ctx.closePath();
    ctx.fill();
  };
  tongue(0, 1, 'rgba(236,110,30,0.92)');
  tongue(size * 0.05, 0.66, 'rgba(250,180,50,0.95)');
  tongue(-size * 0.04, 0.36, 'rgba(255,236,150,0.95)');
}

export function drawSmoke(ctx: Ctx, x: number, y: number, size: number, time: number, seed: number): void {
  for (let i = 0; i < 4; i++) {
    const t = (time * 0.00025 + i / 4 + hash2(seed, i, 5)) % 1;
    const alpha = 0.3 * (1 - t) * Math.min(1, t * 5);
    disc(ctx, x + Math.sin(t * 4 + seed) * size * 0.4 + t * size * 0.9, y - t * size * 2.4, size * (0.2 + t * 0.42), `rgba(222,218,210,${alpha})`);
  }
}

export type Pose = 'stand' | 'walk' | 'sit' | 'lie' | 'chop' | 'bend' | 'fish' | 'hunt' | 'talk' | 'play' | 'kneel' | 'read' | 'dance' | 'mourn';

export interface Figure {
  /** Feet position on screen. */
  x: number;
  y: number;
  /** Height of a standing figure in pixels. */
  h: number;
  facing: number;
  pose: Pose;
  /** Animation clock, offset per person. */
  t: number;
  skin: string;
  hair: string;
  longHair: boolean;
  tunic: string;
  trousers: string;
  elder: boolean;
  /** Colour of a load carried on the back, if any. */
  load?: string;
  /** Held implement. */
  held?: 'axe' | 'pick' | 'hammer' | 'spear' | 'bow' | 'rod' | 'basket' | 'book' | 'staff';
  /** A baby held in the arms. */
  baby?: string;
  detail: boolean;
}

export function drawFigure(ctx: Ctx, f: Figure): void {
  const h = f.h;
  const dir = f.facing >= 0 ? 1 : -1;
  const lw = Math.max(1, h * 0.095);
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (f.pose === 'lie') {
    oval(ctx, 0, h * 0.02, h * 0.5, h * 0.12, 'rgba(20,16,10,0.22)');
    ctx.strokeStyle = f.tunic;
    ctx.lineWidth = h * 0.26;
    ctx.beginPath();
    ctx.moveTo(-dir * h * 0.14, -h * 0.1);
    ctx.lineTo(dir * h * 0.2, -h * 0.1);
    ctx.stroke();
    // A sleeping hide over the legs.
    ctx.strokeStyle = 'rgba(132,100,68,0.96)';
    ctx.lineWidth = h * 0.28;
    ctx.beginPath();
    ctx.moveTo(-dir * h * 0.36, -h * 0.09);
    ctx.lineTo(dir * h * 0.02, -h * 0.09);
    ctx.stroke();
    disc(ctx, dir * h * 0.36, -h * 0.13, h * 0.135, f.skin);
    ctx.fillStyle = f.hair;
    ctx.beginPath();
    ctx.arc(dir * h * 0.37, -h * 0.15, h * 0.14, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    if (f.detail && h > 16) {
      ctx.fillStyle = 'rgba(240,244,255,0.85)';
      ctx.font = `${Math.round(h * 0.28)}px Georgia, serif`;
      const rise = (f.t * 0.0004) % 1;
      ctx.globalAlpha = 1 - rise;
      ctx.fillText('z', dir * h * 0.4 + rise * h * 0.14, -h * 0.34 - rise * h * 0.34);
    }
    ctx.restore();
    return;
  }

  oval(ctx, h * 0.05, 0, h * 0.24, h * 0.085, 'rgba(20,16,10,0.28)');

  const swing = f.pose === 'walk' ? Math.sin(f.t * 0.012) : 0;
  let hipY = -h * 0.36;
  let lean = 0;
  let bob = 0;
  if (f.pose === 'sit') hipY = -h * 0.14;
  if (f.pose === 'kneel' || f.pose === 'mourn') hipY = -h * 0.2;
  if (f.pose === 'bend') lean = h * (0.17 + Math.sin(f.t * 0.005) * 0.035);
  if (f.pose === 'walk') bob = -Math.abs(Math.cos(f.t * 0.012)) * h * 0.035;
  if (f.pose === 'play') bob = -Math.abs(Math.sin(f.t * 0.009)) * h * 0.16;
  if (f.pose === 'dance') bob = -Math.abs(Math.sin(f.t * 0.007)) * h * 0.09;
  const stoop = f.elder ? h * 0.05 : 0;
  const shoulderX = dir * (lean + stoop);
  const shoulderY = hipY - h * 0.27 + (f.pose === 'bend' ? h * 0.08 : 0) + bob;
  const headY = shoulderY - h * 0.17 + (f.pose === 'mourn' ? h * 0.06 : 0);
  const headX = shoulderX + dir * (f.pose === 'mourn' || f.pose === 'read' ? h * 0.05 : 0);
  hipY += bob;

  // Legs
  ctx.strokeStyle = f.trousers;
  ctx.lineWidth = lw;
  ctx.beginPath();
  if (f.pose === 'sit') {
    ctx.moveTo(0, hipY);
    ctx.lineTo(dir * h * 0.2, hipY + h * 0.02);
    ctx.lineTo(dir * h * 0.2, 0);
  } else if (f.pose === 'kneel' || f.pose === 'mourn') {
    ctx.moveTo(0, hipY);
    ctx.lineTo(dir * h * 0.11, -h * 0.02);
    ctx.lineTo(-dir * h * 0.12, 0);
  } else {
    const spread = h * 0.09;
    ctx.moveTo(0, hipY);
    ctx.lineTo(swing * h * 0.19 - (f.pose === 'walk' ? 0 : spread), bob * 0.3);
    ctx.moveTo(0, hipY);
    ctx.lineTo(-swing * h * 0.19 + (f.pose === 'walk' ? 0 : spread), bob * 0.3);
  }
  ctx.stroke();

  // Load on the back, behind the body.
  if (f.load) {
    oval(ctx, shoulderX - dir * h * 0.19, shoulderY + h * 0.07, h * 0.15, h * 0.17, f.load);
    if (f.detail) {
      ctx.strokeStyle = 'rgba(60,40,22,0.8)';
      ctx.lineWidth = Math.max(1, h * 0.028);
      ctx.beginPath();
      ctx.ellipse(shoulderX - dir * h * 0.19, shoulderY + h * 0.07, h * 0.15, h * 0.17, 0, 0, 7);
      ctx.stroke();
    }
  }

  // Tunic
  const shoulder = h * 0.12;
  const hem = h * 0.145;
  const hemY = hipY + h * 0.07;
  ctx.fillStyle = f.tunic;
  ctx.beginPath();
  ctx.moveTo(shoulderX - shoulder, shoulderY);
  ctx.quadraticCurveTo(shoulderX, shoulderY - h * 0.07, shoulderX + shoulder, shoulderY);
  ctx.lineTo(hem, hemY);
  ctx.lineTo(-hem, hemY);
  ctx.closePath();
  ctx.fill();
  if (f.detail) {
    ctx.strokeStyle = 'rgba(30,20,12,0.5)';
    ctx.lineWidth = Math.max(0.6, h * 0.025);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(50,32,18,0.7)';
    ctx.beginPath();
    ctx.moveTo((shoulderX * 0.25 - hem) * 0.78, hipY - h * 0.01);
    ctx.lineTo((shoulderX * 0.25 + hem) * 0.78, hipY - h * 0.01);
    ctx.stroke();
  }

  // Arms
  const armY = shoulderY + h * 0.04;
  const reach = h * 0.27;
  let front: [number, number] = [shoulderX + dir * h * 0.09 - swing * h * 0.15, armY + reach * 0.9];
  let back: [number, number] = [shoulderX - dir * h * 0.09 + swing * h * 0.15, armY + reach * 0.9];
  let toolAngle = 0;
  if (f.pose === 'chop') {
    const cycle = (f.t * 0.0016) % 1;
    toolAngle = cycle < 0.65 ? -2.1 + cycle * 0.3 : -1.9 + (cycle - 0.65) * 7.4;
    front = [shoulderX + dir * Math.cos(toolAngle) * reach, armY + Math.sin(toolAngle) * reach];
    back = [front[0] - dir * h * 0.03, front[1] + h * 0.03];
  } else if (f.pose === 'bend') {
    const reachDown = Math.sin(f.t * 0.006) * h * 0.06;
    front = [shoulderX + dir * h * 0.17 + reachDown, -h * 0.1];
    back = [shoulderX + dir * h * 0.05 - reachDown, -h * 0.16];
  } else if (f.pose === 'fish') {
    front = [shoulderX + dir * h * 0.24, armY + h * 0.1];
    back = [shoulderX + dir * h * 0.12, armY + h * 0.17];
  } else if (f.pose === 'hunt') {
    front = [shoulderX + dir * h * 0.2, armY + h * 0.08 - swing * h * 0.03];
  } else if (f.pose === 'talk') {
    const g = Math.sin(f.t * 0.004);
    front = [shoulderX + dir * h * 0.23, armY + h * (0.14 - Math.max(0, g) * 0.16)];
  } else if (f.pose === 'play' || f.pose === 'dance') {
    const g = Math.sin(f.t * 0.009);
    front = [shoulderX + h * 0.25, armY - h * (0.12 + g * 0.1)];
    back = [shoulderX - h * 0.25, armY - h * (0.12 - g * 0.1)];
  } else if (f.pose === 'kneel') {
    front = [shoulderX + dir * h * 0.18, armY + h * 0.06];
    back = [front[0] - dir * h * 0.02, front[1]];
  } else if (f.pose === 'read') {
    front = [shoulderX + dir * h * 0.2, armY + h * 0.13];
    back = [shoulderX + dir * h * 0.08, armY + h * 0.17];
  } else if (f.pose === 'sit') {
    const bite = Math.max(0, Math.sin(f.t * 0.003));
    front = [shoulderX + dir * h * (0.17 - bite * 0.1), armY + h * (0.18 - bite * 0.2)];
  }
  if (f.baby) {
    front = [shoulderX + dir * h * 0.17, armY + h * 0.15];
    back = [shoulderX + dir * h * 0.08, armY + h * 0.2];
  }
  ctx.strokeStyle = f.skin;
  ctx.lineWidth = Math.max(1, h * 0.07);
  ctx.beginPath();
  ctx.moveTo(shoulderX - dir * shoulder * 0.7, armY);
  ctx.lineTo(back[0], back[1]);
  ctx.moveTo(shoulderX + dir * shoulder * 0.7, armY);
  ctx.lineTo(front[0], front[1]);
  ctx.stroke();

  // Head
  const r = h * 0.15;
  disc(ctx, headX, headY, r, f.skin);
  ctx.fillStyle = f.hair;
  ctx.beginPath();
  ctx.arc(headX, headY - r * 0.12, r * 1.06, Math.PI * (dir > 0 ? 0.78 : 0.96), Math.PI * (dir > 0 ? 2.04 : 2.22));
  ctx.closePath();
  ctx.fill();
  if (f.longHair) {
    ctx.beginPath();
    ctx.ellipse(headX - dir * r * 0.82, headY + r * 0.48, r * 0.42, r * 0.95, dir * 0.15, 0, 7);
    ctx.fill();
  }
  if (f.detail && h > 24) {
    disc(ctx, headX + dir * r * 0.5, headY + r * 0.1, Math.max(0.7, r * 0.12), '#241a12');
    disc(ctx, headX + dir * r * 0.05, headY + r * 0.1, Math.max(0.7, r * 0.12), '#241a12');
  }
  if (f.baby) {
    disc(ctx, front[0] - dir * h * 0.02, front[1] - h * 0.02, h * 0.085, '#e6d9bd');
    disc(ctx, front[0], front[1] - h * 0.08, h * 0.06, f.baby);
  }

  // Held things
  if (f.held) drawHeld(ctx, f, front, toolAngle, dir, h);
  ctx.restore();
}

function drawHeld(ctx: Ctx, f: Figure, hand: [number, number], angle: number, dir: number, h: number): void {
  const wood = '#7a5230';
  const stone = '#b9bcc2';
  const [x, y] = hand;
  const w = Math.max(1, h * 0.045);
  if (f.held === 'axe' || f.held === 'pick' || f.held === 'hammer') {
    const a = f.pose === 'chop' ? angle : -1.2;
    const ex = x + dir * Math.cos(a) * h * 0.24;
    const ey = y + Math.sin(a) * h * 0.24;
    line(ctx, [x, y, ex, ey], wood, w);
    const nx = -Math.sin(a) * dir;
    const ny = Math.cos(a);
    if (f.held === 'pick') line(ctx, [ex - nx * h * 0.11, ey - ny * h * 0.11, ex + nx * h * 0.11, ey + ny * h * 0.11], stone, w * 1.2);
    else if (f.held === 'hammer') line(ctx, [ex - nx * h * 0.05, ey - ny * h * 0.05, ex + nx * h * 0.05, ey + ny * h * 0.05], '#6a6e76', w * 2.4);
    else line(ctx, [ex, ey, ex + nx * h * 0.1, ey + ny * h * 0.1], stone, w * 2);
  } else if (f.held === 'spear' || f.held === 'staff') {
    line(ctx, [x - dir * h * 0.06, y + h * 0.3, x + dir * h * 0.12, y - h * 0.46], wood, w);
    if (f.held === 'spear') line(ctx, [x + dir * h * 0.11, y - h * 0.43, x + dir * h * 0.145, y - h * 0.56], stone, w * 1.5);
  } else if (f.held === 'bow') {
    ctx.strokeStyle = wood;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(x - dir * h * 0.08, y, h * 0.24, dir > 0 ? -1.2 : Math.PI - 1.2, dir > 0 ? 1.2 : Math.PI + 1.2);
    ctx.stroke();
  } else if (f.held === 'rod') {
    const tipX = x + dir * h * 0.62;
    const tipY = y - h * 0.34;
    line(ctx, [x - dir * h * 0.08, y + h * 0.06, tipX, tipY], wood, w);
    line(ctx, [tipX, tipY, tipX + dir * h * 0.1, h * 0.06 + Math.sin(f.t * 0.003) * h * 0.02], 'rgba(235,240,245,0.75)', Math.max(0.6, h * 0.012));
  } else if (f.held === 'basket') {
    ctx.fillStyle = '#b08a52';
    ctx.beginPath();
    ctx.arc(x, y + h * 0.02, h * 0.1, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    line(ctx, [x - h * 0.1, y + h * 0.02, x + h * 0.1, y + h * 0.02], '#7a5a30', w);
  } else if (f.held === 'book') {
    ctx.fillStyle = '#efe6cc';
    ctx.fillRect(x - h * 0.09, y - h * 0.07, h * 0.18, h * 0.13);
    line(ctx, [x, y - h * 0.07, x, y + h * 0.06], '#8d7c62', Math.max(0.6, h * 0.015));
  }
}

/** Draw an animal with its feet at (x, y) and shoulder height of roughly `size` pixels. */
export function drawAnimal(ctx: Ctx, species: number, x: number, y: number, size: number, facing: number, t: number, moving: boolean, young: boolean): void {
  const looks = [
    { body: '#a9703f', belly: '#caa070', len: 1.15, tall: 1, girth: 0.34 },
    { body: '#54443a', belly: '#6a564a', len: 1.05, tall: 0.68, girth: 0.42 },
    { body: '#4a3326', belly: '#6e5040', len: 1.5, tall: 1.18, girth: 0.52 },
    { body: '#c9c2b2', belly: '#e4ded0', len: 0.9, tall: 0.75, girth: 0.32 },
    { body: '#9c7248', belly: '#bd9466', len: 1.3, tall: 1.2, girth: 0.38 },
    { body: '#7d7c80', belly: '#b4b2b4', len: 1.05, tall: 0.78, girth: 0.28 },
  ][species];
  const s = size * (young ? 0.65 : 1);
  const dir = facing >= 0 ? 1 : -1;
  const len = s * looks.len;
  const tall = s * looks.tall;
  const girth = s * looks.girth;
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  oval(ctx, 0, 0, len * 0.52, s * 0.12, 'rgba(20,16,10,0.26)');
  const bodyY = -tall * 0.62;
  const step = moving ? Math.sin(t * 0.014) * s * 0.14 : 0;
  ctx.strokeStyle = looks.body;
  ctx.lineWidth = Math.max(1, s * 0.11);
  ctx.beginPath();
  for (const [lx, sw] of [
    [-0.36, step],
    [-0.2, -step],
    [0.24, -step],
    [0.38, step],
  ]) {
    ctx.moveTo(lx * len, bodyY + girth * 0.4);
    ctx.lineTo(lx * len + sw, 0);
  }
  ctx.stroke();
  oval(ctx, 0, bodyY, len * 0.5, girth * 0.62, looks.body);
  oval(ctx, 0, bodyY + girth * 0.22, len * 0.38, girth * 0.3, looks.belly);

  // Neck and head, lowered while grazing.
  const grazing = !moving && species !== 5 && Math.sin(t * 0.0007) > 0.2;
  const low = species === 1 || species === 5;
  const headX = dir * len * (grazing ? 0.68 : 0.62);
  const headY = grazing ? -tall * 0.2 : bodyY - tall * (low ? 0.08 : 0.34);
  ctx.strokeStyle = looks.body;
  ctx.lineWidth = girth * 0.46;
  ctx.beginPath();
  ctx.moveTo(dir * len * 0.34, bodyY - girth * 0.1);
  ctx.lineTo(headX, headY);
  ctx.stroke();
  oval(ctx, headX + dir * s * 0.07, headY, s * 0.19, s * 0.13, looks.body);

  if (species === 0 && !young) {
    line(ctx, [headX, headY - s * 0.1, headX - dir * s * 0.12, headY - s * 0.42, headX + dir * s * 0.02, headY - s * 0.52], '#d8c8a0', Math.max(0.8, s * 0.05));
    line(ctx, [headX - dir * s * 0.07, headY - s * 0.28, headX + dir * s * 0.12, headY - s * 0.36], '#d8c8a0', Math.max(0.8, s * 0.045));
  } else if (species === 2) {
    line(ctx, [headX - dir * s * 0.02, headY - s * 0.1, headX + dir * s * 0.12, headY - s * 0.28, headX + dir * s * 0.28, headY - s * 0.24], '#e8e0cc', Math.max(0.8, s * 0.07));
  } else if (species === 3) {
    line(ctx, [headX, headY - s * 0.1, headX - dir * s * 0.14, headY - s * 0.28, headX - dir * s * 0.26, headY - s * 0.18], '#8d7c62', Math.max(0.8, s * 0.055));
  } else if (species === 1) {
    line(ctx, [headX + dir * s * 0.2, headY + s * 0.06, headX + dir * s * 0.26, headY - s * 0.04], '#f0ead8', Math.max(0.8, s * 0.045));
  } else if (species === 4) {
    line(ctx, [dir * len * 0.34, bodyY - girth * 0.5, headX - dir * s * 0.04, headY - s * 0.12], '#4a3322', Math.max(1, s * 0.09));
  } else if (species === 5) {
    poly(ctx, [headX - dir * s * 0.07, headY - s * 0.08, headX, headY - s * 0.27, headX + dir * s * 0.06, headY - s * 0.09], looks.body, false);
  }
  // Tail
  const tail = species === 4 || species === 5 ? 0.34 : 0.14;
  line(ctx, [-dir * len * 0.48, bodyY - girth * 0.2, -dir * (len * 0.48 + s * tail), bodyY + s * tail * 0.6], species === 4 ? '#4a3322' : looks.body, Math.max(1, s * (species === 5 ? 0.12 : 0.08)));
  disc(ctx, headX + dir * s * 0.1, headY - s * 0.03, Math.max(0.6, s * 0.03), '#17100c');
  ctx.restore();
}

export function drawGrave(ctx: Ctx, x: number, y: number, size: number, stone: boolean): void {
  oval(ctx, x, y, size * 0.5, size * 0.2, 'rgba(116,88,60,0.85)');
  if (stone) {
    ctx.fillStyle = '#b0aa9e';
    ctx.beginPath();
    ctx.moveTo(x - size * 0.2, y - size * 0.02);
    ctx.lineTo(x - size * 0.2, y - size * 0.42);
    ctx.arc(x, y - size * 0.42, size * 0.2, Math.PI, 0);
    ctx.lineTo(x + size * 0.2, y - size * 0.02);
    ctx.closePath();
    ctx.fill();
  } else {
    for (const [dx, dy] of [
      [-0.16, -0.08],
      [0.12, -0.1],
      [-0.02, -0.2],
    ])
      oval(ctx, x + dx * size, y + dy * size, size * 0.14, size * 0.11, '#a29c90');
  }
}
