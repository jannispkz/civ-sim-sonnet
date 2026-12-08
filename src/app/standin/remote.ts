/** The page's handle on the stand-in history that runs in `worker.ts`. */
import type { ChronicleEvent, HistoryClient, HistoryOptions, HistoryStatus, HistoryUpdate, PlaceContext, Route, WorldSnapshot } from '../../shared/world.ts';
import type { FromWorker, SentSnapshot, ToWorker } from './worker.ts';

export function createRemoteHistory(options: HistoryOptions): Promise<HistoryClient> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const post = (message: ToWorker, transfer: Transferable[] = []): void => worker.postMessage(message, transfer);
  const listeners = new Set<(update: HistoryUpdate) => void>();
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const events: ChronicleEvent[] = [];
  let status: HistoryStatus = { year: 0, pace: 'paused', finished: false };
  let snapshot: WorldSnapshot;
  let routes: Route[] = [];
  let calls = 0;

  const receive = (sent: SentSnapshot): WorldSnapshot => {
    if (sent.routes) routes = sent.routes;
    return (snapshot = { ...sent, routes });
  };
  const call = <T>(method: 'advanceTo' | 'place' | 'somewhere' | 'save', arg = 0): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const id = ++calls;
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      post({ type: 'call', id, method, arg });
    });

  const client: HistoryClient = {
    seed: options.seed,
    get status() {
      return status;
    },
    get snapshot() {
      return snapshot;
    },
    events,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setPace(pace) {
      // Shown at once; the worker's next word confirms it.
      status = { ...status, pace };
      post({ type: 'pace', pace });
    },
    advanceTo: (year) => call<void>('advanceTo', year),
    place: (cell) => call<PlaceContext>('place', cell),
    somewhere: (salt) => call<number>('somewhere', salt),
    save: () => call<Uint8Array>('save'),
    dispose() {
      worker.terminate();
      listeners.clear();
      for (const call of waiting.values()) call.reject(new Error('The history was closed.'));
      waiting.clear();
    },
  };

  return new Promise((resolve, reject) => {
    worker.onerror = (event) => reject(new Error(event.message || 'The history could not start.'));
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'ready') {
        status = data.status;
        events.push(...data.events);
        receive(data.snapshot);
        resolve(client);
      } else if (data.type === 'update') {
        status = data.status;
        const update: HistoryUpdate = { status: data.status };
        if (data.snapshot) update.snapshot = receive(data.snapshot);
        if (data.events?.length) {
          events.push(...data.events);
          update.events = data.events;
        }
        for (const listener of [...listeners]) listener(update);
      } else {
        const call = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.type === 'result') call?.resolve(data.value);
        else call?.reject(new Error(data.message));
      }
    };
    post({ type: 'create', options }, []);
  });
}
