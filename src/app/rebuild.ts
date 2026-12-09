/**
 * Rebuilding the past of a world saved before there were checkpoints. The same seed and mode are
 * run again from the start in a worker of their own, packing a checkpoint at each of the usual
 * years, and the result is used only if it ends where the world stands now, exactly: the
 * fingerprints must agree. A world that has been changed, or saved by another version of the engine, is refused.
 */
import { START_YEAR } from '../shared/time.ts';
import { Checkpoints } from './checkpoints.ts';
import type { Session, Shell } from './session.ts';
import { secondsAt, yearAtSeconds } from './timeline.ts';

/** Seconds of watching run between two looks at the clock, so that progress shows and a closed world stops it. */
const SLICE_SECONDS = 20;

export const REFUSED = 'Running this world again from its seed does not end where it stands now, so its past cannot be rebuilt. It was most likely saved by an earlier version of the app, or it has been changed since it began.';

export async function rebuildPast(shell: Shell, session: Session): Promise<void> {
  if (session.rebuilding && !('error' in session.rebuilding)) return;
  const set = (value: Session['rebuilding']): void => {
    session.rebuilding = value;
    session.ui.emit();
  };
  const now = await session.history.fingerprint();
  set({ year: START_YEAR, target: now.year });
  const staging = new Checkpoints(shell.codec);
  let client: Awaited<ReturnType<Shell['sources']['createHistoryClient']>> | undefined;
  try {
    client = await shell.sources.createHistoryClient({ seed: session.seed, mode: session.mode });
    client.checkpoints((checkpoint) => staging.add(checkpoint));
    while (client.status.year < now.year) {
      if (shell.session !== session) return;
      await client.advanceTo(Math.min(now.year, yearAtSeconds(secondsAt(client.status.year) + SLICE_SECONDS)));
      set({ year: client.status.year, target: now.year });
    }
    const made = await client.fingerprint();
    if (made.year !== now.year || made.hash !== now.hash) {
      set({ error: REFUSED });
      return;
    }
    await staging.settled();
    if (shell.session !== session) return;
    const have = new Set(session.checkpoints.list.map((c) => c.year));
    for (const ref of staging.list) if (!have.has(ref.year)) session.checkpoints.put(ref);
    set(null);
  } catch (error) {
    set({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    client?.dispose();
  }
}
