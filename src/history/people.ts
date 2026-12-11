/**
 * Notables: the few named people whose lives are part of the history itself. They are created
 * by events, never by being looked at, and their day of death is fixed when they appear.
 */
import type { NotableRole } from '../shared/world.ts';
import type { NotableRecord, World } from './world.ts';

const SALT_LIFE = 31;

export interface NewNotable {
  name: string;
  female: boolean;
  role: NotableRole;
  /** Age now, in years. */
  age: number;
  /** Grid cell where they live. */
  cell: number;
  polity: number;
  deed: string;
}

export function addNotable(w: World, n: NewNotable): NotableRecord {
  const s = w.s;
  const id = s.notables.length + 1;
  // Those who have made it to adulthood live to about sixty before modern medicine, longer after.
  const span = s.stats.lifeExpectancy > 60 ? 62 + w.fixed(SALT_LIFE, id) * 30 : 42 + w.fixed(SALT_LIFE, id) * 36;
  const record: NotableRecord = {
    id,
    name: n.name,
    female: n.female,
    role: n.role,
    born: Math.floor(s.year - n.age),
    died: -1,
    dies: s.year + Math.max(1.5, span - n.age),
    cell: n.cell,
    polity: n.polity,
    deed: n.deed,
  };
  s.notables.push(record);
  s.living.push(id);
  return record;
}

/**
 * The year of a death as the record keeps it. `died` is -1 for the living, and -1 is also a real
 * year (2 BCE), so a death in that year is kept as a moment later in it.
 */
export function deathYear(dies: number): number {
  const year = Math.floor(dies);
  return year === -1 ? -0.999 : year;
}

/** Buries those whose time has come. */
export function mourn(w: World): void {
  const s = w.s;
  let kept = 0;
  for (let i = 0; i < s.living.length; i++) {
    const record = s.notables[s.living[i] - 1];
    if (record.dies <= s.year) {
      // A death the chronicle tells of (a curse, or one the user sent) is kept under the year it
      // is told in, which is the step after the moment it fell due.
      const told = record.doomed || s.sent?.some((g) => g.id === record.id);
      record.died = deathYear(told ? s.year : record.dies);
      if (record.doomed) w.log('person', 2, `${record.name} dies, as you willed.`, record.cell);
    } else s.living[kept++] = s.living[i];
  }
  s.living.length = kept;
}

/** Takes a notable at once, between two steps, so that the page need not wait for the next one to know. */
export function perish(w: World, id: number): void {
  const s = w.s;
  const record = s.notables[id - 1];
  if (!record || record.died !== -1) return;
  record.dies = s.year;
  record.died = deathYear(s.year);
  record.fell = undefined;
  s.living = s.living.filter((other) => other !== id);
}

export function kill(w: World, id: number): void {
  const record = w.s.notables[id - 1];
  if (record && record.died === -1) record.dies = w.s.year;
}

/** The reign of the state a notable rules, if they are its ruler: it moves with their death. */
function reign(w: World, record: NotableRecord) {
  const pol = w.s.polities[record.polity - 1];
  return pol && !pol.ended && pol.rulerId === record.id ? pol : null;
}

/**
 * Puts off the death of a notable, by `years`, but never to past the greatest age. Gives back the
 * years actually added. A ruler's reign goes on with them.
 */
export function lengthen(w: World, id: number, years: number, oldest: number): number {
  const record = w.s.notables[id - 1];
  if (!record || record.died !== -1) return 0;
  const later = Math.max(record.dies, Math.min(record.dies + years, record.born + oldest));
  const added = later - record.dies;
  record.dies = later;
  record.granted = added;
  record.fell = undefined;
  const pol = reign(w, record);
  if (pol) pol.rulerDies = Math.max(pol.rulerDies, later);
  return added;
}

/** Takes back the years `lengthen` gave; one who has outlived the years they had before dies by `soon`. */
export function shorten(w: World, id: number, soon: number): void {
  const record = w.s.notables[id - 1];
  if (!record || record.died !== -1 || !record.granted) return;
  const was = record.dies - record.granted;
  record.dies = Math.min(record.dies, was > w.s.year ? was : soon);
  record.granted = undefined;
  const pol = reign(w, record);
  if (pol) pol.rulerDies = Math.min(pol.rulerDies, record.dies);
}

/**
 * Brings a notable's death forward to `when`, if it was going to come later. Gives back whether it
 * did. A ruler's reign ends then too, so that the state crowns their heir as it does at any death.
 */
export function hasten(w: World, id: number, when: number): boolean {
  const record = w.s.notables[id - 1];
  if (!record || record.died !== -1 || record.dies <= when) return false;
  record.reprieve = record.dies;
  record.dies = when;
  record.doomed = true;
  const pol = reign(w, record);
  if (pol) pol.rulerDies = Math.min(pol.rulerDies, when);
  return true;
}

/** Lifts what `hasten` did: they die when they were going to before it. */
export function spare(w: World, id: number): void {
  const record = w.s.notables[id - 1];
  if (!record || record.died !== -1 || !record.doomed || record.reprieve === undefined) return;
  record.dies = Math.max(record.dies, record.reprieve);
  record.doomed = undefined;
  record.reprieve = undefined;
  const pol = reign(w, record);
  if (pol) pol.rulerDies = Math.max(pol.rulerDies, record.dies);
}
