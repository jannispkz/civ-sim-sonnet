/**
 * Rewind and branch. A world kept checkpoints as it ran (see `checkpoints.ts`); a branch starts a
 * new history from the one at or before the chosen year, runs it on to that year, and opens it as a
 * world of its own with the shared past copied in. The world it came from is saved first and never
 * touched: a history is only its seed, its mode, its changes and the time it has run.
 */
import { START_YEAR, formatYear } from '../shared/time.ts';
import type { HistoryClient, Mode } from '../shared/world.ts';
import type { Keyframe } from './keyframes.ts';
import type { SeriesData } from './series.ts';
import { Session, type Shell } from './session.ts';
import { noRoom, type CheckpointRef, type SavedWorld } from './storage.ts';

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

/** What is known of the acts of the world being branched from, which the world it makes must do again (see `runForward`). */
export interface RecordedAct {
  act: unknown;
  year: number;
  step: number;
}

/** A history that can be asked to do something to the world, as one that has acts can. */
type Acting = HistoryClient & { act?: (act: never) => Promise<{ ok: boolean; reason?: string }> };

/**
 * Runs a history that stands at a checkpoint on to a year, doing again the acts the world it
 * is copying did in between (a checkpoint holds none of the acts made after it). Returns the year it
 * stopped at: the first step at or after the one asked for.
 */
export async function runForward(client: HistoryClient, from: { step: number }, acts: readonly RecordedAct[], target: number): Promise<number> {
  const doing = acts.filter((a) => a.step >= from.step).sort((a, b) => a.step - b.step);
  const act = (client as Acting).act;
  if (doing.length > 0 && !act) throw new Error('This world has been changed, and this copy of the app cannot do those changes again.');
  let next = 0;
  const apply = async (record: RecordedAct): Promise<void> => {
    const result = await act!.call(client, record.act as never);
    if (!result.ok) throw new Error(`A change made in the world could not be made again: ${result.reason ?? 'refused'}`);
  };
  // Each change is made at the step it was made at: running to its year lands on that step.
  while (next < doing.length && doing[next].year <= target) {
    await client.advanceTo(doing[next].year);
    await apply(doing[next++]);
  }
  await client.advanceTo(target);
  // The step that reached the year may be one that a change was made at: it is part of the world as it stood.
  while (next < doing.length && doing[next].year <= client.status.year) await apply(doing[next++]);
  return client.status.year;
}

/** The packed bytes of a checkpoint, from memory or from the vault. */
async function unpack(shell: Shell, ref: CheckpointRef): Promise<Uint8Array> {
  const packed = ref.bytes ?? (await shell.vault.blob(ref.blob));
  if (!packed) throw new Error('That moment of the past is no longer stored.');
  return shell.codec.unsqueeze(packed);
}

const ofParent = (session: Session): RecordedAct[] => ((session.live as { acts?: RecordedAct[] }).acts ?? []).slice();

/** The shared past of a branch: what the parent had of the timeline up to the year. */
function sharedPast(parent: Session, year: number): { frames: Keyframe[]; routes: Map<string, Uint8Array>; series: SeriesData } {
  const frames: Keyframe[] = parent.keyframes.frames.filter((f) => f.year <= year);
  const used = new Set(frames.map((f) => f.routes));
  const routes = new Map([...parent.keyframes.routes].filter(([key]) => used.has(key)));
  const { years, values } = parent.series.data;
  const n = years.findIndex((y) => y > year);
  const keep = n < 0 ? years.length : n;
  const series = { years: years.slice(0, keep), values: Object.fromEntries(Object.entries(values).map(([key, list]) => [key, list.slice(0, keep)])) } as SeriesData;
  return { frames, routes, series };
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
  let client: HistoryClient | undefined;
  try {
    await parent.checkpoints.settled();
    const from = parent.checkpoints.at(year);
    if (!from) throw new Error('This world has no moment saved that early.');
    report(shell, `Going back to ${formatYear(year)}`);
    // The world it comes from is kept as it is before anything is made from it.
    await parent.save(true);
    if (!parent.stored) throw new Error('The world could not be saved first, so nothing has been made from it.');
    client = await shell.sources.createHistoryClient({ seed: parent.seed, saved: await unpack(shell, from) });
    const running = client;
    const stop = running.subscribe((update) => report(shell, `Going back to ${formatYear(year)}`, Math.min(1, Math.max(0, (update.status.year - from.year) / Math.max(1, year - from.year)))));
    let at: number;
    try {
      at = await runForward(running, from, ofParent(parent), year);
    } finally {
      stop();
    }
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
  const wild = !!client.snapshot.wild;
  const mode: Mode = wild ? 'wild' : 'real';
  const view = parent.map?.camera.view ?? { lon: 10, lat: 20, scale: 0 };
  const stats = client.snapshot.stats;
  return {
    meta: { id, seed: parent.seed, mode, year: at, population: stats.population, states: stats.states, finished: client.status.finished, savedAt: Date.now(), parent: { id: parent.id, year: at } },
    data: { id, history: await client.save(), register: parent.register.serialize(), series: past.series, view: { ...view }, layer: parent.layer, sawToday: client.status.finished },
    frames: past.frames,
    routes: past.routes,
    checkpoints: parent.checkpoints.upTo(at),
  };
}
