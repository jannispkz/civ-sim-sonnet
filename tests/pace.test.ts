/** Time at the Watch speed: it must get on in every year, however slowly. */
import { expect, test } from 'bun:test';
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
