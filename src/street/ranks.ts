/**
 * Real people in the ranks of a battle on show. A soldier in the picture is a side and a number (see
 * `battle.ts`); here someone who was called to that battle is given one whose fate in the picture is
 * already the one their life gave them, so that what is seen is what happened to them.
 */
import { mix } from '../shared/rng.ts';
import type { Battlefield } from './battle.ts';
import type { SideName } from './casualties.ts';
import type { Life } from './lives.ts';
import type { Service } from './muster.ts';
import { startOf } from './story.ts';

export const sideOf = (s: Service): SideName => (s.attacking ? 'foe' : 'own');

/** Whether their life says they fell in the battle they were called to. */
export const fellIn = (p: Life, s: Service): boolean => p.struck === 'battle' && p.served?.from === s.from && p.served.cell === s.cell;

/** Makes one soldier's fate in the picture what it should be. A ship is left to the battle. */
export function ordain(battle: Battlefield, side: SideName, index: number, key: number, falls: boolean): void {
  const { plot } = battle;
  if (!plot || battle.troops[side][index]?.kind === 'ship' || battle.roll.fallsAt(side, index) < Infinity === falls) return;
  const close = Math.min(startOf(plot, 'assault'), startOf(plot, 'charge'));
  battle.roll.settle({ side, index }, falls ? close + 2 + (mix(key, index) % 10) : null);
}

/** The number someone stands at in their side's ranks, or null where that side has nobody. */
export function enrol(battle: Battlefield, side: SideName, key: number, falls: boolean): number | null {
  const troops = battle.troops[side];
  const order = troops.map((_, i) => i).sort((a, b) => mix(key, a) - mix(key, b));
  // Whoever would be standing in water is not drawn.
  const dry = order.filter((i) => {
    const at = troops[i].where(30);
    return troops[i].kind === 'ship' || at.lift > 0 || !battle.wet(at.u, at.v);
  });
  const from = dry.length ? dry : order;
  const index = from.find((i) => battle.roll.fallsAt(side, i) < Infinity === falls) ?? from[0];
  if (index === undefined) return null;
  ordain(battle, side, index, key, falls);
  return index;
}
