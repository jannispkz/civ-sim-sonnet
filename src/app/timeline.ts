/**
 * The timeline is laid out by watching time, not by years: ten thousand slow years of foragers
 * and one crowded century get the room they take to watch.
 */
import { START_YEAR, TODAY, watchYearsPerSecond } from '../shared/time.ts';

/** The years at which the watching speed changes. */
const BREAKS = [START_YEAR, -3999, 1, 1500, 1800, 1914, 1950, TODAY];
const STARTS: number[] = [0];
for (let i = 1; i < BREAKS.length; i++) STARTS.push(STARTS[i - 1] + (BREAKS[i] - BREAKS[i - 1]) / watchYearsPerSecond(BREAKS[i - 1]));

/** Seconds of watching from the start of history to a year. */
export function secondsAt(year: number): number {
  let i = BREAKS.length - 1;
  while (i > 0 && year < BREAKS[i]) i--;
  return STARTS[i] + (Math.max(START_YEAR, year) - BREAKS[i]) / watchYearsPerSecond(BREAKS[i]);
}

export function yearAtSeconds(seconds: number): number {
  let i = STARTS.length - 1;
  while (i > 0 && seconds < STARTS[i]) i--;
  return BREAKS[i] + Math.max(0, seconds - STARTS[i]) * watchYearsPerSecond(BREAKS[i]);
}

/** The year the timeline ends at: today, or later once history has run on. */
export const timelineEnd = (year: number): number => Math.max(TODAY, year);

/**
 * The share of the strip given to the years after today. By watching time they would be a sliver,
 * so they get room of their own, which grows as history runs on.
 */
export function futureShare(end: number): number {
  const ahead = Math.max(0, end - TODAY);
  return Math.min(0.45, 0.14 * Math.min(1, ahead / 30) + ahead / 1400);
}

/** Where a year sits on a timeline that ends at `end`, from 0 to 1. */
export function positionOf(year: number, end: number): number {
  const share = futureShare(end);
  if (share === 0) return Math.min(1, Math.max(0, secondsAt(year) / secondsAt(end)));
  if (year > TODAY) return Math.min(1, 1 - share + share * ((year - TODAY) / (end - TODAY)));
  return Math.max(0, secondsAt(year) / secondsAt(TODAY)) * (1 - share);
}

export function yearAtPosition(position: number, end: number): number {
  const at = Math.min(1, Math.max(0, position));
  const share = futureShare(end);
  if (share === 0) return yearAtSeconds(at * secondsAt(end));
  if (at > 1 - share) return TODAY + ((at - (1 - share)) / share) * (end - TODAY);
  return yearAtSeconds((at / (1 - share)) * secondsAt(TODAY));
}

/** 8000 BCE is the astronomical year -7999: there was no year zero. */
const TICKS = [-7999, -5999, -3999, -2999, -1999, -999, 1, 500, 1000, 1500, 1600, 1700, 1800, 1850, 1900, 1950, 2000];

/** Round years to mark, thinned so that their labels have at least `gap` of the width between them. */
export function ticks(end: number, gap: number): number[] {
  const out: number[] = [];
  let last = -Infinity;
  const centuries: number[] = [];
  const step = end > 3500 ? 500 : 100;
  for (let year = 2100; year <= end; year += step) centuries.push(year);
  for (const year of [...TICKS, ...centuries]) {
    const at = positionOf(year, end);
    if (at - last < gap || at > 1 - gap * 0.6) continue;
    out.push(year);
    last = at;
  }
  return out;
}

/** A short name for the age a year falls in, for the line under the date. After today each world names its own. */
export function ageOf(year: number, after?: string): string {
  if (after && year > TODAY + 0.5) return after;
  if (year < -8000) return 'After the ice';
  if (year < -3500) return 'The first farmers';
  if (year < -1200) return 'The first cities';
  if (year < -500) return 'The age of iron';
  if (year < 500) return 'The age of empires';
  if (year < 1450) return 'The middle centuries';
  if (year < 1760) return 'The age of sail';
  if (year < 1914) return 'The age of steam';
  if (year < 1950) return 'The great wars';
  if (year < 1992) return 'The atomic age';
  return 'The connected age';
}
