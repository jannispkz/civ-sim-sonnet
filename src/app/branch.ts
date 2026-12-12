/**
 * Rewind and branch. A world kept checkpoints as it ran (see `checkpoints.ts`); a branch starts a
 * new history from the one at or before the chosen year, runs it on to that year, and opens it as a
 * world of its own with the shared past copied in. The world it came from is saved first and never
 * touched: a history is only its seed, its mode, its changes and the time it has run.
 */
import { mapColours } from '../atlas/colours.ts';
import { START_YEAR, formatYear } from '../shared/time.ts';
import type { ActRecord, HistoryClient } from '../shared/world.ts';
import { branchYears } from './branches.ts';
import type { Keyframe } from './keyframes.ts';
import { Series, type SeriesData } from './series.ts';
import { Session, type Shell } from './session.ts';
import { noRoom, type CheckpointRef, type SavedWorld } from './storage.ts';
import { cutRooting, type RootingData } from './tale.ts';
import { branchRegister } from './wiring.ts';

/** The year a branch is made at: the first moment of the year on show. */
export const branchYear = (session: Session): number | null => (session.replay ? Math.max(START_YEAR, Math.floor(session.replay.year)) : null);

/** What the branch button can do with the year on show. */
export type Offer = { kind: 'ready'; from: CheckpointRef; years: number } | { kind: 'rebuild' } | { kind: 'none' };

export function offerFor(session: Session): Offer {
  const year = branchYear(session);
  if (year === null) return { kind: 'none' };
  const from = session.checkpoints.at(year);
  return from ? { kind: 'ready', from, years: year - from.year } : { kind: 'rebuild' };
}

/**
 * Does again an act the world being copied did: the history must stand at the act's year, which
 * is its step (a year never repeats between two steps), and the act must land on the same step
 * as before. Says what is wrong if it cannot.
 */
export async function redo(client: HistoryClient, record: ActRecord): Promise<void> {
  if (client.status.year !== record.year) throw new Error(`A change made in the world could not be made again: the history stands at ${formatYear(client.status.year)}, not where the change was made.`);
  const result = await client.act(record.act);
  if (!result.ok) throw new Error(`A change made in the world could not be made again: ${result.reason}`);
  if (result.record.step !== record.step) throw new Error('A change made in the world did not land on the same moment as before.');
}

/**
 * Runs a history that stands at a checkpoint on to a year, doing again the acts the world it
 * is copying did in between. A checkpoint holds the acts made before it and none after it (one is
 * taken just before every act), so those from the checkpoint's own step on are the ones still to do.
 * Each is made at its own step: running to its year lands on that step.
 *
 * The rule for an act at the very step the branch stops at: it is not made. A branch moment is the
 * world as it stands on reaching that step, before anything is done to it; an act at that step is
 * what comes next, and a branch is a different future. So an act is made only if its year is before
 * the year the branch stops at (years rise with every step, so that is the same as an earlier step).
 * Returns the year it stopped at: the first step at or after the one asked for.
 */
export async function runForward(client: HistoryClient, from: { step: number }, acts: readonly ActRecord[], target: number): Promise<number> {
  const doing = acts.filter((a) => a.step >= from.step && a.year < target).sort((a, b) => a.step - b.step);
  for (const record of doing) {
    await client.advanceTo(record.year);
    await redo(client, record);
  }
  await client.advanceTo(target);
  return client.status.year;
}

/**
 * Undoing one act of several done at the same step. There is one checkpoint for a step, taken
 * before the first act at it, so a branch from it lacks all of them; the ones done before the act
 * being undone, in the order they were done, are done again. The history must stand at that step.
 */
export async function redoBefore(client: HistoryClient, acts: readonly ActRecord[], undone: ActRecord): Promise<void> {
  const at = acts.findIndex((a) => a.step === undone.step && a.event === undone.event);
  for (const record of acts.slice(0, Math.max(0, at))) if (record.step === undone.step) await redo(client, record);
}

/** The packed bytes of a checkpoint, from memory or from the vault. */
async function unpack(shell: Shell, ref: CheckpointRef): Promise<Uint8Array> {
  const packed = ref.bytes ?? (await shell.vault.blob(ref.blob));
  if (!packed) throw new Error('That moment of the past is no longer stored.');
  return shell.codec.unsqueeze(packed);
}

const ofParent = (session: Session): ActRecord[] => session.acts.slice();

/** The shared past of a branch: what the parent had of the timeline up to the year. */
function sharedPast(parent: Session, year: number): { frames: Keyframe[]; routes: Map<string, Uint8Array>; series: SeriesData; rooting: RootingData } {
  // An act made in the very year the branch stops at is not done in the branch (see `runForward`),
  // and a picture or a sample taken in that year may show it, so that year is left out of the copy.
  const undone = parent.acts.some((a) => a.year === year);
  const shared = (y: number): boolean => (undone ? y < year : y <= year);
  const frames: Keyframe[] = parent.keyframes.frames.filter((f) => shared(f.year));
  const used = new Set(frames.map((f) => f.routes));
  const routes = new Map([...parent.keyframes.routes].filter(([key]) => used.has(key)));
  const { years, values } = parent.series.data;
  const n = years.findIndex((y) => !shared(y));
  const keep = n < 0 ? years.length : n;
  const series = { years: years.slice(0, keep), values: Object.fromEntries(Object.entries(values).map(([key, list]) => [key, list.slice(0, keep)])) } as SeriesData;
  // Whom the viewer follows, as their tale stood then, and the wagers made by then.
  return { frames, routes, series, rooting: cutRooting(parent.rooting.data(), shared) };
}

