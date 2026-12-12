/** Invented names. A culture is a set of sounds; its daughters drift away from it. */
import type { Rng } from './rng.ts';
import { unsayable } from './unsaid.ts';
import type { CultureInfo } from './world.ts';

const CONSONANTS = ['b', 'd', 'f', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'y', 'z', 'sh', 'th', 'kh', 'ts', 'w', 'ch', 'j', 'q', 'ng', 'x'];
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'ai', 'ea', 'ou', 'ia', 'ei', 'ao', 'ue'];
const CODAS = ['n', 'r', 'l', 's', 'k', 'm', 'th', 't', 'ng'];
const FEMALE_ENDINGS = ['a', 'i', 'e', 'ia', 'ena', 'ith', 'ra', 'la', 'ni', 'ya', 'u', 'et'];
const MALE_ENDINGS = ['o', 'u', 'ak', 'en', 'or', 'an', 'ik', 'ar', 'un', 'em', 'ui', 'at'];

/** The first name drawn that may be said. */
function seemly(draw: () => string): string {
  let name = draw();
  for (let tries = 0; tries < 50 && unsayable(name); tries++) name = draw();
  return name;
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function sample<T>(rng: Rng, list: readonly T[], n: number): T[] {
  return rng.shuffle(list.slice()).slice(0, n);
}

function syllable(rng: Rng, c: CultureInfo, closed: boolean): string {
  const v = rng.chance(0.82) ? c.vowels[rng.int(Math.min(4, c.vowels.length))] : rng.pick(c.vowels);
  return rng.pick(c.consonants) + v + (closed ? rng.pick(c.codas) : '');
}

const peopleName = (rng: Rng, c: CultureInfo): string => seemly(() => capitalize(syllable(rng, c, false) + syllable(rng, c, true)));

export function createCulture(rng: Rng, id: number, hue: number, year: number): CultureInfo {
  const plainVowels = sample(rng, VOWELS.slice(0, 5), 4);
  const culture: CultureInfo = {
    id,
    parent: 0,
    name: '',
    hue,
    born: year,
    consonants: sample(rng, CONSONANTS, 10),
    vowels: [...plainVowels, ...sample(rng, VOWELS.slice(5), 1)],
    codas: sample(rng, CODAS, 3),
    femaleEndings: sample(rng, FEMALE_ENDINGS, 3),
    maleEndings: sample(rng, MALE_ENDINGS, 3),
    patrilocal: rng.chance(0.65),
  };
  culture.name = peopleName(rng, culture);
  return culture;
}

/** A daughter culture: mostly the same sounds, with a little drift. */
export function driftCulture(rng: Rng, parent: CultureInfo, id: number, year: number): CultureInfo {
  const c: CultureInfo = {
    ...parent,
    id,
    parent: parent.id,
    born: year,
    consonants: parent.consonants.slice(),
    vowels: parent.vowels.slice(),
    codas: parent.codas.slice(),
    femaleEndings: parent.femaleEndings.slice(),
    maleEndings: parent.maleEndings.slice(),
    hue: (parent.hue + rng.range(-34, 34) + 360) % 360,
    patrilocal: rng.chance(0.9) ? parent.patrilocal : !parent.patrilocal,
  };
  c.consonants[rng.int(c.consonants.length)] = rng.pick(CONSONANTS);
  if (rng.chance(0.4)) c.vowels[rng.int(c.vowels.length)] = rng.pick(VOWELS);
  if (rng.chance(0.4)) c.femaleEndings[rng.int(c.femaleEndings.length)] = rng.pick(FEMALE_ENDINGS);
  if (rng.chance(0.4)) c.maleEndings[rng.int(c.maleEndings.length)] = rng.pick(MALE_ENDINGS);
  c.name = peopleName(rng, c);
  return c;
}

export function personName(rng: Rng, c: CultureInfo, female: boolean): string {
  return seemly(() => {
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
    return capitalize((root + ending).slice(0, 10));
  });
}

export function familyName(rng: Rng, c: CultureInfo): string {
  return seemly(() => capitalize(syllable(rng, c, false) + syllable(rng, c, rng.chance(0.6))));
}

export function placeName(rng: Rng, c: CultureInfo): string {
  return seemly(() => {
    const root = capitalize(syllable(rng, c, false) + syllable(rng, c, rng.chance(0.5)));
    if (rng.chance(0.25)) return `${root} ${capitalize(syllable(rng, c, true))}`;
    return rng.chance(0.4) ? root + syllable(rng, c, true) : root;
  });
}

export function deityName(rng: Rng, c: CultureInfo): string {
  return seemly(() => capitalize(syllable(rng, c, false) + syllable(rng, c, false) + (rng.chance(0.4) ? rng.pick(c.codas) : '')));
}
