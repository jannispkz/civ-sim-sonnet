/**
 * Borders that move. Between two pictures of the world a province has simply changed hands; here
 * the new colour sweeps over it from the land its new owner already held, and the fresh land
 * stands out for a moment. Land no state holds any more fades back to paper.
 */
import { CELLS, HEIGHT, WIDTH } from '../shared/grid.ts';

/** The longest a sweep takes, in seconds, and what each square of the way adds until then. */
const SWEEP_LONGEST = 1.3;
const SWEEP_LEAST = 0.3;
const SWEEP_STEP = 0.05;
/** Seconds that land without a state takes to fade, and that fresh land stands out. */
export const FADE_SECONDS = 1.8;
export const FRESH_SECONDS = 3;
/**
 * When each square changes is told to the shader in one byte: so many seconds back from the moment
 * it was written, over a span of so many. Nought is long ago.
 */
export const FLIP_BACK = 4.5;
export const FLIP_SPAN = 6.4;

export class Borders {
  /** Who held each square before the change still to be seen; the owner of today where there is none. */
  readonly before = new Uint16Array(CELLS);
  /** When each square changes hands, as the shader reads it. */
  readonly flip = new Uint8Array(CELLS);
  /** The moment `flip` counts from. */
  stamp = 0;
  /** Until when there is something to see. */
  until = -Infinity;
  /** Change without movement. */
  still = false;
  /** When the last square on its way changes hands: after it only the light of the fresh land fades. */
  settled = -Infinity;
  private readonly owner = new Uint16Array(CELLS);
  private readonly at = new Float64Array(CELLS).fill(-Infinity);
  private readonly far = new Int32Array(CELLS);
  /** The squares on their way, and those round them that carry the time on. */
  private moving: number[] = [];
  private rim: number[] = [];
  private readonly around = new Int32Array(8);

  /** Shows the land as it lies, with nothing new about it: the view has jumped. */
  reset(owner: Uint16Array): void {
    this.owner.set(owner);
    this.before.set(owner);
    this.flip.fill(0);
    this.at.fill(-Infinity);
    this.moving = [];
    this.rim = [];
    this.until = this.settled = -Infinity;
  }

  /** States that held land on its way to another, whose colours are still to be seen. */
  ghosts(): Set<number> {
    const out = new Set<number>();
    let last = -1;
    for (const c of this.moving) if (this.before[c] !== last) out.add((last = this.before[c]));
    return out;
  }

  /** Takes in the owners a moment later. Returns whether the pictures must be told to the shader again. */
  update(next: Uint16Array, land: ArrayLike<number>, now: number, capitals: ReadonlyMap<number, number>): boolean {
    const { owner, before, at, flip } = this;
    const changed: number[] = [];
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      if (next[c] !== owner[c]) changed.push(c);
    }
    if (changed.length === 0 && this.moving.length === 0) return false;
    const steps = this.distances(changed, next, capitals);
    for (const c of changed) {
      // Taken back before the first change was seen: what shows is still the one before.
      if (at[c] <= now) before[c] = owner[c];
      // One that was on its way already is in the list.
      if (at[c] === -Infinity) this.moving.push(c);
      const reach = steps.get(next[c]) ?? 1;
      const length = Math.min(SWEEP_LONGEST, SWEEP_LEAST + reach * SWEEP_STEP);
      at[c] = this.still || next[c] === 0 ? now : now + (this.far[c] / reach) * length;
      this.settled = Math.max(this.settled, at[c]);
      this.far[c] = 0;
    }
    this.until = this.settled + FRESH_SECONDS;
    owner.set(next);

    for (const c of this.rim) flip[c] = 0;
    this.rim = [];
    let kept = 0;
    for (const c of this.moving) {
      if (now - at[c] >= FLIP_BACK || before[c] === owner[c]) {
        before[c] = owner[c];
        at[c] = -Infinity;
        flip[c] = 0;
        continue;
      }
      this.moving[kept++] = c;
      flip[c] = Math.max(1, Math.min(255, Math.round(((at[c] - now + FLIP_BACK) / FLIP_SPAN) * 255)));
    }
    this.moving.length = kept;
    // Times are smoothed between squares. Beyond the new land the time runs on, so that the sweep
    // comes from the winner's side and never creeps in from the loser's.
    const { around } = this;
    for (const c of this.moving) {
      for (let i = neighbours(c, around) - 1; i >= 0; i--) {
        const n = around[i];
        if (owner[n] === owner[c] || at[n] > -Infinity) continue;
        if (flip[n] === 0) this.rim.push(n);
        if (flip[n] < flip[c]) flip[n] = flip[c];
      }
    }
    this.stamp = now;
    return true;
  }

  /** Counts each changed square's steps from the land its new owner held already, into `far`. Returns the most steps for each owner. */
  private distances(changed: readonly number[], next: Uint16Array, capitals: ReadonlyMap<number, number>): Map<number, number> {
    const { owner, far, around } = this;
    const most = new Map<number, number>();
    const queue: number[] = [];
    // -2 marks a square still to be reached.
    for (const c of changed) far[c] = next[c] === 0 ? 0 : -2;
    for (const c of changed) {
      if (next[c] === 0) continue;
      for (let i = neighbours(c, around) - 1; i >= 0; i--) {
        const n = around[i];
        if (owner[n] !== next[c] || next[n] !== next[c]) continue;
        far[c] = 1;
        queue.push(c);
        break;
      }
    }
    const flood = (): void => {
      for (let head = 0; head < queue.length; head++) {
        const c = queue[head];
        const step = far[c];
        if (step > (most.get(next[c]) ?? 0)) most.set(next[c], step);
        for (let i = neighbours(c, around) - 1; i >= 0; i--) {
          const n = around[i];
          if (far[n] !== -2 || next[n] !== next[c]) continue;
          far[n] = step + 1;
          queue.push(n);
        }
      }
      queue.length = 0;
    };
    flood();
    // A state with no land before grows from its capital.
    for (const c of changed) {
      if (far[c] !== -2 || capitals.get(next[c]) !== c) continue;
      far[c] = 1;
      queue.push(c);
    }
    flood();
    // Islands, and land across a strait, each from one end.
    for (const c of changed) {
      if (far[c] !== -2) continue;
      far[c] = 1;
      queue.push(c);
      flood();
    }
    return most;
  }
}

/** Writes the squares round one into `out`, across the date line too. Returns how many there are: eight, or five at a pole. */
function neighbours(c: number, out: Int32Array): number {
  const x = c % WIDTH;
  const west = x === 0 ? WIDTH - 1 : -1;
  const east = x === WIDTH - 1 ? 1 - WIDTH : 1;
  out[0] = c + west;
  out[1] = c + east;
  let k = 2;
  if (c >= WIDTH) {
    out[k++] = c - WIDTH;
    out[k++] = c - WIDTH + west;
    out[k++] = c - WIDTH + east;
  }
  if (c < WIDTH * (HEIGHT - 1)) {
    out[k++] = c + WIDTH;
    out[k++] = c + WIDTH + west;
    out[k++] = c + WIDTH + east;
  }
  return k;
}
