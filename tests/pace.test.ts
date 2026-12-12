/** Time at the Watch speed: it must get on in every year, however slowly. */
import { expect, test } from 'bun:test';
import { T } from '../src/history/techs.ts';
import { wildPace } from '../src/history/wild.ts';
import type { World } from '../src/history/world.ts';
import { Attention } from '../src/shared/interest.ts';
import { START_YEAR, TODAY, stepLength, watchYearsPerSecond, yearsOwed } from '../src/shared/time.ts';

test('time never stands still at the Watch speed, from the first year to long after today', () => {
  for (let year = START_YEAR; year < TODAY + 100; year += stepLength(year)) {
    // A tick is about a tenth of a second.
    const rate = watchYearsPerSecond(year);
    let owed = 0;
    let seconds = 0;
    while (owed < stepLength(year) && seconds < 10) {
      owed = yearsOwed(owed, 0.1, rate, year);
      seconds += 0.1;
    }
    if (seconds >= 10) throw new Error(`no step in ${year} after ten seconds`);
  }
});

test('a tab that was hidden for an hour does not catch up all at once', () => {
  for (const year of [START_YEAR, -2000, 1000, 1700, 1930, 2000, TODAY + 10]) {
    const rate = watchYearsPerSecond(year);
    expect(yearsOwed(0, 3600, rate, year)).toBeLessThanOrEqual(Math.max(rate, stepLength(year)));
  }
});

/** Seconds to the next step in a year, with time as slow as news can make it: all the mind on it, and well ahead of the average pace. */
function slowest(average: number, year: number): number {
  const attention = new Attention();
  attention.lost(-1000);
  attention.linger(1e6);
  for (let i = 0; i < 20; i++) attention.rate(average, 0.1);
  let owed = 0;
  let seconds = 0;
  while (owed < stepLength(year) && seconds < 20) {
    owed = yearsOwed(owed, 0.016, attention.rate(average, 0.016), year);
    seconds += 0.016;
  }
  return seconds;
}

test('time gets on in every year however much there is to see, in a world like real history', () => {
  for (let year = START_YEAR; year < TODAY + 100; year += year < 1800 ? 50 : stepLength(year)) expect(slowest(watchYearsPerSecond(year), year)).toBeLessThan(7);
});

test('time gets on in every year however much there is to see, where anything can happen', () => {
  // A world that can make everything up to one thing or another, in any year.
  for (const known of [0, T.farming, T.bronze, T.iron, T.printing, T.steam, T.electricity, T.nuclear, T.computing, T.internet, T.ai]) {
    const shares = new Float64Array(200);
    if (known) shares[known] = 1;
    for (let year = START_YEAR; year < TODAY + 100; year += year < 1800 ? 100 : 5) {
      const world = { s: { year, wild: { shares } } } as unknown as World;
      expect(slowest(wildPace(world), year)).toBeLessThan(7);
    }
  }
});
