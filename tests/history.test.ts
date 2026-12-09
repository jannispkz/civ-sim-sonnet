/**
 * The history engine, tested on whole histories. A history takes about a minute, so the four
 * the tests need run side by side in workers (scripts/history-job.ts) and every test below
 * reads from their reports.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { CELLS, cellAt, distanceKm } from '../src/shared/grid.ts';
import { START_YEAR, TODAY } from '../src/shared/time.ts';
import type { HistoryClient, HistoryUpdate, WorldSnapshot } from '../src/shared/world.ts';
import { connect } from '../src/history/client.ts';
import type { WorkerLike } from '../src/history/protocol.ts';
import type { Job, JobReply, Mark, Report } from '../scripts/history-job.ts';

const SEED = 'hearth';

function run(job: Job, onSaved?: (bytes: Uint8Array) => void): Promise<Report> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../scripts/history-job.ts', import.meta.url).href);
    worker.onmessage = (event: MessageEvent<JobReply>) => {
      const reply = event.data;
      if (reply.type === 'saved') onSaved?.(reply.bytes);
      else {
        worker.terminate();
        if (reply.type === 'done') resolve(reply.report);
        else reject(new Error(reply.message));
      }
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(job);
  });
}

const liveWorker = () => new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url).href) as unknown as WorkerLike;

/** Resolves with the first update that satisfies the test. */
function until(client: HistoryClient, wanted: (update: HistoryUpdate) => boolean): Promise<HistoryUpdate> {
  return new Promise((resolve) => {
    const stop = client.subscribe((update) => {
      if (!wanted(update)) return;
      stop();
      resolve(update);
    });
  });
}

interface Live {
  startYear: number;
  startPace: string;
  cells: number;
  snapshotsWhileRunning: number;
  yearAfterRunning: number;
  yearWhenPaused: number;
  yearAfterWaiting: number;
  advancedSnapshotYear: number;
  advancedStatusYear: number;
  cell: number;
  placeCell: number;
  placeSeed: string;
  placePeople: number;
  saveBytes: number;
  resumedYear: number;
  eventsBefore: string;
  eventsResumed: string;
  futureA: string;
  futureB: string;
}

/** One history driven through the real client and a worker, then saved and resumed in a second worker. */
async function live(): Promise<Live> {
  const client = await connect(liveWorker(), { seed: SEED });
  const startYear = client.status.year;
  const startPace = client.status.pace;
  const cells = client.snapshot.cells.population.length;
  let snapshots = 0;
  const stop = client.subscribe((update) => {
    if (update.snapshot) snapshots++;
  });
  client.setPace('max');
  await until(client, (update) => update.snapshot !== undefined && update.status.year > START_YEAR + 100);
  const snapshotsWhileRunning = snapshots;
  const yearAfterRunning = client.status.year;
  client.setPace('paused');
  await until(client, (update) => update.status.pace === 'paused');
  stop();
  const yearWhenPaused = client.status.year;
  await new Promise((resolve) => setTimeout(resolve, 250));
  const yearAfterWaiting = client.status.year;

  const target = Math.ceil(yearWhenPaused) + 150;
  await client.advanceTo(target);
  const advancedSnapshotYear = client.snapshot.year;
  const advancedStatusYear = client.status.year;
  const cell = await client.somewhere(3);
  const place = await client.place(cell);
  const saved = await client.save();
  const describeFuture = (c: HistoryClient) => JSON.stringify([c.snapshot.year, c.snapshot.stats, c.snapshot.polities.length, c.snapshot.cities.length, c.events]);

  const second = await connect(liveWorker(), { seed: SEED, saved });
  const resumedYear = second.status.year;
  const eventsBefore = JSON.stringify(client.events);
  const eventsResumed = JSON.stringify(second.events);
  await Promise.all([client.advanceTo(target + 200), second.advanceTo(target + 200)]);
  const futureA = describeFuture(client);
  const futureB = describeFuture(second);
  client.dispose();
  second.dispose();
  return {
    startYear,
    startPace,
    cells,
    snapshotsWhileRunning,
    yearAfterRunning,
    yearWhenPaused,
    yearAfterWaiting,
    advancedSnapshotYear,
    advancedStatusYear,
    cell,
    placeCell: place.cell,
    placeSeed: place.seed,
    placePeople: place.population,
    saveBytes: saved.length,
    resumedYear,
    eventsBefore,
    eventsResumed,
    futureA,
    futureB,
  };
}

interface Ahead {
  stoppedAt: number;
  stoppedPace: string;
  /** The year and pace seen after letting history run on at each pace. */
  ran: { pace: string; seen: string; year: number }[];
  future: WorldSnapshot['future'];
  stats: WorldSnapshot['stats'];
  finite: boolean;
  drowned: number;
  kinds: string[];
  early: string;
  resumed: string;
  later: string;
  laterResumed: string;
}

