/**
 * When the worker takes a checkpoint (an engine save of exactly that moment). Going back to a
 * year means loading the checkpoint before it and running on, so the spacing follows how long
 * running takes: in a browser a year of history costs about 5 ms before 4000 BCE, 10 ms to 1 CE,
 * 20 to 30 ms to 1500, 35 to 1800, 100 ms to today and 60 ms after it. Every gap below is chosen
 * to cost about four seconds of running or less, which keeps going back to any year near five.
 */
import { START_YEAR, TODAY } from '../shared/time.ts';

/** Eras in order: from this year (a checkpoint stands there), every so many years. */
const ERAS: { from: number; every: number }[] = [
  { from: START_YEAR, every: 750 },
  { from: -3999, every: 400 },
  { from: 1, every: 150 },
  { from: 1501, every: 100 },
  { from: 1801, every: 40 },
];
/** After today, from the last of the eras above. */
const AHEAD = { from: 2001, every: 75 };

/** The first year after `year` at which a checkpoint is due. */
export function nextCheckpoint(year: number): number {
  if (year >= TODAY) return AHEAD.from + AHEAD.every * (Math.floor((year - AHEAD.from) / AHEAD.every) + 1);
  for (let i = 0; i < ERAS.length; i++) {
    const { from, every } = ERAS[i];
    const until = i + 1 < ERAS.length ? ERAS[i + 1].from : TODAY;
    if (year < until) return Math.min(until, from + every * (Math.floor((year - from) / every) + 1));
  }
  return TODAY;
}
