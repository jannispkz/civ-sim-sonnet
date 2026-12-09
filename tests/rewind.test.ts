/**
 * Going back: a history resumed from a checkpoint is the history that never stopped, and making
 * a branch changes nothing in the world it came from. Whole histories take about two minutes, so
 * the checks run side by side in workers (scripts/history-rewind.ts) and the tests read their reports.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { nextCheckpoint } from '../src/history/checkpoints.ts';
import { connect } from '../src/history/client.ts';
import type { WorkerLike } from '../src/history/protocol.ts';
import { START_YEAR, TODAY } from '../src/shared/time.ts';
import type { Checkpoint, HistoryClient, Mode } from '../src/shared/world.ts';
import type { RewindJob, RewindReply, RewindReport } from '../scripts/history-rewind.ts';

function rewind(job: RewindJob): Promise<RewindReport> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../scripts/history-rewind.ts', import.meta.url).href);
    worker.onmessage = (event: MessageEvent<RewindReply>) => {
      worker.terminate();
      if (event.data.type === 'done') resolve(event.data.report);
      else reject(new Error(event.data.message));
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(job);
  });
}

const liveWorker = () => new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url).href) as unknown as WorkerLike;

/** The years to resume from: early foragers, early farmers, empires, the printing age, the machine age, today and after it. */
const POINTS = [-9249, -3599, 751, 1501, 1881, 2001, 2076];
const JOBS: { seed: string; mode: Mode }[] = [
  { seed: 'hearth', mode: 'real' },
  { seed: 'ember', mode: 'real' },
  { seed: 'atlas', mode: 'wild' },
  { seed: 'tidewater', mode: 'wild' },
];

/** Saves taken as a history runs, by year. */
function collect(client: HistoryClient): Checkpoint[] {
  const taken: Checkpoint[] = [];
  client.checkpoints((checkpoint) => taken.push(checkpoint));
  return taken;
}

interface Branches {
  taken: Checkpoint[];
  /** The save of each of two branches made from one checkpoint and run to the same year. */
  first: string;
  second: string;
  parentWithBranches: string;
  parentAlone: string;
  branchYear: number;
}

let reports: { seed: string; mode: Mode; report: RewindReport }[];
let branches: Branches;

/** Two branches from one checkpoint, while the world they came from goes on; and the same world run alone. */
async function branching(): Promise<Branches> {
  const seed = 'hearth';
  const parent = await connect(liveWorker(), { seed, mode: 'real' });
  const alone = await connect(liveWorker(), { seed, mode: 'real' });
  const taken = collect(parent);
  await Promise.all([parent.advanceTo(-3000), alone.advanceTo(-3000)]);
  const from = taken.filter((c) => c.year <= -3200).pop()!;
  const branch = async () => {
    // Each branch gets its own copy of the bytes, as the page's own would.
    const client = await connect(liveWorker(), { seed, saved: from.bytes.slice() });
    await client.advanceTo(-3200 + 700);
    const save = await client.save();
    client.dispose();
    return String(Bun.hash(save));
  };
  const [first, second] = await Promise.all([branch(), branch()]);
  await Promise.all([parent.advanceTo(-1500), alone.advanceTo(-1500)]);
  const [a, b] = await Promise.all([parent.save(), alone.save()]);
  parent.dispose();
  alone.dispose();
  return { taken, first, second, parentWithBranches: String(Bun.hash(a)), parentAlone: String(Bun.hash(b)), branchYear: from.year };
}

beforeAll(async () => {
  const [done, made] = await Promise.all([Promise.all(JOBS.map(async (job) => ({ ...job, report: await rewind({ ...job, points: POINTS, span: 60 }) }))), branching()]);
  reports = done;
  branches = made;
}, 600_000);

describe('when checkpoints are taken', () => {
  test('are due more often where running is slow, and always at the start and at today', () => {
    expect(nextCheckpoint(START_YEAR)).toBe(-9249);
    expect(nextCheckpoint(-3999)).toBe(-3599);
    expect(nextCheckpoint(1)).toBe(151);
    expect(nextCheckpoint(1500)).toBe(1501);
    expect(nextCheckpoint(2001)).toBe(TODAY);
    expect(nextCheckpoint(TODAY)).toBe(2076);
    let gaps = 0;
    let at = START_YEAR;
    let worst = 0;
    let before = 0;
    while (at < 2500) {
      const next = nextCheckpoint(at);
      expect(next).toBeGreaterThan(at);
      if (at < TODAY) {
        gaps++;
        before++;
      }
      worst = Math.max(worst, next - at);
      at = next;
    }
    // About forty to today, and none further apart than 750 years.
    expect(before).toBeGreaterThan(35);
    expect(before).toBeLessThan(45);
    expect(worst).toBeLessThanOrEqual(750);
    expect(gaps).toBe(before);
  });
});

describe('resuming from a checkpoint', () => {
  for (const job of JOBS) {
    test(`${job.seed} (${job.mode}) matches the history that never stopped, in every array and every event`, () => {
      const { report } = reports.find((r) => r.seed === job.seed)!;
      expect(report.rows.length).toBe(POINTS.length);
      for (const row of report.rows) {
        expect(row.resumed.year).toBe(row.whole.year);
        expect(row.resumed.step).toBe(row.whole.step);
        expect(row.resumed.hash).toBe(row.whole.hash);
        expect(row.resumed.chronicle).toBe(row.whole.chronicle);
        expect(row.resumed.bytes).toBe(row.whole.bytes);
        expect(row.whole.year).toBeGreaterThan(row.at);
      }
      // Resuming from today runs on into the future, which is also exact.
      expect(report.rows.some((r) => r.at < TODAY && r.whole.year > TODAY)).toBe(true);
    });
  }
});

describe('the worker hands over checkpoints', () => {
  test('one at the very start, then each as the year crosses a boundary, between steps', () => {
    const { taken } = branches;
    expect(taken[0].year).toBe(START_YEAR);
    expect(taken[0].step).toBe(0);
    const years = taken.map((c) => c.year);
    expect(years.slice(0, 4)).toEqual([START_YEAR, -9249, -8499, -7749]);
    expect(years).toContain(-3599);
    for (let i = 1; i < taken.length; i++) {
      // Each is the first step at or after its boundary, and in order.
      expect(taken[i].step).toBeGreaterThan(taken[i - 1].step);
      expect(taken[i].year).toBeGreaterThanOrEqual(nextCheckpoint(taken[i - 1].year) - 1e-9);
      expect(taken[i].year).toBeLessThan(nextCheckpoint(taken[i - 1].year) + 5);
    }
  });
});

describe('branching', () => {
  test('a branch made twice from one checkpoint comes out the same', () => {
    expect(branches.first).toBe(branches.second);
    expect(branches.branchYear).toBeLessThanOrEqual(-3200);
  });

  test('the world it came from carries on exactly as if nothing had been made', () => {
    expect(branches.parentWithBranches).toBe(branches.parentAlone);
  });
});