/** From shortly before today, through the stop there, on at every pace, and through a save in the future. */
async function ahead(): Promise<Ahead> {
  let saved: Uint8Array | undefined;
  await run({ seed: SEED, years: [2020], saveAt: 2020 }, (bytes) => {
    saved = bytes;
  });
  const client = await connect(liveWorker(), { seed: SEED, saved });
  client.setPace('max');
  await until(client, (update) => update.status.finished && update.status.pace === 'paused');
  const stoppedAt = client.status.year;
  const stoppedPace = client.status.pace;
  const ran: Ahead['ran'] = [];
  for (const [pace, year] of [['watch', TODAY + 1], ['fast', TODAY + 8], ['max', TODAY + 40]] as const) {
    client.setPace(pace);
    const update = await until(client, (u) => u.status.year >= year);
    ran.push({ pace, seen: update.status.pace, year: update.status.year });
  }
  client.setPace('paused');
  await until(client, (update) => update.status.pace === 'paused');

  const tell = (c: HistoryClient) => {
    const { snapshot } = c;
    let flood = 0;
    for (const share of snapshot.cells.flood ?? []) flood += share;
    return JSON.stringify([snapshot.year, snapshot.stats, snapshot.future, flood, snapshot.cities, snapshot.polities.length, snapshot.routes.length, c.events]);
  };
  await client.advanceTo(2150);
  const second = await connect(liveWorker(), { seed: SEED, saved: await client.save() });
  const early = tell(client);
  const resumed = tell(second);
  await Promise.all([client.advanceTo(2300), second.advanceTo(2300)]);
  const { snapshot } = client;
  const result: Ahead = {
    stoppedAt,
    stoppedPace,
    ran,
    future: snapshot.future,
    stats: snapshot.stats,
    finite: snapshot.cells.population.every(Number.isFinite) && Object.values(snapshot.stats).every(Number.isFinite),
    drowned: (snapshot.cells.flood ?? new Uint8Array()).reduce((n, share) => n + (share > 0 ? 1 : 0), 0),
    kinds: [...new Set(client.events.filter((e) => e.year > TODAY).map((e) => e.kind))],
    early,
    resumed,
    later: tell(client),
    laterResumed: tell(second),
  };
  client.dispose();
  second.dispose();
  return result;
}

let beyond: Ahead;
let whole: Report;
let watched: Report;
let resumed: Report;
let coalless: Report;
let driven: Live;

const at = (report: Report, year: number): Mark => {
  const mark = report.marks.find((m) => m.year === year);
  if (!mark) throw new Error(`no mark at ${year}`);
  return mark;
};

beforeAll(async () => {
  let resume: Promise<Report> | undefined;
  const all = await Promise.all([
    // The whole of history, saved on the way at 1000 CE; the save is carried on to 1300 in another worker.
    run({ seed: SEED, years: [-5000, 1, 1000, 1300, 1500, 1800, 1900, TODAY], saveAt: 1000 }, (bytes) => {
      resume = run({ seed: SEED, years: [1300], saved: bytes });
    }),
    // The same history again, this time looked at in every way every forty steps.
    run({ seed: SEED, years: [-5000, 1, 1000], readEvery: 40 }),
    // The same seed on an Earth without coal.
    run({ seed: SEED, years: [1900], noCoal: true }),
    live(),
    ahead(),
  ]);
  [whole, watched, coalless, driven, beyond] = all;
  resumed = await resume!;
}, 360_000);

describe('one seed, one history', () => {
  test('two runs agree at every year, and looking at the world does not change it', () => {
    for (const year of [-5000, 1, 1000]) {
      expect(at(watched, year).hash).toBe(at(whole, year).hash);
      expect(at(watched, year).chronicle).toBe(at(whole, year).chronicle);
    }
    expect(at(whole, 1).hash).not.toBe(at(whole, -5000).hash);
  });

  test('a save carries on exactly as the run it came from', () => {
    expect(at(resumed, 1300).hash).toBe(at(whole, 1300).hash);
    expect(at(resumed, 1300).chronicle).toBe(at(whole, 1300).chronicle);
    expect(at(resumed, 1300).events).toBe(at(whole, 1300).events);
    expect(at(resumed, 1300).events).toBeGreaterThan(at(whole, 1000).events);
  });

  test('a save of the whole run is small', () => {
    expect(whole.saveBytes).toBeLessThan(40e6);
  });
});

