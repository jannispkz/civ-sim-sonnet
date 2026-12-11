/**
 * Who lives under one roof. Nothing here is stored: it follows from the same identities that give
 * the family its names, so a household is the same one on every visit.
 */
import type { CultureInfo } from '../shared/world.ts';
import { deadAt, type Families, type Life, livesAt, type Relative } from './lives.ts';

/** Years ahead that a family is looked up for, so that it is not asked again each day. */
const AHEAD = 2;

/** The family of one person, looked up once and kept while the years and the record allow. */
export class Clan {
  private known: { from: number; signature: string; kin: Relative[] } | null = null;

  constructor(readonly families: Families, readonly culture: CultureInfo) {}

  /** Everyone of theirs, some of whom may not be born or married yet at `year`. */
  around(p: Life, year: number): Relative[] {
    const known = this.known;
    if (!known || year < known.from || year >= known.from + AHEAD - 1 || known.signature !== this.families.signature) {
      this.known = { from: year, signature: this.families.signature, kin: this.families.kin(p, this.culture, year + AHEAD) };
    }
    return this.known!.kin;
  }
}

/** Those of a family who share a person's home at a date, living or not away from it for good. */
export function household(families: Families, p: Life, kin: readonly Relative[], year: number): Relative[] {
  const home = families.homeKey(p, year), cell = livesAt(p, year);
  return kin.filter(({ person, relation }) =>
    person.born <= year && !deadAt(person, year) && (relation !== 'Partner' || p.marriage <= year) &&
    families.homeKey(person, year) === home && livesAt(person, year) === cell
  );
}

export const firstName = (p: Pick<Life, 'name'>) => p.name.split(' ')[0];
export const listed = (words: readonly string[]) => (words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1));

/** Where each of a household sits round the table, from the middle of the open room. */
const SEATS: readonly [number, number][] = [[1, 9], [-9, -6], [11, -5], [-15, 1], [16, 1], [1, -9], [-9, 7], [11, 7]];
export function seatAt(seat: number): { x: number; y: number } {
  const [x, y] = SEATS[seat % SEATS.length];
  const crowd = Math.floor(seat / SEATS.length);
  // The middle of the floor of a room half as large again as one person's.
  return { x: -1 + x + crowd * 4, y: -13 + y + crowd * 2 };
}
