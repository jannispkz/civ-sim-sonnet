export const MAP_W = 360;
export const MAP_H = 240;

export const MINUTES_PER_DAY = 1440;
export const DAYS_PER_YEAR = 365;

/** Soft ceiling on living people, applied as falling fertility, to keep the browser responsive. */
export const MAX_POPULATION = 5000;

/** Base adult walking speed, in tiles per simulated minute. */
export const WALK_SPEED = 2.2;

/** How far from home hunters range, in tiles. */
export const HUNT_RANGE = 55;

export const MONTHS: readonly { name: string; days: number }[] = [
  { name: 'January', days: 31 },
  { name: 'February', days: 28 },
  { name: 'March', days: 31 },
  { name: 'April', days: 30 },
  { name: 'May', days: 31 },
  { name: 'June', days: 30 },
  { name: 'July', days: 31 },
  { name: 'August', days: 31 },
  { name: 'September', days: 30 },
  { name: 'October', days: 31 },
  { name: 'November', days: 30 },
  { name: 'December', days: 31 },
];

/** Day of year on which the simulation begins (20 March, the spring equinox). */
export const START_DOY = 78;

/** Courtship, partnership and parenthood belong to adults. */
export const ADULT_AGE = 18;
