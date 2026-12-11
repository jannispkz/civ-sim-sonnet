/**
 * Who lives under one roof, and how a life that nothing cuts short comes to its end. Nothing here is
 * stored: it follows from the same identities that give the family its names, so a household is the
 * same one on every visit, and so is what someone dies of.
 */
import { roll } from '../shared/rng.ts';
import type { CultureInfo, PlaceContext } from '../shared/world.ts';
import { deadAt, type Families, type Life, livesAt, type Relative } from './lives.ts';
import { diedOf } from './strikes.ts';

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

/** A day, in years. */
export const DAY = 1 / 365.2425;
/** The days from a moment to a date: 0 up to 1 on the first day that is past it. */
export const daysSince = (moment: number, date: number) => (date - moment) / DAY;
export const today = (moment: number, date: number) => date >= moment && date - moment < DAY;

/** The way of life that says how a people marry, bury and mourn. */
export type Era = 'band' | 'village' | 'old' | 'industrial' | 'modern' | 'future';
export function eraOf(place: Pick<PlaceContext, 'techniques'>): Era {
  const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
  if (has('robotics')) return 'future';
  if (has('automobile') || has('computing')) return 'modern';
  if (has('factories')) return 'industrial';
  if (has('writing')) return 'old';
  return has('farming') ? 'village' : 'band';
}

export interface Ailment {
  /** After "died of". */
  name: string;
  /** Days before death over which it takes them. */
  days: number;
  /** What a card says of them, and what they think of it. */
  signs: string;
  thought: string;
}
const ailment = (name: string, days: number, signs: string, thought: string): Ailment => ({ name, days, signs, thought });
const OLD_AGE = ailment('old age', 150, 'The years are catching up with them.', 'My legs are not what they were.');
const HEART = ailment('a failing heart', 50, 'Their heart tires at the smallest effort.', 'Let me sit a moment and get my breath.');
const WASTING = ailment('a wasting sickness', 100, 'They grow thinner week by week.', 'Nothing tastes of anything now.');
const CHEST = ailment('a sickness of the chest', 24, 'A cough has settled deep and will not lift.', 'It hurts to cough, and I cannot stop.');
const FEVER = ailment('a fever', 11, 'A fever comes back every evening.', 'I am cold, and then I am burning.');
const WOUND = ailment('a wound that turned bad', 14, 'A small wound has swollen and will not close.', 'It was only a scratch.');
const FLUX = ailment('the flux', 8, 'Nothing they take stays with them.', 'I am so thirsty.');
/** What carries people off at each age, the likeliest named twice. */
const AGES: readonly [under: number, readonly Ailment[]][] = [
  [5, [FEVER, FEVER, FLUX, CHEST]],
  [50, [FEVER, FEVER, CHEST, WASTING, WOUND]],
  [70, [HEART, HEART, WASTING, CHEST, FEVER]],
  [Infinity, [OLD_AGE, OLD_AGE, OLD_AGE, HEART, CHEST, WASTING]],
];

/** What someone dies of when nothing cuts their life short, or null for one who was, or who still lives. */
export function ailmentOf(p: Pick<Life, 'key' | 'born' | 'death' | 'struck'>): Ailment | null {
  if (p.death === null || p.struck) return null;
  const age = p.death - p.born;
  const pool = AGES.find(([under]) => age < under)![1];
  return pool[Math.floor(roll(p.key, Math.floor(p.born), 311) * pool.length)];
}

/** After "died": "of a fever", "in battle". */
export function howDied(p: Life): string {
  if (p.struck) return diedOf(p);
  const ailment = ailmentOf(p);
  return ailment ? 'of ' + ailment.name : '';
}

/** How far a natural death has got with someone: tiring, kept to bed, or in their last days. */
export type Decline = 'failing' | 'bed' | 'last';
export function declineOf(p: Life, date: number): { stage: Decline; ailment: Ailment } | null {
  const ailment = ailmentOf(p);
  if (!ailment) return null;
  const left = (p.death! - date) / DAY;
  if (left <= 0 || left > ailment.days || date < p.born) return null;
  return { stage: left <= 3 ? 'last' : left <= ailment.days / 3 ? 'bed' : 'failing', ailment };
}
