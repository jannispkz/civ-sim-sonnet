/** The great old tree some towns are known for: one that grows in that part of the world, as it looks in the season. */
import { Biome, type Earth } from '../shared/earth.ts';
import { cellLon } from '../shared/grid.ts';
import { roll } from '../shared/rng.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import type { Weather } from './place.ts';
import type { Style } from './style.ts';
import { climateOf, wayOf } from './ways.ts';

export const ELDERS = ['oak', 'maple', 'spruce', 'gum', 'ginkgo', 'cherry', 'banyan', 'baobab', 'kapok'] as const;
export type Elder = (typeof ELDERS)[number];

/** Which tree it is. It belongs to the land, so it never changes. */
export function elderOf(earth: Earth, cell: number, key: number): Elder {
  const lon = cellLon(cell), way = wayOf(earth, cell);
  switch (way) {
    case 'pine':
      return 'spruce';
    case 'bark':
      return 'maple';
    case 'east':
      // Japan and Korea plant cherries; the rest of the east keeps ginkgos by its temples.
      return lon > 125 && roll(key, 301) < 0.6 ? 'cherry' : 'ginkgo';
    case 'monsoon':
    case 'ganges':
      return 'banyan';
    case 'sahel':
    case 'savanna':
      return climateOf(earth, cell) === 'rainforest' || earth.biome[cell] === Biome.Jungle ? 'kapok' : 'baobab';
    case 'maize':
    case 'river':
      return 'kapok';
    default:
      return lon > 112 && lon < 160 ? 'gum' : 'oak';
  }
}

type Leaves = readonly [string, string, string];
const GREEN: Record<Elder, Leaves> = {
  oak: ['#3d6b34', '#55853c', '#7aa349'],
  maple: ['#40703a', '#588a41', '#80a850'],
  spruce: ['#2f5b4a', '#3f7258', '#5f8f6c'],
  gum: ['#5d7558', '#778f6a', '#9aab82'],
  ginkgo: ['#4f7a38', '#6c9845', '#94b65a'],
  cherry: ['#41703c', '#5a8746', '#82a75a'],
  banyan: ['#2f6136', '#437b3e', '#67984c'],
  baobab: ['#5f7636', '#7c9143', '#a0ad5c'],
  kapok: ['#36683a', '#4d8443', '#74a352'],
};
const AUTUMN: Partial<Record<Elder, Leaves>> = {
  oak: ['#80592c', '#a1743a', '#c1964d'],
  maple: ['#93402a', '#bb5a33', '#d98548'],
  ginkgo: ['#a9822c', '#cfa638', '#e8c95e'],
  cherry: ['#8c4c31', '#b06a3d', '#cf8f52'],
};
const BLOSSOM: Leaves = ['#cf9dab', '#e6bfc8', '#f6dfe3'];

/** The colours of its leaves in a season, or null while its branches are bare. */
export function leavesOf(elder: Elder, season: string, temperature: number): Leaves | null {
  const autumn = AUTUMN[elder];
  if (elder === 'cherry' && season === 'Spring') return BLOSSOM;
  if (autumn && season === 'Winter' && temperature < 10) return null;
  if (autumn && season === 'Autumn' && temperature < 22) return autumn;
  return GREEN[elder];
}

