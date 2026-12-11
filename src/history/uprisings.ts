/**
 * Keeps a note of each revolt, for those who look on: where it was, what fell and what was
 * proclaimed. It draws no lots and nothing in the history reads it back.
 */
import type { Government, Uprising } from '../shared/world.ts';
import type { Polity, World } from './world.ts';

/** Years a revolt is kept, which is longer than a headline still takes anyone there. */
const MEMORY = 30;

export function rose(w: World, kind: Uprising['kind'], to: Polity, from: { name: string; hue: number; government: Government }, told: boolean): void {
  const s = w.s;
  const kept = (s.uprisings ??= []);
  while (kept.length && kept[0].year < s.year - MEMORY) kept.shift();
  const city = w.cityOf(to.capital);
  kept.push({
    year: s.year,
    kind,
    cell: city ? w.cityCell(city) : w.cellOfProvince(to.capital),
    polity: to.id,
    from,
    to: { name: to.name, hue: to.hue, government: to.government, ruler: to.ruler },
    // The entry was written a moment ago, so it is the last one.
    ...(told ? { event: s.events.length } : null),
  });
}
