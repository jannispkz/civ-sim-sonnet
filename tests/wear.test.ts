import { openPage } from './dom.ts';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { type Coloured, mapColours, SWATCHES } from '../src/atlas/colours.ts';
import type { PolityInfo, Uprising } from '../src/shared/world.ts';
import { examplePlace } from '../src/street/examples.ts';
import { crowningOf } from '../src/street/feasts.ts';
import { engine, soldier } from '../src/street/warSprites.ts';
import { alike, colours, risen, wearOf } from '../src/street/wear.ts';

const state = (id: number, hue: number): Coloured => ({ id, name: `State ${id}`, hue, founded: 100 });
const dye = (slot: number) => `#${SWATCHES[slot].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** How far a colour is from another, over the three lights. */
const off = (a: string, b: string) => [1, 3, 5].reduce((sum, at) => sum + Math.abs(parseInt(a.slice(at, at + 2), 16) - parseInt(b.slice(at, at + 2), 16)), 0);

describe('the colour a state wears in the streets', () => {
  let page: ReturnType<typeof openPage>;
  beforeAll(() => void (page = openPage()));
  afterAll(async () => {
    mapColours.open();
    await page.close();
  });

  test('is the one it has on the map, though its own hue is another', () => {
    mapColours.open();
    // Three neighbours of one hue: the map moves two of them to other colours.
    const states = [state(1, 10), state(2, 10), state(3, 10)];
    mapColours.arrange('political', 500, states, new Map([[1, 900], [2, 500], [3, 100]]), [1 * 65536 + 2, 2 * 65536 + 3, 1 * 65536 + 3]);
    const worn = states.map(wearOf);
    expect(new Set(worn).size).toBe(3);
    for (const [i, s] of states.entries()) {
      const [r, g, b] = mapColours.rgb('political', s);
      expect(worn[i]).toBe(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
      expect(colours(worn[i]).coat).toBe(worn[i]);
    }
    expect(alike(states[0], states[0])).toBe(true);
    expect(alike(states[0], states[1])).toBe(false);
  });

  test('has a shade and a light that still belong to it', () => {
    for (let slot = 0; slot < SWATCHES.length; slot++) {
      const { coat, dark, light } = colours(dye(slot));
      expect(off(coat, dark)).toBeGreaterThan(60);
      expect(off(coat, light)).toBeGreaterThan(20);
    }
  });

  test('is what the soldiers and their engines are painted in', () => {
    const has = (image: HTMLCanvasElement, colour: string) => {
      const { data } = image.getContext('2d')!.getImageData(0, 0, image.width, image.height);
      const want = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255 && want.every((v, k) => Math.abs(data[i + k] - v) < 3)) return true;
      return false;
    };
    for (let slot = 0; slot < SWATCHES.length; slot++) {
      for (const arms of ['bronze', 'iron', 'powder'] as const) {
        expect(has(soldier(arms, dye(slot), 'officer', 0, false).image, dye(slot))).toBe(true);
      }
      // One picture for each colour, and the same one when it is asked for again.
      expect(soldier('iron', dye(slot), 'spear', 0, false)).toBe(soldier('iron', dye(slot), 'spear', 0, false));
      expect(has(engine('catapult', 'iron', dye(slot), 2, 0).image, dye(slot))).toBe(true);
    }
  });

  test('tells the risen from those they rose against', () => {
    const polities = [state(4, 40), state(5, 200), state(6, 40)] as unknown as PolityInfo[];
    const rising = (kind: Uprising['kind'], from: string): Uprising => ({
      year: 900, kind, cell: 1, polity: 5,
      from: { name: from, hue: 40, government: 'kingdom' },
      to: { name: 'State 5', hue: 200, government: 'republic', ruler: 'Ada' },
    });
    expect(risen({ polities }, rising('secession', 'State 6'))).toMatchObject({ from: { id: 6 }, to: { id: 5 } });
    // Renamed since: its hue still tells who it was.
    expect(risen({ polities }, rising('independence', 'Old Realm')).from.id).toBe(4);
    // Gone altogether.
    expect(risen({ polities: [] }, rising('secession', 'Old Realm')).from).toMatchObject({ id: 0, hue: 40 });
    // The same state under another government keeps its colour.
    expect(risen({ polities }, rising('overthrow', 'State 5'))).toMatchObject({ from: { id: 5 }, to: { id: 5 } });
  });

  test('is hung out when a ruler is crowned', () => {
    const place = { ...examplePlace(3), crowning: { year: 1000, ruler: 'Munora' } } as Parameters<typeof crowningOf>[0];
    expect(crowningOf(place)?.state).toMatchObject({ id: place.polity!.id, hue: place.polity!.hue });
  });
});
