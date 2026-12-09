/**
 * Resumes a history from engine saves taken at chosen years and checks each against the history
 * that never stopped, byte for byte. A worker for tests/rewind.test.ts; send it a `RewindJob`.
 */
import { readEarth } from '../src/earth/node.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import type { Mode } from '../src/shared/world.ts';

export interface RewindJob {
  seed: string;
  mode: Mode;
  /** Years to take a save at (the first step at or after each). */
  points: number[];
  /** Years each resumed history runs on. */
  span: number;
}

export interface Digest {
  year: number;
  step: number;
  hash: number;
  /** Over every byte of a full save, which holds every array and the whole state. */
  bytes: string;
  chronicle: string;
}

export interface RewindReport {
  /** For each point: the year and step the save was taken at, and what the world was `span` years on, two ways. */
  rows: { point: number; at: number; step: number; saveBytes: number; whole: Digest; resumed: Digest }[];
  seconds: number;
}

export type RewindReply = { type: 'done'; report: RewindReport } | { type: 'failed'; message: string };

export function digest(engine: Engine): Digest {
  return {
    year: engine.year,
    step: engine.world.s.step,
    hash: engine.hash() >>> 0,
    bytes: String(Bun.hash(engine.save())),
    chronicle: String(Bun.hash(JSON.stringify(engine.events))),
  };
}

function run(job: RewindJob): RewindReport {
  const started = performance.now();
  const earth = readEarth();
  const engine = createEngine(earth, job.seed, undefined, job.mode);
  const saves = new Map<number, { bytes: Uint8Array; at: number; step: number }>();
  const marks = new Map<number, Digest>();
  // The one history that never stops: saved at each point, looked at a span later.
  const wanted = job.points.flatMap((p) => [
    { year: p, save: true },
    { year: p + job.span, save: false },
  ]);
  wanted.sort((a, b) => a.year - b.year || Number(b.save) - Number(a.save));
  for (const { year, save } of wanted) {
    engine.advanceTo(year);
    const point = save ? year : year - job.span;
    if (save) saves.set(point, { bytes: engine.save(), at: engine.year, step: engine.world.s.step });
    else marks.set(point, digest(engine));
  }
  const rows: RewindReport['rows'] = [];
  for (const point of job.points) {
    const kept = saves.get(point)!;
    const resumed = createEngine(earth, job.seed, kept.bytes);
    resumed.advanceTo(point + job.span);
    rows.push({ point, at: kept.at, step: kept.step, saveBytes: kept.bytes.length, whole: marks.get(point)!, resumed: digest(resumed) });
  }
  return { rows, seconds: (performance.now() - started) / 1000 };
}

interface Scope {
  postMessage(message: RewindReply): void;
  onmessage: ((event: MessageEvent<RewindJob>) => void) | null;
}

(self as unknown as Scope).onmessage = (event) => {
  const scope = self as unknown as Scope;
  try {
    scope.postMessage({ type: 'done', report: run(event.data) });
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof Error ? (error.stack ?? error.message) : String(error) });
  }
};
