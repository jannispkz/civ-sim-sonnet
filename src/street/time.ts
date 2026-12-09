/** How fast time goes while someone is looking at a place, and how history keeps up with it. */
import { TODAY } from '../shared/time.ts';

export interface Speed {
  label: string;
  /** Minutes of the day per second, while there are people to watch. */
  minutes: number;
  /** Years per second, once whole days go by at a time. */
  years: number;
}

export const SPEEDS: readonly Speed[] = [
  { label: 'Pause', minutes: 0, years: 0 },
  { label: '1 min', minutes: 1, years: 0 },
  { label: '15 min', minutes: 15, years: 0 },
  { label: '2 hours', minutes: 120, years: 0 },
  { label: '1 day', minutes: 0, years: 1 / 365 },
  { label: '1 month', minutes: 0, years: 1 / 12 },
  { label: '1 year', minutes: 0, years: 1 },
  { label: '10 years', minutes: 0, years: 10 },
];

/** Years per second at a speed, for either kind. */
export const yearsPerSecond = (s: Speed) => s.years || s.minutes / (1440 * 365);

/** Roughly how long one step of history lasts. The state of a place holds for that long. */
export const stepAt = (year: number) => year < -4000 ? 5 : year < 1 ? 2 : year < 1800 ? 1 : year < TODAY ? 0.25 : 0.5;

/**
 * The year to move history to so that it stays ahead of the date on show, or null while it still does.
 * History only ever moves forward through `advanceTo`, so watching gives the same world as running
 * it from the map.
 */
export function nextTarget(date: number, rate: number, world: number): number | null {
  const lead = rate * 0.5;
  if (rate <= 0 || date + lead < world + stepAt(world)) return null;
  return Math.max(world + 0.001, date + lead);
}
