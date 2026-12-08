/**
 * The stand-in history in a worker, as the real engine will be: the page only draws. This file is
 * the worker's side; `remote.ts` is the page's.
 */
import { fetchEarth } from '../../earth/fetch.ts';
import type { HistoryClient, HistoryOptions, HistoryStatus, HistoryUpdate, ChronicleEvent, Pace, Route, WorldSnapshot } from '../../shared/world.ts';
import { createStandinHistory } from './history.ts';

export type ToWorker = { type: 'create'; options: HistoryOptions } | { type: 'pace'; pace: Pace } | { type: 'call'; id: number; method: 'advanceTo' | 'place' | 'somewhere' | 'save'; arg: number };

/** A snapshot on its way to the page. Routes are left out while they have not changed. */
export type SentSnapshot = Omit<WorldSnapshot, 'routes'> & { routes: Route[] | null };

export type FromWorker =
  | { type: 'ready'; status: HistoryStatus; snapshot: SentSnapshot; events: ChronicleEvent[] }
  | { type: 'update'; status: HistoryStatus; snapshot?: SentSnapshot; events?: ChronicleEvent[] }
  | { type: 'result'; id: number; value: unknown }
  | { type: 'failed'; id: number; message: string };

const scope = self as unknown as { postMessage(message: FromWorker, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<ToWorker>) => void) | null };

let client: HistoryClient | null = null;
let sentRoutes: Route[] | null = null;

/** The cell arrays are handed over, not copied: the worker makes fresh ones for every snapshot. */
function send(snapshot: WorldSnapshot): [SentSnapshot, Transferable[]] {
  const same = snapshot.routes === sentRoutes;
  sentRoutes = snapshot.routes;
  const buffers = Object.values(snapshot.cells).map((array) => (array as Uint8Array).buffer as ArrayBuffer);
  return [same ? { ...snapshot, routes: null } : snapshot, buffers];
}

function forward(update: HistoryUpdate): void {
  if (!update.snapshot) return scope.postMessage({ type: 'update', status: update.status, events: update.events });
  const [snapshot, buffers] = send(update.snapshot);
  scope.postMessage({ type: 'update', status: update.status, snapshot, events: update.events }, buffers);
}

scope.onmessage = async ({ data }) => {
  if (data.type === 'create') {
    client = createStandinHistory(await fetchEarth(), data.options);
    const events = client.events.slice();
    // A copy goes out first, so that the history keeps its own to build the next one from.
    const first = client.snapshot;
    const copy: WorldSnapshot = { ...first, cells: Object.fromEntries(Object.entries(first.cells).map(([key, array]) => [key, array.slice()])) as unknown as WorldSnapshot['cells'] };
    const [snapshot, buffers] = send(copy);
    sentRoutes = first.routes;
    scope.postMessage({ type: 'ready', status: { ...client.status }, snapshot, events }, buffers);
    client.subscribe(forward);
    return;
  }
  if (!client) return;
  if (data.type === 'pace') return client.setPace(data.pace);
  try {
    const value = data.method === 'advanceTo' ? await client.advanceTo(data.arg) : data.method === 'place' ? await client.place(data.arg) : data.method === 'somewhere' ? await client.somewhere(data.arg) : await client.save();
    scope.postMessage({ type: 'result', id: data.id, value }, value instanceof Uint8Array ? [value.buffer as ArrayBuffer] : []);
  } catch (error) {
    scope.postMessage({ type: 'failed', id: data.id, message: error instanceof Error ? error.message : String(error) });
  }
};
