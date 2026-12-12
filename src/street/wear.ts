/**
 * What a state is known by in the streets: soldiers, ships, flags and banners are in the colour it
 * has on the map, so that a war seen from above can be followed on the ground.
 */
import { type Coloured, mapColours, tooAlike } from '../atlas/colours.ts';
import type { Uprising, WorldSnapshot } from '../shared/world.ts';
import { blend } from './style.ts';

/** A colour to be worn: a state's own, as `#rrggbb`, or a hue in degrees for what no state owns. */
export type Dye = string | number;
/** As much of a state as its colour goes by. */
export type Wearer = Pick<Coloured, 'id' | 'name' | 'hue'>;

/** The colour a state has on the map now. */
export const wearOf = (state: Wearer): string => `#${mapColours.rgb('political', state).map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Whether two states' colours are too alike to tell their men apart. */
export const alike = (a: Wearer, b: Wearer): boolean => tooAlike(mapColours.rgb('political', a), mapColours.rgb('political', b));

const shades = new Map<Dye, { coat: string; dark: string; light: string }>();

/** A colour with its shade and its light, strong enough to be told apart at the size of a man. */
export function colours(dye: Dye): { coat: string; dark: string; light: string } {
  let found = shades.get(dye);
  if (!found) {
    if (typeof dye === 'number') {
      const h = Math.round(((dye % 360) + 360) % 360);
      found = { coat: `hsl(${h}, 68%, 47%)`, dark: `hsl(${h}, 62%, 29%)`, light: `hsl(${h}, 74%, 66%)` };
    } else found = { coat: dye, dark: blend(dye, '#140e14', 0.42), light: blend(dye, '#fffaf0', 0.4) };
    shades.set(dye, found);
  }
  return found;
}

/**
 * The two states of a rising. A government overthrown leaves the same state, in the same colour. One
 * that others broke away from is known by the name it had, if it still stands.
 */
export function risen(world: Pick<WorldSnapshot, 'polities'>, of: Uprising): { from: Wearer; to: Wearer } {
  const to = { id: of.polity, name: of.to.name, hue: of.to.hue };
  if (of.kind === 'overthrow') return { from: to, to };
  const others = world.polities.filter((p) => p.id !== of.polity);
  const old = others.find((p) => p.name === of.from.name) ?? others.find((p) => p.hue === of.from.hue);
  return { from: old ?? { id: 0, ...of.from }, to };
}
