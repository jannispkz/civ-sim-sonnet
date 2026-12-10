/**
 * What war does to the lives of a district. For every attack the history records, those caught in
 * the fighting die at the share the history killed, and some of the young men round about, and round
 * where the army set out from, are called up. Some of those do not come home. As with the user's strikes, each life has one
 * throw of the dice, so the same record always takes the same people.
 */
import { distanceKm } from '../shared/grid.ts';
import type { Battle } from '../shared/world.ts';

/** One call to arms: when, until when, and the war it was to. */
export interface Service {
  from: number;
  until: number;
  /** The place the fighting was for. */
  cell: number;
  /** Where the attacking army set out from, and where the armies met on the way, if they did. */
  march?: number;
  met?: number;
  /** They went with the attackers, rather than standing against them. */
  attacking?: true;
  /** The attackers were driven off. */
  repelled?: true;
}

/** The call to the army of one attack. */
export const serviceFor = (b: Battle, until: number, attacking: boolean): Service => ({
  from: b.year,
  until,
  cell: b.cell,
  march: b.from,
  ...(b.met === undefined ? null : { met: b.met }),
  ...(attacking ? { attacking } : null),
  ...(b.repelled ? { repelled: true as const } : null),
});

/** How near a battle, or the place its army set out from, men are called up. */
export const CALL_KM = 90;
/** The ages that are called, and the share of them who go to any one battle. */
export const CALL_AGES = [17, 40] as const;
export const CALLED = 0.2;
/** The share of those who fall: on the side that was beaten, and on the side that was not. */
export const FELL = 0.35;
export const FELL_WON = 0.2;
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
