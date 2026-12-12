/**
 * What is worth stopping for when time is skipped: the turning points, and the first of the great
 * things (the first war, the first plague and so on) even where the chronicle makes less of it.
 */
import type { ChronicleEvent, EventKind } from './world.ts';

const FIRSTS: ReadonlySet<EventKind> = new Set<EventKind>(['state', 'city', 'empire', 'faith', 'plague', 'voyage', 'industry', 'war']);

/** Whether a thing counts as having happened for the first of its kind. Any war does; of the rest, only what is notable. */
export const counts = (event: ChronicleEvent): boolean => FIRSTS.has(event.kind) && (event.kind === 'war' || event.importance >= 2);

/** The kinds there is already a first of. */
export function seenKinds(events: readonly ChronicleEvent[]): Set<EventKind> {
  const seen = new Set<EventKind>();
  for (const event of events) if (counts(event)) seen.add(event.kind);
  return seen;
}

/**
 * The one thing most worth seeing among some that have just happened, or null. `seen` holds the
 * kinds that happened before, and takes these in. What the user did is not news to them.
 */
export function momentAmong(events: readonly ChronicleEvent[], seen: Set<EventKind>): ChronicleEvent | null {
  let best: ChronicleEvent | null = null;
  let weight = 0;
  for (const event of events) {
    const first = counts(event) && !seen.has(event.kind);
    if (counts(event)) seen.add(event.kind);
    if (event.act || !(event.fork || event.importance === 3 || first)) continue;
    // A turn of the whole world over all else; then what weighs more; then what can be shown.
    const w = (event.fork ? 100 : 0) + event.importance * 10 + (first ? 5 : 0) + (event.cell >= 0 ? 1 : 0);
    if (w > weight) [best, weight] = [event, w];
  }
  return best;
}
