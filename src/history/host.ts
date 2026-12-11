/**
 * The worker's side of a running history: owns the engine, keeps the pace, sends snapshots a
 * few times a second and answers questions. It knows nothing of workers itself (it is handed a
 * way to load the Earth and a way to post), so the same code runs in the browser and in tests.
 */
import type { Earth } from '../shared/earth.ts';
import { stepLength, TODAY, watchYearsPerSecond, yearsOwed } from '../shared/time.ts';
import { Attention } from '../shared/interest.ts';
import { momentAmong, seenKinds } from '../shared/moments.ts';
import type { ChronicleEvent, EventKind, HistoryStatus, Pace, StatsSample, WorldSnapshot } from '../shared/world.ts';
import { nextCheckpoint } from './checkpoints.ts';
import { createEngine, type Engine } from './engine.ts';
import { wildPace } from './wild.ts';
import type { Reply, Request } from './protocol.ts';

/** Milliseconds between snapshots while the world is moving. */
const SNAPSHOT_EVERY = 300;
/** Longest stretch of stepping before looking at the mailbox again. */
const SLICE = 40;
/** 'fast' against 'watch'. */
const FAST = 3;

export interface Host {
  handle(request: Request): void;
}

export function createHost(loadEarth: () => Promise<Earth> | Earth, post: (reply: Reply, transfer: Transferable[]) => void): Host {
  let engine: Engine | undefined;
  let pace: Pace = 'paused';
  /** What has been seen at the Watch pace, which decides how fast that is, and the event time has slowed for. */
  let attention = new Attention();
  let news: number | undefined;
  /** Years the clock owes the world at the current pace. */
  let owed = 0;
  let last = 0;
  let sentAt = 0;
  let sentYear = NaN;
  let sentEvents = 0;
  let sentPace: Pace | undefined;
  let ticking = false;
  /** Requests to run to a year, oldest first. */
  const targets: { id: number; year: number; halts?: boolean; seen?: Set<EventKind> }[] = [];
  /** Requests that arrived before the engine was built. */
  const early: Request[] = [];

  /** The year at which the next checkpoint is due. */
  let due = Infinity;
  /** The step of the last checkpoint handed over, so that none is taken twice at one moment. */
  let keptStep = -1;

  /**
   * Statistics taken here and not by the page, which sees only the pictures that happen to reach
   * it: after every step, so that the same history is sampled in the same years at any pace.
   */
  let samples: StatsSample[] = [];
  const sample = (): void => {
    samples.push({ year: engine!.year, stats: engine!.stats() });
  };
  const handOver = (): void => {
    if (samples.length === 0) return;
    post({ type: 'samples', samples }, []);
    samples = [];
  };
  const answer = (id: number, value: Extract<Reply, { type: 'answer' }>['value'], transfer: Transferable[] = []): void => {
    handOver();
    post({ type: 'answer', id, value }, transfer);
  };

  /** An engine save of exactly now, handed to the page. Taken between steps, so that resuming from it is exact. */
  const keep = (): void => {
    const e = engine!;
    keptStep = e.world.s.step;
    const bytes = e.save();
    post({ type: 'checkpoint', year: e.year, step: e.world.s.step, bytes }, [bytes.buffer as ArrayBuffer]);
    due = nextCheckpoint(e.year);
  };

  /** One step of the engine, and a checkpoint if the step carried the year over a boundary. Returns whether it brought news to slow down for. */
  const stepOn = (): boolean => {
    const e = engine!;
    const had = e.events.length;
    e.step();
    sample();
    if (e.year >= due) keep();
    return hear(had);
  };

  /** Takes in the events since there were `had` of them. Only whoever watches at the Watch pace has time for them. */
  const hear = (had: number): boolean => {
    const events = engine!.events;
    if (events.length === had) return false;
    const watched = pace === 'watch' && targets.length === 0;
    if (!watched) attention.pass(events.slice(had));
    const found = watched ? attention.hear(events.slice(had)) : null;
    if (found) news = found.id;
    return found !== null;
  };

  const status = (): HistoryStatus => ({ year: engine!.year, pace, finished: engine!.finished, ...(news === undefined ? null : { news }) });

  const send = (withSnapshot: boolean): void => {
    const e = engine!;
    const reply: Reply = { type: 'update', status: status() };
    const transfer: Transferable[] = [];
    if (withSnapshot) {
      const snapshot: WorldSnapshot = e.snapshot();
      reply.snapshot = snapshot;
      // The layers are made fresh for each snapshot, so they can be handed over, not copied.
      for (const layer of Object.values(snapshot.cells)) transfer.push(layer.buffer as ArrayBuffer);
      sentYear = e.year;
    }
    if (e.events.length > sentEvents) {
      reply.events = e.events.slice(sentEvents);
      sentEvents = e.events.length;
    }
    sentAt = performance.now();
    sentPace = pace;
    handOver();
    post(reply, transfer);
  };

  /** Sends what has changed, with a snapshot if the year moved and one is due (or `now`). */
  const report = (now: boolean): void => {
    const e = engine!;
    const moved = e.year !== sentYear;
    if (moved && (now || performance.now() - sentAt >= SNAPSHOT_EVERY)) send(true);
    else if (pace !== sentPace || (now && e.events.length > sentEvents)) send(false);
  };

  const tick = (): void => {
    ticking = false;
    const e = engine;
    if (!e) return;
    const began = performance.now();
    const target = targets[0];
    if (target) {
      // Asked for a year: flat out until it is reached, whatever the pace, and past today if need be.
      let found: ChronicleEvent | null = null;
      while (!found && e.year < target.year && performance.now() - began < SLICE) {
        const had = e.events.length;
        stepOn();
        if (target.seen && e.events.length > had) found = momentAmong(e.events.slice(had), target.seen);
      }
      if (found || e.year >= target.year) {
        targets.shift();
        report(true);
        answer(target.id, found);
      } else report(false);
      last = performance.now();
      owed = 0;
    } else if (pace !== 'paused') {
      // History halts once, at today; set going again it runs on for as long as it is let.
      const limit = e.year < TODAY ? TODAY : Infinity;
      if (pace === 'max') {
        while (e.year < limit && performance.now() - began < SLICE) stepOn();
      } else {
        const average = e.mode === 'wild' ? wildPace(e.world) : watchYearsPerSecond(e.year);
        const rate = pace === 'fast' ? average * FAST : attention.rate(average, Math.min(0.25, (began - last) / 1000));
        // After a long pause of the thread (a hidden tab) do not try to catch up all at once.
        owed = yearsOwed(owed, (began - last) / 1000, rate, e.year);
        while (e.year < limit && owed >= stepLength(e.year) && performance.now() - began < SLICE) {
          owed -= stepLength(e.year);
          if (!stepOn()) continue;
          // Something to see: it is shown as it is at this very step, and time slows from here.
          owed = 0;
          report(true);
          break;
        }
      }
      last = began;
      if (limit === TODAY && e.year >= TODAY) {
        pace = 'paused';
        report(true);
      } else report(false);
    }
    schedule();
  };

  const schedule = (): void => {
    if (ticking || !engine) return;
    if (targets.length === 0 && pace === 'paused') return;
    ticking = true;
    // Flat out, come straight back after the mailbox has been read; otherwise a frame's rest.
    setTimeout(tick, targets.length > 0 || pace === 'max' ? 0 : 16);
  };

  const act = (request: Request): void => {
    const e = engine!;
    switch (request.type) {
      case 'pace':
        pace = request.pace;
        if (request.away) attention.lost(request.away);
        if (request.linger) attention.linger(request.linger);
        last = performance.now();
        owed = 0;
        report(false);
        schedule();
        break;
      case 'advance':
        targets.push({ id: request.id, year: request.year });
        schedule();
        break;
      case 'seek':
        targets.push({ id: request.id, year: request.year, halts: true, seen: request.moments ? seenKinds(e.events) : undefined });
        schedule();
        break;
      case 'halt': {
        const halted = targets.filter((t) => t.halts);
        if (halted.length === 0) break;
        for (const target of halted) targets.splice(targets.indexOf(target), 1);
        report(true);
        for (const target of halted) answer(target.id, null);
        break;
      }
      case 'place':
        answer(request.id, e.place(request.cell));
        break;
      case 'notable':
        answer(request.id, e.notable(request.notable));
        break;
      case 'obituary':
        answer(request.id, e.obituary(request.polity));
        break;
      case 'somewhere':
        answer(request.id, e.somewhere(request.salt));
        break;
      case 'act': {
        // The world just before the act is kept, exactly, so that it is always cheap to go back to and branch from.
        // A checkpoint already stands at this step when one was due, or when another act came first.
        if (e.world.s.step !== keptStep) keep();
        const had = e.events.length;
        const result = e.act(request.act);
        hear(had);
        // The page sees what it did at once, and the answer comes after the snapshot that shows it.
        if (result.ok) {
          sample();
          send(true);
        }
        answer(request.id, result);
        break;
      }
      case 'preview':
        answer(request.id, e.preview(request.act));
        break;
      case 'teachable':
        answer(request.id, e.teachable(request.cell));
        break;
      case 'save': {
        const bytes = e.save();
        answer(request.id, bytes, [bytes.buffer as ArrayBuffer]);
        break;
      }
      case 'fingerprint':
        answer(request.id, { year: e.year, hash: e.hash() });
        break;
      case 'start':
        break;
    }
  };

  const guarded = (request: Request): void => {
    try {
      act(request);
    } catch (error) {
      post({ type: 'failed', id: 'id' in request ? request.id : undefined, message: error instanceof Error ? error.message : String(error) }, []);
    }
  };

  return {
    handle(request: Request): void {
      if (request.type === 'start') {
        if (engine) return;
        void (async () => {
          try {
            engine = createEngine(await loadEarth(), request.seed, request.saved, request.mode);
            attention = new Attention(engine.events);
            sample();
            send(true);
            // A new world keeps its first moment; a resumed one has had its own.
            if (request.saved) due = nextCheckpoint(engine.year);
            else keep();
            for (const waiting of early.splice(0)) guarded(waiting);
          } catch (error) {
            post({ type: 'failed', message: error instanceof Error ? error.message : String(error) }, []);
          }
        })();
        return;
      }
      if (!engine) early.push(request);
      else guarded(request);
    },
  };
}
