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

/** Buries those whose time has come. */
export function mourn(w: World): void {
  const s = w.s;
  let kept = 0;
  for (let i = 0; i < s.living.length; i++) {
    const record = s.notables[s.living[i] - 1];
    if (record.dies <= s.year) record.died = Math.floor(record.dies);
    else s.living[kept++] = s.living[i];
  }
  s.living.length = kept;
}

export function kill(w: World, id: number): void {
  const record = w.s.notables[id - 1];
  if (record && record.died < 0) record.dies = w.s.year;
}
