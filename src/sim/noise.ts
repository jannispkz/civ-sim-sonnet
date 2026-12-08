import { Rng } from './rng.ts';

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD: [number, number][] = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Seeded 2D simplex noise. Output is roughly in [-1, 1]. */
export class Noise {
  private perm = new Uint8Array(512);

  constructor(seed: string) {
    const rng = new Rng(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    rng.shuffle(p);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  get(x: number, y: number): number {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - i + t;
    const y0 = y - j + t;
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    const corner = (cx: number, cy: number, gi: number) => {
      let tt = 0.5 - cx * cx - cy * cy;
      if (tt < 0) return 0;
      tt *= tt;
      const g = GRAD[gi & 7];
      return tt * tt * (g[0] * cx + g[1] * cy);
    };
    return (
      70 *
      (corner(x0, y0, this.perm[ii + this.perm[jj]]) +
        corner(x1, y1, this.perm[ii + i1 + this.perm[jj + j1]]) +
        corner(x2, y2, this.perm[ii + 1 + this.perm[jj + 1]]))
    );
  }

  fbm(x: number, y: number, octaves: number, gain = 0.5, lacunarity = 2): number {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.get(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  }

  /** Ridged noise for mountain chains, in [0, 1]. */
  ridged(x: number, y: number, octaves: number): number {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const n = 1 - Math.abs(this.get(x * freq, y * freq));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }
}