const report = (shell: Shell, text: string, share = 0, failed = false): void => {
  shell.progress = { text, share, failed };
  shell.work.emit();
};

/** Makes a branch of the world being watched at the year on show, and opens it. Says why if it cannot. */
export async function branchFromHere(shell: Shell): Promise<Session | null> {
  const parent = shell.session;
  const year = parent ? branchYear(parent) : null;
  if (!parent || year === null || shell.progress) return null;
  return makeBranch(shell, parent, year, null);
}

/**
 * Makes a branch from the exact moment a checkpoint holds, which is how an act is undone: the
 * checkpoint taken just before it has none of it, and the branch stops at once. Given the act
 * being undone, the acts done at that same step before it are done again, so only it is undone.
 */
export async function branchFromCheckpoint(shell: Shell, from: CheckpointRef, undone?: ActRecord): Promise<Session | null> {
  const parent = shell.session;
  if (!parent || shell.progress) return null;
  return makeBranch(shell, parent, from.year, from, undone ?? null);
}

/** The checkpoint taken just before an act, if the world still has it. */
export const beforeAct = (session: Session, record: ActRecord): CheckpointRef | null => session.checkpoints.list.find((c) => c.step === record.step) ?? null;

async function makeBranch(shell: Shell, parent: Session, year: number, exact: CheckpointRef | null, undone: ActRecord | null = null): Promise<Session | null> {
  let client: HistoryClient | undefined;
  try {
    parent.stopRace();
    await parent.checkpoints.settled();
    const from = exact ?? parent.checkpoints.at(year);
    if (!from) throw new Error('This world has no moment saved that early.');
    report(shell, `Going back to ${formatYear(year)}`);
    // The world it comes from is kept as it is before anything is made from it. It is written
    // while the history goes back, since packing it takes a moment and the two do not touch.
    const kept = parent.save(true);
    client = await shell.sources.createHistoryClient({ seed: parent.seed, saved: await unpack(shell, from) });
    const running = client;
    const stop = running.subscribe((update) => report(shell, `Going back to ${formatYear(year)}`, Math.min(1, Math.max(0, (update.status.year - from.year) / Math.max(1, year - from.year)))));
    let at: number;
    try {
      at = await runForward(running, from, ofParent(parent), year);
      if (undone) await redoBefore(running, ofParent(parent), undone);
    } finally {
      stop();
    }
    if (!(await kept)) throw new Error('The world could not be saved first, so nothing has been made from it.');
    const saved = await describe(shell, parent, running, at);
    // Stored before it opens, so that it is a world of the vault from the first moment.
    await shell.vault.save(saved);
    const register = shell.sources.createRegister(parent.seed, saved.data.register);
    client = undefined;
    const made = shell.replace(() => new Session(shell, running, register, saved));
    made.fresh = true;
    shell.progress = null;
    shell.work.emit();
    return made;
  } catch (error) {
    client?.dispose();
    report(shell, noRoom(error) ? 'The browser has no room for another world. Delete one from the start screen and try again.' : error instanceof Error ? error.message : String(error), 0, true);
    return null;
  }
}

/** The world a branch starts as, in the form the vault keeps and a session opens. */
async function describe(shell: Shell, parent: Session, client: HistoryClient, at: number): Promise<SavedWorld> {
  const id = `${parent.seed}-${Date.now().toString(36)}`;
  const past = sharedPast(parent, at);
  const line = branchYears(parent.parent, await shell.vault.list());
  // What it was begun as, not what it is now: a real world that an act freed is still a real world, rebuilt as one.
  const mode = parent.mode;
  const view = parent.map?.camera.view ?? { lon: 10, lat: 20, scale: 0 };
  const stats = client.snapshot.stats;
  // The shared past, and the samples of the way from the checkpoint to here, up to this very moment.
  const series = new Series(past.series);
  client.samples?.((sample) => series.put(sample.year, sample.stats))?.();
  return {
    meta: { id, seed: parent.seed, mode, year: at, population: stats.population, states: stats.states, finished: client.status.finished, savedAt: Date.now(), parent: { id: parent.id, year: at, ...(line.length > 0 ? { line } : null) } },
    data: { id, history: await client.save(), register: branchRegister(parent.register.serialize(), at), series: series.data, view: { ...view }, layer: parent.layer, sawToday: client.status.finished, colours: mapColours.notes(), rooting: past.rooting },
    frames: past.frames,
    routes: past.routes,
    checkpoints: parent.checkpoints.upTo(at),
  };
}
