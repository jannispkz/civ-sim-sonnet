/**
 * What war does to the lives of a district. For every province the history records an army taking,
 * those caught in the fighting die at the share the history killed, and some of the young men round
 * about are called up. Some of those do not come home. As with the user's strikes, each life has one
 * throw of the dice, so the same record always takes the same people.
 */
import { distanceKm } from '../shared/grid.ts';
import type { Battle } from '../shared/world.ts';

/** One call to arms: when, until when, and where the fighting was. */
export interface Service {
  from: number;
  until: number;
  cell: number;
}

/** How near a battle, or the place its army set out from, men are called up. */
export const CALL_KM = 90;
/** The ages that are called, the share of them who go to any one battle, and the share of those who fall. */
export const CALL_AGES = [17, 40] as const;
export const CALLED = 0.2;
export const FELL = 0.3;
/** The part of the history's dead who were caught where they lived; soldiers make up the rest. */
export const CAUGHT = 0.6;
/** Beyond this from where a family began, no battle reaches any of them: flight takes them no further. */
const REACH_KM = 320;

export class Muster {
  private readonly nearby = new Map<number, Battle[]>();

  /** `battles` oldest first, as the history gives them. */
  constructor(readonly battles: readonly Battle[] = []) {}

  /** The battles that could touch the family that began at a cell. */
  near(origin: number): Battle[] {
    let found = this.nearby.get(origin);
    if (!found) {
      found = this.battles.filter((b) => distanceKm(origin, b.cell) <= REACH_KM || distanceKm(origin, b.from) <= REACH_KM);
      this.nearby.set(origin, found);
    }
    return found;
  }
}
