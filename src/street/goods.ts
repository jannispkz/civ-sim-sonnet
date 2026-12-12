/**
 * The goods of far trade as they lie on a market stall, a quay or a cart: each one that the history
 * says is sold in this town, in a shape of its own. A town nothing reaches has only its own food out.
 */
import { GOOD_COLOURS, type Good, type MoneyKind } from '../shared/goods.ts';
import { roll } from '../shared/rng.ts';
import type { PlaceContext } from '../shared/world.ts';
import { type Brush, block, line, oval, poly, rect } from './draw.ts';

type Shape = 'heap' | 'bars' | 'lumps' | 'hides' | 'tusks' | 'bolts' | 'pots' | 'barrels' | 'sacks' | 'crates' | 'tack';

const SHAPES: Record<Good, Shape> = {
  salt: 'heap', obsidian: 'lumps', copper: 'bars', tin: 'bars', iron: 'bars', silver: 'bars', gold: 'bars', amber: 'lumps',
  furs: 'hides', horses: 'tack', ivory: 'tusks', incense: 'heap', silk: 'bolts', spices: 'heap', cotton: 'bolts', sugar: 'sacks',
  tea: 'crates', coffee: 'sacks', porcelain: 'pots', coal: 'lumps', oil: 'barrels', rubber: 'sacks', machines: 'crates', chips: 'crates',
};

/** Goods no one lays out on a table: they go past on the quay and the roads. */
const BULKY: ReadonlySet<Good> = new Set(['coal', 'oil', 'machines', 'iron', 'rubber']);

/** What the history says is sold here, dearest to the eye first. Empty where it says nothing. */
export const soldIn = (place: Pick<PlaceContext, 'trade'>): readonly Good[] => place.trade?.sold ?? [];

const TENDER: Record<MoneyKind, 'coins' | 'clink' | 'thud'> = { barter: 'thud', metal: 'clink', coins: 'coins', bills: 'coins', paper: 'coins', electronic: 'thud' };

/**
 * What paying sounds like here: goods set down against goods, metal on the pans of a scale, or coins.
 * Where history keeps no count of money, what its people know how to make decides.
 */
export function tender(place: Pick<PlaceContext, 'trade' | 'techniques'>): 'coins' | 'clink' | 'thud' {
  return TENDER[place.trade?.money?.kind ?? (place.techniques.includes('coinage') ? 'coins' : 'barter')];
}

/** The goods on one stall, up to three, different from stall to stall. */
export function wares(place: Pick<PlaceContext, 'trade'>, key: number, stall: number): Good[] {
  const list = soldIn(place).filter((good) => !BULKY.has(good));
  if (list.length <= 3) return stall ? [...list].reverse() : list;
  const from = Math.floor(roll(key, 31) * list.length) + stall * 3;
  return [0, 1, 2].map((i) => list[(from + i) % list.length]);
}

/** What a cart or a quay is loaded with: bulky goods as likely as any other. */
export function freight(place: Pick<PlaceContext, 'trade'>, key: number): Good | null {
  const list = soldIn(place).filter((good) => good !== 'horses');
  // Two loads in three are from near by: corn, hay and wood.
  return list.length && roll(key, 37) < 0.36 + 0.02 * list.length ? list[Math.floor(roll(key, 38) * list.length)] : null;
}

