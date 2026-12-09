/**
 * Runs one history in a worker and reports what it saw at chosen years. The tests start several
 * of these at once, because a whole history takes about a minute and they need four of them.
 *
 * Send it a `Job`; it posts a `Mark` at each year asked for, a `saved` message if asked to
 * save, and `done` at the end.
 */
import { readEarth } from '../src/earth/node.ts';
import { resourceBit } from '../src/shared/earth.ts';
import type { ChronicleEvent, Mode, WorldStats } from '../src/shared/world.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { T } from '../src/history/techs.ts';

export interface Job {
  seed: string;
  /** For a new history; real history if left out. */
  mode?: Mode;
  /** Years to report at, rising; the run ends at the last. */
  years: number[];
  /** Continue from a save instead of starting at the beginning. */
  saved?: Uint8Array;
  /** Post a save when this year is reached (one of `years`). */
  saveAt?: number;
  /** Take the coal out of the Earth first. */
  noCoal?: boolean;
  /** Read the world in every way there is, every this many steps. */
  readEvery?: number;
}

export interface Mark {
  year: number;
  hash: number;
  /** A fingerprint of every chronicle event so far. */
  chronicle: number;
  events: number;
  stats: WorldStats;
}

export interface Report {
  marks: Mark[];
  /** Year each of these was first done anywhere, null if never. */
  firsts: Record<'printing' | 'science' | 'steam' | 'factories' | 'railways', number | null>;
  /** Longitude and latitude of each place farming began. */
  origins: [number, number][];
  /** States that at some time were the largest on Earth with a million square kilometres or more. */
  risen: number;
  /** How many of those have since ended or lost more than half of that land. */
  fallen: number;
  turningPoints: number;
  kinds: string[];
  saveBytes: number;
  seconds: number;
}

export type JobReply = { type: 'saved'; year: number; bytes: Uint8Array } | { type: 'done'; report: Report } | { type: 'failed'; message: string };

function digest(events: ChronicleEvent[]): number {
  let h = 2166136261;
  for (const e of events) {
    const line = `${e.id}|${e.year}|${e.kind}|${e.cell}|${e.importance}|${e.text}`;
    for (let i = 0; i < line.length; i++) h = Math.imul(h ^ line.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

/** Every way of looking at the world. None of them may change it. */
function look(engine: Engine, salt: number): void {
  engine.snapshot();
  engine.stats();
  for (let i = 0; i < 4; i++) engine.place(engine.somewhere(salt * 7 + i));
  engine.save();
  engine.hash();
}

function run(job: Job): Report {
  const started = performance.now();
  let earth = readEarth();
  if (job.noCoal) {
    const coal = resourceBit('coal');
    earth = { ...earth, resources: earth.resources.map((bits) => bits & ~coal) };
  }
  const engine = createEngine(earth, job.seed, job.saved, job.mode);
  const w = engine.world;
  const marks: Mark[] = [];
  const leaders = new Map<number, number>();
  let steps = 0;
  for (const year of job.years) {
    while (engine.year < year) {
      engine.step();
      steps++;
      if (job.readEvery && steps % job.readEvery === 0) look(engine, steps);
      if (steps % 50 === 0) {
        let top: { id: number; area: number } | undefined;
        for (const id of w.s.alive) {
          const pol = w.s.polities[id - 1];
          if (!top || pol.area > top.area) top = pol;
        }
        if (top && top.area >= 1e6) leaders.set(top.id, Math.max(top.area, leaders.get(top.id) ?? 0));
      }
    }
    marks.push({ year, hash: engine.hash() >>> 0, chronicle: digest(engine.events), events: engine.events.length, stats: engine.stats() });
    if (job.saveAt === year) {
      const bytes = engine.save();
      (self as unknown as Scope).postMessage({ type: 'saved', year, bytes }, [bytes.buffer as ArrayBuffer]);
    }
  }
  let fallen = 0;
  for (const [id, area] of leaders) {
    const pol = w.s.polities[id - 1];
    if (pol.ended || pol.area < 0.5 * area) fallen++;
  }
  const first = w.s.techFirst;
  return {
    marks,
    firsts: { printing: first[T.printing], science: first[T.science], steam: first[T.steam], factories: first[T.factories], railways: first[T.railways] },
    origins: w.s.origins.map((p) => [w.geo.pLon[p], w.geo.pLat[p]]),
    risen: leaders.size,
    fallen,
    turningPoints: engine.events.filter((e) => e.importance === 3).length,
    kinds: [...new Set(engine.events.map((e) => e.kind))].sort(),
    saveBytes: engine.save().length,
    seconds: (performance.now() - started) / 1000,
  };
}

interface Scope {
  postMessage(message: JobReply, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<Job>) => void) | null;
}

(self as unknown as Scope).onmessage = (event) => {
  const scope = self as unknown as Scope;
  try {
    scope.postMessage({ type: 'done', report: run(event.data) });
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof Error ? (error.stack ?? error.message) : String(error) });
  }
};
