/**
 * One piece of news followed up: where it happened, and what can still be done about it. Only what
 * is still possible for its year is offered. The past is kept as a map, so a thing is watched while
 * it is going on, and gone back to after.
 */
import { distanceKm } from '../shared/grid.ts';
import { stepLength } from '../shared/time.ts';
import { Strife, type ChronicleEvent, type EventKind } from '../shared/world.ts';
import type { Session } from './session.ts';

/** Years after a thing happened that going there still shows it. */
const FRESH_YEARS = 10;
/** Years a war, a plague or a famine may still be going on where it was first told of. */
const LASTING_YEARS = 40;

const TROUBLE: Partial<Record<EventKind, number>> = { war: Strife.War, plague: Strife.Plague, famine: Strife.Famine };

export interface Offers {
  /** It is still to be seen: go down and watch. */
  watch: boolean;
  /** People live where it happened, and one of them can be followed. */
  follow: boolean;
  /** The year to look back to, just before it, if the past is kept from then. */
  rewind: number | null;
}

export function offersFor(session: Session, event: ChronicleEvent): Offers {
  const { cell } = event;
  const present = session.status.year;
  const peopled = !session.replay && cell >= 0 && session.live.cells.population[cell] >= 1;
  const ago = present - event.year;
  const trouble = TROUBLE[event.kind];
  const watch = peopled && (ago <= FRESH_YEARS || (trouble !== undefined && ago <= LASTING_YEARS && (session.live.cells.strife[cell] & trouble) !== 0));
  const before = event.year - Math.max(1, stepLength(event.year));
  const first = session.keyframes.frames[0];
  const rewind = before < present - 0.5 && first && first.year <= before && session.replay?.year !== before ? before : null;
  return { watch, follow: peopled, rewind };
}

/** The town a thing happened at or near, or failing one the real name of the country; empty if neither. */
export function placeOf(session: Session, cell: number): string {
  const town = session.cityAt(cell);
  if (town) return `At ${town.name}`;
  let near: { name: string; km: number } | null = null;
  for (const city of session.shown.cities) {
    if (city.ruined) continue;
    const km = distanceKm(city.cell, cell);
    if (km < 150 && (!near || km < near.km)) near = { name: city.name, km };
  }
  if (near) return `Near ${near.name}`;
  const { earth } = session.shell;
  const name = earth.features[earth.riverName[cell]]?.name || earth.features[earth.region[cell]]?.name;
  return name && !name.includes('.') ? name.replace(/^horn/, 'Horn') : '';
}
