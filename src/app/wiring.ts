/**
 * The one place that knows where the history engine and the street level come from. To swap the
 * stand-ins for the real modules, change only this file:
 *
 *   export { createHistoryClient } from '../history/client.ts';
 *   export { StreetScreen, createRegister } from '../street/index.ts';
 */
import { fetchEarth } from '../earth/fetch.ts';
import type { Earth } from '../shared/earth.ts';

export { createRemoteHistory as createHistoryClient } from './standin/remote.ts';
export { StreetScreen, createRegister, dateRegister } from '../street/index.ts';

let planet: Promise<Earth> | undefined;

/** The page fetches the planet once. A history in a worker fetches its own copy. */
export function loadEarth(): Promise<Earth> {
  return (planet ??= fetchEarth());
}
