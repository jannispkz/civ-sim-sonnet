/**
 * Fire, smoke and dust in the pixel style of the towns. The pictures are painted once and then
 * stamped, so that a whole city can burn without slowing anything.
 */
import { roll } from '../shared/rng.ts';
import { type Brush, poly } from './draw.ts';
import { puff } from './movingArt.ts';
import { canvas } from './terrain.ts';

const FRAMES = 6;
let tongues: HTMLCanvasElement[] | null = null;
let bloom: HTMLCanvasElement | null = null;

/** A clump of flame, 20 wide and 32 high, in a few frames of a flicker. */
function flames(): HTMLCanvasElement[] {
  tongues ??= Array.from({ length: FRAMES }, (_, f) => {
    const image = canvas(20, 32);
    const c = image.getContext('2d')!;
    const layers: [string, number, number][] = [['#c8391d', 1, 1], ['#f07b1f', 0.72, 0.76], ['#fdc13a', 0.48, 0.52], ['#fff0a6', 0.24, 0.28]];
    for (const [color, wide, high] of layers) {
      c.fillStyle = color;
      // Columns of two pixels, each flickering on its own.
      for (let x = 0; x < 20; x += 2) {
        const off = Math.abs(x + 1 - 10) / 10;
        if (off > wide) continue;
        const tall = (1 - (off / wide) ** 1.6) * 30 * high * (0.55 + 0.7 * roll(x, f, 3));
        const h = Math.max(2, Math.round(tall / 2) * 2);
        c.fillRect(x, 32 - h, 2, h);
        if (roll(x, f, 5) < 0.2) c.fillRect(x, Math.max(0, 32 - h - 6), 2, 2);
      }
    }
    return image;
  });
  return tongues;
}

/** A round warm light, added over whatever is there. */
function glowImage(): HTMLCanvasElement {
  if (!bloom) {
    bloom = canvas(64, 64);
    const c = bloom.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,170,70,0.9)');
    g.addColorStop(0.4, 'rgba(255,110,35,0.38)');
    g.addColorStop(1, 'rgba(255,90,20,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }
  return bloom;
}

/** A fire standing at (x, y), `size` art pixels across. */
export function flame(c: Brush, x: number, y: number, size: number, time: number, seed: number) {
  const frames = flames();
  const f = Math.floor(time * 11 + (Math.abs(seed) % 17)) % FRAMES;
  const lick = 1 + Math.sin(time * 7 + seed) * 0.08;
  c.drawImage(frames[f], Math.round(x - size / 2), Math.round(y - size * 1.5 * lick), Math.round(size), Math.round(size * 1.6 * lick));
}

export function glow(c: Brush, x: number, y: number, radius: number, strength: number) {
  if (strength <= 0.01) return;
  const alpha = c.globalAlpha, mode = c.globalCompositeOperation;
  c.globalAlpha = alpha * Math.min(1, strength);
  c.globalCompositeOperation = 'lighter';
  c.drawImage(glowImage(), x - radius, y - radius * 0.7, radius * 2, radius * 1.4);
  c.globalCompositeOperation = mode;
  c.globalAlpha = alpha;
}

export const SOOT = '52,44,42';
export const SMUT = '96,84,76';
export const DUST = '196,172,134';
export const ASH = '120,114,112';

/** Smoke standing up from a fire: a steady column leaning with the wind. */
export function column(c: Brush, x: number, y: number, time: number, seed: number, strength: number, high: number, wide: number, rgb = SOOT, puffs = 6) {
  if (strength <= 0.02) return;
  const image = puff(rgb);
  const alpha = c.globalAlpha;
  for (let i = 0; i < puffs; i++) {
    const a = (time * 0.22 + i / puffs + (seed % 89) / 89) % 1;
    const size = wide * (0.35 + a);
    c.globalAlpha = alpha * Math.min(1, strength) * (1 - a) * Math.min(1, a * 9 + 0.4);
    c.drawImage(image, x + a * a * high * 0.45 + Math.sin(i * 2.4 + seed) * a * wide * 0.3 - size / 2, y - a * high - size / 2, size, size * 0.86);
  }
  c.globalAlpha = alpha;
}

/** Dust thrown up where something has just come down: `t` seconds after, spreading and settling. */
export function burst(c: Brush, x: number, y: number, t: number, seed: number, size: number, rgb = DUST, lasts = 1.8) {
  if (t < 0 || t >= lasts) return;
  const image = puff(rgb);
  const alpha = c.globalAlpha;
  const f = t / lasts;
  const out = 1 - (1 - f) ** 3;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + roll(seed, i);
    const reach = size * (0.35 + roll(seed, i, 2) * 0.75) * out;
    const s = size * (0.45 + out * 0.75) * (0.7 + roll(seed, i, 3) * 0.6);
    c.globalAlpha = alpha * (1 - f) * 0.85;
    c.drawImage(image, x + Math.cos(a) * reach - s / 2, y + Math.sin(a) * reach * 0.45 - out * size * 0.45 - s / 2, s, s * 0.82);
  }
  c.globalAlpha = alpha;
}

