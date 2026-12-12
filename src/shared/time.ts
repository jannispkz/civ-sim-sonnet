/**
 * Years are astronomical numbers with a fraction: 1 CE is 1, 1 BCE is 0, 10,000 BCE is -9999.
 * People never see a year zero.
 */
export const START_YEAR = -9999;
/** Where history pauses. A constant, so that a seed always gives the same world. */
export const TODAY = 2026.94;

/** Years one step of history covers, from a year. */
export function stepLength(year: number): number {
  if (year < -4000) return 5;
  if (year < 1) return 2;
  if (year < 1800) return 1;
  // Past today the world is watched at years a second, and half a year is fine enough.
  return year < TODAY ? 0.25 : 0.5;
}

export function formatYear(year: number): string {
  const y = Math.floor(year);
  if (y <= 0) return `${(1 - y).toLocaleString('en-US')} BCE`;
  return y < 1000 ? `${y} CE` : String(y);
}

/**
 * The years from which the watching speed changes, and the years a second from there: about 40
 * minutes for all of history. Most of that is for the ages in which there is most to see, so the
 * long quiet before the first states goes by in a minute or two.
 */
export const WATCHING: readonly (readonly [from: number, yearsPerSecond: number])[] = [
  [START_YEAR, 70],
  [-1199, 3.2],
  [1, 2.3],
  [1500, 0.9],
  [1800, 0.4],
  [1914, 0.2],
  [1950, 0.24],
  // Beyond today there is no known end to count down to, and something new in every year.
  [TODAY, 1.2],
];

/**
 * Watching speed in years per second, on the whole: time goes slower than this when something is
 * happening and faster when nothing is (see `interest.ts`).
 */
export function watchYearsPerSecond(year: number): number {
  let i = WATCHING.length - 1;
  while (i > 0 && year < WATCHING[i][0]) i--;
  return WATCHING[i][1];
}

/**
 * The years the clock owes the world after `seconds` more at `rate` years a second. Never more than
 * a second's worth, so that a hidden tab does not catch up all at once, but always room for one whole
 * step, or history would stand still wherever a second is worth less than that.
 */
export function yearsOwed(owed: number, seconds: number, rate: number, year: number): number {
  return Math.min(owed + seconds * rate, Math.max(rate, stepLength(year)));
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
