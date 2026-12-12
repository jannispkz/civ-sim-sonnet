/**
 * What the start screen shows of a world without opening it: its age, its largest state, and a
 * small map of who holds what. Worked out from a snapshot and kept with the world's entry.
 */
import { Flag, type Earth } from '../shared/earth.ts';
import { HEIGHT, WIDTH } from '../shared/grid.ts';
import { ageOf } from '../shared/time.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import { staticsOf } from '../atlas/bake.ts';
import { ColourBook, type ColourNotes } from '../atlas/colours.ts';
import type { Rgb } from '../atlas/layers.ts';

export interface WorldFacts {
  /** The name of its age, as the header gives it. */
  age: string;
  /** The state with the most people, if there is any. */
  largest?: string;
  /** A small map of its states, as the address of a picture. */
  picture?: string;
}

export const PICTURE = { width: 192, height: 80 } as const;
/** The parallels the picture reaches from and to: Antarctica has nobody in it. */
const NORTH = 84;
const SOUTH = -66;
/** Points looked at across each pixel, and down it, so that coasts are soft. */
const POINTS = 3;
const SEA: Rgb = [27, 43, 58];

/** The picture's pixels, four bytes each, in the colours the world has noted for its states. */
export function miniature(world: WorldSnapshot, earth: Earth, notes?: ColourNotes): Uint8ClampedArray<ArrayBuffer> {
  const { width, height } = PICTURE;
  const statics = staticsOf(earth);
  // In a book of its own: the one the map reads may be open at another year.
  const book = new ColourBook();
  book.open(notes);
  book.settle(world, 'political', statics.land);
  const colours = new Map(world.polities.map((state) => [state.id, book.rgb('political', state)]));
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < POINTS * POINTS; k++) {
        const column = Math.floor(((x + ((k % POINTS) + 0.5) / POINTS) / width) * WIDTH);
        const lat = NORTH - ((y + (Math.floor(k / POINTS) + 0.5) / POINTS) / height) * (NORTH - SOUTH);
        const cell = Math.floor(((90 - lat) / 180) * HEIGHT) * WIDTH + column;
        if (!(earth.flags[cell] & Flag.Land)) {
          r += SEA[0];
          g += SEA[1];
          b += SEA[2];
          continue;
        }
        // Land nobody holds keeps its own colour, dimmed, so that the states stand out from it.
        const state = colours.get(world.cells.polity[cell]);
        const own = state ? 0.2 : 0.55;
        r += statics.base[cell * 4] * own + (state?.[0] ?? 0) * 0.8;
        g += statics.base[cell * 4 + 1] * own + (state?.[1] ?? 0) * 0.8;
        b += statics.base[cell * 4 + 2] * own + (state?.[2] ?? 0) * 0.8;
      }
      const o = (y * width + x) * 4;
      out[o] = r / (POINTS * POINTS);
      out[o + 1] = g / (POINTS * POINTS);
      out[o + 2] = b / (POINTS * POINTS);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The picture as an address an image can show, or nothing where there is no page to draw it on. */
function pictureOf(world: WorldSnapshot, earth: Earth, notes?: ColourNotes): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = PICTURE.width;
    canvas.height = PICTURE.height;
    const context = canvas.getContext('2d')!;
    context.putImageData(new ImageData(miniature(world, earth, notes), PICTURE.width, PICTURE.height), 0, 0);
    const address = canvas.toDataURL('image/webp', 0.85);
    return isPicture(address) ? address : undefined;
  } catch {
    return undefined;
  }
}

/** Whether an address holds its picture in itself: one from a file must not send the page anywhere. */
export const isPicture = (address: unknown): address is string => typeof address === 'string' && address.startsWith('data:image/');

export function factsOf(world: WorldSnapshot, earth: Earth, notes?: ColourNotes): WorldFacts {
  const largest = world.polities.reduce<{ name: string; population: number } | null>((best, state) => (state.population > (best?.population ?? 0) ? state : best), null);
  const picture = pictureOf(world, earth, notes);
  return {
    age: world.wild?.age ?? ageOf(world.year, world.future?.age),
    ...(largest ? { largest: largest.name } : null),
    ...(picture ? { picture } : null),
  };
}