export function paintElder(c: Brush, style: Style, elder: Elder, weather: Weather) {
  const leaf = leavesOf(elder, weather.season, weather.temperature);
  const clump = (x: number, y: number, r: number, flat = 0.72) => {
    if (!leaf) return;
    oval(c, leaf[0], x, y + 2, r, r * flat);
    oval(c, leaf[1], x - 1, y - 1, r * 0.86, r * flat * 0.83);
    oval(c, leaf[2], x - r * 0.35, y - r * flat * 0.35, r * 0.4, r * flat * 0.35);
  };
  // Ribbons and small gifts, as high as people can reach.
  const gifts = (wide: number, high: number) => {
    for (let i = 0; i < 7; i++) rect(c, i % 2 ? style.second : style.accent, -wide + (i * wide) / 3.2, -high - (i % 3) * 2, 2, 4);
  };
  switch (elder) {
    case 'baobab': {
      const bark = '#93826c', shade = '#75654f';
      // A trunk like a barrel, and a small crown on branches that look like roots.
      poly(c, bark, -13, -1, -12, -12, -13, -26, -9, -40, 8, -40, 12, -26, 11, -12, 13, -1, 4, 3, -5, 3);
      poly(c, shade, 3, 3, 4, -12, 5, -26, 3, -40, 8, -40, 12, -26, 11, -12, 13, -1, 4, 3);
      for (const [x, y] of [[-24, -52], [-14, -60], [-2, -62], [11, -60], [23, -53]]) {
        line(c, bark, 4, x * 0.28, -38, x * 0.7, (y - 40) / 2 - 2);
        line(c, bark, 2.2, x * 0.7, (y - 40) / 2 - 2, x, y);
        line(c, shade, 1.2, x * 0.7, (y - 40) / 2 - 2, x * 1.25, y + 7);
      }
      for (const [x, y, r] of [[-29, -50, 8], [-17, -61, 10], [-3, -65, 9], [12, -62, 10], [27, -53, 9], [4, -54, 7]]) clump(x, y, r, 0.55);
      gifts(11, 10);
      return;
    }
    case 'kapok': {
      const bark = '#a09782', shade = '#80755f';
      // Walls of root at the foot, a bare grey stem, and a wide roof of leaves far above.
      poly(c, bark, -17, 0, -7, -10, -4, -22, -3.5, -62, 3.5, -62, 4, -22, 8, -9, 18, 0, 6, 1, 0, 4, -7, 1);
      poly(c, shade, 0, 4, 1, -20, 1, -62, 3.5, -62, 4, -22, 8, -9, 18, 0, 6, 1);
      line(c, shade, 1.2, -6, 0, -3, -16);
      for (const x of [-26, -13, 14, 27]) line(c, bark, 2.6, 0, -56, x, -70 + Math.abs(x) * 0.12);
      for (const [x, y, r] of [[-27, -67, 13], [28, -67, 13], [-13, -74, 15], [14, -75, 15], [0, -70, 14], [0, -81, 12]]) clump(x, y, r, 0.5);
      gifts(12, 5);
      return;
    }
    case 'banyan': {
      const bark = '#7d6a52', shade = '#614f3b';
      poly(c, bark, -12, -1, -7, -14, -9, -32, 9, -32, 7, -14, 13, -1, 3, 3);
      poly(c, shade, 3, 3, 3, -14, 4, -32, 9, -32, 7, -14, 13, -1);
      line(c, bark, 4, -3, -26, -24, -36);
      line(c, bark, 4, 3, -26, 25, -36);
      // Roots let down from the branches have become trunks of their own.
      for (const x of [-25, -18, 17, 24]) line(c, x < 0 ? bark : shade, x % 2 ? 1.6 : 2.4, x, -36, x + 1, 4 - Math.abs(x) * 0.22);
      for (const [x, y, r] of [[-28, -42, 14], [28, -42, 14], [-14, -50, 16], [15, -51, 16], [0, -44, 15], [0, -58, 14]]) clump(x, y, r, 0.62);
      for (const x of [-30, -11, 11, 31]) line(c, shade, 0.9, x, -36, x, -22);
      gifts(9, 10);
      return;
    }
    case 'spruce': {
      rect(c, '#5d4632', -3, -16, 6, 17);
      for (let i = 0; i < 6; i++) {
        const r = 23 - i * 3.6, y = -10 - i * 12;
        poly(c, leaf![0], -r, y, 0, y - 21, r, y, r * 0.4, y + 3, 0, y + 5, -r * 0.5, y + 3);
        poly(c, leaf![1], -r, y, 0, y - 21, 0, y + 5, -r * 0.5, y + 3);
        poly(c, weather.season === 'Winter' && weather.temperature < 2 ? '#e6ecea' : leaf![2], -r * 0.62, y - 7, 0, y - 21, -r * 0.18, y - 6);
      }
      gifts(7, 3);
      return;
    }
    case 'gum': {
      const bark = '#cfc4ac', shade = '#a3957c';
      poly(c, bark, -6, -1, -3.5, -16, -5, -40, 2, -40, 3, -16, 7, -1, 1, 2);
      poly(c, shade, 1, 2, 1, -16, -1, -40, 2, -40, 3, -16, 7, -1);
      for (const [x, y] of [[-21, -54], [-5, -66], [16, -62], [23, -48]]) line(c, bark, 2.8, -1, -36, x, y);
      for (const [x, y, r] of [[-23, -55, 11], [-7, -69, 12], [17, -64, 12], [25, -50, 10], [4, -54, 9]]) clump(x, y, r, 0.6);
      gifts(6, 10);
      return;
    }
    default: {
      // Oaks and maples spread; a ginkgo stands taller and narrower.
      const bark = elder === 'cherry' ? '#5f4038' : elder === 'ginkgo' ? '#7a6a52' : '#6b4a2e', tall = elder === 'ginkgo';
      poly(c, bark, -8, -2, -3, -14, -5, -34, 4, -34, 4, -14, 9, -2);
      line(c, bark, 3.5, -2, -22, -18, -38);
      line(c, bark, 3.5, 1, -26, 18, -42);
      line(c, bark, 3, 0, -32, 1, tall ? -66 : -56);
      if (!leaf) {
        for (const [x0, y0, x1, y1] of [[-18, -38, -28, -46], [-18, -38, -17, -52], [18, -42, 28, -50], [18, -42, 15, -58], [-10, -30, -24, -33], [10, -35, 24, -37], [0, -48, -9, -62], [1, -50, 10, -66], [1, -56, 1, -72], [-17, -52, -22, -59], [15, -58, 20, -65]]) line(c, bark, 1.5, x0, y0, x1, y1);
        // Snow or frost lies along the boughs.
        if (weather.temperature < 0) for (const [x, y] of [[-24, -43], [23, -46], [-6, -58], [7, -62]]) rect(c, '#e8eeec', x - 2, y - 1, 5, 1);
      }
      const crown: number[][] = tall
        ? [[-14, -40, 12], [14, -42, 12], [-10, -54, 13], [10, -57, 13], [0, -46, 13], [0, -68, 12], [0, -80, 8]]
        : [[-20, -40, 14], [20, -44, 14], [-8, -52, 17], [9, -56, 15], [0, -40, 16], [0, -66, 13]];
      for (const [x, y, r] of crown) clump(x, y, r);
      // Petals lie on the paving under a cherry.
      if (leaf === BLOSSOM) for (let i = 0; i < 12; i++) rect(c, BLOSSOM[1 + (i % 2)], -18 + ((i * 17) % 37), -4 + ((i * 7) % 9), 1.6, 1);
      gifts(14, 14);
    }
  }
}
