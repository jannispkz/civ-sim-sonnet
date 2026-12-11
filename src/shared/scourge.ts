/**
 * Where sickness and hunger have killed, as the history dealt it: a record for those who look on,
 * which nothing in the history reads back. It is packed, as a world can hold twenty thousand
 * strikes of it.
 */
import { cellLat, distanceKm } from './grid.ts';

/** Numbers a strike: the year it came, the middle of the province, how far the province reaches in km, the share it kills, and the outbreak. */
export const STRIDE = 5;

/** Years a sickness stays in a province it has reached, and years a failed spell of weather lasts. */
export const PLAGUE_YEARS = 2;
export const FAMINE_YEARS = 3;

export interface Scourges {
  /** `STRIDE` numbers a strike, oldest first. */
  strikes: ArrayLike<number>;
  /**
   * An outbreak is one wave of sickness or one spell of weather, and has one number for all the
   * provinces it strikes: nought or more for a sickness, below nought for hunger.
   */
  names: Readonly<Record<number, string>>;
  /** The outbreaks the user set loose. */
  sent: readonly number[];
}

/** One province struck. */
export interface Scourge {
  kind: 'plague' | 'famine';
  year: number;
  /** Years it lasts there. */
  lasts: number;
  cell: number;
  km: number;
  /** The share of the province's people it kills. */
  dead: number;
  outbreak: number;
  /** What the sickness is called, as in "the Ur Pox". Absent for hunger. */
  name?: string;
  sent?: true;
}

/** The strike that begins at `i` in the record. */
export function scourgeAt(record: Scourges, i: number): Scourge {
  const s = record.strikes;
  const outbreak = s[i + 4];
  const plague = outbreak >= 0;
  return {
    kind: plague ? 'plague' : 'famine',
    year: s[i],
    lasts: plague ? PLAGUE_YEARS : FAMINE_YEARS,
    cell: s[i + 1],
    km: s[i + 2],
    dead: s[i + 3],
    outbreak,
    ...(plague && record.names[outbreak] ? { name: record.names[outbreak] } : null),
    ...(record.sent.includes(outbreak) ? { sent: true as const } : null),
  };
}

/**
 * What has struck the people of a cell, oldest first. Provinces are told apart by their middles, so
 * of one outbreak only the nearest province within reach counts: nobody is struck by it twice.
 */
export function scourgesNear(record: Scourges, cell: number): Scourge[] {
  const s = record.strikes;
  const lat = cellLat(cell);
  const nearest = new Map<number, { i: number; km: number }>();
  for (let i = 0; i < s.length; i += STRIDE) {
    const reach = s[i + 2];
    if (Math.abs(cellLat(s[i + 1]) - lat) * 111 > reach) continue;
    const km = s[i + 1] === cell ? 0 : distanceKm(cell, s[i + 1]);
    if (km > reach) continue;
    const found = nearest.get(s[i + 4]);
    if (!found || km < found.km) nearest.set(s[i + 4], { i, km });
  }
  return Array.from(nearest.values(), ({ i }) => i)
    .sort((a, b) => a - b)
    .map((i) => scourgeAt(record, i));
}
