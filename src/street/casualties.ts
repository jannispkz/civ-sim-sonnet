/**
 * Who falls in a battle, and when. This is the one place that is decided: a soldier is known by their
 * side and number, and anyone who has a reason to may settle the matter for a particular one. Nothing
 * here is history's: it is only what is seen.
 */
import { mix, roll } from '../shared/rng.ts';

/** `foe` is the army that came; `own` is those who stood against it. */
export type SideName = 'foe' | 'own';

export interface SoldierId {
  side: SideName;
  index: number;
}

/** A stretch of the story and the part of a side's losses that fall in it. */
export type Window = readonly [from: number, to: number, part: number];

export interface Losses {
  /** The share of the side that goes down. */
  share: number;
  windows: readonly Window[];
}

export class Roll {
  private readonly settled = new Map<string, number>();

  constructor(private readonly chosen: Record<SideName, Float64Array>) {}

  /** The second of the story at which this soldier goes down, or Infinity for one who comes through. */
  fallsAt(side: SideName, index: number): number {
    return this.settled.get(`${side}:${index}`) ?? this.chosen[side][index] ?? Infinity;
  }

  /**
   * Says what becomes of one soldier whatever the battle would have chosen: the second at which they
   * fall, or null for one who comes through. Undefined leaves it to the battle again.
   */
  settle({ side, index }: SoldierId, at: number | null | undefined): void {
    if (at === undefined) this.settled.delete(`${side}:${index}`);
    else this.settled.set(`${side}:${index}`, at ?? Infinity);
  }

  /** How many of a side are down by a moment. */
  down(side: SideName, t: number): number {
    let n = 0;
    for (let i = 0; i < this.chosen[side].length; i++) if (this.fallsAt(side, i) <= t) n++;
    return n;
  }
}

/**
 * Chooses the fallen of one side. Those most exposed (a lower number) are the likeliest, and each goes
 * down as something reaches them: at the next of `blows` after the moment chosen for it.
 */
export function choose(key: number, count: number, losses: Losses, exposure: (index: number) => number, blows: readonly number[]): Float64Array {
  const falls = new Float64Array(count).fill(Infinity);
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => exposure(a) + roll(key, a, 1) - exposure(b) - roll(key, b, 1));
  const many = Math.round(count * losses.share);
  const whole = losses.windows.reduce((sum, w) => sum + w[2], 0) || 1;
  const sorted = [...blows].sort((a, b) => a - b);
  for (let n = 0; n < many; n++) {
    const i = order[n];
    let pick = roll(mix(key, 2), i) * whole;
    const window = losses.windows.find((w) => (pick -= w[2]) <= 0) ?? losses.windows[losses.windows.length - 1];
    const at = window[0] + roll(mix(key, 3), i) * (window[1] - window[0]);
    let low = 0, high = sorted.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sorted[mid] < at) low = mid + 1;
      else high = mid;
    }
    const blow = sorted[low];
    // Not all in the same instant: a volley takes a moment to run down a line.
    falls[i] = (blow !== undefined && blow - at < 2 ? blow : at) + roll(mix(key, 4), i) * 0.25;
  }
  return falls;
}
