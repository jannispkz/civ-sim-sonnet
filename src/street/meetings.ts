/**
 * Where on the ground the battles fought in the open are to be seen. The record names the cell; here a
 * spot in it is found with room for two armies, or open water for two fleets, clear of the houses of a
 * town there. A mere camp or village without a name gives way: its fields are the battlefield while
 * the fighting lasts. The same record always gives the same spot.
 */
import { Flag, type Earth } from '../shared/earth.ts';
import { fromArt, type Geography, type Spot } from '../shared/geography.ts';
import { battlesNow } from '../shared/war.ts';
import type { Battle } from '../shared/world.ts';
import { radiusFor } from './place.ts';

/** The battles in the open that are still being fought at a year, by their cell: the newest in each, as `meetingAt` has it. */
export function meetings(battles: readonly Battle[] | undefined, year: number): Map<number, Battle & { met: number }> {
  const found = new Map<number, Battle & { met: number }>();
  for (const b of battlesNow(battles, year)) if (b.met !== undefined) found.set(b.met, b as Battle & { met: number });
  return found;
}

export const atSea = (earth: Earth, cell: number) => !(earth.flags[cell] & Flag.Land);

/** The share of the ground (or water) round a spot that will do for a battle. */
function room(geography: Geography, spot: Spot, sea: boolean): number {
  let good = 0, all = 0;
  for (let x = -2; x <= 2; x++) {
    for (let y = -2; y <= 2; y++) {
      const at = fromArt(spot, x * 170, y * 90);
      all++;
      if (geography.onLand(at.lon, at.lat) !== sea) good++;
    }
  }
  return good / all;
}

/** The spot in a cell where its battle is shown. `town` is the people of a town there, 0 if there is none. */
export function fieldSpot(geography: Geography, earth: Earth, cell: number, id: number, town: number): Spot {
  const sea = atSea(earth, cell);
  const home = geography.townSpot(cell, id);
  // Clear of the houses and fields of any town in the cell.
  const clear = town >= 1 ? (radiusFor(town) + 22) * 18 : 0;
  let best = home, most = -1;
  for (const ring of [0, 300, 650, 1000, 1500, 2100]) {
    for (let i = 0; i < (ring ? 8 : 1); i++) {
      const a = (i / 8) * Math.PI * 2 + (cell % 7);
      const far = clear + ring;
      const spot = fromArt(home, Math.cos(a) * far, Math.sin(a) * far * 0.6);
      const share = room(geography, spot, sea);
      if (share >= 0.95) return spot;
      if (share > most) {
        most = share;
        best = spot;
      }
    }
  }
  return best;
}
