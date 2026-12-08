/** World statistics over time, sampled evenly along the timeline for the charts. */
import type { WorldStats } from '../shared/world.ts';
import { secondsAt } from './timeline.ts';

export const SERIES_KEYS = ['population', 'urbanShare', 'lifeExpectancy', 'literacy', 'incomePerHead', 'states', 'largestStateKm2', 'internetShare', 'warming'] as const;
export type SeriesKey = (typeof SERIES_KEYS)[number];

export interface SeriesData {
  years: number[];
  values: Record<SeriesKey, number[]>;
}

/** Seconds of watching between samples: about 1,200 samples for all of history. */
const STEP_SECONDS = 2;

export class Series {
  readonly years: number[];
  readonly values: Record<SeriesKey, number[]>;

  constructor(saved?: SeriesData) {
    this.years = saved?.years ?? [];
    this.values = saved?.values ?? (Object.fromEntries(SERIES_KEYS.map((k) => [k, []])) as unknown as Record<SeriesKey, number[]>);
  }

  /** Takes a sample if enough of the timeline has passed. Returns whether it did. */
  add(year: number, stats: WorldStats): boolean {
    const n = this.years.length;
    if (n > 0 && secondsAt(year) - secondsAt(this.years[n - 1]) < STEP_SECONDS) return false;
    this.years.push(year);
    for (const key of SERIES_KEYS) this.values[key].push(stats[key]);
    return true;
  }

  /** The sample at or before a year. */
  indexAt(year: number): number {
    let lo = 0;
    let hi = this.years.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.years[mid] <= year) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  get data(): SeriesData {
    return { years: this.years, values: this.values };
  }
}