describe('the shape of history', () => {
  test('farming begins on its own in at least four far apart places', () => {
    expect(at(whole, TODAY).stats.farmingOrigins).toBeGreaterThanOrEqual(4);
    expect(whole.origins.length).toBe(at(whole, TODAY).stats.farmingOrigins);
    for (let i = 0; i < whole.origins.length; i++) {
      for (let j = 0; j < i; j++) {
        const [a, b] = [whole.origins[i], whole.origins[j]];
        expect(distanceKm(cellAt(a[0], a[1]), cellAt(b[0], b[1]))).toBeGreaterThan(1400);
      }
    }
  });

  test('empires rise and fall', () => {
    expect(whole.risen).toBeGreaterThanOrEqual(5);
    expect(whole.fallen).toBeGreaterThanOrEqual(3);
    expect(whole.kinds).toContain('empire');
    expect(whole.kinds).toContain('collapse');
  });

  test('without coal there is no steam, no factory and no railway', () => {
    expect(whole.firsts.steam).not.toBeNull();
    expect(whole.firsts.factories).not.toBeNull();
    expect(whole.firsts.steam!).toBeLessThan(1900);
    // The coalless world is not a backward one: it prints and experiments. It has nothing to burn.
    expect(coalless.firsts.printing).not.toBeNull();
    expect(coalless.firsts.science).not.toBeNull();
    expect(coalless.firsts.steam).toBeNull();
    expect(coalless.firsts.factories).toBeNull();
    expect(coalless.firsts.railways).toBeNull();
    expect(at(coalless, 1900).stats.warming).toBe(0);
    expect(at(coalless, 1900).stats.population).toBeLessThan(at(whole, 1900).stats.population);
  });

  test('the number of people follows the real curve', () => {
    const millions = (year: number) => at(whole, year).stats.population / 1e6;
    expect(millions(1)).toBeGreaterThan(150);
    expect(millions(1)).toBeLessThan(330);
    expect(millions(1500)).toBeGreaterThan(350);
    expect(millions(1500)).toBeLessThan(600);
    expect(millions(1800)).toBeGreaterThan(800);
    expect(millions(1800)).toBeLessThan(1200);
    expect(millions(1900)).toBeGreaterThan(1400);
    expect(millions(1900)).toBeLessThan(1900);
    expect(millions(TODAY)).toBeGreaterThan(7000);
    expect(millions(TODAY)).toBeLessThan(9500);
  });

  test('the chronicle is full but not flooded, with few turning points', () => {
    const events = at(whole, TODAY).events;
    expect(events).toBeGreaterThan(1500);
    expect(events).toBeLessThan(4000);
    expect(whole.turningPoints).toBeGreaterThan(20);
    expect(whole.turningPoints).toBeLessThan(250);
    for (const kind of ['farming', 'invention', 'city', 'state', 'war', 'plague', 'famine', 'faith', 'voyage', 'industry', 'revolution']) expect(whole.kinds).toContain(kind);
  });
});

describe('the client and its worker', () => {
  test('starts paused at the beginning with a whole snapshot', () => {
    expect(driven.startYear).toBe(START_YEAR);
    expect(driven.startPace).toBe('paused');
    expect(driven.cells).toBe(CELLS);
  });

  test('runs when told to, sends snapshots, and stands still when paused', () => {
    expect(driven.snapshotsWhileRunning).toBeGreaterThanOrEqual(1);
    expect(driven.yearAfterRunning).toBeGreaterThan(START_YEAR + 100);
    expect(driven.yearAfterWaiting).toBe(driven.yearWhenPaused);
  });

  test('advances to a year and shows it', () => {
    expect(driven.advancedSnapshotYear).toBeGreaterThanOrEqual(Math.ceil(driven.yearWhenPaused) + 150);
    expect(driven.advancedStatusYear).toBe(driven.advancedSnapshotYear);
  });

  test('answers where people live and what a place is like', () => {
    expect(driven.placeCell).toBe(driven.cell);
    expect(driven.placeSeed).toBe(SEED);
    expect(driven.placePeople).toBeGreaterThan(0);
  });

  test('saves, and a second worker resumes with the same past and the same future', () => {
    expect(driven.saveBytes).toBeLessThan(40e6);
    expect(driven.resumedYear).toBe(driven.advancedSnapshotYear);
    expect(driven.eventsResumed).toBe(driven.eventsBefore);
    expect(driven.futureB).toBe(driven.futureA);
  });
});

describe('after today', () => {
  test('history halts at today and then runs on at every pace', () => {
    expect(beyond.stoppedAt).toBe(TODAY);
    expect(beyond.stoppedPace).toBe('paused');
    for (const run of beyond.ran) {
      expect(run.seen).toBe(run.pace);
      expect(run.year).toBeGreaterThan(TODAY);
    }
  });

  test('a world saved in the future carries on exactly the same', () => {
    expect(beyond.resumed).toBe(beyond.early);
    expect(beyond.laterResumed).toBe(beyond.later);
  });

  test('centuries on, the world is still peopled and its numbers are sane', () => {
    expect(beyond.finite).toBe(true);
    expect(beyond.stats.population).toBeGreaterThan(2e9);
    expect(beyond.stats.population).toBeLessThan(2e10);
    expect(beyond.stats.warming).toBeGreaterThan(-1);
    expect(beyond.stats.warming).toBeLessThan(8);
    expect(beyond.stats.incomePerHead).toBeLessThan(250_000);
    expect(beyond.stats.lifeExpectancy).toBeLessThan(110);
    expect(beyond.future!.seaRise).toBeGreaterThan(0.5);
    expect(beyond.future!.seaRise).toBeLessThan(15);
    expect(beyond.drowned).toBeGreaterThan(100);
  });

  test('and still makes news of its own', () => {
    for (const kind of ['space', 'climate', 'invention', 'war', 'state', 'milestone']) expect(beyond.kinds).toContain(kind);
  });
});