/** One good, standing with the middle of its foot at (x, y). About five pixels wide. */
export function paintGood(c: Brush, good: Good, x: number, y: number) {
  const colour = GOOD_COLOURS[good];
  const shade = '#3a2f2455';
  switch (SHAPES[good]) {
    case 'heap':
      // A cone in a shallow basket.
      oval(c, '#8d6a42', x, y, 3, 1.5);
      poly(c, colour, x - 2.5, y - 0.4, x, y - 4, x + 2.5, y - 0.4);
      poly(c, shade, x, y - 4, x + 2.5, y - 0.4, x + 0.4, y - 0.2);
      return;
    case 'bars':
      for (const [i, j] of [[-1.4, 0], [1.4, 0], [0, 1]]) block(c, x + i + 0.8, y - j * 1.5, 1.6, 1.8, 1.3, colour, shade, '#ffffff66');
      return;
    case 'lumps':
      oval(c, '#8d6a42', x, y, 3, 1.5);
      for (const [i, j] of [[-1.5, -0.8], [1.3, -0.8], [0, -2]]) {
        oval(c, colour, x + i, y + j, 1.4, 1.1);
        rect(c, '#ffffff77', x + i - 0.6, y + j - 0.8, 0.8, 0.6);
      }
      return;
    case 'hides':
      for (let i = 0; i < 3; i++) poly(c, i % 2 ? '#9a7450' : colour, x - 3 + i * 0.4, y - i * 1.2, x + 2.4 + i * 0.3, y - 0.8 - i * 1.2, x + 3, y - 1.8 - i * 1.2, x - 2.2, y - 1.6 - i * 1.2);
      return;
    case 'tusks':
      for (let i = 0; i < 3; i++) line(c, colour, 1.1, x - 3 + i, y - i, x - 0.5 + i, y - 0.6 - i, x + 1.6 + i, y - 2.6 - i);
      return;
    case 'bolts':
      for (let i = 0; i < 3; i++) {
        const tone = i === 1 ? '#f4ead0' : colour;
        line(c, tone, 1.7, x - 2.6 + i * 0.6, y - i * 1.5, x + 1.6 + i * 0.6, y - 1.5 - i * 1.5);
        oval(c, shade, x - 2.6 + i * 0.6, y - i * 1.5, 0.6, 0.8);
      }
      return;
    case 'pots':
      for (const i of [-1.6, 1.6]) {
        oval(c, '#f3f4f1', x + i, y - 1.4, 1.4, 1.6);
        rect(c, '#f3f4f1', x + i - 0.6, y - 3.8, 1.4, 1.2);
        rect(c, colour, x + i - 1.3, y - 1.8, 2.6, 0.8);
      }
      return;
    case 'barrels':
      for (const i of [-1.6, 1.7]) {
        rect(c, colour, x + i - 1.3, y - 3.8, 2.8, 3.8);
        rect(c, '#b8b6ae', x + i - 1.3, y - 2.9, 2.8, 0.6);
        oval(c, '#8d86a0', x + i, y - 3.9, 1.4, 0.7);
      }
      return;
    case 'sacks':
      for (const [i, j] of [[-1.5, 0], [1.5, 0], [0, -1.8]]) {
        oval(c, '#cbb38a', x + i, y + j - 1.2, 1.8, 1.5);
        rect(c, colour, x + i - 0.7, y + j - 2.5, 1.4, 1.1);
      }
      return;
    case 'crates':
      block(c, x + 0.6, y, 3.4, 3, 2.8, '#a98253', '#82623f', '#c7a473');
      rect(c, colour, x - 2.2, y - 2.9, 2, 1.4);
      return;
    default:
      // Bridles and a saddle: the beasts themselves stand outside the town.
      line(c, '#5c4632', 0.9, x - 3, y - 4, x - 3, y, x + 3, y - 1.5, x + 3, y - 4.6);
      oval(c, colour, x, y - 3, 2.6, 1.4);
      line(c, '#3d2f22', 0.7, x - 1, y - 2, x - 1, y + 0.4);
  }
}

/** Goods on the boards of a quay, waiting for a ship or just off one. */
export function paintQuay(c: Brush, place: Pick<PlaceContext, 'trade'>, key: number) {
  const list = soldIn(place).filter((good) => good !== 'horses');
  if (!list.length) return;
  const from = Math.floor(roll(key, 33) * list.length);
  const heaps = Math.min(5, 1 + list.length);
  for (let i = heaps - 1; i >= 0; i--) {
    c.save();
    c.translate(-9 + (i % 3) * 8 + Math.floor(i / 3) * 4, 1 - (i % 3) * 1.5 - Math.floor(i / 3) * 5);
    c.scale(1.25, 1.25);
    paintGood(c, list[(from + i) % list.length], 0, 0);
    c.restore();
  }
}
