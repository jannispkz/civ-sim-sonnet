import { describe, expect, test } from 'bun:test';
import { createCulture, deityName, driftCulture, familyName, personName, placeName } from '../src/shared/names.ts';
import { landName, riverName, situated } from '../src/shared/places.ts';
import { Rng } from '../src/shared/rng.ts';
import { unsayable } from '../src/shared/unsaid.ts';

function everyName(seed: string): string[] {
  const out: string[] = [];
  let culture = createCulture(new Rng(seed), 1, 0, 0);
  for (let i = 0; i < 400; i++) {
    const rng = new Rng(`${seed}:${i}`);
    culture = i % 8 === 0 ? createCulture(rng, i + 2, 0, 0) : driftCulture(rng, culture, i + 2, 0);
    out.push(culture.name);
    for (let k = 0; k < 40; k++) out.push(personName(rng, culture, k % 2 === 0), familyName(rng, culture), placeName(rng, culture), placeName(rng, culture).split(' ')[0], deityName(rng, culture));
  }
  return out;
}

describe('invented names', () => {
  test('never come out as a slur or the name of a movement of hatred', () => {
    const names = everyName('hearth');
    expect(names.length).toBeGreaterThan(50_000);
    // A faith may be called after its god, and a people in the plural.
    expect(names.filter((name) => unsayable(name) || unsayable(`${name}s`))).toEqual([]);
    for (const name of ['Nazi', 'Nazia', 'Nazism', 'Na Zi', 'Vora Nazi']) expect(unsayable(name)).toBe(true);
    for (const name of ['Chabuth', 'Jower', 'Nasira', 'Vora Sheth', 'Hanira', 'Japur']) expect(unsayable(name)).toBe(false);
  });

  test('are the same each time from the same seed', () => {
    expect(everyName('alpha')).toEqual(everyName('alpha'));
  });
});

describe('real places in a sentence', () => {
  const at = (name: string, kind: string) => situated(undefined, { name, kind });
  test('take an article where English gives them one', () => {
    expect(at('Philippines', 'island')).toBe('in the Philippines');
    expect(at('Aleutian Islands', 'island')).toBe('in the Aleutian Islands');
    expect(at('North Island', 'island')).toBe('on the North Island');
    expect(at('Java', 'island')).toBe('on Java');
    expect(at('Alps', 'mountains')).toBe('in the Alps');
    expect(at('Sahara', 'desert')).toBe('in the Sahara');
    expect(at('Patagonia', 'region')).toBe('in Patagonia');
    expect(at('Arnhem Land', 'region')).toBe('in Arnhem Land');
    expect(at('Amazon basin', 'region')).toBe('in the Amazon basin');
    expect(at('horn of Africa', 'region')).toBe('in the Horn of Africa');
  });
  test('are told by their river first, and say nothing without a name', () => {
    expect(situated({ name: 'Amu  Darya', kind: 'river' }, { name: 'Karakum Desert', kind: 'desert' })).toBe('on the Amu Darya');
    expect(riverName({ name: 'Yangtze (upper)', kind: 'river' })).toBe('the Yangtze');
    expect(landName(undefined)).toBe('');
    expect(situated(undefined, undefined)).toBe('');
  });
});