/** A ragged patch lying flat on the ground, `wide` art pixels either side of (x, y). */
export function blot(c: Brush, color: string, x: number, y: number, wide: number, seed: number, rough = 0.22) {
  const points: number[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = wide * (1 + (roll(seed, i) - 0.5) * 2 * rough);
    points.push(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.5);
  }
  poly(c, color, ...points);
}

/** A ball of fire, boiling. */
export function fireball(c: Brush, x: number, y: number, radius: number, time: number, seed: number, strength: number) {
  if (strength <= 0.02 || radius < 3) return;
  const alpha = c.globalAlpha;
  const layers: [string, number, number, number][] = [[SOOT, 1.05, 11, 0.9], ['214,72,28', 0.86, 11, 1], ['250,142,36', 0.6, 8, 1], ['255,214,92', 0.34, 6, 1]];
  for (const [rgb, spread, count, solid] of layers) {
    const image = puff(rgb);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + time * (i % 2 ? 0.7 : -0.5) + roll(seed, i);
      const out = radius * spread * (0.35 + roll(seed, i, count) * 0.45);
      const s = radius * spread * (0.8 + 0.18 * Math.sin(time * 5 + i));
      c.globalAlpha = alpha * Math.min(1, strength) * solid;
      c.drawImage(image, x + Math.cos(a) * out - s / 2, y + Math.sin(a) * out * 0.75 - s / 2, s, s * 0.9);
    }
  }
  c.globalAlpha = alpha;
}

/** Something going under: drops flung up, and rings spreading where it was. */
export function splash(c: Brush, x: number, y: number, t: number, seed: number, size: number) {
  if (t < 0 || t >= 2.4) return;
  const alpha = c.globalAlpha;
  const f = t / 2.4;
  c.strokeStyle = '#e4f4f0';
  c.lineWidth = 1.4;
  for (const [late, grow] of [[0, 1], [0.18, 0.7]]) {
    const a = f - late;
    if (a <= 0) continue;
    c.globalAlpha = alpha * (1 - f) * 0.9;
    c.beginPath();
    c.ellipse(x, y - 3, size * (0.4 + a * 1.4) * grow, size * (0.2 + a * 0.7) * grow, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.fillStyle = '#eef8f6';
  for (let i = 0; i < 12; i++) {
    const age = t - roll(seed, i, 15) * 0.5;
    if (age < 0 || age > 0.9) continue;
    const a = roll(seed, i, 16) * Math.PI * 2;
    c.globalAlpha = alpha * (1 - age / 0.9);
    c.fillRect(Math.round(x + Math.cos(a) * size * (0.4 + age)), Math.round(y - 4 + Math.sin(a) * size * 0.4 - (age * 60 - age * age * 70) * (0.4 + roll(seed, i, 17) * 0.6)), 2, 3);
  }
  c.globalAlpha = alpha;
}

/** Bits flung up and falling back. */
export function debris(c: Brush, x: number, y: number, t: number, seed: number, count: number, speed: number, colors: readonly string[]) {
  if (t < 0 || t > 2.2) return;
  for (let i = 0; i < count; i++) {
    const a = roll(seed, i, 11) * Math.PI * 2;
    const v = speed * (0.25 + roll(seed, i, 12) * 0.75);
    const up = speed * (0.7 + roll(seed, i, 13) * 1.1);
    const px = x + Math.cos(a) * v * t;
    const height = up * t - speed * 1.5 * t * t;
    // Down again, it lies where it fell.
    const landed = up / (speed * 1.5);
    const at = t > landed ? x + Math.cos(a) * v * landed : px;
    const py = y + Math.sin(a) * v * 0.45 * Math.min(t, landed) - Math.max(0, height);
    c.fillStyle = colors[i % colors.length];
    const s = 1.5 + roll(seed, i, 14) * 2;
    c.fillRect(Math.round(at), Math.round(py), s, s);
  }
}

/** A jagged bolt from `top` down to (x, y). */
export function bolt(c: Brush, x: number, y: number, top: number, wide: number, seed: number, color: string) {
  const steps = 14;
  const left: number[] = [], right: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const sway = i === steps ? 0 : (roll(seed, i) - 0.5) * wide * 3.2;
    const half = (wide / 2) * (1.5 - f * 0.9);
    const py = top + (y - top) * f;
    left.push(x + sway - half, py);
    right.unshift(x + sway + half, py);
  }
  poly(c, color, ...left, ...right);
}
