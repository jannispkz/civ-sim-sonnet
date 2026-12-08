import type { Rng } from './rng.ts';
import { capitalize } from './util.ts';

export interface Culture {
  id: number;
  parentId: number;
  name: string;
  consonants: string[];
  vowels: string[];
  codas: string[];
  femaleEndings: string[];
  maleEndings: string[];
  /** Hue of the clothing and banners, in degrees. */
  hue: number;
  /** Where a new couple lives: with the husband's people or the wife's. */
  patrilocal: boolean;
}

const CONSONANTS = ['b', 'd', 'f', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'y', 'z', 'sh', 'th', 'kh', 'ts', 'w'];
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'ai', 'ea', 'ou', 'ia'];
const CODAS = ['n', 'r', 'l', 's', 'k', 'm', 'th', 't'];
const FEMALE_ENDINGS = ['a', 'i', 'e', 'ia', 'ena', 'ith', 'ra', 'la', 'ni', 'ya'];
const MALE_ENDINGS = ['o', 'u', 'ak', 'en', 'or', 'an', 'ik', 'ar', 'un', 'em'];

function sample<T>(rng: Rng, list: readonly T[], n: number): T[] {
  return rng.shuffle(list.slice()).slice(0, n);
}

function syllable(rng: Rng, c: Culture, closed: boolean): string {
  const v = rng.chance(0.82) ? c.vowels[rng.int(Math.min(4, c.vowels.length))] : rng.pick(c.vowels);
  return rng.pick(c.consonants) + v + (closed ? rng.pick(c.codas) : '');
}

export function createCulture(rng: Rng, id: number, hue: number): Culture {
  const plainVowels = sample(rng, VOWELS.slice(0, 5), 4);
  const culture: Culture = {
    id,
    parentId: -1,
    name: '',
    consonants: sample(rng, CONSONANTS, 10),
    vowels: [...plainVowels, ...sample(rng, VOWELS.slice(5), 1)],
    codas: sample(rng, CODAS, 3),
    femaleEndings: sample(rng, FEMALE_ENDINGS, 3),
    maleEndings: sample(rng, MALE_ENDINGS, 3),
    hue,
    patrilocal: rng.chance(0.65),
  };
  culture.name = capitalize(syllable(rng, culture, false) + syllable(rng, culture, true));
  return culture;
}

/** A daughter culture: mostly the same sounds, with a little drift. */
export function driftCulture(rng: Rng, parent: Culture, id: number): Culture {
  const c: Culture = {
    ...parent,
    id,
    parentId: parent.id,
    consonants: parent.consonants.slice(),
    vowels: parent.vowels.slice(),
    codas: parent.codas.slice(),
    femaleEndings: parent.femaleEndings.slice(),
    maleEndings: parent.maleEndings.slice(),
    hue: (parent.hue + rng.range(-28, 28) + 360) % 360,
    patrilocal: rng.chance(0.9) ? parent.patrilocal : !parent.patrilocal,
  };
  c.consonants[rng.int(c.consonants.length)] = rng.pick(CONSONANTS);
  if (rng.chance(0.4)) c.vowels[rng.int(c.vowels.length)] = rng.pick(VOWELS);
  if (rng.chance(0.4)) c.femaleEndings[rng.int(c.femaleEndings.length)] = rng.pick(FEMALE_ENDINGS);
  if (rng.chance(0.4)) c.maleEndings[rng.int(c.maleEndings.length)] = rng.pick(MALE_ENDINGS);
  c.name = capitalize(syllable(rng, c, false) + syllable(rng, c, true));
  return c;
}

export function personName(rng: Rng, c: Culture, female: boolean): string {
  const ending = rng.pick(female ? c.femaleEndings : c.maleEndings);
  const vowelEnding = /^[aeiou]/.test(ending);
  let root = syllable(rng, c, false);
  if (rng.chance(0.35)) root += syllable(rng, c, rng.chance(0.3));
  if (vowelEnding) {
    const stripped = root.replace(/[aeiou]+$/, '');
    // Drop the final vowel only if a vowel remains, so names never start with a cluster.
    root = /[aeiou]/.test(stripped) ? stripped : root + rng.pick(c.consonants);
  } else {
    root += rng.pick(c.consonants);
  }
  return capitalize((root + ending).slice(0, 9));
}

export function placeName(rng: Rng, c: Culture, feature: string): string {
  const root = capitalize(syllable(rng, c, false) + syllable(rng, c, rng.chance(0.5)));
  if (rng.chance(0.3)) return `${root} ${capitalize(syllable(rng, c, true))}`;
  return `${root} ${feature}`;
}

export function deityName(rng: Rng, c: Culture): string {
  return capitalize(syllable(rng, c, false) + syllable(rng, c, false) + (rng.chance(0.4) ? rng.pick(c.codas) : ''));
}
