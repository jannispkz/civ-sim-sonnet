/**
 * The stand-in history as a `HistoryClient`. It runs in the page, in small slices between frames;
 * the real engine runs in a worker and only this file's shape is shared with it.
 */
import type { Earth } from '../../shared/earth.ts';
import { TODAY, watchYearsPerSecond } from '../../shared/time.ts';
import type { ChronicleEvent, HistoryClient, HistoryOptions, HistoryStatus, HistoryUpdate, Pace, PlaceContext, WorldSnapshot } from '../../shared/world.ts';
import { StandinWorld, stepYears, type WorldSave } from './world.ts';

/** How many times watching speed each pace runs at. */
const SPEED: Record<Pace, number> = { paused: 0, watch: 1, fast: 4, max: 14 };
/** Milliseconds of stepping allowed in one slice, so that frames keep coming. */
const SLICE: Record<Pace, number> = { paused: 0, watch: 5, fast: 7, max: 9 };
/** In a worker there are no frames to keep, so a slice may run several times as long. */
const ROOM = typeof document === 'undefined' ? 3 : 1;

export function createStandinHistory(earth: Earth, options: HistoryOptions): HistoryClient {
  const world = new StandinWorld(earth, options.seed);
  if (options.saved) world.restore(JSON.parse(new TextDecoder().decode(options.saved)) as WorldSave);

  const listeners = new Set<(update: HistoryUpdate) => void>();
  const status: HistoryStatus = { year: world.year, pace: 'paused', finished: world.finishedToday };
  let snapshot: WorldSnapshot = world.snapshot();
  let routesAt = world.routesVersion;
  let told = world.events.length;
  let owed = 0;
  let last = 0;
  let lastSnapshot = 0;
  let stale = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const emit = (withSnapshot: boolean): void => {
    const update: HistoryUpdate = { status: { ...status } };
    if (withSnapshot) {
      snapshot = world.snapshot(snapshot, routesAt);
      routesAt = world.routesVersion;
      update.snapshot = snapshot;
      stale = false;
    }
    if (world.events.length > told) {
      update.events = world.events.slice(told);
      told = world.events.length;
    }
    for (const listener of listeners) listener(update);
  };

  /** Steps until the time is up. Returns whether the world moved. */
  const run = (until: number, budget: number): boolean => {
    const start = performance.now();
    let moved = false;
    while (world.year < until && performance.now() - start < budget) {
      const wasToday = world.finishedToday;
      world.advance();
      moved = true;
      if (!wasToday && world.finishedToday) {
        // History pauses when it reaches today. It may be sent on from there.
        status.pace = 'paused';
        status.finished = true;
        break;
      }
    }
    return moved;
  };

  /** Asked through a function because stepping may pause the world behind the type checker's back. */
  const paused = (): boolean => status.pace === 'paused';

  const tick = (): void => {
    timer = undefined;
    if (disposed || paused()) return;
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - last) / 1000);
    last = now;
    owed += elapsed * watchYearsPerSecond(world.year) * SPEED[status.pace];
    const step = stepYears(world.year);
    let moved = false;
    if (owed >= step) {
      const from = world.year;
      moved = run(world.year + owed, SLICE[status.pace] * ROOM);
      owed -= world.year - from;
      // If the slice ran out, the rest of the debt is dropped: better late than a frozen page.
      if (owed > step) owed = step;
    }
    if (moved) stale = true;
    // Between steps the date still moves, so that the clock does not tick in jumps of five years.
    status.year = paused() ? world.year : world.year + Math.max(0, Math.min(owed, step));
    const due = stale && now - lastSnapshot > 110;
    if (due) lastSnapshot = now;
    emit(due || paused());
    if (!paused()) timer = setTimeout(tick, 33);
  };

  return {
    seed: options.seed,
    get status() {
      return status;
    },
    get snapshot() {
      return snapshot;
    },
    get events(): ChronicleEvent[] {
      return world.events;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setPace(pace: Pace) {
      if (pace === status.pace) return;
      status.pace = pace;
      status.year = world.year;
      owed = 0;
      last = performance.now();
      if (pace === 'paused') {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        emit(stale);
      } else {
        emit(false);
        if (timer === undefined) timer = setTimeout(tick, 16);
      }
    },
    advanceTo(year: number) {
      return new Promise<void>((resolve) => {
        const slice = (): void => {
          if (disposed) return resolve();
          run(year, 12);
          status.year = world.year;
          if (world.year < year && !(world.year >= TODAY && year <= TODAY)) {
            setTimeout(slice, 0);
            return;
          }
          emit(true);
          resolve();
        };
        slice();
      });
    },
    place(cell: number): Promise<PlaceContext> {
      return Promise.resolve(world.place(cell));
    },
    somewhere(salt: number): Promise<number> {
      return Promise.resolve(world.somewhere(salt));
    },
    save(): Promise<Uint8Array> {
      return Promise.resolve(new TextEncoder().encode(JSON.stringify(world.save())));
    },
    dispose() {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      listeners.clear();
    },
  };
}
