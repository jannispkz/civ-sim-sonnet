/**
 * Years are astronomical numbers with a fraction: 1 CE is 1, 1 BCE is 0, 10,000 BCE is -9999.
 * People never see a year zero.
 */
export const START_YEAR = -9999;
/** Where history pauses. A constant, so that a seed always gives the same world. */
export const TODAY = 2026.94;

export function formatYear(year: number): string {
  const y = Math.floor(year);
  if (y <= 0) return `${(1 - y).toLocaleString('en-US')} BCE`;
  return y < 1000 ? `${y} CE` : String(y);
}

/**
 * Watching speed in years per second: about 40 minutes for all of history, slower near today,
 * and brisk again beyond it, where there is no known end to count down to.
 */
export function watchYearsPerSecond(year: number): number {
  if (year >= TODAY) return 2;
  if (year < -3999) return 16.7;
  if (year < 1) return 8.3;
  if (year < 1500) return 2.8;
  if (year < 1800) return 1;
  if (year < 1914) return 0.47;
  if (year < 1950) return 0.2;
  return 0.26;
}
