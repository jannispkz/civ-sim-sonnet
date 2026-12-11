/**
 * The checkpoints of one world, kept for going back. The worker hands over engine saves as the
 * world runs (see `src/history/checkpoints.ts`); here they are packed (in the codec's worker, off
 * the page's thread) and listed by year. Packed ones are kept in memory until the world is saved,
 * and from then on only the vault holds their bytes, as records of their own.
 */
import type { Checkpoint } from '../shared/world.ts';
import type { Codec } from './squeeze.ts';
import type { CheckpointRef } from './storage.ts';

let counter = 0;
/** A name for a packed save that no other has. */
const freshId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}${(counter++).toString(36)}`;

export class Checkpoints {
  /** Oldest first, one for each year. */
  list: CheckpointRef[];
  /** Some were let go because the browser had no room, so the oldest moments are further apart. */
  trimmed = false;
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;

  constructor(
    private readonly codec: Codec,
    saved: readonly CheckpointRef[] = [],
    /** Told whenever the list changes. */
    private readonly changed: () => void = () => {},
  ) {
    this.list = saved.slice().sort((a, b) => a.year - b.year);
  }

  /** Packs a checkpoint and adds it. One at the same year takes the place of the one before. */
  add(checkpoint: Checkpoint): void {
    this.waiting++;
    this.queue = this.queue
      .then(async () => {
        const bytes = await this.codec.squeeze(checkpoint.bytes);
        this.put({ blob: freshId(), year: checkpoint.year, step: checkpoint.step, size: bytes.length, bytes });
      })
      .catch((error) => console.warn('A checkpoint could not be kept.', error))
      .finally(() => {
        this.waiting--;
      });
  }

  /** Adds ones that are already packed. */
  put(ref: CheckpointRef): void {
    const at = this.list.findIndex((c) => c.year >= ref.year);
    if (at >= 0 && this.list[at].year === ref.year) this.list[at] = ref;
    else if (at < 0) this.list.push(ref);
    else this.list.splice(at, 0, ref);
    this.changed();
  }

  /** The vault has these now, so their bytes need not be held here as well. */
  stored(refs: readonly CheckpointRef[]): void {
    const there = new Set(refs.map((c) => c.blob));
    // Nothing a world is made of changes, so those watching the list are not told.
    this.list = this.list.map((c) => (c.bytes && there.has(c.blob) ? { blob: c.blob, year: c.year, step: c.step, size: c.size } : c));
  }

  /** Resolves once everything handed over so far has been packed. */
  settled(): Promise<void> {
    return this.queue;
  }

  get busy(): boolean {
    return this.waiting > 0;
  }

  /** Bytes of the packed saves held in memory, and the bytes of all of them. */
  get size(): { memory: number; all: number } {
    let memory = 0;
    let all = 0;
    for (const c of this.list) {
      all += c.size;
      if (c.bytes) memory += c.bytes.length;
    }
    return { memory, all };
  }

  /** The checkpoint to start from to reach a year: the last one at or before it. */
  at(year: number): CheckpointRef | null {
    let found: CheckpointRef | null = null;
    for (const c of this.list) {
      if (c.year > year) break;
      found = c;
    }
    return found;
  }

  /** Those at or before a year, which is all that a world branched from there shares. */
  upTo(year: number): CheckpointRef[] {
    return this.list.filter((c) => c.year <= year);
  }

  /** Forgets those after a year: a world that is run again from there takes new ones. */
  cutAfter(year: number): void {
    const kept = this.list.filter((c) => c.year <= year);
    if (kept.length !== this.list.length) {
      this.list = kept;
      this.changed();
    }
  }

  /**
   * Lets go of the oldest quarter of what is kept, when the browser has no room, except the very
   * first, from which any year can still be reached (slowly). With next to nothing left, everything
   * goes: a world that cannot be saved is no use to anyone. Says whether anything was let go.
   */
  trim(): boolean {
    if (this.list.length === 0) return false;
    if (this.list.length <= 2) this.list = [];
    else this.list.splice(1, Math.ceil((this.list.length - 1) / 4));
    this.trimmed = true;
    this.changed();
    return true;
  }
}
