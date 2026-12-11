/**
 * What war does to the lives of a district. For every attack the history records, those caught in
 * the fighting die at the share the history killed, and some of the young men round about, and round
 * where the army set out from, are called up. Some of those do not come home. As with the user's strikes, each life has one
 * throw of the dice, so the same record always takes the same people.
 */
import { distanceKm } from '../shared/grid.ts';
import { serviceFor } from '../shared/war.ts';
import type { Battle, Service } from '../shared/world.ts';

export type { Service };

/** The part of the history's dead who were caught where they lived; soldiers make up the rest. */
export const CAUGHT = 0.6;
/** Beyond this from where a family began, no battle reaches any of them: flight takes them no further. */
const REACH_KM = 320;

export class Muster {
  private readonly nearby = new Map<number, Battle[]>();

  /** `battles` oldest first, as the history gives them. */
  constructor(readonly battles: readonly Battle[] = []) {}

  /** The times a ruler was there in person: at the head of an army, or in a capital that was attacked. */
  led(notable: number): Service[] {
    return this.battles.filter((b) => b.leader === notable || b.lord === notable).map((b) => serviceFor(b, b.year + 1, b.leader === notable));
  }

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
