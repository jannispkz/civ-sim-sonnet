/**
 * World statistics over time, one sample for every step the history has taken. The worker takes
 * them (see `host.ts`), so the years sampled are the engine's own, whatever the pace and however
 * well the page keeps up: two worlds that are the same have the same numbers at the same years.
 * Worlds saved before this have samples years apart, taken when a picture reached the page.
 */
import type { WorldStats } from '../shared/world.ts';

export const SERIES_KEYS = ['population', 'urbanShare', 'lifeExpectancy', 'literacy', 'incomePerHead', 'states', 'largestStateKm2', 'internetShare', 'warming', 'millionCities'] as const;
export type SeriesKey = (typeof SERIES_KEYS)[number];

export interface SeriesData {
  years: number[];
  values: Record<SeriesKey, number[]>;
}

export class Series {
  readonly years: number[];
  readonly values: Record<SeriesKey, number[]>;

  constructor(saved?: SeriesData) {
    this.years = saved?.years.slice() ?? [];
    // A statistic that was not yet kept when the world was saved is not a number in those years.
    this.values = Object.fromEntries(SERIES_KEYS.map((k) => [k, saved?.values[k]?.slice() ?? new Array<number>(this.years.length).fill(NaN)])) as Record<SeriesKey, number[]>;
  }

  /** Puts a sample in the place of its year. One already there gives way, as when an act changes the world. */
  put(year: number, stats: WorldStats): void {
    const n = this.years.length;
    let at = n;
    let had = 0;
    if (n > 0 && this.years[n - 1] >= year) {
      at = this.indexAt(year);
      if (this.years[at] === year) had = 1;
      else if (this.years[at] < year) at++;
    }
    this.years.splice(at, had, year);
    for (const key of SERIES_KEYS) this.values[key].splice(at, had, stats[key] ?? NaN);
  }

  /** Drops the samples after a year: they belong to a future that may not happen again. */
  cutAfter(year: number): void {
    let n = this.years.length;
    while (n > 0 && this.years[n - 1] > year) n--;
    this.years.length = n;
    for (const key of SERIES_KEYS) this.values[key].length = n;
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

  /** The samples as they are now, which later ones do not reach. */
  copy(): SeriesData {
    return new Series(this.data).data;
  }
}

/**
 * A series given another's sample of one year, if that one has it and this one has none there. A
 * world and its branch are the same at the moment of branching, so that sample is true of both.
 */
export function withSampleOf(series: SeriesData, other: SeriesData, year: number): SeriesData {
  const from = other.years.indexOf(year);
  if (from < 0 || series.years.includes(year)) return series;
  const after = series.years.findIndex((y) => y > year);
  const at = after < 0 ? series.years.length : after;
  const put = (list: number[], value: number): number[] => [...list.slice(0, at), value, ...list.slice(at)];
  return { years: put(series.years, year), values: Object.fromEntries(SERIES_KEYS.map((key) => [key, put(series.values[key], other.values[key][from])])) as SeriesData['values'] };
}

/**
 * The first series as it would be had it been sampled at the other's years, where it holds every
 * one of them up to its end (as a world sampled step by step does of one saved with the old,
 * sparser samples). What lies between two samples is then estimated alike in both, so that two
 * worlds that are the same read the same. Past the other's last year it keeps its own samples.
 */
export function sampledAs(series: SeriesData, other: SeriesData): SeriesData {
  const have = new Set(series.years);
  const end = series.years[series.years.length - 1];
  const wanted = other.years.filter((y) => y <= end);
  if (wanted.length === 0 || !wanted.every((y) => have.has(y))) return series;
  const keep = new Set(wanted);
  const last = wanted[wanted.length - 1];
  const at = series.years.map((_, i) => i).filter((i) => keep.has(series.years[i]) || series.years[i] > last);
  const pick = (list: number[]): number[] => at.map((i) => list[i]);
  return { years: pick(series.years), values: Object.fromEntries(SERIES_KEYS.map((key) => [key, pick(series.values[key])])) as SeriesData['values'] };
}
