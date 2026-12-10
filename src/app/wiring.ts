/** The one place that knows where the history engine and the street level come from. */
import { fetchEarth } from '../earth/fetch.ts';
import type { Earth } from '../shared/earth.ts';

export { createHistoryClient } from '../history/client.ts';
export { APPEAR, CLOSE, NearView, Person, SPEEDS, alignRegister, askAfterNotables, branchRegister, clock, createRegister, dateRegister } from '../street/index.ts';

let planet: Promise<Earth> | undefined;

/** The page fetches the planet once. A history in a worker fetches its own copy. */
export function loadEarth(): Promise<Earth> {
  return (planet ??= fetchEarth());
}
