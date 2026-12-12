/**
 * The page's handle on a history running in a worker (see `HistoryClient` in the contract).
 * The page never touches the engine: it reads the latest snapshot and asks questions.
 */
import type { ActPreview, ActResult, Checkpoint, ChronicleEvent, CreateHistoryClient, HistoryClient, HistoryOptions, HistoryStatus, HistoryUpdate, Notable, Obituary, Pace, PlaceContext, StatsSample, TeachOption, Watching, WorldSnapshot } from '../shared/world.ts';
import type { Reply, Request, WorkerLike } from './protocol.ts';

interface Waiting {
  resolve(value: never): void;
  reject(error: Error): void;
}

/** Starts a history on a worker that is already running the engine, and resolves with the first snapshot in hand. */
export function connect(worker: WorkerLike, options: HistoryOptions): Promise<HistoryClient> {
  return new Promise<HistoryClient>((ready, refuse) => {
    let status: HistoryStatus | undefined;
    let snapshot: WorldSnapshot | undefined;
    const events: ChronicleEvent[] = [];
    const listeners = new Set<(update: HistoryUpdate) => void>();
    const waiting = new Map<number, Waiting>();
    let nextId = 1;
    let disposed = false;
    let started = false;
    /** Checkpoints that arrived before anyone asked for them. */
    const kept: Checkpoint[] = [];
    let taker: ((checkpoint: Checkpoint) => void) | undefined;
    /** Statistics likewise. */
    const sampled: StatsSample[] = [];
    let counter: ((sample: StatsSample) => void) | undefined;

    const send = (request: Request, transfer: Transferable[] = []): void => {
      if (!disposed) worker.postMessage(request, transfer);
    };

    const ask = <T>(request: (id: number) => Request): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        if (disposed) {
          reject(new Error('this history has been disposed of'));
          return;
        }
        const id = nextId++;
        waiting.set(id, { resolve: resolve as (value: never) => void, reject });
        send(request(id));
      });

    const fail = (error: Error): void => {
      for (const one of waiting.values()) one.reject(error);
      waiting.clear();
      if (!started) refuse(error);
    };

    const client: HistoryClient = {
      seed: options.seed,
      get status(): HistoryStatus {
        return status!;
      },
      get snapshot(): WorldSnapshot {
        return snapshot!;
      },
      events,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      setPace(pace: Pace, how?: Watching) {
        // Shown at once; the worker's next word confirms it.
        if (status) status = { ...status, pace };
        send({ type: 'pace', pace, ...how });
      },
      advanceTo: (year) => ask<null>((id) => ({ type: 'advance', id, year })).then(() => undefined),
      seek: (year, moments) => ask<ChronicleEvent | null>((id) => ({ type: 'seek', id, year, moments })),
      halt: () => send({ type: 'halt' }),
      place: (cell) => ask<PlaceContext>((id) => ({ type: 'place', id, cell })),
      notable: (id) => ask<Notable | null>((req) => ({ type: 'notable', id: req, notable: id })),
      obituary: (id) => ask<Obituary | null>((req) => ({ type: 'obituary', id: req, polity: id })),
      somewhere: (salt) => ask<number>((id) => ({ type: 'somewhere', id, salt })),
      save: () => ask<Uint8Array>((id) => ({ type: 'save', id })),
      act: (act) => ask<ActResult>((id) => ({ type: 'act', id, act })),
      preview: (act) => ask<ActPreview>((id) => ({ type: 'preview', id, act })),
      teachable: (cell) => ask<TeachOption[]>((id) => ({ type: 'teachable', id, cell })),
      fingerprint: () => ask<{ year: number; hash: number }>((id) => ({ type: 'fingerprint', id })),
      checkpoints(listener) {
        taker = listener;
        for (const checkpoint of kept.splice(0)) listener(checkpoint);
        return () => {
          if (taker === listener) taker = undefined;
        };
      },
      samples(listener) {
        counter = listener;
        for (const sample of sampled.splice(0)) listener(sample);
        return () => {
          if (counter === listener) counter = undefined;
        };
      },
      dispose() {
        if (disposed) return;
        fail(new Error('this history has been disposed of'));
        disposed = true;
        listeners.clear();
        worker.terminate();
      },
    };

    worker.addEventListener('message', (event) => {
      if (disposed) return;
      const reply: Reply = event.data;
      if (reply.type === 'update') {
        status = reply.status;
        if (reply.snapshot) snapshot = reply.snapshot;
        if (reply.events) for (const e of reply.events) events.push(e);
        if (!started) {
          // The first update always carries a snapshot, so the client is complete from the start.
          started = true;
          ready(client);
        }
        const update: HistoryUpdate = { status: reply.status, snapshot: reply.snapshot, events: reply.events };
        for (const listener of [...listeners]) listener(update);
      } else if (reply.type === 'samples') {
        for (const sample of reply.samples) {
          if (counter) counter(sample);
          else sampled.push(sample);
        }
      } else if (reply.type === 'checkpoint') {
        const checkpoint: Checkpoint = { year: reply.year, step: reply.step, bytes: reply.bytes };
        if (taker) taker(checkpoint);
        else kept.push(checkpoint);
      } else if (reply.type === 'answer') {
        const one = waiting.get(reply.id);
        waiting.delete(reply.id);
        one?.resolve(reply.value as never);
      } else if (reply.id === undefined) {
        fail(new Error(reply.message));
      } else {
        const one = waiting.get(reply.id);
        waiting.delete(reply.id);
        one?.reject(new Error(reply.message));
      }
    });
    worker.addEventListener('error', (event) => fail(new Error(event.message || 'the history worker stopped')));

    // The save is copied, not handed over: the caller may well want to keep it.
    send({ type: 'start', seed: options.seed, mode: options.mode, saved: options.saved });
  });
}

export const createHistoryClient: CreateHistoryClient = (options) => connect(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike, options);
